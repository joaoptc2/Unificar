/**
 * Bcrypt compatível com o PHP (password_hash(..., PASSWORD_BCRYPT,
 * ['cost' => 12]) grava "$2y$12$...").
 *
 * @node-rs/bcrypt é nativo (Rust) e roda fora da thread principal; bcrypt em
 * JavaScript puro bloquearia o event loop por ~250 ms a cada login. Ele
 * aceita o prefixo $2y$ na verificação, e o hash novo é gravado com $2y$
 * para que o password_verify do PHP e qualquer ferramenta que espere o
 * formato do PHP continuem lendo sem surpresa.
 */
import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/bcrypt';

export const CUSTO_BCRYPT = 12;

export async function gerarHashSenha(senha: string): Promise<string> {
  return hash(senha, { cost: CUSTO_BCRYPT, version: '2y' });
}

/**
 * O hash gravado precisa ser regravado no próximo login certo? Mesma regra do
 * password_needs_rehash($hash, PASSWORD_BCRYPT, ['cost' => 12]) do PHP: só
 * "$2y$12$..." está em dia ("$2a$"/"$2b$" e custos diferentes de 12, como os
 * das contas migradas dos sistemas antigos, não). Ver L10 em
 * docs/analise-comportamentos-legado.md: conferir um hash de custo 10 leva
 * ~1/4 do tempo do hash descartável, e a diferença dizia que a conta existe.
 */
export function hashPrecisaRegravar(hashGravado: string): boolean {
  return !hashGravado.startsWith(`$2y$${CUSTO_BCRYPT}$`);
}

let hashFalso: Promise<string> | null = null;

/**
 * Confere a senha contra o hash gravado. Sem hash (usuário inexistente ou só
 * Moodle), ainda assim gasta o tempo de um bcrypt contra um hash descartável:
 * o PHP respondia mais rápido para usuário inexistente, e a diferença de
 * tempo dizia a um atacante quais logins existem.
 */
export async function conferirSenha(senha: string, hashGravado: string | null | undefined): Promise<boolean> {
  if (!hashGravado) {
    hashFalso ??= hash(randomBytes(16).toString('hex'), { cost: CUSTO_BCRYPT, version: '2y' });
    await verify(senha, await hashFalso);
    return false;
  }
  return verify(senha, hashGravado);
}
