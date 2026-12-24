/**
 * Endereço público da pasta uploads/ (docs/porte-aparencia.md §3.5 e §3.7,
 * XA4): de onde o navegador busca os logos, o favicon e o fundo da marca e
 * as imagens dos layouts e da Intranet. O Nginx serve a pasta; o Node só
 * monta o endereço e a CSP.
 *
 * Até a virada, UPLOADS_URL vazio = `<LEGACY_URL>/uploads` (o mesmo de
 * hoje). No webapp.env da virada, UPLOADS_URL=/uploads: a CSP passa a listar
 * só o próprio domínio, sem o endereço do PHP — padrão a confirmar pelo
 * dono (§4, item 4); a troca é só a variável.
 */
import type { Config } from '../config';

type ConfigDosUploads = Pick<Config, 'UPLOADS_URL' | 'LEGACY_URL' | 'origem'>;

/** A base dos uploads como o navegador a usa (relativa ou absoluta), sem barra no fim. */
export function baseDosUploads(config: Pick<Config, 'UPLOADS_URL' | 'LEGACY_URL'>): string {
  if (config.UPLOADS_URL !== '') return config.UPLOADS_URL.replace(/\/+$/, '');
  return `${config.LEGACY_URL.replace(/\/+$/, '')}/uploads`;
}

/** A mesma base em endereço absoluto (a CSP precisa da origem). */
export function baseAbsolutaDosUploads(config: ConfigDosUploads): string {
  let url: URL;
  try {
    url = new URL(baseDosUploads(config) || '/uploads', `${config.origem}/`);
  } catch {
    url = new URL('/uploads', `${config.origem}/`);
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/**
 * O endereço de um token gravado no banco no formato do PHP
 * (`uploads/<pasta>/<nome>`, com ou sem a barra inicial). Token fora desse
 * formato → null (nunca um endereço montado com o que veio do banco cru).
 */
export function urlDoUpload(
  config: Pick<Config, 'UPLOADS_URL' | 'LEGACY_URL'>,
  token: string,
): string | null {
  const m = /^\/?uploads\/([a-z_]+\/[A-Za-z0-9_.-]+)$/.exec(token);
  if (!m || token.includes('..')) return null;
  return `${baseDosUploads(config)}/${m[1]}`;
}
