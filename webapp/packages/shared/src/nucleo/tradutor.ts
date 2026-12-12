/**
 * Saída do tradutor de endereços antigos (NC60–NC64): o destino no app novo
 * de um `index.php?...` gravado num link de notificação ou pedido ao
 * servidor (etapa 11). O tradutor mora na API (apps/api/src/nucleo/tradutor.ts);
 * aqui só a forma do que ele devolve.
 */
import { z } from 'zod';

/**
 * Caminho relativo ao próprio domínio, começando pelo BASE_PATH (`/app/...`):
 * nunca `//`, nunca esquema, nunca barra invertida nem espaço (NC64). O
 * contrato recusa o resto, para que um mapa errado de módulo apareça no teste
 * e não vire um redirecionamento para fora.
 */
export const CaminhoInterno = z
  .string()
  .max(2048)
  .regex(/^\/(?!\/)[^\\\s]*$/);
export type CaminhoInterno = z.infer<typeof CaminhoInterno>;

export const DestinoTraduzido = z.object({
  caminho: CaminhoInterno,
  /** Falso quando caiu na página inicial do módulo por não haver tela equivalente. */
  exato: z.boolean(),
});
export type DestinoTraduzido = z.infer<typeof DestinoTraduzido>;
