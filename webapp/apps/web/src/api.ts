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
 * Quem esta aba mostra (o id do último /me adotado). Web-15: com o mesmo
 * navegador, se a pessoa saiu e OUTRA entrou (em outra aba ou janela), o
 * cookie passa a ser da sessão nova — e adotar o token dela em silêncio
 * gravava o texto da primeira pessoa em nome da segunda (autoria e auditoria
 * erradas). No PHP o mesmo gesto dá 419 e nada é gravado.
 */
let usuarioDaTela: number | null = null;
export function usuarioAtualDaTela(): number | null {
  return usuarioDaTela;
}
export function definirUsuarioDaTela(id: number | null): void {
  usuarioDaTela = id;
}

/** Chamado quando a renovação do token descobre outra pessoa na sessão (o main.tsx revalida o /me). */
let aoOutraPessoa: () => void = () => undefined;
export function definirAoOutraPessoa(f: () => void): void {
  aoOutraPessoa = f;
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
    /** O Retry-After da recusa de lotação (429/503), em segundos; null sem o cabeçalho. */
    readonly esperarSegundos: number | null = null,
  ) {
    super(mensagem);
  }
}

/** Retry-After em segundos (a forma de data HTTP não é usada pela API: fica null). */
function esperaDe(resposta: Response): number | null {
  const v = resposta.headers.get('retry-after');
  return v !== null && /^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : null;
}

const SEM_CONEXAO = 'Sem conexão com o servidor. Verifique a rede e tente novamente.';

/** O envio foi cancelado por quem o fez (AbortController): a tela não mostra erro nem segue adiante. */
export const ENVIO_CANCELADO = 'cancelado';

/** Quanto do corpo já subiu (bytes enviados, total). */
export type AoProgresso = (enviados: number, total: number) => void;

/**
 * web-12: o fetch não informa o progresso da SUBIDA; o XMLHttpRequest
 * informa (upload.onprogress). Usado só no multipart com arquivo, para a
 * tela mostrar a porcentagem de um envio de 50 MB numa rede lenta. Devolve
 * uma Response como a do fetch, para o resto do caminho (o 403 do CSRF, o
 * 401, os erros) ser o mesmo.
 */
function enviarComProgresso(
  metodo: string,
  url: string,
  cabecalhos: Record<string, string>,
  corpo: FormData,
  aoProgresso: AoProgresso,
  sinal?: AbortSignal,
): Promise<Response> {
  return new Promise((resolver, rejeitar) => {
    const xhr = new XMLHttpRequest();
    xhr.open(metodo, url);
    xhr.withCredentials = true;
    for (const [k, v] of Object.entries(cabecalhos)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) aoProgresso(e.loaded, e.total);
    };
    const falhou = () => rejeitar(new Error('rede'));
    xhr.onerror = falhou;
    xhr.ontimeout = falhou;
    xhr.onabort = () => rejeitar(new Error('cancelado'));
    xhr.onload = () => {
      if (xhr.status === 0) return falhou();
      const h = new Headers();
      for (const linha of xhr
        .getAllResponseHeaders()
        .trim()
        .split(/[\r\n]+/)) {
        const i = linha.indexOf(':');
        if (i > 0) h.append(linha.slice(0, i).trim(), linha.slice(i + 1).trim());
      }
      const semCorpo = [204, 205, 304].includes(xhr.status);
      resolver(new Response(semCorpo ? null : xhr.responseText, { status: xhr.status, headers: h }));
    };
    if (sinal) {
      if (sinal.aborted) {
        rejeitar(new Error('cancelado'));
        return;
      }
      sinal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(corpo);
  });
}

async function enviar(
  metodo: string,
  caminho: string,
  corpo?: unknown,
  sinal?: AbortSignal,
  aoProgresso?: AoProgresso,
): Promise<Response> {
  const cabecalhos: Record<string, string> = { accept: 'application/json' };
  // FormData (multipart): o navegador põe o content-type com o boundary.
  const multipart = corpo instanceof FormData;
  if (corpo !== undefined && !multipart) cabecalhos['content-type'] = 'application/json';
  if (metodo !== 'GET' && tokenCsrf) cabecalhos['x-csrf-token'] = tokenCsrf;
  if (multipart && aoProgresso) {
    try {
      return await enviarComProgresso(
        metodo,
        `${PREFIXO_API}${caminho}`,
        cabecalhos,
        corpo,
        aoProgresso,
        sinal,
      );
    } catch {
      if (sinal?.aborted) throw new ErroDaApi(0, ENVIO_CANCELADO, 'Envio cancelado.');
      throw new ErroDaApi(0, 'rede', SEM_CONEXAO);
    }
  }
  try {
    return await fetch(`${PREFIXO_API}${caminho}`, {
      method: metodo,
      headers: cabecalhos,
      credentials: 'same-origin',
      body: corpo === undefined ? null : multipart ? corpo : JSON.stringify(corpo),
      ...(sinal ? { signal: sinal } : {}),
    });
  } catch {
    if (sinal?.aborted) throw new ErroDaApi(0, ENVIO_CANCELADO, 'Envio cancelado.');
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
  if (erro.success)
    return new ErroDaApi(resposta.status, erro.data.erro, erro.data.mensagem, esperaDe(resposta));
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
 * (web-05). Sem sessão, nada muda. Só para a MESMA pessoa (web-15): se a
 * sessão do cookie é de outra, o token dela não serve para gravar o que esta
 * tela tem — o pedido não é repetido e a tela mostra a faixa.
 */
async function renovarCsrf(): Promise<boolean> {
  try {
    const r = await fetch(`${PREFIXO_API}/auth/me`, { headers: { accept: 'application/json' } });
    if (!r.ok) return false;
    const { csrf, usuario } = (await r.json()) as { csrf?: unknown; usuario?: { id?: unknown } };
    if (typeof csrf !== 'string' || csrf === '') return false;
    if (usuarioDaTela !== null && usuario?.id !== usuarioDaTela) {
      aoOutraPessoa();
      return false;
    }
    definirCsrf(csrf);
    return true;
  } catch {
    return false;
  }
}

async function responder(
  metodo: string,
  caminho: string,
  corpo?: unknown,
  sinal?: AbortSignal,
  aoProgresso?: AoProgresso,
): Promise<Response> {
  let resposta = await enviar(metodo, caminho, corpo, sinal, aoProgresso);
  if (resposta.status === 403 && metodo !== 'GET') {
    const erro = await erroDe(resposta.clone());
    // Repete UMA vez com o token renovado; um 403 de permissão sai como veio.
    if (erro.codigo === 'csrf' && (await renovarCsrf()))
      resposta = await enviar(metodo, caminho, corpo, sinal, aoProgresso);
  }
  if (resposta.status === 401 && !caminho.startsWith('/auth/')) ao401();
  return resposta;
}

async function pedir<T>(
  metodo: string,
  caminho: string,
  esquema: z.ZodType<T>,
  corpo?: unknown,
  sinal?: AbortSignal,
  aoProgresso?: AoProgresso,
): Promise<T> {
  const resposta = await responder(metodo, caminho, corpo, sinal, aoProgresso);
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

/**
 * Um pedido que precisa sair mesmo com a página fechando (o status
 * "offline" do chat ao sair da tela, XC11): fetch com keepalive e o
 * cabeçalho do CSRF — o sendBeacon do PHP não manda cabeçalho. Sem resposta
 * e sem erro: quem fecha a página não espera.
 */
export function enviarAoSair(metodo: 'POST' | 'PUT', caminho: string, corpo: unknown): void {
  try {
    void fetch(`${PREFIXO_API}${caminho}`, {
      method: metodo,
      keepalive: true,
      credentials: 'same-origin',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...(tokenCsrf ? { 'x-csrf-token': tokenCsrf } : {}),
      },
      body: JSON.stringify(corpo),
    }).catch(() => undefined);
  } catch {
    // a página já está indo embora
  }
}

export const api = {
  get: <T>(caminho: string, esquema: z.ZodType<T>) => pedir('GET', caminho, esquema),
  /** POST; com `sinal`, o pedido (e a repetição com o token renovado) para quando a consulta é cancelada. */
  post: <T>(caminho: string, esquema: z.ZodType<T>, corpo?: unknown, sinal?: AbortSignal) =>
    pedir('POST', caminho, esquema, corpo ?? {}, sinal),
  put: <T>(caminho: string, esquema: z.ZodType<T>, corpo: unknown) => pedir('PUT', caminho, esquema, corpo),
  /**
   * DELETE; o corpo é opcional e vai em JSON (a exclusão física do quadro pede
   * `{confirmar: true}`, XPL17; a segunda confirmação da exclusão na Enfermagem, PE3;
   * a confirmação com a contagem da Manutenção, DM108).
   */
  excluir: <T>(caminho: string, esquema: z.ZodType<T>, corpo?: unknown) =>
    pedir('DELETE', caminho, esquema, corpo),
  /**
   * Formulário multipart (layouts com imagens, documentos com arquivo): POST
   * para criar, PUT para gravar. Com `sinal`, o envio para quando a tela o
   * cancela (web-01: sair do formulário no meio do envio). Com
   * `aoProgresso`, informa quanto do corpo já subiu (web-12).
   */
  formulario: <T>(
    metodo: 'POST' | 'PUT',
    caminho: string,
    esquema: z.ZodType<T>,
    dados: FormData,
    opcoes: { sinal?: AbortSignal; aoProgresso?: AoProgresso } = {},
  ) => pedir(metodo, caminho, esquema, dados, opcoes.sinal, opcoes.aoProgresso),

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
