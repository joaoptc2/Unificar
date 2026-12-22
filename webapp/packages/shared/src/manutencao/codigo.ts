/**
 * Código de identificação do equipamento (man_equipment.asset_code): 12
 * dígitos = 11 + o dígito verificador de Luhn (M/lib/asset_code.php:16-59;
 * MA39, MA40). Funções puras, usadas pela API (gravação, busca, etiquetas)
 * e pela web (formatação enquanto se digita). A geração aleatória e a
 * garantia no banco (MA41, MA42) moram na API.
 */

/** man_asset_code_normalize(): só os dígitos ASCII ("0000 0000-0000" → "000000000000"). */
export function normalizarCodigo(codigo: string): string {
  return codigo.replace(/\D+/g, '');
}

/**
 * man_asset_code_check_digit(): DV de Luhn de uma sequência de dígitos (sem
 * o DV). O dígito imediatamente à esquerda do DV é dobrado; dobro acima de 9
 * perde 9; DV = (10 − soma mod 10) mod 10.
 */
export function digitoVerificador(digitos: string): number {
  let soma = 0;
  let dobra = true;
  for (let i = digitos.length - 1; i >= 0; i--) {
    // (int) de um caractere no PHP: dígito → o valor; outro → 0.
    const c = digitos.charCodeAt(i);
    let d = c >= 48 && c <= 57 ? c - 48 : 0;
    if (dobra) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    soma += d;
    dobra = !dobra;
  }
  return (10 - (soma % 10)) % 10;
}

/** man_asset_code_valid(): 12 dígitos depois da normalização, com o DV conferindo. */
export function codigoValido(codigo: string): boolean {
  const digitos = normalizarCodigo(codigo);
  if (!/^\d{12}$/.test(digitos)) return false;
  return digitoVerificador(digitos.slice(0, 11)) === Number(digitos[11]);
}

/**
 * man_asset_code_format(): os dígitos em blocos de 4 separados por espaço
 * ("123456789012" → "1234 5678 9012"); vazio → "". Vale para qualquer
 * quantidade de dígitos (chunk_split + trim do PHP).
 */
export function formatarCodigo(codigo: string): string {
  const digitos = normalizarCodigo(codigo);
  if (digitos === '') return '';
  const blocos: string[] = [];
  for (let i = 0; i < digitos.length; i += 4) blocos.push(digitos.slice(i, i + 4));
  return blocos.join(' ');
}

/** O código completo a partir dos 11 primeiros dígitos (para testes e para o gerador da API). */
export function comDigitoVerificador(onzeDigitos: string): string {
  return `${onzeDigitos}${digitoVerificador(onzeDigitos)}`;
}
