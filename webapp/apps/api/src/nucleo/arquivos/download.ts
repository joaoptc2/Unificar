/**
 * Download autenticado (docs/porte-nucleo.md §3.3, NC55, XN18): o envio em
 * fluxo de um arquivo já conferido, com o nome no Content-Disposition seguro
 * (RFC 6266, X8 de Documentos), `nosniff`, CSP `sandbox` e sem cache; e a
 * regra de download POR TIPO do RH (o DownloadController do PHP), que as
 * rotas dos módulos usam declarando a permissão de cada tipo.
 */
import { lstat, open } from 'node:fs/promises';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '@unificar/db';
import { Nucleo, separarPermKey, type PermKey } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import type { ContextoAutenticado, PermRota } from '../../tipos';
import { QUALQUER_USUARIO } from '../../tipos';
import { mimeReal } from './mime';
import { basenamePhp, extensaoComoOPhp } from './nomes';
import type { PerfilArquivo } from './perfis';
import { caminhoDoToken, type RaizesDeArquivo } from './raizes';

const MN = Nucleo.MENSAGENS_NUCLEO;

/** O MIME gravado, se bem formado; senão application/octet-stream (X8). */
export function tipoParaEnvio(mime: string | null | undefined): string {
  const m = (mime ?? '').trim().toLowerCase();
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(m) ? m : 'application/octet-stream';
}

/**
 * Content-Disposition seguro (X8, PD17): filename em ASCII (acentos tirados,
 * sem aspas, barra invertida nem controles) e filename* com o nome em UTF-8
 * (RFC 6266). O nome é o basename() do original, como no PHP. `modo`:
 * 'attachment' (Documentos) ou 'inline' (o RH abre no navegador, XN18).
 */
export function disposicaoDoArquivo(
  nomeOriginal: string,
  modo: 'attachment' | 'inline' = 'attachment',
): string {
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
  return `${modo}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/**
 * Envia um arquivo cujo caminho real já foi conferido (caminhoDoToken): em
 * fluxo, com o tamanho, o tipo e os cabeçalhos de segurança. Arquivo que
 * sumiu entre a conferência e a abertura → 404 com `naoAcessivel`.
 */
export async function enviarArquivoDoDisco(
  reply: FastifyReply,
  caminhoReal: string,
  opcoes: { nome: string; mime: string | null; disposicao?: 'attachment' | 'inline'; naoAcessivel: string },
): Promise<FastifyReply> {
  let fluxo;
  let tamanho: number;
  try {
    tamanho = (await lstat(caminhoReal)).size;
    const arq = await open(caminhoReal, 'r');
    fluxo = arq.createReadStream({ highWaterMark: 64 * 1024 });
  } catch {
    return reply.code(404).type('text/plain; charset=utf-8').send(opcoes.naoAcessivel);
  }
  return reply
    .type(tipoParaEnvio(opcoes.mime))
    .header('content-disposition', disposicaoDoArquivo(opcoes.nome, opcoes.disposicao))
    .header('content-length', String(tamanho))
    .header('x-content-type-options', 'nosniff')
    .header('content-security-policy', "default-src 'none'; sandbox")
    .send(fluxo);
}

// ---------------------------------------------------------------------------
// Download por tipo (NC55)
// ---------------------------------------------------------------------------

export interface LinhaDoArquivo {
  /** O token gravado (file_path, resume_path...). */
  token: string | null;
  /** O nome para baixar (o original, o título); vazio = o nome no disco. */
  nome: string | null;
}

export interface TipoDeDownload {
  perfil: PerfilArquivo;
  /** As permissões do tipo (basta uma): o core_require/core_can do PHP. */
  perms: readonly PermKey[];
  /**
   * Alternativa à permissão, conferida com a linha (o comprovante de vacina
   * do PRÓPRIO funcionário). Sem ela, quem não tem a permissão recebe 403
   * antes de a linha ser lida.
   */
  ouSe?: (ctx: ContextoAutenticado, db: Db, id: number) => Promise<boolean>;
  /** Regra extra de leitura depois da permissão (o comunicado vigente para quem não gerencia): false = 403. */
  podeLer?: (ctx: ContextoAutenticado, db: Db, id: number) => Promise<boolean>;
  buscar(db: Db, id: number): Promise<LinhaDoArquivo | null>;
  /** Pede o anexo do canal de denúncias (só o tipo da comissão). */
  permitirDenuncias?: boolean;
}

/** O config.perm da rota: a união das permissões dos tipos; com alguma alternativa, qualquer pessoa logada. */
export function permDaRotaDeDownload(tipos: Readonly<Record<string, TipoDeDownload>>): PermRota {
  const lista = Object.values(tipos);
  if (lista.some((t) => t.ouSe)) return QUALQUER_USUARIO;
  return [...new Set(lista.flatMap((t) => t.perms))];
}

/** O nome que vai no Content-Disposition: o original, ou o do disco; sem extensão, ganha a do arquivo. */
function nomeParaBaixar(nome: string | null, caminhoReal: string): string {
  const escolhido = nome && nome !== '' ? nome : basenamePhp(caminhoReal);
  if (extensaoComoOPhp(escolhido) !== '') return escolhido;
  const ext = extensaoComoOPhp(caminhoReal);
  return ext ? `${escolhido}.${ext}` : escolhido;
}

/**
 * O DownloadController do RH, genérico: `tipo` e `id` obrigatórios (400
 * "Requisição inválida."), tipo desconhecido (400 "Tipo inválido."), a
 * permissão DAQUELE tipo (403), a linha (404 "Arquivo não encontrado."), o
 * arquivo pelo token (404 "Arquivo não disponível."), a auditoria `download`
 * com o tipo e o id ANTES de enviar, e o envio com o MIME do arquivo.
 */
export async function baixarPorTipo(
  req: FastifyRequest,
  reply: FastifyReply,
  tipos: Readonly<Record<string, TipoDeDownload>>,
  raizes: RaizesDeArquivo,
  pedido: { tipo: string; id: number },
): Promise<FastifyReply> {
  const texto = (status: number, mensagem: string) =>
    reply.code(status).type('text/plain; charset=utf-8').send(mensagem);
  if (pedido.tipo === '' || !(pedido.id > 0)) return texto(400, MN.requisicaoInvalida);
  if (!Object.hasOwn(tipos, pedido.tipo)) return texto(400, MN.tipoInvalido);
  const t = tipos[pedido.tipo]!;
  const ctx = autenticado(req);
  const { db } = req.server.deps.banco;

  let temPermissao = false;
  for (const pk of t.perms) {
    const [modulo, chave] = separarPermKey(pk);
    if (await ctx.permissoes.pode(ctx.usuario.id, modulo, chave)) {
      temPermissao = true;
      break;
    }
  }
  if (!temPermissao && !t.ouSe) return texto(403, 'Sem permissão.');
  const linha = await t.buscar(db, pedido.id);
  if (linha && !temPermissao && !(await t.ouSe!(ctx, db, pedido.id))) return texto(403, 'Sem permissão.');
  if (linha && t.podeLer && !(await t.podeLer(ctx, db, pedido.id))) return texto(403, 'Sem permissão.');
  if (!linha?.token) return texto(404, MN.arquivoNaoEncontrado);

  const real = await caminhoDoToken(t.perfil, raizes, linha.token, {
    unidade: ctx.sessao.hospitalId,
    permitirDenuncias: t.permitirDenuncias === true,
  });
  if (!real) return texto(404, MN.arquivoNaoDisponivel);

  await ctx.auditar('download', pedido.tipo, pedido.id);
  return enviarArquivoDoDisco(reply, real, {
    nome: nomeParaBaixar(linha.nome, real),
    mime: await mimeReal(real),
    disposicao: 'inline',
    naoAcessivel: MN.arquivoNaoDisponivel,
  });
}
