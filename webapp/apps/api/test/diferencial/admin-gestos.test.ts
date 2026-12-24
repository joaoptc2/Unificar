/**
 * Gestos da Conta e da Administração executados NOS DOIS LADOS
 * (docs/porte-administracao.md §7.1): no PHP de verdade (php -S na raiz do
 * repositório, login do administrador, formulários com o token CSRF) e no
 * app novo (inject), sobre registros gêmeos no MESMO banco. Depois de cada
 * gesto se compara, linha a linha, o que ficou gravado (users,
 * user_group_members, permission_grants, user_groups, modules, settings,
 * password_resets), a auditoria (ação, entidade, módulo, detalhes, IP) e o
 * texto do aviso. Onde o porte diverge de propósito (XA11 detalhes do
 * user.update; XA13 detalhes do grupo; XA1 a fila da recuperação), o teste
 * compara o resto e diz a divergência.
 *
 * E nos dois sentidos onde o PHP também lê: o token de redefinição criado
 * pelo app é consumido pelo PHP (e o do formato do PHP pelo app); o 2FA
 * ativado pelo app vale no login do PHP; a senha trocada por um vale no
 * login do outro.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Administracao } from '@unificar/shared';
import { conferirSenha } from '../../src/nucleo/senhas';
import { codigoTotp, passoAtual } from '../../src/nucleo/totp';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { BANCO_TESTE, definirSettings, normalizarMensagemSmtp } from '../apoio/nucleo';
import { CONFIG_PHP, ClientePhp, ServidorPhp } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';
import { abrirCorpoDaRedefinicao } from '../../src/nucleo/linkDeRedefinicao';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const P = 'adm3g_';
const SENHA = 'Senha@Ficticia1';
let amb: AmbienteTeste;
let php: ServidorPhp;
let cli: ClientePhp;
let admin: Sessao;
let idAdmin = 0;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}
const db = () => amb.deps.banco.db;
const inj = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  amb.app.inject({ method, url: `${API}${url}`, ...comSessao(admin), ...(payload ? { payload } : {}) });

async function marco(): Promise<number> {
  const [l] = linhas<{ m: number | null }>(await db().execute(sql`SELECT MAX(id) AS m FROM audit_log`));
  return Number(l?.m ?? 0);
}
async function auditoria(desde: number, entidade: string, id: number | string | null) {
  return linhas<{
    user_id: number | null;
    module: string | null;
    action: string;
    details: string | null;
    ip_address: string;
  }>(
    await db().execute(sql`
      SELECT user_id, module, action, details, ip_address FROM audit_log
       WHERE id > ${desde} AND entity = ${entidade} AND (entity_id <=> ${id === null ? null : String(id)}) ORDER BY id`),
  );
}
async function conta(id: number) {
  const [u] = linhas<Record<string, unknown>>(
    await db().execute(sql`
      SELECT name, is_admin, active, force_password_change, phone, two_factor_enabled, two_factor_secret,
             password_hash, password_changed_at IS NOT NULL AS carimbada FROM users WHERE id = ${id}`),
  );
  return u!;
}
async function idDe(usuario: string): Promise<number> {
  const [u] = linhas<{ id: number }>(
    await db().execute(sql`SELECT id FROM users WHERE username = ${usuario}`),
  );
  return Number(u!.id);
}
async function grupos(id: number): Promise<string[]> {
  return linhas<{ name: string }>(
    await db().execute(
      sql`SELECT g.name FROM user_group_members m JOIN user_groups g ON g.id = m.group_id WHERE m.user_id = ${id} ORDER BY g.name`,
    ),
  ).map((l) => l.name);
}
async function concessoes(tipo: 'user' | 'group', id: number) {
  return linhas<{ module_slug: string; perm_key: string; allowed: number; granted_by: number | null }>(
    await db().execute(sql`
      SELECT module_slug, perm_key, allowed, granted_by FROM permission_grants
       WHERE subject_type = ${tipo} AND subject_id = ${id} ORDER BY module_slug, perm_key`),
  );
}
async function settings(prefixos: string[]): Promise<Record<string, string | null>> {
  const r: Record<string, string | null> = {};
  for (const p of prefixos) {
    for (const l of linhas<{ setting_key: string; setting_value: string | null }>(
      await db().execute(
        sql`SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE ${p} ORDER BY setting_key`,
      ),
    )) {
      r[l.setting_key] = l.setting_value;
    }
  }
  return r;
}
/** Fotografa e devolve uma função que restaura as linhas de settings com estes prefixos. */
async function guardarSettings(prefixos: string[]): Promise<() => Promise<void>> {
  const antes = await settings(prefixos);
  return async () => {
    for (const p of prefixos) await db().execute(sql`DELETE FROM settings WHERE setting_key LIKE ${p}`);
    for (const [k, v] of Object.entries(antes)) {
      await db().execute(sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})`);
    }
  };
}

/**
 * A camada do arquivo dos dois lados igual (o config-teste.php do PHP ×
 * o webapp.env do app): o MailConfig::save mantém o valor EFETIVO quando o
 * remetente enviado é inválido, e o efetivo inclui o arquivo.
 */
function arquivoDeEmail(): Record<string, string> {
  // O bloco mail do config.php dos testes, lido pelo próprio PHP.
  const m = JSON.parse(
    execFileSync(
      process.env.PHP_BIN ?? 'php',
      ['-r', 'echo json_encode((require $argv[1])["mail"]);', '--', CONFIG_PHP],
      {
        encoding: 'utf8',
        env: { ...process.env, UNIFICAR_DB_NAME: BANCO_TESTE },
      },
    ),
  ) as Record<string, string | number | boolean>;
  return {
    MAIL_HOST: String(m.host ?? ''),
    MAIL_PORT: String(m.port ?? ''),
    MAIL_ENCRYPTION: String(m.encryption ?? ''),
    MAIL_FROM: String(m.from ?? ''),
    MAIL_FROM_NAME: String(m.from_name ?? ''),
    MAIL_TIMEOUT: String(m.timeout ?? ''),
  };
}

/** O aviso na página do PHP: o layout do portal ou o da tela de entrada (bare). */
function avisouNoPhp(r: { avisos: { texto: string }[]; corpo: string }, texto: string): boolean {
  const html = texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
  return r.avisos.some((a) => a.texto === texto) || r.corpo.includes(`py-2">${html}</div>`);
}

beforeAll(async () => {
  amb = await montarAmbiente({ extra: arquivoDeEmail() });
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(BANCO_TESTE, {}, { sessoesProprias: true });
  idAdmin = await criarUsuario(db(), {
    username: `${P}admin`,
    senha: SENHA,
    admin: true,
    email: `${P}admin@example.com`,
  });
  await limparTentativas(amb.deps);
  admin = (await entrar(amb.app, `${P}admin`, SENHA)).sessao!;
  cli = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cli.entrar(`${P}admin`, SENHA);
}, 60_000);

afterAll(async () => {
  await db().execute(
    sql`DELETE FROM password_resets WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await db().execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM audit_log WHERE entity IN ('users','user_groups') AND entity_id IN (SELECT CAST(id AS CHAR) FROM users WHERE username LIKE ${`${P}%`} UNION SELECT CAST(id AS CHAR) FROM user_groups WHERE name LIKE ${`${P}%`})`,
  );
  await limparFixtures(db(), P);
  await limparTentativas(amb.deps);
  await php?.parar();
  await amb.encerrar();
});

describe('usuários (AD26–AD36)', () => {
  it('criação: a mesma conta, os mesmos grupos, a mesma auditoria e o mesmo aviso', async () => {
    const g1 = await criarGrupo(db(), `${P}g1`);
    const m = await marco();
    const rp = await cli.postar('index.php?m=admin&a=user_save', {
      id: '0',
      name: '  Nome Ficticio  ',
      username: ` ${P}php `,
      email: `${P}php@example.com`,
      password: 'SenhaInicial9',
      active: '1',
      force_password_change: '1',
      groups: [String(g1), '999999'],
    });
    const rn = await inj('POST', '/admin/usuarios', {
      nome: '  Nome Ficticio  ',
      usuario: ` ${P}ts `,
      email: `${P}ts@example.com`,
      senha: 'SenhaInicial9',
      ativo: true,
      trocaObrigatoria: true,
      grupos: [g1, 999999],
    });
    expect(rn.statusCode).toBe(200);
    expect(rp.avisos.map((a) => a.texto)).toContain(rn.json().mensagem);
    const [ip, it] = [await idDe(`${P}php`), await idDe(`${P}ts`)];
    expect(rn.json().id).toBe(it);
    const [cp, ct] = [await conta(ip), await conta(it)];
    expect(await conferirSenha('SenhaInicial9', cp.password_hash as string)).toBe(true);
    expect(await conferirSenha('SenhaInicial9', ct.password_hash as string)).toBe(true);
    const sem = ({ password_hash: _h, ...r }: Record<string, unknown>) => r;
    expect(sem(ct)).toEqual(sem(cp));
    expect(await grupos(it)).toEqual(await grupos(ip));
    const [ap, at] = [await auditoria(m, 'users', ip), await auditoria(m, 'users', it)];
    expect(at).toEqual(ap);
    expect(at).toEqual([
      { user_id: idAdmin, module: 'admin', action: 'user.create', details: null, ip_address: '127.0.0.1' },
    ]);
  });

  it('recusas: os mesmos textos (vazio, dois-pontos, duplicado cruzado, sem senha inicial)', async () => {
    const casos: [Record<string, string>, Record<string, unknown>][] = [
      [{ name: '', username: `${P}x`, email: `${P}x@example.com`, password: 'SenhaInicial9' }, { nome: '', usuario: `${P}x`, email: `${P}x@example.com`, senha: 'SenhaInicial9' }],
      [{ name: 'N', username: `${P}a:b`, email: `${P}x@example.com`, password: 'SenhaInicial9' }, { nome: 'N', usuario: `${P}a:b`, email: `${P}x@example.com`, senha: 'SenhaInicial9' }],
      [{ name: 'N', username: `${P}x`, email: `${P}x:y@example.com`, password: 'SenhaInicial9' }, { nome: 'N', usuario: `${P}x`, email: `${P}x:y@example.com`, senha: 'SenhaInicial9' }],
      [{ name: 'N', username: `${P}php@example.com`, email: `${P}x@example.com`, password: 'SenhaInicial9' }, { nome: 'N', usuario: `${P}php@example.com`, email: `${P}x@example.com`, senha: 'SenhaInicial9' }],
      [{ name: 'N', username: `${P}x`, email: `${P}x@example.com`, password: '' }, { nome: 'N', usuario: `${P}x`, email: `${P}x@example.com`, senha: '' }],
    ]; // prettier-ignore
    for (const [campos, corpo] of casos) {
      const rp = await cli.postar('index.php?m=admin&a=user_save', { id: '0', active: '1', ...campos });
      const rn = await inj('POST', '/admin/usuarios', corpo);
      expect([400, 409], JSON.stringify(corpo)).toContain(rn.statusCode);
      expect(
        rp.avisos.map((a) => a.texto),
        JSON.stringify(corpo),
      ).toContain(rn.json().mensagem);
    }
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await db().execute(sql`SELECT COUNT(*) AS n FROM users WHERE username IN (${`${P}x`}, ${`${P}a:b`})`),
    );
    expect(Number(n)).toBe(0);
  });

  it('edição com senha nova e grupos regravados; a senha vale no login do outro lado', async () => {
    const [ip, it] = [await idDe(`${P}php`), await idDe(`${P}ts`)];
    const g2 = await criarGrupo(db(), `${P}g2`);
    const m = await marco();
    await cli.postar('index.php?m=admin&a=user_save', {
      id: String(ip),
      name: 'Outro Nome Ficticio',
      username: `${P}php`,
      email: `${P}php@example.com`,
      password: 'SenhaNova12345',
      active: '1',
      groups: [String(g2)],
    });
    const rn = await inj('PUT', `/admin/usuarios/${it}`, {
      nome: 'Outro Nome Ficticio',
      usuario: `${P}ts`,
      email: `${P}ts@example.com`,
      senha: 'SenhaNova12345',
      ativo: true,
      grupos: [g2],
    });
    expect(rn.statusCode).toBe(200);
    const sem = ({ password_hash: _h, ...r }: Record<string, unknown>) => r;
    expect(sem(await conta(it))).toEqual(sem(await conta(ip)));
    expect(await grupos(it)).toEqual(await grupos(ip));
    // XA11: o app guarda nos detalhes os campos que mudaram; o PHP, nada.
    const semDetalhes = (l: { details: string | null }[]) => l.map(({ details: _d, ...r }) => r);
    expect(semDetalhes(await auditoria(m, 'users', it))).toEqual(
      semDetalhes(await auditoria(m, 'users', ip)),
    );
    // a senha gravada pelo PHP entra no app, e a do app entra no PHP
    await limparTentativas(amb.deps);
    expect((await entrar(amb.app, `${P}php`, 'SenhaNova12345')).sessao).not.toBeNull();
    const outro = new ClientePhp(php.url);
    await limparTentativas(amb.deps);
    await outro.entrar(`${P}ts`, 'SenhaNova12345');
    await limparTentativas(amb.deps);
  });
});

describe('ficha de permissões (AD37–AD43)', () => {
  it('o diff sobre o efetivo: as mesmas linhas, os mesmos detalhes e os mesmos avisos', async () => {
    const [ip, it] = [await idDe(`${P}php`), await idDe(`${P}ts`)];
    const g = await criarGrupo(db(), `${P}leitores`);
    for (const id of [ip, it]) {
      await db().execute(sql`INSERT INTO user_group_members (group_id, user_id) VALUES (${g}, ${id})`);
      await conceder(db(), 'user', id, 'rh', ['employees.view']);
    }
    await conceder(db(), 'group', g, 'intranet', ['documents.view', 'documents.create']);
    const mostradas = ['documents.view', 'documents.create'];
    const marcadas = ['documents.view', 'documents.edit'];
    const m = await marco();
    const rp = await cli.postar('index.php?m=admin&a=user_perms_save', {
      id: String(ip),
      ...Object.fromEntries(marcadas.map((k, i) => [`perms[intranet][${i}]`, k])),
      'perms_mostradas[intranet]': mostradas.join(','),
      'perms[rh][0]': 'employees.view',
      'perms_mostradas[rh]': 'employees.view',
    });
    const rn = await inj('PUT', `/admin/usuarios/${it}/permissoes`, {
      marcadas: { intranet: marcadas, rh: ['employees.view'] },
      mostradas: { intranet: mostradas, rh: ['employees.view'] },
    });
    expect(rn.statusCode).toBe(200);
    expect(await concessoes('user', it)).toEqual(await concessoes('user', ip));
    expect(await auditoria(m, 'users', it)).toEqual(await auditoria(m, 'users', ip));
    expect(rn.json().avisos).toEqual(rp.avisos.map((a) => ({ tipo: a.tipo, texto: a.texto })));
    // nada mudou: "Nenhuma permissão foi alterada." nos dois
    const m2 = await marco();
    const rp2 = await cli.postar('index.php?m=admin&a=user_perms_save', {
      id: String(ip),
      'perms[rh][0]': 'employees.view',
      'perms_mostradas[rh]': 'employees.view',
    });
    const rn2 = await inj('PUT', `/admin/usuarios/${it}/permissoes`, {
      marcadas: { rh: ['employees.view'] },
      mostradas: { rh: ['employees.view'] },
    });
    expect(rn2.json().avisos).toEqual(rp2.avisos.map((a) => ({ tipo: a.tipo, texto: a.texto })));
    expect(rn2.json().avisos).toEqual([{ tipo: 'info', texto: M.nenhumaPermissaoAlterada }]);
    expect(await auditoria(m2, 'users', it)).toEqual(await auditoria(m2, 'users', ip));
  });
});

describe('grupos (AD44–AD47)', () => {
  it('criação no caminho normal: mesmas linhas, membros e concessões; o nome nos detalhes', async () => {
    const [ip, it] = [await idDe(`${P}php`), await idDe(`${P}ts`)];
    const m = await marco();
    const rp = await cli.postar('index.php?m=admin&a=group_save', {
      id: '0',
      name: ` ${P}grp_php `,
      description: '  Descrição fictícia ',
      members: [String(ip), String(it), '999999'],
      'perms[rh][0]': 'employees.view',
      'perms[rh][1]': 'employees.edit',
    });
    const rn = await inj('POST', '/admin/grupos', {
      nome: ` ${P}grp_ts `,
      descricao: '  Descrição fictícia ',
      membros: [ip, it, 999999],
      marcadas: { rh: ['employees.view', 'employees.edit'] },
    });
    expect(rn.statusCode).toBe(200);
    expect(rp.avisos.map((a) => a.texto)).toContain(rn.json().mensagem);
    const grupo = async (nome: string) => {
      const [g] = linhas<{ id: number; description: string }>(
        await db().execute(sql`SELECT id, description FROM user_groups WHERE name = ${nome}`),
      );
      const membros = linhas<{ user_id: number }>(
        await db().execute(
          sql`SELECT user_id FROM user_group_members WHERE group_id = ${g!.id} ORDER BY user_id`,
        ),
      ).map((l) => Number(l.user_id));
      return {
        id: Number(g!.id),
        description: g!.description,
        membros,
        grants: await concessoes('group', Number(g!.id)),
      };
    };
    const [gp, gt] = [await grupo(`${P}grp_php`), await grupo(`${P}grp_ts`)];
    expect({ ...gt, id: 0 }).toEqual({ ...gp, id: 0 });
    const [ap, at] = [await auditoria(m, 'user_groups', gp.id), await auditoria(m, 'user_groups', gt.id)];
    // XA13: o app acrescenta concedidas/membros aos detalhes; o nome e o resto são os do PHP.
    expect(at.map(({ details: _d, ...r }) => r)).toEqual(ap.map(({ details: _d, ...r }) => r));
    expect(JSON.parse(ap[0]!.details!)).toEqual({ name: `${P}grp_php` });
    expect(JSON.parse(at[0]!.details!).name).toBe(`${P}grp_ts`);
    // nome duplicado: o mesmo texto
    const dp = await cli.postar('index.php?m=admin&a=group_save', { id: '0', name: `${P}grp_php` });
    const dn = await inj('POST', '/admin/grupos', { nome: `${P}grp_php` });
    expect(dp.avisos.map((a) => a.texto)).toContain(dn.json().mensagem);
    expect(dn.json().mensagem).toBe(M.grupoDuplicado);
  });

  it('XA36 (decisão do dono de 23/12/2026): membro inativo — o PHP o esconde e regrava o grupo sem ele; o app o mostra marcado, "(inativo)", e o mantém', async () => {
    const ativo = await criarUsuario(db(), { username: `${P}gin_ativo`, nome: 'Conta Ativa Ficticia' });
    const inativo = await criarUsuario(db(), {
      username: `${P}gin_inativo`,
      nome: 'Conta Desligada Ficticia',
      ativo: false,
    });
    const [gp, gt] = [await criarGrupo(db(), `${P}gin_php`), await criarGrupo(db(), `${P}gin_ts`)];
    for (const g of [gp, gt]) {
      await adicionarAoGrupo(db(), g, ativo);
      await adicionarAoGrupo(db(), g, inativo);
    }
    const membros = async (g: number) =>
      linhas<{ user_id: number }>(
        await db().execute(
          sql`SELECT user_id FROM user_group_members WHERE group_id = ${g} ORDER BY user_id`,
        ),
      ).map((l) => Number(l.user_id));

    // O formulário do PHP lista só as contas ativas (C/admin.php:956): o inativo não aparece.
    const fp = await cli.get(`index.php?m=admin&a=group_form&id=${gp}`);
    expect(fp.status).toBe(200);
    expect(fp.corpo).toContain(`name="members[]" value="${ativo}"`);
    expect(fp.corpo).not.toContain(`name="members[]" value="${inativo}"`);
    // O formulário do app traz o membro atual inativo, marcado e identificado.
    const fa = (await inj('GET', `/admin/grupos/${gt}`)).json<{
      membros: { id: number; marcado: boolean; inativo?: true }[];
    }>();
    expect(fa.membros.find((x) => x.id === inativo)).toMatchObject({ marcado: true, inativo: true });
    expect(fa.membros.find((x) => x.id === ativo)).toMatchObject({ marcado: true });

    // Gravar o que cada tela mostra, sem desmarcar ninguém.
    await cli.postar('index.php?m=admin&a=group_save', {
      id: String(gp),
      name: `${P}gin_php`,
      description: '',
      members: [String(ativo)],
    });
    const mostrados = fa.membros.filter((x) => x.marcado).map((x) => x.id);
    const rt = await inj('PUT', `/admin/grupos/${gt}`, {
      nome: `${P}gin_ts`,
      descricao: '',
      membros: mostrados,
      membrosMostrados: mostrados,
    });
    expect(rt.statusCode).toBe(200);
    // A única diferença (XA36): o PHP tirou o inativo do grupo; o app o manteve.
    expect(await membros(gp)).toEqual([ativo]);
    expect(await membros(gt)).toEqual([ativo, inativo].sort((a, b) => a - b));
  });
});

describe('módulos e configurações (AD48–AD64)', () => {
  it('módulos: o mesmo UPDATE (rótulo cortado, ícone inválido vira nulo, ordem 0..9999)', async () => {
    const colunas = async () =>
      linhas<Record<string, unknown>>(
        await db().execute(
          sql`SELECT slug, active, sort_order, show_in_topbar, label, custom_icon FROM modules WHERE slug IN ('intranet','rh') ORDER BY slug`,
        ),
      );
    const antes = await colunas();
    const restaurar = async () => {
      for (const l of antes) {
        await db().execute(sql`
          UPDATE modules SET active = ${l.active}, sort_order = ${l.sort_order}, show_in_topbar = ${l.show_in_topbar},
                 label = ${l.label}, custom_icon = ${l.custom_icon} WHERE slug = ${l.slug}`);
      }
    };
    try {
      const rp = await cli.postar('index.php?m=admin&a=modules', {
        'mod[intranet][label]': `  ${'R'.repeat(120)} `,
        'mod[intranet][icon]': 'bi-bad icon',
        'mod[intranet][sort]': '12abc',
        'mod[intranet][active]': '1',
        'mod[rh][label]': '',
        'mod[rh][icon]': ' bi-heart-pulse ',
        'mod[rh][sort]': '99999',
        'mod[rh][topbar]': '1',
      });
      const php1 = await colunas();
      await restaurar();
      const rn = await inj('PUT', '/admin/modulos', {
        modulos: [
          {
            slug: 'intranet',
            rotulo: `  ${'R'.repeat(120)} `,
            icone: 'bi-bad icon',
            ordem: '12abc',
            ativo: true,
            noTopo: false,
          },
          { slug: 'rh', rotulo: '', icone: ' bi-heart-pulse ', ordem: '99999', ativo: false, noTopo: true },
        ],
      });
      expect(rn.statusCode).toBe(200);
      expect(await colunas()).toEqual(php1);
      expect(rp.avisos.map((a) => a.texto)).toContain(rn.json().mensagem);
    } finally {
      await restaurar();
    }
  });

  it('configurações gerais: as mesmas chaves para o mesmo formulário (sem HTTPS/HSTS, XA15)', async () => {
    const prefixos = ['org_name', 'default_hospital_id', 'notifications.poll_%'];
    // O PHP também grava security.* (HTTPS/HSTS, fora do app): restaura, não compara.
    const restaurar = await guardarSettings([...prefixos, 'security.%']);
    const casos: [Record<string, string>, Record<string, string>][] = [
      [{ org_name: '  Hospital Ficticio  ', default_hospital_id: '0', notif_poll_active: '1', notif_poll_idle: '9999' }, { nomeOrganizacao: '  Hospital Ficticio  ', unidadePadrao: '0', sinoAtivo: '1', sinoOculto: '9999' }],
      [{ org_name: '', default_hospital_id: '7x', notif_poll_active: 'abc', notif_poll_idle: '15.9' }, { nomeOrganizacao: '', unidadePadrao: '7x', sinoAtivo: 'abc', sinoOculto: '15.9' }],
    ]; // prettier-ignore
    try {
      for (const [campos, corpo] of casos) {
        await cli.postar('index.php?m=admin&a=settings', campos);
        const doPhp = await settings(prefixos);
        await restaurar();
        const rn = await inj('PUT', '/admin/configuracoes/geral', corpo);
        expect(rn.statusCode).toBe(200);
        expect(await settings(prefixos), JSON.stringify(corpo)).toEqual(doPhp);
        await restaurar();
      }
    } finally {
      await restaurar();
    }
  });

  it('prazos da limpeza: as mesmas chaves (Cleanup::save) e a mesma auditoria', async () => {
    const prefixos = ['cleanup.%'];
    const restaurar = await guardarSettings(prefixos);
    try {
      const m = await marco();
      await cli.postar('index.php?m=admin&a=cleanup_save', {
        enabled: '1',
        audit: '5',
        notifications: '0',
        mail_queue: '99999',
        login_attempts: 'abc',
      });
      const doPhp = await settings(prefixos);
      const ap = await auditoria(m, 'settings', null);
      await restaurar();
      const m2 = await marco();
      const rn = await inj('PUT', '/admin/configuracoes/limpeza', {
        ligada: true,
        prazos: { audit: '5', notifications: '0', mail_queue: '99999', login_attempts: 'abc' },
      });
      expect(rn.statusCode).toBe(200);
      expect(await settings(prefixos)).toEqual(doPhp);
      expect(await auditoria(m2, 'settings', null)).toEqual(ap);
    } finally {
      await restaurar();
    }
  });

  it('e-mail (MailConfig::save): as mesmas chaves para o mesmo formulário; a senha cifrada abre igual', async () => {
    const prefixos = ['mail.%'];
    const restaurar = await guardarSettings(prefixos);
    const valores = {
      enabled: '1',
      host: ' smtp.example.com\r\n',
      port: '0',
      encryption: 'xpto',
      timeout: '99',
      from: 'nao-e-email',
      from_name: 'x'.repeat(300),
      reply_to: `${P}resposta@example.com`,
      fallback_mail: 'talvez',
    };
    try {
      const rp = await cli.postar('index.php?m=admin&a=mail_save', { ...valores, pass: 'segredo-ficticio' });
      const doPhp = await settings(prefixos);
      await restaurar();
      const rn = await inj('PUT', '/admin/email/configuracao', { valores, senha: 'segredo-ficticio' });
      expect(rn.statusCode).toBe(200);
      const doTs = await settings(prefixos);
      const { 'mail.pass': senhaPhp, ...restoPhp } = doPhp;
      const { 'mail.pass': senhaTs, ...restoTs } = doTs;
      expect(restoTs).toEqual(restoPhp);
      expect(senhaTs).toMatch(/^v1:/);
      expect(senhaPhp).toMatch(/^v1:/);
      expect(rp.avisos.map((a) => a.texto)).toContain(rn.json().mensagem);
    } finally {
      await restaurar();
    }
  });
});

describe('conta: perfil, recuperação e 2FA (AD1–AD25), nos dois sentidos', () => {
  it('perfil: o mesmo UPDATE e o mesmo aviso; nome vazio recusado igual', async () => {
    const [ip, it] = [await idDe(`${P}php`), await idDe(`${P}ts`)];
    const cp = new ClientePhp(php.url);
    await limparTentativas(amb.deps);
    await cp.entrar(`${P}php`, 'SenhaNova12345');
    await limparTentativas(amb.deps);
    const st = (await entrar(amb.app, `${P}ts`, 'SenhaNova12345')).sessao!;
    const rp = await cp.postar('index.php?m=auth&a=profile_save', {
      name: '  Perfil Ficticio ',
      phone: ' (00) 0000-0000 ',
    });
    const rn = await amb.app.inject({
      method: 'PUT',
      url: `${API}/conta/perfil`,
      ...comSessao(st),
      payload: { nome: '  Perfil Ficticio ', telefone: ' (00) 0000-0000 ' },
    });
    expect(rn.statusCode).toBe(200);
    expect(rp.avisos.map((a) => a.texto)).toContain(rn.json().mensagem);
    const [a, b] = [await conta(ip), await conta(it)];
    expect([b.name, b.phone]).toEqual([a.name, a.phone]);
    const vp = await cp.postar('index.php?m=auth&a=profile_save', { name: '  ', phone: '' });
    const vn = await amb.app.inject({
      method: 'PUT',
      url: `${API}/conta/perfil`,
      ...comSessao(st),
      payload: { nome: '  ', telefone: '' },
    });
    expect(vp.avisos.map((x) => x.texto)).toContain(vn.json().mensagem);
  });

  it('recuperação: a mesma linha em password_resets; o token do app redefine no PHP e o do PHP no app', async () => {
    const [ip, it] = [await idDe(`${P}php`), await idDe(`${P}ts`)];
    await db().execute(sql`DELETE FROM password_resets WHERE user_id IN (${ip}, ${it})`);
    // O Node é quem manda a fila: o corpo vai guardado, sem o token em claro (seg1-02).
    await definirSettings(db(), { 'cron.executor': 'node' });
    const anon = new ClientePhp(php.url);
    const rp = await anon.postar('index.php?m=auth&a=forgot_send', { email: `${P}php@example.com` });
    const rn = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/recuperar-senha`,
      payload: { email: `${P}ts@example.com` },
    });
    expect(rn.statusCode).toBe(200);
    expect(avisouNoPhp(rp, rn.json().mensagem)).toBe(true);
    // o trabalho do app roda depois da resposta
    let tentativas = 0;
    const pedido = async (id: number) =>
      linhas<{ token_hash: string; minutos: number; used_at: string | null }>(
        await db().execute(sql`
          SELECT token_hash, TIMESTAMPDIFF(MINUTE, created_at, expires_at) AS minutos, used_at
            FROM password_resets WHERE user_id = ${id}`),
      );
    while ((await pedido(it)).length === 0 && tentativas++ < 50) await new Promise((r) => setTimeout(r, 100));
    const [lp, lt] = [await pedido(ip), await pedido(it)];
    expect(lt.map((l) => ({ ...l, token_hash: l.token_hash.length }))).toEqual(
      lp.map((l) => ({ ...l, token_hash: l.token_hash.length })),
    );
    expect(lt[0]).toMatchObject({ minutos: 30, used_at: null });
    // XA1: o app manda pela fila (o PHP mandava direto pelo Mailer); na fila,
    // só o token cifrado (seg1-02): o link é montado no envio.
    const [fila] = linhas<{ body_html: string }>(
      await db().execute(
        sql`SELECT body_html FROM mail_queue WHERE ref_type = 'password_reset' AND to_email = ${`${P}ts@example.com`} ORDER BY id DESC LIMIT 1`,
      ),
    );
    expect(fila!.body_html).not.toMatch(/token=[0-9a-f]{64}/);
    const aberto = abrirCorpoDaRedefinicao(
      fila!.body_html,
      amb.deps.config.APP_KEY,
      amb.deps.config.APP_URL,
    )!;
    const token = /token=([0-9a-f]{64})/.exec(aberto)![1]!;
    expect(createHash('sha256').update(token).digest('hex')).toBe(lt[0]!.token_hash);
    await definirSettings(db(), { 'cron.executor': null });
    // o token criado pelo app redefine a senha no PHP
    const r1 = await anon.postar('index.php?m=auth&a=reset_save', {
      token,
      new_password: 'PeloPhp@12345',
      confirm_password: 'PeloPhp@12345',
    });
    expect(avisouNoPhp(r1, 'Senha redefinida. Faça login.')).toBe(true);
    expect(await conferirSenha('PeloPhp@12345', (await conta(it)).password_hash as string)).toBe(true);
    // um token no formato do PHP (sha256, DATE_ADD de 30 min) redefine no app
    const tokenPhp = 'ab'.repeat(32);
    await db().execute(sql`
      INSERT INTO password_resets (user_id, token_hash, expires_at)
      VALUES (${ip}, ${createHash('sha256').update(tokenPhp).digest('hex')}, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`);
    const r2 = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/redefinir-senha`,
      payload: { token: tokenPhp, nova: 'PeloApp@12345', confirmacao: 'PeloApp@12345' },
    });
    expect(r2.statusCode).toBe(200);
    expect(await conferirSenha('PeloApp@12345', (await conta(ip)).password_hash as string)).toBe(true);
    // usado: o PHP não aceita de novo
    const r3 = await anon.postar('index.php?m=auth&a=reset_save', {
      token: tokenPhp,
      new_password: 'Outra@12345',
      confirm_password: 'Outra@12345',
    });
    expect(avisouNoPhp(r3, 'Link inválido ou expirado.')).toBe(true);
  });

  it('seg1-02: com o PHP como executor da fila, o app manda NA HORA o mesmo e-mail do forgot_send do PHP, e nada vai para a fila', async () => {
    // O mesmo gesto dos dois lados ("Esqueci minha senha" de uma conta comum),
    // o mesmo SMTP de teste. O app sobe com o APP_URL igual à origem do PHP:
    // o link do e-mail (formato antigo) e a casca saem com a mesma origem.
    const ip = await criarUsuario(db(), {
      username: `${P}recphp`,
      senha: SENHA,
      email: `${P}recphp@example.com`,
    });
    const it = await criarUsuario(db(), {
      username: `${P}rects`,
      senha: SENHA,
      email: `${P}rects@example.com`,
    });
    const smtp = await SmtpFalso.iniciar();
    const restaurar = await guardarSettings(['mail.%', 'cron.executor']);
    const ambPhp = await montarAmbiente({ extra: { ...arquivoDeEmail(), APP_URL: php.url } });
    try {
      await definirSettings(db(), {
        'mail.enabled': '1',
        'mail.host': '127.0.0.1',
        'mail.port': String(smtp.porta),
        'mail.encryption': '',
        'mail.user': '',
        'mail.pass': '',
        'mail.from': 'portal@example.com',
        'mail.from_name': 'Portal Ficticio',
        'mail.reply_to': '',
        'mail.ehlo': 'portal.example.com',
        'mail.timeout': '5',
        'mail.fallback_mail': '0',
        'mail.lock': null,
        'cron.executor': 'php',
      });
      const filaAntes = await db().execute(sql`SELECT COALESCE(MAX(id), 0) AS m FROM mail_queue`);
      const ultimaDaFila = Number(linhas<{ m: number }>(filaAntes)[0]!.m);
      const anon = new ClientePhp(php.url);
      const rp = await anon.postar('index.php?m=auth&a=forgot_send', { email: `${P}recphp@example.com` });
      const rn = await ambPhp.app.inject({
        method: 'POST',
        url: `${API}/auth/recuperar-senha`,
        payload: { email: `${P}rects@example.com` },
      });
      expect(rn.statusCode).toBe(200);
      expect(avisouNoPhp(rp, rn.json().mensagem)).toBe(true);
      // O do PHP já chegou (síncrono); o do app, logo depois da resposta.
      let tentativas = 0;
      const de = (email: string) => smtp.mensagens.find((m) => m.para === email);
      while (!de(`${P}rects@example.com`) && tentativas++ < 100) await new Promise((r) => setTimeout(r, 50));
      const mp = de(`${P}recphp@example.com`);
      const mn = de(`${P}rects@example.com`);
      expect(mp, 'o forgot_send do PHP mandou').toBeDefined();
      expect(mn, 'o app mandou na hora').toBeDefined();
      const tokenDe = (dados: string) =>
        /index\.php\?m=auth&(?:amp;)?a=reset&(?:amp;)?token=([0-9a-f]{64})/.exec(
          normalizarMensagemSmtp(dados),
        )?.[1];
      const [tp, tn] = [tokenDe(mp!.dados), tokenDe(mn!.dados)];
      // Cada link é o do pedido gravado da sua conta (o sha256 em password_resets).
      for (const [id, token] of [
        [ip, tp],
        [it, tn],
      ] as const) {
        expect(token).toMatch(/^[0-9a-f]{64}$/);
        const [l] = linhas<{ token_hash: string }>(
          await db().execute(
            sql`SELECT token_hash FROM password_resets WHERE user_id = ${id} ORDER BY id DESC LIMIT 1`,
          ),
        );
        expect(l!.token_hash).toBe(createHash('sha256').update(token!).digest('hex'));
      }
      // A mesma mensagem (cabeçalhos, casca, corpo), fora o destino e o token.
      const comparavel = (dados: string, email: string) =>
        normalizarMensagemSmtp(dados)
          .split(email)
          .join('DESTINO')
          .replace(/token=[0-9a-f]{64}/g, 'token=X');
      const doPhp = comparavel(mp!.dados, `${P}recphp@example.com`);
      expect(doPhp).toContain('O link vale por 30 minutos.');
      expect(doPhp).toContain(`${php.url}/index.php?m=auth&`);
      expect(comparavel(mn!.dados, `${P}rects@example.com`)).toBe(doPhp);
      // Nada da redefinição na fila, de nenhum dos dois lados; nenhum link de redefinição nela.
      const fila = linhas<{ to_email: string; body_html: string }>(
        await db().execute(sql`SELECT to_email, body_html FROM mail_queue WHERE id > ${ultimaDaFila}`),
      );
      expect(fila.map((l) => l.to_email)).toEqual([]);
      for (const l of linhas<{ body_html: string }>(
        await db().execute(sql`SELECT body_html FROM mail_queue`),
      ))
        expect(l.body_html).not.toMatch(/token=[0-9a-f]{64}/);
    } finally {
      await ambPhp.encerrar();
      await smtp.parar();
      await restaurar();
    }
  });

  it('2FA: ativado no app vale no login do PHP; auditoria igual à do PHP ({"qr":"local"})', async () => {
    const it = await idDe(`${P}ts`);
    await limparTentativas(amb.deps);
    const st = (await entrar(amb.app, `${P}ts`, 'PeloPhp@12345')).sessao!;
    const conf = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/configurar`,
      ...comSessao(st),
    });
    const chave = conf.json().chave as string;
    const m = await marco();
    const ativ = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/ativar`,
      ...comSessao(st),
      payload: { codigo: codigoTotp(chave, passoAtual(Date.now())) },
    });
    expect(ativ.statusCode).toBe(200);
    expect(await auditoria(m, 'users', it)).toEqual([
      { user_id: it, module: null, action: '2fa.enable', details: '{"qr":"local"}', ip_address: '127.0.0.1' },
    ]);
    // login no PHP pede o código e aceita o do segredo gravado pelo app
    const c = new ClientePhp(php.url);
    await limparTentativas(amb.deps);
    await c.get('index.php?m=auth&a=login');
    const etapa1 = await c.postar('index.php?m=auth&a=do_login', {
      login: `${P}ts`,
      password: 'PeloPhp@12345',
    });
    expect(etapa1.destino ?? '').toContain('two_factor');
    const proximo = codigoTotp(chave, passoAtual(Date.now()) + 1);
    const etapa2 = await c.postar('index.php?m=auth&a=two_factor_verify', { code: proximo });
    expect(etapa2.status).toBe(302);
    expect(etapa2.destino ?? '').not.toContain('m=auth&a=login');
    await limparTentativas(amb.deps);
  });
});
