/**
 * Identidade visual — este arquivo ficou só como ponte para quem ainda
 * importa daqui. A leitura da marca mora em nucleo/aparencia/marca.ts e a
 * conta de cor no módulo único dos Tokens (@unificar/shared, Aparencia.*),
 * usado pelo servidor e pela tela (docs/porte-aparencia.md §3.3).
 */
import { Aparencia } from '@unificar/shared';

export { PADROES, carregarMarca, lerValoresMarca, nomeDaMarca, type ValoresMarca } from './aparencia/marca';

export const {
  pilhaDeFonte,
  ehCor,
  cor,
  trinca,
  sombrear,
  luminancia,
  corDeTexto,
  ehEscura,
  fundoDoTopo,
  textoDoTopo,
  topoEscuro,
  corSolidaDoTopo,
} = Aparencia;

/** Razão de contraste da WCAG (Tokens::contrastRatio). */
export const contraste = Aparencia.razaoDeContraste;

/** Branding::lightenFor (passos de 8%). */
export const clarearPara = Aparencia.clarearAteContraste;

/** Branding::palette($b, false): as variáveis do tema claro. */
export function paletaClara(b: Aparencia.ValoresMarca): Record<string, string> {
  return Aparencia.paleta(b, false);
}
