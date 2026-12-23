/**
 * number_format() do PHP 8.4 (a versão da produção), para os valores que a
 * Manutenção escreve (custos em reais, disponibilidade e MTBF com uma casa).
 * Usado pelo servidor (os textos da linha do tempo, o CSV) e pela web (os
 * totais e as tabelas), para a mesma tela não mostrar dois arredondamentos
 * (fid1-01).
 *
 * O PHP 8.4 arredonda com _php_math_round(valor, casas, PHP_ROUND_HALF_UP)
 * (ext/standard/math.c): parte inteira de valor × 10^casas, corrigida quando
 * o vizinho de cima dividido volta exatamente ao valor, e sobe um quando o
 * valor alcança o double da metade decimal (php_round_get_edge_case). Na
 * prática é o meio para cima sobre o decimal que a pessoa vê: 0,5 × 10,01 =
 * 5,005 → "5,01" (o toFixed do JavaScript, sobre o binário exato, dava
 * "5,00"). Conferido contra o PHP 8.4 no diferencial
 * (test/diferencial/manutencao-historico.test.ts).
 */

/** copysign(1.0, x) do C: o sinal de x, com -0 negativo. */
const sinal = (x: number): number => (x < 0 || Object.is(x, -0) ? -1 : 1);

/** _php_math_round($valor, $casas, PHP_ROUND_HALF_UP) do PHP 8.4. */
export function arredondarComoPhp(valor: number, casas: number): number {
  if (!Number.isFinite(valor) || valor === 0) return valor;
  const expoente = 10 ** Math.abs(casas);
  const escalado = casas > 0 ? valor * expoente : valor / expoente;
  let inteiro = valor >= 0 ? Math.floor(escalado) : Math.ceil(escalado);
  const vizinho = valor >= 0 ? inteiro + 1 : inteiro - 1;
  if ((casas > 0 ? vizinho / expoente : vizinho * expoente) === valor) inteiro = vizinho;
  // Além da precisão: arredondar não faz sentido (o PHP devolve o valor).
  if (Math.abs(inteiro) >= 1e16) return valor;
  const metade = inteiro + 0.5 * sinal(inteiro);
  const borda = Math.abs(casas > 0 ? metade / expoente : metade * expoente);
  if (Math.abs(valor) >= borda) inteiro += sinal(inteiro);
  return casas > 0 ? inteiro / expoente : inteiro * expoente;
}

/**
 * number_format($n, $casas, $decimal, $milhar) do PHP 8.4: o módulo do
 * número é arredondado e escrito com `casas` decimais; o sinal só fica se o
 * arredondado não for zero.
 */
export function numeroComoPhp(n: number, casas = 2, decimal = ',', milhar = '.'): string {
  const arredondado = arredondarComoPhp(Math.abs(n), casas);
  const [inteira, fracao] = arredondado.toFixed(casas).split('.') as [string, string | undefined];
  const comMilhar = inteira.replace(/\B(?=(\d{3})+(?!\d))/g, milhar);
  const texto = fracao === undefined ? comMilhar : `${comMilhar}${decimal}${fracao}`;
  return n < 0 && arredondado !== 0 ? `-${texto}` : texto;
}
