/**
 * Imagens dos layouts de documentos (logo, fundo das páginas, fundo da
 * capa), gravadas no uploads/ do PHP — o mesmo lugar e o mesmo nome de
 * arquivo do core_admin_layouts_upload (core/controllers/admin_layouts.php:
 * 337-363) — e lidas de volta para o PDF como data: (o Chromium do PDF não
 * tem rede nem disco).
 */
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, open, realpath, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { Config } from '../../config';
import { baseDosUploads } from '../uploads';

export type TipoImagem = 'png' | 'jpg' | 'webp';

const MIME: Record<TipoImagem, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/**
 * Tipo pelo conteúdo (os bytes iniciais), como o mime_content_type do PHP:
 * a extensão e o Content-Type do envio não valem nada. As regras são as da
 * libmagic que o PHP usa (fid-10, conferido com o PHP 8.3 e o file 5.45):
 * PNG = a assinatura de 8 bytes seguida do primeiro bloco, IHDR com 13 bytes
 * (00 00 00 0D "IHDR") — só a assinatura, ou a assinatura e lixo, dá
 * application/octet-stream e o PHP recusa; JPEG = FF D8 FF e mais um byte
 * pelo menos (com 3 bytes, text/plain); WEBP = "RIFF" ???? "WEBP".
 */
const INICIO_PNG = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
];

export function tipoPelosBytes(b: Uint8Array): TipoImagem | null {
  if (b.length >= INICIO_PNG.length && INICIO_PNG.every((v, i) => b[i] === v)) return 'png';
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (
    b.length >= 12 &&
    String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!) === 'RIFF' &&
    String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

/**
 * core_url(): URL de um caminho gravado (uploads/layouts/...). Os de uploads/
 * saem da base dos uploads (UPLOADS_URL; vazio = `<LEGACY_URL>/uploads`, o
 * mesmo endereço de antes — XA4 de docs/porte-aparencia.md); o resto, do
 * LEGACY_URL.
 */
export function urlDoLegado(config: Config, caminho: string): string {
  const relativo = caminho.replace(/^\/+/, '');
  if (relativo.startsWith('uploads/'))
    return `${baseDosUploads(config)}/${relativo.slice('uploads/'.length)}`;
  const base = config.LEGACY_URL.replace(/\/+$/, '');
  return `${base}/${relativo}`;
}

/** Pastas de uploads/ de onde o PDF aceita embutir imagens. */
const PASTAS_PERMITIDAS = ['layouts', 'intranet'];
const BYTES_MAX_EMBUTIDA = 5 * 1024 * 1024;

/** O arquivo que um caminho gravado aponta, se ele pode ser embutido (as regras de dataUriDoUpload). */
async function arquivoEmbutivel(
  config: Config,
  caminho: string,
): Promise<{ alvo: string; st: Awaited<ReturnType<typeof lstat>> } | null> {
  if (!config.UPLOADS_DIR) return null;
  const m = /^\/?uploads\/([a-z]+)\/([A-Za-z0-9_.-]+)$/.exec(caminho);
  if (!m || !PASTAS_PERMITIDAS.includes(m[1]!) || m[2]!.startsWith('.')) return null;
  const raiz = await realpath(config.UPLOADS_DIR);
  const alvo = resolve(raiz, m[1]!, m[2]!);
  if (!alvo.startsWith(raiz + sep)) return null;
  const st = await lstat(alvo);
  if (!st.isFile() || st.isSymbolicLink() || st.size > BYTES_MAX_EMBUTIDA) return null;
  return { alvo, st };
}

/** "data:image/jpeg;base64," — o prefixo mais longo que dataUriDoUpload escreve. */
const PREFIXO_DATA_URI_MAX = 'data:image/jpeg;base64,'.length;

/**
 * v3-carga_pdf-02: o tamanho (em caracteres) do data: que dataUriDoUpload
 * devolveria, pelo tamanho do arquivo (lstat), SEM ler a imagem — 0 se ela
 * não seria embutida. O PDF soma isto (vezes as vezes que o papel repete a
 * imagem) antes de ler e montar: um fundo de 5 MB vira ~6,7 MB de base64 e
 * entra três vezes no papel. Pode passar por um caractere (o tipo só se sabe
 * pelos bytes); nunca fica abaixo.
 */
export async function tamanhoDoDataUri(config: Config, caminho: string): Promise<number> {
  try {
    const a = await arquivoEmbutivel(config, caminho);
    return a ? PREFIXO_DATA_URI_MAX + 4 * Math.ceil(Number(a.st.size) / 3) : 0;
  } catch {
    return 0;
  }
}

/**
 * Lê um caminho gravado ("uploads/layouts/x.png") e devolve um data: URI,
 * ou '' se não puder: caminho fora de uploads/layouts|intranet (sem "..",
 * sem link simbólico, conferido pelo caminho canônico), maior que 5 MB ou
 * que não seja PNG/JPEG/WEBP pelos bytes. Imagem que falha some do PDF —
 * nunca vira uma requisição.
 */
export async function dataUriDoUpload(config: Config, caminho: string): Promise<string> {
  try {
    const a = await arquivoEmbutivel(config, caminho);
    if (!a) return '';
    const { alvo } = a;
    const st = { size: Number(a.st.size) };
    if ((await realpath(alvo)) !== alvo) return '';
    const arq = await open(alvo, 'r');
    try {
      const { buffer, bytesRead } = await arq.read(Buffer.alloc(st.size), 0, st.size, 0);
      const bytes = buffer.subarray(0, bytesRead);
      const tipo = tipoPelosBytes(bytes);
      return tipo ? `data:${MIME[tipo]};base64,${bytes.toString('base64')}` : '';
    } finally {
      await arq.close();
    }
  } catch {
    return '';
  }
}

export class ErroImagem extends Error {}

/**
 * core_admin_layouts_upload(): grava em uploads/layouts/<campo>_<16 hex>.<ext>
 * e devolve o caminho relativo, como o PHP grava na coluna. O tipo e o
 * tamanho já foram conferidos por quem chama (as mensagens são do PHP).
 */
export async function gravarImagemLayout(
  config: Config,
  campoPhp: string,
  tipo: TipoImagem,
  bytes: Buffer,
): Promise<string> {
  if (!config.UPLOADS_DIR) throw new ErroImagem('UPLOADS_DIR não configurado');
  const pasta = join(config.UPLOADS_DIR, 'layouts');
  await mkdir(pasta, { recursive: true, mode: 0o755 });
  const nome = `${campoPhp}_${randomBytes(8).toString('hex')}.${tipo}`;
  // 'wx': nunca sobrescreve um arquivo que já exista.
  await writeFile(join(pasta, nome), bytes, { flag: 'wx', mode: 0o644 });
  return `uploads/layouts/${nome}`;
}
