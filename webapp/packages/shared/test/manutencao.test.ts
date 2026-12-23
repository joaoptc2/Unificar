/**
 * Contratos da Manutenção (parte a): o catálogo igual ao do module.php, o
 * código de 12 dígitos igual ao do PHP (vetores tirados de
 * M/lib/asset_code.php), a coleta dos campos com a semântica do PHP e o
 * que cada contrato aceita, recusa e completa. O diferencial em lote contra
 * o PHP (§7.1 de docs/porte-manutencao.md) fica na etapa API.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CATALOGO, Manutencao } from '../src';

const aqui = dirname(fileURLToPath(import.meta.url));

describe('catálogo da Manutenção', () => {
  it('a fonte TS é igual ao module.php (permissões e presets, na mesma ordem) enquanto o PHP existir', () => {
    // A fonte do catálogo da Manutenção é o TS (MA2): o gerado sai dele, e o
    // module.php exportado é a conferência — não o gerado, que seria circular.
    const json = execFileSync(
      process.env.PHP_BIN ?? 'php',
      [resolve(aqui, '../../../scripts/exportar-manifestos.php')],
      { encoding: 'utf8' },
    );
    const php = (
      JSON.parse(json) as { modulos: { slug: string; permissoes: unknown; presets: unknown }[] }
    ).modulos.find((m) => m.slug === 'manutencao')!;
    expect(JSON.stringify(Manutencao.PERMISSOES_MANUTENCAO)).toBe(JSON.stringify(php.permissoes));
    expect(JSON.stringify(Manutencao.PRESETS_MANUTENCAO)).toBe(JSON.stringify(php.presets));
    expect(Manutencao.PERMISSOES_MANUTENCAO).toEqual(CATALOGO.manutencao.permissoes);
    expect(Manutencao.PRESETS_MANUTENCAO).toEqual(CATALOGO.manutencao.presets);
  });

  it('tem os 19 recursos e os 5 presets', () => {
    expect(Object.keys(Manutencao.PERMISSOES_MANUTENCAO)).toHaveLength(19);
    expect(Object.keys(Manutencao.PRESETS_MANUTENCAO)).toEqual([
      'admin',
      'manager',
      'maintenance',
      'cleaning',
      'viewer',
    ]);
  });

  it('rótulo de valor fora da lista aparece cru', () => {
    expect(Manutencao.rotuloOuCru(Manutencao.ROTULOS_STATUS_OS, 'waiting_part')).toBe('Ag. Peça');
    expect(Manutencao.rotuloOuCru(Manutencao.ROTULOS_STATUS_OS_LISTA, 'waiting_part')).toBe(
      'Aguardando Peça',
    );
    expect(Manutencao.rotuloOuCru(Manutencao.ROTULOS_STATUS_OS, 'xyz')).toBe('xyz');
    expect(Manutencao.rotuloOuCru(Manutencao.ROTULOS_STATUS_OS, 'toString')).toBe('toString');
  });
});

describe('código de identificação (Luhn, MA39-MA40)', () => {
  it('dígito verificador igual ao do PHP', () => {
    const vetores: [string, number][] = [
      ['10000000000', 8],
      ['12345678901', 5],
      ['98765432109', 8],
      ['55555555555', 9],
      ['19999999999', 8],
      ['7992739871', 3],
      ['', 0],
    ];
    for (const [digitos, dv] of vetores) expect(Manutencao.digitoVerificador(digitos)).toBe(dv);
  });

  it('validade e formatação iguais às do PHP', () => {
    const casos: [string, boolean, string][] = [
      ['1234 5678 9012', false, '1234 5678 9012'],
      ['123456789012', false, '1234 5678 9012'],
      ['a1b2c3', false, '123'],
      ['12345', false, '1234 5'],
      ['000000000000', true, '0000 0000 0000'],
      ['1234-5678-9015', true, '1234 5678 9015'],
      ['', false, ''],
    ];
    for (const [codigo, valido, formatado] of casos) {
      expect(Manutencao.codigoValido(codigo)).toBe(valido);
      expect(Manutencao.formatarCodigo(codigo)).toBe(formatado);
    }
    expect(Manutencao.comDigitoVerificador('12345678901')).toBe('123456789015');
  });

  it('só dígitos ASCII contam (como o \\D do PHP sem /u)', () => {
    expect(Manutencao.normalizarCodigo('１２3')).toBe('3');
  });
});

describe('coleta com a semântica do PHP', () => {
  const Entrada = Manutencao.EquipamentoEntrada;

  it('aplica trim do PHP, `?: null` (vazio e "0") e (int) com 0 → nulo', () => {
    const c = Entrada.parse({
      nome: '  Monitor \u00a0',
      codigo: '1234 5678-9015',
      codigoPatrimonial: '0',
      fabricante: '   ',
      setorId: '12abc',
      categoriaId: '0',
      vidaUtilAnos: '',
      descricao: '\tTexto\n',
    });
    expect(c.nome).toBe('Monitor \u00a0');
    expect(c.codigo).toBe('123456789015');
    expect(c.codigoPatrimonial).toBeNull();
    expect(c.fabricante).toBeNull();
    expect(c.setorId).toBe(12);
    expect(c.categoriaId).toBeNull();
    expect(c.vidaUtilAnos).toBeNull();
    expect(c.descricao).toBe('Texto');
  });

  it('criticidade e status fora da lista viram os padrões do PHP', () => {
    const c = Entrada.parse({ nome: 'X', criticidade: 'urgente', status: 'ACTIVE' });
    expect(c.criticidade).toBe('medium');
    expect(c.status).toBe('active');
    expect(Entrada.parse({ criticidade: 'critical', status: 'broken' })).toMatchObject({
      criticidade: 'critical',
      status: 'broken',
      nome: '',
    });
  });

  it('decimal: vazio → nulo, senão o (float) do PHP', () => {
    const e = Manutencao.OsEdicaoEntrada.parse({ titulo: 'T', horasTrabalho: ' ', custoHora: '1.5h' });
    expect(e.horasTrabalho).toBeNull();
    expect(e.custoHora).toBe(1.5);
    expect(Manutencao.floatPhp('abc')).toBe(0);
    expect(Manutencao.floatPhp(',5')).toBe(0);
    expect(Manutencao.floatPhp(' 2e1')).toBe(20);
  });

  it('datas digitadas: calendário real e anos de 1900 a 2100 (D9/D11)', () => {
    const v = Manutencao.dataDigitadaValida;
    expect(v('2028-02-29')).toBe(true);
    expect(v('2027-02-29')).toBe(false);
    expect(v('2100-12-31')).toBe(true);
    expect(v('1900-01-01')).toBe(true);
    expect(v('0027-01-31')).toBe(false);
    expect(v('2101-01-01')).toBe(false);
    expect(v('2027-01-31\n')).toBe(false);
    expect(v('2027-1-31')).toBe(false);
    expect(v('2000-02-29')).toBe(true);
    expect(v('1900-02-29')).toBe(false);
  });
});

describe('contratos das ordens de serviço', () => {
  it('tipo e prioridade fora do ENUM são recusados (XM9); ausentes, os padrões do PHP', () => {
    expect(Manutencao.OsEntrada.safeParse({ titulo: 'T', tipo: 'xyz' }).success).toBe(false);
    expect(Manutencao.OsEntrada.safeParse({ titulo: 'T', prioridade: 'urgente' }).success).toBe(false);
    expect(Manutencao.OsEntrada.parse({ titulo: 'T' })).toMatchObject({
      tipo: 'corrective',
      prioridade: 'medium',
      equipamentoId: null,
      responsavelId: null,
      dataPrevista: null,
    });
  });

  it('peça: quantidade menor que 1 vira 1; peça pelo (int)', () => {
    expect(Manutencao.PecaNaOsEntrada.parse({ pecaId: '7', quantidade: '0' })).toEqual({
      pecaId: 7,
      quantidade: 1,
    });
    expect(Manutencao.PecaNaOsEntrada.parse({})).toEqual({ pecaId: 0, quantidade: 1 });
  });

  it('assinatura acima da barreira de abuso é recusada', () => {
    expect(Manutencao.AssinaturaEntrada.safeParse({ assinatura: 'x'.repeat(200_001) }).success).toBe(false);
  });
});

describe('contratos de etiquetas, locais, configuração e públicas', () => {
  it('etiquetas aceitam os nomes do PHP (size, hide)', () => {
    expect(Manutencao.ConsultaEtiquetas.parse({ ids: '1,2', size: 'a4', hide: 'logo' })).toEqual({
      ids: '1,2',
      id: '',
      tamanho: 'a4',
      ocultar: 'logo',
      tinta: '',
    });
    expect(Manutencao.ConsultaEtiquetas.parse({ tamanho: '70x40', size: 'a4' }).tamanho).toBe('70x40');
  });

  it('local: status conferido no ENUM (XM20)', () => {
    expect(Manutencao.LocalQrEdicaoEntrada.safeParse({ nome: 'Sala', status: 'x' }).success).toBe(false);
    expect(Manutencao.LocalQrEdicaoEntrada.parse({ nome: 'Sala' }).status).toBe('active');
  });

  it('setor: inactive só se pedido; qualquer outro valor vira active', () => {
    expect(Manutencao.SetorEdicaoEntrada.parse({ nome: 'UTI', status: 'inactive' }).status).toBe('inactive');
    expect(Manutencao.SetorEdicaoEntrada.parse({ nome: 'UTI', status: 'x' }).status).toBe('active');
    expect(Manutencao.SetorEdicaoEntrada.parse({ nome: 'UTI' }).status).toBe('active');
  });

  it('rastreamento público não aceita nome de pessoa (XM6)', () => {
    const base = {
      numero: 'OS-20261222-ABCD',
      unidade: null,
      status: 'open',
      titulo: 'T',
      tipo: 'corrective',
      equipamento: null,
      setor: null,
      criadaEm: '2026-12-22 10:00:00',
      atualizadaEm: '2026-12-22 10:00:00',
      descricao: null,
      solucao: null,
    };
    expect(
      Manutencao.OsRastreada.safeParse({
        ...base,
        historico: [{ acao: 'OS criada', detalhes: null, em: '2026-12-22 10:00:00' }],
      }).success,
    ).toBe(true);
    expect(
      Manutencao.OsRastreada.safeParse({
        ...base,
        historico: [{ acao: 'OS criada', detalhes: null, em: '2026-12-22 10:00:00', usuario: 'Fulano' }],
      }).success,
    ).toBe(false);
  });

  it('token: só hexadecimal minúsculo, até 64', () => {
    expect(Manutencao.Token.safeParse('a'.repeat(32)).success).toBe(true);
    expect(Manutencao.Token.safeParse('A1').success).toBe(false);
    expect(Manutencao.Token.safeParse('').success).toBe(false);
    expect(Manutencao.Token.safeParse('a'.repeat(65)).success).toBe(false);
  });

  it('número da OS no formato do PHP', () => {
    expect(Manutencao.FORMATO_NUMERO_OS.test('OS-20261222-0A9F')).toBe(true);
    expect(Manutencao.FORMATO_NUMERO_OS.test('OS-20261222-0a9f')).toBe(false);
  });
});

describe('mensagens', () => {
  it('os textos com parâmetros saem como no PHP', () => {
    const M = Manutencao.MENSAGENS_MANUTENCAO;
    expect(M.codigoEmUso('123456789015')).toBe(
      'O código de identificação 1234 5678 9015 já está em uso por outro equipamento.',
    );
    expect(M.equipamentoAdicionado('123456789015')).toBe(
      'Equipamento adicionado! Código de identificação: 1234 5678 9015',
    );
    expect(M.csvAcimaDoTeto(20_000)).toBe('Há mais de 20.000 ordens de serviço: o arquivo não foi gerado.');
    const G = Manutencao.TEXTOS_GRAVADOS_MANUTENCAO;
    expect(G.observacaoLocal('Quarto 201', null)).toBe('Local: Quarto 201');
    expect(G.observacaoLocal('Quarto 201', '0')).toBe('Local: Quarto 201');
    expect(G.notificacaoLimpezaMensagem('Quarto 201', 'Ala B', 'OS-20261222-ABCD')).toBe(
      'Local: Quarto 201 - Setor: Ala B (OS OS-20261222-ABCD)',
    );
  });
});
