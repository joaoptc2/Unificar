/**
 * Os limpadores da parte (c) na anonimização do funcionário (RHC83, DR205,
 * XR227), na mesma transação da parte (a): (1) as respostas IDENTIFICADAS de
 * pesquisa da conta vinculada perdem o `user_id` e o texto livre vira
 * "[anonimizado]" (números, escolhas e datas ficam: são a estatística; as
 * participações ficam, só com o dia), com id sorteado e o dia da pesquisa
 * no lugar do instante (revisão 1, seg1-06); (2) o progresso de onboarding perde as notas; (3) as
 * candidaturas ligadas ao funcionário pelo CPF ou pelo e-mail saem como na
 * exclusão pelo token (currículo apagado depois do COMMIT, progresso em
 * cascata), com as linhas de controle de envio daquele e-mail (XR217); (4) as
 * leituras de comunicado da conta saem; (5) desde a revisão 2 (seg2-04), os
 * avisos de aniversário que levam o nome da pessoa saem e a fila de e-mail
 * endereçada a ela também (destinatário, nome e assunto ficavam até a
 * retenção da fila). As denúncias não entram (RHC84): não há vínculo nenhum
 * entre denúncia e pessoa.
 */
import { randomInt } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { MENSAGENS_ANIVERSARIOS } from './aniversariantes';
import { chaveDuplicada, linhas } from './comum';
import type { Limpador, PessoaAnonimizada } from './anonimizacao';

const TEXTO = '[anonimizado]';
const L = RH.LIMITES_RH_PARTE_C;

/**
 * Revisão 1 (seg1-06, XR236): a resposta identificada que perde o `user_id`
 * ganha também o desenho da resposta anônima (U4) — `id` sorteado em
 * 1..2^40, abaixo do contador da tabela, e `created_at` = o dia em que a
 * pesquisa foi criada às 00:00:00 — e a participação da conta fica só com o
 * dia. Antes, o `created_at` da resposta era o mesmo instante do
 * `completed_at` da participação (que guarda o `user_id`): um JOIN pela
 * igualdade, ou pelos ids vizinhos, devolvia cada resposta à pessoa.
 */
async function desligarRespostas(t: Db, conta: number): Promise<void> {
  const respostas = linhas<{ id: number; dia: string }>(
    await t.execute(sql`
      SELECT r.id, DATE_FORMAT(s.created_at, '%Y-%m-%d 00:00:00') AS dia
        FROM rh_survey_responses r JOIN rh_surveys s ON s.id = r.survey_id
       WHERE r.user_id = ${conta}`),
  );
  for (const r of respostas) {
    for (let tentativa = 1; ; tentativa++) {
      const id = randomInt(1, L.idAnonimoMaximo + 1);
      try {
        await t.execute(sql`
          UPDATE rh_survey_responses SET id = ${id}, user_id = NULL, created_at = ${r.dia}
           WHERE id = ${Number(r.id)}`);
        break;
      } catch (e) {
        if (chaveDuplicada(e, 'PRIMARY') && tentativa < L.sorteiosIdAnonimo) continue;
        throw e;
      }
    }
  }
  await t.execute(sql`
    UPDATE rh_survey_participations SET completed_at = DATE(completed_at)
     WHERE user_id = ${conta} AND completed_at IS NOT NULL`);
}

/** O código que marca, na fila, as mensagens da pessoa anonimizada antes de saírem (seg2-04). */
export const ERRO_FILA_ANONIMIZADA = 'ANONIMIZADO';
/** A visão que apaga essas mensagens em produção (deploy/vps/mariadb/webapp-visoes.sql). */
export const VISAO_FILA_ANONIMIZADA = 'unificar_webapp_fila_anonimizada';
/** O começo da mensagem do aviso de aniversário (passoAniversarios). */
const INICIO_AVISO_ANIVERSARIO = 'Hoje fazem aniversário: ';
const LOTE = 500;

const normalizarNome = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * O aviso "Hoje fazem aniversário: A, B, C." traz o nome da pessoa? A lista
 * vem depois do começo fixo, separada por ", "; o fim é "." — ou "…" quando
 * o aviso foi cortado (caberNoAviso), e aí o último nome pode estar pela
 * metade: conta se o nome da pessoa começa com o pedaço.
 */
export function avisoTrazONome(mensagem: string, nomes: readonly string[]): boolean {
  if (!mensagem.startsWith(INICIO_AVISO_ANIVERSARIO)) return false;
  const procurados = nomes.map(normalizarNome).filter((n) => n !== '');
  if (procurados.length === 0) return false;
  let lista = mensagem.slice(INICIO_AVISO_ANIVERSARIO.length);
  const cortado = lista.endsWith('…');
  lista = cortado ? lista.slice(0, -1) : lista.replace(/\.$/, '');
  const itens = lista.split(', ').map(normalizarNome);
  return itens.some((item, i) => {
    if (item === '') return false;
    if (procurados.includes(item)) return true;
    return cortado && i === itens.length - 1 && procurados.some((n) => n.startsWith(item));
  });
}

/** (5a) Os avisos de aniversário com o nome da pessoa (o título é fixo; a lista de nomes vai na mensagem). */
async function apagarAvisosDeAniversario(t: Db, f: PessoaAnonimizada): Promise<void> {
  const nomes = f.nomes && f.nomes.length > 0 ? f.nomes : [f.nome];
  const doMes =
    f.mesNascimento && f.mesNascimento >= 1 && f.mesNascimento <= 12
      ? sql` AND link = ${`index.php?m=rh&page=birthdays&month=${f.mesNascimento}`}`
      : sql``;
  const avisos = linhas<{ id: number; message: string | null }>(
    await t.execute(sql`
      SELECT id, message FROM notifications
       WHERE module = 'rh' AND title = ${MENSAGENS_ANIVERSARIOS.tituloAviso}${doMes}`),
  );
  const apagar = avisos.filter((a) => avisoTrazONome(a.message ?? '', nomes)).map((a) => Number(a.id));
  for (let i = 0; i < apagar.length; i += LOTE) {
    const lote = apagar.slice(i, i + LOTE);
    await t.execute(
      sql`DELETE FROM notifications WHERE id IN (${sql.join(
        lote.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    );
  }
}

/**
 * (5b) A fila de e-mail endereçada à pessoa (o e-mail do funcionário e o da
 * conta vinculada): destinatário, nome e assunto ficavam até a retenção. O
 * usuário do banco do Node não reescreve nem apaga direto a fila (garantia
 * do núcleo): a mensagem passa a 'failed' com o código ANONIMIZADO (o UPDATE
 * de estado que ele já tem) e sai pela visão que só enxerga essas
 * (unificar_webapp_fila_anonimizada; nos testes, sem as visões, pela
 * tabela). Uma que já estivesse saindo pelo SMTP pode chegar ao destino.
 */
async function apagarFilaDoEndereco(t: Db, f: PessoaAnonimizada): Promise<void> {
  const enderecos = new Set<string>();
  const doFuncionario = (f.email ?? '').trim().toLowerCase();
  if (doFuncionario !== '') enderecos.add(doFuncionario);
  const [c] = linhas<{ email: string | null }>(
    await t.execute(sql`
      SELECT u.email FROM rh_user_profile p JOIN users u ON u.id = p.user_id
       WHERE p.employee_id = ${f.id} LIMIT 1`),
  );
  const daConta = (c?.email ?? '').trim().toLowerCase();
  if (daConta !== '') enderecos.add(daConta);
  if (enderecos.size === 0) return;
  const ids = linhas<{ id: number }>(
    await t.execute(sql`
      SELECT id FROM mail_queue
       WHERE LOWER(TRIM(to_email)) IN (${sql.join(
         [...enderecos].map((e) => sql`${e}`),
         sql`, `,
       )})`),
  ).map((l) => Number(l.id));
  const alvo = f.filaPelaVisao ? VISAO_FILA_ANONIMIZADA : 'mail_queue';
  for (let i = 0; i < ids.length; i += LOTE) {
    const lote = sql.join(
      ids.slice(i, i + LOTE).map((id) => sql`${id}`),
      sql`, `,
    );
    await t.execute(sql`
      UPDATE mail_queue SET status = 'failed', error_code = ${ERRO_FILA_ANONIMIZADA}, last_error = NULL,
                            reserved_by = NULL, reserved_at = NULL
       WHERE id IN (${lote})`);
    await t.execute(sql`
      DELETE FROM ${sql.identifier(alvo)}
       WHERE id IN (${lote}) AND status = 'failed' AND error_code = ${ERRO_FILA_ANONIMIZADA}`);
  }
}

async function contaVinculada(t: Db, funcionarioId: number): Promise<number | null> {
  const [l] = linhas<{ user_id: number | null }>(
    await t.execute(sql`SELECT user_id FROM rh_user_profile WHERE employee_id = ${funcionarioId} LIMIT 1`),
  );
  const id = Number(l?.user_id ?? 0);
  return id > 0 ? id : null;
}

export const LIMPADORES_PARTE_C: Limpador[] = [
  // (1) e (4): respostas identificadas e leituras de comunicado da conta.
  async (t, f) => {
    const conta = await contaVinculada(t, f.id);
    if (!conta) return [];
    await t.execute(sql`
      UPDATE rh_survey_responses r JOIN rh_survey_questions q ON q.id = r.question_id
         SET r.answer = ${TEXTO}
       WHERE r.user_id = ${conta} AND q.type = 'text' AND r.answer IS NOT NULL AND r.answer <> ''`);
    await desligarRespostas(t, conta);
    await t.execute(sql`DELETE FROM rh_announcement_reads WHERE user_id = ${conta}`);
    return [];
  },
  // (2): notas do progresso de onboarding.
  async (t, f) => {
    await t.execute(sql`UPDATE rh_onboarding_progress SET notes = NULL WHERE employee_id = ${f.id}`);
    return [];
  },
  // (3): candidaturas do mesmo CPF ou do mesmo e-mail, e o controle de envio daquele e-mail.
  async (t, f: PessoaAnonimizada) => {
    const email = (f.email ?? '').trim().toLowerCase();
    if (f.cpf === '' && email === '') return [];
    const condicoes = [];
    if (f.cpf !== '')
      condicoes.push(sql`REPLACE(REPLACE(REPLACE(c.cpf, '.', ''), '-', ''), ' ', '') = ${f.cpf}`);
    if (email !== '') condicoes.push(sql`LOWER(TRIM(c.email)) = ${email}`);
    const achadas = linhas<{ id: number; resume_path: string | null; email: string }>(
      await t.execute(sql`
        SELECT c.id, c.resume_path, c.email FROM rh_candidates c WHERE ${sql.join(condicoes, sql` OR `)}`),
    );
    if (achadas.length === 0 && email === '') return [];
    const emails = new Set<string>(achadas.map((c) => c.email.trim().toLowerCase()));
    if (email !== '') emails.add(email);
    if (achadas.length > 0) {
      await t.execute(
        sql`DELETE FROM rh_candidates WHERE id IN (${sql.join(
          achadas.map((c) => sql`${Number(c.id)}`),
          sql`, `,
        )})`,
      );
    }
    for (const e of emails) {
      await t.execute(sql`DELETE FROM rh_public_submissions WHERE LOWER(email) = ${e}`);
    }
    return achadas.map((c) => c.resume_path).filter((x): x is string => typeof x === 'string' && x !== '');
  },
  // (5): os avisos de aniversário com o nome e a fila de e-mail da pessoa (revisão 2, seg2-04).
  async (t, f) => {
    await apagarAvisosDeAniversario(t, f);
    await apagarFilaDoEndereco(t, f);
    return [];
  },
];
