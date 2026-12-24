/**
 * Contratos do RH (parte a): o catálogo e o mapa do roteador iguais ao PHP,
 * os motivos do reenvio na ordem do PHP, a coleta dos campos com a semântica
 * do Sanitize do RH e o que cada contrato aceita, recusa e completa. O
 * diferencial em lote contra o PHP (§7.1 de docs/porte-rh.md) fica na etapa
 * API. Só dados fictícios (CPF 000.000.0XX-XX).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RH } from '../src';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');

describe('catálogo e roteador do RH', () => {
  it('permissões e presets iguais ao module.php exportado', () => {
    const json = execFileSync(
      process.env.PHP_BIN ?? 'php',
      [resolve(aqui, '../../../scripts/exportar-manifestos.php')],
      {
        encoding: 'utf8',
      },
    );
    const php = (
      JSON.parse(json) as { modulos: { slug: string; permissoes: unknown; presets: unknown }[] }
    ).modulos.find((m) => m.slug === 'rh')!;
    expect(JSON.stringify(RH.PERMISSOES_RH)).toBe(JSON.stringify(php.permissoes));
    expect(JSON.stringify(RH.PRESETS_RH)).toBe(JSON.stringify(php.presets));
    expect(Object.keys(RH.PERMISSOES_RH)).toHaveLength(29);
  });

  it('o mapa rota → permissão mínima é o de modules/rh/index.php (34 páginas, mesma ordem)', () => {
    const fonte = readFileSync(resolve(raiz, 'modules/rh/index.php'), 'utf8');
    const bloco = fonte.slice(
      fonte.indexOf('$routes = ['),
      fonte.indexOf('];', fonte.indexOf('$routes = [')),
    );
    const php = [...bloco.matchAll(/'([a-z_]+)'\s*=>\s*\['[A-Za-z]+',\s*(null|'[a-z_.]+')\]/g)].map((m) => [
      m[1],
      m[2] === 'null' ? null : m[2]!.slice(1, -1),
    ]);
    expect(php).toHaveLength(34);
    expect(Object.entries(RH.ROTAS_RH)).toEqual(php);
  });

  it('os motivos do reenvio estão na ordem e com os textos do PHP', () => {
    const fonte = readFileSync(resolve(raiz, 'modules/rh/app/helpers/EmployeeAccess.php'), 'utf8');
    const ini = fonte.indexOf('REENVIO_MOTIVOS = [');
    const bloco = fonte.slice(ini, fonte.indexOf('];', ini));
    const php = Object.fromEntries(
      [...bloco.matchAll(/'([a-z_0-9]+)'\s*=>\s*'([^']*)'/g)].map((m) => [m[1], m[2]]),
    );
    expect(JSON.stringify(RH.MOTIVOS_FORA_DO_REENVIO)).toBe(JSON.stringify(php));
  });
});

describe('Sanitize do RH', () => {
  it('CPF: verificadores, repetidos e formatação', () => {
    expect(RH.cpfValido('000.000.001-91')).toBe(true);
    expect(RH.cpfValido('00000000272')).toBe(true);
    expect(RH.cpfValido('000.000.001-92')).toBe(false);
    expect(RH.cpfValido('000.000.000-00')).toBe(false);
    expect(RH.cpfValido('0000000019')).toBe(false);
    expect(RH.formatarCpf('00000000191')).toBe('000.000.001-91');
    expect(RH.formatarCpf('123')).toBe('123');
    expect(RH.mascararCpf('00000000191')).toBe('000.***.***-91');
    expect(RH.mascararCpf('ANON1005')).toBe('—');
  });

  it('datas: AAAA-MM-DD ou D/M/AAAA, ano ≥ 1900, calendário real; vazio e "0" viram null', () => {
    expect(RH.dataRh('2026-02-28')).toBe('2026-02-28');
    expect(RH.dataRh('1/2/2026')).toBe('2026-02-01');
    expect(RH.dataRh('29/02/2024')).toBe('2024-02-29');
    expect(RH.dataRh('29/02/2025')).toBeNull();
    expect(RH.dataRh('1899-12-31')).toBeNull();
    expect(RH.dataRh('2026-2-1')).toBeNull();
    expect(RH.dataRh('0')).toBeNull();
    expect(RH.dataRh('')).toBeNull();
  });

  it('string, int e salário como o PHP', () => {
    expect(RH.stringRh('  a\r\nb\0  ')).toBe('a\nb');
    expect(RH.intRh('R$ 1.234')).toBe(1234);
    expect(RH.intRh('-7x')).toBe(-7);
    expect(RH.intRh('abc')).toBe(0);
    expect(RH.salarioPhp('1.234,56')).toBe(1234.56);
    expect(RH.salarioPhp('abc')).toBe(0);
  });
});

describe('contratos de entrada', () => {
  it('funcionário: normaliza como getFormData', () => {
    const r = RH.FuncionarioEntrada.parse({
      full_name: '  Pessoa Teste  ',
      cpf: '000.000.001-91',
      birth_date: '01/02/1990',
      gender: 'X',
      email: ' TESTE@EXAMPLE.COM ',
      phone: '(11) 9999-0000 ramal',
      department_id: '3',
      contract_type: 'CLT',
      status: 'ativo',
      regional_council: '',
    });
    expect(r.full_name).toBe('Pessoa Teste');
    expect(r.cpf).toBe('00000000191');
    expect(r.birth_date).toBe('1990-02-01');
    // Fora da lista passa cru: o servidor recusa com 422 (XR14), não vira ''.
    expect(r.gender).toBe('X');
    expect(r.email).toBe('teste@example.com');
    expect(r.phone).toBe('(11) 9999-0000 ');
    expect(r.department_id).toBe(3);
    expect(r.regional_council).toBe('N/A');
    expect(r.aso_next_date).toBeNull();
  });

  it('atestado: dias abaixo de 1 viram 1', () => {
    expect(RH.AtestadoEntrada.parse({ employee_id: '1', issue_date: '2026-01-10', days: '0' }).days).toBe(1);
  });

  it('reenvio: campo que não é texto vale como inválido', () => {
    const r = RH.ReenvioEntrada.parse({ escopo: ['todos'], confirmacao: ['REENVIAR'], esperado: '12a' });
    expect(r).toEqual({ escopo: 'padrao', confirmacao: '', esperado: -1 });
    expect(
      RH.ReenvioEntrada.parse({ escopo: 'todos', confirmacao: ' reenviar ', esperado: '12' }).esperado,
    ).toBe(12);
  });

  it('advertência: tipo padrão verbal', () => {
    expect(
      RH.AdvertenciaEntrada.parse({ employee_id: 1, reason: 'x', incident_date: '2026-01-01', type: '' })
        .type,
    ).toBe('verbal');
  });

  it('mensagens: texto do PHP e datas dd/mm/aaaa', () => {
    expect(RH.MENSAGENS_RH.atestadoCadastrado('2026-03-05')).toBe(
      'Atestado cadastrado. Funcionário marcado como afastado até 05/03/2026.',
    );
    expect(RH.MENSAGENS_RH.criarTodos(1, 2, 0)).toBe(
      'Acessos criados: 1. Usuários existentes vinculados: 2. Falhas: 0.',
    );
  });
});
