/**
 * Revisão 2 da parte (b), a rotina `manutencao-rotina` (docs/porte-manutencao.md
 * §18.18), numa cópia própria do banco de testes (apagada no fim):
 *
 *  - seg2-01: um plano com descrição longa demais para a OS (gravada pelo
 *    PHP, que aceitava até 65 535 bytes) não trava mais o passo 1 — a OS sai
 *    com a descrição cortada por bytes, sem partir caractere, e os planos
 *    seguintes, de outra unidade, ganham OS na mesma rodada; um plano cuja OS
 *    falha de verdade (gatilho no banco) fica para a próxima rodada sem
 *    impedir os outros, e a falha sai no journal só com o id;
 *  - carga2-04: um passo com erro (a tabela de peças fora do lugar) chega ao
 *    registro (situação "falha", `comErro`) e ao código de saída (1), e os
 *    passos seguintes rodam do mesmo jeito.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Manutencao, Nucleo } from '@unificar/shared';
import type { Config } from '../../src/config';
import { descricaoDaOs, executarPassos } from '../../src/modulos/manutencao/rotina';
import { configDeTeste } from '../apoio/ambiente';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';

const COPIA = nomeDaCopia('man7b_r2');
const PRE = 'r2b ';

let b: Banco;
let config: Config;
let hid = 0;
let hid2 = 0;

const numero = async (consulta: ReturnType<typeof sql>) =>
  Number(((await b.db.execute(consulta)) as unknown as [{ n: number | string }[]])[0][0]?.n ?? 0);
const linhas = async <T>(consulta: ReturnType<typeof sql>) =>
  ((await b.db.execute(consulta)) as unknown as [T[]])[0];
const parado = () => new AbortController().signal;
const bytes = (t: string) => Buffer.byteLength(t, 'utf8');

async function plano(unidade: number, titulo: string, descricao: string): Promise<number> {
  const [r] = (await b.db.execute(sql`
    INSERT INTO man_maintenance_plans (hospital_id, title, description, frequency, next_date, status)
    VALUES (${unidade}, ${PRE + titulo}, ${descricao}, 'monthly', CURDATE(), 'active')`)) as unknown as [
    { insertId: number },
  ];
  return r.insertId;
}
const osDoPlano = (id: number) =>
  linhas<{ id: number; hid: number; descricao: string }>(sql`
    SELECT id, hospital_id AS hid, description AS descricao FROM man_service_orders
    WHERE type = 'preventive' AND description LIKE ${`%Gerado automaticamente pelo plano de manutenção #${id}`}`);
const proximaDe = async (id: number) =>
  (
    await linhas<{ d: string }>(
      sql`SELECT DATE_FORMAT(next_date, '%Y-%m-%d') AS d FROM man_maintenance_plans WHERE id = ${id}`,
    )
  )[0]!.d;
const hoje = async () =>
  (await linhas<{ d: string }>(sql`SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS d`))[0]!.d;

beforeAll(async () => {
  copiarBanco(COPIA);
  b = bancoDaCopia(COPIA);
  config = configDeTeste({ DB_NAME: COPIA });
  hid = await numero(sql`SELECT MIN(id) AS n FROM man_hospitals`);
  // Uma segunda unidade (fictícia): a consulta do passo 1 é de todas as unidades.
  const [h] = (await b.db.execute(
    sql`INSERT INTO man_hospitals (name) VALUES (${`${PRE}Unidade 2 (fictícia)`})`,
  )) as unknown as [{ insertId: number }];
  hid2 = h.insertId;
  // Só os planos desta cópia contam (outro teste pode ter deixado um vencido no banco de testes).
  await b.db.execute(sql`UPDATE man_maintenance_plans SET status = 'inactive' WHERE status = 'active'`);
  await definirSettings(b.db, {
    [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE,
    'mail.enabled': '0',
    'cleanup.enabled': '0',
  });
}, 180_000);

afterAll(async () => {
  await b?.encerrar();
  apagarBanco(COPIA);
});

describe('revisão 2 (parte b): a rotina não trava num plano e diz quando um passo falha', () => {
  it('seg2-01: descricaoDaOs corta por bytes sem partir caractere e mantém o sufixo com o id', () => {
    const teto = Manutencao.LIMITES_GESTAO_MANUTENCAO.colunas.textoBytes;
    // Cabe: igual ao PHP (trim(descrição + sufixo)).
    expect(descricaoDaOs('  Troca de filtro  ', 7)).toBe(
      'Troca de filtro  \nGerado automaticamente pelo plano de manutenção #7',
    );
    expect(descricaoDaOs(null, 7)).toBe('Gerado automaticamente pelo plano de manutenção #7');
    // Não cabe: emojis de 4 bytes até passar do teto; o corte cai entre dois caracteres.
    const longa = '😀'.repeat(16_380);
    const d = descricaoDaOs(longa, 4_294_967_295);
    expect(bytes(d)).toBeLessThanOrEqual(teto);
    expect(d.endsWith('\nGerado automaticamente pelo plano de manutenção #4294967295')).toBe(true);
    expect(d).not.toContain('\uFFFD');
    expect([...d.slice(0, d.indexOf('\n'))].every((c) => c === '😀')).toBe(true);
    // A maior descrição que a API aceita cabe inteira, com o maior id.
    const maxima = 'x'.repeat(Manutencao.DESCRICAO_PLANO_BYTES_MAX);
    expect(descricaoDaOs(maxima, 4_294_967_295).startsWith(maxima)).toBe(true);
    expect(bytes(descricaoDaOs(maxima, 4_294_967_295))).toBe(teto);
  });

  it('seg2-01: um plano legado com descrição de 65 500 bytes não trava os planos seguintes, nem os de outra unidade', async () => {
    const envenenado = await plano(hid, 'envenenado', 'x'.repeat(65_500));
    const normal = await plano(hid2, 'normal unidade 2', 'Descrição curta');
    const saida: string[] = [];
    const r = await executarPassos(b.db, config, (t) => saida.push(t), parado());
    expect(saida.join('\n')).not.toContain('ERRO');
    expect(r.comErro).toEqual([]);
    expect(r.os).toBe(2);
    const [osE] = await osDoPlano(envenenado);
    expect(osE).toBeDefined();
    expect(bytes(osE!.descricao)).toBeLessThanOrEqual(65_535);
    expect(osE!.descricao.startsWith('x'.repeat(65_000))).toBe(true);
    const [osN] = await osDoPlano(normal);
    expect(osN).toMatchObject({ hid: hid2 });
    expect(await proximaDe(envenenado)).not.toBe(await hoje());
    expect(await proximaDe(normal)).not.toBe(await hoje());
    // A rodada seguinte não gera de novo.
    const r2 = await executarPassos(b.db, config, () => undefined, parado());
    expect(r2.os).toBe(0);
  }, 120_000);

  it('seg2-01: a OS de um plano que falha de verdade não impede as dos outros; o plano fica para a próxima rodada', async () => {
    const quebrado = await plano(hid, 'quebrado', 'falha no banco');
    const depois = await plano(hid2, 'depois do quebrado', 'normal');
    // Um gatilho fictício recusa a OS do plano "quebrado" (o erro permanente de um plano só).
    await b.db.execute(sql.raw('DROP TRIGGER IF EXISTS r2b_recusa_os'));
    await b.db.execute(
      sql.raw(`CREATE TRIGGER r2b_recusa_os BEFORE INSERT ON man_service_orders FOR EACH ROW
               BEGIN IF NEW.title = '[Preventiva] ${PRE}quebrado' THEN
                 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'r2b: recusada';
               END IF; END`),
    );
    try {
      const saida: string[] = [];
      const r = await executarPassos(b.db, config, (t) => saida.push(t), parado());
      const texto = saida.join('\n');
      expect(texto).toContain(`manutencao-rotina: ERRO no plano #${quebrado} (passo preventivas).`);
      expect(texto).not.toContain('r2b: recusada');
      expect(texto).not.toContain('quebrado');
      expect(texto).toContain('Preventivas: 1 OS criadas.');
      expect(r.comErro).toEqual(['preventivas']);
      expect(await osDoPlano(depois)).toHaveLength(1);
      expect(await osDoPlano(quebrado)).toHaveLength(0);
      // A reivindicação do quebrado foi desfeita junto (XM121): continua vencido.
      expect(await proximaDe(quebrado)).toBe(await hoje());
    } finally {
      await b.db.execute(sql.raw('DROP TRIGGER IF EXISTS r2b_recusa_os'));
    }
    // Sem o gatilho, a rodada seguinte gera a OS do quebrado.
    const r2 = await executarPassos(b.db, config, () => undefined, parado());
    expect(r2.os).toBe(1);
    expect(r2.comErro).toEqual([]);
  }, 120_000);

  it('carga2-04: um passo com erro sai no registro ("falha", comErro) e no código de saída; os passos seguintes rodam', async () => {
    const aud0 = await numero(
      sql`SELECT COUNT(*) AS n FROM audit_log WHERE module = 'manutencao' AND action = 'cron_run'`,
    );
    await b.db.execute(sql.raw('RENAME TABLE man_parts TO r2b_man_parts_fora'));
    let r: Awaited<ReturnType<typeof rodarComandoDasTarefas>>;
    try {
      r = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA);
    } finally {
      await b.db.execute(sql.raw('RENAME TABLE r2b_man_parts_fora TO man_parts'));
    }
    expect(r.codigo, r.saida).toBe(1);
    expect(r.saida).toContain('manutencao-rotina: ERRO no passo estoque.');
    // Os passos depois do estoque rodaram (o 4 e o 5) e a auditoria saiu.
    expect(r.saida).toContain('Notificações antigas:');
    expect(r.saida).toContain('Códigos de identificação atribuídos:');
    expect(r.saida).toMatch(/situacao=falha .*motivo=erro comErro=estoque/);
    const [reg] = await linhas<{ v: string }>(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'tarefas.manutencao-rotina.ultima_execucao'`,
    );
    const registro = JSON.parse(reg!.v) as Nucleo.RegistroExecucao;
    expect(registro).toMatchObject({ situacao: 'falha', motivo: 'erro' });
    expect(registro.contagens).toMatchObject({ comErro: ['estoque'], estoque: 0 });
    expect(Manutencao.ContagensRotinaManutencao.safeParse(registro.contagens).success).toBe(true);
    expect(
      await numero(
        sql`SELECT COUNT(*) AS n FROM audit_log WHERE module = 'manutencao' AND action = 'cron_run'`,
      ),
    ).toBe(aud0 + 1);

    // Com a tabela de volta, a rodada seguinte é "ok" de novo, sem comErro.
    const r2 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA);
    expect(r2.codigo, r2.saida).toBe(0);
    expect(r2.saida).toMatch(/situacao=ok /);
    expect(r2.saida).not.toContain('comErro');
  }, 180_000);
});
