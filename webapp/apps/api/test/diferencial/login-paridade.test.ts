/**
 * Login: as MESMAS regras e as MESMAS mensagens no PHP corrigido (php -S, o
 * Core\Auth::attempt de verdade) e no app novo, sobre a MESMA tabela
 * login_attempts — itens L1, L2, L3, L4, L5 e L9 de
 * docs/analise-comportamentos-legado.md, corrigidos nos dois lados em
 * 07/12/2026. As tentativas se alternam entre os dois: se as chaves ou as
 * regras divergissem, um lado daria palpites a mais ao outro.
 *
 * Os dois lados veem o mesmo IP (127.0.0.1): o php -S recebe o REMOTE_ADDR do
 * loopback, e o fastify.inject sem X-Forwarded-For também.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loginAttempts } from '@unificar/db';
import { MENSAGENS_LOGIN } from '../../src/nucleo/autenticacao';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { entrar } from '../apoio/http';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dlogin_';
const SENHA = 'Senha@Forte1';
let amb: AmbienteTeste;
let php: ServidorPhp;
let ids: Record<string, number> = {};

/** Login pelo formulário do PHP: 'OK' (redirecionou) ou a mensagem do alerta da tela. */
async function loginPhp(login: string, senha: string): Promise<string> {
  const c = new ClientePhp(php.url);
  await c.get('index.php?m=auth&a=login');
  const r = await c.postar('index.php?m=auth&a=do_login', { login, password: senha });
  if (r.status === 302) return 'OK';
  const m = /<div class="alert alert-danger py-2">([^<]*)<\/div>/.exec(r.corpo);
  return m ? m[1]! : `? ${r.status} ${php.log()}`;
}

/** Login pela API do app novo: 'OK' ou a mensagem da recusa. */
async function loginTs(login: string, senha: string): Promise<string> {
  const { res } = await entrar(amb.app, login, senha);
  return res.statusCode === 200 ? 'OK' : res.json<{ mensagem: string }>().mensagem;
}

async function chaves(): Promise<string[]> {
  const linhas = await amb.deps.banco.db
    .select({ i: loginAttempts.identifier, s: loginAttempts.success })
    .from(loginAttempts);
  return linhas.map((l) => `${l.i}:${l.s ? 'ok' : 'falha'}`).sort();
}

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  // Hash do password_hash do PHP, o mesmo custo da produção.
  const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]);
  ids = {
    maria: await criarUsuario(db, { username: `${P}maria`, email: `${P}maria@hospital.org`, hash: hash! }),
    primeiro: await criarUsuario(db, { username: `${P}primeiro`, hash: hash!, trocarSenha: true }),
    inativo: await criarUsuario(db, { username: `${P}inativo`, hash: hash!, ativo: false }),
    // o usuário desta conta é o e-mail da Maria (colisão gravada antes da correção)
    outra: await criarUsuario(db, {
      username: `${P}maria@hospital.org`,
      email: `${P}outra@hospital.org`,
      senha: 'Outra@Senha1',
    }),
  };
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
});

afterAll(async () => {
  await php?.parar();
  await limparFixtures(amb.deps.banco.db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
});

beforeEach(async () => {
  await limparTentativas(amb.deps);
});

describe('login: PHP corrigido e app novo dão a mesma resposta', () => {
  it('um contador por conta nos dois: usuário no PHP + e-mail no app novo somam 5 (L4)', async () => {
    expect(await loginPhp(`${P}maria`, 'errada1')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginTs(`${P}MARIA`, 'errada2')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginPhp(`${P}maria`, 'errada3')).toBe(MENSAGENS_LOGIN.invalidas);
    // o e-mail da Maria casa com a OUTRA conta (vale o usuário): usa-se o da Maria pelo usuário
    expect(await loginTs(`${P}maria`, 'errada4')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginPhp(`${P}maria`, 'errada5')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginPhp(`${P}maria`, SENHA)).toBe(MENSAGENS_LOGIN.bloqueado);
    expect(await loginTs(`${P}maria`, SENHA)).toBe(MENSAGENS_LOGIN.bloqueado);
    expect((await chaves()).filter((c) => !c.startsWith('127.'))).toEqual(
      Array.from({ length: 5 }, () => `conta:${ids.maria}:falha`),
    );
  });

  it('conta de primeiro acesso: depois de 3 falhas, a senha certa recebe "Credenciais inválidas." nos dois (L1)', async () => {
    expect(await loginTs(`${P}primeiro`, 'errada1')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginPhp(`${P}primeiro`, 'errada2')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginTs(`${P}primeiro`, 'errada3')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginPhp(`${P}primeiro`, SENHA)).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginTs(`${P}primeiro`, SENHA)).toBe(MENSAGENS_LOGIN.invalidas);
  });

  it('conta desativada com a senha certa: "Credenciais inválidas." nos dois, e a falha conta (L2)', async () => {
    expect(await loginPhp(`${P}inativo`, SENHA)).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginTs(`${P}inativo`, SENHA)).toBe(MENSAGENS_LOGIN.invalidas);
    expect((await chaves()).filter((c) => c.startsWith('conta:'))).toEqual([
      `conta:${ids.inativo}:falha`,
      `conta:${ids.inativo}:falha`,
    ]);
  });

  it('":" no login: recusado nos dois sem gravar nada (L9)', async () => {
    for (const l of [`2fa:${ids.maria}`, `conta:${ids.maria}`, `senha:${ids.maria}`]) {
      expect(await loginPhp(l, 'x')).toBe(MENSAGENS_LOGIN.invalidas);
      expect(await loginTs(l, 'x')).toBe(MENSAGENS_LOGIN.invalidas);
    }
    expect(await chaves()).toEqual([]);
  });

  it('dois-pontos Unicode (U+FF1A, U+FE55): nos dois, a chave é "login:<texto>" e nada conta na conta da Maria (L9)', async () => {
    for (const c of ['\u{FF1A}', '\u{FE55}']) {
      await limparTentativas(amb.deps);
      const forjado = `conta${c}${ids.maria}`;
      for (let i = 0; i < 3; i++) expect(await loginPhp(forjado, 'x')).toBe(MENSAGENS_LOGIN.invalidas);
      for (let i = 0; i < 2; i++) expect(await loginTs(forjado, 'x')).toBe(MENSAGENS_LOGIN.invalidas);
      // as 5 falhas (3 do PHP + 2 daqui) caem na MESMA chave, com o prefixo, nos dois
      expect((await chaves()).filter((k) => !k.startsWith('127.'))).toEqual(
        Array.from({ length: 5 }, () => `login:${forjado}:falha`),
      );
      expect(await loginPhp(forjado, 'x')).toBe(MENSAGENS_LOGIN.bloqueado);
      expect(await loginTs(forjado, 'x')).toBe(MENSAGENS_LOGIN.bloqueado);
      expect(await loginPhp(`${P}maria`, SENHA)).toBe('OK');
      expect(await loginTs(`${P}maria`, SENHA)).toBe('OK');
    }
  });

  it('login de 190 caracteres: nos dois, a chave é "login:" + os 184 primeiros (L9)', async () => {
    const longo = `${P}${'y'.repeat(190 - P.length)}`;
    expect(await loginPhp(longo, 'x')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginTs(longo, 'x')).toBe(MENSAGENS_LOGIN.invalidas);
    expect((await chaves()).filter((k) => !k.startsWith('127.'))).toEqual(
      Array.from({ length: 2 }, () => `login:${longo.slice(0, 184)}:falha`),
    );
  });

  it('e-mail de uma conta igual ao usuário de outra: nos dois, vale o usuário (L5)', async () => {
    expect(await loginPhp(`${P}maria@hospital.org`, 'Outra@Senha1')).toBe('OK');
    expect(await loginTs(`${P}maria@hospital.org`, 'Outra@Senha1')).toBe('OK');
    expect(await loginPhp(`${P}maria@hospital.org`, SENHA)).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginTs(`${P}maria@hospital.org`, SENHA)).toBe(MENSAGENS_LOGIN.invalidas);
  });

  it('login certo não apaga as falhas do IP, nem no PHP nem no app novo (L3)', async () => {
    expect(await loginTs(`${P}ninguem1`, 'x')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginPhp(`${P}ninguem2`, 'x')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginPhp(`${P}maria`, SENHA)).toBe('OK');
    expect(await loginTs(`${P}maria`, SENHA)).toBe('OK');
    const [{ n }] = (await amb.deps.banco.db
      .select({ n: sql<number>`COUNT(*)` })
      .from(loginAttempts)
      .where(sql`${loginAttempts.identifier} = '127.0.0.1' AND ${loginAttempts.success} = 0`)) as [
      { n: number },
    ];
    expect(Number(n)).toBe(2);
  });
});

describe('Administração > Usuários (PHP): nada com ":" vira texto de login (L9)', () => {
  it('recusa ":" no nome de usuário e no e-mail, ao criar e ao editar; sem ":" grava', async () => {
    const db = amb.deps.banco.db;
    const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]);
    await criarUsuario(db, { username: `${P}admin`, hash: hash!, admin: true });
    const admin = new ClientePhp(php.url);
    await admin.entrar(`${P}admin`, SENHA);
    const salvar = async (campos: Record<string, string>) =>
      (
        await admin.postar('index.php?m=admin&a=user_save', {
          name: 'Pessoa T5',
          active: '1',
          password: 'Senha@Forte9',
          ...campos,
        })
      ).avisos.map((a) => `${a.tipo}: ${a.texto}`);
    const contas = async () =>
      (
        (await db.execute(
          sql`SELECT username, email FROM users WHERE username LIKE ${`${P}t5%`} ORDER BY id`,
        )) as unknown as [{ username: string; email: string }[]]
      )[0].map((u) => `${u.username} ${u.email}`);

    expect(await salvar({ username: `${P}t5:x`, email: `${P}t5@exemplo.invalid` })).toEqual([
      'danger: O nome de usuário não pode conter ":".',
    ]);
    expect(await salvar({ username: `${P}t5`, email: `${P}t5:x@exemplo.invalid` })).toEqual([
      'danger: O e-mail não pode conter ":".',
    ]);
    expect(await contas()).toEqual([]);
    expect(await salvar({ username: `${P}t5`, email: `${P}t5@exemplo.invalid` })).toEqual([
      'success: Usuário salvo.',
    ]);
    const [[{ id }]] = (await db.execute(
      sql`SELECT id FROM users WHERE username = ${`${P}t5`}`,
    )) as unknown as [[{ id: number }]];
    expect(await salvar({ id: String(id), username: `${P}t5`, email: `${P}t5:y@exemplo.invalid` })).toEqual([
      'danger: O e-mail não pode conter ":".',
    ]);
    expect(await contas()).toEqual([`${P}t5 ${P}t5@exemplo.invalid`]);
    expect(await loginPhp(`${P}t5@exemplo.invalid`, 'Senha@Forte9')).toBe('OK');
  });
});
