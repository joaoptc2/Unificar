/**
 * Vencimentos e obrigações do RH, parte (b) (docs/porte-rh.md RHB7–RHB19;
 * C/ExpirationController.php): lista com os filtros do PHP, CSV, cadastro e
 * edição (com o histórico de renovação e o anexo em `documents/`), exclusão e
 * a sincronia com a agenda (o syncToSchedule da parte a). Rotas sob
 * {BASE_PATH}/api/rh.
 *
 * Divergências (§23): situação pela data sem hora (XR101, DR101); anexo
 * recusado é erro (XR113, DR124); a edição confere os obrigatórios e dá 404
 * (XR114); excluir inexistente dá 404 (XR117); funcionário com valor inativo
 * (XR107, DR130). A auditoria da edição leva só ids e nomes de campos (U2).
 */
import multipart from '@fastify/multipart';
import { Readable } from 'node:stream';
import { sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { PERFIL_RH, apagarSemErro, opcoesDoMultipart } from '../../nucleo/arquivos';
import {
  SUBPASTAS_RH,
  apagarArquivoRh,
  desfazerEnvio,
  gravarArquivoRh,
  veioArquivo,
  type ResultadoEnvio,
} from './arquivos';
import {
  camposAlterados,
  detalhesU2,
  falhou,
  formatarDataPhp,
  hoje,
  idInserido,
  likeContendo,
  linhas,
  naoEncontrado,
  paginar,
  recusar,
  sucesso,
} from './comum';
import { pode, semPermissao } from './rotasFuncionarios';
import { celulaSegura, linhaCsv, sincronizarAgenda } from './funcionarios';
import {
  ConsultaOpcoes,
  ParamId,
  conferirFuncionario,
  erros,
  leitorDeFormulario,
  opcoesDeFuncionarios,
  teto,
  tetoTexto,
} from './parteB';

const M = RH.MENSAGENS_RH;
const B = RH.MENSAGENS_RH_B;
const L = RH.LIMITES_PARTE_B;

/** As condições do filtro da lista (RHB8), com `hoje` de São Paulo (D10). */
function filtroDaLista(f: RH.FiltroVencimentos, dia: string): SQL {
  const partes: SQL[] = [];
  if (f.busca !== '') {
    const like = likeContendo(f.busca);
    partes.push(sql`(e.full_name LIKE ${like} OR ex.title LIKE ${like})`);
  }
  if (f.tipo !== '') partes.push(sql`ex.type = ${f.tipo}`);
  if (f.status === 'vencido') partes.push(sql`ex.expiry_date < ${dia}`);
  else if (f.status === 'proximo')
    partes.push(
      sql`ex.expiry_date >= ${dia} AND ex.expiry_date <= DATE_ADD(${dia}, INTERVAL ex.alert_days DAY)`,
    );
  else if (f.status === 'valido')
    partes.push(sql`ex.expiry_date > DATE_ADD(${dia}, INTERVAL ex.alert_days DAY)`);
  return partes.length ? sql`WHERE ${sql.join(partes, sql` AND `)}` : sql``;
}

/**
 * O resumo do painel do RH (DR125, tela da parte c): próximos e vencidos de
 * funcionários ativos, pela regra DR101. Só contagens.
 */
export async function resumoDeVencimentos(
  db: Db,
  dia = hoje(),
): Promise<{ proximos: number; vencidos: number }> {
  const [l] = linhas<{ proximos: number; vencidos: number }>(
    await db.execute(sql`
      SELECT SUM(ex.expiry_date >= ${dia} AND ex.expiry_date <= DATE_ADD(${dia}, INTERVAL ex.alert_days DAY)) AS proximos,
             SUM(ex.expiry_date < ${dia}) AS vencidos
        FROM rh_expirations ex JOIN rh_employees e ON e.id = ex.employee_id
       WHERE e.status = 'ativo'`),
  );
  return { proximos: Number(l?.proximos ?? 0), vencidos: Number(l?.vencidos ?? 0) };
}

interface LinhaVencimento {
  id: number;
  employee_id: number;
  type: string;
  title: string;
  description: string | null;
  issue_date: string | null;
  expiry_date: string;
  alert_days: number;
  file_path: string | null;
}

async function lerVencimento(db: Db, id: number): Promise<LinhaVencimento | null> {
  const [l] = linhas<LinhaVencimento>(
    await db.execute(sql`
      SELECT id, employee_id, type, title, description, issue_date, expiry_date, alert_days, file_path
        FROM rh_expirations WHERE id = ${id} LIMIT 1`),
  );
  return l
    ? { ...l, id: Number(l.id), employee_id: Number(l.employee_id), alert_days: Number(l.alert_days) }
    : null;
}

/**
 * As recusas do formulário (RHB12/RHB13; XR114 também na edição). A ordem
 * emissão ≤ vencimento (XR127) só é conferida no cadastro e quando a edição
 * muda uma das duas datas (XR133): o vencimento antigo com a emissão depois,
 * como o PHP grava (PDR125), continua editável no título, no tipo etc.
 */
function conferirEntrada(
  d: RH.VencimentoEntrada,
  gravado: { issue_date: string | null; expiry_date: string } | null = null,
): string[] {
  if (!(d.employee_id > 0) || d.title === '' || !d.expiry_date) return [B.vencimentoObrigatorios];
  const datasMudaram =
    !gravado || (gravado.issue_date ?? null) !== d.issue_date || gravado.expiry_date !== d.expiry_date;
  return erros(
    // ENUM vazio ou fora da lista: o PHP gravava '' (ou dava 500 no modo estrito); o app recusa (XR14).
    d.type === '' ? M.valorInvalido('Tipo') : null,
    teto('Título', d.title, 200),
    tetoTexto('Descrição', d.description),
    !datasMudaram || RH.ordemDoVencimentoValida(d.issue_date, d.expiry_date)
      ? null
      : B.vencimentoEmissaoDepois,
  );
}

export const rotasDosVencimentos: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  const ler = leitorDeFormulario(config);
  await app.register(multipart, opcoesDoMultipart(PERFIL_RH, { quantos: 12, bytesPorCampo: 128 * 1024 }));

  // ---------------------------------------------------------------- lista (RHB7–RHB11)
  app.get(
    '/vencimentos',
    { config: { perm: 'rh:expirations.view' }, schema: { querystring: RH.FiltroVencimentos } },
    async (req) => {
      const dia = hoje();
      const onde = filtroDaLista(req.query, dia);
      const [c] = linhas<{ n: number }>(
        await db.execute(
          sql`SELECT COUNT(*) AS n FROM rh_expirations ex JOIN rh_employees e ON ex.employee_id = e.id ${onde}`,
        ),
      );
      const pag = paginar(Number(c?.n ?? 0), req.query.p);
      const l = linhas<{
        id: number;
        employee_id: number;
        full_name: string;
        type: string;
        title: string;
        expiry_date: string;
        alert_days: number;
        tem: number;
      }>(
        await db.execute(sql`
          SELECT ex.id, ex.employee_id, e.full_name, ex.type, ex.title, ex.expiry_date, ex.alert_days,
                 (ex.file_path IS NOT NULL AND ex.file_path <> '') AS tem
            FROM rh_expirations ex JOIN rh_employees e ON ex.employee_id = e.id
            ${onde}
           ORDER BY ex.expiry_date ASC, ex.id ASC
           LIMIT ${pag.porPagina} OFFSET ${pag.deslocamento}`),
      );
      return {
        itens: l.map((x) => {
          const s = RH.situacaoDoVencimento(x.expiry_date, Number(x.alert_days), dia);
          return {
            id: Number(x.id),
            funcionarioId: Number(x.employee_id),
            funcionario: x.full_name,
            tipo: x.type,
            titulo: x.title,
            vence: x.expiry_date,
            diasAlerta: Number(x.alert_days),
            situacao: s.situacao,
            dias: s.dias,
            temAnexo: Number(x.tem) === 1,
          };
        }),
        paginacao: { total: pag.total, pagina: pag.pagina, paginas: pag.paginas, porPagina: pag.porPagina },
      } satisfies RH.ListaVencimentosResposta;
    },
  );

  // ---------------------------------------------------------------- opções do formulário (RHB12, RHB15)
  app.get(
    '/vencimentos/opcoes',
    {
      config: { perm: ['rh:expirations.create', 'rh:expirations.edit'] },
      schema: { querystring: ConsultaOpcoes },
    },
    async (req, reply) => {
      // A porta da rota do R/index.php (RHB2) somada à da ação.
      if (!(await pode(req, 'expirations.view'))) return semPermissao(reply);
      const v = req.query.id ? await lerVencimento(db, req.query.id) : null;
      return {
        funcionarios: await opcoesDeFuncionarios(db, v?.employee_id ?? null),
      } satisfies RH.OpcoesVencimento;
    },
  );

  // ---------------------------------------------------------------- CSV (RHB18; DR101, DR102)
  app.get(
    '/vencimentos/exportar',
    { config: { perm: { todas: ['rh:expirations.view', 'rh:expirations.export'] } } },
    async (_req, reply) => {
      const [c] = linhas<{ n: number }>(
        await db.execute(
          sql`SELECT COUNT(*) AS n FROM rh_expirations ex JOIN rh_employees e ON ex.employee_id = e.id`,
        ),
      );
      if (Number(c?.n ?? 0) > L.linhasCsvVencimentos)
        return recusar(reply, M.csvGrande(L.linhasCsvVencimentos), 413);
      const dia = hoje();
      const l = linhas<{
        full_name: string;
        type: string;
        title: string;
        issue_date: string | null;
        expiry_date: string;
        alert_days: number;
      }>(
        await db.execute(sql`
        SELECT e.full_name, ex.type, ex.title, ex.issue_date, ex.expiry_date, ex.alert_days
          FROM rh_expirations ex JOIN rh_employees e ON ex.employee_id = e.id
         ORDER BY ex.expiry_date ASC, ex.id ASC
         LIMIT ${L.linhasCsvVencimentos}`),
      );
      const corpo = [`\uFEFF${linhaCsv(RH.CABECALHO_CSV_VENCIMENTOS)}`];
      for (const x of l) {
        const s = RH.situacaoDoVencimento(x.expiry_date, Number(x.alert_days), dia);
        corpo.push(
          linhaCsv([
            celulaSegura(x.full_name),
            celulaSegura(RH.tipoNoCsv(x.type)),
            celulaSegura(x.title),
            formatarDataPhp(x.issue_date),
            formatarDataPhp(x.expiry_date),
            RH.STATUS_CSV_VENCIMENTO[s.situacao],
          ]),
        );
      }
      return reply
        .type('text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${RH.nomeCsvVencimentos(dia)}"`)
        .header('cache-control', 'no-store')
        .header('x-content-type-options', 'nosniff')
        .send(Readable.from([`${corpo.join('\n')}\n`]));
    },
  );

  // ---------------------------------------------------------------- editar (RHB15)
  app.get(
    '/vencimentos/:id',
    {
      config: { perm: { todas: ['rh:expirations.view', 'rh:expirations.edit'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const v = await lerVencimento(db, req.params.id);
      if (!v) return naoEncontrado(reply, B.vencimentoNaoEncontrado);
      const h = linhas<{
        created_at: string;
        old_expiry_date: string;
        new_expiry_date: string;
        nome: string | null;
      }>(
        await db.execute(sql`
          SELECT h.created_at, h.old_expiry_date, h.new_expiry_date, u.name AS nome
            FROM rh_expiration_history h LEFT JOIN users u ON u.id = h.renewed_by
           WHERE h.expiration_id = ${v.id}
           ORDER BY h.created_at DESC, h.id DESC`),
      );
      return {
        id: v.id,
        employee_id: v.employee_id,
        type: v.type,
        title: v.title,
        description: v.description,
        issue_date: v.issue_date,
        expiry_date: v.expiry_date,
        alert_days: v.alert_days,
        temAnexo: !!v.file_path,
        historico: h.map((x) => ({
          quando: x.created_at,
          antiga: x.old_expiry_date,
          nova: x.new_expiry_date,
          por: x.nome,
        })),
      } satisfies RH.VencimentoParaEditar;
    },
  );

  // ---------------------------------------------------------------- gravar (RHB13, RHB14; XR113)
  app.post(
    '/vencimentos',
    { config: { perm: { todas: ['rh:expirations.view', 'rh:expirations.create'] } } },
    async (req, reply) => {
      const lido = await ler(req, reply, RH.VencimentoEntrada, 'file', SUBPASTAS_RH.documentos);
      if ('resposta' in lido) return lido.resposta;
      const { dados: d, form } = lido;
      const ruins = conferirEntrada(d);
      if (ruins.length > 0) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, ruins);
      }
      const f = await conferirFuncionario(db, d.employee_id, null);
      if (f) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, f.mensagem, f.status);
      }
      let env: ResultadoEnvio | null = null;
      if (veioArquivo(form)) {
        env = await gravarArquivoRh(config, form, SUBPASTAS_RH.documentos);
        if (!env.ok) return recusar(reply, M.falhaNoEnvio(env.erro), 422, ['file']);
      }
      const ctx = autenticado(req);
      let id: number;
      try {
        id = await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          const r = await t.execute(sql`
          INSERT INTO rh_expirations (employee_id, type, title, description, issue_date, expiry_date, alert_days, file_path, created_by)
          VALUES (${d.employee_id}, ${d.type}, ${d.title}, ${d.description}, ${d.issue_date}, ${d.expiry_date},
                  ${d.alert_days}, ${env?.ok ? env.token : null}, ${ctx.usuario.id})`);
          const novo = idInserido(r);
          await sincronizarAgenda(
            t,
            novo,
            d.employee_id,
            d.title,
            d.expiry_date!,
            d.description,
            ctx.usuario.id,
          );
          return novo;
        });
      } catch (e) {
        await desfazerEnvio(env);
        return falhou(reply, B.falhaGravacao, req, e);
      }
      await ctx.auditar('create', 'expirations', id, null);
      return sucesso(B.vencimentoCadastrado, { id });
    },
  );

  // ---------------------------------------------------------------- atualizar (RHB16; XR114, U2)
  app.put(
    '/vencimentos/:id',
    {
      config: { perm: { todas: ['rh:expirations.view', 'rh:expirations.edit'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const lido = await ler(req, reply, RH.VencimentoEntrada, 'file', SUBPASTAS_RH.documentos);
      if ('resposta' in lido) return lido.resposta;
      const { dados: d, form } = lido;
      const antigo = await lerVencimento(db, req.params.id);
      if (!antigo) {
        await apagarSemErro(form.arquivo?.temporario);
        return naoEncontrado(reply, B.vencimentoNaoEncontrado);
      }
      const ruins = conferirEntrada(d, antigo);
      if (ruins.length > 0) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, ruins);
      }
      const f = await conferirFuncionario(db, d.employee_id, antigo.employee_id);
      if (f) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, f.mensagem, f.status);
      }
      let env: ResultadoEnvio | null = null;
      if (veioArquivo(form)) {
        env = await gravarArquivoRh(config, form, SUBPASTAS_RH.documentos);
        if (!env.ok) return recusar(reply, M.falhaNoEnvio(env.erro), 422, ['file']);
      }
      const ctx = autenticado(req);
      const arquivo = env?.ok ? env.token : antigo.file_path;
      try {
        await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          if (antigo.expiry_date !== d.expiry_date) {
            await t.execute(sql`
              INSERT INTO rh_expiration_history (expiration_id, old_expiry_date, new_expiry_date, notes, renewed_by)
              VALUES (${antigo.id}, ${antigo.expiry_date}, ${d.expiry_date}, ${B.vencimentoNotaRenovacao}, ${ctx.usuario.id})`);
          }
          await t.execute(sql`
            UPDATE rh_expirations SET employee_id = ${d.employee_id}, type = ${d.type}, title = ${d.title},
                   description = ${d.description}, issue_date = ${d.issue_date}, expiry_date = ${d.expiry_date},
                   alert_days = ${d.alert_days}, file_path = ${arquivo}
             WHERE id = ${antigo.id}`);
          await sincronizarAgenda(
            t,
            antigo.id,
            d.employee_id,
            d.title,
            d.expiry_date!,
            d.description,
            ctx.usuario.id,
          );
        });
      } catch (e) {
        await desfazerEnvio(env);
        return falhou(reply, B.falhaGravacao, req, e);
      }
      if (env?.ok && antigo.file_path) await apagarArquivoRh(config, antigo.file_path);
      // U2: só os NOMES dos campos alterados (o título do conselho leva o número).
      const novo = {
        employee_id: d.employee_id,
        type: d.type,
        title: d.title,
        description: d.description,
        issue_date: d.issue_date,
        expiry_date: d.expiry_date,
        alert_days: d.alert_days,
      };
      const alterados = camposAlterados(antigo as unknown as Record<string, unknown>, novo);
      if (String(arquivo ?? '') !== String(antigo.file_path ?? '')) alterados.push('file_path');
      await ctx.auditar(
        'update',
        'expirations',
        antigo.id,
        detalhesU2(alterados, { employee_id: d.employee_id }),
      );
      return sucesso(B.vencimentoAtualizado);
    },
  );

  // ---------------------------------------------------------------- excluir (RHB17; XR117)
  app.delete(
    '/vencimentos/:id',
    {
      config: { perm: { todas: ['rh:expirations.view', 'rh:expirations.delete'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const v = await lerVencimento(db, req.params.id);
      if (!v) return naoEncontrado(reply, B.vencimentoNaoEncontrado);
      await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        await t.execute(sql`DELETE FROM rh_schedules WHERE expiration_id = ${v.id}`);
        await t.execute(sql`DELETE FROM rh_expirations WHERE id = ${v.id}`);
      });
      if (v.file_path) await apagarArquivoRh(config, v.file_path);
      await autenticado(req).auditar('delete', 'expirations', v.id, null);
      return sucesso(B.vencimentoExcluido);
    },
  );
};
