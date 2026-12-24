/**
 * Gravação da Aparência PELO MESMO GESTO nos dois lados (docs/porte-aparencia.md
 * §7.1; AP39, AP43–AP44, AP49–AP53, AP57–AP61): o PHP de verdade (php -S,
 * sessão de administrador) e as rotas do app, cada um numa CÓPIA do mesmo
 * banco e com a própria pasta de uploads (temporária). Depois de cada gesto
 * se compara, linha a linha:
 *
 *  - `settings` (`brand.*` e `org_name`), com o nome sorteado das imagens
 *    trocado por um marcador;
 *  - `brand_themes` (menos `id`, datas e a data no nome do retorno);
 *  - as linhas novas de `audit_log` (ação, entidade, id, detalhes; o módulo
 *    com XA7: `branding.*` sem módulo no PHP, `admin` no app);
 *  - o aviso (o flash do PHP × a mensagem da resposta ou o texto que a
 *    tela mostra);
 *  - os arquivos em uploads/branding (bytes) e o arquivo exportado.
 *
 * As divergências deliberadas aparecem como tal: o envio e a remoção de
 * imagem auditados com de/para no app (XA20; no PHP o "antes" é lido depois
 * do envio), a unidade inexistente recusada (XA12). Dados fictícios.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco, Db } from '@unificar/db';
import { Aparencia } from '@unificar/shared';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { PNG_1X1 } from '../apoio/aparencia';
import { raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { apagarBanco, bancoDaCopia, BANCO_TESTE, copiarBanco, nomeDaCopia } from '../apoio/nucleo';
import { ClientePhp, ServidorPhp, type CamposFormulario } from '../apoio/servidorPhp';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;
const P = 'apadif_';
const SENHA = 'Senha@Forte1';
const AP = `${API}/aparencia`;
const PHP_SALVAR = 'index.php?m=admin&a=appearance_save';

const bancoPhp = nomeDaCopia('apa_php');
const bancoNode = nomeDaCopia('apa_node');

let amb: AmbienteTeste;
let php: ServidorPhp;
let raizPhp: RaizDeTeste;
let raizNode: RaizDeTeste;
let ladoPhp: Banco;
let sessao: Sessao;
let cliente: ClientePhp;
let adminId: number;

const dbNode = (): Db => amb.deps.banco.db;
const dbPhp = (): Db => ladoPhp.db;

/** Um ICO 1×1 (cabeçalho ICONDIR + uma entrada apontando um PNG). */
function ico(): Buffer {
  const cab = Buffer.from([0, 0, 1, 0, 1, 0]);
  const entrada = Buffer.alloc(16);
  entrada.writeUInt8(1, 0);
  entrada.writeUInt8(1, 1);
  entrada.writeUInt16LE(1, 4);
  entrada.writeUInt16LE(32, 6);
  entrada.writeUInt32LE(PNG_1X1.length, 8);
  entrada.writeUInt32LE(22, 12);
  return Buffer.concat([cab, entrada, PNG_1X1]);
}

beforeAll(async () => {
  const base = bancoDaCopia(BANCO_TESTE);
  try {
    await limparFixtures(base.db, P);
    adminId = await criarUsuario(base.db, {
      username: `${P}adm`,
      senha: SENHA,
      admin: true,
      email: `${P}adm@example.com`,
      nome: 'Pessoa Fictícia Administradora',
    });
    copiarBanco(bancoPhp);
    copiarBanco(bancoNode);
    await limparFixtures(base.db, P);
  } finally {
    await base.encerrar();
  }
  raizPhp = raizDeTeste();
  raizNode = raizDeTeste();
  php = await ServidorPhp.iniciar(bancoPhp, raizPhp.ambientePhp, {
    raizPublica: raizPhp.publica,
    sessoesProprias: true,
  });
  amb = await montarAmbiente({ extra: { DB_NAME: bancoNode, UPLOADS_DIR: raizNode.uploads } });
  ladoPhp = bancoDaCopia(bancoPhp);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, `${P}adm`, SENHA)).sessao!;
  await dbPhp().execute(sql`DELETE FROM login_attempts`);
  cliente = new ClientePhp(php.url);
  await cliente.entrar(`${P}adm`, SENHA);
  // Abrir a tela semeia os temas prontos nos dois (AP49): o PHP ao desenhar
  // a página (e todo gesto volta para ela), o app no GET /aparencia/temas.
  await cliente.get('index.php?m=admin&a=appearance');
  await pedir('GET', `${AP}/temas`);
}, 120_000);

afterAll(async () => {
  await php?.parar();
  await ladoPhp?.encerrar();
  await amb?.encerrar();
  raizPhp?.apagar();
  raizNode?.apagar();
  apagarBanco(bancoPhp);
  apagarBanco(bancoNode);
});

// ---------------------------------------------------------------------------
// O estado comparado
// ---------------------------------------------------------------------------

const NOME_SORTEADO = /\b(logo|logo_light|favicon|login_bg)_[0-9a-f]{12}\.(\w+)/g;
const semSorteio = (v: string) => v.replace(NOME_SORTEADO, '$1_XXXXXXXXXXXX.$2');

async function configuracoes(db: Db): Promise<Record<string, string | null>> {
  const [linhas] = (await db.execute(
    sql`SELECT setting_key AS k, setting_value AS v FROM settings
         WHERE setting_key LIKE 'brand.%' OR setting_key = 'org_name' ORDER BY setting_key`,
  )) as unknown as [{ k: string; v: string | null }[]];
  return Object.fromEntries(linhas.map((l) => [l.k, l.v === null ? null : semSorteio(l.v)]));
}

interface LinhaTema {
  id: number;
  name: string;
  description: string | null;
  values_json: string;
  is_snapshot: number;
  created_by: number | null;
  aplicado: number;
}

async function temas(db: Db): Promise<LinhaTema[]> {
  const [linhas] = (await db.execute(
    sql`SELECT id, name, description, values_json, is_snapshot, created_by, applied_at IS NOT NULL AS aplicado
          FROM brand_themes ORDER BY id`,
  )) as unknown as [LinhaTema[]];
  return linhas.map((l) => ({
    ...l,
    name: l.name.replace(/ — \d\d\/\d\d \d\d:\d\d$/, ' — DATA'),
    values_json: semSorteio(l.values_json),
    is_snapshot: Number(l.is_snapshot),
    aplicado: Number(l.aplicado),
  }));
}

async function ultimaAuditoria(db: Db): Promise<number> {
  const [l] = (await db.execute(sql`SELECT COALESCE(MAX(id), 0) AS n FROM audit_log`)) as unknown as [
    { n: number }[],
  ];
  return Number(l[0]!.n);
}

interface LinhaAuditoria {
  action: string;
  module: string | null;
  entity: string | null;
  entity_id: string | null;
  details: string | null;
  user_id: number | null;
}

async function auditoriaDesde(db: Db, desde: number): Promise<LinhaAuditoria[]> {
  const [linhas] = (await db.execute(
    sql`SELECT action, module, entity, entity_id, details, user_id FROM audit_log WHERE id > ${desde} ORDER BY id`,
  )) as unknown as [LinhaAuditoria[]];
  return linhas.map((l) => ({ ...l, details: l.details === null ? null : semSorteio(l.details) }));
}

/** XA7: o PHP grava `branding.*` sem módulo; o app, com `admin`. O resto é igual. */
function comModuloDoApp(l: LinhaAuditoria): LinhaAuditoria {
  return l.action.startsWith('branding.') && l.module === null ? { ...l, module: 'admin' } : l;
}

function arquivosDaMarca(raiz: RaizDeTeste): Record<string, string> {
  const pasta = join(raiz.uploads, 'branding');
  if (!existsSync(pasta)) return {};
  return Object.fromEntries(
    readdirSync(pasta)
      .sort()
      .map((n) => [semSorteio(n), readFileSync(join(pasta, n)).toString('base64')]),
  );
}

/** Os dois lados no mesmo estado (settings, temas, arquivos). */
async function mesmoEstado(rotulo: string): Promise<void> {
  expect(await configuracoes(dbNode()), `${rotulo}: settings`).toEqual(await configuracoes(dbPhp()));
  expect(await temas(dbNode()), `${rotulo}: brand_themes`).toEqual(await temas(dbPhp()));
  expect(arquivosDaMarca(raizNode), `${rotulo}: uploads/branding`).toEqual(arquivosDaMarca(raizPhp));
}

interface Gesto {
  /** O texto do flash do PHP. */
  flashPhp: string[];
  /** A resposta do app. */
  status: number;
  corpo: Record<string, unknown>;
  auditPhp: LinhaAuditoria[];
  auditNode: LinhaAuditoria[];
}

/** Faz o gesto nos dois lados e devolve o que cada um disse e auditou. */
async function gesto(
  noPhp: () => Promise<{ avisos: { texto: string }[] }>,
  noNode: () => Promise<{ statusCode: number; body: string }>,
): Promise<Gesto> {
  const [a, b] = [await ultimaAuditoria(dbPhp()), await ultimaAuditoria(dbNode())];
  const rp = await noPhp();
  const rn = await noNode();
  let corpo: Record<string, unknown>;
  try {
    corpo = JSON.parse(rn.body) as Record<string, unknown>;
  } catch {
    corpo = { texto: rn.body };
  }
  return {
    flashPhp: rp.avisos.map((x) => x.texto.replace(/^\s*<i[^>]*><\/i>\s*/, '').trim()),
    status: rn.statusCode,
    corpo,
    auditPhp: await auditoriaDesde(dbPhp(), a),
    auditNode: await auditoriaDesde(dbNode(), b),
  };
}

const salvarPhp = (campos: CamposFormulario) => cliente.postar(PHP_SALVAR, { op: 'save', ...campos });
const pedir = (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: unknown, headers = {}) =>
  amb.app.inject({
    method,
    url,
    ...comSessao(sessao, headers),
    ...(payload === undefined ? {} : { payload: payload as string }),
  });
const salvarNode = (campos: Record<string, string>) => pedir('PUT', AP, campos);

// ---------------------------------------------------------------------------
// Salvar (AP39–AP42)
// ---------------------------------------------------------------------------

describe('salvar a aparência', () => {
  const formulario: Record<string, string> = {
    name: '  Hospital Fictício Central ',
    short_name: 'HFC',
    primary: '#ABC',
    accent: 'azul',
    sidebar_bg: ' #112233 ',
    sidebar_text: '#e2e8f0',
    radius: '99',
    font: 'inter',
    density: 'compact',
    theme_mode: 'auto',
    theme_toggle: '1',
    topbar_style: 'outro',
    home_greeting: '1',
    home_title: 'Bom dia, {primeiro_nome}',
    home_subtitle: '',
    home_message: '<p>Aviso <b>importante</b></p><script>alert(1)</script>',
    home_message_tone: 'warning',
    home_layout: 'lista',
    login_message: 'Bem-vindo ao portal',
    custom_css: '.portal-x{color:red}',
  };

  it('valores bons e ruins: as mesmas chaves, o org_name, a auditoria de/para e o aviso', async () => {
    const g = await gesto(
      () => salvarPhp(formulario),
      () => salvarNode(formulario),
    );
    expect(g.status).toBe(200);
    // XA27 (revisão 1, web1-01): o PHP guarda a cor anterior em silêncio; o
    // app guarda a mesma e avisa qual campo não valeu.
    expect(g.flashPhp).toEqual([M.salva]);
    expect(g.corpo.mensagem).toBe(M.salvaMas([M.corInvalida(A.ROTULOS_DAS_CORES.accent)]));
    expect(g.auditNode).toEqual(g.auditPhp.map(comModuloDoApp));
    expect(g.auditNode).toHaveLength(1);
    expect(g.auditNode[0]!.action).toBe('branding.save');
    // XA21 (PDA12): o PHP copia para org_name o nome que estava no cache do
    // Branding ANTES de gravar (um passo atrás); o app copia o nome gravado.
    const semOrg = ({ org_name: _o, ...resto }: Record<string, string | null>) => resto;
    expect(semOrg(await configuracoes(dbNode()))).toEqual(semOrg(await configuracoes(dbPhp())));
    expect(await temas(dbNode())).toEqual(await temas(dbPhp()));
    const c = await configuracoes(dbNode());
    expect(c['brand.primary']).toBe('#abc');
    expect(c['org_name']).toBe('Hospital Fictício Central');
    expect((await configuracoes(dbPhp()))['org_name']).toBeUndefined();
  });

  it('o mesmo formulário de novo: "sem alterações" (e o org_name do PHP alcança o do app)', async () => {
    const g = await gesto(
      () => salvarPhp(formulario),
      () => salvarNode(formulario),
    );
    expect(g.auditNode).toEqual(g.auditPhp.map(comModuloDoApp));
    expect(g.auditNode[0]!.details).toBe(M.semAlteracoes);
    expect(g.flashPhp).toEqual([M.salva]);
    expect(g.corpo.mensagem).toBe(M.salvaMas([M.corInvalida(A.ROTULOS_DAS_CORES.accent)]));
    await mesmoEstado('sem alterações');
  });

  it.each([
    ['alterado pelo filtro', '.a{color:red} @import url(http://example.com/x.css); .b{color:blue}'],
    ['recusado inteiro', '@imp@importort "x";'],
    ['cortado (mais de 16 384 caracteres)', `${'.c{color:red}'.repeat(1300)}.d{color:blue}`],
  ])('CSS %s: o mesmo gravado e o mesmo aviso', async (_rotulo, css) => {
    const g = await gesto(
      () => salvarPhp({ custom_css: css }),
      () => salvarNode({ custom_css: css }),
    );
    expect(g.status).toBe(200);
    expect(g.flashPhp).toEqual([g.corpo.mensagem]);
    expect(g.auditNode).toEqual(g.auditPhp.map(comModuloDoApp));
    await mesmoEstado(`css ${_rotulo}`);
  });

  it('PDA6: CSS só de espaços — o mesmo gravado (vazio); o PHP avisa "recusado", o app não', async () => {
    const g = await gesto(
      () => salvarPhp({ custom_css: '    ' }),
      () => salvarNode({ custom_css: '    ' }),
    );
    expect(g.flashPhp).toEqual([M.salvaMas([M.cssRecusado])]);
    expect(g.corpo).toEqual({ avisos: [], mensagem: M.salva });
    expect(g.auditNode).toEqual(g.auditPhp.map(comModuloDoApp));
    await mesmoEstado('css só espaços');
  });

  it('mural com acentos, emoji e marcação perigosa; números e marcadores nas bordas', async () => {
    const campos = {
      home_message:
        '<h2>Olá 😀</h2><a href="javascript:alert(1)">x</a><img src=x onerror=alert(1)><ul><li>ação</li></ul>',
      font_size: '0',
      login_card_width: 'abc',
      sidebar_width: '1e3',
      topbar_height: '-5',
      home_show_desc: 'on',
      home_show_icons: '1',
      theme_toggle: '0',
      home_columns: '5',
      login_footer: 'x'.repeat(450),
    };
    const g = await gesto(
      () => salvarPhp(campos),
      () => salvarNode(campos),
    );
    expect(g.auditNode).toEqual(g.auditPhp.map(comModuloDoApp));
    await mesmoEstado('mural e bordas');
  });
});

// ---------------------------------------------------------------------------
// Imagens (AP43, AP44)
// ---------------------------------------------------------------------------

describe('imagens', () => {
  const enviarPhp = (campo: string, nome: string, bytes: Buffer, tipo: string) =>
    salvarPhp({ [campo]: new File([bytes], nome, { type: tipo }) });
  const enviarNode = (campo: string, nome: string, bytes: Buffer, tipo: string) => {
    const m = multipart({}, { arquivo: { nome, tipo, bytes } });
    return pedir('POST', `${AP}/imagens/${campo}`, m.payload, m.headers);
  };

  it('PNG no logotipo: mesmo arquivo, mesma chave; auditoria com de/para no app (XA20)', async () => {
    const g = await gesto(
      () => enviarPhp('logo', 'logo.png', PNG_1X1, 'image/png'),
      () => enviarNode('logo', 'logo.png', PNG_1X1, 'image/png'),
    );
    expect(g.status).toBe(200);
    expect(g.flashPhp).toEqual([M.salva]);
    await mesmoEstado('envio do logo');
    expect(Object.keys(arquivosDaMarca(raizNode))).toEqual(['logo_XXXXXXXXXXXX.png']);
    // No PHP o "antes" é lido depois do envio: a linha diz "sem alterações".
    expect(g.auditPhp.map((l) => [l.action, l.details])).toEqual([['branding.save', M.semAlteracoes]]);
    expect(g.auditNode.map((l) => [l.action, l.module, JSON.parse(l.details!) as unknown])).toEqual([
      [
        'branding.save',
        'admin',
        {
          alterados: ['logo'],
          valores: { logo: { de: '', para: 'uploads/branding/logo_XXXXXXXXXXXX.png' } },
        },
      ],
    ]);
  });

  it('PNG com nome .svg: o tipo vem do conteúdo; o anterior é apagado do disco', async () => {
    await gesto(
      () => enviarPhp('logo', 'disfarce.svg', PNG_1X1, 'image/svg+xml'),
      () => enviarNode('logo', 'disfarce.svg', PNG_1X1, 'image/svg+xml'),
    );
    await mesmoEstado('png com nome svg');
    expect(Object.keys(arquivosDaMarca(raizNode))).toEqual(['logo_XXXXXXXXXXXX.png']);
  });

  it('ICO: aceito no favicon, recusado no logotipo com o mesmo texto', async () => {
    const g1 = await gesto(
      () => enviarPhp('favicon', 'f.ico', ico(), 'image/x-icon'),
      () => enviarNode('favicon', 'f.ico', ico(), 'image/x-icon'),
    );
    expect(g1.status).toBe(200);
    await mesmoEstado('favicon ico');
    const g2 = await gesto(
      () => enviarPhp('logo_light', 'l.ico', ico(), 'image/x-icon'),
      () => enviarNode('logo_light', 'l.ico', ico(), 'image/x-icon'),
    );
    expect(g2.status).toBe(422);
    expect(g2.flashPhp).toEqual([
      M.salvaMas([M.avisoDeImagem(A.IMAGENS_DA_TELA.logo_light.rotulo, M.imagemFormato)]),
    ]);
    expect(g2.corpo.mensagem).toBe(M.imagemFormato);
    await mesmoEstado('logo claro ico recusado');
  });

  it('texto com nome .png: recusado nos dois', async () => {
    const texto = Buffer.from('isto não é imagem\n');
    const g = await gesto(
      () => enviarPhp('login_bg', 'fundo.png', texto, 'image/png'),
      () => enviarNode('login_bg', 'fundo.png', texto, 'image/png'),
    );
    expect(g.status).toBe(422);
    expect(g.flashPhp[0]).toContain(String(g.corpo.mensagem));
    await mesmoEstado('texto recusado');
  });

  it('remover: a chave some e o arquivo sai do disco nos dois', async () => {
    const g = await gesto(
      () => salvarPhp({ remove_favicon: '1' }),
      () => pedir('DELETE', `${AP}/imagens/favicon`),
    );
    expect(g.status).toBe(200);
    await mesmoEstado('remover favicon');
    expect(Object.keys(arquivosDaMarca(raizNode))).toEqual(['logo_XXXXXXXXXXXX.png']);
    expect(g.auditNode.map((l) => JSON.parse(l.details!) as unknown)).toEqual([
      {
        alterados: ['favicon'],
        valores: { favicon: { de: 'uploads/branding/favicon_XXXXXXXXXXXX.ico', para: '' } },
      },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Página inicial (AP26–AP29): o que o PHP desenha × o /me
// ---------------------------------------------------------------------------

describe('página inicial com a marca', () => {
  it('título com {primeiro_nome}, linha de apoio padrão e mural filtrado', async () => {
    const pagina = await cliente.get('index.php');
    const r = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(sessao) });
    const inicio = r.json<{ inicio: Aparencia.InicioDaMarca }>().inicio;
    const titulo = /<h1 class="h4 mb-1">([\s\S]*?)<\/h1>/.exec(pagina.corpo)?.[1];
    const apoio = /<p class="text-muted mb-0">([\s\S]*?)<\/p>/.exec(pagina.corpo)?.[1];
    const mural = /<div class="alert [^"]*portal-home-mural">\s*([\s\S]*?)\s*<\/div>\s*\n/.exec(
      pagina.corpo,
    )?.[1];
    expect(inicio.titulo).toBe('Bom dia, Pessoa');
    expect(titulo).toBe(inicio.titulo);
    expect(apoio).toBe(inicio.subtitulo);
    expect(mural?.trim()).toBe(inicio.mural.trim());
    expect(inicio.formato).toBe('lista');
    expect(pagina.corpo).toContain('portal-home-lista');
  });
});

// ---------------------------------------------------------------------------
// Exportar e importar (AP58, AP59)
// ---------------------------------------------------------------------------

describe('exportar e importar', () => {
  it('o arquivo exportado é o mesmo (menos a hora) e tem o mesmo nome', async () => {
    const p = await cliente.baixar('index.php?m=admin&a=appearance_export');
    const n = await pedir('GET', `${AP}/exportar`);
    expect(n.statusCode).toBe(200);
    const semHora = (t: string) => t.replace(/"_gerado_em": "[^"]+"/, '"_gerado_em": "X"');
    expect(semHora(n.body)).toBe(semHora(p.bytes.toString('utf8')));
    expect(n.headers['content-disposition']).toBe(p.cabecalhos.get('content-disposition'));
    expect(n.headers['content-disposition']).toMatch(
      /filename="tema-hospital-fict-cio-central-\d{4}-\d\d-\d\d\.json"/,
    );
  });

  const importarPhp = (arquivo?: { nome: string; bytes: Buffer }) =>
    cliente.postar(PHP_SALVAR, {
      op: 'import',
      ...(arquivo
        ? { theme_file: new File([arquivo.bytes], arquivo.nome, { type: 'application/json' }) }
        : {}),
    });
  const importarNode = (arquivo?: { nome: string; bytes: Buffer }) => {
    const m = multipart(
      { op: 'import' },
      arquivo ? { theme_file: { nome: arquivo.nome, tipo: 'application/json', bytes: arquivo.bytes } } : {},
    );
    return pedir('POST', `${AP}/importar`, m.payload, m.headers);
  };

  it.each([
    [
      'um tema válido (chaves ausentes voltam ao padrão)',
      JSON.stringify({
        primary: '#0F766E',
        accent: 1,
        radius: 12.5,
        theme_toggle: true,
        home_title: ['x'],
        logo: 'evil.png',
      }),
      M.importado,
      200,
    ],
    ['uma lista JSON (tudo volta ao padrão)', '[1, 2, 3]', M.importado, 200],
    ['JSON quebrado', '{"primary": ', M.importarNaoJson, 422],
    ['texto que não é JSON', 'nada aqui', M.importarNaoJson, 422],
    ['arquivo acima de 256 KB', JSON.stringify({ name: 'x'.repeat(262_200) }), M.importarInvalido, 422],
  ])('%s', async (_rotulo, conteudo, mensagem, status) => {
    const arquivo = { nome: 'tema.json', bytes: Buffer.from(conteudo) };
    const g = await gesto(
      () => importarPhp(arquivo),
      () => importarNode(arquivo),
    );
    expect(g.status).toBe(status);
    expect(g.flashPhp).toEqual([mensagem]);
    if (status !== 200) expect(g.corpo.mensagem).toBe(mensagem);
    expect(g.auditNode).toEqual(g.auditPhp.map(comModuloDoApp));
    await mesmoEstado(`importar ${_rotulo}`);
  });

  it('sem arquivo', async () => {
    const g = await gesto(
      () => importarPhp(),
      () => importarNode(),
    );
    expect(g.flashPhp).toEqual([M.importarSemArquivo]);
    expect(g.corpo.mensagem).toBe(M.importarSemArquivo);
    await mesmoEstado('importar sem arquivo');
  });
});

// ---------------------------------------------------------------------------
// Temas salvos (AP49–AP53)
// ---------------------------------------------------------------------------

describe('temas salvos', () => {
  it('os 7 prontos semeados ao abrir a tela, e só uma vez', async () => {
    await cliente.get('index.php?m=admin&a=appearance');
    const r = await pedir('GET', `${AP}/temas`);
    expect(r.statusCode).toBe(200);
    await mesmoEstado('semear');
    expect((await temas(dbNode())).filter((t) => t.created_by === null)).toHaveLength(
      Object.keys(A.TEMAS_PRONTOS).length,
    );
  });

  it('salvar duas vezes com o mesmo nome: "(2)"; descrição vazia vira NULL', async () => {
    for (const [nome, descricao] of [
      ['  Meu tema fictício  ', ''],
      ['Meu tema fictício', 'Para o plantão'],
    ]) {
      const g = await gesto(
        () => cliente.postar('index.php?m=admin&a=theme_save', { nome, descricao }),
        () => pedir('POST', `${AP}/temas`, { nome, descricao }),
      );
      expect(g.status).toBe(200);
      expect(g.flashPhp).toEqual([M.temaSalvo]);
      expect(g.auditNode).toEqual(g.auditPhp);
    }
    await mesmoEstado('salvar tema');
    const nomes = (await temas(dbNode())).map((t) => t.name);
    expect(nomes.slice(-2)).toEqual(['Meu tema fictício', 'Meu tema fictício (2)']);
  });

  it('aplicar: retorno "Antes de …", conjunto completo, theme_id, applied_at e auditoria', async () => {
    const { id } = (await temas(dbNode()))[0]!;
    const g = await gesto(
      () => cliente.postar('index.php?m=admin&a=theme_apply', { id: String(id) }),
      () => pedir('POST', `${AP}/temas/${id}/aplicar`),
    );
    expect(g.status).toBe(200);
    expect(g.flashPhp).toEqual([M.temaAplicado]);
    expect(g.auditNode).toEqual(g.auditPhp);
    await mesmoEstado('aplicar');
    expect((await configuracoes(dbNode()))['brand.theme_id']).toBe(String(id));
  });

  it('aplicar 7 vezes: ficam só os 5 retornos mais recentes', async () => {
    const ids = (await temas(dbNode())).filter((t) => t.is_snapshot === 0).map((t) => t.id);
    for (let i = 0; i < 7; i++) {
      const id = ids[i % ids.length]!;
      await gesto(
        () => cliente.postar('index.php?m=admin&a=theme_apply', { id: String(id) }),
        () => pedir('POST', `${AP}/temas/${id}/aplicar`),
      );
    }
    await mesmoEstado('poda');
    expect((await temas(dbNode())).filter((t) => t.is_snapshot === 1)).toHaveLength(5);
  });

  it('desfazer pelo retorno: o nome vira "Antes de o tema anterior"', async () => {
    const retorno = (await temas(dbNode())).filter((t) => t.is_snapshot === 1).pop()!;
    await gesto(
      () => cliente.postar('index.php?m=admin&a=theme_apply', { id: String(retorno.id) }),
      () => pedir('POST', `${AP}/temas/${retorno.id}/aplicar`),
    );
    await mesmoEstado('desfazer');
    expect((await temas(dbNode())).some((t) => t.name === 'Antes de o tema anterior — DATA')).toBe(true);
  });

  it('tema inexistente: o mesmo texto ao aplicar e ao excluir; excluir um que existe', async () => {
    const g1 = await gesto(
      () => cliente.postar('index.php?m=admin&a=theme_apply', { id: '999999' }),
      () => pedir('POST', `${AP}/temas/999999/aplicar`),
    );
    expect(g1.status).toBe(404);
    expect(g1.flashPhp).toEqual([g1.corpo.mensagem]);
    const g2 = await gesto(
      () => cliente.postar('index.php?m=admin&a=theme_delete', { id: '999999' }),
      () => pedir('DELETE', `${AP}/temas/999999`),
    );
    expect(g2.status).toBe(404);
    expect(g2.flashPhp).toEqual([g2.corpo.mensagem]);
    const alvo = (await temas(dbNode())).find((t) => t.name === 'Meu tema fictício (2)')!;
    const g3 = await gesto(
      () => cliente.postar('index.php?m=admin&a=theme_delete', { id: String(alvo.id) }),
      () => pedir('DELETE', `${AP}/temas/${alvo.id}`),
    );
    expect(g3.status).toBe(200);
    expect(g3.flashPhp).toEqual([M.temaExcluido]);
    expect(g3.auditNode).toEqual(g3.auditPhp);
    await mesmoEstado('excluir tema');
  });
});

// ---------------------------------------------------------------------------
// Restaurar (AP57)
// ---------------------------------------------------------------------------

describe('restaurar', () => {
  it('mantendo as imagens: as chaves voltam ao padrão, o logo fica, theme_id não muda', async () => {
    const g = await gesto(
      () => cliente.postar(PHP_SALVAR, { op: 'reset', keep_images: '1' }),
      () => pedir('POST', `${AP}/restaurar`, { manterImagens: true }),
    );
    expect(g.status).toBe(200);
    expect(g.flashPhp).toEqual([M.restaurada]);
    expect(g.auditNode).toEqual(g.auditPhp.map(comModuloDoApp));
    await mesmoEstado('restaurar mantendo');
    expect(Object.keys(arquivosDaMarca(raizNode))).toEqual(['logo_XXXXXXXXXXXX.png']);
  });

  it('sem manter: as imagens saem do disco', async () => {
    const g = await gesto(
      () => cliente.postar(PHP_SALVAR, { op: 'reset' }),
      () => pedir('POST', `${AP}/restaurar`, { manterImagens: false }),
    );
    expect(g.flashPhp).toEqual([M.restaurada]);
    await mesmoEstado('restaurar tudo');
    expect(arquivosDaMarca(raizNode)).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Identidade por unidade (AP60, AP61)
// ---------------------------------------------------------------------------

describe('identidade por unidade', () => {
  let unidade = 0;
  beforeAll(async () => {
    for (const db of [dbPhp(), dbNode()]) {
      await db.execute(sql`INSERT INTO doc_hospitals (id, name) VALUES (9001, 'Unidade Norte Fictícia')`);
    }
    unidade = 9001;
  });

  it('nome e cores: vazio herda, cor normalizada, auditoria com a unidade', async () => {
    const campos = { name: '  Unidade Norte  ', primary: '#9D174D', accent: '' };
    const g = await gesto(
      () =>
        cliente.postar('index.php?m=admin&a=appearance_unit_save', { unidade: String(unidade), ...campos }),
      () => pedir('PUT', `${AP}/unidades/${unidade}`, campos),
    );
    expect(g.status).toBe(200);
    expect(g.flashPhp).toEqual([M.unidadeSalva]);
    expect(g.auditNode).toEqual(g.auditPhp);
    await mesmoEstado('unidade');
    const c = await configuracoes(dbNode());
    expect(c[`brand.unit.${unidade}.primary`]).toBe('#9d174d');
    expect(c[`brand.unit.${unidade}.accent`]).toBeNull();
  });

  it('XA12: unidade que não existe — o PHP grava chaves órfãs (PDA7), o app recusa', async () => {
    const g = await gesto(
      () => cliente.postar('index.php?m=admin&a=appearance_unit_save', { unidade: '999', name: 'Órfã' }),
      () => pedir('PUT', `${AP}/unidades/999`, { name: 'Órfã' }),
    );
    expect(g.status).toBe(404);
    expect(g.corpo.mensagem).toBe(M.unidadeInvalida);
    expect((await configuracoes(dbPhp()))['brand.unit.999.name']).toBe('Órfã');
    expect((await configuracoes(dbNode()))['brand.unit.999.name']).toBeUndefined();
    expect(g.auditNode).toEqual([]);
  });

  it('a auditoria das gravações é da pessoa, sem nome nem e-mail no texto', async () => {
    const [linhas] = (await dbNode().execute(
      sql`SELECT user_id, details FROM audit_log WHERE action LIKE 'branding.%' OR action LIKE 'appearance.%'`,
    )) as unknown as [{ user_id: number; details: string | null }[]];
    expect(linhas.length).toBeGreaterThan(5);
    for (const l of linhas) {
      expect(l.user_id).toBe(adminId);
      expect(l.details ?? '').not.toContain('Administradora');
      expect(l.details ?? '').not.toContain('@example.com');
    }
  });
});
