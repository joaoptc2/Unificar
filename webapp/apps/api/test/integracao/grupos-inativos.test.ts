/**
 * XA36 (decisão do dono de 23/12/2026, "Deixa para o app novo"): membro
 * inativo de um grupo. O PHP não o lista no formulário (C/admin.php:956) e o
 * group_save o tira do grupo (C/admin.php:1044-1047). No app ele aparece
 * marcado, com "(inativo)", e gravar sem desmarcar o mantém; um inativo que
 * não é membro não entra, nem por pedido feito à mão.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'int3gin_';
const SENHA = 'Senha@Ficticia1';
let amb: AmbienteTeste;
let admin: Sessao;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await criarUsuario(amb.deps.banco.db, { username: `${P}adm`, senha: SENHA, admin: true });
  await limparTentativas(amb.deps);
  admin = (await entrar(amb.app, `${P}adm`, SENHA)).sessao as Sessao;
});

afterAll(async () => {
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

describe('XA36: membro inativo do grupo', () => {
  it('aparece marcado e "(inativo)", fica ao gravar sem desmarcar e não entra como novo', async () => {
    const db = amb.deps.banco.db;
    const ativo = await criarUsuario(db, { username: `${P}ativo` });
    const inativo = await criarUsuario(db, { username: `${P}inativo`, ativo: false });
    const outroInativo = await criarUsuario(db, { username: `${P}outro`, ativo: false });
    const g = await criarGrupo(db, `${P}grupo`);
    await adicionarAoGrupo(db, g, ativo);
    await adicionarAoGrupo(db, g, inativo);

    const f = await amb.app.inject({ method: 'GET', url: `${API}/admin/grupos/${g}`, ...comSessao(admin) });
    expect(f.statusCode).toBe(200);
    const membros = f.json<{ membros: { id: number; marcado: boolean; inativo?: true }[] }>().membros;
    expect(membros.find((m) => m.id === inativo)).toMatchObject({ marcado: true, inativo: true });
    expect(membros.find((m) => m.id === ativo)?.inativo).toBeUndefined();
    expect(membros.some((m) => m.id === outroInativo)).toBe(false);

    const mostrados = membros.filter((m) => m.marcado).map((m) => m.id);
    const r = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/grupos/${g}`,
      ...comSessao(admin, { 'content-type': 'application/json' }),
      payload: JSON.stringify({
        nome: `${P}grupo`,
        membros: [...mostrados, outroInativo],
        membrosMostrados: mostrados,
      }),
    });
    expect(r.statusCode).toBe(200);
    const depois = linhas<{ user_id: number }>(
      await db.execute(sql`SELECT user_id FROM user_group_members WHERE group_id = ${g} ORDER BY user_id`),
    ).map((l) => Number(l.user_id));
    expect(depois).toEqual([ativo, inativo].sort((a, b) => a - b));
  });
});
