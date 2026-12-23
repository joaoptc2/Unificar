/**
 * Diferenciais do E-MAIL do núcleo contra o PHP (docs/porte-nucleo.md §7.1;
 * NC19–NC29): o filtro de endereço, a cifra das senhas nos DOIS sentidos, a
 * versão em texto, o cabeçalho codificado, a normalização e a casca byte a
 * byte, e o envio SMTP — cada roteiro do SMTP de teste contra o
 * Mailer::sendDetailed do PHP e contra o cliente do Node: mesmo ok, código,
 * erro, caminho, etapas, transcrição, os mesmos comandos no servidor e a
 * mesma mensagem (trocando só Date, Message-ID e a fronteira, com as partes
 * decodificadas: o Node manda quoted-printable, o PHP "8bit" — PDN11).
 *
 * Nunca um SMTP real: o servidor falso escuta em 127.0.0.1 e o certificado é
 * gerado na hora (test/apoio/smtpFalso.ts).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../src/config';
import { aplicarCasca, contextoDaCasca, normalizarCampoCasca } from '../../src/nucleo/email/casca';
import { ehEmail, emailValidoPhp, limpar, ocultarSegredos } from '../../src/nucleo/email/enderecos';
import { enviarEmail } from '../../src/nucleo/email/envio';
import { codificarCabecalho, htmlParaTexto } from '../../src/nucleo/email/mensagem';
import { cifrarSegredo, revelarSegredo, segredoIlegivel } from '../../src/nucleo/email/segredo';
import { configDeTeste } from '../apoio/ambiente';
import { CONFIG_PHP } from '../apoio/servidorPhp';
import {
  APP_KEY_TESTE,
  apagarSettings,
  consultarNucleoPhp,
  consultarNucleoPhpAssincrono,
  definirSettings,
  escolher,
  normalizarMensagemSmtp,
  sorteador,
} from '../apoio/nucleo';
import {
  apagarCertificado,
  gerarCertificado,
  SmtpFalso,
  type Certificado,
  type Roteiro,
} from '../apoio/smtpFalso';

let config: Config;
let banco: Banco;
let cert: Certificado | null = null;
let certSoDeNome: Certificado | null = null;

beforeAll(() => {
  config = configDeTeste({ APP_KEY: APP_KEY_TESTE });
  banco = criarBanco({
    socketPath: config.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
  });
  cert = gerarCertificado();
  certSoDeNome = gerarCertificado('DNS:localhost');
});

afterAll(async () => {
  await apagarSettings(banco.db, 'mail.', 'brand.name', 'brand.primary', 'brand.logo', 'org_name');
  await banco.encerrar();
  apagarCertificado(cert);
  apagarCertificado(certSoDeNome);
});

// ---------------------------------------------------------------------------
// Endereços e higiene (NC19)
// ---------------------------------------------------------------------------

const ENDERECOS = [
  'pessoa@example.com',
  'Pessoa.Ficticia+tag@example.com',
  'a@b.co',
  'a@b',
  'a@localhost',
  'sem-arroba.example.com',
  '@example.com',
  'pessoa@',
  'pessoa@@example.com',
  'pes soa@example.com',
  '"pes soa"@example.com',
  '"a\\"b"@example.com',
  'pessoa.@example.com',
  '.pessoa@example.com',
  'pe..ssoa@example.com',
  'pessoa@exa_mple.com',
  'pessoa@-example.com',
  'pessoa@example-.com',
  'pessoa@xn--exmple-cua.com',
  'pessoa@example.c0m',
  'pessoa@example.123',
  'pessoa@[127.0.0.1]',
  'pessoa@[IPv6:2001:db8::1]',
  'pessoa@[300.0.0.1]',
  'joão@example.com',
  'pessoa@exámple.com',
  `${'a'.repeat(64)}@example.com`,
  `${'a'.repeat(65)}@example.com`,
  `pessoa@${'b'.repeat(63)}.com`,
  `pessoa@${'b'.repeat(64)}.com`,
  `${'a'.repeat(60)}@${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.com`,
  `${'a'.repeat(64)}@${Array.from({ length: 5 }, () => 'b'.repeat(60)).join('.')}.com`,
  'pessoa@example.com\n',
  'pessoa@example.com\r\nBcc: x@example.com',
  'pessoa\0@example.com',
  ' pessoa@example.com',
  'pessoa@example.com ',
  'PESSOA@EXAMPLE.COM',
  "o'brien@example.com",
  'a!#$%&*+/=?^_`{|}~-@example.com',
  'pessoa@sub.example.com.br',
  '',
];

describe('endereço de e-mail como o PHP (NC19)', () => {
  it('FILTER_VALIDATE_EMAIL, isEmail e clean iguais aos do PHP', () => {
    const [filtro, isEmail, limpos] = consultarNucleoPhp<unknown[]>([
      { tipo: 'emailValido', valores: ENDERECOS },
      { tipo: 'ehEmail', valores: ENDERECOS },
      { tipo: 'limpar', valores: ENDERECOS },
    ]);
    expect(ENDERECOS.map(emailValidoPhp)).toEqual(filtro);
    expect(ENDERECOS.map(ehEmail)).toEqual(isEmail);
    expect(ENDERECOS.map(limpar)).toEqual(limpos);
  });
});

// ---------------------------------------------------------------------------
// Cifra das senhas, nos dois sentidos (NC29)
// ---------------------------------------------------------------------------

const TEXTOS = [
  '',
  'a',
  'senha-ficticia',
  'Ácentos çãõ é ü',
  'com\0nulo',
  'x'.repeat(4096),
  '🙂 emoji',
  ' espaço ',
];

describe('cifra das senhas compatível com o PHP (NC29)', () => {
  it('cifrado no PHP, decifrado no Node', () => {
    const [cifrados] = consultarNucleoPhp<string[]>([{ tipo: 'cifrar', valores: TEXTOS }]);
    expect(cifrados![0]).toBe('');
    for (let i = 1; i < TEXTOS.length; i++) expect(cifrados![i]).toMatch(/^v1:/);
    expect(cifrados!.map((c) => revelarSegredo(c, APP_KEY_TESTE))).toEqual(TEXTOS);
  });

  it('cifrado no Node, decifrado no PHP', () => {
    const cifrados = TEXTOS.map((t) => cifrarSegredo(t, APP_KEY_TESTE));
    const [revelados] = consultarNucleoPhp<string[]>([{ tipo: 'revelar', valores: cifrados }]);
    expect(revelados!.map((b) => Buffer.from(b, 'base64').toString('utf8'))).toEqual(TEXTOS);
  });

  it('p1:, sem prefixo, chave errada, tag adulterada, base64 inválido e curto: iguais', () => {
    const bom = cifrarSegredo('senha-ficticia', APP_KEY_TESTE);
    const bruto = Buffer.from(bom.slice(3), 'base64');
    const adulterado = Buffer.from(bruto);
    adulterado[14] = adulterado[14]! ^ 0xff;
    const casos = [
      `p1:${Buffer.from('ofuscada').toString('base64')}`,
      'p1:!!!',
      'p1:YWJj=',
      'p1:YW Jj',
      'gravada-antes-do-formato',
      cifrarSegredo('senha-ficticia', 'outra-chave'),
      `v1:${adulterado.toString('base64')}`,
      'v1:%%%%',
      `v1:${Buffer.alloc(28).toString('base64')}`,
      `v1:${bruto.toString('base64').replace(/=+$/, '')}`,
      `v1:${bruto.toString('base64')}==`,
      'v1:',
      bom,
    ];
    const [revelados, ilegiveis] = consultarNucleoPhp<unknown[]>([
      { tipo: 'revelar', valores: casos },
      { tipo: 'ilegivel', valores: casos },
    ]);
    expect(
      casos.map((c) => Buffer.from(revelarSegredo(c, APP_KEY_TESTE), 'utf8').toString('base64')),
    ).toEqual(revelados);
    expect(casos.map((c) => segredoIlegivel(c, APP_KEY_TESTE))).toEqual(ilegiveis);
  });
});

describe('app.key presente e vazia, nula ou ausente no config.php (fid1-04)', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'nucleo-appkey-'));
  const configCom = (nome: string, linha: string) => {
    const arquivo = join(pasta, `${nome}.php`);
    writeFileSync(arquivo, `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n${linha}\nreturn $c;\n`);
    return arquivo;
  };
  afterAll(() => rmSync(pasta, { recursive: true, force: true }));

  const idaEVolta = (config: string, appKey: string) => {
    const [cifradoPhp] = consultarNucleoPhp<string[]>([{ tipo: 'cifrar', valores: ['senha-ficticia'] }], {
      config,
    });
    const doNode = cifrarSegredo('senha-ficticia', appKey);
    const [reveladoPhp] = consultarNucleoPhp<string[]>([{ tipo: 'revelar', valores: [doNode] }], { config });
    return {
      phpParaNode: revelarSegredo(cifradoPhp![0]!, appKey),
      nodeParaPhp: Buffer.from(reveladoPhp![0]!, 'base64').toString('utf8'),
    };
  };

  it('ausente: o APP_KEY vazio e o "sem-chave" explícito leem e gravam como o PHP', () => {
    const ausente = configCom('ausente', "unset($c['app']['key']);");
    expect(idaEVolta(ausente, '')).toEqual({ phpParaNode: 'senha-ficticia', nodeParaPhp: 'senha-ficticia' });
    expect(idaEVolta(ausente, Nucleo.SEGREDO_EMAIL.chaveAusente)).toEqual({
      phpParaNode: 'senha-ficticia',
      nodeParaPhp: 'senha-ficticia',
    });
  });

  it('presente e vazia ou nula: nenhum APP_KEY lê (divergência registrada; em produção a fila recusa o vazio)', () => {
    for (const linha of ["$c['app']['key'] = '';", "$c['app']['key'] = null;"]) {
      const config = configCom(`vazia-${linha.includes('null') ? 'nula' : 'texto'}`, linha);
      for (const appKey of ['', Nucleo.SEGREDO_EMAIL.chaveAusente]) {
        expect(idaEVolta(config, appKey)).toEqual({ phpParaNode: '', nodeParaPhp: '' });
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Versão em texto e cabeçalho codificado (NC24, NC25)
// ---------------------------------------------------------------------------

function corposSorteados(): string[] {
  const r = sorteador(20261212);
  const pecas = [
    '<p>Parágrafo com <strong>negrito</strong> e acentuação.</p>',
    '<a href="https://portal.exemplo.test/x?a=1&amp;b=2">o link</a>',
    '<a href="https://portal.exemplo.test/">https://portal.exemplo.test/</a>',
    "<a href='mailto:pessoa@example.com'>escreva</a>",
    '<a href="">vazio</a>',
    '<a href=" https://exemplo.test/espaco ">  rótulo  </a>',
    '<ul><li>um</li><li>dois &amp; três</li></ul>',
    '<ol><li>primeiro</li></ol>',
    '<table><tr><td>a</td><th>b</th></tr><tr><td>c</td><td>d</td></tr></table>',
    'linha<br>quebra<br/>outra<BR />fim',
    '<div style="display:none;max-height:0">prévia escondida</div>',
    '<div style="display: none">outra prévia</div>',
    '<style>p{color:red}</style><script>alert(1)</script><head><title>x</title></head>',
    '&nbsp;&amp;&lt;&gt;&quot;&#39;&apos;&eacute;&notin;&amp &#128; &#x1F600; &#0; &zwnj; &bogus;',
    '\n.linha com ponto\n..duas\r\n.cr lf\rcr solto',
    '<h1>Título</h1><h6>pequeno</h6>',
    '    muitos     espaços\t\ttabs   \n\n\n\n\nlinhas',
    '<p>emoji 🙂 e “aspas”</p>',
    '<A HREF="https://maiusculo.test">MAIÚSCULO</A>',
    '<li>sem lista',
    'texto puro sem etiqueta',
  ];
  const corpos: string[] = [];
  for (let i = 0; i < 60; i++) {
    const n = 1 + Math.floor(r() * 5);
    corpos.push(Array.from({ length: n }, () => escolher(r, pecas)).join(escolher(r, ['', '\n', ' '])));
  }
  return [...pecas, ...corpos, ''];
}

describe('versão em texto e cabeçalho (NC24, NC25)', () => {
  it('htmlParaTexto igual ao do PHP num corpus sorteado', () => {
    const corpos = corposSorteados();
    const [php] = consultarNucleoPhp<string[]>([{ tipo: 'htmlParaTexto', valores: corpos }]);
    expect(corpos.map(htmlParaTexto)).toEqual(php);
  });

  it('htmlParaTexto igual ao do PHP com HTML malformado, pela varredura linear (seg2-03)', () => {
    const r = sorteador(20261223);
    const pecas = [
      '<a',
      '<A ',
      ' href="',
      " href='",
      'href=',
      '"',
      "'",
      '>',
      '</a>',
      'x ',
      'rótulo',
      '<script>',
      '</script>',
      '<style a>',
      '</STYLE>',
      '<div',
      ' style="display:none"',
      ' display: \t none',
      '</div>',
      '<li',
      '<td',
      '<th ',
      '<br/>',
      '&amp;',
      '\n',
      '<a href="https://exemplo.test/a">',
      '<span title="<a href=\'x ">',
    ];
    const corpos = Array.from({ length: 400 }, () =>
      Array.from({ length: 1 + Math.floor(r() * 14) }, () => escolher(r, pecas)).join(''),
    );
    const [php] = consultarNucleoPhp<string[]>([{ tipo: 'htmlParaTexto', valores: corpos }]);
    expect(corpos.map(htmlParaTexto)).toEqual(php);
  });

  it('encodeHeader igual ao do PHP (acento, emoji, 300 caracteres, CR/LF)', () => {
    const assuntos = [
      'Assunto simples',
      'Documento vencendo — atenção',
      'Emoji 🙂',
      'Ç'.repeat(300),
      'quebra\r\nBcc: x@example.com',
      '  aparado  ',
      '',
      'tab\tdentro',
    ];
    const [php] = consultarNucleoPhp<string[]>([{ tipo: 'codificarCabecalho', valores: assuntos }]);
    expect(assuntos.map(codificarCabecalho)).toEqual(php);
  });
});

// ---------------------------------------------------------------------------
// Casca (NC27, NC28)
// ---------------------------------------------------------------------------

const CAMPOS_CASCA = Object.keys(Nucleo.PADROES_CASCA) as Nucleo.CampoCasca[];

describe('casca do e-mail (NC27, NC28)', () => {
  it('normalize igual ao do PHP (cores, faixas, fontes, assinatura, nota)', () => {
    const valores = [
      '',
      '1',
      '0',
      ' 1 ',
      '#ABC',
      '#aabbcc',
      '#12345',
      'red',
      'expression(alert(1))',
      '320',
      '319',
      '901',
      '640px',
      'abc',
      '1e3',
      '-5',
      '24',
      '25',
      "'Segoe UI', Arial, sans-serif",
      'Comic Sans',
      '<b>Assinatura</b> do RH',
      'x'.repeat(130),
      '<p onclick="x()">Nota <script>y</script><a href="javascript:z">link</a></p>',
      'Ç'.repeat(520),
    ];
    const pares = CAMPOS_CASCA.flatMap((c) => valores.map((v) => [c, v] as const));
    const [php] = consultarNucleoPhp<string[]>([{ tipo: 'normalizarCasca', pares }]);
    expect(pares.map(([c, v]) => normalizarCampoCasca(c, v))).toEqual(php);
  });

  it('wrap byte a byte, sem logo, com settings sorteados (o que a tela grava)', async () => {
    const r = sorteador(1212);
    const cores = ['', '#0d5c8f', '#ffcc00', '#111111', '#fff', '#8a2be2', 'invalida'];
    const fontes = Object.keys(Nucleo.FONTES_CASCA);
    for (let rodada = 0; rodada < 10; rodada++) {
      // O que a tela de Layout grava: os valores já normalizados.
      const cru: Partial<Record<Nucleo.CampoCasca, string>> = {
        enabled: rodada === 9 ? '0' : '1',
        header_bg: escolher(r, cores),
        header_text: escolher(r, cores),
        show_logo: escolher(r, ['0', '1']),
        show_name: escolher(r, ['0', '1']),
        body_bg: escolher(r, cores),
        card_bg: escolher(r, cores),
        text_color: escolher(r, cores),
        link_color: escolher(r, cores),
        font: escolher(r, fontes),
        width: escolher(r, ['320', '640', '900', '700']),
        radius: escolher(r, ['0', '12', '24', '5']),
        signature: escolher(r, ['', 'Equipe do RH', '0', 'Hospital <b>Fictício</b>']),
        footer_note: escolher(r, [
          '',
          'Nota com <a href="https://exemplo.test">link</a>.',
          Nucleo.PADROES_CASCA.footer_note,
        ]),
        footer_extra: escolher(r, ['', '<p>Extra</p>', 'Endereço fictício, 123']),
      };
      const settings: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(cru))
        settings[`mail.layout.${k}`] = normalizarCampoCasca(k as Nucleo.CampoCasca, v);
      if (rodada % 3 === 0) settings['mail.layout.signature'] = null;
      settings['brand.name'] = escolher(r, ['Hospital Fictício', '']);
      settings['org_name'] = escolher(r, ['Organização de Teste', '']);
      settings['brand.primary'] = escolher(r, ['#0d5c8f', '#aa3300', '']);
      settings['brand.logo'] = null;
      await apagarSettings(banco.db, 'mail.layout.');
      await definirSettings(banco.db, settings);

      const pedidos = [
        { assunto: 'Aviso de teste', corpo: '<p>Corpo do aviso.</p>', opcoes: {} },
        { assunto: 'Com <tags> & "aspas"', corpo: '<p>x</p>', opcoes: { preheader: 'Prévia & <b>' } },
        {
          assunto: 'Com botão',
          corpo: '<p>y</p>',
          opcoes: { cta: { label: 'Abrir', url: 'https://portal.exemplo.test/app/x?a=1&b=2' } },
        },
        {
          assunto: 'Urgente',
          corpo: '<p>z</p>',
          opcoes: { accent: escolher(r, ['#dc3545', 'nao-cor', '#abc']) },
        },
        { assunto: 'Documento completo', corpo: '<HTML><body>já pronto</body></HTML>', opcoes: {} },
        { assunto: 'Prévia zero', corpo: '<p>w</p>', opcoes: { preheader: '0' } },
      ];
      const php = consultarNucleoPhp<string>(
        pedidos.map((p) => ({ tipo: 'casca', assunto: p.assunto, corpo: p.corpo, opcoes: p.opcoes })),
      );
      const ctx = await contextoDaCasca(banco.db, config);
      const node = pedidos.map((p) =>
        aplicarCasca(
          p.assunto,
          p.corpo,
          {
            ...('preheader' in p.opcoes ? { previa: p.opcoes.preheader } : {}),
            ...(p.opcoes.cta ? { acao: { rotulo: p.opcoes.cta.label, url: p.opcoes.cta.url } } : {}),
            ...('accent' in p.opcoes ? { destaque: p.opcoes.accent } : {}),
          },
          ctx,
        ),
      );
      expect(node, `rodada ${rodada}`).toEqual(php);
    }
  });

  it('XN8: valor gravado fora da tela sai normalizado (o PHP o colaria cru no style)', async () => {
    await apagarSettings(banco.db, 'mail.layout.');
    await definirSettings(banco.db, {
      'mail.layout.header_bg': 'red;background:url(https://atacante.test/x)',
      'mail.layout.width': '640px;position:fixed',
      'mail.layout.footer_note': '<img src=x onerror=alert(1)>Nota',
      'mail.layout.font': 'x;color:red',
      'brand.logo': null,
    });
    const ctx = await contextoDaCasca(banco.db, config);
    const html = aplicarCasca('Assunto', '<p>c</p>', {}, ctx);
    expect(html).not.toContain('atacante.test');
    expect(html).not.toContain('position:fixed');
    expect(html).not.toContain('onerror');
    expect(html).toContain('width:640px;');
    await apagarSettings(banco.db, 'mail.layout.');
  });

  it('PDN1: o logo sai com o APP_URL uma vez só', async () => {
    await apagarSettings(banco.db, 'mail.layout.');
    await definirSettings(banco.db, { 'brand.logo': 'uploads/branding/logo-ficticio.png' });
    const ctx = await contextoDaCasca(banco.db, config);
    const html = aplicarCasca('Assunto', '<p>c</p>', {}, ctx);
    expect(html).toContain(`<img src="${config.origem}/uploads/branding/logo-ficticio.png"`);
    await definirSettings(banco.db, { 'brand.logo': null });
  });
});

// ---------------------------------------------------------------------------
// Envio SMTP (NC20–NC23) — o mesmo roteiro do SMTP de teste para os dois
// ---------------------------------------------------------------------------

interface ResultadoComparavel {
  ok: boolean;
  caminho: string;
  codigo: string;
  erro: string;
  etapas: string[];
  transcricao: string[];
}

/**
 * O tamanho da mensagem na transcrição ("<mensagem de N bytes>"): o Node
 * manda as partes em quoted-printable (PDN11), então o N é outro; a mensagem
 * em si é comparada decodificada (normalizarMensagemSmtp).
 */
function semTamanhoDaMensagem(transcricao: string[]): string[] {
  return transcricao.map((l) => l.replace(/^C: <mensagem de \d+ bytes>$/, 'C: <mensagem de N bytes>'));
}

async function portaFechada(): Promise<number> {
  return new Promise((ok) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
}

interface CasoSmtp {
  nome: string;
  roteiro: Roteiro;
  settings: Record<string, string>;
  para?: string;
  /** Sem a CA do teste (o certificado não é confiável). */
  semCa?: boolean;
  /** O texto do erro depende da biblioteca TLS (OpenSSL do PHP × Node): compara só o começo. */
  erroPeloComeco?: string;
  /** O certificado do servidor só com DNS:localhost (o host em IP do seg1-04). */
  certificadoSoDeNome?: boolean;
}

const SENHA_SMTP = 'senha-smtp-ficticia';

function casosSmtp(): CasoSmtp[] {
  const base = {
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.encryption': '',
    'mail.user': '',
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Fictício',
    'mail.reply_to': '',
    'mail.ehlo': 'teste.example.com',
    'mail.timeout': '3',
    'mail.fallback_mail': '0',
  };
  const auth = { 'mail.user': 'usuario-smtp', 'mail.host': 'localhost', 'mail.encryption': 'tls' };
  return [
    { nome: 'entrega simples, sem TLS e sem usuário', roteiro: {}, settings: base },
    {
      nome: 'STARTTLS + AUTH LOGIN',
      roteiro: { starttls: true, auth: 'LOGIN PLAIN' },
      settings: { ...base, ...auth },
    },
    { nome: 'só PLAIN', roteiro: { starttls: true, auth: 'PLAIN' }, settings: { ...base, ...auth } },
    {
      nome: 'Reply-To válido',
      roteiro: {},
      settings: { ...base, 'mail.reply_to': 'responder@example.com' },
    },
    {
      nome: 'AUTH ausente com usuário',
      roteiro: { starttls: true, auth: '' },
      settings: { ...base, ...auth },
    },
    {
      nome: 'AUTH só CRAM-MD5',
      roteiro: { starttls: true, auth: 'CRAM-MD5' },
      settings: { ...base, ...auth },
    },
    {
      nome: 'LOGIN recusado',
      roteiro: { starttls: true, respostas: { senha: '535 5.7.8 credenciais recusadas' } },
      settings: { ...base, ...auth },
    },
    {
      nome: 'saudação errada',
      roteiro: { respostas: { saudacao: '554 5.3.2 sem servico' } },
      settings: base,
    },
    { nome: 'EHLO recusado', roteiro: { respostas: { EHLO: '500 5.5.1 nao entendi' } }, settings: base },
    {
      nome: 'STARTTLS recusado',
      roteiro: { starttls: false, respostas: { STARTTLS: '502 5.5.1 sem TLS' } },
      settings: { ...base, 'mail.encryption': 'tls', 'mail.host': 'localhost' },
    },
    {
      nome: 'TLS com certificado não confiável',
      roteiro: { starttls: true },
      settings: { ...base, 'mail.encryption': 'tls', 'mail.host': 'localhost' },
      semCa: true,
      erroPeloComeco: 'O certificado do servidor não pôde ser validado: ',
    },
    {
      // seg1-04: com o host em IP, a identidade é conferida contra o IP (o PHP também recusa).
      nome: 'STARTTLS com host em IP e certificado só de nome',
      roteiro: { starttls: true },
      settings: { ...base, 'mail.encryption': 'tls', 'mail.host': '127.0.0.1' },
      certificadoSoDeNome: true,
      erroPeloComeco: 'O certificado do servidor não pôde ser validado: ',
    },
    {
      nome: 'MAIL recusado',
      roteiro: { respostas: { MAIL: '553 5.1.8 remetente invalido' } },
      settings: base,
    },
    {
      nome: 'RCPT recusado (repete o endereço)',
      roteiro: { porDestinatario: (e) => `550 5.1.1 <${e}>: Recipient address rejected` },
      settings: base,
    },
    { nome: 'DATA recusado', roteiro: { respostas: { DATA: '554 5.5.0 sem dados' } }, settings: base },
    {
      nome: 'mensagem recusada no fim',
      roteiro: { respostas: { FIM: '552 5.3.4 grande demais' } },
      settings: base,
    },
    {
      nome: 'resposta de várias linhas',
      roteiro: { respostas: { RCPT: '250-primeira linha\r\n250-segunda\r\n250 ultima' } },
      settings: base,
    },
    {
      nome: 'conexão derrubada depois do 250 do fim (envio aceito)',
      roteiro: { derrubarDepoisDoFim: true },
      settings: base,
    },
    { nome: 'servidor some no MAIL', roteiro: { respostas: { MAIL: 'derrubar' } }, settings: base },
    {
      nome: 'SSL direto',
      roteiro: { sslDireto: true },
      settings: { ...base, 'mail.encryption': 'ssl', 'mail.host': 'localhost' },
    },
    { nome: 'destino inválido', roteiro: {}, settings: base, para: 'invalido@' },
    { nome: 'envio desligado', roteiro: {}, settings: { ...base, 'mail.enabled': '0' } },
    { nome: 'sem servidor', roteiro: {}, settings: { ...base, 'mail.host': '' } },
    { nome: 'remetente inválido', roteiro: {}, settings: { ...base, 'mail.from': 'remetente-invalido' } },
    { nome: 'DNS', roteiro: {}, settings: { ...base, 'mail.host': 'nao-existe.invalid' } },
  ];
}

describe('envio SMTP: o mesmo roteiro para o PHP e para o Node (NC20–NC23)', () => {
  const DESTINO = 'destinatario.ficticio@example.com';
  const ASSUNTO = 'Aviso fictício — teste ção 🙂';
  const HTML =
    '<p>Olá, este é um aviso fictício.</p>\n.linha começando com ponto\n<ul><li>um</li></ul><a href="https://exemplo.test/a">link</a>';

  async function rodar(caso: CasoSmtp, porta: number): Promise<void> {
    const certDoCaso = caso.certificadoSoDeNome ? certSoDeNome : cert;
    const servidor = await SmtpFalso.iniciar(caso.roteiro, certDoCaso);
    try {
      await apagarSettings(banco.db, 'mail.');
      await definirSettings(banco.db, {
        ...caso.settings,
        'mail.port': String(caso.settings['mail.port'] ?? servidor.porta),
        'mail.pass': cifrarSegredo(SENHA_SMTP, APP_KEY_TESTE),
      });
      if (porta > 0) await definirSettings(banco.db, { 'mail.port': String(porta) });
      const para = caso.para ?? DESTINO;

      const [php] = await consultarNucleoPhpAssincrono<{
        ok: boolean;
        path: string;
        code: string;
        error: string;
        steps: string[];
        transcript: string[];
      }>([{ tipo: 'enviar', para, assunto: ASSUNTO, html: HTML, opcoes: { raw: true } }], {
        argumentos: caso.semCa ? [] : ['-d', `openssl.cafile=${certDoCaso!.caminhoCa}`],
      });
      const comandosPhp = servidor.conexoes.map((c) => [...c]);
      const mensagensPhp = servidor.mensagens.map((m) => ({ ...m, dados: normalizarMensagemSmtp(m.dados) }));
      servidor.limpar();

      const n = await enviarEmail(banco.db, config, para, ASSUNTO, HTML, {
        cru: true,
        transcricao: true,
        ...(caso.semCa ? {} : { ca: certDoCaso!.ca }),
      });
      // O QUIT sai sem esperar resposta: dá tempo de ele chegar ao servidor
      // (o processo do PHP já tinha terminado quando os comandos dele foram lidos).
      await new Promise((ok) => setTimeout(ok, 150));
      const comandosNode = servidor.conexoes.map((c) => [...c]);
      const mensagensNode = servidor.mensagens.map((m) => ({ ...m, dados: normalizarMensagemSmtp(m.dados) }));

      const doPhp: ResultadoComparavel = {
        ok: php!.ok,
        caminho: php!.path,
        codigo: php!.code,
        erro: php!.error,
        etapas: php!.steps,
        transcricao: semTamanhoDaMensagem(php!.transcript),
      };
      const doNode: ResultadoComparavel = {
        ok: n.ok,
        caminho: n.caminho,
        codigo: n.codigo ?? '',
        erro: n.erro,
        etapas: Object.keys(n.etapas),
        transcricao: semTamanhoDaMensagem(n.transcricao),
      };
      if (caso.erroPeloComeco) {
        expect(doPhp.erro.startsWith(caso.erroPeloComeco), doPhp.erro).toBe(true);
        expect(doNode.erro.startsWith(caso.erroPeloComeco), doNode.erro).toBe(true);
        doPhp.erro = doNode.erro = caso.erroPeloComeco;
        // A linha da transcrição com o detalhe do TLS não existe: o erro vem antes de "canal cifrado".
      }
      expect(doNode, caso.nome).toEqual(doPhp);
      expect(comandosNode, caso.nome).toEqual(comandosPhp);
      expect(mensagensNode, caso.nome).toEqual(mensagensPhp);
      // A senha nunca aparece, nem em base64.
      const tudo = JSON.stringify([doNode, doPhp]);
      expect(tudo).not.toContain(SENHA_SMTP);
      expect(tudo).not.toContain(Buffer.from(SENHA_SMTP).toString('base64'));
    } finally {
      await servidor.parar();
    }
  }

  for (const caso of casosSmtp()) {
    it(caso.nome, async () => rodar(caso, 0), 30_000);
  }

  it('conexão recusada (porta fechada)', async () => {
    await rodar(
      { nome: 'porta fechada', roteiro: {}, settings: { ...casosSmtp()[0]!.settings } },
      await portaFechada(),
    );
  }, 30_000);

  it('silêncio na saudação: TEMPO_ESGOTADO depois do tempo limite', async () => {
    await rodar(
      {
        nome: 'silêncio',
        roteiro: { respostas: { saudacao: 'silencio' } },
        settings: casosSmtp()[0]!.settings,
      },
      0,
    );
  }, 40_000);

  /** O mesmo envio pelo PHP e pelo Node, sem comparar: para os defeitos do PHP que o Node corrige. */
  /**
   * O mesmo envio pelo PHP e pelo Node. `daTela`: os valores ainda não gravados da tela de teste
   * (o "Testar envio"): a senha digitada e os campos trocados — `password` e `config` no PHP,
   * `senha` e `trocas` no Node (vc-seg-01).
   */
  async function osDois(
    roteiro: Roteiro,
    settings: Record<string, string>,
    daTela: { senha?: string; trocas?: Record<string, string>; senhaGravada?: string } = {},
  ) {
    const servidor = await SmtpFalso.iniciar(roteiro, cert);
    try {
      await apagarSettings(banco.db, 'mail.');
      await definirSettings(banco.db, {
        ...settings,
        'mail.port': String(servidor.porta),
        'mail.pass': cifrarSegredo(daTela.senhaGravada ?? SENHA_SMTP, APP_KEY_TESTE),
      });
      const [php] = await consultarNucleoPhpAssincrono<{
        ok: boolean;
        code: string;
        error: string;
        transcript: string[];
      }>(
        [
          {
            tipo: 'enviar',
            para: DESTINO,
            assunto: ASSUNTO,
            html: HTML,
            opcoes: {
              raw: true,
              ...(daTela.senha !== undefined ? { password: daTela.senha } : {}),
              ...(daTela.trocas ? { config: { ...daTela.trocas, port: String(servidor.porta) } } : {}),
            },
          },
        ],
        { argumentos: ['-d', `openssl.cafile=${cert!.caminhoCa}`] },
      );
      const comandosPhp = servidor.conexoes.map((c) => [...c]);
      const aceitasPhp = servidor.mensagens.length;
      servidor.limpar();
      const node = await enviarEmail(banco.db, config, DESTINO, ASSUNTO, HTML, {
        cru: true,
        transcricao: true,
        ca: cert!.ca,
        ...(daTela.senha !== undefined ? { senha: daTela.senha } : {}),
        ...(daTela.trocas ? { trocas: { ...daTela.trocas, port: String(servidor.porta) } } : {}),
      });
      await new Promise((ok) => setTimeout(ok, 150));
      return {
        php: php!,
        comandosPhp,
        aceitasPhp,
        node,
        comandosNode: servidor.conexoes.map((c) => [...c]),
        aceitasNode: servidor.mensagens.length,
      };
    } finally {
      await servidor.parar();
    }
  }

  const comTls = {
    ...casosSmtp()[0]!.settings,
    'mail.host': 'localhost',
    'mail.encryption': 'tls',
    'mail.user': 'usuario-smtp',
  };

  it('seg1-05: texto em claro junto com o 220 do STARTTLS não vira resposta cifrada (o PHP o lê: PDN12)', async () => {
    // O servidor só anuncia AUTH LOGIN pelo canal cifrado; quem está no caminho injeta "AUTH PLAIN".
    const injeta = await osDois(
      {
        starttls: true,
        auth: 'LOGIN',
        respostas: { STARTTLS: '220 pronto\r\n250-INJETADO-EM-CLARO\r\n250 AUTH PLAIN' },
      },
      comTls,
    );
    expect(injeta.comandosPhp[0]!.some((c) => c.startsWith('AUTH PLAIN'))).toBe(true);
    expect(injeta.node.ok).toBe(false);
    expect(injeta.node.codigo).toBe('TLS');
    expect(injeta.node.erro).toBe(
      Nucleo.MENSAGENS_NUCLEO.tlsFalhou(Nucleo.MENSAGENS_NUCLEO.dadosEmClaroNoStarttls),
    );
    expect(injeta.comandosNode[0]).toEqual(['EHLO teste.example.com', 'STARTTLS']);
    // A conversa inteira injetada: o PHP dá ok sem o servidor aceitar nada; o Node não.
    const tudo = await osDois(
      {
        starttls: true,
        auth: 'LOGIN',
        respostas: {
          STARTTLS:
            '220 pronto\r\n250 ehlo-injetado\r\n250 mail-injetado\r\n250 rcpt-injetado\r\n354 data-injetado\r\n250 fim-injetado',
          DATA: 'derrubar',
        },
      },
      { ...comTls, 'mail.user': '' },
    );
    expect(tudo.php.ok).toBe(true);
    expect(tudo.aceitasPhp).toBe(0);
    expect(tudo.node.ok).toBe(false);
    expect(tudo.node.codigo).toBe('TLS');
    expect(tudo.aceitasNode).toBe(0);
  }, 40_000);

  it('seg1-07: o token do AUTH PLAIN repetido na recusa não leva a senha ao erro nem à transcrição (o PHP leva: PDN13)', async () => {
    const r = await osDois(
      {
        starttls: true,
        auth: 'PLAIN',
        respostas: { 'AUTH PLAIN': '535 5.7.8 Authentication failed for {token}' },
      },
      comTls,
    );
    const token = Buffer.from(`\0usuario-smtp\0${SENHA_SMTP}`, 'utf8').toString('base64');
    expect(r.php.code).toBe('AUTENTICACAO');
    expect(r.php.error).toContain(token);
    expect(r.node.codigo).toBe('AUTENTICACAO');
    expect(r.node.erro).toBe(
      Nucleo.MENSAGENS_NUCLEO.etapaRecusada('autenticação', '535 5.7.8 Authentication failed for ••••••'),
    );
    const tudoDoNode = JSON.stringify([r.node.erro, r.node.transcricao]);
    expect(tudoDoNode).not.toContain(token);
    expect(tudoDoNode).not.toContain(SENHA_SMTP);
    // Qualquer palavra que decodificada contenha a senha também sai (outra ordem no token).
    const outro = Buffer.from(`usuario-smtp\0${SENHA_SMTP}\0`, 'utf8').toString('base64');
    expect(ocultarSegredos(`535 eco ${outro} fim`, { senha: SENHA_SMTP, usuario: 'usuario-smtp' })).toMatch(
      /^535 eco (••••••)+ fim$/,
    );
  }, 40_000);

  it('vc-seg-01: a senha e o usuário digitados na tela de teste (não gravados) também saem ocultos', async () => {
    // A tela de teste conversa com o que foi digitado, não com o gravado: outra senha e outro
    // usuário. O servidor repete o token do AUTH PLAIN na recusa (LOGIN: a senha em base64).
    const senhaDaTela = 'senha-da-tela-ficticia-XYZ';
    const usuarioDaTela = 'portal@example.com';
    for (const auth of ['PLAIN', 'LOGIN'] as const) {
      const r = await osDois(
        {
          starttls: true,
          auth,
          respostas:
            auth === 'PLAIN'
              ? { 'AUTH PLAIN': '535 5.7.8 failed {token}' }
              : { senha: '535 5.7.8 failed {token}' },
        },
        comTls,
        { senha: senhaDaTela, trocas: { user: usuarioDaTela }, senhaGravada: 'outra-senha-gravada' },
      );
      const tokens = [
        Buffer.from(`\0${usuarioDaTela}\0${senhaDaTela}`, 'utf8').toString('base64'),
        Buffer.from(senhaDaTela, 'utf8').toString('base64'),
        Buffer.from(usuarioDaTela, 'utf8').toString('base64'),
        senhaDaTela,
      ];
      // O PHP oculta só com a senha e o usuário gravados (MailConfig::redact): o digitado sai (PDN13).
      expect(r.php.code, auth).toBe('AUTENTICACAO');
      expect(JSON.stringify([r.php.error, r.php.transcript]), auth).toContain(
        auth === 'PLAIN' ? tokens[0]! : tokens[1]!,
      );
      expect(r.node.codigo, auth).toBe('AUTENTICACAO');
      expect(r.node.erro, auth).toBe(
        Nucleo.MENSAGENS_NUCLEO.etapaRecusada(
          auth === 'PLAIN' ? 'autenticação' : 'senha',
          '535 5.7.8 failed ••••••',
        ),
      );
      const tudoDoNode = JSON.stringify([r.node.erro, r.node.transcricao]);
      for (const t of tokens) expect(tudoDoNode, `${auth}: ${t}`).not.toContain(t);
    }
  }, 60_000);

  it('configuração efetiva igual à do PHP (settings, arquivo e padrões; senha decifrada)', async () => {
    await apagarSettings(banco.db, 'mail.');
    await definirSettings(banco.db, {
      'mail.enabled': '1',
      'mail.user': '',
      'mail.from': '',
      'mail.pass': cifrarSegredo(SENHA_SMTP, APP_KEY_TESTE),
    });
    const [php] = consultarNucleoPhp<{
      campos: Record<string, string>;
      senha: string;
      remetente: string;
      ilegivel: boolean;
    }>([{ tipo: 'configEmail' }]);
    // A camada "arquivo" do Node com os mesmos valores do bloco mail do config de teste do PHP.
    const comArquivo = configDeTeste({
      APP_KEY: APP_KEY_TESTE,
      MAIL_ENABLED: '0',
      MAIL_HOST: 'smtp.exemplo.com.br',
      MAIL_PORT: '587',
      MAIL_ENCRYPTION: 'tls',
      MAIL_FROM: 'nao-responda@exemplo.com.br',
      MAIL_FROM_NAME: 'Portal Corporativo',
      MAIL_TIMEOUT: '15',
    });
    const { configDoEmail } = await import('../../src/nucleo/email/config');
    const efetiva = await configDoEmail(banco.db, comArquivo);
    const campos = { ...efetiva.campos };
    expect(campos).toEqual(php!.campos);
    expect(efetiva.senha).toBe(php!.senha);
    expect(efetiva.remetente).toBe(php!.remetente);
    expect(efetiva.senhaIlegivel).toBe(php!.ilegivel);
    await apagarSettings(banco.db, 'mail.');
  });
});
