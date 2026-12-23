/**
 * Notificações do portal — o Core\Notifications do PHP (N/Notifications.php;
 * docs/porte-nucleo.md NC1–NC16, XN1–XN5, XN16–XN17) para todos os módulos:
 * a tabela única notifications, o `notificar` que os módulos e as tarefas
 * chamam, a contagem, as últimas, o feed do sino, marcar como lida e
 * remover.
 *
 * Regras que valem em toda leitura daqui:
 *  - o link gravado continua no FORMATO ANTIGO (index.php?...), que o PHP de
 *    retorno entende; quem mostra recebe o destino traduzido
 *    (nucleo/tradutor.ts) e o link cru nunca sai do servidor (XN5);
 *  - notificação do canal de denúncias (§4.7) só aparece a partir da hora
 *    cheia seguinte à gravada e nunca entra em `novas` (XN4): o segundo do
 *    aviso diria a hora da denúncia, que a hora truncada esconde. O Node só
 *    a grava pela tarefa da hora cheia, já visível (`notificarCanalDaHora`,
 *    seg2-01); a regra da hora seguinte vale para as que o PHP gravou;
 *  - a do canal também não sai com nada que a situe abaixo da hora (XN21):
 *    a hora vai truncada mesmo quando a linha tem o segundo exato (gravada
 *    pelo PHP antes da correção ou com o UPDATE que falhou), a ordem da lista
 *    usa a hora truncada e o id do banco (AUTO_INCREMENT global, que diria
 *    entre quais notificações comuns ela foi gravada) é trocado por um id
 *    opaco, negativo, derivado por HMAC — fora do `ultimoId`;
 *  - nada aqui audita (NC38) nem loga título, mensagem, link ou destinatário:
 *    no máximo contagens.
 */
import { createHmac } from 'node:crypto';
import { and, desc, eq, isNull, not, sql, type SQL } from 'drizzle-orm';
import { notifications, type Db } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { isoSaoPaulo } from './datas';
import { lerConfiguracoes } from './settings';

const n = notifications;
const N = Nucleo;

/** Linhas por INSERT de várias linhas (destinatários demais viram vários INSERT na mesma transação). */
const LINHAS_POR_INSERT = 500;

/** Início do link que o PHP grava nas notificações do canal (NC15); o porte do RH grava igual. */
const LINK_DO_CANAL = 'index.php?m=rh&page=complaints';

/** "É do canal de denúncias" em SQL: o mesmo critério de Nucleo.ehNotificacaoDoCanal. */
const DO_CANAL: SQL = sql`(${n.module} <=> 'rh' AND COALESCE(${n.link}, '') LIKE ${`${LINK_DO_CANAL}%`})`;

/** A hora gravada, truncada na hora cheia nas do canal (XN21); as outras como estão. */
const HORA_PARA_A_TELA: SQL = sql`CASE WHEN ${DO_CANAL}
  THEN DATE_FORMAT(${n.createdAt}, '%Y-%m-%d %H:00:00') ELSE ${n.createdAt} END`;

/**
 * A notificação já pode aparecer (XN4)? Fora do canal, sempre; do canal, a
 * partir da hora cheia seguinte à gravada (a do PHP chega com o segundo exato
 * e é truncada por um UPDATE logo depois: a conta trunca de novo). `agora`
 * (texto do banco, -03:00) substitui o NOW() nos testes.
 */
export function visivelAgora(agora?: string): SQL {
  const referencia = agora === undefined ? sql`NOW()` : sql`${agora}`;
  return sql`NOT (${DO_CANAL}
    AND DATE_FORMAT(${n.createdAt}, '%Y-%m-%d %H:00:00') + INTERVAL 1 HOUR > ${referencia})`;
}

/**
 * O id que a tela recebe de uma notificação do canal (XN21): negativo (nunca
 * colide com um id do banco), derivado por HMAC do id e da pessoa com o
 * segredo do servidor — quem vê não consegue voltar ao id nem compará-lo com
 * os das notificações comuns. 48 bits: cabe num inteiro seguro do JS.
 */
export function idOpacoDoCanal(segredo: string, usuarioId: number, id: number): number {
  const h = createHmac('sha256', segredo).update(`notificacao-do-canal\0${usuarioId}\0${id}`).digest();
  return -(h.readUIntBE(0, 6) || 1);
}

/** O que a tela precisa para montar um item: o tradutor do link e o segredo do id opaco do canal. */
export interface ParaTela {
  traduzir: (link: string | null) => string | null;
  segredo: string;
}

/**
 * A condição sobre a linha que a tela chamou por `idTela` (o do banco, ou o
 * opaco do canal): com id positivo, nunca uma do canal — senão "marcar como
 * lida" num id qualquer diria que aquele id é uma notificação do canal da
 * pessoa —; com id negativo, a do canal da pessoa cujo id opaco bate. Null
 * quando nenhuma bate.
 */
async function linhaDaTela(
  db: Db,
  usuarioId: number,
  idTela: number,
  segredo: string,
  opcoes: OpcoesLeitura,
): Promise<SQL | null> {
  if (idTela > 0) return and(eq(n.id, idTela), not(DO_CANAL))!;
  if (idTela === 0) return null;
  const doCanal = await db
    .select({ id: n.id })
    .from(n)
    .where(and(eq(n.userId, usuarioId), DO_CANAL, visivelAgora(opcoes.agora)));
  const achada = doCanal.find((l) => idOpacoDoCanal(segredo, usuarioId, l.id) === idTela);
  return achada ? eq(n.id, achada.id) : null;
}

export interface OpcoesLeitura {
  /** Relógio do banco nos testes ('AAAA-MM-DD hh:mm:ss'); omitido = NOW(). */
  agora?: string;
}

/**
 * Notifications::add para vários destinatários de uma vez (XN17): os campos
 * são conferidos ANTES de gravar (título de 1 a 190, tipo até 60, link no
 * formato antigo até 255) — fora disso é erro de programação de quem chama,
 * e nada é gravado; depois, um INSERT de várias linhas numa transação (todos
 * ou nenhum). Devolve quantas linhas gravou.
 *
 * Recusa a notificação do canal de denúncias (seg2-01): gravada na hora da
 * denúncia, ela consumiria ids do AUTO_INCREMENT global naquele instante, e
 * as comuns da mesma pessoa (id e segundo exato) diriam em que segundos a
 * denúncia foi feita. As do canal entram só por `notificarCanalDaHora`.
 */
export async function notificar(db: Db, entrada: Nucleo.NotificacaoNova): Promise<number> {
  const e = N.NotificacaoNova.parse(entrada);
  const linhas = e.destinatarios.map((userId) => ({
    userId,
    module: e.modulo,
    type: e.tipo,
    title: e.titulo,
    message: e.mensagem,
    link: e.link,
  }));
  await gravarEmLotes(db, linhas);
  return linhas.length;
}

type LinhaNova = typeof n.$inferInsert;

/** Um INSERT de várias linhas por lote, todos na mesma transação (todos ou nenhum). */
async function gravarEmLotes(db: Db, linhas: LinhaNova[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (let i = 0; i < linhas.length; i += LINHAS_POR_INSERT) {
      await tx.insert(n).values(linhas.slice(i, i + LINHAS_POR_INSERT));
    }
  });
}

/** A hora cheia ainda não acabou no relógio do banco (é a atual ou uma futura)? */
async function horaNaoEncerrada(db: Db, hora: string): Promise<boolean> {
  const r = await db.execute(sql`SELECT (CAST(${hora} AS DATETIME) + INTERVAL 1 HOUR > NOW()) AS aberta`);
  return Number((r as unknown as [{ aberta: number }[]])[0][0]?.aberta) === 1;
}

/**
 * As notificações do canal de denúncias (§4.7, seg2-01): SÓ pela tarefa da
 * hora cheia do porte do RH (etapa 6), que grava de uma vez as denúncias e
 * respostas da hora `hora`, já encerrada, com `created_at = hora` (a hora
 * truncada que o PHP deixa, XN16). Hora atual ou futura → erro, nada gravado:
 * assim a linha já nasce visível (XN4 — da hora cheia seguinte em diante) e
 * os ids do AUTO_INCREMENT são consumidos no mesmo instante em que ela
 * aparece. Entre as comuns da pessoa, o "buraco" dos ids diz quando a tarefa
 * rodou — nunca em que segundo a denúncia foi feita. Módulo sempre `rh`; o
 * link, o da tela da comissão (NC15). Devolve quantas linhas gravou.
 */
export async function notificarCanalDaHora(
  db: Db,
  entrada: Nucleo.NotificacoesDoCanalDaHora,
): Promise<number> {
  const e = N.NotificacoesDoCanalDaHora.parse(entrada);
  if (await horaNaoEncerrada(db, e.hora)) {
    throw new Error('canal de denúncias: só a hora cheia já encerrada é gravada (seg2-01)');
  }
  const linhas: LinhaNova[] = e.notificacoes.flatMap((x) =>
    x.destinatarios.map((userId) => ({
      userId,
      module: 'rh',
      type: x.tipo,
      title: x.titulo,
      message: x.mensagem,
      link: x.link,
      createdAt: e.hora,
    })),
  );
  await gravarEmLotes(db, linhas);
  return linhas.length;
}

/** Linhas por leitura na procura das do canal ainda invisíveis (carga2-03). */
const LOTE_DO_CANAL_INVISIVEL = 50;

/**
 * Notifications::unreadCount (NC3): as não lidas da pessoa, opcionalmente de
 * um módulo — menos as do canal que ainda não podem aparecer (XN4).
 *
 * carga2-03: a contagem é a do PHP, só pelo índice (user_id, read_at), sem
 * ler as linhas; o filtro do canal no mesmo COUNT lia cada não lida (dez
 * vezes mais lento para quem acumula dezenas de milhares, porque a limpeza
 * só apaga as lidas). As invisíveis são descontadas à parte: são do canal e
 * gravadas há menos de uma hora (a hora cheia seguinte ainda não chegou), e
 * só o PHP as grava assim — `notificarCanalDaHora` grava a linha já visível.
 * Elas ficam entre as não lidas mais recentes: a procura anda pelo mesmo
 * índice, do maior id para o menor, e para na primeira linha COMUM gravada
 * há mais de 2 h. Uma notificação comum leva a hora em que foi gravada (o
 * DEFAULT do banco, no PHP e no Node), então tudo o que veio antes dela é
 * mais velho ainda, e nenhuma do canal invisível fica para trás. As do canal
 * (que podem levar uma hora passada, gravadas pela tarefa da hora cheia)
 * nunca param a procura.
 */
export async function contarNaoLidas(
  db: Db,
  usuarioId: number,
  opcoes: OpcoesLeitura & { modulo?: string } = {},
): Promise<number> {
  const doModulo = opcoes.modulo === undefined ? undefined : eq(n.module, opcoes.modulo);
  const [c] = await db
    .select({ total: sql<number>`COUNT(*)`.mapWith(Number) })
    .from(n)
    .where(and(eq(n.userId, usuarioId), isNull(n.readAt), doModulo));
  const total = c?.total ?? 0;
  // Só o RH tem notificação do canal.
  if (total === 0 || (opcoes.modulo !== undefined && opcoes.modulo !== 'rh')) return total;
  return total - (await contarInvisiveisDoCanal(db, usuarioId, doModulo, opcoes.agora));
}

/** As não lidas do canal da pessoa que ainda não podem aparecer (XN4), procuradas do fim (carga2-03). */
async function contarInvisiveisDoCanal(
  db: Db,
  usuarioId: number,
  doModulo: SQL | undefined,
  agora?: string,
): Promise<number> {
  const referencia = agora === undefined ? sql`NOW()` : sql`${agora}`;
  let invisiveis = 0;
  let antesDe: number | null = null;
  for (;;) {
    const lote: { id: number; canal: number; invisivel: number; velha: number }[] = await db
      .select({
        id: n.id,
        canal: sql<number>`${DO_CANAL}`.mapWith(Number),
        invisivel: sql<number>`NOT ${visivelAgora(agora)}`.mapWith(Number),
        velha: sql<number>`(${n.createdAt} <= ${referencia} - INTERVAL 2 HOUR)`.mapWith(Number),
      })
      .from(n)
      .where(
        and(
          eq(n.userId, usuarioId),
          isNull(n.readAt),
          doModulo,
          antesDe === null ? undefined : sql`${n.id} < ${antesDe}`,
        ),
      )
      .orderBy(desc(n.id))
      .limit(LOTE_DO_CANAL_INVISIVEL);
    for (const l of lote) {
      if (l.invisivel === 1) invisiveis++;
      else if (l.canal !== 1 && l.velha === 1) return invisiveis;
    }
    if (lote.length < LOTE_DO_CANAL_INVISIVEL) return invisiveis;
    antesDe = lote[lote.length - 1]!.id;
  }
}

export interface LinhaNotificacao {
  id: number;
  titulo: string;
  mensagem: string | null;
  link: string | null;
  modulo: string | null;
  tipo: string | null;
  lidaEm: string | null;
  em: string;
}

/**
 * Notifications::latest (NC4): as N últimas por created_at DESC, id DESC (de
 * todos os módulos) — com a hora das do canal truncada na hora cheia, na
 * ordem e no valor (XN21). Devolve o id do banco: só o servidor o vê.
 */
export async function ultimas(
  db: Db,
  usuarioId: number,
  limite: number,
  opcoes: OpcoesLeitura = {},
): Promise<LinhaNotificacao[]> {
  return db
    .select({
      id: n.id,
      titulo: n.title,
      mensagem: n.message,
      link: n.link,
      modulo: n.module,
      tipo: n.type,
      lidaEm: n.readAt,
      em: sql<string>`${HORA_PARA_A_TELA}`,
    })
    .from(n)
    .where(and(eq(n.userId, usuarioId), visivelAgora(opcoes.agora)))
    .orderBy(desc(HORA_PARA_A_TELA), desc(n.id))
    .limit(Math.max(1, Math.trunc(limite)));
}

const doCanal = (l: LinhaNotificacao): boolean => N.ehNotificacaoDoCanal({ modulo: l.modulo, link: l.link });

/**
 * O que a tela recebe de uma linha (o publicRow do PHP, com o destino
 * traduzido no lugar do link). Na do canal (XN21): o id opaco e a hora cheia
 * — mesmo que a linha venha com o segundo exato, a hora é truncada de novo.
 */
export function itemParaTela(l: LinhaNotificacao, usuarioId: number, tela: ParaTela): Nucleo.ItemNotificacao {
  const canal = doCanal(l);
  return {
    id: canal ? idOpacoDoCanal(tela.segredo, usuarioId, l.id) : l.id,
    titulo: l.titulo,
    mensagem: l.mensagem ?? '',
    modulo: l.modulo ?? '',
    tipo: l.tipo ?? '',
    lida: l.lidaEm !== null && l.lidaEm !== '',
    em: isoSaoPaulo(canal ? `${l.em.slice(0, 13)}:00:00` : l.em),
    destino: tela.traduzir(l.link),
  };
}

/** Intervalos do sino lidos de settings (NC6). */
export async function intervalosDoSino(db: Db): Promise<{ ativo: number; oculto: number }> {
  const s = await lerConfiguracoes(db, ['notifications.poll_active', 'notifications.poll_idle']);
  return N.intervalosDoSino(s.get('notifications.poll_active'), s.get('notifications.poll_idle'));
}

/**
 * Notifications::feed (NC5): não lidas de todos os módulos, as 10 últimas,
 * o maior id entre elas e, com `desde` > 0, as que chegaram depois — sem as
 * do canal de denúncias (XN4), que também ficam fora do `ultimoId` (XN21) —
 * mais os intervalos do sino.
 */
export async function feed(
  db: Db,
  usuarioId: number,
  desde: number,
  tela: ParaTela,
  opcoes: OpcoesLeitura = {},
): Promise<Nucleo.FeedNotificacoes> {
  const [linhas, naoLidas, intervalos] = await Promise.all([
    ultimas(db, usuarioId, N.ULTIMAS_DO_SINO, opcoes),
    contarNaoLidas(db, usuarioId, opcoes),
    intervalosDoSino(db),
  ]);
  const itens = linhas.map((l) => itemParaTela(l, usuarioId, tela));
  const comuns = linhas.filter((l) => !doCanal(l));
  const ultimoId = comuns.reduce((maior, l) => Math.max(maior, l.id), 0);
  const novas =
    desde > 0 ? comuns.filter((l) => l.id > desde).map((l) => itemParaTela(l, usuarioId, tela)) : [];
  // XN4 também nas novidades que a tela calcula (o sino, NC13): as do canal nunca viram aviso.
  const semAviso = itens.filter((_, i) => doCanal(linhas[i]!)).map((i) => i.id);
  return { naoLidas, ultimoId, itens, novas, semAviso, intervalos };
}

/**
 * Notifications::markRead com id (NC7): regrava read_at mesmo se já lida,
 * só na da própria pessoa (e só se ela já pode aparecer). `idTela` é o id
 * que a tela recebeu (o opaco, na do canal: XN21). Devolve se achou.
 */
export async function marcarLida(
  db: Db,
  usuarioId: number,
  idTela: number,
  segredo: string,
  opcoes: OpcoesLeitura = {},
): Promise<boolean> {
  const linha = await linhaDaTela(db, usuarioId, idTela, segredo, opcoes);
  if (!linha) return false;
  const [r] = await db
    .update(n)
    .set({ readAt: sql`NOW()` })
    .where(and(linha, eq(n.userId, usuarioId), visivelAgora(opcoes.agora)));
  return r.affectedRows > 0;
}

/** Notifications::markRead sem id (NC7, NC8): todas as não lidas da pessoa que já podem aparecer. */
export async function marcarTodas(db: Db, usuarioId: number, opcoes: OpcoesLeitura = {}): Promise<number> {
  const [r] = await db
    .update(n)
    .set({ readAt: sql`NOW()` })
    .where(and(eq(n.userId, usuarioId), isNull(n.readAt), visivelAgora(opcoes.agora)));
  return r.affectedRows;
}

/**
 * Abrir (NC9, XN1): a notificação da própria pessoa é marcada como lida e
 * devolve o link gravado (quem chama traduz); null quando não é dela, não
 * existe ou ainda não pode aparecer. `idTela` como em `marcarLida`.
 */
export async function abrir(
  db: Db,
  usuarioId: number,
  idTela: number,
  segredo: string,
  opcoes: OpcoesLeitura = {},
): Promise<{ link: string | null } | null> {
  const condicao = await linhaDaTela(db, usuarioId, idTela, segredo, opcoes);
  if (!condicao) return null;
  const [linha] = await db
    .select({ id: n.id, link: n.link })
    .from(n)
    .where(and(condicao, eq(n.userId, usuarioId), visivelAgora(opcoes.agora)))
    .limit(1);
  if (!linha) return null;
  await db
    .update(n)
    .set({ readAt: sql`NOW()` })
    .where(and(eq(n.id, linha.id), eq(n.userId, usuarioId)));
  return { link: linha.link };
}

/**
 * Remover (telas de módulo, como a de Documentos — D120): só a da pessoa e
 * do módulo, pelo id do banco — e nunca uma do canal, cujo id do banco a tela
 * não recebe (XN21). A tela geral e o sino não removem (NC11).
 */
export async function remover(db: Db, usuarioId: number, id: number, modulo: string): Promise<boolean> {
  const [r] = await db
    .delete(n)
    .where(and(eq(n.id, id), eq(n.userId, usuarioId), eq(n.module, modulo), not(DO_CANAL)));
  return r.affectedRows > 0;
}
