/**
 * Flag TINYINT(1) lida como o PHP a lê.
 *
 * O PHP trata essas colunas como verdade/falso por !empty(), (bool) ou
 * !(int): qualquer valor diferente de 0 é verdadeiro. O boolean() do
 * Drizzle, na leitura, só aceita 1 (`value === 1`). Para 0 e 1 — o que o
 * PHP grava hoje — dá no mesmo; para qualquer outro valor que uma importação
 * ou uma edição manual deixe na coluna, o Drizzle diria "falso" onde o PHP
 * diz "verdadeiro". Em two_factor_enabled e force_password_change isso
 * falharia ABERTO (o login novo pularia o segundo fator ou a troca de senha
 * que o PHP exige), e em is_admin rebaixaria um admin só de um lado.
 *
 * Na gravação e nas comparações (eq(coluna, true)), vira 1/0 como o PHP grava.
 *
 * Exceções que continuam com boolean(): permission_grants.allowed (o PHP
 * compara `(int) allowed === 1` — outro valor é negação) e
 * login_attempts.success (o PHP filtra `success = 0` no SQL).
 */
import { customType } from 'drizzle-orm/mysql-core';

export const flagPhp = customType<{ data: boolean; driverData: number | boolean | string }>({
  // getSQLType() 'boolean' = tinyint(1), como o boolean() do Drizzle (o teste
  // do schema compara isso com o information_schema).
  dataType: () => 'boolean',
  fromDriver: (valor) => (typeof valor === 'boolean' ? valor : Number(valor) !== 0),
  toDriver: (valor) => (valor ? 1 : 0),
});

/**
 * TINYINT(1) lido como o NÚMERO gravado, para as regras que comparam
 * `(int) coluna === 1` (a Busca Fonada da CCIH: prótese, sinais, sucesso,
 * ativo; docs/porte-enfermagem.md §10). Um 2 gravado por SQL manual não é
 * "sim" ali, e o flagPhp diria que é. O dataType é o mesmo 'boolean' (=
 * tinyint(1)) que o teste do schema compara com o information_schema.
 */
export const flagNumerica = customType<{ data: number; driverData: number | boolean | string }>({
  dataType: () => 'boolean',
  fromDriver: (valor) => (typeof valor === 'boolean' ? (valor ? 1 : 0) : Number(valor)),
  toDriver: (valor) => valor,
});
