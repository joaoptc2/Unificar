/**
 * Variável do layout dentro de atributo (D24) num papel do tamanho do teto —
 * docs/porte-documentos.md, §21.6, item 2.
 *
 * comVariaveis passa a parte inteira, já com as variáveis trocadas, de novo
 * pelo parse5 (refiltrarAtributos: uma análise e duas serializações), sem
 * cache e fora da medida. Uma capa de 540 KB com 20 000 <b title="{{titulo}}">
 * e um título de 240 aspas mede ~29 MB (abaixo dos 32 MB de PAPEL_MAX_MB) e
 * a refiltragem parava o laço de eventos por ~2 s a cada abertura. Os tetos
 * aqui são os padrões (os do VPS).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { intraLayouts } from '@unificar/db';
import { MENSAGENS_INTRANET } from '@unificar/shared';
import type { PedidoPdf } from '../../src/nucleo/documentos/pdf/motor';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  criarDocumento,
  criarSetor,
  limparDocumentos,
  raizDeTeste,
  vincular,
  type RaizDeTeste,
} from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { limparDocumentosELayouts } from '../apoio/intranet';

const P = 'tdocf_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const IFRAME = { 'sec-fetch-dest': 'iframe' };
const TODAS = ['documents.view', 'documents.export', 'sectors.view', 'categories.view'];
/** 240 aspas: cada {{titulo}} vira 6 + 240 × 6 = 1 446 bytes (&quot;). */
const TITULO_DE_ASPAS = `${P}${'"'.repeat(240)}`;

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let setor: number;
let sessao: Sessao;

function pedir(url: string, headers: Record<string, string> = {}) {
  const s = comSessao(sessao);
  return amb.app.inject({ method: 'GET', url, cookies: s.cookies, headers: { ...s.headers, ...headers } });
}

/** A resposta e o maior tempo (ms) em que o laço de eventos ficou parado enquanto ela era feita. */
async function comAtrasoDoLaco<T>(f: () => Promise<T>): Promise<{ r: T; atrasoMs: number }> {
  let ultimo = performance.now();
  let maior = 0;
  const relogio = setInterval(() => {
    const agora = performance.now();
    maior = Math.max(maior, agora - ultimo);
    ultimo = agora;
  }, 5);
  try {
    const r = await f();
    maior = Math.max(maior, performance.now() - ultimo);
    return { r, atrasoMs: maior };
  } finally {
    clearInterval(relogio);
  }
}

const capaDeAtributos = (n: number) => `<p>${'<b title="{{titulo}}">x</b>'.repeat(n)}</p>`;

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  await limparDocumentosELayouts(db, P);
  setor = await criarSetor(db, `${P}Qualidade`, { codigo: 'QUF' });
  const login = `${P}leitor`;
  const id = await criarUsuario(db, {
    username: login,
    hash: await gerarHashSenha(SENHA),
    nome: 'Pessoa leitora',
  });
  await conceder(db, 'user', id, 'documentos', TODAS);
  await vincular(db, id, setor);
  await limparTentativas(amb.deps);
  const r = await entrar(amb.app, login, SENHA);
  if (!r.sessao) throw new Error('login falhou');
  sessao = r.sessao;
}, 60_000);

afterAll(async () => {
  vi.restoreAllMocks();
  const db = amb.deps.banco.db;
  await limparDocumentos(db, P);
  await limparDocumentosELayouts(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  raiz.apagar();
}, 60_000);

describe('§21.6 item 2: a refiltragem das variáveis em atributo tem teto próprio', () => {
  it('papel da tela: capa de 20 000 <b title="{{titulo}}"> com título de 240 aspas (~29 MB, abaixo de PAPEL_MAX_MB) → 422 papel_grande, sem parar o laço por 1 s', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, {
      titulo: TITULO_DE_ASPAS,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa: capaDeAtributos(20_000),
    });
    const { r, atrasoMs } = await comAtrasoDoLaco(() =>
      pedir(`${DOC}/documentos/${id}/papel/pagina`, IFRAME),
    );
    // antes: 200 com o papel de ~29 MB, depois de ~2 s de laço parado na refiltragem
    expect(r.statusCode, `${r.rawPayload.length} bytes, laço parado ${atrasoMs.toFixed(0)} ms`).toBe(422);
    expect(r.json()).toEqual({ erro: 'papel_grande', mensagem: MENSAGENS_INTRANET.papelGrandeDemais });
    expect(atrasoMs).toBeLessThan(1000);
    expect(amb.app.cargaDocumentos.papelMontagem.estado().emUso).toBe(0);
  });

  it('PDF: capa de 8 000 <b title="{{titulo}}"> (~11,6 MB, abaixo de PDF_PAPEL_MAX_MB) → 422 pdf_grande antes de montar', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, {
      titulo: TITULO_DE_ASPAS,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa: capaDeAtributos(8_000),
    });
    const montados: number[] = [];
    const spy = vi.spyOn(amb.app.motorPdf, 'gerar').mockImplementation(async (p) => {
      const pedido: PedidoPdf = typeof p === 'function' ? await p() : p;
      montados.push(pedido.html.length);
      return { pdf: new Uint8Array(1000), paginas: 1, ms: 1, requisicoesBloqueadas: 0 };
    });
    try {
      const { r, atrasoMs } = await comAtrasoDoLaco(() => pedir(`${DOC}/documentos/${id}/pdf`));
      expect(r.statusCode).toBe(422);
      expect(r.json()).toMatchObject({ erro: 'pdf_grande' });
      // antes: a recusa vinha depois de montar (refiltragem de ~11,6 MB com o laço parado)
      expect(atrasoMs, `laço parado ${atrasoMs.toFixed(0)} ms`).toBeLessThan(400);
      expect(montados).toEqual([]);
    } finally {
      spy.mockRestore();
    }
    expect(amb.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0);
  });

  it('controle: variáveis em atributo num cabeçalho e numa capa comuns continuam abrindo, com o valor no atributo', async () => {
    const db = amb.deps.banco.db;
    const [l] = await db.insert(intraLayouts).values({
      name: `${P}layout com atributos`,
      kind: 'both',
      headerHtml: '<p><a href="{{titulo}}">abrir</a> <span title="{{autor}}">CAB</span></p>',
      headerHeight: 15,
    });
    const id = await criarDocumento(db, {
      titulo: `${P}Título Fictício`,
      setor,
      origem: 'editor',
      conteudo: '<p>corpo</p>',
      capa: '<p><span title="{{titulo}}">capa</span></p>',
      layoutId: l.insertId,
    });
    const r = await pedir(`${DOC}/documentos/${id}/papel/pagina`, IFRAME);
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain(`<a href="${P}Título Fictício">abrir</a>`);
    expect(r.body).toContain(`<span title="${P}Título Fictício">capa</span>`);
  });
});
