/**
 * Importação de cirurgias por CSV (EF64-EF74, importar.php). O arquivo vai
 * na parte CAMPO_ARQUIVO_IMPORTACAO do multipart, até TETO_BYTES_IMPORTACAO;
 * a gravação é tudo ou nada, até TETO_LINHAS_IMPORTACAO linhas, uma
 * importação por vez (XE8, PE6). As mensagens de linha pulada levam só o
 * número da linha e a data digitada, nunca nome ou outro dado da planilha.
 */
import { z } from 'zod';
import { MAX_MENSAGENS_IMPORTACAO } from './catalogo';
import { TipoAviso } from './comum';

export const ResultadoImportacao = z.object({
  inseridos: z.number().int().nonnegative(),
  pulados: z.number().int().nonnegative(),
  /** As mensagens de EF69, no máximo 15. */
  erros: z.array(z.string()).max(MAX_MENSAGENS_IMPORTACAO),
  /** "Importação concluída: X cadastrada(s), Y pulada(s)." */
  mensagem: z.string(),
  /** 'sucesso' com alguma inserida, senão 'erro' (importar.php:152). */
  tipo: TipoAviso,
});
export type ResultadoImportacao = z.infer<typeof ResultadoImportacao>;
