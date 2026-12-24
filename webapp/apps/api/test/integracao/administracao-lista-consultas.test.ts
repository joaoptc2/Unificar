/**
 * Lista de usuários da Administração com a página inteira carregada de uma
 * vez (docs/porte-administracao.md §16.5, achado da medição da etapa
 * Integrar): antes, a contagem de permissões por módulo de cada conta fazia
 * cinco consultas por pessoa — 255 numa página de 50, 219 ms com 5 000
 * contas, 2,6 s para dez listas juntas. Permissoes.carregarVarias() lê a
 * página com quatro consultas e tem de dar EXATAMENTE o mesmo efetivo que a
 * leitura conta a conta (a regra conferida contra o PHP em
 * test/diferencial/permissoes.test.ts), inclusive nas linhas tortas que o
 * banco aceita: maiúsculas e espaço no fim (PM5), chave fora do catálogo
 * (PM4), negação individual por cima do grupo, negação no módulo 'todos'
 * gravada com outra caixa (PM6) e allowed diferente de 0 e 1.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { CATALOGO, chavesDoModulo } from '@unificar/shared';
import { Permissoes } from '../../src/nucleo/permissoes';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, criarGrupo, criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const PREFIXO = 'listacons_';
const SENHA = 'Senha@Ficticia1';
let amb: AmbienteTeste;
let sessao: Sessao;
const contas: number[] = [];
const grupos: number[] = [];

/** Conta as consultas do pool do app (query/execute das conexões do mysql2). */
let consultas = 0;
async function instalarContador(banco: Banco): Promise<void> {
  const c = await banco.pool.getConnection();
  const proto = Object.getPrototypeOf((c as unknown as { connection: object }).connection) as Record<
    string,
    unknown
  >;
  c.release();
  for (const nome of ['query', 'execute']) {
    let p = proto;
    while (p && !Object.prototype.hasOwnProperty.call(p, nome)) p = Object.getPrototypeOf(p) as typeof p;
    if (!p) throw new Error(`mysql2 sem ${nome}`);
    const original = p[nome] as (...a: unknown[]) => unknown;
    if ((original as { contado?: boolean }).contado) continue;
    const contado = function (this: unknown, ...a: unknown[]) {
      consultas++;
      return original.apply(this, a);
    };
    (contado as { contado?: boolean }).contado = true;
    p[nome] = contado;
  }
}

async function gravar(tipo: 'user' | 'group', id: number, modulo: string, chave: string, permitido: number) {
  await amb.deps.banco.db.execute(sql`
    INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
    VALUES (${tipo}, ${id}, ${modulo}, ${chave}, ${permitido})`);
}

const slugs = Object.keys(CATALOGO).filter((s) => chavesDoModulo(s).length >= 3);
const slugTodos = Object.keys(CATALOGO).find(
  (s) => (CATALOGO as Record<string, { todos: boolean }>)[s]!.todos,
);

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparTentativas(amb.deps);
  const { db } = amb.deps.banco;
  await db.execute(sql`DELETE FROM users WHERE username LIKE ${`${PREFIXO}%`}`);
  const admin = await criarUsuario(db, {
    username: `${PREFIXO}admin`,
    email: `${PREFIXO}admin@example.com`,
    senha: SENHA,
    admin: true,
  });
  contas.push(admin);
  expect(slugs.length).toBeGreaterThanOrEqual(3);
  const [a, b, c] = slugs as [string, string, string];
  const ka = chavesDoModulo(a);
  const kb = chavesDoModulo(b);
  const kc = chavesDoModulo(c);
  for (let i = 0; i < 3; i++) grupos.push(await criarGrupo(db, `${PREFIXO}grupo ${i}`));
  await gravar('group', grupos[0]!, a, ka[0]!, 1);
  await gravar('group', grupos[0]!, a, ka[1]!.toUpperCase(), 1); // PM5: caixa
  await gravar('group', grupos[0]!, b, `${kb[0]!}   `, 1); // PM5: espaço no fim
  await gravar('group', grupos[1]!, b, kb[1]!, 1);
  await gravar('group', grupos[1]!, b, 'documents.*', 1); // PM4: fora do catálogo
  await gravar('group', grupos[1]!, c.toUpperCase(), kc[0]!, 1); // slug com outra caixa
  await gravar('group', grupos[2]!, c, kc[1]!, 0); // grupo com allowed = 0: ignorado
  if (slugTodos) await gravar('group', grupos[2]!, slugTodos, chavesDoModulo(slugTodos)[0]!, 1);

  // 60 contas: uma página cheia e mais um pouco, com combinações de grupos e de registros individuais.
  for (let i = 0; i < 60; i++) {
    const id = await criarUsuario(db, {
      username: `${PREFIXO}${String(i).padStart(2, '0')}`,
      email: `${PREFIXO}${i}@example.com`,
      senha: SENHA,
      ativo: i % 7 !== 0,
      admin: i === 13,
    });
    contas.push(id);
    if (i % 2 === 0) await adicionarAoGrupo(db, grupos[0]!, id);
    if (i % 3 === 0) await adicionarAoGrupo(db, grupos[1]!, id);
    if (i % 5 === 0) await adicionarAoGrupo(db, grupos[2]!, id);
    if (i % 4 === 1) await gravar('user', id, a, ka[0]!, 0); // nega o que o grupo dá
    if (i % 4 === 2) await gravar('user', id, a, ka[2]!, 1); // concede além do grupo
    if (i % 6 === 3) await gravar('user', id, b.toUpperCase(), `${kb[1]!} `, 0); // negação torta (PM5)
    if (i % 8 === 5) await gravar('user', id, c, 'chave.que.nao.existe', 1); // fora do catálogo
    if (slugTodos && i % 5 === 1) {
      await gravar('user', id, slugTodos.toUpperCase(), chavesDoModulo(slugTodos)[1]!.toUpperCase(), 0); // PM6
    }
    if (slugTodos && i % 9 === 2) await gravar('user', id, slugTodos, chavesDoModulo(slugTodos)[2]!, 2);
  }
  sessao = (await entrar(amb.app, `${PREFIXO}admin`, SENHA)).sessao!;
  await instalarContador(amb.deps.banco);
}, 120_000);

afterAll(async () => {
  const { db } = amb.deps.banco;
  if (contas.length > 0) {
    await db.execute(
      sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id IN (${sql.join(
        contas.map((i) => sql`${i}`),
        sql`, `,
      )})`,
    );
  }
  if (grupos.length > 0) {
    const lista = sql.join(
      grupos.map((i) => sql`${i}`),
      sql`, `,
    );
    await db.execute(
      sql`DELETE FROM permission_grants WHERE subject_type = 'group' AND subject_id IN (${lista})`,
    );
    await db.execute(sql`DELETE FROM user_group_members WHERE group_id IN (${lista})`);
    await db.execute(sql`DELETE FROM user_groups WHERE id IN (${lista})`);
  }
  await db.execute(sql`DELETE FROM users WHERE username LIKE ${`${PREFIXO}%`}`);
  await amb.encerrar();
});

describe('lista de usuários: a página inteira de uma vez (achado da medição)', () => {
  it('carregarVarias dá o mesmo efetivo que a leitura conta a conta, em todo módulo do catálogo', async () => {
    const { db } = amb.deps.banco;
    const [linhas] = (await db.execute(
      sql`SELECT id, is_admin FROM users WHERE username LIKE ${`${PREFIXO}%`} ORDER BY id`,
    )) as unknown as [{ id: number; is_admin: number }[]];
    const lote = new Permissoes(db);
    await lote.carregarVarias(linhas.map((l) => ({ id: Number(l.id), admin: Boolean(l.is_admin) })));
    const modulos = [...Object.keys(CATALOGO), 'modulo_fora_do_catalogo'];
    let comparados = 0;
    for (const l of linhas) {
      const umaAUma = new Permissoes(db);
      for (const m of modulos) {
        expect([...(await lote.efetivas(Number(l.id), m))].sort(), `conta ${l.id}, ${m}`).toEqual(
          [...(await umaAUma.efetivas(Number(l.id), m))].sort(),
        );
        comparados++;
      }
    }
    expect(comparados).toBe(linhas.length * modulos.length);
    // As linhas tortas mudam mesmo o resultado (o cenário não é trivial).
    const [a] = slugs as [string];
    const efetivoA = await Promise.all(linhas.map(async (l) => (await lote.efetivas(Number(l.id), a)).size));
    expect(new Set(efetivoA).size).toBeGreaterThan(2);
  });

  it('a lista de 50 contas sai com poucas consultas (antes: cinco por conta) e as mesmas contagens', async () => {
    const c0 = consultas;
    const r = await amb.app.inject({
      method: 'GET',
      url: `${API}/admin/usuarios?busca=${PREFIXO}`,
      ...comSessao(sessao),
    });
    const feitas = consultas - c0;
    expect(r.statusCode).toBe(200);
    const pagina = r.json<{
      itens: { id: number; admin: boolean; permissoesPorModulo: Record<string, number> }[];
      total: number;
    }>();
    expect(pagina.total).toBe(61);
    expect(pagina.itens).toHaveLength(50);
    // Contexto autenticado (5) + contagem, página, grupos, módulos e as quatro do lote.
    expect(feitas).toBeLessThanOrEqual(15);
    // As contagens são as da leitura conta a conta.
    for (const item of pagina.itens) {
      const p = new Permissoes(amb.deps.banco.db);
      for (const [slug, n] of Object.entries(item.permissoesPorModulo)) {
        const esperado = item.admin ? chavesDoModulo(slug).length : (await p.efetivas(item.id, slug)).size;
        expect(n, `${item.id} ${slug}`).toBe(esperado);
      }
    }
  });
});
