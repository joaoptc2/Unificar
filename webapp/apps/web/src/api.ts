/**
 * Cliente da API. Mesma origem, cookie de sessão HttpOnly (o JavaScript não
 * o vê) e o token CSRF da sessão no cabeçalho X-CSRF-TOKEN de todo método
 * que muda estado — o mesmo nome que o PHP aceita (Core\Csrf).
 *
 * O token fica só em memória: chega no login e em cada /auth/me.
 */
import type { z } from 'zod';
import { ErroApi } from '@unificar/shared';

export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export const PREFIXO_API = `${BASE}/api`;

let tokenCsrf = '';
export function definirCsrf(token: string): void {
  tokenCsrf = token;
}

export class ErroDaApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

const SEM_CONEXAO = 'Sem conexão com o servidor. Verifique a rede e tente novamente.';

async function enviar(metodo: string, caminho: string, corpo?: unknown): Promise<Response> {
  const cabecalhos: Record<string, string> = { accept: 'application/json' };
  // FormData (multipart): o navegador põe o content-type com o boundary.
  const multipart = corpo instanceof FormData;
  if (corpo !== undefined && !multipart) cabecalhos['content-type'] = 'application/json';
  if (metodo !== 'GET' && tokenCsrf) cabecalhos['x-csrf-token'] = tokenCsrf;
  try {
    return await fetch(`${PREFIXO_API}${caminho}`, {
      method: metodo,
      headers: cabecalhos,
      credentials: 'same-origin',
      body: corpo === undefined ? null : multipart ? corpo : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroDaApi(0, 'rede', SEM_CONEXAO);
  }
}

async function erroDe(resposta: Response): Promise<ErroDaApi> {
  const json: unknown = await resposta.json().catch(() => null);
  const erro = ErroApi.safeParse(json);
  return new ErroDaApi(
    resposta.status,
    erro.success ? erro.data.erro : 'desconhecido',
    erro.success ? erro.data.mensagem : `Erro ${resposta.status}.`,
  );
}

async function pedir<T>(metodo: string, caminho: string, esquema: z.ZodType<T>, corpo?: unknown): Promise<T> {
  const resposta = await enviar(metodo, caminho, corpo);
  if (!resposta.ok) throw await erroDe(resposta);
  return esquema.parse(await resposta.json());
}

/** Nome do arquivo do Content-Disposition (o filename* em UTF-8 tem preferência, RFC 6266). */
function nomeDoArquivo(disposicao: string | null, reserva: string): string {
  if (!disposicao) return reserva;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposicao);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      /* cai no filename simples */
    }
  }
  return /filename="([^"]+)"/i.exec(disposicao)?.[1] ?? reserva;
}

export const api = {
  get: <T>(caminho: string, esquema: z.ZodType<T>) => pedir('GET', caminho, esquema),
  post: <T>(caminho: string, esquema: z.ZodType<T>, corpo?: unknown) =>
    pedir('POST', caminho, esquema, corpo ?? {}),
  put: <T>(caminho: string, esquema: z.ZodType<T>, corpo: unknown) => pedir('PUT', caminho, esquema, corpo),
  excluir: <T>(caminho: string, esquema: z.ZodType<T>) => pedir('DELETE', caminho, esquema),
  /** Formulário multipart (layouts com imagens): POST para criar, PUT para gravar. */
  formulario: <T>(metodo: 'POST' | 'PUT', caminho: string, esquema: z.ZodType<T>, dados: FormData) =>
    pedir(metodo, caminho, esquema, dados),

  /**
   * Baixa um arquivo (o PDF do servidor) e o entrega ao navegador como
   * download. Um erro da API (fila cheia, tempo esgotado) chega como
   * ErroDaApi com a mensagem pronta, em vez de virar um arquivo .json.
   */
  async baixar(caminho: string, nomeReserva: string, tipoEsperado: string): Promise<void> {
    const resposta = await enviar('GET', caminho);
    if (!resposta.ok) throw await erroDe(resposta);
    const tipo = resposta.headers.get('content-type') ?? '';
    if (!tipo.startsWith(tipoEsperado)) throw new ErroDaApi(resposta.status, 'tipo', 'Resposta inesperada.');
    const blob = await resposta.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nomeDoArquivo(resposta.headers.get('content-disposition'), nomeReserva);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Dá tempo de o navegador começar o download antes de soltar o blob.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  },
};
