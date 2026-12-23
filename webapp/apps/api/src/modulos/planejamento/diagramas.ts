/**
 * Diagramas — porte de pages/diagrams.php (docs/porte-planejamento.md,
 * PL108–PL134): lista com miniaturas, criar (em branco ou de modelo), ver,
 * salvar o desenho com versões, propriedades, excluir, versões e restaurar,
 * exportar SVG/JSON e salvar como modelo. A validação, o texto canônico, a
 * miniatura e o SVG vêm do pacote @unificar/diagramas (o mesmo código do
 * navegador), conferido byte a byte contra o PHP.
 *
 * Privacidade (PL108): privado só para o autor e quem tem diagrams.delete;
 * inexistente → 404 "Diagrama não encontrado.", privado → 403 "Este
 * diagrama é privado.", em todas as rotas daqui.
 *
 * Divergências aplicadas aqui: XPL4 (falha ao gravar sem a mensagem do
 * banco), XPL5 (versão-base e chave única → 409), XPL10 (salvar como modelo
 * com os limites dos modelos), XPL14 (nome do arquivo). O corpo do desenho
 * é lido cru, até 2 097 152 bytes (teto próprio da rota, 413 com a mensagem
 * do PHP), e decodificado como o json_decode do PHP: UTF-8 inválido e mais de
 * 31 níveis → 400 "JSON inválido.".
 */
import { Transform, pipeline } from 'node:stream';
import { and, asc, desc, eq, inArray, isNull, like, max, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyError, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod, ZodTypeProvider } from 'fastify-type-provider-zod';
import { planDiagramVersions, planDiagrams, planPlans, planTemplates, users, type Db } from '@unificar/db';
import {
  ArrayPhp,
  DIAGRAMA_MAX_BYTES,
  MODELO_MAX_ARESTAS,
  MODELO_MAX_BYTES,
  MODELO_MAX_NOS,
  MAX_ARESTAS,
  MAX_NOS,
  PROFUNDIDADE_DIAGRAMA,
  bytesUtf8,
  codificarDiagrama,
  codificarDiagramaBonito,
  decodificarDiagrama,
  decodificarJson,
  decodificarJsonBytes,
  deJs,
  diagramaEmBranco,
  ehArray,
  idDiagrama,
  intPhp,
  linhaDiagrama,
  mbSubstr,
  nomeArquivoServidor,
  svgDoDiagrama,
  textoDiagrama,
  trimPhp,
  validarDiagrama,
} from '@unificar/diagramas';
import { ErroApi, ParamId, Planejamento as P } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { traduzirEnderecoAntigo } from '../../nucleo/tradutor';
import { cargaDeDiagramas, novoOrcamento, type VagaPesada } from './cargaDiagramas';
import {
  agora,
  col,
  idOuNulo,
  L,
  M,
  ouNulo,
  pode,
  profundidadeMaiorQue,
  Recusa,
  responderRecusa,
  usuarioId,
} from './comum';

const TIPOS = Object.keys(P.ROTULOS_TIPO_DIAGRAMA);
const erros = {
  400: ErroApi,
  403: ErroApi,
  404: ErroApi,
  409: ErroApi,
  413: ErroApi,
  422: ErroApi,
  429: ErroApi,
  500: ErroApi,
  503: ErroApi,
} as const;

/**
 * XPL31: sem vaga para o trabalho pesado — 429 (a mesma pessoa) ou 503 (o processo), com
 * Retry-After. vc-carga-01: o 429 diz o que segura a vaga da pessoa — outro diagrama grande ou
 * outro salvamento (abaixo do limiar, que também ocupa a vaga dela, XPL36).
 */
function semVaga(vaga: VagaPesada): Recusa | null {
  if (vaga === 'pessoa') return new Recusa(429, 'ocupado', M.diagramaPesadoEmAndamento);
  if (vaga === 'salvamento') return new Recusa(429, 'ocupado', M.salvamentoEmAndamento);
  if (vaga === 'processo') return new Recusa(503, 'ocupado', M.diagramasPesadosOcupado);
  return null;
}

/**
 * carga2-03 (revisão): os bytes do corpo de fato lidos, por pedido. O "Salvar como modelo" decide
 * se é trabalho pesado por eles, não pelo Content-Length — sem o cabeçalho (corpo em pedaços,
 * `Transfer-Encoding: chunked`) ele valia 0 e o teto do processo nunca recusava.
 */
const BYTES_LIDOS = new WeakMap<FastifyRequest, number>();

/** preParsing: conta os bytes que passam para o leitor do Fastify (o limite do corpo continua o dele). */
function contarBytesLidos(req: FastifyRequest, corpo: NodeJS.ReadableStream): Transform {
  let lidos = 0;
  BYTES_LIDOS.set(req, 0);
  const contador = new Transform({
    transform(pedaco: Buffer, _codificacao, feito) {
      lidos += pedaco.length;
      BYTES_LIDOS.set(req, lidos);
      feito(null, pedaco);
    },
  });
  pipeline(corpo, contador, () => undefined);
  return contador;
}

/** UTF-16 sem par num texto: o json_decode do PHP recusa o JSON inteiro (decodificarJson também). */
const SURROGATO_SEM_PAR = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/**
 * carga2-03 (revisão): o que a validação certamente mantém do desenho mandado ao "Salvar como
 * modelo", contado no JSON já lido pelo Fastify — antes do trabalho de decodificar como o PHP,
 * validar e codificar (no corpo de 528 KB, 0,2 a 0,5 s de laço). Os nós: os objetos, até 2 000
 * (a conta exata da validação). As conexões: as que ligam ids de texto válidos desses nós, até
 * 4 000 — um limite inferior (as que apontam para ids gerados ou números ficam de fora), então
 * passar do teto aqui é passar do teto na validação. Só vale quando o PHP decodificaria esse
 * mesmo JSON: com mais níveis que o json_decode aceita ou UTF-16 sem par, o PHP usa o desenho
 * gravado — aqui, null (sem contagem prévia).
 */
export function contagemPreviaDoModelo(dados: unknown): { nos: number; arestas: number } | null {
  if (dados === undefined || dados === null || profundidadeMaiorQue(dados, PROFUNDIDADE_DIAGRAMA + 1)) {
    return null;
  }
  const pilha: unknown[] = [dados];
  while (pilha.length > 0) {
    const atual = pilha.pop();
    if (typeof atual === 'string') {
      if (SURROGATO_SEM_PAR.test(atual)) return null;
    } else if (atual !== null && typeof atual === 'object') {
      for (const [chave, filho] of Object.entries(atual as Record<string, unknown>)) {
        if (SURROGATO_SEM_PAR.test(chave)) return null;
        pilha.push(filho);
      }
    }
  }
  const valores = (v: unknown): unknown[] =>
    Array.isArray(v) ? v : v !== null && typeof v === 'object' ? Object.values(v) : [];
  const ehObjeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object';
  const d = ehObjeto(dados) && !Array.isArray(dados) ? dados : {};
  const nos = valores(d.nodes).filter(ehObjeto).slice(0, MAX_NOS);
  const ids = new Set<string>();
  for (const n of nos) {
    const id = typeof n.id === 'string' ? idDiagrama(n.id) : '';
    if (id !== '') ids.add(id);
  }
  const ligado = (v: unknown): boolean => typeof v === 'string' && ids.has(idDiagrama(v));
  let arestas = 0;
  for (const e of valores(d.edges)) {
    if (arestas >= MAX_ARESTAS) break;
    if (ehObjeto(e) && ligado(e.from) && ligado(e.to)) arestas++;
  }
  return { nos: nos.length, arestas };
}

/** O mapa de nomes do PHP (diagrams.php:423): só SIPOC e Organograma batem com as sementes (PDP6). */
const TIPO_POR_NOME: Record<string, P.TipoDiagrama> = {
  Fluxograma: 'flowchart',
  'Mapa de processo': 'process_map',
  SIPOC: 'process_map',
  SWOT: 'swot',
  Organograma: 'org_chart',
};

interface DiagramaLinha {
  id: number;
  title: string;
  description: string | null;
  kind: P.TipoDiagrama;
  data: string;
  planId: number | null;
  isPublic: boolean;
  currentVersion: number;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
  creatorName: string | null;
  updaterName: string | null;
  planTitle: string | null;
}

/** pdg_find: diagrama não excluído com os nomes e o título do plano. */
async function acharDiagrama(db: Db, id: number): Promise<DiagramaLinha | null> {
  if (id <= 0) return null;
  const d = planDiagrams;
  const [r] = await db
    .select({
      id: d.id,
      title: d.title,
      description: d.description,
      kind: d.kind,
      data: d.data,
      planId: d.planId,
      isPublic: d.isPublic,
      currentVersion: d.currentVersion,
      createdBy: d.createdBy,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      creatorName: sql<string | null>`(SELECT name FROM users WHERE id = ${col(d.createdBy)})`,
      updaterName: sql<string | null>`(SELECT name FROM users WHERE id = ${col(d.updatedBy)})`,
      planTitle: sql<string | null>`(SELECT title FROM plan_plans WHERE id = ${col(d.planId)})`,
    })
    .from(d)
    .where(and(eq(d.id, id), isNull(d.deletedAt)))
    .limit(1);
  return r ?? null;
}

/** pdg_load_or_fail: 404 sem o diagrama; 403 privado de outra pessoa sem diagrams.delete. */
async function diagramaVisivel(
  req: Parameters<typeof autenticado>[0],
  db: Db,
  id: number,
): Promise<DiagramaLinha> {
  const d = await acharDiagrama(db, id);
  if (!d) throw new Recusa(404, 'nao_encontrado', M.diagramaNaoEncontrado);
  if (!d.isPublic && usuarioId(req) !== (d.createdBy ?? 0) && !(await pode(req, 'diagrams.delete'))) {
    throw new Recusa(403, 'privado', M.diagramaPrivado);
  }
  return d;
}

async function planoExiste(db: Db, id: number | null): Promise<number | null> {
  if (!id || id <= 0) return null;
  const [p] = await db
    .select({ id: planPlans.id })
    .from(planPlans)
    .where(and(eq(planPlans.id, id), isNull(planPlans.deletedAt)))
    .limit(1);
  return p ? p.id : null;
}

/** pdg_add_version. */
async function gravarVersao(
  db: Db,
  diagramaId: number,
  versao: number,
  titulo: string,
  json: string,
  nota: string | null,
  uid: number,
) {
  await db.insert(planDiagramVersions).values({
    diagramId: diagramaId,
    version: versao,
    title: mbSubstr(titulo, L.tituloDiagrama),
    data: json,
    note: nota !== null && nota !== '' ? mbSubstr(nota, L.notaVersao) : null,
    createdBy: uid || null,
  });
}

/**
 * O erro do mysql2 por baixo do DrizzleQueryError (que o embrulha em `cause`): o código e o
 * número do MariaDB, para decidir a resposta e para o log — nunca a mensagem, que pode trazer
 * dados (XPL4).
 */
function erroDoBanco(e: unknown): { code?: string; errno?: number } {
  let atual: unknown = e;
  for (let i = 0; i < 4 && typeof atual === 'object' && atual !== null; i++) {
    const x = atual as { code?: unknown; errno?: unknown; cause?: unknown };
    if (typeof x.errno === 'number') {
      return { errno: x.errno, ...(typeof x.code === 'string' ? { code: x.code } : {}) };
    }
    atual = x.cause;
  }
  return {};
}

const ehChaveRepetida = (e: unknown): boolean => erroDoBanco(e).errno === 1062;

/** O desenho salvo (PL125): cru, como o PHP recebe. */
interface CorpoCru {
  bruto: Buffer;
}

/**
 * XPL12: os links relativos dos nós (`index.php…`, `?…`, `./…`) resolvidos
 * contra a base antiga (`/index.php`); os que apontam para o index.php
 * passam pelo tradutor (null = sem tela equivalente: a tela leva ao
 * Início). `http(s)://`, `mailto:` e `/…` ficam como estão (fora do mapa).
 */
export function linksDosNos(
  d: { nodes: readonly { link?: string }[] },
  traduzir: (query: string) => string | null,
): Record<string, string | null> {
  const mapa: Record<string, string | null> = {};
  for (const n of d.nodes) {
    const link = n.link;
    if (!link || link in mapa) continue;
    if (!/^(index\.php|\?|\.\/)/i.test(link)) continue;
    let alvo: URL;
    try {
      alvo = new URL(link, 'http://portal.invalido/index.php');
    } catch {
      mapa[link] = null;
      continue;
    }
    if (alvo.pathname.toLowerCase() === '/index.php') {
      mapa[link] = traduzir(alvo.search.replace(/^\?/, ''));
      continue;
    }
    // seg2-03: um caminho normalizado que começa com // (`.//host/x`, `./\\host/x`,
    // `index.php/..//host/x`) viraria um endereço de protocolo relativo — o navegador sairia do
    // portal, contornando o filtro do linkDiagrama. Fica sem tela equivalente (vai ao Início).
    mapa[link] = alvo.pathname.startsWith('//') ? null : `${alvo.pathname}${alvo.search}${alvo.hash}`;
  }
  return mapa;
}

export const rotasDosDiagramas: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;
  const carga = cargaDeDiagramas(app.deps);
  // a recusa de lotação leva o Retry-After (o cliente tenta de novo em 5 s)
  app.addHook('onSend', async (_req, reply, corpo) => {
    if (reply.statusCode === 429 || reply.statusCode === 503) reply.header('retry-after', '5');
    return corpo;
  });
  // O tradutor precisa da lista de módulos; importada na hora do pedido (a
  // lista importa este arquivo: na carga, ela ainda não existe).
  const traduzirLinks = async (dados: { nodes: readonly { link?: string }[] }) => {
    const { MODULOS } = await import('../index');
    return linksDosNos(
      dados,
      (q) =>
        traduzirEnderecoAntigo(q, { basePath: app.deps.config.BASE_PATH, modulos: MODULOS })?.caminho ?? null,
    );
  };

  // ---- lista (PL109, PL110)
  app.get(
    '/diagramas',
    {
      config: { perm: 'planejamento:diagrams.view' },
      schema: { querystring: P.ConsultaListaDiagramas, response: { 200: P.ListaDiagramasResposta } },
    },
    async (req) => {
      const uid = usuarioId(req);
      const d = planDiagrams;
      const tipo = TIPOS.includes(req.query.tipo ?? '') ? req.query.tipo! : '';
      const q = mbSubstr(trimPhp(req.query.busca ?? ''), L.buscaDiagramas);
      const escopo = req.query.escopo === 'mine' ? 'mine' : 'all';
      const plano = intPhp(deJs(req.query.plano ?? ''));
      const conds: SQL[] = [isNull(d.deletedAt)];
      const verTodos = await pode(req, 'diagrams.delete');
      if (!verTodos) conds.push(or(eq(d.isPublic, true), eq(d.createdBy, uid))!);
      if (escopo === 'mine') conds.push(eq(d.createdBy, uid));
      if (tipo !== '') conds.push(eq(d.kind, tipo as P.TipoDiagrama));
      if (q !== '') conds.push(or(like(d.title, `%${q}%`), like(d.description, `%${q}%`))!);
      if (plano > 0) conds.push(eq(d.planId, plano));
      const linhas = await db
        .select({
          id: d.id,
          titulo: d.title,
          descricao: d.description,
          tipo: d.kind,
          publico: d.isPublic,
          versao: d.currentVersion,
          planoId: d.planId,
          planoTitulo: sql<string | null>`(SELECT title FROM plan_plans p WHERE p.id = ${col(d.planId)})`,
          autor: sql<string | null>`(SELECT name FROM users c WHERE c.id = ${col(d.createdBy)})`,
          atualizadoEm: d.updatedAt,
          miniatura: d.thumbnailSvg,
        })
        .from(d)
        .where(and(...conds))
        .orderBy(desc(d.updatedAt))
        .limit(L.listaDiagramas);
      // miniaturas ainda não gravadas: até 40, feitas na hora, sem gravar (PL110).
      // seg1-02/carga1-02: a que já se sabe grande demais nesta versão não é lida nem
      // refeita (sai o ícone, como no PHP), e as outras param no orçamento de tempo
      // do pedido (XPL31): o resto sai com o ícone e é tentado na próxima abertura.
      const versaoDe = new Map(linhas.map((l) => [l.id, l.versao]));
      const faltando = linhas
        .filter((l) => (l.miniatura ?? '') === '')
        .map((l) => l.id)
        .slice(0, L.miniaturasNaHora)
        .filter((id) => !carga.grandes.tem(id, versaoDe.get(id) ?? 0));
      const tardias = new Map<number, string>();
      const inicio = performance.now();
      for (const id of faltando) {
        if (performance.now() - inicio > L.orcamentoMiniaturasMs) break;
        const [r] = await db.select({ data: d.data }).from(d).where(eq(d.id, id)).limit(1);
        if (r) tardias.set(id, carga.miniatura(decodificarDiagrama(r.data), id, versaoDe.get(id) ?? 0) ?? '');
      }
      const [criar, editar, excluir] = await Promise.all([
        pode(req, 'diagrams.create'),
        pode(req, 'diagrams.edit'),
        Promise.resolve(verTodos),
      ]);
      return {
        diagramas: linhas.map((l) => {
          const m = (l.miniatura ?? '') !== '' ? l.miniatura : (tardias.get(l.id) ?? '');
          return { ...l, miniatura: m !== '' ? m : null };
        }),
        pode: { criar, editar, excluir },
      };
    },
  );

  // ---- modelos e planos para o "Novo diagrama" (PL111)
  app.get(
    '/diagramas/modelos',
    {
      config: { perm: 'planejamento:diagrams.create', permPagina: 'planejamento:diagrams.view' },
      schema: { response: { 200: P.ModelosDiagramaResposta } },
    },
    async () => {
      const t = planTemplates;
      const orcamento = novoOrcamento();
      const modelos = await db
        .select({ id: t.id, nome: t.name, descricao: t.description, icone: t.icon, data: t.data })
        .from(t)
        .where(and(eq(t.kind, 'diagram'), eq(t.active, true)))
        .orderBy(asc(t.sortOrder), asc(t.name));
      const planos = await db
        .select({ id: planPlans.id, titulo: planPlans.title })
        .from(planPlans)
        .where(and(isNull(planPlans.deletedAt), inArray(planPlans.status, ['draft', 'active'])))
        .orderBy(asc(planPlans.title))
        .limit(L.planosNoSelect);
      return {
        modelos: modelos.map((m) => ({
          id: m.id,
          nome: m.nome,
          descricao: m.descricao,
          icone: m.icone,
          // carga2-01 (XPL35): da memória, com o piso e o teto de 256 KB, dentro do orçamento
          miniatura: carga.miniaturaDeModelo(
            `novo:${m.id}`,
            m.data,
            () => decodificarDiagrama(m.data),
            { thumb: true, links: false, id: `tpl${m.id}` },
            orcamento,
          ),
          tipoSugerido: TIPO_POR_NOME[m.nome] ?? null,
        })),
        planos,
      };
    },
  );

  // ---- criar (PL112)
  app.post(
    '/diagramas',
    {
      config: { perm: 'planejamento:diagrams.create', permPagina: 'planejamento:diagrams.view' },
      schema: { body: P.NovoDiagramaEntrada, response: { 200: P.CriadoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const uid = usuarioId(req);
        const b = req.body;
        let titulo = linhaDiagrama(b.titulo ?? '', L.tituloDiagrama);
        const tipo = (TIPOS.includes(b.tipo ?? '') ? b.tipo : 'flowchart') as P.TipoDiagrama;
        const descricao = trimPhp(textoDiagrama(b.descricao ?? '', L.descricaoDiagrama));
        const idModelo = idOuNulo(b.modeloId);
        const t = planTemplates;
        const [modelo] = idModelo
          ? await db
              .select({ id: t.id, name: t.name, data: t.data })
              .from(t)
              .where(and(eq(t.id, idModelo), eq(t.kind, 'diagram'), eq(t.active, true)))
              .limit(1)
          : [];
        if (idModelo && !modelo) throw new Recusa(404, 'nao_encontrado', M.modeloNaoEncontradoOuInativo);
        if (titulo === '') titulo = modelo ? modelo.name : M.tituloPadraoDiagrama;
        const plano = await planoExiste(db, idOuNulo(b.planoId));
        const dados = modelo ? decodificarDiagrama(modelo.data) : diagramaEmBranco();
        const json = codificarDiagrama(dados);
        const novo = await db.transaction(async (tx) => {
          const t2 = tx as unknown as Db;
          const [r] = await t2.insert(planDiagrams).values({
            title: titulo,
            description: descricao !== '' ? descricao : null,
            kind: tipo,
            data: json,
            thumbnailSvg: null,
            planId: plano,
            templateId: modelo ? modelo.id : null,
            isPublic: Boolean(b.publico),
            currentVersion: 1,
            createdBy: uid || null,
            updatedBy: uid || null,
          });
          await t2
            .update(planDiagrams)
            .set({ thumbnailSvg: carga.miniatura(dados, r.insertId, 1) })
            .where(eq(planDiagrams.id, r.insertId));
          await gravarVersao(
            t2,
            r.insertId,
            1,
            titulo,
            json,
            modelo ? M.notaCriadoDoModelo(modelo.name) : M.notaCriadoEmBranco,
            uid,
          );
          return r.insertId;
        });
        carga.canonicos.guardar(novo, 1);
        await autenticado(req).auditar('planejamento.diagram_create', 'plan_diagrams', novo, {
          title: titulo,
          kind: tipo,
          template_id: modelo ? modelo.id : null,
        });
        return { id: novo, tipo: 'sucesso' as const, mensagem: M.diagramaCriado };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- ver (PL131) e abrir no editor (PL135)
  app.get(
    '/diagramas/:id',
    {
      config: { perm: 'planejamento:diagrams.view' },
      schema: { params: ParamId, response: { 200: P.DetalheDiagramaResposta, 403: ErroApi, 404: ErroApi } },
    },
    async (req, reply) => {
      try {
        const d = await diagramaVisivel(req, db, req.params.id);
        const [editar, exportar, excluir, criarModelo, atualizarModelo] = await Promise.all([
          pode(req, 'diagrams.edit'),
          pode(req, 'diagrams.export'),
          pode(req, 'diagrams.delete'),
          pode(req, 'templates.create'),
          pode(req, 'templates.edit'),
        ]);
        const dados = decodificarDiagrama(d.data);
        const t = planTemplates;
        const modelosDiagrama = atualizarModelo
          ? await db
              .select({ id: t.id, nome: t.name })
              .from(t)
              .where(eq(t.kind, 'diagram'))
              .orderBy(asc(t.sortOrder), asc(t.name))
          : [];
        const planos = editar
          ? await db
              .select({ id: planPlans.id, titulo: planPlans.title })
              .from(planPlans)
              .where(and(isNull(planPlans.deletedAt), inArray(planPlans.status, ['draft', 'active'])))
              .orderBy(asc(planPlans.title))
              .limit(L.planosNoSelect)
          : [];
        return {
          diagrama: {
            id: d.id,
            titulo: d.title,
            descricao: d.description,
            tipo: d.kind,
            publico: d.isPublic,
            versao: d.currentVersion,
            planoId: d.planId,
            planoTitulo: d.planTitle,
            autor: d.creatorName,
            atualizadoPor: d.updaterName,
            criadoEm: d.createdAt,
            atualizadoEm: d.updatedAt,
          },
          dados,
          pode: { editar, exportar, excluir, criarModelo, atualizarModelo },
          modelosDiagrama,
          planos,
          links: await traduzirLinks(dados),
        };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- salvar o desenho (PL125; XPL4, XPL5): corpo cru, teto próprio
  await app.register(async (pai) => {
    const escopo = pai.withTypeProvider<ZodTypeProvider>();
    // seg2-04: o PHP lê o php://input sem olhar o tipo — o corpo cru vale para qualquer
    // Content-Type (antes, text/plain caía no leitor de texto do Fastify e dava 500).
    const lerCru = (_req: unknown, corpo: string | Buffer, feito: (e: Error | null, b?: unknown) => void) => {
      feito(null, { bruto: Buffer.isBuffer(corpo) ? corpo : Buffer.from(corpo) } satisfies CorpoCru);
    };
    for (const tipo of ['application/json', 'text/plain', '*']) {
      escopo.addContentTypeParser(tipo, { parseAs: 'buffer', bodyLimit: DIAGRAMA_MAX_BYTES }, lerCru);
    }
    escopo.put(
      '/diagramas/:id/desenho',
      {
        config: {
          perm: 'planejamento:diagrams.edit',
          permPagina: 'planejamento:diagrams.view',
          mensagemPermissao: M.semPermissaoEditarDiagrama,
        },
        bodyLimit: DIAGRAMA_MAX_BYTES,
        schema: { params: ParamId, response: { 200: P.DesenhoResposta, ...erros } },
        errorHandler: (erro: FastifyError, _req, reply) => {
          if (erro.code !== 'FST_ERR_CTP_BODY_TOO_LARGE') throw erro;
          void reply.code(413).send({ erro: 'grande', mensagem: M.diagramaGrande });
        },
      },
      async (req, reply) => {
        const uid = usuarioId(req);
        const lido = req.body as Partial<CorpoCru> | undefined;
        const corpo = lido && Buffer.isBuffer(lido.bruto) ? (lido as CorpoCru) : undefined;
        // XPL31: o desenho grande (acima de 256 KB) ocupa uma vaga do processo; carga2-03: todo
        // salvar ocupa a vaga da pessoa (um de cada vez)
        const vaga = carga.entrar(uid, corpo?.bruto.length ?? 0, true);
        const recusa = semVaga(vaga);
        if (recusa) return responderRecusa(reply, recusa);
        try {
          return await salvarDesenho(req, reply, uid, corpo);
        } finally {
          if (typeof vaga === 'function') vaga();
        }
      },
    );

    async function salvarDesenho(
      req: Parameters<typeof autenticado>[0],
      reply: Parameters<typeof responderRecusa>[0],
      uid: number,
      corpo: CorpoCru | undefined,
    ) {
      const payload = corpo ? decodificarJsonBytes(corpo.bruto, PROFUNDIDADE_DIAGRAMA) : undefined;
      if (payload === undefined || !ehArray(payload)) {
        return reply.code(400).send({ erro: 'json', mensagem: M.jsonInvalido });
      }
      try {
        const d = await diagramaVisivel(req, db, (req.params as { id: number }).id);
        let titulo = linhaDiagrama(payload.ler('titulo') ?? d.title, L.tituloDiagrama);
        if (titulo === '') titulo = d.title;
        const nota = linhaDiagrama(payload.ler('nota') ?? '', L.notaVersao);
        const dv = payload.ler('dados');
        const dados = validarDiagrama(ehArray(dv) ? dv : new ArrayPhp());
        const novoJson = codificarDiagrama(dados);
        const base = payload.ler('versaoBase');
        const versaoBase = typeof base === 'number' && base > 0 ? base : null;
        let mudou = false;
        let versao = d.currentVersion;
        try {
          versao = await db.transaction(async (tx) => {
            const t2 = tx as unknown as Db;
            const [atual] = (await t2.execute(
              sql`SELECT current_version, title, data FROM plan_diagrams WHERE id = ${d.id} FOR UPDATE`,
            )) as unknown as [{ current_version: number; title: string; data: string }[]];
            const linha = atual[0]!;
            let v = Number(linha.current_version);
            // seg1-02: o texto que este processo gravou nesta versão já é canônico — compara
            // direto; senão, como o PHP, com o gravado decodificado e recodificado
            mudou =
              novoJson !== linha.data &&
              (carga.canonicos.tem(d.id, v) ||
                novoJson !== codificarDiagrama(decodificarDiagrama(linha.data)));
            if (mudou && versaoBase !== null && versaoBase !== v) {
              throw new Recusa(409, 'conflito', M.diagramaSalvoEmOutraTela(v));
            }
            if (mudou) {
              v++;
              await gravarVersao(t2, d.id, v, titulo, novoJson, nota, uid);
              await t2
                .update(planDiagrams)
                .set({
                  title: titulo,
                  data: novoJson,
                  thumbnailSvg: carga.miniatura(dados, d.id, v),
                  currentVersion: v,
                  updatedBy: uid || null,
                })
                .where(eq(planDiagrams.id, d.id));
            } else if (titulo !== linha.title) {
              await t2
                .update(planDiagrams)
                .set({ title: titulo, updatedBy: uid || null })
                .where(eq(planDiagrams.id, d.id));
            }
            return v;
          });
        } catch (e) {
          if (e instanceof Recusa) throw e;
          if (ehChaveRepetida(e)) {
            const atual = await acharDiagrama(db, d.id);
            throw new Recusa(
              409,
              'conflito',
              M.diagramaSalvoEmOutraTela(atual?.currentVersion ?? d.currentVersion),
            );
          }
          // XPL4: a mensagem do banco fica no log do servidor (só o código), não na resposta
          req.log.error({ codigo: erroDoBanco(e).code, diagrama: d.id }, 'falha ao gravar diagrama');
          throw new Recusa(500, 'interno', M.erroGravarDiagrama);
        }
        if (mudou) {
          carga.canonicos.guardar(d.id, versao);
          await autenticado(req).auditar('planejamento.diagram_save', 'plan_diagrams', d.id, {
            title: titulo,
            version: versao,
          });
        }
        return { versao, mudou, titulo, gravadoEm: agora() };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    }
  });

  // ---- propriedades (PL127)
  app.put(
    '/diagramas/:id/propriedades',
    {
      config: { perm: 'planejamento:diagrams.edit', permPagina: 'planejamento:diagrams.view' },
      schema: {
        params: ParamId,
        body: P.PropriedadesDiagramaEntrada,
        response: { 200: P.AvisoResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const d = await diagramaVisivel(req, db, req.params.id);
        const b = req.body;
        // fid1-02: o `?:` do PHP — '' e '0' são falsos: o título fica o atual
        const tituloPedido = linhaDiagrama(b.titulo ?? d.title, L.tituloDiagrama);
        const titulo = ouNulo(tituloPedido) ?? d.title;
        const tipo = (TIPOS.includes(b.tipo ?? '') ? b.tipo : d.kind) as P.TipoDiagrama;
        const descricao = trimPhp(textoDiagrama(b.descricao ?? '', L.descricaoDiagrama));
        const plano = await planoExiste(db, idOuNulo(b.planoId));
        const publico = b.publico ? 1 : 0;
        await db
          .update(planDiagrams)
          .set({
            title: titulo,
            kind: tipo,
            description: descricao !== '' ? descricao : null,
            planId: plano,
            isPublic: publico === 1,
            updatedBy: usuarioId(req) || null,
          })
          .where(eq(planDiagrams.id, d.id));
        await autenticado(req).auditar('planejamento.diagram_update', 'plan_diagrams', d.id, {
          title: titulo,
          kind: tipo,
          is_public: publico,
        });
        return { mensagem: M.propriedadesAtualizadas, tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- excluir: lógica (PL128)
  app.delete(
    '/diagramas/:id',
    {
      config: { perm: 'planejamento:diagrams.delete', permPagina: 'planejamento:diagrams.view' },
      schema: { params: ParamId, response: { 200: P.AvisoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const d = await diagramaVisivel(req, db, req.params.id);
        await db
          .update(planDiagrams)
          .set({ deletedAt: sql`NOW()`, updatedBy: usuarioId(req) || null })
          .where(eq(planDiagrams.id, d.id));
        await autenticado(req).auditar('planejamento.diagram_delete', 'plan_diagrams', d.id, {
          title: d.title,
        });
        return { mensagem: M.diagramaExcluido, tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- versões (PL130)
  app.get(
    '/diagramas/:id/versoes',
    {
      config: { perm: 'planejamento:diagrams.view' },
      schema: { params: ParamId, response: { 200: P.ListaVersoesResposta, 403: ErroApi, 404: ErroApi } },
    },
    async (req, reply) => {
      try {
        const d = await diagramaVisivel(req, db, req.params.id);
        const v = planDiagramVersions;
        const versoes = await db
          .select({
            versao: v.version,
            titulo: v.title,
            nota: v.note,
            autor: users.name,
            criadoEm: v.createdAt,
            bytes: sql<number>`LENGTH(${v.data})`.mapWith(Number),
          })
          .from(v)
          .leftJoin(users, eq(users.id, v.createdBy))
          .where(eq(v.diagramId, d.id))
          .orderBy(desc(v.version));
        const [restaurar, exportar] = await Promise.all([
          pode(req, 'diagrams.edit'),
          pode(req, 'diagrams.export'),
        ]);
        return { versaoAtual: d.currentVersion, titulo: d.title, versoes, pode: { restaurar, exportar } };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  app.get(
    '/diagramas/:id/versoes/:versao',
    {
      config: { perm: 'planejamento:diagrams.view' },
      schema: {
        params: P.ParamVersaoDiagrama,
        response: { 200: P.VersaoDiagramaResposta, 403: ErroApi, 404: ErroApi },
      },
    },
    async (req, reply) => {
      try {
        const d = await diagramaVisivel(req, db, req.params.id);
        const v = planDiagramVersions;
        const [linha] = await db
          .select({
            versao: v.version,
            titulo: v.title,
            nota: v.note,
            autor: users.name,
            criadoEm: v.createdAt,
            data: v.data,
          })
          .from(v)
          .leftJoin(users, eq(users.id, v.createdBy))
          .where(and(eq(v.diagramId, d.id), eq(v.version, req.params.versao)))
          .limit(1);
        if (!linha) throw new Recusa(404, 'nao_encontrado', M.versaoNaoEncontrada);
        return {
          versao: {
            versao: linha.versao,
            titulo: linha.titulo,
            nota: linha.nota,
            autor: linha.autor,
            criadoEm: linha.criadoEm,
            bytes: bytesUtf8(linha.data),
          },
          dados: decodificarDiagrama(linha.data),
        };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- restaurar (PL126)
  app.post(
    '/diagramas/:id/restaurar',
    {
      config: { perm: 'planejamento:diagrams.edit', permPagina: 'planejamento:diagrams.view' },
      schema: { params: ParamId, body: P.RestaurarEntrada, response: { 200: P.AvisoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const uid = usuarioId(req);
        const d = await diagramaVisivel(req, db, req.params.id);
        const pedida = req.body.versao;
        const [linha] = await db
          .select({ data: planDiagramVersions.data })
          .from(planDiagramVersions)
          .where(and(eq(planDiagramVersions.diagramId, d.id), eq(planDiagramVersions.version, pedida)))
          .limit(1);
        if (!linha) throw new Recusa(404, 'nao_encontrado', M.versaoNaoEncontrada);
        const vaga = carga.entrar(uid, Buffer.byteLength(linha.data));
        const recusa = semVaga(vaga);
        if (recusa) throw recusa;
        let nova = 0;
        try {
          const dados = decodificarDiagrama(linha.data);
          const json = codificarDiagrama(dados);
          nova = await db.transaction(async (tx) => {
            const t2 = tx as unknown as Db;
            const [atual] = (await t2.execute(
              sql`SELECT current_version FROM plan_diagrams WHERE id = ${d.id} FOR UPDATE`,
            )) as unknown as [{ current_version: number }[]];
            const v = Number(atual[0]!.current_version) + 1;
            await gravarVersao(t2, d.id, v, d.title, json, M.notaRestaurada(pedida), uid);
            await t2
              .update(planDiagrams)
              .set({
                data: json,
                thumbnailSvg: carga.miniatura(dados, d.id, v),
                currentVersion: v,
                updatedBy: uid || null,
              })
              .where(eq(planDiagrams.id, d.id));
            return v;
          });
          carga.canonicos.guardar(d.id, nova);
        } catch (e) {
          if (ehChaveRepetida(e))
            throw new Recusa(409, 'conflito', M.diagramaSalvoEmOutraTela(d.currentVersion));
          throw e;
        } finally {
          if (typeof vaga === 'function') vaga();
        }
        await autenticado(req).auditar('planejamento.diagram_restore', 'plan_diagrams', d.id, {
          from_version: pedida,
          version: nova,
        });
        return { mensagem: M.versaoRestaurada(pedida, nova), tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- exportar SVG ou JSON (PL132; XPL14)
  app.get(
    '/diagramas/:id/exportar',
    {
      config: { perm: 'planejamento:diagrams.export', permPagina: 'planejamento:diagrams.view' },
      schema: { params: ParamId, querystring: P.ConsultaExportarDiagrama },
    },
    async (req, reply) => {
      try {
        const d = await diagramaVisivel(req, db, req.params.id);
        const v = intPhp(deJs(req.query.v ?? ''));
        const [linha] =
          v > 0
            ? await db
                .select({ data: planDiagramVersions.data })
                .from(planDiagramVersions)
                .where(and(eq(planDiagramVersions.diagramId, d.id), eq(planDiagramVersions.version, v)))
                .limit(1)
            : [];
        const gravado = linha ? linha.data : d.data;
        const vaga = carga.entrar(usuarioId(req), Buffer.byteLength(gravado));
        const recusa = semVaga(vaga);
        if (recusa) throw recusa;
        let corpoExportado: string;
        const formato = req.query.formato === 'json' ? 'json' : 'svg';
        try {
          const dados = decodificarDiagrama(gravado);
          corpoExportado =
            formato === 'json'
              ? codificarDiagramaBonito(dados)
              : `<?xml version="1.0" encoding="UTF-8"?>\n${svgDoDiagrama(dados, { fit: true, links: true, id: 'pd' })}`;
        } finally {
          if (typeof vaga === 'function') vaga();
        }
        const sufixo = linha ? `-v${v}` : '';
        // PDP14: versão pedida e inexistente usa a atual e audita o número pedido
        await autenticado(req).auditar('planejamento.diagram_export', 'plan_diagrams', d.id, {
          format: formato,
          version: v || d.currentVersion,
        });
        const corpo = corpoExportado;
        const nome = nomeArquivoServidor(`${d.title}${sufixo}`, formato);
        return reply
          .type(formato === 'json' ? 'application/json; charset=utf-8' : 'image/svg+xml; charset=utf-8')
          .header('content-disposition', `attachment; filename="${nome}"`)
          .header('content-length', String(Buffer.byteLength(corpo)))
          .header('x-content-type-options', 'nosniff')
          .send(corpo);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- salvar como modelo (PL129; XPL10)
  app.post(
    '/diagramas/:id/modelo',
    {
      config: { perm: 'planejamento:templates.create', permPagina: 'planejamento:diagrams.view' },
      // carga2-03: o modelo grava no máximo 512 KB — o corpo (o desenho mais o nome e a
      // descrição) não passa disso com folga; acima, 413 com a mensagem do tamanho do modelo
      bodyLimit: MODELO_MAX_BYTES + 16_384,
      preParsing: async (req, _reply, corpo) => contarBytesLidos(req, corpo),
      errorHandler: (erro: FastifyError, _req, reply) => {
        if (erro.code !== 'FST_ERR_CTP_BODY_TOO_LARGE') throw erro;
        void reply.code(413).send({ erro: 'grande', mensagem: M.modeloGrande });
      },
      schema: {
        params: ParamId,
        body: P.SalvarModeloDiagramaEntrada,
        response: { 200: P.CriadoResposta, ...erros },
      },
    },
    async (req, reply) => {
      const uid = usuarioId(req);
      // carga2-03: a mesma vaga do salvar (a pessoa, um de cada vez; o processo, acima de 256 KB),
      // pelos bytes de fato lidos — com ou sem Content-Length
      const vaga = carga.entrar(uid, BYTES_LIDOS.get(req) ?? 0, true);
      const recusa = semVaga(vaga);
      if (recusa) return responderRecusa(reply, recusa);
      try {
        return await salvarComoModelo(req, reply, uid);
      } finally {
        if (typeof vaga === 'function') vaga();
      }
    },
  );

  async function salvarComoModelo(
    req: Parameters<typeof autenticado>[0] & {
      params: { id: number };
      body: P.SalvarModeloDiagramaEntrada;
    },
    reply: Parameters<typeof responderRecusa>[0],
    uid: number,
  ) {
    try {
      const d = await diagramaVisivel(req, db, req.params.id);
      const b = req.body;
      let nome = linhaDiagrama(b.nome ?? '', L.nomeModelo);
      let descricao = linhaDiagrama(b.descricao ?? '', L.descricaoModelo);
      const idModelo = idOuNulo(b.modeloId);
      if (nome === '') nome = mbSubstr(d.title, L.nomeModelo);
      // carga2-03: os nós e as conexões que a validação certamente mantém, contados antes do
      // trabalho de decodificar, validar e codificar — as mesmas recusas de XPL10, mais cedo e na
      // mesma ordem (primeiro os nós)
      const previa = contagemPreviaDoModelo(b.dados);
      if (previa && previa.nos > MODELO_MAX_NOS)
        throw new Recusa(422, 'validacao', M.modeloDiagramaNosDemais(previa.nos));
      if (previa && previa.arestas > MODELO_MAX_ARESTAS)
        throw new Recusa(422, 'validacao', M.modeloDiagramaArestasDemais);
      // o JSON do editor (até 2 MB e 31 níveis, como o json_decode do PHP) ou o gravado.
      // seg1-03: a profundidade é conferida antes de serializar (sem recursão): mais
      // fundo que o json_decode aceita cai no diagrama gravado, como no PHP — o
      // JSON.stringify de 20 000 níveis estourava a pilha (500).
      const bruto =
        b.dados === undefined || b.dados === null || profundidadeMaiorQue(b.dados, PROFUNDIDADE_DIAGRAMA + 1)
          ? ''
          : JSON.stringify(b.dados);
      const dv =
        bruto !== '' && Buffer.byteLength(bruto) <= DIAGRAMA_MAX_BYTES
          ? decodificarJson(bruto, PROFUNDIDADE_DIAGRAMA)
          : undefined;
      const dados = dv !== undefined && ehArray(dv) ? validarDiagrama(dv) : decodificarDiagrama(d.data);
      const json = codificarDiagrama(dados);
      // XPL10: os limites do formulário de modelos
      if (dados.nodes.length > MODELO_MAX_NOS)
        throw new Recusa(422, 'validacao', M.modeloDiagramaNosDemais(dados.nodes.length));
      if (dados.edges.length > MODELO_MAX_ARESTAS)
        throw new Recusa(422, 'validacao', M.modeloDiagramaArestasDemais);
      if (bytesUtf8(json) > MODELO_MAX_BYTES) throw new Recusa(422, 'validacao', M.modeloGrande);
      const icone = P.ICONES_MODELO_POR_TIPO[d.kind] ?? P.ICONE_MODELO_PADRAO;
      const t = planTemplates;
      if (idModelo) {
        if (!(await pode(req, 'templates.edit'))) throw new Recusa(403, 'permissao', M.semPermissaoApi);
        const [tpl] = await db
          .select({ id: t.id, description: t.description })
          .from(t)
          .where(and(eq(t.id, idModelo), eq(t.kind, 'diagram')))
          .limit(1);
        if (!tpl) throw new Recusa(404, 'nao_encontrado', M.modeloNaoEncontrado);
        if (descricao === '') descricao = tpl.description ?? '';
        await db
          .update(t)
          .set({ name: nome, description: descricao !== '' ? descricao : null, data: json })
          .where(eq(t.id, tpl.id));
        await autenticado(req).auditar('planejamento.template_update', 'plan_templates', tpl.id, {
          name: nome,
          from_diagram: d.id,
        });
        return { id: tpl.id, tipo: 'sucesso' as const, mensagem: M.modeloAtualizadoDoDiagrama(nome) };
      }
      const [ordem] = await db
        .select({ o: sql<number>`COALESCE(${max(t.sortOrder)}, 0) + 1`.mapWith(Number) })
        .from(t)
        .where(eq(t.kind, 'diagram'));
      const [r] = await db.insert(t).values({
        kind: 'diagram',
        name: nome,
        description: descricao !== '' ? descricao : null,
        icon: icone,
        data: json,
        isBuiltin: false,
        active: true,
        sortOrder: ordem?.o ?? 1,
        createdBy: uid || null,
      });
      await autenticado(req).auditar('planejamento.template_create', 'plan_templates', r.insertId, {
        name: nome,
        from_diagram: d.id,
      });
      return { id: r.insertId, tipo: 'sucesso' as const, mensagem: M.modeloCriadoDoDiagrama(nome) };
    } catch (e) {
      return responderRecusa(reply, e);
    }
  }
};
