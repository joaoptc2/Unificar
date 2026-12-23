/**
 * Tokens::printPalette() (core/src/Tokens.php:331-348): as cores e a fonte do
 * papel — documento, cartaz, etiqueta. Sai da identidade do portal
 * (settings 'brand.*') pela conta do módulo único dos Tokens
 * (@unificar/shared, Aparencia.paletaDeImpressao; docs/porte-aparencia.md
 * AP11, AP12). Detalhe preservado: no escopo 'print' a herança vai direto à
 * marca, então chaves 'print.*' em settings não são lidas; e a primária
 * entra como está gravada (Branding::get, sem normalizar).
 * Diferenciais: test/diferencial/documentos-papel.test.ts e
 * aparencia-tokens.test.ts.
 */
import type { Db } from '@unificar/db';
import type { PaletaImpressao } from '@unificar/documentos';
import { Aparencia } from '@unificar/shared';
import { lerMarca } from '../aparencia/marca';

export interface PaletaCompleta extends PaletaImpressao {
  muted: string;
  border: string;
  surface: string;
}

/** Tokens::mix(): $p = 0 devolve a, 1 devolve b. */
export const misturar = Aparencia.misturar;

export async function paletaDeImpressao(db: Db, hospitalId: number | null): Promise<PaletaCompleta> {
  const { valores } = await lerMarca(db, hospitalId);
  // O escopo 'print' nunca lê settings (sobe direto à marca): o leitor fica vazio.
  return Aparencia.paletaDeImpressao({}, { valores, lerSetting: () => undefined });
}
