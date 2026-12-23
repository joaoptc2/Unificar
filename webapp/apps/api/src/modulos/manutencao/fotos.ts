/**
 * Foto da OS e do chamado público (docs/porte-manutencao.md MA66, MA81,
 * MA84; DM4, XM4, XM14), sobre o serviço de arquivos do núcleo (perfil
 * `manutencao`): o multipart lido em FLUXO com o teto do pedido (413 sem ler
 * o resto), o arquivo num temporário, a validação do PHP (até 5 MB, MIME
 * real e extensão declarada) e a gravação atômica na raiz PRIVADA, com o
 * token do PHP `os_photos/<nome>`.
 *
 * Como no uploadFile do PHP, a foto recusada não derruba o pedido: o
 * registro é gravado sem ela — e a resposta avisa (XM14). Sem raiz privada
 * configurada, a foto é recusada (nunca vai para a pasta pública).
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyRequest } from 'fastify';
import {
  PERFIL_MANUTENCAO,
  apagarSemErro,
  contarBytesDoPedido,
  destinoDoEnvio,
  gravarAtomico,
  lerFormularioEmFluxo,
  raizesDaConfig,
  type ArquivoRecebido,
} from '../../nucleo/arquivos';
import type { Config } from '../../config';

/** Subpasta das fotos (o subdir do PHP). */
export const SUBPASTA_FOTOS = 'os_photos';

/** Mensagens das recusas do envio (textos do app). */
export const MENSAGENS_ENVIO = {
  semPasta: 'Não foi possível receber o arquivo.',
  pedidoGrande: 'O envio passou do tamanho máximo (6 MB). Escolha uma foto menor.',
};

export interface FormularioComFoto {
  campos: Record<string, string>;
  arquivo: ArquivoRecebido | null;
  /** Veio um arquivo acima do teto (descartado pelo parser). */
  descartado: boolean;
  /** Campos que passaram do teto por campo. */
  cortados: Set<string>;
}

/** Pasta de destino das fotos (a raiz privada) ou null sem STORAGE_DIR. */
export function pastaDasFotos(config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>): string | null {
  return destinoDoEnvio(PERFIL_MANUTENCAO, raizesDaConfig(config), { sub: SUBPASTA_FOTOS })?.pasta ?? null;
}

/**
 * Lê o multipart (ou o JSON, sem foto) — o arquivo vai para um temporário na
 * pasta das fotos (ou numa pasta temporária do sistema, se não houver raiz
 * privada: aí ele será recusado e apagado).
 */
export async function lerFormularioComFoto(
  req: FastifyRequest,
  config: Config,
  camposAceitos: ReadonlySet<string>,
  tetoPedido: number,
): Promise<FormularioComFoto> {
  if (!req.isMultipart()) {
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    const campos: Record<string, string> = {};
    for (const k of camposAceitos) {
      const v = corpo[k];
      if (typeof v === 'string') campos[k] = v;
      else if (typeof v === 'number' && Number.isFinite(v)) campos[k] = String(v);
    }
    return { campos, arquivo: null, descartado: false, cortados: new Set() };
  }
  contarBytesDoPedido(req, tetoPedido);
  const pasta = pastaDasFotos(config) ?? join(tmpdir(), 'unificar-manutencao-recusadas');
  return lerFormularioEmFluxo(req, pasta, {
    campoArquivo: 'foto',
    camposAceitos,
    mensagens: MENSAGENS_ENVIO,
  });
}

/**
 * A foto recebida, conferida como o PHP confere e gravada no nome
 * definitivo. Devolve o token (`os_photos/<nome>`) ou null quando recusada
 * (o temporário é apagado nos dois casos).
 */
export async function gravarFoto(
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>,
  arquivo: ArquivoRecebido | null,
): Promise<{ token: string; caminho: string } | null> {
  if (!arquivo) return null;
  try {
    const destino = destinoDoEnvio(PERFIL_MANUTENCAO, raizesDaConfig(config), { sub: SUBPASTA_FOTOS });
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
