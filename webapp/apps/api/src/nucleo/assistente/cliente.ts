/**
 * A chamada à API de mensagens do fornecedor (core/src/Assistente.php:236-315;
 * docs/porte-meu-espaco.md MS120–MS122, MS140; DMS7, XMS18).
 *
 * Pelo SDK oficial TypeScript (@anthropic-ai/sdk), com o construtor
 * explícito para nada vir do ambiente do processo:
 *  - `apiKey`: a chave decifrada só na hora da chamada (passada em código, o
 *    SDK não lê ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN nem perfil);
 *  - `baseURL`: o endpoint FIXO da API em produção (ENDPOINT_DA_API); só os
 *    testes passam outro, um servidor falso local, pelo próprio código do
 *    teste (Dependencias.ia) — nunca por variável de ambiente;
 *  - `timeout: 60_000` (milissegundos no SDK; o PHP tem 60 s no total) e
 *    `maxRetries: 0` (uma tentativa, como o PHP);
 *  - `logLevel: 'off'` (em 'debug' o SDK registraria pedido e resposta),
 *    `openTelemetry: false` (sem spans nem cabeçalho de rastreio) e
 *    `webhookKey: null`.
 *
 * O corpo repete o do PHP: model, max_tokens, system em bloco de texto e uma
 * mensagem do usuário — sem amostragem, sem raciocínio configurado, sem
 * esforço e sem modelo de reserva no servidor: a resposta tem de vir do
 * modelo configurado, cujo preço entra no custo (MS127).
 *
 * Nada do texto nem da resposta é registrado aqui: o resultado volta só para
 * quem chamou, e os erros viram os textos do PHP (MS121) mais uma categoria
 * fixa para ia_uso (XMS11).
 */
import Anthropic from '@anthropic-ai/sdk';
import { Meu, trimPhp } from '@unificar/shared';

/** O endpoint da API em produção (o ENDPOINT do Assistente.php, sem o caminho que o SDK põe). */
export const ENDPOINT_DA_API = 'https://api.anthropic.com';

/** Onde a chamada vai. Em produção, sempre o endpoint fixo; os testes trocam pelo servidor falso. */
export interface DestinoIa {
  baseURL: string;
}

export const DESTINO_DE_PRODUCAO: DestinoIa = { baseURL: ENDPOINT_DA_API };

export interface PedidoAoModelo {
  chave: string;
  modelo: string;
  sistema: string;
  texto: string;
  maxTokens: number;
}

export type RespostaDoModelo =
  | { ok: true; texto: string; tokensIn: number; tokensOut: number }
  | {
      ok: false;
      /** O texto da tela (o do PHP; no "recusou" genérico, com a mensagem da API, como o PHP). */
      mensagem: string;
      /** O que vai a ia_uso.erro: o texto do PHP SEM a parte variável da API (XMS11). */
      categoria: string;
      /**
       * O uso cobrado, quando a API respondeu 200 sem texto (recusa, só
       * raciocínio até o max_tokens): o fornecedor cobra esses tokens, e o
       * teto conta o real (revisão 2, seg2-02; XMS40).
       */
      uso?: { tokensIn: number; tokensOut: number };
      /**
       * Não se sabe se houve cobrança (tempo esgotado, conexão caída, corpo
       * 200 ilegível): o teto fica com a reserva do custo máximo (seg2-02).
       */
      incerta?: boolean;
    };

const E = Meu.ERROS_ASSISTENTE;
const MOTIVO_TEMPO = 'tempo esgotado';
const MOTIVO_REDE = 'falha de rede';

function explicarStatus(status: number, mensagemDaApi: string): { mensagem: string; categoria: string } {
  return {
    mensagem: Meu.explicarErroHttp(status, mensagemDaApi),
    categoria: Meu.explicarErroHttp(status, ''),
  };
}

/** Traduz o erro do SDK, do mais específico ao mais geral. */
export function traduzirErro(erro: unknown): { mensagem: string; categoria: string } {
  if (erro instanceof Anthropic.APIConnectionTimeoutError) {
    const m = E.semRede(MOTIVO_TEMPO);
    return { mensagem: m, categoria: m };
  }
  if (erro instanceof Anthropic.APIConnectionError) {
    const m = E.semRede(MOTIVO_REDE);
    return { mensagem: m, categoria: m };
  }
  if (erro instanceof Anthropic.APIError && typeof erro.status === 'number') {
    // O PHP confere o JSON antes do status: corpo que não é JSON → "não é JSON (HTTP n)".
    if (erro.error === undefined || erro.error === null || typeof erro.error !== 'object') {
      const m = E.naoJson(erro.status);
      return { mensagem: m, categoria: m };
    }
    return explicarStatus(erro.status, typeof erro.apiMessage === 'string' ? erro.apiMessage : '');
  }
  // Resposta 200 que não é JSON (o SDK não consegue ler o corpo).
  if (erro instanceof SyntaxError) {
    const m = E.naoJson(200);
    return { mensagem: m, categoria: m };
  }
  const m = E.semRede(MOTIVO_REDE);
  return { mensagem: m, categoria: m };
}

export function criarCliente(chave: string, destino: DestinoIa): Anthropic {
  return new Anthropic({
    apiKey: chave,
    baseURL: destino.baseURL,
    timeout: Meu.TEMPO_LIMITE_MS,
    maxRetries: 0,
    logLevel: 'off',
    openTelemetry: false,
    webhookKey: null,
  });
}

/** Uma chamada; nunca lança. */
export async function chamarModelo(pedido: PedidoAoModelo, destino: DestinoIa): Promise<RespostaDoModelo> {
  let resposta: Anthropic.Message;
  try {
    const cliente = criarCliente(pedido.chave, destino);
    resposta = await cliente.messages.create({
      model: pedido.modelo,
      max_tokens: pedido.maxTokens,
      system: [{ type: 'text', text: pedido.sistema }],
      messages: [{ role: 'user', content: pedido.texto }],
    });
  } catch (erro) {
    // Erro com status da API (401, 429, 500...): a API recusou antes de gerar. Sem status, incerto.
    const incerta = !(erro instanceof Anthropic.APIError && typeof erro.status === 'number');
    return { ok: false, ...traduzirErro(erro), ...(incerta ? { incerta } : {}) };
  }
  // Corpo 200 que não é JSON: o SDK devolve o texto cru (o json_decode do PHP falharia).
  if (typeof resposta !== 'object' || resposta === null) {
    const m = E.naoJson(200);
    return { ok: false, mensagem: m, categoria: m, incerta: true };
  }
  const tokensIn = Number(resposta.usage?.input_tokens ?? 0) || 0;
  const tokensOut = Number(resposta.usage?.output_tokens ?? 0) || 0;
  // A resposta é uma LISTA de blocos; só os de texto interessam (Assistente.php:290-296).
  let texto = '';
  for (const bloco of Array.isArray(resposta.content) ? resposta.content : []) {
    if (bloco.type === 'text') texto += bloco.text ?? '';
  }
  const aparado = trimPhp(texto);
  if (aparado === '') {
    const m = resposta.stop_reason === 'refusal' ? E.recusouResponder : E.respostaVazia;
    // Sem o bloco usage, não se sabe o que foi cobrado: fica a reserva do custo máximo.
    return resposta.usage
      ? { ok: false, mensagem: m, categoria: m, uso: { tokensIn, tokensOut } }
      : { ok: false, mensagem: m, categoria: m, incerta: true };
  }
  return { ok: true, texto: aparado, tokensIn, tokensOut };
}

/** O destino da chamada: o injetado pelo teste ou, em produção, o endpoint fixo. */
export function destinoDe(deps: { ia?: DestinoIa }): DestinoIa {
  return deps.ia ?? DESTINO_DE_PRODUCAO;
}
