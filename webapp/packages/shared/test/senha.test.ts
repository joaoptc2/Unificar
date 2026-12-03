import { describe, expect, it } from 'vitest';
import { MENSAGENS_SENHA, problemaNaNovaSenha, tamanhoEmBytes } from '../src/senha';

describe('problemaNaNovaSenha (regras de password_save no PHP)', () => {
  it('conta bytes como o strlen() do PHP', () => {
    expect(tamanhoEmBytes('ação')).toBe(6);
    // 4 letras, 8 bytes: o PHP aceita.
    expect(problemaNaNovaSenha('çãõé', 'çãõé')).toBeNull();
    expect(problemaNaNovaSenha('abcdefg', 'abcdefg')).toBe(MENSAGENS_SENHA.curta);
  });

  it('confere o tamanho antes da confirmação', () => {
    expect(problemaNaNovaSenha('curta', 'outra')).toBe(MENSAGENS_SENHA.curta);
    expect(problemaNaNovaSenha('suficiente', 'diferente!')).toBe(MENSAGENS_SENHA.confirmacao);
    expect(problemaNaNovaSenha('suficiente', 'suficiente')).toBeNull();
  });
});
