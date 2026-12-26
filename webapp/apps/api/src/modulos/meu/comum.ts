/**
 * Peças comuns do Meu espaço (docs/porte-meu-espaco.md): a recusa com o
 * status e o texto do PHP, o SQL cru do mysql2, o link no formato antigo dos
 * avisos, o aviso pelo `notificar()` do núcleo com o corte U6 e o relógio
 * de São Paulo.
 *
 * Tudo aqui é PESSOAL (MS3): nenhuma função recebe "de quem" como parâmetro
 * vindo do pedido — quem chama passa o id da sessão. Nada aqui loga texto de
 * usuário: só ids e contagens (LGPD).
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { PERM_KEYS, type PermKey } from '@unificar/shared';
import type { Db } from '@unificar/db';
import { autenticado } from '../../contextos/autenticado';
import { agoraSaoPaulo, hojeSaoPaulo } from '../../nucleo/datas';
import { notificar } from '../../nucleo/notificacoes';
import { caberNoAviso } from '../manutencao/avisos';

export const SLUG_MEU = 'meu' as const;

/** Qualquer chave do módulo: o "Hoje" (sempre no menu do PHP) e o que vale para todo dono de alguma permissão. */
export const QUALQUER_CHAVE_DO_MEU: readonly PermKey[] = PERM_KEYS.filter((k) => k.startsWith('meu:'));

/** Uma recusa da regra do Meu espaço: status HTTP, código e o texto do PHP. */
export class RecusaMeu extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

/** A RecusaMeu vira a resposta; o resto sobe para o tratador do núcleo. */
export function recusar(reply: FastifyReply, e: unknown): FastifyReply {
  if (e instanceof RecusaMeu) return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
  throw e;
}

export const naoEncontrado = (mensagem: string) => new RecusaMeu(404, 'nao_encontrado', mensagem);
export const invalido = (mensagem: string) => new RecusaMeu(422, 'invalido', mensagem);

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

/** A transação do Drizzle no lugar de um Db (aninhar vira SAVEPOINT). */
export function comoDb(tx: unknown): Db {
  return tx as Db;
}

/** Quem está logado: o id e o nome da sessão (Auth::id e Auth::user do PHP). */
export interface Eu {
  id: number;
  nome: string;
}

export function euDe(req: FastifyRequest): Eu {
  const u = autenticado(req).usuario;
  return { id: Number(u.id), nome: String(u.name ?? '') };
}

/** O relógio do módulo (injetável nos testes): agora, hoje e agora em São Paulo (MS4). */
export interface Relogio {
  agora: () => Date;
}

export const RELOGIO_REAL: Relogio = { agora: () => new Date() };

export function hojeDe(r: Relogio): string {
  return hojeSaoPaulo(r.agora());
}

export function agoraDe(r: Relogio): string {
  return agoraSaoPaulo(r.agora());
}

/**
 * core_module_url('meu', [...]) no formato que o núcleo grava nos avisos
 * (`index.php?m=meu&page=...`, sem a base: o tradutor leva ao app; XMS19).
 * Os valores passam pelo encodeURIComponent, como o http_build_query.
 */
export function linkMeu(parametros: Record<string, string | number>): string {
  const q = Object.entries({ m: SLUG_MEU, ...parametros })
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `index.php?${q}`;
}

/** Quebras e nulos viram espaço: o título do sino é de uma linha (XMS20; o PHP gravava como veio). */
export function umaLinha(texto: string): string {
  return texto.replace(/[\r\n\0]/g, ' ');
}

/** mb_substr($t, 0, $n): os primeiros n pontos de código. */
export function cortar(texto: string, n: number): string {
  const p = Array.from(texto);
  return p.length > n ? p.slice(0, n).join('') : texto;
}

/**
 * Notifications::add do PHP pelo `notificar()` do núcleo, com o corte U6
 * (caberNoAviso) antes: um destinatário, módulo 'meu'.
 */
export async function avisar(
  db: Db,
  aviso: { para: number; tipo: string; titulo: string; mensagem: string | null; link: string },
): Promise<void> {
  const cabido = caberNoAviso({
    tipo: aviso.tipo,
    titulo: umaLinha(aviso.titulo),
    mensagem: aviso.mensagem ?? '',
    link: aviso.link,
  });
  await notificar(db, {
    destinatarios: [aviso.para],
    modulo: SLUG_MEU,
    tipo: cabido.tipo,
    titulo: cabido.titulo,
    mensagem: aviso.mensagem === null ? null : cabido.mensagem,
    link: cabido.link,
  });
}

/** O id do caminho como número (ParamId já garante o formato). */
export function idDe(p: { id: number | string }): number {
  return Number(p.id);
}
