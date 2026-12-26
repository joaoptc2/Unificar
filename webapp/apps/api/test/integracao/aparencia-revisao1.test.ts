/**
 * Regressões da revisão 1 da Aparência no servidor (docs/porte-aparencia.md,
 * "Revisão, rodada 1"), numa CÓPIA do banco de testes, com a pasta de
 * uploads temporária. Cada bloco nomeia o achado e falhava antes da correção.
 */
import { mkdirSync, readdirSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '@unificar/db';
import { Aparencia, Nucleo } from '@unificar/shared';
import { cssLivre } from '../../src/nucleo/aparencia/folhas';
import {
  bolinhasDoTema,
  bolinhasDosTrechos,
  listarTemas,
  salvarTema,
} from '../../src/nucleo/aparencia/temas';
import { TRAVA_APARENCIA } from '../../src/nucleo/aparencia/gravacao';
import { baseAbsolutaDosUploads } from '../../src/nucleo/uploads';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { PNG_1X1 } from '../apoio/aparencia';
import { raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { apagarBanco, copiarBanco, nomeDaCopia } from '../apoio/nucleo';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;
const P = 'aparev1_';
const SENHA = 'Senha@Ficticia1';
const AP = `${API}/aparencia`;
const banco = nomeDaCopia('apa_rev1');

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let sessao: Sessao;
const db = () => amb.deps.banco.db;

beforeAll(async () => {
  copiarBanco(banco);
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { DB_NAME: banco, UPLOADS_DIR: raiz.uploads } });
  await criarUsuario(db(), { username: `${P}global`, senha: SENHA, admin: true });
  sessao = (await entrar(amb.app, `${P}global`, SENHA)).sessao!;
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
const chave = async (k: string) => {
  const [l] = (await db().execute(
    sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${k}`,
  )) as unknown as [{ v: string | null }[]];
  return l[0]?.v ?? null;
};

describe('fid1-01: CSS e mural longos são cortados e o resto é gravado, como no PHP', () => {
  it('CSS de 71 500 caracteres com o nome: 200, aviso do corte, 16 KB de CSS e o nome gravados', async () => {
    const regra = '.portal-module-card{color:#123456}';
    const css = regra.repeat(Math.ceil(71_500 / regra.length));
    const r = await put({ custom_css: css, name: 'Hospital Fictício Longo' });
    expect(r.statusCode).toBe(200);
    expect(r.json<{ avisos: string[] }>().avisos).toEqual([M.cssCortado(css.length)]);
    expect(await chave('brand.name')).toBe('Hospital Fictício Longo');
    expect([...((await chave('brand.custom_css')) ?? '')].length).toBeLessThanOrEqual(16_384);
    expect([...((await chave('brand.custom_css')) ?? '')].length).toBeGreaterThan(16_000);
  });

  it('mural de 72 KB com o título: 200 e o mural cortado em 4 000 antes do filtro', async () => {
    const r = await put({ home_message: `<p>${'m'.repeat(72 * 1024)}</p>`, home_title: 'Título fictício' });
    expect(r.statusCode).toBe(200);
    expect(await chave('brand.home_title')).toBe('Título fictício');
    expect([...((await chave('brand.home_message')) ?? '')].length).toBeLessThanOrEqual(4_010);
  });

  it('acima do teto do formulário (1 MB): 413 com mensagem própria e nada gravado', async () => {
    const r = await put({ custom_css: 'b'.repeat(1024 * 1024 + 10), name: 'Não Gravar' });
    expect(r.statusCode).toBe(413);
    expect(r.json<{ mensagem: string }>().mensagem).toBe(M.formularioGrande('1,0 MB'));
    expect(await chave('brand.name')).toBe('Hospital Fictício Longo');
    await put({ custom_css: '', home_message: '', home_title: '' });
  });
});

describe('fid1-04: imagem acima de 2 MB tem o texto do PHP de produção', () => {
  const enviar = (bytes: number) => {
    const m = multipart(
      {},
      { arquivo: { nome: 'g.png', tipo: 'image/png', bytes: Buffer.concat([PNG_1X1, Buffer.alloc(bytes)]) } },
    );
    return pedir(amb.app, 'POST', `${AP}/imagens/login_bg`, sessao, m.payload, m.headers);
  };
  it('3 MB (acima do teto do pedido) e 2,03 MB (descartado pelo leitor): "Imagem maior que 2 MB."', async () => {
    for (const tamanho of [3 * 1024 * 1024, 2 * 1024 * 1024 + 30 * 1024]) {
      const r = await enviar(tamanho);
      expect(r.statusCode).toBe(413);
      expect(r.json<{ mensagem: string }>().mensagem).toBe(M.imagemGrande);
    }
  });
});

describe('fid1-05: a galeria mostra as cores da unidade da sessão (a folha que pinta a página)', () => {
  it('com duas unidades e a primária sobreposta na unidade da sessão', async () => {
    await db().execute(sql`INSERT IGNORE INTO doc_hospitals (id, name) VALUES (9102, 'Unidade Fictícia B')`);
    await put({ primary: '#1b7f5a' });
    const [unidades] = (await db().execute(
      sql`SELECT id FROM doc_hospitals WHERE deleted_at IS NULL AND is_active = 1`,
    )) as unknown as [{ id: number }[]];
    for (const u of unidades) {
      await db().execute(
        sql`INSERT INTO settings (setting_key, setting_value) VALUES (${`brand.unit.${u.id}.primary`}, '#9d174d')
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      );
    }
    const galeria = (await pedir(amb.app, 'GET', `${AP}/galeria`, sessao)).json<Aparencia.Galeria>();
    const folha = (await pedir(amb.app, 'GET', '/app/marca-sessao.css', sessao)).body;
    expect(galeria.cores.find((c) => c.chave === 'primary')!.cor).toBe('#9d174d');
    expect(folha).toContain('--portal-primary: #9d174d');
    await db().execute(sql`DELETE FROM settings WHERE setting_key LIKE 'brand.unit.%'`);
    await db().execute(sql`DELETE FROM doc_hospitals WHERE id = 9102`);
  });
});

describe('fid1-08: nome curto "0" cai para o nome, como o ?: do PHP', () => {
  it('manifesto e /me', async () => {
    await put({ name: 'Hospital Fictício Zero', short_name: '0' });
    expect(await chave('brand.short_name')).toBe('0');
    const manifesto = JSON.parse((await pedir(amb.app, 'GET', '/app/manifest.webmanifest', null)).body) as {
      short_name: string;
    };
    expect(manifesto.short_name).toBe('Hospital Fictício Zero');
    const me = (await pedir(amb.app, 'GET', `${API}/auth/me`, sessao)).json<{
      marca: { nomeCurto: string };
      tela: { nomeCurto: string };
    }>();
    expect(me.marca.nomeCurto).toBe('Hospital Fictício Zero');
    expect(me.tela.nomeCurto).toBe('Hospital Fictício Zero');
    await put({ short_name: '' });
  });
});

describe('fid1-09: o 52º tema com o mesmo nome', () => {
  it('51 gravam com "(2)" a "(51)"; o 52º responde 422 (o PHP dá 500)', async () => {
    const nome = `${P}Tema Fictício`;
    const status: number[] = [];
    const nomes: string[] = [];
    for (let i = 0; i < 52; i++) {
      const r = await pedir(amb.app, 'POST', `${AP}/temas`, sessao, { nome, descricao: '' });
      status.push(r.statusCode);
      if (r.statusCode === 200) nomes.push(r.json<{ nome: string }>().nome);
      else expect(r.json<{ mensagem: string }>().mensagem).toBe(M.temaNaoSalvo);
    }
    expect(status.slice(0, 51).every((s) => s === 200)).toBe(true);
    expect(status[51]).toBe(422);
    expect(nomes[0]).toBe(nome);
    expect(nomes.at(-1)).toBe(`${nome} (51)`);
    await db().execute(sql`DELETE FROM brand_themes WHERE name LIKE ${`${P}%`}`);
  });
});

describe('seg1-03 e web1-01: avisos da gravação', () => {
  it('mural com imagem de outro endereço avisa; com imagem do portal, não', async () => {
    const fora = await put({
      home_message: '<p>Aviso</p><img src="https://rastreio.example/pixel.png" alt="">',
    });
    expect(fora.json<{ avisos: string[] }>().avisos).toEqual([M.muralImagemDeFora]);
    const relativo = await put({ home_message: '<p>Aviso</p><img src="/pixel.png" alt="">' });
    expect(relativo.json<{ avisos: string[] }>().avisos).toEqual([M.muralImagemDeFora]);
    const base = baseAbsolutaDosUploads(amb.deps.config);
    const dentro = await put({
      home_message: `<p>Aviso</p><img src="${base}/branding/logo_aaaaaaaaaaaa.png" alt="">`,
    });
    expect(
      dentro.json<{ avisos: string[]; mensagem: string }>(),
      String(await chave('brand.home_message')),
    ).toEqual({
      avisos: [],
      mensagem: M.salva,
    });
    await put({ home_message: '' });
  });

  it('cor fora do formato: mantém a anterior e avisa com o rótulo da tela', async () => {
    await put({ primary: '#0d5c8f' });
    const r = await put({ primary: '#12345', accent: 'ff0000' });
    expect(r.json<{ avisos: string[] }>().avisos).toEqual([
      M.corInvalida('Cor primária'),
      M.corInvalida('Cor de destaque'),
    ]);
    expect(await chave('brand.primary')).toBe('#0d5c8f');
  });
});

describe('web1-06: links do mural no formato antigo vão para o app', () => {
  it('relativo, com barra e absoluto do próprio host viram o destino; o de fora fica', async () => {
    const host = new URL(amb.deps.config.APP_URL).origin;
    await put({
      home_message:
        '<p><a href="index.php?m=documentos">documentos</a> <a href="/index.php?m=admin&amp;a=appearance">aparência</a> ' +
        `<a href="${host}/index.php?m=auth&amp;a=portal">início</a> <a href="https://outro.example/x">fora</a></p>`,
    });
    const me = (await pedir(amb.app, 'GET', `${API}/auth/me`, sessao)).json<{ inicio: { mural: string } }>();
    const hrefs = [...me.inicio.mural.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(['/app/documentos', '/app/admin/aparencia', '/app/', 'https://outro.example/x']);
    await put({ home_message: '' });
  });
});

describe('seg1-01 (servidor): seletor de atributo sobre value no CSS livre servido', () => {
  it('a regra continua, mas não casa com nada; o aviso de "filtrado ao servir" não muda', async () => {
    const regra = 'input[type=password][value$="a"]{background-image:url(\'/app/icones/k-61.png\')}';
    await put({ custom_css: regra });
    const servido = (await pedir(amb.app, 'GET', '/app/css-livre.css', null)).body;
    expect(servido).toContain('[data-portal-sem-valor$="a"]');
    expect(servido).not.toMatch(/\[\s*value/i);
    expect(cssLivre(regra).filtradoAoServir).toBe(false);
    await put({ custom_css: '' });
  });
});

describe('carga1-06: ETag e 304 nas folhas, no manifesto e no trecho do tema', () => {
  it('cada rota manda ETag e responde 304 a quem já tem; sem versão, o CSS livre revalida', async () => {
    for (const url of [
      '/app/marca.css',
      '/app/marca-sessao.css',
      '/app/css-livre.css',
      '/app/manifest.webmanifest',
      '/app/tema-inicial.js',
    ]) {
      const r1 = await pedir(amb.app, 'GET', url, null);
      expect(r1.statusCode, url).toBe(200);
      const etag = r1.headers.etag as string;
      expect(etag, url).toMatch(/^"[0-9a-f]{24}"$/);
      const r2 = await pedir(amb.app, 'GET', url, null, undefined, { 'if-none-match': etag });
      expect(r2.statusCode, url).toBe(304);
      expect(r2.body, url).toBe('');
    }
    expect((await pedir(amb.app, 'GET', '/app/css-livre.css', null)).headers['cache-control']).toBe(
      'no-cache',
    );
    expect((await pedir(amb.app, 'GET', '/app/marca-sessao.css', null)).headers['cache-control']).toBe(
      'private, no-cache',
    );
  });
});

describe('carga1-02: marca guardada em memória e teto por IP nas folhas', () => {
  let amb2: AmbienteTeste;
  beforeAll(async () => {
    amb2 = await montarAmbiente({
      extra: {
        DB_NAME: banco,
        UPLOADS_DIR: raiz.uploads,
        MARCA_CACHE_MS: '60000',
        RATE_LIMIT_ESTATICO_PER_MIN: '8',
      },
    });
  }, 60_000);
  afterAll(async () => {
    await amb2?.encerrar();
  });

  it('a folha não vai ao banco enquanto vale; a gravação pela tela a renova na hora', async () => {
    const s = (await entrar(amb2.app, `${P}global`, SENHA)).sessao!;
    await pedir(amb2.app, 'PUT', AP, s, { primary: '#111111' });
    expect((await pedir(amb2.app, 'GET', '/app/marca.css', null)).body).toContain(
      '--portal-primary: #111111',
    );
    await db().execute(
      sql`UPDATE settings SET setting_value = '#222222' WHERE setting_key = 'brand.primary'`,
    );
    expect((await pedir(amb2.app, 'GET', '/app/marca.css', null)).body).toContain(
      '--portal-primary: #111111',
    );
    await pedir(amb2.app, 'PUT', AP, s, { primary: '#333333' });
    expect((await pedir(amb2.app, 'GET', '/app/marca.css', null)).body).toContain(
      '--portal-primary: #333333',
    );
  });

  it('acima do teto por IP: 429; o arquivo fixo do tema não conta', async () => {
    const codigos: number[] = [];
    for (let i = 0; i < 10; i++) {
      codigos.push(
        (
          await pedir(amb2.app, 'GET', '/app/css-livre.css', null, undefined, {
            'x-forwarded-for': '203.0.113.9',
          })
        ).statusCode,
      );
    }
    expect(codigos).toContain(429);
    const tema = await pedir(amb2.app, 'GET', '/app/tema-inicial.js', null);
    expect(tema.statusCode).toBe(200);
  });
});

describe('carga1-04: esperar a trava da marca não ocupa o pool', () => {
  it('com a trava presa por fora, 12 gravações juntas e o /me continua rápido', async () => {
    const cfg = amb.deps.config;
    const fora = createPool({
      socketPath: cfg.DB_SOCKET || undefined,
      host: cfg.DB_SOCKET ? undefined : cfg.DB_HOST,
      port: cfg.DB_PORT,
      user: cfg.DB_USER,
      password: cfg.DB_PASSWORD,
      database: banco,
      connectionLimit: 1,
    });
    try {
      const con = await fora.getConnection();
      await con.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 0)`, [TRAVA_APARENCIA]);
      const gravacoes = Array.from({ length: 12 }, (_, i) => put({ home_subtitle: `Linha fictícia ${i}` }));
      await new Promise((r) => setTimeout(r, 400));
      const inicio = performance.now();
      const me = await pedir(amb.app, 'GET', `${API}/auth/me`, sessao);
      const ms = performance.now() - inicio;
      expect(me.statusCode).toBe(200);
      expect(ms).toBeLessThan(2_000);
      await new Promise((r) => setTimeout(r, 2_500));
      await con.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [TRAVA_APARENCIA]);
      con.release();
      const fim = await Promise.all(gravacoes);
      expect(fim.every((r) => r.statusCode === 200)).toBe(true);
    } finally {
      await fora.end();
    }
  }, 30_000);
});

describe('carga1-05: a lista de temas não traz o values_json inteiro', () => {
  it('as bolinhas vêm dos trechos (JSON_EXTRACT) e são as mesmas do values_json inteiro', async () => {
    const consultas: string[] = [];
    const comLog = drizzle(amb.deps.banco.pool, {
      schema,
      mode: 'default',
      logger: { logQuery: (q) => consultas.push(q) },
    });
    const amostras = [
      '{"primary":"#123456","accent":"#abcdef","body_bg":"#ffffff"}',
      '{"primary":1e15,"accent":true,"body_bg":["x"]}',
      '{"primary":"0d5c8f","accent":null}',
      '[1,2,3]',
      'não é json',
      '{"primary":"#ABC","custom_css":"' + 'x'.repeat(5000) + '"}',
    ];
    for (const [i, v] of amostras.entries()) {
      await db().execute(
        sql`INSERT INTO brand_themes (name, values_json, is_snapshot) VALUES (${`${P}bolinha ${i}`}, ${v}, 0)`,
      );
    }
    const lista = await listarTemas(comLog, 0);
    for (const [i, v] of amostras.entries()) {
      const tema = lista.proprios.find((t) => t.nome === `${P}bolinha ${i}`)!;
      expect(tema.bolinhas, v.slice(0, 40)).toEqual(bolinhasDoTema(v));
    }
    const texto = consultas.join('\n');
    const colunasCruas = texto
      .replace(/JSON_(?:VALID|EXTRACT)\((?:`brand_themes`\.)?`values_json`/g, '')
      .match(/`values_json`/g);
    expect(colunasCruas, texto.slice(0, 600)).toBeNull();
    expect(bolinhasDosTrechos([null, null, null])).toEqual(['#cccccc', '#cccccc', '#cccccc']);
    await db().execute(sql`DELETE FROM brand_themes WHERE name LIKE ${`${P}%`}`);
  });
});

describe('carga1-03: salvar tema com o GRANT por coluna planejado (§3.8)', () => {
  it('o INSERT cita só as colunas do PHP: um usuário sem INSERT em id/created_at/applied_at grava', async () => {
    const cfg = amb.deps.config;
    const usuario = 'apa4_rev1_temas';
    const senha = 'Senha-Ficticia-Temas-1';
    await db().execute(sql.raw(`DROP USER IF EXISTS '${usuario}'@'localhost'`));
    await db().execute(sql.raw(`CREATE USER '${usuario}'@'localhost' IDENTIFIED BY '${senha}'`));
    await db().execute(
      sql.raw(
        `GRANT SELECT (id, name, description, values_json, is_snapshot), INSERT (name, description, values_json, is_snapshot, created_by), UPDATE (applied_at), DELETE ON \`${banco}\`.brand_themes TO '${usuario}'@'localhost'`,
      ),
    );
    const pool = createPool({
      socketPath: cfg.DB_SOCKET || undefined,
      host: cfg.DB_SOCKET ? undefined : cfg.DB_HOST,
      port: cfg.DB_PORT,
      user: usuario,
      password: senha,
      database: banco,
      connectionLimit: 1,
    });
    try {
      const restrito = drizzle(pool, { schema, mode: 'default' });
      const r = await salvarTema(restrito, {
        nome: `${P}restrito`,
        descricao: '',
        retorno: false,
        autor: null,
        valores: A.PADROES_MARCA,
      });
      expect(r.id).toBeGreaterThan(0);
      const lista = await listarTemas(restrito, 0);
      expect(lista.proprios.some((t) => t.nome === `${P}restrito`)).toBe(true);
    } finally {
      await pool.end();
      await db().execute(sql.raw(`DROP USER IF EXISTS '${usuario}'@'localhost'`));
      await db().execute(sql`DELETE FROM brand_themes WHERE name LIKE ${`${P}%`}`);
    }
  });
});

describe('carga1-07: sobra de envio interrompido em uploads/branding', () => {
  it('o temporário com mais de 2 h sai no envio seguinte; o recente fica', async () => {
    const pasta = join(raiz.uploads, 'branding');
    mkdirSync(pasta, { recursive: true });
    const velho = join(pasta, '.envio-0123456789abcdef.part');
    const novo = join(pasta, '.envio-fedcba9876543210.part');
    writeFileSync(velho, 'sobra');
    writeFileSync(novo, 'em andamento');
    const tresHoras = (Date.now() - 3 * 3600_000) / 1000;
    utimesSync(velho, tresHoras, tresHoras);
    const m = multipart({}, { arquivo: { nome: 'l.png', tipo: 'image/png', bytes: PNG_1X1 } });
    const r = await pedir(amb.app, 'POST', `${AP}/imagens/logo`, sessao, m.payload, m.headers);
    expect(r.statusCode).toBe(200);
    expect(existsSync(velho)).toBe(false);
    expect(existsSync(novo)).toBe(true);
    expect(readdirSync(pasta).filter((n) => n.endsWith('.part'))).toEqual(['.envio-fedcba9876543210.part']);
  });
});
