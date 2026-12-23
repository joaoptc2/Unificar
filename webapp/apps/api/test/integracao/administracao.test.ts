/**
 * Administração do núcleo (docs/porte-administracao.md §3.1, §7.2):
 *
 *  - matriz de acesso de TODA rota nova de /admin: sem sessão 401, pessoa
 *    comum 403, gestor de painel de módulo 403 no núcleo, admin global 200;
 *    CSRF em todo método que muda estado;
 *  - usuários (AD28–AD34, XA9–XA11), ficha (AD36–AD43), grupos (AD44–AD47,
 *    XA12), módulos (AD48–AD50, XA14), configurações e limpeza (AD57–AD61,
 *    XA15, XA16), visão geral (AD52, AD53), painéis no /me (AD54, AD55),
 *    migrações só leitura e o aviso no topo (AD93, AD100), checkup (AD103,
 *    AD104) e backup (AD106);
 *  - transação: um erro no meio não deixa estado pela metade (XA13);
 *  - LGPD: nada de nome, e-mail ou senha no log nem na auditoria.
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { membrosParaAuditoria } from '../../src/admin/fichaPermissoes';
import { Administracao, chavesDoModulo } from '@unificar/shared';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const P = 'adm3rot_';
const SENHA = 'Senha@Ficticia1';
const NOME_SENSIVEL = 'Pessoa Sigilosa Ficticia';
const EMAIL_SENSIVEL = `${P}sigiloso@example.com`;
let amb: AmbienteTeste;
let admin: Sessao;
let comum: Sessao;
let gestor: Sessao;
let idAdmin = 0;
let idComum = 0;
let idGestor = 0;
const logs: string[] = [];
let pasta = '';

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'adm3-rotas-'));
  mkdirSync(join(pasta, 'migracoes'));
  writeFileSync(join(pasta, 'migracoes', '001_a.sql'), 'SELECT 1;');
  writeFileSync(join(pasta, 'migracoes', '010_b.sql'), 'SELECT 2;');
  writeFileSync(join(pasta, 'migracoes', '002_c.sql'), 'SELECT 3;');
  writeFileSync(
    join(pasta, 'estado.json'),
    JSON.stringify({
      backup: {
        fim: '2026-12-22 02:40:00',
        snapshot: 'abcdef0123',
        bytesBanco: 1048576,
        arquivos: 10,
        bytesAdicionados: 5,
      },
      conferencia: { fim: '2026-12-20 04:20:00', ok: true },
    }),
  );
  const destino = new Writable({
    write(c, _e, pronto) {
      logs.push(String(c));
      pronto();
    },
  });
  amb = await montarAmbiente({
    extra: {
      MIGRACOES_DIR: join(pasta, 'migracoes'),
      BACKUP_ESTADO: join(pasta, 'estado.json'),
      LIMPEZA_EXIGE_BACKUP: '1',
      BACKUP_COMPROVANTE: join(pasta, 'nao-existe.json'),
    },
    logger: { level: 'trace', stream: destino },
  });
  const { db } = amb.deps.banco;
  await limparFixtures(db, P);
  await db
    .execute(sql`DELETE FROM schema_migrations WHERE filename IN ('001_a.sql', '002_c.sql', '010_b.sql')`)
    .catch(() => undefined);
  idAdmin = await criarUsuario(db, {
    username: `${P}admin`,
    senha: SENHA,
    admin: true,
    email: `${P}admin@example.com`,
  });
  idComum = await criarUsuario(db, { username: `${P}comum`, senha: SENHA, email: `${P}comum@example.com` });
  idGestor = await criarUsuario(db, {
    username: `${P}gestor`,
    senha: SENHA,
    email: `${P}gestor@example.com`,
  });
  await conceder(db, 'user', idGestor, 'documentos', ['sectors.view']);
  admin = (await entrar(amb.app, `${P}admin`, SENHA)).sessao!;
  comum = (await entrar(amb.app, `${P}comum`, SENHA)).sessao!;
  gestor = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
});

afterAll(async () => {
  const { db } = amb.deps.banco;
  await db.execute(
    sql`DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await db.execute(sql`DELETE FROM schema_migrations WHERE filename IN ('001_a.sql')`).catch(() => undefined);
  await db.execute(
    sql`DELETE FROM settings WHERE setting_key IN ('notifications.poll_active','notifications.poll_idle','org_name','default_hospital_id')`,
  );
  await db.execute(sql`DELETE FROM modules WHERE slug IN ('enfermagem','meu')`);
  await db.execute(
    // O teste dos módulos tira a Intranet do topo; o e2e do shell a espera lá.
    sql`UPDATE modules SET label = NULL, custom_icon = NULL, active = 1, show_in_topbar = 1 WHERE slug = 'intranet'`,
  );
  await limparFixtures(db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

const ROTAS: [string, string, unknown?][] = [
  ['GET', '/admin/visao-geral'],
  ['GET', '/admin/usuarios'],
  ['GET', '/admin/usuarios/novo'],
  ['GET', '/admin/usuarios/1'],
  ['POST', '/admin/usuarios', {}],
  ['PUT', '/admin/usuarios/1', {}],
  ['POST', '/admin/usuarios/1/desativar'],
  ['GET', '/admin/usuarios/1/permissoes'],
  ['PUT', '/admin/usuarios/1/permissoes', { marcadas: {} }],
  ['GET', '/admin/grupos'],
  ['GET', '/admin/grupos/novo'],
  ['GET', '/admin/grupos/1'],
  ['POST', '/admin/grupos', { nome: 'x' }],
  ['PUT', '/admin/grupos/1', { nome: 'x' }],
  ['DELETE', '/admin/grupos/999999'],
  ['GET', '/admin/modulos'],
  ['PUT', '/admin/modulos', { modulos: [] }],
  ['GET', '/admin/configuracoes'],
  ['PUT', '/admin/configuracoes/geral', {}],
  ['PUT', '/admin/configuracoes/limpeza', { ligada: true }],
  ['GET', '/admin/limpeza/simulacao'],
  ['POST', '/admin/limpeza/executar'],
  ['GET', '/admin/migracoes'],
  ['GET', '/admin/checkup'],
  ['GET', '/admin/backup'],
  ['GET', '/admin/email/configuracao'],
  ['PUT', '/admin/email/configuracao', { valores: {} }],
  ['POST', '/admin/email/configuracao/devolver-ao-arquivo'],
  ['GET', '/admin/email/teste'],
  ['POST', '/admin/email/teste', { para: 'x' }],
  ['GET', '/admin/email/testes'],
  ['GET', '/admin/email/testes/1'],
  ['GET', '/admin/email/fila'],
  ['POST', '/admin/email/fila/processar'],
  ['POST', '/admin/email/fila/reenfileirar'],
  ['GET', '/admin/email/diagnostico'],
  ['POST', '/admin/email/diagnostico/dns'],
  ['GET', '/admin/email/recebimento'],
  ['PUT', '/admin/email/recebimento', { valores: {} }],
  ['POST', '/admin/email/recebimento/esquecer-senha'],
  ['POST', '/admin/email/recebimento/teste', { ciclo: false }],
  ['GET', '/admin/email/layout'],
  ['PUT', '/admin/email/layout', { valores: {} }],
  ['POST', '/admin/email/layout/restaurar'],
  ['POST', '/admin/email/layout/previa', {}],
];

describe('matriz de acesso das rotas da Administração (§3.1)', () => {
  for (const [metodo, caminho, corpo] of ROTAS) {
    it(`${metodo} ${caminho}`, async () => {
      const pedir = (s: Sessao | null, semCsrf = false) =>
        amb.app.inject({
          method: metodo as 'GET',
          url: `${API}${caminho}`,
          ...(corpo !== undefined ? { payload: corpo as object } : {}),
          ...(s ? (semCsrf ? { cookies: { unificar_sessao: s.cookie } } : comSessao(s)) : {}),
        });
      expect((await pedir(null)).statusCode).toBe(401);
      const rc = await pedir(comum);
      expect(rc.statusCode).toBe(403);
      expect(rc.json().mensagem).toBe('Acesso restrito aos administradores da plataforma.');
      expect((await pedir(gestor)).statusCode).toBe(403);
      if (metodo !== 'GET') {
        const r = await pedir(admin, true);
        expect(r.statusCode).toBe(403);
        expect(r.json().erro).toBe('csrf');
      }
    });
  }
});

describe('/me: painéis e aviso de migração (AD54, AD55, AD100)', () => {
  it('o gestor de setores dos Documentos alcança só a aba dele; o comum, nada', async () => {
    const g = (await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(gestor) })).json();
    expect(g.paineis).toEqual([
      {
        slug: 'documentos',
        rotulo: 'Documentos',
        icone: 'bi-file-earmark-text',
        abas: [
          { chave: 'sectors', rotulo: 'Setores', icone: 'bi-diagram-3', escondida: false },
          { chave: 'sector_users', rotulo: 'Usuários do setor', icone: 'bi-people', escondida: true },
        ],
      },
    ]);
    expect(g.migracoesPendentes).toBeNull();
    const c = (await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(comum) })).json();
    expect(c.paineis).toEqual([]);
  });

  it('o admin vê todos os painéis dos módulos ativos e o número de pendentes', async () => {
    await amb.deps.redis.del('migracoes:pendentes');
    const a = (await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(admin) })).json();
    expect(a.paineis.map((p: { slug: string }) => p.slug).sort()).toEqual([
      'chat',
      'documentos',
      'manutencao',
      'rh',
    ]);
    expect(a.migracoesPendentes).toBe(3);
  });
});

describe('atualizações de banco só leitura (AD93, XA24)', () => {
  it('lista em ordem natural, com o comando e as aplicadas', async () => {
    await amb.deps.banco.db.execute(
      sql`INSERT INTO schema_migrations (filename, notes) VALUES ('001_a.sql', '1 statements; 0 pulados')`,
    );
    const r = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/migracoes`, ...comSessao(admin) })
    ).json();
    expect(r.arquivos.map((a: { arquivo: string }) => a.arquivo)).toEqual([
      '001_a.sql',
      '002_c.sql',
      '010_b.sql',
    ]);
    expect(r.arquivos[0].aplicada).toBe(true);
    expect(r.arquivos[0].notas).toBe('1 statements; 0 pulados');
    expect(r.pendentes).toBe(2);
    expect(r.comando).toBe('sudo unificar-migrar --aplicar');
  });
});

describe('usuários (AD28–AD34; XA9–XA11)', () => {
  let novo = 0;

  it('cria com senha inicial, vai à ficha e audita só ids', async () => {
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/usuarios`,
      ...comSessao(admin),
      payload: {
        nome: ` ${NOME_SENSIVEL} `,
        usuario: `${P}novo`,
        email: EMAIL_SENSIVEL,
        senha: 'SenhaInicial9',
        ativo: true,
      },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ mensagem: M.usuarioSalvo, destino: 'permissoes' });
    novo = r.json().id;
    const [u] = linhas<{ name: string; password_hash: string; password_changed_at: string | null }>(
      await amb.deps.banco.db.execute(
        sql`SELECT name, password_hash, password_changed_at FROM users WHERE id = ${novo}`,
      ),
    );
    expect(u!.name).toBe(NOME_SENSIVEL);
    expect(u!.password_hash.startsWith('$2y$12$')).toBe(true);
    expect(u!.password_changed_at).not.toBeNull();
  });

  it('as recusas do PHP na ordem, depois as novas (XA10)', async () => {
    const base = {
      nome: 'Fulano Ficticio',
      usuario: `${P}x1`,
      email: `${P}x1@example.com`,
      senha: 'SenhaBoa123',
    };
    const tentar = async (c: Partial<typeof base> & Record<string, unknown>) =>
      (
        await amb.app.inject({
          method: 'POST',
          url: `${API}/admin/usuarios`,
          ...comSessao(admin),
          payload: { ...base, ...c },
        })
      ).json().mensagem as string;
    expect(await tentar({ nome: '  ' })).toBe(M.preenchaUsuario);
    expect(await tentar({ usuario: 'a:b' })).toBe(M.usuarioComDoisPontos);
    expect(await tentar({ email: 'a:b@example.com' })).toBe(M.emailComDoisPontos);
    expect(await tentar({ usuario: EMAIL_SENSIVEL })).toBe(M.usuarioDuplicado);
    expect(await tentar({ email: `${P}novo` })).toBe(M.usuarioDuplicado);
    expect(await tentar({ senha: '' })).toBe(M.definaSenhaInicial);
    expect(await tentar({ nome: 'n'.repeat(151) })).toBe(M.nomeLongo);
    expect(await tentar({ email: 'nao-e-email' })).toBe(M.emailInvalido);
    expect(await tentar({ senha: '1234567' })).toBe('A nova senha deve ter pelo menos 8 caracteres.');
  });

  it('a lista: 50 por página, busca literal (_ e %), contagens por módulo', async () => {
    const r = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/usuarios?busca=${P}`, ...comSessao(admin) })
    ).json();
    expect(r.porPagina).toBe(50);
    expect(r.itens.length).toBeGreaterThanOrEqual(4);
    expect(r.modulos.map((m: { slug: string }) => m.slug)).toHaveLength(8);
    const a = r.itens.find((i: { usuario: string }) => i.usuario === `${P}admin`);
    expect(a.permissoesPorModulo.documentos).toBe(chavesDoModulo('documentos').length);
    const g = r.itens.find((i: { usuario: string }) => i.usuario === `${P}gestor`);
    expect(g.permissoesPorModulo.documentos).toBe(1);
    const curinga = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/usuarios?busca=%25`, ...comSessao(admin) })
    ).json();
    expect(curinga.total).toBe(0);
    expect(
      (await amb.app.inject({ method: 'GET', url: `${API}/admin/usuarios?pagina=0`, ...comSessao(admin) }))
        .statusCode,
    ).toBe(400);
  });

  it('edição: grupos regravados, senha derruba as sessões da conta na hora, auditoria com campos (XA11)', async () => {
    const g = await criarGrupo(amb.deps.banco.db, `${P}grupoA`);
    const s = (await entrar(amb.app, `${P}novo`, 'SenhaInicial9')).sessao!;
    const r = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/usuarios/${novo}`,
      ...comSessao(admin),
      payload: {
        nome: 'Outro Nome Ficticio',
        usuario: `${P}novo`,
        email: EMAIL_SENSIVEL,
        senha: 'SenhaNova12345',
        ativo: true,
        grupos: [g, 999999],
      },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().destino).toBe('lista');
    const me = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s) });
    expect(me.statusCode).toBe(401);
    const [aud] = linhas<{ details: string; module: string }>(
      await amb.deps.banco.db.execute(
        sql`SELECT details, module FROM audit_log WHERE action = 'user.update' AND entity_id = ${String(novo)} ORDER BY id DESC LIMIT 1`,
      ),
    );
    expect(aud!.module).toBe('admin');
    expect(JSON.parse(aud!.details)).toEqual({
      campos: ['name'],
      senha_redefinida: true,
      grupos: { entrou: [g], saiu: [] },
    });
  });

  it('a própria conta não é desativada nem rebaixada; id inexistente é 404 (PDA5, PDA6)', async () => {
    const proprio = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/usuarios/${idAdmin}`,
      ...comSessao(admin),
      payload: {
        nome: 'Admin Ficticio',
        usuario: `${P}admin`,
        email: `${P}admin@example.com`,
        ativo: false,
        admin: true,
      },
    });
    expect(proprio.json().mensagem).toBe(M.naoDesativarPropria);
    const rebaixar = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/usuarios/${idAdmin}`,
      ...comSessao(admin),
      payload: {
        nome: 'Admin Ficticio',
        usuario: `${P}admin`,
        email: `${P}admin@example.com`,
        ativo: true,
        admin: false,
      },
    });
    expect(rebaixar.json().mensagem).toBe(M.naoRebaixarPropria);
    const botao = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/usuarios/${idAdmin}/desativar`,
      ...comSessao(admin),
    });
    expect(botao.statusCode).toBe(400);
    const nada = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/usuarios/999999`,
      ...comSessao(admin),
      payload: { nome: 'x', usuario: 'y', email: 'z@example.com' },
    });
    expect(nada.statusCode).toBe(404);
  });

  it('desativar audita e derruba a sessão da conta', async () => {
    const s = (await entrar(amb.app, `${P}novo`, 'SenhaNova12345')).sessao!;
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/usuarios/${novo}/desativar`,
      ...comSessao(admin),
    });
    expect(r.json()).toEqual({ ok: true, mensagem: M.usuarioDesativado });
    expect((await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s) })).statusCode).toBe(
      401,
    );
  });
});

describe('ficha de permissões (AD36–AD43)', () => {
  it('mostra o efetivo sem o papel de admin e as herdadas; grava só o diff da tela', async () => {
    const { db } = amb.deps.banco;
    const g = await criarGrupo(db, `${P}grupoFicha`);
    await adicionarAoGrupo(db, g, idComum);
    await conceder(db, 'group', g, 'intranet', ['documents.view', 'documents.create']);
    const f = (
      await amb.app.inject({
        method: 'GET',
        url: `${API}/admin/usuarios/${idComum}/permissoes`,
        ...comSessao(admin),
      })
    ).json();
    const intra = f.modulos.find((m: { slug: string }) => m.slug === 'intranet');
    expect(intra.herdadas).toEqual(['documents.view', 'documents.create']);
    expect(intra.marcadas).toEqual(['documents.view', 'documents.create']);
    // desmarca uma herdada e marca uma nova
    const r = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/usuarios/${idComum}/permissoes`,
      ...comSessao(admin),
      payload: {
        marcadas: { intranet: ['documents.view', 'documents.edit'] },
        mostradas: { intranet: intra.marcadas },
      },
    });
    expect(r.statusCode).toBe(200);
    const corpo = r.json();
    expect(corpo.concedidas).toEqual({ intranet: ['documents.edit'] });
    expect(corpo.revogadas).toEqual({ intranet: ['documents.create'] });
    expect(corpo.avisos[0]).toEqual({ tipo: 'success', texto: M.permissoesAtualizadas(1, 1) });
    expect(corpo.avisos[1].tipo).toBe('warning');
    const grants = linhas<{ perm_key: string; allowed: number; granted_by: number }>(
      await db.execute(sql`SELECT perm_key, allowed, granted_by FROM permission_grants
        WHERE subject_type = 'user' AND subject_id = ${idComum} AND module_slug = 'intranet' ORDER BY perm_key`),
    );
    expect(grants).toEqual([
      { perm_key: 'documents.create', allowed: 0, granted_by: idAdmin },
      { perm_key: 'documents.edit', allowed: 1, granted_by: idAdmin },
    ]);
    // gravar de novo o mesmo estado não muda nada
    const nada = (
      await amb.app.inject({
        method: 'PUT',
        url: `${API}/admin/usuarios/${idComum}/permissoes`,
        ...comSessao(admin),
        payload: { marcadas: { intranet: ['x'] }, mostradas: { intranet: ['x'] } },
      })
    ).json();
    expect(nada.avisos).toEqual([{ tipo: 'info', texto: M.nenhumaPermissaoAlterada }]);
  });
});

describe('grupos (AD44–AD47; XA12, XA13)', () => {
  it('cria, edita com o diff de duas abas e exclui', async () => {
    const { db } = amb.deps.banco;
    const c = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/grupos`,
      ...comSessao(admin),
      payload: {
        nome: `${P}Gestores`,
        descricao: 'teste',
        membros: [idComum],
        marcadas: { rh: ['employees.view'] },
      },
    });
    expect(c.statusCode).toBe(200);
    const id = c.json().id as number;
    // outra aba concede rh: departments.view ao grupo depois de abrir o formulário
    await conceder(db, 'group', id, 'rh', ['departments.view']);
    // esta aba (que mostrou só employees.view) marca employees.edit
    const e = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/grupos/${id}`,
      ...comSessao(admin),
      payload: {
        nome: `${P}Gestores`,
        membros: [idComum, idGestor],
        membrosMostrados: [idComum],
        marcadas: { rh: ['employees.view', 'employees.edit'] },
        mostradas: { rh: ['employees.view'] },
      },
    });
    expect(e.statusCode).toBe(200);
    const chaves = linhas<{ perm_key: string }>(
      await db.execute(
        sql`SELECT perm_key FROM permission_grants WHERE subject_type = 'group' AND subject_id = ${id} ORDER BY perm_key`,
      ),
    ).map((l) => l.perm_key);
    // XA12: a concessão da outra aba fica (o PHP a apagaria)
    expect(chaves).toEqual(['departments.view', 'employees.edit', 'employees.view']);
    const membros = linhas<{ user_id: number }>(
      await db.execute(sql`SELECT user_id FROM user_group_members WHERE group_id = ${id} ORDER BY user_id`),
    ).map((l) => Number(l.user_id));
    expect(membros).toEqual([idComum, idGestor].sort((a, b) => a - b));
    const dup = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/grupos`,
      ...comSessao(admin),
      payload: { nome: `${P}gestores` },
    });
    expect(dup.json().mensagem).toBe(M.grupoDuplicado);
    const longo = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/grupos`,
      ...comSessao(admin),
      payload: { nome: `${P}${'g'.repeat(100)}` },
    });
    expect(longo.statusCode).toBe(400);
    const x = await amb.app.inject({
      method: 'DELETE',
      url: `${API}/admin/grupos/${id}`,
      ...comSessao(admin),
    });
    expect(x.json()).toEqual({ ok: true, mensagem: M.grupoExcluido });
    const restos = linhas<{ n: number }>(
      await db.execute(sql`SELECT (SELECT COUNT(*) FROM permission_grants WHERE subject_type='group' AND subject_id=${id})
                         + (SELECT COUNT(*) FROM user_group_members WHERE group_id=${id}) AS n`),
    );
    expect(Number(restos[0]!.n)).toBe(0);
  });
});

describe('carga_deploy2-03: auditoria do grupo com muitos membros', () => {
  it('12 mil membros novos num gesto: o grupo grava e a linha perms.group_save existe, abaixo de 64 KiB', async () => {
    const { db } = amb.deps.banco;
    const N = 12_000;
    await db.execute(sql`
      INSERT INTO users (name, username, email)
      SELECT CONCAT('Pessoa ficticia ', seq), CONCAT(${`${P}m12k_`}, seq), CONCAT(${`${P}m12k_`}, seq, '@example.com')
        FROM seq_1_to_12000`);
    const ids = linhas<{ id: number }>(
      await db.execute(sql`SELECT id FROM users WHERE username LIKE ${`${P}m12k\\_%`} ORDER BY id`),
    ).map((l) => Number(l.id));
    expect(ids).toHaveLength(N);
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/grupos`,
      ...comSessao(admin),
      payload: { nome: `${P}Muitos`, membros: ids, membrosMostrados: [] },
    });
    expect(r.statusCode).toBe(200);
    const id = r.json().id as number;
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await db.execute(sql`SELECT COUNT(*) AS n FROM user_group_members WHERE group_id = ${id}`),
    );
    expect(Number(n)).toBe(N);
    const aud = linhas<{ details: string }>(
      await db.execute(
        sql`SELECT details FROM audit_log WHERE action = 'perms.group_save' AND entity = 'user_groups' AND entity_id = ${String(id)}`,
      ),
    );
    expect(aud).toHaveLength(1);
    expect(Buffer.byteLength(aud[0]!.details)).toBeLessThan(65_535);
    const d = JSON.parse(aud[0]!.details) as {
      name: string;
      membros: { entrou: number[]; saiu: number[]; totalEntrou: number; totalSaiu: number };
    };
    expect(d.name).toBe(`${P}Muitos`);
    expect(d.membros.entrou).toEqual(ids.slice(0, 1000));
    expect(d.membros).toMatchObject({ saiu: [], totalEntrou: N, totalSaiu: 0 });
    await db.execute(sql`DELETE FROM audit_log WHERE entity = 'user_groups' AND entity_id = ${String(id)}`);
    await db.execute(sql`DELETE FROM user_groups WHERE id = ${id}`);
    await db.execute(sql`DELETE FROM users WHERE username LIKE ${`${P}m12k\\_%`}`);
  }, 180_000);

  it('poucos membros: o detalhe continua com as listas inteiras e sem totais', () => {
    expect(membrosParaAuditoria([3, 4], [9])).toEqual({ entrou: [3, 4], saiu: [9] });
  });
});

describe('módulos (AD48–AD50; XA14)', () => {
  it('o GET não grava; o PUT normaliza, cria a linha que falta e audita os slugs', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM modules WHERE slug IN ('enfermagem','meu')`);
    const antes = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/modulos`, ...comSessao(admin) })
    ).json();
    const enf = antes.modulos.find((m: { slug: string }) => m.slug === 'enfermagem');
    expect(enf).toMatchObject({ semLinha: true, ordem: 999, ativo: true });
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await db.execute(sql`SELECT COUNT(*) AS n FROM modules WHERE slug = 'enfermagem'`),
    );
    expect(Number(n)).toBe(0);
    const r = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/modulos`,
      ...comSessao(admin),
      payload: {
        modulos: [
          {
            slug: 'intranet',
            rotulo: `  ${'R'.repeat(120)} `,
            icone: 'bi-bad icon',
            ordem: '12abc',
            ativo: true,
            noTopo: false,
          },
          { slug: 'enfermagem', rotulo: '', icone: 'bi-heart', ordem: 99999, ativo: false, noTopo: true },
        ],
      },
    });
    expect(r.json()).toEqual({ ok: true, mensagem: M.modulosAtualizados });
    const [intra] = linhas<{
      label: string;
      custom_icon: string | null;
      sort_order: number;
      show_in_topbar: number;
    }>(
      await db.execute(
        sql`SELECT label, custom_icon, sort_order, show_in_topbar FROM modules WHERE slug = 'intranet'`,
      ),
    );
    expect(intra).toEqual({ label: 'R'.repeat(100), custom_icon: null, sort_order: 12, show_in_topbar: 0 });
    const [e2] = linhas<{ name: string; custom_icon: string; sort_order: number; active: number }>(
      await db.execute(
        sql`SELECT name, custom_icon, sort_order, active FROM modules WHERE slug = 'enfermagem'`,
      ),
    );
    expect(e2).toMatchObject({ custom_icon: 'bi-heart', sort_order: 9999, active: 0 });
  });
});

describe('configurações e limpeza (AD57–AD61; XA15, XA16)', () => {
  it('grava o Geral com os limites do PHP e nunca as chaves de HTTPS', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES ('security.force_https','1')
      ON DUPLICATE KEY UPDATE setting_value = '1'`);
    const r = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/configuracoes/geral`,
      ...comSessao(admin),
      payload: {
        nomeOrganizacao: '  Hospital Ficticio  ',
        unidadePadrao: '0',
        sinoAtivo: '1',
        sinoOculto: '9999',
      },
    });
    expect(r.json().mensagem).toBe(M.configuracoesSalvas);
    const s = new Map(
      linhas<{ setting_key: string; setting_value: string }>(
        await db.execute(sql`SELECT setting_key, setting_value FROM settings WHERE setting_key IN
          ('org_name','default_hospital_id','notifications.poll_active','notifications.poll_idle','security.force_https')`),
      ).map((l) => [l.setting_key, l.setting_value]),
    );
    expect(Object.fromEntries(s)).toEqual({
      org_name: 'Hospital Ficticio',
      default_hospital_id: '1',
      'notifications.poll_active': '2',
      'notifications.poll_idle': '600',
      'security.force_https': '1',
    });
    const tela = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/configuracoes`, ...comSessao(admin) })
    ).json();
    expect(tela.geral).toMatchObject({ nomeOrganizacao: 'Hospital Ficticio', sinoAtivo: 2, sinoOculto: 600 });
    expect(tela.moodle.tokenConfigurado).toBe(false);
    expect(JSON.stringify(tela)).not.toContain('admin_token');
  });

  it('simular é livre; limpar sem o backup do dia é 409 (XA16)', async () => {
    const s = await amb.app.inject({
      method: 'GET',
      url: `${API}/admin/limpeza/simulacao`,
      ...comSessao(admin),
    });
    expect(s.statusCode).toBe(200);
    expect(s.json().simulado).toBe(true);
    const e = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/limpeza/executar`,
      ...comSessao(admin),
    });
    expect(e.statusCode).toBe(409);
    expect(e.json()).toEqual({ erro: 'sem_backup', mensagem: M.limpezaSemBackup });
  });
});

describe('visão geral, checkup e backup (AD52, AD103, AD106)', () => {
  it('os quatro números e a fila', async () => {
    const v = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/visao-geral`, ...comSessao(admin) })
    ).json();
    expect(v.usuarios).toBeGreaterThanOrEqual(4);
    expect(v).toHaveProperty('fila.pendentes');
  });

  it('o checkup só lê, tem os seis grupos e nenhuma mensagem crua', async () => {
    const c = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/checkup`, ...comSessao(admin) })
    ).json();
    expect(c.grupos.map((g: { chave: string }) => g.chave)).toEqual([
      'banco',
      'node',
      'arquivos',
      'seguranca',
      'rotinas',
      'backup',
    ]);
    const migr = c.grupos[0].itens.find((i: { titulo: string }) => i.titulo === 'Atualizações de banco');
    expect(migr.nivel).toBe('erro');
    expect(migr.acao).toContain('unificar-migrar');
    for (const g of c.grupos)
      for (const i of g.itens) if (i.nivel === 'erro' || i.nivel === 'aviso') expect(i.acao).toBeTruthy();
  });

  it('o status do backup lê o estado.json', async () => {
    const b = (
      await amb.app.inject({ method: 'GET', url: `${API}/admin/backup`, ...comSessao(admin) })
    ).json();
    expect(b.registrado).toBe(true);
    expect(b.estado.backup.snapshot).toBe('abcdef0123');
    expect(b.estado.conferencia.ok).toBe(true);
  });
});

describe('LGPD', () => {
  it('nada de nome, e-mail ou senha no log; auditoria só com nomes de campo', async () => {
    const tudo = logs.join('\n');
    for (const proibido of [
      NOME_SENSIVEL,
      EMAIL_SENSIVEL,
      'SenhaInicial9',
      'SenhaNova12345',
      'Hospital Ficticio',
    ]) {
      expect(tudo).not.toContain(proibido);
    }
    const aud = linhas<{ details: string | null }>(
      await amb.deps.banco.db.execute(sql`SELECT details FROM audit_log WHERE user_id = ${idAdmin}`),
    );
    for (const a of aud) {
      expect(a.details ?? '').not.toContain(NOME_SENSIVEL);
      expect(a.details ?? '').not.toContain(EMAIL_SENSIVEL);
    }
  });
});
