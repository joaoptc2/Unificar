/**
 * Normalização do identificador de login, idêntica à de Core\Auth::attempt
 * (core/src/Auth.php, linhas 28-37). O valor normalizado é o que vai para a
 * consulta em users E para as chaves de login_attempts — se o servidor novo
 * normalizasse diferente, as tentativas feitas por um lado não contariam no
 * limite do outro.
 */

/**
 * trim() do PHP: só espaço, \t, \n, \r, \0 e \x0B. O String.prototype.trim()
 * do JavaScript também remove NBSP e outros espaços Unicode, e "joão "
 * (com NBSP) viraria outro identificador aqui.
 */
export function trimPhp(valor: string): string {
  // Laço pelas duas pontas, e não a regex /^[...]+|[...]+$/: o ramo "[...]+$"
  // é tentado em CADA espaço do texto e custa tempo quadrático diante de uma
  // sequência longa de espaços que não está no fim (64 mil espaços no meio
  // de um documento travavam a API por ~2 s a cada renderização).
  let inicio = 0;
  let fim = valor.length;
  while (inicio < fim && espacoDoTrim(valor.charCodeAt(inicio))) inicio++;
  while (fim > inicio && espacoDoTrim(valor.charCodeAt(fim - 1))) fim--;
  return inicio === 0 && fim === valor.length ? valor : valor.slice(inicio, fim);
}

/** A lista do trim() do PHP: espaço, \t, \n, \r, \0 e \x0B (de propósito: nada de NBSP). */
function espacoDoTrim(c: number): boolean {
  return c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0x00 || c === 0x0b;
}

/**
 * CPF digitado com ou sem pontuação (000.000.000-00, 00000000000 e as
 * combinações parciais que a regex do PHP aceita). Só dígitos ASCII: o \d do
 * PCRE sem /u e o \d do JavaScript concordam nisso.
 */
const CPF_DIGITADO = /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/;

export function pareceCpf(valor: string): boolean {
  return CPF_DIGITADO.test(valor);
}

/** Somente os dígitos de um CPF (o login padrão dos funcionários do RH). */
export function normalizarCpf(valor: string): string {
  return valor.replace(/\D/g, '');
}

/**
 * O identificador como o PHP o usa: aparado e, se tiver cara de CPF,
 * reduzido aos dígitos. E-mail e nome de usuário passam intactos (a
 * comparação sem distinção de maiúsculas fica com a collation do banco,
 * utf8mb4_unicode_ci, como no PHP).
 */
export function normalizarLogin(login: string): string {
  const aparado = trimPhp(login);
  return pareceCpf(aparado) ? normalizarCpf(aparado) : aparado;
}
