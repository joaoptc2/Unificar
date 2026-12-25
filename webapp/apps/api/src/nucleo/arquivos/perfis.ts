/**
 * Perfis de arquivo (docs/porte-nucleo.md §3.3, NC53–NC59): para cada módulo
 * que recebe arquivos, os tetos (por arquivo e por pedido), a validação de
 * extensão e MIME real e o nome no disco — iguais aos do PHP de cada módulo.
 * As rotas nascem com cada módulo (RH na etapa 6, chat e manutenção nas
 * suas) e só escolhem o perfil; Documentos já usa o seu.
 *
 * A validação devolve os textos do PHP de cada módulo: o RH para no primeiro
 * erro, Documentos junta os erros, a manutenção não diz nada (devolve nulo).
 */
import { readFile } from 'node:fs/promises';
import { imageSize } from 'image-size';
import { Documentos, Nucleo } from '@unificar/shared';
import { extensaoComoOPhp, nomeDaManutencao, nomeDoChat, nomeDoRh, nomeDosDocumentos } from './nomes';
import { mimeReal } from './mime';
import type { ArquivoRecebido } from './fluxo';

const { TIPOS_ARQUIVO_DOCUMENTO, UPLOAD_DOCUMENTOS, MENSAGENS_DOCUMENTOS: MD } = Documentos;
const MN = Nucleo.MENSAGENS_NUCLEO;

export interface TetosDoPerfil {
  /** Bytes por arquivo (acima: descartado pelo parser, como o upload_max_filesize). */
  arquivo: number;
  /** Bytes do pedido inteiro (acima: 413, como o post_max_size). */
  pedido: number;
}

/** O resultado da validação: os erros (vazio = passou), o MIME real e a extensão gravada. */
export interface ValidacaoDoArquivo {
  erros: string[];
  mime: string;
  extensao: string;
}

export interface PerfilArquivo {
  nome: 'documentos' | 'rh' | 'chat' | 'manutencao';
  tetos: TetosDoPerfil;
  validar(
    a: ArquivoRecebido,
    opcoes?: { extensoes?: readonly string[]; soImagens?: boolean },
  ): Promise<ValidacaoDoArquivo>;
  /** Nome no disco para a extensão já validada. */
  nomeNoDisco(extensao: string): string;
}

/**
 * Opções do @fastify/multipart para uma rota do perfil: um arquivo até o
 * teto do perfil (o que passa é descartado, não derruba o pedido) e os
 * campos de texto que a rota aceitar.
 */
export function opcoesDoMultipart(
  perfil: PerfilArquivo,
  campos: { quantos: number; bytesPorCampo: number },
): {
  throwFileSizeLimit: false;
  limits: { fileSize: number; files: 1; fields: number; fieldSize: number; parts: number };
} {
  return {
    throwFileSizeLimit: false,
    limits: {
      fileSize: perfil.tetos.arquivo,
      files: 1,
      fields: campos.quantos,
      fieldSize: campos.bytesPorCampo,
      parts: campos.quantos + 1,
    },
  };
}

// ---------------------------------------------------------------------------
// Documentos (NC58; validate_upload, porte-documentos.md D66)
// ---------------------------------------------------------------------------

export const PERFIL_DOCUMENTOS: PerfilArquivo = {
  nome: 'documentos',
  tetos: { arquivo: UPLOAD_DOCUMENTOS.bytesMaxArquivo, pedido: UPLOAD_DOCUMENTOS.bytesMaxPedido },
  /**
   * Extensão (minúsculas, depois do último ponto) na lista e o MIME real na
   * lista de MIMEs aceitos — conferidos SEPARADAMENTE, como no PHP: um PDF
   * com nome .docx passa e é gravado com extensão docx.
   */
  async validar(a) {
    const erros: string[] = [];
    if (a.bytes > UPLOAD_DOCUMENTOS.bytesMaxArquivo) erros.push(MD.arquivoGrande);
    const extensao = extensaoComoOPhp(a.nome);
    if (!Object.hasOwn(TIPOS_ARQUIVO_DOCUMENTO, extensao)) erros.push(MD.extensaoNaoPermitida(extensao));
    const mime = await mimeReal(a.temporario);
    if (mime && !(Object.values(TIPOS_ARQUIVO_DOCUMENTO) as string[]).includes(mime)) {
      erros.push(MD.mimeNaoPermitido(mime));
    }
    return { erros, mime, extensao };
  },
  nomeNoDisco: (extensao) => nomeDosDocumentos(extensao),
};

// ---------------------------------------------------------------------------
// RH (NC53; modules/rh/app/helpers/Upload.php:122-235)
// ---------------------------------------------------------------------------

export const EXTENSOES_RH = ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'xls', 'xlsx'] as const;
export const MIMES_RH = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;
const BYTES_RH = 5_242_880;

/**
 * A foto do funcionário (XR21, seg2-04 da revisão 2 da etapa 6a): só JPEG ou
 * PNG de verdade, com a extensão casada com o conteúdo e um cabeçalho de
 * imagem que se decodifica — um PDF chamado foto.png passava (o MIME real era
 * conferido contra a lista geral do RH, que tem application/pdf) e ia para a
 * pasta pública como "foto".
 */
const IMAGENS_RH: Record<string, readonly string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
};

export const PERFIL_RH: PerfilArquivo = {
  nome: 'rh',
  // O pedido do RH leva o arquivo e o formulário da ficha: a mesma folga de
  // 5 MiB dos Documentos sobre o teto do arquivo.
  tetos: { arquivo: BYTES_RH, pedido: BYTES_RH + 5 * 1024 * 1024 },
  /**
   * Tamanho, extensão (com a restrição opcional da chamada) e MIME real,
   * parando no primeiro erro. `soImagens` (a foto): o MIME real é JPEG ou PNG,
   * casado com a extensão, e a imagem se decodifica.
   */
  async validar(a, opcoes = {}) {
    const extensao = extensaoComoOPhp(a.nome);
    const falha = (erro: string, mime = ''): ValidacaoDoArquivo => ({ erros: [erro], mime, extensao });
    if (a.bytes > BYTES_RH) return falha(MN.arquivoExcedeMb('5'));
    const restritas = opcoes.extensoes;
    if (
      !(EXTENSOES_RH as readonly string[]).includes(extensao) ||
      (restritas && !restritas.includes(extensao))
    ) {
      return falha(MN.extensaoNaoPermitida(extensao));
    }
    const mime = await mimeReal(a.temporario);
    if (!(MIMES_RH as readonly string[]).includes(mime)) return falha(MN.tipoNaoPermitido(mime), mime);
    if (opcoes.soImagens) {
      const casadas = IMAGENS_RH[mime];
      if (!casadas || !casadas.includes(extensao) || !(await imagemDecodificavel(a.temporario))) {
        return falha(MN.tipoNaoPermitido(mime), mime);
      }
    }
    return { erros: [], mime, extensao };
  },
  nomeNoDisco: (extensao) => nomeDoRh(extensao),
};

// ---------------------------------------------------------------------------
// Chat (NC56; modules/chat/app/helpers/Upload.php:17-80, config/app.php:12-37)
// ---------------------------------------------------------------------------

const IMAGENS_CHAT: Record<string, readonly string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
};
const ARQUIVOS_CHAT: Record<string, readonly string[]> = {
  ...IMAGENS_CHAT,
  'application/pdf': ['pdf'],
  'application/msword': ['doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.ms-excel': ['xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/vnd.ms-powerpoint': ['ppt'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['pptx'],
  'application/zip': ['zip'],
  'application/x-zip-compressed': ['zip'],
  'text/plain': ['txt', 'csv', 'log', 'md'],
  'text/csv': ['csv'],
};
const BYTES_CHAT = 10 * 1024 * 1024;

/** getimagesize() !== false: a imagem tem um cabeçalho que se decodifica. */
async function imagemDecodificavel(caminho: string): Promise<boolean> {
  try {
    const d = imageSize(new Uint8Array(await readFile(caminho)));
    return d.width > 0 && d.height > 0;
  } catch {
    return false;
  }
}

export const PERFIL_CHAT: PerfilArquivo = {
  nome: 'chat',
  tetos: { arquivo: BYTES_CHAT, pedido: BYTES_CHAT + 1024 * 1024 },
  async validar(a, opcoes = {}) {
    const extensao = extensaoComoOPhp(a.nome);
    const falha = (erro: string, mime = ''): ValidacaoDoArquivo => ({ erros: [erro], mime, extensao });
    if (a.bytes <= 0) return falha('Arquivo vazio.');
    if (a.bytes > BYTES_CHAT) return falha('Arquivo muito grande (máximo 10 MB).');
    const aceitos = opcoes.soImagens ? IMAGENS_CHAT : ARQUIVOS_CHAT;
    const mime = await mimeReal(a.temporario);
    if (!Object.hasOwn(aceitos, mime)) return falha('Tipo de arquivo não permitido.', mime);
    if (extensao === '' || !aceitos[mime]!.includes(extensao)) {
      return falha('A extensão do arquivo não corresponde ao seu conteúdo.', mime);
    }
    if (mime.startsWith('image/') && !(await imagemDecodificavel(a.temporario)))
      return falha('Imagem inválida.', mime);
    return { erros: [], mime, extensao };
  },
  nomeNoDisco: (extensao) => nomeDoChat(extensao),
};

// ---------------------------------------------------------------------------
// Manutenção (NC57; modules/manutencao/config.php:309-375)
// ---------------------------------------------------------------------------

const MIMES_MANUTENCAO: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};
const DECLARADAS_MANUTENCAO = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf'];
const BYTES_MANUTENCAO = 5 * 1024 * 1024;

export const PERFIL_MANUTENCAO: PerfilArquivo = {
  nome: 'manutencao',
  tetos: { arquivo: BYTES_MANUTENCAO, pedido: BYTES_MANUTENCAO + 5 * 1024 * 1024 },
  /**
   * Qualquer falha devolve um erro só, sem texto (o uploadFile do PHP devolve
   * nulo); a extensão gravada é a canônica do MIME, não a declarada.
   */
  async validar(a) {
    const declarada = extensaoComoOPhp(a.nome);
    if (a.bytes <= 0 || a.bytes > BYTES_MANUTENCAO) return { erros: [''], mime: '', extensao: declarada };
    const mime = await mimeReal(a.temporario);
    const canonica = MIMES_MANUTENCAO[mime];
    if (!canonica || !DECLARADAS_MANUTENCAO.includes(declarada))
      return { erros: [''], mime, extensao: declarada };
    return { erros: [], mime, extensao: canonica };
  },
  nomeNoDisco: (extensao) => nomeDaManutencao(extensao),
};

export const PERFIS_ARQUIVO = {
  documentos: PERFIL_DOCUMENTOS,
  rh: PERFIL_RH,
  chat: PERFIL_CHAT,
  manutencao: PERFIL_MANUTENCAO,
} as const;
