/**
 * Diferenciais da revisão 2 do Meu espaço (docs/porte-meu-espaco.md §17),
 * contra o PHP de verdade (test/diferencial/php/meu.php):
 *
 *  - fid2-03: a data do cabeçalho do e-mail (Mime::mensagem, o strtotime no
 *    fuso de São Paulo) × dataDoCabecalho — horário de verão histórico,
 *    abreviações da tabela do PHP, ISO, AM/PM; na revisão 3, o fuso entre
 *    parênteses ("(UTC)", "(CET)", "(BRT)"), o segundo e o terceiro fuso,
 *    os separadores, os minutos de um dígito e o "GMT" minúsculo; o que fica
 *    de fora (XMS39) está listado e conferido;
 *  - fid2-06: Mime::htmlParaTexto × htmlParaTexto com espaços Unicode dentro
 *    da tag (o PCRE sem /u);
 *  - fid2-07: o assunto da lista (`?: '(sem assunto)'`) e HealthCheck::bytes.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Meu } from '@unificar/shared';
import { assuntoDaLista } from '../../src/modulos/meu/email/imap';
import { dataDoCabecalho, htmlParaTexto } from '../../src/modulos/meu/email/mime';
import { consultarPhp } from '../apoio/php';
import { escolher, sorteador } from '../apoio/nucleo';

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), 'php/meu.php');
const php = <T>(consultas: ({ tipo: string } & Record<string, unknown>)[]) =>
  consultarPhp<T>(consultas, HARNESS);

const MESES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DIAS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function compararDatas(casos: string[]): void {
  const r = php<string>(casos.map((cru) => ({ tipo: 'mime_data', cru })));
  const diferentes = casos
    .map((cru, i) => ({ cru, php: r[i], app: dataDoCabecalho(cru) }))
    .filter((x) => x.php !== x.app);
  expect(diferentes).toEqual([]);
}

describe('fid2-03: data do cabeçalho do e-mail = strtotime do PHP no fuso de São Paulo', () => {
  it('o corpus da revisão (horário de verão de 2018, CET, JST, BRT, ISO, GMT)', () => {
    compararDatas([
      'Mon, 15 Jan 2018 12:00:00 +0000',
      'Sun, 04 Nov 2018 03:30:00 +0000',
      'Wed, 16 Dec 2026 15:30:00 CET',
      'Wed, 16 Dec 2026 15:30:00 BRT',
      'Wed, 16 Dec 2026 15:30:00 -0300 (BRT)',
      '2026-12-16 15:30:00',
      '16 Dec 2026 15:30 +0100',
      'Wed, 16 Dec 2026 15:30:00 GMT',
      'Wed, 16 Dec 2026 15:30:00 JST',
      'Thu, 1 Feb 2018 10:00:00 -0200',
      'Wed, 16 Dec 2026 15:30:00 -0300',
    ]);
  });

  it('formatos e bordas que as mensagens usam', () => {
    compararDatas([
      '16 Dec 2026 24:00:00 +0000',
      '16 Dec 2026 25:00:00 +0000',
      '16 Dec 2026 15:60:00 +0000',
      '16 Dec 2026 15:30:60 +0000',
      '16 Dec 2026 15:30:61 +0000',
      '16 Dec 2026 15:30 GMT+0100',
      '16 Dec 2026 15:30 GMT+1',
      '16 Dec 2026 15:30:00 GMT-0300',
      '16 Dec 2026 15:30 +01:00',
      '16 Dec 2026 15:30 +1',
      '16 Dec 2026 15:30 +01',
      '16 Dec 2026 15:30 -03',
      '16 Dec 2026 15:30 UTC+3',
      '16 Dec 2026 15:30 +0000 +0100',
      '16 December 2026 15:30 +0000',
      '16 Decem 2026 15:30 +0000',
      '16 Sept 2026 15:30 +0000',
      '16-Dec-2026 15:30 +0000',
      '16 Dec 26 15:30 +0000',
      '16 Dec 70 15:30 +0000',
      '16 Dec 69 15:30 +0000',
      'Dec 16 2026 15:30 +0000',
      '2026-12-16T15:30:00Z',
      '2026-12-16T15:30:00+01:00',
      '2026-12-16T15:30:00.5-03:00',
      '2026-12-16 15:30:00 -0200',
      '2026-12-16 15:30:00 CET',
      '2026-12-16 15:30',
      '2026-12-16',
      '2026-02-30 10:00',
      '2026-13-01 10:00',
      '16 Dec 2026',
      '00 Dec 2026 10:00 +0000',
      '32 Dec 2026 10:00 +0000',
      '31 Feb 2026 10:00 +0000',
      '16 Dec 2026 15:30 +0000 (UTC)',
      '16 Dec 2026 15:30 +0000(UTC)',
      '16 Dec 2026 15:30 GMT (x)',
      '16 Dec 2026 15:30 cet (x)',
      '16 Dec 2026 15:30:00 +0000 (Coordinated Universal Time)',
      '16 Dec 2026 15:30:00 +0000 (UTC',
      '16 Dec 2026 15:30 +0000 (UTC) extra',
      '16 Dec 2026 10:00 +0000 garbage',
      '16 Dec 2026 10:00 garbage',
      '16 Dec 2026 15:30 cet',
      '16 Dec 2026 15:30 Cet',
      '16 Dec 2026 15:30 Z',
      '16 Dec 2026 15:30 J',
      '16 Dec 2026 15:30 UT',
      '16 Dec 2026 15:30 BRST',
      '16 Dec 2026 15:30 EST5EDT',
      '16 Dec 2026 15:30:00.123 +0000',
      '16 Dec 2026 15.30 +0000',
      '16 Dec 2026 3:30 PM +0000',
      '16 Dec 2026 3:30 p.m. +0000',
      '16 Dec 2026 12:30 AM +0000',
      '16 Dec 2026 12:30 PM +0000',
      '16 Dec 2026 13:30 PM +0000',
      '16 Dec 2026 15:30 PM',
      '16  Dec  2026  15:30 +0000',
      '16 dec 2026 15:30 +0000',
      '16 DEC 2026 15:30 +0000',
      '6 Dec 2026 5:03 +0000',
      '16 Dec 2026, 15:30 +0000',
      '16 Dec 2026 T15:30 +0000',
      '16 Dec 2026 15:30:00 +1400',
      '16 Dec 2026 15:30:00 -1300',
      '16 Dec 2026 15:30:00 +2400',
      '16 Dec 2026 15:30:00 +2500',
      '16 Dec 2026 15:30:00 +0099',
      '16 Dec 2026 15:30:00 +123',
      '16 Dec 99999 10:00 +0000',
      'data inválida',
      '',
      'Mon, 15 Sep 2026 10:00:00 -0300',
    ]);
  });

  it('revisão 3: o fuso entre parênteses é fuso (não comentário), o segundo é ignorado e o terceiro recusa', () => {
    // Antes: "(UTC)" sem outro fuso era lido como comentário e a hora ficava como de São
    // Paulo (3 ou 4 h fora); "(BRT)" mostrava uma data onde o PHP devolve false.
    const b = '21 Nov 2026 00:30:00 ';
    compararDatas([
      `${b}(UTC)`,
      `${b}(CET)`,
      `${b}(BRT)`,
      ...[
        '(utc)',
        '(UTC',
        'UTC)',
        '( UTC )',
        '(UTC) ',
        '(Z)',
        '(J)',
        '(EST)',
        '(GMT)',
        '(x)',
        '(A)',
        '(MSK)',
        '(WIB)',
        '(WITA)',
        '(CHST)',
        '(PDT)',
        '(BRST)',
        '(UT)',
        '(EST5EDT)',
        '(CET',
        '()',
        '(abcdefg)',
        '(GMT+1)',
        '(Coordinated Universal Time)',
        '(America/Sao_Paulo)',
        '(UTC) (CET)',
        '(UTC) +0100',
        '(UTC)x',
        '(UTC)(CET)',
        '((EST))',
        '(+0100)',
        '+0000 (CET)',
        'GMT (CET)',
        'CET (UTC)',
        'CEST(UTC)',
        '+0000 +2500',
        '+0000 +99',
        '+0000 +12345',
        '+0000 +01:00',
        '+0000 GMT+1',
        '(UTC) -0300',
        'UTC +0100',
        '+0000 Japan',
        '+0000 (abcdefg)',
        '+0000 +0100 (UTC)',
        'UTC CET',
        'UTC CET EST',
        'UTC garbag',
        'UTC garbage',
        '+0000 x y',
        '+01 (CET) x',
        '+0000 +99 x',
        '(GMT)+0100',
        'GMT +0100',
        'gmt+0100',
        'Gmt+0100',
        'GMT+01:00',
        'GMT+01:00 (CET)',
        '+01:00 (CET)',
        '-03 (BRT)',
        '+0000.',
        '+0000,',
        'UTC.',
        ', +0000',
        ' , UTC',
        '+0000 , (UTC)',
        '(UTC),',
        '+0000 (UTC) .',
        '+0000 ..',
        '+0000 ;',
        '+0000 -',
        '+ 0000',
        '+0000 (',
        '+0000 )',
        '+0000 ()',
        'EST)',
        '(EST',
        'UTC\t',
        'CET5',
        'Iceland',
        '+0000 Iceland',
        'utc (Japan)',
      ].map((z) => `${b}${z}`),
      '21 Nov 2026 00:30:00(UTC)',
      '21 Nov 2026 00:30:00  (UTC)',
      '21 Nov 2026 00:30:00\t(UTC)',
      '21 Nov 2026 00:30 (CEST)',
      '21 Nov 2026 (UTC)',
      '2026-11-21 00:30:00 (UTC)',
      '2026-11-21T00:30:00 (UTC)',
      '21 Nov 2026 3:30 PM (UTC)',
      '21 Nov 2026 15:30:00\t+0000\t(UTC)',
      '21 Nov 2026 15:30:00 +0000 (UTC),',
      '21 Nov 2026 15:30:00 ,+0000',
      '21 Nov 2026 15:30:00 .(UTC)',
      '21 Nov 2026 15:30 (UTC).',
      '21 Nov 2026 15:30:00 (z)',
    ]);
  });

  it('revisão 3: minutos e segundos de um dígito (com AM/PM, o PHP quer dois)', () => {
    compararDatas([
      '21 Nov 2026 15:3 +0000',
      '21 Nov 2026 15:3:5 +0000',
      '21 Nov 2026 15.3 +0000',
      '21 Nov 2026 15:03:5',
      '21 Nov 2026 5:3',
      '21 Nov 2026 15:30:5.5 +0000',
      '21 Nov 2026 15:3 PM',
      '21 Nov 2026 3:3 PM +0000',
      '21 Nov 2026 3:30:5 PM +0000',
      '21 Nov 2026 3:30:05 PM +0000',
      '21 Nov 2026 3.30 PM',
      '21 Nov 2026 15:3:05 +0000',
      '21 Nov 2026 T15:3 +0000',
      '21 Nov 2026 15:3 (UTC)',
      '21 Nov 2026 15:3 UTC CET',
      '2026-11-21T15:3:00',
      '2026-11-21T15:3:5Z',
      '2026-11-21 15:3',
      '21 Nov 2026 15:60',
      '21 Nov 2026 15:6:60',
      '21 Nov 2026 15:6:61',
      '21 Nov 2026 15.3.5',
      '21 Nov 2026 15:75 +0000',
    ]);
  });

  it('cada abreviação de fuso (e as letras militares) com o deslocamento do PHP', () => {
    const nomes = [
      ...'acdt acst addt adt aedt aest ahdt ahst akdt akst amt apt ast awdt awst awt bdst bdt bmt bst cast cat cddt cdt cemt cest cet cmt cpt cst cwt chst dmt eat eddt edt eest eet emt ept est ewt ffmt fmt gdt gmt gst hdt hkst hkt hmt hpt hst hwt iddt idt imt ist jdt jmt jst kdt kmt kst lst mddt mdst mdt mest met mmt mpt msd msk mst mwt nddt ndt npt nst nwt nzdt nzmt nzst pddt pdt pkst pkt plmt pmt ppmt ppt pst pwt qmt rmt sast sdmt sjmt smt sst tbmt tmt uct utc wast wat wemt west wet wib wita wit wmt yddt ydt ypt yst ywt'.split(
        ' ',
      ),
      ...'abcdefghijklmnopqrstuvwxyz'.split(''),
      'brt',
      'brst',
      'ut',
      'xyz',
    ];
    compararDatas(
      nomes.flatMap((z) => [`16 Dec 2026 15:30:00 ${z.toUpperCase()}`, `16 Jan 2015 09:05 ${z}`]),
    );
  });

  it('XMS39: o que o strtotime ainda lê e o app deixa vazio (e só isso)', () => {
    const casos = [
      // a hora sem minutos, com AM/PM
      '16 Dec 2026 3 PM +0000',
      '16 Dec 2026 11 am',
      // o dia da semana com espaço antes da vírgula: o preg do PHP não o tira, e o strtotime
      // empurra a data para aquele dia da semana (o defeito que o próprio Mime.php descreve)
      'Wed , 16 Dec 2026 10:00 +0000',
      'Fri , 17 Sept 2014 13:52:45',
      // o nome de um fuso do banco de dados (até 6 letras, fora da tabela de abreviações)
      '21 Nov 2026 00:30:00 Japan',
      '21 Nov 2026 00:30:00 (Zulu)',
      '21 Nov 2026 00:30:00 NZ',
    ];
    const r = php<string>(casos.map((cru) => ({ tipo: 'mime_data', cru })));
    // Os nomes do banco de fusos ("Japan", "Zulu", "NZ") são ligações antigas do tzdata:
    // o PHP só os lê se o banco de fusos dele as tiver (o timezonedb embutido do 8.4 tem;
    // o 8.3 do contêiner usa o tzdata do sistema, que no Ubuntu 24.04 as deixou no
    // pacote tzdata-legacy). A expectativa vem do próprio PHP que roda o teste.
    const conhece = execFileSync(
      process.env.PHP_BIN ?? 'php',
      ['-r', 'foreach (["Japan","Zulu","NZ"] as $z) echo @timezone_open($z) ? 1 : 0;'],
      { encoding: 'utf8' },
    );
    const peloBanco = (i: number, data: string) => (conhece[i] === '1' ? data : '');
    expect(r).toEqual([
      '2026-12-16 12:00:00',
      '2026-12-16 11:00:00',
      '2026-12-16 07:00:00',
      '2014-09-19 13:52:45',
      peloBanco(0, '2026-11-20 12:30:00'),
      peloBanco(1, '2026-11-20 21:30:00'),
      peloBanco(2, '2026-11-20 08:30:00'),
    ]);
    expect(casos.map(dataDoCabecalho)).toEqual(casos.map(() => ''));
  });

  it('o horário de verão histórico de São Paulo: as trocas de 1985 a 2019 e 2 000 datas sorteadas', () => {
    const casos: string[] = [];
    for (let ano = 1985; ano <= 2019; ano++) {
      for (const mes of [1, 2, 9, 10, 11]) {
        for (let dia = 1; dia <= 28; dia += 3) {
          for (const hora of ['01:30', '02:30', '23:30']) {
            casos.push(`${dia} ${MESES[mes]} ${ano} ${hora}:00 +0000`);
            casos.push(`${ano}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')} ${hora}`);
          }
        }
      }
    }
    const s = sorteador(20261227);
    for (let i = 0; i < 2000; i++) {
      const ano = 1975 + Math.floor(s() * 60);
      const dia = 1 + Math.floor(s() * 28);
      const mes = Math.floor(s() * 12);
      const h = String(Math.floor(s() * 24)).padStart(2, '0');
      const m = String(Math.floor(s() * 60)).padStart(2, '0');
      const sinal = s() < 0.5 ? '-' : '+';
      const abrev = escolher(s, [
        'GMT',
        'UTC',
        'EST',
        'PDT',
        'CET',
        'CEST',
        'JST',
        'BST',
        'IST',
        'AEST',
        'Z',
        'BRT',
        'x',
      ]);
      const zona = escolher(s, [
        `${sinal}${String(Math.floor(s() * 13)).padStart(2, '0')}${escolher(s, ['00', '30', '45'])}`,
        escolher(s, ['GMT', 'UTC', 'EST', 'PDT', 'CET', 'CEST', 'JST', 'BST', 'IST', 'AEST', 'Z', '']),
        `${sinal}0300 (BRT)`,
        // revisão 3: o fuso só entre parênteses, os dois fusos e o "GMT+hh:mm"
        `(${abrev})`,
        `${escolher(s, ['GMT', 'UTC', 'CET', 'cet'])} (${abrev})`,
        `GMT${sinal}${String(Math.floor(s() * 13)).padStart(2, '0')}:${escolher(s, ['00', '30'])}`,
      ]);
      const semana = s() < 0.5 ? `${escolher(s, DIAS)}, ` : '';
      casos.push(`${semana}${dia} ${MESES[mes]} ${ano} ${h}:${m}:00 ${zona}`.trim());
      // revisão 3: o minuto e o segundo de um dígito
      casos.push(
        `${dia} ${MESES[mes]} ${ano} ${Number(h)}:${Number(m)}:${Math.floor(s() * 10)} ${zona}`.trim(),
      );
    }
    compararDatas(casos);
  });
});

describe('fid2-06: Mime::htmlParaTexto = htmlParaTexto (o \\s do PCRE sem /u)', () => {
  it('espaço Unicode dentro do <br> não vira quebra (o PHP não reconhece a tag)', () => {
    const casos = [
      'a<br\u00a0/>b',
      'a<br\u3000>b',
      'a<br />b',
      'a<br\t/>b',
      'a<br\x0B>b',
      'a<BR\f/>b',
      'a<br\u2028>b',
      'a<br\u200b>b',
      'a<br\ufeff/>b',
      '<p>um</p>\u00a0<p>dois</p>',
      '<ul><li>x</li><li\u00a0class="y">z</li></ul>',
      '<style\u00a0>p{}</style>texto',
    ];
    const s = sorteador(26);
    const espacos = [' ', '\t', '\n', '\r', '\x0B', '\f', '\u00a0', '\u3000', '\u2003', '\u202f', '\u1680'];
    for (let i = 0; i < 300; i++) {
      casos.push(
        `a<br${escolher(s, espacos)}${s() < 0.5 ? '/' : ''}>b${escolher(s, espacos)}c<br${escolher(s, espacos)}>`,
      );
    }
    const r = php<string>(casos.map((html) => ({ tipo: 'html_texto', html })));
    expect(casos.map(htmlParaTexto)).toEqual(r);
    expect(r.slice(0, 3)).toEqual(['ab', 'ab', 'a\nb']);
  });
});

describe('fid2-07: assunto da lista e tamanho do anexo como o PHP', () => {
  it("assunto '0' (ou que decodifica para '0') vira '(sem assunto)', como o ?: do PHP", () => {
    const casos = [
      '0',
      '',
      ' ',
      '00',
      'x',
      '=?UTF-8?B?MA==?=',
      '=?ISO-8859-1?Q?0?=',
      '0.0',
      'Relat=?ISO-8859-1?Q?=F3?=rio',
    ];
    const r = php<string>(casos.map((cru) => ({ tipo: 'assunto_lista', cru })));
    expect(casos.map(assuntoDaLista)).toEqual(r);
    expect(assuntoDaLista('0')).toBe('(sem assunto)');
  });

  it('HealthCheck::bytes = bytesComoPhp (separador de milhar, uma casa, TB)', () => {
    const casos = [0, 1, 999, 1000, 1023, 1024, 1048000, 1596981248, 2304, 1048576 * 1023.95, 2 ** 40 * 1500];
    const s = sorteador(7);
    for (let i = 0; i < 3000; i++) casos.push(Math.floor(s() ** 3 * 2 ** 42));
    const inteiros = casos.map((n) => Math.floor(n));
    const r = php<string>(inteiros.map((n) => ({ tipo: 'bytes', n })));
    expect(inteiros.map(Meu.bytesComoPhp)).toEqual(r);
    expect(r.slice(3, 4)).toEqual(['1.000 B']);
  });
});
