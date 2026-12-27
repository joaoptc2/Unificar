/**
 * A regra da entrada `/rh` do RH, parte (d) (docs/porte-rh-parte-d.md, DR304,
 * §15.4), num arquivo sem esquemas: a web a usa no pacote principal
 * (EntradaDoRh), e os contratos da Minha Área (minhaArea.ts) ficam no pedaço
 * sob demanda das telas da parte (d), fora do precache do pacote principal.
 */
export interface PermissoesDaEntrada {
  podePainel: boolean;
  podeMinhaArea: boolean;
  /** Caminho do primeiro item do menu do RH (ou null). */
  primeiroItemDoMenu: string | null;
}

/**
 * Destino da entrada `/rh` (DR304, padrão a confirmar pelo dono): painel; senão
 * Minha Área; senão o primeiro item do menu do RH (R/index.php:49); senão a
 * página do núcleo. Nunca devolve `/rh`, então não há laço.
 */
export function destinoDaEntradaRh(p: PermissoesDaEntrada): string {
  if (p.podePainel) return '/rh/painel';
  if (p.podeMinhaArea) return '/rh/minha-area';
  const item = p.primeiroItemDoMenu;
  if (item && item.startsWith('/rh/') && item.length > '/rh/'.length) return item;
  return '/';
}
