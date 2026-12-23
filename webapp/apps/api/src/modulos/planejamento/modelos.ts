/**
 * Modelos predefinidos — porte de pages/templates.php
 * (docs/porte-planejamento.md, PL142–PL151): lista com o resumo de cada
 * modelo, o conteúdo para o editor, gravar (validação e normalização pelo
 * tipo, no pacote de diagramas), duplicar, ativar/desativar e excluir.
 *
 * Divergência aplicada aqui: XPL7 (ordem fora do INT da coluna → 422 em vez
 * da falha do banco).
 */
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { planTemplates, users, type Db } from '@unificar/db';
import type { ArrayPhp } from '@unificar/diagramas';
import {
  codificarValorPhp,
  cortarLargura,
  decodificarJsonModelo,
  deJs,
  ehArray,
  intPhp,
  mbSubstr,
  normalizarItensModelo,
  normalizarModeloQuadro,
  paraArray,
  paraTexto,
  trimPhp,
  validarDiagrama,
  validarModelo,
  vazio,
  type ValorPhp,
} from '@unificar/diagramas';
import { ErroApi, ParamId, Planejamento as P } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { cargaDeDiagramas, novoOrcamento, type CargaDiagramas, type Orcamento } from './cargaDiagramas';
import { M, Recusa, ouNulo, pode, responderRecusa, usuarioId } from './comum';
import { modeloPassaDoCusto } from './planos';

const TIPOS: readonly string[] = ['plan', 'board', 'diagram'];
const erros = { 403: ErroApi, 404: ErroApi, 409: ErroApi, 422: ErroApi } as const;
const INT_MIN = -2147483648;
const INT_MAX = 2147483647;

/** O que o PHP mostraria do valor (json_encode → o JSON da resposta). */
const comoJs = (v: ValorPhp): unknown => JSON.parse(codificarValorPhp(v, true)) as unknown;

/** O que o resumo de um modelo de diagrama precisa para desenhar a miniatura (carga2-01). */
interface DesenhoDoResumo {
  carga: CargaDiagramas;
  orcamento: Orcamento;
}

/** plan_template_summary (templates.php:91-125), em dados para a tela. */
function resumoDoModelo(
  id: number,
  tipo: P.TipoModelo,
  json: string,
  desenho: DesenhoDoResumo,
): P.ResumoModelo {
  const dados = decodificarJsonModelo(json);
  if (tipo === 'plan') {
    let n = 0;
    const andar = (itens: ArrayPhp): void => {
      for (const it of itens.valores()) {
        if (ehArray(it)) {
          n++;
          andar(paraArray(it.ler('children')));
        }
      }
    };
    const itens = paraArray(dados.ler('items'));
    andar(itens);
    const k = dados.ler('kind');
    const rotulo =
      typeof k === 'string' || typeof k === 'number'
        ? P.ROTULOS_TIPO_PLANO[String(k) as P.TipoPlano]
        : undefined;
    const primeiros = itens
      .valores()
      .filter(ehArray)
      .slice(0, 3)
      .map((i) => cortarLargura(paraTexto(i.ler('title') ?? ''), 60));
    return { tipo: 'plan', itens: n, tipoPlano: rotulo ?? 'Plano de trabalho', primeiros };
  }
  if (tipo === 'board') {
    const b = normalizarModeloQuadro(dados);
    return {
      tipo: 'board',
      colunas: b.columns.map((c) => ({ nome: c.name, cor: c.color ?? '#adb5bd', wip: c.wip_limit ?? 0 })),
      tipoQuadro: P.ROTULOS_TIPO_QUADRO[b.kind as P.TipoQuadro] ?? '',
      pontos: b.points,
      sprintDias: b.sprint_days ?? 0,
      etiquetas: b.labels,
    };
  }
  const nos = paraArray(dados.ler('nodes')).tamanho;
  const arestas = paraArray(dados.ler('edges')).tamanho;
  let miniatura: string | null = null;
  if (nos > 0 && nos <= 120) {
    // carga2-01 (XPL35): da memória por conteúdo, com o piso e o teto de 256 KB, no orçamento
    miniatura = desenho.carga.miniaturaDeModelo(
      `lista:${id}`,
      json,
      () => validarDiagrama(dados),
      { thumb: true, id: `tpl${id}` },
      desenho.orcamento,
    );
  }
  return { tipo: 'diagram', miniatura, nos, arestas };
}

async function acharModelo(db: Db, id: number) {
  if (id <= 0) return null;
  const [t] = await db.select().from(planTemplates).where(eq(planTemplates.id, id)).limit(1);
  return t ?? null;
}

/** (int) $_POST['sort_order'] e o teto do INT da coluna (XPL7). */
function ordemDoFormulario(v: number | string | undefined): number {
  const n = intPhp(deJs(v ?? 0));
  if (n < INT_MIN || n > INT_MAX) throw new Recusa(422, 'validacao', M.ordemGrande);
  return n;
}

export const rotasDosModelos: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;
  const carga = cargaDeDiagramas(app.deps);

  // ---- lista (PL142, PL143)
  app.get(
    '/modelos',
    {
      config: { perm: 'planejamento:templates.view' },
      schema: { querystring: P.ConsultaListaModelos, response: { 200: P.ListaModelosResposta } },
    },
    async (req) => {
      const tipo = TIPOS.includes(req.query.tipo ?? '') ? (req.query.tipo as P.TipoModelo) : null;
      const [criar, editar, excluir, criarPlano, criarQuadro, criarDiagrama] = await Promise.all([
        pode(req, 'templates.create'),
        pode(req, 'templates.edit'),
        pode(req, 'templates.delete'),
        pode(req, 'plans.create'),
        pode(req, 'boards.create'),
        pode(req, 'diagrams.create'),
      ]);
      const inativos = !vazio(deJs(req.query.inativos ?? '')) && editar;
      const t = planTemplates;
      const conds: SQL[] = [];
      if (tipo) conds.push(eq(t.kind, tipo));
      conds.push(eq(t.active, !inativos));
      const linhas = await db
        .select({
          id: t.id,
          tipo: t.kind,
          nome: t.name,
          descricao: t.description,
          icone: t.icon,
          sistema: t.isBuiltin,
          ativo: t.active,
          ordem: t.sortOrder,
          data: t.data,
          criador: users.name,
        })
        .from(t)
        .leftJoin(users, eq(users.id, t.createdBy))
        .where(and(...conds))
        .orderBy(asc(t.kind), asc(t.sortOrder), asc(t.name));
      const podeCriar: Record<P.TipoModelo, boolean> = {
        plan: criarPlano,
        board: criarQuadro,
        diagram: criarDiagrama,
      };
      const desenho: DesenhoDoResumo = { carga, orcamento: novoOrcamento() };
      return {
        inativos,
        modelos: linhas.map(({ data, ...l }) => ({
          ...l,
          resumo: resumoDoModelo(l.id, l.tipo, data, desenho),
          podeUsar: l.ativo && podeCriar[l.tipo],
        })),
        pode: { criar, editar, excluir },
      };
    },
  );

  // ---- conteúdo para o editor (PL144)
  app.get(
    '/modelos/:id',
    {
      config: { perm: 'planejamento:templates.edit', permPagina: 'planejamento:templates.view' },
      schema: { params: ParamId, response: { 200: P.DetalheModeloResposta, 404: ErroApi } },
    },
    async (req, reply) => {
      const t = await acharModelo(db, req.params.id);
      if (!t) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.modeloNaoEncontrado });
      const dados = decodificarJsonModelo(t.data);
      let conteudo: unknown;
      if (t.kind === 'plan') {
        const k = dados.ler('kind');
        conteudo = {
          kind: k === null ? 'work_plan' : comoJs(k),
          items: normalizarItensModelo(paraArray(dados.ler('items'))),
        };
      } else if (t.kind === 'board') {
        const b = normalizarModeloQuadro(dados);
        if (b.columns.length === 0) {
          b.columns = [
            { name: 'A fazer', color: '#0d6efd' },
            { name: 'Em andamento', color: '#fd7e14', wip_limit: 3 },
            { name: 'Concluído', color: '#198754', is_done: 1 },
          ];
        }
        conteudo = b;
      } else {
        // como gravado (a tela mostra o exemplo quando vazio)
        conteudo = dados.tamanho > 0 ? comoJs(dados) : null;
      }
      return {
        modelo: {
          id: t.id,
          tipo: t.kind,
          nome: t.name,
          descricao: t.description,
          icone: t.icon,
          sistema: t.isBuiltin,
          ativo: t.active,
          ordem: t.sortOrder,
          atualizadoEm: t.updatedAt,
        },
        conteudo,
      };
    },
  );

  /** templates.php:139-178 (criar e atualizar). */
  async function gravar(
    req: Parameters<typeof autenticado>[0],
    corpo: P.ModeloEntrada,
    existente: Awaited<ReturnType<typeof acharModelo>>,
  ): Promise<{ id: number; tipo: P.TipoModelo }> {
    const tipo = existente ? existente.kind : (corpo.tipo ?? '');
    if (!TIPOS.includes(tipo)) throw new Recusa(422, 'validacao', M.tipoModeloInvalido);
    const nome = trimPhp(corpo.nome);
    if (nome === '') throw new Recusa(422, 'validacao', M.informeNomeModelo);
    const r = validarModelo(tipo, corpo.conteudo);
    if ('erro' in r) throw new Recusa(422, 'validacao', r.erro);
    // fid2-03 (XPL7): custo de item acima do DECIMAL(12,2) — o modelo seria aceito e o plano
    // criado dele cairia no INSERT (500 no PHP e antes no app)
    if (tipo === 'plan' && modeloPassaDoCusto(paraArray(decodificarJsonModelo(r.json).ler('items'))))
      throw new Recusa(422, 'custo_grande', M.custoGrande);
    const ic = trimPhp(corpo.icone ?? '');
    const icone = P.ICONE_MODELO.test(ic) ? ic : null;
    const descricao = ouNulo(mbSubstr(trimPhp(corpo.descricao ?? ''), 500));
    const ordem = ordemDoFormulario(corpo.ordem);
    const ctx = autenticado(req);
    if (existente) {
      await db
        .update(planTemplates)
        .set({
          name: mbSubstr(nome, 150),
          description: descricao,
          icon: icone,
          data: r.json,
          sortOrder: ordem,
        })
        .where(eq(planTemplates.id, existente.id));
      await ctx.auditar('planejamento.template_update', 'plan_templates', existente.id, {
        name: nome,
        kind: tipo,
      });
      return { id: existente.id, tipo: tipo as P.TipoModelo };
    }
    const [ins] = await db.insert(planTemplates).values({
      kind: tipo as P.TipoModelo,
      name: mbSubstr(nome, 150),
      description: descricao,
      icon: icone,
      data: r.json,
      isBuiltin: false,
      active: true,
      sortOrder: ordem,
      createdBy: usuarioId(req),
    });
    await ctx.auditar('planejamento.template_create', 'plan_templates', ins.insertId, {
      name: nome,
      kind: tipo,
    });
    return { id: ins.insertId, tipo: tipo as P.TipoModelo };
  }

  // ---- criar (PL145–PL147)
  app.post(
    '/modelos',
    {
      config: { perm: 'planejamento:templates.create', permPagina: 'planejamento:templates.view' },
      schema: { body: P.ModeloEntrada, response: { 200: P.CriadoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const r = await gravar(req, req.body, null);
        return { id: r.id, mensagem: M.modeloCriado, tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- atualizar (PL145–PL147): o tipo é o gravado
  app.put(
    '/modelos/:id',
    {
      config: { perm: 'planejamento:templates.edit', permPagina: 'planejamento:templates.view' },
      schema: { params: ParamId, body: P.ModeloEntrada, response: { 200: P.CriadoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const t = await acharModelo(db, req.params.id);
        if (!t) throw new Recusa(404, 'nao_encontrado', M.modeloNaoEncontrado);
        const r = await gravar(req, req.body, t);
        return { id: r.id, mensagem: M.modeloAtualizado, tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- duplicar (PL148)
  app.post(
    '/modelos/:id/duplicar',
    {
      config: { perm: 'planejamento:templates.create', permPagina: 'planejamento:templates.view' },
      schema: { params: ParamId, response: { 200: P.CriadoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const t = await acharModelo(db, req.params.id);
        if (!t) throw new Recusa(404, 'nao_encontrado', M.modeloNaoEncontrado);
        if (t.sortOrder >= INT_MAX) throw new Recusa(422, 'validacao', M.ordemGrande);
        const nome = mbSubstr(`${t.name}${M.sufixoCopia}`, 150);
        const [r] = (await db.execute(
          sql`INSERT INTO plan_templates (kind, name, description, icon, data, is_builtin, active, sort_order, created_by)
              SELECT kind, ${nome}, description, icon, data, 0, 1, sort_order + 1, ${usuarioId(req)} FROM plan_templates WHERE id = ${t.id}`,
        )) as unknown as [{ insertId: number }];
        await autenticado(req).auditar('planejamento.template_duplicate', 'plan_templates', r.insertId, {
          from: t.id,
          name: t.name,
        });
        return { id: r.insertId, mensagem: M.modeloDuplicado, tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- ativar / desativar (PL149)
  app.post(
    '/modelos/:id/alternar',
    {
      config: { perm: 'planejamento:templates.edit', permPagina: 'planejamento:templates.view' },
      schema: { params: ParamId, response: { 200: P.AvisoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const t = await acharModelo(db, req.params.id);
        if (!t) throw new Recusa(404, 'nao_encontrado', M.modeloNaoEncontrado);
        const novo = !t.active;
        await db.update(planTemplates).set({ active: novo }).where(eq(planTemplates.id, t.id));
        await autenticado(req).auditar(
          `planejamento.template_${novo ? 'activate' : 'deactivate'}`,
          'plan_templates',
          t.id,
          { name: t.name },
        );
        return { mensagem: novo ? M.modeloAtivado : M.modeloDesativado, tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- excluir (PL150): física; planos, quadros e diagramas ficam com o modelo nulo (FK)
  app.delete(
    '/modelos/:id',
    {
      config: { perm: 'planejamento:templates.delete', permPagina: 'planejamento:templates.view' },
      schema: { params: ParamId, response: { 200: P.AvisoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const t = await acharModelo(db, req.params.id);
        if (!t) throw new Recusa(404, 'nao_encontrado', M.modeloNaoEncontrado);
        if (t.isBuiltin) throw new Recusa(409, 'sistema', M.modeloSistemaNaoExclui);
        await db.delete(planTemplates).where(eq(planTemplates.id, t.id));
        await autenticado(req).auditar('planejamento.template_delete', 'plan_templates', t.id, {
          name: t.name,
          kind: t.kind,
        });
        return { mensagem: M.modeloExcluido, tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );
};
