/**
 * Resolução de micropermissões — porte de Core\Perms (core/src/Perms.php),
 * conferido contra o PHP pelo teste diferencial
 * (test/diferencial/permissoes.test.ts) em todos os módulos e cenários.
 *
 * Regras, na ordem em que valem:
 *  1. admin global (users.is_admin) → todas as chaves do catálogo do módulo
 *     (módulo fora do catálogo → nenhuma);
 *  2. módulo 'todos' (uso pessoal) → todas as chaves, MENOS as negações
 *     explícitas do usuário (allowed = 0, module_slug comparado pela
 *     collation, como no SQL do PHP); concessões de grupo não contam;
 *  3. demais: união das concessões allowed = 1 dos grupos do usuário; por
 *     cima, os registros do próprio usuário — allowed = 1 concede,
 *     allowed = 0 NEGA mesmo que um grupo conceda. Registros de grupo com
 *     allowed = 0 são ignorados, e chaves fora do catálogo NÃO são filtradas
 *     (o PHP também não filtra).
 *
 * Uma instância por requisição, com o mesmo cache do PHP (duas consultas
 * carregam as concessões de todos os módulos de uma vez).
 *
 * Diferença deliberada: no PHP, o cache por requisição faz um módulo 'todos'
 * devolver só as concessões gravadas se outro módulo foi resolvido antes na
 * mesma requisição (loadAllFor() preenche o cache de todos os slugs, e
 * effective() consulta o cache antes de olhar 'todos'). Aqui as regras 1 e 2
 * valem sempre, na ordem declarada no comentário do próprio PHP. O teste
 * diferencial documenta a peculiaridade.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { permissionGrants, userGroupMembers, users, type Db } from '@unificar/db';
import { CATALOGO, chavesDoModulo, ehSlug } from '@unificar/shared';

function moduloTodos(slug: string): boolean {
  return ehSlug(slug) && CATALOGO[slug].todos;
}

export class Permissoes {
  private readonly cacheAdmin = new Map<number, boolean>();
  private readonly cacheGrupos = new Map<number, number[]>();
  /** userId → módulo → chaves concedidas (grupos + usuário, já com as negações aplicadas). */
  private readonly cacheConcessoes = new Map<number, Map<string, Set<string>>>();
  /** "userId:módulo" → chaves negadas ao usuário num módulo 'todos'. */
  private readonly cacheNegacoesTodos = new Map<string, Set<string>>();

  /**
   * @param adminConhecido is_admin do usuário logado, quando já lido nesta
   *        requisição (a linha de users é recarregada a cada requisição
   *        autenticada; ver docs/arquitetura.md, "Permissões").
   */
  constructor(
    private readonly db: Db,
    adminConhecido?: { userId: number; admin: boolean },
  ) {
    if (adminConhecido) this.cacheAdmin.set(adminConhecido.userId, adminConhecido.admin);
  }

  async ehAdminGlobal(userId: number): Promise<boolean> {
    const salvo = this.cacheAdmin.get(userId);
    if (salvo !== undefined) return salvo;
    const [l] = await this.db.select({ a: users.isAdmin }).from(users).where(eq(users.id, userId)).limit(1);
    const admin = Boolean(l?.a ?? false);
    this.cacheAdmin.set(userId, admin);
    return admin;
  }

  async gruposDe(userId: number): Promise<number[]> {
    const salvo = this.cacheGrupos.get(userId);
    if (salvo) return salvo;
    const linhas = await this.db
      .select({ g: userGroupMembers.groupId })
      .from(userGroupMembers)
      .where(eq(userGroupMembers.userId, userId));
    const ids = linhas.map((l) => Number(l.g));
    this.cacheGrupos.set(userId, ids);
    return ids;
  }

  /** Perms::loadAllFor — duas consultas para todos os módulos. */
  private async carregarTudo(userId: number): Promise<void> {
    if (this.cacheConcessoes.has(userId)) return;
    const concedidas = new Map<string, Set<string>>();
    const conjunto = (m: Map<string, Set<string>>, slug: string) => {
      let s = m.get(slug);
      if (!s) m.set(slug, (s = new Set()));
      return s;
    };

    const grupos = await this.gruposDe(userId);
    if (grupos.length > 0) {
      const linhas = await this.db
        .select({ m: permissionGrants.moduleSlug, k: permissionGrants.permKey })
        .from(permissionGrants)
        .where(
          and(
            eq(permissionGrants.subjectType, 'group'),
            inArray(permissionGrants.subjectId, grupos),
            eq(permissionGrants.allowed, true),
          ),
        );
      for (const l of linhas) conjunto(concedidas, l.m).add(l.k);
    }

    // Sem ORDER BY, como no PHP: a ordem não altera o resultado, porque a
    // chave única (subject_type, subject_id, module_slug, perm_key) impede
    // allow e deny do mesmo usuário para a mesma chave.
    const individuais = await this.db
      .select({ m: permissionGrants.moduleSlug, k: permissionGrants.permKey, a: permissionGrants.allowed })
      .from(permissionGrants)
      .where(and(eq(permissionGrants.subjectType, 'user'), eq(permissionGrants.subjectId, userId)));
    for (const l of individuais) {
      if (l.a) {
        conjunto(concedidas, l.m).add(l.k);
      } else {
        concedidas.get(l.m)?.delete(l.k);
      }
    }

    this.cacheConcessoes.set(userId, concedidas);
  }

  /**
   * Negações explícitas do usuário num módulo 'todos' — a MESMA consulta do
   * PHP (Perms::effective), e não um recorte do cache de carregarTudo():
   *  - o PHP filtra module_slug no SQL, com a collation da tabela (sem
   *    distinção de maiúsculas, espaço final ignorado): um registro gravado
   *    como 'MEU' nega no 'meu'. O Map do cache compara o texto exato e
   *    deixava essa negação de fora — revogação ignorada;
   *  - o PHP pega só allowed = 0 aqui (no caminho comum, qualquer valor
   *    diferente de 1 nega). Um allowed = 2 não nega no módulo 'todos'.
   */
  private async negacoesNoModuloTodos(userId: number, modulo: string): Promise<Set<string>> {
    const chave = `${userId}:${modulo}`;
    const salvo = this.cacheNegacoesTodos.get(chave);
    if (salvo) return salvo;
    const linhas = await this.db.execute(sql`
      SELECT perm_key FROM permission_grants
       WHERE subject_type = 'user' AND subject_id = ${userId} AND module_slug = ${modulo} AND allowed = 0`);
    const negadas = new Set(linhasDe<{ perm_key: string }>(linhas).map((l) => l.perm_key));
    this.cacheNegacoesTodos.set(chave, negadas);
    return negadas;
  }

  /** Perms::effective — conjunto efetivo do usuário no módulo. */
  async efetivas(userId: number, modulo: string): Promise<Set<string>> {
    if (await this.ehAdminGlobal(userId)) {
      return new Set(chavesDoModulo(modulo));
    }
    if (moduloTodos(modulo)) {
      const negadas = await this.negacoesNoModuloTodos(userId, modulo);
      return new Set(chavesDoModulo(modulo).filter((k) => !negadas.has(k)));
    }
    await this.carregarTudo(userId);
    return new Set(this.cacheConcessoes.get(userId)?.get(modulo) ?? []);
  }

  async pode(userId: number, modulo: string, chave: string): Promise<boolean> {
    return (await this.efetivas(userId, modulo)).has(chave);
  }

  /** Perms::hasAny — visibilidade do módulo no menu superior. */
  async temAlguma(userId: number, modulo: string): Promise<boolean> {
    return (await this.efetivas(userId, modulo)).size > 0;
  }

  /** Perms::inheritedFor — herdadas dos grupos, sem os registros individuais. */
  async herdadasDe(userId: number, modulo: string): Promise<Set<string>> {
    const grupos = await this.gruposDe(userId);
    if (grupos.length === 0) return new Set();
    const linhas = await this.db
      .selectDistinct({ k: permissionGrants.permKey })
      .from(permissionGrants)
      .where(
        and(
          eq(permissionGrants.subjectType, 'group'),
          inArray(permissionGrants.subjectId, grupos),
          eq(permissionGrants.moduleSlug, modulo),
          eq(permissionGrants.allowed, true),
        ),
      );
    return new Set(linhas.map((l) => l.k));
  }

  /**
   * Perms::usersWith — usuários ATIVOS que têm a permissão (inclui admins
   * globais), na mesma ordem do PHP: admins, concessões diretas, via grupo.
   * Quem tem negação individual sai no filtro final.
   */
  async usuariosCom(modulo: string, chave: string): Promise<number[]> {
    const candidatos = new Set<number>();
    const admins = await this.db.execute(sql`SELECT id FROM users WHERE active = 1 AND is_admin = 1`);
    for (const r of linhasDe<{ id: number }>(admins)) candidatos.add(Number(r.id));

    const diretos = await this.db.execute(sql`
      SELECT g.subject_id AS uid FROM permission_grants g
        JOIN users u ON u.id = g.subject_id AND u.active = 1
       WHERE g.subject_type = 'user' AND g.module_slug = ${modulo} AND g.perm_key = ${chave} AND g.allowed = 1`);
    for (const r of linhasDe<{ uid: number }>(diretos)) candidatos.add(Number(r.uid));

    const viaGrupo = await this.db.execute(sql`
      SELECT m.user_id AS uid FROM permission_grants g
        JOIN user_group_members m ON m.group_id = g.subject_id
        JOIN users u ON u.id = m.user_id AND u.active = 1
       WHERE g.subject_type = 'group' AND g.module_slug = ${modulo} AND g.perm_key = ${chave} AND g.allowed = 1`);
    for (const r of linhasDe<{ uid: number }>(viaGrupo)) candidatos.add(Number(r.uid));

    const resultado: number[] = [];
    for (const uid of candidatos) {
      if ((await this.ehAdminGlobal(uid)) || (await this.pode(uid, modulo, chave))) resultado.push(uid);
    }
    return resultado;
  }
}

/** Linhas de um db.execute() do drizzle/mysql2 ([linhas, campos]). */
function linhasDe<T>(resultado: unknown): T[] {
  return (resultado as [T[], unknown])[0];
}
