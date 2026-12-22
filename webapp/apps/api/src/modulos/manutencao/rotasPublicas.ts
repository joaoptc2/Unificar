/**
 * Páginas públicas da Manutenção, sem login (docs/porte-manutencao.md
 * MA78–MA84; §3.3): o QR do local (limpeza e chamado de manutenção com
 * foto), a consulta anônima da OS e o rastreamento (sem nomes: DM3, XM6).
 * Contexto PÚBLICO (limite global por IP, conferência de origem nos POST),
 * nunca o sem rastro: não é o canal de denúncias.
 *
 * Proteções próprias (XM5, DM8 — padrão a confirmar pelo dono): os dois POST
 * têm um limite por IP (10 em 10 minutos) e por local (60 por hora), no
 * Redis (chaves rl:man:, o local pelo resumo do token); o chamado tem teto de
 * 6 MB no pedido e 5 MB na foto, lidos em fluxo; token vazio, inválido,
 * inexistente ou de local inativo têm a mesma resposta depois da mesma
 * consulta; toda resposta leva x-robots-tag noindex.
 *
 * Nada é auditado (sem sessão, MA98) e o log leva só ids.
 */
import { createHash } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import multipart from '@fastify/multipart';
import {
  manEquipment,
  manHospitals,
  manOsHistory,
  manQrLocations,
  manSectors,
  manServiceOrders,
  type Db,
} from '@unificar/db';
import { Manutencao, trimPhp } from '@unificar/shared';
import {
  PERFIL_MANUTENCAO,
  PedidoRecusado,
  apagarSemErro,
  opcoesDoMultipart,
  pedidoGrandeDemais,
} from '../../nucleo/arquivos';
import { ipDoCliente } from '../../nucleo/auditoria';
import { notificar } from '../../nucleo/notificacoes';
import { gestoresDoAviso } from './avisos';
import { SLUG, bytesUtf8, tokenHex } from './comum';
import { falhar, recusar } from './rotasConfiguracao';
import { gravarFoto, lerFormularioComFoto, MENSAGENS_ENVIO } from './fotos';
import { comNumeroDeOs, gravarHistorico } from './rotasOs';

const {
  MENSAGENS_MANUTENCAO: M,
  TEXTOS_GRAVADOS_MANUTENCAO: T,
  LIMITES_MANUTENCAO: L,
  LIMITES_COLUNAS_MANUTENCAO: LC,
} = Manutencao;

const TOKEN = /^[a-f0-9]{1,64}$/;
const SISTEMA = { userId: null, userName: T.usuarioSistema } as const;

interface LocalAtivo {
  id: number;
  hospitalId: number;
  nome: string;
  setor: string | null;
  unidade: string | null;
}

export const rotasPublicasDaManutencao: FastifyPluginAsyncZod = async (app) => {
  const { config, redis } = app.deps;
  const { db } = app.deps.banco;

  await app.register(
    multipart,
    opcoesDoMultipart(PERFIL_MANUTENCAO, { quantos: 6, bytesPorCampo: 128 * 1024 }),
  );

  app.addHook('onSend', async (_req, reply, corpo) => {
    reply.header('x-robots-tag', 'noindex, nofollow');
    reply.header('cache-control', 'no-store');
    return corpo;
  });

  const naoEncontrado = (reply: FastifyReply, mensagem: string) =>
    reply.code(404).send({ erro: 'nao_encontrado', mensagem });

  /** O local ativo do token (com o setor e a unidade); token fora do formato faz a mesma consulta e não acha. */
  async function localDoToken(bruto: string): Promise<LocalAtivo | null> {
    const token = trimPhp(bruto);
    const valido = TOKEN.test(token);
    const [l] = await db
      .select({
        id: manQrLocations.id,
        hospitalId: manQrLocations.hospitalId,
        nome: manQrLocations.name,
        setor: manSectors.name,
        unidade: manHospitals.name,
      })
      .from(manQrLocations)
      .leftJoin(manSectors, eq(manSectors.id, manQrLocations.sectorId))
      .leftJoin(manHospitals, eq(manHospitals.id, manQrLocations.hospitalId))
      .where(and(eq(manQrLocations.token, valido ? token : ''), eq(manQrLocations.status, 'active')))
      .limit(1);
    return valido && l ? l : null;
  }

  /** Conta um pedido numa janela (INCR + EXPIRE) e diz se passou do limite. */
  async function passou(chave: string, limite: number, janelaSeg: number): Promise<boolean> {
    const n = await redis.incr(chave);
    if (n === 1) await redis.expire(chave, janelaSeg);
    return n > limite;
  }

  /** O limite por IP dos dois POST (antes de qualquer consulta). */
  async function limitePorIp(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
    if (await passou(`rl:man:ip:${ipDoCliente(req.ip)}`, config.RATE_LIMIT_MAN_PUBLICO_IP, 600)) {
      reply.header('retry-after', '600');
      return falhar(reply, 429, 'muitas_requisicoes', M.muitasSolicitacoes);
    }
  }

  /** O limite por local (o resumo do token, não o token). */
  async function limitePorLocal(localId: number): Promise<boolean> {
    const chave = `rl:man:local:${createHash('sha256').update(String(localId)).digest('hex').slice(0, 16)}`;
    return passou(chave, config.RATE_LIMIT_MAN_PUBLICO_LOCAL, 3600);
  }

  const observacao = (l: LocalAtivo) => T.observacaoLocal(l.nome, l.setor);

  // ---------------------------------------------------- QR do local (MA78)
  app.get(
    '/locais',
    {
      config: { public: true },
      schema: { querystring: Manutencao.ConsultaToken, response: { 200: Manutencao.LocalPublico } },
    },
    async (req, reply) => {
      if (trimPhp(req.query.token) === '') return naoEncontrado(reply, M.qrSemToken);
      const l = await localDoToken(req.query.token);
      if (!l) return naoEncontrado(reply, M.qrLocalNaoEncontrado);
      return { nome: l.nome, setor: l.setor, unidade: l.unidade };
    },
  );

  // ----------------------------------------------- limpeza pelo QR (MA80)
  app.post(
    '/locais/limpeza',
    {
      config: { public: true },
      schema: { body: Manutencao.PedidoLimpezaEntrada, response: { 200: Manutencao.PedidoPublicoResposta } },
      onRequest: limitePorIp,
    },
    async (req, reply) => {
      if (trimPhp(req.body.token) === '') return naoEncontrado(reply, M.qrSemToken);
      const l = await localDoToken(req.body.token);
      if (!l) return naoEncontrado(reply, M.qrLocalNaoEncontrado);
      if (await limitePorLocal(l.id)) {
        reply.header('retry-after', '3600');
        return falhar(reply, 429, 'muitas_requisicoes', M.muitasSolicitacoes);
      }
      try {
        const gestores = await gestoresDoAviso(db, 'service_orders.edit');
        const numero = await comNumeroDeOs(db, async (numero, tx) => {
          const [r] = await tx.insert(manServiceOrders).values({
            hospitalId: l.hospitalId,
            equipmentId: null,
            osNumber: numero,
            type: 'corrective',
            priority: 'medium',
            status: 'open',
            title: T.tituloLimpeza(l.nome),
            description: T.descricaoLimpeza,
            observation: observacao(l),
            anonymousToken: tokenHex(16),
          });
          await gravarHistorico(tx, r.insertId, SISTEMA, T.historicoLimpeza, T.detalheLocal(l.nome));
          if (gestores.length > 0) {
            // Na mesma transação (XM3): a OS, o histórico e os avisos, ou nada.
            await notificar(tx, {
              destinatarios: gestores.map((g) => g.id),
              modulo: SLUG,
              tipo: 'warning',
              titulo: T.notificacaoLimpezaTitulo,
              mensagem: T.notificacaoLimpezaMensagem(l.nome, l.setor, numero),
              link: T.linkDaOs(r.insertId),
            });
          }
          return numero;
        });
        // O token anônimo não volta a quem pediu (MA80).
        return { numero, mensagem: M.limpezaRegistrada(numero, l.nome) };
      } catch (e) {
        req.log.error({ err: e, local: l.id }, 'manutencao: solicitação de limpeza falhou');
        return falhar(reply, 500, 'gravacao', M.falhaLimpeza);
      }
    },
  );

  // --------------------------------------------- chamado pelo QR (MA81)
  app.post(
    '/locais/chamado',
    {
      config: { public: true },
      onRequest: async (req, reply) => {
        if (pedidoGrandeDemais(req, L.pedidoChamadoBytesMax)) {
          reply.header('connection', 'close');
          return falhar(reply, 413, 'grande', MENSAGENS_ENVIO.pedidoGrande);
        }
        return limitePorIp(req, reply);
      },
    },
    async (req, reply) => {
      let form;
      try {
        form = await lerFormularioComFoto(
          req,
          config,
          new Set(['token', 'titulo', 'descricao']),
          L.pedidoChamadoBytesMax,
        );
      } catch (e) {
        if (e instanceof PedidoRecusado)
          return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
        throw e;
      }
      const descartar = () => apagarSemErro(form.arquivo?.temporario);
      const lido = Manutencao.ChamadoPublicoEntrada.safeParse(form.campos);
      if (!lido.success || form.cortados.size > 0) {
        await descartar();
        return falhar(reply, 422, 'validacao', M.dadosInvalidos);
      }
      const d = lido.data;
      if (trimPhp(d.token) === '') {
        await descartar();
        return naoEncontrado(reply, M.qrSemToken);
      }
      const l = await localDoToken(d.token);
      if (!l) {
        await descartar();
        return naoEncontrado(reply, M.qrLocalNaoEncontrado);
      }
      if (d.titulo === '') {
        await descartar();
        return recusar(reply, M.informeTituloChamado, 'titulo');
      }
      if ([...d.titulo].length > LC.tituloOs) {
        await descartar();
        return recusar(reply, M.tituloLongo, 'titulo');
      }
      if (d.descricao !== null && bytesUtf8(d.descricao) > LC.textoBytes) {
        await descartar();
        return recusar(reply, M.textoLongo('A descrição'), 'descricao');
      }
      if (await limitePorLocal(l.id)) {
        await descartar();
        reply.header('retry-after', '3600');
        return falhar(reply, 429, 'muitas_requisicoes', M.muitasSolicitacoes);
      }
      const foto = await gravarFoto(config, form.arquivo);
      try {
        const numero = await comNumeroDeOs(db, async (numero, tx) => {
          const [r] = await tx.insert(manServiceOrders).values({
            hospitalId: l.hospitalId,
            equipmentId: null,
            osNumber: numero,
            type: 'corrective',
            priority: 'medium',
            status: 'open',
            title: d.titulo,
            description: d.descricao,
            photoPath: foto?.token ?? null,
            observation: observacao(l),
            anonymousToken: tokenHex(16),
          });
          await gravarHistorico(tx, r.insertId, SISTEMA, T.historicoChamado, T.detalheLocal(l.nome));
          return numero;
        });
        // DM10 (padrão a confirmar pelo dono): o chamado continua sem notificação (PDM8).
        return { numero, mensagem: M.chamadoAberto(numero, l.nome) };
      } catch (e) {
        req.log.error({ err: e, local: l.id }, 'manutencao: chamado público falhou');
        if (foto) await apagarSemErro(foto.caminho);
        return falhar(reply, 500, 'gravacao', M.falhaChamado);
      }
    },
  );

  // ------------------------------------------------- consulta anônima (MA82)
  app.get(
    '/os',
    {
      config: { public: true },
      schema: { querystring: Manutencao.ConsultaToken, response: { 200: Manutencao.OsAnonima } },
    },
    async (req, reply) => {
      const token = trimPhp(req.query.token);
      if (token === '') return naoEncontrado(reply, M.osAnonimaSemToken);
      const so = manServiceOrders;
      try {
        const [o] = await db
          .select({
            numero: so.osNumber,
            unidade: manHospitals.name,
            status: so.status,
            titulo: so.title,
            tipo: so.type,
            equipamento: manEquipment.name,
            criadaEm: so.createdAt,
            dataPrevista: so.scheduledDate,
            descricao: so.description,
            observacao: so.observation,
            solucao: so.solution,
          })
          .from(so)
          .leftJoin(manEquipment, eq(manEquipment.id, so.equipmentId))
          .leftJoin(manHospitals, eq(manHospitals.id, so.hospitalId))
          .where(eq(so.anonymousToken, TOKEN.test(token) ? token : ''))
          .limit(1);
        if (!o || !TOKEN.test(token)) return naoEncontrado(reply, M.osAnonimaNaoEncontrada);
        return o;
      } catch (e) {
        req.log.error({ err: e }, 'manutencao: consulta anônima falhou');
        return falhar(reply, 500, 'erro', M.falhaBuscarOs);
      }
    },
  );

  // ------------------------------------------------------- rastreamento (MA83)
  app.get(
    '/rastreamento',
    {
      config: { public: true },
      schema: { querystring: Manutencao.ConsultaToken, response: { 200: Manutencao.OsRastreada } },
    },
    async (req, reply) => {
      const token = trimPhp(req.query.token);
      if (token === '') return naoEncontrado(reply, M.rastreamentoSemToken);
      try {
        return (await osRastreada(db, token)) ?? naoEncontrado(reply, M.rastreamentoNaoEncontrado);
      } catch (e) {
        req.log.error({ err: e }, 'manutencao: rastreamento falhou');
        return falhar(reply, 500, 'erro', M.falhaBuscarOs);
      }
    },
  );
};

/**
 * A OS do token de rastreamento (MA83) SEM NOMES de pessoas (DM3, XM6 —
 * padrão a confirmar pelo dono): o histórico mostra ação, detalhes e data.
 * Nenhum código gera o tracking_token hoje: só tokens antigos respondem.
 */
export async function osRastreada(db: Db, token: string): Promise<Manutencao.OsRastreada | null> {
  if (!TOKEN.test(token)) {
    await db
      .select({ id: manServiceOrders.id })
      .from(manServiceOrders)
      .where(eq(manServiceOrders.trackingToken, ''))
      .limit(1);
    return null;
  }
  const so = manServiceOrders;
  const [o] = await db
    .select({
      id: so.id,
      numero: so.osNumber,
      unidade: manHospitals.name,
      status: so.status,
      titulo: so.title,
      tipo: so.type,
      equipamento: manEquipment.name,
      setor: manSectors.name,
      criadaEm: so.createdAt,
      atualizadaEm: so.updatedAt,
      descricao: so.description,
      solucao: so.solution,
    })
    .from(so)
    .leftJoin(manEquipment, eq(manEquipment.id, so.equipmentId))
    .leftJoin(manHospitals, eq(manHospitals.id, so.hospitalId))
    .leftJoin(manSectors, eq(manSectors.id, manEquipment.sectorId))
    .where(eq(so.trackingToken, token))
    .limit(1);
  if (!o) return null;
  const historico = await db
    .select({ acao: manOsHistory.action, detalhes: manOsHistory.details, em: manOsHistory.createdAt })
    .from(manOsHistory)
    .where(eq(manOsHistory.osId, o.id))
    .orderBy(asc(manOsHistory.createdAt), asc(manOsHistory.id));
  const { id: _id, atualizadaEm, ...resto } = o;
  return { ...resto, atualizadaEm: atualizadaEm ?? o.criadaEm, historico };
}
