/**
 * Arquivos dos documentos — porte de validate_upload, save_upload e
 * stream_download (modules/documentos/includes/security.php:83-199) com os
 * tetos que o processo único do Node exige (docs/porte-documentos.md, §6).
 * Desde a etapa 1 da migração total, o envio em fluxo, o MIME real, a
 * gravação atômica e o download moram no serviço de arquivos do núcleo
 * (nucleo/arquivos/, perfil `documentos`); aqui ficam a pasta da unidade, a
 * conferência das pastas e as funções com os nomes e as assinaturas que as
 * rotas e os testes de Documentos já usavam — o comportamento é o mesmo.
 *
 *  - Envio em FLUXO: o arquivo vai direto para um temporário na própria
 *    pasta de destino, contando bytes; nada do arquivo fica na memória. O
 *    arquivo acima de 50 MiB é descartado como no PHP (o upload_max_filesize
 *    da produção: D67, PD7) e o pedido acima de 55 MiB (o post_max_size)
 *    recebe 413 (X7).
 *  - Extensão e MIME real conferidos SEPARADAMENTE, como no PHP (D66). O
 *    MIME vem do libmagic compilado em WebAssembly (wasmagic, X15), sobre os
 *    mesmos 7 MiB iniciais que o libmagic do PHP examina.
 *  - Nome no formato do uniqid('doc_', true) do PHP, na MESMA pasta
 *    (uploads/documentos/hospital_<unidade>): um lado baixa o arquivo que o
 *    outro gravou.
 *  - Download com o caminho conferido (sem "..", sem link para fora), o
 *    nome no Content-Disposition seguro (X8) e o envio em fluxo.
 *
 * Nenhuma linha daqui grava o nome do arquivo enviado, o conteúdo ou o
 * caminho em log (LGPD): só o id do documento e o tamanho.
 */
import { randomBytes } from 'node:crypto';
import { lstat, open, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Documentos } from '@unificar/shared';
import type { Config } from '../../config';
import {
  PERFIL_DOCUMENTOS,
  apagarSemErro,
  caminhoDoToken,
  contarBytesDoPedido as contarBytesDoPedidoComTeto,
  criarPastaCompartilhada,
  enviarArquivoDoDisco,
  extensaoComoOPhp,
  gravarAtomico,
  lerFormularioEmFluxo as lerFormularioDoNucleo,
  nomeDosDocumentos,
  pedidoGrandeDemais as pedidoGrandeDemaisComTeto,
  raizesDaConfig,
  type ArquivoRecebido,
  type FormularioRecebido,
} from '../../nucleo/arquivos';

export {
  EnvioInterrompido,
  PedidoRecusado,
  apagarSemErro,
  basenamePhp,
  detectorCarregado,
  disposicaoDoArquivo,
  extensaoComoOPhp,
  mimeReal,
  nomeComoOPhp,
  tipoParaEnvio,
  type ArquivoRecebido,
  type FormularioRecebido,
} from '../../nucleo/arquivos';

const { UPLOAD_DOCUMENTOS, MENSAGENS_DOCUMENTOS: M } = Documentos;

/** Nome da parte de arquivo e dos campos de texto aceitos no multipart (o resto é ignorado). */
export const CAMPO_ARQUIVO = Documentos.CAMPO_ARQUIVO_DOCUMENTO;

// ---------------------------------------------------------------------------
// Pastas
// ---------------------------------------------------------------------------

/** DOC_UPLOADS_PATH (includes/config.php:30-32): <UPLOADS_DIR>/documentos. */
export function raizDosDocumentos(config: Config): string | null {
  return config.UPLOADS_DIR ? join(config.UPLOADS_DIR, 'documentos') : null;
}

/** A pasta da unidade: <UPLOADS_DIR>/documentos/hospital_<id>. */
export function pastaDaUnidade(config: Config, hospital: number): string | null {
  const raiz = raizDosDocumentos(config);
  return raiz ? join(raiz, `hospital_${Math.trunc(hospital)}`) : null;
}

/**
 * Cria a pasta da unidade (e a documentos/, se faltar) com leitura e
 * gravação para o grupo, qualquer que seja a umask do processo — a regra do
 * serviço de arquivos do núcleo (criarPastaCompartilhada): no VPS a pasta é
 * dividida com o PHP-FPM por um grupo comum (3770, setgid e sticky).
 */
export const criarPastaDaUnidade = criarPastaCompartilhada;

export type ConferenciaDasPastas =
  { ok: true; pastas: number } | { ok: false; erro: 'sem_pasta' | 'sem_gravacao'; pasta?: string };

/**
 * A API consegue gravar onde os arquivos dos documentos vão? Cria e apaga um
 * temporário (".saude-<hex>.part", como os do envio) em documentos/ e em
 * cada documentos/hospital_<id> que já existe. É a conferência que o
 * publicar.sh e o smoke-test fazem depois de cada publicação
 * (/app/api/healthz/documentos, só pelo loopback): no VPS a pasta é dividida
 * com o PHP-FPM por um grupo comum e a unit só libera a gravação nela —
 * grupo, setgid, ReadWritePaths ou uma pasta de unidade criada pelo PHP com
 * 0755 só apareceriam no primeiro envio de alguém. Não diz caminho absoluto
 * nem nome de arquivo de documento.
 */
export async function conferirPastasDosDocumentos(config: Config): Promise<ConferenciaDasPastas> {
  const raiz = raizDosDocumentos(config);
  if (!raiz) return { ok: false, erro: 'sem_pasta' };
  let nomes: string[];
  try {
    if (!(await lstat(raiz)).isDirectory()) return { ok: false, erro: 'sem_pasta' };
    nomes = await readdir(raiz);
  } catch {
    return { ok: false, erro: 'sem_pasta' };
  }
  const pastas = ['', ...nomes.filter((n) => /^hospital_\d+$/.test(n)).sort()];
  let conferidas = 0;
  for (const p of pastas) {
    const dir = p ? join(raiz, p) : raiz;
    if (p && !(await lstat(dir)).isDirectory()) continue;
    const temporario = join(dir, `.saude-${randomBytes(8).toString('hex')}.part`);
    try {
      const fh = await open(temporario, 'wx', 0o640);
      await fh.close();
      await unlink(temporario);
    } catch {
      await apagarSemErro(temporario);
      return { ok: false, erro: 'sem_gravacao', pasta: p ? `documentos/${p}` : 'documentos' };
    }
    conferidas++;
  }
  return { ok: true, pastas: conferidas };
}

/**
 * uniqid('doc_', true) + '.' + extensão — o nome no disco do perfil
 * `documentos` do núcleo (nucleo/arquivos/nomes.ts).
 */
export const nomeNoDisco = nomeDosDocumentos;

// ---------------------------------------------------------------------------
// Leitura do multipart em fluxo
// ---------------------------------------------------------------------------

/**
 * Lê o multipart de um documento (o fluxo do núcleo com o campo `arquivo` e
 * as mensagens de Documentos): os campos para a memória, o arquivo para um
 * temporário em `pasta`. `aoCampo` é chamado a cada campo aceito, antes da
 * parte seguinte (a vaga do texto grande, carga-02).
 */
export function lerFormularioEmFluxo(
  req: FastifyRequest,
  pasta: string | null,
  camposAceitos: ReadonlySet<string>,
  aoCampo?: (nome: string, valor: string) => Promise<void>,
): Promise<FormularioRecebido> {
  return lerFormularioDoNucleo(req, pasta, {
    campoArquivo: CAMPO_ARQUIVO,
    camposAceitos,
    mensagens: { semPasta: M.erroSalvarArquivo, pedidoGrande: M.pedidoGrande },
    ...(aoCampo ? { aoCampo } : {}),
  });
}

// ---------------------------------------------------------------------------
// validate_upload e save_upload
// ---------------------------------------------------------------------------

/**
 * validate_upload (D66): extensão e MIME real conferidos separadamente pelo
 * perfil `documentos` do núcleo. Devolve os erros e o MIME detectado.
 */
export async function validarArquivo(a: ArquivoRecebido): Promise<{ erros: string[]; mime: string }> {
  const { erros, mime } = await PERFIL_DOCUMENTOS.validar(a);
  return { erros, mime };
}

export interface ArquivoGravado {
  /** file_name: o nome original como veio. */
  nomeOriginal: string;
  /** file_path: só o nome salvo. */
  nomeSalvo: string;
  /** O caminho completo (para apagar se a gravação no banco falhar). */
  caminho: string;
  bytes: number;
  extensao: string;
  mime: string;
}

/**
 * save_upload (D68): o temporário vira o nome definitivo na mesma pasta pela
 * gravação atômica do núcleo. mime_type = o detectado, ou o do navegador se
 * o detector não disse nada.
 */
export async function gravarArquivo(
  pasta: string,
  a: ArquivoRecebido,
  mime: string,
): Promise<ArquivoGravado> {
  const extensao = extensaoComoOPhp(a.nome);
  const { nome, caminho } = await gravarAtomico(pasta, a.temporario, () => nomeNoDisco(extensao));
  return {
    nomeOriginal: a.nome,
    nomeSalvo: nome,
    caminho,
    bytes: a.bytes,
    extensao,
    mime: mime || a.tipoDoNavegador,
  };
}

// ---------------------------------------------------------------------------
// stream_download (D70, X8)
// ---------------------------------------------------------------------------

/**
 * Envia o arquivo de um documento (ou de uma versão): pasta da unidade da
 * sessão + basename(file_path), que precisa ser um nome simples
 * ([A-Za-z0-9_.-], sem começar por ponto: nenhum temporário de envio sai
 * daqui) e, pelo caminho canônico, um arquivo comum dentro de
 * uploads/documentos (um link para fora é recusado, como o realpath do
 * PHP). Falta → 404 em texto puro com o texto do PHP.
 */
export async function enviarArquivo(
  reply: FastifyReply,
  config: Config,
  hospital: number,
  arquivo: { caminhoGravado: string; nome: string; mime: string | null },
): Promise<FastifyReply> {
  const real = await caminhoDoToken(PERFIL_DOCUMENTOS, raizesDaConfig(config), arquivo.caminhoGravado, {
    unidade: hospital,
  });
  if (!real) return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoNaoEncontrado);
  return enviarArquivoDoDisco(reply, real, {
    nome: arquivo.nome,
    mime: arquivo.mime,
    disposicao: 'attachment',
    naoAcessivel: M.arquivoNaoAcessivel,
  });
}

/** O pedido inteiro passa do post_max_size? (pelo Content-Length; X7). */
export function pedidoGrandeDemais(req: FastifyRequest): boolean {
  return pedidoGrandeDemaisComTeto(req, UPLOAD_DOCUMENTOS.bytesMaxPedido);
}

/**
 * Sem Content-Length (corpo em partes), os bytes são contados no fluxo; acima
 * do teto a conexão é encerrada (o navegador e o Nginx sempre mandam o
 * Content-Length, que é recusado com 413 antes de ler o corpo).
 */
export function contarBytesDoPedido(req: FastifyRequest): void {
  contarBytesDoPedidoComTeto(req, UPLOAD_DOCUMENTOS.bytesMaxPedido);
}
