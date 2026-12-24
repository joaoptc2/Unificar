/**
 * A rotina da Manutenção, o passo 5 (códigos em lote; os passos 0 a 4 da
 * parte b estão em manutencao-rotina-semeado.test.ts) do
 * `php cron.php --module=manutencao` contra a tarefa `manutencao-rotina` do
 * comando de tarefas, cada um numa cópia do MESMO banco
 * (docs/porte-manutencao.md §7.1; MA45, MA99, MA104).
 *
 * Com 5 003 equipamentos sem código a mais (fictícios): a primeira execução
 * dos dois atribui 5 000, aos MESMOS equipamentos (os de menor id), com a
 * mesma linha "Restam N para a próxima execução."; a segunda termina o
 * resto. Os códigos são sorteados (não se comparam), mas são todos válidos,
 * únicos e sem zero à esquerda. O executor único vale (com cron.executor
 * diferente de node, a tarefa não toca em nada), o --simular só conta, e o
 * registro da execução e a saída levam só contagens — nenhum nome.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { manEquipment, type Banco } from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const P = 'mt7c_';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const COPIA_PHP = nomeDaCopia('man_rot_php');
const COPIA_NODE = nomeDaCopia('man_rot_node');
const EXTRAS = 5003;

let principal: Banco;
let php: Banco;
let node: Banco;
let semCodigoAntes = 0;
let pasta = '';
let configPhp = '';

const semCodigo = async (b: Banco) =>
  Number(
    (
      (await b.db.execute(
        sql`SELECT COUNT(*) AS n FROM man_equipment WHERE asset_code IS NULL OR asset_code = ''`,
      )) as unknown as [{ n: number }[]]
    )[0][0]!.n,
  );

const comCodigo = async (b: Banco) =>
  (
    (await b.db.execute(
      sql`SELECT id, asset_code AS c FROM man_equipment WHERE asset_code IS NOT NULL AND asset_code <> '' ORDER BY id`,
    )) as unknown as [{ id: number; c: string }[]]
  )[0];

function cronPhp(banco: string): string {
  return execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'cron.php'), '--module=manutencao'], {
    cwd: RAIZ,
    encoding: 'utf8',
    env: { ...process.env, UNIFICAR_CONFIG: configPhp, UNIFICAR_DB_NAME: banco },
    maxBuffer: 64 * 1024 * 1024,
  });
}

beforeAll(async () => {
  // As travas e os caches do cron.php ficam na pasta do teste, nunca no storage/ do repositório.
  pasta = mkdtempSync(join(tmpdir(), 'man7-rotina-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  configPhp = join(pasta, 'config.php');
  writeFileSync(
    configPhp,
    `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};\n$c['backup']['path'] = ${JSON.stringify(join(pasta, 'backups'))};\nreturn $c;\n`,
  );
  principal = bancoDaCopia(BANCO);
  await principal.db.execute(sql`DELETE FROM man_equipment WHERE name LIKE ${`${P}%`}`);
  const linhas = Array.from({ length: EXTRAS }, (_, i) => ({ hospitalId: 1, name: `${P}eq ${i}` }));
  for (let i = 0; i < linhas.length; i += 1000)
    await principal.db.insert(manEquipment).values(linhas.slice(i, i + 1000));
  await principal.db.insert(manEquipment).values([
    { hospitalId: 1, name: `${P}com codigo 1`, assetCode: '100000000008' },
    { hospitalId: 1, name: `${P}com codigo 2`, assetCode: '' },
  ]);
  semCodigoAntes = await semCodigo(principal);
  copiarBanco(COPIA_PHP);
  copiarBanco(COPIA_NODE);
  // O banco de testes volta como estava: só as cópias ficam com os equipamentos.
  await principal.db.execute(sql`DELETE FROM man_equipment WHERE name LIKE ${`${P}%`}`);
  php = bancoDaCopia(COPIA_PHP);
  node = bancoDaCopia(COPIA_NODE);
  await definirSettings(node.db, { 'cron.executor': 'node' });
}, 180_000);

afterAll(async () => {
  await php?.encerrar();
  await node?.encerrar();
  await principal?.encerrar();
  apagarBanco(COPIA_PHP);
  apagarBanco(COPIA_NODE);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe('passo 5 da rotina: PHP x Node na mesma base', () => {
  it('executor PHP: a tarefa do Node não toca em nada; --simular só conta', async () => {
    const r = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA_PHP);
    expect(r.codigo).toBe(0);
    expect(r.saida).toContain('executor é o PHP');
    expect(await semCodigo(php)).toBe(semCodigoAntes);
    const s = await rodarComandoDasTarefas(['manutencao-rotina', '--simular'], COPIA_NODE);
    expect(s.codigo, s.saida).toBe(0);
    // Com os passos 0 a 4 da parte (b) na mesma linha (as contagens deles dependem do que os
    // outros testes deixaram no banco; o passo 5 é o desta base).
    expect(s.saida).toMatch(
      new RegExp(
        'manutencao-rotina \\(simulação\\): \\d+ plano\\(s\\) atrasado\\(s\\), \\d+ plano\\(s\\) a executar, ' +
          '\\d+ calibração\\(ões\\) na janela, \\d+ peça\\(s\\) no mínimo, \\d+ notificação\\(ões\\) a apagar, ' +
          `${semCodigoAntes} equipamento\\(s\\) sem código\\.`,
      ),
    );
    expect(await semCodigo(node)).toBe(semCodigoAntes);
  });

  it('1ª execução: 5 000 aos mesmos equipamentos e a mesma linha; 2ª: o resto', async () => {
    expect(semCodigoAntes).toBeGreaterThan(5000);
    const restam = semCodigoAntes - 5000;
    const linha1 = `Códigos de identificação atribuídos: 5000. Restam ${restam} para a próxima execução.`;
    const saidaPhp = cronPhp(COPIA_PHP);
    expect(saidaPhp).toContain(linha1);
    const r1 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA_NODE);
    expect(r1.codigo, r1.saida).toBe(0);
    expect(r1.saida).toContain(linha1);

    const doPhp = await comCodigo(php);
    const doNode = await comCodigo(node);
    expect(doNode.map((l) => l.id)).toEqual(doPhp.map((l) => l.id));
    for (const lista of [doPhp, doNode]) {
      const codigos = lista.map((l) => l.c);
      expect(new Set(codigos).size).toBe(codigos.length);
      for (const c of codigos) {
        expect(Manutencao.codigoValido(c), c).toBe(true);
        expect(c[0]).not.toBe('0');
      }
    }
    expect(await semCodigo(node)).toBe(restam);
    expect(await semCodigo(php)).toBe(restam);

    // O registro da execução: só contagens.
    const [reg] = (
      (await node.db.execute(
        sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'tarefas.manutencao-rotina.ultima_execucao'`,
      )) as unknown as [{ v: string }[]]
    )[0];
    const execucao = JSON.parse(reg!.v) as { contagens: Record<string, number> };
    // Os nomes fixos de MA223, só números (os passos 0 a 4 da parte b dependem do resto do banco).
    expect(Object.keys(execucao.contagens).sort()).toEqual(
      ['atrasos', 'calibracoes', 'codigos', 'estoque', 'notificacoesApagadas', 'os', 'restam'].sort(),
    );
    for (const v of Object.values(execucao.contagens)) expect(Number.isInteger(v)).toBe(true);
    expect({ codigos: execucao.contagens.codigos, restam: execucao.contagens.restam }).toEqual({
      codigos: 5000,
      restam,
    });
    expect(reg!.v).not.toContain(P);
    expect(r1.saida).not.toContain(P);

    const linha2 = `Códigos de identificação atribuídos: ${restam}.`;
    expect(cronPhp(COPIA_PHP)).toContain(`${linha2}\n`);
    const r2 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA_NODE);
    expect(r2.saida).toContain(linha2);
    expect(r2.saida).not.toContain('Restam');
    expect(await semCodigo(node)).toBe(0);
    expect(await semCodigo(php)).toBe(0);
    expect((await comCodigo(node)).map((l) => l.id)).toEqual((await comCodigo(php)).map((l) => l.id));
  }, 300_000);
});
