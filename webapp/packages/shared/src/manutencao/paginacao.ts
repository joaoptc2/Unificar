/**
 * paginationLinks() da Manutenção (M/config.php:560-590, MA20) sem o HTML:
 * os números que a navegação mostra — a primeira, a última e duas de cada
 * lado da atual (a atual fica entre 1 e a última) — com "…" nos saltos; uma
 * página só → nada. A tela (PaginacaoManutencao) desenha os links a partir
 * desta lista, e o diferencial contra o PHP 8.4 confere a lista
 * (test/diferencial/manutencao-totais.test.ts).
 */
export type ItemDaPaginacao = { pagina: number; atual: boolean } | '…';

export function itensDaPaginacao(paginaAtual: number, ultimaPagina: number): ItemDaPaginacao[] {
  if (ultimaPagina <= 1) return [];
  const atual = Math.max(1, Math.min(ultimaPagina, paginaAtual));
  const numeros = new Set<number>([1, ultimaPagina]);
  for (let i = atual - 2; i <= atual + 2; i++) if (i >= 1 && i <= ultimaPagina) numeros.add(i);
  const itens: ItemDaPaginacao[] = [];
  let anterior = 0;
  for (const p of [...numeros].sort((a, b) => a - b)) {
    if (anterior > 0 && p > anterior + 1) itens.push('…');
    itens.push({ pagina: p, atual: p === atual });
    anterior = p;
  }
  return itens;
}
