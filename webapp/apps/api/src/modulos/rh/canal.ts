/**
 * Canal de denúncias anônimo (RH8; docs/porte-rh-parte-c.md RHC9–RHC25,
 * DR201–DR204, DR209, DR219, XR201–XR209): o bilhete de uso único, a
 * abertura, o protocolo e a chave, a consulta e a resposta do denunciante, a
 * lista e a apuração da comissão, as mensagens e o passo `canal` da rotina.
 *
 * Anonimato ESTRUTURAL (a regra de ouro do ComplaintController):
 *  - nada aqui grava, loga ou audita quem abriu, consultou ou respondeu — a
 *    linha não tem user_id, employee_id nem IP; o bilhete é guardado no
 *    Redis pelo sha256, sem vínculo com a conta, a sessão ou o pedido;
 *  - toda hora gravada do canal é a hora CHEIA (a abertura, updated_at, as
 *    mensagens dos dois lados — XR206/DR209 — e o mtime do anexo);
 *  - as notificações da comissão saem SÓ pela tarefa da hora cheia
 *    (`passoCanal`, por `notificarCanalDaHora`; XR203);
 *  - as falhas do acompanhamento contam por um HMAC do endereço com um sal
 *    que gira a cada 15 min (XR204); o endereço nunca é guardado.
 *
 * Onde trocar cada decisão: `emitirBilhete`/`gastarBilhete` (DR201),
 * `contarFalha` (DR203), `podeVerCanal` (DR204), `gravarMensagem` (DR209) e
 * `passoCanal` (DR219).
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import type { Config } from '../../config';
import { notificarCanalDaHora } from '../../nucleo/notificacoes';
import { Permissoes } from '../../nucleo/permissoes';
import { afetadas, chaveDuplicada, idInserido, linhas } from './comum';

const L = RH.LIMITES_RH_PARTE_C;

// ---------------------------------------------------------------------------
// Chaves do Redis (o keyPrefix do processo vem antes): nada da pessoa nelas
// ---------------------------------------------------------------------------

const PREFIXO = 'rh:canal:';
const chaveBilhete = (hash: string) => `${PREFIXO}bilhete:${hash}`;
const chaveTetoDaHora = (hora: string) => `${PREFIXO}bilhetes:${hora}`;
const chaveSal = (periodo: number) => `${PREFIXO}sal:${periodo}`;
const chaveFalhas = (hmac: string) => `${PREFIXO}falhas:${hmac}`;
/** A última hora cheia já tratada pelo passo `canal` da rotina (só a hora). */
export const CHAVE_ULTIMA_HORA_DO_CANAL = `${PREFIXO}ultima-hora`;

/** Período do sal das falhas e prazo do contador (DR203). */
const SEGUNDOS_PERIODO_SAL = 15 * 60;

/** "AAAA-MM-DD HH" da hora cheia atual em UTC (só para nomear o teto global, sem nada da denúncia). */
function horaDoTeto(agora = Date.now()): string {
  return new Date(agora).toISOString().slice(0, 13);
}

const sha256 = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// Bilhete de uso único (DR201)
// ---------------------------------------------------------------------------

/**
 * Emite o bilhete que a abertura gasta no contexto sem rastro: 32 bytes
 * aleatórios (base64url). O Redis guarda só o sha256 do bilhete, com o
 * prazo de RH_CANAL_BILHETE_MINUTOS; um teto GLOBAL por hora cheia contém a
 * inundação sem contar por pessoa. null = teto da hora atingido (429).
 */
export async function emitirBilhete(
  redis: Redis,
  config: Pick<Config, 'RH_CANAL_BILHETE_MINUTOS' | 'RH_CANAL_BILHETES_POR_HORA'>,
): Promise<RH.BilheteDenuncia | null> {
  const teto = chaveTetoDaHora(horaDoTeto());
  const emitidos = await redis.incr(teto);
  if (emitidos === 1) await redis.expire(teto, 2 * 3600);
  if (emitidos > config.RH_CANAL_BILHETES_POR_HORA) return null;
  const bilhete = randomBytes(32).toString('base64url');
  const validoPor = config.RH_CANAL_BILHETE_MINUTOS * 60;
  await redis.set(chaveBilhete(sha256(bilhete)), '1', 'EX', validoPor);
  return { bilhete, validoPor };
}

/** Gasta o bilhete numa operação só (GETDEL): true = valia e agora não vale mais. */
export async function gastarBilhete(redis: Redis, bilhete: unknown): Promise<boolean> {
  if (typeof bilhete !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(bilhete)) return false;
  const v = await redis.getdel(chaveBilhete(sha256(bilhete)));
  return v === '1';
}

// ---------------------------------------------------------------------------
// Protocolo, chave e gravação da abertura (RHC13, RHC14)
// ---------------------------------------------------------------------------

/** Chave de acompanhamento: 16 bytes aleatórios em 32 hexadecimais. */
export function gerarChave(): string {
  return randomBytes(16).toString('hex');
}

/** Protocolo DEN-<ano>-<6 caracteres do alfabeto sem 0, 1, I e O> (o ano do servidor, como o date('Y') do PHP). */
export function gerarProtocolo(ano: number): string {
  let suf = '';
  for (let i = 0; i < 6; i++) suf += RH.ALFABETO_PROTOCOLO[randomInt(0, RH.ALFABETO_PROTOCOLO.length)];
  return `DEN-${ano}-${suf}`;
}

export interface DadosDaAbertura {
  categoria: RH.CategoriaDenuncia;
  assunto: string;
  relato: string;
  envolvidos: string;
  ocorridoEm: string | null;
  local: string;
  contato: string;
  anexoToken: string | null;
  anexoNome: string | null;
}

/** Hora cheia do banco: o created_at do canal (Complaint.php:47-81). */
const HORA_CHEIA_DO_BANCO = sql`DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00')`;

/**
 * Complaint::open: grava a denúncia com a hora cheia (created_at e
 * updated_at no mesmo INSERT — o PHP fazia um UPDATE logo depois) e devolve
 * o protocolo e a chave, que só a resposta do POST leva (XR201). O
 * protocolo repetido sorteia de novo (até 5 vezes, como o PHP).
 */
export async function abrirDenuncia(
  db: Db,
  d: DadosDaAbertura,
): Promise<{ id: number; protocolo: string; chave: string }> {
  const chave = gerarChave();
  const [{ ano }] = linhas<{ ano: number }>(await db.execute(sql`SELECT YEAR(NOW()) AS ano`)) as [
    { ano: number },
  ];
  for (let tentativa = 1; ; tentativa++) {
    const protocolo = gerarProtocolo(Number(ano));
    try {
      const r = await db.execute(sql`
        INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, involved, occurred_at, location,
                                   contact, attachment_path, attachment_name, status, created_at, updated_at)
        VALUES (${protocolo}, ${sha256(chave)}, ${d.categoria}, ${d.assunto}, ${d.relato}, ${d.envolvidos || null},
                ${d.ocorridoEm}, ${d.local || null}, ${d.contato || null}, ${d.anexoToken}, ${d.anexoNome},
                'nova', ${HORA_CHEIA_DO_BANCO}, ${HORA_CHEIA_DO_BANCO})`);
      return { id: idInserido(r), protocolo, chave };
    } catch (e) {
      if (tentativa >= L.tentativasProtocolo || !chaveDuplicada(e, 'uq_rh_cmp_protocol')) throw e;
    }
  }
}

// ---------------------------------------------------------------------------
// Consulta pelo protocolo e pela chave (RHC21)
// ---------------------------------------------------------------------------

export interface DenunciaPelaChave {
  id: number;
  protocol: string;
  status: RH.SituacaoDenuncia;
  category: string;
  subject: string;
  response: string | null;
  created_at: string;
}

/**
 * Complaint::findByCredentials: protocolo e chave no formato do PHP (aparados,
 * caixa), o hash comparado em tempo constante. O hash nunca sai daqui.
 */
export async function procurarPorCredenciais(
  db: Db,
  protocoloCru: unknown,
  chaveCrua: unknown,
): Promise<DenunciaPelaChave | null> {
  const protocolo = RH.normalizarProtocolo(protocoloCru);
  const chave = RH.normalizarChave(chaveCrua);
  if (!protocolo || !chave) return null;
  const [l] = linhas<DenunciaPelaChave & { key_hash: string }>(
    await db.execute(sql`
      SELECT id, protocol, key_hash, status, category, subject, response,
             DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
        FROM rh_complaints WHERE protocol = ${protocolo} LIMIT 1`),
  );
  const esperado = Buffer.from(sha256(chave), 'utf8');
  const gravado = Buffer.from(
    String(l?.key_hash ?? '')
      .padEnd(64, '0')
      .slice(0, 64),
    'utf8',
  );
  const confere = timingSafeEqual(esperado, gravado) && l !== undefined;
  if (!confere || !l) return null;
  return {
    id: Number(l.id),
    protocol: l.protocol,
    status: l.status,
    category: l.category,
    subject: l.subject,
    response: l.response,
    created_at: l.created_at,
  };
}

/** Encerrada não aceita mensagem (RHC20, RHC23). */
export function encerrada(situacao: string): boolean {
  return (RH.SITUACOES_DENUNCIA_ENCERRADA as readonly string[]).includes(situacao);
}

// ---------------------------------------------------------------------------
// Falhas do acompanhamento (DR203, XR204)
// ---------------------------------------------------------------------------

/** O sal do período atual (aleatório, no Redis com prazo de 30 min): depois que some, ninguém refaz o HMAC. */
async function salDoPeriodo(redis: Redis): Promise<string> {
  const periodo = Math.floor(Date.now() / 1000 / SEGUNDOS_PERIODO_SAL);
  const chave = chaveSal(periodo);
  const novo = randomBytes(32).toString('hex');
  await redis.set(chave, novo, 'EX', 2 * SEGUNDOS_PERIODO_SAL, 'NX');
  return (await redis.get(chave)) ?? novo;
}

/** HMAC-SHA256(sal, endereço) em 16 bytes hexadecimais; o endereço é descartado por quem chama. */
async function marcaDoEndereco(redis: Redis, endereco: string): Promise<string> {
  const sal = await salDoPeriodo(redis);
  return createHmac('sha256', sal).update(endereco, 'utf8').digest('hex').slice(0, 32);
}

/** Falhas recentes do endereço (0 sem endereço: sem o cabeçalho do Nginx não há contagem). */
export async function falhasDoEndereco(redis: Redis, endereco: string | null): Promise<number> {
  if (!endereco) return 0;
  const v = await redis.get(chaveFalhas(await marcaDoEndereco(redis, endereco)));
  return Number(v ?? 0) || 0;
}

/** Conta uma falha do endereço (prazo de 15 min); nada no banco, nada no log. */
export async function contarFalha(redis: Redis, endereco: string | null): Promise<void> {
  if (!endereco) return;
  const chave = chaveFalhas(await marcaDoEndereco(redis, endereco));
  const n = await redis.incr(chave);
  if (n === 1) await redis.expire(chave, SEGUNDOS_PERIODO_SAL);
}

/** A espera da falha: min(3 s, 0,4 s × (1 + min(falhas, 6))) (RHC22). */
export function esperaDaFalha(falhas: number): number {
  return Math.min(3000, 400 * (1 + Math.min(Math.max(0, falhas), 6)));
}

// ---------------------------------------------------------------------------
// Mensagens (RHC18, RHC20, RHC21, RHC23; XR206, DR209)
// ---------------------------------------------------------------------------

/**
 * Complaint::addMessage com a hora CHEIA nos dois lados (XR206/DR209): a do
 * denunciante sem user_id; a da comissão com o user_id de quem escreve e
 * responded_at = agora na denúncia.
 */
export async function gravarMensagem(
  db: Db,
  denunciaId: number,
  autor: 'denunciante' | 'comissao',
  corpo: string,
  usuarioId: number | null,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO rh_complaint_messages (complaint_id, author, user_id, body, created_at)
    VALUES (${denunciaId}, ${autor}, ${autor === 'comissao' ? usuarioId : null}, ${corpo}, ${HORA_CHEIA_DO_BANCO})`);
  if (autor === 'comissao') {
    await db.execute(sql`UPDATE rh_complaints SET responded_at = NOW() WHERE id = ${denunciaId}`);
  }
}

/**
 * A conversa na ordem do id (Complaint::messages). A da comissão sai com a
 * data e a hora CHEIA ("por volta das HH h"), mesmo as que o PHP gravou com
 * o segundo exato; a do denunciante, só com a data. O nome da conta só nas
 * mensagens da comissão e só para a comissão.
 */
export async function mensagensDaDenuncia(
  db: Db,
  denunciaId: number,
  paraComissao: boolean,
): Promise<RH.MensagemDenuncia[]> {
  const ls = linhas<{
    author: 'denunciante' | 'comissao';
    body: string;
    quando: string;
    user_name: string | null;
  }>(
    await db.execute(sql`
      SELECT m.author, m.body, DATE_FORMAT(m.created_at, '%Y-%m-%d %H:00:00') AS quando, u.name AS user_name
        FROM rh_complaint_messages m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.complaint_id = ${denunciaId} ORDER BY m.id`),
  );
  return ls.map((m) => ({
    autor: m.author,
    nome: paraComissao && m.author === 'comissao' ? (m.user_name ?? null) : null,
    corpo: m.body,
    quando: m.author === 'comissao' ? m.quando : m.quando.slice(0, 10),
  }));
}

// ---------------------------------------------------------------------------
// Comissão: lista, apuração (RHC17–RHC20)
// ---------------------------------------------------------------------------

/** Complaint::listing (RHC17): filtros exatos, ordem da situação e a abertura mais nova, até 300. */
export async function listaDaComissao(db: Db, f: RH.FiltroDenuncias): Promise<RH.DenunciaDaLista[]> {
  const conds = [sql`1 = 1`];
  if (f.situacao !== '') conds.push(sql`c.status = ${f.situacao}`);
  if (f.categoria !== '') conds.push(sql`c.category = ${f.categoria}`);
  const ls = linhas<{
    id: number;
    protocol: string;
    category: string;
    subject: string;
    status: RH.SituacaoDenuncia;
    handled_by_name: string | null;
    aberta: string;
    messages: number;
    awaiting_reply: number;
    com_anexo: number;
  }>(
    await db.execute(sql`
      SELECT c.id, c.protocol, c.category, c.subject, c.status, u.name AS handled_by_name,
             DATE_FORMAT(c.created_at, '%Y-%m-%d') AS aberta,
             (c.attachment_path IS NOT NULL AND c.attachment_path <> '') AS com_anexo,
             (SELECT COUNT(*) FROM rh_complaint_messages m WHERE m.complaint_id = c.id) AS messages,
             (SELECT COUNT(*) FROM rh_complaint_messages m WHERE m.complaint_id = c.id AND m.author = 'denunciante'
                 AND m.id > COALESCE((SELECT MAX(m2.id) FROM rh_complaint_messages m2
                                       WHERE m2.complaint_id = c.id AND m2.author = 'comissao'), 0)
                 AND m.created_at >= DATE_FORMAT(COALESCE(c.responded_at, c.created_at), '%Y-%m-%d %H:00:00')) AS awaiting_reply
        FROM rh_complaints c
        LEFT JOIN users u ON u.id = c.handled_by
       WHERE ${sql.join(conds, sql` AND `)}
       ORDER BY FIELD(c.status,'nova','em_apuracao','concluida','arquivada'), c.created_at DESC
       LIMIT ${L.denunciasNaLista}`),
  );
  return ls.map((c) => ({
    id: Number(c.id),
    protocolo: c.protocol,
    categoria: c.category,
    assunto: c.subject,
    situacao: c.status,
    responsavel: c.handled_by_name ?? null,
    abertaEm: c.aberta,
    mensagens: Number(c.messages),
    aguardando: Number(c.awaiting_reply) > 0,
    comAnexo: Number(c.com_anexo) === 1,
  }));
}

/** Complaint::openCount (o dashboard da parte d): SÓ a contagem das denúncias em aberto. */
export async function contarDenunciasEmAberto(db: Db): Promise<number> {
  const [l] = linhas<{ n: number }>(
    await db.execute(sql`SELECT COUNT(*) AS n FROM rh_complaints WHERE status IN ('nova','em_apuracao')`),
  );
  return Number(l?.n ?? 0);
}

/**
 * Salvar a apuração (RHC19): situação fora da lista mantém a atual;
 * responded_at = agora quando a conclusão nova difere da gravada; closed_at
 * = agora ao encerrar. Devolve as situações antiga e nova (para a auditoria)
 * ou null se a denúncia não existe.
 */
export async function salvarApuracao(
  db: Db,
  id: number,
  a: RH.ApuracaoDenuncia,
  usuarioId: number,
): Promise<{ antes: RH.SituacaoDenuncia; depois: RH.SituacaoDenuncia } | null> {
  const [c] = linhas<{ status: RH.SituacaoDenuncia }>(
    await db.execute(sql`SELECT status FROM rh_complaints WHERE id = ${id} LIMIT 1`),
  );
  if (!c) return null;
  const situacao = a.situacao ?? c.status;
  const fechou = encerrada(situacao);
  await db.execute(sql`
    UPDATE rh_complaints
       SET status = ${situacao}, internal_notes = ${a.notasInternas || null}, response = ${a.conclusao || null},
           handled_by = ${usuarioId},
           responded_at = CASE WHEN ${a.conclusao} <> COALESCE(response, '') THEN NOW() ELSE responded_at END,
           closed_at = ${fechou ? sql`NOW()` : sql`NULL`}
     WHERE id = ${id}`);
  return { antes: c.status, depois: situacao };
}

/**
 * Mensagem da comissão (RHC20): grava (hora cheia, XR206) e a denúncia
 * `nova` passa a `em_apuracao`, ganhando o responsável se não tinha.
 */
export async function mensagemDaComissao(
  db: Db,
  id: number,
  corpo: string,
  usuarioId: number,
): Promise<void> {
  await gravarMensagem(db, id, 'comissao', corpo, usuarioId);
  await db.execute(sql`
    UPDATE rh_complaints SET status = 'em_apuracao', handled_by = COALESCE(handled_by, ${usuarioId})
     WHERE id = ${id} AND status = 'nova'`);
}

// ---------------------------------------------------------------------------
// Quem lê o canal (DR204, XR209)
// ---------------------------------------------------------------------------

/**
 * A chave do canal vale para a conta? Com RH_CANAL_ADMIN_GLOBAL=le
 * (paridade), as permissões efetivas do núcleo (o curinga do administrador
 * incluso); com `nao`, o administrador global só lê com a chave DADA (pela
 * ficha ou por um grupo, sem negação individual).
 */
export async function podeVerCanal(
  db: Db,
  permissoes: Permissoes,
  config: Pick<Config, 'RH_CANAL_ADMIN_GLOBAL'>,
  usuarioId: number,
  chave: 'complaints.view' | 'complaints.respond' | 'complaints.create',
): Promise<boolean> {
  if (!(await permissoes.pode(usuarioId, 'rh', chave))) return false;
  if (config.RH_CANAL_ADMIN_GLOBAL === 'le') return true;
  const [u] = linhas<{ is_admin: number }>(
    await db.execute(sql`SELECT is_admin FROM users WHERE id = ${usuarioId} LIMIT 1`),
  );
  if (Number(u?.is_admin ?? 0) !== 1) return true;
  return chaveDada(db, usuarioId, chave);
}

/** A chave foi concedida à conta (ficha ou grupo) e não negada na ficha? */
async function chaveDada(db: Db, usuarioId: number, chave: string): Promise<boolean> {
  const [l] = linhas<{ dada: number; negada: number }>(
    await db.execute(sql`
      SELECT
        (EXISTS (SELECT 1 FROM permission_grants g WHERE g.subject_type = 'user' AND g.subject_id = ${usuarioId}
                   AND g.module_slug = 'rh' AND g.perm_key = ${chave} AND g.allowed = 1)
         OR EXISTS (SELECT 1 FROM permission_grants g JOIN user_group_members m ON m.group_id = g.subject_id
                   WHERE g.subject_type = 'group' AND m.user_id = ${usuarioId}
                     AND g.module_slug = 'rh' AND g.perm_key = ${chave} AND g.allowed = 1)) AS dada,
        EXISTS (SELECT 1 FROM permission_grants g WHERE g.subject_type = 'user' AND g.subject_id = ${usuarioId}
                   AND g.module_slug = 'rh' AND g.perm_key = ${chave} AND g.allowed = 0) AS negada`),
  );
  return Number(l?.dada ?? 0) === 1 && Number(l?.negada ?? 0) !== 1;
}

/** Os destinatários dos avisos do canal: complaints.view (Perms::usersWith), com a regra da DR204. */
export async function comissao(db: Db, config: Pick<Config, 'RH_CANAL_ADMIN_GLOBAL'>): Promise<number[]> {
  const permissoes = new Permissoes(db);
  const ids = await permissoes.usuariosCom('rh', 'complaints.view');
  if (config.RH_CANAL_ADMIN_GLOBAL === 'le') return ids;
  const saida: number[] = [];
  for (const id of ids) if (await podeVerCanal(db, permissoes, config, id, 'complaints.view')) saida.push(id);
  return saida;
}

// ---------------------------------------------------------------------------
// Passo `canal` da rh-rotina (DR219, XR203)
// ---------------------------------------------------------------------------

/** "AAAA-MM-DD HH:00:00" + n horas (texto do banco, sem fuso). */
function somarHoras(hora: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):/.exec(hora);
  if (!m) return hora;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) + n));
  const p = (v: number) => String(v).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:00:00`;
}

/** Teto de horas tratadas numa execução (a rotina parada por dias não segura uma transação sem fim). */
const HORAS_POR_EXECUCAO = 72;

export interface OpcoesPassoCanal {
  db: Db;
  /**
   * O marcador da última hora tratada (opcional: a tarefa não tem Redis). Sem
   * ele, cada execução olha as últimas HORAS_POR_EXECUCAO horas encerradas, e
   * a conferência das notificações já gravadas evita a repetição.
   */
  redis?: Redis;
  config: Pick<Config, 'RH_CANAL_ADMIN_GLOBAL'>;
  simular: boolean;
}

/**
 * As notificações da comissão das horas cheias já encerradas desde a última
 * tratada (o marcador no Redis; ausente, só a última hora encerrada): para
 * cada denúncia aberta naquela hora, "Nova denúncia <protocolo>" (warning) e,
 * para cada denúncia com resposta do denunciante naquela hora, "Nova mensagem
 * na denúncia <protocolo>" (info) — gravadas por `notificarCanalDaHora` com
 * created_at = a hora. Antes de gravar confere se o aviso daquela hora já
 * existe (repetir o passo não duplica). Só contagens saem daqui.
 */
export async function passoCanal(o: OpcoesPassoCanal): Promise<RH.RelatorioCanalRh> {
  const rel: RH.RelatorioCanalRh = { canalDenuncias: 0, canalRespostas: 0, canalNotificacoes: 0 };
  const [{ agora }] = linhas<{ agora: string }>(
    await o.db.execute(sql`SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00') AS agora`),
  ) as [{ agora: string }];
  const ultimaEncerrada = somarHoras(agora, -1);
  const marcador = o.redis ? await o.redis.get(CHAVE_ULTIMA_HORA_DO_CANAL) : null;
  let hora =
    marcador && /^\d{4}-\d{2}-\d{2} \d{2}:00:00$/.test(marcador) && marcador < ultimaEncerrada
      ? somarHoras(marcador, 1)
      : o.redis
        ? ultimaEncerrada
        : somarHoras(ultimaEncerrada, -(HORAS_POR_EXECUCAO - 1));
  if (marcador === ultimaEncerrada) return rel;
  const limite = somarHoras(hora, HORAS_POR_EXECUCAO - 1);
  let destinatarios: number[] | null = null;
  while (hora <= ultimaEncerrada && hora <= limite) {
    const novas = linhas<{ id: number; protocol: string; category: string }>(
      await o.db.execute(
        sql`SELECT id, protocol, category FROM rh_complaints WHERE created_at = ${hora} ORDER BY id`,
      ),
    );
    const respostas = linhas<{ id: number; protocol: string }>(
      await o.db.execute(sql`
        SELECT DISTINCT c.id, c.protocol FROM rh_complaint_messages m JOIN rh_complaints c ON c.id = m.complaint_id
         WHERE m.author = 'denunciante' AND m.created_at = ${hora} ORDER BY c.id`),
    );
    rel.canalDenuncias += novas.length;
    rel.canalRespostas += respostas.length;
    if (novas.length + respostas.length > 0) {
      destinatarios ??= await comissao(o.db, o.config);
      const avisos: { titulo: string; mensagem: string; link: string; tipo: string }[] = [];
      for (const n of novas) {
        const rotulo =
          RH.ROTULOS_CATEGORIA_DENUNCIA[n.category as RH.CategoriaDenuncia] ??
          RH.ROTULOS_CATEGORIA_DENUNCIA.outro;
        avisos.push({
          titulo: `Nova denúncia ${n.protocol}`,
          mensagem: `Categoria: ${rotulo}. Abra para apurar.`,
          link: `index.php?m=rh&page=complaints&action=show&id=${Number(n.id)}`,
          tipo: 'warning',
        });
      }
      for (const r of respostas) {
        avisos.push({
          titulo: `Nova mensagem na denúncia ${r.protocol}`,
          mensagem: 'O denunciante respondeu.',
          link: `index.php?m=rh&page=complaints&action=show&id=${Number(r.id)}`,
          tipo: 'info',
        });
      }
      const pendentes = [];
      // XRI201 (etapa Integrar, docs/porte-rh-parte-c.md §17.7): o aviso já
      // gravado vale até a hora cheia SEGUINTE inclusive. O pedido do PHP
      // (Complaint::notifyCommittee/notifyReply, até a virada) grava a denúncia
      // e o aviso cada um com a hora cheia do seu instante: o pedido que
      // atravessa a hora deixa a denúncia na hora H e o aviso em H+1, e a
      // conferência só em H avisava a comissão de novo depois da troca do
      // executor.
      const ateAHoraSeguinte = somarHoras(hora, 1);
      for (const a of avisos) {
        const [ja] = linhas<{ n: number }>(
          await o.db.execute(sql`
            SELECT COUNT(*) AS n FROM notifications
             WHERE module = 'rh' AND title = ${a.titulo} AND link = ${a.link}
               AND created_at BETWEEN ${hora} AND ${ateAHoraSeguinte}`),
        );
        if (Number(ja?.n ?? 0) === 0) pendentes.push(a);
      }
      if (pendentes.length > 0 && destinatarios.length > 0 && !o.simular) {
        rel.canalNotificacoes += await notificarCanalDaHora(o.db, {
          hora,
          notificacoes: pendentes.map((a) => ({ ...a, destinatarios: destinatarios! })),
        });
      } else if (o.simular) {
        rel.canalNotificacoes += pendentes.length * (destinatarios?.length ?? 0);
      }
    }
    if (!o.simular && o.redis) await o.redis.set(CHAVE_ULTIMA_HORA_DO_CANAL, hora, 'EX', 30 * 24 * 3600);
    hora = somarHoras(hora, 1);
  }
  return rel;
}

/** Linhas afetadas (reexportado para as rotas do canal). */
export { afetadas };
