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
 *     collation, como no SQL do PHP; perm_key normalizada); concessões de
 *     grupo não contam — em qualquer ordem de consulta;
 *  3. demais: união das concessões allowed = 1 dos grupos do usuário; por
 *     cima, os registros do próprio usuário — allowed = 1 concede,
 *     allowed = 0 NEGA mesmo que um grupo conceda. Registros de grupo com
 *     allowed = 0 são ignorados.
 *
 * Linhas de permission_grants são lidas quase como o banco as compara (norm():
 * sem distinção de maiúsculas ASCII e sem espaço final; acento conta), e só contam chaves do
 * catálogo do módulo. É a regra do PHP corrigido em 07/12/2026 (PM1, PM4,
 * PM5 e PM6 de docs/analise-comportamentos-legado.md): até então o PHP
 * dependia da ordem das consultas no módulo 'todos', contava chaves fora do
 * catálogo e não casava 'RH'/'Agenda.View' com 'rh'/'agenda.view'.
 *
 * Uma instância por requisição, com o mesmo cache do PHP (duas consultas
 * carregam as concessões de todos os módulos de uma vez).
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { permissionGrants, userGroupMembers, users, type Db } from '@unificar/db';
import { CATALOGO, chavesDoModulo, ehSlug } from '@unificar/shared';

function moduloTodos(slug: string): boolean {
  return ehSlug(slug) && CATALOGO[slug].todos;
}

/**
 * module_slug/perm_key como o banco os compara (utf8mb4_unicode_ci, PAD
 * SPACE) — a mesma função do PHP (`Perms::norm`: strtolower + rtrim de
 * espaços): maiúsculas ASCII viram minúsculas (o `strtolower` do PHP 8.2+ só
 * mexe em ASCII; `toLowerCase()` mexeria em outras letras e divergiria) e os
 * espaços do FIM saem. Espaço no começo o banco não ignora, e aqui também não.
 * Acento e caixa fora do ASCII o banco iguala ('email.víew' = 'email.view') e
 * aqui não, como no PHP: a linha fica fora do catálogo e não conta
 * (scripts/permissoes-revisar.php as aponta).
 */
export function norm(v: string): string {
  return v.replace(/ +$/, '').replace(/[A-Z]/g, (c) => c.toLowerCase());
}

const catalogos = new Map<string, Set<string>>();
/** Chaves do catálogo do módulo, como Set (módulo fora do catálogo → vazio). */
function catalogoDe(slug: string): Set<string> {
  let c = catalogos.get(slug);
  if (!c) catalogos.set(slug, (c = new Set(chavesDoModulo(slug))));
  return c;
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

  /**
   * A regra do Perms::loadAllFor sobre as linhas já lidas: as concessões dos
   * grupos e depois as individuais (que concedem ou negam).
   */
  private montarConcessoes(
    deGrupos: readonly { m: string; k: string }[],
    individuais: readonly { m: string; k: string; a: boolean | number | null }[],
  ): Map<string, Set<string>> {
    const concedidas = new Map<string, Set<string>>();
    const conjunto = (m: Map<string, Set<string>>, slug: string) => {
      let s = m.get(slug);
      if (!s) m.set(slug, (s = new Set()));
      return s;
    };
    for (const l of deGrupos) {
      const m = norm(l.m);
      const k = norm(l.k);
      // Só chaves do catálogo: linha avulsa ('*', 'documents.*', chave
      // removida de um module.php) não concede nem abre o módulo (PM4).
      if (catalogoDe(m).has(k)) conjunto(concedidas, m).add(k);
    }
    // Sem ORDER BY, como no PHP: a ordem não altera o resultado, porque a
    // chave única (subject_type, subject_id, module_slug, perm_key) impede
    // allow e deny do mesmo usuário para a mesma chave.
    for (const l of individuais) {
      // O banco compara slug/chave sem diferenciar maiúsculas e ignorando o
      // espaço final; o Map diferencia. Sem normalizar, uma NEGAÇÃO gravada
      // como 'RH' não negava nada no 'rh' (PM5).
      const m = norm(l.m);
      const k = norm(l.k);
      if (l.a) {
        if (catalogoDe(m).has(k)) conjunto(concedidas, m).add(k);
      } else {
        concedidas.get(m)?.delete(k);
      }
    }
    return concedidas;
  }

  /** Perms::loadAllFor — duas consultas para todos os módulos. */
  private async carregarTudo(userId: number): Promise<void> {
    if (this.cacheConcessoes.has(userId)) return;
    const grupos = await this.gruposDe(userId);
    const deGrupos =
      grupos.length > 0
        ? await this.db
            .select({ m: permissionGrants.moduleSlug, k: permissionGrants.permKey })
            .from(permissionGrants)
            .where(
              and(
                eq(permissionGrants.subjectType, 'group'),
                inArray(permissionGrants.subjectId, grupos),
                eq(permissionGrants.allowed, true),
              ),
            )
        : [];
    const individuais = await this.db
      .select({ m: permissionGrants.moduleSlug, k: permissionGrants.permKey, a: permissionGrants.allowed })
      .from(permissionGrants)
      .where(and(eq(permissionGrants.subjectType, 'user'), eq(permissionGrants.subjectId, userId)));
    this.cacheConcessoes.set(userId, this.montarConcessoes(deGrupos, individuais));
  }

  /**
   * Lê de uma vez (em lotes de 500) o que carregarTudo() e ehAdminGlobal()
   * leriam pessoa por pessoa — a mesma regra, em 4 consultas por lote em vez
   * de 4 por pessoa (carga1-05 da Manutenção: o usersWith do PHP faz o laço,
   * mas lá cada pedido tem o próprio processo). Quem já está no cache fica
   * como está.
   */
  private async precarregar(ids: readonly number[], modulo: string): Promise<void> {
    const faltam = ids.filter((id) => !this.cacheConcessoes.has(id) || !this.cacheAdmin.has(id));
    for (let i = 0; i < faltam.length; i += 500) {
      const lote = faltam.slice(i, i + 500);
      const admins = await this.db
        .select({ id: users.id, a: users.isAdmin })
        .from(users)
        .where(inArray(users.id, lote));
      const vistos = new Set<number>();
      for (const l of admins) {
        vistos.add(Number(l.id));
        if (!this.cacheAdmin.has(Number(l.id))) this.cacheAdmin.set(Number(l.id), Boolean(l.a));
      }
      for (const id of lote) if (!vistos.has(id) && !this.cacheAdmin.has(id)) this.cacheAdmin.set(id, false);

      const membros = await this.db
        .select({ u: userGroupMembers.userId, g: userGroupMembers.groupId })
        .from(userGroupMembers)
        .where(inArray(userGroupMembers.userId, lote));
      const gruposDe = new Map<number, number[]>(lote.map((id) => [id, []]));
      for (const l of membros) gruposDe.get(Number(l.u))?.push(Number(l.g));
      for (const [id, grupos] of gruposDe) if (!this.cacheGrupos.has(id)) this.cacheGrupos.set(id, grupos);

      const todosOsGrupos = [...new Set(lote.flatMap((id) => this.cacheGrupos.get(id) ?? []))];
      const deGrupos =
        todosOsGrupos.length > 0
          ? await this.db
              .select({
                g: permissionGrants.subjectId,
                m: permissionGrants.moduleSlug,
                k: permissionGrants.permKey,
              })
              .from(permissionGrants)
              .where(
                and(
                  eq(permissionGrants.subjectType, 'group'),
                  inArray(permissionGrants.subjectId, todosOsGrupos),
                  eq(permissionGrants.allowed, true),
                ),
              )
          : [];
      const porGrupo = new Map<number, { m: string; k: string }[]>();
      for (const l of deGrupos) {
        const lista = porGrupo.get(Number(l.g)) ?? [];
        lista.push(l);
        porGrupo.set(Number(l.g), lista);
      }
      const individuais = await this.db
        .select({
          u: permissionGrants.subjectId,
          m: permissionGrants.moduleSlug,
          k: permissionGrants.permKey,
          a: permissionGrants.allowed,
        })
        .from(permissionGrants)
        .where(and(eq(permissionGrants.subjectType, 'user'), inArray(permissionGrants.subjectId, lote)));
      const porPessoa = new Map<number, typeof individuais>();
      for (const l of individuais) {
        const lista = porPessoa.get(Number(l.u)) ?? [];
        lista.push(l);
        porPessoa.set(Number(l.u), lista);
      }
      for (const id of lote) {
        if (this.cacheConcessoes.has(id)) continue;
        const linhasDosGrupos = (this.cacheGrupos.get(id) ?? []).flatMap((g) => porGrupo.get(g) ?? []);
        this.cacheConcessoes.set(id, this.montarConcessoes(linhasDosGrupos, porPessoa.get(id) ?? []));
      }

      if (moduloTodos(modulo)) {
        // As negações do módulo 'todos', a mesma consulta de negacoesNoModuloTodos().
        const negadas = await this.db.execute(sql`
          SELECT subject_id AS uid, perm_key FROM permission_grants
           WHERE subject_type = 'user' AND subject_id IN (${sql.join(
             lote.map((id) => sql`${id}`),
             sql`, `,
           )}) AND module_slug = ${modulo} AND allowed = 0`);
        const porUid = new Map<number, Set<string>>(lote.map((id) => [id, new Set()]));
        for (const l of linhasDe<{ uid: number; perm_key: string }>(negadas))
          porUid.get(Number(l.uid))?.add(norm(l.perm_key));
        for (const [id, conjunto] of porUid) {
          const chave = `${id}:${modulo}`;
          if (!this.cacheNegacoesTodos.has(chave)) this.cacheNegacoesTodos.set(chave, conjunto);
        }
      }
    }
  }

  /**
   * Negações explícitas do usuário num módulo 'todos' — a MESMA consulta do
   * PHP (Perms::effective), e não um recorte do cache de carregarTudo():
   *  - o PHP filtra module_slug no SQL, com a collation da tabela (sem
   *    distinção de maiúsculas, espaço final ignorado): um registro gravado
   *    como 'MEU' nega no 'meu'. O Map do cache compara o texto exato e
   *    deixava essa negação de fora — revogação ignorada;
   *  - o PHP pega só allowed = 0 aqui (no caminho comum, qualquer valor
   *    diferente de 1 nega). Um allowed = 2 não nega no módulo 'todos';
   *  - a chave passa por norm(): 'Agenda.View' nega agenda.view (PM6).
   */
  private async negacoesNoModuloTodos(userId: number, modulo: string): Promise<Set<string>> {
    const chave = `${userId}:${modulo}`;
    const salvo = this.cacheNegacoesTodos.get(chave);
    if (salvo) return salvo;
    const linhas = await this.db.execute(sql`
      SELECT perm_key FROM permission_grants
       WHERE subject_type = 'user' AND subject_id = ${userId} AND module_slug = ${modulo} AND allowed = 0`);
    const negadas = new Set(linhasDe<{ perm_key: string }>(linhas).map((l) => norm(l.perm_key)));
    this.cacheNegacoesTodos.set(chave, negadas);
    return negadas;
  }

  /**
   * Carrega de uma vez o que efetivas() precisa para VÁRIAS contas: a lista
   * de usuários da Administração mostra 50 por página com a contagem por
   * módulo, e conta a conta eram cinco consultas por pessoa (o papel, os
   * grupos, as concessões dos grupos, as individuais e as negações do módulo
   * 'todos') — 255 por página, medido (docs/porte-administracao.md §16.5).
   * Aqui são quatro consultas para a página inteira, e o resultado é o mesmo
   * de carregarTudo() e de negacoesNoModuloTodos() conta a conta: as mesmas
   * linhas, a mesma normalização, só as chaves do catálogo e, nas negações do
   * módulo 'todos', a comparação de module_slug no SQL, com a collation da
   * tabela (o CASE e o IN comparam como o `module_slug = ?` do PHP). O papel
   * vem de quem chama (a lista já leu is_admin).
   */
  async carregarVarias(contas: readonly { id: number; admin: boolean }[]): Promise<void> {
    for (const c of contas) this.cacheAdmin.set(c.id, c.admin);
    const ids = [...new Set(contas.map((c) => c.id))].filter((id) => !this.cacheConcessoes.has(id));
    if (ids.length === 0) return;
    const conjunto = (m: Map<string, Set<string>>, slug: string) => {
      let s = m.get(slug);
      if (!s) m.set(slug, (s = new Set()));
      return s;
    };

    const filiacoes = await this.db
      .select({ u: userGroupMembers.userId, g: userGroupMembers.groupId })
      .from(userGroupMembers)
      .where(inArray(userGroupMembers.userId, ids));
    const gruposPorConta = new Map<number, number[]>(ids.map((id) => [id, []]));
    for (const f of filiacoes) gruposPorConta.get(Number(f.u))?.push(Number(f.g));
    for (const [id, grupos] of gruposPorConta) {
      if (!this.cacheGrupos.has(id)) this.cacheGrupos.set(id, grupos);
    }

    const todosOsGrupos = [...new Set(filiacoes.map((f) => Number(f.g)))];
    const doGrupo = new Map<number, { m: string; k: string }[]>();
    if (todosOsGrupos.length > 0) {
      const linhas = await this.db
        .select({
          g: permissionGrants.subjectId,
          m: permissionGrants.moduleSlug,
          k: permissionGrants.permKey,
        })
        .from(permissionGrants)
        .where(
          and(
            eq(permissionGrants.subjectType, 'group'),
            inArray(permissionGrants.subjectId, todosOsGrupos),
            eq(permissionGrants.allowed, true),
          ),
        );
      for (const l of linhas) {
        const g = Number(l.g);
        const lista = doGrupo.get(g) ?? [];
        lista.push({ m: l.m, k: l.k });
        doGrupo.set(g, lista);
      }
    }

    const individuais = await this.db
      .select({
        u: permissionGrants.subjectId,
        m: permissionGrants.moduleSlug,
        k: permissionGrants.permKey,
        a: permissionGrants.allowed,
      })
      .from(permissionGrants)
      .where(and(eq(permissionGrants.subjectType, 'user'), inArray(permissionGrants.subjectId, ids)));
    const daConta = new Map<number, { m: string; k: string; a: boolean }[]>();
    for (const l of individuais) {
      const u = Number(l.u);
      const lista = daConta.get(u) ?? [];
      lista.push({ m: l.m, k: l.k, a: Boolean(l.a) });
      daConta.set(u, lista);
    }

    for (const id of ids) {
      const concedidas = new Map<string, Set<string>>();
      for (const g of gruposPorConta.get(id) ?? []) {
        for (const l of doGrupo.get(g) ?? []) {
          const m = norm(l.m);
          const k = norm(l.k);
          if (catalogoDe(m).has(k)) conjunto(concedidas, m).add(k);
        }
      }
      for (const l of daConta.get(id) ?? []) {
        const m = norm(l.m);
        const k = norm(l.k);
        if (l.a) {
          if (catalogoDe(m).has(k)) conjunto(concedidas, m).add(k);
        } else {
          concedidas.get(m)?.delete(k);
        }
      }
      this.cacheConcessoes.set(id, concedidas);
    }

    const todos = Object.keys(CATALOGO).filter(moduloTodos);
    if (todos.length === 0) return;
    for (const id of ids) {
      for (const m of todos) {
        if (!this.cacheNegacoesTodos.has(`${id}:${m}`)) this.cacheNegacoesTodos.set(`${id}:${m}`, new Set());
      }
    }
    const negacoes = await this.db.execute(sql`
      SELECT subject_id AS u, perm_key, CASE ${sql.join(
        todos.map((m) => sql`WHEN module_slug = ${m} THEN ${m}`),
        sql` `,
      )} END AS modulo
        FROM permission_grants
       WHERE subject_type = 'user' AND allowed = 0
         AND subject_id IN (${sql.join(
           ids.map((i) => sql`${i}`),
           sql`, `,
         )})
         AND module_slug IN (${sql.join(
           todos.map((m) => sql`${m}`),
           sql`, `,
         )})`);
    for (const l of linhasDe<{ u: number; perm_key: string; modulo: string | null }>(negacoes)) {
      if (l.modulo === null) continue;
      this.cacheNegacoesTodos.get(`${Number(l.u)}:${l.modulo}`)?.add(norm(l.perm_key));
    }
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

  /**
   * Perms::inheritedFor — herdadas dos grupos, sem os registros individuais,
   * lidas como efetivas() lê: chave normalizada e só as do catálogo.
   */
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
    const catalogo = catalogoDe(modulo);
    return new Set(linhas.map((l) => norm(l.k)).filter((k) => catalogo.has(k)));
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

    await this.precarregar([...candidatos], modulo);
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
