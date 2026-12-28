/**
 * Peças comuns do módulo RH, parte (a) (docs/porte-rh.md §2): as respostas
 * de recusa no formato do RH (422 com TODAS as mensagens na ordem do PHP,
 * RHA41), a paginação (RHA12), o LIKE com curingas escapados, as datas como
 * o PHP as escreve, os nomes de campo da auditoria U2 (RHA100) e o cache do
 * painel no Redis com prazo (RHA101, XR18).
 *
 * Nada aqui loga texto de usuário: só ids e contagens (LGPD).
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import { RH, inteiroPhp } from '@unificar/shared';
import { hojeSaoPaulo } from '../../nucleo/datas';

export const SLUG = 'rh' as const;

/** As linhas de um db.execute do mysql2. */
export function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

/** Linhas afetadas de um UPDATE/DELETE. */
export function afetadas(r: unknown): number {
  const cabecalho = (Array.isArray(r) ? r[0] : r) as { affectedRows?: number };
  return cabecalho?.affectedRows ?? 0;
}

/** O id do INSERT. */
export function idInserido(r: unknown): number {
  const cabecalho = (Array.isArray(r) ? r[0] : r) as { insertId?: number };
  return Number(cabecalho?.insertId ?? 0);
}

/**
 * 422 com as mensagens do PHP, todas, na ordem (RH.ErroValidacaoRh). O PHP
 * as juntava com <br> num aviso só; aqui vão em lista e unidas por quebra de
 * linha em `mensagem` (XR12: texto, nunca HTML).
 */
export function recusar(
  reply: FastifyReply,
  mensagens: string | readonly string[],
  status = 422,
  campos?: readonly string[],
): FastifyReply {
  const erros = typeof mensagens === 'string' ? [mensagens] : [...mensagens];
  return reply.code(status).send({
    erro: status === 404 ? 'nao_encontrado' : status === 409 ? 'conflito' : 'validacao',
    mensagem: erros.join('\n'),
    erros,
    ...(campos && campos.length > 0 ? { campos: [...campos] } : {}),
  });
}

/** 404 com o texto do PHP (XR15: id inexistente nunca responde sucesso). */
export function naoEncontrado(reply: FastifyReply, mensagem: string): FastifyReply {
  return recusar(reply, mensagem, 404);
}

/** Falha de gravação (500) com o texto do PHP, sem a mensagem do banco (PDR13). */
export function falhou(
  reply: FastifyReply,
  mensagem: string,
  req: FastifyRequest,
  erro: unknown,
): FastifyReply {
  const e = erro as { name?: string; code?: string; errno?: number };
  // Só a classe e o código do erro: a mensagem do banco pode trazer valores da linha.
  req.log.error(
    { tipo: e?.name ?? 'Error', codigo: e?.code ?? null, errno: e?.errno ?? null },
    'rh: gravação falhou',
  );
  return reply.code(500).send({ erro: 'falha', mensagem, erros: [mensagem] });
}

/**
 * Recusa decidida DENTRO de uma transação (seg2-01/seg2-03 da revisão 2):
 * lançada depois de travar a linha do funcionário e reconferir a situação
 * dela, desfaz a transação e vira a resposta com o status e o texto.
 */
export class RecusaNaTransacao extends Error {
  constructor(
    readonly status: number,
    readonly mensagem: string,
  ) {
    super(mensagem);
    this.name = 'RecusaNaTransacao';
  }
}

/** A resposta da recusa (ou null, se o erro for outro). */
export function responderRecusa(reply: FastifyReply, erro: unknown): FastifyReply | null {
  return erro instanceof RecusaNaTransacao ? recusar(reply, erro.mensagem, erro.status) : null;
}

/** Aviso de sucesso como o PHP mostraria na tela seguinte. */
export function sucesso<T extends Record<string, unknown>>(mensagem: string, extra?: T) {
  return { mensagem, tipo: 'sucesso' as const, ...(extra ?? ({} as T)) };
}

/**
 * Pagination do RH (H/Pagination.php; RHA12): 20 por página, página pedida
 * corrigida para 1..total de páginas (acima da última vira a última).
 */
export function paginar(total: number, pedida: string | number) {
  const porPagina = RH.LIMITES_RH.porPagina;
  const paginas = Math.max(1, Math.ceil(Math.max(0, total) / porPagina));
  const p = typeof pedida === 'number' ? Math.trunc(pedida) : inteiroPhp(pedida);
  const pagina = Math.max(1, Math.min(p, paginas));
  return { total, pagina, paginas, porPagina, deslocamento: (pagina - 1) * porPagina };
}

/**
 * `%texto%` com os curingas do LIKE escapados: a busca é literal (XR34; o PHP
 * não escapava e "%" ou "_" casavam com tudo, PDR21).
 */
export function likeContendo(texto: string): string {
  return `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** date('d/m/Y', strtotime($iso)) para 'AAAA-MM-DD'. */
export function dataBr(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Sanitize::formatDate: vazio → '-', 'AAAA-MM-DD' → 'dd/mm/aaaa', outro texto como veio. */
export function formatarDataPhp(data: string | null | undefined): string {
  if (!data) return '-';
  return /^\d{4}-\d{2}-\d{2}$/.test(data) ? dataBr(data) : data;
}

/** Hoje no fuso do app (date('Y-m-d') do PHP). */
export const hoje = (): string => hojeSaoPaulo();

/** O valor "sem valor" da auditoria U2 (AuditLog::normalizar): null, false, 0 e '0' contam como vazio. */
function normalizarAuditoria(v: unknown): string {
  if (v === null || v === undefined || v === false || v === 0 || v === '0') return '';
  if (typeof v === 'string') return v.replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '');
  if (typeof v === 'number' || typeof v === 'boolean') return String(v === true ? 1 : v);
  return JSON.stringify(v);
}

/** AuditLog::camposPreenchidos: os NOMES dos campos com valor (cadastro). */
export function camposPreenchidos(novo: Record<string, unknown>): string[] {
  return Object.keys(novo).filter((k) => normalizarAuditoria(novo[k]) !== '');
}

/** AuditLog::camposAlterados: os NOMES dos campos de `novo` cujo valor difere de `antigo`. */
export function camposAlterados(antigo: Record<string, unknown>, novo: Record<string, unknown>): string[] {
  return Object.keys(novo).filter((k) => normalizarAuditoria(antigo[k]) !== normalizarAuditoria(novo[k]));
}

/**
 * Detalhes da auditoria U2 (AuditLog::campos): os ids extras primeiro e
 * depois `campos` (nomes, sem repetição); sem nada, nulo.
 */
export function detalhesU2(
  campos: readonly string[],
  extra: Record<string, number | string | null> = {},
): Record<string, unknown> | null {
  const d: Record<string, unknown> = { ...extra };
  if (campos.length > 0) d.campos = [...new Set(campos.map(String))];
  return Object.keys(d).length > 0 ? d : null;
}

// ---------------------------------------------------------------------------
// Cache do painel (FileCache::forget('dashboard.global.<data>'), RHA101, XR18)
// ---------------------------------------------------------------------------

/** Prefixo das chaves do RH no Redis (o keyPrefix do processo vem antes). */
export const PREFIXO_REDIS_RH = 'rh:';
/** Prazo do cache do painel (o FileCache do PHP guardava 300 s). */
export const SEGUNDOS_CACHE_PAINEL = 300;

/** A chave do painel geral do dia (a parte (c) grava; esta parte só invalida). */
export function chavePainel(dia = hoje()): string {
  return `${PREFIXO_REDIS_RH}painel:global:${dia}`;
}

// parte (d): início — o bloco de vacinas do painel tem cache próprio (DR308, docs/porte-rh-parte-d.md)
/** A chave do bloco do painel com cache próprio (só quem tem a chave do bloco o lê). */
export function chaveDoBlocoDoPainel(bloco: string, dia = hoje()): string {
  return `${PREFIXO_REDIS_RH}painel:${bloco}:${dia}`;
}

/**
 * Os cálculos do painel em andamento no processo, no máximo UM por chave do
 * cache (docs/porte-rh-parte-d.md §17.7 e carga1-01 da revisão 1): com o
 * cache vazio, os pedidos que chegam juntos esperam o mesmo cálculo em vez
 * de repetir cada um o bloco de vacinas (todos os ativos × todos os
 * registros, na memória). `esquecerPainel` só avança a geração: o cálculo em
 * andamento fica velho (não é servido a quem chega depois da gravação nem
 * gravado no cache), mas continua sendo o único da chave — quem chega depois
 * espera ele acabar e então um recálculo só começa. Antes, a gravação soltava
 * o cálculo (`clear()`) e o pedido seguinte abria outro ao lado: com
 * gravações frequentes, as avaliações pesadas se empilhavam sem teto.
 */
export const calculosDoPainel = new Map<string, { geracao: number; valor: Promise<unknown> }>();
let geracaoDoPainel = 0;
export const geracaoAtualDoPainel = (): number => geracaoDoPainel;
// parte (d): fim

/** Cadastro, edição, atestado e anonimização invalidam o painel do dia. Falha do Redis não derruba a gravação. */
export async function esquecerPainel(redis: Redis, req?: FastifyRequest): Promise<void> {
  // parte (d): os cálculos em andamento ficam velhos, sem ser soltos (§17.7 de docs/porte-rh-parte-d.md).
  geracaoDoPainel++;
  try {
    // parte (d): o bloco de vacinas (cache próprio) sai junto com o comum (DR308).
    await redis.del(chavePainel(), chaveDoBlocoDoPainel('vacinas'));
  } catch (e) {
    req?.log.warn({ tipo: (e as Error).name }, 'rh: cache do painel não invalidado');
  }
}

/** Bytes UTF-8 de um texto (as colunas TEXT têm 65 535 bytes). */
export function bytesUtf8(texto: string): number {
  return Buffer.byteLength(texto, 'utf8');
}

/** Caracteres (mb_strlen) de um texto. */
export function caracteres(texto: string): number {
  return [...texto].length;
}

/** O erro (do mysql2 ou embrulhado pelo Drizzle) é a violação da chave única `chave` (1062)? */
export function chaveDuplicada(erro: unknown, chave: string): boolean {
  let atual: unknown = erro;
  for (let i = 0; i < 4 && typeof atual === 'object' && atual !== null; i++) {
    const e = atual as { errno?: unknown; message?: unknown; sqlMessage?: unknown; cause?: unknown };
    if (e.errno === 1062) {
      const texto = [e.sqlMessage, e.message].filter((t) => typeof t === 'string').join(' ');
      return texto.includes(chave);
    }
    atual = e.cause;
  }
  return false;
}

/**
 * O registro `afastamento` que o PHP gravava com o CID ("Afastado por
 * atestado médico de N dia(s) (CID X). Retorno previsto: dd/mm/aaaa.",
 * CertificateController.php:96-108) sai sem o CID (XR29, seg1-02 da revisão
 * 1): a ficha e a impressão mostram o histórico a quem tem só
 * employees.view, e o app já não grava o CID (XR2). Até a virada o PHP de
 * produção continua gravando; a migração do dia da virada
 * (sql/migrations/node/001_rh_cid_fora_do_historico_e_da_agenda.sql, desde a
 * etapa 11; webapp/docs/virada.md, V3) limpa o que ficou no banco com a mesma
 * expressão. O corte na leitura continua: um banco restaurado de antes do D
 * (contingência R2 e volta ao app) ainda traz o CID até a migração rodar.
 */
const AFASTAMENTO_COM_CID =
  /^(Afastado por atestado médico de \d+ dia\(s\)) \(CID .*\)(\. Retorno previsto: \d{2}\/\d{2}\/\d{4}\.)$/s;

export function historicoSemCid(tipo: string, descricao: string): string {
  if (tipo !== 'afastamento') return descricao;
  return descricao.replace(AFASTAMENTO_COM_CID, '$1$2');
}
