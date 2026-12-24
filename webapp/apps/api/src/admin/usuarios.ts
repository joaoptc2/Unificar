/**
 * Administração > Usuários (docs/porte-administracao.md AD28–AD35; XA9–XA11):
 * lista paginada, formulário, gravação (criar e editar), grupos da conta e
 * desativação. A gravação passa pelo GravadorDeContas (AD117): em produção,
 * pela visão de contas, que não alcança administradores nem grava o papel
 * (DA2); nos testes e no desenvolvimento, direto em users, como o PHP.
 *
 * LGPD: a auditoria leva só nomes de coluna e ids (XA11), nunca valores.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { Administracao, chavesDoModulo, trimPhp } from '@unificar/shared';
import { atualizarConta, invalidarPedidosDeRedefinicao, type GravadorDeContas } from '../nucleo/contas';
import { ehEmail } from '../nucleo/email/enderecos';
import { metadadosDosModulos } from '../nucleo/modulos';
import { Permissoes } from '../nucleo/permissoes';
import { gerarHashSenha } from '../nucleo/senhas';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;

type Linhas<T> = [T[], unknown];
function linhas<T>(r: unknown): T[] {
  return (r as Linhas<T>)[0];
}

/** `%` e `_` literais no LIKE (XA9; PDA7), com a barra invertida como escape. */
export function escaparLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** A lista (AD28): 50 por página, busca literal em nome, e-mail e usuário, ORDER BY name, id. */
export async function listarUsuarios(
  db: Db,
  filtro: { busca: string; pagina: number },
): Promise<Administracao.PaginaUsuarios> {
  const busca = trimPhp(filtro.busca);
  const padrao = `%${escaparLike(busca)}%`;
  const onde =
    busca === ''
      ? sql`1 = 1`
      : sql`(name LIKE ${padrao} ESCAPE '\\\\' OR email LIKE ${padrao} ESCAPE '\\\\' OR username LIKE ${padrao} ESCAPE '\\\\')`;
  const [contagem] = linhas<{ n: number }>(
    await db.execute(sql`SELECT COUNT(*) AS n FROM users WHERE ${onde}`),
  );
  const n = Number(contagem?.n ?? 0);
  const porPagina = A.USUARIOS_POR_PAGINA;
  const deslocamento = (filtro.pagina - 1) * porPagina;
  const usuarios = linhas<{
    id: number;
    name: string;
    username: string;
    email: string;
    is_admin: number;
    active: number;
    auth_source: string;
  }>(
    await db.execute(sql`
      SELECT id, name, username, email, is_admin, active, auth_source FROM users
       WHERE ${onde} ORDER BY name, id LIMIT ${sql.raw(String(porPagina))} OFFSET ${sql.raw(String(deslocamento))}`),
  );
  const ids = usuarios.map((u) => Number(u.id));
  const gruposPorUsuario = new Map<number, string[]>();
  if (ids.length > 0) {
    const filiacoes = linhas<{ user_id: number; name: string }>(
      await db.execute(sql`
        SELECT m.user_id, g.name FROM user_group_members m JOIN user_groups g ON g.id = m.group_id
         WHERE m.user_id IN (${sql.join(
           ids.map((i) => sql`${i}`),
           sql`, `,
         )}) ORDER BY g.name, g.id`),
    );
    for (const f of filiacoes) {
      const lista = gruposPorUsuario.get(Number(f.user_id)) ?? [];
      lista.push(f.name);
      gruposPorUsuario.set(Number(f.user_id), lista);
    }
  }
  const modulos = await metadadosDosModulos(db);
  const permissoes = new Permissoes(db);
  // A página inteira de uma vez (quatro consultas), e não cinco por conta.
  await permissoes.carregarVarias(usuarios.map((u) => ({ id: Number(u.id), admin: Boolean(u.is_admin) })));
  const itens: Administracao.LinhaUsuario[] = [];
  for (const u of usuarios) {
    const porModulo: Record<string, number> = {};
    for (const m of modulos) {
      // O admin global conta o catálogo inteiro (Perms::allKeys), como o PHP.
      porModulo[m.slug] = u.is_admin
        ? chavesDoModulo(m.slug).length
        : (await permissoes.efetivas(Number(u.id), m.slug)).size;
    }
    itens.push({
      id: Number(u.id),
      nome: u.name,
      usuario: u.username,
      email: u.email,
      admin: Boolean(u.is_admin),
      ativo: Boolean(u.active),
      origem: u.auth_source === 'moodle' ? 'moodle' : 'local',
      grupos: gruposPorUsuario.get(Number(u.id)) ?? [],
      permissoesPorModulo: porModulo,
    });
  }
  return {
    itens,
    total: Number(n),
    pagina: filtro.pagina,
    porPagina,
    modulos: modulos.map((m) => ({ slug: m.slug, nome: m.nome, icone: m.icone })),
  };
}

interface ContaGravada {
  id: number;
  name: string;
  username: string;
  email: string;
  is_admin: number;
  active: number;
  force_password_change: number;
  auth_source: string;
}

async function contaPorId(db: Db, id: number): Promise<ContaGravada | null> {
  const [c] = linhas<ContaGravada>(
    await db.execute(sql`
      SELECT id, name, username, email, is_admin, active, force_password_change, auth_source
        FROM users WHERE id = ${id} LIMIT 1`),
  );
  return c ?? null;
}

/** O formulário (AD29): a conta (ou nula, na criação) e todos os grupos por nome. */
export async function formularioUsuario(
  db: Db,
  gravador: GravadorDeContas,
  id: number | null,
  ator: number,
): Promise<Administracao.FormularioUsuario | null> {
  const conta = id === null ? null : await contaPorId(db, id);
  if (id !== null && !conta) return null;
  const marcados = new Set<number>();
  if (conta) {
    for (const l of linhas<{ group_id: number }>(
      await db.execute(sql`SELECT group_id FROM user_group_members WHERE user_id = ${conta.id}`),
    )) {
      marcados.add(Number(l.group_id));
    }
  }
  const grupos = linhas<{ id: number; name: string; description: string | null }>(
    await db.execute(sql`SELECT id, name, description FROM user_groups ORDER BY name, id`),
  );
  return {
    usuario: conta
      ? {
          id: Number(conta.id),
          nome: conta.name,
          usuario: conta.username,
          email: conta.email,
          admin: Boolean(conta.is_admin),
          ativo: Boolean(conta.active),
          trocaObrigatoria: Boolean(conta.force_password_change),
          origem: conta.auth_source === 'moodle' ? 'moodle' : 'local',
          propriaConta: Number(conta.id) === ator,
        }
      : null,
    grupos: grupos.map((g) => ({
      id: Number(g.id),
      nome: g.name,
      descricao: g.description,
      marcado: marcados.has(Number(g.id)),
    })),
    gravacaoDeAdminBloqueada: !gravador.gravaPapel,
  };
}

export type ResultadoGravacaoUsuario =
  | {
      ok: true;
      id: number;
      novo: boolean;
      /** Senha redefinida ou conta desativada: as sessões da conta caem na hora (XA11). */
      derrubarSessoes: boolean;
      senhaRedefinida: boolean;
    }
  | { ok: false; status: 400 | 403 | 404; erro: string; mensagem: string };

/**
 * user_save (C/admin.php:665-749), com as divergências XA10/XA11: a mesma
 * ordem das recusas do PHP (vazios, ":" no usuário, ":" no e-mail,
 * duplicidade cruzada, senha inicial) e, depois, as novas (tetos, e-mail
 * válido, regra da senha, a própria conta); tudo numa transação (XA13).
 */
export async function gravarUsuario(
  db: Db,
  gravador: GravadorDeContas,
  entrada: Administracao.NovoUsuario & { gruposMostrados?: number[] },
  contexto: {
    id: number | null;
    ator: number;
    auditar: (acao: string, id: number, detalhes?: Record<string, unknown> | null) => Promise<void>;
  },
): Promise<ResultadoGravacaoUsuario> {
  const recusa = (status: 400 | 403 | 404, erro: string, mensagem: string) =>
    ({ ok: false, status, erro, mensagem }) as const;
  const campos = {
    nome: trimPhp(entrada.nome),
    usuario: trimPhp(entrada.usuario),
    email: trimPhp(entrada.email),
  };
  const senha = entrada.senha ?? '';
  const admin = entrada.admin ?? false;
  const ativo = entrada.ativo ?? true;
  const troca = entrada.trocaObrigatoria ?? false;

  const antes = contexto.id === null ? null : await contaPorId(db, contexto.id);
  // PDA6: o PHP auditava e derrubava o pedido na filiação; aqui, 404 antes de tudo.
  if (contexto.id !== null && !antes) return recusa(404, 'nao_encontrado', M.usuarioNaoEncontrado);

  const p1 = A.problemaAntesDaDuplicidade(campos);
  if (p1) return recusa(400, 'validacao', p1);

  // DA2/AD113: em produção a conta de administrador (e a promoção) é do comando.
  if (antes && !gravador.alcanca({ isAdmin: Boolean(antes.is_admin) })) {
    return recusa(403, 'administrador', M.contaDeAdministrador);
  }
  if (admin !== Boolean(antes?.is_admin ?? false) && !gravador.gravaPapel) {
    return recusa(403, 'administrador', M.contaDeAdministrador);
  }

  const [dupe] = linhas<{ id: number }>(
    await db.execute(sql`
      SELECT id FROM users WHERE (username IN (${campos.usuario}, ${campos.email}) OR email IN (${campos.email}, ${campos.usuario}))
         AND id <> ${contexto.id ?? 0} LIMIT 1`),
  );
  if (dupe) return recusa(400, 'validacao', M.usuarioDuplicado);

  const p2 = A.problemaDepoisDaDuplicidade(
    { ...campos, senha, ativo, admin },
    {
      novo: contexto.id === null,
      propriaConta: contexto.id === contexto.ator,
      eraAdmin: Boolean(antes?.is_admin ?? false),
      ehEmail,
    },
  );
  if (p2) return recusa(400, 'validacao', p2);

  const hash = senha !== '' ? await gerarHashSenha(senha) : null;
  const gruposValidos = await gruposExistentes(db, entrada.grupos ?? []);

  const r = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    let id: number;
    if (antes) {
      id = Number(antes.id);
      await atualizarConta(t, gravador, id, {
        campos: {
          name: campos.nome,
          username: campos.usuario,
          email: campos.email,
          active: ativo ? 1 : 0,
          force_password_change: troca ? 1 : 0,
          ...(gravador.gravaPapel ? { is_admin: admin ? 1 : 0 } : {}),
          ...(hash ? { password_hash: hash } : {}),
        },
        marcarEpoca: hash !== null,
      });
      // seg1-01: senha nova, e-mail novo (o canal da recuperação) ou mudança
      // de ativação derrubam os links de redefinição pendentes da conta.
      if (hash !== null || campos.email !== antes.email || Boolean(Number(antes.active)) !== ativo) {
        await invalidarPedidosDeRedefinicao(t, id);
      }
    } else {
      // Colunas nomeadas: em produção o INSERT do Node não tem is_admin (não cria administrador).
      const [res] = (await t.execute(
        gravador.gravaPapel
          ? sql`INSERT INTO users (name, username, email, password_hash, is_admin, active, force_password_change, password_changed_at)
                VALUES (${campos.nome}, ${campos.usuario}, ${campos.email}, ${hash}, ${admin ? 1 : 0}, ${ativo ? 1 : 0}, ${troca ? 1 : 0}, NOW())`
          : sql`INSERT INTO users (name, username, email, password_hash, active, force_password_change, password_changed_at)
                VALUES (${campos.nome}, ${campos.usuario}, ${campos.email}, ${hash}, ${ativo ? 1 : 0}, ${troca ? 1 : 0}, NOW())`,
      )) as unknown as [{ insertId: number }];
      id = res.insertId;
    }
    // AD33: as filiações são regravadas (só grupos existentes, sem repetir).
    const atuais = linhas<{ group_id: number }>(
      await t.execute(sql`SELECT group_id FROM user_group_members WHERE user_id = ${id}`),
    ).map((l) => Number(l.group_id));
    await t.execute(sql`DELETE FROM user_group_members WHERE user_id = ${id}`);
    for (const g of gruposValidos) {
      await t.execute(sql`INSERT INTO user_group_members (group_id, user_id) VALUES (${g}, ${id})`);
    }
    const entrou = gruposValidos.filter((g) => !atuais.includes(g)).sort((a, b) => a - b);
    const saiu = atuais.filter((g) => !gruposValidos.includes(g)).sort((a, b) => a - b);
    return { id, entrou, saiu };
  });

  if (antes) {
    const depois = {
      name: campos.nome,
      username: campos.usuario,
      email: campos.email,
      is_admin: gravador.gravaPapel ? (admin ? 1 : 0) : Number(antes.is_admin),
      active: ativo ? 1 : 0,
      force_password_change: troca ? 1 : 0,
    };
    const anterior = {
      name: antes.name,
      username: antes.username,
      email: antes.email,
      is_admin: Number(antes.is_admin),
      active: Number(antes.active),
      force_password_change: Number(antes.force_password_change),
    };
    await contexto.auditar(
      'user.update',
      r.id,
      A.detalhesDaEdicao(anterior, depois, hash !== null, { entrou: r.entrou, saiu: r.saiu }),
    );
  } else {
    await contexto.auditar('user.create', r.id, null);
  }
  return {
    ok: true,
    id: r.id,
    novo: antes === null,
    senhaRedefinida: antes !== null && hash !== null,
    derrubarSessoes: antes !== null && (hash !== null || (Boolean(antes.active) && !ativo)),
  };
}

async function gruposExistentes(db: Db, ids: readonly number[]): Promise<number[]> {
  const unicos = [...new Set(ids.filter((i) => Number.isInteger(i) && i > 0))];
  if (unicos.length === 0) return [];
  const existentes = linhas<{ id: number }>(
    await db.execute(
      sql`SELECT id FROM user_groups WHERE id IN (${sql.join(
        unicos.map((i) => sql`${i}`),
        sql`, `,
      )})`,
    ),
  ).map((l) => Number(l.id));
  return unicos.filter((i) => existentes.includes(i));
}

/** user_delete (C/admin.php:751-760): nunca a própria conta; não existe excluir. */
export async function desativarUsuario(
  db: Db,
  gravador: GravadorDeContas,
  id: number,
  ator: number,
): Promise<{ ok: true } | { ok: false; status: 400 | 403 | 404; erro: string; mensagem: string }> {
  if (id === ator) return { ok: false, status: 400, erro: 'validacao', mensagem: M.naoDesativarPropria };
  const conta = await contaPorId(db, id);
  if (!conta) return { ok: false, status: 404, erro: 'nao_encontrado', mensagem: M.usuarioNaoEncontrado };
  if (!gravador.alcanca({ isAdmin: Boolean(conta.is_admin) })) {
    return { ok: false, status: 403, erro: 'administrador', mensagem: M.contaDeAdministrador };
  }
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await atualizarConta(t, gravador, id, { campos: { active: 0 } });
    // seg1-01: a conta desativada (e depois reativada) não guarda link vivo.
    await invalidarPedidosDeRedefinicao(t, id);
  });
  return { ok: true };
}
