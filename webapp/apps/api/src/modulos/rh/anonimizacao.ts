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
 *  - tudo numa transação; os arquivos só são apagados depois do commit.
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
import { apagarArquivoRh } from './arquivos';
import { linhas } from './comum';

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

/** Um limpador: recebe a transação e o funcionário, devolve os tokens de arquivo a apagar depois do commit. */
export type Limpador = (t: Db, funcionario: { id: number; nome: string }) => Promise<string[]>;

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
  // ── Daqui para baixo: o que o PHP deixava (XR9, DR10, PDR11) ──────────
  // Vencimentos: descrição e anexo.
  async (t, f) => {
    const arqs = await tokens(
      t,
      sql`SELECT file_path AS token FROM rh_expirations WHERE employee_id = ${f.id}`,
    );
    await t.execute(
      sql`UPDATE rh_expirations SET description = NULL, file_path = NULL WHERE employee_id = ${f.id}`,
    );
    return arqs;
  },
  // Agenda: a descrição (o CID que o PHP copiava) sai e o nome some do título.
  async (t, f) => {
    await t.execute(sql`
      UPDATE rh_schedules SET description = NULL,
             title = CASE WHEN ${f.nome} <> '' AND INSTR(title, ${f.nome}) > 0
                          THEN REPLACE(title, ${f.nome}, ${TEXTO_ANONIMIZADO}) ELSE title END
       WHERE employee_id = ${f.id}`);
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
  // Treinamentos: notas e certificado.
  async (t, f) => {
    const arqs = await tokens(
      t,
      sql`SELECT certificate_path AS token FROM rh_training_records WHERE employee_id = ${f.id}`,
    );
    await t.execute(
      sql`UPDATE rh_training_records SET notes = NULL, certificate_path = NULL WHERE employee_id = ${f.id}`,
    );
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
  /** A conta vinculada anonimizada (não administradora), para a auditoria employee_access.anonymize. */
  contaAnonimizada: number | null;
  auditorias: AuditoriaPendente[];
}

/**
 * Anonimiza o funcionário (o chamador já conferiu desligado e não
 * anonimizado). Tudo numa transação; os arquivos só saem depois do commit.
 */
export async function anonimizarFuncionario(
  db: Db,
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>,
  gravador: GravadorDeContas,
  funcionarioId: number,
): Promise<ResultadoAnonimizacao> {
  const [emp] = linhas<{
    id: number;
    full_name: string;
    council_number: string | null;
    photo: string | null;
  }>(
    await db.execute(
      sql`SELECT id, full_name, council_number, photo FROM rh_employees WHERE id = ${funcionarioId} LIMIT 1`,
    ),
  );
  if (!emp) return { ok: false, contaAnonimizada: null, auditorias: [] };

  const resultado = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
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
    for (const limpar of LIMPADORES)
      arquivos.push(...(await limpar(t, { id: funcionarioId, nome: emp.full_name })));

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
