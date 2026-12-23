/**
 * Diferenciais da revisão da etapa 3 (rodada 1) contra o PHP 8.3 e 8.4:
 *
 *  - fid1-01: a ordem das migrações — glob('*.sql') + natsort do
 *    Migrations::files × arquivosDeMigracao, numa pasta de verdade, com
 *    maiúsculas, '-', '_', '.', espaço, zeros à esquerda, números grandes e
 *    arquivos ocultos, num corpus de bordas e num gerador aleatório;
 *  - fid1-02: a unidade padrão das Configurações — (string) max(1, (int) $v)
 *    do admin.php × normalizarGeral: igual em todo valor de 1 até o teto da
 *    coluna; acima dele o Node grava o teto exato (o PHP satura em
 *    PHP_INT_MAX), nunca notação exponencial nem número com precisão perdida.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Administracao } from '@unificar/shared';
import { arquivosDeMigracao } from '../../src/admin/migracoes';
import { escolher, sorteador } from '../apoio/nucleo';

const A = Administracao;
const PHPS = [process.env.PHP_BIN ?? '/usr/bin/php', '/opt/php84/bin/php'].filter(
  (p, i, l) => existsSync(p) && l.indexOf(p) === i,
);
const pastas: string[] = [];

afterAll(() => {
  for (const p of pastas) rmSync(p, { recursive: true, force: true });
});

function naPasta(nomes: string[]): string {
  const pasta = mkdtempSync(join(tmpdir(), 'adm3-natsort-'));
  pastas.push(pasta);
  for (const n of nomes) writeFileSync(join(pasta, n), '-- vazio\n');
  return pasta;
}

function ordemDoPhp(php: string, pasta: string): string[] {
  const codigo =
    '$f = array_map("basename", glob($argv[1] . "/*.sql") ?: []); natsort($f); echo json_encode(array_values($f));';
  return JSON.parse(execFileSync(php, ['-r', codigo, pasta], { encoding: 'utf8' })) as string[];
}

const BORDAS = [
  '024_A.sql',
  '024_a.sql',
  '024_rh-ajuste.sql',
  '024_rh_base.sql',
  '025_B.sql',
  '025_a.sql',
  '026.sql',
  '026_x.sql',
  '027_Z.sql',
  '027_y.sql',
  '99_x.sql',
  '100_x.sql',
  '010_b.sql',
  '002_a.sql',
  '010_a.sql',
  '9_x.sql',
  '0010_a.sql',
  '10_a.sql',
  '1_0.sql',
  '1_00.sql',
  '01.sql',
  '1.sql',
  'a 1.sql',
  'a1.sql',
  'a  2.sql',
  'x10y2.sql',
  'x10y10.sql',
  'x010y.sql',
  'x01y.sql',
  '18446744073709551617.sql',
  '18446744073709551616.sql',
  'Ação.sql',
  'acao.sql',
  '-traço.sql',
  '.oculta.sql',
  '.0.sql',
  'nao-e-sql.txt',
];

describe('fid1-01: ordem das migrações = glob + natsort do PHP', () => {
  it.each(PHPS)('corpus de bordas (%s)', (php) => {
    const pasta = naPasta(BORDAS);
    const node = arquivosDeMigracao(pasta).arquivos;
    expect(node).toEqual(ordemDoPhp(php, pasta));
    expect(node).not.toContain('.oculta.sql');
    expect(node).not.toContain('nao-e-sql.txt');
  });

  it.each(PHPS)('gerador aleatório (%s)', (php) => {
    const sortear = sorteador(20261223);
    const alfabeto = ['0', '0', '1', '2', '9', 'a', 'A', 'b', 'B', 'z', 'Z', '_', '-', '.', ' ', 'é'];
    for (let rodada = 0; rodada < 4; rodada++) {
      const nomes = new Set<string>();
      while (nomes.size < 150) {
        const n = 1 + Math.floor(sortear() * 7);
        let nome = '';
        for (let i = 0; i < n; i++) nome += escolher(sortear, alfabeto);
        nomes.add(`${nome}.sql`);
      }
      const pasta = naPasta([...nomes]);
      expect(arquivosDeMigracao(pasta).arquivos).toEqual(ordemDoPhp(php, pasta));
    }
  });
});

describe('fid1-02: unidade padrão (default_hospital_id) com o teto da coluna', () => {
  const doNode = (v: string) =>
    A.normalizarGeral(
      A.GravacaoGeral.parse({
        nomeOrganizacao: 'Org Ficticia',
        unidadePadrao: v,
        sinoAtivo: '15',
        sinoOculto: '60',
      }),
    ).default_hospital_id;
  const doPhp = (php: string, valores: string[]) =>
    JSON.parse(
      execFileSync(
        php,
        [
          '-r',
          '$o = []; foreach (json_decode($argv[1], true) as $v) { $o[] = (string) max(1, (int) $v); } echo json_encode($o);',
          JSON.stringify(valores),
        ],
        { encoding: 'utf8' },
      ),
    ) as string[];

  it.each(PHPS)('igual ao PHP até o teto; acima, o teto exato (%s)', (php) => {
    const comuns = [
      '123',
      '0',
      '-5',
      'abc',
      ' 42',
      '7.9',
      '1e3',
      '4294967295',
      '4294967294',
      '',
      '+12',
      '0x1A',
    ];
    expect(comuns.map(doNode)).toEqual(doPhp(php, comuns));
    const grandes = [
      '4294967296',
      '9007199254740993',
      '9223372036854775807',
      '9223372036854775808',
      '9999999999999999999',
      '1e30',
    ];
    const php_ = doPhp(php, grandes);
    for (const [i, v] of grandes.entries()) {
      // o PHP satura em PHP_INT_MAX; o Node, no maior id da coluna — sempre um inteiro exato
      expect(BigInt(php_[i]!)).toBeGreaterThan(BigInt(A.UNIDADE_PADRAO_MAX));
      expect(doNode(v)).toBe(String(A.UNIDADE_PADRAO_MAX));
    }
    expect(doNode('1e400')).toBe(doPhp(php, ['1e400'])[0]);
  });
});
