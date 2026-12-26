/**
 * Conferência final da parte (b) do RH (docs/porte-rh.md §35): as lacunas
 * achadas no fechamento, cada uma com o teste que falha sem a correção.
 *
 *  - DR109: a migração do D que liga o bloco de férias da agenda às férias
 *    (`webapp/packages/db/migracoes-do-d/002_rh_agenda_ligada_as_ferias.sql`)
 *    estava prometida na DR109 e não tinha sido escrita. Aqui ela roda numa
 *    cópia do banco: liga só pelo fim exato " [vac:N]" (o bloco das férias 7
 *    não pega o das férias 71), deixa o órfão sem ligação, é idempotente, a
 *    chave apaga o bloco junto com as férias, e o app de hoje (que ainda lê o
 *    título) e o INSERT do PHP continuam funcionando com a coluna nova;
 *  - XR134 (PDR132): validar um comprovante que foi apagado (recusado ou
 *    excluído) entre a leitura e o UPDATE devolvia 200 "Comprovante
 *    validado." e auditava `verify` sobre a linha que não existe mais.
 *
 * Dados fictícios: prefixo rh6bF_, CPF no padrão 000.000.0XX-XX, e-mails @example.com.
 */
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type { PoolConnection } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { dividirSql } from '../../src/admin/migracoes';
import { apagarBlocoDeFerias } from '../../src/modulos/rh/ferias';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { apagarBanco, bancoDaCopia, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { cpfFicticioRh } from '../apoio/rh-banco';

const P = 'rh6bF_';
const SENHA = 'Senha@Forte1';
const RHAPI = `${API}/rh`;
const B = RH.MENSAGENS_RH_B;
const MIGRACAO_VACATION_ID = new URL(
  '../../../../packages/db/migracoes-do-d/002_rh_agenda_ligada_as_ferias.sql',
  import.meta.url,
);

type Linha = Record<string, unknown>;
const linhas = (r: unknown) => (r as [Linha[]])[0];

// ---------------------------------------------------------------------------
// DR109: a migração do D da ligação férias ↔ agenda, numa cópia do banco
// ---------------------------------------------------------------------------

describe('migração do D 002: rh_schedules.vacation_id (DR109)', () => {
  const COPIA = nomeDaCopia('d002');

  beforeAll(() => {
    copiarBanco(COPIA);
  }, 120_000);

  afterAll(() => {
    apagarBanco(COPIA);
  });

  it('liga pelo fim exato " [vac:N]", é idempotente, apaga em cascata e o app e o PHP continuam gravando', async () => {
    const banco = bancoDaCopia(COPIA);
    const db = banco.db;
    const q = async (c: ReturnType<typeof sql>) => linhas(await db.execute(c));
    try {
      await db.execute(sql`
        INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, status)
        VALUES (${`${P}Fulana Migracao`}, ${cpfFicticioRh(81)}, '1990-02-01', 'O', ${`${P.toLowerCase()}fulana@example.com`}, '2020-01-01', 'ativo')`);
      const emp = Number((await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticioRh(81)}`))[0]!.id);
      // Ids escolhidos para o caso do PDR105: 71 termina como 1, 7 é prefixo de 71.
      const [v7, v71, vSemBloco] = [987_007, 9_870_071, 987_008];
      for (const id of [v7, v71, vSemBloco]) {
        await db.execute(sql`
          INSERT INTO rh_vacations (id, employee_id, period_start, period_end, start_date, end_date, days, status)
          VALUES (${id}, ${emp}, '2025-01-01', '2025-12-31', '2026-03-02', '2026-03-16', 15, 'aprovada')`);
      }
      const bloco = async (titulo: string) => {
        await db.execute(sql`
          INSERT INTO rh_schedules (employee_id, title, event_date, event_type, color)
          VALUES (${emp}, ${titulo}, '2026-03-02', 'compromisso', '#198754')`);
        return Number((await q(sql`SELECT MAX(id) AS id FROM rh_schedules`))[0]!.id);
      };
      const b7 = await bloco(`Ferias: ${P}Fulana [vac:${v7}]`);
      const b71 = await bloco(`Ferias: ${P}Fulana [vac:${v71}]`);
      const orfao = await bloco(`Ferias: ${P}Fulana [vac:987999]`);
      const reuniao = await bloco(`${P}Reuniao [vac:${v7}]`);
      const meio = await bloco(`Ferias: ${P}Fulana [vac:${v7}] remarcada`);

      const comandos = dividirSql(readFileSync(MIGRACAO_VACATION_ID, 'utf8'));
      expect(comandos).toHaveLength(3);
      const inicio = performance.now();
      for (const c of comandos) await db.execute(sql.raw(c));
      const ms = performance.now() - inicio;
      const ligacoes = async () =>
        Object.fromEntries(
          (
            await q(
              sql`SELECT id, vacation_id FROM rh_schedules WHERE id IN (${b7}, ${b71}, ${orfao}, ${reuniao}, ${meio})`,
            )
          ).map((l) => [Number(l.id), l.vacation_id === null ? null : Number(l.vacation_id)]),
        );
      const esperado = { [b7]: v7, [b71]: v71, [orfao]: null, [reuniao]: null, [meio]: null };
      expect(await ligacoes()).toEqual(esperado);
      expect(ms).toBeLessThan(10_000);

      // De novo: nada muda e nada falha (coluna, índice e chave já existem).
      for (const c of comandos) await db.execute(sql.raw(c));
      expect(await ligacoes()).toEqual(esperado);
      const [{ n: indices }] = (await q(sql`
        SELECT COUNT(*) AS n FROM information_schema.statistics
         WHERE table_schema = ${COPIA} AND table_name = 'rh_schedules' AND index_name = 'idx_rh_sched_vacation'`)) as [
        { n: number },
      ];
      expect(Number(indices)).toBe(1);
      const [{ n: chaves }] = (await q(sql`
        SELECT COUNT(*) AS n FROM information_schema.referential_constraints
         WHERE constraint_schema = ${COPIA} AND table_name = 'rh_schedules' AND constraint_name = 'fk_rh_sched_vacation'
           AND delete_rule = 'CASCADE'`)) as [{ n: number }];
      expect(Number(chaves)).toBe(1);

      // O INSERT do PHP (VacationController.php:209, lista de colunas) continua valendo.
      const doPhp = await bloco(`Ferias: ${P}Fulana [vac:${vSemBloco}]`);
      expect(
        (await q(sql`SELECT vacation_id FROM rh_schedules WHERE id = ${doPhp}`))[0]!.vacation_id,
      ).toBeNull();

      // O app de hoje apaga pelo título exato (XR109): só o bloco das férias 7.
      await db.transaction(async (tx) => {
        await apagarBlocoDeFerias(tx, v7);
      });
      expect(
        Object.keys(await ligacoes())
          .map(Number)
          .sort(),
      ).toEqual([b71, orfao, reuniao, meio].sort());

      // A chave nova: apagar as férias 71 leva o bloco ligado junto.
      await db.execute(sql`DELETE FROM rh_vacations WHERE id = ${v71}`);
      expect(await q(sql`SELECT id FROM rh_schedules WHERE id = ${b71}`)).toEqual([]);
    } finally {
      await banco.encerrar();
    }
  }, 60_000);
});

// ---------------------------------------------------------------------------
// XR134: validar comprovante apagado entre a leitura e o UPDATE
// ---------------------------------------------------------------------------

describe('XR134: validar comprovante que sumiu no meio (PDR132)', () => {
  let amb: AmbienteTeste;
  const db = () => amb.deps.banco.db;
  const q = async (c: ReturnType<typeof sql>) => linhas(await db().execute(c));
  let sessao: Sessao;
  let usuario = 0;
  let departamento = 0;
  let emp = 0;
  let vacina = 0;

  const limpar = async () => {
    const emps = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
      Number(l.id),
    );
    if (emps.length) {
      const lista = sql.join(
        emps.map((e) => sql`${e}`),
        sql`, `,
      );
      for (const t of ['rh_vaccine_requests', 'rh_employee_vaccines']) {
        await db().execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
      }
      await db().execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
    }
    await db().execute(sql`DELETE FROM rh_vaccines WHERE name LIKE ${`${P}%`}`);
    await db().execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  };

  beforeAll(async () => {
    amb = await montarAmbiente();
    await limpar();
    await limparFixtures(db(), P);
    await db().execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}Setor`}, 1)`);
    departamento = Number((await q(sql`SELECT id FROM rh_departments WHERE name = ${`${P}Setor`}`))[0]!.id);
    await db().execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, status, department_id)
      VALUES (${`${P}Bia Fechamento`}, ${cpfFicticioRh(82)}, '1990-02-01', 'O', ${`${P.toLowerCase()}bia@example.com`}, '2020-01-01', 'ativo', ${departamento})`);
    emp = Number((await q(sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticioRh(82)}`))[0]!.id);
    await db()
      .execute(sql`INSERT INTO rh_vaccines (\`key\`, name, category, doses_total, booster_months, applies_to_all, active, sort_order)
      VALUES (${`${P}vac`}, ${`${P}Vacina`}, 'recomendada', 1, 12, 0, 1, 99)`);
    vacina = Number((await q(sql`SELECT id FROM rh_vaccines WHERE name = ${`${P}Vacina`}`))[0]!.id);
    const login = `${P}editaVacinas`;
    usuario = await criarUsuario(db(), {
      username: login,
      hash: await gerarHashSenha(SENHA),
      nome: 'Pessoa editaVacinas',
      email: `${login.toLowerCase()}@example.com`,
      admin: false,
    });
    await conceder(db(), 'user', usuario, 'rh', ['vaccines.view', 'vaccines.edit']);
    await limparTentativas(amb.deps);
    sessao = (await entrar(amb.app, login, SENHA)).sessao!;
  }, 180_000);

  afterAll(async () => {
    await limpar();
    await db().execute(sql`DELETE FROM audit_log WHERE module = 'rh' AND entity = 'employee_vaccines'`);
    await limparFixtures(db(), P);
    await amb?.encerrar();
  });

  const validar = (id: number) =>
    amb.app.inject({
      method: 'POST',
      url: `${RHAPI}/vacinas/registros/${id}/validacao`,
      ...comSessao(sessao, { 'content-type': 'application/json' }),
      payload: JSON.stringify({ applied_at: '2025-09-01' }),
    });
  const pendente = async () => {
    const [r] = (await db().execute(sql`
      INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified, submitted_by_employee)
      VALUES (${emp}, ${vacina}, 'dose', 1, '2025-09-01', 0, 1)`)) as unknown as [{ insertId: number }];
    return Number(r.insertId);
  };
  const auditados = async (id: number) =>
    (
      await q(sql`SELECT action FROM audit_log WHERE module = 'rh' AND entity = 'employee_vaccines' AND entity_id = ${id}
                   ORDER BY id`)
    ).map((l) => String(l.action));
  /** Espera o UPDATE da validação parado na trava da linha (pela lista de processos). */
  const esperarUpdatePreso = async (id: number) => {
    for (let i = 0; i < 400; i++) {
      const [l] = (await amb.deps.banco.pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.PROCESSLIST
          WHERE DB = DATABASE() AND COMMAND IN ('Query', 'Execute') AND ID <> CONNECTION_ID()
            AND INFO LIKE '%UPDATE rh_employee_vaccines SET applied_at%' AND INFO LIKE ?`,
        [`%${id}%`],
      )) as unknown as [{ n: number }[]];
      if (Number(l[0]?.n) >= 1) return;
      await new Promise((ok) => setTimeout(ok, 25));
    }
    throw new Error('o UPDATE da validação não ficou preso na trava da linha');
  };

  it('apagado depois da leitura: 404 "Registro não encontrado.", sem auditar verify', async () => {
    const id = await pendente();
    let c: PoolConnection | undefined;
    try {
      c = await amb.deps.banco.pool.getConnection();
      await c.query('BEGIN');
      await c.query('SELECT id FROM rh_employee_vaccines WHERE id = ? FOR UPDATE', [id]);
      const resposta = validar(id);
      await esperarUpdatePreso(id);
      // Outra tela recusa (ou exclui) o comprovante enquanto a validação espera.
      await c.query('DELETE FROM rh_employee_vaccines WHERE id = ?', [id]);
      await c.query('COMMIT');
      const r = await resposta;
      expect(r.statusCode, r.body).toBe(404);
      expect((JSON.parse(r.body) as { erros?: string[] }).erros).toContain(B.vacinaRegistroNaoEncontrado);
      expect(await auditados(id)).toEqual([]);
    } finally {
      if (c) {
        await c.query('ROLLBACK').catch(() => undefined);
        c.release();
      }
    }
  }, 30_000);

  it('sem corrida: valida (200) e valida de novo o mesmo registro (200, sem mudar nada)', async () => {
    const id = await pendente();
    const r1 = await validar(id);
    expect(r1.statusCode, r1.body).toBe(200);
    const r2 = await validar(id);
    expect(r2.statusCode, r2.body).toBe(200);
    expect((await q(sql`SELECT verified FROM rh_employee_vaccines WHERE id = ${id}`))[0]!.verified).toBe(1);
    expect(await auditados(id)).toEqual(['verify', 'verify']);
  });
});
