/**
 * Download do RH pela rota de verdade do módulo (docs/porte-rh.md, RHA16 e
 * RHA19–RHA22; conferência final da etapa 6a). O núcleo do download por tipo
 * já tem teste próprio, com um módulo de mentira (nucleo-arquivos.test.ts);
 * aqui é o `GET /rh/arquivos/:tipo/:id` com os tipos do RH (`document`,
 * `certificate`), as tabelas de verdade (rh_employee_documents,
 * rh_medical_certificates) e os tokens que o PHP gravou:
 *
 *  - `storage/uploads/<sub>/<nome>` na raiz privada nova e, para o arquivo
 *    antigo que ficou lá, na raiz pública legada (`uploads/rh/<sub>`);
 *  - `uploads/<sub>/<nome>` (o formato antigo) só na raiz pública legada;
 *  - a permissão de cada tipo (o atestado só com `certificates.view`, XR4);
 *  - os 400/404 com os textos do DownloadController do PHP;
 *  - a auditoria `download` com o tipo e o id (e nada mais);
 *  - a entrega `inline` com o nome original do documento e, no atestado
 *    (o PHP não guarda o nome), o nome do arquivo no disco.
 *
 * Dados fictícios (prefixo rh6d_, CPF 000.000.0XX-XX, e-mails @example.com);
 * pastas de arquivo temporárias, apagadas no fim.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'rh6d_';
const SENHA = 'Senha@Ficticia1';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

type Quem = 'documentos' | 'atestados' | 'ficha';
let amb: AmbienteTeste;
let pasta: string;
let funcionario = 0;
const sessoes = {} as Record<Quem, Sessao>;
const usuarios = {} as Record<Quem, number>;
const ids: Record<string, number> = {};
const db = () => amb.deps.banco.db;

type Linha = Record<string, unknown>;
async function q(consulta: ReturnType<typeof sql>): Promise<Linha[]> {
  const [l] = (await db().execute(consulta)) as unknown as [Linha[]];
  return l;
}

/** Grava um arquivo fictício em `<pasta>/<relativo>`. */
function gravar(relativo: string): void {
  const caminho = join(pasta, relativo);
  mkdirSync(join(caminho, '..'), { recursive: true });
  writeFileSync(caminho, PDF);
}

/** Um nome no formato do Upload do PHP (`<32 hex>_<unix>.<ext>`). */
const nomeDoUpload = (n: number) => `${n.toString(16).padStart(32, '0')}_1766000000.pdf`;

async function documento(nome: string, token: string, original: string | null): Promise<number> {
  await db().execute(
    sql`INSERT INTO rh_employee_documents (employee_id, doc_type, title, file_path, file_original_name)
        VALUES (${funcionario}, 'Outro', ${`${P}${nome}`}, ${token}, ${original})`,
  );
  const [l] = await q(
    sql`SELECT MAX(id) AS id FROM rh_employee_documents WHERE employee_id = ${funcionario}`,
  );
  return Number(l?.id);
}

async function atestado(token: string | null): Promise<number> {
  await db().execute(
    sql`INSERT INTO rh_medical_certificates (employee_id, issue_date, days, file_path)
        VALUES (${funcionario}, '2026-01-05', 2, ${token})`,
  );
  const [l] = await q(
    sql`SELECT MAX(id) AS id FROM rh_medical_certificates WHERE employee_id = ${funcionario}`,
  );
  return Number(l?.id);
}

async function limparRh(): Promise<void> {
  const emps = (await q(sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${P}%`}`)).map((l) =>
    Number(l.id),
  );
  for (const e of emps) {
    await db().execute(sql`DELETE FROM rh_employee_documents WHERE employee_id = ${e}`);
    await db().execute(sql`DELETE FROM rh_medical_certificates WHERE employee_id = ${e}`);
    await db().execute(sql`DELETE FROM rh_employees WHERE id = ${e}`);
  }
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6d-'));
  mkdirSync(join(pasta, 'uploads'), { recursive: true });
  mkdirSync(join(pasta, 'storage', 'uploads'), { recursive: true });
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') },
  });
  await limparRh();
  await limparFixtures(db(), P);

  await db().execute(
    sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, admission_date, contract_type, status)
        VALUES (${`${P}Funcionária do download`}, '00000009191', '1990-02-01', 'F', ${`${P}f@example.com`},
                '2020-01-01', 'CLT', 'ativo')`,
  );
  funcionario = Number((await q(sql`SELECT id FROM rh_employees WHERE cpf = '00000009191'`))[0]?.id);

  const hash = await gerarHashSenha(SENHA);
  const chaves: Record<Quem, string[]> = {
    // Só a aba de documentos: o atestado fica de fora (XR4).
    documentos: ['employees.view', 'employee_documents.view'],
    // Quem vê atestado (o preset gestor, por exemplo).
    atestados: ['employees.view', 'certificates.view'],
    // Só a ficha: nenhum dos dois tipos.
    ficha: ['employees.view'],
  };
  for (const quem of Object.keys(chaves) as Quem[]) {
    const login = `${P}${quem}`;
    usuarios[quem] = await criarUsuario(db(), { username: login, hash, email: `${login}@example.com` });
    await conceder(db(), 'user', usuarios[quem], 'rh', chaves[quem]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
  }

  // Documento novo: raiz privada (STORAGE/uploads/rh/documents), token storage/uploads/...
  gravar(`storage/uploads/rh/documents/${nomeDoUpload(1)}`);
  ids.privado = await documento(
    'privado',
    `storage/uploads/documents/${nomeDoUpload(1)}`,
    'Ficha de admissão.pdf',
  );
  // Arquivo antigo que ficou na raiz pública legada, com o token novo.
  gravar(`uploads/rh/documents/${nomeDoUpload(2)}`);
  ids.legadoTokenNovo = await documento(
    'legado-token-novo',
    `storage/uploads/documents/${nomeDoUpload(2)}`,
    'Contrato.pdf',
  );
  // Token no formato antigo (uploads/<sub>/<nome>), só na raiz pública legada.
  gravar(`uploads/rh/documents/${nomeDoUpload(3)}`);
  ids.legadoTokenAntigo = await documento(
    'legado-token-antigo',
    `uploads/documents/${nomeDoUpload(3)}`,
    'Termo antigo.pdf',
  );
  // O token antigo NÃO lê a raiz privada.
  gravar(`storage/uploads/rh/documents/${nomeDoUpload(4)}`);
  ids.antigoNaPrivada = await documento('antigo-na-privada', `uploads/documents/${nomeDoUpload(4)}`, null);
  // Linha sem arquivo (file_path vazio: o `if (!$path)` do PHP), token sem
  // arquivo, token com "..", pasta das denúncias.
  ids.semToken = await documento('sem-token', '', null);
  ids.sumiu = await documento('sumiu', `storage/uploads/documents/${nomeDoUpload(5)}`, null);
  ids.subida = await documento('subida', 'storage/uploads/documents/../../../../segredo.pdf', null);
  gravar(`storage/uploads/rh/complaints/${nomeDoUpload(6)}`);
  ids.denuncia = await documento('denuncia', `storage/uploads/complaints/${nomeDoUpload(6)}`, null);
  gravar('segredo.pdf');
  // Atestado com arquivo (o PHP não guarda o nome original).
  gravar(`storage/uploads/rh/certificates/${nomeDoUpload(7)}`);
  ids.atestado = await atestado(`storage/uploads/certificates/${nomeDoUpload(7)}`);
}, 120_000);

afterAll(async () => {
  await limparRh();
  for (const id of Object.values(usuarios))
    await db().execute(sql`DELETE FROM audit_log WHERE user_id = ${id}`);
  await limparFixtures(db(), P);
  await amb?.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

const baixar = (quem: Quem | null, tipo: string, id: string | number) =>
  amb.app.inject({
    method: 'GET',
    url: `${API}/rh/arquivos/${tipo}/${id}`,
    ...(quem ? comSessao(sessoes[quem]) : {}),
  });

async function ultimaAuditoria(quem: Quem) {
  const [l] = await q(
    sql`SELECT module, action, entity, CAST(entity_id AS CHAR) AS entity_id, details FROM audit_log
         WHERE user_id = ${usuarios[quem]} ORDER BY id DESC LIMIT 1`,
  );
  return l ?? null;
}

describe('RHA16: os dois formatos de token nas duas raízes', () => {
  it('storage/uploads/... na raiz privada: 200 inline, com o nome original e a auditoria download', async () => {
    const r = await baixar('documentos', 'document', ids.privado!);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.rawPayload.equals(PDF)).toBe(true);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toBe(
      `inline; filename="Ficha de admissao.pdf"; filename*=UTF-8''Ficha%20de%20admiss%C3%A3o.pdf`,
    );
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(await ultimaAuditoria('documentos')).toEqual({
      module: 'rh',
      action: 'download',
      entity: 'document',
      entity_id: String(ids.privado),
      details: null,
    });
  });

  it('storage/uploads/... com o arquivo antigo na raiz pública legada: 200', async () => {
    const r = await baixar('documentos', 'document', ids.legadoTokenNovo!);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.rawPayload.equals(PDF)).toBe(true);
    expect(r.headers['content-disposition']).toMatch(/^inline; filename="Contrato\.pdf"/);
  });

  it('uploads/<sub>/<nome> (formato antigo) na raiz pública legada: 200; na privada, não', async () => {
    const r = await baixar('documentos', 'document', ids.legadoTokenAntigo!);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers['content-disposition']).toMatch(/^inline; filename="Termo antigo\.pdf"/);
    const n = await baixar('documentos', 'document', ids.antigoNaPrivada!);
    expect([n.statusCode, n.body]).toEqual([404, 'Arquivo não disponível.']);
  });
});

describe('RHA19: a permissão de cada tipo', () => {
  it('sem sessão: 401; só com a ficha (employees.view): 403 nos dois tipos, sem auditoria', async () => {
    expect((await baixar(null, 'document', ids.privado!)).statusCode).toBe(401);
    const antes = await ultimaAuditoria('ficha');
    for (const [tipo, id] of [
      ['document', ids.privado!],
      ['certificate', ids.atestado!],
    ] as const) {
      const r = await baixar('ficha', tipo, id);
      expect(r.statusCode, `${tipo}`).toBe(403);
    }
    expect(await ultimaAuditoria('ficha')).toEqual(antes);
  });

  it('XR4: com documentos e sem atestados, o atestado dá 403; com certificates.view, 200 com o nome do disco', async () => {
    const negado = await baixar('documentos', 'certificate', ids.atestado!);
    expect([negado.statusCode, negado.body]).toEqual([403, 'Sem permissão.']);
    const r = await baixar('atestados', 'certificate', ids.atestado!);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.rawPayload.equals(PDF)).toBe(true);
    expect(r.headers['content-disposition']).toMatch(new RegExp(`^inline; filename="${nomeDoUpload(7)}"`));
    expect(await ultimaAuditoria('atestados')).toEqual({
      module: 'rh',
      action: 'download',
      entity: 'certificate',
      entity_id: String(ids.atestado),
      details: null,
    });
    // E quem vê atestado sem a aba de documentos não baixa documento.
    expect((await baixar('atestados', 'document', ids.privado!)).statusCode).toBe(403);
  });
});

describe('RHA20: os erros com os textos do PHP, sem auditoria', () => {
  it('400 "Requisição inválida." / "Tipo inválido."; 404 "Arquivo não encontrado." / "Arquivo não disponível."', async () => {
    const antes = await ultimaAuditoria('documentos');
    const casos: [string, string | number, number, string][] = [
      ['document', 0, 400, 'Requisição inválida.'],
      ['document', 'abc', 400, 'Requisição inválida.'],
      ['outro', ids.privado!, 400, 'Tipo inválido.'],
      ['document', 999_999_999, 404, 'Arquivo não encontrado.'],
      ['document', ids.semToken!, 404, 'Arquivo não encontrado.'],
      ['document', ids.sumiu!, 404, 'Arquivo não disponível.'],
      ['document', ids.subida!, 404, 'Arquivo não disponível.'],
      ['document', ids.denuncia!, 404, 'Arquivo não disponível.'],
    ];
    for (const [tipo, id, status, texto] of casos) {
      const r = await baixar('documentos', tipo, id);
      expect([r.statusCode, r.body], `${tipo}/${id}`).toEqual([status, texto]);
    }
    expect(await ultimaAuditoria('documentos')).toEqual(antes);
  });
});
