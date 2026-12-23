/**
 * Peças comuns das rotas do Planejamento: a recusa no formato do app, a
 * permissão conferida no handler, as conversões do PHP do módulo
 * (plan_date_or_null, plan_color_or_null, plan_id_list, plan_labels_list,
 * os cortes por code point), os tetos das colunas (XPL7), os usuários ativos
 * das listas de escolha (PL8, com os inativos já gravados da XPL38) e a
 * notificação pelo notificar() do núcleo com o link no formato antigo (XPL1).
 */
import { and, asc, eq, getTableName, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { AnyMySqlColumn } from 'drizzle-orm/mysql-core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { users, type Db } from '@unificar/db';
import {
  bytesUtf8,
  listaEtiquetas,
  mbStrlen,
  mbSubstr,
  trimPhp,
  deJs,
  corOuNulo as corDoPhp,
} from '@unificar/diagramas';
import { Planejamento } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { agoraSaoPaulo, hojeSaoPaulo } from '../../nucleo/datas';
import { notificar } from '../../nucleo/notificacoes';
import { Recusa } from '../intranet/papel';

export { Recusa };

const { MENSAGENS_PLANEJAMENTO: M, LIMITES_PLANEJAMENTO: L } = Planejamento;
export { M, L };

/**
 * A coluna com o nome da tabela. Num select de uma tabela só, o Drizzle
 * escreve as colunas dos campos `sql` sem a tabela — dentro de uma
 * subconsulta, `id` seria a coluna da tabela de dentro (ou ambígua).
 */
export const col = (c: AnyMySqlColumn): SQL =>
  sql`${sql.identifier(getTableName(c.table))}.${sql.identifier(c.name)}`;

/** A recusa vira a resposta; qualquer outro erro sobe para o tratador do app. */
export function responderRecusa(reply: FastifyReply, erro: unknown): FastifyReply {
  if (erro instanceof Recusa)
    return reply.code(erro.status).send({ erro: erro.codigo, mensagem: erro.message });
  throw erro;
}

/** core_can('<chave>') do módulo, para a pessoa da sessão. */
export async function pode(req: FastifyRequest, chave: string): Promise<boolean> {
  const ctx = autenticado(req);
  return ctx.permissoes.pode(ctx.usuario.id, 'planejamento', chave);
}

export const usuarioId = (req: FastifyRequest): number => autenticado(req).usuario.id;

/** date('Y-m-d') e date('Y-m-d H:i:s') no fuso de São Paulo (o do PHP). */
export const hoje = (): string => hojeSaoPaulo();
export const agora = (): string => agoraSaoPaulo();

/** plan_date_or_null: só AAAA-MM-DD que exista no calendário. */
export function dataOuNulo(v: unknown): string | null {
  const s = trimPhp(texto(v));
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (a < 1 || me < 1 || me > 12 || d < 1) return null;
  const dias = new Date(Date.UTC(a, me, 0)).getUTCDate();
  return d <= dias ? s : null;
}

/** (string) $v de um campo de formulário (número, texto, bool). */
export function texto(v: unknown): string {
  if (v === undefined || v === null || v === false) return '';
  if (v === true) return '1';
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint' ? String(v) : '';
}

/** plan_color_or_null. */
export const corOuNulo = (v: unknown): string | null => corDoPhp(deJs(v ?? ''));

/** plan_labels_list sobre o que veio do formulário (texto com vírgulas ou lista). */
export const etiquetas = (v: unknown): string[] => listaEtiquetas(deJs(v ?? ''));

/**
 * seg2-01: as etiquetas como digitadas no formulário do quadro e do cartão, com teto próprio
 * de entrada (XPL34). O que passa disso nunca caberia na coluna (30 etiquetas de 40 caracteres
 * com vírgula e espaço somam 1 259) e só serviria para gastar o processo; 400 com mensagem própria.
 */
export function etiquetasDaEntrada(v: string | undefined): string[] {
  if (v !== undefined && v.length > L.etiquetasEntrada)
    throw new Recusa(400, 'etiquetas_entrada', M.etiquetasEntradaGrandes(L.etiquetasEntrada));
  return etiquetas(v ?? '');
}

/** plan_id_list: inteiros positivos, sem repetir, até `max`. */
export function listaIds(v: readonly number[] | undefined, max = 500): number[] {
  const out: number[] = [];
  for (const x of v ?? []) {
    const n = Math.trunc(x) || 0;
    if (n > 0 && !out.includes(n)) out.push(n);
  }
  return out.slice(0, max);
}

/** mb_substr(trim($v), 0, $n). */
export const cortar = (v: unknown, n: number): string => mbSubstr(trimPhp(texto(v)), n);

/** `X ?: null` do PHP para um texto já cortado: '' e '0' são falsos. */
export const ouNulo = (s: string): string | null => (s === '' || s === '0' ? null : s);

/**
 * O valor JSON (já lido pelo Fastify) tem mais de `limite` níveis de listas e
 * objetos? Sem recursão (uma pilha explícita): 20 000 níveis não estouram a
 * pilha do V8, como estourariam no JSON.stringify (seg1-03).
 */
export function profundidadeMaiorQue(v: unknown, limite: number): boolean {
  const pilha: [unknown, number][] = [[v, 1]];
  while (pilha.length > 0) {
    const [atual, nivel] = pilha.pop()!;
    if (atual === null || typeof atual !== 'object') continue;
    if (nivel > limite) return true;
    for (const filho of Array.isArray(atual) ? atual : Object.values(atual as Record<string, unknown>)) {
      if (filho !== null && typeof filho === 'object') pilha.push([filho, nivel + 1]);
    }
  }
  return false;
}

/** (int) $v ?: null — id de formulário (0, vazio, ausente = nenhum). */
export const idOuNulo = (v: number | null | undefined): number | null => (v && v > 0 ? Math.trunc(v) : null);

/**
 * XPL7: texto acima do tamanho de uma coluna TEXT (65 535 bytes) — no PHP, o
 * banco em modo estrito derruba o pedido (erro 1406 → 500). Aqui, 422 com o campo.
 */
export function exigirCabeTexto(campo: string, valor: string | null): void {
  if (valor !== null && bytesUtf8(valor) > L.bytesTexto)
    throw new Recusa(422, 'texto_grande', M.textoGrande(campo));
}

/**
 * XPL7: etiquetas unidas acima da coluna (500 no quadro, 255 no cartão). fid2-01: a coluna
 * (utf8mb4) conta caracteres — code points, como o mb_strlen —, não as unidades UTF-16 do
 * `.length`: emoji contava 2 e recusava etiquetas que cabem (e que o PHP grava).
 */
export function exigirCabemEtiquetas(unidas: string | null, max: number): void {
  if (unidas !== null && mbStrlen(unidas) > max) {
    throw new Recusa(422, 'etiquetas_grandes', M.etiquetasGrandes(max));
  }
}

/** Usuário ativo? (o "SELECT id FROM users WHERE id = ? AND active = 1" do PHP). */
export async function usuarioAtivo(db: Db, id: number | null): Promise<number | null> {
  if (!id) return null;
  const [u] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, id), eq(users.active, true)))
    .limit(1);
  return u ? u.id : null;
}

/**
 * XPL38 (decisão do dono de 23/12/2026, "Deixa para o app novo"): o responsável já gravado
 * (`atual`) continua aceito mesmo que tenha ficado inativo — no PHP, editar e salvar o
 * apagava. Escolher um inativo NOVO continua anulado, como no PHP (usuarioAtivo).
 */
export async function usuarioMantido(
  db: Db,
  id: number | null,
  atual: number | null,
): Promise<number | null> {
  if (id && atual && id === atual) return id;
  return await usuarioAtivo(db, id);
}

/**
 * plan_users_active (PL8): id e nome dos ativos, por nome. XPL38: os `mantidos` (o que já
 * está gravado no plano, nos itens, nos cartões ou na lista de membros) entram mesmo
 * inativos, marcados `inativo` — a tela os mostra como "(inativo)".
 */
export async function usuariosAtivos(
  db: Db,
  mantidos: readonly (number | null)[] = [],
): Promise<Planejamento.UsuarioAtivo[]> {
  const ids = [...new Set(mantidos.filter((m): m is number => typeof m === 'number' && m > 0))];
  const linhas = await db
    .select({ id: users.id, nome: users.name, ativo: users.active })
    .from(users)
    .where(ids.length > 0 ? or(eq(users.active, true), inArray(users.id, ids)) : eq(users.active, true))
    .orderBy(asc(users.name));
  return linhas.map((u) =>
    u.ativo ? { id: u.id, nome: u.nome ?? '' } : { id: u.id, nome: u.nome ?? '', inativo: true as const },
  );
}

/** Endereço no formato antigo (core_module_url sem o host: XPL1). */
export function linkAntigo(params: Record<string, string | number>): string {
  const q = Object.entries({ m: 'planejamento', ...params })
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `index.php?${q}`;
}

/** Notifications::add(..., 'info', 'planejamento') pelo notificar() do núcleo. */
export async function avisar(
  db: Db,
  destinatario: number,
  titulo: string,
  mensagem: string,
  link: string,
): Promise<void> {
  await notificar(db, {
    destinatarios: [destinatario],
    modulo: 'planejamento',
    tipo: 'info',
    titulo,
    mensagem,
    link,
  });
}
