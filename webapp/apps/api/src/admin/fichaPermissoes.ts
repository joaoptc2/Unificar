/**
 * Ficha de permissões do usuário e grupos de permissões
 * (docs/porte-administracao.md AD36–AD47; XA12, XA13).
 *
 * A ficha lê e grava pelas MESMAS regras de efetivo, herança e normalização
 * (norm) de nucleo/permissoes.ts, já conferidas pelo diferencial de
 * permissões (PM1, PM4–PM7, L5, L9 valem também na gravação, AD43); as
 * regras puras do diff (AD39), do setUserGrants (AD40) e do que mudou (AD41)
 * moram em @unificar/shared. Cada gravação numa transação (XA13). O grupo
 * grava o mesmo diff da ficha (XA12): duas abas abertas não se apagam.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { Administracao, CATALOGO, chavesDoModulo, ehSlug, trimPhp } from '@unificar/shared';
import { metadadosDosModulos } from '../nucleo/modulos';
import { norm, Permissoes } from '../nucleo/permissoes';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

/** Só as chaves do catálogo, na ordem dele (array_intersect($validas, ...)). */
function noCatalogo(validas: readonly string[], conjunto: Iterable<string>): string[] {
  const s = new Set(conjunto);
  return validas.filter((k) => s.has(k));
}

/** Perms::effectiveIgnoringAdmin: o efetivo como se a conta não fosse administradora. */
function permissoesSemPapel(db: Db, userId: number): Permissoes {
  return new Permissoes(db, { userId, admin: false });
}

async function nomesDosGrupos(db: Db, userId: number): Promise<string[]> {
  return linhas<{ name: string }>(
    await db.execute(sql`
      SELECT g.name FROM user_groups g JOIN user_group_members m ON m.group_id = g.id
       WHERE m.user_id = ${userId} ORDER BY g.name, g.id`),
  ).map((g) => g.name);
}

/** user_perms (C/admin.php:762-813). null = conta inexistente. */
export async function fichaPermissoes(db: Db, id: number): Promise<Administracao.FichaPermissoes | null> {
  const [u] = linhas<{ id: number; name: string; is_admin: number }>(
    await db.execute(sql`SELECT id, name, is_admin FROM users WHERE id = ${id} LIMIT 1`),
  );
  if (!u) return null;
  const p = permissoesSemPapel(db, id);
  const modulos: Administracao.ModuloDaFicha[] = [];
  for (const m of await metadadosDosModulos(db)) {
    const validas = chavesDoModulo(m.slug);
    if (validas.length === 0) continue;
    modulos.push({
      slug: m.slug,
      marcadas: noCatalogo(validas, await p.efetivas(id, m.slug)),
      herdadas: noCatalogo(validas, await p.herdadasDe(id, m.slug)),
    });
  }
  return {
    usuario: { id: Number(u.id), nome: u.name, admin: Boolean(u.is_admin) },
    grupos: await nomesDosGrupos(db, id),
    modulos,
  };
}

/** Rótulo de uma chave para o aviso de revogadas (C/admin.php:874-880). */
function rotuloDaChave(slug: string, chave: string): string {
  if (!ehSlug(slug)) return chave;
  const i = chave.indexOf('.');
  const recurso = i >= 0 ? chave.slice(0, i) : chave;
  const acao = i >= 0 ? chave.slice(i + 1) : '';
  const cat = CATALOGO[slug].permissoes as Record<string, { rotulo?: string; acoes: Record<string, string> }>;
  const def = cat[recurso];
  const rotuloAcao = def?.acoes[acao];
  return def && rotuloAcao !== undefined ? `${def.rotulo ?? recurso} — ${rotuloAcao}` : chave;
}

/** json_encode de um array PHP: vazio sai como [] (não {}), para os detalhes iguais aos do PHP. */
function comoArrayPhp(porModulo: Record<string, string[]>): Record<string, string[]> | [] {
  return Object.keys(porModulo).length > 0 ? porModulo : [];
}

export type ResultadoGravacaoFicha =
  | ({ ok: true } & Administracao.ResultadoFicha & { detalhes: Record<string, unknown> | null })
  | { ok: false; status: 404; erro: string; mensagem: string };

/** user_perms_save (C/admin.php:815-894) numa transação (XA13). */
export async function gravarFicha(
  db: Db,
  id: number,
  ator: number,
  entrada: { marcadas: Record<string, string[]>; mostradas: Record<string, string[]> },
): Promise<ResultadoGravacaoFicha> {
  const [u] = linhas<{ id: number; is_admin: number }>(
    await db.execute(sql`SELECT id, is_admin FROM users WHERE id = ${id} LIMIT 1`),
  );
  if (!u) return { ok: false, status: 404, erro: 'nao_encontrado', mensagem: M.usuarioNaoEncontrado };
  const alvoAdmin = Boolean(u.is_admin);
  const nomes = new Map((await metadadosDosModulos(db)).map((m) => [m.slug as string, m.nome]));

  const { concedidas, revogadas, gravados } = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const concedidas: Record<string, string[]> = {};
    const revogadas: Record<string, string[]> = {};
    let gravados = 0;
    // admin_read_perms_post: só módulos do catálogo, chaves não vazias.
    for (const [slug, marcadasCruas] of Object.entries(entrada.marcadas)) {
      if (!ehSlug(slug)) continue;
      const validas = chavesDoModulo(slug);
      const marcadas = marcadasCruas.filter((k) => k !== '');
      const antes = noCatalogo(validas, await permissoesSemPapel(t, id).efetivas(id, slug));
      const desejado = A.desejadoDaFicha(antes, marcadas, entrada.mostradas[slug]);
      if (desejado === null) continue; // nada mudou neste módulo: nenhuma linha regravada
      // Perms::setUserGrants: herdado = o que os grupos concedem (norm) ∪ tudo no 'todos'.
      const herdadas = new Set(await permissoesSemPapel(t, id).herdadasDe(id, slug));
      if (CATALOGO[slug].todos) for (const k of validas) herdadas.add(k);
      const registros = A.registrosDoUsuario(validas, noCatalogo(validas, desejado), [...herdadas]);
      await t.execute(sql`
        DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${id} AND module_slug = ${slug}`);
      for (const r of registros) {
        await t.execute(sql`
          INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed, granted_by)
          VALUES ('user', ${id}, ${slug}, ${r.chave}, ${r.permitido ? 1 : 0}, ${ator})`);
      }
      gravados++;
      const depois = noCatalogo(validas, await permissoesSemPapel(t, id).efetivas(id, slug));
      const mudou = A.mudancasDoModulo(validas, antes, depois);
      if (mudou.concedidas.length) concedidas[slug] = mudou.concedidas;
      if (mudou.revogadas.length) revogadas[slug] = mudou.revogadas;
    }
    return { concedidas, revogadas, gravados };
  });

  const houveMudanca = Object.keys(concedidas).length > 0 || Object.keys(revogadas).length > 0;
  const detalhes = houveMudanca
    ? { concedidas: comoArrayPhp(concedidas), revogadas: comoArrayPhp(revogadas) }
    : null;
  const avisos: Administracao.AvisoDaGravacao[] = [];
  if (alvoAdmin && gravados > 0) {
    avisos.push({ tipo: 'info', texto: M.permissoesDeAdminGravadas });
  } else if (!houveMudanca) {
    avisos.push({ tipo: 'info', texto: M.nenhumaPermissaoAlterada });
  } else {
    const nC = Object.values(concedidas).reduce((s, l) => s + l.length, 0);
    const nR = Object.values(revogadas).reduce((s, l) => s + l.length, 0);
    avisos.push({ tipo: 'success', texto: M.permissoesAtualizadas(nC, nR) });
    if (nR > 0) {
      const resumo = Object.entries(revogadas)
        .map(
          ([slug, chaves]) =>
            `${nomes.get(slug) ?? slug}: ${chaves.map((k) => rotuloDaChave(slug, k)).join(', ')}`,
        )
        .join('; ');
      avisos.push({ tipo: 'warning', texto: M.revogadas(resumo) });
    }
  }
  return { ok: true, concedidas, revogadas, avisos, detalhes };
}

// ── Grupos ──────────────────────────────────────────────────────────────

/** Tetos das colunas de user_groups (sql/schema.sql: name VARCHAR(100), description VARCHAR(255)). */
export const LIMITES_GRUPO = { nome: 100, descricao: 255 } as const;

export async function listarGrupos(db: Db): Promise<Administracao.ListaGrupos> {
  const grupos = linhas<{
    id: number;
    name: string;
    description: string | null;
    members: number;
    grants_n: number;
  }>(
    await db.execute(sql`
      SELECT g.id, g.name, g.description,
             (SELECT COUNT(*) FROM user_group_members m WHERE m.group_id = g.id) AS members,
             (SELECT COUNT(*) FROM permission_grants p WHERE p.subject_type = 'group' AND p.subject_id = g.id AND p.allowed = 1) AS grants_n
        FROM user_groups g ORDER BY g.name, g.id`),
  );
  return {
    grupos: grupos.map((g) => ({
      id: Number(g.id),
      nome: g.name,
      descricao: g.description,
      membros: Number(g.members),
      permissoes: Number(g.grants_n),
    })),
  };
}

/** Concessões do grupo lidas com norm() e só as do catálogo (PM5; C/admin.php:945-957). */
async function concessoesDoGrupo(db: Db, grupo: number): Promise<Record<string, string[]>> {
  const porModulo = new Map<string, Set<string>>();
  for (const l of linhas<{ module_slug: string; perm_key: string; allowed: number }>(
    await db.execute(sql`
      SELECT module_slug, perm_key, allowed FROM permission_grants
       WHERE subject_type = 'group' AND subject_id = ${grupo}`),
  )) {
    if (!l.allowed) continue;
    const slug = norm(l.module_slug);
    const chave = norm(l.perm_key);
    if (!chavesDoModulo(slug).includes(chave)) continue;
    const s = porModulo.get(slug) ?? new Set<string>();
    s.add(chave);
    porModulo.set(slug, s);
  }
  const saida: Record<string, string[]> = {};
  for (const [slug, s] of porModulo) saida[slug] = noCatalogo(chavesDoModulo(slug), s);
  return saida;
}

export async function formularioGrupo(
  db: Db,
  id: number | null,
): Promise<Administracao.FormularioGrupo | null> {
  const [g] =
    id === null
      ? []
      : linhas<{ id: number; name: string; description: string | null }>(
          await db.execute(sql`SELECT id, name, description FROM user_groups WHERE id = ${id} LIMIT 1`),
        );
  if (id !== null && !g) return null;
  const membros = new Set<number>(
    g
      ? linhas<{ user_id: number }>(
          await db.execute(sql`SELECT user_id FROM user_group_members WHERE group_id = ${g.id}`),
        ).map((l) => Number(l.user_id))
      : [],
  );
  // Os ativos (C/admin.php:956) e, decisão do dono de 23/12/2026 (XA36), os
  // membros atuais inativos: o PHP não os lista e o group_save os tira do
  // grupo (C/admin.php:1044-1047); aqui eles aparecem marcados, com
  // "(inativo)", e ficam ao gravar sem desmarcar.
  const contas = linhas<{ id: number; name: string; email: string; active: number }>(
    await db.execute(
      g
        ? sql`SELECT id, name, email, active FROM users
               WHERE active = 1 OR id IN (SELECT user_id FROM user_group_members WHERE group_id = ${g.id})
               ORDER BY name, id`
        : sql`SELECT id, name, email, active FROM users WHERE active = 1 ORDER BY name, id`,
    ),
  );
  return {
    grupo: g ? { id: Number(g.id), nome: g.name, descricao: g.description } : null,
    membros: contas.map((u) => ({
      id: Number(u.id),
      nome: u.name,
      email: u.email,
      marcado: membros.has(Number(u.id)),
      ...(Number(u.active) === 1 ? {} : { inativo: true as const }),
    })),
    concessoes: g ? await concessoesDoGrupo(db, Number(g.id)) : {},
  };
}

export type ResultadoGravacaoGrupo =
  | { ok: true; id: number; detalhes: Record<string, unknown> }
  | { ok: false; status: 400 | 404; erro: string; mensagem: string };

/** group_save (C/admin.php:1022-1059) com o diff da tela (XA12) numa transação (XA13). */
export async function gravarGrupo(
  db: Db,
  id: number | null,
  ator: number,
  entrada: {
    nome: string;
    descricao: string;
    membros: number[];
    membrosMostrados: number[];
    marcadas: Record<string, string[]>;
    mostradas: Record<string, string[]>;
  },
): Promise<ResultadoGravacaoGrupo> {
  const nome = trimPhp(entrada.nome);
  const descricao = trimPhp(entrada.descricao);
  if (nome === '') return { ok: false, status: 400, erro: 'validacao', mensagem: M.informeNomeGrupo };
  if (id !== null) {
    const [existe] = linhas<{ id: number }>(
      await db.execute(sql`SELECT id FROM user_groups WHERE id = ${id}`),
    );
    if (!existe) return { ok: false, status: 404, erro: 'nao_encontrado', mensagem: M.grupoNaoEncontrado };
  }
  const [dupe] = linhas<{ id: number }>(
    await db.execute(sql`SELECT id FROM user_groups WHERE name = ${nome} AND id <> ${id ?? 0} LIMIT 1`),
  );
  if (dupe) return { ok: false, status: 400, erro: 'validacao', mensagem: M.grupoDuplicado };
  // Tetos (novo): o PHP derrubava o pedido no modo estrito.
  if (Array.from(nome).length > LIMITES_GRUPO.nome) {
    return { ok: false, status: 400, erro: 'validacao', mensagem: MENSAGENS_GRUPO.nomeLongo };
  }
  if (Array.from(descricao).length > LIMITES_GRUPO.descricao) {
    return { ok: false, status: 400, erro: 'validacao', mensagem: MENSAGENS_GRUPO.descricaoLonga };
  }

  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    let gid: number;
    if (id !== null) {
      gid = id;
      await t.execute(
        sql`UPDATE user_groups SET name = ${nome}, description = ${descricao} WHERE id = ${id}`,
      );
    } else {
      const [res] = (await t.execute(
        sql`INSERT INTO user_groups (name, description) VALUES (${nome}, ${descricao})`,
      )) as unknown as [{ insertId: number }];
      gid = res.insertId;
    }
    // Membros: só o que mudou na tela (XA12), aplicado sobre os de agora.
    const atuais = linhas<{ user_id: number }>(
      await t.execute(sql`SELECT user_id FROM user_group_members WHERE group_id = ${gid}`),
    ).map((l) => Number(l.user_id));
    const dif = A.diferencaDeMembros(atuais, entrada.membros, entrada.membrosMostrados);
    const entraram: number[] = [];
    for (const uid of dif.entrar) {
      // Só conta ativa entra (XA36): o formulário só oferece as ativas, e um
      // inativo que não é membro não vira membro novo, nem por pedido feito à mão.
      const [existe] = linhas<{ id: number }>(
        await t.execute(sql`SELECT id FROM users WHERE id = ${uid} AND active = 1`),
      );
      if (!existe) continue;
      await t.execute(sql`INSERT INTO user_group_members (group_id, user_id) VALUES (${gid}, ${uid})`);
      entraram.push(uid);
    }
    for (const uid of dif.sair) {
      await t.execute(sql`DELETE FROM user_group_members WHERE group_id = ${gid} AND user_id = ${uid}`);
    }
    // Concessões: o mesmo diff da ficha sobre as concessões de agora (XA12).
    const concedidas: Record<string, string[]> = {};
    const revogadas: Record<string, string[]> = {};
    const atuaisPorModulo = await concessoesDoGrupo(t, gid);
    for (const [slug, marcadasCruas] of Object.entries(entrada.marcadas)) {
      if (!ehSlug(slug)) continue;
      const validas = chavesDoModulo(slug);
      const antes = atuaisPorModulo[slug] ?? [];
      const desejado = A.desejadoDaFicha(antes, marcadasCruas, entrada.mostradas[slug]);
      if (desejado === null) continue;
      const novas = noCatalogo(validas, desejado);
      // Perms::setGroupGrants: apaga as do grupo no módulo e insere as marcadas do catálogo.
      await t.execute(sql`
        DELETE FROM permission_grants WHERE subject_type = 'group' AND subject_id = ${gid} AND module_slug = ${slug}`);
      for (const k of novas) {
        await t.execute(sql`
          INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed, granted_by)
          VALUES ('group', ${gid}, ${slug}, ${k}, 1, ${ator})`);
      }
      const mudou = A.mudancasDoModulo(validas, antes, novas);
      if (mudou.concedidas.length) concedidas[slug] = mudou.concedidas;
      if (mudou.revogadas.length) revogadas[slug] = mudou.revogadas;
    }
    const detalhes: Record<string, unknown> = { name: nome };
    if (Object.keys(concedidas).length || Object.keys(revogadas).length) {
      detalhes.concedidas = comoArrayPhp(concedidas);
      detalhes.revogadas = comoArrayPhp(revogadas);
    }
    if (entraram.length || dif.sair.length) detalhes.membros = membrosParaAuditoria(entraram, dif.sair);
    return { ok: true as const, id: gid, detalhes };
  });
}

/** Ids de membros que entram em cada lista do detalhe da auditoria do grupo (carga_deploy2-03). */
export const IDS_NA_AUDITORIA = 1000;

/**
 * O detalhe dos membros que entraram e saíram, com no máximo
 * IDS_NA_AUDITORIA ids por lista e, quando corta, os totais (`totalEntrou`,
 * `totalSaiu`): audit_log.details é TEXT (64 KiB) e, no modo estrito, um JSON
 * maior era recusado — o grupo ficava gravado e a auditoria sumia inteira
 * (com uns 11 mil membros mudados num gesto só). Com o teto, o detalhe fica
 * em poucas dezenas de KiB, junto das concessões (limitadas pelo catálogo).
 */
export function membrosParaAuditoria(
  entrou: readonly number[],
  saiu: readonly number[],
): Record<string, unknown> {
  const m: Record<string, unknown> = {
    entrou: entrou.slice(0, IDS_NA_AUDITORIA),
    saiu: saiu.slice(0, IDS_NA_AUDITORIA),
  };
  if (entrou.length > IDS_NA_AUDITORIA || saiu.length > IDS_NA_AUDITORIA) {
    m.totalEntrou = entrou.length;
    m.totalSaiu = saiu.length;
  }
  return m;
}

/** group_delete (C/admin.php:1061-1072) numa transação; os membros saem pela chave estrangeira. */
export async function excluirGrupo(db: Db, id: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [existe] = linhas<{ id: number }>(
      await t.execute(sql`SELECT id FROM user_groups WHERE id = ${id}`),
    );
    if (!existe) return false;
    await t.execute(sql`DELETE FROM permission_grants WHERE subject_type = 'group' AND subject_id = ${id}`);
    await t.execute(sql`DELETE FROM user_groups WHERE id = ${id}`);
    return true;
  });
}

/** Textos novos dos tetos do grupo. */
export const MENSAGENS_GRUPO = {
  /** novo */
  nomeLongo: `O nome do grupo pode ter no máximo ${LIMITES_GRUPO.nome} caracteres.`,
  /** novo */
  descricaoLonga: `A descrição do grupo pode ter no máximo ${LIMITES_GRUPO.descricao} caracteres.`,
} as const;
