/**
 * Gabarito do sanitizador no PHP 8.4 (docs/piloto-intranet.md, §6.1): a
 * saída do Core\HtmlSanitizer::clean da produção (Dom\HTMLDocument) para o
 * corpus inteiro e os aleatórios livres, para conferir o porte também onde o
 * PHP local não é um 8.4 (o DOMDocument do 8.3 monta outra árvore para HTML
 * malformado). Guardado como resumo (sha-256, 16 dígitos) de cada entrada e
 * de cada saída: o corpus tem uma imagem de 8 MB.
 *
 * Gerar de novo (com um PHP 8.4 e o banco de testes):
 *   PHP_BIN=/caminho/php8.4 DB_NAME=<banco> pnpm gerar:gabarito-sanitizador
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORPUS_HTML } from '../corpus/html';
import { Sorteio, htmlLivre } from '../corpus/gerador';

export const ARQUIVO_GABARITO = resolve(dirname(fileURLToPath(import.meta.url)), 'sanitizador.php84.json');

export interface GabaritoSanitizador {
  /** PHP_VERSION de quem gerou. */
  php: string;
  /** resumo da entrada → resumo da saída do HtmlSanitizer::clean */
  casos: Record<string, string>;
}

export const resumo = (texto: string): string =>
  createHash('sha256').update(texto, 'utf8').digest('hex').slice(0, 16);

/** As entradas do gabarito: as mesmas do teste fim a fim (corpus + 3 000 livres, semente 20261203). */
export function entradasDoGabarito(): string[] {
  const s = new Sorteio(20261203);
  return [...CORPUS_HTML.map((c) => c.html), ...Array.from({ length: 3000 }, () => htmlLivre(s))];
}

export function lerGabarito(): GabaritoSanitizador | null {
  if (!existsSync(ARQUIVO_GABARITO)) return null;
  return JSON.parse(readFileSync(ARQUIVO_GABARITO, 'utf8')) as GabaritoSanitizador;
}
