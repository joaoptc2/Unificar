/**
 * Imagens da marca — logo, logo para fundo escuro, favicon e fundo da
 * entrada (docs/porte-aparencia.md AP35, AP43–AP45; Branding::uploadImage e
 * deleteImage), pelo serviço de arquivos do núcleo: envio em fluxo para um
 * temporário na própria pasta, teto de 2 MB, MIME real pelo libmagic
 * (mimeReal), nome `<campo>_<12 hex>.<ext>` gravado por link atômico em
 * `<UPLOADS_DIR>/branding` e o token `uploads/branding/<nome>` em
 * `brand.<campo>`, como o PHP.
 *
 * O SVG só entra limpo e REESCRITO pelo leitor restrito (svg.ts, XA3) e só
 * enquanto SVG_ACEITO for verdadeiro (padrão a confirmar pelo dono). A
 * imagem anterior só é apagada se o caminho gravado for um nome do formato
 * acima dentro de uploads/branding (AP44). Nenhum nome de arquivo enviado,
 * caminho ou conteúdo vai para o log.
 */
import { randomBytes } from 'node:crypto';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Aparencia } from '@unificar/shared';
import type { Config } from '../../config';
import { apagarSemErro, criarPastaCompartilhada } from '../arquivos/fluxo';
import { gravarAtomico } from '../arquivos/gravacao';
import { mimeReal } from '../arquivos/mime';
import { caminhoApagavel } from './gravacao';
import { limparSvg } from './svg';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;

/** A pasta física das imagens da marca (null sem UPLOADS_DIR). */
export function pastaDasImagens(config: Pick<Config, 'UPLOADS_DIR'>): string | null {
  return config.UPLOADS_DIR ? join(config.UPLOADS_DIR, 'branding') : null;
}

export type ResultadoDaImagem =
  { ok: true; caminho: string; anterior: string | null } | { ok: false; status: number; mensagem: string };

/** O MIME real aceito para o campo → a extensão gravada (o ICO só no favicon; o SVG só com SVG_ACEITO). */
export function extensaoAceita(campo: Aparencia.CampoImagemMarca, mime: string): string | null {
  if (!Object.hasOwn(A.MIME_IMAGEM, mime)) return null;
  if ((A.MIME_SO_FAVICON as readonly string[]).includes(mime) && campo !== 'favicon') return null;
  if (mime === 'image/svg+xml' && !A.SVG_ACEITO) return null;
  return A.MIME_IMAGEM[mime as keyof typeof A.MIME_IMAGEM];
}

/**
 * Valida e grava o arquivo recebido (já num temporário dentro da pasta das
 * imagens). Não toca no banco: devolve o token novo; quem chama grava a
 * chave e apaga a imagem anterior depois do commit.
 */
export async function gravarImagem(
  config: Pick<Config, 'UPLOADS_DIR'>,
  campo: Aparencia.CampoImagemMarca,
  temporario: string,
  bytes: number,
): Promise<ResultadoDaImagem> {
  const pasta = pastaDasImagens(config);
  if (!pasta) {
    await apagarSemErro(temporario);
    return { ok: false, status: 500, mensagem: M.pastaImagens };
  }
  if (bytes > A.LIMITES.imagemBytes) {
    await apagarSemErro(temporario);
    return { ok: false, status: 413, mensagem: M.imagemGrande };
  }
  const mime = await mimeReal(temporario);
  const ext = extensaoAceita(campo, mime);
  if (ext === null) {
    await apagarSemErro(temporario);
    return {
      ok: false,
      status: 422,
      mensagem: campo === 'favicon' ? M.imagemFormatoFavicon : M.imagemFormato,
    };
  }
  let origem = temporario;
  if (ext === 'svg') {
    const limpo = limparSvg(await readFile(temporario));
    await apagarSemErro(temporario);
    if (limpo === null) return { ok: false, status: 422, mensagem: M.svgRecusado };
    // O reescrito, nunca o original (XA3): num temporário novo, gravado por link.
    origem = join(pasta, `.envio-${randomBytes(8).toString('hex')}.part`);
    await writeFile(origem, limpo, { flag: 'wx', mode: 0o640 });
  }
  try {
    const { nome } = await gravarAtomico(
      pasta,
      origem,
      () => `${campo}_${randomBytes(6).toString('hex')}.${ext}`,
    );
    return { ok: true, caminho: `${A.PASTA_IMAGENS}/${nome}`, anterior: null };
  } catch {
    await apagarSemErro(origem);
    return { ok: false, status: 500, mensagem: M.gravarImagem };
  }
}

/** Apaga o arquivo de um caminho gravado, se ele for apagável (AP44); sem erro se já sumiu. */
export async function apagarImagem(
  config: Pick<Config, 'UPLOADS_DIR'>,
  caminho: string | null | undefined,
): Promise<void> {
  const pasta = pastaDasImagens(config);
  const nome = caminhoApagavel(caminho ?? '');
  if (!pasta || !nome) return;
  try {
    await unlink(join(pasta, nome));
  } catch {
    // já não existe
  }
}

/** Prepara a pasta (criada com o grupo do VPS, como as outras de uploads/). */
export async function prepararPasta(config: Pick<Config, 'UPLOADS_DIR'>): Promise<string | null> {
  const pasta = pastaDasImagens(config);
  if (!pasta) return null;
  try {
    await criarPastaCompartilhada(pasta);
    return pasta;
  } catch {
    return null;
  }
}
