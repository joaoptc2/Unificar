/**
 * Tela de auditoria e atividade recente (docs/porte-nucleo.md §3.1; NC36,
 * NC37, XN10, XN11, PDN3): só o administrador global (ADMIN_GLOBAL), como o
 * `m=admin&a=audit` do PHP.
 *
 *  - Lê só as colunas que a tela mostra: nunca `details` (que a tela do PHP
 *    também não mostrava e que o usuário do banco do Node não lê).
 *  - O IP vai mascarado na lista; o completo de uma linha só por um POST com
 *    CSRF que audita quem viu (`audit.ip_revelado`, módulo admin) — §4.3.
 *  - Paginação por cursor (`antes=<id>`, 50 por página), em vez das 300 fixas
 *    (§4.4).
 *  - O filtro "core" traz também as linhas sem módulo, que a tabela do PHP
 *    rotula "core" (PDN3, corrigido aqui).
 */
import { and, desc, eq, isNull, lt, or, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { auditLog, modules as tabelaModulos, users, type Db } from '@unificar/db';
import { ErroApi, Nucleo, SLUGS, inteiroPhp } from '@unificar/shared';
import { autenticado } from '../contextos/autenticado';
import { ADMIN_GLOBAL, NAO_ENCONTRADO_API } from '../tipos';

const N = Nucleo;
const a = auditLog;

/** trim($texto, ' #') do PHP: tira espaços e '#' das duas pontas. */
function aparar(texto: string): string {
  return texto.replace(/^[ #]+|[ #]+$/g, '');
}

/** `<entidade> #<id>` aparado de " #", como a coluna Entidade da tela do PHP (admin.php:1428). */
export function entidadeDaLinha(entidade: string | null, entidadeId: string | null): string {
  return aparar(`${entidade ?? ''} #${entidadeId ?? ''}`);
}

/** As opções do filtro: core, admin e os módulos instalados na ordem da Administração > Módulos. */
async function modulosDoFiltro(db: Db): Promise<string[]> {
  let ordem = new Map<string, number>();
  try {
    const linhas = await db
      .select({ slug: tabelaModulos.slug, ordem: tabelaModulos.sortOrder })
      .from(tabelaModulos);
    ordem = new Map(linhas.map((l) => [l.slug, Number(l.ordem)]));
  } catch {
    // tabela ausente: a ordem do catálogo, como o PHP
  }
  const instalados = [...SLUGS].sort().sort((x, y) => (ordem.get(x) ?? 999) - (ordem.get(y) ?? 999));
  return [...N.MODULOS_FIXOS_AUDITORIA, ...instalados];
}

export const rotasDeAuditoria: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;
  const colunas = {
    id: a.id,
    em: a.createdAt,
    usuario: users.name,
    modulo: a.module,
    acao: a.action,
    entidade: a.entity,
    entidadeId: a.entityId,
    ip: a.ipAddress,
  };

  app.get(
    '/',
    {
      config: { perm: ADMIN_GLOBAL, modulo: 'admin' },
      schema: { querystring: N.FiltroAuditoria, response: { 200: N.PaginaAuditoria } },
    },
    async (req) => {
      const modulo = req.query.modulo;
      const antes = Math.max(0, inteiroPhp(req.query.antes));
      const filtros: (SQL | undefined)[] = [];
      if (modulo === 'core') filtros.push(or(eq(a.module, 'core'), isNull(a.module)));
      else if (modulo !== '') filtros.push(eq(a.module, modulo));
      if (antes > 0) filtros.push(lt(a.id, antes));
      const linhas = await db
        .select(colunas)
        .from(a)
        .leftJoin(users, eq(users.id, a.userId))
        .where(and(...filtros))
        .orderBy(desc(a.id))
        .limit(N.AUDITORIA_POR_PAGINA + 1);
      const pagina = linhas.slice(0, N.AUDITORIA_POR_PAGINA);
      return {
        itens: pagina.map((l) => ({
          id: l.id,
          em: l.em,
          usuario: l.usuario,
          modulo: l.modulo,
          acao: l.acao,
          entidade: entidadeDaLinha(l.entidade, l.entidadeId),
          ipMascarado: N.mascararIp(l.ip),
        })),
        proximoAntes: linhas.length > N.AUDITORIA_POR_PAGINA ? pagina[pagina.length - 1]!.id : null,
        modulos: await modulosDoFiltro(db),
      };
    },
  );

  app.get(
    '/recentes',
    { config: { perm: ADMIN_GLOBAL, modulo: 'admin' }, schema: { response: { 200: N.AtividadeRecente } } },
    async () => {
      const linhas = await db
        .select({ id: a.id, em: a.createdAt, usuario: users.name, modulo: a.module, acao: a.action })
        .from(a)
        .leftJoin(users, eq(users.id, a.userId))
        .orderBy(desc(a.id))
        .limit(N.ATIVIDADE_RECENTE_LINHAS);
      return { itens: linhas };
    },
  );

  app.post(
    '/:id/ip',
    {
      config: { perm: ADMIN_GLOBAL, modulo: 'admin' },
      schema: { params: N.ParamIdAuditoria, response: { 200: N.IpRevelado, 404: ErroApi } },
    },
    async (req, reply) => {
      const [linha] = await db.select({ ip: a.ipAddress }).from(a).where(eq(a.id, req.params.id)).limit(1);
      if (!linha)
        return reply.code(404).send({ erro: NAO_ENCONTRADO_API.erro, mensagem: NAO_ENCONTRADO_API.mensagem });
      await autenticado(req).auditar(N.ACAO_IP_REVELADO, 'audit_log', req.params.id);
      const ip = (linha.ip ?? '').trim();
      return { id: req.params.id, ip: ip === '' ? null : ip };
    },
  );
};
