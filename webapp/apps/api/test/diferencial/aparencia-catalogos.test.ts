/**
 * O gabarito dos catálogos da Aparência ainda é o do PHP?
 *
 * packages/shared/test/aparencia.test.ts confere os catálogos do app
 * (Aparencia.PADROES_MARCA, FONTES, TEMAS_PRONTOS…) contra um JSON congelado
 * do Core\Branding, para rodar sem PHP. Aqui o mesmo caso do harness
 * ('catalogosMarca') roda no PHP do repositório e o resultado tem de ser
 * igual ao congelado: uma chave, um rótulo ou um tema pronto novo no PHP
 * falha este teste em vez de envelhecer o gabarito em silêncio
 * (docs/porte-aparencia.md, §7.1 e §8).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { consultarPhp } from '../apoio/php';

const GABARITO = new URL(
  '../../../../packages/shared/test/gabaritos/aparencia-catalogos.php84.json',
  import.meta.url,
);

describe('catálogos da Aparência × Core\\Branding', () => {
  it('o PHP devolve exatamente o gabarito congelado dos testes do shared', () => {
    const [php] = consultarPhp<unknown>([{ tipo: 'catalogosMarca' }]);
    const congelado: unknown = JSON.parse(readFileSync(GABARITO, 'utf8'));
    expect(php).toEqual(congelado);
  });
});
