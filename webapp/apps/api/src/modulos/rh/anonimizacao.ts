/**
 * Anonimização do funcionário desligado — o Lgpd::anonymizeEmployee do PHP
 * (modules/rh/app/helpers/Lgpd.php; docs/porte-rh.md RHA97, RHA98) com a
 * U2 (o conselho e o número saem do vencimento e da agenda) e estendida
 * (XR9, DR10, decisão do dono):
 *
 *  - o CPF vira `ANON<id>` — cabe nos 14 da coluna, não é CPF válido e não
 *    colide na chave única (o PHP gravava 00000000 + id % 1000: os ids 5 e
 *    1005 colidiam e a segunda anonimização falhava, PDR7);
 *  - além do que o PHP limpa, limpa o nascimento, os dependentes, a agenda
 *    (nome e CID), as solicitações, o salário, as advertências, as
 *    assinaturas, os elogios, os motivos dos pontos, as notas e o
 *    certificado dos treinamentos e o anexo e a descrição dos vencimentos
 *    (PDR11);
 *  - a conta vinculada perde também o telefone do perfil, o avatar, o cargo
 *    e o setor, o 2FA, o hash da senha e o vínculo pelo Moodle (XR30, seg1-03
 *    da revisão 1; o PHP só trocava nome, login e e-mail, PDR20): sem senha e
 *    desativada, ela não volta a valer nem se o funcionário for editado;
 *  - o nome (e o CPF) sai dos títulos livres da agenda, dos vencimentos e dos
 *    registros de treinamento em qualquer caixa, com ou sem acento, inteiro
 *    ou por partes, e também os nomes antigos que o histórico registrou
 *    (seg2-02 da revisão 2; o PHP só tirava o número do conselho, PDR23);
 *  - tudo numa transação, com a linha do funcionário travada (`FOR UPDATE`) e
 *    a situação reconferida dentro dela (seg2-01: a edição ou o acesso que
 *    corriam junto esperam e não devolvem o nome nem o CPF); os arquivos só
 *    são apagados depois do commit.
 *
 * Os dados de estatística ficam (datas de trabalho, tipos, dias de atestado,
 * pontos, sexo). As partes (b) e (c) registram aqui os limpadores das suas
 * tabelas (férias, escalas, onboarding, pesquisas, resgates, candidaturas:
 * §12 de docs/porte-rh.md); o teste de atacante completo é condição da virada.
 */
import { realpath, unlink } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import type { Config } from '../../config';
import { atualizarConta, invalidarPedidosDeRedefinicao, type GravadorDeContas } from '../../nucleo/contas';
import type { AuditoriaPendente } from './acessos';
import { DOMINIO_SEM_EMAIL } from './acessos';
import { RH } from '@unificar/shared';
import { apagarArquivoRh } from './arquivos';
import { linhas } from './comum';
import { travarFuncionario } from './funcionarios';
// parte (c): início
import { LIMPADORES_PARTE_C } from './anonimizacaoParteC';
// parte (c): fim
// parte (d): início
import { LIMPADORES_PARTE_D } from './anonimizacaoParteD';
// parte (d): fim

/** Colunas de rh_employees que a anonimização apaga ou substitui (Lgpd::CAMPOS_ANONIMIZADOS + o nascimento, XR9). */
export const CAMPOS_ANONIMIZADOS = [
  'full_name',
  'cpf',
  'email',
  'phone',
  'address_street',
  'address_number',
  'address_complement',
  'address_neighborhood',
  'address_city',
  'address_state',
  'address_zip',
  'regional_council',
  'council_number',
  'notes',
  'photo',
  'birth_date',
] as const;

/** Título do vencimento do conselho depois da anonimização (Lgpd::TITULO_CONSELHO_ANONIMIZADO). */
export const TITULO_CONSELHO_ANONIMIZADO = 'Conselho Regional';
/** O nascimento depois da anonimização (a coluna é NOT NULL): o piso das datas do RH. */
export const NASCIMENTO_ANONIMIZADO = '1900-01-01';
/** O texto que substitui o texto livre que precisa ficar (colunas NOT NULL). */
export const TEXTO_ANONIMIZADO = '[anonimizado]';

/** O marcador de CPF da anonimização (XR9). */
export const cpfAnonimizado = (id: number): string => `ANON${id}`;
export const nomeAnonimizado = (id: number): string => `Funcionário Anonimizado #${id}`;

/** O que os limpadores sabem da pessoa (antes de a linha ser anonimizada). */
export interface PessoaAnonimizada {
  id: number;
  nome: string;
  /** As partes de todos os nomes que a pessoa teve (o atual e os do histórico), normalizadas. */
  partes: ReadonlySet<string>;
  /** O CPF só com os dígitos ('' se não houver). */
  cpf: string;
  // parte (c): início — o e-mail, para achar as candidaturas da pessoa (DR205)
  email?: string;
  /**
   * Revisão 2 (seg2-04): os nomes completos que a pessoa teve (o atual e os
   * do histórico) e o mês do nascimento, para achar os avisos de
   * aniversário com o nome; e se a fila de e-mail se apaga pela visão
   * (produção) ou pela tabela (testes), como na limpeza do núcleo.
   */
  nomes?: readonly string[];
  mesNascimento?: number | null;
  filaPelaVisao?: boolean;
  // parte (c): fim
}

/** Um limpador: recebe a transação e a pessoa, devolve os tokens de arquivo a apagar depois do commit. */
export type Limpador = (t: Db, pessoa: PessoaAnonimizada) => Promise<string[]>;

// ---------------------------------------------------------------------------
// O nome e o CPF fora do texto livre (seg2-02 da revisão 2)
// ---------------------------------------------------------------------------

/** Conectores que ficam entre as partes de um nome ("Maria da Silva") e sozinhos não identificam ninguém. */
const CONECTORES = new Set(['da', 'de', 'do', 'das', 'dos', 'du', 'di', 'e', 'd']);

/**
 * Sem acento e em minúsculas: a collation do banco (utf8mb4_unicode_ci) compara assim.
 * É comparação (a collation), não o par de um strtolower do PHP: o
 * toLowerCase() fica, e o minusculasPhp do núcleo não entra aqui.
 */
function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
}

/** As partes de um nome que identificam a pessoa: palavras de 2 caracteres ou mais, fora os conectores. */
export function partesDoNome(...nomes: readonly string[]): Set<string> {
  const partes = new Set<string>();
  for (const nome of nomes) {
    for (const m of nome.matchAll(/[\p{L}\p{N}]+/gu)) {
      const n = normalizar(m[0]);
      if ([...n].length >= 2 && !CONECTORES.has(n)) partes.add(n);
    }
  }
  return partes;
}

/**
 * O texto sem o nome da pessoa: cada trecho com partes do nome — em qualquer
 * caixa, com ou sem acento, o nome inteiro ou só um pedaço ("SOUZA",
 * "Maria") — vira "[anonimizado]"; partes vizinhas separadas só por espaço,
 * ponto, apóstrofo, hífen ou conector viram um marcador só ("Entrevista com
 * Maria da Silva" → "Entrevista com [anonimizado]"). O REPLACE do SQL
 * diferenciava maiúsculas e só trocava o nome inteiro.
 */
export function semNome(texto: string, partes: ReadonlySet<string>): string {
  if (partes.size === 0 || texto === '') return texto;
  const tokens = [...texto.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({
    ini: m.index,
    fim: m.index + m[0].length,
    n: normalizar(m[0]),
  }));
  let saida = '';
  let pos = 0;
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (!partes.has(t.n)) {
      i++;
      continue;
    }
    let ultimo = i;
    for (let k = i + 1; k < tokens.length; k++) {
      if (!/^[\s.'’-]*$/u.test(texto.slice(tokens[k - 1]!.fim, tokens[k]!.ini))) break;
      if (partes.has(tokens[k]!.n)) ultimo = k;
      else if (!CONECTORES.has(tokens[k]!.n)) break;
    }
    saida += texto.slice(pos, t.ini) + TEXTO_ANONIMIZADO;
    pos = tokens[ultimo]!.fim;
    i = ultimo + 1;
  }
  return saida + texto.slice(pos);
}

/** O texto sem o CPF da pessoa (com ou sem pontuação). */
export function semCpf(texto: string, cpf: string): string {
  if (!/^\d{11}$/.test(cpf)) return texto;
  const d = cpf.split('');
  const padrao = new RegExp(
    `(?<!\\d)${d.slice(0, 3).join('')}[.\\s]?${d.slice(3, 6).join('')}[.\\s]?${d.slice(6, 9).join('')}[-.\\s]?${d.slice(9).join('')}(?!\\d)`,
    'g',
  );
  return texto.replace(padrao, TEXTO_ANONIMIZADO);
}

/** Os títulos de uma tabela da pessoa sem o nome e sem o CPF (só as linhas que mudam são gravadas). */
async function limparTitulos(
  t: Db,
  tabela: 'rh_expirations' | 'rh_schedules' | 'rh_training_records',
  p: PessoaAnonimizada,
): Promise<void> {
  const l = linhas<{ id: number; title: string | null }>(
    await t.execute(sql`SELECT id, title FROM ${sql.identifier(tabela)} WHERE employee_id = ${p.id}`),
  );
  for (const r of l) {
    const antes = r.title ?? '';
    const depois = semCpf(semNome(antes, p.partes), p.cpf);
    if (depois !== antes) {
      await t.execute(sql`UPDATE ${sql.identifier(tabela)} SET title = ${depois} WHERE id = ${r.id}`);
    }
  }
}

/** Os nomes antigos que o histórico registrou ("Nome: antigo → novo", detectChanges). */
async function nomesDoHistorico(t: Db, funcionarioId: number): Promise<string[]> {
  const l = linhas<{ description: string | null }>(
    await t.execute(sql`
      SELECT description FROM rh_employee_records
       WHERE employee_id = ${funcionarioId} AND record_type = 'alteracao' AND description LIKE '%Nome: %'`),
  );
  const nomes: string[] = [];
  for (const r of l) {
    for (const trecho of (r.description ?? '').split('; ')) {
      if (!trecho.startsWith('Nome: ')) continue;
      nomes.push(...trecho.slice('Nome: '.length).split(' → '));
    }
  }
  return nomes;
}

/** Tokens de uma coluna de arquivo do funcionário. */
async function tokens(t: Db, consulta: ReturnType<typeof sql>): Promise<string[]> {
  return linhas<{ token: string | null }>(await t.execute(consulta))
    .map((l) => l.token)
    .filter((x): x is string => typeof x === 'string' && x !== '');
}

/** A tabela existe? (as das partes b e c podem faltar num banco montado só com as da parte a) */
async function existeTabela(t: Db, tabela: string): Promise<boolean> {
  const [l] = linhas<{ n: number }>(
    await t.execute(
      sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ${tabela}`,
    ),
  );
  return Number(l?.n ?? 0) > 0;
}

/**
 * Lgpd::limparConselho: o título do vencimento do conselho vira o genérico,
 * o número sai de qualquer vencimento e compromisso da pessoa, e a agenda que
 * espelha o vencimento repete o título novo.
 */
export async function limparConselho(t: Db, funcionarioId: number, numero: string): Promise<number> {
  let n = 0;
  const r1 = await t.execute(sql`
    UPDATE rh_expirations SET title = ${TITULO_CONSELHO_ANONIMIZADO}
     WHERE employee_id = ${funcionarioId} AND type = 'conselho_regional' AND title <> ${TITULO_CONSELHO_ANONIMIZADO}`);
  n += (r1 as unknown as [{ affectedRows: number }])[0].affectedRows;
  const num = numero.trim();
  if ([...num].length >= 3) {
    for (const tabela of ['rh_expirations', 'rh_schedules']) {
      const r = await t.execute(sql`
        UPDATE ${sql.identifier(tabela)}
           SET title = TRIM(REPLACE(title, ${num}, '')), description = REPLACE(description, ${num}, '[anonimizado]')
         WHERE employee_id = ${funcionarioId} AND (INSTR(title, ${num}) > 0 OR INSTR(COALESCE(description, ''), ${num}) > 0)`);
      n += (r as unknown as [{ affectedRows: number }])[0].affectedRows;
    }
  }
  const r2 = await t.execute(sql`
    UPDATE rh_schedules s JOIN rh_expirations e ON e.id = s.expiration_id
       SET s.title = CONCAT('Vencimento: ', e.title)
     WHERE e.employee_id = ${funcionarioId} AND e.type = 'conselho_regional' AND s.title <> CONCAT('Vencimento: ', e.title)`);
  return n + (r2 as unknown as [{ affectedRows: number }])[0].affectedRows;
}

/**
 * Os limpadores da parte (a) e o das vacinas, que o PHP já limpava (a tela
 * é da parte b). Em ordem; cada um devolve os arquivos a apagar.
 */
export const LIMPADORES: Limpador[] = [
  // Documentos e EPIs: linhas e arquivos (Lgpd.php).
  async (t, f) => {
    const arqs = await tokens(
      t,
      sql`SELECT file_path AS token FROM rh_employee_documents WHERE employee_id = ${f.id}`,
    );
    await t.execute(sql`DELETE FROM rh_employee_documents WHERE employee_id = ${f.id}`);
    return arqs;
  },
  // Atestados: ficam a emissão e os dias; CID, médico, CRM, notas e arquivo saem (Lgpd.php).
  async (t, f) => {
    const arqs = await tokens(
      t,
      sql`SELECT file_path AS token FROM rh_medical_certificates WHERE employee_id = ${f.id}`,
    );
    await t.execute(sql`
      UPDATE rh_medical_certificates SET cid = NULL, doctor_name = NULL, doctor_crm = NULL, notes = NULL, file_path = NULL
       WHERE employee_id = ${f.id}`);
    return arqs;
  },
  // Vacinas e pedidos de vacina (Lgpd.php; tabelas da parte b).
  async (t, f) => {
    if (!(await existeTabela(t, 'rh_employee_vaccines'))) return [];
    const arqs = await tokens(
      t,
      sql`SELECT file_path AS token FROM rh_employee_vaccines WHERE employee_id = ${f.id}`,
    );
    await t.execute(sql`
      UPDATE rh_employee_vaccines SET file_path = NULL, file_original_name = NULL, batch = NULL, manufacturer = NULL,
             notes = NULL, reason = NULL WHERE employee_id = ${f.id}`);
    if (await existeTabela(t, 'rh_vaccine_requests')) {
      await t.execute(sql`
        UPDATE rh_vaccine_requests SET message = NULL, employee_note = NULL,
               status = CASE WHEN status IN ('aberta','enviada') THEN 'cancelada' ELSE status END,
               closed_at = COALESCE(closed_at, NOW()) WHERE employee_id = ${f.id}`);
    }
    return arqs;
  },
  // Histórico: ficam datas e tipos (Lgpd.php).
  async (t, f) => {
    await t.execute(sql`
      UPDATE rh_employee_records SET description = CONCAT('[anonimizado] ', record_type), old_value = NULL, new_value = NULL
       WHERE employee_id = ${f.id}`);
    return [];
  },
  // ── Daqui para baixo: o que o PHP deixava (XR9, DR10, PDR11, PDR23) ────
  // Vencimentos: descrição e anexo; o nome e o CPF saem do título (seg2-02).
  async (t, f) => {
    const arqs = await tokens(
      t,
      sql`SELECT file_path AS token FROM rh_expirations WHERE employee_id = ${f.id}`,
    );
    await t.execute(
      sql`UPDATE rh_expirations SET description = NULL, file_path = NULL WHERE employee_id = ${f.id}`,
    );
    await limparTitulos(t, 'rh_expirations', f);
    return arqs;
  },
  // Agenda: a descrição (o CID que o PHP copiava) sai; o nome e o CPF somem do
  // título em qualquer caixa e por partes (seg2-02: o REPLACE só trocava o
  // nome inteiro na mesma caixa).
  async (t, f) => {
    await t.execute(sql`UPDATE rh_schedules SET description = NULL WHERE employee_id = ${f.id}`);
    await limparTitulos(t, 'rh_schedules', f);
    return [];
  },
  // ── Parte (b) (docs/porte-rh.md §26, RHB66) ───────────────────────────
  // Férias: ficam períodos, dias, abono, parcela e situação (estatística); a
  // observação sai e o bloco na agenda perde o nome, mantendo o fim exato
  // " [vac:N]" do título. O bloco é o ligado pela coluna vacation_id
  // (migração do D 002, DR109; etapa 11, V4) ou, nos antigos sem a ligação,
  // o do fim exato do título. Roda depois do limparTitulos da agenda e
  // reescreve o título inteiro do bloco.
  async (t, f) => {
    if (!(await existeTabela(t, 'rh_vacations'))) return [];
    await t.execute(sql`UPDATE rh_vacations SET notes = NULL WHERE employee_id = ${f.id}`);
    const ferias = linhas<{ id: number }>(
      await t.execute(sql`SELECT id FROM rh_vacations WHERE employee_id = ${f.id}`),
    );
    for (const v of ferias) {
      const id = Number(v.id);
      await t.execute(sql`
        UPDATE rh_schedules SET title = ${RH.tituloDoBlocoDeFerias(TEXTO_ANONIMIZADO, id)}
         WHERE employee_id = ${f.id}
           AND (vacation_id = ${id} OR (vacation_id IS NULL AND title LIKE ${RH.likeDoBlocoDeFerias(id)}))`);
    }
    return [];
  },
  // Escalas: ficam data, horário, tipo e situação; a observação sai.
  async (t, f) => {
    if (!(await existeTabela(t, 'rh_shifts'))) return [];
    await t.execute(sql`UPDATE rh_shifts SET notes = NULL WHERE employee_id = ${f.id}`);
    return [];
  },
  // Dependentes: dados de outras pessoas, apagados.
  async (t, f) => {
    await t.execute(sql`DELETE FROM rh_employee_dependents WHERE employee_id = ${f.id}`);
    return [];
  },
  // Salário: apagado.
  async (t, f) => {
    await t.execute(sql`DELETE FROM rh_salary_history WHERE employee_id = ${f.id}`);
    return [];
  },
  // Advertências e assinaturas: apagadas (o anexo também).
  async (t, f) => {
    const arqs = await tokens(t, sql`SELECT file_path AS token FROM rh_warnings WHERE employee_id = ${f.id}`);
    await t.execute(sql`DELETE FROM rh_warnings WHERE employee_id = ${f.id}`);
    await t.execute(sql`DELETE FROM rh_digital_signatures WHERE employee_id = ${f.id}`);
    return arqs;
  },
  // Elogios e motivos dos pontos: o texto livre sai, a contagem e os pontos ficam.
  async (t, f) => {
    await t.execute(sql`
      UPDATE rh_employee_compliments SET message = ${TEXTO_ANONIMIZADO}, compliment_from = NULL WHERE employee_id = ${f.id}`);
    await t.execute(sql`
      UPDATE rh_employee_scores SET reason = ${TEXTO_ANONIMIZADO}, category = NULL WHERE employee_id = ${f.id}`);
    return [];
  },
  // Treinamentos: notas e certificado; o nome e o CPF saem do título (seg2-02).
  async (t, f) => {
    const arqs = await tokens(
      t,
      sql`SELECT certificate_path AS token FROM rh_training_records WHERE employee_id = ${f.id}`,
    );
    await t.execute(
      sql`UPDATE rh_training_records SET notes = NULL, certificate_path = NULL WHERE employee_id = ${f.id}`,
    );
    await limparTitulos(t, 'rh_training_records', f);
    return arqs;
  },
  // Solicitações do portal (tabela da parte c): assunto, texto e resposta.
  async (t, f) => {
    if (!(await existeTabela(t, 'rh_requests'))) return [];
    await t.execute(sql`
      UPDATE rh_requests SET subject = ${TEXTO_ANONIMIZADO}, body = NULL, response = NULL WHERE employee_id = ${f.id}`);
    return [];
  },
];

/**
 * O avatar da conta anonimizada, se nenhuma outra conta usa o mesmo arquivo
 * (um avatar padrão compartilhado nunca sai) e se ele mora em
 * UPLOADS_DIR/avatars (o token 'uploads/avatars/<nome>' do PHP). Sem escrita
 * nessa pasta (o Node antes da etapa 11), fica para a varredura de órfãos —
 * a coluna já foi zerada e o arquivo não leva mais à pessoa.
 */
export async function apagarAvatarSemUso(
  db: Db,
  config: Pick<Config, 'UPLOADS_DIR'>,
  token: string | null,
): Promise<boolean> {
  const m = /^\/?uploads\/avatars\/([A-Za-z0-9][A-Za-z0-9._-]{0,200})$/.exec(token ?? '');
  if (!m || m[1]!.includes('..') || !config.UPLOADS_DIR) return false;
  const [uso] = linhas<{ n: number }>(
    await db.execute(
      sql`SELECT COUNT(*) AS n FROM users WHERE avatar IN (${`uploads/avatars/${m[1]}`}, ${`/uploads/avatars/${m[1]}`})`,
    ),
  );
  if (Number(uso?.n ?? 0) > 0) return false;
  try {
    const pasta = await realpath(join(config.UPLOADS_DIR, 'avatars'));
    const real = await realpath(join(pasta, m[1]!));
    if (!real.startsWith(pasta + sep)) return false;
    await unlink(real);
    return true;
  } catch {
    return false;
  }
}

export interface ResultadoAnonimizacao {
  ok: boolean;
  /** Por que não anonimizou (conferido com a linha travada, dentro da transação). */
  motivo?: 'inexistente' | 'nao_desligado' | 'ja_anonimizado';
  /** A conta vinculada anonimizada (não administradora), para a auditoria employee_access.anonymize. */
  contaAnonimizada: number | null;
  auditorias: AuditoriaPendente[];
}

/**
 * Anonimiza o funcionário. A linha é travada (`FOR UPDATE`) e a situação
 * reconferida dentro da transação — desligado e ainda não anonimizado
 * (seg2-01 da revisão 2: o chamador confere antes, mas uma edição podia
 * terminar no meio). Os arquivos só saem depois do commit.
 */
export async function anonimizarFuncionario(
  db: Db,
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'> & Partial<Pick<Config, 'DB_CONFIGURACOES_PELA_VISAO'>>,
  gravador: GravadorDeContas,
  funcionarioId: number,
): Promise<ResultadoAnonimizacao> {
  const resultado = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const emp = await travarFuncionario(t, funcionarioId);
    if (!emp) return { motivo: 'inexistente' as const };
    if (emp.status !== 'desligado') return { motivo: 'nao_desligado' as const };
    if (emp.anonymized_at) return { motivo: 'ja_anonimizado' as const };
    const pessoa: PessoaAnonimizada = {
      id: funcionarioId,
      nome: emp.full_name,
      partes: partesDoNome(emp.full_name, ...(await nomesDoHistorico(t, funcionarioId))),
      cpf: RH.cpfDigitos(emp.cpf ?? ''),
      // parte (c): início
      email: (emp.email ?? '').trim().toLowerCase(),
      nomes: [emp.full_name, ...(await nomesDoHistorico(t, funcionarioId))],
      mesNascimento: /^\d{4}-(\d{2})-\d{2}/.test(emp.birth_date ?? '')
        ? Number(/^\d{4}-(\d{2})/.exec(emp.birth_date ?? '')![1])
        : null,
      filaPelaVisao: config.DB_CONFIGURACOES_PELA_VISAO === true,
      // parte (c): fim
    };
    const nome = nomeAnonimizado(funcionarioId);
    await t.execute(sql`
      UPDATE rh_employees SET
        full_name = ${nome}, cpf = ${cpfAnonimizado(funcionarioId)}, birth_date = ${NASCIMENTO_ANONIMIZADO},
        email = NULL, phone = NULL,
        address_street = NULL, address_number = NULL, address_complement = NULL,
        address_neighborhood = NULL, address_city = NULL, address_state = NULL, address_zip = NULL,
        regional_council = NULL, council_number = NULL, notes = NULL, photo = NULL,
        anonymized_at = NOW()
      WHERE id = ${funcionarioId}`);
    await limparConselho(t, funcionarioId, emp.council_number ?? '');
    const arquivos: string[] = emp.photo ? [emp.photo] : [];
    // parte (d): início — os resgates de brinde e os avisos (RHD47, DR316, DR322). Antes dos da
    // parte (a): os avisos das solicitações são achados pelo assunto, que o limpador de
    // rh_requests troca por "[anonimizado]", e os nomes antigos, pelo histórico (seg1-03).
    for (const limpar of LIMPADORES_PARTE_D) arquivos.push(...(await limpar(t, pessoa)));
    // parte (d): fim
    for (const limpar of LIMPADORES) arquivos.push(...(await limpar(t, pessoa)));
    // parte (c): início — os limpadores das tabelas da parte (c) (RHC83, DR205)
    for (const limpar of LIMPADORES_PARTE_C) arquivos.push(...(await limpar(t, pessoa)));
    // parte (c): fim

    // A conta vinculada (não administradora): desativada e anonimizada, sem
    // nada que identifique a pessoa nem credencial que volte a valer (XR30).
    const [u] = linhas<{ id: number; is_admin: number; avatar: string | null }>(
      await t.execute(sql`
        SELECT u.id, u.is_admin, u.avatar FROM rh_user_profile p JOIN users u ON u.id = p.user_id
         WHERE p.employee_id = ${funcionarioId} LIMIT 1`),
    );
    let conta: number | null = null;
    let avatar: string | null = null;
    if (u && Number(u.is_admin) === 0 && gravador.alcanca({ isAdmin: false })) {
      const login = `anon_${funcionarioId}_${Number(u.id)}`;
      await atualizarConta(t, gravador, Number(u.id), {
        campos: {
          active: 0,
          name: nome,
          username: login,
          email: `${login}${DOMINIO_SEM_EMAIL}`,
          force_password_change: 1,
          phone: null,
          avatar: null,
          job_title: null,
          sector: null,
          two_factor_secret: null,
          two_factor_enabled: 0,
          password_hash: null,
          moodle_user_id: null,
          auth_source: 'local',
        },
        // A época nova derruba qualquer sessão que tenha sobrado.
        marcarEpoca: true,
      });
      await invalidarPedidosDeRedefinicao(t, Number(u.id));
      conta = Number(u.id);
      avatar = u.avatar;
    }
    return { arquivos, conta, avatar };
  });
  if ('motivo' in resultado) {
    return { ok: false, motivo: resultado.motivo, contaAnonimizada: null, auditorias: [] };
  }

  for (const token of resultado.arquivos) await apagarArquivoRh(config, token);
  if (resultado.avatar) await apagarAvatarSemUso(db, config, resultado.avatar);

  const auditorias: AuditoriaPendente[] = [];
  if (resultado.conta !== null) {
    auditorias.push({
      acao: 'employee_access.anonymize',
      entidade: 'users',
      id: resultado.conta,
      detalhes: { employee_id: funcionarioId },
    });
  }
  auditorias.push({
    acao: 'lgpd_anonymize',
    entidade: 'employees',
    id: funcionarioId,
    detalhes: { campos: [...CAMPOS_ANONIMIZADOS] },
  });
  return { ok: true, contaAnonimizada: resultado.conta, auditorias };
}
