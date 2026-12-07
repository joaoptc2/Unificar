/**
 * Login com o Moodle LIGADO (a decisão para produção) e um Moodle LENTO, no
 * PHP corrigido (php -S com um config.php que liga o moodle.*) e no app novo
 * — itens L1 e L2 de docs/analise-comportamentos-legado.md.
 *
 * Com o Moodle ligado, a senha errada só é recusada depois da ida ao Moodle
 * (centenas de ms num Moodle remoto). As recusas que voltavam antes dela — a
 * trava da conta de primeiro acesso e a conta desativada com a senha CERTA —
 * chegavam mais rápido pela duração dessa ida, e o tempo dizia que o CPF é de
 * primeiro acesso (L1) ou qual é a senha certa da conta desativada (L2).
 *
 * Em vez de comparar tempos (instável), o teste conta as idas ao Moodle de
 * cada tentativa: toda recusa com "Credenciais inválidas." faz exatamente uma,
 * como a senha errada. O Moodle falso só responde depois de ATRASO_MS, então
 * cada uma dessas respostas leva pelo menos esse tempo.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loginAttempts } from '@unificar/db';
import { MENSAGENS_LOGIN } from '../../src/nucleo/autenticacao';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { entrar } from '../apoio/http';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dmtempo_';
const SENHA = 'Senha@Forte1';
const ATRASO_MS = 150;
let amb: AmbienteTeste;
let php: ServidorPhp;
let moodle: Server;
let pastaConfig: string;
let idasAoMoodle = 0;
let ids: Record<string, number> = {};

interface Resposta {
  mensagem: string;
  ms: number;
  idas: number;
}

async function medir(fazer: () => Promise<string>): Promise<Resposta> {
  idasAoMoodle = 0;
  const t0 = performance.now();
  const mensagem = await fazer();
  return { mensagem, ms: performance.now() - t0, idas: idasAoMoodle };
}

async function loginPhp(login: string, senha: string): Promise<Resposta> {
  const c = new ClientePhp(php.url);
  await c.get('index.php?m=auth&a=login');
  return medir(async () => {
    const r = await c.postar('index.php?m=auth&a=do_login', { login, password: senha });
    if (r.status === 302) return 'OK';
    const m = /<div class="alert alert-danger py-2">([^<]*)<\/div>/.exec(r.corpo);
    return m ? m[1]! : `? ${r.status} ${php.log()}`;
  });
}

async function loginTs(login: string, senha: string): Promise<Resposta> {
  return medir(async () => {
    const { res } = await entrar(amb.app, login, senha);
    return res.statusCode === 200 ? 'OK' : res.json<{ mensagem: string }>().mensagem;
  });
}

const LADOS = { php: loginPhp, ts: loginTs } as const;

beforeAll(async () => {
  // Moodle falso que não conhece ninguém daqui: toda senha é recusada lá.
  moodle = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url === '/login/token.php') idasAoMoodle++;
      setTimeout(() => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: 'Invalid login' }));
      }, ATRASO_MS);
    });
  });
  await new Promise<void>((ok) => moodle.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(moodle.address() as AddressInfo).port}`;

  amb = await montarAmbiente({ extra: { MOODLE_ENABLED: '1', MOODLE_URL: url, MOODLE_ADMIN_TOKEN: '' } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]);
  ids = {
    comum: await criarUsuario(db, { username: `${P}comum`, hash: hash! }),
    primeiro: await criarUsuario(db, { username: `${P}primeiro`, hash: hash!, trocarSenha: true }),
    inativo: await criarUsuario(db, { username: `${P}inativo`, hash: hash!, ativo: false }),
  };

  // O config.php dos outros testes, com o moodle.* ligado e apontado para o falso.
  pastaConfig = mkdtempSync(join(tmpdir(), 'unificar-moodle-'));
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
  await limparFixtures(amb.deps.banco.db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
  await new Promise((ok) => moodle.close(ok));
  if (pastaConfig) rmSync(pastaConfig, { recursive: true, force: true });
});

beforeEach(async () => {
  await limparTentativas(amb.deps);
});

describe.each(Object.entries(LADOS))(
  'Moodle ligado e lento (%s): toda recusa faz a ida ao Moodle',
  (_lado, login) => {
    it('senha errada (a referência): uma ida ao Moodle', async () => {
      const r = await login(`${P}comum`, 'errada');
      expect(r).toMatchObject({ mensagem: MENSAGENS_LOGIN.invalidas, idas: 1 });
      expect(r.ms).toBeGreaterThanOrEqual(ATRASO_MS);
    });

    it('login inexistente: uma ida ao Moodle', async () => {
      const r = await login(`${P}ninguem`, SENHA);
      expect(r).toMatchObject({ mensagem: MENSAGENS_LOGIN.invalidas, idas: 1 });
      expect(r.ms).toBeGreaterThanOrEqual(ATRASO_MS);
    });

    it('conta de primeiro acesso travada (3 falhas), com a senha CERTA: uma ida, como a senha errada (L1)', async () => {
      await amb.deps.banco.db
        .insert(loginAttempts)
        .values(Array.from({ length: 3 }, () => ({ identifier: `conta:${ids.primeiro}`, success: false })));
      const r = await login(`${P}primeiro`, SENHA);
      expect(r).toMatchObject({ mensagem: MENSAGENS_LOGIN.invalidas, idas: 1 });
      expect(r.ms).toBeGreaterThanOrEqual(ATRASO_MS);
    });

    it('conta desativada com a senha CERTA: uma ida, como a senha errada (L2)', async () => {
      const certa = await login(`${P}inativo`, SENHA);
      const errada = await login(`${P}inativo`, 'errada');
      for (const r of [certa, errada]) {
        expect(r).toMatchObject({ mensagem: MENSAGENS_LOGIN.invalidas, idas: 1 });
        expect(r.ms).toBeGreaterThanOrEqual(ATRASO_MS);
      }
    });

    it('a senha local certa de uma conta ativa entra sem ir ao Moodle', async () => {
      expect(await login(`${P}comum`, SENHA)).toMatchObject({ mensagem: 'OK', idas: 0 });
    });
  },
);
