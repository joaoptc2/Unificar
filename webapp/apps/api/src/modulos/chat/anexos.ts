/**
 * Arquivos do chat pelo serviço do núcleo (perfil `chat`, NC56;
 * docs/porte-chat.md CH28, CH29, CH39, D4, D5): o anexo da mensagem em
 * uploads/chat/attachments (negado no Nginx: só sai pela API, a membros), o
 * emoji personalizado em uploads/chat/emojis (público) e a remoção dos
 * arquivos de mensagens excluídas e de emojis.
 *
 * Nenhuma linha daqui grava em log o nome do arquivo, o caminho ou o
 * conteúdo.
 */
import { constants } from 'node:fs';
import { access, chmod, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Chat } from '@unificar/shared';
import type { Config } from '../../config';
import {
  apagarSemErro,
  basenamePhp,
  caminhoDoToken,
  destinoDoEnvio,
  enviarArquivoDoDisco,
  gravarAtomico,
  lerFormularioEmFluxo,
  PERFIL_CHAT,
  raizesDaConfig,
  type ArquivoRecebido,
  type FormularioRecebido,
  type PerfilArquivo,
  type RaizesDeArquivo,
} from '../../nucleo/arquivos';
import { baseAbsolutaDosUploads, baseDosUploads } from '../../nucleo/uploads';
import { RecusaChat } from './comum';
import { mbSubstr } from './regras';

const M = Chat.MENSAGENS_CHAT;

/** A lista branca do chat (config/app.php: allowed_files): o tipo gravado só vai no Content-Type se estiver aqui. */
export const TIPOS_DO_CHAT: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-zip-compressed',
  'text/plain',
  'text/csv',
]);

/**
 * D5 (padrão a confirmar pelo dono): teto da imagem do emoji personalizado,
 * que é pública. O PHP aceita 10 MB.
 */
export const BYTES_MAX_EMOJI = 256 * 1024;
/** "256 KB", como o Upload::formatSize do PHP escreveria. */
export const TETO_EMOJI_EM_TEXTO = '256 KB';

/** O perfil do emoji: o do chat com o teto reduzido (o parser descarta o que passa). */
export const PERFIL_EMOJI: PerfilArquivo = {
  ...PERFIL_CHAT,
  tetos: { arquivo: BYTES_MAX_EMOJI, pedido: BYTES_MAX_EMOJI + 64 * 1024 },
};

export function raizesDoChat(config: Config): RaizesDeArquivo {
  return raizesDaConfig(config);
}

/** Lê o multipart da rota (campos aceitos e um arquivo) direto para a pasta de destino. */
export async function receberFormulario(
  req: FastifyRequest,
  config: Config,
  sub: 'attachments' | 'emojis',
  campoArquivo: string,
  camposAceitos: ReadonlySet<string>,
): Promise<{ form: FormularioRecebido; pasta: string; token: (nome: string) => string }> {
  const destino = destinoDoEnvio(PERFIL_CHAT, raizesDoChat(config), { sub });
  if (!destino) throw new RecusaChat(500, 'sem_pasta', M.semPastaDeEnvio);
  const form = await lerFormularioEmFluxo(req, destino.pasta, {
    campoArquivo,
    camposAceitos,
    mensagens: { semPasta: M.semPastaDeEnvio, pedidoGrande: M.envioGrande },
  });
  return { form, pasta: destino.pasta, token: (nome) => destino.token(nome) };
}

export interface ArquivoGuardado {
  token: string;
  nomeOriginal: string;
  mime: string;
  bytes: number;
}

/**
 * Upload::handle depois de recebido: valida pelo perfil (tamanho, MIME real ×
 * extensão, imagem decodificável) e grava com o nome sorteado. Em erro, o
 * temporário é apagado e sai a mensagem do PHP (422).
 *
 * `publica` (os emojis): o arquivo sai 0644. O temporário do envio nasce
 * 0640 e o link mantém o modo; o Nginx serve `uploads/chat/emojis/` direto do
 * disco (urlDoEmoji), e sem o PHP (etapa 11, virada.md V14) a pasta é do Node
 * e o www-data só lê o que for de "outros", como nas imagens da marca
 * (nucleo/aparencia/imagens.ts). Os anexos continuam 0640 (só pela API).
 */
export async function validarEGuardar(
  arquivo: ArquivoRecebido,
  pasta: string,
  token: (nome: string) => string,
  opcoes: { soImagens?: boolean; publica?: boolean } = {},
): Promise<ArquivoGuardado> {
  const v = await PERFIL_CHAT.validar(arquivo, { soImagens: opcoes.soImagens === true });
  if (v.erros.length > 0) {
    await apagarSemErro(arquivo.temporario);
    throw new RecusaChat(422, 'arquivo', v.erros[0]!);
  }
  const gravado = await gravarAtomico(pasta, arquivo.temporario, () => PERFIL_CHAT.nomeNoDisco(v.extensao));
  if (opcoes.publica === true) {
    try {
      await chmod(gravado.caminho, 0o644);
    } catch (e) {
      // Sem a leitura para "outros" o Nginx não serviria a imagem: não grava.
      await apagarSemErro(gravado.caminho);
      throw e;
    }
  }
  return {
    token: token(gravado.nome),
    nomeOriginal: mbSubstr(basenamePhp(arquivo.nome), 250),
    mime: v.mime,
    bytes: arquivo.bytes,
  };
}

/**
 * Apaga do disco os arquivos dos tokens (só dentro de uploads/chat). O que já
 * não existe não conta; o que existe e não saiu (sem permissão, disco
 * somente leitura) conta em `falhas` — a rotina de retenção não deixa um
 * anexo para trás calada (porte-chat.md §14.1).
 */
export async function apagarArquivos(
  raizes: RaizesDeArquivo,
  tokens: readonly string[],
): Promise<{ apagados: number; falhas: number }> {
  let apagados = 0;
  let falhas = 0;
  for (const token of tokens) {
    const real = await caminhoDoToken(PERFIL_CHAT, raizes, token);
    if (!real) continue;
    try {
      await unlink(real);
      apagados++;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') falhas++;
    }
  }
  return { apagados, falhas };
}

/**
 * A pasta dos anexos (uploads/chat/attachments) aceita apagar arquivos? A
 * rotina de retenção pergunta ANTES de apagar qualquer linha: com a pasta sem
 * gravação (a unit sem a ReadWritePaths dela, ou o dono errado), apagar as
 * linhas deixaria os arquivos no disco sem nada que os achasse depois.
 * 'ausente' = a pasta não existe (nenhum anexo foi gravado); 'sem_pasta' =
 * UPLOADS_DIR vazio (não há onde procurar os arquivos). Só o código do erro,
 * nunca o caminho.
 */
export async function pastaDosAnexos(
  raizes: RaizesDeArquivo,
): Promise<'gravavel' | 'ausente' | 'sem_pasta' | { codigo: string }> {
  if (!raizes.uploads) return 'sem_pasta';
  const pasta = join(raizes.uploads, 'chat', 'attachments');
  try {
    if (!(await stat(pasta)).isDirectory()) return { codigo: 'ENOTDIR' };
    await access(pasta, constants.W_OK | constants.X_OK);
    return 'gravavel';
  } catch (e) {
    const codigo = (e as NodeJS.ErrnoException).code ?? 'ERRO';
    return codigo === 'ENOENT' ? 'ausente' : { codigo };
  }
}

/**
 * downloadAttachment (CH29): o arquivo do token dentro de uploads/chat/, com
 * o tipo gravado se estiver na lista branca (senão octet-stream); imagem
 * inline, o resto como anexo; cabeçalhos do núcleo (XC24).
 */
export async function enviarAnexo(
  reply: FastifyReply,
  raizes: RaizesDeArquivo,
  anexo: { token: string; nome: string; tipo: string },
): Promise<FastifyReply> {
  const token = anexo.token.replace(/^\/+/, '');
  if (!token.startsWith('uploads/chat/') || token.includes('..')) {
    return reply.code(400).send({ erro: 'invalido', mensagem: M.anexoInvalido });
  }
  const real = await caminhoDoToken(PERFIL_CHAT, raizes, token);
  if (!real) return reply.code(404).send({ erro: 'indisponivel', mensagem: M.arquivoIndisponivel });
  const conhecido = TIPOS_DO_CHAT.has(anexo.tipo);
  const imagem = conhecido && anexo.tipo.startsWith('image/');
  return enviarArquivoDoDisco(reply, real, {
    nome: anexo.nome || 'anexo',
    mime: conhecido ? anexo.tipo : 'application/octet-stream',
    disposicao: imagem ? 'inline' : 'attachment',
    naoAcessivel: M.arquivoIndisponivel,
  });
}

/**
 * As fontes de imagem que a tela do chat precisa na CSP do app (img-src),
 * como o seg-01 pede — só pastas e rotas certas, nunca a origem inteira:
 * os emojis personalizados (uploads/chat/emojis e os migrados em
 * uploads/chat/avatars, públicos, onde o Nginx os serve) e a prévia dos
 * anexos de imagem, que só sai pela API, a quem participa do canal (CH29).
 * A base dos emojis é a dos uploads (XA4 de docs/porte-aparencia.md, junção
 * da etapa 10 — porte-chat.md §19.9): com UPLOADS_URL vazio,
 * `<LEGACY_URL>/uploads`, o mesmo endereço de antes; com UPLOADS_URL=/uploads
 * (a virada), o próprio domínio, sem o endereço do PHP.
 */
export function fontesDeImagemDoChat(
  config: Pick<Config, 'UPLOADS_URL' | 'LEGACY_URL' | 'origem' | 'BASE_PATH'>,
): string[] {
  const raiz = baseAbsolutaDosUploads(config);
  return [
    `${raiz}/chat/emojis/`,
    `${raiz}/chat/avatars/`,
    `${config.origem}${config.BASE_PATH}/api/chat/anexos/`,
  ];
}

/**
 * Endereço público da imagem de um emoji (Upload::url): a base dos uploads
 * (UPLOADS_URL; vazio = `<LEGACY_URL>/uploads`, XA4) + o caminho gravado
 * depois de `uploads/`, só para caminhos de emoji do chat (emojis/ e, dos
 * migrados, avatars/); outro caminho → null.
 */
export function urlDoEmoji(
  config: Pick<Config, 'UPLOADS_URL' | 'LEGACY_URL'>,
  caminho: string,
): string | null {
  const c = caminho.replace(/^\/+/, '');
  if (!/^uploads\/chat\/(?:emojis|avatars)\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(c) || c.includes('..'))
    return null;
  return `${baseDosUploads(config)}/${c.slice('uploads/'.length)}`;
}
