/**
 * Apoio dos testes dos Documentos (parte 1): fixtures de setores, vínculos,
 * categorias e documentos no banco de testes (tudo com um prefixo, apagado no
 * fim), a pasta de uploads TEMPORÁRIA (nenhum teste grava em
 * <repositório>/uploads) e a raiz pública de teste do PHP, com a mesma pasta
 * de uploads — o PHP calcula UPLOADS_PATH a partir da raiz pública
 * (core/bootstrap.php), então os dois lados gravam e leem o mesmo lugar
 * (docs/porte-documentos.md, §7.5).
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inArray, like, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import {
  docDocumentCategories,
  docDocuments,
  docSectors,
  docUserSectors,
  intraLayouts,
  users,
  type Db,
} from '@unificar/db';
import { Permissoes } from '../../src/nucleo/permissoes';
import type { ConsultaPhp } from './php';
import { CONFIG_PHP, RAIZ } from './servidorPhp';

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), '../diferencial/php/documentos.php');

/** Roda o harness dos Documentos (test/diferencial/php/documentos.php) com o banco de testes. */
export function consultarDocumentosPhp<T = unknown>(consultas: ConsultaPhp[]): T[] {
  const saida = execFileSync(process.env.PHP_BIN ?? 'php', [HARNESS], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: {
      ...process.env,
      UNIFICAR_CONFIG: CONFIG_PHP,
      UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test',
    },
    maxBuffer: 64 * 1024 * 1024,
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

export interface RaizDeTeste {
  /** A raiz pública do PHP (index.php, localizar.php, assets, uploads, storage). */
  publica: string;
  /** <publica>/uploads — o UPLOADS_DIR da API nos testes. */
  uploads: string;
  /** Variáveis do php -S para essa raiz (o código no repositório; o config, o CONFIG_PHP). */
  ambientePhp: Record<string, string>;
  apagar(): void;
}

/** Uma raiz pública temporária para o PHP e a API dividirem a mesma pasta de uploads. */
export function raizDeTeste(): RaizDeTeste {
  const publica = mkdtempSync(join(tmpdir(), 'unificar-doc-'));
  copyFileSync(join(RAIZ, 'index.php'), join(publica, 'index.php'));
  copyFileSync(join(RAIZ, 'localizar.php'), join(publica, 'localizar.php'));
  symlinkSync(join(RAIZ, 'assets'), join(publica, 'assets'));
  mkdirSync(join(publica, 'uploads', 'documentos'), { recursive: true });
  mkdirSync(join(publica, 'storage', 'logs'), { recursive: true });
  return {
    publica,
    uploads: join(publica, 'uploads'),
    ambientePhp: {
      UNIFICAR_APP: RAIZ,
      UNIFICAR_CONFIG: CONFIG_PHP,
      UNIFICAR_PUBLIC: publica,
    },
    apagar: () => rmSync(publica, { recursive: true, force: true }),
  };
}

export async function criarSetor(
  db: Db,
  nome: string,
  opcoes: { codigo?: string | null; ativo?: boolean; hospital?: number } = {},
): Promise<number> {
  const [r] = await db.insert(docSectors).values({
    hospitalId: opcoes.hospital ?? 1,
    name: nome,
    code: opcoes.codigo ?? null,
    description: '',
    isActive: opcoes.ativo ?? true,
  });
  return r.insertId;
}

export async function vincular(db: Db, usuario: number, setor: number): Promise<void> {
  await db.insert(docUserSectors).values({ userId: usuario, sectorId: setor });
}

export interface DocumentoFixture {
  titulo: string;
  categoria?: string;
  setor?: number | null;
  controlado?: boolean;
  status?: 'draft' | 'pending_review' | 'approved' | 'expired' | 'archived';
  validade?: string | null;
  proximaRevisao?: string | null;
  codigo?: string | null;
  responsavel?: string | null;
  origem?: 'upload' | 'editor';
  conteudo?: string | null;
  capa?: string | null;
  layoutId?: number | null;
  arquivo?: { nome: string; salvo: string; tipo: string; mime: string; bytes: number } | null;
  criadoPor?: number | null;
}

/** Um documento gravado direto no banco (o que o PHP gravaria), para os testes de leitura. */
export async function criarDocumento(db: Db, d: DocumentoFixture): Promise<number> {
  const [r] = await db.insert(docDocuments).values({
    hospitalId: 1,
    title: d.titulo,
    category: d.categoria ?? 'POPs',
    sectorId: d.setor ?? null,
    isControlled: d.controlado ?? true,
    status: d.status ?? 'approved',
    expirationDate: d.validade === undefined ? '2030-01-31' : d.validade,
    nextReviewDate: d.proximaRevisao ?? null,
    documentCode: d.codigo ?? null,
    responsible: d.responsavel ?? null,
    source: d.origem ?? 'upload',
    contentHtml: d.conteudo ?? null,
    coverHtml: d.capa ?? null,
    layoutId: d.layoutId ?? null,
    fileName: d.arquivo?.nome ?? null,
    filePath: d.arquivo?.salvo ?? null,
    fileType: d.arquivo?.tipo ?? null,
    mimeType: d.arquivo?.mime ?? null,
    fileSize: d.arquivo?.bytes ?? null,
    createdBy: d.criadoPor ?? null,
  });
  return r.insertId;
}

/** Apaga documentos (pelo título), setores e categorias (pelo nome) com o prefixo — versões, linha do tempo e ciências vão junto. */
export async function limparDocumentos(db: Db, prefixo: string): Promise<void> {
  const like_ = `${prefixo}%`;
  await db.delete(docDocuments).where(like(docDocuments.title, like_));
  const setores = await db.select({ id: docSectors.id }).from(docSectors).where(like(docSectors.name, like_));
  if (setores.length > 0) {
    const ids = setores.map((s) => s.id);
    await db.delete(docUserSectors).where(inArray(docUserSectors.sectorId, ids));
    await db.update(docDocuments).set({ sectorId: null }).where(inArray(docDocuments.sectorId, ids));
    await db.delete(docSectors).where(inArray(docSectors.id, ids));
  }
  await db.delete(docDocumentCategories).where(like(docDocumentCategories.name, like_));
  await db.delete(intraLayouts).where(like(intraLayouts.name, like_));
  await db.execute(
    sql`DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${like_})`,
  );
}

/**
 * Uma "requisição" falsa do contexto autenticado, para chamar as regras do
 * módulo (coleta, escopo, listas) sem HTTP — só o que elas leem.
 */
export async function requisicaoDe(
  db: Db,
  usuarioId: number,
  extra: { foco?: number; hospital?: number } = {},
): Promise<FastifyRequest> {
  const [u] = await db
    .select()
    .from(users)
    .where(sql`${users.id} = ${usuarioId}`);
  if (!u) throw new Error(`usuário ${usuarioId} não existe`);
  return {
    server: { deps: { banco: { db } } },
    contextoAutenticado: {
      idSessao: 'teste',
      sessao: { hospitalId: extra.hospital ?? 1, setorDocumentos: extra.foco ?? 0 },
      usuario: u,
      permissoes: new Permissoes(db, { userId: u.id, admin: u.isAdmin }),
      auditar: () => Promise.resolve(),
    },
  } as unknown as FastifyRequest;
}

export function nomeAleatorio(prefixo: string): string {
  return `${prefixo}${randomBytes(4).toString('hex')}`;
}

/** Nome do campo do formulário no porte → no formulário do PHP (documents/form). */
export const CAMPOS_DO_PHP: readonly [string, string][] = [
  ['controlado', 'is_controlled'], ['origem', 'source'], ['setorId', 'sector_id'], ['titulo', 'title'],
  ['categoria', 'category'], ['responsavel', 'responsible'], ['validade', 'expiration_date'],
  ['avisoDias', 'notify_days'], ['observacoes', 'observations'], ['status', 'status'], ['codigo', 'document_code'],
  ['orgaoEmissor', 'issuing_body'], ['baseLegal', 'legal_basis'], ['confidencialidade', 'confidentiality'],
  ['revisaoMeses', 'review_interval_months'], ['layoutId', 'layout_id'], ['capaLayoutId', 'cover_layout_id'],
  ['fonte', 'font_family'], ['tamanho', 'font_size'], ['conteudoHtml', 'content_html'], ['capaHtml', 'cover_html'],
  ['notasVersao', 'version_notes'],
]; // prettier-ignore

/** Os campos do porte com os nomes do formulário do PHP (ausentes ficam ausentes). */
export function camposDoPhp(campos: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const r: Record<string, string> = {};
  for (const [ts, php] of CAMPOS_DO_PHP) {
    const v = campos[ts];
    if (v !== undefined) r[php] = v;
  }
  return r;
}
