/**
 * Diferencial das regras puras do chat (docs/porte-chat.md §7.1): o
 * saneamento e o corte do conteúdo, o slug, a janela de exclusão (o valor de
 * settings e o texto do erro), a validação do emoji da reação, os tokens de
 * menção, o nome do emoji personalizado e o corte do título do aviso (XC7,
 * contra o `Notifications::caber()` da U6) — contra o PHP de verdade
 * (test/diferencial/php/chat.php), com um corpus de bordas e um sorteio com
 * semente fixa.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  conteudoDaMensagem,
  emojiDaEntrada,
  emojiDaReacaoValido,
  janelaDeExclusao,
  janelaEmTexto,
  nomeDoEmoji,
  saneado,
  slugComoOPhp,
  tituloDoAviso,
  tokensDeMencao,
} from '../../src/modulos/chat/regras';
import { BANCO_TESTE, escolher, sorteador } from '../apoio/nucleo';
import { CONFIG_PHP } from '../apoio/servidorPhp';

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), 'php/chat.php');

/** Marca não espaçante (Mn) ou pontuação de ligação (Pc) antes do @: no PCRE2 10.43+ é \w. */
const MARCAS_ANTES_DA_ARROBA = ['Jose\u0301@ana', '\u203F@ana', '\uFF3F@ana', 'x\u0300@todos', '\u0300@ana'];
const DEPENDE_DO_PCRE = /[\p{Mn}\p{Pc}](?<!_)@/u;

/** "10.44 2024-06-07" >= maior.menor? */
function pcreAoMenos(versao: string, maior: number, menor: number): boolean {
  const [a, b] = versao.split(/[.\s]/).map(Number);
  return a! > maior || (a === maior && b! >= menor);
}

function php<T>(consultas: ({ tipo: string } & Record<string, unknown>)[]): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: { ...process.env, UNIFICAR_CONFIG: CONFIG_PHP, UNIFICAR_DB_NAME: BANCO_TESTE },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

const BORDAS_TEXTO = [
  '',
  ' ',
  '\t\n\r\0\x0B',
  'a\r\nb\rc\nd',
  '  meio  ',
  'acentuação ÇÃÕ',
  '😀 emoji 👩‍⚕️',
  '\u00A0nbsp\u00A0',
  '\u2028sep\u2029',
  'x'.repeat(10_050),
  '😀'.repeat(10_010),
  'ab\u0301c',
];

const PARTES = [
  'a',
  'Z',
  '9',
  ' ',
  '\t',
  '\n',
  '\r',
  '.',
  '-',
  '_',
  '@',
  ':',
  '<',
  '"',
  "'",
  'é',
  'ç',
  'ß',
  'İ',
  'Ω',
  '😀',
  '👍',
  '🎉',
  '\u00A0',
  '\u0301',
  '中',
  'ñ',
  'Á',
  'ü',
];

function sortear(r: () => number, max: number): string {
  let t = '';
  const n = Math.floor(r() * max);
  for (let i = 0; i < n; i++) t += escolher(r, PARTES);
  return t;
}

describe('chat: regras puras contra o PHP', () => {
  const r = sorteador(1010);
  const sorteados = Array.from({ length: 300 }, () => sortear(r, 20));

  it('Sanitize::string e o corte de 10 000 caracteres do conteúdo', () => {
    const valores = [...BORDAS_TEXTO, ...sorteados];
    const [saneadosPhp, conteudosPhp] = php<string[]>([
      { tipo: 'saneado', valores },
      { tipo: 'conteudo', valores },
    ]);
    expect(valores.map(saneado)).toEqual(saneadosPhp);
    expect(valores.map(conteudoDaMensagem)).toEqual(conteudosPhp);
  });

  it('Sanitize::slug', () => {
    const valores = [
      ...BORDAS_TEXTO.slice(0, 9),
      'Plantão da Enfermagem',
      'ÀÁÂÃÄÅ èéêë ìíîï òóôõö ùúûü ç ñ',
      '--Canal   de   Teste--',
      'UTI/Adulto & Pediatria',
      '中文',
      'Ñandu Çedilha',
      ...sorteados,
    ];
    const [slugsPhp] = php<string[]>([{ tipo: 'slug', valores }]);
    expect(valores.map(slugComoOPhp)).toEqual(slugsPhp);
  });

  it('janela de exclusão: o valor de settings e o texto do erro', () => {
    const crus = [
      null,
      '',
      '0',
      '1',
      '59',
      '60',
      '61',
      '3600',
      '86400',
      '86401',
      '999999999',
      '-5',
      '1.5',
      ' 60',
      '60 ',
      'abc',
      '07',
    ];
    const segundos = [0, 1, 2, 30, 59, 60, 61, 90, 120, 300, 3540, 3599, 3600, 3660, 7200, 86400];
    const [janelasPhp, textosPhp] = php<unknown[]>([
      { tipo: 'janelaDeExclusao', valores: crus },
      { tipo: 'janelaEmTexto', valores: segundos },
    ]);
    expect(crus.map((v) => janelaDeExclusao(v ?? undefined))).toEqual(janelasPhp);
    expect(segundos.map(janelaEmTexto)).toEqual(textosPhp);
  });

  it('emoji da reação: o mesmo aceite e o mesmo texto gravado', () => {
    const valores = [
      '',
      '👍',
      '👍🏽',
      '👩‍⚕️',
      '🇧🇷',
      '❤️',
      ':festa:',
      ':festa_1:',
      ':Festa:',
      `:${'a'.repeat(48)}:`,
      `:${'a'.repeat(49)}:`,
      'a',
      '1',
      '<',
      '"',
      "'",
      ' 👍 ',
      '👍 👍',
      '\t👍',
      '\u00A0👍',
      '😀😀😀😀😀😀😀😀😀😀😀😀',
      '😀😀😀😀😀😀😀😀😀😀😀😀😀',
      'é',
      'ñ',
      '©',
      '½',
      '中',
      ...sorteados.slice(0, 120),
    ];
    const [php1] = php<{ emoji: string; valido: boolean }[]>([{ tipo: 'emojiValido', valores }]);
    const node = valores.map((v) => {
      const emoji = emojiDaEntrada(v);
      return { emoji, valido: emojiDaReacaoValido(emoji) };
    });
    expect(node).toEqual(php1);
  });

  it('tokens de menção: os mesmos tokens e chaves', () => {
    const valores = [
      '',
      '@ana',
      'oi @Ana.Silva, tudo bem?',
      'pessoa@example.com não é menção',
      '@@dupla',
      'é@acento',
      '_@sub',
      'fim de frase @maria.',
      '@todos @canal @here @aqui @channel',
      '@Ana.Silva @Ana.Silva @ana.silva',
      '@João-Pedro_2 e @Çedilha',
      '@...',
      '(@entre) [@colchete]',
      '@😀 não',
      '@İstanbul',
      ...MARCAS_ANTES_DA_ARROBA,
      ...sorteados,
    ];
    const [tokensPhp, pcre] = php<{ token: string; chave: string }[][] | string>([
      { tipo: 'tokensDeMencao', valores },
      { tipo: 'pcre' },
    ]) as [{ token: string; chave: string }[][], string];
    // O app segue o PCRE2 10.43+ (o PHP 8.4 da produção). Com um PHP de
    // PCRE2 mais antigo (o 8.3 local, 10.42), as entradas com marca não
    // espaçante ou pontuação de ligação (fora o _) logo antes do @ divergem
    // por versão, não por porte: saem da comparação e ficam no teste abaixo.
    const pcreNovo = pcreAoMenos(pcre, 10, 43);
    const comparaveis = valores
      .map((v, i) => i)
      .filter((i) => pcreNovo || !DEPENDE_DO_PCRE.test(valores[i]!));
    expect(comparaveis.map((i) => tokensDeMencao(valores[i]!))).toEqual(comparaveis.map((i) => tokensPhp[i]));
  });

  it('tokens de menção: o \\w do PCRE2 10.43+ (PHP 8.4) antes do @, com o PHP de qualquer versão', () => {
    // fid1-01: no PHP 8.4, \w com /u inclui \p{Mn} e \p{Pc}; "José" escrito
    // com acento combinante seguido de @ não menciona ninguém.
    for (const v of MARCAS_ANTES_DA_ARROBA) expect(tokensDeMencao(v), JSON.stringify(v)).toEqual([]);
    expect(tokensDeMencao('a@ana')).toEqual([]);
    expect(tokensDeMencao('\u0903@ana')).toEqual([{ token: 'ana', chave: 'ana' }]); // Mc, não Mn
    expect(tokensDeMencao('\u200D@ana')).toEqual([{ token: 'ana', chave: 'ana' }]); // Cf
    expect(tokensDeMencao(' @ana')).toEqual([{ token: 'ana', chave: 'ana' }]);
  });

  it('título do aviso: o corte do app (XC7) e o do PHP desde a U6 (Notifications::caber)', () => {
    // Junção da etapa 10 (24/12/2026): desde a U6 (correções urgentes de 23/12/2026) o PHP
    // corta o título longo na gravação central em vez de responder 500 (PDC7). Os dois cortes
    // coincidem em texto do BMP sem quebra de linha. O app conta em unidades UTF-16 (a régua do
    // notificar()) e troca \r, \n e \0 por espaço (o notificar() recusa quebra de linha); o PHP
    // conta pontos de código e grava como veio.
    const foraDoBmpOuQuebra = /[\r\n\0]|[\u{10000}-\u{10FFFF}]/u;
    const partesDoBmp = PARTES.filter((p) => !foraDoBmpOuQuebra.test(p));
    const r2 = sorteador(1024);
    const sortearDe = (partes: string[], max: number) =>
      Array.from({ length: Math.floor(r2() * max) }, () => escolher(r2, partes)).join('');
    const emojiNoLimite = `${'x'.repeat(185)}${'😀'.repeat(5)}`;
    const soEmoji = '😀'.repeat(200);
    const emojiNoCorte = `${'x'.repeat(188)}😀😀`;
    const quebra = 'linha 1\nlinha 2';
    const quebraENul = 'a\r\nb\0c';
    const quebraDepoisDoCorte = `${'y'.repeat(200)}\n`;
    const valores = [
      '',
      'x'.repeat(189),
      'x'.repeat(190),
      'x'.repeat(191),
      `Alguém respondeu sua mensagem em #${'c'.repeat(180)}`,
      `Alguém adicionou você ao canal #${'Plantão da UTI — escala de fim de semana '.repeat(5)}`,
      'ação'.repeat(60),
      '中'.repeat(250),
      `${'a'.repeat(188)}\u0301bc`,
      emojiNoLimite,
      soEmoji,
      emojiNoCorte,
      quebra,
      quebraENul,
      quebraDepoisDoCorte,
      ...Array.from({ length: 150 }, () => sortearDe(partesDoBmp, 260)),
      ...Array.from({ length: 150 }, () => sortearDe(PARTES, 260)),
    ];
    const [titulosPhp] = php<string[]>([{ tipo: 'tituloDoAviso', valores }]);
    const app = valores.map(tituloDoAviso);
    let comparados = 0;
    valores.forEach((v, i) => {
      const doPhp = titulosPhp![i]!;
      // As duas réguas cabem na coluna (190 caracteres) e a do app no notificar() (190 unidades, sem quebra).
      expect([...doPhp].length).toBeLessThanOrEqual(190);
      expect(app[i]!.length).toBeLessThanOrEqual(190);
      expect(app[i]).not.toMatch(/[\r\n\0]/);
      if (!foraDoBmpOuQuebra.test(v)) {
        expect(app[i], JSON.stringify(v.slice(0, 40))).toBe(doPhp);
        comparados++;
      }
    });
    expect(comparados).toBeGreaterThan(150);
    // O que ainda diverge (XC7), caso a caso.
    const de = (v: string) => ({ php: titulosPhp![valores.indexOf(v)], app: tituloDoAviso(v) });
    expect(de(emojiNoLimite)).toEqual({ php: emojiNoLimite, app: `${'x'.repeat(185)}😀😀…` });
    expect(de(soEmoji)).toEqual({ php: `${'😀'.repeat(189)}…`, app: `${'😀'.repeat(94)}…` });
    expect(de(emojiNoCorte)).toEqual({ php: emojiNoCorte, app: `${'x'.repeat(188)}…` });
    expect(de(quebra)).toEqual({ php: quebra, app: 'linha 1 linha 2' });
    expect(de(quebraENul)).toEqual({ php: quebraENul, app: 'a b c' });
    expect(de(quebraDepoisDoCorte)).toEqual({ php: `${'y'.repeat(189)}…`, app: `${'y'.repeat(189)}…` });
  });

  it('nome do emoji personalizado', () => {
    const valores = [
      '',
      ':festa:',
      ' : Festa Boa! : ',
      '__x__',
      'Café com Leite',
      'a'.repeat(60),
      ':::',
      'UPPER_case-123',
      '中文',
      ...sorteados,
    ];
    const [nomesPhp] = php<string[]>([{ tipo: 'nomeDoEmoji', valores }]);
    expect(valores.map(nomeDoEmoji)).toEqual(nomesPhp);
  });
});
