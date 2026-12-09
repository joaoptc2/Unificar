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

/**
 * Chamado quando uma consulta ou gravação recebe 401 (a sessão acabou): o
 * main.tsx revalida o /me, e o shell mostra a faixa "Sua sessão terminou"
 * em vez de deixar cada tela num "Erro 401" solto (web-06).
 */
let ao401: () => void = () => undefined;
export function definirAo401(f: () => void): void {
  ao401 = f;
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
  const texto = await resposta.text().catch(() => '');
  let json: unknown = null;
  try {
    json = JSON.parse(texto);
  } catch {
    // não é JSON: o 502/503/504 que o Nginx devolve em text/plain (web-02)
  }
  const erro = ErroApi.safeParse(json);
  if (erro.success) return new ErroDaApi(resposta.status, erro.data.erro, erro.data.mensagem);
  const simples = (resposta.headers.get('content-type') ?? '').startsWith('text/plain') ? texto.trim() : '';
  return new ErroDaApi(
    resposta.status,
    'desconhecido',
    simples && simples.length <= 200 ? simples : `Erro ${resposta.status}.`,
  );
}

/**
 * O token CSRF da aba ficou velho (entrou-se de novo em outra aba depois de a
 * sessão acabar): busca o /me uma vez, que traz o token da sessão nova
 * (web-05). Sem sessão, nada muda.
 */
async function renovarCsrf(): Promise<boolean> {
  try {
    const r = await fetch(`${PREFIXO_API}/auth/me`, { headers: { accept: 'application/json' } });
    if (!r.ok) return false;
    const { csrf } = (await r.json()) as { csrf?: unknown };
    if (typeof csrf !== 'string' || csrf === '') return false;
    definirCsrf(csrf);
    return true;
  } catch {
    return false;
  }
}

async function responder(metodo: string, caminho: string, corpo?: unknown): Promise<Response> {
  let resposta = await enviar(metodo, caminho, corpo);
  if (resposta.status === 403 && metodo !== 'GET') {
    const erro = await erroDe(resposta.clone());
    // Repete UMA vez com o token renovado; um 403 de permissão sai como veio.
    if (erro.codigo === 'csrf' && (await renovarCsrf())) resposta = await enviar(metodo, caminho, corpo);
  }
  if (resposta.status === 401 && !caminho.startsWith('/auth/')) ao401();
  return resposta;
}

async function pedir<T>(metodo: string, caminho: string, esquema: z.ZodType<T>, corpo?: unknown): Promise<T> {
  const resposta = await responder(metodo, caminho, corpo);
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
    const resposta = await responder('GET', caminho);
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
