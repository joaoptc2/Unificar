/**
 * Ordens de serviço (docs/porte-manutencao.md MA59–MA75, MA92–MA95): lista e
 * filtros, opções dos selects (com o valor atual mantido, XM10), criação e
 * edição com foto (multipart, MA66), status com tempos e parada, exclusão
 * devolvendo as peças (DM5), link anônimo (XM19), peças com baixa e
 * devolução em transação (XM3), assinatura, a foto só com login (DM4) e a
 * exportação (CSV e impressão, com teto, XM7). Sob
 * {BASE_PATH}/api/manutencao/os.
 *
 * Cada ação grava numa transação, com a linha do histórico da OS junto
 * (XM3); a auditoria vai depois, no formato do PHP (§2.Q).
 */
import { Readable } from 'node:stream';
import { and, asc, desc, eq, gt, isNull, like, lt, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import multipart from '@fastify/multipart';
import {
  manEquipment,
  manOsHistory,
  manOsParts,
  manParts,
  manServiceOrders,
  manStockMovements,
  users,
  type Db,
} from '@unificar/db';
import { Manutencao, trimPhp } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  PERFIL_MANUTENCAO,
  apagarSemErro,
  basenamePhp,
  caminhoDoToken,
  enviarArquivoDoDisco,
  mimeReal,
  opcoesDoMultipart,
  pedidoGrandeDemais,
  raizesDaConfig,
  PedidoRecusado,
} from '../../nucleo/arquivos';
import { agoraSaoPaulo } from '../../nucleo/datas';
import { novoNonce } from '../../nucleo/documentos/pagina';
import { carimboSaoPaulo } from '../documentos/csv';
import {
  bytesUtf8,
  chaveDuplicada,
  comView,
  formatarDataPhp,
  likeContendo,
  linkAnonimo,
  nomeDaOrganizacao,
  numeroDeOs,
  paginar,
  tokenHex,
  unidadeDa,
} from './comum';
import { cargaDaManutencao } from './carga';
import {
  COLUNAS_OS,
  cspDaImpressao,
  linhaDaOs,
  mapearCedendo,
  pedacosDaImpressao,
  pedacosDoCsv,
  type LinhaExportacaoOs,
} from './csv';
import { gestoresDoAviso } from './avisos';
import { gravarFoto, lerFormularioComFoto, MENSAGENS_ENVIO } from './fotos';
import { falhar, recusar } from './rotasConfiguracao';

const {
  MENSAGENS_MANUTENCAO: M,
  TEXTOS_GRAVADOS_MANUTENCAO: T,
  LIMITES_MANUTENCAO: L,
  LIMITES_COLUNAS_MANUTENCAO: LC,
  ROTULOS_STATUS_OS,
  StatusOs,
  dataDigitadaValida,
  formatarCodigo,
} = Manutencao;

const so = manServiceOrders;
const CHAVE_NUMERO_OS = 'uk_man_os_number';

/** Os campos de texto aceitos no multipart da criação e da edição. */
const CAMPOS_OS = new Set([
  'titulo',
  'tipo',
  'prioridade',
  'equipamentoId',
  'responsavelId',
  'dataPrevista',
  'descricao',
  'observacao',
  'solucao',
  'horasTrabalho',
  'custoHora',
]);

/** Um decimal da coluna (texto do banco) como número, ou null. */
const decimalOuNulo = (v: string | null): number | null => {
  if (v === null) return null;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

/** Quem fez (MA17): o id e o nome da sessão; sem pessoa, "Sistema". */
function autoria(req: FastifyRequest): { userId: number; userName: string } {
  const ctx = autenticado(req);
  return { userId: ctx.usuario.id, userName: ctx.sessao.nome || T.usuarioSistema };
}

/** addOsHistory(): a linha do histórico na transação da ação (detalhes vazios → nulo). */
export async function gravarHistorico(
  tx: Pick<Db, 'insert'>,
  osId: number,
  quem: { userId: number | null; userName: string },
  acao: string,
  detalhes: string,
): Promise<void> {
  await tx.insert(manOsHistory).values({
    osId,
    userId: quem.userId,
    userName: quem.userName,
    action: acao,
    details: detalhes === '' ? null : detalhes,
  });
}

/**
 * INSERT da OS com o número sorteado (MA16) e, se a chave única recusar o
 * número, um novo sorteio (até 5, XM9). `gravar` recebe o número e roda na
 * transação.
 */
export async function comNumeroDeOs<T>(db: Db, gravar: (numero: string, tx: Db) => Promise<T>): Promise<T> {
  let ultimo: unknown = null;
  for (let i = 0; i < L.tentativasNumeroOs; i++) {
    const numero = numeroDeOs();
    try {
      return await db.transaction(async (tx) => gravar(numero, tx as unknown as Db));
    } catch (e) {
      if (!chaveDuplicada(e, CHAVE_NUMERO_OS)) throw e;
      ultimo = e;
    }
  }
  throw ultimo;
}

/**
 * As opções dos selects (MA61, MA64, MA69): equipamentos ATIVOS da unidade,
 * responsáveis com service_orders.edit, peças com saldo; com uma OS, o
 * equipamento e o responsável atuais entram mesmo fora da lista (XM10).
 */
async function opcoesDaOs(
  db: Db,
  hid: number,
  atual: { equipamentoId: number | null; responsavelId: number | null } | null,
): Promise<Manutencao.OpcoesOs> {
  const equipamentos = await db
    .select({
      id: manEquipment.id,
      nome: manEquipment.name,
      codigo: manEquipment.code,
      status: manEquipment.status,
    })
    .from(manEquipment)
    .where(
      and(
        eq(manEquipment.hospitalId, hid),
        atual?.equipamentoId
          ? or(eq(manEquipment.status, 'active'), eq(manEquipment.id, atual.equipamentoId))
          : eq(manEquipment.status, 'active'),
      ),
    )
    .orderBy(asc(manEquipment.name), asc(manEquipment.id));
  const atribuiveis = await gestoresDoAviso(db, 'service_orders.edit');
  const responsaveis = atribuiveis.map((u) => ({ id: u.id, nome: u.nome, atribuivel: true }));
  if (atual?.responsavelId && !responsaveis.some((r) => r.id === atual.responsavelId)) {
    const [u] = await db
      .select({ id: users.id, nome: users.name })
      .from(users)
      .where(eq(users.id, atual.responsavelId))
      .limit(1);
    if (u) responsaveis.push({ id: u.id, nome: u.nome, atribuivel: false });
  }
  const pecas = await db
    .select({ id: manParts.id, nome: manParts.name, codigo: manParts.code, saldo: manParts.quantity })
    .from(manParts)
    .where(and(eq(manParts.hospitalId, hid), gt(manParts.quantity, 0)))
    .orderBy(asc(manParts.name), asc(manParts.id));
  const comCodigo = (codigo: string | null) => (codigo && codigo !== '0' ? `${codigo} - ` : '');
  return {
    equipamentos: equipamentos.map((x) => ({
      id: x.id,
      rotulo: `${comCodigo(x.codigo)}${x.nome}`,
      ativo: x.status === 'active',
    })),
    responsaveis,
    pecas: pecas.map((p) => ({
      id: p.id,
      rotulo: `${comCodigo(p.codigo)}${p.nome} (est: ${p.saldo})`,
      saldo: p.saldo,
    })),
  };
}

/** As validações da criação e da edição (MA62, MA65), na ordem do PHP, e os tetos (XM9). */
async function validarOs(
  db: Db,
  hid: number,
  d: Manutencao.OsColetada &
    Partial<Pick<Manutencao.OsEdicaoColetada, 'solucao' | 'horasTrabalho' | 'custoHora'>>,
): Promise<{ mensagem: string; campo: string } | null> {
  if (d.titulo === '') return { mensagem: M.tituloObrigatorio, campo: 'titulo' };
  if (d.dataPrevista !== null && !dataDigitadaValida(d.dataPrevista)) {
    return { mensagem: M.dataOsInvalida, campo: 'dataPrevista' };
  }
  if ([...d.titulo].length > LC.tituloOs) return { mensagem: M.tituloLongo, campo: 'titulo' };
  for (const [campo, rotulo] of [
    ['descricao', 'A descrição'],
    ['observacao', 'A observação'],
    ['solucao', 'A solução'],
  ] as const) {
    const v = d[campo];
    if (typeof v === 'string' && bytesUtf8(v) > LC.textoBytes)
      return { mensagem: M.textoLongo(rotulo), campo };
  }
  if (
    d.horasTrabalho !== undefined &&
    d.horasTrabalho !== null &&
    (d.horasTrabalho < 0 || d.horasTrabalho > LC.horasTrabalhoMax)
  ) {
    return { mensagem: M.horasInvalidas, campo: 'horasTrabalho' };
  }
  if (
    d.custoHora !== undefined &&
    d.custoHora !== null &&
    (d.custoHora < 0 || d.custoHora > LC.custoHoraMax)
  ) {
    return { mensagem: M.custoHoraInvalido, campo: 'custoHora' };
  }
  if (d.equipamentoId !== null) {
    const [x] = await db
      .select({ id: manEquipment.id })
      .from(manEquipment)
      .where(and(eq(manEquipment.id, d.equipamentoId), eq(manEquipment.hospitalId, hid)))
      .limit(1);
    if (!x) return { mensagem: M.equipamentoNaoEncontrado, campo: 'equipamentoId' };
  }
  if (d.responsavelId !== null) {
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, d.responsavelId)).limit(1);
    if (!u) return { mensagem: M.responsavelNaoEncontrado, campo: 'responsavelId' };
  }
  return null;
}

export const rotasDasOs: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  const raizes = raizesDaConfig(config);
  const tetoPedido = L.pedidoChamadoBytesMax;

  // Envio em fluxo (MA66): 1 arquivo de até 5 MB e os campos da OS (até 128 KiB cada).
  await app.register(
    multipart,
    opcoesDoMultipart(PERFIL_MANUTENCAO, { quantos: 16, bytesPorCampo: 128 * 1024 }),
  );

  /** 413 antes de ler o corpo (MA84): o Content-Length acima do teto do pedido. */
  async function conferirTamanho(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
    if (pedidoGrandeDemais(req, tetoPedido)) {
      reply.header('connection', 'close');
      return falhar(reply, 413, 'grande', MENSAGENS_ENVIO.pedidoGrande);
    }
  }

  /** Lê e coleta o formulário da OS (a edição traz solução, horas e custo); erros do envio viram a resposta. */
  async function lerOs(
    req: FastifyRequest,
    reply: FastifyReply,
    edicao: boolean,
  ): Promise<
    | { resposta: FastifyReply }
    | { form: Awaited<ReturnType<typeof lerFormularioComFoto>>; dados: Manutencao.OsEdicaoColetada }
  > {
    let form;
    try {
      form = await lerFormularioComFoto(req, config, CAMPOS_OS, tetoPedido);
    } catch (e) {
      if (e instanceof PedidoRecusado) {
        return { resposta: reply.code(e.status).send({ erro: e.codigo, mensagem: e.message }) };
      }
      throw e;
    }
    const lido = (edicao ? Manutencao.OsEdicaoEntrada : Manutencao.OsEntrada).safeParse(form.campos);
    if (!lido.success || form.cortados.size > 0) {
      await apagarSemErro(form.arquivo?.temporario);
      return { resposta: recusar(reply, M.dadosInvalidos) };
    }
    const dados = edicao
      ? (lido.data as Manutencao.OsEdicaoColetada)
      : { ...lido.data, solucao: null, horasTrabalho: null, custoHora: null };
    return { form, dados };
  }

  // ------------------------------------------------------------ lista (MA59)
  app.get(
    '/',
    {
      config: { perm: 'manutencao:service_orders.view' },
      schema: { querystring: Manutencao.FiltroOs, response: { 200: Manutencao.ListaOsResposta } },
    },
    async (req) => {
      const f = req.query;
      const condicoes: (SQL | undefined)[] = [eq(so.hospitalId, unidadeDa(req))];
      const busca = trimPhp(f.busca);
      if (busca !== '') {
        const l = likeContendo(busca);
        condicoes.push(or(like(so.osNumber, l), like(so.title, l)));
      }
      if (f.status !== '') condicoes.push(sql`${so.status} = ${f.status}`);
      if (f.tipo !== '') condicoes.push(sql`${so.type} = ${f.tipo}`);
      const onde = and(...condicoes);
      const [c] = await db
        .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(so)
        .where(onde);
      const p = paginar(c?.n ?? 0, f.pagina);
      const itens = await db
        .select({
          id: so.id,
          numero: so.osNumber,
          titulo: so.title,
          tipo: so.type,
          prioridade: so.priority,
          status: so.status,
          responsavel: users.name,
          criadaEm: so.createdAt,
        })
        .from(so)
        .leftJoin(users, eq(users.id, so.assignedTo))
        .where(onde)
        .orderBy(desc(so.createdAt), desc(so.id))
        .limit(p.porPagina)
        .offset(p.deslocamento);
      return {
        itens,
        paginacao: { total: p.total, pagina: p.pagina, paginas: p.paginas, porPagina: p.porPagina },
      };
    },
  );

  app.get(
    '/opcoes',
    {
      config: { perm: 'manutencao:service_orders.view' },
      schema: { querystring: Manutencao.ConsultaOpcoesOs, response: { 200: Manutencao.OpcoesOs } },
    },
    async (req) => {
      const hid = unidadeDa(req);
      let atual = null;
      if (req.query.os) {
        const [o] = await db
          .select({ equipamentoId: so.equipmentId, responsavelId: so.assignedTo })
          .from(so)
          .where(and(eq(so.id, req.query.os), eq(so.hospitalId, hid)))
          .limit(1);
        atual = o ?? null;
      }
      return opcoesDaOs(db, hid, atual);
    },
  );

  // ----------------------------------------------------------- criação (MA62)
  app.post(
    '/',
    { config: { perm: comView('manutencao:service_orders.create') }, onRequest: conferirTamanho },
    async (req, reply) => {
      const lido = await lerOs(req, reply, false);
      if ('resposta' in lido) return lido.resposta;
      const { form, dados: d } = lido;
      const hid = unidadeDa(req);
      const erro = await validarOs(db, hid, d);
      if (erro) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, erro.mensagem, erro.campo);
      }
      const foto = await gravarFoto(config, form.arquivo);
      const fotoRecusada = (form.arquivo !== null || form.descartado) && foto === null;
      const quem = autoria(req);
      let criada: { id: number; numero: string };
      try {
        criada = await comNumeroDeOs(db, async (numero, tx) => {
          const [r] = await tx.insert(so).values({
            hospitalId: hid,
            equipmentId: d.equipamentoId,
            osNumber: numero,
            type: d.tipo,
            priority: d.prioridade,
            status: 'open',
            title: d.titulo,
            description: d.descricao,
            observation: d.observacao,
            photoPath: foto?.token ?? null,
            assignedTo: d.responsavelId,
            createdBy: quem.userId,
            scheduledDate: d.dataPrevista,
          });
          await gravarHistorico(
            tx,
            r.insertId,
            quem,
            T.historicoOsCriada,
            T.detalheOsCriada(d.tipo, d.prioridade),
          );
          return { id: r.insertId, numero };
        });
      } catch (erroBanco) {
        req.log.error({ err: erroBanco }, 'manutencao: criação de OS falhou');
        if (foto) await apagarSemErro(foto.caminho);
        return falhar(reply, 500, 'gravacao', M.falhaCriarOs);
      }
      await autenticado(req).auditar('create', 'service_orders', criada.id);
      return { mensagem: M.osCriada(criada.numero), tipo: 'sucesso' as const, ...criada, fotoRecusada };
    },
  );

  // -------------------------------------------------------- tela da OS (MA64)
  app.get(
    '/:id',
    {
      config: { perm: 'manutencao:service_orders.view' },
      schema: { params: Manutencao.ParamId, response: { 200: Manutencao.DetalheOs } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const [o] = await db
        .select({
          id: so.id,
          numero: so.osNumber,
          titulo: so.title,
          tipo: so.type,
          prioridade: so.priority,
          status: so.status,
          equipamentoId: so.equipmentId,
          responsavelId: so.assignedTo,
          dataPrevista: so.scheduledDate,
          descricao: so.description,
          observacao: so.observation,
          solucao: so.solution,
          horas: so.laborHours,
          custoHora: so.laborCostPerHour,
          inicioParada: so.downtimeStart,
          fimParada: so.downtimeEnd,
          foto: so.photoPath,
          assinatura: so.signatureData,
          token: so.anonymousToken,
        })
        .from(so)
        .where(and(eq(so.id, req.params.id), eq(so.hospitalId, hid)))
        .limit(1);
      if (!o) return recusar(reply, M.osNaoEncontrada, undefined, 404);
      const [pecas, historico, opcoes] = await Promise.all([
        db
          .select({
            id: manOsParts.id,
            pecaId: manOsParts.partId,
            nome: manParts.name,
            codigo: manParts.code,
            quantidade: manOsParts.quantity,
            custo: manOsParts.unitCost,
          })
          .from(manOsParts)
          .innerJoin(manParts, eq(manParts.id, manOsParts.partId))
          .where(eq(manOsParts.osId, o.id))
          .orderBy(asc(manOsParts.id)),
        db
          .select({
            acao: manOsHistory.action,
            detalhes: manOsHistory.details,
            usuario: manOsHistory.userName,
            em: manOsHistory.createdAt,
          })
          .from(manOsHistory)
          .where(eq(manOsHistory.osId, o.id))
          .orderBy(desc(manOsHistory.createdAt), desc(manOsHistory.id)),
        opcoesDaOs(db, hid, { equipamentoId: o.equipamentoId, responsavelId: o.responsavelId }),
      ]);
      const { horas, custoHora, foto, token, ...resto } = o;
      return {
        os: {
          ...resto,
          horasTrabalho: decimalOuNulo(horas),
          custoHora: decimalOuNulo(custoHora),
          temFoto: foto !== null && foto !== '',
        },
        pecas: pecas.map(({ custo, ...p }) => ({ ...p, custoUnitario: decimalOuNulo(custo) ?? 0 })),
        linkAnonimo: token ? linkAnonimo(config, token) : null,
        historico,
        opcoes,
      };
    },
  );

  // ------------------------------------------------------------ edição (MA65)
  app.put(
    '/:id',
    {
      config: { perm: comView('manutencao:service_orders.edit') },
      schema: { params: Manutencao.ParamId },
      onRequest: conferirTamanho,
    },
    async (req, reply) => {
      const lido = await lerOs(req, reply, true);
      if ('resposta' in lido) return lido.resposta;
      const { form, dados: d } = lido;
      const hid = unidadeDa(req);
      const id = req.params.id;
      const erro = await validarOs(db, hid, d);
      if (erro) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, erro.mensagem, erro.campo);
      }
      const [atual] = await db
        .select({ numero: so.osNumber })
        .from(so)
        .where(and(eq(so.id, id), eq(so.hospitalId, hid)))
        .limit(1);
      if (!atual) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, M.osNaoEncontrada, undefined, 404);
      }
      const foto = await gravarFoto(config, form.arquivo);
      const fotoRecusada = (form.arquivo !== null || form.descartado) && foto === null;
      const quem = autoria(req);
      try {
        await db.transaction(async (tx) => {
          await tx
            .update(so)
            .set({
              title: d.titulo,
              type: d.tipo,
              priority: d.prioridade,
              equipmentId: d.equipamentoId,
              assignedTo: d.responsavelId,
              scheduledDate: d.dataPrevista,
              description: d.descricao,
              observation: d.observacao,
              solution: d.solucao,
              laborHours: d.horasTrabalho === null ? null : String(d.horasTrabalho),
              laborCostPerHour: d.custoHora === null ? null : String(d.custoHora),
              ...(foto ? { photoPath: foto.token } : {}),
            })
            .where(and(eq(so.id, id), eq(so.hospitalId, hid)));
          await gravarHistorico(tx, id, quem, T.historicoOsEditada, T.detalheOsEditada(d.titulo));
        });
      } catch (erroBanco) {
        req.log.error({ err: erroBanco, os: id }, 'manutencao: edição de OS falhou');
        if (foto) await apagarSemErro(foto.caminho);
        return falhar(reply, 500, 'gravacao', M.falhaOperacao);
      }
      await autenticado(req).auditar('update', 'service_orders', id);
      return { mensagem: M.osAtualizada, tipo: 'sucesso' as const, id, numero: atual.numero, fotoRecusada };
    },
  );

  // ------------------------------------------------------------ status (MA63)
  app.post(
    '/:id/status',
    {
      config: { perm: comView('manutencao:service_orders.edit') },
      schema: { params: Manutencao.ParamId, body: Manutencao.MudancaStatusEntrada },
    },
    async (req, reply) => {
      const status = StatusOs.safeParse(req.body.status);
      if (!status.success) return recusar(reply, M.dadosInvalidos, 'status');
      const assinatura = req.body.assinatura;
      const comAssinatura =
        assinatura.startsWith(L.prefixoAssinatura) && assinatura.length <= L.assinaturaMaxCaracteres;
      const hid = unidadeDa(req);
      const id = req.params.id;
      const quem = autoria(req);
      let achou: boolean;
      try {
        achou = await db.transaction(async (tx) => {
          const [o] = await tx
            .select({ tipo: so.type, inicio: so.downtimeStart })
            .from(so)
            .where(and(eq(so.id, id), eq(so.hospitalId, hid)))
            .for('update');
          if (!o) return false;
          const s = status.data;
          await tx
            .update(so)
            .set({
              status: s,
              ...(s === 'in_progress' ? { startedAt: sql`NOW()` } : {}),
              ...(s === 'in_progress' && o.tipo === 'corrective' && !o.inicio
                ? { downtimeStart: sql`NOW()` }
                : {}),
              ...(s === 'completed' ? { completedAt: sql`NOW()`, downtimeEnd: sql`NOW()` } : {}),
              ...(comAssinatura ? { signatureData: assinatura } : {}),
            })
            .where(and(eq(so.id, id), eq(so.hospitalId, hid)));
          await gravarHistorico(
            tx,
            id,
            quem,
            T.historicoStatusAlterado,
            T.detalheStatusAlterado(ROTULOS_STATUS_OS[s]),
          );
          return true;
        });
      } catch (erroBanco) {
        req.log.error({ err: erroBanco, os: id }, 'manutencao: troca de status falhou');
        return falhar(reply, 500, 'gravacao', M.falhaOperacao);
      }
      if (!achou) return recusar(reply, M.osNaoEncontrada, undefined, 404);
      await autenticado(req).auditar('status_change', 'service_orders', id, T.auditoriaStatus(status.data));
      return { mensagem: M.statusAtualizado, tipo: 'sucesso' as const };
    },
  );

  // ---------------------------------------------------------- exclusão (MA68)
  app.delete(
    '/:id',
    { config: { perm: comView('manutencao:service_orders.delete') }, schema: { params: Manutencao.ParamId } },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const id = req.params.id;
      const quem = autenticado(req).usuario.id;
      let achou: boolean;
      try {
        achou = await db.transaction(async (tx) => {
          const [o] = await tx
            .select({ id: so.id })
            .from(so)
            .where(and(eq(so.id, id), eq(so.hospitalId, hid)))
            .for('update');
          if (!o) return false;
          // DM5 (padrão a confirmar pelo dono): as peças voltam ao estoque,
          // com a movimentação de entrada, antes de a cascata as levar.
          const pecas = await tx
            .select({ partId: manOsParts.partId, quantity: manOsParts.quantity })
            .from(manOsParts)
            .where(eq(manOsParts.osId, id))
            .orderBy(asc(manOsParts.id));
          for (const p of pecas) {
            await tx
              .update(manParts)
              .set({ quantity: sql`${manParts.quantity} + ${p.quantity}` })
              .where(eq(manParts.id, p.partId));
            await tx.insert(manStockMovements).values({
              hospitalId: hid,
              partId: p.partId,
              type: 'entry',
              quantity: p.quantity,
              reason: T.movimentoEntrada(id),
              createdBy: quem,
            });
          }
          // O histórico e as peças saem pela cascata (ON DELETE CASCADE).
          await tx.delete(so).where(and(eq(so.id, id), eq(so.hospitalId, hid)));
          return true;
        });
      } catch (erroBanco) {
        req.log.error({ err: erroBanco, os: id }, 'manutencao: exclusão de OS falhou');
        return falhar(reply, 500, 'gravacao', M.falhaExcluirOs);
      }
      if (!achou) return recusar(reply, M.osNaoEncontrada, undefined, 404);
      await autenticado(req).auditar('delete', 'service_orders', id);
      return { mensagem: M.osExcluida, tipo: 'sucesso' as const };
    },
  );

  // ------------------------------------------------------ link anônimo (MA74)
  app.post(
    '/:id/link-anonimo',
    {
      config: { perm: comView('manutencao:service_orders.edit') },
      schema: { params: Manutencao.ParamId, response: { 200: Manutencao.LinkAnonimoResposta } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const id = req.params.id;
      const ler = async () => {
        const [o] = await db
          .select({ token: so.anonymousToken })
          .from(so)
          .where(and(eq(so.id, id), eq(so.hospitalId, hid)))
          .limit(1);
        return o;
      };
      const antes = await ler();
      if (!antes) return recusar(reply, M.osNaoEncontrada, undefined, 404);
      let token = antes.token;
      if (!token) {
        // XM19: gera só se ainda não houver; o segundo pedido devolve o existente.
        await db
          .update(so)
          .set({ anonymousToken: tokenHex(16) })
          .where(
            and(
              eq(so.id, id),
              eq(so.hospitalId, hid),
              or(isNull(so.anonymousToken), eq(so.anonymousToken, '')),
            ),
          );
        token = (await ler())?.token ?? null;
      }
      if (!token) return recusar(reply, M.osNaoEncontrada, undefined, 404);
      return {
        mensagem: M.linkAnonimoGerado(token),
        tipo: 'sucesso' as const,
        token,
        link: linkAnonimo(config, token),
      };
    },
  );

  // ------------------------------------------------------------ peças (MA70)
  app.post(
    '/:id/pecas',
    {
      config: { perm: comView('manutencao:service_orders.edit') },
      schema: { params: Manutencao.ParamId, body: Manutencao.PecaNaOsEntrada },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const osId = req.params.id;
      const { pecaId, quantidade } = req.body;
      const quem = autenticado(req).usuario.id;
      type Resultado = 'ok' | 'os' | 'peca' | 'saldo';
      let r: Resultado;
      try {
        r = await db.transaction(async (tx): Promise<Resultado> => {
          const [o] = await tx
            .select({ id: so.id })
            .from(so)
            .where(and(eq(so.id, osId), eq(so.hospitalId, hid)))
            .for('update');
          if (!o) return 'os';
          const [peca] = await tx
            .select({ id: manParts.id, custo: manParts.unitCost })
            .from(manParts)
            .where(and(eq(manParts.id, pecaId), eq(manParts.hospitalId, hid)))
            .limit(1);
          if (!peca) return 'peca';
          // XM3: a baixa condicionada ao saldo no próprio UPDATE.
          const [baixa] = await tx
            .update(manParts)
            .set({ quantity: sql`${manParts.quantity} - ${quantidade}` })
            .where(and(eq(manParts.id, pecaId), sql`${manParts.quantity} >= ${quantidade}`));
          if (baixa.affectedRows === 0) return 'saldo';
          const custo = peca.custo ?? '0.00';
          const [ja] = await tx
            .select({ id: manOsParts.id })
            .from(manOsParts)
            .where(and(eq(manOsParts.osId, osId), eq(manOsParts.partId, pecaId)))
            .limit(1);
          if (ja) {
            await tx
              .update(manOsParts)
              .set({ quantity: sql`${manOsParts.quantity} + ${quantidade}`, unitCost: custo })
              .where(eq(manOsParts.id, ja.id));
          } else {
            await tx
              .insert(manOsParts)
              .values({ osId, partId: pecaId, quantity: quantidade, unitCost: custo });
          }
          await tx.insert(manStockMovements).values({
            hospitalId: hid,
            partId: pecaId,
            type: 'exit',
            quantity: quantidade,
            reason: T.movimentoSaida(osId),
            createdBy: quem,
          });
          return 'ok';
        });
      } catch (erroBanco) {
        req.log.error({ err: erroBanco, os: osId }, 'manutencao: peça não adicionada');
        return falhar(reply, 500, 'gravacao', M.falhaAdicionarPeca);
      }
      if (r === 'os') return recusar(reply, M.osNaoEncontrada, undefined, 404);
      if (r === 'peca') return recusar(reply, M.pecaNaoEncontrada, 'pecaId', 404);
      if (r === 'saldo') return recusar(reply, M.estoqueInsuficiente, 'quantidade', 409);
      return { mensagem: M.pecaAdicionada, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/:id/pecas/:osPecaId',
    {
      config: { perm: comView('manutencao:service_orders.edit') },
      schema: { params: Manutencao.ParamPecaDaOs },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const { id: osId, osPecaId } = req.params;
      const quem = autenticado(req).usuario.id;
      let achou: boolean;
      try {
        achou = await db.transaction(async (tx) => {
          const [op] = await tx
            .select({ partId: manOsParts.partId, quantity: manOsParts.quantity })
            .from(manOsParts)
            .innerJoin(so, eq(so.id, manOsParts.osId))
            .where(and(eq(manOsParts.id, osPecaId), eq(manOsParts.osId, osId), eq(so.hospitalId, hid)))
            .for('update');
          if (!op) return false;
          await tx
            .update(manParts)
            .set({ quantity: sql`${manParts.quantity} + ${op.quantity}` })
            .where(eq(manParts.id, op.partId));
          await tx.delete(manOsParts).where(eq(manOsParts.id, osPecaId));
          await tx.insert(manStockMovements).values({
            hospitalId: hid,
            partId: op.partId,
            type: 'entry',
            quantity: op.quantity,
            reason: T.movimentoEntrada(osId),
            createdBy: quem,
          });
          return true;
        });
      } catch (erroBanco) {
        req.log.error({ err: erroBanco, os: osId }, 'manutencao: peça não removida');
        return falhar(reply, 500, 'gravacao', M.falhaRemoverPeca);
      }
      if (!achou) return recusar(reply, M.pecaNaoEncontrada, undefined, 404);
      return { mensagem: M.pecaRemovida, tipo: 'sucesso' as const };
    },
  );

  // -------------------------------------------------------- assinatura (MA73)
  app.put(
    '/:id/assinatura',
    {
      config: { perm: comView('manutencao:service_orders.edit') },
      schema: { params: Manutencao.ParamId, body: Manutencao.AssinaturaEntrada },
    },
    async (req, reply) => {
      const a = req.body.assinatura;
      if (!a.startsWith(L.prefixoAssinatura) || a.length > L.assinaturaMaxCaracteres) {
        return recusar(reply, M.assinaturaInvalida, 'assinatura');
      }
      try {
        const [r] = await db
          .update(so)
          .set({ signatureData: a })
          .where(and(eq(so.id, req.params.id), eq(so.hospitalId, unidadeDa(req))));
        if (r.affectedRows === 0) {
          const [existe] = await db
            .select({ id: so.id })
            .from(so)
            .where(and(eq(so.id, req.params.id), eq(so.hospitalId, unidadeDa(req))))
            .limit(1);
          if (!existe) return recusar(reply, M.osNaoEncontrada, undefined, 404);
        }
      } catch (erroBanco) {
        req.log.error({ err: erroBanco, os: req.params.id }, 'manutencao: assinatura não gravada');
        return falhar(reply, 500, 'gravacao', M.falhaAssinatura);
      }
      return { mensagem: M.assinaturaSalva, tipo: 'sucesso' as const };
    },
  );

  // ------------------------------------------------------------- foto (MA67)
  app.get(
    '/:id/foto',
    {
      config: {
        perm: 'manutencao:service_orders.view',
        voltaSemSessao: (p) => `/manutencao/os/${(p as { id?: string }).id ?? ''}`,
      },
      schema: { params: Manutencao.ParamId },
    },
    async (req, reply) => {
      const [o] = await db
        .select({ foto: so.photoPath })
        .from(so)
        .where(and(eq(so.id, req.params.id), eq(so.hospitalId, unidadeDa(req))))
        .limit(1);
      if (!o) return recusar(reply, M.osNaoEncontrada, undefined, 404);
      const caminho = o.foto ? await caminhoDoToken(PERFIL_MANUTENCAO, raizes, o.foto) : null;
      if (!caminho) {
        return reply.code(404).type('text/plain; charset=utf-8').send('Arquivo não disponível.');
      }
      reply.header('cache-control', 'no-store');
      return enviarArquivoDoDisco(reply, caminho, {
        nome: basenamePhp(caminho),
        mime: await mimeReal(caminho),
        disposicao: 'inline',
        naoAcessivel: 'Arquivo não disponível.',
      });
    },
  );

  // -------------------------------------------------- exportação (MA92-MA95)
  /** Linhas por consulta da exportação (carga2-02). */
  const LINHAS_POR_CONSULTA = 5000;
  const exportar = async (req: FastifyRequest, reply: FastifyReply, formato: 'csv' | 'print') => {
    const hid = unidadeDa(req);
    const teto = config.MAN_CSV_MAX_LINHAS;
    const [c] = await db
      .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
      .from(so)
      .where(eq(so.hospitalId, hid));
    if ((c?.n ?? 0) > teto) return falhar(reply, 413, 'grande', M.csvAcimaDoTeto(teto));
    // Lidas em páginas e escritas em lotes, cedendo a vez ao laço de eventos
    // (carga2-02): a vaga limita quantas exportações rodam juntas, não a
    // parada que cada uma causa (ler e mapear 50 000 linhas de uma vez parava
    // o processo por meio segundo).
    const mapeadas: string[][] = [];
    let depoisDe: { createdAt: string; id: number } | null = null;
    while (mapeadas.length < teto) {
      const cursor: { createdAt: string; id: number } | null = depoisDe;
      const pagina: (LinhaExportacaoOs & { id: number })[] = await db
        .select({
          id: so.id,
          osNumber: so.osNumber,
          title: so.title,
          type: so.type,
          priority: so.priority,
          status: so.status,
          equipment: manEquipment.name,
          assetCode: manEquipment.assetCode,
          assigned: users.name,
          scheduledDate: so.scheduledDate,
          createdAt: so.createdAt,
          completedAt: so.completedAt,
          cost: so.cost,
        })
        .from(so)
        .leftJoin(manEquipment, eq(manEquipment.id, so.equipmentId))
        .leftJoin(users, eq(users.id, so.assignedTo))
        .where(
          cursor
            ? and(
                eq(so.hospitalId, hid),
                or(
                  lt(so.createdAt, cursor.createdAt),
                  and(eq(so.createdAt, cursor.createdAt), lt(so.id, cursor.id)),
                ),
              )
            : eq(so.hospitalId, hid),
        )
        .orderBy(desc(so.createdAt), desc(so.id))
        .limit(Math.min(LINHAS_POR_CONSULTA, teto - mapeadas.length));
      if (pagina.length === 0) break;
      for (const l of await mapearCedendo(pagina, (x) => linhaDaOs(x, formatarCodigo))) mapeadas.push(l);
      const ultima = pagina[pagina.length - 1]!;
      depoisDe = { createdAt: ultima.createdAt!, id: ultima.id };
      if (pagina.length < LINHAS_POR_CONSULTA) break;
    }
    await autenticado(req).auditar(
      'export',
      'service_orders',
      null,
      T.auditoriaExportacao(mapeadas.length, formato),
    );
    if (formato === 'print') {
      const nonce = novoNonce();
      return reply
        .type('text/html; charset=utf-8')
        .header('content-security-policy', cspDaImpressao(nonce))
        .header('cache-control', 'no-store')
        .send(
          Readable.from(
            pedacosDaImpressao({
              titulo: 'Ordens de Serviço',
              organizacao: await nomeDaOrganizacao(req),
              geradoEm: formatarDataPhp(agoraSaoPaulo(), 'd/m/Y H:i'),
              colunas: COLUNAS_OS,
              linhas: mapeadas,
              nonce,
            }),
          ),
        );
    }
    return reply
      .type('text/csv; charset=UTF-8')
      .header('content-disposition', `attachment; filename="ordens_servico_${carimboSaoPaulo()}.csv"`)
      .header('cache-control', 'no-store')
      .send(Readable.from(pedacosDoCsv(COLUNAS_OS, mapeadas)));
  };

  const permExportacao = { todas: ['manutencao:export.view', 'manutencao:service_orders.view'] } as const;
  // Numa vaga do trabalho pesado (carga1-03): uma por pessoa, poucas no processo.
  const carga = cargaDaManutencao(config);
  // Sem sessão, o CSV e a impressão voltam ao próprio endereço depois do
  // login (pela página do app que abre a do servidor), como o PHP (fid2-01).
  app.get(
    '/csv',
    { config: { perm: permExportacao, voltaSemSessao: () => '/manutencao/os/csv' } },
    async (req, reply) => carga.comVaga(req, reply, () => exportar(req, reply, 'csv')),
  );
  app.get(
    '/impressao',
    { config: { perm: permExportacao, voltaSemSessao: () => '/manutencao/os/impressao' } },
    async (req, reply) => carga.comVaga(req, reply, () => exportar(req, reply, 'print')),
  );
};
