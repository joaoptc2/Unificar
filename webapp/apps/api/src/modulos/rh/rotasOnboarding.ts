/**
 * Rotas do onboarding — {BASE_PATH}/api/rh/onboarding (docs/porte-rh-parte-c.md
 * §3.1; RHC71–RHC77, XR215, XR221, DR211: sem edição de modelo).
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { falhou, idInserido, linhas, naoEncontrado, recusar, sucesso } from './comum';
import {
  MENSAGENS_ONBOARDING as MO,
  buscarModelo,
  checklistsEmAndamento,
  funcionariosAtribuiveis,
  listaDeModelos,
  progressoDoFuncionario,
} from './onboarding';
import { conferirDepartamento, opcoesDeDepartamento, podeRh } from './parteC';

const ParamId = z.object({ id: z.coerce.number().int().positive().max(4294967295) });
const GERIR = { todas: ['rh:onboarding.view', 'rh:onboarding.manage_templates'] } as const;

export const rotasDoOnboarding: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  app.get('/onboarding', { config: { perm: 'rh:onboarding.view' } }, async (req) => ({
    checklists: await checklistsEmAndamento(db),
    modelos: await listaDeModelos(db),
    gerencia: await podeRh(req, 'onboarding.manage_templates'),
  }));

  app.get('/onboarding/opcoes', { config: { perm: GERIR } }, async () => ({
    funcionarios: await funcionariosAtribuiveis(db),
    modelos: await listaDeModelos(db, true),
    departamentos: await opcoesDeDepartamento(db, null),
  }));

  app.get(
    '/onboarding/modelos/:id',
    { config: { perm: 'rh:onboarding.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const m = await buscarModelo(db, req.params.id);
      if (!m) return naoEncontrado(reply, MO.modeloNaoEncontrado);
      return m;
    },
  );

  // ------------------------------------------------------------------ novo modelo (RHC73)
  app.post(
    '/onboarding/modelos',
    { config: { perm: GERIR }, schema: { body: RH.FormularioModelo } },
    async (req, reply) => {
      const f = req.body;
      // `!$name` do PHP: o nome "0" conta como vazio (revisão 1, fid1-02).
      if (f.nome === '' || f.nome === '0') return recusar(reply, MO.nomeObrigatorio);
      const recusa = await conferirDepartamento(db, f.departamentoId, null);
      if (recusa) return recusar(reply, recusa, 422, ['departamentoId']);
      let id = 0;
      let ordem = 0;
      try {
        await db.transaction(async (tx) => {
          id = idInserido(
            await tx.execute(sql`
            INSERT INTO rh_onboarding_templates (name, type, department_id, active)
            VALUES (${f.nome}, ${f.tipo}, ${f.departamentoId}, 1)`),
          );
          for (const item of f.itens) {
            // `!$title` do PHP: o item de título "0" é descartado (fid1-02).
            if (item.titulo === '' || item.titulo === '0') continue;
            ordem++;
            // XRI202 (etapa Integrar): a descrição vazia fica '' como no PHP
            // (C/OnboardingController.php:71, trim sem "?: null").
            await tx.execute(sql`
            INSERT INTO rh_onboarding_template_items (template_id, title, description, responsible_role, sort_order)
            VALUES (${id}, ${item.titulo}, ${item.descricao},
                    ${item.responsavel === '' ? null : item.responsavel}, ${ordem})`);
          }
        });
      } catch (e) {
        return falhou(reply, 'Não foi possível salvar o template.', req, e);
      }
      await autenticado(req).auditar('create', 'onboarding_templates', id);
      return reply.code(201).send(sucesso(MO.modeloCriado(ordem), { id }));
    },
  );

  // ------------------------------------------------------------------ excluir modelo (RHC77, XR215)
  app.delete(
    '/onboarding/modelos/:id',
    { config: { perm: GERIR }, schema: { params: ParamId } },
    async (req, reply) => {
      const r = await db.execute(sql`DELETE FROM rh_onboarding_templates WHERE id = ${req.params.id}`);
      if (Number((r as unknown as [{ affectedRows: number }])[0].affectedRows) === 0) {
        return naoEncontrado(reply, MO.modeloNaoEncontrado);
      }
      await autenticado(req).auditar('delete', 'onboarding_templates', req.params.id);
      return sucesso(MO.modeloExcluido);
    },
  );

  // ------------------------------------------------------------------ atribuir (RHC74, XR221)
  app.post(
    '/onboarding/atribuicoes',
    { config: { perm: GERIR }, schema: { body: RH.AtribuirModelo } },
    async (req, reply) => {
      const { funcionarioId, modeloId } = req.body;
      const [f] = linhas<{ status: string; anonymized_at: string | null }>(
        await db.execute(
          sql`SELECT status, anonymized_at FROM rh_employees WHERE id = ${funcionarioId} LIMIT 1`,
        ),
      );
      if (!f) return recusar(reply, MO.funcionarioNaoEncontrado, 404);
      if (f.status === 'desligado' || f.anonymized_at !== null)
        return recusar(reply, MO.funcionarioIndisponivel);
      const [m] = linhas<{ id: number }>(
        await db.execute(sql`SELECT id FROM rh_onboarding_templates WHERE id = ${modeloId} LIMIT 1`),
      );
      if (!m) return recusar(reply, MO.modeloNaoEncontrado, 404);
      // Uma linha por item que o funcionário ainda não tem (chave única funcionário × item).
      const r = await db.execute(sql`
      INSERT IGNORE INTO rh_onboarding_progress (employee_id, template_id, item_id)
      SELECT ${funcionarioId}, ${modeloId}, i.id FROM rh_onboarding_template_items i
       WHERE i.template_id = ${modeloId}
         AND NOT EXISTS (SELECT 1 FROM rh_onboarding_progress p WHERE p.employee_id = ${funcionarioId} AND p.item_id = i.id)
       ORDER BY i.sort_order, i.id`);
      const n = Number((r as unknown as [{ affectedRows: number }])[0].affectedRows);
      // XRI203 (etapa Integrar): o AuditLog::log do RH só põe "old" quando
      // há dados antigos; com null, os detalhes são só {"new":...}.
      await autenticado(req).auditar('assign', 'onboarding_progress', funcionarioId, {
        new: { template_id: modeloId, items: n },
      });
      return sucesso(MO.atribuido(n), { funcionarioId });
    },
  );

  // ------------------------------------------------------------------ progresso (RHC75, RHC76)
  app.get(
    '/onboarding/funcionarios/:id',
    { config: { perm: 'rh:onboarding.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const p = await progressoDoFuncionario(db, req.params.id);
      if (!p) return naoEncontrado(reply, MO.funcionarioNaoEncontrado);
      return p;
    },
  );

  app.post(
    '/onboarding/progresso/:id/alternar',
    {
      config: { perm: { todas: ['rh:onboarding.view', 'rh:onboarding.edit'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const id = req.params.id;
      const usuarioId = autenticado(req).usuario.id;
      const r = await db.execute(sql`
        UPDATE rh_onboarding_progress
           SET completed_by = IF(completed = 1, NULL, ${usuarioId}),
               completed_at = IF(completed = 1, NULL, NOW()),
               completed = 1 - completed
         WHERE id = ${id}`);
      if (Number((r as unknown as [{ affectedRows: number }])[0].affectedRows) === 0) {
        return naoEncontrado(reply, MO.itemNaoEncontrado);
      }
      await autenticado(req).auditar('toggle', 'onboarding_progress', id);
      const [l] = linhas<{ employee_id: number; completed: number }>(
        await db.execute(sql`SELECT employee_id, completed FROM rh_onboarding_progress WHERE id = ${id}`),
      );
      return {
        ...sucesso(''),
        funcionarioId: Number(l?.employee_id ?? 0),
        feito: Number(l?.completed ?? 0) === 1,
      };
    },
  );
};
