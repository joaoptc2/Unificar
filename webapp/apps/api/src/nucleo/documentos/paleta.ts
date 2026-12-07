/**
 * Tokens::printPalette() (core/src/Tokens.php:331-348): as cores e a fonte do
 * papel — documento, cartaz, etiqueta. Sai da identidade do portal
 * (settings 'brand.*'). Detalhe preservado: no escopo 'print' a herança vai
 * direto à marca, então chaves 'print.*' em settings não são lidas; e a
 * primária entra como está gravada (Branding::get, sem normalizar).
 * Diferencial: test/diferencial/documentos-papel.test.ts.
 */
import type { Db } from '@unificar/db';
import type { PaletaImpressao } from '@unificar/documentos';
import { corDeTexto, lerValoresMarca, pilhaDeFonte, PADROES } from '../marca';

export interface PaletaCompleta extends PaletaImpressao {
  muted: string;
  border: string;
  surface: string;
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

function rgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#+/, '');
  if (h.length === 3) h = h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]!;
  if (h.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(h)) h = '0d5c8f';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** round() do PHP: meio para longe do zero. */
const arredondar = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

/** Tokens::mix(): $p = 0 devolve a, 1 devolve b. */
export function misturar(a: string, b: string, p: number): string {
  const q = Math.max(0, Math.min(1, p));
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  return `#${hex2(arredondar(r1 + (r2 - r1) * q))}${hex2(arredondar(g1 + (g2 - g1) * q))}${hex2(arredondar(b1 + (b2 - b1) * q))}`;
}

export async function paletaDeImpressao(db: Db, hospitalId: number | null): Promise<PaletaCompleta> {
  const { valores } = await lerValoresMarca(db, hospitalId);
  const primary = valores.primary || PADROES.primary;
  const text = '#212529';
  const surface = '#ffffff';
  return {
    primary,
    on_primary: corDeTexto(primary),
    text,
    muted: misturar(text, surface, 0.45),
    border: misturar(text, surface, 0.85),
    surface,
    font: pilhaDeFonte(valores.font),
  };
}
