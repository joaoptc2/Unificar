/** Tipos da trava do script de medição (medir-documentos-trava.mjs), para o teste de unidade. */
export declare const PADRAO_BANCO_DE_TESTE: RegExp;
export declare function pareceBancoDeTeste(nome: string | undefined): boolean;
export declare function decidirModo(p: {
  aplicar: boolean;
  banco: string | undefined;
  confirmarBanco: string | undefined;
}): { modo: 'simular' | 'aplicar' | 'recusar'; motivo: string };
