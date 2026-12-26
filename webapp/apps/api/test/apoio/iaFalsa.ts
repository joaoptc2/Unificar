/**
 * Servidor falso da API de mensagens do fornecedor (só para os testes do
 * Assistente; docs/porte-meu-espaco.md MS140, XMS18). Escuta em 127.0.0.1
 * numa porta livre, guarda cada pedido (método, caminho, cabeçalhos e corpo
 * JSON) e responde com o que o teste programar. Nunca fala com a rede de
 * fora; os modelos são fictícios (modelo-teste-a, modelo-teste-b).
 */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface PedidoRecebido {
  metodo: string;
  caminho: string;
  cabecalhos: IncomingHttpHeaders;
  corpo: unknown;
}

export interface RespostaFalsa {
  status?: number;
  /** Objeto vira JSON; string sai como veio (para o caso "não é JSON"). */
  corpo: unknown;
  /** Atraso antes de responder (ms). */
  atraso?: number;
}

export type Programa = (p: PedidoRecebido, n: number) => RespostaFalsa | Promise<RespostaFalsa>;

/** A resposta de sucesso do formato da API, com os blocos e o uso pedidos. */
export function mensagemOk(
  texto: string | null,
  uso = { input_tokens: 10, output_tokens: 5 },
  stopReason = 'end_turn',
  blocosAntes: unknown[] = [],
): unknown {
  return {
    id: 'msg_teste',
    type: 'message',
    role: 'assistant',
    model: 'modelo-teste-a',
    content: [...blocosAntes, ...(texto === null ? [] : [{ type: 'text', text: texto }])],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { ...uso, cache_creation_input_tokens: null, cache_read_input_tokens: null },
  };
}

export function erroDaApi(status: number, tipo: string, mensagem: string): RespostaFalsa {
  return { status, corpo: { type: 'error', error: { type: tipo, message: mensagem } } };
}

export class IaFalsa {
  readonly pedidos: PedidoRecebido[] = [];
  programa: Programa = () => ({ corpo: mensagemOk('- tarefa um\n- tarefa dois') });

  private constructor(private readonly servidor: Server) {}

  get baseURL(): string {
    const a = this.servidor.address() as AddressInfo;
    return `http://127.0.0.1:${a.port}`;
  }

  static async iniciar(): Promise<IaFalsa> {
    let falsa: IaFalsa | null = null;
    const servidor = createServer((req, res) => {
      const partes: Buffer[] = [];
      req.on('data', (c: Buffer) => partes.push(c));
      req.on('end', () => {
        void (async () => {
          const bruto = Buffer.concat(partes).toString('utf8');
          let corpo: unknown = bruto;
          try {
            corpo = JSON.parse(bruto);
          } catch {
            /* corpo não JSON fica como texto */
          }
          const pedido: PedidoRecebido = {
            metodo: req.method ?? '',
            caminho: req.url ?? '',
            cabecalhos: req.headers,
            corpo,
          };
          falsa!.pedidos.push(pedido);
          const r = await falsa!.programa(pedido, falsa!.pedidos.length);
          if (r.atraso) await new Promise((ok) => setTimeout(ok, r.atraso));
          const texto = typeof r.corpo === 'string' ? r.corpo : JSON.stringify(r.corpo);
          res.writeHead(r.status ?? 200, {
            'content-type': typeof r.corpo === 'string' ? 'text/html' : 'application/json',
            'request-id': 'req_teste',
          });
          res.end(texto);
        })();
      });
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    falsa = new IaFalsa(servidor);
    return falsa;
  }

  async parar(): Promise<void> {
    this.servidor.closeAllConnections();
    await new Promise<void>((ok) => this.servidor.close(() => ok()));
  }
}
