/**
 * Rotas dos aniversariantes — {BASE_PATH}/api/rh/aniversariantes e
 * /api/rh/config/aniversariantes (docs/porte-rh-parte-c.md §3.1; RHC78–RHC81,
 * XR229): a lista do mês, a foto pela rota autenticada, o cartaz no motor do
 * papel (CSP com nonce, foto embutida) e a configuração da aba
 * "Aniversariantes (A4)" da Administração.
 */
import { randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { sanitizarHtml, type OpcoesPapel } from '@unificar/documentos';
import { Aparencia, MENSAGENS_INTRANET, RH } from '@unificar/shared';
import { sql } from 'drizzle-orm';
import { autenticado } from '../../contextos/autenticado';
import {
  PERFIL_RH,
  caminhoDoToken,
  enviarArquivoDoDisco,
  mimeReal,
  raizesDaConfig,
} from '../../nucleo/arquivos';
import { layoutComPartesDoBanco } from '../../nucleo/documentos/carga';
import { layoutLeveOuPadrao, layoutsAtivos } from '../../nucleo/documentos/layouts';
import { ambienteDoPapel, enviarPapel, hojeBr, novoNonce } from '../../nucleo/documentos/pagina';
import { nomeDaMarca } from '../../nucleo/marca';
import { Recusa, papelDaTela, reservarCarga } from '../intranet/papel';
import { hoje, linhas, recusar, sucesso } from './comum';
import {
  LAYOUT_MINIMO,
  MENSAGENS_ANIVERSARIOS as MA,
  aniversariantesDoMes,
  conteudoDoCartaz,
  FotosDoCartazGrandesDemais,
  daTela,
  efetiva,
  gravarConfigCartaz,
  lerConfigCartaz,
  paraTela,
  corpoDoVisual,
  cssDoVisual,
  cssPadrao,
  itemPadrao,
  type ConfigCartaz,
} from './aniversariantes';
import { opcoesDeDepartamento } from './parteC';
import { lerValoresMarca } from '../../nucleo/aparencia/marca';
import { lerConfiguracao, tabelaDeConfiguracoes } from '../../nucleo/settings';

const Consulta = z.object({
  mes: z.string().max(10).optional().default(''),
  ano: z.string().max(10).optional().default(''),
  departamento: z.string().max(12).optional().default(''),
  pdf: z.string().max(5).optional().default(''),
});

/** Mês inválido → o atual; ano vazio ou até 1900 → o atual (BirthdayController::index, render). */
function filtro(q: { mes: string; ano: string; departamento: string }) {
  const [anoHoje, mesHoje] = hoje().split('-').map(Number) as [number, number];
  const mes = Number.parseInt(q.mes, 10);
  const ano = Number.parseInt(q.ano, 10);
  const dep = Number.parseInt(q.departamento, 10);
  return {
    mes: mes >= 1 && mes <= 12 ? mes : mesHoje,
    ano: ano > 1900 ? ano : anoHoje,
    departamento: dep > 0 ? dep : 0,
  };
}

/**
 * A prévia (carga1-06): UMA por pessoa (a chave é a conta; cada pedido
 * sobrescreve a anterior), por 5 minutos, com o código sorteado guardado
 * junto (o GET confere). O Redis do VPS não descarta chave (noeviction):
 * prévias sem limite enchiam a memória e derrubavam o login.
 */
const PREVIA_SEGUNDOS = 300;
/** Teto do que a prévia guarda (o JSON do formulário), bem abaixo do corpo de 1 MiB. */
export const TETO_PREVIA_BYTES = 256 * 1024;
const chavePrevia = (dono: number) => `rh:cartaz:previa:${dono}`;

/** Texto do app: a prévia passou do teto (carga1-06). */
export const MENSAGEM_PREVIA_GRANDE = 'A pré-visualização ficou grande demais. Reduza o texto ou o CSS.';

const CorpoPrevia = RH.ConfiguracaoCartaz.extend({
  mes: z.coerce.number().int().optional(),
  ano: z.coerce.number().int().optional(),
  departamento: z.coerce.number().int().nonnegative().optional(),
});

export const rotasDosAniversariantes: FastifyPluginAsyncZod = async (app) => {
  const { config, redis } = app.deps;
  const { db } = app.deps.banco;
  const raizes = raizesDaConfig(config);
  const tabela = tabelaDeConfiguracoes(config);

  // ------------------------------------------------------------------ lista (RHC78)
  app.get(
    '/aniversariantes',
    { config: { perm: 'rh:birthdays.view' }, schema: { querystring: Consulta } },
    async (req) => {
      const f = filtro(req.query);
      const rows = await aniversariantesDoMes(db, f.mes, f.departamento, 'day');
      const [, mesHoje, diaHoje] = hoje().split('-').map(Number) as [number, number, number];
      return {
        ...f,
        nomeDoMes: RH.MESES_RH[f.mes],
        hoje: { dia: diaHoje, mes: mesHoje },
        departamentos: await opcoesDeDepartamento(db, null),
        itens: rows.map((r): RH.Aniversariante => ({
          id: r.id,
          nome: r.full_name,
          dia: r.birth_day,
          // Como a lista do PHP (birthdays/index.php): o ano pedido menos o do
          // nascimento, negativo num ano anterior (revisão 2, fid2-05).
          idade: f.ano - r.birth_year,
          cargo: r.position_title,
          departamento: r.department_name,
          foto: !!r.photo,
        })),
      };
    },
  );

  // ------------------------------------------------------------------ foto (XR229)
  app.get(
    '/aniversariantes/:id/foto',
    {
      config: { perm: 'rh:birthdays.view' },
      schema: { params: z.object({ id: z.coerce.number().int().positive().max(4294967295) }) },
    },
    async (req, reply) => {
      const texto = (s: number, m: string) => reply.code(s).type('text/plain; charset=utf-8').send(m);
      const [f] = linhas<{ photo: string | null }>(
        await db.execute(sql`
          SELECT photo FROM rh_employees
           WHERE id = ${req.params.id} AND status = 'ativo' AND anonymized_at IS NULL LIMIT 1`),
      );
      if (!f?.photo) return texto(404, 'Arquivo não encontrado.');
      const real = await caminhoDoToken(PERFIL_RH, raizes, f.photo);
      if (!real) return texto(404, 'Arquivo não disponível.');
      const mime = await mimeReal(real);
      if (mime !== 'image/jpeg' && mime !== 'image/png') return texto(404, 'Arquivo não disponível.');
      return enviarArquivoDoDisco(reply, real, {
        nome: 'foto',
        mime,
        disposicao: 'inline',
        naoAcessivel: 'Arquivo não disponível.',
      });
    },
  );

  /** Monta e envia o cartaz (o render do BirthdayPoster no motor do papel). */
  async function enviarCartaz(
    req: FastifyRequest,
    reply: FastifyReply,
    c: ConfigCartaz,
    f: { mes: number; ano: number; departamento: number },
    autoimpressao: boolean,
  ): Promise<FastifyReply> {
    const ctx = autenticado(req);
    const efetivo = await efetiva(db, c);
    const org = await nomeDaMarca(db, config.APP_NAME, ctx.sessao.hospitalId);
    let cartaz: Awaited<ReturnType<typeof conteudoDoCartaz>>;
    try {
      // carga2-04: as fotos medidas pelo tamanho dos arquivos, antes de lidas.
      cartaz = await conteudoDoCartaz(
        db,
        efetivo,
        f.mes,
        f.ano,
        f.departamento,
        org,
        raizes,
        req.server.cargaDocumentos.o.papelMaxBytes,
      );
    } catch (e) {
      if (e instanceof FotosDoCartazGrandesDemais) {
        req.log.warn('cartaz recusado: fotos acima do teto do papel');
        return recusar(reply, MENSAGENS_INTRANET.papelGrandeDemais, 422);
      }
      throw e;
    }
    const leve = await layoutLeveOuPadrao(db, efetivo.layout_id);
    const layout = leve
      ? await layoutComPartesDoBanco(db, req.server.cargaDocumentos.cache, leve)
      : LAYOUT_MINIMO;
    const opcoes: OpcoesPapel = {
      titulo: cartaz.tituloTexto,
      layout,
      conteudoHtml: cartaz.html,
      meta: {
        title: cartaz.tituloTexto,
        author: ctx.usuario.name || 'RH',
        date: hojeBr(),
        version: 1,
        sector: 'Recursos Humanos',
        subtitle: `Aniversariantes de ${RH.MESES_RH[f.mes]}/${f.ano}`,
      },
      autoimpressao,
      cssExtra: cartaz.css,
    };
    try {
      const chave = `pessoa:${ctx.usuario.id}`;
      const reservado = await reservarCarga(req, reply, chave, Buffer.byteLength(cartaz.html));
      const nonce = novoNonce();
      const amb = await ambienteDoPapel(app.deps, ctx.sessao.hospitalId, { nonce });
      return enviarPapel(reply, config, await papelDaTela(req, reply, chave, opcoes, amb, reservado), nonce);
    } catch (e) {
      if (e instanceof Recusa) return recusar(reply, e.message, e.status);
      throw e;
    }
  }

  // ------------------------------------------------------------------ cartaz (RHC79)
  app.get(
    '/aniversariantes/cartaz',
    {
      config: { perm: { todas: ['rh:birthdays.view', 'rh:birthdays.export'] } },
      schema: { querystring: Consulta },
    },
    async (req, reply) => {
      const f = filtro(req.query);
      // XRI203: sem "old" (C/BirthdayController.php:53 passa old = null).
      await autenticado(req).auditar('export', 'birthdays', null, {
        new: { month: f.mes, year: f.ano },
      });
      return enviarCartaz(req, reply, await lerConfigCartaz(db), f, req.query.pdf === '1');
    },
  );

  // ------------------------------------------------------------------ configuração (RHC80, RHC81)
  app.get('/config/aniversariantes', { config: { perm: 'rh:birthdays.configure' } }, async () => {
    const c = await lerConfigCartaz(db);
    const { valores } = await lerValoresMarca(db, null);
    const impressao = await lerConfiguracao(db, 'print.primary');
    const destaque = Aparencia.resolverToken('birthday', 'primary', c.accent, {
      valores,
      lerSetting: (k) => (k === 'print.primary' ? impressao : undefined),
    });
    return {
      config: paraTela(c),
      padroes: RH.PADROES_VISUAIS_CARTAZ,
      gerado: { itemHtml: corpoDoVisual(c), css: cssDoVisual(c, destaque) },
      // O "Restaurar template de exemplo" do modo avançado (BirthdayPoster::defaultItemHtml/defaultCss).
      exemplo: { itemHtml: itemPadrao(), css: cssPadrao(valores.primary) },
      layouts: (await layoutsAtivos(db, 'page')).map((l) => ({ id: Number(l.id), rotulo: l.name })),
    };
  });

  app.put(
    '/config/aniversariantes',
    { config: { perm: 'rh:birthdays.configure' }, schema: { body: RH.ConfiguracaoCartaz } },
    async (req) => {
      await gravarConfigCartaz(db, daTela(await lerConfigCartaz(db), req.body), tabela);
      await autenticado(req).auditar('configure', 'birthdays', null);
      return sucesso(MA.salvo);
    },
  );

  // A prévia (o "preview" do PHP: POST sem gravar, aberto no quadro). O papel
  // só abre num <iframe> por GET (a CSP do app não aceita o HTML do papel
  // escrito pela tela), e o GET não leva o token CSRF: a tela manda os
  // valores do formulário por POST, recebe um código de uso curto (5 min,
  // preso à pessoa) e abre o papel com ele. Nada é gravado em settings.
  app.post(
    '/config/aniversariantes/previa',
    { config: { perm: 'rh:birthdays.configure' }, schema: { body: CorpoPrevia } },
    async (req, reply) => {
      const codigo = randomBytes(24).toString('base64url');
      const dono = autenticado(req).usuario.id;
      const valor = JSON.stringify({ codigo, corpo: req.body });
      if (Buffer.byteLength(valor, 'utf8') > TETO_PREVIA_BYTES) {
        return recusar(reply, MENSAGEM_PREVIA_GRANDE, 413);
      }
      await redis.set(chavePrevia(dono), valor, 'EX', PREVIA_SEGUNDOS);
      return { previa: codigo } satisfies RH.PreviaCartaz;
    },
  );

  app.get(
    '/config/aniversariantes/previa/:codigo',
    {
      config: { perm: 'rh:birthdays.configure' },
      schema: { params: z.object({ codigo: z.string().regex(/^[A-Za-z0-9_-]{22,64}$/) }) },
    },
    async (req, reply) => {
      const guardado = await redis.get(chavePrevia(autenticado(req).usuario.id));
      let lido: { codigo?: unknown; corpo?: unknown } | null;
      try {
        lido = guardado ? (JSON.parse(guardado) as { codigo?: unknown; corpo?: unknown }) : null;
      } catch {
        lido = null;
      }
      const corpo = CorpoPrevia.safeParse(lido?.corpo);
      if (!lido || lido.codigo !== req.params.codigo || !corpo.success) {
        return reply
          .code(404)
          .type('text/plain; charset=utf-8')
          .send('A pré-visualização expirou. Mexa no formulário para gerar outra.');
      }
      const b = corpo.data;
      const f = filtro({
        mes: String(b.mes ?? ''),
        ano: String(b.ano ?? ''),
        departamento: String(b.departamento ?? ''),
      });
      // Sem gravar: os valores do formulário com o HTML sanitizado como no save.
      const c = daTela(await lerConfigCartaz(db), b);
      return enviarCartaz(
        req,
        reply,
        { ...c, intro_html: sanitizarHtml(c.intro_html), item_html: sanitizarHtml(c.item_html) },
        f,
        false,
      );
    },
  );

  app.post(
    '/config/aniversariantes/avancado',
    { config: { perm: 'rh:birthdays.configure' }, schema: { body: RH.ConfiguracaoCartaz } },
    async (req) => {
      const c = daTela(await lerConfigCartaz(db), { ...req.body, modo: 'visual' });
      const gerada = await efetiva(db, c);
      await gravarConfigCartaz(db, { ...gerada, mode: 'avancado' }, tabela);
      // XRI203: sem "old" (C/BirthdayController.php:156).
      await autenticado(req).auditar('configure', 'birthdays', null, {
        new: { mode: 'avancado' },
      });
      return sucesso(MA.avancado);
    },
  );

  app.post(
    '/config/aniversariantes/restaurar-visual',
    { config: { perm: 'rh:birthdays.configure' } },
    async () => {
      const c = await lerConfigCartaz(db);
      await gravarConfigCartaz(db, { ...c, ...RH.PADROES_VISUAIS_CARTAZ, mode: 'visual' }, tabela);
      return sucesso(MA.restaurado);
    },
  );
};
