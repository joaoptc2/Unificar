/**
 * Fluxos dos Documentos (parte 1) NOS DOIS LADOS e interoperação —
 * docs/porte-documentos.md, §7.4 e §7.5. O PHP de verdade (php -S numa raiz
 * pública temporária que divide a pasta de uploads com a API) e o app novo
 * (inject), com as mesmas pessoas, sobre documentos gêmeos. Depois de cada
 * passo se compara:
 *
 *  - as linhas de doc_documents, doc_document_versions,
 *    doc_document_history e doc_document_acknowledgments (menos ids e
 *    datas; o nome salvo do arquivo só no formato do uniqid);
 *  - o arquivo gravado no disco (os bytes enviados);
 *  - as linhas novas de audit_log da pessoa (ação, módulo, entidade,
 *    detalhes no formato do audit_log() do módulo, IP), com o id do
 *    documento trocado por um marcador;
 *  - o texto do aviso (o flash do PHP × a "mensagem" da resposta).
 *
 * Interoperação: documento e arquivo criados de um lado e baixados do
 * outro (atual e versão), aprovação começada num lado e terminada no outro,
 * ciência dada num lado e repetida no outro, nome de arquivo com caminho.
 * Dados fictícios; a pasta de uploads é temporária.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { and, desc, eq, gt, inArray, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  docDocumentAcknowledgments,
  docDocumentCategories,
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
  camposDoPhp,
  criarSetor,
  limparDocumentos,
  raizDeTeste,
  vincular,
  type RaizDeTeste,
} from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { ClientePhp, ServidorPhp, type CamposFormulario } from '../apoio/servidorPhp';

const M = Documentos.MENSAGENS_DOCUMENTOS;
const P = 'dfdoc_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const PHP_DOC = 'index.php?m=documentos&url=';

const TODAS = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.delete', 'documents.approve',
  'documents.acknowledge', 'documents.export', 'sectors.view', 'sectors.create', 'sectors.edit', 'sectors.delete',
  'sectors.assign', 'categories.view', 'categories.create', 'categories.edit', 'categories.delete',
]; // prettier-ignore

const pdf = (marca: string) =>
  Buffer.from(
    `%PDF-1.4\n% ${marca}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`,
  );

let amb: AmbienteTeste;
let php: ServidorPhp;
let raiz: RaizDeTeste;
let setor1: number;
let setor2: number;
let layoutCapa: number;
type Quem = 'a' | 'b' | 'c';
const pessoas = {} as Record<Quem, { id: number; ts: Sessao; php: ClientePhp }>;

const db = () => amb.deps.banco.db;

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads } });
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', raiz.ambientePhp, {
    raizPublica: raiz.publica,
  });
  setor1 = await criarSetor(db(), `${P}Enfermagem`, { codigo: 'ENF' });
  setor2 = await criarSetor(db(), `${P}Farmácia`, { codigo: 'FAR' });
  const [c] = await db()
    .insert(intraLayouts)
    .values({ name: `${P}capa`, kind: 'cover', coverHtml: '<h1>{{titulo}}</h1>' });
  layoutCapa = c.insertId;
  const hash = await gerarHashSenha(SENHA);
  const chaves: Record<Quem, string[]> = {
    a: TODAS,
    b: ['documents.view', 'documents.create', 'documents.edit'],
    c: ['documents.view', 'documents.acknowledge'],
  };
  for (const k of ['a', 'b', 'c'] as const) {
    const login = `${P}${k}`;
    const id = await criarUsuario(db(), { username: login, hash, nome: `Pessoa ${k.toUpperCase()}` });
    await conceder(db(), 'user', id, 'documentos', chaves[k]);
    await vincular(db(), id, setor1);
    await limparTentativas(amb.deps);
    const ts = (await entrar(amb.app, login, SENHA)).sessao!;
    const cliente = new ClientePhp(php.url);
    await limparTentativas(amb.deps);
    await cliente.entrar(login, SENHA);
    pessoas[k] = { id, ts, php: cliente };
  }
}, 90_000);

afterAll(async () => {
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
  raiz?.apagar();
});

// ---------------------------------------------------------------------------
// Os dois lados
// ---------------------------------------------------------------------------

type Campos = Record<string, string | undefined>;
interface Arquivo {
  nome: string;
  bytes: Buffer;
  tipo?: string;
}
interface Resultado {
  id: number | null;
  /** Avisos (no PHP, o flash; no porte, a mensagem ou os erros). */
  avisos: string[];
}

/** O texto do flash do PHP: sem o ícone do alerta, uma linha por erro (o controller junta com '<br>'). */
const avisosDoPhp = (r: { avisos: { texto: string }[] }) =>
  r.avisos
    .flatMap((a) => a.texto.replace(/^<i class="bi [^"]*"><\/i>/, '').split('<br>'))
    .map((t) => t.trim());

async function gravarNoPhp(quem: Quem, campos: Campos, arquivo?: Arquivo, id?: number): Promise<Resultado> {
  const f: CamposFormulario = { ...camposDoPhp(campos) };
  if (id) f.id = String(id);
  if (arquivo)
    f.document_file = new File([arquivo.bytes], arquivo.nome, { type: arquivo.tipo ?? 'application/pdf' });
  const r = await pessoas[quem].php.postar(`${PHP_DOC}documents/${id ? 'update' : 'store'}`, f);
  const novo = /[?&]id=(\d+)/.exec(r.destino ?? '');
  return { id: novo ? Number(novo[1]) : null, avisos: avisosDoPhp(r) };
}

async function gravarNoTs(quem: Quem, campos: Campos, arquivo?: Arquivo, id?: number): Promise<Resultado> {
  const definidos = Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== undefined)) as Record<
    string,
    string
  >;
  const m = multipart(
    definidos,
    arquivo
      ? { arquivo: { nome: arquivo.nome, tipo: arquivo.tipo ?? 'application/pdf', bytes: arquivo.bytes } }
      : {},
  );
  const r = await amb.app.inject({
    method: id ? 'PUT' : 'POST',
    url: `${DOC}/documentos${id ? `/${id}` : ''}`,
    ...comSessao(pessoas[quem].ts, m.headers),
    payload: m.payload,
  });
  const corpo = r.json<{ id?: number; mensagem: string; erros?: string[] }>();
  return { id: corpo.id ?? null, avisos: corpo.erros ?? [corpo.mensagem] };
}

async function acaoNoPhp(quem: Quem, acao: string, id: number): Promise<string[]> {
  return avisosDoPhp(await pessoas[quem].php.postar(`${PHP_DOC}documents/${acao}`, { id: String(id) }));
}

async function acaoNoTs(quem: Quem, metodo: 'POST' | 'DELETE', caminho: string): Promise<string[]> {
  const r = await amb.app.inject({ method: metodo, url: `${DOC}${caminho}`, ...comSessao(pessoas[quem].ts) });
  return [r.json<{ mensagem: string }>().mensagem];
}

/** O nome salvo (uniqid('doc_', true) + extensão) só no formato. */
function nomeSalvo(v: string | null): string | null {
  if (v === null) return null;
  const m = /^doc_[0-9a-f]{13}\d\.\d{8}\.([a-z0-9]+)$/.exec(v);
  return m ? `doc_<uniqid>.${m[1]}` : `FORA DO FORMATO: ${v}`;
}

async function documento(id: number) {
  const [d] = await db().select().from(docDocuments).where(eq(docDocuments.id, id));
  if (!d) return null;
  const {
    id: _i,
    createdAt: _c,
    updatedAt: _u,
    approvedAt,
    lastReviewedAt,
    ackResetAt,
    deletedAt,
    filePath,
    ...resto
  } = d;
  return {
    ...resto,
    filePath: nomeSalvo(filePath),
    aprovadoEm: approvedAt !== null,
    revisadoEm: lastReviewedAt !== null,
    cicloRedefinidoEm: ackResetAt !== null,
    removido: deletedAt !== null,
  };
}

async function versoes(id: number) {
  const vs = await db()
    .select()
    .from(docDocumentVersions)
    .where(eq(docDocumentVersions.documentId, id))
    .orderBy(docDocumentVersions.version);
  return vs.map(({ id: _i, documentId: _d, createdAt: _c, filePath, ...r }) => ({
    ...r,
    filePath: nomeSalvo(filePath),
  }));
}

async function historico(id: number) {
  const hs = await db()
    .select()
    .from(docDocumentHistory)
    .where(eq(docDocumentHistory.documentId, id))
    .orderBy(docDocumentHistory.id);
  return hs.map(({ id: _i, documentId: _d, createdAt: _c, ...r }) => r);
}

async function ciencias(id: number) {
  const as = await db()
    .select()
    .from(docDocumentAcknowledgments)
    .where(eq(docDocumentAcknowledgments.documentId, id))
    .orderBy(docDocumentAcknowledgments.id);
  return as.map(({ id: _i, documentId: _d, acknowledgedAt: _a, ...r }) => r);
}

async function marco(): Promise<number> {
  const [a] = await db().select({ id: auditLog.id }).from(auditLog).orderBy(desc(auditLog.id)).limit(1);
  return a?.id ?? 0;
}

/**
 * As chaves de details que guardam um id (as do Audit::log dos Documentos):
 * só os valores delas viram marcador. Trocar qualquer número igual ao id
 * transformava "controlled=1" em "controlled=<doc>" quando o documento do
 * PHP tinha id 1 — num banco recém-criado, rodando este arquivo sozinho (fid-10).
 */
const CHAVES_DE_ID = ['id', 'doc', 'sector', 'sector_id'];

/** As linhas de auditoria depois do marco, com os ids trocados por marcadores. */
function trocarIds(details: string, ids: Record<string, number | null | undefined>): string {
  let d = details;
  for (const [marcador, id] of Object.entries(ids)) {
    if (!id) continue;
    for (const chave of CHAVES_DE_ID) {
      d = d.replace(new RegExp(`(^|, )${chave}=${id}(?=$|,)`, 'g'), `$1${chave}=<${marcador}>`);
    }
  }
  return d;
}

async function auditoria(desde: number, ids: Record<string, number | null | undefined>) {
  const linhas = await db()
    .select()
    .from(auditLog)
    .where(and(gt(auditLog.id, desde), eq(auditLog.module, 'documentos')))
    .orderBy(auditLog.id);
  return linhas.map(({ id: _i, createdAt: _c, details, ...r }) => ({
    ...r,
    details: trocarIds(details ?? '', ids),
  }));
}

async function arquivoNoDisco(id: number): Promise<Buffer | null> {
  const [d] = await db()
    .select({ p: docDocuments.filePath })
    .from(docDocuments)
    .where(eq(docDocuments.id, id));
  if (!d?.p) return null;
  return readFile(join(raiz.uploads, 'documentos', 'hospital_1', d.p));
}

/** Arquivos da pasta do hospital 1 (sem os temporários ".envio-*" e ".saude-*"). */
async function arquivosNaPasta(): Promise<string[]> {
  const nomes = await readdir(join(raiz.uploads, 'documentos', 'hospital_1')).catch(() => []);
  return nomes.filter((n) => !n.startsWith('.')).sort();
}

async function conferirGemeos(dPhp: number, dTs: number, contexto: string) {
  expect(await documento(dTs), `${contexto}: doc_documents`).toEqual(await documento(dPhp));
  expect(await versoes(dTs), `${contexto}: doc_document_versions`).toEqual(await versoes(dPhp));
  expect(await historico(dTs), `${contexto}: doc_document_history`).toEqual(await historico(dPhp));
  expect(await ciencias(dTs), `${contexto}: doc_document_acknowledgments`).toEqual(await ciencias(dPhp));
}

/** Executa o mesmo passo nos dois lados e compara avisos e auditoria. */
async function passo(
  nome: string,
  noPhp: () => Promise<string[]>,
  noTs: () => Promise<string[]>,
  ids: { php: Record<string, number | null | undefined>; ts: Record<string, number | null | undefined> },
  esperado?: string[],
) {
  const m1 = await marco();
  const aPhp = await noPhp();
  const audPhp = await auditoria(m1, ids.php);
  const m2 = await marco();
  const aTs = await noTs();
  const audTs = await auditoria(m2, ids.ts);
  expect(aTs, `${nome}: aviso`).toEqual(aPhp);
  if (esperado) expect(aPhp, `${nome}: aviso do PHP`).toEqual(esperado);
  expect(audTs, `${nome}: audit_log`).toEqual(audPhp);
  return audPhp;
}

// ---------------------------------------------------------------------------
// Documento controlado: do cadastro à remoção
// ---------------------------------------------------------------------------

describe('a troca de ids na auditoria (fid-10)', () => {
  it('só os valores das chaves de id viram marcador: "controlled=1" fica, mesmo com o documento de id 1', () => {
    expect(trocarIds('id=1, title=dfdoc_POP, controlled=1, source=upload', { doc: 1 })).toBe(
      'id=<doc>, title=dfdoc_POP, controlled=1, source=upload',
    );
    expect(trocarIds('sector=7, add=7, remove=0', { setor: 7 })).toBe('sector=<setor>, add=7, remove=0');
    expect(trocarIds('doc=12, version=12', { doc: 12 })).toBe('doc=<doc>, version=12');
  });
});

describe('documento controlado com arquivo — PHP × app novo', () => {
  let dPhp = 0;
  let dTs = 0;
  const ids = () => ({ php: { doc: dPhp }, ts: { doc: dTs } });
  const base: Campos = {
    controlado: '1',
    origem: 'upload',
    titulo: `${P}POP Higiene das mãos`,
    categoria: 'POPs',
    setorId: '', // preenchido no beforeAll
    responsavel: 'Responsável Fictício',
    validade: '2027-8-31',
    avisoDias: '45',
    // CRLF: o navegador manda as quebras de linha dos campos assim (e o FormData do teste também).
    observacoes: 'Revisar com a equipe.\r\nSegunda linha.',
    status: 'draft',
    codigo: 'POP-ENF-001',
    orgaoEmissor: 'Comissão Fictícia',
    baseLegal: 'RDC fictícia 0/0000',
    confidencialidade: 'restricted',
    revisaoMeses: '6',
  };

  it('cadastro: mesmas linhas, arquivo no disco, linha do tempo, aviso e auditoria', async () => {
    base.setorId = String(setor1);
    const arquivo = { nome: 'Procedimento — versão 1.pdf', bytes: pdf('v1') };
    const m1 = await marco();
    const rPhp = await gravarNoPhp('a', base, arquivo);
    const audPhp = await auditoria(m1, { doc: rPhp.id });
    const m2 = await marco();
    const rTs = await gravarNoTs('a', base, arquivo);
    const audTs = await auditoria(m2, { doc: rTs.id });
    dPhp = rPhp.id!;
    dTs = rTs.id!;
    expect(rPhp.avisos).toEqual([M.documentoCadastrado]);
    expect(rTs.avisos).toEqual(rPhp.avisos);
    expect(audTs).toEqual(audPhp);
    expect(audPhp).toEqual([
      expect.objectContaining({
        userId: pessoas.a.id,
        module: 'documentos',
        action: 'document_created',
        entity: null,
        entityId: null,
        details: `id=<doc>, title=${P}POP Higiene das mãos, controlled=1, source=upload`,
        ipAddress: '127.0.0.1',
      }),
    ]);
    await conferirGemeos(dPhp, dTs, 'cadastro');
    const d = await documento(dTs);
    expect(d).toMatchObject({
      status: 'draft',
      expirationDate: '2027-08-31',
      nextReviewDate: '2028-02-29',
      fileName: 'Procedimento — versão 1.pdf',
      fileType: 'pdf',
      mimeType: 'application/pdf',
      filePath: 'doc_<uniqid>.pdf',
    });
    expect(await arquivoNoDisco(dPhp)).toEqual(arquivo.bytes);
    expect(await arquivoNoDisco(dTs)).toEqual(arquivo.bytes);
  });

  it('erros de validação e arquivo proibido: mesmos erros na mesma ordem, nada gravado', async () => {
    const campos = { ...base, titulo: '', validade: 'abc' };
    const arquivo = { nome: 'planilha.exe', bytes: Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300, 0)]) };
    const antes = await db()
      .select({ id: docDocuments.id })
      .from(docDocuments)
      .where(like(docDocuments.title, `${P}%`));
    const a = await passo(
      'validação',
      async () => (await gravarNoPhp('a', campos, arquivo)).avisos,
      async () => (await gravarNoTs('a', campos, arquivo)).avisos,
      { php: {}, ts: {} },
    );
    expect(a).toEqual([]);
    const depois = await db()
      .select({ id: docDocuments.id })
      .from(docDocuments)
      .where(like(docDocuments.title, `${P}%`));
    expect(depois.length).toBe(antes.length);
    const r = await gravarNoTs('a', campos, arquivo);
    expect(r.avisos).toEqual([
      M.tituloObrigatorio,
      M.validadeInvalida,
      M.extensaoNaoPermitida('exe'),
      M.mimeNaoPermitido('application/x-dosexec'),
    ]);
  });

  it('título só com espaços e arquivo válido: o PHP deixa o arquivo órfão na pasta (PD26); o app novo não grava nada (fid-12)', async () => {
    const campos = { ...base, titulo: '   ' };
    const arquivo = { nome: 'Procedimento fictício.pdf', bytes: pdf('orfao') };
    // cadastro
    let antes = await arquivosNaPasta();
    const p = await gravarNoPhp('a', campos, arquivo);
    const depoisPhp = await arquivosNaPasta();
    const t = await gravarNoTs('a', campos, arquivo);
    const depoisTs = await arquivosNaPasta();
    expect(p.avisos).toEqual([M.tituloObrigatorio]);
    expect(t.avisos).toEqual(p.avisos);
    expect(p.id).toBeNull();
    expect(t.id).toBeNull();
    const orfaos = depoisPhp.filter((n) => !antes.includes(n));
    expect(orfaos, 'cadastro: o PHP grava o arquivo antes de olhar os erros').toHaveLength(1);
    expect(orfaos[0]).toMatch(/^doc_[0-9a-f]{14}\.[0-9]{8}\.pdf$/);
    const comLinha = await db()
      .select({ id: docDocuments.id })
      .from(docDocuments)
      .where(eq(docDocuments.filePath, orfaos[0]!));
    expect(comLinha, 'o arquivo do PHP fica sem linha no banco').toEqual([]);
    expect(depoisTs, 'cadastro: o app novo não grava arquivo').toEqual(depoisPhp);
    // edição
    antes = await arquivosNaPasta();
    const docPhp = await documento(dPhp);
    const docTs = await documento(dTs);
    const ep = await gravarNoPhp('a', campos, arquivo, dPhp);
    const meio = await arquivosNaPasta();
    const et = await gravarNoTs('a', campos, arquivo, dTs);
    expect(ep.avisos).toEqual([M.tituloObrigatorio]);
    expect(et.avisos).toEqual(ep.avisos);
    expect(
      meio.filter((n) => !antes.includes(n)),
      'edição: órfão do PHP',
    ).toHaveLength(1);
    expect(await arquivosNaPasta(), 'edição: o app novo não grava arquivo').toEqual(meio);
    expect(await documento(dPhp)).toEqual(docPhp);
    expect(await documento(dTs)).toEqual(docTs);
  });

  it('edição sem mudança: nenhuma versão, nenhuma linha do tempo, "Documento atualizado com sucesso!"', async () => {
    // A validade é comparada como texto (D58): "2027-8-31" contra o "2027-08-31" gravado seria
    // versão nova nos dois lados; aqui vai como o banco a guarda.
    const igual = { ...base, validade: '2027-08-31' };
    await passo(
      'edição sem mudança',
      async () => (await gravarNoPhp('a', igual, undefined, dPhp)).avisos,
      async () => (await gravarNoTs('a', igual, undefined, dTs)).avisos,
      ids(),
      [M.documentoAtualizado(false)],
    );
    await conferirGemeos(dPhp, dTs, 'edição sem mudança');
    expect(await versoes(dTs)).toEqual([]);
  });

  it('edição com título, validade e arquivo novos: versão guardada, ciclo redefinido, diff do histórico', async () => {
    const campos = {
      ...base,
      titulo: `${P}POP Higiene das mãos (rev.)`,
      validade: '2028-01-31',
      notasVersao: 'Troca do fluxograma',
    };
    const arquivo = { nome: 'Procedimento — versão 2.pdf', bytes: pdf('v2') };
    const a = await passo(
      'edição com mudança',
      async () => (await gravarNoPhp('a', campos, arquivo, dPhp)).avisos,
      async () => (await gravarNoTs('a', campos, arquivo, dTs)).avisos,
      ids(),
      [M.documentoAtualizado(true)],
    );
    expect(a.map((x) => x.details)).toEqual([`id=<doc>, title=${P}POP Higiene das mãos (rev.), new_version`]);
    await conferirGemeos(dPhp, dTs, 'edição com mudança');
    const vs = await versoes(dTs);
    expect(vs).toMatchObject([
      { version: 1, fileName: 'Procedimento — versão 1.pdf', notes: 'Troca do fluxograma' },
    ]);
    expect((await historico(dTs)).map((h) => h.event)).toEqual([
      'created',
      'version',
      'ack_reset',
      'updated',
    ]);
    expect(await arquivoNoDisco(dTs)).toEqual(arquivo.bytes);
  });

  it('fluxo: enviar (sem documents.approve), devolver, enviar, aprovar, marcar revisado', async () => {
    await passo('enviar', () => acaoNoPhp('b', 'submit', dPhp), () => acaoNoTs('b', 'POST', `/documentos/${dTs}/enviar-para-revisao`), ids(), [M.enviadoParaRevisao]);
    await passo('devolver', () => acaoNoPhp('a', 'reject', dPhp), () => acaoNoTs('a', 'POST', `/documentos/${dTs}/devolver`), ids(), [M.devolvidoRascunho]);
    await passo('enviar de novo', () => acaoNoPhp('b', 'submit', dPhp), () => acaoNoTs('b', 'POST', `/documentos/${dTs}/enviar-para-revisao`), ids());
    await passo('aprovar', () => acaoNoPhp('a', 'approve', dPhp), () => acaoNoTs('a', 'POST', `/documentos/${dTs}/aprovar`), ids(), [M.documentoAprovado]);
    await passo('marcar revisado', () => acaoNoPhp('a', 'mark-reviewed', dPhp), () => acaoNoTs('a', 'POST', `/documentos/${dTs}/marcar-revisado`), ids(), [M.revisaoRegistrada(6)]);
    await conferirGemeos(dPhp, dTs, 'fluxo');
    expect(await documento(dTs)).toMatchObject({ status: 'approved', approvedBy: pessoas.a.id, aprovadoEm: true });
  }); // prettier-ignore

  it('ciência duas vezes: uma confirmação, duas linhas na linha do tempo (PD9)', async () => {
    for (const vez of ['primeira', 'segunda']) {
      await passo(`ciência ${vez}`, () => acaoNoPhp('c', 'acknowledge', dPhp), () => acaoNoTs('c', 'POST', `/documentos/${dTs}/ciencia`), ids(), [M.cienciaRegistrada]); // prettier-ignore
    }
    await conferirGemeos(dPhp, dTs, 'ciência');
    expect(await ciencias(dTs)).toMatchObject([
      { userId: pessoas.c.id, ipAddress: '127.0.0.1', documentStatus: 'approved' },
    ]);
  });

  it('remover: aviso, linha do tempo "deleted" e auditoria', async () => {
    await passo('remover', () => acaoNoPhp('a', 'delete', dPhp), () => acaoNoTs('a', 'DELETE', `/documentos/${dTs}`), ids(), [M.documentoRemovido]); // prettier-ignore
    await conferirGemeos(dPhp, dTs, 'remover');
    expect(await documento(dTs)).toMatchObject({ removido: true });
  });
});

describe('documento não controlado escrito no editor, com capa — PHP × app novo', () => {
  it('cadastro e edição do conteúdo: mesmas linhas (HTML sanitizado igual), versão do editor', async () => {
    const campos: Campos = {
      controlado: '0',
      origem: 'editor',
      titulo: `${P}Aviso de manutenção`,
      categoria: 'Comunicados',
      conteudoHtml:
        '<h2>Aviso</h2><p onclick="x">Texto <strong>importante</strong> &amp; outro.</p><script>alert(1)</script><ul><li>um</li><li>dois</li></ul>',
      capaLayoutId: String(layoutCapa),
      capaHtml: '<h1>Capa do aviso</h1>',
      fonte: '',
      tamanho: '',
    };
    const m1 = await marco();
    const p = await gravarNoPhp('a', campos);
    const audPhp = await auditoria(m1, { doc: p.id });
    const m2 = await marco();
    const t = await gravarNoTs('a', campos);
    const audTs = await auditoria(m2, { doc: t.id });
    expect(t.avisos).toEqual(p.avisos);
    expect(p.avisos).toEqual([M.documentoCadastrado]);
    expect(audTs).toEqual(audPhp);
    await conferirGemeos(p.id!, t.id!, 'cadastro no editor');
    const edicao = { ...campos, conteudoHtml: '<h2>Aviso</h2><p>Texto novo.</p>', capaHtml: '<p><br></p>' };
    await passo(
      'edição do conteúdo',
      async () => (await gravarNoPhp('a', edicao, undefined, p.id!)).avisos,
      async () => (await gravarNoTs('a', edicao, undefined, t.id!)).avisos,
      { php: { doc: p.id }, ts: { doc: t.id } },
      [M.documentoAtualizado(true)],
    );
    await conferirGemeos(p.id!, t.id!, 'edição no editor');
    expect(await documento(t.id!)).toMatchObject({ source: 'editor', coverHtml: null, status: 'approved' });
  });
});

// ---------------------------------------------------------------------------
// Interoperação
// ---------------------------------------------------------------------------

describe('interoperação: um lado cria, o outro abre, baixa e continua', () => {
  it('arquivo criado no app novo baixado pelo PHP e o do PHP baixado pelo app novo (atual e versão)', async () => {
    const campos: Campos = {
      controlado: '1',
      titulo: `${P}Interop download`,
      categoria: 'POPs',
      validade: '2029-03-31',
      setorId: String(setor1),
      status: 'draft',
    };
    const v1 = { nome: 'Manual — v1.pdf', bytes: pdf('interop v1') };
    const v2 = { nome: 'Manual — v2.pdf', bytes: pdf('interop v2') };
    const noTs = (await gravarNoTs('a', campos, v1)).id!;
    const noPhp = (await gravarNoPhp('a', { ...campos, titulo: `${P}Interop download PHP` }, v1)).id!;
    await gravarNoTs('a', { ...campos, titulo: `${P}Interop download 2` }, v2, noTs);
    await gravarNoPhp('a', { ...campos, titulo: `${P}Interop download PHP 2` }, v2, noPhp);

    // Cada lado abre o documento do outro.
    const vista = await pessoas.c.php.get(`${PHP_DOC}documents/view&id=${noTs}`);
    expect(vista.status).toBe(200);
    expect(vista.corpo).toContain(`${P}Interop download 2`);
    expect(vista.corpo).toContain('Manual — v2.pdf');
    const det = await amb.app.inject({
      method: 'GET',
      url: `${DOC}/documentos/${noPhp}`,
      ...comSessao(pessoas.c.ts),
    });
    expect(det.statusCode).toBe(200);
    expect(det.body).toContain(`${P}Interop download PHP 2`);

    // O PHP baixa o do app novo.
    const r = await pessoas.c.php.baixar(`${PHP_DOC}documents/download&id=${noTs}`);
    expect(r.status).toBe(200);
    expect(r.bytes).toEqual(v2.bytes);
    expect(r.cabecalhos.get('content-type')).toContain('application/pdf');
    const [vTs] = await db()
      .select()
      .from(docDocumentVersions)
      .where(eq(docDocumentVersions.documentId, noTs));
    const rv = await pessoas.c.php.baixar(
      `${PHP_DOC}documents/download-version&id=${noTs}&version_id=${vTs!.id}`,
    );
    expect(rv.bytes).toEqual(v1.bytes);

    // O app novo baixa o do PHP.
    const t = await amb.app.inject({
      method: 'GET',
      url: `${DOC}/documentos/${noPhp}/arquivo`,
      ...comSessao(pessoas.c.ts),
    });
    expect(t.statusCode).toBe(200);
    expect(t.rawPayload).toEqual(v2.bytes);
    expect(t.headers['content-disposition']).toContain("filename*=UTF-8''Manual%20%E2%80%94%20v2.pdf");
    const [vPhp] = await db()
      .select()
      .from(docDocumentVersions)
      .where(eq(docDocumentVersions.documentId, noPhp));
    const tv = await amb.app.inject({
      method: 'GET',
      url: `${DOC}/documentos/${noPhp}/versoes/${vPhp!.id}/arquivo`,
      ...comSessao(pessoas.c.ts),
    });
    expect(tv.statusCode).toBe(200);
    expect(tv.rawPayload).toEqual(v1.bytes);

    // E a auditoria dos dois downloads de versão tem o mesmo formato.
    const linhas = await db()
      .select({ a: auditLog.action, d: auditLog.details })
      .from(auditLog)
      .where(and(eq(auditLog.userId, pessoas.c.id), eq(auditLog.action, 'document_version_downloaded')))
      .orderBy(auditLog.id);
    expect(linhas.map((l) => l.d)).toEqual([`doc=${noTs}, version=1`, `doc=${noPhp}, version=1`]);
  }, 60_000);

  it('aprovação começada num lado e terminada no outro; ciência no app novo repetida no PHP', async () => {
    const campos: Campos = {
      controlado: '1',
      titulo: `${P}Interop fluxo`,
      categoria: 'POPs',
      validade: '2029-05-31',
      setorId: String(setor1),
      status: 'draft',
    };
    const doTs = (await gravarNoTs('b', campos, { nome: 'fluxo.pdf', bytes: pdf('fluxo') })).id!;
    const doPhp = (
      await gravarNoPhp(
        'b',
        { ...campos, titulo: `${P}Interop fluxo PHP` },
        { nome: 'fluxo.pdf', bytes: pdf('fluxo') },
      )
    ).id!;

    // Criado no app novo: enviado no PHP, aprovado no app novo.
    expect(await acaoNoPhp('b', 'submit', doTs)).toEqual([M.enviadoParaRevisao]);
    expect(await acaoNoTs('a', 'POST', `/documentos/${doTs}/aprovar`)).toEqual([M.documentoAprovado]);
    // Criado no PHP: enviado no app novo, aprovado no PHP.
    expect(await acaoNoTs('b', 'POST', `/documentos/${doPhp}/enviar-para-revisao`)).toEqual([
      M.enviadoParaRevisao,
    ]);
    expect(await acaoNoPhp('a', 'approve', doPhp)).toEqual([M.documentoAprovado]);

    const eventos = async (id: number) =>
      (await historico(id)).map((h) => [h.event, h.fromStatus, h.toStatus, h.userId]);
    expect(await eventos(doTs)).toEqual(await eventos(doPhp));
    expect(await eventos(doTs)).toEqual([
      ['created', null, 'draft', pessoas.b.id],
      ['status', 'draft', 'pending_review', pessoas.b.id],
      ['ack_reset', null, null, pessoas.b.id],
      ['status', 'pending_review', 'approved', pessoas.a.id],
      ['ack_reset', null, null, pessoas.a.id],
      ['reviewed', null, null, pessoas.a.id],
    ]);
    const { title: _t1, ...a } = (await documento(doTs))!;
    const { title: _t2, ...b } = (await documento(doPhp))!;
    expect(a).toEqual(b);

    // Ciência no app novo e de novo no PHP: uma confirmação, duas linhas na linha do tempo.
    expect(await acaoNoTs('c', 'POST', `/documentos/${doTs}/ciencia`)).toEqual([M.cienciaRegistrada]);
    expect(await acaoNoPhp('c', 'acknowledge', doTs)).toEqual([M.cienciaRegistrada]);
    expect(await ciencias(doTs)).toHaveLength(1);
    expect((await historico(doTs)).filter((h) => h.event === 'acknowledged')).toHaveLength(2);
  }, 60_000);

  it('nome de arquivo com caminho: os dois lados guardam só o nome (o PHP corta até a última barra)', async () => {
    const campos: Campos = {
      controlado: '1',
      titulo: `${P}Interop caminho`,
      categoria: 'POPs',
      validade: '2029-06-30',
      setorId: String(setor1),
    };
    const nome = 'C:\\Usuarios\\fulano\\Relatório final.pdf';
    const t = (await gravarNoTs('a', campos, { nome, bytes: pdf('caminho') })).id!;
    const p = (await gravarNoPhp('a', campos, { nome, bytes: pdf('caminho') })).id!;
    const [dt] = await db().select().from(docDocuments).where(eq(docDocuments.id, t));
    const [dp] = await db().select().from(docDocuments).where(eq(docDocuments.id, p));
    expect(dt!.fileName).toBe(dp!.fileName);
    expect(dt!.fileName).toBe('Relatório final.pdf');
  });

  it('documento de outro setor: nem o PHP nem o app novo deixam baixar (mesmo id)', async () => {
    const campos: Campos = {
      controlado: '1',
      titulo: `${P}Interop outro setor`,
      categoria: 'POPs',
      validade: '2029-07-31',
      setorId: String(setor2),
    };
    const id = (await gravarNoTs('a', campos, { nome: 'farmacia.pdf', bytes: pdf('farmácia') })).id!;
    // 'a' é admin do módulo mas está só no setor 1; sem sectors.view_all, o setor 2 não é dela.
    const [d] = await db()
      .select({ s: docDocuments.sectorId })
      .from(docDocuments)
      .where(eq(docDocuments.id, id));
    expect(d!.s).toBeNull(); // fora do escopo, o setor é recusado na gravação (D47)
    await db().update(docDocuments).set({ sectorId: setor2 }).where(eq(docDocuments.id, id));
    const r = await pessoas.c.php.baixar(`${PHP_DOC}documents/download&id=${id}`);
    expect(r.status).toBe(302);
    // O aviso fica na sessão do PHP até a próxima página.
    expect(avisosDoPhp(await pessoas.c.php.get(r.destino!.replace(php.url, '')))).toEqual([
      'Arquivo não encontrado.',
    ]);
    const t = await amb.app.inject({
      method: 'GET',
      url: `${DOC}/documentos/${id}/arquivo`,
      ...comSessao(pessoas.c.ts),
    });
    expect(t.statusCode).toBe(303);
    expect(t.headers.location).toContain('aviso=');
  });
});

// ---------------------------------------------------------------------------
// Configuração, setor em foco e notificações
// ---------------------------------------------------------------------------

describe('configuração e setor em foco — PHP × app novo', () => {
  const json = { 'content-type': 'application/json' };
  const ts = (metodo: 'POST' | 'PUT' | 'DELETE', caminho: string, corpo?: unknown) =>
    amb.app.inject({
      method: metodo,
      url: `${DOC}${caminho}`,
      ...comSessao(pessoas.a.ts, corpo === undefined ? {} : json),
      ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
    });
  const postarPhp = async (url: string, campos: CamposFormulario) =>
    avisosDoPhp(await pessoas.a.php.postar(`${PHP_DOC}${url}`, campos));

  async function setor(id: number) {
    const [s] = await db().select().from(docSectors).where(eq(docSectors.id, id));
    const { id: _i, createdAt: _c, updatedAt: _u, deletedAt, name, ...r } = s!;
    return { ...r, nome: name.replace(/ (PHP|TS)$/, ''), removido: deletedAt !== null };
  }

  it('setores: criar, editar (desativar), usuários do setor e remover', async () => {
    const m1 = await marco();
    const aPhp = await postarPhp('admin/sector-store', {
      name: `${P}Setor  PHP`,
      code: ' UTI ',
      description: 'Setor\u0001 fictício',
    });
    const [sp] = await db()
      .select()
      .from(docSectors)
      .where(eq(docSectors.name, `${P}Setor  PHP`));
    const audPhp = await auditoria(m1, { setor: sp!.id });
    const m2 = await marco();
    const rTs = await ts('POST', '/configuracao/setores', {
      nome: `${P}Setor  TS`,
      codigo: ' UTI ',
      descricao: 'Setor\u0001 fictício',
    });
    const sTs = rTs.json<{ id: number; mensagem: string }>();
    const audTs = await auditoria(m2, { setor: sTs.id });
    expect([sTs.mensagem]).toEqual(aPhp);
    expect(audTs.map((a) => ({ ...a, details: a.details.replace(' TS', '') }))).toEqual(
      audPhp.map((a) => ({ ...a, details: a.details.replace(' PHP', '') })),
    );
    expect(await setor(sTs.id)).toEqual(await setor(sp!.id));

    const ids = { php: { setor: sp!.id }, ts: { setor: sTs.id } };
    await passo(
      'editar setor',
      () => postarPhp('admin/sector-update', { id: String(sp!.id), name: `${P}Setor PHP`, code: '', description: '', is_active: '0' }),
      async () => [(await ts('PUT', `/configuracao/setores/${sTs.id}`, { nome: `${P}Setor TS`, codigo: '', descricao: '', ativo: false })).json<{ mensagem: string }>().mensagem],
      ids,
      ['Setor atualizado.'],
    ); // prettier-ignore
    expect(await setor(sTs.id)).toEqual(await setor(sp!.id));

    await passo(
      'usuários do setor',
      () => postarPhp('admin/sector-users-save', { sector_id: String(sp!.id), user_ids: [String(pessoas.b.id), String(pessoas.c.id)] }),
      async () => [(await ts('PUT', `/configuracao/setores/${sTs.id}/usuarios`, { usuarioIds: [pessoas.b.id, pessoas.c.id] })).json<{ mensagem: string }>().mensagem],
      ids,
    ); // prettier-ignore
    const vinculos = async (s: number) =>
      (
        await db()
          .select({ u: docUserSectors.userId })
          .from(docUserSectors)
          .where(eq(docUserSectors.sectorId, s))
      )
        .map((v) => v.u)
        .sort();
    expect(await vinculos(sTs.id)).toEqual(await vinculos(sp!.id));

    await passo(
      'remover setor',
      () => postarPhp('admin/sector-delete', { id: String(sp!.id) }),
      async () => [
        (await ts('DELETE', `/configuracao/setores/${sTs.id}`)).json<{ mensagem: string }>().mensagem,
      ],
      ids,
      ['Setor removido.'],
    );
    expect(await setor(sTs.id)).toEqual(await setor(sp!.id));
  }, 60_000);

  it('categorias: criar, duplicada, editar e remover', async () => {
    const m1 = await marco();
    const aPhp = await postarPhp('admin/category-store', {
      name: `${P}Cat PHP`,
      description: '',
      icon: 'bi-tag',
      sort_order: '3',
    });
    const [cp] = await db()
      .select()
      .from(docDocumentCategories)
      .where(eq(docDocumentCategories.name, `${P}Cat PHP`));
    const audPhp = await auditoria(m1, { cat: cp!.id });
    const m2 = await marco();
    const rTs = (await ts('POST', '/configuracao/categorias', { nome: `${P}Cat TS`, descricao: '', icone: 'bi-tag', ordem: 3 })).json<{ id: number; mensagem: string }>(); // prettier-ignore
    const audTs = await auditoria(m2, { cat: rTs.id });
    expect([rTs.mensagem]).toEqual(aPhp);
    expect(audTs.map((a) => ({ ...a, details: a.details.replace('TS', 'X') }))).toEqual(
      audPhp.map((a) => ({ ...a, details: a.details.replace('PHP', 'X') })),
    );
    const categoria = async (id: number) => {
      const [c] = await db().select().from(docDocumentCategories).where(eq(docDocumentCategories.id, id));
      const { id: _i, createdAt: _c, name, ...r } = c!;
      return { ...r, nome: name.replace(/ (PHP|TS)$/, '') };
    };
    expect(await categoria(rTs.id)).toEqual(await categoria(cp!.id));

    await passo(
      'categoria duplicada',
      () => postarPhp('admin/category-store', { name: `${P}Cat PHP` }),
      async () => [(await ts('POST', '/configuracao/categorias', { nome: `${P}Cat TS` })).json<{ mensagem: string }>().mensagem],
      { php: {}, ts: {} },
      ['Erro ao criar categoria (nome duplicado?).'],
    ); // prettier-ignore
    await passo(
      'editar categoria',
      () => postarPhp('admin/category-update', { id: String(cp!.id), name: `${P}Cat PHP`, description: 'Descrição', icon: '', sort_order: '1', is_active: '0' }),
      async () => [(await ts('PUT', `/configuracao/categorias/${rTs.id}`, { nome: `${P}Cat TS`, descricao: 'Descrição', icone: '', ordem: 1, ativa: false })).json<{ mensagem: string }>().mensagem],
      { php: { cat: cp!.id }, ts: { cat: rTs.id } },
      ['Categoria atualizada.'],
    ); // prettier-ignore
    expect(await categoria(rTs.id)).toEqual(await categoria(cp!.id));
    await passo(
      'remover categoria',
      () => postarPhp('admin/category-delete', { id: String(cp!.id) }),
      async () => [
        (await ts('DELETE', `/configuracao/categorias/${rTs.id}`)).json<{ mensagem: string }>().mensagem,
      ],
      { php: { cat: cp!.id }, ts: { cat: rTs.id } },
      ['Categoria removida.'],
    );
    expect(
      await db()
        .select()
        .from(docDocumentCategories)
        .where(inArray(docDocumentCategories.id, [cp!.id, rTs.id])),
    ).toEqual([]);
  }, 60_000);

  it('setor em foco: setor do escopo, setor de fora e "todos" — aviso e auditoria', async () => {
    const trocar = async (id: number) => {
      const r = await amb.app.inject({
        method: 'PUT',
        url: `${DOC}/setor-em-foco`,
        ...comSessao(pessoas.b.ts, json),
        payload: JSON.stringify({ setorId: id }),
      });
      const c = r.json<{ setorId: number; aviso: string | null }>();
      return { setor: c.setorId, avisos: c.aviso ? [c.aviso] : [] };
    };
    for (const [nome, id, esperado] of [
      ['do escopo', setor1, setor1],
      ['de fora', setor2, 0],
      ['todos', 0, 0],
    ] as const) {
      let focoTs = -1;
      await passo(
        `setor em foco ${nome}`,
        // Volta para a lista (a página de destino padrão, o dashboard, é da parte 2 e pede dashboard.view).
        async () =>
          avisosDoPhp(
            await pessoas.b.php.postar(`${PHP_DOC}dashboard/switch-sector`, {
              sector_id: String(id),
              return: `/${PHP_DOC}documents`,
            }),
          ),
        async () => {
          const r = await trocar(id);
          focoTs = r.setor;
          return r.avisos;
        },
        { php: {}, ts: {} },
      );
      expect(focoTs).toBe(esperado);
    }
  });
});

describe('notificações — PHP × app novo', () => {
  it('marcar lida, marcar todas e apagar: mesmas linhas e avisos', async () => {
    const criar = async (titulo: string) => {
      const [r] = await db().insert(notifications).values({ userId: pessoas.c.id, module: 'documentos', type: 'expiring', title: titulo, message: 'Documento vencendo (fictício).' });
      return r.insertId;
    }; // prettier-ignore
    const [p1, p2, p3] = [await criar('n1'), await criar('n2'), await criar('n3')];
    const [t1, t2, t3] = [await criar('n1'), await criar('n2'), await criar('n3')];
    const estado = async (ids: number[]) =>
      (
        await db()
          .select()
          .from(notifications)
          .where(inArray(notifications.id, ids))
          .orderBy(notifications.id)
      ).map(({ id: _i, createdAt: _c, readAt, ...r }) => ({ ...r, lida: readAt !== null }));
    const tsPost = async (caminho: string, metodo: 'POST' | 'DELETE' = 'POST') => {
      const r = await amb.app.inject({ method: metodo, url: `${DOC}${caminho}`, ...comSessao(pessoas.c.ts) });
      const m = r.json<{ mensagem?: string | null }>().mensagem;
      return m ? [m] : [];
    };
    const phpPost = async (url: string, campos: CamposFormulario = {}) =>
      avisosDoPhp(await pessoas.c.php.postar(`${PHP_DOC}${url}`, campos));

    await passo('lida', () => phpPost('notifications/read', { id: String(p1) }), () => tsPost(`/notificacoes/${t1}/lida`), { php: {}, ts: {} }); // prettier-ignore
    expect(await estado([t1, t2, t3])).toEqual(await estado([p1, p2, p3]));
    await passo('apagar', () => phpPost('notifications/delete', { id: String(p2) }), () => tsPost(`/notificacoes/${t2}`, 'DELETE'), { php: {}, ts: {} }); // prettier-ignore
    expect(await estado([t1, t2, t3])).toEqual(await estado([p1, p2, p3]));
    // "Marcar todas" vale para todas as da pessoa: os dois lados chegam ao mesmo estado.
    const a = await phpPost('notifications/readall');
    // O PHP já marcou as do app novo também (mesma pessoa): a t3 volta a não lida para o app novo marcar.
    await db().update(notifications).set({ readAt: null }).where(eq(notifications.id, t3));
    const b = await tsPost('/notificacoes/marcar-todas-lidas');
    expect(b).toEqual(a);
    expect(a).toEqual([M.notificacoesTodasLidas]);
    expect(await estado([t1, t3])).toEqual(await estado([p1, p3]));
  });
});

// ---------------------------------------------------------------------------
// O que o §7.2 prometia e faltava (fid-06), e os casos da 1ª verificação
// (fid-01, fid-03, fid-04)
// ---------------------------------------------------------------------------

describe('CSV, troca de origem, não controlado, foco, ordem e usuários — PHP × app novo', () => {
  const json = { 'content-type': 'application/json' };
  const ts = (quem: Quem, metodo: 'GET' | 'POST' | 'PUT', caminho: string, corpo?: unknown) =>
    amb.app.inject({
      method: metodo,
      url: `${DOC}${caminho}`,
      ...comSessao(pessoas[quem].ts, corpo === undefined ? {} : json),
      ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
    });

  it('CSV dos controlados e dos não controlados, com filtros e busca: os mesmos bytes e a mesma auditoria', async () => {
    // Um controlado de cada lado (gêmeos) e um não controlado, para o CSV não sair vazio.
    const controlado: Campos = {
      controlado: '1',
      titulo: `${P}CSV controlado`,
      categoria: 'POPs',
      setorId: String(setor1),
      validade: '2026-12-20',
      codigo: 'POP-CSV-001',
      responsavel: 'Responsável Fictício',
      status: 'approved',
    };
    await gravarNoPhp('a', controlado, { nome: 'csv.pdf', bytes: pdf('csv') });
    await gravarNoTs('a', controlado, { nome: 'csv.pdf', bytes: pdf('csv') });
    await gravarNoTs(
      'a',
      { controlado: '0', titulo: `${P}CSV livre`, categoria: 'Outros', origem: 'upload' },
      {
        nome: 'livre.pdf',
        bytes: pdf('livre'),
      },
    );
    // fid-09: validade com dia ou mês zero (o PHP de HEAD ainda grava por POST, PD25) e o
    // 0000-00-00 do legado — o format_date do PHP normaliza (31/07/2027, 30/11/-0001).
    for (const [titulo, validade] of [
      [`${P}CSV dia zero`, '2027-08-00'],
      [`${P}CSV mês zero`, '2027-00-10'],
      [`${P}CSV legado`, '0000-00-00'],
    ]) {
      await db().execute(sql`
        INSERT INTO doc_documents (hospital_id, title, category, sector_id, is_controlled, status, expiration_date, source, created_by)
        VALUES (1, ${titulo}, 'POPs', ${setor1}, 1, 'approved', ${validade}, 'upload', ${pessoas.a.id})`);
    }
    const busca = encodeURIComponent(P);
    const casos: [string, string, string][] = [
      ['controlados', `documents/export&search=${busca}`, `/controlados/csv?busca=${busca}`],
      ['controlados a vencer', `documents/export&filter=expiring&search=${busca}`, `/controlados/csv?filtro=expiring&busca=${busca}`],
      ['controlados vencidos', `documents/export&filter=expired&search=${busca}`, `/controlados/csv?filtro=expired&busca=${busca}`],
      ['controlados por categoria', `documents/export&category=POPs&search=${busca}`, `/controlados/csv?categoria=POPs&busca=${busca}`],
      ['não controlados', `documents/export&type=uncontrolled&search=${busca}`, `/nao-controlados/csv?busca=${busca}`],
    ]; // prettier-ignore
    for (const [nome, urlPhp, urlTs] of casos) {
      const m1 = await marco();
      const p = await pessoas.a.php.baixar(`${PHP_DOC}${urlPhp}`);
      const audPhp = await auditoria(m1, {});
      const m2 = await marco();
      const t = await ts('a', 'GET', urlTs);
      const audTs = await auditoria(m2, {});
      expect(p.status, nome).toBe(200);
      expect(t.statusCode, nome).toBe(200);
      // Byte a byte, menos o nome do arquivo (leva a hora).
      expect(t.rawPayload.equals(p.bytes), `${nome}: corpo`).toBe(true);
      const nomePhp = /filename="([^"]+)"/.exec(p.cabecalhos.get('content-disposition') ?? '')?.[1] ?? '';
      const nomeTs = /filename="([^"]+)"/.exec(String(t.headers['content-disposition']))?.[1] ?? '';
      expect(nomeTs.replace(/_\d{8}_\d{6}\.csv$/, ''), nome).toBe(nomePhp.replace(/_\d{8}_\d{6}\.csv$/, ''));
      expect(audTs, `${nome}: audit_log`).toEqual(audPhp);
    }
    // O CSV dos controlados traz os dois gêmeos.
    const t = await ts('a', 'GET', `/controlados/csv?busca=${busca}`);
    expect(t.body.split('\n').filter((l) => l.includes(`${P}CSV controlado`))).toHaveLength(2);
    // e as validades zeradas como o PHP as escreve
    const linha = (titulo: string) => t.body.split('\n').find((l) => l.includes(titulo)) ?? '';
    expect(linha(`${P}CSV dia zero`)).toContain(';31/07/2027;');
    expect(linha(`${P}CSV mês zero`)).toContain(';10/12/2026;');
    expect(linha(`${P}CSV legado`)).toContain(';30/11/-0001;');
  }, 60_000);

  it('troca de origem: arquivo → editor → arquivo, com as mesmas linhas, versões e avisos', async () => {
    const campos: Campos = {
      controlado: '0',
      origem: 'upload',
      titulo: `${P}Troca de origem`,
      categoria: 'Outros',
      setorId: String(setor1),
    };
    const p = await gravarNoPhp('a', campos, { nome: 'origem.pdf', bytes: pdf('origem-1') });
    const t = await gravarNoTs('a', campos, { nome: 'origem.pdf', bytes: pdf('origem-1') });
    await conferirGemeos(p.id!, t.id!, 'cadastro com arquivo');
    const ids = { php: { doc: p.id }, ts: { doc: t.id } };
    const editor: Campos = { ...campos, origem: 'editor', conteudoHtml: '<p>Agora escrito no sistema.</p>' };
    await passo(
      'arquivo → editor',
      async () => (await gravarNoPhp('a', editor, undefined, p.id!)).avisos,
      async () => (await gravarNoTs('a', editor, undefined, t.id!)).avisos,
      ids,
      [M.documentoAtualizado(true)],
    );
    await conferirGemeos(p.id!, t.id!, 'arquivo → editor');
    expect(await documento(t.id!)).toMatchObject({ source: 'editor', fileName: null, filePath: null });
    // De volta ao arquivo sem enviar arquivo: "Envie um arquivo." nos dois lados.
    await passo(
      'editor → arquivo sem arquivo',
      async () => (await gravarNoPhp('a', campos, undefined, p.id!)).avisos,
      async () => (await gravarNoTs('a', campos, undefined, t.id!)).avisos,
      ids,
    );
    await passo(
      'editor → arquivo',
      async () => (await gravarNoPhp('a', campos, { nome: 'origem-2.pdf', bytes: pdf('origem-2') }, p.id!)).avisos,
      async () => (await gravarNoTs('a', campos, { nome: 'origem-2.pdf', bytes: pdf('origem-2') }, t.id!)).avisos,
      ids,
      [M.documentoAtualizado(true)],
    ); // prettier-ignore
    await conferirGemeos(p.id!, t.id!, 'editor → arquivo');
    expect((await versoes(t.id!)).map((v) => v.version)).toEqual([1, 2]);
    expect(await arquivoNoDisco(t.id!)).toEqual(pdf('origem-2'));
  }, 60_000);

  it('não controlado com arquivo: arquivo novo cria versão; salvar sem mexer, não', async () => {
    const campos: Campos = {
      controlado: '0',
      origem: 'upload',
      titulo: `${P}Livre com arquivo`,
      categoria: 'Outros',
      observacoes: 'Observação fictícia.',
    };
    const p = await gravarNoPhp('a', campos, { nome: 'livre-1.pdf', bytes: pdf('livre-1') });
    const t = await gravarNoTs('a', campos, { nome: 'livre-1.pdf', bytes: pdf('livre-1') });
    const ids = { php: { doc: p.id }, ts: { doc: t.id } };
    await passo(
      'sem mexer',
      async () => (await gravarNoPhp('a', campos, undefined, p.id!)).avisos,
      async () => (await gravarNoTs('a', campos, undefined, t.id!)).avisos,
      ids,
      [M.documentoAtualizado(false)],
    );
    await passo(
      'arquivo novo',
      async () => (await gravarNoPhp('a', { ...campos, notasVersao: 'Nova via' }, { nome: 'livre-2.pdf', bytes: pdf('livre-2') }, p.id!)).avisos,
      async () => (await gravarNoTs('a', { ...campos, notasVersao: 'Nova via' }, { nome: 'livre-2.pdf', bytes: pdf('livre-2') }, t.id!)).avisos,
      ids,
      [M.documentoAtualizado(true)],
    ); // prettier-ignore
    await conferirGemeos(p.id!, t.id!, 'não controlado editado');
    expect(await documento(t.id!)).toMatchObject({
      status: 'approved',
      fileName: 'livre-2.pdf',
      currentVersion: 2,
    });
  }, 60_000);

  it('editar institucional com setor em foco: o PHP pré-escolhe o foco (PD23); o app mantém "— Sem setor —" (X20)', async () => {
    const [d] = await db()
      .insert(docDocuments)
      .values({ hospitalId: 1, title: `${P}Institucional`, category: 'POPs', sectorId: null, isControlled: true, status: 'approved', expirationDate: '2030-01-31', source: 'upload' }); // prettier-ignore
    const id = d.insertId;
    await pessoas.a.php.postar(`${PHP_DOC}dashboard/switch-sector`, {
      sector_id: String(setor1),
      return: `/${PHP_DOC}documents`,
    });
    await ts('a', 'PUT', '/setor-em-foco', { setorId: setor1 });
    try {
      const pagina = await pessoas.a.php.get(`${PHP_DOC}documents/edit&id=${id}`);
      const select = /<select name="sector_id"[\s\S]*?<\/select>/.exec(pagina.corpo)?.[0] ?? '';
      const escolhido = /<option value="(\d*)"\s*selected/.exec(select)?.[1] ?? '';
      expect(escolhido, 'PHP: pré-escolhe o setor em foco (PD23)').toBe(String(setor1));
      const f = (await ts('a', 'GET', `/documentos/${id}/formulario`)).json<{
        setorPadraoId: number | null;
      }>();
      expect(f.setorPadraoId, 'app novo: o institucional continua sem setor (X20)').toBeNull();
    } finally {
      await pessoas.a.php.postar(`${PHP_DOC}dashboard/switch-sector`, {
        sector_id: '0',
        return: `/${PHP_DOC}documents`,
      });
      await ts('a', 'PUT', '/setor-em-foco', { setorId: 0 });
    }
  }, 60_000);

  it('ordem da categoria digitada: "05", "1e1" e "007" viram 0 e "7" fica 7 nos dois lados (fid-03)', async () => {
    const valores = ['05', '1e1', '007', '7', ' 8 ', '+9', 'abc'];
    for (const [i, v] of valores.entries()) {
      await pessoas.a.php.postar(`${PHP_DOC}admin/category-store`, {
        name: `${P}Ordem ${i} PHP`,
        sort_order: v,
      });
      await ts('a', 'POST', '/configuracao/categorias', { nome: `${P}Ordem ${i} TS`, ordem: v });
    }
    const ordem = async (lado: string) =>
      (
        await db()
          .select({ n: docDocumentCategories.name, o: docDocumentCategories.sortOrder })
          .from(docDocumentCategories)
          .where(like(docDocumentCategories.name, `${P}Ordem % ${lado}`))
          .orderBy(docDocumentCategories.name)
      ).map((c) => c.o);
    expect(await ordem('TS')).toEqual(await ordem('PHP'));
    expect(await ordem('PHP')).toEqual([0, 0, 0, 7, 8, 9, 0]);
  }, 60_000);

  it('usuários do setor com um id inexistente: os dois lados gravam os válidos e o contam como incluído (PD24, fid-04)', async () => {
    const sp = await criarSetor(db(), `${P}Usuários PHP`);
    const st = await criarSetor(db(), `${P}Usuários TS`);
    const audits = await passo(
      'usuários com id inexistente',
      async () => avisosDoPhp(await pessoas.a.php.postar(`${PHP_DOC}admin/sector-users-save`, { sector_id: String(sp), user_ids: [String(pessoas.b.id), '999999', String(pessoas.c.id)] })),
      async () => [(await ts('a', 'PUT', `/configuracao/setores/${st}/usuarios`, { usuarioIds: [pessoas.b.id, 999999, pessoas.c.id] })).json<{ mensagem: string }>().mensagem],
      { php: { setor: sp }, ts: { setor: st } },
      ['Usuários do setor atualizados (3 incluído(s), 0 removido(s)).'],
    ); // prettier-ignore
    expect(audits.map((a) => a.details)).toEqual(['sector=<setor>, add=3, remove=0']);
    const vinculos = async (s: number) =>
      (await db().select({ u: docUserSectors.userId }).from(docUserSectors).where(eq(docUserSectors.sectorId, s)))
        .map((v) => v.u)
        .sort(); // prettier-ignore
    expect(await vinculos(st)).toEqual(await vinculos(sp));
    expect(await vinculos(st)).toEqual([pessoas.b.id, pessoas.c.id].sort());
  }, 60_000);
});

// ---------------------------------------------------------------------------
// fid-11: "houve versão nova?" contra o documents_update do PHP VIVO
// ---------------------------------------------------------------------------

describe('gatilhos de versão (D59), campos que não geram versão e erros (D50, D51, D57, D66) — PHP × app novo', () => {
  let dPhp = 0;
  let dTs = 0;
  let pagA = 0;
  let pagB = 0;
  let capa2 = 0;
  let atual: Campos = {};
  const ids = () => ({ php: { doc: dPhp }, ts: { doc: dTs } });

  beforeAll(async () => {
    const [a] = await db()
      .insert(intraLayouts)
      .values({ name: `${P}pagina A`, kind: 'page' });
    const [b] = await db()
      .insert(intraLayouts)
      .values({ name: `${P}pagina B`, kind: 'page' });
    const [c] = await db()
      .insert(intraLayouts)
      .values({ name: `${P}capa 2`, kind: 'cover', coverHtml: '<h2>{{titulo}}</h2>' });
    pagA = a.insertId;
    pagB = b.insertId;
    capa2 = c.insertId;
    atual = {
      controlado: '1',
      origem: 'editor',
      titulo: `${P}Gatilhos D59`,
      categoria: 'POPs',
      setorId: String(setor1),
      responsavel: 'Responsável Fictício',
      validade: '2028-03-31',
      avisoDias: '30',
      observacoes: 'Observação inicial.',
      status: 'draft',
      codigo: 'POP-GAT-001',
      orgaoEmissor: 'Comissão Fictícia',
      baseLegal: 'Norma fictícia 1',
      confidencialidade: 'internal',
      revisaoMeses: '12',
      layoutId: String(pagA),
      capaLayoutId: String(layoutCapa),
      capaHtml: '<h1>Capa inicial</h1>',
      conteudoHtml: '<p>Texto inicial.</p>',
      fonte: 'Arial',
      tamanho: '11pt',
    };
    const p = await gravarNoPhp('a', atual);
    const t = await gravarNoTs('a', atual);
    expect(t.avisos).toEqual(p.avisos);
    dPhp = p.id!;
    dTs = t.id!;
    await conferirGemeos(dPhp, dTs, 'cadastro dos gêmeos');
  });

  // Um campo por vez, a partir do estado anterior, nos dois lados.
  async function mudar(campo: string, valor: string, novaVersao: boolean) {
    atual = { ...atual, [campo]: valor };
    const aud = await passo(
      `${campo} → ${valor}`,
      async () => (await gravarNoPhp('a', atual, undefined, dPhp)).avisos,
      async () => (await gravarNoTs('a', atual, undefined, dTs)).avisos,
      ids(),
      [M.documentoAtualizado(novaVersao)],
    );
    expect(
      aud.map((x) => x.details.endsWith(', new_version')),
      `${campo}: new_version na auditoria`,
    ).toEqual([novaVersao]);
    await conferirGemeos(dPhp, dTs, `${campo} → ${valor}`);
  }

  it('cada gatilho de D59 sozinho gera versão nos dois lados: layout, layout da capa, fonte, tamanho, capa, conteúdo, título, validade', async () => {
    await mudar('layoutId', String(pagB), true);
    await mudar('capaLayoutId', String(capa2), true);
    await mudar('fonte', 'Georgia', true);
    await mudar('tamanho', '12pt', true);
    await mudar('capaHtml', '<h1>Capa nova</h1>', true);
    await mudar('conteudoHtml', '<p>Texto novo.</p>', true);
    await mudar('titulo', `${P}Gatilhos D59 (rev.)`, true);
    await mudar('validade', '2028-06-30', true);
    expect((await versoes(dTs)).map((v) => v.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('cada campo que não gera versão, sozinho, não gera versão nos dois lados', async () => {
    const antes = (await versoes(dTs)).length;
    await mudar('categoria', 'Protocolos', false);
    await mudar('responsavel', 'Outra Pessoa Fictícia', false);
    await mudar('setorId', '', false);
    await mudar('codigo', 'POP-GAT-002', false);
    await mudar('observacoes', 'Observação trocada.', false);
    await mudar('orgaoEmissor', 'Outra Comissão Fictícia', false);
    await mudar('baseLegal', 'Norma fictícia 2', false);
    await mudar('confidencialidade', 'restricted', false);
    await mudar('avisoDias', '60', false);
    await mudar('revisaoMeses', '24', false);
    // a nota da versão sozinha também não é mudança
    await mudar('notasVersao', 'Só a nota', false);
    expect((await versoes(dTs)).length).toBe(antes);
  });

  it('erros de D50 e D51 no cadastro, um de cada vez: mesmas mensagens nos dois lados, nada gravado', async () => {
    const base: Campos = { ...atual, titulo: `${P}Erros`, notasVersao: undefined };
    const casos: [string, Campos, Arquivo | undefined][] = [
      ['título vazio', { ...base, titulo: '' }, undefined],
      ['título "0"', { ...base, titulo: '0' }, undefined],
      ['categoria vazia', { ...base, categoria: '' }, undefined],
      ['controlado sem validade', { ...base, validade: '' }, undefined],
      ['validade inválida', { ...base, validade: '2027-13-45' }, undefined],
      ['editor sem texto', { ...base, conteudoHtml: '<p><br></p>' }, undefined],
      [
        'não controlado sem arquivo',
        { ...base, controlado: '0', origem: 'upload', conteudoHtml: '' },
        undefined,
      ],
    ];
    const antes = await db()
      .select({ id: docDocuments.id })
      .from(docDocuments)
      .where(like(docDocuments.title, `${P}%`));
    for (const [nome, campos, arquivo] of casos) {
      const p = await gravarNoPhp('a', campos, arquivo);
      const t = await gravarNoTs('a', campos, arquivo);
      expect(t.avisos, nome).toEqual(p.avisos);
      expect(p.id, `${nome}: o PHP não gravou`).toBeNull();
    }
    const depois = await db()
      .select({ id: docDocuments.id })
      .from(docDocuments)
      .where(like(docDocuments.title, `${P}%`));
    expect(depois.length).toBe(antes.length);
  });

  it('erros de D66 com arquivo: vazio e HTML com nome .txt — mesmas mensagens', async () => {
    const base: Campos = {
      ...atual,
      origem: 'upload',
      titulo: `${P}Erros de arquivo`,
      notasVersao: undefined,
    };
    for (const [nome, arquivo] of [
      ['arquivo vazio', { nome: 'vazio.pdf', bytes: Buffer.alloc(0) }],
      [
        'HTML com nome .txt',
        {
          nome: 'nota.txt',
          bytes: Buffer.from('<!doctype html><html><body>x</body></html>'),
          tipo: 'text/plain',
        },
      ],
    ] as const) {
      const p = await gravarNoPhp('a', base, arquivo);
      const t = await gravarNoTs('a', base, arquivo);
      expect(t.avisos, nome).toEqual(p.avisos);
      expect(p.id, `${nome}: o PHP não gravou`).toBeNull();
    }
  });

  it('D57 na edição: trocar do editor para arquivo sem enviar o arquivo dá "Envie o arquivo do documento." nos dois lados', async () => {
    const campos = { ...atual, origem: 'upload' };
    const a = await passo(
      'editor → arquivo sem arquivo',
      async () => (await gravarNoPhp('a', campos, undefined, dPhp)).avisos,
      async () => (await gravarNoTs('a', campos, undefined, dTs)).avisos,
      ids(),
      [M.envieArquivo],
    );
    expect(a).toEqual([]);
    await conferirGemeos(dPhp, dTs, 'D57');
  });
});

describe('layout e capa desativados depois do cadastro — o mesmo gesto nos dois lados (PD27)', () => {
  /** O que o navegador envia de um <select>: a opção marcada ou, sem nenhuma, a primeira. */
  function escolhaDoNavegador(html: string, nome: string): string {
    const select = new RegExp(`<select name="${nome}"[\\s\\S]*?</select>`).exec(html)?.[0] ?? '';
    const marcada = /<option value="(\d*)"\s*selected/.exec(select)?.[1];
    return marcada ?? /<option value="(\d*)"/.exec(select)?.[1] ?? '';
  }

  it('reabrir e salvar sem mexer: o select cai no primeiro layout ativo e em "Sem capa"; os dois lados gravam versão nova e apagam a capa própria', async () => {
    const [usado] = await db()
      .insert(intraLayouts)
      .values({ name: `${P}pd27 página usada`, kind: 'page' });
    const [capa] = await db()
      .insert(intraLayouts)
      .values({ name: `${P}pd27 capa usada`, kind: 'cover', coverHtml: '<h1>{{titulo}}</h1>' });
    const campos: Campos = {
      controlado: '1',
      origem: 'editor',
      titulo: `${P}Layout desativado`,
      categoria: 'POPs',
      setorId: String(setor1),
      validade: '2029-05-31',
      avisoDias: '30',
      status: 'draft',
      confidencialidade: 'internal',
      revisaoMeses: '12',
      layoutId: String(usado.insertId),
      capaLayoutId: String(capa.insertId),
      capaHtml: '<h1>Capa própria do documento</h1>',
      conteudoHtml: '<p>Procedimento fictício.</p>',
      fonte: 'Arial',
      tamanho: '11pt',
    };
    const p = await gravarNoPhp('a', campos);
    const t = await gravarNoTs('a', campos);
    expect(t.avisos).toEqual(p.avisos);
    const dPhp = p.id!;
    const dTs = t.id!;
    await conferirGemeos(dPhp, dTs, 'cadastro');

    // A Administração desativa o layout de página em uso (excluir → "desativado
    // em vez de excluído", core/controllers/admin_layouts.php:470) e a capa
    // (desmarcar "Ativo" no formulário do layout).
    await db()
      .update(intraLayouts)
      .set({ active: false, isDefault: false })
      .where(inArray(intraLayouts.id, [usado.insertId, capa.insertId]));

    // Reabrir: o que o navegador mandaria de cada lado sem a pessoa mexer.
    const pagina = await pessoas.a.php.get(`${PHP_DOC}documents/edit&id=${dPhp}`);
    const doPhp = {
      layout: escolhaDoNavegador(pagina.corpo, 'layout_id'),
      capa: escolhaDoNavegador(pagina.corpo, 'cover_layout_id'),
    };
    const f = (
      await amb.app.inject({
        method: 'GET',
        url: `${DOC}/documentos/${dTs}/formulario`,
        ...comSessao(pessoas.a.ts),
      })
    ).json<{
      layoutAtualId: number | null;
      capaAtualId: number | null;
      layoutsPagina: { id: number }[];
      layoutsCapa: { id: number }[];
    }>();
    // A mesma regra de Formulario.tsx: o layout do documento só fica escolhido se está na lista.
    const doApp = {
      layout: String(
        f.layoutsPagina.some((l) => l.id === f.layoutAtualId)
          ? f.layoutAtualId
          : (f.layoutsPagina[0]?.id ?? ''),
      ),
      capa: f.capaAtualId && f.layoutsCapa.some((l) => l.id === f.capaAtualId) ? String(f.capaAtualId) : '',
    };
    expect(f.layoutAtualId, 'o app sabe o layout gravado').toBe(usado.insertId);
    expect(doApp, 'mesmo gesto, mesma escolha').toEqual(doPhp);
    expect(doPhp.layout, 'o layout desativado não está na lista').not.toBe(String(usado.insertId));
    expect(doPhp.capa, 'a capa desativada vira "Sem capa"').toBe('');

    // Salvar sem mexer em mais nada: versão nova nos dois lados (PD27, paridade).
    const reaberto = { ...campos, layoutId: doPhp.layout, capaLayoutId: doPhp.capa };
    await passo(
      'reabrir e salvar sem mexer',
      async () => (await gravarNoPhp('a', reaberto, undefined, dPhp)).avisos,
      async () => (await gravarNoTs('a', reaberto, undefined, dTs)).avisos,
      { php: { doc: dPhp }, ts: { doc: dTs } },
      [M.documentoAtualizado(true)],
    );
    await conferirGemeos(dPhp, dTs, 'reaberto');
    const d = await documento(dTs);
    expect(d).toMatchObject({ currentVersion: 2, coverLayoutId: null, coverHtml: null });
    expect(d!.layoutId).toBe(Number(doPhp.layout));
    // A capa própria só sobrevive na versão 1 do histórico.
    expect((await versoes(dTs)).map((v) => [v.version, v.coverHtml])).toEqual([
      [1, '<h1>Capa própria do documento</h1>'],
    ]);
  }, 60_000);
});
