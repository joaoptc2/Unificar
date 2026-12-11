/** Tipos da trava do script de medição (medir-documentos-trava.mjs), para os testes. */
export declare const PADRAO_BANCO_DE_TESTE: RegExp;
export declare const PADRAO_COPIA_DE_DADOS_REAIS: RegExp;
export declare function pareceBancoDeTeste(nome: string | undefined): boolean;
export declare function decidirModo(p: {
  aplicar: boolean;
  banco: string | undefined;
  confirmarBanco: string | undefined;
}): { modo: 'simular' | 'aplicar' | 'recusar'; motivo: string };
export declare function conexaoDoBanco(
  env: Record<string, string | undefined>,
): { socketPath: string } | { host: string; port: number };
export declare function ehContaDeMedicao(usuario: unknown, email: unknown): boolean;
export declare function ehTituloDeMedicao(titulo: unknown): boolean;
