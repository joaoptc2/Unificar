/**
 * Arquivos dos documentos — porte de validate_upload, save_upload e
 * stream_download (modules/documentos/includes/security.php:83-199) com os
 * tetos que o processo único do Node exige (docs/porte-documentos.md, §6).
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
import { randomBytes, randomInt } from 'node:crypto';
import { constants as fsConstants, createWriteStream } from 'node:fs';
import { chmod, copyFile, link, lstat, mkdir, open, readdir, realpath, stat, unlink } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Documentos } from '@unificar/shared';
import type { Config } from '../../config';
import { erroDoParserMultipart, pedidoInterrompidoPeloCliente } from '../../nucleo/pedidoInterrompido';

const { TIPOS_ARQUIVO_DOCUMENTO, UPLOAD_DOCUMENTOS, MENSAGENS_DOCUMENTOS: M } = Documentos;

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
 * gravação para o grupo, qualquer que seja a umask do processo. No VPS a
 * pasta é dividida com o PHP-FPM por um grupo comum (deploy/vps/permissoes.sh:
 * documentos/ 3770, setgid e sticky): com a UMask 0022 da unit, o
 * mkdir(0o770) deixaria a pasta nova em 2750 e o PHP não conseguiria gravar
 * nela até o próximo unificar-permissoes. Cada pasta criada aqui recebe
 * 0770 mais o setgid e o sticky da mãe (fora do VPS a mãe não tem esses
 * bits, e fica 0770).
 */
export async function criarPastaDaUnidade(pasta: string): Promise<void> {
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

// ---------------------------------------------------------------------------
// Nome e extensão como o PHP os vê
// ---------------------------------------------------------------------------

/**
 * O $_FILES['...']['name'] do PHP: o PHP tira tudo até a última barra
 * ("/" ou "\") do nome que o navegador mandou (php_ap_basename, rfc1867.c).
 */
export function nomeComoOPhp(nome: string): string {
  const i = Math.max(nome.lastIndexOf('/'), nome.lastIndexOf('\\'));
  return i >= 0 ? nome.slice(i + 1) : nome;
}

/** basename() do PHP (separador "/"; barras do fim ignoradas). */
export function basenamePhp(caminho: string): string {
  const semBarraFinal = caminho.replace(/\/+$/, '');
  const i = semBarraFinal.lastIndexOf('/');
  return i >= 0 ? semBarraFinal.slice(i + 1) : semBarraFinal;
}

/**
 * strtolower(pathinfo($nome, PATHINFO_EXTENSION)): o trecho depois do último
 * ponto do nome base (sem ponto, ''); minúsculas só no ASCII (PHP 8.2+).
 */
export function extensaoComoOPhp(nome: string): string {
  const base = basenamePhp(nome);
  const i = base.lastIndexOf('.');
  if (i < 0) return '';
  return base.slice(i + 1).replace(/[A-Z]+/g, (m) => m.toLowerCase());
}

/**
 * uniqid('doc_', true) + '.' + extensão: "doc_" + 8 hexadecimais dos
 * segundos + 5 dos microssegundos + um dígito, ".", 8 dígitos (o lcg do
 * PHP; aqui sorteados com crypto) — ex.: doc_6b1b4481708519.70097697.pdf.
 */
export function nomeNoDisco(extensao: string, agoraMs = Date.now()): string {
  const seg = Math.floor(agoraMs / 1000);
  const usec = (agoraMs % 1000) * 1000 + randomInt(1000);
  const hex = `${seg.toString(16).padStart(8, '0')}${usec.toString(16).padStart(5, '0')}`;
  const lcg = `${randomInt(10)}.${String(randomInt(100_000_000)).padStart(8, '0')}`;
  return `doc_${hex}${lcg}.${extensao}`;
}

// ---------------------------------------------------------------------------
// Detector de MIME (libmagic em WebAssembly)
// ---------------------------------------------------------------------------

interface Detector {
  detect(buf: Uint8Array): string;
}
let detector: Promise<Detector> | null = null;
let fila: Promise<unknown> = Promise.resolve();

/** Carregado no primeiro envio (≈ 46 MB de memória, medido), um por processo. */
function carregarDetector(): Promise<Detector> {
  detector ??= import('wasmagic').then((m) => m.WASMagic.create());
  return detector;
}

/**
 * finfo_file($arquivo, FILEINFO_MIME_TYPE): os primeiros 7 MiB (o
 * FILE_BYTES_MAX do libmagic) pelo detector. Um pedido de cada vez: no
 * máximo um bloco de 7 MiB na memória, por mais envios que cheguem juntos.
 */
export function mimeReal(caminho: string): Promise<string> {
  const tarefa = fila.then(async () => {
    const d = await carregarDetector();
    const arq = await open(caminho, 'r');
    try {
      const { size } = await arq.stat();
      const n = Math.min(size, UPLOAD_DOCUMENTOS.bytesExaminados);
      const { buffer, bytesRead } = await arq.read(Buffer.alloc(n), 0, n, 0);
      return d.detect(buffer.subarray(0, bytesRead));
    } finally {
      await arq.close();
    }
  });
  fila = tarefa.catch(() => undefined);
  return tarefa;
}

// ---------------------------------------------------------------------------
// Leitura do multipart em fluxo
// ---------------------------------------------------------------------------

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
  /** null: não veio arquivo, veio sem nome (nada escolhido) ou passou de 50 MiB (descartado, PD7). */
  arquivo: ArquivoRecebido | null;
  /** O arquivo passou de 50 MiB e foi descartado. */
  descartado: boolean;
  /** Campos que chegaram cortados (passaram do teto por campo). */
  cortados: Set<string>;
}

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

/** Sumidouro para a parte de arquivo sem nome (nada escolhido no formulário). */
const paraNada = () =>
  new Writable({
    write(_c, _e, feito) {
      feito();
    },
  });

/**
 * Lê o multipart de um documento: os campos para a memória (cada um até o
 * teto do parser), o arquivo para um temporário em `pasta`, criado com
 * 'wx' (nunca sobrescreve) e contrapressão. `aoCampo` é chamado a cada campo
 * aceito, antes da parte seguinte: enquanto ele espera, o resto do corpo não
 * é lido (a vaga do texto grande, carga-02). Em qualquer erro o temporário é
 * apagado antes de a exceção sair daqui.
 */
export async function lerFormularioEmFluxo(
  req: FastifyRequest,
  pasta: string | null,
  camposAceitos: ReadonlySet<string>,
  aoCampo?: (nome: string, valor: string) => Promise<void>,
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
        if (parte.fieldname !== CAMPO_ARQUIVO || nome === '' || arquivo || descartado) {
          // Campo de arquivo vazio (nada escolhido) = UPLOAD_ERR_NO_FILE no PHP.
          await pipeline(parte.file, paraNada());
          continue;
        }
        if (!pasta) throw new PedidoRecusado(500, 'sem_pasta', M.erroSalvarArquivo);
        await criarPastaDaUnidade(pasta);
        temporario = join(pasta, `.envio-${randomBytes(8).toString('hex')}.part`);
        const destino = createWriteStream(temporario, { flags: 'wx', mode: 0o640 });
        await pipeline(parte.file, destino);
        if (parte.file.truncated) {
          // Acima de 50 MiB: o PHP recebe o erro 1 e ignora o arquivo em silêncio (D67, PD7).
          await apagarSemErro(temporario);
          temporario = null;
          descartado = true;
          continue;
        }
        arquivo = { nome, tipoDoNavegador: parte.mimetype, temporario, bytes: destino.bytesWritten };
      } else {
        const nome = parte.fieldname;
        if (!camposAceitos.has(nome)) continue;
        if (parte.valueTruncated) cortados.add(nome);
        campos[nome] = typeof parte.value === 'string' ? parte.value : String(parte.value);
        if (aoCampo) await aoCampo(nome, campos[nome]);
      }
    }
  } catch (e) {
    await apagarSemErro(temporario);
    if (e instanceof PedidoRecusado) throw e;
    const codigo = (e as { code?: string }).code;
    if (codigo === 'FST_PARTS_LIMIT' || codigo === 'FST_FILES_LIMIT' || codigo === 'FST_FIELDS_LIMIT') {
      throw new PedidoRecusado(413, 'grande', M.pedidoGrande);
    }
    // v3-lgpd_logs-02: corpo malformado é recusa do cliente; envio cortado
    // pelo cliente é o fim do pedido — nenhum dos dois é "erro não tratado".
    if (pedidoInterrompidoPeloCliente(req, e)) throw new EnvioInterrompido();
    if (erroDoParserMultipart(e)) throw new PedidoRecusado(400, 'requisicao', 'Requisição inválida.');
    throw e;
  }
  return { campos, arquivo, descartado, cortados };
}

// ---------------------------------------------------------------------------
// validate_upload e save_upload
// ---------------------------------------------------------------------------

/**
 * validate_upload (D66): extensão (minúsculas, depois do último ponto) na
 * lista, e o MIME real na lista de MIMEs aceitos — conferidos
 * separadamente: um PDF com nome .docx passa e é gravado com extensão docx.
 * O tamanho já foi cortado pelo parser (o limite de 50 MiB do PHP).
 * Devolve os erros e o MIME detectado.
 */
export async function validarArquivo(a: ArquivoRecebido): Promise<{ erros: string[]; mime: string }> {
  const erros: string[] = [];
  if (a.bytes > UPLOAD_DOCUMENTOS.bytesMaxArquivo) erros.push(M.arquivoGrande);
  const ext = extensaoComoOPhp(a.nome);
  if (!Object.hasOwn(TIPOS_ARQUIVO_DOCUMENTO, ext)) erros.push(M.extensaoNaoPermitida(ext));
  const mime = await mimeReal(a.temporario);
  if (mime && !(Object.values(TIPOS_ARQUIVO_DOCUMENTO) as string[]).includes(mime)) {
    erros.push(M.mimeNaoPermitido(mime));
  }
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
 * save_upload (D68): o temporário vira o nome definitivo na mesma pasta —
 * link() falha se o nome já existe (e outro é sorteado), depois o
 * temporário sai. mime_type = o detectado, ou o do navegador se o detector
 * não disse nada.
 */
export async function gravarArquivo(
  pasta: string,
  a: ArquivoRecebido,
  mime: string,
): Promise<ArquivoGravado> {
  const extensao = extensaoComoOPhp(a.nome);
  for (let tentativa = 0; ; tentativa++) {
    const nomeSalvo = nomeNoDisco(extensao);
    const caminho = join(pasta, nomeSalvo);
    try {
      await link(a.temporario, caminho);
    } catch (e) {
      const codigo = (e as NodeJS.ErrnoException).code;
      if (codigo === 'EEXIST' && tentativa < 5) continue;
      if (codigo !== 'EPERM') throw e;
      // carga2-03: o temporário mudou de dono no meio do envio (o
      // unificar-permissoes passou por ele numa publicação) e o
      // fs.protected_hardlinks recusa o link(). O grupo ainda lê: copia, em
      // vez de perder o envio com 500. O temporário que sobrar (o Node não
      // apaga o que não é dele numa pasta com sticky) sai no próximo
      // unificar-permissoes, que apaga os esquecidos há mais de 2 horas.
      try {
        await copyFile(a.temporario, caminho, fsConstants.COPYFILE_EXCL);
      } catch (e2) {
        if ((e2 as NodeJS.ErrnoException).code === 'EEXIST' && tentativa < 5) continue;
        throw e2;
      }
    }
    await apagarSemErro(a.temporario);
    return {
      nomeOriginal: a.nome,
      nomeSalvo,
      caminho,
      bytes: a.bytes,
      extensao,
      mime: mime || a.tipoDoNavegador,
    };
  }
}

// ---------------------------------------------------------------------------
// stream_download (D70, X8)
// ---------------------------------------------------------------------------

/** O MIME gravado, se bem formado; senão application/octet-stream (X8). */
export function tipoParaEnvio(mime: string | null | undefined): string {
  const m = (mime ?? '').trim().toLowerCase();
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(m) ? m : 'application/octet-stream';
}

/**
 * Content-Disposition seguro (X8, PD17): filename em ASCII (acentos tirados,
 * sem aspas, barra invertida nem controles) e filename* com o nome em UTF-8
 * (RFC 6266). O nome é o basename() do original, como no PHP.
 */
export function disposicaoDoArquivo(nomeOriginal: string): string {
  const base = basenamePhp(nomeOriginal) || 'arquivo';
  const ascii =
    base
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\x20-\x7E]|["\\]/g, '_')
      .trim()
      .slice(0, 200) || 'arquivo';
  const utf8 = encodeURIComponent(base).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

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
  const naoEncontrado = () => reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoNaoEncontrado);
  const raiz = raizDosDocumentos(config);
  const pasta = pastaDaUnidade(config, hospital);
  const nome = basenamePhp(arquivo.caminhoGravado);
  if (!raiz || !pasta || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(nome)) return naoEncontrado();
  let real: string;
  let tamanho: number;
  try {
    const base = await realpath(raiz);
    real = await realpath(join(pasta, nome));
    if (!real.startsWith(base + sep)) return naoEncontrado();
    const st = await lstat(real);
    if (!st.isFile()) return naoEncontrado();
    tamanho = st.size;
  } catch {
    return naoEncontrado();
  }
  let fluxo;
  try {
    const arq = await open(real, 'r');
    fluxo = arq.createReadStream({ highWaterMark: 64 * 1024 });
  } catch {
    return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoNaoAcessivel);
  }
  return reply
    .type(tipoParaEnvio(arquivo.mime))
    .header('content-disposition', disposicaoDoArquivo(arquivo.nome))
    .header('content-length', String(tamanho))
    .header('x-content-type-options', 'nosniff')
    .header('content-security-policy', "default-src 'none'; sandbox")
    .send(fluxo);
}

/** Para os testes e o log de operação: o detector já foi carregado? */
export function detectorCarregado(): boolean {
  return detector !== null;
}

/** O pedido inteiro passa do post_max_size? (pelo Content-Length; X7). */
export function pedidoGrandeDemais(req: FastifyRequest): boolean {
  const declarado = Number(req.headers['content-length']);
  return Number.isFinite(declarado) && declarado > UPLOAD_DOCUMENTOS.bytesMaxPedido;
}

/**
 * Sem Content-Length (corpo em partes), os bytes são contados no fluxo; acima
 * do teto a conexão é encerrada (o navegador e o Nginx sempre mandam o
 * Content-Length, que é recusado com 413 antes de ler o corpo).
 */
export function contarBytesDoPedido(req: FastifyRequest): void {
  if (req.headers['content-length'] !== undefined) return;
  let total = 0;
  req.raw.on('data', (pedaco: Buffer) => {
    total += pedaco.length;
    if (total > UPLOAD_DOCUMENTOS.bytesMaxPedido) req.raw.destroy();
  });
}
