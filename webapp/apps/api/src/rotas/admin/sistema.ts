/**
 * Rotas da Administração do sistema (contexto autenticado, ADMIN_GLOBAL;
 * docs/porte-administracao.md §3.1): Visão geral, Módulos, Configurações e a
 * limpeza, Atualizações de banco (só leitura, XA24), checkup e status do
 * backup (DA1).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { Administracao, ErroApi, Nucleo } from '@unificar/shared';
import { statusDoBackup } from '../../admin/backup';
import { checkup } from '../../admin/checkup';
import {
  chavesDaLimpeza,
  chavesDoGeral,
  gravarChaves,
  lerConfiguracoesDaTela,
} from '../../admin/configuracoes';
import { estadoDasMigracoes } from '../../admin/migracoes';
import { gravarModulos, listarModulosAdmin } from '../../admin/modulos';
import { visaoGeral } from '../../admin/visaoGeral';
import { autenticado } from '../../contextos/autenticado';
import { ipDoCliente } from '../../nucleo/auditoria';
import { executarLimpeza } from '../../nucleo/limpeza';
import type { ModuloDefinido } from '../../nucleo/modulos';
import { tabelaDeConfiguracoes } from '../../nucleo/settings';
import { haBackupDoDia } from '../../nucleo/tarefas/comprovante';
import { pegarTrava, soltarTrava } from '../../nucleo/tarefas/executor';
import { ADMIN_GLOBAL } from '../../tipos';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
const doAdmin = { perm: ADMIN_GLOBAL, modulo: 'admin' } as const;

export const rotasDoSistemaAdmin: FastifyPluginAsyncZod<{ modulos: readonly ModuloDefinido[] }> = async (
  app,
  { modulos },
) => {
  const { config, redis, banco } = app.deps;
  const { db } = banco;
  const tabela = tabelaDeConfiguracoes(config);

  app.get('/visao-geral', { config: doAdmin, schema: { response: { 200: A.VisaoGeral } } }, async () =>
    visaoGeral(db),
  );

  // ── Módulos (AD48–AD50; XA14) ─────────────────────────────────────────
  app.get('/modulos', { config: doAdmin, schema: { response: { 200: A.ListaModulosAdmin } } }, async () =>
    listarModulosAdmin(db),
  );

  app.put(
    '/modulos',
    { config: doAdmin, schema: { body: A.GravacaoModulos, response: { 200: A.RespostaComAviso } } },
    async (req) => {
      const ctx = autenticado(req);
      const alterados = await gravarModulos(db, req.body.modulos);
      if (alterados.length > 0) await ctx.auditar('modules.update', 'modules', null, { slugs: alterados });
      return { ok: true as const, mensagem: M.modulosAtualizados };
    },
  );

  // ── Configurações (AD57–AD64; XA15, XA16) ────────────────────────────
  app.get('/configuracoes', { config: doAdmin, schema: { response: { 200: A.Configuracoes } } }, async () =>
    lerConfiguracoesDaTela(db, config),
  );

  app.put(
    '/configuracoes/geral',
    { config: doAdmin, schema: { body: A.GravacaoGeral, response: { 200: A.RespostaComAviso } } },
    async (req) => {
      const ctx = autenticado(req);
      const mudaram = await gravarChaves(db, tabela, chavesDoGeral(req.body));
      if (mudaram.length > 0) await ctx.auditar('settings.save', 'settings', null, { chaves: mudaram });
      return { ok: true as const, mensagem: M.configuracoesSalvas };
    },
  );

  app.put(
    '/configuracoes/limpeza',
    { config: doAdmin, schema: { body: A.GravacaoLimpeza, response: { 200: A.RespostaComAviso } } },
    async (req) => {
      const ctx = autenticado(req);
      await gravarChaves(db, tabela, chavesDaLimpeza(req.body));
      // Como o PHP: cleanup.save sem detalhes (C/admin.php:1500).
      await ctx.auditar('cleanup.save', 'settings', null);
      return { ok: true as const, mensagem: M.prazosSalvos };
    },
  );

  app.get(
    '/limpeza/simulacao',
    { config: doAdmin, schema: { response: { 200: Nucleo.ResultadoLimpeza } } },
    async (req) => executarLimpeza(db, config, { simular: true, log: req.log }),
  );

  app.post(
    '/limpeza/executar',
    { config: doAdmin, schema: { response: { 200: Nucleo.ResultadoLimpeza, 409: ErroApi } } },
    async (req, reply) => {
      const ctx = autenticado(req);
      // XA16: o mesmo comprovante do backup do dia e a mesma trava da tarefa.
      if (config.LIMPEZA_EXIGE_BACKUP && !(await haBackupDoDia(config.BACKUP_COMPROVANTE))) {
        return reply.code(409).send({ erro: 'sem_backup', mensagem: M.limpezaSemBackup });
      }
      const trava = await pegarTrava(banco, 'limpeza');
      if (!trava) {
        return reply
          .code(409)
          .send({ erro: 'ocupado', mensagem: Nucleo.MENSAGENS_NUCLEO.tarefaEmAndamento('limpeza') });
      }
      try {
        return await executarLimpeza(db, config, {
          simular: false,
          log: req.log,
          quem: { usuarioId: ctx.usuario.id, ip: ipDoCliente(req.ip) },
        });
      } finally {
        await soltarTrava(trava, 'limpeza');
      }
    },
  );

  // ── Atualizações de banco, checkup e backup ──────────────────────────
  app.get('/migracoes', { config: doAdmin, schema: { response: { 200: A.EstadoMigracoes } } }, async () =>
    estadoDasMigracoes(db, config.MIGRACOES_DIR),
  );

  app.get('/checkup', { config: doAdmin, schema: { response: { 200: A.Checkup } } }, async () =>
    checkup({ db, redis, config, modulos }),
  );

  app.get('/backup', { config: doAdmin, schema: { response: { 200: A.StatusBackup } } }, async () =>
    statusDoBackup(config.BACKUP_ESTADO),
  );
};
