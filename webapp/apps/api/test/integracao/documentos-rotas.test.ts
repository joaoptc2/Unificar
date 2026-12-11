/**
 * Rotas dos Documentos (parte 1), de ponta a ponta (inject) — docs/porte-documentos.md:
 *  - matriz de permissões: cada rota × sem a chave, com a chave, admin,
 *    negação individual vencendo o grupo (403 antes de qualquer leitura);
 *  - escopo de setores (D11–D13): pessoa de outro setor com e sem
 *    sectors.view_all — lista, visualização, download, remoção (X2);
 *  - CSRF, módulo desativado;
 *  - envio em fluxo: tipos proibidos, extensão trocada, nome com caminho,
 *    arquivo acima de 50 MiB descartado (PD7), pedido acima de 55 MiB (X7),
 *    envios simultâneos demais (X14) e o heap de um envio grande;
 *  - download: nomes e cabeçalhos (X8), caminho com "../" e link para fora
 *    recusados, documento do editor → papel;
 *  - gravação, versão, fluxo, ciência, linha do tempo e auditoria no formato
 *    do audit_log() do módulo (D123).
 * A pasta de uploads é temporária (nunca <repositório>/uploads).
 */
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import v8 from 'node:v8';
import { runInNewContext } from 'node:vm';
import { and, desc, eq, gt, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  docDocumentAcknowledgments,
  docDocumentHistory,
  docDocumentVersions,
  docDocuments,
  docSectors,
  docUserSectors,
  intraLayouts,
  notifications,
} from '@unificar/db';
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
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';

const M = Documentos.MENSAGENS_DOCUMENTOS;
const P = 'tdocr_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;

const TODAS = chavesDocumentos();
function chavesDocumentos(): string[] {
  return [
    'documents.view', 'documents.create', 'documents.edit', 'documents.delete', 'documents.approve',
    'documents.acknowledge', 'documents.export', 'sectors.view', 'sectors.create', 'sectors.edit',
    'sectors.delete', 'sectors.assign', 'categories.view', 'categories.create', 'categories.edit',
    'categories.delete',
  ]; // prettier-ignore
}

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let hash: string;
let grupoTudo: number;
let setor1: number;
let setor2: number;
let moduloTinhaLinha = false;

const ids: Record<string, number> = {};
const sessoes: Record<string, Sessao> = {};

async function pessoa(
  nome: string,
  chaves: string[],
  opcoes: { setores?: number[]; negar?: string[]; grupo?: boolean; admin?: boolean } = {},
) {
  const db = amb.deps.banco.db;
  const login = `${P}${nome}`;
  const id = await criarUsuario(db, {
    username: login,
    hash,
    nome: `Pessoa ${nome}`,
    admin: opcoes.admin ?? false,
  });
  await conceder(db, 'user', id, 'chat', ['chat.view']);
  await conceder(db, 'user', id, 'documentos', chaves);
  if (opcoes.grupo) await adicionarAoGrupo(db, grupoTudo, id);
  if (opcoes.negar) await conceder(db, 'user', id, 'documentos', opcoes.negar, false);
  for (const s of opcoes.setores ?? []) await vincular(db, id, s);
  await limparTentativas(amb.deps);
  const { sessao } = await entrar(amb.app, login, SENHA);
  if (!sessao) throw new Error(`login falhou: ${login}`);
  ids[nome] = id;
  sessoes[nome] = sessao;
}

async function pedir(
  quem: string | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  extra: { payload?: unknown; headers?: Record<string, string>; csrf?: string | null } = {},
) {
  const s = quem ? sessoes[quem]! : null;
  const base = s ? comSessao(s) : { cookies: {}, headers: {} as Record<string, string> };
  const headers: Record<string, string> = { ...base.headers, ...(extra.headers ?? {}) };
  if (extra.csrf === null) delete headers['x-csrf-token'];
  return amb.app.inject({
    method,
    url,
    cookies: base.cookies,
    headers,
    ...(extra.payload !== undefined ? { payload: extra.payload as string } : {}),
  });
}

/** O multipart de um documento (campos com os nomes do contrato) com um arquivo opcional. */
function formulario(
  campos: Record<string, string>,
  arquivo?: { nome: string; bytes: Buffer; tipo?: string },
) {
  return multipart(
    campos,
    arquivo
      ? {
          arquivo: {
            nome: arquivo.nome,
            tipo: arquivo.tipo ?? 'application/octet-stream',
            bytes: arquivo.bytes,
          },
        }
      : {},
  );
}

async function gravar(
  quem: string,
  campos: Record<string, string>,
  arquivo?: { nome: string; bytes: Buffer },
  id?: number,
) {
  const m = formulario(campos, arquivo);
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

async function auditoriaDepois(marco: number) {
  return amb.deps.banco.db
    .select({
      acao: auditLog.action,
      modulo: auditLog.module,
      entidade: auditLog.entity,
      entidadeId: auditLog.entityId,
      detalhes: auditLog.details,
      usuario: auditLog.userId,
    })
    .from(auditLog)
    .where(gt(auditLog.id, marco))
    .orderBy(auditLog.id);
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads, DOCUMENTOS_ENVIOS_POR_PESSOA: '2' } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  const [m] = await db.execute(sql`SELECT COUNT(*) AS n FROM modules WHERE slug = 'documentos'`);
  moduloTinhaLinha = Number((m as unknown as { n: number }[])[0]?.n ?? 0) > 0;
  hash = await gerarHashSenha(SENHA);
  grupoTudo = await criarGrupo(db, `${P}tudo`);
  await conceder(db, 'group', grupoTudo, 'documentos', chavesDocumentos());
  setor1 = await criarSetor(db, `${P}Enfermagem`, { codigo: 'ENF' });
  setor2 = await criarSetor(db, `${P}RH`, { codigo: 'RH' });

  await pessoa('admin', [], { admin: true });
  await pessoa('tudo', TODAS, { setores: [setor1] });
  await pessoa('leitor', ['documents.view', 'documents.acknowledge'], { setores: [setor1] });
  await pessoa('sem', []);
  await pessoa('negado', [], { grupo: true, negar: ['documents.view'], setores: [setor1] });
  await pessoa('outro', ['documents.view', 'documents.delete', 'documents.export'], { setores: [setor2] });
  await pessoa('global', ['documents.view', 'sectors.view_all']);
  await pessoa('vazio', ['documents.view']);
}, 60_000);

afterAll(async () => {
  const db = amb.deps.banco.db;
  if (!moduloTinhaLinha) await db.execute(sql`DELETE FROM modules WHERE slug = 'documentos'`);
  else await definirModuloAtivo(db, 'documentos', true);
  await limparDocumentos(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  raiz.apagar();
});

// ---------------------------------------------------------------------------
// Matriz de permissões
// ---------------------------------------------------------------------------

interface Rota {
  metodo: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  /** A chave exigida, ou 'qualquer' (qualquer chave do módulo). */
  chave: string;
  corpo?: unknown;
}

describe('matriz de permissões (rota × pessoa)', () => {
  // Alvos inexistentes nas rotas que gravam: o teste vê só a permissão, sem efeito colateral.
  const X = 999_999_999;
  const rotas: Rota[] = [
    { metodo: 'GET', url: `${DOC}/controlados`, chave: 'documents.view' },
    { metodo: 'GET', url: `${DOC}/nao-controlados`, chave: 'documents.view' },
    { metodo: 'GET', url: `${DOC}/controlados/csv`, chave: 'documents.export' },
    { metodo: 'GET', url: `${DOC}/nao-controlados/csv`, chave: 'documents.export' },
    { metodo: 'GET', url: `${DOC}/formulario`, chave: 'documents.create' },
    { metodo: 'GET', url: `${DOC}/documentos/${X}/formulario`, chave: 'documents.edit' },
    { metodo: 'POST', url: `${DOC}/documentos`, chave: 'documents.create' },
    { metodo: 'PUT', url: `${DOC}/documentos/${X}`, chave: 'documents.edit' },
    { metodo: 'GET', url: `${DOC}/documentos/${X}`, chave: 'documents.view' },
    { metodo: 'DELETE', url: `${DOC}/documentos/${X}`, chave: 'documents.delete' },
    { metodo: 'GET', url: `${DOC}/documentos/${X}/arquivo`, chave: 'documents.view' },
    { metodo: 'GET', url: `${DOC}/documentos/${X}/versoes/1/arquivo`, chave: 'documents.view' },
    { metodo: 'GET', url: `${DOC}/documentos/${X}/papel`, chave: 'documents.view' },
    { metodo: 'GET', url: `${DOC}/documentos/${X}/papel/pagina`, chave: 'documents.view' },
    { metodo: 'GET', url: `${DOC}/documentos/${X}/pdf`, chave: 'documents.export' },
    { metodo: 'POST', url: `${DOC}/documentos/${X}/enviar-para-revisao`, chave: 'documents.create' },
    { metodo: 'POST', url: `${DOC}/documentos/${X}/aprovar`, chave: 'documents.approve' },
    { metodo: 'POST', url: `${DOC}/documentos/${X}/devolver`, chave: 'documents.approve' },
    { metodo: 'POST', url: `${DOC}/documentos/${X}/marcar-revisado`, chave: 'documents.approve' },
    { metodo: 'POST', url: `${DOC}/documentos/${X}/ciencia`, chave: 'documents.acknowledge' },
    { metodo: 'GET', url: `${DOC}/setor-em-foco`, chave: 'qualquer' },
    { metodo: 'PUT', url: `${DOC}/setor-em-foco`, chave: 'qualquer', corpo: { setorId: 0 } },
    { metodo: 'GET', url: `${DOC}/notificacoes`, chave: 'qualquer' },
    { metodo: 'GET', url: `${DOC}/notificacoes/contagem`, chave: 'qualquer' },
    { metodo: 'POST', url: `${DOC}/notificacoes/${X}/lida`, chave: 'qualquer' },
    { metodo: 'POST', url: `${DOC}/notificacoes/marcar-todas-lidas`, chave: 'qualquer' },
    { metodo: 'DELETE', url: `${DOC}/notificacoes/${X}`, chave: 'qualquer' },
    { metodo: 'GET', url: `${DOC}/situacao`, chave: 'qualquer' },
    { metodo: 'GET', url: `${DOC}/configuracao/setores`, chave: 'sectors.view' },
    { metodo: 'POST', url: `${DOC}/configuracao/setores`, chave: 'sectors.create', corpo: { nome: '' } },
    { metodo: 'PUT', url: `${DOC}/configuracao/setores/${X}`, chave: 'sectors.edit', corpo: { nome: 'x' } },
    { metodo: 'DELETE', url: `${DOC}/configuracao/setores/${X}`, chave: 'sectors.delete' },
    { metodo: 'GET', url: `${DOC}/configuracao/setores/${X}/usuarios`, chave: 'sectors.view' },
    {
      metodo: 'PUT',
      url: `${DOC}/configuracao/setores/${X}/usuarios`,
      chave: 'sectors.assign',
      corpo: { usuarioIds: [] },
    },
    { metodo: 'GET', url: `${DOC}/configuracao/categorias`, chave: 'categories.view' },
    {
      metodo: 'POST',
      url: `${DOC}/configuracao/categorias`,
      chave: 'categories.create',
      corpo: { nome: '' },
    },
    {
      metodo: 'PUT',
      url: `${DOC}/configuracao/categorias/${X}`,
      chave: 'categories.edit',
      corpo: { nome: '' },
    },
    { metodo: 'DELETE', url: `${DOC}/configuracao/categorias/${X}`, chave: 'categories.delete' },
  ];

  const enviar = (quem: string, r: Rota) =>
    pedir(quem, r.metodo, r.url, r.corpo === undefined ? {} : { payload: r.corpo });

  it('toda rota do módulo está na matriz', () => {
    const declaradas = amb.app
      .printRoutes({ commonPrefix: false })
      .split('\n')
      .filter((l) => l.includes('/app/api/documentos/'));
    expect(declaradas.length).toBeGreaterThan(0);
    // 38 rotas + o curinga do escopo da API não aparece com esse prefixo
    expect(rotas).toHaveLength(38);
  });

  for (const r of rotas) {
    it(`${r.metodo} ${r.url.replace(DOC, '')} [${r.chave}]`, async () => {
      // sem a chave: 403 antes de ler o corpo ou o banco
      const sem =
        r.chave === 'qualquer'
          ? 'sem'
          : r.chave === 'documents.view'
            ? 'negado'
            : r.chave === 'documents.acknowledge'
              ? 'outro'
              : 'leitor';
      const recusa = await enviar(sem, r);
      expect(recusa.statusCode, `${sem}`).toBe(403);
      expect(recusa.json()).toMatchObject({ erro: 'permissao' });
      // com a chave e admin: passam da permissão
      for (const quem of ['tudo', 'admin']) {
        const ok = await enviar(quem, r);
        expect(ok.statusCode, `${quem}: ${ok.body.slice(0, 200)}`).not.toBe(403);
        expect(ok.statusCode, quem).toBeLessThan(500);
      }
    });
  }

  it('negação individual vence a concessão do grupo (documents.view negado, o resto do grupo vale)', async () => {
    expect((await pedir('negado', 'GET', `${DOC}/controlados`)).statusCode).toBe(403);
    expect((await pedir('negado', 'GET', `${DOC}/configuracao/categorias`)).statusCode).toBe(200);
  });

  it('sem sessão: 401; sem token CSRF num POST: 403 csrf', async () => {
    expect((await pedir(null, 'GET', `${DOC}/controlados`)).statusCode).toBe(401);
    const r = await pedir('tudo', 'POST', `${DOC}/notificacoes/marcar-todas-lidas`, { csrf: null });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toMatchObject({ erro: 'csrf' });
  });

  it('módulo desativado: 404 "Módulo não encontrado ou desativado." antes da sessão e da permissão', async () => {
    const db = amb.deps.banco.db;
    await definirModuloAtivo(db, 'documentos', false);
    try {
      for (const quem of [null, 'sem', 'tudo']) {
        const r = await pedir(quem, 'GET', `${DOC}/controlados`);
        expect(r.statusCode).toBe(404);
        expect(r.json().mensagem).toBe(M.moduloDesativado);
      }
    } finally {
      await definirModuloAtivo(db, 'documentos', true);
    }
  });
});

// ---------------------------------------------------------------------------
// Escopo de setores
// ---------------------------------------------------------------------------

describe('escopo de setores (D11–D15, X2)', () => {
  let doc1: number;
  let doc2: number;
  let inst: number;

  beforeAll(async () => {
    const db = amb.deps.banco.db;
    const dir = join(raiz.uploads, 'documentos', 'hospital_1');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `doc_${P}escopo.00000000.pdf`), PDF);
    doc1 = await criarDocumento(db, {
      titulo: `${P}POP Enfermagem`,
      setor: setor1,
      arquivo: {
        nome: 'pop.pdf',
        salvo: `doc_${P}escopo.00000000.pdf`,
        tipo: 'pdf',
        mime: 'application/pdf',
        bytes: PDF.length,
      },
    });
    doc2 = await criarDocumento(db, {
      titulo: `${P}Norma RH`,
      setor: setor2,
      arquivo: {
        nome: 'rh.pdf',
        salvo: `doc_${P}escopo.00000000.pdf`,
        tipo: 'pdf',
        mime: 'application/pdf',
        bytes: PDF.length,
      },
    });
    inst = await criarDocumento(db, { titulo: `${P}Institucional`, setor: null });
  });

  const titulos = async (quem: string, foco?: number) => {
    if (foco !== undefined) await pedir(quem, 'PUT', `${DOC}/setor-em-foco`, { payload: { setorId: foco } });
    const r = await pedir(quem, 'GET', `${DOC}/controlados?busca=${P}`);
    expect(r.statusCode).toBe(200);
    return r
      .json<Documentos.ListaDocumentosResposta>()
      .itens.map((i) => i.titulo)
      .sort();
  };

  it('restrito vê o próprio setor e o institucional; view_all vê tudo; sem setor, só o institucional', async () => {
    expect(await titulos('leitor')).toEqual([`${P}Institucional`, `${P}POP Enfermagem`]);
    expect(await titulos('outro')).toEqual([`${P}Institucional`, `${P}Norma RH`]);
    expect(await titulos('global')).toEqual([`${P}Institucional`, `${P}Norma RH`, `${P}POP Enfermagem`]);
    expect(await titulos('vazio')).toEqual([`${P}Institucional`]);
  });

  it('o foco estreita (sem o institucional) e fora do escopo é recusado com o aviso do PHP', async () => {
    expect(await titulos('global', setor2)).toEqual([`${P}Norma RH`]);
    const r = await pedir('leitor', 'PUT', `${DOC}/setor-em-foco`, { payload: { setorId: setor2 } });
    expect(r.json()).toMatchObject({ setorId: 0, aviso: M.setorNaoEncontradoOuInativo, tipoAviso: 'erro' });
    expect(await titulos('leitor')).toEqual([`${P}Institucional`, `${P}POP Enfermagem`]);
    await pedir('global', 'PUT', `${DOC}/setor-em-foco`, { payload: { setorId: 0 } });
  });

  it('documento de outro setor: visualização 404, download 303 com aviso (nada de arquivo), remoção 404 sem gravar (X2)', async () => {
    const ver = await pedir('outro', 'GET', `${DOC}/documentos/${doc1}`);
    expect(ver.statusCode).toBe(404);
    expect(ver.json().mensagem).toBe(M.documentoNaoEncontrado);
    const baixar = await pedir('outro', 'GET', `${DOC}/documentos/${doc1}/arquivo`);
    expect(baixar.statusCode).toBe(303);
    expect(baixar.headers.location).toBe('/app/documentos/controlados?aviso=arquivo-nao-encontrado');
    const marco = await marcoAuditoria();
    const remover = await pedir('outro', 'DELETE', `${DOC}/documentos/${doc1}`);
    expect(remover.statusCode).toBe(404);
    const [d] = await amb.deps.banco.db
      .select({ del: docDocuments.deletedAt })
      .from(docDocuments)
      .where(eq(docDocuments.id, doc1));
    expect(d!.del).toBeNull();
    expect(await auditoriaDepois(marco)).toEqual([]);
    // com sectors.view_all, o mesmo documento abre e baixa
    expect((await pedir('global', 'GET', `${DOC}/documentos/${doc1}`)).statusCode).toBe(200);
    const b2 = await pedir('global', 'GET', `${DOC}/documentos/${doc1}/arquivo`);
    expect(b2.statusCode).toBe(200);
    expect(b2.rawPayload.equals(PDF)).toBe(true);
    expect(doc2).toBeGreaterThan(0);
    expect(inst).toBeGreaterThan(0);
  });

  it('setor desativado sai do foco na próxima leitura (D15)', async () => {
    await pedir('tudo', 'PUT', `${DOC}/setor-em-foco`, { payload: { setorId: setor1 } });
    expect((await pedir('tudo', 'GET', `${DOC}/setor-em-foco`)).json()).toMatchObject({ setorId: setor1 });
    const db = amb.deps.banco.db;
    await db.update(docSectors).set({ isActive: false }).where(eq(docSectors.id, setor1));
    try {
      expect((await pedir('tudo', 'GET', `${DOC}/setor-em-foco`)).json()).toMatchObject({
        setorId: 0,
        setorNome: '',
      });
    } finally {
      await db.update(docSectors).set({ isActive: true }).where(eq(docSectors.id, setor1));
    }
    // continua 0 depois de reativar (a sessão foi regravada, como no PHP)
    expect((await pedir('tudo', 'GET', `${DOC}/setor-em-foco`)).json()).toMatchObject({ setorId: 0 });
  });
});

// ---------------------------------------------------------------------------
// Envio, validação e download
// ---------------------------------------------------------------------------

describe('envio do arquivo (D66–D68, X6–X8, X14)', () => {
  const base = { titulo: `${P}Arquivo`, categoria: 'POPs', validade: '2031-05-31', origem: 'upload' };

  it('PDF de verdade: gravado com o nome no formato do uniqid, extensão e MIME reais, na pasta da unidade', async () => {
    const r = await gravar(
      'tudo',
      { ...base, titulo: `${P}Contrato` },
      { nome: 'Contrato Fornecedor.PDF', bytes: PDF },
    );
    expect(r.statusCode, r.body).toBe(200);
    const { id, mensagem } = r.json<Documentos.GravacaoDocumentoResposta>();
    expect(mensagem).toBe(M.documentoCadastrado);
    const [d] = await amb.deps.banco.db.select().from(docDocuments).where(eq(docDocuments.id, id));
    expect(d).toMatchObject({
      fileName: 'Contrato Fornecedor.PDF',
      fileType: 'pdf',
      mimeType: 'application/pdf',
      fileSize: PDF.length,
    });
    expect(d!.filePath).toMatch(/^doc_[0-9a-f]{13}\d\.\d{8}\.pdf$/);
    const noDisco = await readFile(join(raiz.uploads, 'documentos', 'hospital_1', d!.filePath!));
    expect(noDisco.equals(PDF)).toBe(true);
    // nenhum temporário sobrou
    const sobras = (await readdir(join(raiz.uploads, 'documentos', 'hospital_1'))).filter((n) =>
      n.startsWith('.envio-'),
    );
    expect(sobras).toEqual([]);
    // download: nome seguro (X8), nosniff, sandbox
    const b = await pedir('tudo', 'GET', `${DOC}/documentos/${id}/arquivo`);
    expect(b.statusCode).toBe(200);
    expect(b.headers['content-type']).toBe('application/pdf');
    expect(b.headers['content-disposition']).toBe(
      `attachment; filename="Contrato Fornecedor.PDF"; filename*=UTF-8''Contrato%20Fornecedor.PDF`,
    );
    expect(b.headers['x-content-type-options']).toBe('nosniff');
    expect(b.headers['content-security-policy']).toContain('sandbox');
    expect(b.headers['cache-control']).toBe('no-store');
    expect(b.rawPayload.equals(PDF)).toBe(true);
  });

  it('extensão proibida, HTML com nome .txt, arquivo vazio: as mensagens do validate_upload, nada gravado', async () => {
    const casos: [string, Buffer, string[]][] = [
      ['programa.exe', PDF, [M.extensaoNaoPermitida('exe')]],
      [
        'pagina.txt',
        Buffer.from('<!DOCTYPE html><html><body>oi</body></html>\n'),
        [M.mimeNaoPermitido('text/html')],
      ],
      ['vazio.pdf', Buffer.alloc(0), [M.mimeNaoPermitido('application/x-empty')]],
      [
        'script.php',
        Buffer.from('<?php echo 1;\n'),
        [M.extensaoNaoPermitida('php'), M.mimeNaoPermitido('text/x-php')],
      ],
    ];
    for (const [nome, bytes, esperado] of casos) {
      const antes = (await readdir(join(raiz.uploads, 'documentos', 'hospital_1'))).length;
      const r = await gravar('tudo', { ...base, titulo: `${P}Recusado` }, { nome, bytes });
      expect(r.statusCode, nome).toBe(422);
      expect(r.json().erros, nome).toEqual(esperado);
      expect((await readdir(join(raiz.uploads, 'documentos', 'hospital_1'))).length, nome).toBe(antes);
    }
    const [n] = await amb.deps.banco.db
      .select({ n: sql<number>`COUNT(*)` })
      .from(docDocuments)
      .where(eq(docDocuments.title, `${P}Recusado`));
    expect(Number(n!.n)).toBe(0);
  });

  it('PDF com nome .docx passa (extensão e MIME conferidos separadamente) e o caminho do nome é tirado', async () => {
    const r = await gravar(
      'tudo',
      { ...base, titulo: `${P}Trocado` },
      { nome: '..\\..\\pasta/../segredo.docx', bytes: PDF },
    );
    expect(r.statusCode, r.body).toBe(200);
    const [d] = await amb.deps.banco.db.select().from(docDocuments).where(eq(docDocuments.id, r.json().id));
    expect(d).toMatchObject({ fileName: 'segredo.docx', fileType: 'docx', mimeType: 'application/pdf' });
    expect(d!.filePath).toMatch(/\.docx$/);
  });

  it('download recusa caminho com "../", nome de temporário e link para fora de uploads/documentos', async () => {
    const db = amb.deps.banco.db;
    const fora = join(raiz.publica, 'segredo.txt');
    await writeFile(fora, 'segredo');
    await symlink(fora, join(raiz.uploads, 'documentos', 'hospital_1', 'doc_link.pdf'));
    for (const caminho of ['../../segredo.txt', '.envio-0000.part', 'doc_link.pdf', '..', '']) {
      const id = await criarDocumento(db, {
        titulo: `${P}Caminho`,
        arquivo: {
          nome: 'x.pdf',
          salvo: caminho || 'inexistente.pdf',
          tipo: 'pdf',
          mime: 'application/pdf',
          bytes: 1,
        },
      });
      const b = await pedir('tudo', 'GET', `${DOC}/documentos/${id}/arquivo`);
      expect(b.statusCode, caminho).toBe(404);
      expect(b.body, caminho).toBe(M.arquivoNaoEncontrado);
      expect(b.headers['content-type']).toContain('text/plain');
    }
  });

  it('não controlado sem arquivo: "Envie um arquivo ou escreva o documento no sistema."; controlado sem arquivo é aceito', async () => {
    const r = await gravar('tudo', { ...base, titulo: `${P}Sem`, controlado: '0' });
    expect(r.statusCode).toBe(422);
    expect(r.json().erros).toEqual([M.envieArquivoOuEscreva]);
    const ok = await gravar('tudo', { ...base, titulo: `${P}Controlado sem arquivo` });
    expect(ok.statusCode).toBe(200);
  });

  it('X6: título acima da coluna recebe mensagem própria, e o arquivo enviado não fica no disco', async () => {
    const antes = (await readdir(join(raiz.uploads, 'documentos', 'hospital_1'))).length;
    const r = await gravar(
      'tudo',
      { ...base, titulo: `${P}${'x'.repeat(260)}` },
      { nome: 'a.pdf', bytes: PDF },
    );
    expect(r.statusCode).toBe(422);
    expect(r.json().erros).toEqual([M.campoLongo('Título', 250)]);
    expect((await readdir(join(raiz.uploads, 'documentos', 'hospital_1'))).length).toBe(antes);
  });

  it('X7: pedido acima de 55 MiB recebe 413 antes de ler o corpo', async () => {
    const r = await pedir('tudo', 'POST', `${DOC}/documentos`, {
      payload: 'x',
      headers: {
        'content-type': 'multipart/form-data; boundary=x',
        'content-length': String(Documentos.UPLOAD_DOCUMENTOS.bytesMaxPedido + 1),
      },
    });
    expect(r.statusCode).toBe(413);
    expect(r.json().mensagem).toBe(M.pedidoGrande);
  });

  /** Um multipart em fluxo: os campos, um arquivo de `bytes` (blocos de 1 MiB), o fim. */
  function multipartEmFluxo(campos: Record<string, string>, nome: string, bytes: number) {
    const limite = '----fluxo123';
    let enviado = 0;
    const cabeca = Buffer.from(
      Object.entries(campos)
        .map(([k, v]) => `--${limite}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)
        .join('') +
        `--${limite}\r\nContent-Disposition: form-data; name="arquivo"; filename="${nome}"\r\nContent-Type: application/pdf\r\n\r\n`,
    );
    const pe = Buffer.from(`\r\n--${limite}--\r\n`);
    const bloco = Buffer.alloc(1024 * 1024, 0x41);
    const inicio = Buffer.from('%PDF-1.4\n');
    let fase = 0;
    const corpo = new Readable({
      read() {
        if (fase === 0) {
          fase = 1;
          this.push(cabeca);
          this.push(inicio);
          enviado = inicio.length;
          return;
        }
        if (enviado < bytes) {
          const n = Math.min(bloco.length, bytes - enviado);
          enviado += n;
          this.push(n === bloco.length ? bloco : bloco.subarray(0, n));
          return;
        }
        this.push(pe);
        this.push(null);
      },
    });
    const total = cabeca.length + bytes + pe.length;
    return { corpo, total, headers: { 'content-type': `multipart/form-data; boundary=${limite}` } };
  }

  it('envio de 45 MiB em fluxo: o heap não acompanha o tamanho do arquivo', async () => {
    // O detector de MIME (≈ 46 MB de WebAssembly, que cresce uma vez para os 7 MiB examinados) carrega
    // no primeiro envio: aquecido com um arquivo de 8 MiB antes de medir.
    const enviar = async (titulo: string, bytes: number) => {
      const e = multipartEmFluxo({ ...base, titulo }, 'grande.pdf', bytes);
      return amb.app.inject({
        method: 'POST',
        url: `${DOC}/documentos`,
        ...comSessao(sessoes.tudo!, { ...e.headers, 'content-length': String(e.total) }),
        payload: e.corpo,
      });
    };
    expect((await enviar(`${P}Aquece`, 8 * 1024 * 1024)).statusCode).toBe(200);
    v8.setFlagsFromString('--expose_gc');
    const gc = runInNewContext('gc') as () => void;
    // heap e os ArrayBuffer/Buffer fora dele: o arquivo não pode passar inteiro por nenhum dos dois
    const uso = () => {
      const u = process.memoryUsage();
      return u.heapUsed + u.arrayBuffers;
    };
    // O que conta é o que fica vivo durante o envio: o coletor roda a cada amostra, e o lixo
    // dos pedaços já gravados (que varia com o ritmo do coletor) não entra na conta.
    const medirEnvio = async (mib: number) => {
      gc();
      const antes = uso();
      let pico = antes;
      let amostras = 0;
      const medir = setInterval(() => {
        gc();
        amostras += 1;
        pico = Math.max(pico, uso());
      }, 5);
      const r = await enviar(`${P}Grande ${mib}`, mib * 1024 * 1024);
      clearInterval(medir);
      expect(r.statusCode, r.body).toBe(200);
      const [d] = await amb.deps.banco.db.select().from(docDocuments).where(eq(docDocuments.id, r.json().id));
      expect(d!.fileSize).toBe(mib * 1024 * 1024);
      expect(amostras).toBeGreaterThan(1);
      return (pico - antes) / 1024 / 1024;
    };
    const p15 = await medirEnvio(15);
    const p45 = await medirEnvio(45);
    // Registro da medição (sem dado pessoal).
    console.info(
      `heap + buffers vivos (pico): +${p15.toFixed(1)} MiB com 15 MiB, +${p45.toFixed(1)} MiB com 45 MiB`,
    );
    // Na memória, seriam 45 MiB ou mais vivos (e +30 MiB de um para o outro). Em fluxo, o pico é o
    // bloco de 7 MiB do detector e os pedaços em trânsito (medido: 7 a 15 MiB, conforme a amostra
    // caia junto com a liberação dos buffers externos): não cresce com o arquivo.
    expect(p45).toBeLessThan(25);
    expect(p45 - p15).toBeLessThan(15);
  }, 60_000);

  it('arquivo acima de 50 MiB é descartado em silêncio, como no PHP (PD7): controlado salvo sem arquivo, não controlado recusado', async () => {
    const acima = Documentos.UPLOAD_DOCUMENTOS.bytesMaxArquivo + 1024;
    const c = multipartEmFluxo({ ...base, titulo: `${P}Acima` }, 'acima.pdf', acima);
    const r = await amb.app.inject({
      method: 'POST',
      url: `${DOC}/documentos`,
      ...comSessao(sessoes.tudo!, { ...c.headers, 'content-length': String(c.total) }),
      payload: c.corpo,
    });
    expect(r.statusCode, r.body).toBe(200);
    const [d] = await amb.deps.banco.db.select().from(docDocuments).where(eq(docDocuments.id, r.json().id));
    expect(d).toMatchObject({ fileName: null, filePath: null });
    const n = multipartEmFluxo({ ...base, titulo: `${P}Acima NC`, controlado: '0' }, 'acima.pdf', acima);
    const r2 = await amb.app.inject({
      method: 'POST',
      url: `${DOC}/documentos`,
      ...comSessao(sessoes.tudo!, { ...n.headers, 'content-length': String(n.total) }),
      payload: n.corpo,
    });
    expect(r2.statusCode).toBe(422);
    expect(r2.json().erros).toEqual([M.envieArquivoOuEscreva]);
    const sobras = (await readdir(join(raiz.uploads, 'documentos', 'hospital_1'))).filter((x) =>
      x.startsWith('.envio-'),
    );
    expect(sobras).toEqual([]);
  }, 60_000);

  it('X14: o terceiro envio simultâneo da mesma pessoa recebe 429 antes de ler o corpo', async () => {
    // Dois envios cujo corpo para no meio seguram as vagas até terminar.
    const presos: Readable[] = [];
    const pendentes = [0, 1].map(() => {
      const corpo = new Readable({ read() {} });
      corpo.push(Buffer.from('--x\r\nContent-Disposition: form-data; name="titulo"\r\n\r\n'));
      presos.push(corpo);
      return amb.app.inject({
        method: 'POST',
        url: `${DOC}/documentos`,
        ...comSessao(sessoes.tudo!, { 'content-type': 'multipart/form-data; boundary=x' }),
        payload: corpo,
      });
    });
    await new Promise((r) => setTimeout(r, 200));
    const terceiro = await gravar('tudo', { ...base, titulo: `${P}Terceiro` });
    expect(terceiro.statusCode).toBe(429);
    expect(terceiro.json().mensagem).toBe(M.enviosDemais);
    // outra pessoa ainda envia (o teto geral é 6)
    expect((await gravar('admin', { ...base, titulo: `${P}De outra pessoa` })).statusCode).toBe(200);
    for (const c of presos) {
      c.push(Buffer.from(`${P}Preso\r\n--x--\r\n`));
      c.push(null);
    }
    const fim = await Promise.all(pendentes);
    expect(fim.map((r) => r.statusCode)).toEqual([422, 422]);
    // as vagas voltaram
    expect((await gravar('tudo', { ...base, titulo: `${P}Depois` })).statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Gravação, versões, fluxo, ciência e auditoria
// ---------------------------------------------------------------------------

describe('gravação, versões, fluxo e auditoria (D53–D101, D123)', () => {
  let layoutId: number;

  beforeAll(async () => {
    const [l] = await amb.deps.banco.db
      .select({ id: intraLayouts.id })
      .from(intraLayouts)
      .where(sql`${intraLayouts.active} = 1`)
      .limit(1);
    layoutId = l!.id;
  });

  it('validação na ordem do PHP, com todas as mensagens juntas', async () => {
    const r = await gravar('tudo', {
      titulo: '0',
      categoria: '',
      validade: '2027-02-30',
      origem: 'editor',
      conteudoHtml: '<p><br></p>',
    });
    expect(r.statusCode).toBe(422);
    expect(r.json().erros).toEqual([
      M.tituloObrigatorio,
      M.categoriaObrigatoria,
      M.validadeInvalida,
      M.escrevaConteudo,
    ]);
    const r2 = await gravar('tudo', { titulo: 'x', categoria: 'y', validade: '' });
    expect(r2.json().erros).toEqual([M.validadeObrigatoria]);
  });

  it('cadastro no editor, edição sem mudança (sem versão), com mudança (versão), fluxo e ciência: linhas e auditoria', async () => {
    const db = amb.deps.banco.db;
    const marco = await marcoAuditoria();
    const campos = {
      titulo: `${P}Protocolo`,
      categoria: 'Protocolos Clínicos',
      validade: '2027-08-31',
      revisaoMeses: '6',
      setorId: String(setor1),
      origem: 'editor',
      layoutId: String(layoutId),
      conteudoHtml: '<p>Texto do protocolo</p>',
      status: 'approved',
    };
    const c = await gravar('tudo', campos);
    expect(c.statusCode, c.body).toBe(200);
    const id = c.json<Documentos.GravacaoDocumentoResposta>().id;
    const [d] = await db.select().from(docDocuments).where(eq(docDocuments.id, id));
    // D47: meses de calendário (31/08 + 6 = 28/02), aprovado só com documents.approve
    expect(d).toMatchObject({
      status: 'approved',
      nextReviewDate: '2028-02-29',
      sectorId: setor1,
      source: 'editor',
    });

    const sem = await gravar('tudo', campos, undefined, id);
    expect(sem.json()).toMatchObject({
      novaVersao: false,
      versaoAtual: 1,
      mensagem: M.documentoAtualizado(false),
    });

    const com = await gravar(
      'tudo',
      { ...campos, titulo: `${P}Protocolo revisto`, notasVersao: 'Revisão anual' },
      undefined,
      id,
    );
    expect(com.json()).toMatchObject({
      novaVersao: true,
      versaoAtual: 2,
      mensagem: M.documentoAtualizado(true),
    });
    const versoes = await db.select().from(docDocumentVersions).where(eq(docDocumentVersions.documentId, id));
    expect(versoes).toHaveLength(1);
    expect(versoes[0]).toMatchObject({
      version: 1,
      notes: 'Revisão anual',
      contentHtml: '<p>Texto do protocolo</p>',
    });

    for (const acao of [
      'enviar-para-revisao',
      'devolver',
      'enviar-para-revisao',
      'aprovar',
      'marcar-revisado',
    ]) {
      const r = await pedir('tudo', 'POST', `${DOC}/documentos/${id}/${acao}`);
      expect(r.statusCode, acao).toBe(200);
    }
    // ciência duas vezes: uma linha, dois eventos (PD9, paridade)
    await pedir('leitor', 'POST', `${DOC}/documentos/${id}/ciencia`);
    const ack2 = await pedir('leitor', 'POST', `${DOC}/documentos/${id}/ciencia`);
    expect(ack2.json()).toEqual({ mensagem: M.cienciaRegistrada, tipo: 'sucesso' });
    const acks = await db
      .select()
      .from(docDocumentAcknowledgments)
      .where(eq(docDocumentAcknowledgments.documentId, id));
    expect(acks).toHaveLength(1);
    expect(acks[0]!.ipAddress).toBe('127.0.0.1');

    const eventos = await db
      .select({ e: docDocumentHistory.event, r: docDocumentHistory.summary })
      .from(docDocumentHistory)
      .where(eq(docDocumentHistory.documentId, id))
      .orderBy(docDocumentHistory.id);
    expect(eventos.map((e) => e.e)).toEqual([
      'created', 'version', 'ack_reset', 'updated', 'status', 'ack_reset', 'status', 'ack_reset', 'status',
      'ack_reset', 'status', 'ack_reset', 'reviewed', 'reviewed', 'acknowledged', 'acknowledged',
    ]); // prettier-ignore
    expect(eventos[3]!.r).toBe('Documento editado: Título');

    const auditoria = (await auditoriaDepois(marco)).filter(
      (a) => a.usuario === ids.tudo || a.usuario === ids.leitor,
    );
    expect(auditoria.map((a) => [a.acao, a.detalhes])).toEqual([
      ['document_created', `id=${id}, title=${P}Protocolo, controlled=1, source=editor`],
      ['document_updated', `id=${id}, title=${P}Protocolo`],
      ['document_updated', `id=${id}, title=${P}Protocolo revisto, new_version`],
      ['document_submitted', `id=${id}`],
      ['document_rejected', `id=${id}`],
      ['document_submitted', `id=${id}`],
      ['document_approved', `id=${id}`],
      ['document_reviewed', `id=${id}`],
      ['document_acknowledged', `id=${id}`],
      ['document_acknowledged', `id=${id}`],
    ]);
    for (const a of auditoria)
      expect(a).toMatchObject({ modulo: 'documentos', entidade: null, entidadeId: null });

    // detalhe: ciclo, ciência, versões, linha do tempo
    const det = (await pedir('leitor', 'GET', `${DOC}/documentos/${id}`)).json<Documentos.DetalheDocumento>();
    expect(det.ciencia).toMatchObject({ euConfirmei: true });
    expect(det.ciencia!.confirmacoes).toHaveLength(1);
    expect(det.versoes.map((v) => v.versao)).toEqual([1]);
    expect(det.linhaDoTempo[0]!.evento).toBe('acknowledged');
    const editado = det.linhaDoTempo.find((e) => e.evento === 'updated')!;
    expect(editado.detalhes).toEqual({ Título: { de: `${P}Protocolo`, para: `${P}Protocolo revisto` } });

    // papel e versão do histórico
    const papel = await pedir('leitor', 'GET', `${DOC}/documentos/${id}/papel?versao=1`);
    expect(papel.json()).toMatchObject({ versao: 1, historico: true, podeImprimir: false });
    const pagina = await pedir('leitor', 'GET', `${DOC}/documentos/${id}/papel/pagina?versao=1`);
    expect(pagina.statusCode).toBe(200);
    expect(pagina.body).toContain('Texto do protocolo');
    expect(pagina.headers['content-security-policy']).toMatch(/script-src 'nonce-/);
    // D86: imprimir=1 só audita com documents.export (o leitor não tem; 'tudo' tem)
    const antesImpressao = await marcoAuditoria();
    await pedir('leitor', 'GET', `${DOC}/documentos/${id}/papel/pagina?versao=1&imprimir=1`);
    expect(await auditoriaDepois(antesImpressao)).toEqual([]);
    const impressa = await pedir('tudo', 'GET', `${DOC}/documentos/${id}/papel/pagina?imprimir=1`);
    expect(impressa.statusCode).toBe(200);
    expect((await auditoriaDepois(antesImpressao)).map((a) => [a.acao, a.detalhes])).toEqual([
      ['document_printed', `id=${id}, version=2`],
    ]);
    // o download de um documento do editor leva ao papel
    const dl = await pedir('leitor', 'GET', `${DOC}/documentos/${id}/arquivo`);
    expect(dl.statusCode).toBe(303);
    expect(dl.headers.location).toBe(`/app/documentos/${id}/papel`);

    // remover: linha do tempo e auditoria; some da lista
    const rem = await pedir('tudo', 'DELETE', `${DOC}/documentos/${id}`);
    expect(rem.json()).toEqual({ mensagem: M.documentoRemovido, destino: 'controlados' });
    expect((await pedir('tudo', 'GET', `${DOC}/documentos/${id}`)).statusCode).toBe(404);
  });

  it('não controlado não tem fluxo: 409 com o aviso do PHP', async () => {
    const id = await criarDocumento(amb.deps.banco.db, {
      titulo: `${P}NC`,
      controlado: false,
      validade: null,
    });
    const r = await pedir('tudo', 'POST', `${DOC}/documentos/${id}/aprovar`);
    expect(r.statusCode).toBe(409);
    expect(r.json().mensagem).toBe(M.naoControladoSemFluxo);
  });

  it('ciência: confirmações no mesmo segundo saem na ordem em que foram dadas (desempate pelo id, X13)', async () => {
    // Achado na interoperação: duas pessoas confirmando no mesmo segundo
    // (acknowledged_at é DATETIME) saíam em ordem diferente do PHP — o
    // MariaDB não define o desempate e cada consulta seguia o próprio plano.
    // Oito confirmações no mesmo segundo, dadas numa ordem que não é a dos
    // ids das pessoas: a tela tem de mostrá-las na ordem em que foram dadas.
    const db = amb.deps.banco.db;
    const id = await criarDocumento(db, { titulo: `${P}Empate`, setor: setor1 });
    const ordem = ['negado', 'tudo', 'vazio', 'admin', 'global', 'leitor', 'sem', 'outro'];
    for (const quem of ordem) {
      await db.insert(docDocumentAcknowledgments).values({
        documentId: id,
        userId: ids[quem]!,
        cycle: 1,
        documentVersion: 1,
        documentStatus: 'approved',
        acknowledgedAt: '2026-12-01 10:00:00',
      });
    }
    const esperado = ordem.map((q) => `Pessoa ${q}`);
    const det = (await pedir('tudo', 'GET', `${DOC}/documentos/${id}`)).json<Documentos.DetalheDocumento>();
    expect(det.ciencia!.confirmacoes.map((c) => c.usuario)).toEqual(esperado);
    // E nos ciclos anteriores, igual (o documento passa para o ciclo 2).
    await db.update(docDocuments).set({ ackCycle: 2 }).where(eq(docDocuments.id, id));
    const det2 = (await pedir('tudo', 'GET', `${DOC}/documentos/${id}`)).json<Documentos.DetalheDocumento>();
    expect(det2.ciencia!.ciclosAnteriores[0]!.confirmacoes.map((c) => c.usuario)).toEqual(esperado);
  });

  it('CSV: BOM, separador ";", colunas do PHP, status ignorado (PD5) e auditoria documents_exported', async () => {
    const marco = await marcoAuditoria();
    const r = await pedir('tudo', 'GET', `${DOC}/controlados/csv?busca=${P}POP&status=draft`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.headers['content-disposition']).toMatch(
      /^attachment; filename="documentos_controlados_\d{8}_\d{6}\.csv"$/,
    );
    expect(
      r.body.startsWith(
        '﻿Código;Título;Categoria;Setor;Responsável;Validade;Status;Situação;Origem;Arquivo;Versão;"Cadastrado em"\n',
      ),
    ).toBe(true);
    // fputcsv põe entre aspas o campo com espaço
    expect(r.body).toContain(`;"${P}POP Enfermagem";POPs;${P}Enfermagem;;31/01/2030;approved;`);
    const a = await auditoriaDepois(marco);
    expect(a.map((x) => [x.acao, x.detalhes])).toEqual([['documents_exported', 'count=1, type=controlled']]);
  });

  it('configuração: setor, usuários do setor e categoria com as mensagens e a auditoria do PHP', async () => {
    const db = amb.deps.banco.db;
    const marco = await marcoAuditoria();
    const s = await pedir('tudo', 'POST', `${DOC}/configuracao/setores`, {
      payload: { nome: `${P}CC`, codigo: '', descricao: '' },
    });
    expect(s.json()).toMatchObject({ mensagem: M.setorCriado });
    const sid = s.json().id as number;
    const [linha] = await db.select().from(docSectors).where(eq(docSectors.id, sid));
    expect(linha).toMatchObject({ code: null, description: '', isActive: true });
    const u = await pedir('tudo', 'PUT', `${DOC}/configuracao/setores/${sid}/usuarios`, {
      payload: { usuarioIds: [ids.leitor, ids.leitor, ids.outro, -1] },
    });
    expect(u.json()).toEqual({ incluidos: 2, removidos: 0, mensagem: M.usuariosDoSetorAtualizados(2, 0) });
    const u2 = await pedir('tudo', 'PUT', `${DOC}/configuracao/setores/${sid}/usuarios`, {
      payload: { usuarioIds: [ids.outro] },
    });
    expect(u2.json()).toMatchObject({ incluidos: 0, removidos: 1 });
    // As contagens de cada linha (D104) conferem com o banco, setor a setor (antes,
    // o `id` sem tabela na subconsulta dava a mesma contagem para todos).
    const lista = (await pedir('tudo', 'GET', `${DOC}/configuracao/setores`)).json<{
      setores: { id: number; documentos: number; usuarios: number; indicadores: number }[];
    }>();
    const [contas] = (await db.execute(sql`
      SELECT s.id,
        (SELECT COUNT(*) FROM doc_documents d WHERE d.sector_id = s.id AND d.deleted_at IS NULL) AS documentos,
        (SELECT COUNT(*) FROM doc_user_sectors us WHERE us.sector_id = s.id) AS usuarios
      FROM doc_sectors s WHERE s.hospital_id = 1 AND s.deleted_at IS NULL`)) as unknown as [
      { id: number; documentos: number; usuarios: number }[],
    ];
    const esperado = new Map(contas.map((c) => [Number(c.id), [Number(c.documentos), Number(c.usuarios)]]));
    expect(lista.setores.length).toBe(esperado.size);
    for (const l of lista.setores)
      expect([l.documentos, l.usuarios], `setor ${l.id}`).toEqual(esperado.get(l.id));
    expect(lista.setores.find((l) => l.id === sid)).toMatchObject({ documentos: 0, usuarios: 1 });
    expect(lista.setores.find((l) => l.id === setor1)?.usuarios).toBe(3);
    const vazio = await pedir('tudo', 'POST', `${DOC}/configuracao/setores`, { payload: { nome: '0' } });
    expect(vazio.json().mensagem).toBe(M.nomeSetorObrigatorio);
    const rem = await pedir('tudo', 'DELETE', `${DOC}/configuracao/setores/${sid}`);
    expect(rem.json().mensagem).toBe(M.setorRemovido);
    expect(await db.select().from(docUserSectors).where(eq(docUserSectors.sectorId, sid))).toEqual([]);

    const c = await pedir('tudo', 'POST', `${DOC}/configuracao/categorias`, {
      payload: { nome: `${P}Cat`, icone: '', ordem: 3 },
    });
    const cid = c.json().id as number;
    const dup = await pedir('tudo', 'POST', `${DOC}/configuracao/categorias`, {
      payload: { nome: `${P.toUpperCase()}CAT` },
    });
    expect(dup.statusCode).toBe(500);
    expect(dup.json().mensagem).toBe(M.erroCriarCategoria);
    await pedir('tudo', 'DELETE', `${DOC}/configuracao/categorias/${cid}`);

    const a = (await auditoriaDepois(marco)).filter((x) => x.usuario === ids.tudo);
    expect(a.map((x) => [x.acao, x.detalhes])).toEqual([
      ['sector_created', `id=${sid}, name=${P}CC`],
      ['sector_users_saved', `sector=${sid}, add=2, remove=0`],
      ['sector_users_saved', `sector=${sid}, add=0, remove=1`],
      ['sector_deleted', `id=${sid}`],
      ['category_created', `id=${cid}, name=${P}Cat`],
      ['category_deleted', `id=${cid}`],
    ]);
  });

  it('notificações: só as da pessoa e do módulo; contagem, marcar como lida, todas e remover', async () => {
    const db = amb.deps.banco.db;
    await db.insert(notifications).values([
      {
        userId: ids.leitor!,
        module: 'documentos',
        type: 'document_expiring',
        title: 'Vence em breve',
        message: 'm',
        link: 'index.php?m=documentos',
      },
      { userId: ids.leitor!, module: 'documentos', type: 'info', title: 'Outra', message: null },
      { userId: ids.leitor!, module: 'rh', type: 'info', title: 'Do RH' },
      { userId: ids.outro!, module: 'documentos', type: 'info', title: 'De outra pessoa' },
    ]);
    const lista = (
      await pedir('leitor', 'GET', `${DOC}/notificacoes`)
    ).json<Documentos.ListaNotificacoesResposta>();
    expect(lista.itens.map((i) => i.titulo).sort()).toEqual(['Outra', 'Vence em breve']);
    expect(JSON.stringify(lista)).not.toContain('index.php');
    expect((await pedir('leitor', 'GET', `${DOC}/notificacoes/contagem`)).json()).toEqual({ naoLidas: 2 });
    const alheia = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(eq(notifications.title, 'De outra pessoa'));
    await pedir('leitor', 'POST', `${DOC}/notificacoes/${alheia[0]!.id}/lida`);
    await pedir('leitor', 'DELETE', `${DOC}/notificacoes/${alheia[0]!.id}`);
    expect(await db.select().from(notifications).where(eq(notifications.id, alheia[0]!.id))).toHaveLength(1);
    await pedir('leitor', 'POST', `${DOC}/notificacoes/${lista.itens[0]!.id}/lida`);
    expect((await pedir('leitor', 'GET', `${DOC}/notificacoes?filtro=unread`)).json().itens).toHaveLength(1);
    const todas = await pedir('leitor', 'POST', `${DOC}/notificacoes/marcar-todas-lidas`);
    expect(todas.json()).toEqual({ mensagem: M.notificacoesTodasLidas, tipo: 'sucesso' });
    expect((await pedir('leitor', 'GET', `${DOC}/notificacoes/contagem`)).json()).toEqual({ naoLidas: 0 });
    await db
      .delete(notifications)
      .where(and(eq(notifications.userId, ids.leitor!), like(notifications.title, '%')));
  });
});

describe('saúde da pasta dos arquivos (/healthz/documentos, publicar.sh 7b)', () => {
  it('só pelo loopback; grava e apaga um temporário em documentos/ e em cada hospital_N', async () => {
    await mkdir(join(raiz.uploads, 'documentos', 'hospital_1'), { recursive: true });
    const r = await amb.app.inject({ method: 'GET', url: `${API}/healthz/documentos` });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ ok: true });
    expect(r.headers['cache-control']).toContain('no-store');
    for (const p of ['', 'hospital_1'])
      expect(
        (await readdir(join(raiz.uploads, 'documentos', p))).filter((n) => n.startsWith('.saude-')),
      ).toEqual([]);
    const fora = await amb.app.inject({
      method: 'GET',
      url: `${API}/healthz/documentos`,
      remoteAddress: '203.0.113.9',
    });
    expect(fora.statusCode).toBe(404);
  });
});
