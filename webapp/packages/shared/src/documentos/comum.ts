/**
 * Peças comuns dos contratos de Documentos: datas como o banco as guarda,
 * parâmetros de caminho, o erro de validação com a lista de mensagens e as
 * respostas curtas. As datas e ids da Intranet (piloto) valem aqui também.
 */
import { z } from 'zod';
import { ErroApi } from '../esquemas';
import { DataHoraBanco, IdRegistro, ParamId } from '../intranet/comum';

export { DataHoraBanco, IdRegistro, ParamId };

/**
 * DATE como texto ('AAAA-MM-DD'), como o banco devolve com dateStrings. Inclui
 * os anos de 0001 a 1899 que a validade aceita (DP-24); a tela formata
 * dd/mm/aaaa.
 */
export const DataBanco = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type DataBanco = z.infer<typeof DataBanco>;

/** :id e :versaoId do download de uma versão (o id da linha da versão, não o número). */
export const ParamVersaoArquivo = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
  versaoId: z.coerce.number().int().positive().max(4294967295),
});
export type ParamVersaoArquivo = z.infer<typeof ParamVersaoArquivo>;

/** :id de uma notificação (notifications.id é BIGINT; o PHP lê com (int)). */
export const ParamIdNotificacao = z.object({
  id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export type ParamIdNotificacao = z.infer<typeof ParamIdNotificacao>;

/**
 * Tipo do aviso (Core\Flash do módulo: success, error, info, warning —
 * M/includes/helpers.php:75). A tela mostra com a mesma cor e ícone do PHP e
 * fecha em 5 s (assets/documentos/app.js:8-18).
 */
export const TipoAviso = z.enum(['sucesso', 'erro', 'info', 'aviso']);
export type TipoAviso = z.infer<typeof TipoAviso>;

/** Resposta de uma ação que só devolve o aviso que o PHP mostraria na tela seguinte. */
export const MensagemResposta = z.object({
  mensagem: z.string(),
  tipo: TipoAviso.default('sucesso'),
});
export type MensagemResposta = z.infer<typeof MensagemResposta>;

/**
 * 422 da gravação: as mensagens de _documents_validate e validate_upload, na
 * ordem do PHP (que as junta com <br> num aviso só). `mensagem` traz as
 * mesmas unidas por quebra de linha, para quem só lê o ErroApi.
 */
export const ErroValidacaoDocumento = ErroApi.extend({
  erros: z.array(z.string()),
});
export type ErroValidacaoDocumento = z.infer<typeof ErroValidacaoDocumento>;

/** Paginação das listas (paginate(): 20 por página, página limitada ao total). */
export const Paginacao = z.object({
  total: z.number().int().nonnegative(),
  pagina: z.number().int().positive(),
  paginas: z.number().int().positive(),
  porPagina: z.number().int().positive(),
});
export type Paginacao = z.infer<typeof Paginacao>;

/**
 * Página pedida, como texto: o PHP lê (int) query('page') e corrige (menor
 * que 1 vira 1; maior que o total vira a última). O servidor aplica a mesma
 * conta (inteiroPhp da Intranet).
 */
export const PaginaPedida = z.string().max(32).default('1');
