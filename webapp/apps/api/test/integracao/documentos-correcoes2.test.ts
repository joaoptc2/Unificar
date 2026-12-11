/**
 * Correções da verificação da parte 1 dos Documentos (rodada 2) —
 * docs/porte-documentos.md, §18:
 *  - seg2-01: o log do servidor não guarda os valores de uma consulta que
 *    falhou, nem quando um deles tem quebra de linha (a descrição de uma
 *    categoria duplicada, as observações, o HTML do editor);
 *  - carga2-01: a visualização traz só as versões mais recentes, com a nota
 *    cortada — mil versões com notas de 64 KB não viram uma resposta de
 *    dezenas de MB;
 *  - carga2-02: o PDF recusa o papel inteiro grande demais (as imagens do
 *    texto, da capa e do layout contam) e a soma dos papéis em montagem;
 *  - carga2-04: os usuários do setor gravam em lotes, com as diferenças por
 *    Set, e o contrato tem um teto que a gravação comporta;
 *  - carga2-05: PDFs prontos à espera de cliente lento têm teto no processo.
 * A pasta de uploads é temporária (nunca <repositório>/uploads).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { eq, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { docDocumentCategories, docUserSectors, intraLayouts, users } from '@unificar/db';
import { Documentos } from '@unificar/shared';
import type { PedidoPdf } from '../../src/nucleo/documentos/pdf/motor';
import { diferencaDeVinculos, LOTE_USUARIOS_DO_SETOR } from '../../src/modulos/documentos/rotasConfiguracao';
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

const P = 'tdocy_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const MB = 1024 * 1024;
const TODAS = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.export',
  'sectors.view', 'sectors.assign', 'categories.view', 'categories.create', 'categories.edit',
]; // prettier-ignore

const linhasDeLog: string[] = [];
const destino = new Writable({
  write(pedaco: Buffer, _enc, feito) {
    linhasDeLog.push(pedaco.toString());
    feito();
  },
});

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let hash: string;
let setor: number;
const ids: Record<string, number> = {};
const sessoes: Record<string, Sessao> = {};

async function pessoa(nome: string, chaves: string[]) {
  const db = amb.deps.banco.db;
  const login = `${P}${nome}`;
  const id = await criarUsuario(db, { username: login, hash, nome: `Pessoa ${nome}` });
  await conceder(db, 'user', id, 'documentos', chaves);
  await vincular(db, id, setor);
  await limparTentativas(amb.deps);
  const { sessao } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login falhou: ${login}`);
  ids[nome] = id;
  sessoes[nome] = sessao;
}

function pedir(quem: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  const s = comSessao(sessoes[quem]!);
  return amb.app.inject({
    method,
    url,
    cookies: s.cookies,
    headers: { ...s.headers, ...(payload !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(payload !== undefined ? { payload: JSON.stringify(payload) } : {}),
  });
}

/** Assinatura PNG + IHDR 10×10: 33 bytes (múltiplo de 3), 44 caracteres em base64, sem "=". */
const PNG_BASE64 = (() => {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'latin1');
  ihdr.writeUInt32BE(10, 8);
  ihdr.writeUInt32BE(10, 12);
  ihdr[16] = 8;
  ihdr[17] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr]).toString(
    'base64',
  );
})();

/**
 * Um parágrafo com uma "foto" embutida de ~`mb` MB, montado PELO BANCO
 * (REPEAT): o texto não passa pelo max_allowed_packet do cliente.
 */
function fotoNoBanco(mb: number) {
  const enchimento = Math.floor((mb * MB - 100) / 4) * 4;
  return sql`CONCAT('<p>Foto fictícia</p><p><img src="data:image/png;base64,', ${PNG_BASE64}, REPEAT('A', ${enchimento}), '"></p>')`;
}

/** O motor de PDF trocado por um que MONTA o papel (o callback da rota) e devolve um PDF fictício. */
function motorQueMonta(segurar?: Promise<void>) {
  const montados: number[] = [];
  const spy = vi.spyOn(amb.app.motorPdf, 'gerar').mockImplementation(async (p) => {
    const pedido: PedidoPdf = typeof p === 'function' ? await p() : p;
    montados.push(pedido.html.length);
    if (segurar) await segurar;
    return { pdf: new Uint8Array(1000), paginas: 1, ms: 1, requisicoesBloqueadas: 0 };
  });
  return { spy, montados };
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: raiz.uploads,
      // os tetos do VPS (webapp.env.modelo), menos o de entrega, baixo para o teste
      PDF_PAPEL_MAX_MB: '12',
      PDF_MONTAGEM_MAX_MB: '16',
      PDF_ENTREGA_MAX_MB: '8',
      PDF_POR_PESSOA: '2',
    },
    logger: { level: 'info', stream: destino },
  });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  hash = await gerarHashSenha(SENHA);
  setor = await criarSetor(db, `${P}Qualidade`, { codigo: 'QUY' });
  await pessoa('tudo', TODAS);
  await pessoa('outra', TODAS);
}, 60_000);

afterAll(async () => {
  vi.restoreAllMocks();
  const db = amb.deps.banco.db;
  await db.execute(
    sql`DELETE FROM doc_user_sectors WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}f%`})`,
  );
  await db.delete(users).where(like(users.username, `${P}f%`));
  await db.delete(docDocumentCategories).where(like(docDocumentCategories.name, `${P}%`));
  await limparDocumentos(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  raiz.apagar();
}, 60_000);

// ---------------------------------------------------------------------------
// seg2-01
// ---------------------------------------------------------------------------

describe('seg2-01: erro de banco com valor de várias linhas não leva o valor ao log', () => {
  it('categoria duplicada com descrição de várias linhas: 500 com a mensagem do PHP, e nenhum pedaço da descrição no log', async () => {
    const nome = `${P}POPs`;
    const primeira = await pedir('tudo', 'POST', `${DOC}/configuracao/categorias`, {
      nome,
      descricao: '',
      icone: '',
      ordem: '1',
    });
    expect(primeira.statusCode, primeira.body).toBe(200);
    linhasDeLog.length = 0;
    const descricao =
      'Descrição da categoria\nPaciente Fictício 04, CPF 000.000.004-34\nDiagnóstico fictício X99';
    const r = await pedir('tudo', 'POST', `${DOC}/configuracao/categorias`, {
      nome,
      descricao,
      icone: '',
      ordem: '3',
    });
    expect(r.statusCode).toBe(500);
    expect(r.json()).toMatchObject({ erro: 'gravacao' });
    const log = linhasDeLog.join('');
    const linha = linhasDeLog.find((l) => l.includes('criação de categoria falhou'));
    expect(linha, 'a falha foi registrada').toBeDefined();
    for (const pedaco of ['000.000.004-34', 'Paciente', 'Diagnóstico', 'X99']) {
      expect(log, pedaco).not.toContain(pedaco);
    }
    // o que ajuda a operação continua: o SQL com marcadores e o código da causa
    const err = JSON.parse(linha!).err as { message: string; query: string; cause: { code: string } };
    expect(err.message).toMatch(/^Failed query: insert into `doc_document_categories`/);
    expect(err.query).toContain('values (default, ?, ?');
    expect(err.cause.code).toBe('ER_DUP_ENTRY');
  });

  // v3-lgpd_logs-01: o MariaDB põe o valor na mensagem do ER_DUP_ENTRY sem
  // escapar o apóstrofo; a limpeza por expressão regular casava só "'D'" e o
  // resto do nome (com o CPF fictício) ia para cause.message e cause.stack.
  it("nome de categoria duplicado com apóstrofo (criar e renomear): nada do nome no log; a chave fica", async () => {
    const nome = `${P}Sant'Ana MARCAV3X 000.000.002-72 Bruno Fictício`;
    const corpo = { nome, descricao: 'y', icone: '', ordem: '0' };
    const primeira = await pedir('tudo', 'POST', `${DOC}/configuracao/categorias`, corpo);
    expect(primeira.statusCode, primeira.body).toBe(200);
    const outra = await pedir('tudo', 'POST', `${DOC}/configuracao/categorias`, {
      ...corpo,
      nome: `${P}D'Ávila outra`,
    });
    expect(outra.statusCode, outra.body).toBe(200);
    const idOutra = (outra.json() as { id: number }).id;
    linhasDeLog.length = 0;
    const r = await pedir('tudo', 'POST', `${DOC}/configuracao/categorias`, corpo);
    expect(r.statusCode).toBe(500);
    const rr = await pedir('tudo', 'PUT', `${DOC}/configuracao/categorias/${idOutra}`, corpo);
    expect(rr.statusCode).toBe(500);
    const log = linhasDeLog.join('');
    expect(linhasDeLog.some((l) => l.includes('criação de categoria falhou'))).toBe(true);
    const linhaEdicao = linhasDeLog.find((l) => l.includes('edição de categoria falhou'));
    expect(linhaEdicao, 'a falha da edição foi registrada').toBeDefined();
    for (const pedaco of ['000.000.002-72', 'MARCAV3X', 'Bruno', 'Fictício', "Ana "]) {
      expect(log, pedaco).not.toContain(pedaco);
    }
    const err = JSON.parse(linhaEdicao!).err as { cause: { code: string; message: string; stack: string } };
    expect(err.cause.code).toBe('ER_DUP_ENTRY');
    expect(err.cause.message).toBe("Duplicate entry '?' for key 'uk_doc_cat_name'");
    expect(err.cause.stack.split('\n')[0]).toBe("Error: Duplicate entry '?' for key 'uk_doc_cat_name'");
  });
});

// ---------------------------------------------------------------------------
// carga2-01
// ---------------------------------------------------------------------------

describe('carga2-01: a visualização não lista mil versões com as notas inteiras', () => {
  it('1 001 versões com notas de 64 KB: só as 200 mais recentes, nota cortada e o total no selo', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, { titulo: `${P}Muitas versões`, setor });
    await db.execute(sql`UPDATE doc_documents SET current_version = 1002 WHERE id = ${id}`);
    await db.execute(sql`
      INSERT INTO doc_document_versions (document_id, version, notes, created_by)
      SELECT ${id}, seq, REPEAT('n', 65535), ${ids.tudo} FROM seq_1_to_1001`);
    const r = await pedir('tudo', 'GET', `${DOC}/documentos/${id}`);
    expect(r.statusCode).toBe(200);
    // antes: ~64 MB de notas numa resposta só
    expect(r.body.length).toBeLessThan(1.5 * MB);
    const d = r.json<Documentos.DetalheDocumento>();
    expect(d.versoesTotal).toBe(1001);
    expect(d.versoes).toHaveLength(Documentos.LIMITE_VERSOES_NA_TELA);
    expect(d.versoes[0]!.versao).toBe(1001);
    expect(d.versoes.at(-1)!.versao).toBe(1001 - Documentos.LIMITE_VERSOES_NA_TELA + 1);
    const nota = d.versoes[0]!.notas!;
    expect(nota).toBe(`${'n'.repeat(Documentos.LIMITE_NOTA_DA_VERSAO)}…`);
  });

  it('nota curta e documento com poucas versões: como antes (todas, nota inteira)', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, { titulo: `${P}Poucas versões`, setor });
    await db.execute(sql`
      INSERT INTO doc_document_versions (document_id, version, notes) VALUES (${id}, 1, 'Ajuste do item 3')`);
    const d = (await pedir('tudo', 'GET', `${DOC}/documentos/${id}`)).json<Documentos.DetalheDocumento>();
    expect(d.versoesTotal).toBe(1);
    expect(d.versoes.map((v) => v.notas)).toEqual(['Ajuste do item 3']);
  });
});

// ---------------------------------------------------------------------------
// carga2-02
// ---------------------------------------------------------------------------

describe('carga2-02: o PDF conta as imagens do papel inteiro', () => {
  it('2 × 14 MB de fotos (texto e capa): 422 pdf_grande antes de ler o documento, e o processo segue de pé', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, { titulo: `${P}Fotos grandes`, setor, origem: 'editor' });
    await db.execute(sql`UPDATE doc_documents SET content_html = ${fotoNoBanco(14)} WHERE id = ${id}`);
    await db.execute(sql`UPDATE doc_documents SET cover_html = ${fotoNoBanco(14)} WHERE id = ${id}`);
    const { spy, montados } = motorQueMonta();
    try {
      const r = await pedir('tudo', 'GET', `${DOC}/documentos/${id}/pdf`);
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json()).toMatchObject({ erro: 'pdf_grande' });
      expect(montados).toEqual([]);
      expect(amb.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0);
    } finally {
      spy.mockRestore();
    }
    expect((await amb.app.inject({ method: 'GET', url: `${API}/healthz` })).statusCode).toBe(200);
  });

  it('o papel montado com a imagem do layout passa do teto: 422, sem abrir o navegador', async () => {
    const db = amb.deps.banco.db;
    mkdirSync(join(raiz.uploads, 'layouts'), { recursive: true });
    const imagem = Buffer.concat([Buffer.from(PNG_BASE64, 'base64'), Buffer.alloc(Math.round(1.5 * MB))]);
    writeFileSync(join(raiz.uploads, 'layouts', 'tdocy_fundo.png'), imagem);
    const [l] = await db.insert(intraLayouts).values({
      name: `${P}Layout com fundo`,
      kind: 'both',
      backgroundPath: 'uploads/layouts/tdocy_fundo.png',
    });
    const id = await criarDocumento(db, {
      titulo: `${P}Quase no teto`,
      setor,
      origem: 'editor',
      layoutId: l.insertId,
    });
    // 11 MB gravados: passa pela conferência do tamanho gravado (12 MB) e
    // só a imagem do layout, embutida na montagem, leva o papel acima do teto.
    await db.execute(sql`UPDATE doc_documents SET content_html = ${fotoNoBanco(11)} WHERE id = ${id}`);
    const { spy, montados } = motorQueMonta();
    try {
      const r = await pedir('tudo', 'GET', `${DOC}/documentos/${id}/pdf`);
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json()).toMatchObject({ erro: 'pdf_grande' });
      expect(montados).toEqual([]);
    } finally {
      spy.mockRestore();
    }
    expect(amb.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0);
  });

  it('dois papéis de 9 MB ao mesmo tempo passam da soma em montagem (16 MB): o segundo recebe 503 e depois passa', async () => {
    const db = amb.deps.banco.db;
    const a = await criarDocumento(db, { titulo: `${P}Nove A`, setor, origem: 'editor' });
    const b = await criarDocumento(db, { titulo: `${P}Nove B`, setor, origem: 'editor' });
    for (const id of [a, b])
      await db.execute(sql`UPDATE doc_documents SET content_html = ${fotoNoBanco(9)} WHERE id = ${id}`);
    let soltar!: () => void;
    const segurar = new Promise<void>((ok) => (soltar = ok));
    const { spy, montados } = motorQueMonta(segurar);
    try {
      const primeiro = pedir('tudo', 'GET', `${DOC}/documentos/${a}/pdf`);
      await vi.waitFor(() => expect(montados).toHaveLength(1), { timeout: 20_000, interval: 50 });
      const segundo = await pedir('outra', 'GET', `${DOC}/documentos/${b}/pdf`);
      expect(segundo.statusCode, segundo.body).toBe(503);
      expect(segundo.json()).toMatchObject({ erro: 'pdf_ocupado' });
      expect(segundo.headers['retry-after']).toBe('5');
      soltar();
      expect((await primeiro).statusCode).toBe(200);
      expect(amb.app.cargaDocumentos.pdfMontagem.estado().emUso).toBe(0);
      const depois = await pedir('outra', 'GET', `${DOC}/documentos/${b}/pdf`);
      expect(depois.statusCode, depois.body).toBe(200);
    } finally {
      soltar();
      spy.mockRestore();
    }
  }, 60_000);
});

// ---------------------------------------------------------------------------
// carga2-04
// ---------------------------------------------------------------------------

describe('carga2-04: usuários do setor sem laço O(n×m) nem INSERT gigante', () => {
  it('as diferenças por Set: 100 000 ids contra 3 000 vínculos em poucos milissegundos', () => {
    const atuais = Array.from({ length: 3000 }, (_, i) => i + 1);
    const desejados = Array.from({ length: 100_000 }, (_, i) => i + 1500);
    const t0 = performance.now();
    const { incluir, remover } = diferencaDeVinculos(atuais, desejados);
    const ms = performance.now() - t0;
    expect(incluir).toHaveLength(100_000 - 1501);
    expect(remover).toHaveLength(1499);
    // com includes: ~1,3 s de laço de eventos parado
    expect(ms).toBeLessThan(150);
  });

  it('20 000 ids com 3 000 vinculados: 200, gravado em lotes de até 1 000 linhas; acima do teto, 400 sem gravar', async () => {
    const db = amb.deps.banco.db;
    const alvo = await criarSetor(db, `${P}Muitos`, { codigo: 'MUY' });
    await db.execute(sql`
      INSERT INTO users (username, name, email, password_hash, active)
      SELECT CONCAT(${`${P}f`}, seq), CONCAT('Pessoa Fictícia ', seq), CONCAT(${`${P}f`}, seq, '@exemplo.test'), 'x', 1
      FROM seq_1_to_3000`);
    await db.execute(sql`
      INSERT INTO doc_user_sectors (user_id, sector_id)
      SELECT id, ${alvo} FROM users WHERE username LIKE ${`${P}f%`}`);
    const vinculados = (
      await db
        .select({ id: docUserSectors.userId })
        .from(docUserSectors)
        .where(eq(docUserSectors.sectorId, alvo))
    ).map((v) => v.id);
    expect(vinculados).toHaveLength(3000);
    // a lista: os 3 000 de hoje e 17 000 ids que não existem (contados como incluídos: PD24)
    const maior = Math.max(...vinculados);
    const lista = [...vinculados, ...Array.from({ length: 17_000 }, (_, i) => maior + 1_000_000 + i)];

    // os INSERT de dentro da transação, contados linha a linha
    const lotes: number[] = [];
    const transacao = db.transaction.bind(db);
    const spy = vi.spyOn(db, 'transaction').mockImplementation(((fn: (tx: unknown) => Promise<unknown>) =>
      transacao(async (tx) => {
        const inserir = tx.insert.bind(tx);
        Object.assign(tx, {
          insert: (tabela: Parameters<typeof inserir>[0]) => {
            const b = inserir(tabela);
            const valores = b.values.bind(b);
            Object.assign(b, {
              values: (v: Parameters<typeof valores>[0]) => {
                lotes.push(Array.isArray(v) ? v.length : 1);
                return valores(v);
              },
            });
            return b;
          },
        });
        return fn(tx);
      })) as typeof db.transaction);
    try {
      const r = await pedir('tudo', 'PUT', `${DOC}/configuracao/setores/${alvo}/usuarios`, {
        usuarioIds: lista,
      });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({ incluidos: 17_000, removidos: 0 });
    } finally {
      spy.mockRestore();
    }
    expect(lotes.length).toBeGreaterThan(1);
    expect(Math.max(...lotes)).toBeLessThanOrEqual(LOTE_USUARIOS_DO_SETOR);
    expect(lotes.reduce((a, b) => a + b, 0)).toBe(17_000);

    const acima = await pedir('tudo', 'PUT', `${DOC}/configuracao/setores/${alvo}/usuarios`, {
      usuarioIds: Array.from({ length: Documentos.MAX_USUARIOS_DO_SETOR + 1 }, (_, i) => i + 1),
    });
    expect(acima.statusCode).toBe(400);
    const depois = await db
      .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
      .from(docUserSectors)
      .where(eq(docUserSectors.sectorId, alvo));
    expect(depois[0]!.n).toBe(3000);
  }, 60_000);
});

// ---------------------------------------------------------------------------
// carga2-05
// ---------------------------------------------------------------------------

describe('carga2-05: PDFs prontos à espera de cliente lento têm teto no processo', () => {
  it('com um PDF de 32 MB preso no socket, o PDF de outra pessoa recebe 503; a conexão fechada solta o teto', async () => {
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, {
      titulo: `${P}Entrega`,
      setor,
      origem: 'editor',
      conteudo: '<p>Texto</p>',
    });
    // 32 MB: mais do que os buffers do socket do loopback, para a resposta ficar no Node.
    const gerar = vi.spyOn(amb.app.motorPdf, 'gerar').mockResolvedValue({
      pdf: new Uint8Array(32 * MB),
      paginas: 1,
      ms: 1,
      requisicoesBloqueadas: 0,
    });
    await amb.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = amb.app.server.address() as AddressInfo;
    const { pdfEntrega } = amb.app.cargaDocumentos;
    let pedido: http.ClientRequest | null = null;
    try {
      // a pessoa 1 pede e lê só o começo
      await new Promise<void>((ok, falha) => {
        pedido = http.get(
          {
            host: '127.0.0.1',
            port,
            path: `${DOC}/documentos/${id}/pdf`,
            headers: { cookie: `unificar_sessao=${sessoes.tudo!.cookie}` },
          },
          (res) => {
            expect(res.statusCode).toBe(200);
            res.once('data', () => {
              res.pause();
              ok();
            });
          },
        );
        pedido.on('error', falha);
      });
      expect(pdfEntrega.lotado()).toBe(true);
      // a pessoa 2 (sem nenhum PDF dela em andamento) é recusada pelo teto do processo
      const r = await pedir('outra', 'GET', `${DOC}/documentos/${id}/pdf`);
      expect(r.statusCode).toBe(503);
      expect(r.json()).toMatchObject({ erro: 'pdf_ocupado' });
      expect(r.headers['retry-after']).toBe('5');
      expect(gerar).toHaveBeenCalledTimes(1);
      // a pessoa 1 desiste: a conexão fecha e o PDF sai da conta
      (pedido as http.ClientRequest | null)?.destroy();
      await vi.waitFor(() => expect(pdfEntrega.estado().emUso).toBe(0), { timeout: 5000, interval: 20 });
      gerar.mockResolvedValue({ pdf: new Uint8Array(1000), paginas: 1, ms: 1, requisicoesBloqueadas: 0 });
      const depois = await pedir('outra', 'GET', `${DOC}/documentos/${id}/pdf`);
      expect(depois.statusCode).toBe(200);
      expect(pdfEntrega.estado().emUso).toBe(0);
    } finally {
      (pedido as http.ClientRequest | null)?.destroy();
      gerar.mockRestore();
    }
  }, 30_000);
});
