/**
 * Apoio dos testes da Intranet: multipart para o cadastro de layouts,
 * limpeza de documentos e layouts criados pelos testes e o estado da tabela
 * modules.
 */
import { randomBytes } from 'node:crypto';
import { like, sql } from 'drizzle-orm';
import { intraDocuments, intraLayouts, type Db } from '@unificar/db';

/** Corpo multipart/form-data montado à mão (campos de texto, repetidos, e arquivos). */
export function multipart(
  campos: Record<string, string | string[]>,
  arquivos: Record<string, { nome: string; tipo: string; bytes: Buffer }> = {},
): { payload: Buffer; headers: Record<string, string> } {
  const limite = `----teste${randomBytes(8).toString('hex')}`;
  const partes: Buffer[] = [];
  for (const [nome, valor] of Object.entries(campos)) {
    for (const v of Array.isArray(valor) ? valor : [valor]) {
      partes.push(
        Buffer.from(`--${limite}\r\nContent-Disposition: form-data; name="${nome}"\r\n\r\n${v}\r\n`),
      );
    }
  }
  for (const [nome, a] of Object.entries(arquivos)) {
    partes.push(
      Buffer.from(
        `--${limite}\r\nContent-Disposition: form-data; name="${nome}"; filename="${a.nome}"\r\nContent-Type: ${a.tipo}\r\n\r\n`,
      ),
      a.bytes,
      Buffer.from('\r\n'),
    );
  }
  partes.push(Buffer.from(`--${limite}--\r\n`));
  return {
    payload: Buffer.concat(partes),
    headers: { 'content-type': `multipart/form-data; boundary=${limite}` },
  };
}

/** PNG 1×1 válido. */
export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

export async function limparDocumentosELayouts(db: Db, prefixo: string): Promise<void> {
  await db.delete(intraDocuments).where(like(intraDocuments.title, `${prefixo}%`));
  await db.delete(intraLayouts).where(like(intraLayouts.name, `${prefixo}%`));
}

/** Liga/desliga um módulo como o Administração > Módulos do PHP (modules.active). */
export async function definirModuloAtivo(db: Db, slug: string, ativo: boolean): Promise<void> {
  await db.execute(sql`INSERT INTO modules (slug, name, active, sort_order, show_in_topbar)
                       VALUES (${slug}, ${slug}, ${ativo ? 1 : 0}, 999, 1)
                       ON DUPLICATE KEY UPDATE active = ${ativo ? 1 : 0}`);
}
