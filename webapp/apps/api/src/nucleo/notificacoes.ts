/**
 * Notificações do portal — o Core\Notifications do PHP (N/Notifications.php;
 * docs/porte-nucleo.md NC1–NC16, XN1–XN5, XN16–XN17) para todos os módulos:
 * a tabela única notifications, o `notificar` que os módulos e as tarefas
 * chamam, a contagem, as últimas, o feed do sino, marcar como lida e
 * remover.
 *
 * Regras que valem em toda leitura daqui:
 *  - o link gravado continua no FORMATO ANTIGO (index.php?...), o padrão
 *    aplicado (virada.md DV36: a régua do canal e os testes do anonimato
 *    contam com ele; trocar pela rota nova é no mesmo commit que eles); quem
 *    mostra recebe o destino traduzido (nucleo/tradutor.ts) e o link cru
 *    nunca sai do servidor (XN5);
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

/**
 * "É do canal de denúncias" em SQL, sobre o módulo e o link (§4.7, NC15). É a
 * régua ÚNICA de toda linha gravada (vc-seg-02): a leitura recebe a decisão do
 * banco (a coluna `doCanal` de `ultimas`), em vez de refazê-la em JS — com a
 * collation `utf8mb4_unicode_ci` das colunas, `LIKE` e `<=>` igualam
 * maiúsculas, acentos, formas largas e o espaço no fim, e um critério em JS
 * que discordasse deixaria uma linha "meio do canal" (escondida e com a hora
 * truncada pelo SQL, com o id do banco e no aviso de canto pelo JS).
 */
function criterioDoCanal(modulo: SQL | typeof n.module, link: SQL | typeof n.link): SQL {
  return sql`(${modulo} <=> 'rh' AND COALESCE(${link}, '') LIKE ${`${N.LINK_DO_CANAL}%`})`;
}

const DO_CANAL: SQL = criterioDoCanal(n.module, n.link);

/** Um valor com a collation das colunas de notifications (a régua do DO_CANAL sobre o que vai ser gravado). */
const comoColuna = (v: string | null): SQL =>
  sql`CAST(${v} AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_unicode_ci`;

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
  // vc-seg-02: a régua da gravação é a mesma da leitura (o DO_CANAL, com a collation da coluna), e
  // é conferida ANTES do INSERT — que, mesmo desfeito, consumiria ids do AUTO_INCREMENT na hora.
  if (await valoresDoCanal(db, e.modulo, e.link)) {
    throw new Error('notificação do canal de denúncias só pela gravação da hora cheia (seg2-01)');
  }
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

/** O módulo e o link, gravados, seriam do canal para o SQL da leitura (DO_CANAL)? */
async function valoresDoCanal(db: Db, modulo: string, link: string | null): Promise<boolean> {
  const r = await db.execute(sql`SELECT ${criterioDoCanal(comoColuna(modulo), comoColuna(link))} AS canal`);
  return Number((r as unknown as [{ canal: number | null }[]])[0][0]?.canal) === 1;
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
 * As notificações do canal de denúncias (§4.7, seg2-01, XN29): SÓ pela tarefa da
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

/**
 * vc-carga-02: marcas do maior id da tabela por hora do banco, por conexão
 * (`Db`): "às 14:xx, o maior id era M". Todo id até M foi gerado (o INSERT
 * rodou) até aquela hora; uma notificação do canal com id até M gravada pelo
 * PHP leva o `created_at` do DEFAULT (a hora do INSERT, depois truncada) e
 * uma gravada pelo Node (`notificarCanalDaHora`) leva uma hora já encerrada:
 * as duas estão visíveis a partir da hora seguinte. Com uma marca de pelo
 * menos DUAS horas antes da referência (folga para o instante entre o NOW()
 * e a leitura do MAX(id) na virada da hora), as do canal ainda invisíveis só
 * podem ter id maior que M — e a procura delas anda pelo índice
 * (user_id, read_at, id) só nas não lidas mais novas que M. Sem marca usável
 * (o processo acabou de subir), a procura passa por todas as não lidas da
 * pessoa: mais lenta, mas exata. Só o id e a hora: nada da notificação.
 */
const marcasDeId = new WeakMap<object, Map<string, number>>();
/** Horas de folga entre a marca e a referência (ver acima). */
const FOLGA_DA_MARCA_HORAS = 2;
/** Marcas guardadas por conexão (as mais recentes). */
const MARCAS_GUARDADAS = 4;

/** "AAAA-MM-DD HH:00:00" + n horas (texto do banco, sem fuso). */
function somarHoras(hora: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):/.exec(hora);
  if (!m) return hora;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) + n));
  const p = (v: number) => String(v).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:00:00`;
}

/** A marca mais recente que já vale para a hora `limite` (com a folga), ou null. */
function marcaUsavel(marcas: Map<string, number>, limite: string): { hora: string; id: number } | null {
  let melhor: { hora: string; id: number } | null = null;
  for (const [hora, id] of marcas) {
    if (somarHoras(hora, FOLGA_DA_MARCA_HORAS) <= limite && (melhor === null || hora > melhor.hora)) {
      melhor = { hora, id };
    }
  }
  return melhor;
}

/**
 * Notifications::unreadCount (NC3): as não lidas da pessoa, opcionalmente de
 * um módulo — menos as do canal que ainda não podem aparecer (XN4).
 *
 * carga2-03: a contagem é a do PHP, só pelo índice (user_id, read_at), sem
 * ler as linhas; o filtro do canal no mesmo COUNT lia cada não lida (dez
 * vezes mais lento para quem acumula dezenas de milhares, porque a limpeza
 * só apaga as lidas). As invisíveis são descontadas à parte, por uma
 * consulta própria (`contarInvisiveisDoCanal`).
 *
 * vc-carga-02: a procura das invisíveis não para mais pela data de uma
 * notificação COMUM (uma comum gravada com data antiga e id maior — uma
 * importação, uma restauração — parava a procura antes delas, e o sino
 * contava o que a lista esconde). Ela conta exatamente as do canal ainda
 * invisíveis; o que a deixa barata é o limite de id das marcas acima.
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

/** As não lidas do canal da pessoa que ainda não podem aparecer (XN4): exatas, pelo índice (vc-carga-02). */
async function contarInvisiveisDoCanal(
  db: Db,
  usuarioId: number,
  doModulo: SQL | undefined,
  agora?: string,
): Promise<number> {
  const referencia = agora === undefined ? sql`NOW()` : sql`${agora}`;
  let marcas = marcasDeId.get(db);
  if (!marcas) marcasDeId.set(db, (marcas = new Map<string, number>()));
  // A hora da referência ainda não é conhecida sem o relógio do banco: a escolha usa a última hora
  // vista (ou a do `agora`) e é conferida depois, com a hora que a própria consulta devolve.
  const ultimaVista = [...marcas.keys()].sort().at(-1);
  const limite = agora !== undefined ? `${agora.slice(0, 13)}:00:00` : ultimaVista;
  const marca = limite === undefined ? null : marcaUsavel(marcas, limite);

  const consultar = async (acimaDe: number | null) => {
    const [r] = await db
      .select({
        invisiveis: sql<number>`COUNT(*)`.mapWith(Number),
        maior: sql<number>`(SELECT MAX(${n.id}) FROM ${n})`.mapWith(Number),
        hora: sql<string>`DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00')`,
        horaRef: sql<string>`DATE_FORMAT(${referencia}, '%Y-%m-%d %H:00:00')`,
      })
      .from(n)
      .where(
        and(
          eq(n.userId, usuarioId),
          isNull(n.readAt),
          doModulo,
          acimaDe === null ? undefined : sql`${n.id} > ${acimaDe}`,
          DO_CANAL,
          sql`NOT ${visivelAgora(agora)}`,
        ),
      );
    return r!;
  };

  let r = await consultar(marca?.id ?? null);
  if (marca && (somarHoras(marca.hora, FOLGA_DA_MARCA_HORAS) > r.horaRef || r.maior < marca.id)) {
    // A marca não valia (o relógio voltou, ou o banco foi restaurado para antes dela): sem limite.
    if (r.maior < marca.id) marcas.clear();
    r = await consultar(null);
  }
  marcas.set(r.hora, Math.max(marcas.get(r.hora) ?? 0, r.maior || 0));
  for (const hora of [...marcas.keys()].sort().slice(0, -MARCAS_GUARDADAS)) marcas.delete(hora);
  return r.invisiveis;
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
  /** Do canal de denúncias, pela régua do banco (DO_CANAL; vc-seg-02). */
  doCanal: boolean;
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
      doCanal: sql<boolean>`${DO_CANAL}`.mapWith((v) => Number(v) === 1),
    })
    .from(n)
    .where(and(eq(n.userId, usuarioId), visivelAgora(opcoes.agora)))
    .orderBy(desc(HORA_PARA_A_TELA), desc(n.id))
    .limit(Math.max(1, Math.trunc(limite)));
}

/**
 * O que a tela recebe de uma linha (o publicRow do PHP, com o destino
 * traduzido no lugar do link). Na do canal (XN21): o id opaco e a hora cheia
 * — mesmo que a linha venha com o segundo exato, a hora é truncada de novo.
 * "Do canal" é a decisão do banco que veio com a linha (vc-seg-02).
 */
export function itemParaTela(l: LinhaNotificacao, usuarioId: number, tela: ParaTela): Nucleo.ItemNotificacao {
  const canal = l.doCanal;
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
  const comuns = linhas.filter((l) => !l.doCanal);
  const ultimoId = comuns.reduce((maior, l) => Math.max(maior, l.id), 0);
  const novas =
    desde > 0 ? comuns.filter((l) => l.id > desde).map((l) => itemParaTela(l, usuarioId, tela)) : [];
  // XN4 também nas novidades que a tela calcula (o sino, NC13): as do canal nunca viram aviso.
  const semAviso = itens.filter((_, i) => linhas[i]!.doCanal).map((i) => i.id);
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
