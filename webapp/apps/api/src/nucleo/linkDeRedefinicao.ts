/**
 * O e-mail de redefinição de senha SEM o token em claro em lugar nenhum do
 * banco (seg1-02, complemento da XA1).
 *
 * O PHP manda o e-mail na hora (forgot_send → Mailer::send) e só guarda o
 * sha256 do token em password_resets. Um corpo com o link inteiro em
 * mail_queue.body_html (a limpeza o mantém 60 dias) deixaria quem só lê a
 * fila (o usuário do banco, um despejo recente, um SELECT do operador)
 * redefinir a senha enquanto o link vale, e o sha256 de password_resets não
 * protegeria nada. Por isso o link pronto NUNCA é gravado:
 *
 *  - com o Node como executor da fila (settings cron.executor = node, o
 *    estado depois da virada, plano §8.5), a fila guarda o corpo com um
 *    MARCADOR no lugar do link e o token cifrado com a APP_KEY (o mesmo
 *    formato v1: do mail.pass, nucleo/email/segredo.ts) num comentário HTML;
 *    o link só é montado na hora do envio (processarFila), a partir do
 *    APP_URL, e nunca volta para o banco;
 *  - com o PHP como executor (ou a chave ausente, como em
 *    tarefas/executor.ts), o cron do PHP não sabe abrir o corpo guardado e
 *    mandaria o marcador: a mensagem sai NA HORA pelo envio do núcleo
 *    (enviarEmail), como o forgot_send do PHP, e nada da redefinição entra na
 *    fila (correção das correções, seg1-02). Falha do envio: o pedido não é
 *    reenviado, como no PHP (a pessoa pede outro; o link valeria 30 minutos).
 *
 * Retorno ao PHP: uma mensagem guardada (executor Node) ainda pendente no
 * momento da volta sairia pelo cron do PHP com o marcador no lugar do link
 * (o PHP não sabe abri-lo). O link vale 30 minutos: a pessoa pede outro.
 * Registrado na XA30 (docs/porte-administracao.md).
 */
import { Administracao, Nucleo } from '@unificar/shared';
import { cifrarSegredo, revelarSegredo } from './email/segredo';

const A = Administracao;

/** O ref_type das mensagens de redefinição em mail_queue. */
export const REF_REDEFINICAO = 'password_reset';

/** O que fica no corpo guardado no lugar do link. */
export const MARCADOR_LINK_REDEFINICAO = '{{link_redefinicao}}';

const COMENTARIO = /<!--redefinicao:(v1:[A-Za-z0-9+/=]+)-->/;

/** O corpo que vai para a fila: o texto de sempre, o marcador no lugar do link e o token cifrado. */
export function corpoGuardadoDaRedefinicao(token: string, appKey: string): string {
  return (
    A.corpoEmailRecuperacao(MARCADOR_LINK_REDEFINICAO) + `<!--redefinicao:${cifrarSegredo(token, appKey)}-->`
  );
}

/**
 * O Node é o executor da fila (settings cron.executor aparado, minúsculas,
 * igual a `node`)? Ausente conta como PHP, como em tarefas/executor.ts.
 */
export function executorDaFilaEhNode(executor: string | undefined | null): boolean {
  return (executor ?? '').trim().toLowerCase() === Nucleo.EXECUTOR_NODE;
}

/**
 * O corpo com o link pronto, só para o envio NA HORA (executor PHP): nunca é
 * gravado no banco. O mesmo texto do forgot_send do PHP.
 */
export function corpoProntoDaRedefinicao(token: string, appUrl: string): string {
  return A.corpoEmailRecuperacao(A.linkRedefinicao(appUrl, token));
}

/** O corpo foi guardado sem o token em claro (tem o comentário ou o marcador)? */
export function corpoEhGuardado(corpo: string): boolean {
  return COMENTARIO.test(corpo) || corpo.includes(MARCADOR_LINK_REDEFINICAO);
}

/**
 * O corpo pronto para enviar: o token aberto com a APP_KEY, o link montado do
 * APP_URL no lugar do marcador e o comentário retirado. Corpo sem marcador e
 * sem comentário (uma linha gravada antes desta correção) sai como está;
 * marcador sem token legível (APP_KEY trocada) → null: a mensagem não sai.
 * O Node não grava mais corpo com o link pronto; o caminho "sai como está"
 * fica só para uma linha antiga, e o link dela continua valendo uma vez só e
 * por 30 minutos.
 */
export function abrirCorpoDaRedefinicao(guardado: string, appKey: string, appUrl: string): string | null {
  const m = COMENTARIO.exec(guardado);
  if (!m) return guardado.includes(MARCADOR_LINK_REDEFINICAO) ? null : guardado;
  const token = revelarSegredo(m[1]!, appKey);
  if (!A.tokenRedefinicaoValido(token)) return null;
  const link = A.linkRedefinicao(appUrl, token);
  return guardado.replace(m[0], '').split(MARCADOR_LINK_REDEFINICAO).join(link);
}
