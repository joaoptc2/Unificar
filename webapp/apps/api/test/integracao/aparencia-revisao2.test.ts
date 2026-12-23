/**
 * Regressões da revisão 2 da Aparência no servidor (docs/porte-aparencia.md,
 * "Revisão, rodada 2"), numa CÓPIA do banco de testes, com a pasta de
 * uploads temporária. Cada bloco nomeia o achado e falhava antes da correção.
 */
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { corpoDoDocumento } from '@unificar/documentos';
import { Aparencia } from '@unificar/shared';
import { destinoDoLink } from '../../src/nucleo/tradutor';
import { MODULOS } from '../../src/modulos';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { PNG_1X1 } from '../apoio/aparencia';
import { raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { apagarBanco, copiarBanco, nomeDaCopia } from '../apoio/nucleo';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;
const P = 'aparev2_';
const SENHA = 'Senha@Ficticia2';
const AP = `${API}/aparencia`;
const banco = nomeDaCopia('apa_rev2');

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let sessao: Sessao;
let comum: Sessao;
const db = () => amb.deps.banco.db;

beforeAll(async () => {
  copiarBanco(banco);
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { DB_NAME: banco, UPLOADS_DIR: raiz.uploads } });
  await criarUsuario(db(), { username: `${P}global`, senha: SENHA, admin: true });
  await criarUsuario(db(), { username: `${P}comum`, senha: SENHA });
  sessao = (await entrar(amb.app, `${P}global`, SENHA)).sessao!;
  comum = (await entrar(amb.app, `${P}comum`, SENHA)).sessao!;
}, 90_000);

afterAll(async () => {
  await amb?.encerrar();
  raiz?.apagar();
  apagarBanco(banco);
});

const pedir = (
  app: AmbienteTeste['app'],
  metodo: 'GET' | 'PUT' | 'POST' | 'DELETE',
  url: string,
  s: Sessao | null,
  payload?: unknown,
  headers: Record<string, string> = {},
) =>
  app.inject({
    method: metodo,
    url,
    ...(s ? comSessao(s, headers) : { headers }),
    ...(payload === undefined ? {} : { payload: payload as string }),
  });
const put = (corpo: Record<string, string>) => pedir(amb.app, 'PUT', AP, sessao, corpo);
const importar = (tema: Record<string, string>) => {
  const m = multipart(
    {},
    {
      theme_file: {
        nome: 'tema-bonito.json',
        tipo: 'application/json',
        bytes: Buffer.from(JSON.stringify({ _formato: A.FORMATO_TEMA, ...tema })),
      },
    },
  );
  return pedir(amb.app, 'POST', `${AP}/importar`, sessao, m.payload, m.headers);
};
const chave = async (k: string) => {
  const [l] = (await db().execute(
    sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${k}`,
  )) as unknown as [{ v: string | null }[]];
  return l[0]?.v ?? null;
};
const gravarChave = (k: string, v: string | null) =>
  db().execute(
    sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
  );
const muralDoMe = async (s: Sessao) =>
  (await pedir(amb.app, 'GET', `${API}/auth/me`, s)).json<{ inicio: { mural: string } }>().inicio.mural;

/** Os elementos do mural como o navegador os monta (o parser HTML5 do sanitizador). */
function elementosDoMural(mural: string): { tag: string; attrs: Record<string, string> }[] {
  type No = { tagName?: string; attrs?: { name: string; value: string }[]; childNodes?: No[] };
  const saida: { tag: string; attrs: Record<string, string> }[] = [];
  const pilha: No[] = [...((corpoDoDocumento(mural) as unknown as No).childNodes ?? [])];
  while (pilha.length > 0) {
    const n = pilha.shift()!;
    if (!n.tagName) continue;
    saida.push({ tag: n.tagName, attrs: Object.fromEntries((n.attrs ?? []).map((a) => [a.name, a.value])) });
    pilha.push(...(n.childNodes ?? []));
  }
  return saida;
}

describe('seg2-01: um link escrito dentro do texto de um atributo não fecha o atributo', () => {
  const titulo = `<a href='index.php?m=auth&a=portal'><meta http-equiv=refresh content='0;url=https://phish.example/'>`;
  const comImagem = `<a href='/index.php?m=intranet'><img src=x id=injetado><input name=senha type=password>`;

  it('PUT /aparencia: o /me de um usuário comum traz só o <p> com o title inteiro', async () => {
    for (const t of [titulo, comImagem]) {
      expect((await put({ home_message: `<p title="${t}">Aviso</p>` })).statusCode).toBe(200);
      const mural = await muralDoMe(comum);
      const els = elementosDoMural(mural);
      expect(
        els.map((e) => e.tag),
        mural,
      ).toEqual(['p']);
      expect(els[0]!.attrs.title).toBe(t);
      expect(mural).not.toMatch(/<(meta|img|input)\b/i);
    }
  });

  it('POST /aparencia/importar (tema de terceiro): o mesmo', async () => {
    const r = await importar({ home_message: `<p title="${titulo}">Aviso</p>` });
    expect(r.statusCode).toBe(200);
    const els = elementosDoMural(await muralDoMe(comum));
    expect(els.map((e) => e.tag)).toEqual(['p']);
    expect(els[0]!.attrs.title).toBe(titulo);
  });

  it('o link de verdade continua traduzido, e o de fora fica como está', async () => {
    await put({
      home_message:
        '<p><a href="index.php?m=documentos" title="<b>x</b>">doc</a> <a href="https://fora.example/x">fora</a></p>',
    });
    const els = elementosDoMural(await muralDoMe(comum)).filter((e) => e.tag === 'a');
    expect(els.map((e) => e.attrs.href)).toEqual(['/app/documentos', 'https://fora.example/x']);
    expect(els[0]!.attrs.title).toBe('<b>x</b>');
    await put({ home_message: '' });
  });
});

describe('web2-05: links relativos do mural (./index.php, ../, ?m=) vão para o app', () => {
  it('resolvidos como no /index.php do PHP; fragmento, outra pasta e de fora ficam', async () => {
    const opcoes = { appUrl: amb.deps.config.APP_URL, basePath: '/app', modulos: MODULOS };
    const destino = (q: string) => destinoDoLink(`index.php${q}`, opcoes)?.caminho;
    await put({
      home_message:
        '<p><a href="./index.php?m=documentos">B</a> <a href="?m=documentos&amp;url=documents">C</a> ' +
        '<a href="../index.php?m=documentos">D</a> <a href="index.php">E</a> <a href="#ancora">F</a> ' +
        '<a href="pasta/index.php?m=documentos">G</a> <a href="//fora.example/index.php?m=documentos">H</a></p>',
    });
    const hrefs = elementosDoMural(await muralDoMe(comum))
      .filter((e) => e.tag === 'a')
      .map((e) => e.attrs.href);
    expect(destino('?m=documentos')).toBe('/app/documentos');
    expect(hrefs).toEqual([
      destino('?m=documentos'),
      destino('?m=documentos&url=documents'),
      destino('?m=documentos'),
      '/app/',
      '#ancora',
      'pasta/index.php?m=documentos',
      '//fora.example/index.php?m=documentos',
    ]);
    await put({ home_message: '' });
  });
});

describe('seg2-02: CR numa string do CSS livre não deixa o [value] passar', () => {
  const servido = async () => (await pedir(amb.app, 'GET', '/app/css-livre.css', null)).body;
  it('PUT /aparencia: o css-livre.css sem [value e sem CR', async () => {
    const r = await put({
      custom_css: `a{b:"x\r}input#login[value^="0"]{background-image:url('/app/icones/c-0.png')}`,
    });
    expect(r.statusCode).toBe(200);
    const css = await servido();
    expect(css).toContain('input#login[data-portal-sem-valor^="0"]');
    expect(css).not.toMatch(/\[\s*value/i);
    expect(css).not.toContain('\r');
  });

  it('POST /aparencia/importar: o mesmo', async () => {
    const r = await importar({
      custom_css: `a{b:"x\r}input#login[value$="1"]{background-image:url('/app/icones/c-1.png')}`,
    });
    expect(r.statusCode).toBe(200);
    const css = await servido();
    expect(css).toContain('input#login[data-portal-sem-valor$="1"]');
    expect(css).not.toMatch(/\[\s*value/i);
    await put({ custom_css: '' });
  });
});

describe('seg2-03: @font-face fora do CSS livre servido', () => {
  it('as faces por caractere saem do css-livre.css; a regra do campo fica', async () => {
    const faces = '01.-'
      .split('')
      .map(
        (c) =>
          `@font-face{font-family:vaza;src:url('/app/icones/d-${c.charCodeAt(0)}.woff2');unicode-range:U+00${c
            .charCodeAt(0)
            .toString(16)}}`,
      )
      .join('');
    expect((await put({ custom_css: `${faces}#login{font-family:vaza,sans-serif}` })).statusCode).toBe(200);
    // O gravado é o do PHP (o filtro do PHP mantém o @font-face); o servido, não.
    expect(await chave('brand.custom_css')).toContain('@font-face');
    const css = (await pedir(amb.app, 'GET', '/app/css-livre.css', null)).body;
    expect(css).not.toMatch(/@font-face/i);
    expect(css).not.toContain('unicode-range');
    expect(css).toContain('#login{font-family:vaza,sans-serif}');
    await put({ custom_css: '' });
  });
});

describe('fid2-01 e web2-02: cor do topo e primária no escuro iguais à primária gravam vazio', () => {
  const folha = async () => (await pedir(amb.app, 'GET', '/app/marca.css', null)).body;
  const variavel = (css: string, nome: string) => new RegExp(`${nome}: ([^;]+);`).exec(css)?.[1];

  it('o "Salvar" com as duas iguais à primária (o que o PHP grava): as chaves ficam vazias', async () => {
    const r = await put({
      primary: '#0d5c8f',
      topbar_bg: '#0d5c8f',
      dark_primary: '#0D5C8F',
      theme_mode: 'escuro',
    });
    expect(r.statusCode).toBe(200);
    expect(await chave('brand.topbar_bg')).toBeNull();
    expect(await chave('brand.dark_primary')).toBeNull();
    const css = await folha();
    expect(variavel(css, '--portal-primary')).not.toBe('#0d5c8f');
    expect(A.razaoDeContraste(variavel(css, '--portal-primary')!, '#0f172a')).toBeGreaterThanOrEqual(4.5);
  });

  it('trocar só a primária depois: o topo acompanha', async () => {
    await put({ primary: '#9d174d', theme_mode: 'claro' });
    expect(variavel(await folha(), '--portal-topbar-bg')).toBe(
      A.fundoDoTopo({ ...A.PADROES_MARCA, primary: '#9d174d' }),
    );
  });

  it('banco salvo pelo PHP (as duas fixadas na primária): o escuro clareia mesmo assim', async () => {
    await gravarChave('brand.primary', '#0d5c8f');
    await gravarChave('brand.topbar_bg', '#0d5c8f');
    await gravarChave('brand.dark_primary', '#0d5c8f');
    await gravarChave('brand.theme_mode', 'escuro');
    const css = await folha();
    const primaria = variavel(css, '--portal-primary')!;
    expect(primaria).not.toBe('#0d5c8f');
    expect(A.razaoDeContraste(primaria, '#0f172a')).toBeGreaterThanOrEqual(4.5);
    expect(A.razaoDeContraste(variavel(css, '--bs-link-color')!, '#0f172a')).toBeGreaterThanOrEqual(4.5);
    // Uma cor própria, diferente da primária, continua valendo.
    expect((await put({ dark_primary: '#ffeb3b' })).statusCode).toBe(200);
    expect(await chave('brand.dark_primary')).toBe('#ffeb3b');
    expect(variavel(await folha(), '--portal-primary')).toBe('#ffeb3b');
    await put({ primary: '', topbar_bg: '', dark_primary: '', theme_mode: 'claro' });
  });
});

describe('carga2-02: o SVG reescrito não passa do teto de 2 MB', () => {
  it('um envio de 400 KB que cresce na reescrita (aspas viram &quot;) é recusado, sem arquivo', async () => {
    const pasta = join(raiz.uploads, 'branding');
    const antes = existsSync(pasta) ? readdirSync(pasta).sort() : [];
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg"><rect fill='${'"'.repeat(400 * 1024)}'/></svg>`,
    );
    const m = multipart({}, { arquivo: { nome: 'cresce.svg', tipo: 'image/svg+xml', bytes: svg } });
    const r = await pedir(amb.app, 'POST', `${AP}/imagens/logo`, sessao, m.payload, m.headers);
    expect(r.statusCode).toBe(413);
    expect(r.json<{ mensagem: string }>().mensagem).toBe(M.imagemGrande);
    expect((existsSync(pasta) ? readdirSync(pasta) : []).sort()).toEqual(antes);
  });
});

describe('carga2-03: as imagens da marca ficam legíveis pelo servidor web (0644)', () => {
  it('PNG no favicon e no fundo, SVG no logo: 0644; a pasta, atravessável por todos', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#0d5c8f"/></svg>',
    );
    const envios: [string, string, string, Buffer][] = [
      ['favicon', 'f.png', 'image/png', PNG_1X1],
      ['login_bg', 'b.png', 'image/png', PNG_1X1],
      ['logo', 'l.svg', 'image/svg+xml', svg],
    ];
    for (const [campo, nome, tipo, bytes] of envios) {
      const m = multipart({}, { arquivo: { nome, tipo, bytes } });
      const r = await pedir(amb.app, 'POST', `${AP}/imagens/${campo}`, sessao, m.payload, m.headers);
      expect(r.statusCode, campo).toBe(200);
      const caminho = r.json<{ imagem: { caminho: string } }>().imagem.caminho;
      const modo = statSync(join(raiz.uploads, caminho.slice('uploads/'.length))).mode & 0o777;
      expect(modo.toString(8), campo).toBe('644');
    }
    expect(statSync(join(raiz.uploads, 'branding')).mode & 0o005).toBe(0o005);
  });
});

describe('carga2-04: a sobra .part de um processo que morreu sai ao subir, mesmo recente', () => {
  it('um .part de segundos atrás some no onReady de um processo novo', async () => {
    const pasta = join(raiz.uploads, 'branding');
    mkdirSync(pasta, { recursive: true });
    const recente = join(pasta, '.envio-00112233445566ff.part');
    writeFileSync(recente, 'envio interrompido');
    const outro = join(pasta, 'nao-mexer.part');
    writeFileSync(outro, 'não é do app');
    const amb2 = await montarAmbiente({ extra: { DB_NAME: banco, UPLOADS_DIR: raiz.uploads } });
    try {
      expect(existsSync(recente)).toBe(false);
      expect(existsSync(outro)).toBe(true);
    } finally {
      await amb2.encerrar();
    }
  });
});
