/**
 * Diferencial do json_decode(…, true) + (string) do PHP usado pelo importar
 * tema e pelos temas salvos (docs/porte-aparencia.md AP59; revisão 1,
 * fid1-02 e fid1-03): cada texto de número e cada arquivo inteiro vão ao PHP
 * de verdade e ao jsonPhp.ts, e o resultado tem de ser igual.
 *
 * Antes: o BOM era tirado em silêncio (o app importava, o PHP recusava) e o
 * número saía pelo String() do JS ("1000000000000000" em vez de "1.0E+15",
 * "9007199254740992" em vez de "9007199254740993", "0" em vez de "-0").
 */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { valoresDoArquivoDeTema } from '../../src/nucleo/aparencia/gravacao';
import { NumeroJson, jsonDecodePhp, textoDoNumeroPhp } from '../../src/nucleo/aparencia/jsonPhp';

const php = (codigo: string, entrada: string): string =>
  execFileSync(process.env.PHP_BIN ?? 'php', ['-r', codigo], { input: entrada, encoding: 'utf8' });

/** Números escritos à mão (os da revisão e as bordas do formato) e sorteados com semente fixa. */
function corpus(): string[] {
  const fixos = [
    '1e15',
    '1E15',
    '1e14',
    '1e13',
    '9007199254740993',
    '12345678901234567890',
    '0.30000000000000004',
    '123456789012345.67',
    '-0',
    '-0.0',
    '0',
    '0.0',
    '1.0',
    '1E2',
    '100',
    '-1',
    '0.1',
    '2.5',
    '0.0001',
    '0.00001',
    '1.5e-7',
    '99999999999999.0',
    '999999999999995',
    '123456789012345',
    '1234567890123456',
    '9223372036854775807',
    '9223372036854775808',
    '-9223372036854775808',
    '-9223372036854775809',
    '1e400',
    '-1e400',
    '5e-324',
    '1.7976931348623157e308',
    '0.000123456789012345',
    '1e-5',
    '123e-20',
    '0.5',
    '0.05',
    '1.25',
    '0.125',
    '1e21',
    '1e22',
    '1e23',
    '4.35',
    '1.005',
    '2.675',
    '12345678901234.5',
    '1234567890123.45',
    '99999999999999.5',
    '0.99999999999999999',
  ];
  let estado = 20261223;
  const sortear = () => {
    estado = (Math.imul(estado, 1103515245) + 12345) >>> 0;
    return estado;
  };
  const sorteados: string[] = [];
  for (let i = 0; i < 400; i++) {
    const tipo = sortear() % 4;
    if (tipo === 0) sorteados.push(String(sortear() * (sortear() % 2 ? 1 : -1)) + String(sortear()));
    else if (tipo === 1) sorteados.push(`${sortear() % 1000}.${String(sortear()).padStart(10, '0')}`);
    else if (tipo === 2)
      sorteados.push(`${(sortear() % 9) + 1}.${sortear() % 1000}e${(sortear() % 60) - 30}`);
    else sorteados.push(String((sortear() / 4294967296) * 10 ** ((sortear() % 40) - 20)));
  }
  return [...fixos, ...sorteados.filter((t) => /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t))];
}

describe('fid1-03: (string) do PHP de um número lido do JSON', () => {
  it('igual ao PHP para o corpus inteiro', () => {
    const numeros = corpus();
    const doPhp = JSON.parse(
      php(
        '$e = json_decode(stream_get_contents(STDIN), true); $o = []; foreach ($e as $t) { $o[] = (string) json_decode($t); } echo json_encode($o);',
        JSON.stringify(numeros),
      ),
    ) as string[];
    const doApp = numeros.map((t) => {
      const v = jsonDecodePhp(t);
      expect(v).toBeInstanceOf(NumeroJson);
      return textoDoNumeroPhp(v as NumeroJson);
    });
    const diferentes = numeros
      .filter((_, i) => doPhp[i] !== doApp[i])
      .map((t, i) => `${t}: ${doPhp[i]} × ${doApp[i]}`);
    expect(diferentes).toEqual([]);
    expect(doApp.length).toBeGreaterThan(300);
  });

  it('o tema importado da revisão: os mesmos textos dos dois lados', () => {
    const arquivo =
      '{"name":1e15,"short_name":9007199254740993,"home_title":12345678901234567890,' +
      '"login_message":0.30000000000000004,"login_footer":123456789012345.67,"home_subtitle":-0.0}';
    const valores = valoresDoArquivoDeTema(Buffer.from(arquivo))!;
    expect({
      name: valores.name,
      short_name: valores.short_name,
      home_title: valores.home_title,
      login_message: valores.login_message,
      login_footer: valores.login_footer,
      home_subtitle: valores.home_subtitle,
    }).toEqual({
      name: '1.0E+15',
      short_name: '9007199254740993',
      home_title: '1.2345678901235E+19',
      login_message: '0.3',
      login_footer: '1.2345678901235E+14',
      home_subtitle: '-0',
    });
  });
});

describe('fid1-02 e bordas do json_decode: o arquivo é um tema válido?', () => {
  const casos: [string, Buffer][] = [
    [
      'BOM UTF-8 antes do objeto',
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"primary":"#7c3aed"}')]),
    ],
    ['objeto comum', Buffer.from('{"primary":"#7c3aed"}')],
    ['lista', Buffer.from('["a"]')],
    ['espaços em volta', Buffer.from(' \n{"a":1}\t ')],
    ['escape de UTF-16 sem par no valor', Buffer.from('{"name":"\\ud800"}')],
    ['escape de UTF-16 sem par na chave', Buffer.from('{"\\udc00":"x"}')],
    ['par de escapes válido', Buffer.from('{"name":"\\ud83d\\ude00"}')],
    ['511 níveis', Buffer.from(`${'['.repeat(511)}1${']'.repeat(511)}`)],
    ['512 níveis', Buffer.from(`${'['.repeat(512)}1${']'.repeat(512)}`)],
    ['objeto com 511 listas dentro', Buffer.from(`{"a":${'['.repeat(511)}${']'.repeat(511)}}`)],
    ['colchete dentro de string não conta', Buffer.from(`{"a":"${'['.repeat(600)}"}`)],
    ['número sozinho', Buffer.from('42')],
    ['null', Buffer.from('null')],
    ['vazio', Buffer.from('')],
    ['vírgula sobrando', Buffer.from('{"a":1,}')],
  ];
  it('o app aceita e recusa exatamente o que o PHP aceita e recusa', () => {
    const doPhp = JSON.parse(
      php(
        '$e = json_decode(stream_get_contents(STDIN), true); $o = []; foreach ($e as $b) { $o[] = is_array(json_decode(base64_decode($b), true)); } echo json_encode($o);',
        JSON.stringify(casos.map(([, b]) => b.toString('base64'))),
      ),
    ) as boolean[];
    const doApp = casos.map(([, b]) => valoresDoArquivoDeTema(b) !== null);
    expect(casos.map(([nome], i) => `${nome}: ${doApp[i]}`)).toEqual(
      casos.map(([nome], i) => `${nome}: ${doPhp[i]}`),
    );
    // o caso da revisão, explícito: o PHP recusa o arquivo com BOM
    expect(doPhp[0]).toBe(false);
  });
});
