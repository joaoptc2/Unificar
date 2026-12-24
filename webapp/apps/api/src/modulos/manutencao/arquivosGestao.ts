/**
 * Arquivos da parte (b) da Manutenção (docs/porte-manutencao.md MA230,
 * MA250, MA256, MA271; DM105, XM111, XM112, XM119): o certificado de
 * calibração (`calibrations/`), a foto da limpeza (`cleaning/`) e a da
 * inspeção (`inspections/`) seguem a regra da foto da OS (DM4) sobre o
 * serviço de arquivos do núcleo (perfil `manutencao`): multipart lido em
 * fluxo com o teto do pedido, a validação do uploadFile do PHP (até 5 MB,
 * MIME real e extensão declarada; PDF aceito), gravação atômica na raiz
 * PRIVADA com o token do PHP `<subpasta>/<nome>`, e servidos só com login,
 * com Content-Disposition e nosniff. Os antigos continuam lidos da pasta
 * pública até o dia D (caminhoDoToken procura nas duas raízes).
 *
 * Nada aqui loga nome de arquivo nem conteúdo (LGPD).
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  PERFIL_MANUTENCAO,
  apagarSemErro,
  basenamePhp,
  caminhoDoToken,
  contarBytesDoPedido,
  destinoDoEnvio,
  enviarArquivoDoDisco,
  gravarAtomico,
  lerFormularioEmFluxo,
  mimeReal,
  raizesDaConfig,
  type ArquivoRecebido,
} from '../../nucleo/arquivos';
import type { Config } from '../../config';
import { MENSAGENS_ENVIO } from './fotos';

/** As subpastas do PHP (o `subdir` do uploadFile). */
export const SUBPASTAS_GESTAO = {
  certificado: 'calibrations',
  limpeza: 'cleaning',
  inspecao: 'inspections',
} as const;
export type SubpastaGestao = (typeof SUBPASTAS_GESTAO)[keyof typeof SUBPASTAS_GESTAO];

export interface FormularioComArquivo {
  campos: Record<string, string>;
  /** Campos de lista que vieram no JSON (marcados, pontos); no multipart vêm como texto JSON. */
  corpoJson: Record<string, unknown> | null;
  arquivo: ArquivoRecebido | null;
  descartado: boolean;
  cortados: Set<string>;
}

/** Pasta de destino (a raiz privada) ou null sem STORAGE_DIR. */
function pastaDa(config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>, sub: SubpastaGestao): string | null {
  return destinoDoEnvio(PERFIL_MANUTENCAO, raizesDaConfig(config), { sub })?.pasta ?? null;
}

/**
 * Lê o multipart (com o arquivo em `campoArquivo`, num temporário da pasta
 * de destino) ou o JSON (sem arquivo). No JSON, o corpo inteiro fica em
 * `corpoJson` para os campos de lista.
 */
export async function lerFormularioComArquivo(
  req: FastifyRequest,
  config: Config,
  opcoes: {
    camposAceitos: ReadonlySet<string>;
    campoArquivo: string;
    subpasta: SubpastaGestao;
    tetoPedido: number;
  },
): Promise<FormularioComArquivo> {
  if (!req.isMultipart()) {
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    const campos: Record<string, string> = {};
    for (const k of opcoes.camposAceitos) {
      const v = corpo[k];
      if (typeof v === 'string') campos[k] = v;
      else if (typeof v === 'number' && Number.isFinite(v)) campos[k] = String(v);
    }
    return { campos, corpoJson: corpo, arquivo: null, descartado: false, cortados: new Set() };
  }
  contarBytesDoPedido(req, opcoes.tetoPedido);
  const pasta = pastaDa(config, opcoes.subpasta) ?? join(tmpdir(), 'unificar-manutencao-recusadas');
  const lido = await lerFormularioEmFluxo(req, pasta, {
    campoArquivo: opcoes.campoArquivo,
    camposAceitos: opcoes.camposAceitos,
    mensagens: MENSAGENS_ENVIO,
  });
  return { ...lido, corpoJson: null };
}

/**
 * O arquivo recebido, conferido como o uploadFile do PHP e gravado no nome
 * definitivo da subpasta. Devolve o token (`<subpasta>/<nome>`) e o caminho,
 * ou null quando recusado (o temporário é apagado nos dois casos).
 */
export async function gravarArquivoGestao(
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>,
  arquivo: ArquivoRecebido | null,
  sub: SubpastaGestao,
): Promise<{ token: string; caminho: string } | null> {
  if (!arquivo) return null;
  try {
    const destino = destinoDoEnvio(PERFIL_MANUTENCAO, raizesDaConfig(config), { sub });
    if (!destino) return null;
    const v = await PERFIL_MANUTENCAO.validar(arquivo);
    if (v.erros.length > 0) return null;
    const { nome, caminho } = await gravarAtomico(destino.pasta, arquivo.temporario, () =>
      PERFIL_MANUTENCAO.nomeNoDisco(v.extensao),
    );
    return { token: destino.token(nome), caminho };
  } catch {
    return null;
  } finally {
    await apagarSemErro(arquivo.temporario);
  }
}

/**
 * Serve o arquivo de um token gravado (privada ou, para os antigos, a pasta
 * pública), só da subpasta esperada; inline para imagem, download para PDF
 * (o certificado é documento regulatório, DM105).
 */
export async function servirArquivoGestao(
  reply: FastifyReply,
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>,
  token: string | null,
  sub: SubpastaGestao,
  mensagem: string,
): Promise<FastifyReply> {
  const caminho =
    token && token.startsWith(`${sub}/`)
      ? await caminhoDoToken(PERFIL_MANUTENCAO, raizesDaConfig(config), token)
      : null;
  if (!caminho) return reply.code(404).type('text/plain; charset=utf-8').send(mensagem);
  const mime = await mimeReal(caminho);
  reply.header('cache-control', 'no-store');
  return enviarArquivoDoDisco(reply, caminho, {
    nome: basenamePhp(caminho),
    mime,
    disposicao: mime === 'application/pdf' ? 'attachment' : 'inline',
    naoAcessivel: mensagem,
  });
}
