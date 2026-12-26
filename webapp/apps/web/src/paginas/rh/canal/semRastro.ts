/**
 * Pedidos ao contexto SEM RASTRO do canal de denúncias
 * ({BASE}/api/sem-rastro/rh/...; docs/porte-rh-parte-c.md §3.3, XR202,
 * XR205, XR208).
 *
 * Fora do cliente comum da API (api.ts) de propósito: aquele manda o cookie
 * da sessão e o token CSRF da sessão — os dois identificam quem pede. Aqui:
 *  - credentials 'omit': o navegador não manda cookie nenhum (o servidor e
 *    o Nginx também os apagam, mas o melhor é não saírem daqui);
 *  - nenhum cabeçalho próprio (nem o X-CSRF-TOKEN): o contexto confere a
 *    origem, como as rotas públicas;
 *  - referrerPolicy 'no-referrer' e cache 'no-store': nada da página nem da
 *    resposta fica em cabeçalho ou cache do navegador.
 * Protocolo e chave vão sempre no corpo (XR205), nunca na URL.
 *
 * O progresso da subida (web2-05) não vem daqui: só o XMLHttpRequest o
 * informa, e ele manda o cookie em todo pedido à mesma origem (o
 * `withCredentials` só vale entre origens). Por isso o canal mostra a barra
 * sem porcentagem; o `sinal` deixa cancelar (XR245).
 */
import type { z } from 'zod';
import { ErroApi } from '@unificar/shared';
import { ENVIO_CANCELADO, ErroDaApi, PREFIXO_API } from '../../../api';

const SEM_CONEXAO = 'Sem conexão com o servidor. Verifique a rede e tente novamente.';

export async function enviarSemRastro<T>(
  caminho: string,
  esquema: z.ZodType<T>,
  corpo: FormData | Record<string, unknown>,
  sinal?: AbortSignal,
): Promise<T> {
  const multipart = corpo instanceof FormData;
  let resposta: Response;
  try {
    resposta = await fetch(`${PREFIXO_API}/sem-rastro/rh${caminho}`, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: multipart
        ? { accept: 'application/json' }
        : { accept: 'application/json', 'content-type': 'application/json' },
      body: multipart ? corpo : JSON.stringify(corpo),
      signal: sinal,
    });
  } catch {
    if (sinal?.aborted) throw new ErroDaApi(0, ENVIO_CANCELADO, 'Envio cancelado.');
    throw new ErroDaApi(0, 'rede', SEM_CONEXAO);
  }
  const texto = await resposta.text().catch(() => '');
  if (sinal?.aborted) throw new ErroDaApi(0, ENVIO_CANCELADO, 'Envio cancelado.');
  let json: unknown;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    json = null;
  }
  if (!resposta.ok) {
    const e = ErroApi.safeParse(json);
    if (e.success) throw new ErroDaApi(resposta.status, e.data.erro, e.data.mensagem);
    // O 413 e o 502 do Nginx chegam em texto ou HTML.
    throw new ErroDaApi(
      resposta.status,
      'desconhecido',
      resposta.status === 413
        ? 'O envio passou do tamanho máximo (6 MB). Escolha um anexo menor.'
        : `Erro ${resposta.status}.`,
    );
  }
  return esquema.parse(json);
}
