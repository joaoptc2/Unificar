/**
 * Interoperação PHP ⇄ app novo sobre as MESMAS linhas (o estrangulamento:
 * as duas telas convivem no mesmo banco até a virada).
 *
 *  1. Um documento gravado pelo app novo é aberto pelo PHP de verdade
 *     (php -S, render.php) e o papel sai com o MESMO HTML que o app novo
 *     serve — visualização, versão do histórico e cópia pública. A única
 *     diferença é a barra de ações, que no app novo fica na tela (D7), e o
 *     nonce da CSP nos <style>/<script>.
 *  2. Um documento gravado pelo PHP é lido, editado e versionado pelo app
 *     novo; o PHP continua a numeração a partir da versão do app novo; uma
 *     restauração no app novo é vista igual pelo PHP.
 *
 * O LEGACY_URL do app novo é a origem do php -S: as URLs das imagens do
 * layout (logo, fundos) saem iguais nos dois lados.
 */
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { intraDocumentVersions, intraDocuments, intraLayouts } from '@unificar/db';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { limparDocumentosELayouts } from '../apoio/intranet';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dint_';
const SENHA = 'Senha@Forte1';
const TODAS = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.delete', 'documents.publish',
  'documents.export', 'history.view', 'history.restore', 'layouts.view',
]; // prettier-ignore

let amb: AmbienteTeste;
let php: ServidorPhp;
let ts: Sessao;
let cliente: ClientePhp;
let pessoaId: number;
let layoutPagina: number;
let layoutCapa: number;
const json = { 'content-type': 'application/json' };

/** O papel do PHP sem a barra de ações (DocLayout.php:500-502). */
function semBarra(html: string): string {
  return html.replace(/ {4}<div class="intra-toolbar">[\s\S]*?<\/div>\n/, '');
}

/** O papel do app novo sem o nonce da CSP. */
function semNonce(html: string): string {
  return html.replace(/ nonce="[^"]+"/g, '');
}

async function papelTs(url: string, sessao: Sessao | null = ts): Promise<string> {
  const r = await amb.app.inject({
    method: 'GET',
    url: `${API}${url}`,
    ...(sessao ? comSessao(sessao) : {}),
  });
  expect(r.statusCode, r.body.slice(0, 200)).toBe(200);
  return semNonce(r.body);
}

async function papelPhp(c: ClientePhp, url: string): Promise<string> {
  const r = await c.get(url);
  expect(r.status, `${url}: ${r.corpo.slice(0, 300)} ${php.log()}`).toBe(200);
  return semBarra(r.corpo);
}

/** Compara linha a linha, para a falha apontar onde diverge. */
function mesmoHtml(ts: string, php: string, contexto: string) {
  const a = ts.split('\n');
  const b = php.split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      expect({ linha: i + 1, ts: a[i] }, contexto).toEqual({ linha: i + 1, ts: b[i] });
    }
  }
  expect(ts).toBe(php);
}

beforeAll(async () => {
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
  amb = await montarAmbiente({ extra: { LEGACY_URL: php.url } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentosELayouts(db, P);
  const hash = await gerarHashSenha(SENHA);
  pessoaId = await criarUsuario(db, { username: `${P}a`, hash, nome: 'Pessoa Interop' });
  await conceder(db, 'user', pessoaId, 'intranet', TODAS);
  await limparTentativas(amb.deps);
  ts = (await entrar(amb.app, `${P}a`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(`${P}a`, SENHA);

  const [l] = await db.insert(intraLayouts).values({
    name: `${P}Timbrado`,
    kind: 'page',
    pageSize: 'A4',
    orientation: 'portrait',
    marginTop: 25,
    headerHtml: '<p style="text-align: center;">{{logo}} <strong>{{org}}</strong> — {{titulo}}</p>',
    headerHeight: 18,
    footerHtml: '<p>{{autor}} · {{data}} · v{{versao}}</p>',
    footerHeight: 0,
    customCss: '.doc-content h1 { color: #123456; }',
    fonts: '["Arial","Times New Roman"]',
    fontSizes: '["10pt","12pt","14pt"]',
    defaultFont: 'Arial',
    defaultFontSize: '12pt',
    logoPath: 'uploads/layouts/logo_0123456789abcdef.png',
    backgroundPath: 'uploads/layouts/background_0123456789abcdef.png',
  });
  layoutPagina = l.insertId;
  const [c] = await db.insert(intraLayouts).values({
    name: `${P}Capa`,
    kind: 'cover',
    coverHtml: '<h1>{{titulo}}</h1><p>{{subtitulo}}</p>',
    coverBackgroundPath: 'uploads/layouts/cover_background_0123456789abcdef.png',
  });
  layoutCapa = c.insertId;
}, 60_000);

afterAll(async () => {
  const db = amb.deps.banco.db;
  await limparDocumentosELayouts(db, P);
  await limparFixtures(db, P);
  await php?.parar();
  await amb.encerrar();
});

const CONTEUDO =
  '<h1>Procedimento</h1>' +
  '<p class="ql-align-justify"><span style="color: rgb(230, 0, 0);">Texto</span> com <em>ênfase</em>, ' +
  '<s>tachado</s>, <sub>sub</sub> e <a href="https://exemplo.org/a?b=1&amp;c=2" target="_blank">link</a>.</p>' +
  '<ol><li data-list="ordered"><span class="ql-ui" contenteditable="false"></span>um</li>' +
  '<li data-list="bullet" class="ql-indent-1"><span class="ql-ui" contenteditable="false"></span>dois</li></ol>' +
  '<blockquote>citação</blockquote><pre data-language="plain">código\n  recuado</pre>' +
  '<table><tbody><tr><td colspan="2">a</td></tr><tr><td>b</td><td>c</td></tr></tbody></table>' +
  '<p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="></p>';

describe('ramos do papel sem outro teste (fid-02): autor, data e layout herdado', () => {
  it('autor de updated_by, data do updated_at e versão sem layout herdando o do documento — o mesmo papel do PHP', async () => {
    const db = amb.deps.banco.db;
    const outra = await criarUsuario(db, { username: `${P}outra`, hash: null, nome: 'Outra Pessoa G' });
    const [a5] = await db.insert(intraLayouts).values({
      name: `${P}A5`,
      kind: 'page',
      pageSize: 'A5',
      orientation: 'portrait',
      footerHtml: '<p>{{autor}}|{{data}}|v{{versao}}</p>',
    });
    const [d] = await db.insert(intraDocuments).values({
      title: `${P}Ramos do papel`,
      layoutId: a5.insertId,
      contentHtml: '<p>versão dois</p>',
      publicToken: [...crypto.getRandomValues(new Uint8Array(16))]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(''),
      currentVersion: 2,
      createdBy: pessoaId,
      updatedBy: outra,
    });
    const id = d.insertId;
    // v1 sem layout (NULL): o papel da v1 usa o layout do documento (render.php:109, M13)
    await db.insert(intraDocumentVersions).values([
      {
        documentId: id,
        version: 1,
        title: `${P}Ramos do papel`,
        layoutId: null,
        contentHtml: '<p>versão um</p>',
      },
      {
        documentId: id,
        version: 2,
        title: `${P}Ramos do papel`,
        layoutId: a5.insertId,
        contentHtml: '<p>versão dois</p>',
      },
    ]);
    // data antiga: o papel mostra o updated_at, não a data de hoje (M23)
    await db.execute(sql`UPDATE intra_documents SET updated_at = '2020-03-04 10:00:00' WHERE id = ${id}`);

    for (const v of [0, 1]) {
      const html = await papelTs(`/intranet/documentos/${id}/pagina${v ? `?v=${v}` : ''}`);
      // autor = updated_by antes de created_by (render.php:121, M14)
      expect(html).toContain(`<p>Outra Pessoa G|04/03/2020|v${v || 2}</p>`);
      expect(html).toContain('@page { size: 148mm 210mm; margin: 0; }');
      mesmoHtml(
        html,
        await papelPhp(cliente, `index.php?m=intranet&page=view&id=${id}${v ? `&v=${v}` : ''}`),
        `ramos v${v}`,
      );
    }
  });
});

describe('gravado pelo app novo → aberto e renderizado pelo PHP com o mesmo HTML', () => {
  let id: number;
  let token: string;

  it('visualização: o papel do PHP é o mesmo, byte a byte (fora a barra e o nonce)', async () => {
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/intranet/documentos`,
      ...comSessao(ts, json),
      payload: JSON.stringify({
        titulo: `${P}Documento <do> "app" novo & cia`,
        conteudoHtml: CONTEUDO,
        layoutId: layoutPagina,
        capaLayoutId: layoutCapa,
        capaHtml: '<h1>{{titulo}}</h1><p>Capa própria — {{org}}</p>',
        fonte: 'Times New Roman',
        tamanho: '14pt',
        status: 'published',
        publico: true,
        nota: 'criado no app novo',
      }),
    });
    expect(r.statusCode, r.body).toBe(200);
    id = r.json<{ id: number }>().id;
    const [d] = await amb.deps.banco.db.select().from(intraDocuments).where(eq(intraDocuments.id, id));
    token = d!.publicToken;

    const html = await papelTs(`/intranet/documentos/${id}/pagina`);
    expect(html).toContain('Capa própria');
    expect(html).toContain('<p>Pessoa Interop · ');
    mesmoHtml(html, await papelPhp(cliente, `index.php?m=intranet&page=view&id=${id}`), 'visualização');
  });

  it('versão do histórico: a v1 depois de uma edição no app novo', async () => {
    const r = await amb.app.inject({
      method: 'PUT',
      url: `${API}/intranet/documentos/${id}`,
      ...comSessao(ts, json),
      payload: JSON.stringify({
        titulo: `${P}Documento editado`,
        conteudoHtml: '<p>Segunda versão.</p>',
        layoutId: layoutPagina,
        status: 'published',
        publico: true,
      }),
    });
    expect(r.json<{ versaoAtual: number }>().versaoAtual).toBe(2);
    mesmoHtml(
      await papelTs(`/intranet/documentos/${id}/pagina?v=1`),
      await papelPhp(cliente, `index.php?m=intranet&page=view&id=${id}&v=1`),
      'versão 1',
    );
    mesmoHtml(
      await papelTs(`/intranet/documentos/${id}/pagina`),
      await papelPhp(cliente, `index.php?m=intranet&page=view&id=${id}`),
      'versão 2',
    );
  });

  it('cópia pública: o mesmo papel, sem login nos dois lados', async () => {
    const anonimo = new ClientePhp(php.url);
    mesmoHtml(
      await papelTs(`/publico/intranet/documento/pagina?token=${token}`, null),
      await papelPhp(anonimo, `index.php?m=intranet&page=public&token=${token}`),
      'cópia pública',
    );
    // despublicado no app novo → o link antigo do PHP também fecha
    await amb.app.inject({
      method: 'PUT',
      url: `${API}/intranet/documentos/${id}`,
      ...comSessao(ts, json),
      payload: JSON.stringify({
        titulo: `${P}Documento editado`,
        conteudoHtml: '<p>Segunda versão.</p>',
        layoutId: layoutPagina,
        status: 'published',
        publico: false,
      }),
    });
    expect((await anonimo.get(`index.php?m=intranet&page=public&token=${token}`)).status).toBe(404);
  });
});

describe('pré-visualizações de layout: o mesmo papel de amostra nos dois lados', () => {
  it('pela Intranet (R58) e pela Administração (R97), com e sem modelo de capa', async () => {
    for (const l of [layoutPagina, layoutCapa]) {
      mesmoHtml(
        await papelTs(`/intranet/layouts/${l}/previa`),
        await papelPhp(cliente, `index.php?m=intranet&page=preview&id=${l}`),
        `prévia da Intranet ${l}`,
      );
      mesmoHtml(
        await papelTs(`/layouts/${l}/previa`),
        await papelPhp(cliente, `index.php?m=admin&a=layout_preview&id=${l}`),
        `prévia da Administração ${l}`,
      );
    }
  });
});

describe('gravado pelo PHP → lido, editado e versionado pelo app novo', () => {
  let id: number;

  it('o app novo lê o documento do PHP, edita (v2) e o PHP continua de lá (v3); restauração vista igual', async () => {
    const r = await cliente.postar('index.php?m=intranet&page=editor', {
      title: `${P}Criado no PHP`,
      content: '<p>Escrito na <strong>tela antiga</strong>.</p>',
      layout_id: String(layoutPagina),
      cover_layout_id: '',
      cover_html: '',
      font_family: 'Arial',
      font_size: '10pt',
      status: 'draft',
      note: '',
    });
    expect(r.avisos.map((a) => a.texto)).toEqual(['Documento criado (v1).']);
    id = Number(/[?&]id=(\d+)/.exec(r.destino ?? '')![1]);

    // leitura pelo editor do app novo
    const e = await amb.app.inject({ method: 'GET', url: `${API}/intranet/editor/${id}`, ...comSessao(ts) });
    expect(e.json<{ documento: unknown }>().documento).toMatchObject({
      id,
      titulo: `${P}Criado no PHP`,
      conteudoHtml: '<p>Escrito na <strong>tela antiga</strong>.</p>',
      layoutId: layoutPagina,
      capaLayoutId: null,
      fonte: 'Arial',
      tamanho: '10pt',
      status: 'draft',
      publico: false,
      versaoAtual: 1,
    });

    // edição no app novo → v2
    const s = await amb.app.inject({
      method: 'PUT',
      url: `${API}/intranet/documentos/${id}`,
      ...comSessao(ts, json),
      payload: JSON.stringify({
        titulo: `${P}Criado no PHP`,
        conteudoHtml: '<p>Revisado no <em>app novo</em>.</p>',
        layoutId: layoutPagina,
        fonte: 'Arial',
        tamanho: '10pt',
        nota: 'revisão no app novo',
      }),
    });
    expect(s.json()).toMatchObject({ versaoAtual: 2, mensagem: 'Documento salvo — versão v2 registrada.' });

    // o histórico do app novo mostra a versão do PHP e a nova
    const h = await amb.app.inject({
      method: 'GET',
      url: `${API}/intranet/documentos/${id}/historico`,
      ...comSessao(ts),
    });
    expect(
      h
        .json<{ versoes: { versao: number; nota: string | null; autor: string | null }[] }>()
        .versoes.map((v) => [v.versao, v.nota, v.autor]),
    ).toEqual([
      [2, 'revisão no app novo', 'Pessoa Interop'],
      [1, 'Criação do documento', 'Pessoa Interop'],
    ]);

    // o PHP vê a v2 no histórico e continua a numeração: a próxima gravação é a v3
    const hp = await cliente.get(`index.php?m=intranet&page=history&id=${id}`);
    expect(hp.corpo).toContain('revisão no app novo');
    const p3 = await cliente.postar(`index.php?m=intranet&page=editor&id=${id}`, {
      title: `${P}Criado no PHP`,
      content: '<p>De volta à tela antiga.</p>',
      layout_id: String(layoutPagina),
      font_family: 'Arial',
      font_size: '10pt',
      status: 'draft',
      note: 'PHP de novo',
    });
    expect(p3.avisos.map((a) => a.texto)).toEqual(['Documento salvo — versão v3 registrada.']);

    // restauração no app novo (v2 → v4); o PHP mostra o mesmo papel
    const rr = await amb.app.inject({
      method: 'POST',
      url: `${API}/intranet/documentos/${id}/versoes/2/restaurar`,
      ...comSessao(ts),
    });
    expect(rr.json()).toMatchObject({ novaVersao: 4, mensagem: 'Versão v2 restaurada como v4.' });
    const vs = await amb.deps.banco.db
      .select({ v: intraDocumentVersions.version, n: intraDocumentVersions.note })
      .from(intraDocumentVersions)
      .where(eq(intraDocumentVersions.documentId, id))
      .orderBy(intraDocumentVersions.version);
    expect(vs).toEqual([
      { v: 1, n: 'Criação do documento' },
      { v: 2, n: 'revisão no app novo' },
      { v: 3, n: 'PHP de novo' },
      { v: 4, n: 'Restauração da versão v2' },
    ]);
    for (const v of [0, 1, 3]) {
      mesmoHtml(
        await papelTs(`/intranet/documentos/${id}/pagina${v ? `?v=${v}` : ''}`),
        await papelPhp(cliente, `index.php?m=intranet&page=view&id=${id}${v ? `&v=${v}` : ''}`),
        `versão ${v || 'atual'}`,
      );
    }
    void sql;
  });
});
