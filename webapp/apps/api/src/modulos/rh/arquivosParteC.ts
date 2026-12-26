/**
 * Arquivos da parte (c) do RH (docs/porte-rh-parte-c.md RHC6, RHC12,
 * RHC29, RHC62): o formulário com MAIS de um arquivo (o comunicado leva a
 * capa e o anexo no mesmo envio) lido em fluxo, a gravação no nome do perfil
 * do RH e os tipos de download desta parte (announcement, resume,
 * complaint) com a permissão de cada um.
 *
 * Nenhuma linha daqui loga nome de arquivo, conteúdo ou caminho.
 */
import { createWriteStream } from 'node:fs';
import { access } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Writable } from 'node:stream';
import { eq, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { rhAnnouncements, rhCandidates, type Db } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import type { Config } from '../../config';
import {
  EnvioInterrompido,
  PERFIL_RH,
  PedidoRecusado,
  nomeComoOPhp,
  apagarSemErro,
  contarBytesDoPedido,
  criarPastaCompartilhada,
  destinoDoEnvio,
  gravarAtomico,
  raizesDaConfig,
  type ArquivoRecebido,
  type TipoDeDownload,
} from '../../nucleo/arquivos';
import { erroDoParserMultipart, pedidoInterrompidoPeloCliente } from '../../nucleo/pedidoInterrompido';
import { departamentoDaConta } from './parteC';
import { linhas } from './comum';
import { PASTA_ESPERA_DO_CANAL, podeVerCanal } from './canal';

const MN = Nucleo.MENSAGENS_NUCLEO;

/** Subpastas desta parte (o subdir do Upload::handle de cada controller). */
export const SUBPASTAS_PARTE_C = {
  /** Capa do comunicado (pública no PHP). */
  capa: 'announcements',
  /** Anexo do comunicado (privado). */
  anexoComunicado: 'announcement_files',
  /** Currículo do candidato (privado). */
  curriculo: 'resumes',
  /** Anexo da denúncia (privado, fora de toda leitura comum). */
  denuncia: 'complaints',
} as const;

export interface FormularioComArquivos {
  campos: Record<string, string>;
  /** Os arquivos recebidos por campo (null = não veio ou sem nome). */
  arquivos: Record<string, ArquivoRecebido | null>;
  /** Os campos de arquivo que passaram do teto (descartados, o UPLOAD_ERR_INI_SIZE). */
  descartados: Set<string>;
  cortados: Set<string>;
}

const paraNada = () =>
  new Writable({
    write(_c, _e, feito) {
      feito();
    },
  });

/**
 * Lê o multipart com vários campos de arquivo (cada um para um temporário na
 * pasta da sua subpasta); JSON sem arquivo vale igual. Em erro, os
 * temporários saem antes da exceção.
 */
export async function lerFormularioComArquivos(
  req: FastifyRequest,
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>,
  camposAceitos: ReadonlySet<string>,
  arquivosAceitos: Readonly<Record<string, string>>,
  tetoDoPedido: number,
): Promise<FormularioComArquivos> {
  const campos: Record<string, string> = {};
  const arquivos: Record<string, ArquivoRecebido | null> = {};
  const descartados = new Set<string>();
  const cortados = new Set<string>();
  if (!req.isMultipart()) {
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    for (const k of camposAceitos) {
      const v = corpo[k];
      if (typeof v === 'string') campos[k] = v;
      else if (typeof v === 'number' && Number.isFinite(v)) campos[k] = String(v);
      else if (typeof v === 'boolean') campos[k] = v ? '1' : '';
    }
    return { campos, arquivos, descartados, cortados };
  }
  contarBytesDoPedido(req, tetoDoPedido);
  const raizes = raizesDaConfig(config);
  const temporarios: string[] = [];
  try {
    for await (const parte of req.parts()) {
      if (parte.type === 'file') {
        const nome = nomeComoOPhp(parte.filename ?? '');
        const sub = arquivosAceitos[parte.fieldname];
        if (!sub || nome === '' || arquivos[parte.fieldname] || descartados.has(parte.fieldname)) {
          await pipeline(parte.file, paraNada());
          continue;
        }
        const destino = destinoDoEnvio(PERFIL_RH, raizes, { sub });
        if (!destino) throw new PedidoRecusado(500, 'sem_pasta', MN.erroAoMover);
        await criarPastaCompartilhada(destino.pasta);
        const temporario = join(destino.pasta, `.envio-${randomBytes(8).toString('hex')}.part`);
        temporarios.push(temporario);
        const saida = createWriteStream(temporario, { flags: 'wx', mode: 0o640 });
        await pipeline(parte.file, saida);
        if (parte.file.truncated) {
          await apagarSemErro(temporario);
          descartados.add(parte.fieldname);
          continue;
        }
        arquivos[parte.fieldname] = {
          nome,
          tipoDoNavegador: parte.mimetype,
          temporario,
          bytes: saida.bytesWritten,
        };
      } else {
        if (!camposAceitos.has(parte.fieldname)) continue;
        if (parte.valueTruncated) cortados.add(parte.fieldname);
        campos[parte.fieldname] = typeof parte.value === 'string' ? parte.value : String(parte.value);
      }
    }
  } catch (e) {
    for (const t of temporarios) await apagarSemErro(t);
    if (e instanceof PedidoRecusado) throw e;
    const codigo = (e as { code?: string }).code;
    if (codigo === 'FST_PARTS_LIMIT' || codigo === 'FST_FILES_LIMIT' || codigo === 'FST_FIELDS_LIMIT') {
      throw new PedidoRecusado(413, 'grande', 'O envio passou do tamanho máximo. Escolha arquivos menores.');
    }
    if (pedidoInterrompidoPeloCliente(req, e)) throw new EnvioInterrompido();
    if (erroDoParserMultipart(e)) throw new PedidoRecusado(400, 'requisicao', 'Requisição inválida.');
    throw e;
  }
  return { campos, arquivos, descartados, cortados };
}

/** Apaga os temporários que sobraram de um formulário. */
export async function descartarFormulario(f: FormularioComArquivos): Promise<void> {
  for (const a of Object.values(f.arquivos)) await apagarSemErro(a?.temporario);
}

export type EnvioParteC =
  { ok: true; token: string; nomeOriginal: string; caminho: string } | { ok: false; erro: string };

/**
 * Upload::handle sobre um arquivo recebido: conferido como o PHP (5 MB,
 * extensões, MIME real; `extensoes` restringe) e gravado no nome do perfil.
 * O temporário sai nos dois casos.
 */
export async function gravarArquivoParteC(
  config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>,
  arquivo: ArquivoRecebido | null,
  descartado: boolean,
  sub: string,
  extensoes?: readonly string[],
): Promise<EnvioParteC> {
  if (descartado) return { ok: false, erro: MN.arquivoExcedeMb('5') };
  if (!arquivo) return { ok: false, erro: MN.nenhumArquivoEnviado };
  try {
    const destino = destinoDoEnvio(PERFIL_RH, raizesDaConfig(config), { sub });
    if (!destino) return { ok: false, erro: MN.erroAoMover };
    const v = await PERFIL_RH.validar(arquivo, extensoes ? { extensoes } : {});
    if (v.erros.length > 0) return { ok: false, erro: v.erros[0]! };
    const { nome, caminho } = await gravarAtomico(destino.pasta, arquivo.temporario, () =>
      PERFIL_RH.nomeNoDisco(v.extensao),
    );
    return { ok: true, token: destino.token(nome), nomeOriginal: arquivo.nome, caminho };
  } catch {
    return { ok: false, erro: MN.erroAoMover };
  } finally {
    await apagarSemErro(arquivo.temporario);
  }
}

// ---------------------------------------------------------------------------
// Download por tipo (RHC6; C/DownloadController.php:77-115)
// ---------------------------------------------------------------------------

/**
 * `announcement` (announcements.view; quem não gerencia comunicados só baixa
 * o anexo do comunicado que pode ler), `resume` (recruitment.view ou
 * talent_pool.view; o nome entregue é o do candidato) e `complaint`
 * (complaints.view, com a regra do administrador global da DR204).
 */
export function tiposDeDownloadParteC(
  config: Pick<Config, 'RH_CANAL_ADMIN_GLOBAL' | 'UPLOADS_DIR' | 'STORAGE_DIR'>,
): Readonly<Record<string, TipoDeDownload>> {
  const pastaDenuncias = destinoDoEnvio(PERFIL_RH, raizesDaConfig(config), {
    sub: SUBPASTAS_PARTE_C.denuncia,
  })?.pasta;
  return {
    announcement: {
      perfil: PERFIL_RH,
      perms: ['rh:announcements.view'],
      async podeLer(ctx, db, id) {
        const gerencia =
          (await ctx.permissoes.pode(ctx.usuario.id, 'rh', 'announcements.create')) ||
          (await ctx.permissoes.pode(ctx.usuario.id, 'rh', 'announcements.edit'));
        if (gerencia) return true;
        return comunicadoLegivel(db, id, await departamentoDaConta(db, ctx.usuario.id));
      },
      async buscar(db, id) {
        const [l] = await db
          .select({ token: rhAnnouncements.attachmentPath, nome: rhAnnouncements.attachmentName })
          .from(rhAnnouncements)
          .where(eq(rhAnnouncements.id, id))
          .limit(1);
        return l ? { token: l.token, nome: l.nome } : null;
      },
    },
    resume: {
      perfil: PERFIL_RH,
      perms: ['rh:recruitment.view', 'rh:talent_pool.view'],
      async buscar(db, id) {
        const [l] = await db
          .select({ token: rhCandidates.resumePath, nome: rhCandidates.fullName })
          .from(rhCandidates)
          .where(eq(rhCandidates.id, id))
          .limit(1);
        return l ? { token: l.token, nome: l.nome } : null;
      },
    },
    complaint: {
      perfil: PERFIL_RH,
      perms: ['rh:complaints.view'],
      permitirDenuncias: true,
      async podeLer(ctx, db) {
        return podeVerCanal(db, ctx.permissoes, config, ctx.usuario.id, 'complaints.view');
      },
      async buscar(db, id) {
        const [l] = linhas<{ token: string | null; nome: string | null }>(
          await db.execute(
            sql`SELECT attachment_path AS token, attachment_name AS nome FROM rh_complaints WHERE id = ${id} LIMIT 1`,
          ),
        );
        if (!l) return null;
        // seg1-04: até a tarefa da hora seguinte, o anexo espera em complaints/.espera/
        // (o token já aponta para o lugar definitivo).
        const token = l.token ? await tokenDoAnexoNaEspera(pastaDenuncias, l.token) : l.token;
        return { token, nome: l.nome };
      },
    },
  };
}

/** O token do anexo da denúncia: o da espera se o arquivo ainda não foi para complaints/. */
async function tokenDoAnexoNaEspera(pasta: string | undefined, token: string): Promise<string> {
  const m = /^(storage\/uploads\/complaints\/)([0-9a-f]{40}(?:\.[a-z0-9]{1,10})?)$/.exec(token);
  if (!pasta || !m) return token;
  try {
    await access(join(pasta, m[2]!));
    return token;
  } catch {
    try {
      await access(join(pasta, PASTA_ESPERA_DO_CANAL, m[2]!));
      return `${m[1]}${PASTA_ESPERA_DO_CANAL}/${m[2]}`;
    } catch {
      return token;
    }
  }
}

/**
 * Announcement::readableBy para quem não gerencia: marcado para o portal,
 * publicado, vigente e do departamento da pessoa (ou geral).
 */
export async function comunicadoLegivel(db: Db, id: number, departamento: number | null): Promise<boolean> {
  const [l] = linhas<{ ok: number }>(
    await db.execute(sql`
      SELECT 1 AS ok FROM rh_announcements
       WHERE id = ${id} AND show_in_portal = 1
         AND published_at IS NOT NULL AND published_at <= NOW()
         AND (expires_at IS NULL OR expires_at >= CURDATE())
         AND (department_id IS NULL OR department_id = ${departamento ?? 0})
       LIMIT 1`),
  );
  return Boolean(l);
}
