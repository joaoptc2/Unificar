/**
 * Equipamentos (docs/porte-manutencao.md MA29–MA58): lista e filtros, opções
 * dos selects, cadastro e edição com o código de 12 dígitos, desativação,
 * histórico (totais e linha do tempo), códigos (garantir e lote, DM6), busca
 * por código (leitor USB ou QR) e a página de etiquetas. Sob
 * {BASE_PATH}/api/manutencao/equipamentos.
 *
 * Nenhum GET grava (XM1): o equipamento sem código não recebe um ao abrir a
 * lista, o histórico ou a etiqueta — só pelos POST explícitos e pela rotina.
 */
import { and, asc, desc, eq, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  manEquipment,
  manEquipmentCalibrations,
  manEquipmentCategories,
  manMaintenancePlans,
  manOsHistory,
  manOsParts,
  manParts,
  manSectors,
  manServiceOrders,
  settings,
  users,
  type Db,
} from '@unificar/db';
import { Manutencao, trimPhp } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { novoNonce } from '../../nucleo/documentos/pagina';
import { paletaDeImpressao } from '../../nucleo/documentos/paleta';
import { atribuirEmLote, codigoExiste, comCodigoNovo, contarSemCodigo, garantirCodigo } from './codigos';
import {
  bytesUtf8,
  likeContendo,
  nomeDaOrganizacao,
  paginar,
  raizAntiga,
  termoDoCodigo,
  tokenHex,
  unidadeDa,
  urlDaEtiqueta,
} from './comum';
import { cargaDaManutencao } from './carga';
import {
  cspDaEtiqueta,
  idsDaEtiqueta,
  opcoesDaEtiqueta,
  paginaDeEtiquetas,
  svgsDasEtiquetas,
} from './etiquetas';
import { custoDaOs, linhaDoTempo, totaisDoHistorico, type PecaDoHistorico } from './historico';
import { falhar, recusar } from './rotasConfiguracao';

const {
  MENSAGENS_MANUTENCAO: M,
  TEXTOS_GRAVADOS_MANUTENCAO: T,
  LIMITES_MANUTENCAO: L,
  LIMITES_COLUNAS_MANUTENCAO: LC,
  codigoValido,
  dataDigitadaValida,
  normalizarCodigo,
} = Manutencao;

const e = manEquipment;

/** As colunas de um equipamento que o formulário e o histórico mostram (§8). */
const colunasDoEquipamento = {
  id: e.id,
  codigo: e.assetCode,
  codigoPatrimonial: e.code,
  nome: e.name,
  fabricante: e.manufacturer,
  modelo: e.model,
  numeroSerie: e.serialNumber,
  dataAquisicao: e.acquisitionDate,
  dataInstalacao: e.installationDate,
  setorId: e.sectorId,
  categoriaId: e.categoryId,
  criticidade: e.criticality,
  status: e.status,
  vidaUtilAnos: e.usefulLifeYears,
  descricao: e.description,
};

/** Setores e categorias da unidade, de todos os status, por nome (MA34). */
export async function opcoesDoEquipamento(db: Db, hid: number): Promise<Manutencao.OpcoesEquipamento> {
  const [setores, categorias] = await Promise.all([
    db
      .select({ id: manSectors.id, rotulo: manSectors.name })
      .from(manSectors)
      .where(eq(manSectors.hospitalId, hid))
      .orderBy(asc(manSectors.name), asc(manSectors.id)),
    db
      .select({ id: manEquipmentCategories.id, rotulo: manEquipmentCategories.name })
      .from(manEquipmentCategories)
      .where(eq(manEquipmentCategories.hospitalId, hid))
      .orderBy(asc(manEquipmentCategories.name), asc(manEquipmentCategories.id)),
  ]);
  return { setores, categorias };
}

/**
 * As validações do cadastro e da edição (MA35, MA37), na ordem do PHP, e
 * depois os tetos das colunas e a unidade do setor e da categoria (XM9).
 * Devolve a primeira mensagem que falhou e o campo.
 */
async function validarEquipamento(
  db: Db,
  hid: number,
  d: Manutencao.EquipamentoColetado,
  idProprio: number,
): Promise<{ mensagem: string; campo: string } | null> {
  if (d.nome === '') return { mensagem: M.nomeEquipamentoObrigatorio, campo: 'nome' };
  if (d.codigo !== '' && !codigoValido(d.codigo)) return { mensagem: M.codigoInvalido, campo: 'codigo' };
  if (d.codigo !== '' && (await codigoExiste(db, d.codigo, idProprio))) {
    return { mensagem: M.codigoEmUso(d.codigo), campo: 'codigo' };
  }
  if (
    (d.dataAquisicao !== null && !dataDigitadaValida(d.dataAquisicao)) ||
    (d.dataInstalacao !== null && !dataDigitadaValida(d.dataInstalacao))
  ) {
    return {
      mensagem: M.dataEquipamentoInvalida,
      campo: d.dataAquisicao !== null ? 'dataAquisicao' : 'dataInstalacao',
    };
  }
  const tam = (t: string | null) => (t === null ? 0 : [...t].length);
  if (tam(d.nome) > LC.nomeEquipamento) return { mensagem: M.nomeEquipamentoLongo, campo: 'nome' };
  if (tam(d.codigoPatrimonial) > LC.codigoPatrimonial) {
    return {
      mensagem: M.campoLongo('O código patrimonial', LC.codigoPatrimonial),
      campo: 'codigoPatrimonial',
    };
  }
  if (tam(d.fabricante) > LC.fabricante)
    return { mensagem: M.campoLongo('O fabricante', LC.fabricante), campo: 'fabricante' };
  if (tam(d.modelo) > LC.modelo) return { mensagem: M.campoLongo('O modelo', LC.modelo), campo: 'modelo' };
  if (tam(d.numeroSerie) > LC.numeroSerie) {
    return { mensagem: M.campoLongo('O número de série', LC.numeroSerie), campo: 'numeroSerie' };
  }
  if (d.vidaUtilAnos !== null && (d.vidaUtilAnos < 0 || d.vidaUtilAnos > LC.vidaUtilMax)) {
    return { mensagem: M.vidaUtilInvalida, campo: 'vidaUtilAnos' };
  }
  if (d.descricao !== null && bytesUtf8(d.descricao) > LC.textoBytes) {
    return { mensagem: M.textoLongo('A descrição'), campo: 'descricao' };
  }
  if (d.setorId !== null) {
    const [s] = await db
      .select({ id: manSectors.id })
      .from(manSectors)
      .where(and(eq(manSectors.id, d.setorId), eq(manSectors.hospitalId, hid)))
      .limit(1);
    if (!s) return { mensagem: M.setorNaoEncontrado, campo: 'setorId' };
  }
  if (d.categoriaId !== null) {
    const [c] = await db
      .select({ id: manEquipmentCategories.id })
      .from(manEquipmentCategories)
      .where(and(eq(manEquipmentCategories.id, d.categoriaId), eq(manEquipmentCategories.hospitalId, hid)))
      .limit(1);
    if (!c) return { mensagem: M.categoriaNaoEncontrada, campo: 'categoriaId' };
  }
  return null;
}

/** Os campos gravados pelo cadastro e pela edição (o mesmo conjunto do PHP). */
function camposGravados(d: Manutencao.EquipamentoColetado) {
  return {
    sectorId: d.setorId,
    categoryId: d.categoriaId,
    code: d.codigoPatrimonial,
    name: d.nome,
    manufacturer: d.fabricante,
    model: d.modelo,
    serialNumber: d.numeroSerie,
    acquisitionDate: d.dataAquisicao,
    criticality: d.criticidade,
    status: d.status,
    description: d.descricao,
    installationDate: d.dataInstalacao,
    usefulLifeYears: d.vidaUtilAnos,
  };
}

export const rotasDosEquipamentos: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  // ------------------------------------------------------------------ lista
  app.get(
    '/',
    {
      config: { perm: 'manutencao:equipment.view' },
      schema: {
        querystring: Manutencao.FiltroEquipamentos,
        response: { 200: Manutencao.ListaEquipamentosResposta },
      },
    },
    async (req) => {
      const f = req.query;
      const hid = unidadeDa(req);
      const busca = trimPhp(f.busca);
      const condicoes: (SQL | undefined)[] = [eq(e.hospitalId, hid)];
      if (busca !== '') {
        const l = likeContendo(busca);
        condicoes.push(
          or(
            like(e.name, l),
            like(e.code, l),
            like(e.serialNumber, l),
            like(e.assetCode, likeContendo(termoDoCodigo(busca))),
          ),
        );
      }
      if (f.status !== '') condicoes.push(sql`${e.status} = ${f.status}`);
      if (f.criticidade !== '') condicoes.push(sql`${e.criticality} = ${f.criticidade}`);
      if (f.setor > 0) condicoes.push(eq(e.sectorId, f.setor));
      if (f.categoria > 0) condicoes.push(eq(e.categoryId, f.categoria));
      const onde = and(...condicoes);
      const [c] = await db
        .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(e)
        .where(onde);
      const p = paginar(c?.n ?? 0, f.pagina);
      const linhas = await db
        .select({
          id: e.id,
          codigo: e.assetCode,
          codigoPatrimonial: e.code,
          nome: e.name,
          fabricante: e.manufacturer,
          modelo: e.model,
          setor: manSectors.name,
          categoria: manEquipmentCategories.name,
          criticidade: e.criticality,
          status: e.status,
        })
        .from(e)
        .leftJoin(manSectors, eq(manSectors.id, e.sectorId))
        .leftJoin(manEquipmentCategories, eq(manEquipmentCategories.id, e.categoryId))
        .where(onde)
        .orderBy(desc(e.createdAt), desc(e.id))
        .limit(p.porPagina)
        .offset(p.deslocamento);
      return {
        itens: linhas,
        paginacao: { total: p.total, pagina: p.pagina, paginas: p.paginas, porPagina: p.porPagina },
        semCodigo: await contarSemCodigo(db),
      };
    },
  );

  app.get(
    '/opcoes',
    {
      config: { perm: 'manutencao:equipment.view' },
      schema: { response: { 200: Manutencao.OpcoesEquipamento } },
    },
    async (req) => opcoesDoEquipamento(db, unidadeDa(req)),
  );

  // --------------------------------------------------------- cadastro (MA35)
  app.post(
    '/',
    {
      config: { perm: 'manutencao:equipment.create' },
      schema: {
        body: Manutencao.EquipamentoEntrada,
        response: { 200: Manutencao.GravacaoEquipamentoResposta },
      },
    },
    async (req, reply) => {
      const d = req.body;
      const hid = unidadeDa(req);
      const erro = await validarEquipamento(db, hid, d, 0);
      if (erro) return recusar(reply, erro.mensagem, erro.campo);
      const inserir = async (codigo: string) => {
        const [r] = await db.insert(e).values({
          hospitalId: hid,
          ...camposGravados(d),
          assetCode: codigo,
          qrToken: tokenHex(16),
        });
        return { id: r.insertId, codigo };
      };
      let gravado: { id: number; codigo: string };
      try {
        // Código informado à mão: exatamente ele; automático: repete na colisão.
        gravado = d.codigo !== '' ? await inserir(d.codigo) : await comCodigoNovo(db, inserir);
      } catch (erroBanco) {
        req.log.error({ err: erroBanco }, 'manutencao: cadastro de equipamento falhou');
        return falhar(reply, 500, 'gravacao', M.falhaSalvarEquipamento);
      }
      await autenticado(req).auditar('create', 'equipment', gravado.id, T.auditoriaCodigo(gravado.codigo));
      return { mensagem: M.equipamentoAdicionado(gravado.codigo), tipo: 'sucesso' as const, ...gravado };
    },
  );

  // ----------------------------------------------------------- edição (MA36)
  app.get(
    '/:id/formulario',
    {
      config: { perm: 'manutencao:equipment.edit' },
      schema: { params: Manutencao.ParamId, response: { 200: Manutencao.EquipamentoEmEdicao } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const [eq1] = await db
        .select(colunasDoEquipamento)
        .from(e)
        .where(and(eq(e.id, req.params.id), eq(e.hospitalId, hid)))
        .limit(1);
      if (!eq1) return recusar(reply, M.equipamentoNaoEncontrado, undefined, 404);
      return { equipamento: eq1, opcoes: await opcoesDoEquipamento(db, hid) };
    },
  );

  app.put(
    '/:id',
    {
      config: { perm: 'manutencao:equipment.edit' },
      schema: {
        params: Manutencao.ParamId,
        body: Manutencao.EquipamentoEntrada,
        response: { 200: Manutencao.GravacaoEquipamentoResposta },
      },
    },
    async (req, reply) => {
      const d = req.body;
      const id = req.params.id;
      const hid = unidadeDa(req);
      const erro = await validarEquipamento(db, hid, d, id);
      if (erro) return recusar(reply, erro.mensagem, erro.campo);
      const [atual] = await db
        .select({ codigo: e.assetCode })
        .from(e)
        .where(and(eq(e.id, id), eq(e.hospitalId, hid)))
        .limit(1);
      if (!atual) return recusar(reply, M.equipamentoNaoEncontrado, undefined, 404);
      const gravar = async (codigo: string) => {
        await db
          .update(e)
          .set({ ...camposGravados(d), assetCode: codigo })
          .where(and(eq(e.id, id), eq(e.hospitalId, hid)));
        return codigo;
      };
      let codigo: string;
      try {
        // Informado substitui; em branco mantém o atual ou, se não houver, gera um.
        if (d.codigo !== '') codigo = await gravar(d.codigo);
        else if (atual.codigo !== null && atual.codigo !== '') codigo = await gravar(atual.codigo);
        else codigo = await comCodigoNovo(db, gravar);
      } catch (erroBanco) {
        req.log.error({ err: erroBanco }, 'manutencao: edição de equipamento falhou');
        return falhar(reply, 500, 'gravacao', M.falhaSalvarEquipamento);
      }
      await autenticado(req).auditar(
        'update',
        'equipment',
        id,
        codigo !== atual.codigo ? T.auditoriaCodigo(codigo) : null,
      );
      return { mensagem: M.equipamentoAtualizado, tipo: 'sucesso' as const, id, codigo };
    },
  );

  // ------------------------------------------------------ desativação (MA38)
  app.post(
    '/:id/desativar',
    {
      config: { perm: 'manutencao:equipment.delete' },
      schema: { params: Manutencao.ParamId, body: Manutencao.DesativacaoEntrada },
    },
    async (req, reply) => {
      const motivo = req.body.motivo;
      if (motivo !== null && bytesUtf8(motivo) > LC.textoBytes) {
        return recusar(reply, M.textoLongo('O motivo'), 'motivo');
      }
      try {
        const [r] = await db
          .update(e)
          .set({ status: 'inactive', deactivationDate: sql`NOW()`, deactivationReason: motivo })
          .where(and(eq(e.id, req.params.id), eq(e.hospitalId, unidadeDa(req))));
        // XM21: id inexistente (ou de outra unidade) → 404; o PHP respondia sucesso.
        if (r.affectedRows === 0) return recusar(reply, M.equipamentoNaoEncontrado, undefined, 404);
      } catch (erroBanco) {
        req.log.error({ err: erroBanco }, 'manutencao: desativação de equipamento falhou');
        return falhar(reply, 500, 'gravacao', M.falhaDesativarEquipamento);
      }
      await autenticado(req).auditar('deactivate', 'equipment', req.params.id);
      return { mensagem: M.equipamentoDesativado, tipo: 'sucesso' as const };
    },
  );

  // ------------------------------------------------------- histórico (MA48)
  app.get(
    '/:id/historico',
    {
      config: { perm: 'manutencao:equipment.view' },
      schema: { params: Manutencao.ParamId, response: { 200: Manutencao.HistoricoEquipamento } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const id = req.params.id;
      const [eq1] = await db
        .select({
          ...colunasDoEquipamento,
          setor: manSectors.name,
          categoria: manEquipmentCategories.name,
          criadoEm: e.createdAt,
          desativadoEm: e.deactivationDate,
          motivoDesativacao: e.deactivationReason,
        })
        .from(e)
        .leftJoin(manSectors, eq(manSectors.id, e.sectorId))
        .leftJoin(manEquipmentCategories, eq(manEquipmentCategories.id, e.categoryId))
        .where(and(eq(e.id, id), eq(e.hospitalId, hid)))
        .limit(1);
      if (!eq1) return recusar(reply, M.equipamentoNaoEncontrado, undefined, 404);

      const so = manServiceOrders;
      const os = await db
        .select({
          id: so.id,
          osNumber: so.osNumber,
          title: so.title,
          type: so.type,
          status: so.status,
          priority: so.priority,
          createdAt: so.createdAt,
          completedAt: so.completedAt,
          downtimeStart: so.downtimeStart,
          downtimeEnd: so.downtimeEnd,
          cost: so.cost,
          laborHours: so.laborHours,
          laborCostPerHour: so.laborCostPerHour,
          techName: users.name,
        })
        .from(so)
        .leftJoin(users, eq(users.id, so.assignedTo))
        .where(and(eq(so.equipmentId, id), eq(so.hospitalId, hid)))
        .orderBy(desc(so.createdAt), desc(so.id));
      const ids = os.map((o) => o.id);
      const pecasPorOs = new Map<number, PecaDoHistorico[]>();
      let status: {
        osId: number;
        action: string;
        details: string | null;
        userName: string | null;
        createdAt: string;
      }[] = [];
      if (ids.length > 0) {
        const pecas = await db
          .select({
            osId: manOsParts.osId,
            quantity: manOsParts.quantity,
            unitCost: manOsParts.unitCost,
            createdAt: manOsParts.createdAt,
            partName: manParts.name,
            partCode: manParts.code,
          })
          .from(manOsParts)
          .innerJoin(manParts, eq(manParts.id, manOsParts.partId))
          .where(inArray(manOsParts.osId, ids))
          .orderBy(asc(manOsParts.createdAt), asc(manOsParts.id));
        for (const p of pecas) {
          const lista = pecasPorOs.get(p.osId) ?? [];
          lista.push(p);
          pecasPorOs.set(p.osId, lista);
        }
        status = await db
          .select({
            osId: manOsHistory.osId,
            action: manOsHistory.action,
            details: manOsHistory.details,
            userName: manOsHistory.userName,
            createdAt: manOsHistory.createdAt,
          })
          .from(manOsHistory)
          .where(and(inArray(manOsHistory.osId, ids), eq(manOsHistory.action, T.historicoStatusAlterado)))
          .orderBy(asc(manOsHistory.createdAt), asc(manOsHistory.id));
      }
      const calibracoes = await db
        .select({
          calibrationDate: manEquipmentCalibrations.calibrationDate,
          nextDate: manEquipmentCalibrations.nextDate,
          result: manEquipmentCalibrations.result,
          responsibleBody: manEquipmentCalibrations.responsibleBody,
          responsiblePerson: manEquipmentCalibrations.responsiblePerson,
          cost: manEquipmentCalibrations.cost,
        })
        .from(manEquipmentCalibrations)
        .where(
          and(eq(manEquipmentCalibrations.equipmentId, id), eq(manEquipmentCalibrations.hospitalId, hid)),
        )
        .orderBy(desc(manEquipmentCalibrations.calibrationDate), desc(manEquipmentCalibrations.id));
      const planos = await db
        .select({
          id: manMaintenancePlans.id,
          title: manMaintenancePlans.title,
          frequency: manMaintenancePlans.frequency,
          nextDate: manMaintenancePlans.nextDate,
          lastExecuted: manMaintenancePlans.lastExecuted,
          status: manMaintenancePlans.status,
          createdAt: manMaintenancePlans.createdAt,
        })
        .from(manMaintenancePlans)
        .where(and(eq(manMaintenancePlans.equipmentId, id), eq(manMaintenancePlans.hospitalId, hid)))
        .orderBy(asc(manMaintenancePlans.nextDate), asc(manMaintenancePlans.id));

      const base = {
        codigo: eq1.codigo,
        createdAt: eq1.criadoEm,
        installationDate: eq1.dataInstalacao,
        acquisitionDate: eq1.dataAquisicao,
        deactivationDate: eq1.desativadoEm,
        deactivationReason: eq1.motivoDesativacao,
      };
      const agora = Math.floor(Date.now() / 1000);
      const { criadoEm: _c, ...equipamento } = eq1;
      return {
        equipamento: { ...equipamento, unidade: await nomeDaOrganizacao(req) },
        urlEtiqueta: eq1.codigo ? urlDaEtiqueta(config, eq1.codigo) : null,
        totais: totaisDoHistorico(base, os, pecasPorOs, calibracoes, agora),
        eventos: linhaDoTempo(base, os, pecasPorOs, status, calibracoes, planos),
        os: os.map((o) => ({
          id: o.id,
          numero: o.osNumber,
          titulo: o.title,
          tipo: o.type,
          prioridade: o.priority,
          status: o.status,
          tecnico: o.techName,
          criadaEm: o.createdAt,
          concluidaEm: o.completedAt,
          custo: custoDaOs(o, pecasPorOs.get(o.id) ?? []),
        })),
        calibracoes: calibracoes.map((c) => ({
          data: c.calibrationDate,
          proxima: c.nextDate,
          resultado: c.result,
          orgao: c.responsibleBody,
          responsavel: c.responsiblePerson,
          custo: Number.parseFloat(c.cost ?? '0') || 0,
        })),
        planos: planos.map((p) => ({
          id: p.id,
          titulo: p.title,
          frequencia: p.frequency,
          proxima: p.nextDate,
          ultimaExecucao: p.lastExecuted,
          status: p.status,
        })),
      };
    },
  );

  // ---------------------------------------------------------- códigos (DM6)
  app.post(
    '/:id/codigo',
    {
      config: { perm: 'manutencao:equipment.view' },
      schema: { params: Manutencao.ParamId, response: { 200: Manutencao.CodigoGarantidoResposta } },
    },
    async (req, reply) => {
      const [existe] = await db
        .select({ id: e.id })
        .from(e)
        .where(and(eq(e.id, req.params.id), eq(e.hospitalId, unidadeDa(req))))
        .limit(1);
      if (!existe) return recusar(reply, M.equipamentoNaoEncontrado, undefined, 404);
      try {
        const codigo = await garantirCodigo(db, req.params.id);
        if (codigo === null) return recusar(reply, M.equipamentoNaoEncontrado, undefined, 404);
        return { codigo };
      } catch (erroBanco) {
        req.log.error({ err: erroBanco, equipamento: req.params.id }, 'manutencao: código não atribuído');
        return falhar(reply, 500, 'gravacao', M.codigoUnicoFalhou);
      }
    },
  );

  app.post(
    '/codigos',
    {
      config: { perm: 'manutencao:equipment.edit' },
      schema: { response: { 200: Manutencao.LoteDeCodigosResposta } },
    },
    async (req) => {
      const atribuidos = await atribuirEmLote(db, L.codigosPorLoteTela, (id) =>
        req.log.warn({ equipamento: id }, 'manutencao: código não atribuído no lote'),
      );
      return { atribuidos, restam: await contarSemCodigo(db) };
    },
  );

  // ------------------------------------------------- busca por código (MA47)
  app.get(
    '/buscar',
    {
      config: { perm: 'manutencao:equipment.view' },
      schema: {
        querystring: Manutencao.BuscaPorCodigo,
        response: { 200: Manutencao.BuscaPorCodigoResposta },
      },
    },
    async (req) => {
      const bruto = trimPhp(req.query.codigo);
      const digitos = normalizarCodigo(bruto);
      if (bruto === '') return { id: null, aviso: null };
      const hid = unidadeDa(req);
      let achado: number | null = null;
      let aviso: string | null = null;
      if (digitos.length === 12) {
        const [r] = await db
          .select({ id: e.id })
          .from(e)
          .where(and(eq(e.assetCode, digitos), eq(e.hospitalId, hid)))
          .limit(1);
        achado = r?.id ?? null;
        if (achado === null && !codigoValido(digitos)) aviso = M.buscaCodigoDvInvalido(digitos);
      }
      if (achado === null) {
        const [r] = await db
          .select({ id: e.id })
          .from(e)
          .where(and(eq(e.hospitalId, hid), or(eq(e.code, bruto), eq(e.serialNumber, bruto))))
          .orderBy(asc(e.id))
          .limit(1);
        achado = r?.id ?? null;
      }
      if (achado !== null) return { id: achado, aviso: null };
      return { id: null, aviso: aviso ?? M.buscaNadaEncontrado(bruto) };
    },
  );

  // --------------------------------------------------------- etiquetas (§3.5)
  app.get(
    '/etiquetas',
    {
      config: {
        perm: 'manutencao:equipment.view',
        voltaSemSessao: () => '/manutencao/equipamentos',
      },
      schema: { querystring: Manutencao.ConsultaEtiquetas },
    },
    async (req, reply) =>
      cargaDaManutencao(config).comVaga(req, reply, async () => {
        const q = req.query;
        const ids = idsDaEtiqueta(q.ids, q.id);
        const opcoes = opcoesDaEtiqueta(q);
        const hid = unidadeDa(req);
        const linhas =
          ids.length === 0
            ? []
            : await db
                .select({
                  id: e.id,
                  nome: e.name,
                  codigo: e.assetCode,
                  codigoPatrimonial: e.code,
                  setor: manSectors.name,
                })
                .from(e)
                .leftJoin(manSectors, eq(manSectors.id, e.sectorId))
                .where(and(eq(e.hospitalId, hid), inArray(e.id, ids)));
        const porId = new Map(linhas.map((l) => [l.id, l]));
        const itens = [];
        let semCodigo = 0;
        for (const id of ids) {
          const l = porId.get(id);
          if (!l) continue;
          if (!l.codigo) {
            semCodigo++;
            continue;
          }
          itens.push({ ...l, codigo: l.codigo });
        }
        const [paleta, organizacao, logo] = await Promise.all([
          paletaDeImpressao(db, hid),
          nomeDaOrganizacao(req),
          logoDaMarca(db, raizAntiga(config)),
        ]);
        const nonce = novoNonce();
        const urlDoQr = (c: string) => urlDaEtiqueta(config, c);
        const svgs = await svgsDasEtiquetas(itens, opcoes, urlDoQr);
        const html = paginaDeEtiquetas({
          svgs,
          itens,
          semCodigo,
          ids,
          opcoes,
          organizacao,
          paleta,
          logo,
          urlDaRota: `${config.BASE_PATH}/api/manutencao/equipamentos/etiquetas`,
          urlDoQr,
          nonce,
        });
        return reply
          .type('text/html; charset=utf-8')
          .header('content-security-policy', cspDaEtiqueta(nonce, opcoes.tinta === 'cor' ? logo : ''))
          .header('referrer-policy', 'no-referrer')
          .header('cache-control', 'no-store')
          .send(html);
      }),
  );
};

/**
 * O logotipo da marca (settings brand.logo) servido pelo PHP: só um caminho
 * relativo simples (uploads/...), na raiz antiga. URL absoluta gravada ou
 * caminho estranho → sem logo (a etiqueta sai só com o nome).
 */
async function logoDaMarca(db: Db, raiz: string): Promise<string> {
  const [r] = await db
    .select({ v: settings.settingValue })
    .from(settings)
    .where(eq(settings.settingKey, 'brand.logo'))
    .limit(1);
  const caminho = (r?.v ?? '').trim().replace(/^\/+/, '');
  if (caminho === '' || caminho.includes('..') || !/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(caminho)) return '';
  return `${raiz}/${caminho}`;
}
