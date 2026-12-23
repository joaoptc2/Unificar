/**
 * O e-mail de redefinição de senha na fila SEM o token em claro (seg1-02,
 * complemento da XA1).
 *
 * O PHP manda o e-mail na hora e só guarda o sha256 do token em
 * password_resets. Pela fila do núcleo, o corpo fica em mail_queue.body_html
 * (a limpeza o mantém 60 dias): com o link inteiro ali, quem só lê a fila (o
 * usuário do banco, um despejo recente, um SELECT do operador) redefinia a
 * senha enquanto o link valia, e o sha256 de password_resets não protegia
 * nada. Agora a fila guarda o corpo com um MARCADOR no lugar do link e o token
 * cifrado com a APP_KEY (o mesmo formato v1: do mail.pass, nucleo/email/
 * segredo.ts) num comentário HTML; o link só é montado na hora do envio
 * (processarFila), a partir do APP_URL, e nunca volta para o banco.
 *
 * Quem manda a fila decide o formato (settings cron.executor, plano §8.5):
 * só o Node sabe abrir o corpo guardado, então ele vale quando o executor é o
 * Node. Enquanto o executor é o PHP (o padrão até a virada), o cron do PHP
 * manda o corpo como está: vai o corpo de sempre, com o link pronto — o
 * token vale 30 minutos e uma vez só, e a troca de senha, de e-mail e a
 * desativação o derrubam (seg1-01). O Node manda esse corpo também como está,
 * sem conferir o pedido, como o PHP faria (a troca do executor no meio não
 * muda o que sai).
 *
 * Retorno ao PHP: uma mensagem guardada (executor Node) ainda pendente no
 * momento da volta sairia pelo cron do PHP com o marcador no lugar do link
 * (o PHP não sabe abri-lo). O link vale 30 minutos: a pessoa pede outro.
 * Registrado na XA30 (docs/porte-administracao.md, revisão rodada 1).
 */
import { Administracao, Nucleo } from '@unificar/shared';
import type { Config } from '../config';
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
 * O corpo que vai para a fila conforme o executor (settings cron.executor):
 * guardado (sem o token em claro) com o Node; com o link pronto com o PHP
 * (ausente conta como PHP, como em tarefas/executor.ts).
 */
export function corpoDaRedefinicaoParaAFila(
  token: string,
  config: Pick<Config, 'APP_KEY' | 'APP_URL'>,
  executor: string | undefined,
): string {
  if ((executor ?? '').trim().toLowerCase() === Nucleo.EXECUTOR_NODE)
    return corpoGuardadoDaRedefinicao(token, config.APP_KEY);
  return A.corpoEmailRecuperacao(A.linkRedefinicao(config.APP_URL, token));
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
 */
export function abrirCorpoDaRedefinicao(guardado: string, appKey: string, appUrl: string): string | null {
  const m = COMENTARIO.exec(guardado);
  if (!m) return guardado.includes(MARCADOR_LINK_REDEFINICAO) ? null : guardado;
  const token = revelarSegredo(m[1]!, appKey);
  if (!A.tokenRedefinicaoValido(token)) return null;
  const link = A.linkRedefinicao(appUrl, token);
  return guardado.replace(m[0], '').split(MARCADOR_LINK_REDEFINICAO).join(link);
}
