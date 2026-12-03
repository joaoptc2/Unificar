/**
 * Bcrypt compatível com o PHP, nos dois sentidos, com hashes gerados pelo
 * próprio password_hash() do PHP (php CLI) dentro do teste.
 */
import { describe, expect, it } from 'vitest';
import { conferirSenha, gerarHashSenha } from '../../src/nucleo/senhas';
import { consultarPhp } from '../apoio/php';

describe('bcrypt PHP ⇄ Node', () => {
  const senhas = ['Admin@12345', 'çãõ-ação-ü€', 'a'.repeat(80) + 'fim', ''];

  it('aceita o $2y$12$ gerado pelo password_hash do PHP', async () => {
    const hashes = consultarPhp<string>(
      senhas.filter((s) => s !== '').map((senha) => ({ tipo: 'passwordHash', senha })),
    );
    for (const [i, hash] of hashes.entries()) {
      expect(hash.startsWith('$2y$12$')).toBe(true);
      expect(await conferirSenha(senhas[i]!, hash)).toBe(true);
      expect(await conferirSenha(senhas[i]! + 'x', hash)).toBe(senhas[i]!.length >= 72);
    }
  });

  it('mantém a truncagem em 72 bytes do bcrypt (como o PHP)', async () => {
    const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: 'b'.repeat(72) + 'diferente' }]);
    expect(await conferirSenha('b'.repeat(72), hash)).toBe(true);
  });

  it('grava $2y$12$ que o password_verify do PHP aceita', async () => {
    const hashes = await Promise.all(senhas.slice(0, 3).map((s) => gerarHashSenha(s)));
    for (const h of hashes) expect(h.startsWith('$2y$12$')).toBe(true);
    const php = consultarPhp<boolean>([
      ...hashes.map((hash, i) => ({ tipo: 'passwordVerify', senha: senhas[i], hash })),
      { tipo: 'passwordVerify', senha: 'errada', hash: hashes[0] },
    ]);
    expect(php).toEqual([true, true, true, false]);
  });

  it('sem hash (usuário inexistente ou só Moodle) nunca confere', async () => {
    expect(await conferirSenha('qualquer', null)).toBe(false);
    expect(await conferirSenha('', undefined)).toBe(false);
  });

  it('hash que não é bcrypt não confere (e não lança)', async () => {
    expect(await conferirSenha('x', '$argon2id$v=19$m=65536,t=4,p=1$abc$def')).toBe(false);
    expect(await conferirSenha('x', 'texto-qualquer')).toBe(false);
  });
});
