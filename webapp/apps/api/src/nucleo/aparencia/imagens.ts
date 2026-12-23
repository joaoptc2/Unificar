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
 *
 * O arquivo gravado fica com 0644 e a pasta, atravessável por todos
 * (revisão 2, carga2-03): o Nginx (www-data, fora do grupo do Node) serve
 * uploads/branding direto do disco, e o temporário do envio nasce 0640 —
 * depois da virada, toda troca de logo daria 403 em todas as páginas.
 */
import { randomBytes } from 'node:crypto';
import { chmod, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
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
    // Revisão 2 (carga2-02): o reescrito escapa aspas e quebras de linha
    // (`"` vira `&quot;`, 6 vezes maior) e um envio de 2 MB montado para
    // isso gravava 12,6 MB. O teto do arquivo vale também para o que é
    // gravado e servido.
    if (Buffer.byteLength(limpo, 'utf8') > A.LIMITES.imagemBytes) {
      return { ok: false, status: 413, mensagem: M.imagemGrande };
    }
    // O reescrito, nunca o original (XA3): num temporário novo, gravado por link.
    origem = join(pasta, `.envio-${randomBytes(8).toString('hex')}.part`);
    await writeFile(origem, limpo, { flag: 'wx', mode: 0o644 });
  }
  let gravado: { nome: string; caminho: string } | null = null;
  try {
    gravado = await gravarAtomico(pasta, origem, () => `${campo}_${randomBytes(6).toString('hex')}.${ext}`);
    await legivelPeloServidorWeb(pasta, gravado.caminho);
    return { ok: true, caminho: `${A.PASTA_IMAGENS}/${gravado.nome}`, anterior: null };
  } catch {
    await apagarSemErro(origem);
    // Sem o modo de leitura o Nginx não serviria o arquivo: melhor não gravar.
    if (gravado) await apagarSemErro(gravado.caminho);
    return { ok: false, status: 500, mensagem: M.gravarImagem };
  }
}

/**
 * Revisão 2 (carga2-03): o arquivo da marca com 0644 (o temporário do
 * envio nasce 0640, e o link mantém o modo) e a pasta com leitura e
 * travessia para "outros" — o Nginx serve as imagens da marca direto do
 * disco (unificar.conf, `location ^~ /uploads/`), como os layouts
 * (nucleo/documentos/arquivos.ts). A pasta que o permissoes.sh criou já é
 * 0755 e não é do Node: aí o chmod falha e fica como está.
 */
async function legivelPeloServidorWeb(pasta: string, arquivo: string): Promise<void> {
  await chmod(arquivo, 0o644);
  try {
    const modo = (await stat(pasta)).mode & 0o7777;
    if ((modo & 0o005) !== 0o005) await chmod(pasta, modo | 0o005);
  } catch {
    // pasta de outro dono (o VPS): o modo dela é do permissoes.sh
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

/** Idade a partir da qual um temporário de envio é sobra de um processo que morreu. */
export const IDADE_TEMPORARIO_ESQUECIDO_MS = 2 * 60 * 60 * 1000;

/**
 * Revisão 1 (carga1-07): o envio grava em `.envio-<hex>.part` dentro de
 * uploads/branding; se o processo morre no meio (OOM, kill, reinício), a
 * sobra ficava para sempre. Antes de cada envio, apaga os temporários com
 * mais de 2 h (o mesmo critério do permissoes.sh para uploads/documentos):
 * um mais novo pode ser de um envio em andamento.
 *
 * Revisão 2 (carga2-04): ao subir (`todos`), apaga TODOS, sem olhar a idade
 * — antes do listen nenhum envio deste processo está em andamento, e o Node
 * que morreu no meio de um envio volta em segundos (RestartSec=3): com o
 * filtro de 2 h, a sobra de segundos ficava até o primeiro envio de marca
 * depois de duas horas, o que numa tela pouco usada leva meses. Só o formato
 * que o próprio app cria; nada mais da pasta.
 */
export async function apagarTemporariosEsquecidos(
  config: Pick<Config, 'UPLOADS_DIR'>,
  agora = Date.now(),
  todos = false,
): Promise<number> {
  const pasta = pastaDasImagens(config);
  if (!pasta) return 0;
  let nomes: string[];
  try {
    nomes = await readdir(pasta);
  } catch {
    return 0;
  }
  let apagados = 0;
  for (const nome of nomes) {
    if (!/^\.envio-[0-9a-f]{16}\.part$/.test(nome)) continue;
    try {
      const info = await stat(join(pasta, nome));
      if (!info.isFile() || (!todos && agora - info.mtimeMs < IDADE_TEMPORARIO_ESQUECIDO_MS)) continue;
      await unlink(join(pasta, nome));
      apagados++;
    } catch {
      // sumiu no meio: nada a fazer
    }
  }
  return apagados;
}
