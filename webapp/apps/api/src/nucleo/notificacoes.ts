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
 *  - nada aqui audita (NC38) nem loga título, mensagem, link ou destinatário:
 *    no máximo contagens.
 */
import { and, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';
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

/**
 * A notificação já pode aparecer (XN4)? Fora do canal, sempre; do canal, a
 * partir da hora cheia seguinte à gravada (a do PHP chega com o segundo exato
 * e é truncada por um UPDATE logo depois: a conta trunca de novo). `agora`
 * (texto do banco, -03:00) substitui o NOW() nos testes.
 */
export function visivelAgora(agora?: string): SQL {
  const referencia = agora === undefined ? sql`NOW()` : sql`${agora}`;
  return sql`NOT (${n.module} <=> 'rh'
    AND COALESCE(${n.link}, '') LIKE ${`${LINK_DO_CANAL}%`}
    AND DATE_FORMAT(${n.createdAt}, '%Y-%m-%d %H:00:00') + INTERVAL 1 HOUR > ${referencia})`;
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

/** Notifications::latest (NC4): as N últimas por created_at DESC, id DESC (de todos os módulos). */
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
      em: n.createdAt,
    })
    .from(n)
    .where(and(eq(n.userId, usuarioId), visivelAgora(opcoes.agora)))
    .orderBy(desc(n.createdAt), desc(n.id))
    .limit(Math.max(1, Math.trunc(limite)));
}

/** O que a tela recebe de uma linha (o publicRow do PHP, com o destino traduzido no lugar do link). */
export function itemParaTela(
  l: LinhaNotificacao,
  traduzir: (link: string | null) => string | null,
): Nucleo.ItemNotificacao {
  return {
    id: l.id,
    titulo: l.titulo,
    mensagem: l.mensagem ?? '',
    modulo: l.modulo ?? '',
    tipo: l.tipo ?? '',
    lida: l.lidaEm !== null && l.lidaEm !== '',
    em: isoSaoPaulo(l.em),
    destino: traduzir(l.link),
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
 * do canal de denúncias (XN4) — mais os intervalos do sino.
 */
export async function feed(
  db: Db,
  usuarioId: number,
  desde: number,
  traduzir: (link: string | null) => string | null,
  opcoes: OpcoesLeitura = {},
): Promise<Nucleo.FeedNotificacoes> {
  const [linhas, naoLidas, intervalos] = await Promise.all([
    ultimas(db, usuarioId, N.ULTIMAS_DO_SINO, opcoes),
    contarNaoLidas(db, usuarioId, opcoes),
    intervalosDoSino(db),
  ]);
  const itens = linhas.map((l) => itemParaTela(l, traduzir));
  const ultimoId = linhas.reduce((maior, l) => Math.max(maior, l.id), 0);
  const doCanal = (l: LinhaNotificacao) => N.ehNotificacaoDoCanal({ modulo: l.modulo, link: l.link });
  const novas =
    desde > 0 ? linhas.filter((l) => l.id > desde && !doCanal(l)).map((l) => itemParaTela(l, traduzir)) : [];
  // XN4 também nas novidades que a tela calcula (o sino, NC13): as do canal nunca viram aviso.
  const semAviso = linhas.filter(doCanal).map((l) => l.id);
  return { naoLidas, ultimoId, itens, novas, semAviso, intervalos };
}

/**
 * Notifications::markRead com id (NC7): regrava read_at mesmo se já lida,
 * só na da própria pessoa (e só se ela já pode aparecer). Devolve se achou.
 */
export async function marcarLida(
  db: Db,
  usuarioId: number,
  id: number,
  opcoes: OpcoesLeitura = {},
): Promise<boolean> {
  const [r] = await db
    .update(n)
    .set({ readAt: sql`NOW()` })
    .where(and(eq(n.id, id), eq(n.userId, usuarioId), visivelAgora(opcoes.agora)));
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
 * existe ou ainda não pode aparecer.
 */
export async function abrir(
  db: Db,
  usuarioId: number,
  id: number,
  opcoes: OpcoesLeitura = {},
): Promise<{ link: string | null } | null> {
  const [linha] = await db
    .select({ link: n.link })
    .from(n)
    .where(and(eq(n.id, id), eq(n.userId, usuarioId), visivelAgora(opcoes.agora)))
    .limit(1);
  if (!linha) return null;
  await marcarLida(db, usuarioId, id, opcoes);
  return { link: linha.link };
}

/**
 * Remover (telas de módulo, como a de Documentos — D120): só a da pessoa e
 * do módulo. A tela geral e o sino não removem (NC11).
 */
export async function remover(db: Db, usuarioId: number, id: number, modulo: string): Promise<boolean> {
  const [r] = await db.delete(n).where(and(eq(n.id, id), eq(n.userId, usuarioId), eq(n.module, modulo)));
  return r.affectedRows > 0;
}
