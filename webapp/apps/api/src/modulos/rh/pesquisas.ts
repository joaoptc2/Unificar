/**
 * Pesquisas do RH (RH10; docs/porte-rh-parte-c.md RHC38–RHC52, XR211,
 * XR214, XR223, XR224, DR206, DR207): consultas, gravação das perguntas,
 * resultados agregados no SQL, a resposta (identificada ou anônima pelo
 * desenho da U4) e o despacho de M/Survey.php.
 *
 * Anonimato (RHC50, U4): a resposta anônima não leva `user_id`, tem
 * `created_at` = o dia em que a pesquisa foi criada às 00:00:00 e `id`
 * sorteado em 1..2^40, abaixo do contador da tabela (2^41); a participação
 * leva só o dia. Nada daqui loga resposta, pergunta ou quem respondeu.
 */
import { randomInt } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { escaparHtml, semTagsPhp } from '@unificar/documentos';
import { Aparencia, RH, trimPhp } from '@unificar/shared';
import type { Config } from '../../config';
import { lerValoresMarca } from '../../nucleo/aparencia/marca';
import { aplicarCasca, contextoDaCasca } from '../../nucleo/email/casca';
import { notificar } from '../../nucleo/notificacoes';
import { raizAntiga } from '../manutencao/comum';
import { afetadas, chaveDuplicada, formatarDataPhp, hoje, idInserido, linhas } from './comum';
import { mbSubstr, nl2brPhp } from './comunicados';
import { corpoParaEmail, enfileirarDespacho } from './despachoDeEmails';
import { avisoCortado, publicoAlvo } from './parteC';

const L = RH.LIMITES_RH_PARTE_C;

/** Teto da lista (XR223): as 500 mais novas. */
export const TETO_LISTA_PESQUISAS = 500;
/** Textos livres (e datas) por pergunta nos resultados (XR223). */
export const TETO_TEXTOS_POR_PERGUNTA = 2000;
/** Recusa da U4 quando o contador da tabela está abaixo da faixa (DR207). */
export const MENSAGEM_CONTADOR = 'As respostas desta pesquisa estão temporariamente indisponíveis.';
export const CODIGO_CONTADOR = 'CONTADOR_PESQUISAS';

export interface LinhaPesquisa {
  id: number;
  title: string;
  description: string | null;
  type: string;
  anonymous: number;
  department_id: number | null;
  show_in_portal: number;
  send_email: number;
  emailed_at: string | null;
  notified_at: string | null;
  status: string;
  starts_at: string | null;
  ends_at: string | null;
  created_by: number | null;
  created_at: string;
}

const COLUNAS = sql.raw(`s.id, s.title, s.description, s.type, s.anonymous, s.department_id, s.show_in_portal,
  s.send_email, DATE_FORMAT(s.emailed_at, '%Y-%m-%d %H:%i:%s') AS emailed_at,
  DATE_FORMAT(s.notified_at, '%Y-%m-%d %H:%i:%s') AS notified_at, s.status,
  DATE_FORMAT(s.starts_at, '%Y-%m-%d') AS starts_at, DATE_FORMAT(s.ends_at, '%Y-%m-%d') AS ends_at,
  s.created_by, DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at`);

function normalizar<T extends LinhaPesquisa>(l: T): T {
  return {
    ...l,
    id: Number(l.id),
    anonymous: Number(l.anonymous),
    department_id: l.department_id === null ? null : Number(l.department_id),
    show_in_portal: Number(l.show_in_portal),
    send_email: Number(l.send_email),
    created_by: l.created_by === null ? null : Number(l.created_by),
  };
}

export async function buscarPesquisa(db: Db, id: number): Promise<LinhaPesquisa | null> {
  if (!(id > 0)) return null;
  const [l] = linhas<LinhaPesquisa>(
    await db.execute(sql`SELECT ${COLUNAS} FROM rh_surveys s WHERE s.id = ${id} LIMIT 1`),
  );
  return l ? normalizar(l) : null;
}

function tipoPesquisa(t: string): RH.TipoPesquisa {
  return (RH.TIPOS_PESQUISA as readonly string[]).includes(t) ? (t as RH.TipoPesquisa) : 'clima';
}
function situacao(t: string): RH.SituacaoPesquisa {
  return (RH.SITUACOES_PESQUISA as readonly string[]).includes(t) ? (t as RH.SituacaoPesquisa) : 'rascunho';
}

/** Aberta (RHC47) no dia de hoje (o date('Y-m-d') do PHP). */
export function aberta(p: LinhaPesquisa): boolean {
  return RH.pesquisaAberta({ situacao: situacao(p.status), inicio: p.starts_at, fim: p.ends_at }, hoje());
}

/** Survey::targets: sem departamento ou o da pessoa. */
export function doPublico(p: LinhaPesquisa, departamento: number | null): boolean {
  return !p.department_id || p.department_id === (departamento ?? 0);
}

/**
 * As opções gravadas (json_decode ... true; o que não for objeto vira vazio).
 * A coluna é JSON no MariaDB: o driver pode entregá-la já decodificada (objeto)
 * ou como texto, conforme a versão — os dois caminhos dão o mesmo resultado.
 */
function opcoesLidas(tipo: RH.TipoPergunta, cru: unknown): RH.OpcoesPergunta | null {
  if (cru === null || cru === undefined || cru === '') return null;
  let v: unknown = cru;
  if (typeof cru === 'string') {
    try {
      v = JSON.parse(cru);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (tipo === 'choice' || tipo === 'multiple') {
    return { options: Array.isArray(o.options) ? o.options.map((x) => String(x)) : [] };
  }
  if (tipo === 'scale') {
    return {
      min: Math.trunc(Number(o.min ?? 1)) || 0,
      max: Math.trunc(Number(o.max ?? 10)) || 0,
      min_label:
        typeof o.min_label === 'string' || typeof o.min_label === 'number' ? String(o.min_label) : '',
      max_label:
        typeof o.max_label === 'string' || typeof o.max_label === 'number' ? String(o.max_label) : '',
    };
  }
  return null;
}

function tipoPergunta(t: string): RH.TipoPergunta {
  return (RH.TIPOS_PERGUNTA as readonly string[]).includes(t) ? (t as RH.TipoPergunta) : 'text';
}

/** Survey::questions: na ordem (sort_order, id), com as opções lidas. */
export async function perguntasDaPesquisa(db: Db, id: number): Promise<RH.PerguntaDaPesquisa[]> {
  const ls = linhas<{
    id: number;
    question: string;
    type: string;
    options: unknown;
    required: number;
    help_text: string | null;
  }>(
    await db.execute(sql`
      SELECT id, question, type, options, required, help_text FROM rh_survey_questions
       WHERE survey_id = ${id} ORDER BY sort_order, id`),
  );
  return ls.map((q) => {
    const tipo = tipoPergunta(q.type);
    return {
      id: Number(q.id),
      pergunta: q.question,
      tipo,
      opcoes: opcoesLidas(tipo, q.options),
      obrigatoria: Number(q.required) === 1,
      apoio: q.help_text,
    };
  });
}

/** json_encode($opts, JSON_UNESCAPED_UNICODE): "/" e U+2028/U+2029 escapados. */
export function jsonOpcoesPhp(o: RH.OpcoesPergunta | null): string | null {
  if (!o) return null;
  if ('options' in o && o.options.length === 0) return null;
  return JSON.stringify(o)
    .replaceAll('/', '\\/')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

type Conexao = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * Survey::saveQuestions (RHC42): a que veio com id DESTA pesquisa é
 * atualizada, as outras inseridas, as que sumiram apagadas; sort_order 1..n.
 */
export async function gravarPerguntas(
  t: Conexao,
  pesquisaId: number,
  perguntas: readonly RH.PerguntaNormalizada[],
): Promise<number> {
  const manter: number[] = [];
  let ordem = 0;
  for (const q of perguntas) {
    ordem++;
    const opcoes = jsonOpcoesPhp(q.opcoes);
    const obrigatoria = q.obrigatoria ? 1 : 0;
    if (q.id > 0) {
      await t.execute(sql`
        UPDATE rh_survey_questions SET question = ${q.pergunta}, type = ${q.tipo}, options = ${opcoes},
               required = ${obrigatoria}, help_text = ${q.apoio}, sort_order = ${ordem}
         WHERE id = ${q.id} AND survey_id = ${pesquisaId}`);
      const [ok] = linhas<{ id: number }>(
        await t.execute(
          sql`SELECT id FROM rh_survey_questions WHERE id = ${q.id} AND survey_id = ${pesquisaId}`,
        ),
      );
      if (ok) {
        manter.push(q.id);
        continue;
      }
    }
    manter.push(
      idInserido(
        await t.execute(sql`
          INSERT INTO rh_survey_questions (survey_id, question, type, options, required, help_text, sort_order)
          VALUES (${pesquisaId}, ${q.pergunta}, ${q.tipo}, ${opcoes}, ${obrigatoria}, ${q.apoio}, ${ordem})`),
      ),
    );
  }
  if (manter.length > 0) {
    await t.execute(
      sql`DELETE FROM rh_survey_questions WHERE survey_id = ${pesquisaId} AND id NOT IN (${sql.join(
        manter.map((i) => sql`${i}`),
        sql`, `,
      )})`,
    );
  } else {
    await t.execute(sql`DELETE FROM rh_survey_questions WHERE survey_id = ${pesquisaId}`);
  }
  return ordem;
}

interface LinhaDaLista extends LinhaPesquisa {
  department_name: string | null;
  participants: number;
  question_count: number;
}

/** Survey::listAll (RHC39): ativa, rascunho, encerrada; dentro, a mais nova primeiro; até 500. */
export async function listaDePesquisas(db: Db, comRascunhos: boolean): Promise<RH.PesquisaDaLista[]> {
  const ls = linhas<LinhaDaLista>(
    await db.execute(sql`
      SELECT ${COLUNAS}, d.name AS department_name,
             (SELECT COUNT(*) FROM rh_survey_participations p WHERE p.survey_id = s.id) AS participants,
             (SELECT COUNT(*) FROM rh_survey_questions q WHERE q.survey_id = s.id) AS question_count
        FROM rh_surveys s LEFT JOIN rh_departments d ON d.id = s.department_id
        ${comRascunhos ? sql`` : sql`WHERE s.status <> 'rascunho'`}
       ORDER BY FIELD(s.status, 'ativa', 'rascunho', 'encerrada'), s.created_at DESC, s.id DESC
       LIMIT ${TETO_LISTA_PESQUISAS}`),
  );
  return ls.map((b) =>
    paraLista(normalizar(b), b.department_name, Number(b.question_count), Number(b.participants)),
  );
}

export function paraLista(
  p: LinhaPesquisa,
  departamento: string | null,
  perguntas: number,
  participacoes: number,
): RH.PesquisaDaLista {
  return {
    id: p.id,
    titulo: p.title,
    tipo: tipoPesquisa(p.type),
    situacao: situacao(p.status),
    anonima: p.anonymous === 1,
    portal: p.show_in_portal === 1,
    email: p.send_email === 1,
    emailEnviadoEm: p.emailed_at,
    departamento,
    perguntas,
    participacoes,
    inicio: p.starts_at,
    fim: p.ends_at,
    aberta: aberta(p),
  };
}

export interface PesquisaDoPortal {
  id: number;
  titulo: string;
  descricao: string | null;
  tipo: RH.TipoPesquisa;
  anonima: boolean;
  inicio: string | null;
  fim: string | null;
  respondida: boolean;
  perguntas: number;
}

/** Survey::forPortal: abertas, do portal e do departamento; as não respondidas primeiro. */
export async function pesquisasDoPortal(
  db: Db,
  usuarioId: number,
  departamento: number | null,
): Promise<PesquisaDoPortal[]> {
  const ls = linhas<{
    id: number;
    title: string;
    description: string | null;
    type: string;
    anonymous: number;
    starts_at: string | null;
    ends_at: string | null;
    answered: number;
    question_count: number;
  }>(
    await db.execute(sql`
      SELECT s.id, s.title, s.description, s.type, s.anonymous,
             DATE_FORMAT(s.starts_at, '%Y-%m-%d') AS starts_at, DATE_FORMAT(s.ends_at, '%Y-%m-%d') AS ends_at,
             (p.user_id IS NOT NULL) AS answered,
             (SELECT COUNT(*) FROM rh_survey_questions q WHERE q.survey_id = s.id) AS question_count
        FROM rh_surveys s
        LEFT JOIN rh_survey_participations p ON p.survey_id = s.id AND p.user_id = ${usuarioId}
       WHERE s.status = 'ativa' AND s.show_in_portal = 1
         AND (s.starts_at IS NULL OR s.starts_at <= ${hoje()})
         AND (s.ends_at IS NULL OR s.ends_at >= ${hoje()})
         AND (s.department_id IS NULL OR s.department_id = ${departamento ?? 0})
       ORDER BY answered ASC, s.created_at DESC, s.id DESC
       LIMIT ${TETO_LISTA_PESQUISAS}`),
  );
  return ls.map((l) => ({
    id: Number(l.id),
    titulo: l.title,
    descricao: l.description,
    tipo: tipoPesquisa(l.type),
    anonima: Number(l.anonymous) === 1,
    inicio: l.starts_at,
    fim: l.ends_at,
    respondida: Number(l.answered) === 1,
    perguntas: Number(l.question_count),
  }));
}

export async function participou(db: Db, pesquisaId: number, usuarioId: number): Promise<boolean> {
  const [l] = linhas<{ ok: number }>(
    await db.execute(
      sql`SELECT 1 AS ok FROM rh_survey_participations WHERE survey_id = ${pesquisaId} AND user_id = ${usuarioId} LIMIT 1`,
    ),
  );
  return Boolean(l);
}

export async function contarParticipacoes(db: Db, pesquisaId: number): Promise<number> {
  const [l] = linhas<{ n: number }>(
    await db.execute(sql`SELECT COUNT(*) AS n FROM rh_survey_participations WHERE survey_id = ${pesquisaId}`),
  );
  return Number(l?.n ?? 0);
}

/** Survey::audienceCount: ativos, não anonimizados, com conta ativa vinculada. */
export async function contarPublico(db: Db, departamento: number | null): Promise<number> {
  const [l] = linhas<{ n: number }>(
    await db.execute(sql`
      SELECT COUNT(*) AS n FROM rh_employees e JOIN rh_user_profile p ON p.employee_id = e.id
        JOIN users u ON u.id = p.user_id AND u.active = 1
       WHERE e.status = 'ativo' AND e.anonymized_at IS NULL
         ${departamento ? sql`AND e.department_id = ${departamento}` : sql``}`),
  );
  return Number(l?.n ?? 0);
}

// ---------------------------------------------------------------------------
// Resultados (RHC48; XR223: agregados no SQL, textos até 2 000 por pergunta)
// ---------------------------------------------------------------------------

function arredondar2(n: number): number {
  return RH.arredondarPhp(n * 100) / 100;
}

export async function estatisticas(
  db: Db,
  pesquisaId: number,
  perguntas: readonly RH.PerguntaDaPesquisa[],
): Promise<RH.EstatisticaDaPergunta[]> {
  const totais = new Map<number, number>();
  for (const l of linhas<{ q: number; n: number }>(
    await db.execute(sql`
      SELECT question_id AS q, COUNT(*) AS n FROM rh_survey_responses
       WHERE survey_id = ${pesquisaId} GROUP BY question_id`),
  )) {
    totais.set(Number(l.q), Number(l.n));
  }
  const grupos = new Map<
    number,
    { rating: number | null; answer: string | null; n: number; primeiro: number }[]
  >();
  for (const l of linhas<{
    q: number;
    rating: number | null;
    answer: string | null;
    n: number;
    primeiro: number;
  }>(
    await db.execute(sql`
      SELECT r.question_id AS q, r.rating, MIN(r.answer) AS answer, COUNT(*) AS n, MIN(r.id) AS primeiro
        FROM rh_survey_responses r
        JOIN rh_survey_questions qq ON qq.id = r.question_id
       WHERE r.survey_id = ${pesquisaId} AND qq.type IN ('rating', 'scale', 'number', 'yes_no', 'choice', 'multiple')
       -- Revisão 2 (fid2-01): agrupa pelos bytes da resposta. Pela collation da
       -- coluna (utf8mb4_unicode_ci), "Ótimo", "otimo" e "OTIMO" — ou "Sim" e
       -- "Sim " — caíam no mesmo grupo; o Survey::stats conta por chave exata do
       -- array do PHP. No grupo binário as respostas são idênticas, e o MIN
       -- devolve essa mesma.
       GROUP BY r.question_id, r.rating, CAST(r.answer AS BINARY)`),
  )) {
    const q = Number(l.q);
    const lista = grupos.get(q) ?? [];
    lista.push({
      rating: l.rating === null ? null : Number(l.rating),
      answer: l.answer,
      n: Number(l.n),
      primeiro: Number(l.primeiro),
    });
    grupos.set(q, lista);
  }
  const textos = new Map<number, string[]>();
  for (const l of linhas<{ q: number; answer: string }>(
    await db.execute(sql`
      SELECT q, answer FROM (
        SELECT r.question_id AS q, r.answer, r.id,
               ROW_NUMBER() OVER (PARTITION BY r.question_id ORDER BY r.id) AS rn
          FROM rh_survey_responses r
          JOIN rh_survey_questions qq ON qq.id = r.question_id
         WHERE r.survey_id = ${pesquisaId} AND qq.type IN ('text', 'date')
           AND r.answer IS NOT NULL
           -- Survey::stats filtra por tipo (revisão 1, fid1-01): o texto só sai
           -- vazio (trim), e o "0" aparece; a data sai com o falso do PHP
           -- (\`if ($r['answer'])\`), que inclui o "0".
           AND (
             (qq.type = 'text' AND TRIM(r.answer) <> '')
             OR (qq.type = 'date' AND r.answer <> '' AND r.answer <> '0')
           )
      ) t WHERE rn <= ${TETO_TEXTOS_POR_PERGUNTA} ORDER BY q, rn`),
  )) {
    const q = Number(l.q);
    const lista = textos.get(q) ?? [];
    lista.push(l.answer);
    textos.set(q, lista);
  }

  return perguntas.map((p) => {
    const total = totais.get(p.id) ?? 0;
    const g = grupos.get(p.id) ?? [];
    const st: RH.EstatisticaDaPergunta = {
      perguntaId: p.id,
      tipo: p.tipo,
      respostas: total,
      media: null,
      minimo: null,
      maximo: null,
      distribuicao: [],
      lista: [],
    };
    const pct = (c: number, base: number) => (base ? RH.arredondarPhp((c * 100) / base) : 0);
    switch (p.tipo) {
      case 'rating':
      case 'scale':
      case 'number': {
        let soma = 0;
        let qtd = 0;
        const porValor = new Map<number, number>();
        for (const x of g) {
          if (x.rating === null) continue;
          soma += x.rating * x.n;
          qtd += x.n;
          porValor.set(x.rating, (porValor.get(x.rating) ?? 0) + x.n);
          st.minimo = st.minimo === null ? x.rating : Math.min(st.minimo, x.rating);
          st.maximo = st.maximo === null ? x.rating : Math.max(st.maximo, x.rating);
        }
        if (qtd > 0) st.media = arredondar2(soma / qtd);
        if (p.tipo !== 'number') {
          const escala = p.opcoes && 'min' in p.opcoes ? p.opcoes : null;
          const min = p.tipo === 'rating' ? 1 : (escala?.min ?? 1);
          const max = p.tipo === 'rating' ? 5 : (escala?.max ?? 10);
          for (let i = min; i <= max; i++) {
            const c = porValor.get(i) ?? 0;
            st.distribuicao.push({ rotulo: String(i), total: c, percentual: pct(c, total) });
          }
        }
        break;
      }
      case 'yes_no': {
        let sim = 0;
        let nao = 0;
        for (const x of g) {
          if (x.rating === 1) sim += x.n;
          else nao += x.n;
        }
        const soma = sim + nao;
        st.distribuicao.push({ rotulo: 'Sim', total: sim, percentual: pct(sim, soma) });
        st.distribuicao.push({ rotulo: 'Não', total: nao, percentual: pct(nao, soma) });
        break;
      }
      case 'choice':
      case 'multiple': {
        const contagem = new Map<string, number>();
        const primeiro = new Map<string, number>();
        for (const o of p.opcoes && 'options' in p.opcoes ? p.opcoes.options : []) {
          if (!contagem.has(o)) contagem.set(o, 0);
        }
        const extras: string[] = [];
        for (const x of [...g].sort((a, b) => a.primeiro - b.primeiro)) {
          let vals: string[];
          if (p.tipo === 'multiple') {
            try {
              const v: unknown = JSON.parse(x.answer ?? '');
              const lista: unknown[] = Array.isArray(v)
                ? v
                : v === null || v === undefined || v === false
                  ? []
                  : [v];
              vals = lista.map((s) => (typeof s === 'string' ? s : JSON.stringify(s)));
            } catch {
              vals = [];
            }
          } else {
            vals = [x.answer ?? ''];
          }
          for (const v of vals) {
            if (!contagem.has(v)) {
              contagem.set(v, 0);
              extras.push(v);
              primeiro.set(v, x.primeiro);
            }
            contagem.set(v, contagem.get(v)! + x.n);
          }
        }
        let soma = 0;
        for (const c of contagem.values()) soma += c;
        const base = p.tipo === 'multiple' ? total : soma;
        for (const [rotulo, c] of contagem)
          st.distribuicao.push({ rotulo, total: c, percentual: pct(c, base) });
        break;
      }
      case 'date':
        st.lista = (textos.get(p.id) ?? []).map((d) => formatarDataPhp(d));
        break;
      default:
        st.lista = textos.get(p.id) ?? [];
    }
    return st;
  });
}

export async function resultados(db: Db, p: LinhaPesquisa): Promise<RH.ResultadoPesquisa> {
  const perguntas = await perguntasDaPesquisa(db, p.id);
  const participantes = await contarParticipacoes(db, p.id);
  const publico = await contarPublico(db, p.department_id);
  const [d] = p.department_id
    ? linhas<{ name: string }>(
        await db.execute(sql`SELECT name FROM rh_departments WHERE id = ${p.department_id}`),
      )
    : [];
  const est = await estatisticas(db, p.id, perguntas);
  return {
    pesquisa: { ...paraLista(p, d?.name ?? null, perguntas.length, participantes), descricao: p.description },
    participantes,
    publico,
    taxa: publico > 0 ? Math.min(100, RH.arredondarPhp((participantes * 100) / publico)) : null,
    perguntas: perguntas.map((q, i) => ({ pergunta: q, estatistica: est[i]! })),
  };
}

// ---------------------------------------------------------------------------
// Resposta (RHC49, RHC50; DR207)
// ---------------------------------------------------------------------------

/** O contador de ids de rh_survey_responses está acima da faixa dos anônimos (migração 023)? */
export async function contadorPronto(db: Db): Promise<boolean> {
  const [l] = linhas<{ ai: number | string | null }>(
    await db.execute(sql`
      SELECT AUTO_INCREMENT AS ai FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rh_survey_responses'`),
  );
  return Number(l?.ai ?? 0) >= L.idAnonimoMaximo + 1;
}

export class JaRespondeu extends Error {}

/** Algum erro da cadeia (mysql2 ou Drizzle) é a chave repetida (1062)? */
function erroDeDuplicada(erro: unknown): boolean {
  let atual: unknown = erro;
  for (let i = 0; i < 4 && typeof atual === 'object' && atual !== null; i++) {
    if ((atual as { errno?: unknown }).errno === 1062) return true;
    atual = (atual as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Grava as respostas e a participação numa transação. Anônima: sem
 * `user_id`, `created_at` = o dia da criação da pesquisa às 00:00:00, `id`
 * sorteado em 1..2^40 (até 5 sorteios na chave repetida); participação com
 * `completed_at` = hoje às 00:00:00. Identificada: o `user_id` e a hora do
 * banco. A participação repetida (corrida) vira JaRespondeu.
 */
export async function gravarResposta(
  db: Db,
  p: LinhaPesquisa,
  usuarioId: number,
  respostas: readonly { perguntaId: number; rating: number | null; answer: string | null }[],
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      if (p.anonymous === 1) {
        const dia = `${p.created_at.slice(0, 10)} 00:00:00`;
        for (const r of respostas) {
          for (let tentativa = 1; ; tentativa++) {
            const id = randomInt(1, L.idAnonimoMaximo + 1);
            try {
              await tx.execute(sql`
                INSERT INTO rh_survey_responses (id, survey_id, question_id, user_id, rating, answer, created_at)
                VALUES (${id}, ${p.id}, ${r.perguntaId}, NULL, ${r.rating}, ${r.answer}, ${dia})`);
              break;
            } catch (e) {
              if (chaveDuplicada(e, 'PRIMARY') && tentativa < L.sorteiosIdAnonimo) continue;
              throw e;
            }
          }
        }
        await tx.execute(sql`
          INSERT INTO rh_survey_participations (survey_id, user_id, completed_at)
          VALUES (${p.id}, ${usuarioId}, ${`${hoje()} 00:00:00`})`);
      } else {
        for (const r of respostas) {
          await tx.execute(sql`
            INSERT INTO rh_survey_responses (survey_id, question_id, user_id, rating, answer)
            VALUES (${p.id}, ${r.perguntaId}, ${usuarioId}, ${r.rating}, ${r.answer})`);
        }
        await tx.execute(
          sql`INSERT INTO rh_survey_participations (survey_id, user_id) VALUES (${p.id}, ${usuarioId})`,
        );
      }
    });
  } catch (e) {
    if (erroDeDuplicada(e) && !chaveDuplicada(e, 'PRIMARY')) throw new JaRespondeu();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Despacho (RHC44)
// ---------------------------------------------------------------------------

/** O aviso no lugar da descrição grande demais para o e-mail (carga2-02, XR244). */
export const AVISO_DESCRICAO_NO_PORTAL = 'A descrição completa desta pesquisa está no portal do funcionário.';

export async function htmlDoEmailDaPesquisa(db: Db, config: Config, p: LinhaPesquisa): Promise<string> {
  const { valores } = await lerValoresMarca(db, null);
  const cor = Aparencia.cor(valores.accent, '#6610f2');
  const fraca = Aparencia.misturar('#212529', '#ffffff', 0.45);
  const e = escaparHtml;
  const ate = p.ends_at
    ? `<p style="color:${fraca};font-size:13px">Disponível até ${formatarDataPhp(p.ends_at)}.</p>`
    : '';
  const anonima =
    p.anonymous === 1
      ? `<p style="color:${fraca};font-size:13px">🔒 Esta pesquisa é <strong>anônima</strong>: suas respostas não são vinculadas ao seu nome.</p>`
      : '';
  const corpo =
    `<p style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:${cor};margin:0 0 8px">Pesquisa</p>` +
    // carga2-02: a descrição com teto (o PHP leva a descrição inteira em cada linha, PDR233).
    (p.description
      ? corpoParaEmail(`<p>${nl2brPhp(e(p.description))}</p>`, AVISO_DESCRICAO_NO_PORTAL).corpo
      : '') +
    ate +
    anonima;
  const link = `${raizAntiga(config)}/index.php?m=rh&page=my&action=survey&id=${p.id}`;
  return aplicarCasca(
    p.title,
    corpo,
    {
      destaque: cor,
      previa: mbSubstr(trimPhp(semTagsPhp(p.description ?? '')), L.caracteresPreheader),
      acao: { rotulo: 'Responder agora', url: link },
    },
    await contextoDaCasca(db, config),
  );
}

/** Survey::dispatch (ativa): a notificação (conta ativa, XR214) e os e-mails pela fila; marcas tomadas antes. */
export async function despacharPesquisa(db: Db, config: Config, id: number): Promise<RH.DespachoComunicado> {
  const r: RH.DespachoComunicado = { notificados: 0, emailsEnfileirados: 0 };
  const p = await buscarPesquisa(db, id);
  if (!p || p.status !== 'ativa') return r;
  const publico = await publicoAlvo(db, p.department_id);
  const link = `index.php?m=rh&page=my&action=survey&id=${id}`;
  // carga1-02: a marca das notificações na mesma transação delas; a dos e-mails, sozinha (carga2-01).
  if (p.show_in_portal === 1 && !p.notified_at) {
    const destinatarios = publico.filter((x) => x.usuarioId !== null).map((x) => x.usuarioId!);
    await db.transaction(async (tx) => {
      const tomou = afetadas(
        await tx.execute(
          sql`UPDATE rh_surveys SET notified_at = NOW() WHERE id = ${id} AND notified_at IS NULL`,
        ),
      );
      if (tomou === 0 || destinatarios.length === 0) return;
      const aviso = avisoCortado(
        `Nova pesquisa: ${p.title}`,
        'Sua opinião é importante — responda pelo portal.',
      );
      r.notificados = await notificar(tx, {
        destinatarios,
        modulo: 'rh',
        tipo: 'info',
        titulo: aviso.titulo,
        mensagem: aviso.mensagem,
        link,
      });
    });
  }
  if (p.send_email === 1 && !p.emailed_at) {
    // carga2-01: a marca sozinha e os e-mails depois, em lotes (despachoDeEmails.ts).
    r.emailsEnfileirados = await enfileirarDespacho(db, {
      tabela: 'rh_surveys',
      id,
      refTipo: 'survey',
      assunto: `[Pesquisa] ${p.title}`,
      destinatarios: publico
        .filter((x) => x.emailReal !== null)
        .map((x) => ({ email: x.emailReal!, nome: x.nome })),
      html: () => htmlDoEmailDaPesquisa(db, config, p),
    });
  }
  return r;
}
