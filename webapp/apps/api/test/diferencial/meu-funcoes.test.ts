/**
 * Diferencial das funções do Meu espaço e do Assistente contra o PHP de
 * verdade (docs/porte-meu-espaco.md §7.1): mesmas entradas no código do PHP
 * (test/diferencial/php/meu.php) e no porte.
 *
 *  - meu_campos_do_post × normalizarCampos; meu_valida_resposta ×
 *    conferirRespostaMeu (cada tipo, bordas de número e de opção);
 *  - meu_prazo_estado, meu_data_extenso, meu_email_assunto_resposta,
 *    meu_email_citar, Tokens::color (a cor do compromisso);
 *  - Assistente::marcasSensiveis: corpus fixo e gerador aleatório com
 *    acentos, dígitos e separadores;
 *  - o custo: a lista de modelos do PHP é lida EM TEMPO DE EXECUÇÃO e só os
 *    preços saem do harness (nenhum identificador de modelo vai a arquivo,
 *    saída ou instantâneo); o custo de cada par de tokens é comparado com
 *    custoMilicentavos;
 *  - Mime::mensagem × lerMensagem num corpus sintético;
 *  - a chave da API cifrada pelo app abre no PHP e a do PHP abre no app
 *    (MS132, os dois sentidos).
 */
import { describe, expect, it } from 'vitest';
import { Aparencia, Meu } from '@unificar/shared';
import { lerMensagem } from '../../src/modulos/meu/email/mime';
import { cifrarSegredo, revelarSegredo } from '../../src/nucleo/email/segredo';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { consultarPhp } from '../apoio/php';
import { APP_KEY_TESTE, escolher, sorteador } from '../apoio/nucleo';

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), 'php/meu.php');
const php = <T>(consultas: ({ tipo: string } & Record<string, unknown>)[]) =>
  consultarPhp<T>(consultas, HARNESS);

describe('formulários: construtor e respostas', () => {
  it('meu_campos_do_post = normalizarCampos (tipos, opções, corte, ajuda, linha em branco)', () => {
    const casos: unknown[][] = [
      [{ rotulo: '  Nome  ', tipo: 'text', obrigatorio: '1', ajuda: '  dica ' }],
      [
        { rotulo: '', tipo: 'text' },
        { rotulo: 'Nota', tipo: 'rating' },
      ],
      [{ rotulo: 'Escolha', tipo: 'choice', opcoes: 'a\n b \n\nc/d\ná' }],
      [{ rotulo: 'Múltipla sem opção', tipo: 'multiple', opcoes: '\n  \n' }],
      [
        { rotulo: 'Tipo estranho', tipo: 'escala' },
        { rotulo: 'Número', tipo: 'number', obrigatorio: '' },
      ],
      [{ rotulo: 'x'.repeat(600), tipo: 'textarea', ajuda: 'y'.repeat(300) }],
      [{ rotulo: 'Opção longa', tipo: 'choice', opcoes: `${'o'.repeat(250)}\n"aspas" e \\barra` }],
      [
        { rotulo: 'Data', tipo: 'date', obrigatorio: 'on' },
        { rotulo: 'Repetidas', tipo: 'choice', opcoes: 'a\na' },
      ],
    ];
    const r = php<unknown[]>(casos.map((c) => ({ tipo: 'campos_do_post', post: { campos: c } })));
    casos.forEach((c, i) => expect(Meu.normalizarCampos(c), JSON.stringify(c).slice(0, 80)).toEqual(r[i]));
  });

  it('meu_valida_resposta = conferirRespostaMeu (cada tipo, bordas)', () => {
    const ops = JSON.stringify(['Sim', 'Não', 'Talvez']);
    const casos: { campo: { tipo: string; opcoes: string | null }; bruto: unknown }[] = [];
    for (const bruto of [
      '',
      '  ',
      '12abc',
      '0',
      '7',
      '-3',
      '3.7',
      ' 4 ',
      'abc',
      '2147483647',
      '9999999999',
    ]) {
      casos.push({ campo: { tipo: 'rating', opcoes: null }, bruto });
      casos.push({ campo: { tipo: 'number', opcoes: null }, bruto });
    }
    for (const bruto of ['Sim', 'sim', 'Outra', '', 'Não'])
      casos.push({ campo: { tipo: 'choice', opcoes: ops }, bruto });
    for (const bruto of [['Sim', 'Talvez'], ['Outra'], [], ['Não', 'Não'], 'Sim', ['', 'Sim']])
      casos.push({ campo: { tipo: 'multiple', opcoes: ops }, bruto });
    for (const bruto of ['  texto  ', '', 'linha 1\nlinha 2', 'x'.repeat(70_000)])
      for (const tipo of ['text', 'textarea']) casos.push({ campo: { tipo, opcoes: null }, bruto });
    for (const bruto of ['2026-02-29', '2028-02-29', '31/12/2026', '', '2026-12-31'])
      casos.push({ campo: { tipo: 'date', opcoes: null }, bruto });
    const r = php<unknown>(casos.map((c) => ({ tipo: 'valida_resposta', campo: c.campo, bruto: c.bruto })));
    // XMS4 (PDMS14): número fora do INT do banco — o PHP o aceitava e o INSERT falhava; o app o recusa.
    const comXms4 = (v: unknown) =>
      Array.isArray(v) && typeof v[0] === 'number' && Math.abs(v[0]) > 2_147_483_647 ? null : v;
    // XMS3 (PDMS13): a data da resposta só como AAAA-MM-DD de calendário real (o strtotime do PHP
    // rolava 29/02 de ano comum para 01/03); fora disso, o app trata como não respondida.
    const calendario = (v: unknown) => {
      const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
      if (!m) return false;
      const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
      return d.toISOString().slice(0, 10) === (v as string).trim();
    };
    const comXms3 = (c: (typeof casos)[number], v: unknown) =>
      c.campo.tipo === 'date' && Array.isArray(v) && !calendario(c.bruto) ? null : v;
    casos.forEach((c, i) =>
      expect(
        Meu.conferirRespostaMeu(c.campo, c.bruto),
        `${c.campo.tipo} ${JSON.stringify(c.bruto).slice(0, 40)}`,
      ).toEqual(comXms3(c, comXms4(r[i]))),
    );
    expect(r[casos.findIndex((c) => c.campo.tipo === 'date' && c.bruto === '2026-02-29')]).toEqual([
      null,
      '2026-03-01',
    ]);
    expect(r[casos.findIndex((c) => c.campo.tipo === 'number' && c.bruto === '9999999999')]).toEqual([
      9999999999,
      '9999999999',
    ]);
  });
});

describe('datas, e-mail e cor', () => {
  it('meu_prazo_estado e meu_data_extenso', () => {
    const hojeIso = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
    const dia = (n: number) =>
      new Date(Date.parse(`${hojeIso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const prazos = [null, '', dia(-1), dia(0), dia(1), dia(3), dia(4), dia(400)];
    const r = php<{ hoje: string; estado: string }>(prazos.map((prazo) => ({ tipo: 'prazo_estado', prazo })));
    prazos.forEach((p, i) => expect(Meu.estadoDoPrazo(p, r[i]!.hoje), String(p)).toBe(r[i]!.estado));
    const dias = ['2026-12-16', '2026-01-01', '2028-02-29', '2027-09-05', '1999-12-31'];
    const e = php<string>(dias.map((d) => ({ tipo: 'data_extenso', dia: d })));
    dias.forEach((d, i) => expect(Meu.dataPorExtenso(d), d).toBe(e[i]));
  });

  it('fid1-02: lembrete_em e o fim do plantão = as contas de data do PHP, inclusive nos dias de troca do horário de verão', () => {
    // Todos os dias de outubro, novembro, fevereiro e março de 1985 a 2019 (as trocas do horário de
    // verão de São Paulo), com horas perto da meia-noite, e um sorteio de datas de 1900 a 2100.
    const horas = [
      '00:00',
      '00:10',
      '00:30',
      '00:59',
      '01:00',
      '01:10',
      '10:00',
      '22:30',
      '23:00',
      '23:30',
      '23:59',
    ];
    const minutos = [10, 30, 60, 1440];
    const casos: { dia: string; ini: string; fim: string; lemb: number }[] = [];
    const p2 = (n: number) => String(n).padStart(2, '0');
    for (let ano = 1985; ano <= 2019; ano++) {
      for (const mes of [2, 3, 10, 11]) {
        const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
        for (let d = 1; d <= ultimo; d++) {
          const dia = `${ano}-${p2(mes)}-${p2(d)}`;
          const ini = horas[(ano + mes + d) % horas.length]!;
          casos.push({ dia, ini, fim: horas[(d * 7) % horas.length]!, lemb: minutos[d % minutos.length]! });
          casos.push({ dia, ini: '00:30', fim: '00:10', lemb: 60 });
          casos.push({ dia, ini: '23:30', fim: '00:30', lemb: 1440 });
        }
      }
    }
    const r = sorteador(20261227);
    for (let i = 0; i < 3000; i++) {
      const ano = 1900 + Math.floor(r() * 201);
      const mes = 1 + Math.floor(r() * 12);
      const d = 1 + Math.floor(r() * new Date(Date.UTC(ano, mes, 0)).getUTCDate());
      casos.push({
        dia: `${ano}-${p2(mes)}-${p2(d)}`,
        ini: escolher(r, horas),
        fim: escolher(r, horas),
        lemb: escolher(r, minutos),
      });
    }
    const [doPhp] = php<{ fuso: string; r: [string, string][] }>([
      {
        tipo: 'agenda_datas',
        casos: casos.map((c) => [`${c.dia} ${c.ini}:00`, c.lemb, `${c.dia} ${c.fim}:00`]),
      },
    ]);
    expect(doPhp!.fuso).toBe(Meu.FUSO_MEU);
    const diferentes: string[] = [];
    casos.forEach((c, i) => {
      const n = Meu.normalizarEvento({
        titulo: 'Compromisso fictício',
        dia: c.dia,
        dia_inteiro: false,
        hora_inicio: c.ini,
        hora_fim: c.fim,
        local: '',
        cor: '',
        descricao: '',
        lembrete_min: String(c.lemb),
      });
      if (!n.ok) throw new Error(`recusado: ${c.dia}`);
      const [lembPhp, diaSeguintePhp] = doPhp!.r[i]!;
      if (n.valores.lembreteEm !== lembPhp)
        diferentes.push(`lembrete ${c.dia} ${c.ini} −${c.lemb}: ${n.valores.lembreteEm} ≠ ${lembPhp}`);
      if (c.fim <= c.ini && n.valores.fim !== diaSeguintePhp)
        diferentes.push(`plantão ${c.dia} ${c.fim}: ${n.valores.fim} ≠ ${diaSeguintePhp}`);
    });
    expect(diferentes.slice(0, 10)).toEqual([]);
    expect(casos.length).toBeGreaterThan(15_000);
  });

  it('meu_email_assunto_resposta e meu_email_citar', () => {
    const assuntos = [
      'Relatório',
      'RE: Re: reunião',
      ' Fwd:  Plano ',
      'ENC: aviso',
      'res:x',
      'rv : y',
      'Resultado',
      'á'.repeat(200),
    ];
    const r = php<string>(assuntos.map((assunto) => ({ tipo: 'assunto_resposta', assunto })));
    assuntos.forEach((a, i) => expect(Meu.assuntoDeResposta(a), a).toBe(r[i]));
    const msgs = [
      {
        data: '2026-12-16 15:30:00',
        de: { nome: 'Ana Fictícia', email: 'ana@example.com' },
        texto: ' linha 1\r\nlinha 2\rlinha 3 ',
      },
      {
        data: '',
        de: { nome: '', email: 'bia@example.com' },
        texto: Array.from({ length: 45 }, (_, k) => `l${k}`).join('\n'),
      },
    ];
    const c = php<string>(msgs.map((msg) => ({ tipo: 'citar', msg })));
    msgs.forEach((m, i) => {
      const quando = m.data
        ? `${m.data.slice(8, 10)}/${m.data.slice(5, 7)}/${m.data.slice(0, 4)} às ${m.data.slice(11, 16)}`
        : '';
      expect(Meu.citarMensagem(quando, m.de.nome || m.de.email, m.texto)).toBe(c[i]);
    });
  });

  it('Tokens::color (a cor do compromisso)', () => {
    const valores = [
      '#ABCDEF',
      'abc',
      '#abc',
      'red',
      '',
      '#12345',
      '#1234567',
      ' #00ff00 ',
      'rgb(1,2,3)',
      '#GGGGGG',
    ];
    const r = php<string>(valores.map((valor) => ({ tipo: 'cor', valor })));
    valores.forEach((v, i) => expect(Aparencia.cor(v, ''), v).toBe(r[i]));
  });
});

describe('Assistente', () => {
  it('marcasSensiveis: corpus fixo e gerador aleatório (acentos, dígitos, separadores)', () => {
    const fixos = [
      '000.000.012-34',
      'cpf 00000001234 aqui',
      '000000012345',
      '123456789012345',
      '1234567890123456',
      'O PACIENTE do leito 3',
      'pacientes',
      'Prontuário e prontuario',
      'cid-10 e CID 10 e cid10',
      'diagnóstico',
      'internação',
      'internacao',
      'paciente_x',
      'xpaciente',
      'Ação: ÁPACIENTE',
      'paciente-1',
      '',
    ];
    const r = sorteador(20261226);
    const pedacos = [
      'paciente',
      'leito',
      'CID-10',
      'diagnostico',
      'á',
      'ç',
      'Ü',
      ' ',
      '-',
      '.',
      '_',
      '/',
      '\n',
      '0',
      '9',
      '000',
      '00000001291',
      '123456789012345',
      'ão',
      'x',
    ];
    const aleatorios = Array.from({ length: 300 }, () =>
      Array.from({ length: 1 + Math.floor(r() * 8) }, () => escolher(r, pedacos)).join(''),
    );
    const todos = [...fixos, ...aleatorios];
    const p = php<string[]>(todos.map((texto) => ({ tipo: 'marcas', texto })));
    todos.forEach((t, i) => expect(Meu.marcasSensiveis(t), JSON.stringify(t)).toEqual(p[i]));
  });

  it('custo: a conta do PHP com a lista lida em tempo de execução (só preços; nenhum identificador sai do PHP)', () => {
    const pares: [number, number][] = [
      [0, 0],
      [1, 0],
      [0, 1],
      [499, 0],
      [500, 500],
      [1500, 1500],
      [1_000_000, 0],
      [0, 1_000_000],
      [3, 7],
      [333, 1],
    ];
    const [lista] = php<{ entrada: number; saida: number; custos: number[] }[]>([{ tipo: 'custos', pares }]);
    expect(lista!.length).toBeGreaterThan(0);
    lista!.forEach((m, k) =>
      pares.forEach(([a, b], j) =>
        expect(
          Meu.custoMilicentavos({ entrada: m.entrada, saida: m.saida }, a, b),
          `posição ${k}, ${a}/${b}`,
        ).toBe(m.custos[j]),
      ),
    );
  });

  it('a chave cifrada pelo app abre no PHP, e a do PHP abre no app (MS132)', () => {
    const chave = 'chave-api-ficticia-diferencial';
    const doPhp = php<string>([{ tipo: 'ia_cifrar', claro: chave }])[0]!;
    expect(doPhp.startsWith('v1:')).toBe(true);
    expect(revelarSegredo(doPhp, APP_KEY_TESTE)).toBe(chave);
    const doApp = cifrarSegredo(chave, APP_KEY_TESTE);
    expect(revelarSegredo(doApp, APP_KEY_TESTE)).toBe(chave);
  });
});

describe('MIME: Mime::mensagem = lerMensagem', () => {
  const corpus: string[] = [
    'From: Ana <ana@example.com>\r\nTo: bia@example.com\r\nSubject: Simples\r\nDate: Mon, 14 Dec 2026 08:00:00 -0300\r\nMessage-ID: <abc@example.com>\r\n\r\ncorpo simples',
    [
      'From: =?UTF-8?B?Sm/Do28gRmljdMOtY2lv?= <joao@example.com>',
      'Subject: =?ISO-8859-1?Q?Relat=F3rio_mensal?=',
      'Date: Wed, 16 Dec 2026 15:30:00 +0000',
      'Content-Type: multipart/mixed; boundary="b1"',
      '',
      'preâmbulo',
      '--b1',
      'Content-Type: multipart/alternative; boundary=b2',
      '',
      '--b2',
      'Content-Type: text/plain; charset=iso-8859-1',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Ol=E1, tudo bem?=',
      ' continua',
      '--b2',
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('<p>Olá <b>mundo</b></p>').toString('base64'),
      '--b2--',
      '--b1',
      'Content-Type: application/octet-stream; name="=?UTF-8?Q?relat=C3=B3rio.bin?="',
      'Content-Disposition: attachment; filename="relatorio.bin"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from([0, 1, 2, 3, 4, 5, 250]).toString('base64'),
      '--b1--',
      'epílogo',
    ].join('\r\n'),
    'From: x@example.com\r\nSubject: =?windows-1252?Q?Pre=E7o?=\r\nContent-Type: text/html; charset=charset-desconhecido\r\n\r\n<div>só&nbsp;HTML<br>linha</div><style>p{}</style>',
    'From: "Nome, Com Vírgula" <nome@example.com>\r\nSubject: sem data\r\nDate: data inválida\r\n\r\nx',
    'Subject: dobrado\r\n  em duas linhas\r\nContent-Type: text/plain; charset="utf-8"\r\n\r\nã',
  ];

  it('cabeçalhos, texto, HTML e anexos iguais em cada mensagem do corpus', () => {
    const r = php<{
      de: { nome: string; email: string };
      para: string;
      assunto: string;
      data: string;
      message_id: string;
      texto: string;
      html: string;
      anexos: { nome: string; tipo: string; bytes: number }[];
    }>(corpus.map((b) => ({ tipo: 'mime', bruto64: Buffer.from(b, 'utf8').toString('base64') })));
    corpus.forEach((b, i) => {
      const meu = lerMensagem(Buffer.from(b, 'utf8').toString('latin1'));
      const p = r[i]!;
      // XMS21 (PDMS19): bytes de 8 bits crus num cabeçalho (UTF-8 sem =?…?=, RFC 6532) — o
      // iconv_mime_decode do PHP os descarta ("Vírgula" → "Vrgula"); o app os lê como UTF-8.
      const esperado = i === 3 ? { ...p, de: { ...p.de, nome: 'Nome, Com Vírgula' } } : p;
      expect({ ...meu, message_id: meu.messageId, messageId: undefined }, `mensagem ${i}`).toEqual({
        ...esperado,
        messageId: undefined,
      });
    });
    expect(r[3]!.de.nome).toBe('Nome, Com Vrgula');
  });
});
