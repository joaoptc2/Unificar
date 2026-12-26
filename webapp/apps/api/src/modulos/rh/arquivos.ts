/**
 * Arquivos do RH sobre o serviço de arquivos do núcleo (docs/porte-rh.md
 * RHA13–RHA22; perfil `rh`): o multipart lido em FLUXO com o teto do pedido,
 * o arquivo num temporário na pasta de destino, a validação do Upload::handle
 * (até 5 MB, extensões fechadas, MIME real, parando no primeiro erro), o nome
 * aleatório `<32 hex>_<unix>.<ext>` e a gravação atômica; as subpastas
 * públicas (`employees`, `photos`, `announcements`, `rewards`) e as privadas
 * separadas, com os tokens do PHP (`uploads/<sub>/<nome>` e
 * `storage/uploads/<sub>/<nome>`); apagar e ler procuram nas duas raízes
 * (Upload::delete/resolvePath), recusando "..", NUL e a pasta `complaints/`.
 *
 * Diferença deliberada (XR5): a falha do envio é ERRO e nada é gravado — o
 * PHP ignorava a falha da foto, do atestado, do certificado de treinamento e
 * do anexo de advertência e gravava o registro sem o arquivo (PDR5).
 *
 * Nenhuma linha daqui grava em log o nome do arquivo, o conteúdo ou o caminho.
 */
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import {
  rhEmployeeDocuments,
  rhEmployeeVaccines,
  rhExpirations,
  rhMedicalCertificates,
  rhUserProfile,
} from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../config';
import {
  PERFIL_RH,
  apagarSemErro,
  caminhoDoToken,
  contarBytesDoPedido,
  destinoDoEnvio,
  gravarAtomico,
  lerFormularioEmFluxo,
  raizesDaConfig,
  type ArquivoRecebido,
  type TipoDeDownload,
} from '../../nucleo/arquivos';

const MN = Nucleo.MENSAGENS_NUCLEO;

/** Subpastas do RH desta parte (o subdir do Upload::handle de cada controller). */
export const SUBPASTAS_RH = {
  /** Foto do funcionário (pública no PHP; o app a serve por rota autenticada, DR5). */
  foto: 'employees',
  /** Documentos, EPIs, certificados de treinamento e anexos de advertência. */
  documentos: 'documents',
  /** Arquivo do atestado. */
  atestados: 'certificates',
} as const;

/** Extensões aceitas na foto (o form.php pede imagem; o PHP aceitava a lista toda). */
export const EXTENSOES_FOTO = ['jpg', 'jpeg', 'png'] as const;
/** A foto: as extensões acima e o conteúdo de imagem de verdade, casado com elas (XR21, seg2-04). */
export const OPCOES_FOTO = { extensoes: EXTENSOES_FOTO, soImagens: true } as const;

/** Mensagens das recusas do envio (textos do app). */
export const MENSAGENS_ENVIO_RH = {
  semPasta: 'Não foi possível receber o arquivo.',
  pedidoGrande: 'O envio passou do tamanho máximo (10 MB). Escolha um arquivo menor.',
};

/** Teto do pedido inteiro (o arquivo de 5 MB e o formulário). */
export const TETO_PEDIDO_RH = PERFIL_RH.tetos.pedido;

export interface FormularioRh {
  campos: Record<string, string>;
  arquivo: ArquivoRecebido | null;
  /** Veio um arquivo acima do teto (descartado pelo parser). */
  descartado: boolean;
  cortados: Set<string>;
}

/** Pasta de destino de uma subpasta do RH, ou null sem a raiz configurada. */
export function pastaDoRh(config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>, sub: string): string | null {
  return destinoDoEnvio(PERFIL_RH, raizesDaConfig(config), { sub })?.pasta ?? null;
}

/**
 * Lê o multipart (ou o JSON, sem arquivo). O arquivo vai para um temporário
 * na pasta da subpasta pedida (ou numa pasta temporária do sistema, se não
 * houver raiz: aí ele será recusado e apagado).
 */
export async function lerFormularioRh(
  req: FastifyRequest,
  config: Config,
  camposAceitos: ReadonlySet<string>,
  campoArquivo: string,
  sub: string,
): Promise<FormularioRh> {
  if (!req.isMultipart()) {
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    const campos: Record<string, string> = {};
    for (const k of camposAceitos) {
      const v = corpo[k];
      if (typeof v === 'string') campos[k] = v;
      else if (typeof v === 'number' && Number.isFinite(v)) campos[k] = String(v);
      else if (typeof v === 'boolean') campos[k] = v ? '1' : '';
    }
    return { campos, arquivo: null, descartado: false, cortados: new Set() };
  }
  contarBytesDoPedido(req, TETO_PEDIDO_RH);
  const pasta = pastaDoRh(config, sub) ?? join(tmpdir(), 'unificar-rh-recusados');
  return lerFormularioEmFluxo(req, pasta, {
    campoArquivo,
    camposAceitos,
    mensagens: MENSAGENS_ENVIO_RH,
  });
}

export type ResultadoEnvio =
  | { ok: true; token: string; nomeOriginal: string; bytes: number; caminho: string }
  | { ok: false; erro: string };

/**
 * Upload::handle sobre o arquivo recebido: conferido como o PHP confere e
 * gravado no nome definitivo. O temporário é apagado nos dois casos.
 * `descartado` (acima do teto do parser) e sem arquivo têm os textos do PHP.
 */
export async function gravarArquivoRh(
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>,
  form: Pick<FormularioRh, 'arquivo' | 'descartado'>,
  sub: string,
  opcoes: { extensoes?: readonly string[]; soImagens?: boolean } = {},
): Promise<ResultadoEnvio> {
  if (form.descartado) return { ok: false, erro: MN.arquivoExcedeMb('5') };
  const arquivo = form.arquivo;
  if (!arquivo) return { ok: false, erro: MN.nenhumArquivoEnviado };
  try {
    const destino = destinoDoEnvio(PERFIL_RH, raizesDaConfig(config), { sub });
    if (!destino) return { ok: false, erro: MN.erroAoMover };
    const v = await PERFIL_RH.validar(arquivo, {
      ...(opcoes.extensoes ? { extensoes: opcoes.extensoes } : {}),
      ...(opcoes.soImagens ? { soImagens: true } : {}),
    });
    if (v.erros.length > 0) return { ok: false, erro: v.erros[0]! };
    const { nome, caminho } = await gravarAtomico(destino.pasta, arquivo.temporario, () =>
      PERFIL_RH.nomeNoDisco(v.extensao),
    );
    return {
      ok: true,
      token: destino.token(nome),
      nomeOriginal: arquivo.nome,
      bytes: arquivo.bytes,
      caminho,
    };
  } catch {
    return { ok: false, erro: MN.erroAoMover };
  } finally {
    await apagarSemErro(arquivo.temporario);
  }
}

/** O formulário trouxe um arquivo (escolhido, mesmo que acima do teto)? O `!empty($_FILES[x]['name'])` do PHP. */
export function veioArquivo(form: Pick<FormularioRh, 'arquivo' | 'descartado'>): boolean {
  return form.arquivo !== null || form.descartado;
}

/**
 * Upload::delete: apaga o arquivo do token nas duas raízes (privada e
 * pública), sem nunca alcançar `complaints/`. Falha silenciosa (o PHP usa @unlink).
 */
export async function apagarArquivoRh(
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>,
  token: string | null | undefined,
): Promise<boolean> {
  if (!token) return false;
  const real = await caminhoDoToken(PERFIL_RH, raizesDaConfig(config), token);
  if (!real) return false;
  try {
    await unlink(real);
    return true;
  } catch {
    return false;
  }
}

/** Apaga um arquivo recém-gravado (a transação que o referenciava foi desfeita). */
export async function desfazerEnvio(r: ResultadoEnvio | null): Promise<void> {
  if (r?.ok) await apagarSemErro(r.caminho);
}

// ---------------------------------------------------------------------------
// Download por tipo (RHA19–RHA22): os tipos desta parte
// ---------------------------------------------------------------------------

/**
 * `document` (employee_documents.view) e `certificate` (certificates.view) da
 * parte (a); `expiration` (expirations.view, RHB4: o nome baixado é o título
 * do vencimento) e `vaccine` (vaccines.view OU o próprio funcionário, RHB5) da
 * parte (b). Os da parte (c) — announcement, resume, complaint — entram aqui
 * com as permissões de cada um (§12).
 */
export const TIPOS_DOWNLOAD_RH: Readonly<Record<string, TipoDeDownload>> = {
  document: {
    perfil: PERFIL_RH,
    perms: ['rh:employee_documents.view'],
    async buscar(db, id) {
      const [l] = await db
        .select({ token: rhEmployeeDocuments.filePath, nome: rhEmployeeDocuments.fileOriginalName })
        .from(rhEmployeeDocuments)
        .where(eq(rhEmployeeDocuments.id, id))
        .limit(1);
      return l ? { token: l.token, nome: l.nome } : null;
    },
  },
  certificate: {
    perfil: PERFIL_RH,
    perms: ['rh:certificates.view'],
    async buscar(db, id) {
      const [l] = await db
        .select({ token: rhMedicalCertificates.filePath })
        .from(rhMedicalCertificates)
        .where(eq(rhMedicalCertificates.id, id))
        .limit(1);
      return l ? { token: l.token, nome: null } : null;
    },
  },
  expiration: {
    perfil: PERFIL_RH,
    perms: ['rh:expirations.view'],
    async buscar(db, id) {
      const [l] = await db
        .select({ token: rhExpirations.filePath, nome: rhExpirations.title })
        .from(rhExpirations)
        .where(eq(rhExpirations.id, id))
        .limit(1);
      return l ? { token: l.token, nome: l.nome } : null;
    },
  },
  vaccine: {
    perfil: PERFIL_RH,
    perms: ['rh:vaccines.view'],
    /** O comprovante do PRÓPRIO funcionário (EmployeeAccess::employeeIdOf), sem vaccines.view. */
    async ouSe(ctx, db, id) {
      const [r] = await db
        .select({ funcionario: rhEmployeeVaccines.employeeId })
        .from(rhEmployeeVaccines)
        .where(eq(rhEmployeeVaccines.id, id))
        .limit(1);
      if (!r) return false;
      const [v] = await db
        .select({ funcionario: rhUserProfile.employeeId })
        .from(rhUserProfile)
        .where(eq(rhUserProfile.userId, ctx.usuario.id))
        .limit(1);
      return !!v?.funcionario && Number(v.funcionario) === Number(r.funcionario);
    },
    async buscar(db, id) {
      const [l] = await db
        .select({ token: rhEmployeeVaccines.filePath, nome: rhEmployeeVaccines.fileOriginalName })
        .from(rhEmployeeVaccines)
        .where(eq(rhEmployeeVaccines.id, id))
        .limit(1);
      return l ? { token: l.token, nome: l.nome } : null;
    },
  },
};
