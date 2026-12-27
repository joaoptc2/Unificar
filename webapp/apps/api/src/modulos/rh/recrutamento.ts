/**
 * Recrutamento do RH (RH11; docs/porte-rh-parte-c.md RHC53–RHC70, XR212,
 * XR215–XR219, XR223, XR226, XR228): vagas, kanban, avaliação, banco de
 * talentos (com o CSV que neutraliza fórmulas), a candidatura pública, o
 * acompanhamento e a exclusão pelo token. Os textos do PHP ficam aqui.
 *
 * Nada daqui loga nome, e-mail, CPF, telefone ou o token da candidatura.
 */
import { randomBytes } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { formatarDataPhp, idInserido, linhas, paginar } from './comum';
import { celulaSegura } from './funcionarios';

/** Textos do PHP desta área que não estão no contrato (PublicRecruitmentController, TalentPool, Privacy). */
export const MENSAGENS_RECRUTAMENTO = {
  vagaExcluida: 'Vaga excluída.',
  iscaRecebida: 'Inscrição recebida.',
  comCalma: 'Por favor, preencha o formulário com calma e tente novamente.',
  limiteDeEnvios: 'Limite de envios excedido. Tente novamente mais tarde.',
  semAceite: 'É necessário aceitar a Política de Privacidade (LGPD) para se inscrever.',
  nomeEEmail: 'Nome e e-mail válidos são obrigatórios.',
  extensos: 'Dados enviados são muito extensos.',
  jaCandidatou: 'Você já se candidatou a esta vaga com este e-mail.',
  vagaEncerrada: 'Vaga não encontrada ou já encerrada.',
  erroNoCurriculo: 'Erro no envio do currículo: ',
  /** XR216: o token inteiro (o PHP mostrava 12 caracteres que não serviam: PDR214). */
  inscricaoRealizada: 'Inscrição realizada com sucesso! Seu código de acompanhamento: ',
  guardeOCodigo:
    'Guarde este código: ele é a única forma de acompanhar ou excluir a sua candidatura. Ele não será mostrado de novo.',
  candidaturaNaoEncontrada: 'Candidatura não encontrada. Verifique o código.',
  tokenInvalido: 'Token inválido.',
  candidaturaRemovida: 'Sua candidatura e dados pessoais foram removidos do nosso sistema.',
  candidaturaNaoLocalizada: 'Não foi possível localizar a candidatura.',
  foraDoBanco: 'Candidato não encontrado no banco de talentos.',
  removidoDoBanco: 'Candidato removido do banco de talentos.',
} as const;

/** Candidatos por coluna do kanban (XR223). */
export const TETO_POR_COLUNA = 500;

/** "em_andamento" → "Em andamento" (ucfirst(str_replace('_', ' ', ...)), RHC64/RHC69). */
export function rotuloDaSituacao(s: string): string {
  const t = s.replaceAll('_', ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function situacaoVaga(s: string): RH.SituacaoVaga {
  return s === 'fechada' ? 'fechada' : 'aberta';
}
function situacaoCandidato(s: string): RH.SituacaoCandidato {
  return (RH.SITUACOES_CANDIDATO as readonly string[]).includes(s) ? (s as RH.SituacaoCandidato) : 'inscrito';
}

export interface LinhaVaga {
  id: number;
  title: string;
  description: string | null;
  requirements: string | null;
  department_id: number | null;
  department_name: string | null;
  status: string;
  created_at: string;
}

export async function buscarVaga(db: Db, id: number): Promise<LinhaVaga | null> {
  if (!(id > 0)) return null;
  const [l] = linhas<LinhaVaga>(
    await db.execute(sql`
      SELECT rj.id, rj.title, rj.description, rj.requirements, rj.department_id, d.name AS department_name,
             rj.status, DATE_FORMAT(rj.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
        FROM rh_recruitment_jobs rj LEFT JOIN rh_departments d ON rj.department_id = d.id
       WHERE rj.id = ${id} LIMIT 1`),
  );
  return l
    ? { ...l, id: Number(l.id), department_id: l.department_id === null ? null : Number(l.department_id) }
    : null;
}

/** RHC53: a mais nova primeiro, com todos os candidatos da vaga. */
export async function listaDeVagas(db: Db, situacao: string): Promise<RH.VagaDaLista[]> {
  const ls = linhas<LinhaVaga & { candidate_count: number }>(
    await db.execute(sql`
      SELECT rj.id, rj.title, rj.description, rj.status, d.name AS department_name,
             DATE_FORMAT(rj.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
             (SELECT COUNT(*) FROM rh_candidates c WHERE c.job_id = rj.id) AS candidate_count
        FROM rh_recruitment_jobs rj LEFT JOIN rh_departments d ON rj.department_id = d.id
        ${situacao !== '' ? sql`WHERE rj.status = ${situacao}` : sql``}
       ORDER BY rj.created_at DESC, rj.id DESC`),
  );
  return ls.map((l) => ({
    id: Number(l.id),
    titulo: l.title,
    descricao: l.description,
    departamento: l.department_name,
    situacao: situacaoVaga(l.status),
    candidatos: Number(l.candidate_count),
    criadaEm: l.created_at,
  }));
}

/** Cria a vaga e as cinco etapas (RHC54) numa transação. */
export async function criarVaga(db: Db, f: RH.FormularioVaga, usuarioId: number): Promise<number> {
  let id = 0;
  await db.transaction(async (tx) => {
    id = idInserido(
      await tx.execute(sql`
        INSERT INTO rh_recruitment_jobs (title, description, requirements, department_id, status, created_by)
        VALUES (${f.titulo}, ${f.descricao}, ${f.requisitos}, ${f.departamentoId}, 'aberta', ${usuarioId})`),
    );
    let ordem = 0;
    for (const nome of RH.ETAPAS_PADRAO_VAGA) {
      ordem++;
      await tx.execute(
        sql`INSERT INTO rh_recruitment_steps (job_id, name, step_order) VALUES (${id}, ${nome}, ${ordem})`,
      );
    }
  });
  return id;
}

/** O kanban (RHC55): "Inscritos" e uma coluna por etapa; até 500 por coluna, os mais novos primeiro. */
export async function colunasDoProcesso(db: Db, vagaId: number): Promise<RH.ColunaDoProcesso[]> {
  const etapas = linhas<{ id: number; name: string }>(
    await db.execute(
      sql`SELECT id, name FROM rh_recruitment_steps WHERE job_id = ${vagaId} ORDER BY step_order, id`,
    ),
  );
  const candidatos = linhas<{
    id: number;
    full_name: string;
    email: string;
    resume_path: string | null;
    status: string;
    current_step_id: number | null;
  }>(
    await db.execute(sql`
      SELECT id, full_name, email, resume_path, status, current_step_id FROM (
        SELECT c.id, c.full_name, c.email, c.resume_path, c.status, c.current_step_id,
               ROW_NUMBER() OVER (PARTITION BY c.current_step_id ORDER BY c.created_at DESC, c.id DESC) AS rn
          FROM rh_candidates c WHERE c.job_id = ${vagaId}
      ) t WHERE rn <= ${TETO_POR_COLUNA} ORDER BY rn`),
  );
  const daEtapa = (etapa: number | null) =>
    candidatos
      .filter((c) => (c.current_step_id === null ? null : Number(c.current_step_id)) === etapa)
      .map((c) => ({
        id: Number(c.id),
        nome: c.full_name,
        email: c.email,
        curriculo: !!c.resume_path,
        situacao: situacaoCandidato(c.status),
      }));
  const idsDasEtapas = new Set(etapas.map((e) => Number(e.id)));
  return [
    { etapaId: null, nome: 'Inscritos', candidatos: daEtapa(null) },
    ...etapas.map((e) => ({ etapaId: Number(e.id), nome: e.name, candidatos: daEtapa(Number(e.id)) })),
  ].filter((c) => c.etapaId === null || idsDasEtapas.has(c.etapaId));
}

/** A etapa e o candidato são da vaga? (RHC57; XR215 também na avaliação). */
export async function etapaECandidatoDaVaga(
  db: Db,
  vagaId: number,
  candidatoId: number,
  etapaId: number,
): Promise<{ etapa: string } | null> {
  const [l] = linhas<{ step_job: number | null; cand_job: number | null; etapa: string | null }>(
    await db.execute(sql`
      SELECT (SELECT job_id FROM rh_recruitment_steps WHERE id = ${etapaId}) AS step_job,
             (SELECT job_id FROM rh_candidates WHERE id = ${candidatoId}) AS cand_job,
             (SELECT name FROM rh_recruitment_steps WHERE id = ${etapaId}) AS etapa`),
  );
  if (!l || Number(l.step_job ?? 0) !== vagaId || Number(l.cand_job ?? 0) !== vagaId) return null;
  return { etapa: l.etapa ?? '' };
}

// ---------------------------------------------------------------------------
// Banco de talentos (RHC66–RHC69; XR218, XR219)
// ---------------------------------------------------------------------------

export function filtroDoBanco(f: { busca: string; area: string }): SQL {
  const partes: SQL[] = [sql`c.in_talent_pool = 1`];
  if (f.busca !== '') {
    const termo = `%${RH.likeLiteral(f.busca)}%`;
    partes.push(sql`(c.full_name LIKE ${termo} OR c.email LIKE ${termo} OR c.area LIKE ${termo})`);
  }
  if (f.area !== '') partes.push(sql`c.area = ${f.area}`);
  return sql`WHERE ${sql.join(partes, sql` AND `)}`;
}

export interface CandidatoDoBanco {
  id: number;
  nome: string;
  email: string;
  telefone: string | null;
  area: string | null;
  vaga: string | null;
  curriculo: boolean;
}

export async function listaDoBanco(db: Db, f: RH.FiltroBancoDeTalentos) {
  const onde = filtroDoBanco(f);
  const [c] = linhas<{ n: number }>(await db.execute(sql`SELECT COUNT(*) AS n FROM rh_candidates c ${onde}`));
  const pag = paginar(Number(c?.n ?? 0), f.pagina);
  const ls = linhas<{
    id: number;
    full_name: string;
    email: string;
    phone: string | null;
    area: string | null;
    job_title: string | null;
    resume_path: string | null;
  }>(
    await db.execute(sql`
      SELECT c.id, c.full_name, c.email, c.phone, c.area, rj.title AS job_title, c.resume_path
        FROM rh_candidates c LEFT JOIN rh_recruitment_jobs rj ON c.job_id = rj.id
        ${onde}
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT ${pag.porPagina} OFFSET ${pag.deslocamento}`),
  );
  const areas = linhas<{ area: string }>(
    await db.execute(sql`
      SELECT DISTINCT area FROM rh_candidates
       WHERE in_talent_pool = 1 AND area IS NOT NULL AND area <> '' ORDER BY area`),
  ).map((a) => a.area);
  const itens: CandidatoDoBanco[] = ls.map((l) => ({
    id: Number(l.id),
    nome: l.full_name,
    email: l.email,
    telefone: l.phone,
    area: l.area,
    vaga: l.job_title,
    curriculo: !!l.resume_path,
  }));
  return { itens, areas, paginacao: pag };
}

export async function fichaDoBanco(db: Db, id: number) {
  const [l] = linhas<{
    id: number;
    full_name: string;
    email: string;
    phone: string | null;
    cpf: string | null;
    area: string | null;
    experience: string | null;
    job_title: string | null;
    status: string;
    created_at: string;
    notes: string | null;
    resume_path: string | null;
  }>(
    await db.execute(sql`
      SELECT c.id, c.full_name, c.email, c.phone, c.cpf, c.area, c.experience, rj.title AS job_title, c.status,
             DATE_FORMAT(c.created_at, '%Y-%m-%d %H:%i:%s') AS created_at, c.notes, c.resume_path
        FROM rh_candidates c LEFT JOIN rh_recruitment_jobs rj ON c.job_id = rj.id
       WHERE c.id = ${id} AND c.in_talent_pool = 1 LIMIT 1`),
  );
  if (!l) return null;
  return {
    id: Number(l.id),
    nome: l.full_name,
    email: l.email,
    telefone: l.phone,
    cpf: l.cpf,
    area: l.area,
    experiencia: l.experience,
    vaga: l.job_title,
    situacao: situacaoCandidato(l.status),
    inscritoEm: l.created_at,
    notas: l.notes,
    curriculo: !!l.resume_path,
  };
}

/**
 * Uma linha do CSV (RHC69) como o TalentPoolController::export: Área e Vaga
 * Original com o `??` do PHP — só o NULL vira '-' (a área vazia sai vazia, a
 * candidatura sem vaga sai '-'). XR218: os valores que vêm do banco passam por
 * celulaSegura; o marcador '-' que o próprio app (e o PHP) põe no lugar do
 * NULL não (revisão 2, fid2-04: antes saía `'-`, e a área vazia saía `'-`
 * onde o PHP deixa a célula vazia).
 */
export function linhaDoBanco(l: {
  full_name: string;
  email: string;
  phone: string | null;
  area: string | null;
  job_title: string | null;
  status: string;
  created_at: string | null;
}): string[] {
  const s = (v: string | null | undefined) => celulaSegura(v === null || v === undefined ? '' : v);
  return [
    s(l.full_name),
    s(l.email),
    s(l.phone),
    l.area === null ? '-' : s(l.area),
    l.job_title === null ? '-' : s(l.job_title),
    s(rotuloDaSituacao(l.status ?? '')),
    formatarDataPhp(l.created_at),
  ];
}
export const CABECALHO_CSV_BANCO = ['Nome', 'E-mail', 'Telefone', 'Área', 'Vaga Original', 'Status', 'Data'];

// ---------------------------------------------------------------------------
// Candidatura pública (RHC60–RHC65)
// ---------------------------------------------------------------------------

/** O token de acompanhamento: bin2hex(random_bytes(32)). */
export function gerarTokenCandidatura(): string {
  return randomBytes(32).toString('hex');
}

/** Vagas abertas (RHC60), a mais nova primeiro. */
export async function vagasAbertas(db: Db) {
  const ls = linhas<LinhaVaga>(
    await db.execute(sql`
      SELECT rj.id, rj.title, rj.description, rj.requirements, rj.department_id, d.name AS department_name,
             rj.status, DATE_FORMAT(rj.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
        FROM rh_recruitment_jobs rj LEFT JOIN rh_departments d ON rj.department_id = d.id
       WHERE rj.status = 'aberta' ORDER BY rj.created_at DESC, rj.id DESC`),
  );
  return ls.map(vagaPublica);
}

// parte (c): início — os números do painel e o grupo "Candidatos" da busca do RH, que a junção
// com a parte (d) acrescentou (docs/porte-rh-parte-d.md §12.2)
/** Vagas abertas (o cartão e o indicador do painel: COUNT das `aberta`, C/DashboardController.php:57-59). */
export async function contarVagasAbertas(db: Db): Promise<number> {
  const [l] = linhas<{ n: number }>(
    await db.execute(sql`SELECT COUNT(*) AS n FROM rh_recruitment_jobs WHERE status = 'aberta'`),
  );
  return Number(l?.n ?? 0);
}

/**
 * Candidate::countByStatus (o gráfico "Candidatos por Status"): todos os
 * candidatos por status, do maior para o menor; o rótulo é o do PHP
 * (`ucfirst(str_replace('_', ' ', status))`, buildCharts). Empate pelo
 * status (o PHP não desempata: a ordem dos empates é a que o banco der).
 */
export async function candidatosPorStatus(
  db: Db,
): Promise<{ status: string; rotulo: string; total: number }[]> {
  const ls = linhas<{ status: string; total: number }>(
    await db.execute(sql`
      SELECT status, COUNT(*) AS total FROM rh_candidates GROUP BY status ORDER BY total DESC, status ASC`),
  );
  return ls.map((l) => ({ status: l.status, rotulo: rotuloDaSituacao(l.status), total: Number(l.total) }));
}

/**
 * Os candidatos da busca global do RH (parte d, §12.2; C/SearchController.php:106-115):
 * pelo NOME (o e-mail não é critério nem sai no resultado, XR309 da parte d), os
 * mais recentes primeiro, até `teto`.
 */
export async function candidatosDaBusca(db: Db, like: string, teto: number) {
  const ls = linhas<{
    id: number;
    full_name: string;
    status: string;
    job_id: number | null;
    job_title: string | null;
    in_talent_pool: number;
  }>(
    await db.execute(sql`
      SELECT c.id, c.full_name, c.status, c.job_id, rj.title AS job_title, c.in_talent_pool
        FROM rh_candidates c LEFT JOIN rh_recruitment_jobs rj ON c.job_id = rj.id
       WHERE c.full_name LIKE ${like}
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT ${teto}`),
  );
  return ls.map((l) => ({
    id: Number(l.id),
    nome: l.full_name,
    status: l.status,
    vagaId: l.job_id === null ? null : Number(l.job_id),
    vaga: l.job_title,
    noBanco: Number(l.in_talent_pool) === 1,
  }));
}
// parte (c): fim

export function vagaPublica(l: LinhaVaga) {
  return {
    id: Number(l.id),
    titulo: l.title,
    departamento: l.department_name,
    descricao: l.description,
    requisitos: l.requirements,
  };
}

/** Envios do mesmo IP na última hora (RateLimit::recentPublicSubmissions). */
export async function enviosNaHora(db: Db, ip: string): Promise<number> {
  const [l] = linhas<{ n: number }>(
    await db.execute(sql`
      SELECT COUNT(*) AS n FROM rh_public_submissions
       WHERE ip_address = ${ip} AND submitted_at >= DATE_SUB(NOW(), INTERVAL 60 MINUTE)`),
  );
  return Number(l?.n ?? 0);
}

/**
 * A fila da candidatura pública (revisão 1, carga1-01): a recontagem do teto
 * por IP, a conferência da duplicidade e a gravação rodam uma de cada vez. Sem
 * a fila, doze envios simultâneos do mesmo IP (ou do mesmo e-mail na mesma
 * vaga) passavam pelas duas conferências antes de qualquer um gravar — o
 * mesmo defeito do PHP (PDR229). O app roda num processo só (o
 * unificar-webapp.service sobe um node), então a fila em memória basta; o
 * trecho dentro dela é curto (duas contagens e dois INSERTs), sem arquivo.
 */
let filaDaCandidatura: Promise<void> = Promise.resolve();
export function naFilaDaCandidatura<T>(fazer: () => Promise<T>): Promise<T> {
  const vez = filaDaCandidatura.then(fazer);
  filaDaCandidatura = vez.then(
    () => undefined,
    () => undefined,
  );
  return vez;
}

export async function jaCandidatou(db: Db, vagaId: number, email: string): Promise<boolean> {
  const [l] = linhas<{ ok: number }>(
    await db.execute(
      sql`SELECT 1 AS ok FROM rh_candidates WHERE job_id = ${vagaId} AND email = ${email} LIMIT 1`,
    ),
  );
  return Boolean(l);
}

/** O acompanhamento pelo token inteiro (RHC64, XR216, XR228). */
export async function acompanharCandidatura(
  db: Db,
  token: string,
): Promise<RH.CandidaturaAcompanhada | null> {
  if (!RH.TOKEN_CANDIDATURA.test(token)) return null;
  const [c] = linhas<{
    id: number;
    full_name: string;
    job_title: string | null;
    status: string;
    step: string | null;
  }>(
    await db.execute(sql`
      SELECT c.id, c.full_name, rj.title AS job_title, c.status, rs.name AS step
        FROM rh_candidates c
        LEFT JOIN rh_recruitment_jobs rj ON c.job_id = rj.id
        LEFT JOIN rh_recruitment_steps rs ON c.current_step_id = rs.id
       WHERE c.access_token = ${token} LIMIT 1`),
  );
  if (!c) return null;
  const progresso = linhas<{ etapa: string; status: string; quando: string | null }>(
    await db.execute(sql`
      SELECT rs.name AS etapa, cp.status, DATE_FORMAT(cp.created_at, '%Y-%m-%d %H:%i:%s') AS quando
        FROM rh_candidate_progress cp JOIN rh_recruitment_steps rs ON cp.step_id = rs.id
       WHERE cp.candidate_id = ${c.id} ORDER BY cp.created_at ASC, cp.id ASC`),
  );
  return {
    nome: c.full_name,
    vaga: c.job_title,
    situacao: situacaoCandidato(c.status),
    etapaAtual: c.step,
    progresso: progresso.map((p) => ({
      etapa: p.etapa,
      situacao: (RH.SITUACOES_PROGRESSO_CANDIDATO as readonly string[]).includes(p.status)
        ? (p.status as RH.SituacaoProgressoCandidato)
        : 'pendente',
      quando: p.quando,
    })),
  };
}
