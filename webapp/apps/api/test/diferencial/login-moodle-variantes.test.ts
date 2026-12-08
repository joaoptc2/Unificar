/**
 * Login com o Moodle LIGADO, contra um Moodle falso que lê o usuário como o
 * Moodle de verdade (core\param::clean_param_value_username, com
 * extendedusernamechars desligado, o padrão, e o trim(strtolower()) do
 * login/token.php): trim, minúsculas, sem espaço e só [-.@_a-z0-9]. O Moodle
 * falso dos outros testes compara o texto cru, e por isso nenhum deles pegou o
 * achado da revisão de 08/12/2026 (resto do L4):
 *
 *  - "jsilva!", "j silva", "jsilva}" entravam no Moodle como "jsilva", mas
 *    cada variante era uma chave nova no portal ('login:<variante>'): o limite
 *    de 5 por conta não valia, e a senha certa com uma variante abria a sessão
 *    da conta bloqueada (e apagava as falhas dela);
 *  - "jsilvá" casava no portal com a conta pré-cadastrada "jsilva" (a collation
 *    ignora o acento), mas o Moodle autenticava "jsilv" — outra pessoa — e o
 *    vínculo automático entregava a conta "jsilva" a ela;
 *  - tentativas simultâneas passavam todas pela mesma contagem.
 *
 * O PHP corrigido (php -S com o moodle.* ligado) e o app novo, alternados
 * sobre a MESMA tabela login_attempts, como em login-paridade.test.ts.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loginAttempts, users } from '@unificar/db';
import { MENSAGENS_LOGIN } from '../../src/nucleo/autenticacao';
import { usuarioDoMoodle } from '../../src/nucleo/moodle';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { entrar } from '../apoio/http';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dmvar_';
let amb: AmbienteTeste;
let php: ServidorPhp;
let moodle: Server;
let pastaConfig: string;
const pedidosAoMoodle: string[] = [];

/** As contas do Moodle falso: usuário (como o Moodle guarda) → senha e id. */
const CONTAS: Record<string, { senha: string; id: number; nome: string }> = {
  [`${P}jsilva`]: { senha: 'Moodle#Certa9', id: 96001, nome: 'Usuaria Moodle' },
  [`${P}precd`]: { senha: 'Outra#Senha8', id: 96002, nome: 'Outra Pessoa' },
  [`${P}alvo`]: { senha: 'Alvo#Certa7', id: 96003, nome: 'Alvo Moodle' },
};

/** A limpeza do Moodle (clean_param_value_username + o trim(strtolower()) do token.php), escrita à parte. */
function limparComoMoodle(u: string): string {
  return (
    u
      // o trim() do PHP: espaço, \t, \n, \r, \0 e \x0B
      // eslint-disable-next-line no-control-regex
      .replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '')
      .toLowerCase()
      .replaceAll(' ', '')
      .replace(/[^-.@_a-z0-9]/g, '')
  );
}

async function loginPhp(login: string, senha: string): Promise<string> {
  const c = new ClientePhp(php.url);
  await c.get('index.php?m=auth&a=login');
  const r = await c.postar('index.php?m=auth&a=do_login', { login, password: senha });
  if (r.status === 302) return 'OK';
  const m = /<div class="alert alert-danger py-2">([^<]*)<\/div>/.exec(r.corpo);
  return m ? m[1]! : `? ${r.status} ${php.log()}`;
}

async function loginTs(login: string, senha: string): Promise<string> {
  const { res } = await entrar(amb.app, login, senha);
  return res.statusCode === 200 ? 'OK' : res.json<{ mensagem: string }>().mensagem;
}

async function chaves(): Promise<string[]> {
  const linhas = await amb.deps.banco.db
    .select({ i: loginAttempts.identifier, s: loginAttempts.success })
    .from(loginAttempts);
  return linhas
    .filter((l) => !l.i.startsWith('127.'))
    .map((l) => `${l.i}:${l.s ? 'ok' : 'falha'}`)
    .sort();
}

async function contaDoMoodle(id: number) {
  const [u] = await amb.deps.banco.db.select().from(users).where(eq(users.moodleUserId, id)).limit(1);
  return u;
}

beforeAll(async () => {
  moodle = createServer((req, res) => {
    let corpo = '';
    req.on('data', (c: Buffer) => (corpo += c.toString()));
    req.on('end', () => {
      const p = new URLSearchParams(corpo);
      res.setHeader('content-type', 'application/json');
      if (req.url === '/login/token.php') {
        pedidosAoMoodle.push(p.get('username') ?? '');
        const u = limparComoMoodle(p.get('username') ?? '');
        const ok = CONTAS[u] !== undefined && CONTAS[u].senha === p.get('password');
        res.end(JSON.stringify(ok ? { token: `tok-u:${u}` } : { error: 'Invalid login' }));
        return;
      }
      const tok = p.get('wstoken') ?? '';
      const u = tok.startsWith('tok-u:') ? tok.slice(6) : '';
      if (p.get('wsfunction') === 'core_webservice_get_site_info' && CONTAS[u]) {
        res.end(JSON.stringify({ userid: CONTAS[u].id, username: u, fullname: CONTAS[u].nome }));
        return;
      }
      res.end(JSON.stringify({ exception: 'x', message: 'negado' }));
    });
  });
  await new Promise<void>((ok) => moodle.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(moodle.address() as AddressInfo).port}`;

  amb = await montarAmbiente({ extra: { MOODLE_ENABLED: '1', MOODLE_URL: url, MOODLE_ADMIN_TOKEN: '' } });
  await limparFixtures(amb.deps.banco.db, P);

  pastaConfig = mkdtempSync(join(tmpdir(), 'unificar-moodle-var-'));
  const arquivo = join(pastaConfig, 'config.php');
  writeFileSync(
    arquivo,
    `<?php
$c = require ${JSON.stringify(join(RAIZ, 'config/config.php'))};
$c['moodle'] = ['enabled' => true, 'url' => ${JSON.stringify(url)}, 'service' => 'moodle_mobile_app',
                'admin_token' => '', 'default_access' => [], 'link_label' => null];
return $c;
`,
  );
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', {
    UNIFICAR_CONFIG: arquivo,
  });
});

afterAll(async () => {
  await php?.parar();
  if (amb) {
    await limparFixtures(amb.deps.banco.db, P);
    await limparTentativas(amb.deps);
    await amb.encerrar();
  }
  await new Promise((ok) => moodle.close(ok));
  if (pastaConfig) rmSync(pastaConfig, { recursive: true, force: true });
});

beforeEach(async () => {
  await limparTentativas(amb.deps);
});

describe('o usuário como o Moodle o lê: PHP e app novo iguais', () => {
  it('usuarioDoMoodle (TS) = MoodleAuth::usuarioDoMoodle (PHP) = a limpeza do Moodle', () => {
    const textos = [
      'JSilva',
      ' jsilva ',
      'jsilva!',
      'j silva',
      'J!Silva}',
      'jsilvá',
      'joão.silva@exemplo.invalid',
      'a+b@exemplo.invalid',
      '\tjs\tilva\n',
      'İstanbul',
      'Kelvin',
      '!!!',
      '52998224725',
      'nome_com-traço.e@ponto',
    ];
    const doPhp = consultarPhp<string>(textos.map((login) => ({ tipo: 'usuarioDoMoodle', login })));
    expect(textos.map((t) => usuarioDoMoodle(t, false))).toEqual(doPhp);
    expect(doPhp).toEqual(textos.map(limparComoMoodle));
    // com extendedusernamechars ligado no Moodle: só trim e minúsculas
    expect(usuarioDoMoodle(' JoÃo Silva ', true)).toBe('joão silva');
  });
});

describe('Moodle ligado: variantes do usuário não dão palpites a mais (L4)', () => {
  it('login legítimo com maiúsculas entra nos dois; 5 erradas com variantes travam a conta; a senha certa com variante é recusada', async () => {
    expect(await loginPhp(`${P}JSilva`, 'Moodle#Certa9')).toBe('OK');
    expect(await loginTs(` ${P}JSILVA`, 'Moodle#Certa9')).toBe('OK');
    const conta = await contaDoMoodle(96001);
    expect(conta?.username).toBe(`${P}jsilva`);
    await limparTentativas(amb.deps);

    pedidosAoMoodle.length = 0;
    expect(await loginPhp(`${P}jsilva!`, 'errada1')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginTs(`${P}j silva`, 'errada2')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginPhp(`${P}jsilva}`, 'errada3')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginTs(`${P.toUpperCase()}J!Silva`, 'errada4')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginPhp(`${P}jsilva`, 'errada5')).toBe(MENSAGENS_LOGIN.invalidas);
    // todas as cinco foram ao Moodle com o MESMO usuário, o que o Moodle autentica
    expect(new Set(pedidosAoMoodle)).toEqual(new Set([`${P}jsilva`]));
    // e contaram na conta, não em 'login:<variante>'
    expect(await chaves()).toEqual(Array.from({ length: 5 }, () => `conta:${conta!.id}:falha`));

    for (const v of [`${P}jsilva!`, `${P}js#ilva`, `${P}jsilva~`]) {
      expect(await loginPhp(v, 'Moodle#Certa9')).toBe(MENSAGENS_LOGIN.bloqueado);
      expect(await loginTs(v, 'Moodle#Certa9')).toBe(MENSAGENS_LOGIN.bloqueado);
    }
    expect(await chaves()).toEqual(Array.from({ length: 5 }, () => `conta:${conta!.id}:falha`));
  });

  it('"precád" casa no portal com a conta pré-cadastrada "precad", mas o Moodle autentica "precd": a conta pré-cadastrada não é vinculada', async () => {
    const db = amb.deps.banco.db;
    const precad = await criarUsuario(db, { username: `${P}precad`, hash: null, nome: 'Pre Cadastro' });
    expect(await loginPhp(`${P}precád`, 'Outra#Senha8')).toBe('OK');
    expect(await loginTs(`${P}precád`, 'Outra#Senha8')).toBe('OK');
    const [linha] = await db.select().from(users).where(eq(users.id, precad));
    expect(linha?.moodleUserId).toBeNull();
    // quem entrou foi a pessoa do Moodle "precd", na conta dela
    expect((await contaDoMoodle(96002))?.username).toBe(`${P}precd`);
  });

  it('texto que o Moodle esvazia ("!!!") não vai ao Moodle', async () => {
    pedidosAoMoodle.length = 0;
    expect(await loginPhp('!!!', 'qualquer')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(await loginTs('!!!', 'qualquer')).toBe(MENSAGENS_LOGIN.invalidas);
    expect(pedidosAoMoodle).toEqual([]);
  });
});

describe('tentativas simultâneas não passam do limite de 5 (corrida)', () => {
  it('20 senhas erradas ao mesmo tempo no PHP (4 workers) e 20 no app novo: no máximo 5 conferidas em cada', async () => {
    const db = amb.deps.banco.db;
    const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: 'Senha@Corrida1' }]);
    const alvoPhp = await criarUsuario(db, { username: `${P}corrida.php`, hash: hash! });
    const alvoTs = await criarUsuario(db, { username: `${P}corrida.ts`, hash: hash! });
    const falhas = async (id: number) =>
      Number(
        (
          (await db
            .select({ n: sql<number>`COUNT(*)` })
            .from(loginAttempts)
            .where(sql`${loginAttempts.identifier} = ${`conta:${id}`} AND ${loginAttempts.success} = 0`)) as [
            { n: number },
          ]
        )[0].n,
      );
    const conta = (r: string[]) =>
      r.reduce<Record<string, number>>((a, m) => ({ ...a, [m]: (a[m] ?? 0) + 1 }), {});

    // PHP: cada cliente abre a própria sessão (cookie + CSRF) antes; os POSTs saem juntos
    const clientes = await Promise.all(
      Array.from({ length: 20 }, async () => {
        const c = new ClientePhp(php.url);
        await c.get('index.php?m=auth&a=login');
        return c;
      }),
    );
    const doPhp = await Promise.all(
      clientes.map(async (c, i) => {
        const r = await c.postar('index.php?m=auth&a=do_login', {
          login: `${P}corrida.php`,
          password: `errada${i}`,
        });
        return /<div class="alert alert-danger py-2">([^<]*)<\/div>/.exec(r.corpo)?.[1] ?? `? ${r.status}`;
      }),
    );
    const respPhp = conta(doPhp);
    expect(respPhp[MENSAGENS_LOGIN.invalidas] ?? 0).toBeLessThanOrEqual(5);
    expect((respPhp[MENSAGENS_LOGIN.invalidas] ?? 0) + (respPhp[MENSAGENS_LOGIN.bloqueado] ?? 0)).toBe(20);
    expect(await falhas(alvoPhp)).toBe(respPhp[MENSAGENS_LOGIN.invalidas] ?? 0);

    const doTs = await Promise.all(
      Array.from({ length: 20 }, (_, i) => loginTs(`${P}corrida.ts`, `errada${i}`)),
    );
    const respTs = conta(doTs);
    expect(respTs[MENSAGENS_LOGIN.invalidas] ?? 0).toBeLessThanOrEqual(5);
    expect((respTs[MENSAGENS_LOGIN.invalidas] ?? 0) + (respTs[MENSAGENS_LOGIN.bloqueado] ?? 0)).toBe(20);
    expect(await falhas(alvoTs)).toBe(respTs[MENSAGENS_LOGIN.invalidas] ?? 0);
  });
});
