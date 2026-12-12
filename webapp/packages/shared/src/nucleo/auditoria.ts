/**
 * Contratos da tela de auditoria e da atividade recente (NC36, NC37), com o
 * IP mascarado e a revelação auditada (XN10, §4.3) e a paginação por cursor
 * (XN11, §4.4) de docs/porte-nucleo.md. A gravação (Core\Audit::log) já está
 * portada em apps/api/src/nucleo/auditoria.ts.
 */
import { z } from 'zod';
import { DataHoraBanco, IdLongo } from './comum';

/** Linhas por página da tela (o PHP mostrava as 300 últimas de uma vez). */
export const AUDITORIA_POR_PAGINA = 50;
/** Linhas da atividade recente da Visão geral (admin.php:257). */
export const ATIVIDADE_RECENTE_LINHAS = 12;
/** O filtro começa por estes, seguidos dos módulos instalados (admin.php:1412). */
export const MODULOS_FIXOS_AUDITORIA = ['core', 'admin'] as const;

/** A ação gravada quando alguém revela o IP de uma linha (módulo admin, entidade audit_log). */
export const ACAO_IP_REVELADO = 'audit.ip_revelado';

/**
 * ?modulo=&antes=: o módulo como o PHP lê (trim; vazio = todos; comparado
 * por igualdade, então um valor desconhecido só traz a lista vazia) e o
 * cursor como texto, lido com (int) no servidor (0 ou inválido = do começo).
 */
export const FiltroAuditoria = z.object({
  modulo: z.string().max(200).trim().default(''),
  antes: z.string().max(32).default(''),
});
export type FiltroAuditoria = z.input<typeof FiltroAuditoria>;

/**
 * Uma linha da tela (NC36): sem `details`, que a tela do PHP nunca mostrou,
 * e com o IP mascarado. `entidade` já vem como o PHP a monta
 * (`<entidade> #<id>` aparado de " #"); `usuario` é o nome (nulo = "—");
 * `modulo` nulo = "core" no selo.
 */
export const LinhaAuditoria = z.object({
  id: IdLongo,
  em: DataHoraBanco,
  usuario: z.string().nullable(),
  modulo: z.string().nullable(),
  acao: z.string(),
  entidade: z.string(),
  ipMascarado: z.string().nullable(),
});
export type LinhaAuditoria = z.infer<typeof LinhaAuditoria>;

export const PaginaAuditoria = z.object({
  itens: z.array(LinhaAuditoria).max(AUDITORIA_POR_PAGINA),
  /** O `antes` da página seguinte ("Mais antigos"); nulo quando acabou. */
  proximoAntes: IdLongo.nullable(),
  /** As opções do filtro: core, admin e os módulos instalados. */
  modulos: z.array(z.string()),
});
export type PaginaAuditoria = z.infer<typeof PaginaAuditoria>;

/** Atividade recente (NC37): as 12 últimas, sem entidade nem IP. */
export const AtividadeRecente = z.object({
  itens: z
    .array(LinhaAuditoria.pick({ id: true, em: true, usuario: true, modulo: true, acao: true }))
    .max(ATIVIDADE_RECENTE_LINHAS),
});
export type AtividadeRecente = z.infer<typeof AtividadeRecente>;

/** :id de uma linha de audit_log (BIGINT). */
export const ParamIdAuditoria = z.object({
  id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export type ParamIdAuditoria = z.infer<typeof ParamIdAuditoria>;

/** Resposta de "Mostrar IP" (POST com CSRF, auditada). */
export const IpRevelado = z.object({
  id: IdLongo,
  ip: z.string().nullable(),
});
export type IpRevelado = z.infer<typeof IpRevelado>;

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function ipv4Valido(ip: string): RegExpExecArray | null {
  const m = IPV4.exec(ip);
  return m && m.slice(1).every((o) => Number(o) <= 255) ? m : null;
}

/** Os 8 grupos de um IPv6 (com `::` expandido), ou nulo se não for um. */
function gruposIpv6(ip: string): string[] | null {
  if (!/^[0-9a-fA-F:]+$/.test(ip) || ip.split('::').length > 2) return null;
  const [esq = '', dir] = ip.split('::');
  const a = esq === '' ? [] : esq.split(':');
  const b = dir === undefined || dir === '' ? [] : dir.split(':');
  const faltam = 8 - a.length - b.length;
  if (dir === undefined ? faltam !== 0 : faltam < 1) return null;
  const grupos = [...a, ...Array<string>(dir === undefined ? 0 : faltam).fill('0'), ...b];
  if (grupos.some((g) => g.length < 1 || g.length > 4)) return null;
  return grupos.map((g) => g.toLowerCase().replace(/^0+(?=.)/, ''));
}

/**
 * IP como a lista mostra (§4.3): IPv4 com o último octeto trocado por `x`
 * (`10.0.0.x`); IPv6 com os 4 primeiros grupos e `::x`; o IPv4 dentro de um
 * IPv6 (`::ffff:10.0.0.1`) como IPv4; vazio ou nulo → nulo (a tela mostra
 * "—"); qualquer outra coisa → `x` (nunca devolve o valor cru).
 */
export function mascararIp(ip: string | null): string | null {
  const v = (ip ?? '').trim();
  if (v === '') return null;
  const mapeado = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(v);
  const v4 = ipv4Valido(mapeado?.[1] ?? v);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.x`;
  const g = gruposIpv6(v);
  if (g) return `${g.slice(0, 4).join(':')}::x`;
  return 'x';
}
