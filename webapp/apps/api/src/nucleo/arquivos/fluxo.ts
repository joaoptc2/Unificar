/**
 * Envio de arquivo em FLUXO (docs/porte-nucleo.md §3.3; tirado de
 * modulos/documentos/arquivos.ts sem mudar o comportamento de Documentos):
 * o arquivo vai direto para um temporário na própria pasta de destino,
 * contando bytes, com contrapressão; nada do arquivo fica na memória. O teto
 * do arquivo vem do parser (as opções do @fastify/multipart registradas pela
 * rota com o perfil, `opcoesDoMultipart`) e o do pedido inteiro, do
 * Content-Length (`pedidoGrandeDemais`) ou da contagem no fluxo
 * (`contarBytesDoPedido`): todo limite do PHP que "derruba só o pedido" vira
 * teto explícito aqui.
 *
 * Nenhuma linha daqui grava em log o nome do arquivo enviado, o conteúdo ou
 * o caminho (LGPD).
 */
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { chmod, mkdir, stat, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyRequest } from 'fastify';
import { erroDoParserMultipart, pedidoInterrompidoPeloCliente } from '../pedidoInterrompido';
import { nomeComoOPhp } from './nomes';

export class PedidoRecusado extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

/**
 * v3-lgpd_logs-02: o cliente fechou a conexão no meio do envio (Cancelar,
 * sair da tela, rede caiu). Não é erro do servidor: a rota registra em info,
 * sem stack, e a resposta (400) não chega a ninguém.
 */
export class EnvioInterrompido extends PedidoRecusado {
  constructor() {
    super(400, 'interrompido', 'Requisição inválida.');
  }
}

/** Apaga sem reclamar (o temporário de um envio que não terminou). */
export async function apagarSemErro(caminho: string | null | undefined): Promise<void> {
  if (!caminho) return;
  try {
    await unlink(caminho);
  } catch {
    // já não existe
  }
}

/**
 * Cria a pasta de destino (e as mães que faltarem) com leitura e gravação
 * para o grupo, qualquer que seja a umask do processo. No VPS as pastas de
 * uploads são divididas com o PHP-FPM por um grupo comum (deploy/vps/
 * permissoes.sh: 3770, setgid e sticky): com a UMask 0022 da unit, o
 * mkdir(0o770) deixaria a pasta nova em 2750 e o PHP não conseguiria gravar
 * nela até o próximo unificar-permissoes. Cada pasta criada aqui recebe 0770
 * mais o setgid e o sticky da mãe (fora do VPS a mãe não tem esses bits, e
 * fica 0770).
 */
export async function criarPastaCompartilhada(pasta: string): Promise<void> {
  const primeira = await mkdir(pasta, { recursive: true, mode: 0o770 });
  if (primeira === undefined) return;
  const criadas: string[] = [];
  for (let p = pasta; ; p = dirname(p)) {
    criadas.unshift(p);
    if (p === primeira || dirname(p) === p) break;
  }
  for (const p of criadas) {
    const bitsDaMae = (await stat(dirname(p))).mode & 0o3000;
    await chmod(p, 0o770 | bitsDaMae);
  }
}

export interface ArquivoRecebido {
  /** O nome como o PHP o vê ($_FILES[...]['name']). */
  nome: string;
  /** O Content-Type que o navegador mandou (o mime_type de reserva do PHP). */
  tipoDoNavegador: string;
  /** O temporário na pasta de destino. */
  temporario: string;
  bytes: number;
}

export interface FormularioRecebido {
  campos: Record<string, string>;
  /** null: não veio arquivo, veio sem nome (nada escolhido) ou passou do teto (descartado). */
  arquivo: ArquivoRecebido | null;
  /** O arquivo passou do teto do perfil e foi descartado (o UPLOAD_ERR_INI_SIZE do PHP). */
  descartado: boolean;
  /** Campos que chegaram cortados (passaram do teto por campo). */
  cortados: Set<string>;
}

export interface OpcoesDoFormulario {
  /** Nome da parte de arquivo aceita (as outras partes de arquivo são lidas e jogadas fora). */
  campoArquivo: string;
  /** Campos de texto aceitos (o resto é ignorado, como campos a mais no POST do PHP). */
  camposAceitos: ReadonlySet<string>;
  /** Textos das recusas do módulo. */
  mensagens: { semPasta: string; pedidoGrande: string };
  /**
   * Chamado a cada campo aceito, antes da parte seguinte: enquanto ele
   * espera, o resto do corpo não é lido (a vaga do texto grande, carga-02).
   */
  aoCampo?: (nome: string, valor: string) => Promise<void>;
}

/** Sumidouro para a parte de arquivo sem nome (nada escolhido no formulário). */
const paraNada = () =>
  new Writable({
    write(_c, _e, feito) {
      feito();
    },
  });

/**
 * Lê o multipart: os campos para a memória (cada um até o teto do parser), o
 * arquivo para um temporário em `pasta`, criado com 'wx' (nunca sobrescreve)
 * e contrapressão. Em qualquer erro o temporário é apagado antes de a
 * exceção sair daqui.
 */
export async function lerFormularioEmFluxo(
  req: FastifyRequest,
  pasta: string | null,
  opcoes: OpcoesDoFormulario,
): Promise<FormularioRecebido> {
  const campos: Record<string, string> = {};
  const cortados = new Set<string>();
  let arquivo: ArquivoRecebido | null = null;
  let descartado = false;
  let temporario: string | null = null;
  try {
    for await (const parte of req.parts()) {
      if (parte.type === 'file') {
        const nome = nomeComoOPhp(parte.filename ?? '');
        if (parte.fieldname !== opcoes.campoArquivo || nome === '' || arquivo || descartado) {
          // Campo de arquivo vazio (nada escolhido) = UPLOAD_ERR_NO_FILE no PHP.
          await pipeline(parte.file, paraNada());
          continue;
        }
        if (!pasta) throw new PedidoRecusado(500, 'sem_pasta', opcoes.mensagens.semPasta);
        await criarPastaCompartilhada(pasta);
        temporario = join(pasta, `.envio-${randomBytes(8).toString('hex')}.part`);
        const destino = createWriteStream(temporario, { flags: 'wx', mode: 0o640 });
        await pipeline(parte.file, destino);
        if (parte.file.truncated) {
          // Acima do teto do perfil: o PHP recebe o erro 1 e ignora o arquivo (D67, PD7).
          await apagarSemErro(temporario);
          temporario = null;
          descartado = true;
          continue;
        }
        arquivo = { nome, tipoDoNavegador: parte.mimetype, temporario, bytes: destino.bytesWritten };
      } else {
        const nome = parte.fieldname;
        if (!opcoes.camposAceitos.has(nome)) continue;
        if (parte.valueTruncated) cortados.add(nome);
        campos[nome] = typeof parte.value === 'string' ? parte.value : String(parte.value);
        if (opcoes.aoCampo) await opcoes.aoCampo(nome, campos[nome]);
      }
    }
  } catch (e) {
    await apagarSemErro(temporario);
    if (e instanceof PedidoRecusado) throw e;
    const codigo = (e as { code?: string }).code;
    if (codigo === 'FST_PARTS_LIMIT' || codigo === 'FST_FILES_LIMIT' || codigo === 'FST_FIELDS_LIMIT') {
      throw new PedidoRecusado(413, 'grande', opcoes.mensagens.pedidoGrande);
    }
    // v3-lgpd_logs-02: corpo malformado é recusa do cliente; envio cortado
    // pelo cliente é o fim do pedido — nenhum dos dois é "erro não tratado".
    if (pedidoInterrompidoPeloCliente(req, e)) throw new EnvioInterrompido();
    if (erroDoParserMultipart(e)) throw new PedidoRecusado(400, 'requisicao', 'Requisição inválida.');
    throw e;
  }
  return { campos, arquivo, descartado, cortados };
}

/** O pedido inteiro passa do teto do perfil? (pelo Content-Length; o post_max_size do PHP). */
export function pedidoGrandeDemais(req: FastifyRequest, tetoBytes: number): boolean {
  const declarado = Number(req.headers['content-length']);
  return Number.isFinite(declarado) && declarado > tetoBytes;
}

/**
 * Sem Content-Length (corpo em partes), os bytes são contados no fluxo; acima
 * do teto a conexão é encerrada (o navegador e o Nginx sempre mandam o
 * Content-Length, que é recusado com 413 antes de ler o corpo).
 */
export function contarBytesDoPedido(req: FastifyRequest, tetoBytes: number): void {
  if (req.headers['content-length'] !== undefined) return;
  let total = 0;
  req.raw.on('data', (pedaco: Buffer) => {
    total += pedaco.length;
    if (total > tetoBytes) req.raw.destroy();
  });
}
