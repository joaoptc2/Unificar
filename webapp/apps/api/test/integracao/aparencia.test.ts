/**
 * Integração da Aparência (docs/porte-aparencia.md §7.3), numa CÓPIA do
 * banco de testes e com a pasta de uploads temporária:
 *
 *  - matriz de acesso de cada rota: sem sessão 401; pessoa comum e
 *    administrador de módulo 403; administrador global passa; CSRF;
 *  - tetos (corpo de 1 MB — revisão 1, fid1-01 —, campos, imagem de 2 MB, chave desconhecida);
 *  - SVG pelo envio (XA3): limpo e reescrito, ou recusado sem deixar
 *    arquivo; o tipo vem do conteúdo, nunca do nome;
 *  - a imagem anterior só sai do disco dentro de uploads/branding (AP44);
 *  - as folhas (marca.css, marca-sessao.css, css-livre.css, tema-inicial.js),
 *    o manifesto, o /me e a marca pública;
 *  - aplicar ao mesmo tempo (trava da marca): no máximo 5 retornos e um
 *    theme_id coerente;
 *  - LGPD: nada do nome, do e-mail, do CSS ou do mural no log;
 *  - tradutor: os endereços antigos da Aparência nunca saem do domínio;
 *  - CSP: as imagens da marca vêm da base dos uploads (XA4).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Aparencia, chavesDoModulo } from '@unificar/shared';
import type { Banco } from '@unificar/db';
import { MODULOS } from '../../src/modulos';
import { comTravaDaMarca } from '../../src/nucleo/aparencia/gravacao';
import { traduzirEnderecoAntigo, destinoDoLink } from '../../src/nucleo/tradutor';
import { montarAmbiente, ORIGEM_TESTE, type AmbienteTeste } from '../apoio/ambiente';
import { PNG_1X1 } from '../apoio/aparencia';
import { raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { conceder, criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { apagarBanco, copiarBanco, nomeDaCopia } from '../apoio/nucleo';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;
const P = 'apaint_';
const SENHA = 'Senha@Ficticia1';
const AP = `${API}/aparencia`;
const NOME = 'Pessoa Fictícia Marcante';
const EMAIL = `${P}global@example.com`;
const banco = nomeDaCopia('apa_int');

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
const log: string[] = [];
const sessoes = {} as Record<'global' | 'modulo' | 'comum', Sessao>;

const db = () => amb.deps.banco.db;

beforeAll(async () => {
  copiarBanco(banco);
  raiz = raizDeTeste();
  const destino = new Writable({
    write(chunk, _enc, feito) {
      log.push(String(chunk));
      feito();
    },
  });
  amb = await montarAmbiente({
    extra: { DB_NAME: banco, UPLOADS_DIR: raiz.uploads },
    logger: { level: 'info', stream: destino },
  });
  await criarUsuario(db(), { username: `${P}global`, senha: SENHA, admin: true, email: EMAIL, nome: NOME });
  const idModulo = await criarUsuario(db(), { username: `${P}modulo`, senha: SENHA });
  await conceder(db(), 'user', idModulo, 'documentos', chavesDoModulo('documentos'));
  await conceder(db(), 'user', idModulo, 'intranet', chavesDoModulo('intranet'));
  await criarUsuario(db(), { username: `${P}comum`, senha: SENHA });
  for (const k of ['global', 'modulo', 'comum'] as const) {
    sessoes[k] = (await entrar(amb.app, `${P}${k}`, SENHA)).sessao!;
  }
}, 90_000);

afterAll(async () => {
  await amb?.encerrar();
  raiz?.apagar();
  apagarBanco(banco);
});

type Metodo = 'GET' | 'PUT' | 'POST' | 'DELETE';
function pedir(
  metodo: Metodo,
  url: string,
  s: Sessao | null,
  payload?: unknown,
  headers: Record<string, string> = {},
) {
  return amb.app.inject({
    method: metodo,
    url,
    ...(s ? comSessao(s, headers) : { headers }),
    ...(payload === undefined ? {} : { payload: payload as string }),
  });
}

const arquivosDaMarca = () => {
  const pasta = join(raiz.uploads, 'branding');
  return existsSync(pasta) ? readdirSync(pasta).sort() : [];
};
const enviar = (campo: string, nome: string, bytes: Buffer, tipo = 'application/octet-stream') => {
  const m = multipart({}, { arquivo: { nome, tipo, bytes } });
  return pedir('POST', `${AP}/imagens/${campo}`, sessoes.global, m.payload, m.headers);
};

// ---------------------------------------------------------------------------
// Matriz de acesso e CSRF
// ---------------------------------------------------------------------------

describe('matriz de acesso', () => {
  const tema = () =>
    multipart({}, { theme_file: { nome: 't.json', tipo: 'application/json', bytes: Buffer.from('{}') } });
  const rotas: {
    metodo: Metodo;
    url: string;
    corpo?: () => { payload: unknown; headers?: Record<string, string> };
  }[] = [
    { metodo: 'GET', url: AP },
    { metodo: 'PUT', url: AP, corpo: () => ({ payload: { home_subtitle: 'x' } }) },
    {
      metodo: 'POST',
      url: `${AP}/imagens/logo`,
      corpo: () => {
        const m = multipart({}, { arquivo: { nome: 'l.png', tipo: 'image/png', bytes: PNG_1X1 } });
        return { payload: m.payload, headers: m.headers };
      },
    },
    { metodo: 'DELETE', url: `${AP}/imagens/logo` },
    { metodo: 'POST', url: `${AP}/restaurar`, corpo: () => ({ payload: { manterImagens: true } }) },
    { metodo: 'GET', url: `${AP}/exportar` },
    {
      metodo: 'POST',
      url: `${AP}/importar`,
      corpo: () => {
        const m = tema();
        return { payload: m.payload, headers: m.headers };
      },
    },
    { metodo: 'GET', url: `${AP}/temas` },
    { metodo: 'POST', url: `${AP}/temas`, corpo: () => ({ payload: { nome: `${P}matriz` } }) },
    { metodo: 'POST', url: `${AP}/temas/999999/aplicar` },
    { metodo: 'DELETE', url: `${AP}/temas/999999` },
    { metodo: 'GET', url: `${AP}/temas/999999/valores` },
    { metodo: 'GET', url: `${AP}/unidades` },
    { metodo: 'PUT', url: `${AP}/unidades/999999`, corpo: () => ({ payload: { name: 'x' } }) },
    { metodo: 'GET', url: `${AP}/galeria` },
  ];

  it.each(rotas.map((r) => [`${r.metodo} ${r.url.replace(API, '')}`, r] as const))(
    '%s: sem sessão 401, comum e admin de módulo 403, admin global passa',
    async (_rotulo, r) => {
      const c = r.corpo?.();
      const sem = await pedir(r.metodo, r.url, null, c?.payload, c?.headers);
      expect(sem.statusCode).toBe(401);
      for (const quem of ['comum', 'modulo'] as const) {
        const c2 = r.corpo?.();
        const res = await pedir(r.metodo, r.url, sessoes[quem], c2?.payload, c2?.headers);
        expect(res.statusCode, quem).toBe(403);
      }
      const c3 = r.corpo?.();
      const ok = await pedir(r.metodo, r.url, sessoes.global, c3?.payload, c3?.headers);
      expect([200, 404], `${ok.statusCode} ${ok.body.slice(0, 200)}`).toContain(ok.statusCode);
    },
  );

  it('gravação sem o token CSRF (ou com outro) é recusada e não grava', async () => {
    const antes = await db().execute(
      sql`SELECT COUNT(*) AS n FROM settings WHERE setting_key = 'brand.login_footer'`,
    );
    for (const headers of [{}, { 'x-csrf-token': 'outro-token' }]) {
      const r = await amb.app.inject({
        method: 'PUT',
        url: AP,
        cookies: { unificar_sessao: sessoes.global.cookie },
        headers,
        payload: { login_footer: 'não deveria gravar' },
      });
      expect(r.statusCode).toBe(403);
    }
    const depois = await db().execute(
      sql`SELECT COUNT(*) AS n FROM settings WHERE setting_key = 'brand.login_footer'`,
    );
    expect(depois).toEqual(antes);
  });
});

// ---------------------------------------------------------------------------
// Tetos (§3.1, XA14)
// ---------------------------------------------------------------------------

describe('tetos', () => {
  it('corpo do PUT acima de 1 MB → 413 (70 KB passa, revisão 1 fid1-01); campo acima do teto e chave desconhecida → 400', async () => {
    const medio = await pedir('PUT', AP, sessoes.global, { custom_css: `${'a{b:c}'.repeat(12 * 1024)}` });
    expect(medio.statusCode).toBe(200);
    const grande = await pedir('PUT', AP, sessoes.global, { custom_css: 'a'.repeat(1100 * 1024) });
    expect(grande.statusCode).toBe(413);
    expect(grande.json<{ mensagem: string }>().mensagem).toBe(M.formularioGrande('1,0 MB'));
    await pedir('PUT', AP, sessoes.global, { custom_css: '' });
    const campo = await pedir('PUT', AP, sessoes.global, { name: 'x'.repeat(5000) });
    expect(campo.statusCode).toBe(400);
    const chave = await pedir('PUT', AP, sessoes.global, { logo: 'uploads/branding/evil.png' });
    expect(chave.statusCode).toBe(400);
  });

  it('imagem acima de 2 MB → 413 com o texto do PHP, sem arquivo no disco', async () => {
    const antes = arquivosDaMarca();
    const r = await enviar(
      'login_bg',
      'grande.png',
      Buffer.concat([PNG_1X1, Buffer.alloc(2 * 1024 * 1024 + 10)]),
    );
    expect(r.statusCode).toBe(413);
    // Revisão 1 (fid1-04): a frase do PHP, sempre (antes podia vir a do teto do envio).
    expect(r.json<{ mensagem: string }>().mensagem).toBe(M.imagemGrande);
    expect(arquivosDaMarca()).toEqual(antes);
  });

  it('campo de imagem desconhecido → 422', async () => {
    const r = await enviar('topo', 'x.png', PNG_1X1, 'image/png');
    expect(r.statusCode).toBe(422);
    expect(r.json<{ mensagem: string }>().mensagem).toBe(M.imagemCampoDesconhecido);
  });

  it('nome do tema cortado em 80 e descrição em 255', async () => {
    const r = await pedir('POST', `${AP}/temas`, sessoes.global, {
      nome: `${P}${'n'.repeat(200)}`,
      descricao: 'd'.repeat(400),
    });
    expect(r.statusCode).toBe(200);
    const { id, nome } = r.json<{ id: number; nome: string }>();
    expect([...nome].length).toBe(80);
    const [linhas] = (await db().execute(
      sql`SELECT description FROM brand_themes WHERE id = ${id}`,
    )) as unknown as [{ description: string }[]];
    expect(linhas[0]!.description).toHaveLength(255);
  });
});

// ---------------------------------------------------------------------------
// SVG e MIME real (XA3, AP43)
// ---------------------------------------------------------------------------

describe('SVG pelo envio', () => {
  const svg = (corpo: string, raizExtra = '') =>
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"${raizExtra} viewBox="0 0 10 10">${corpo}</svg>`,
    );

  it('SVG simples: aceito e REESCRITO (gravado como .svg, sem o que não está na lista)', async () => {
    const r = await enviar(
      'logo',
      'marca.svg',
      svg(
        '<title>Marca</title><rect width="10" height="10" fill="#0d5c8f" data-x="1"/><circle cx="5" cy="5" r="2" style="fill:#fff"/>',
      ),
      'image/svg+xml',
    );
    expect(r.statusCode).toBe(200);
    const caminho = r.json<{ imagem: { caminho: string } }>().imagem.caminho;
    expect(caminho).toMatch(/^uploads\/branding\/logo_[0-9a-f]{12}\.svg$/);
    const gravado = readFileSync(join(raiz.uploads, caminho.slice('uploads/'.length)), 'utf8');
    expect(gravado).toContain('<rect');
    expect(gravado).not.toContain('data-x');
    // A declaração é a do leitor (UTF-8), não a do arquivo enviado.
    expect(
      gravado.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"'),
    ).toBe(true);
  });

  it.each([
    [
      'Inkscape (metadados com prefixo descartados)',
      Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<svg xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" inkscape:version="1.3"><sodipodi:namedview id="nv" pagecolor="#ffffff"/><g inkscape:label="Camada 1" inkscape:groupmode="layer" id="layer1"><path d="M0 0h20v20H0z" style="fill:#0d5c8f;stroke:none"/></g></svg>',
      ),
    ],
    [
      'Illustrator (DOCTYPE do SVG 1.1 sem subconjunto interno)',
      Buffer.from(
        '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" x="0px" y="0px" viewBox="0 0 10 10" xml:space="preserve"><style type="text/css">.st0{fill:#0F9D8F;}</style><polygon class="st0" points="0,0 10,0 5,10"/></svg>',
      ),
    ],
    [
      'Figma (gradiente e use internos)',
      svg(
        '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d5c8f"/><stop offset="1" stop-color="#0f9d8f"/></linearGradient><rect id="r" width="10" height="10"/></defs><use href="#r" fill="url(#g)"/>',
      ),
    ],
  ])('SVG legítimo do %s: aceito e reescrito', async (_rotulo, bytes) => {
    const r = await enviar('logo', 'ferramenta.svg', bytes, 'image/svg+xml');
    expect(r.statusCode, r.body).toBe(200);
    const caminho = r.json<{ imagem: { caminho: string } }>().imagem.caminho;
    const gravado = readFileSync(join(raiz.uploads, caminho.slice('uploads/'.length)), 'utf8');
    expect(gravado).not.toMatch(/inkscape:|sodipodi|<!DOCTYPE/);
  });

  it.each([
    ['script', svg('<script>alert(1)</script>')],
    ['atributo de evento', svg('<rect width="1" height="1"/>', ' onload="alert(1)"')],
    [
      'elemento com prefixo (PDA1)',
      svg('<s:script xmlns:s="http://www.w3.org/2000/svg">alert(1)</s:script>'),
    ],
    [
      'entidade de DTD (PDA1)',
      Buffer.from(
        '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY e "&#60;script&#62;alert(1)&#60;/script&#62;">]><svg xmlns="http://www.w3.org/2000/svg">&e;</svg>',
      ),
    ],
    ['use com endereço externo', svg('<use href="https://example.com/x.svg#a"/>')],
    ['animação que troca atributo', svg('<a><set attributeName="href" to="javascript:alert(1)"/></a>')],
    ['CDATA', svg('<style><![CDATA[rect{fill:red}]]></style>')],
    ['instrução de processamento', svg('<?xml-stylesheet href="x.css"?><rect/>')],
    ['UTF-8 inválido', Buffer.concat([svg('<rect/>'), Buffer.from([0xff, 0xfe])])],
  ])('%s: recusado com o texto do PHP e nada gravado', async (_rotulo, bytes) => {
    const antes = arquivosDaMarca();
    const r = await enviar('logo_light', 'x.svg', bytes, 'image/svg+xml');
    expect(r.statusCode, r.body).toBe(422);
    expect([M.svgRecusado, M.imagemFormato]).toContain(r.json<{ mensagem: string }>().mensagem);
    expect(arquivosDaMarca()).toEqual(antes);
  });

  it('o tipo vem do conteúdo: SVG chamado .png é tratado como SVG; texto chamado .svg é recusado', async () => {
    const r1 = await enviar('logo_light', 'disfarce.png', svg('<rect width="1" height="1"/>'), 'image/png');
    expect(r1.statusCode).toBe(200);
    expect(r1.json<{ imagem: { caminho: string } }>().imagem.caminho).toMatch(/\.svg$/);
    const r2 = await enviar('logo_light', 'x.svg', Buffer.from('apenas texto'), 'image/svg+xml');
    expect(r2.statusCode).toBe(422);
  });
});

// ---------------------------------------------------------------------------
// Imagem anterior só sai de dentro de uploads/branding (AP44)
// ---------------------------------------------------------------------------

describe('apagar a imagem anterior', () => {
  it.each([
    ['fora da pasta da marca', 'uploads/documentos/apaint_isca.png'],
    ['subindo de pasta', 'uploads/branding/../documentos/apaint_isca.png'],
    ['nome fora do formato', 'uploads/branding/apaint_isca.png'],
  ])('%s: o arquivo continua no disco', async (_rotulo, gravado) => {
    const isca = join(raiz.uploads, gravado.replace(/^uploads\//, ''));
    mkdirSync(join(isca, '..'), { recursive: true });
    writeFileSync(isca, 'isca');
    await db().execute(
      sql`INSERT INTO settings (setting_key, setting_value) VALUES ('brand.favicon', ${gravado})
          ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    );
    const r = await enviar('favicon', 'f.png', PNG_1X1, 'image/png');
    expect(r.statusCode).toBe(200);
    expect(existsSync(isca)).toBe(true);
    const r2 = await pedir('DELETE', `${AP}/imagens/favicon`, sessoes.global);
    expect(r2.statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Folhas, manifesto, /me e marca pública
// ---------------------------------------------------------------------------

describe('folhas da marca e o que as telas recebem', () => {
  beforeAll(async () => {
    const r = await pedir('PUT', AP, sessoes.global, {
      name: 'Hospital Fictício das Folhas',
      font: 'inter',
      theme_mode: 'auto',
      custom_css: ".x{background:url('uploads/branding/fundo.png')} .y{color:red}",
      home_message: '<p>Mural <b>fictício</b></p>',
      home_title: 'Olá, {primeiro_nome}',
    });
    expect(r.statusCode).toBe(200);
  });

  it('marca.css: o bloco do módulo único, o @font-face da fonte empacotada, revalida sempre', async () => {
    const r = await amb.app.inject({ method: 'GET', url: '/app/marca.css' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('text/css');
    expect(r.headers['cache-control']).toBe('no-cache');
    expect(r.body).toContain(':root{');
    expect(r.body).toContain('@media (prefers-color-scheme: dark)');
    expect(r.body).toContain("font-family:'Inter'");
    expect(r.body).toContain("url('/app/fontes/inter-latin-400-normal.woff2')");
    expect(r.body).not.toMatch(/googleapis|gstatic/);
  });

  it('marca-sessao.css: sem sessão = a do portal; só no navegador, revalidada a cada uso (ETag, revisão 1 carga1-06)', async () => {
    const sem = await amb.app.inject({ method: 'GET', url: '/app/marca-sessao.css' });
    const portal = await amb.app.inject({ method: 'GET', url: '/app/marca.css' });
    expect(sem.headers['cache-control']).toBe('private, no-cache');
    expect(sem.body).toBe(portal.body);
    const com = await amb.app.inject({
      method: 'GET',
      url: '/app/marca-sessao.css',
      cookies: { unificar_sessao: sessoes.global.cookie },
    });
    expect(com.statusCode).toBe(200);
  });

  it('css-livre.css: filtrado, url(uploads/…) reescrito, cache longo só com a versão atual', async () => {
    const me = await pedir('GET', `${API}/auth/me`, sessoes.global);
    const versao = me.json<{ tela: Aparencia.MarcaDaTela }>().tela.versaoCssLivre;
    expect(versao).toMatch(/^[0-9a-f]{10}$/);
    const certo = await amb.app.inject({ method: 'GET', url: `/app/css-livre.css?v=${versao}` });
    expect(certo.headers['cache-control']).toBe('public, max-age=604800');
    expect(certo.body.startsWith('/* Administração > Aparência — CSS do administrador */\n')).toBe(true);
    expect(certo.body).toContain("url('/uploads/branding/fundo.png')");
    const velho = await amb.app.inject({ method: 'GET', url: '/app/css-livre.css?v=0000000000' });
    expect(velho.headers['cache-control']).toBe('no-store');
  });

  it('tema-inicial.js com as chaves do PHP; manifesto com o nome da marca', async () => {
    const js = await amb.app.inject({ method: 'GET', url: '/app/tema-inicial.js' });
    expect(js.headers['content-type']).toContain('javascript');
    expect(js.body).toContain('portalTema');
    expect(js.body).toContain('portalMenu');
    const m = (await amb.app.inject({ method: 'GET', url: '/app/manifest.webmanifest' })).json<{
      name: string;
    }>();
    expect(m.name).toBe('Hospital Fictício das Folhas');
  });

  it('/me e /marca: a marca da tela com a versão das folhas; a entrada e o início', async () => {
    const me = (await pedir('GET', `${API}/auth/me`, sessoes.global)).json<{
      tela: Aparencia.MarcaDaTela;
      inicio: Aparencia.InicioDaMarca;
    }>();
    expect(me.tela.nome).toBe('Hospital Fictício das Folhas');
    expect(me.tela.modoTema).toBe('auto');
    expect(me.tela.versao).toMatch(/^[0-9a-f]{16}$/);
    expect(me.inicio.titulo).toBe('Olá, Pessoa');
    expect(me.inicio.mural).toBe('<p>Mural <b>fictício</b></p>');
    const pub = (await amb.app.inject({ method: 'GET', url: `${API}/marca` })).json<{
      tela: Aparencia.MarcaDaTela;
      entrada: Aparencia.EntradaDaMarca;
    }>();
    expect(pub.tela.versao).toBe(me.tela.versao);
    expect(pub.entrada.layout).toBe('centralizado');
  });

  it('XA13: mural gravado com marcação perigosa (gravado por fora) é filtrado de novo ao ler', async () => {
    await db().execute(
      sql`UPDATE settings SET setting_value = '<p>oi</p><img src=x onerror=alert(1)><script>x</script>'
           WHERE setting_key = 'brand.home_message'`,
    );
    const me = (await pedir('GET', `${API}/auth/me`, sessoes.global)).json<{
      inicio: Aparencia.InicioDaMarca;
    }>();
    expect(me.inicio.mural).not.toMatch(/onerror|<script/);
    expect(me.inicio.mural).toContain('<p>oi</p>');
  });
});

// ---------------------------------------------------------------------------
// Concorrência: a trava da marca
// ---------------------------------------------------------------------------

describe('auditoria e leitura do portal', () => {
  it('XA8 (PDA4): troca de um CSS grande por outro — a linha de auditoria existe, cabe no TEXT e marca o corte', async () => {
    const css = (c: string) => `.a{content:"${c.repeat(16000)}"}`;
    expect((await pedir('PUT', AP, sessoes.global, { custom_css: css('€') })).statusCode).toBe(200);
    const [antes] = (await db().execute(sql`SELECT COALESCE(MAX(id), 0) AS n FROM audit_log`)) as unknown as [
      { n: number }[],
    ];
    expect((await pedir('PUT', AP, sessoes.global, { custom_css: css('™') })).statusCode).toBe(200);
    const [linhas] = (await db().execute(
      sql`SELECT action, details FROM audit_log WHERE id > ${antes[0]!.n} ORDER BY id`,
    )) as unknown as [{ action: string; details: string }[]];
    expect(linhas.map((l) => l.action)).toEqual(['branding.save']);
    const det = linhas[0]!.details;
    expect(Buffer.byteLength(det, 'utf8')).toBeLessThanOrEqual(65535);
    const json = JSON.parse(det) as {
      alterados: string[];
      valores: { custom_css: { de: string; para: string } };
    };
    expect(json.alterados).toEqual(['custom_css']);
    expect(json.valores.custom_css.de.endsWith('…(cortado)')).toBe(true);
    expect(json.valores.custom_css.para.endsWith('…(cortado)')).toBe(true);
    await pedir('PUT', AP, sessoes.global, { custom_css: '' });
  });

  it('XA9 (PDA2): com duas unidades e sobreposição, a tela e o salvar leem o PORTAL', async () => {
    await db().execute(
      sql`INSERT IGNORE INTO doc_hospitals (id, name) VALUES (9002, 'Unidade Sul Fictícia')`,
    );
    const [unidades] = (await db().execute(
      sql`SELECT id FROM doc_hospitals WHERE deleted_at IS NULL AND is_active = 1`,
    )) as unknown as [{ id: number }[]];
    expect(unidades.length).toBeGreaterThan(1);
    await pedir('PUT', AP, sessoes.global, { name: 'Portal Fictício', primary: '#0d5c8f' });
    for (const u of unidades) {
      await db().execute(
        sql`INSERT INTO settings (setting_key, setting_value) VALUES
              (${`brand.unit.${u.id}.name`}, 'Unidade Sobreposta'), (${`brand.unit.${u.id}.primary`}, '#9d174d')
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      );
    }
    const tela = (await pedir('GET', AP, sessoes.global)).json<{
      valores: { name: string; primary: string };
    }>();
    expect(tela.valores).toMatchObject({ name: 'Portal Fictício', primary: '#0d5c8f' });
    // O shell da sessão mostra a unidade (AP3)...
    const me = (await pedir('GET', `${API}/auth/me`, sessoes.global)).json<{ tela: Aparencia.MarcaDaTela }>();
    expect(me.tela.nome).toBe('Unidade Sobreposta');
    // ...mas salvar não copia a unidade sobre o portal.
    expect((await pedir('PUT', AP, sessoes.global, { home_subtitle: 'Linha fictícia' })).statusCode).toBe(
      200,
    );
    const [nome] = (await db().execute(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key IN ('brand.name', 'brand.primary') ORDER BY setting_key`,
    )) as unknown as [{ v: string }[]];
    expect(nome.map((l) => l.v)).toEqual(['Portal Fictício', '#0d5c8f']);
    const exportado = JSON.parse((await pedir('GET', `${AP}/exportar`, sessoes.global)).body) as {
      name: string;
    };
    expect(exportado.name).toBe('Portal Fictício');
    await db().execute(sql`DELETE FROM settings WHERE setting_key LIKE 'brand.unit.%'`);
    await db().execute(sql`DELETE FROM doc_hospitals WHERE id = 9002`);
  });
});

describe('aplicar temas ao mesmo tempo', () => {
  it('no máximo 5 retornos e o theme_id é um dos aplicados', async () => {
    await pedir('GET', `${AP}/temas`, sessoes.global);
    const [linhas] = (await db().execute(
      sql`SELECT id FROM brand_themes WHERE is_snapshot = 0 ORDER BY id LIMIT 4`,
    )) as unknown as [{ id: number }[]];
    const ids = linhas.map((l) => l.id);
    const respostas = await Promise.all(
      [...ids, ...ids].map((id) => pedir('POST', `${AP}/temas/${id}/aplicar`, sessoes.global)),
    );
    expect(respostas.map((r) => r.statusCode)).toEqual(respostas.map(() => 200));
    const [ret] = (await db().execute(
      sql`SELECT COUNT(*) AS n FROM brand_themes WHERE is_snapshot = 1`,
    )) as unknown as [{ n: number }[]];
    expect(Number(ret[0]!.n)).toBeLessThanOrEqual(5);
    const [tid] = (await db().execute(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'brand.theme_id'`,
    )) as unknown as [{ v: string }[]];
    expect(ids.map(String)).toContain(tid[0]!.v);
  });

  it('a trava só sai depois do COMMIT: com o COMMIT atrasado, a gravação seguinte já lê a anterior', async () => {
    // Um pool que atrasa o COMMIT de propósito. Se a trava saísse dentro da
    // transação (antes do COMMIT), a gravação seguinte leria o contador sem
    // a anterior e somas se perderiam — foi assim que oito aplicações ao
    // mesmo tempo chegaram a deixar 6 retornos.
    const real = amb.deps.banco.pool;
    const pool = {
      getConnection: async () => {
        const conexao = await real.getConnection();
        return new Proxy(conexao, {
          get(alvo, nome) {
            const valor = Reflect.get(alvo, nome) as unknown;
            if (nome !== 'query') {
              return typeof valor === 'function' ? (valor as (...a: unknown[]) => unknown).bind(alvo) : valor;
            }
            return async (...args: unknown[]) => {
              const texto =
                typeof args[0] === 'string' ? args[0] : (args[0] as { sql?: string } | undefined)?.sql;
              if (/^\s*commit\s*$/i.test(texto ?? '')) await new Promise((r) => setTimeout(r, 150));
              return (alvo.query as (...a: unknown[]) => Promise<unknown>)(...args);
            };
          },
        });
      },
    } as unknown as Banco['pool'];
    const chave = `${P}contador`;
    await db().execute(sql`DELETE FROM settings WHERE setting_key = ${chave}`);
    const somar = () =>
      comTravaDaMarca({ pool }, async (tx) => {
        const [linhas] = (await tx.execute(
          sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${chave}`,
        )) as unknown as [{ v: string }[]];
        const n = String(Number(linhas[0]?.v ?? 0) + 1);
        await tx.execute(
          sql`INSERT INTO settings (setting_key, setting_value) VALUES (${chave}, ${n}) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
        );
      });
    await Promise.all([somar(), somar(), somar(), somar()]);
    const [fim] = (await db().execute(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${chave}`,
    )) as unknown as [{ v: string }[]];
    await db().execute(sql`DELETE FROM settings WHERE setting_key = ${chave}`);
    expect(fim[0]!.v).toBe('4');
  });
});

// ---------------------------------------------------------------------------
// LGPD, tradutor, CSP
// ---------------------------------------------------------------------------

describe('LGPD, tradutor e CSP', () => {
  it('o log não leva o nome, o e-mail, o CSS nem o mural', () => {
    const tudo = log.join('');
    expect(tudo.length).toBeGreaterThan(0);
    for (const proibido of [NOME, EMAIL, 'Hospital Fictício das Folhas', 'Mural', 'fundo.png', 'onerror']) {
      expect(tudo, proibido).not.toContain(proibido);
    }
  });

  it('os endereços antigos da Aparência vão para rotas internas; nada sai do domínio', () => {
    const opcoes = { basePath: '/app', modulos: MODULOS };
    expect(traduzirEnderecoAntigo('m=admin&a=appearance', opcoes)).toEqual({
      caminho: '/app/admin/aparencia',
      exato: true,
    });
    expect(traduzirEnderecoAntigo('m=admin&a=surfaces', opcoes)).toEqual({
      caminho: '/app/admin/aparencia/galeria',
      exato: true,
    });
    expect(traduzirEnderecoAntigo('m=admin&a=theme_preview&id=7', opcoes)).toEqual({
      caminho: '/app/admin/aparencia/temas/7/amostra',
      exato: true,
    });
    expect(traduzirEnderecoAntigo('m=admin&a=theme_preview&id=abc', opcoes)).toBeNull();
    expect(traduzirEnderecoAntigo('m=admin&a=appearance_export', opcoes)).toEqual({
      caminho: '/app/admin/aparencia',
      exato: false,
    });
    expect(traduzirEnderecoAntigo('m=auth&a=portal', opcoes)).toEqual({ caminho: '/app/', exato: true });
    for (const link of [
      'https://example.com/index.php?m=admin&a=appearance',
      '//example.com/index.php?m=admin&a=appearance',
      'index.php?m=admin&a=theme_preview&id=1%2F..%2F..%2F',
      'javascript:alert(1)//index.php?m=admin&a=appearance',
    ]) {
      const d = destinoDoLink(link, { ...opcoes, appUrl: ORIGEM_TESTE });
      if (d) expect(d.caminho.startsWith('/app/'), link).toBe(true);
    }
  });

  it('CSP: logos da base dos uploads — com UPLOADS_URL vazio, <LEGACY_URL>/uploads; com /uploads, o próprio domínio', async () => {
    const atual = await amb.app.inject({ method: 'GET', url: `${API}/marca` });
    expect(String(atual.headers['content-security-policy'])).toContain(`${ORIGEM_TESTE}/uploads/branding/`);
    const virada = await montarAmbiente({
      extra: { DB_NAME: banco, LEGACY_URL: 'https://php.example.com', UPLOADS_URL: '/uploads' },
    });
    try {
      const r = await virada.app.inject({ method: 'GET', url: `${API}/marca` });
      const csp = String(r.headers['content-security-policy']);
      expect(csp).toContain(`${ORIGEM_TESTE}/uploads/branding/`);
      expect(csp).not.toContain('php.example.com');
    } finally {
      await virada.encerrar();
    }
    const antes = await montarAmbiente({ extra: { DB_NAME: banco, LEGACY_URL: 'https://php.example.com' } });
    try {
      const r = await antes.app.inject({ method: 'GET', url: `${API}/marca` });
      expect(String(r.headers['content-security-policy'])).toContain(
        'https://php.example.com/uploads/branding/',
      );
    } finally {
      await antes.encerrar();
    }
  });
});
