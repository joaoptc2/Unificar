/**
 * Páginas públicas da Manutenção, sem login (docs/porte-manutencao.md
 * MA78–MA84; §3.3): o QR do local (limpeza e chamado de manutenção com
 * foto), a consulta anônima da OS e o rastreamento (sem nomes: DM3, XM6).
 * Contexto PÚBLICO (limite global por IP, conferência de origem nos POST),
 * nunca o sem rastro: não é o canal de denúncias.
 *
 * Proteções próprias (XM5, DM8 — padrão a confirmar pelo dono): os dois POST
 * têm um limite por IP (10 em 10 minutos, em todos os locais), do qual o IP
 * de saída do hospital fica isento (LOGIN_IP_EXEMPT e MAN_PUBLICO_IP_EXEMPT:
 * o hospital inteiro sai por um IP só), e um limite por local (60 por hora)
 * contado por IP fora da rede isenta e, atrás do IP isento (o NAT do
 * hospital, onde todo aparelho tem o mesmo IP), por APARELHO: o cookie que o
 * GET do local entrega, ASSINADO pelo servidor (seg2-01, seg3-01). Assim quem
 * tem o token de um local (está no QR impresso) não bloqueia esse local para
 * os outros aparelhos da mesma rede. Um cookie que o servidor não emitiu
 * (inventado a cada pedido), vencido ou ausente vale como "sem aparelho": um
 * balde comum pequeno por local, que não alcança quem tem o cookie. E todos
 * os aparelhos da rede isenta somam no teto do local para a rede inteira
 * (RATE_LIMIT_MAN_PUBLICO_LOCAL_REDE, 300 por hora): sem ele, pegar um cookie
 * novo a cada pedido abria o quarto a milhares de OS por hora. O pedido
 * recusado pelo balde do aparelho não conta no teto da rede. Tudo no Redis
 * (chaves rl:man:, só resumos); o 429 diz qual limite foi e quanto esperar
 * (seg1-01). O teto global do contexto público (por IP e por minuto) vale
 * para todos, inclusive o IP isento. O chamado tem teto de 6 MB no pedido e 5 MB na foto,
 * lidos em fluxo, e conta no limite por IP antes do 413 (carga1-04); token
 * vazio, inválido, inexistente ou de local inativo têm a mesma resposta
 * depois da mesma consulta; toda resposta leva x-robots-tag noindex.
 *
 * Nada é auditado (sem sessão, MA98) e o log leva só ids.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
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
import { listaDeIpsIsentos } from '../../nucleo/ipsIsentos';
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

/**
 * Os tokens que o PHP gera (bin2hex): hexadecimal, até 64. As colunas são
 * utf8mb4_unicode_ci (sem diferença de caixa) e o PHP acha o registro em
 * qualquer caixa: o token passa para minúsculas antes da conferência
 * (fid1-04).
 */
const TOKEN = /^[a-f0-9]{1,64}$/;
/**
 * O tracking_token não é gerado por código nenhum do PHP: só existe o que
 * veio da migração do legado, de formato não conferido (fid1-04). Qualquer
 * texto visível (ASCII, sem espaço) até 64 é procurado como o PHP procura —
 * a coluna compara sem caixa —, para o link entregue continuar respondendo.
 */
const TOKEN_RASTREIO = /^[\x21-\x7e]{1,64}$/;
/** O token aparado (trim do PHP) e em minúsculas. */
const tokenPublico = (bruto: string) => trimPhp(bruto).toLowerCase();
/** Janela do limite por IP e do limite por local e IP, em segundos. */
const JANELA_IP = 600;
const JANELA_LOCAL = 3600;
/**
 * O cookie do aparelho (seg2-01, seg3-01): 128 bits aleatórios, a data de
 * emissão (segundos) e a assinatura do servidor — `<aleatório>.<emitido>.<hmac>`
 * —, só para o balde do limite por local atrás do IP isento. A assinatura é um
 * HMAC-SHA256 com uma chave derivada do SESSION_SECRET (nunca o segredo
 * cru): quem inventa um valor a cada pedido não ganha um balde novo. Não
 * identifica pessoa nenhuma, só vai às rotas públicas da Manutenção e só
 * entra no Redis resumido.
 */
const COOKIE_APARELHO = 'unificar_man_aparelho';
const APARELHO = /^([a-f0-9]{32})\.(\d{1,12})\.([a-f0-9]{32})$/;
const VIDA_DO_APARELHO_SEG = 30 * 86400;
/** Folga para o relógio (um cookie "emitido no futuro" além disto é recusado). */
const FOLGA_DO_RELOGIO_SEG = 300;

/** A chave das assinaturas do cookie do aparelho, derivada do SESSION_SECRET. */
export function chaveDoAparelho(segredoDaSessao: string): Buffer {
  return createHmac('sha256', segredoDaSessao).update('manutencao:aparelho:v1').digest();
}

/** O valor assinado do cookie do aparelho (exportado para os testes). */
export function assinarAparelho(chave: Buffer, aleatorio: string, emitidoSeg: number): string {
  const emitido = String(Math.floor(emitidoSeg));
  const hmac = createHmac('sha256', chave).update(`${aleatorio}.${emitido}`).digest('hex').slice(0, 32);
  return `${aleatorio}.${emitido}.${hmac}`;
}

/**
 * O aparelho do cookie, se foi o servidor que o emitiu e ainda vale (30
 * dias); senão null — o pedido conta como "sem aparelho" (seg3-01).
 */
export function aparelhoDoCookie(chave: Buffer, valor: string, agoraSeg: number): string | null {
  const m = APARELHO.exec(valor);
  if (!m) return null;
  const emitido = Number(m[2]);
  if (emitido > agoraSeg + FOLGA_DO_RELOGIO_SEG || agoraSeg - emitido > VIDA_DO_APARELHO_SEG) return null;
  const esperado = Buffer.from(assinarAparelho(chave, m[1]!, emitido).slice(-32), 'hex');
  const recebido = Buffer.from(m[3]!, 'hex');
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido) ? m[1]! : null;
}
const agoraEmSegundos = () => Math.floor(Date.now() / 1000);
/** Resumo curto para as chaves do Redis (nem o IP nem o id do local aparecem crus). */
const resumo = (texto: string) => createHash('sha256').update(texto).digest('hex').slice(0, 16);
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
    const token = tokenPublico(bruto);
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

  const chaveAparelho = chaveDoAparelho(config.SESSION_SECRET);
  const aparelhoDoPedido = (req: FastifyRequest) =>
    aparelhoDoCookie(chaveAparelho, req.cookies[COOKIE_APARELHO] ?? '', agoraEmSegundos());

  // O IP de saída do hospital (o do login) e os próprios do QR (seg1-01).
  const isentosDoLogin = listaDeIpsIsentos(config.LOGIN_IP_EXEMPT);
  const isentosDoQr = listaDeIpsIsentos(config.MAN_PUBLICO_IP_EXEMPT);
  const ipIsento = (ip: string) => isentosDoLogin.isento(ip) || isentosDoQr.isento(ip);

  /**
   * Conta um pedido numa janela (INCR + EXPIRE) e devolve 0 se está dentro do
   * limite, ou os segundos que faltam para a janela acabar (o Retry-After
   * real). Uma chave que ficou sem prazo (queda entre o INCR e o EXPIRE)
   * ganha o prazo de novo.
   */
  async function esperaSePassou(chave: string, limite: number, janelaSeg: number): Promise<number> {
    const n = await redis.incr(chave);
    if (n === 1) await redis.expire(chave, janelaSeg);
    if (n <= limite) return 0;
    const ttl = await redis.ttl(chave);
    if (ttl > 0) return ttl;
    await redis.expire(chave, janelaSeg);
    return janelaSeg;
  }

  /** 429 com o tempo real de espera, em segundos no Retry-After e em minutos no texto. */
  function muitas(reply: FastifyReply, segundos: number, mensagem: (minutos: number) => string) {
    reply.header('retry-after', String(segundos));
    return falhar(reply, 429, 'muitas_requisicoes', mensagem(Math.max(1, Math.ceil(segundos / 60))));
  }

  /** O limite por IP dos dois POST (antes de qualquer consulta); o IP isento não conta. */
  async function limitePorIp(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
    const ip = ipDoCliente(req.ip);
    if (ipIsento(ip)) return;
    const espera = await esperaSePassou(`rl:man:ip:${ip}`, config.RATE_LIMIT_MAN_PUBLICO_IP, JANELA_IP);
    if (espera > 0) {
      // O corpo (até 6 MB no chamado) não é lido: a conexão fecha.
      reply.header('connection', 'close');
      return muitas(reply, espera, M.muitasSolicitacoesDaRede);
    }
  }

  /**
   * O limite por local (seg1-01, seg2-01, seg3-01): um balde só por local
   * deixava quem tem o token (está no QR impresso) bloquear o quarto para
   * todo mundo por até uma hora. Fora da rede isenta, o balde é por local e
   * IP. Atrás do IP isento todo aparelho tem o mesmo IP: o balde é por local
   * e aparelho (o cookie assinado do GET do local); sem cookie válido, um
   * balde comum pequeno por local, que não alcança quem tem o cookie. E o que
   * passa no balde do aparelho ainda conta no teto do local para a rede
   * isenta inteira. Devolve 0 ou os segundos de espera.
   */
  async function limitePorLocal(req: FastifyRequest, localId: number): Promise<number> {
    const ip = ipDoCliente(req.ip);
    if (!ipIsento(ip)) {
      return esperaSePassou(
        `rl:man:local:${resumo(`${localId}|${ip}`)}`,
        config.RATE_LIMIT_MAN_PUBLICO_LOCAL,
        JANELA_LOCAL,
      );
    }
    const aparelho = aparelhoDoPedido(req);
    const doAparelho = aparelho
      ? await esperaSePassou(
          `rl:man:local:${resumo(`${localId}|aparelho|${aparelho}`)}`,
          config.RATE_LIMIT_MAN_PUBLICO_LOCAL,
          JANELA_LOCAL,
        )
      : await esperaSePassou(
          `rl:man:local:${resumo(`${localId}|sem-aparelho|${ip}`)}`,
          config.RATE_LIMIT_MAN_PUBLICO_SEM_APARELHO,
          JANELA_LOCAL,
        );
    if (doAparelho > 0) return doAparelho;
    return esperaSePassou(
      `rl:man:local:${resumo(`${localId}|rede-isenta`)}`,
      config.RATE_LIMIT_MAN_PUBLICO_LOCAL_REDE,
      JANELA_LOCAL,
    );
  }

  /** Entrega o cookie assinado do aparelho a quem ainda não tem um válido (seg2-01, seg3-01). */
  function garantirAparelho(req: FastifyRequest, reply: FastifyReply): void {
    if (aparelhoDoPedido(req)) return;
    reply.setCookie(COOKIE_APARELHO, assinarAparelho(chaveAparelho, tokenHex(16), agoraEmSegundos()), {
      path: `${config.BASE_PATH}/api/publico/manutencao`,
      httpOnly: true,
      secure: config.cookieSeguro,
      sameSite: 'strict',
      maxAge: VIDA_DO_APARELHO_SEG,
    });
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
      garantirAparelho(req, reply);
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
      const espera = await limitePorLocal(req, l.id);
      if (espera > 0) return muitas(reply, espera, M.muitasSolicitacoesDoLocal);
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
        // O pedido conta no limite por IP antes do 413 de tamanho (carga1-04):
        // senão os envios grandes passavam sem contar.
        await limitePorIp(req, reply);
        if (reply.sent) return reply;
        if (pedidoGrandeDemais(req, L.pedidoChamadoBytesMax)) {
          reply.header('connection', 'close');
          return falhar(reply, 413, 'grande', MENSAGENS_ENVIO.pedidoGrande);
        }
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
      const espera = await limitePorLocal(req, l.id);
      if (espera > 0) {
        await descartar();
        return muitas(reply, espera, M.muitasSolicitacoesDoLocal);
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
      const token = tokenPublico(req.query.token);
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
  if (!TOKEN_RASTREIO.test(token)) {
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
