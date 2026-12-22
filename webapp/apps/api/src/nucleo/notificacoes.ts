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
 *    aviso diria a hora da denúncia, que a hora truncada esconde;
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
 * ou nenhum). `canalDeDenuncias` grava a hora já truncada no próprio INSERT
 * (XN16). Devolve quantas linhas gravou.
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
    ...(e.canalDeDenuncias ? { createdAt: sql<string>`DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00')` } : {}),
  }));
  await db.transaction(async (tx) => {
    for (let i = 0; i < linhas.length; i += LINHAS_POR_INSERT) {
      await tx.insert(n).values(linhas.slice(i, i + LINHAS_POR_INSERT));
    }
  });
  return linhas.length;
}

/** Notifications::unreadCount (NC3): as não lidas da pessoa, opcionalmente de um módulo. */
export async function contarNaoLidas(
  db: Db,
  usuarioId: number,
  opcoes: OpcoesLeitura & { modulo?: string } = {},
): Promise<number> {
  const [c] = await db
    .select({ total: sql<number>`COUNT(*)`.mapWith(Number) })
    .from(n)
    .where(
      and(
        eq(n.userId, usuarioId),
        isNull(n.readAt),
        opcoes.modulo === undefined ? undefined : eq(n.module, opcoes.modulo),
        visivelAgora(opcoes.agora),
      ),
    );
  return c?.total ?? 0;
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
