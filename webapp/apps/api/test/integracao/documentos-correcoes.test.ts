/**
 * Correções da verificação da parte 1 dos Documentos (rodada 1) —
 * docs/porte-documentos.md, §17:
 *  - seg-01: as rotas GET que auditam recusam pedidos de subrecurso
 *    (Sec-Fetch-Dest image, style, script...) sem auditar; o papel e a tela
 *    não carregam imagens da própria origem fora das pastas dos layouts;
 *  - seg-02: aprovar, editar e remover conferem de novo, com a trava, se o
 *    documento não foi removido nem saiu do escopo enquanto esperavam;
 *  - carga-01: a exportação CSV tem teto por pessoa e vagas no processo;
 *  - carga-02: o envio de arquivo não disputa a vaga de "documento grande"
 *    com quem lê o papel — só o texto do editor e da capa conta;
 *  - carga-03: o teto de PDF por pessoa vale até o PDF sair pelo socket.
 * A pasta de uploads é temporária (nunca <repositório>/uploads).
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { desc, eq, gt, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auditLog, docDocumentHistory, docDocumentVersions, docDocuments } from '@unificar/db';
import { Documentos } from '@unificar/shared';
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
import { multipart } from '../apoio/intranet';

const M = Documentos.MENSAGENS_DOCUMENTOS;
const P = 'tdocx_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const TODAS = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.delete', 'documents.approve',
  'documents.acknowledge', 'documents.export',
]; // prettier-ignore

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let hash: string;
let setor1: number;
let setor2: number;
const ids: Record<string, number> = {};
const sessoes: Record<string, Sessao> = {};

async function pessoa(nome: string, chaves: string[], setores: number[]) {
  const db = amb.deps.banco.db;
  const login = `${P}${nome}`;
  const id = await criarUsuario(db, { username: login, hash, nome: `Pessoa ${nome}` });
  await conceder(db, 'user', id, 'documentos', chaves);
  for (const s of setores) await vincular(db, id, s);
  await limparTentativas(amb.deps);
  const { sessao } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login falhou: ${login}`);
  ids[nome] = id;
  sessoes[nome] = sessao;
}

function pedir(
  quem: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  extra: { payload?: Buffer | string; headers?: Record<string, string> } = {},
) {
  const s = comSessao(sessoes[quem]!);
  return amb.app.inject({
    method,
    url,
    cookies: s.cookies,
    headers: { ...s.headers, ...(extra.headers ?? {}) },
    ...(extra.payload !== undefined ? { payload: extra.payload } : {}),
  });
}

function gravar(
  quem: string,
  campos: Record<string, string>,
  arquivo?: { nome: string; bytes: Buffer },
  id?: number,
) {
  const m = multipart(
    campos,
    arquivo ? { arquivo: { nome: arquivo.nome, tipo: 'application/pdf', bytes: arquivo.bytes } } : {},
  );
  return pedir(quem, id ? 'PUT' : 'POST', id ? `${DOC}/documentos/${id}` : `${DOC}/documentos`, {
    payload: m.payload,
    headers: m.headers,
  });
}

async function marcoAuditoria(): Promise<number> {
  const [a] = await amb.deps.banco.db
    .select({ id: auditLog.id })
    .from(auditLog)
    .orderBy(desc(auditLog.id))
    .limit(1);
  return a?.id ?? 0;
}

async function acoesDepois(marco: number): Promise<string[]> {
  const r = await amb.deps.banco.db
    .select({ acao: auditLog.action })
    .from(auditLog)
    .where(gt(auditLog.id, marco))
    .orderBy(auditLog.id);
  return r.map((x) => x.acao);
}

async function eventos(id: number): Promise<string[]> {
  const r = await amb.deps.banco.db
    .select({ e: docDocumentHistory.event })
    .from(docDocumentHistory)
    .where(eq(docDocumentHistory.documentId, id))
    .orderBy(docDocumentHistory.id);
  return r.map((x) => x.e);
}

/** PDF fictício enviado pela rota (fica com arquivo de verdade na pasta temporária). */
async function documentoComArquivo(titulo: string): Promise<number> {
  const r = await gravar(
    'tudo',
    {
      controlado: '1',
      titulo,
      categoria: 'POPs',
      setorId: String(setor1),
      origem: 'upload',
      status: 'approved',
      validade: '2030-12-31',
    },
    { nome: 'arquivo.pdf', bytes: PDF },
  );
  expect(r.statusCode, r.body).toBe(200);
  return r.json<{ id: number }>().id;
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: raiz.uploads,
      // carga-01: uma exportação por pessoa e uma no processo, sem fila.
      DOCUMENTOS_CSV_POR_PESSOA: '1',
      DOCUMENTOS_CSV_SIMULTANEOS: '1',
      DOCUMENTOS_CSV_FILA: '0',
      // carga-02: "grande" acima de 64 KB, uma vaga e nenhuma fila (recusa na hora).
      PAPEL_PESADO_KB: '64',
      PAPEL_PESADOS_SIMULTANEOS: '1',
      PAPEL_PESADOS_FILA: '0',
      // carga-03: um PDF em andamento por pessoa.
      PDF_POR_PESSOA: '1',
      // web-02: um download em andamento por pessoa.
      DOCUMENTOS_DOWNLOADS_POR_PESSOA: '1',
    },
  });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  hash = await gerarHashSenha(SENHA);
  setor1 = await criarSetor(db, `${P}Qualidade`, { codigo: 'QUA' });
  setor2 = await criarSetor(db, `${P}Manutencao`, { codigo: 'MAN' });
  await pessoa('tudo', TODAS, [setor1]);
  await pessoa('outra', TODAS, [setor1]);
}, 60_000);

afterAll(async () => {
  vi.restoreAllMocks();
  const db = amb.deps.banco.db;
  await limparDocumentos(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  raiz.apagar();
});

// ---------------------------------------------------------------------------
// seg-01
// ---------------------------------------------------------------------------

describe('seg-01: rotas que auditam não atendem subrecurso de outra página', () => {
  let id: number;
  let rotas: string[];

  beforeAll(async () => {
    id = await documentoComArquivo(`${P}Isca`);
    const [v] = await amb.deps.banco.db
      .select({ id: docDocumentVersions.id })
      .from(docDocumentVersions)
      .where(eq(docDocumentVersions.documentId, id));
    rotas = [
      `${DOC}/documentos/${id}/arquivo`,
      `${DOC}/controlados/csv?busca=${P}`,
      `${DOC}/nao-controlados/csv`,
      `${DOC}/documentos/${id}/papel/pagina?imprimir=1`,
      `${DOC}/documentos/${id}/pdf`,
      ...(v ? [`${DOC}/documentos/${id}/versoes/${v.id}/arquivo`] : []),
    ];
  });

  it('Sec-Fetch-Dest image (o <img> do documento-isca): 403 em todas, nada auditado', async () => {
    const marco = await marcoAuditoria();
    for (const url of rotas) {
      const r = await pedir('outra', 'GET', url, { headers: { 'sec-fetch-dest': 'image' } });
      expect(r.statusCode, url).toBe(403);
      expect(r.json(), url).toEqual({ erro: 'subrecurso', mensagem: M.subrecursoRecusado });
    }
    for (const destino of ['style', 'script', 'font', 'audio', 'video', 'object', 'embed', 'track']) {
      const r = await pedir('outra', 'GET', rotas[0]!, { headers: { 'sec-fetch-dest': destino } });
      expect(r.statusCode, destino).toBe(403);
    }
    expect(await acoesDepois(marco)).toEqual([]);
  });

  it('a aba, o iframe, o fetch da tela e o pedido sem o cabeçalho continuam auditando', async () => {
    const marco = await marcoAuditoria();
    const arquivo = await pedir('outra', 'GET', rotas[0]!, { headers: { 'sec-fetch-dest': 'document' } });
    expect(arquivo.statusCode).toBe(200);
    expect(arquivo.rawPayload.equals(PDF)).toBe(true);
    const papel = await pedir('outra', 'GET', rotas[3]!, { headers: { 'sec-fetch-dest': 'iframe' } });
    // documento de arquivo não tem papel (409, sem auditar): passou do filtro, não é a recusa de subrecurso
    expect(papel.statusCode).toBe(409);
    const csv = await pedir('outra', 'GET', rotas[1]!, { headers: { 'sec-fetch-dest': 'empty' } });
    expect(csv.statusCode).toBe(200);
    const semCabecalho = await pedir('outra', 'GET', rotas[0]!);
    expect(semCabecalho.statusCode).toBe(200);
    expect(await acoesDepois(marco)).toEqual([
      'document_downloaded',
      'documents_exported',
      'document_downloaded',
    ]);
  });

  it('o papel do editor com impressão pedida pelo iframe audita; como imagem, não', async () => {
    const doc = await criarDocumento(amb.deps.banco.db, {
      titulo: `${P}Papel`,
      setor: setor1,
      origem: 'editor',
      conteudo: '<p>texto</p><img src="/app/api/documentos/controlados/csv">',
    });
    const marco = await marcoAuditoria();
    const url = `${DOC}/documentos/${doc}/papel/pagina?imprimir=1`;
    expect((await pedir('outra', 'GET', url, { headers: { 'sec-fetch-dest': 'image' } })).statusCode).toBe(
      403,
    );
    const ok = await pedir('outra', 'GET', url, { headers: { 'sec-fetch-dest': 'iframe' } });
    expect(ok.statusCode).toBe(200);
    expect(await acoesDepois(marco)).toEqual(['document_printed']);
  });

  it('CSP do papel e da tela: img-src sem a própria origem inteira, só data: e as pastas dos layouts', async () => {
    const doc = await criarDocumento(amb.deps.banco.db, {
      titulo: `${P}CSP`,
      setor: setor1,
      origem: 'editor',
      conteudo: '<p>x</p>',
    });
    const papel = await pedir('outra', 'GET', `${DOC}/documentos/${doc}/papel/pagina`);
    const fontes = 'data: http://localhost:5173/uploads/layouts/ http://localhost:5173/uploads/intranet/';
    const cspPapel = String(papel.headers['content-security-policy']);
    expect(cspPapel).toContain(`img-src ${fontes};`);
    expect(cspPapel).not.toMatch(/img-src[^;]*'self'/);
    const tela = await pedir('outra', 'GET', `${DOC}/controlados`);
    const cspTela = String(tela.headers['content-security-policy']);
    const imgTela = /img-src ([^;]*)/.exec(cspTela)![1]!;
    expect(imgTela.split(' ')).toEqual([
      ...fontes.split(' '),
      // Logos e fundo da marca (docs/porte-aparencia.md XA4): só a pasta branding/.
      'http://localhost:5173/uploads/branding/',
      'http://localhost:5173/app/icones/',
      'http://localhost:5173/app/assets/',
      // Comunicação (docs/porte-chat.md §13): os emojis públicos e a prévia dos
      // anexos — rotas e pastas certas, nunca a origem inteira.
      'http://localhost:5173/uploads/chat/emojis/',
      'http://localhost:5173/uploads/chat/avatars/',
      'http://localhost:5173/app/api/chat/anexos/',
    ]);
    expect(imgTela).not.toMatch(/'self'/);
  });
});

// ---------------------------------------------------------------------------
// seg-02
// ---------------------------------------------------------------------------

describe('seg-02: a trava confere de novo a remoção e o escopo', () => {
  /** Segura a linha numa conexão própria, dispara o pedido, espera ele travar e então muda a linha. */
  async function comATravaSegurada<T>(id: number, pedido: () => Promise<T>, mudanca: string): Promise<T> {
    const conexao = await amb.deps.banco.pool.getConnection();
    try {
      await conexao.query('START TRANSACTION');
      await conexao.query('SELECT id FROM doc_documents WHERE id = ? FOR UPDATE', [id]);
      const resposta = pedido();
      // Espera o pedido chegar à trava: a consulta FOR UPDATE dele, nesta
      // linha, aparece na lista de processos (e não termina enquanto a
      // trava estiver segurada). O INNODB_TRX não serve: o InnoDB guarda uma
      // foto dele por 100 ms e uma leitura antiga ainda mostraria a espera do
      // teste anterior.
      const limite = Date.now() + 10_000;
      for (;;) {
        const [r] = await amb.deps.banco.pool.query(
          'SELECT COUNT(*) AS n FROM information_schema.PROCESSLIST WHERE ID <> CONNECTION_ID() AND LOWER(INFO) LIKE ? AND INFO LIKE ?',
          ['%for update%', `%\`doc_documents\`.\`id\` = ${id} %`],
        );
        if (Number((r as { n: number }[])[0]!.n) > 0) break;
        if (Date.now() > limite) throw new Error('o pedido não chegou à trava');
        await new Promise((ok) => setTimeout(ok, 25));
      }
      await conexao.query(mudanca, [id]);
      await conexao.query('COMMIT');
      return await resposta;
    } finally {
      await conexao.query('ROLLBACK').catch(() => undefined);
      conexao.release();
    }
  }

  const removido = 'UPDATE doc_documents SET deleted_at = NOW() WHERE id = ?';

  it('aprovar documento removido enquanto esperava: 404, sem evento de status nem auditoria', async () => {
    const id = await criarDocumento(amb.deps.banco.db, {
      titulo: `${P}Corrida aprovar`,
      setor: setor1,
      status: 'pending_review',
    });
    const marco = await marcoAuditoria();
    const r = await comATravaSegurada(
      id,
      () => pedir('outra', 'POST', `${DOC}/documentos/${id}/aprovar`),
      removido,
    );
    expect(r.statusCode, r.body).toBe(404);
    expect(r.json().mensagem).toBe(M.documentoNaoEncontrado);
    const [d] = await amb.deps.banco.db
      .select({ status: docDocuments.status, aprovador: docDocuments.approvedBy })
      .from(docDocuments)
      .where(eq(docDocuments.id, id));
    expect(d).toEqual({ status: 'pending_review', aprovador: null });
    expect(await eventos(id)).toEqual([]);
    expect(await acoesDepois(marco)).toEqual([]);
  });

  it('editar documento removido enquanto esperava: 404, sem versão nova nem auditoria', async () => {
    const id = await criarDocumento(amb.deps.banco.db, {
      titulo: `${P}Corrida editar`,
      setor: setor1,
      origem: 'editor',
      conteudo: '<p>v1</p>',
    });
    const marco = await marcoAuditoria();
    const campos = {
      controlado: '1',
      titulo: `${P}Corrida editar (mudou)`,
      categoria: 'POPs',
      setorId: String(setor1),
      validade: '2030-12-31',
      origem: 'editor',
      conteudoHtml: '<p>v2</p>',
    };
    const r = await comATravaSegurada(id, () => gravar('outra', campos, undefined, id), removido);
    expect(r.statusCode, r.body).toBe(404);
    const [d] = await amb.deps.banco.db
      .select({ versao: docDocuments.currentVersion, titulo: docDocuments.title })
      .from(docDocuments)
      .where(eq(docDocuments.id, id));
    expect(d).toEqual({ versao: 1, titulo: `${P}Corrida editar` });
    const versoes = await amb.deps.banco.db
      .select({ id: docDocumentVersions.id })
      .from(docDocumentVersions)
      .where(eq(docDocumentVersions.documentId, id));
    expect(versoes).toEqual([]);
    expect(await acoesDepois(marco)).toEqual([]);
  });

  it('editar documento que saiu do escopo enquanto esperava: 404 e o setor novo fica', async () => {
    const id = await criarDocumento(amb.deps.banco.db, { titulo: `${P}Corrida escopo`, setor: setor1 });
    const campos = {
      controlado: '1',
      titulo: `${P}Corrida escopo`,
      categoria: 'POPs',
      setorId: String(setor1),
      validade: '2030-12-31',
      origem: 'upload',
    };
    const r = await comATravaSegurada(
      id,
      () => gravar('outra', campos, undefined, id),
      `UPDATE doc_documents SET sector_id = ${setor2} WHERE id = ?`,
    );
    expect(r.statusCode, r.body).toBe(404);
    const [d] = await amb.deps.banco.db
      .select({ setor: docDocuments.sectorId })
      .from(docDocuments)
      .where(eq(docDocuments.id, id));
    expect(d!.setor).toBe(setor2);
  });

  it('remover duas vezes ao mesmo tempo: a segunda recebe 404, sem segundo evento nem auditoria', async () => {
    const id = await criarDocumento(amb.deps.banco.db, { titulo: `${P}Corrida remover`, setor: setor1 });
    const marco = await marcoAuditoria();
    const r = await comATravaSegurada(
      id,
      () => pedir('outra', 'DELETE', `${DOC}/documentos/${id}`),
      removido,
    );
    expect(r.statusCode, r.body).toBe(404);
    expect(await eventos(id)).toEqual([]);
    expect(await acoesDepois(marco)).toEqual([]);
  });

  it('sem corrida, o fluxo continua igual', async () => {
    const id = await criarDocumento(amb.deps.banco.db, {
      titulo: `${P}Sem corrida`,
      setor: setor1,
      status: 'pending_review',
    });
    const r = await pedir('outra', 'POST', `${DOC}/documentos/${id}/aprovar`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ mensagem: M.documentoAprovado, tipo: 'sucesso' });
    expect(await eventos(id)).toEqual(['status', 'ack_reset', 'reviewed']);
  });
});

// ---------------------------------------------------------------------------
// carga-01
// ---------------------------------------------------------------------------

describe('carga-01: a exportação CSV tem teto por pessoa e vagas no processo', () => {
  const url = `${DOC}/controlados/csv?busca=${P}`;

  it('a pessoa no teto recebe 429; o processo lotado, 503 — nada auditado', async () => {
    const { csvPorPessoa, csv } = amb.app.cargaDocumentos;
    const marco = await marcoAuditoria();
    const daPessoa = csvPorPessoa.tentar(`pessoa:${ids.tudo}`)!;
    const r1 = await pedir('tudo', 'GET', url);
    expect(r1.statusCode).toBe(429);
    expect(r1.headers['retry-after']).toBe('5');
    expect(r1.json()).toEqual({ erro: 'ocupado', mensagem: M.exportacoesDemais });
    daPessoa();
    const vaga = await csv.entrar();
    const r2 = await pedir('outra', 'GET', url);
    expect(r2.statusCode).toBe(503);
    expect(r2.json()).toEqual({ erro: 'ocupado', mensagem: M.exportacoesDemais });
    // a recusa por vaga devolveu o teto da pessoa
    expect(csvPorPessoa.quantos(`pessoa:${ids.outra}`)).toBe(0);
    vaga();
    expect(await acoesDepois(marco)).toEqual([]);
  });

  it('com vaga: 200, auditado, e as vagas voltam quando a resposta sai', async () => {
    const { csvPorPessoa, csv } = amb.app.cargaDocumentos;
    const marco = await marcoAuditoria();
    const r = await pedir('tudo', 'GET', url);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(await acoesDepois(marco)).toEqual(['documents_exported']);
    await vi.waitFor(() => {
      expect(csvPorPessoa.quantos(`pessoa:${ids.tudo}`)).toBe(0);
      expect(csv.estado().ocupadas).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
// carga-02
// ---------------------------------------------------------------------------

describe('carga-02: o arquivo do envio não conta como documento grande; o texto do editor, sim', () => {
  it('com a vaga de documento grande ocupada (leitor lento do papel), o envio de arquivo grande passa', async () => {
    const vaga = await amb.app.cargaDocumentos.vagas.entrar();
    try {
      // 200 KB de PDF: o Content-Length passa de PAPEL_PESADO_KB (64 KB), o texto não.
      const grande = Buffer.concat([PDF, Buffer.alloc(200 * 1024, 0x20)]);
      const r = await gravar(
        'tudo',
        {
          controlado: '0',
          titulo: `${P}Arquivo grande`,
          categoria: 'POPs',
          setorId: String(setor1),
          origem: 'upload',
        },
        { nome: 'grande.pdf', bytes: grande },
      );
      expect(r.statusCode, r.body).toBe(200);

      // O texto do editor acima do teto espera a vaga (sem fila aqui: recusa na hora, com a mensagem da gravação).
      const texto = `<p>${'a'.repeat(100 * 1024)}</p>`;
      const campos = {
        controlado: '0',
        titulo: `${P}Texto grande`,
        categoria: 'POPs',
        setorId: String(setor1),
        origem: 'editor',
        conteudoHtml: texto,
      };
      const recusado = await gravar('tudo', campos);
      expect(recusado.statusCode).toBe(503);
      expect(recusado.json()).toEqual({ erro: 'ocupado', mensagem: M.gravacoesGrandesDemais });
      expect(recusado.headers.connection).toBe('close');
      const [n] = await amb.deps.banco.db
        .select({ n: sql<number>`COUNT(*)` })
        .from(docDocuments)
        .where(eq(docDocuments.title, `${P}Texto grande`));
      expect(Number(n!.n)).toBe(0);
      vaga();
      const aceito = await gravar('tudo', campos);
      expect(aceito.statusCode, aceito.body).toBe(200);
    } finally {
      vaga();
    }
  });
});

// ---------------------------------------------------------------------------
// carga-03
// ---------------------------------------------------------------------------

describe('carga-03: o teto de PDF por pessoa vale até o PDF sair pelo socket', () => {
  it('um PDF não lido segura a vaga da pessoa; a conexão fechada a devolve', async () => {
    // O motor é trocado por um que devolve 32 MB na hora: mais do que os
    // buffers do socket do loopback, para a resposta ficar presa no Node.
    const gerar = vi.spyOn(amb.app.motorPdf, 'gerar').mockResolvedValue({
      pdf: new Uint8Array(32 * 1024 * 1024),
      paginas: 1,
      ms: 1,
      requisicoesBloqueadas: 0,
    });
    const chave = `pessoa:${ids.tudo}`;
    const { pdfPorPessoa } = amb.app.cargaDocumentos;
    await amb.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = amb.app.server.address() as AddressInfo;
    const caminho = `${DOC}/documentos/1/pdf`;
    const cookie = `unificar_sessao=${sessoes.tudo!.cookie}`;
    let pedido: http.ClientRequest | null = null;
    try {
      const recebido = await new Promise<http.IncomingMessage>((ok, falha) => {
        pedido = http.get({ host: '127.0.0.1', port, path: caminho, headers: { cookie } }, (res) => {
          res.once('data', () => {
            res.pause();
            ok(res);
          });
        });
        pedido.on('error', falha);
      });
      expect(recebido.statusCode).toBe(200);
      // A geração acabou (os cabeçalhos chegaram), mas o PDF ainda não saiu todo: a vaga continua presa.
      await new Promise((r) => setTimeout(r, 200));
      expect(pdfPorPessoa.quantos(chave)).toBe(1);
      const segundo = await pedir('tudo', 'GET', caminho);
      expect(segundo.statusCode).toBe(503);
      expect(segundo.json().erro).toBe('pdf_ocupado');
      (pedido as http.ClientRequest | null)?.destroy();
      await vi.waitFor(() => expect(pdfPorPessoa.quantos(chave)).toBe(0), { timeout: 5_000 });
      expect(gerar).toHaveBeenCalledTimes(1);
    } finally {
      (pedido as http.ClientRequest | null)?.destroy();
      gerar.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// fid-01 e fid-02: o setor pré-escolhido na edição
// ---------------------------------------------------------------------------

describe('fid-01/fid-02: o setor que o formulário de edição mostra é o que a gravação mantém', () => {
  it('institucional com setor em foco: continua "— Sem setor —" (X20)', async () => {
    const id = await criarDocumento(amb.deps.banco.db, { titulo: `${P}Institucional`, setor: null });
    const foco = await pedir('outra', 'PUT', `${DOC}/setor-em-foco`, {
      payload: JSON.stringify({ setorId: setor1 }),
      headers: { 'content-type': 'application/json' },
    });
    expect(foco.statusCode, foco.body).toBe(200);
    try {
      const f = await pedir('outra', 'GET', `${DOC}/documentos/${id}/formulario`);
      expect(f.json()).toMatchObject({ setorPadraoId: null, setorMantido: null });
      // No novo, o foco continua pré-escolhido (D39).
      expect((await pedir('outra', 'GET', `${DOC}/formulario`)).json().setorPadraoId).toBe(setor1);
    } finally {
      await pedir('outra', 'PUT', `${DOC}/setor-em-foco`, {
        payload: JSON.stringify({ setorId: 0 }),
        headers: { 'content-type': 'application/json' },
      });
    }
  });

  it('setor inativo (escopo total): vem em setorMantido e a gravação o mantém (X4); sem setor, sai', async () => {
    const db = amb.deps.banco.db;
    const inativo = await criarSetor(db, `${P}Inativo`, { codigo: 'INA', ativo: false });
    await pessoa('total', [...TODAS, 'sectors.view_all'], []);
    const id = await criarDocumento(db, {
      titulo: `${P}Setor inativo`,
      setor: inativo,
      validade: '2030-12-31',
    });
    const f = (await pedir('total', 'GET', `${DOC}/documentos/${id}/formulario`)).json<{
      setores: { id: number }[];
      setorPadraoId: number | null;
      setorMantido: { id: number; nome: string; codigo: string | null } | null;
    }>();
    expect(f.setores.map((s) => s.id)).not.toContain(inativo);
    expect(f.setorPadraoId).toBe(inativo);
    expect(f.setorMantido).toEqual({ id: inativo, nome: `${P}Inativo`, codigo: 'INA' });
    const campos = {
      controlado: '1',
      titulo: `${P}Setor inativo`,
      categoria: 'POPs',
      validade: '2030-12-31',
      origem: 'upload',
    };
    expect((await gravar('total', { ...campos, setorId: String(inativo) }, undefined, id)).statusCode).toBe(
      200,
    );
    const setorDe = async () =>
      (await db.select({ s: docDocuments.sectorId }).from(docDocuments).where(eq(docDocuments.id, id)))[0]!.s;
    expect(await setorDe()).toBe(inativo);
    expect((await gravar('total', { ...campos, setorId: '' }, undefined, id)).statusCode).toBe(200);
    expect(await setorDe()).toBeNull();
    // Sem setor gravado (ou setor ativo da lista), nada a manter.
    expect(
      (await pedir('total', 'GET', `${DOC}/documentos/${id}/formulario`)).json().setorMantido,
    ).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// web-02: o "Baixar" é um link; a navegação não cai no JSON do erro
// ---------------------------------------------------------------------------

describe('web-02: o link de download aberto pelo navegador sem sessão ou no teto', () => {
  const navegacao = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };

  it('sem sessão: a navegação vai à entrada com a volta para o documento; o fetch continua 401', async () => {
    const id = await documentoComArquivo(`${P}Baixar sem sessão`);
    const url = `${DOC}/documentos/${id}/arquivo`;
    const nav = await amb.app.inject({ method: 'GET', url, headers: navegacao });
    expect(nav.statusCode).toBe(303);
    expect(nav.headers.location).toBe(`/app/entrar?volta=${encodeURIComponent(`/documentos/${id}`)}`);
    const versao = await amb.app.inject({
      method: 'GET',
      url: `${DOC}/documentos/${id}/versoes/1/arquivo`,
      headers: navegacao,
    });
    expect(versao.headers.location).toBe(`/app/entrar?volta=${encodeURIComponent(`/documentos/${id}`)}`);
    const fetch = await amb.app.inject({ method: 'GET', url });
    expect(fetch.statusCode).toBe(401);
    expect(fetch.json()).toMatchObject({ erro: 'sessao' });
  });

  it('no teto de downloads: a navegação volta ao documento com o aviso; o fetch continua 429', async () => {
    const id = await documentoComArquivo(`${P}Baixar no teto`);
    const url = `${DOC}/documentos/${id}/arquivo`;
    const vaga = amb.app.cargaDocumentos.downloadsPorPessoa.tentar(`pessoa:${ids.outra}`)!;
    try {
      const nav = await pedir('outra', 'GET', url, { headers: navegacao });
      expect(nav.statusCode).toBe(303);
      expect(nav.headers.location).toBe(`/app/documentos/${id}?aviso=downloads-demais`);
      const fetch = await pedir('outra', 'GET', url);
      expect(fetch.statusCode).toBe(429);
      expect(fetch.json()).toEqual({ erro: 'ocupado', mensagem: M.downloadsDemais });
    } finally {
      vaga();
    }
    expect(Documentos.AVISOS_POR_CODIGO['downloads-demais']).toBe(M.downloadsDemais);
    expect((await pedir('outra', 'GET', url, { headers: navegacao })).statusCode).toBe(200);
  });
});
