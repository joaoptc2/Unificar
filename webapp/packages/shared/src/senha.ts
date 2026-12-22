/**
 * Regras da nova senha, as MESMAS do PHP (core/controllers/auth.php, ação
 * password_save): pelo menos 8 caracteres e confirmação igual. Ficam aqui,
 * no pacote compartilhado, para a tela avisar antes do envio com o mesmo
 * texto que o servidor devolveria.
 *
 * "8 caracteres" no PHP é strlen(), que conta BYTES. "çãoéà12" tem 7 letras
 * e 12 bytes em UTF-8 e passa no PHP; contar letras aqui recusaria uma senha
 * que o sistema antigo aceita.
 */

export const TAMANHO_MINIMO_SENHA_BYTES = 8;

export const MENSAGENS_SENHA = {
  atualIncorreta: 'Senha atual incorreta.',
  curta: 'A nova senha deve ter pelo menos 8 caracteres.',
  confirmacao: 'A confirmação não confere.',
  /**
   * Novo (pdf2-04, só em produção): a senha de uma conta de administrador não
   * é gravada pelo app novo — o usuário do banco dele não alcança essas
   * contas. Desde a etapa 3 (decisão DA2 de docs/porte-administracao.md), o
   * mesmo texto de MENSAGENS_ADMINISTRACAO.contaDeAdministrador: quem troca é
   * o comando do servidor, não o PHP.
   */
  administrador:
    'Contas de administrador são alteradas pelo comando do servidor (unificar-contas), não por esta tela. Peça ao responsável pelo servidor.',
} as const;

/** Tamanho em bytes UTF-8, como o strlen() do PHP. */
export function tamanhoEmBytes(valor: string): number {
  return new TextEncoder().encode(valor).length;
}

/**
 * Problema com a nova senha, na ordem em que o PHP confere (tamanho antes
 * da confirmação), ou null se ela pode ser gravada. A conferência da senha
 * ATUAL depende do hash e fica no servidor.
 */
export function problemaNaNovaSenha(nova: string, confirmacao: string): string | null {
  if (tamanhoEmBytes(nova) < TAMANHO_MINIMO_SENHA_BYTES) {
    return MENSAGENS_SENHA.curta;
  }
  if (nova !== confirmacao) {
    return MENSAGENS_SENHA.confirmacao;
  }
  return null;
}
