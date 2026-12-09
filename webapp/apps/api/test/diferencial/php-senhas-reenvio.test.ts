/**
 * Reenvio em massa da senha padrão (decisão do dono sobre o resíduo do L10,
 * docs/correcoes-login-producao.md §5): a aba "Acessos dos funcionários" do
 * PHP de verdade (php -S) e scripts/senhas-reenviar.php.
 *
 *  - prévia: quantas contas serão redefinidas e quantas ficam de fora, por
 *    motivo, sem CPF nem data de nascimento na página; nomes (para avisar)
 *    só para quem pode executar;
 *  - confirmação errada, contagem que mudou ou falta da permissão (403) não
 *    mudam nada;
 *  - a conta com hash de custo 10 e a vinculada sem senha local são
 *    redefinidas (custo 12, troca obrigatória, sessões derrubadas); o login
 *    com CPF + ddmmaaaa leva à troca obrigatória no PHP e no app novo (TS);
 *    administrador, conta desativada, funcionário desligado, sem nascimento
 *    válido, conta só do Moodle e a de custo 12 (escopo padrão) ficam intactos;
 *  - auditoria só com ids e contagens;
 *  - L10: antes do reenvio a senha errada na conta de custo 10 responde em
 *    ~1/4 do tempo do login inexistente; depois, no mesmo tempo;
 *  - o script: sem --aplicar só conta e lista ids; --aplicar grava; --todos
 *    amplia o escopo e continua deixando os mesmos de fora.
 *
 * Verificação 1 (ajustes): erro do banco no meio do reenvio tem mensagem
 * própria e vai ao log só com a classe e o SQLSTATE (antes virava "a lista
 * mudou", sem log); campos em array não sujam o log; "$2a$12$"/"$2b$12$"
 * contam como custo 12 (escopo padrão); o bloco 7b dá as contagens da tela e,
 * depois do reenvio, a linha "redefinida" zera enquanto o 7a não (o passo 5
 * do §5.2 aponta o 7b).
 *
 * Dados fictícios (CPFs de teste gerados aqui, de ninguém), apagados no fim.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { entrar } from '../apoio/http';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, RAIZ, ServidorPhp, type RespostaPhp } from '../apoio/servidorPhp';

const P = 'dsenha_';
const SENHA = 'Senha@Forte1';
const ANTIGA = 'Antiga@Senha1';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const ABA = 'index.php?m=admin&a=module&slug=rh&tab=access';
const PREVIA = `${ABA}&action=reenvio`;
const REENVIAR = `${ABA}&action=reenviar`;

/** CPF de teste com os dígitos verificadores certos. */
function cpf(base9: string): string {
  const d = base9.split('').map(Number);
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += d[i]! * (t + 1 - i);
    d.push(((s * 10) % 11) % 10);
  }
  return d.join('');
}
const formatado = (c: string) => `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
const ddmmaaaa = (iso: string) => `${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(0, 4)}`;

interface Pessoa {
  chave: string;
  cpf: string;
  nascimento: string;
  status?: 'ativo' | 'afastado' | 'desligado';
  /** 'c10' | 'c12' ($2y$12$) | 'b12' ($2b$12$) | 'a12' ($2a$12$) | null (sem senha local) */
  senha: 'c10' | 'c12' | 'b12' | 'a12' | null;
  admin?: boolean;
  ativo?: boolean;
  moodle?: boolean;
}
const PESSOAS: Pessoa[] = [
  { chave: 'legado', cpf: cpf('391720450'), nascimento: '1990-05-17', senha: 'c10' },
  { chave: 'semsenha', cpf: cpf('391720451'), nascimento: '1985-11-03', senha: null },
  { chave: 'custo12', cpf: cpf('391720452'), nascimento: '1979-02-28', senha: 'c12' },
  { chave: 'admin', cpf: cpf('391720453'), nascimento: '1970-01-15', senha: 'c10', admin: true },
  { chave: 'inativa', cpf: cpf('391720454'), nascimento: '1992-07-07', senha: 'c10', ativo: false },
  { chave: 'desligado', cpf: cpf('391720455'), nascimento: '1988-08-08', senha: 'c10', status: 'desligado' },
  { chave: 'semnasc', cpf: cpf('391720456'), nascimento: '1900-01-01', senha: 'c10' },
  { chave: 'moodle', cpf: cpf('391720457'), nascimento: '1995-09-09', senha: null, moodle: true },
  // bcrypt de custo 12 com o prefixo de outros sistemas: mesmo tempo, sem o resíduo do L10
  { chave: 'b12', cpf: cpf('391720459'), nascimento: '1981-03-04', senha: 'b12' },
  { chave: 'a12', cpf: cpf('391720460'), nascimento: '1982-04-05', senha: 'a12' },
];
const SCRIPT: Pessoa = { chave: 'script', cpf: cpf('391720458'), nascimento: '2000-12-31', senha: 'c10' };
/** Operador do RH (sem ser administrador) vinculado a funcionário, com a permissão de executar o reenvio. */
const OPERADOR: Pessoa = { chave: 'operador', cpf: cpf('391720461'), nascimento: '1983-10-21', senha: 'c12' };
const TODOS = [...PESSOAS, SCRIPT, OPERADOR];
const nome = (p: Pessoa) => `${P}Pessoa ${p.chave}`;
/** Contas que o escopo padrão deixa intactas (as de custo 12, em qualquer prefixo, e as sempre de fora). */
const INTACTAS_PADRAO = ['custo12', 'b12', 'a12', 'admin', 'inativa', 'desligado', 'semnasc', 'moodle'];
/** Contas que ficam de fora até com "todas as contas". */
const SEMPRE_FORA = ['admin', 'inativa', 'desligado', 'semnasc', 'moodle'];

let amb: AmbienteTeste;
let php: ServidorPhp;
let admin: ClientePhp;
let soVer: ClientePhp;
let hash10 = '';
let hash12 = '';
let auditoriaAntes = 0;
let base: { redefinir: number; fora: number; motivos: Record<string, number> };
let antes: Record<string, Linha>;
const ids: Record<string, { user: number; emp: number }> = {};
/** Pasta de dados (paths.storage) do php -S: o php_errors.log dele fica aqui, fora do repositório. */
let pastaDados = '';
const GATILHO = 'teste_dsenha_falha_reenvio';
const arquivoLog = () => join(pastaDados, 'logs', 'php_errors.log');
const tamanhoLog = () => (existsSync(arquivoLog()) ? statSync(arquivoLog()).size : 0);
const logDesde = (pos: number) =>
  existsSync(arquivoLog()) ? readFileSync(arquivoLog()).subarray(pos).toString('utf8') : '';

/** O comando de sql/consultas/login-producao.sql que vem depois do comentário "<marca>)" (7a, 7b...). */
function blocoSql(marca: string): string {
  const linhas = readFileSync(join(RAIZ, 'sql/consultas/login-producao.sql'), 'utf8').split('\n');
  const i = linhas.findIndex((l) => new RegExp(`^--\\s+${marca}\\)`).test(l));
  expect(i, `bloco ${marca}`).toBeGreaterThan(-1);
  const cmd: string[] = [];
  for (const l of linhas.slice(i + 1)) {
    if (cmd.length === 0 && l.trimStart().startsWith('--')) continue;
    cmd.push(l);
    if (/;\s*$/.test(l)) break;
  }
  return cmd.join('\n');
}
/** Bloco 7b: { motivo: { padrao, todas } } (SUM do MariaDB vem como texto). */
async function bloco7b(): Promise<Record<string, { padrao: number; todas: number }>> {
  const r: Record<string, { padrao: number; todas: number }> = {};
  for (const l of await consulta(sql.raw(blocoSql('7b')))) {
    r[String(l.motivo)] = { padrao: Number(l.escopo_padrao), todas: Number(l.todas_as_contas) };
  }
  return r;
}

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
const textos = (r: RespostaPhp) =>
  r.avisos.map((a) => `${a.tipo}: ${a.texto.replace(/<[^>]+>/g, '').trim()}`);

async function limparPessoas(): Promise<void> {
  const cpfs = TODOS.map((p) => p.cpf);
  const contas = (await consulta(
    sql`SELECT id FROM users WHERE username IN (${sql.join(
      cpfs.map((c) => sql`${c}`),
      sql`, `,
    )})`,
  )) as { id: number }[];
  for (const { id } of contas) {
    await consulta(
      sql`DELETE FROM audit_log WHERE (entity = 'users' AND entity_id = ${String(id)}) OR user_id = ${id}`,
    );
    await consulta(sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${id}`);
    await consulta(sql`DELETE FROM rh_user_profile WHERE user_id = ${id}`);
    await consulta(sql`DELETE FROM users WHERE id = ${id}`);
  }
  await consulta(
    sql`DELETE FROM rh_employees WHERE cpf IN (${sql.join(
      cpfs.map((c) => sql`${c}`),
      sql`, `,
    )})`,
  );
}

async function criarPessoa(p: Pessoa): Promise<void> {
  await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
    VALUES (${nome(p)}, ${p.cpf}, ${p.nascimento}, 'O', '2020-03-02', ${p.status ?? 'ativo'})`);
  const [{ id: emp }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${p.cpf}`)) as [
    { id: number },
  ];
  const hashes: Record<NonNullable<Pessoa['senha']>, string> = {
    c10: hash10,
    c12: hash12,
    b12: `$2b$${hash12.slice(4)}`,
    a12: `$2a$${hash12.slice(4)}`,
  };
  const hash = p.senha ? hashes[p.senha] : null;
  await consulta(sql`INSERT INTO users (name, username, email, password_hash, is_admin, active, auth_source, moodle_user_id,
      password_changed_at)
    VALUES (${nome(p)}, ${p.cpf}, ${`${p.chave}.${P}@exemplo.invalid`}, ${hash}, ${p.admin ? 1 : 0}, ${p.ativo === false ? 0 : 1},
      ${p.moodle ? 'moodle' : 'local'}, ${p.moodle ? 96300 : null}, '2026-01-02 03:04:05')`);
  const [{ id: user }] = (await consulta(sql`SELECT id FROM users WHERE username = ${p.cpf}`)) as [
    { id: number },
  ];
  await consulta(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${user}, ${emp})`);
  ids[p.chave] = { user, emp };
}

/** Estado da senha de cada conta (hash, troca pendente, carimbo, ativa). */
async function estado(): Promise<Record<string, Linha>> {
  const r: Record<string, Linha> = {};
  for (const p of TODOS) {
    if (!ids[p.chave]) continue;
    const [u] = await consulta(sql`SELECT password_hash, force_password_change, password_changed_at, active
      FROM users WHERE id = ${ids[p.chave]!.user}`);
    r[p.chave] = u!;
  }
  return r;
}

/** Contagens da prévia: { redefinir, fora, motivos: {motivo: n} } */
function contagens(html: string) {
  const n = (k: string) => Number(new RegExp(`data-reenvio="${k}">(\\d+)`).exec(html)?.[1] ?? NaN);
  const motivos: Record<string, number> = {};
  const re = /<tr data-motivo="([a-z_0-9]+)">[\s\S]*?<td class="text-end">(\d+)<\/td>/g;
  for (let m = re.exec(html); m; m = re.exec(html)) motivos[m[1]!] = Number(m[2]);
  return { redefinir: n('redefinir'), fora: n('fora'), motivos };
}
const esperadoDaPagina = (html: string) => /name="esperado" value="(\d+)"/.exec(html)?.[1];

/** Nada de CPF, data de nascimento ou senha padrão no texto. */
function semDadosPessoais(texto: string, pessoas: Pessoa[] = TODOS): void {
  for (const p of pessoas) {
    for (const proibido of [
      p.cpf,
      formatado(p.cpf),
      p.nascimento,
      ddmmaaaa(p.nascimento),
      comBarras(p.nascimento),
    ]) {
      expect(texto, `${p.chave}: ${proibido.length} caracteres proibidos`).not.toContain(proibido);
    }
  }
}
function comBarras(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}
/** O par "conta/funcionário" que o script imprime, sem casar dentro de outro número. */
const parNaSaida = (saida: string, k: string) =>
  new RegExp(`(?<!\\d)${ids[k]!.user}/${ids[k]!.emp}(?!\\d)`).test(saida);

/** Tempo (ms) de um POST de login com senha errada; zera as tentativas antes (limite de 5/3 por conta). */
async function tempoSenhaErrada(login: string): Promise<number> {
  await limparTentativas(amb.deps);
  const c = new ClientePhp(php.url);
  await c.get('index.php?m=auth&a=login');
  const t = performance.now();
  const r = await c.postar('index.php?m=auth&a=do_login', { login, password: 'Errada@0000' });
  const ms = performance.now() - t;
  expect(r.corpo).toContain('alert alert-danger py-2">Credenciais inválidas.');
  return ms;
}
async function sondaDeTempo(
  login: string,
  n = 7,
): Promise<{ conta: number; inexistente: number; razao: number }> {
  const conta: number[] = [];
  const inexistente: number[] = [];
  for (let i = 0; i < n; i++) {
    conta.push(await tempoSenhaErrada(login));
    inexistente.push(await tempoSenhaErrada(cpf(`8${String(100000000 + i).slice(1)}`)));
  }
  const mediana = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
  const r = { conta: mediana(conta), inexistente: mediana(inexistente), razao: 0 };
  r.razao = r.conta / r.inexistente;
  return r;
}

function rodarScript(...args: string[]): string {
  return execFileSync(process.env.PHP_BIN ?? 'php', ['scripts/senhas-reenviar.php', ...args], {
    cwd: RAIZ,
    env: { ...process.env, UNIFICAR_DB_NAME: BANCO },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}
/** O script sem lançar no código de saída diferente de 0: { status, stdout, stderr }. */
function rodarScriptBruto(...args: string[]) {
  const r = spawnSync(process.env.PHP_BIN ?? 'php', ['scripts/senhas-reenviar.php', ...args], {
    cwd: RAIZ,
    env: { ...process.env, UNIFICAR_DB_NAME: BANCO },
    encoding: 'utf8',
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  [hash10, hash12] = consultarPhp<string>([
    { tipo: 'passwordHash', senha: ANTIGA, custo: 10 },
    { tipo: 'passwordHash', senha: ANTIGA },
  ]) as [string, string];
  await limparPessoas();
  const [hashAdmin] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]);
  await criarUsuario(amb.deps.banco.db, { username: `${P}admin`, hash: hashAdmin!, admin: true });
  const v = await criarUsuario(amb.deps.banco.db, { username: `${P}soVer`, hash: hashAdmin! });
  await conceder(amb.deps.banco.db, 'user', v, 'rh', ['employee_access.view']);
  const [{ n }] = (await consulta(sql`SELECT COALESCE(MAX(id), 0) AS n FROM audit_log`)) as [{ n: number }];
  auditoriaAntes = Number(n);
  await consulta(sql.raw(`DROP TRIGGER IF EXISTS ${GATILHO}`));
  // O config.php dos outros testes, com a pasta de dados (e o php_errors.log) numa pasta temporária.
  pastaDados = mkdtempSync(join(tmpdir(), 'unificar-reenvio-'));
  mkdirSync(join(pastaDados, 'logs'));
  mkdirSync(join(pastaDados, 'cache'));
  writeFileSync(
    join(pastaDados, 'config.php'),
    `<?php
$c = require ${JSON.stringify(join(RAIZ, 'config/config.php'))};
$c['paths']['storage'] = ${JSON.stringify(pastaDados)};
return $c;
`,
  );
  php = await ServidorPhp.iniciar(BANCO, { UNIFICAR_CONFIG: join(pastaDados, 'config.php') });
  await limparTentativas(amb.deps);
  admin = new ClientePhp(php.url);
  await admin.entrar(`${P}admin`, SENHA);
  soVer = new ClientePhp(php.url);
  await soVer.entrar(`${P}soVer`, SENHA);
  // contagens da prévia com as contas que já estejam no banco de testes, antes das fictícias
  base = contagens((await admin.get(PREVIA)).corpo);
  for (const p of PESSOAS) await criarPessoa(p);
  antes = await estado();
});

afterAll(async () => {
  await php?.parar();
  if (pastaDados) rmSync(pastaDados, { recursive: true, force: true });
  if (amb) {
    await consulta(sql.raw(`DROP TRIGGER IF EXISTS ${GATILHO}`));
    await limparPessoas();
    await consulta(
      sql`DELETE FROM audit_log WHERE action = 'employee_access.reset_bulk' AND id > ${auditoriaAntes}`,
    );
    await limparFixtures(amb.deps.banco.db, P);
    await limparTentativas(amb.deps);
    await amb.encerrar();
  }
});

describe('Reenvio em massa da senha padrão (aba "Acessos dos funcionários")', () => {
  it('a prévia conta por motivo, sem CPF nem nascimento; nomes e formulário só para quem pode executar', async () => {
    expect(Number.isNaN(base.redefinir)).toBe(false);
    const aba = await admin.get(ABA);
    expect(aba.corpo).toContain('Reenviar a senha padrão (CPF + nascimento)');
    const r = await admin.get(PREVIA);
    expect(r.status).toBe(200);
    const c = contagens(r.corpo);
    const mais = (k: string, n: number) => (base.motivos[k] ?? 0) + n;
    expect(c.redefinir).toBe(base.redefinir + 2); // legado (custo 10) e semsenha
    expect(c.motivos).toMatchObject({
      ja_custo_12: mais('ja_custo_12', 3), // $2y$12$, $2b$12$ e $2a$12$
      administrador: mais('administrador', 1),
      conta_inativa: mais('conta_inativa', 1),
      funcionario_desligado: mais('funcionario_desligado', 1),
      conta_so_moodle: mais('conta_so_moodle', 1),
      sem_nascimento_valido: mais('sem_nascimento_valido', 1),
    });
    expect(c.fora).toBe(base.fora + 8);
    expect(esperadoDaPagina(r.corpo)).toBe(String(c.redefinir));
    semDadosPessoais(r.corpo);
    // os nomes de quem já tem custo 12 não aparecem (não há o que avisar)
    for (const p of PESSOAS) {
      if (['custo12', 'b12', 'a12'].includes(p.chave)) expect(r.corpo, p.chave).not.toContain(nome(p));
      else expect(r.corpo, p.chave).toContain(nome(p));
    }

    // "todas as contas": as de custo 12 (os três prefixos) entram; os demais continuam de fora
    const t = contagens((await admin.get(`${PREVIA}&escopo=todos`)).corpo);
    expect(t.redefinir).toBeGreaterThanOrEqual(c.redefinir + 3);
    expect(t.redefinir).toBeLessThanOrEqual(c.redefinir + c.motivos.ja_custo_12!);
    expect(t.motivos.ja_custo_12).toBeUndefined();

    // só com employee_access.view: contagens, sem nomes e sem formulário
    const v = await soVer.get(PREVIA);
    expect(v.status).toBe(200);
    expect(contagens(v.corpo).redefinir).toBe(c.redefinir);
    for (const p of PESSOAS) expect(v.corpo).not.toContain(nome(p));
    expect(v.corpo).not.toContain('name="confirmacao"');
  });

  it('o bloco 7b do SQL de produção dá as mesmas contagens da prévia, nos dois escopos ($2a$/$2b$ de custo 12 inclusive)', async () => {
    const b = await bloco7b();
    for (const [escopo, url] of [
      ['padrao', PREVIA],
      ['todas', `${PREVIA}&escopo=todos`],
    ] as const) {
      const tela = contagens((await admin.get(url)).corpo);
      const doSql: Record<string, number> = {};
      for (const [motivo, n] of Object.entries(b)) if (n[escopo] > 0) doSql[motivo] = n[escopo];
      const { redefinida = 0, ...foraSql } = doSql;
      expect(redefinida, escopo).toBe(tela.redefinir);
      expect(foraSql, escopo).toEqual(tela.motivos);
    }
  });

  it('campos em array (POST forjado) valem como inválidos, sem "Array to string conversion" no log', async () => {
    const pos = tamanhoLog();
    const pagina = await admin.get(PREVIA);
    const esperado = esperadoDaPagina(pagina.corpo)!;
    const conf = await admin.postar(REENVIAR, { escopo: 'padrao', esperado, confirmacao: ['REENVIAR'] });
    expect(textos(conf)).toEqual([
      'danger: Confirmação incorreta: digite REENVIAR para confirmar. Nenhuma senha foi alterada.',
    ]);
    const esp = await admin.postar(REENVIAR, {
      escopo: 'padrao',
      esperado: [esperado],
      confirmacao: 'REENVIAR',
    });
    expect(textos(esp)).toEqual([
      'danger: A lista de contas mudou desde que a prévia foi aberta. Confira as contagens de novo antes de confirmar. Nenhuma senha foi alterada.',
    ]);
    const log = logDesde(pos);
    expect(log).not.toContain('Array to string conversion');
    expect(log).not.toContain('EmployeeAccessController');
    expect(await estado()).toEqual(antes);
  });

  it('erro do banco no meio do reenvio: mensagem própria (não "a lista mudou"), nada gravado, log só com classe e SQLSTATE', async () => {
    // um gatilho recusa a troca de senha da conta legado, como faria um erro do banco no meio da transação
    await consulta(
      sql.raw(`CREATE TRIGGER ${GATILHO} BEFORE UPDATE ON users FOR EACH ROW
        BEGIN
          IF NEW.id = ${ids.legado!.user} AND NOT (NEW.password_hash <=> OLD.password_hash) THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'gatilho do teste dsenha';
          END IF;
        END`),
    );
    try {
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        const pos = tamanhoLog();
        const pagina = await admin.get(PREVIA);
        const esperado = esperadoDaPagina(pagina.corpo)!;
        const r = await admin.postar(REENVIAR, { escopo: 'padrao', esperado, confirmacao: 'REENVIAR' });
        expect(textos(r), `tentativa ${tentativa}`).toEqual([
          'danger: Falha ao gravar: nenhuma senha foi alterada. O erro foi registrado no log do servidor ' +
            '(php_errors.log); avise o suporte antes de tentar de novo.',
        ]);
        const log = logDesde(pos);
        const linhas = log.split('\n').filter((l) => l.includes('reenvio da senha padrão'));
        expect(linhas, log).toHaveLength(1);
        expect(linhas[0]).toMatch(
          /\] reenvio da senha padrão \(tela\) falhou, nada foi gravado: PDOException SQLSTATE 45000 \(erro 1644\) em core\/src\/DB\.php:\d+ \(via modules\/rh\/app\/helpers\/EmployeeAccess\.php:\d+\)$/,
        );
        // nada da mensagem do banco nem dado de pessoa no log
        expect(log).not.toContain('gatilho do teste');
        semDadosPessoais(log);
        for (const p of TODOS) expect(log).not.toContain(nome(p));
      }
      // o script: o mesmo resumo, sem a mensagem do banco (antes imprimia "SQLSTATE[45000]: ... <texto do gatilho>")
      const s = rodarScriptBruto('--aplicar');
      expect(s.status).toBe(1);
      expect(s.stderr.trim()).toMatch(
        /^Falhou, nada foi gravado: PDOException SQLSTATE 45000 \(erro 1644\) em core\/src\/DB\.php:\d+ \(via modules\/rh\/app\/helpers\/EmployeeAccess\.php:\d+\)$/,
      );
      expect(s.stdout).not.toContain('GRAVADO');
      expect(s.stderr).not.toContain('gatilho do teste');
      semDadosPessoais(s.stdout + s.stderr);
    } finally {
      await consulta(sql.raw(`DROP TRIGGER IF EXISTS ${GATILHO}`));
    }
    expect(await estado()).toEqual(antes);
    const auditoria = await consulta(
      sql`SELECT id FROM audit_log WHERE action LIKE 'employee_access.reset%' AND id > ${auditoriaAntes}`,
    );
    expect(auditoria).toEqual([]);
  });

  it('confirmação errada, contagem que mudou e falta da permissão (403) não mudam nada', async () => {
    const pagina = await admin.get(PREVIA);
    const esperado = esperadoDaPagina(pagina.corpo)!;
    const errada = await admin.postar(REENVIAR, { escopo: 'padrao', esperado, confirmacao: 'reenvia' });
    expect(textos(errada)).toEqual([
      'danger: Confirmação incorreta: digite REENVIAR para confirmar. Nenhuma senha foi alterada.',
    ]);
    const mudou = await admin.postar(REENVIAR, {
      escopo: 'padrao',
      esperado: String(Number(esperado) + 1),
      confirmacao: 'REENVIAR',
    });
    expect(textos(mudou)).toEqual([
      'danger: A lista de contas mudou desde que a prévia foi aberta. Confira as contagens de novo antes de confirmar. Nenhuma senha foi alterada.',
    ]);
    await soVer.get(PREVIA);
    const proibido = await soVer.postar(REENVIAR, { escopo: 'padrao', esperado, confirmacao: 'REENVIAR' });
    expect(proibido.status).toBe(403);

    // outro reenvio em andamento (a trava do banco, tomada por outra conexão)
    const trava = `unificar.reenvio_senha.${createHash('md5').update(BANCO).digest('hex')}`;
    const conexao = [
      ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
      '-u',
      process.env.DB_USER ?? 'root',
      ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
    ];
    const outro = spawn('mariadb', [
      ...conexao,
      '--unbuffered',
      '-N',
      '-e',
      `SELECT GET_LOCK('${trava}', 5); SELECT SLEEP(3);`,
    ]);
    const fim = new Promise<void>((ok) => outro.once('exit', () => ok()));
    await new Promise<void>((ok) => outro.stdout.once('data', () => ok()));
    const ocupado = await admin.postar(REENVIAR, { escopo: 'padrao', esperado, confirmacao: 'REENVIAR' });
    await fim; // a outra conexão termina e solta a trava
    expect(textos(ocupado)).toEqual([
      'danger: Já há um reenvio da senha padrão em andamento. Aguarde terminar e confira de novo. Nenhuma senha foi alterada.',
    ]);
    expect(await estado()).toEqual(antes);
    const bulk = await consulta(
      sql`SELECT id FROM audit_log WHERE action = 'employee_access.reset_bulk' AND id > ${auditoriaAntes}`,
    );
    expect(bulk).toEqual([]);
  });

  it('L10 antes: a senha errada na conta de custo 10 responde bem mais rápido que um login inexistente', async () => {
    const s = await sondaDeTempo(formatado(PESSOAS[0]!.cpf));
    console.info(
      `[L10 antes] conta custo 10: ${s.conta.toFixed(0)} ms; inexistente: ${s.inexistente.toFixed(0)} ms; razão ${s.razao.toFixed(2)}`,
    );
    expect(s.razao).toBeLessThan(0.6);
  });

  it('reenvio: custo 10 e sem senha local são redefinidos (custo 12, troca obrigatória, sessões derrubadas); os de fora ficam intactos', async () => {
    const legado = PESSOAS[0]!;
    // uma sessão aberta da conta legado (o login certo regrava o hash: volta ao de custo 10)
    const sessao = new ClientePhp(php.url);
    await limparTentativas(amb.deps);
    await sessao.entrar(legado.cpf, ANTIGA);
    await consulta(sql`UPDATE users SET password_hash = ${hash10} WHERE id = ${ids.legado!.user}`);
    // com sessão, index.php é o portal; sem sessão, a tela de login (formulário do_login)
    expect((await sessao.get('index.php')).corpo).not.toContain('a=do_login');

    const pagina = await admin.get(PREVIA);
    const esperado = esperadoDaPagina(pagina.corpo)!;
    const r = await admin.postar(REENVIAR, { escopo: 'padrao', esperado, confirmacao: ' reenviar ' });
    expect(textos(r)).toEqual([
      `success: Senha padrão reenviada: ${esperado} conta(s) redefinida(s). Cada pessoa entra com o CPF e a data de nascimento ` +
        '(ddmmaaaa) e troca a senha no primeiro acesso; as sessões abertas dessas contas foram encerradas. ' +
        `Ficaram de fora: ${base.fora + 8} (veja os motivos em "Reenviar a senha padrão").`,
    ]);

    const depois = await estado();
    for (const chave of ['legado', 'semsenha']) {
      const p = PESSOAS.find((x) => x.chave === chave)!;
      expect(String(depois[chave]!.password_hash)).toMatch(/^\$2y\$12\$/);
      expect(depois[chave]!.force_password_change).toBe(1);
      expect(depois[chave]!.password_changed_at).not.toBe(antes[chave]!.password_changed_at);
      expect(
        consultarPhp<boolean>([
          {
            tipo: 'passwordVerify',
            senha: ddmmaaaa(p.nascimento),
            hash: String(depois[chave]!.password_hash),
          },
        ]),
      ).toEqual([true]);
    }
    for (const chave of INTACTAS_PADRAO) {
      expect(depois[chave], chave).toEqual(antes[chave]);
    }
    // a sessão aberta antes do reenvio caiu
    expect((await sessao.get('index.php')).corpo).toContain('a=do_login');
  });

  it('o login com CPF + ddmmaaaa leva à troca obrigatória, no PHP e no app novo (TS)', async () => {
    const legado = PESSOAS[0]!;
    await limparTentativas(amb.deps);
    const c = new ClientePhp(php.url);
    await c.get('index.php?m=auth&a=login');
    const r = await c.postar('index.php?m=auth&a=do_login', {
      login: formatado(legado.cpf),
      password: ddmmaaaa(legado.nascimento),
    });
    expect(r.status).toBe(302);
    expect(r.corpo).toContain('Você precisa definir uma nova senha antes de continuar.');
    expect((await c.get('index.php?m=rh')).destino).toContain('a=security&force=1');

    await limparTentativas(amb.deps);
    const ts = await entrar(amb.app, legado.cpf, ddmmaaaa(legado.nascimento));
    expect(ts.res.statusCode).toBe(200);
    expect(ts.res.json()).toMatchObject({ etapa: 'ok', trocarSenha: true });
    // a senha antiga não entra mais
    await limparTentativas(amb.deps);
    expect((await entrar(amb.app, legado.cpf, ANTIGA)).res.statusCode).toBe(401);
  });

  it('auditoria: employee_access.reset por conta e employee_access.reset_bulk só com ids e contagens', async () => {
    const linhas =
      (await consulta(sql`SELECT action, entity_id, details FROM audit_log WHERE id > ${auditoriaAntes}
      ORDER BY id`)) as { action: string; entity_id: string | null; details: string | null }[];
    const resets = linhas.filter((l) => l.action === 'employee_access.reset');
    for (const chave of ['legado', 'semsenha']) {
      const l = resets.find((x) => x.entity_id === String(ids[chave]!.user));
      expect(JSON.parse(String(l!.details))).toEqual({
        employee_id: ids[chave]!.emp,
        origem: 'reenvio_em_massa',
      });
    }
    for (const chave of INTACTAS_PADRAO) {
      expect(
        resets.find((x) => x.entity_id === String(ids[chave]!.user)),
        chave,
      ).toBeUndefined();
    }
    const bulk = linhas.filter((l) => l.action === 'employee_access.reset_bulk');
    expect(bulk).toHaveLength(1);
    const d = JSON.parse(String(bulk[0]!.details)) as {
      escopo: string;
      redefinidas: number;
      fora: Record<string, number>;
      origem: string;
    };
    expect(d).toMatchObject({ escopo: 'padrao', redefinidas: base.redefinir + 2, origem: 'tela' });
    expect(Object.keys(d).sort()).toEqual(['escopo', 'fora', 'origem', 'redefinidas']);
    expect(Object.values(d.fora).every((n) => Number.isInteger(n))).toBe(true);
    const tudo = JSON.stringify(linhas);
    semDadosPessoais(tudo);
    for (const p of PESSOAS) expect(tudo).not.toContain(nome(p));
  });

  it('depois do reenvio a linha "redefinida" do 7b zera e o 7a não; o passo 5 do §5.2 manda olhar o 7b', async () => {
    const b = await bloco7b();
    expect(b.redefinida?.padrao ?? 0).toBe(0);
    const a = await consulta(sql.raw(blocoSql('7a')));
    const vinculadas = (prefixo: string) =>
      Number(a.find((l) => l.formato_e_custo === prefixo)?.vinculadas_a_funcionario ?? 0);
    // administrador, desativada, desligado e sem nascimento válido (da fixture) continuam com custo 10
    expect(vinculadas('$2y$10$')).toBeGreaterThanOrEqual(4);
    // $2a$12$ e $2b$12$ não foram tocados e aparecem em linhas próprias
    expect(vinculadas('$2a$12$')).toBeGreaterThanOrEqual(1);
    expect(vinculadas('$2b$12$')).toBeGreaterThanOrEqual(1);

    const doc = readFileSync(join(RAIZ, 'docs/correcoes-login-producao.md'), 'utf8');
    const passo5 = (/^5\. \*\*Acompanhar:\*\*[\s\S]*?(?=^6\. )/m.exec(doc)?.[0] ?? '').replace(/\s+/g, ' ');
    expect(passo5).toContain('bloco 7b (a linha `redefinida` do escopo padrão vai a 0');
    expect(passo5).not.toMatch(/`\$2y\$10\$` vai a 0/);
  });

  it('L10 depois: a senha errada na conta redefinida leva o mesmo tempo que um login inexistente', async () => {
    const s = await sondaDeTempo(formatado(PESSOAS[0]!.cpf));
    console.info(
      `[L10 depois] conta redefinida: ${s.conta.toFixed(0)} ms; inexistente: ${s.inexistente.toFixed(0)} ms; razão ${s.razao.toFixed(2)}`,
    );
    expect(s.razao).toBeGreaterThan(0.75);
    expect(s.razao).toBeLessThan(1.33);
  });
});

describe('scripts/senhas-reenviar.php', () => {
  it('sem --aplicar só conta e lista ids (sem nome, CPF ou data); --aplicar grava numa transação', async () => {
    await criarPessoa(SCRIPT);
    const antes = await estado();

    const leitura = rodarScript();
    expect(leitura).toMatch(/^Escopo: senha no formato antigo ou sem senha \(padrão\)$/m);
    expect(leitura).toMatch(/^Serão redefinidas: \d+ conta\(s\)$/m);
    expect(parNaSaida(leitura, 'script')).toBe(true);
    expect(leitura).toMatch(/^ {3}- administrador: \d+$/m);
    expect(leitura).toMatch(/^ {3}- sem_nascimento_valido: \d+$/m);
    expect(leitura).toContain('Somente leitura: nada foi gravado.');
    semDadosPessoais(leitura);
    for (const p of TODOS) expect(leitura).not.toContain(nome(p));
    expect(await estado()).toEqual(antes);
    // as de $2b$12$ e $2a$12$ ficam em ja_custo_12 (só a contagem, sem ids)
    for (const k of ['b12', 'a12']) expect(parNaSaida(leitura, k), k).toBe(false);

    // contas sem funcionário: "$2b$12$" não conta como formato antigo; "$2y$10$" conta
    const semVinculo = (s: string) => Number(/fora do alcance\): (\d+)$/m.exec(s)![1]);
    const n0 = semVinculo(leitura);
    await criarUsuario(amb.deps.banco.db, { username: `${P}soltaB12`, hash: `$2b$${hash12.slice(4)}` });
    await criarUsuario(amb.deps.banco.db, { username: `${P}soltaC10`, hash: hash10 });
    expect(semVinculo(rodarScript())).toBe(n0 + 1);

    const n = Number(/^Serão redefinidas: (\d+)/m.exec(leitura)![1]);
    const gravou = rodarScript('--aplicar');
    expect(gravou).toContain(`GRAVADO: ${n} conta(s) redefinida(s)`);
    semDadosPessoais(gravou);
    const depois = await estado();
    expect(String(depois.script!.password_hash)).toMatch(/^\$2y\$12\$/);
    expect(depois.script!.force_password_change).toBe(1);
    for (const chave of INTACTAS_PADRAO) {
      expect(depois[chave], chave).toEqual(antes[chave]);
    }
    const [b] =
      await consulta(sql`SELECT user_id, details FROM audit_log WHERE action = 'employee_access.reset_bulk'
      ORDER BY id DESC LIMIT 1`);
    expect(b!.user_id).toBeNull();
    expect(JSON.parse(String(b!.details))).toMatchObject({
      escopo: 'padrao',
      redefinidas: n,
      origem: 'script',
    });
  });

  it('--todos amplia o escopo (as contas de custo 12 entram) e continua deixando de fora os mesmos', async () => {
    const antes = await estado();
    const leitura = rodarScript('--todos');
    expect(leitura).toMatch(/^Escopo: todas as contas de funcionários ativos \(--todos\)$/m);
    for (const k of ['custo12', 'b12', 'a12']) {
      expect(parNaSaida(leitura.split('Ficam de fora')[0]!, k), k).toBe(true);
    }
    expect(leitura).not.toContain('- ja_custo_12');
    for (const k of SEMPRE_FORA) {
      expect(parNaSaida(leitura.split('Ficam de fora')[0]!, k), k).toBe(false);
    }
    expect(await estado()).toEqual(antes);
    rodarScript('--todos', '--aplicar');
    const depois = await estado();
    expect(depois.custo12!.force_password_change).toBe(1);
    expect(depois.custo12!.password_hash).not.toBe(antes.custo12!.password_hash);
    expect(
      consultarPhp<boolean>([
        {
          tipo: 'passwordVerify',
          senha: ddmmaaaa('1979-02-28'),
          hash: String(depois.custo12!.password_hash),
        },
      ]),
    ).toEqual([true]);
    for (const k of ['b12', 'a12']) {
      const p = PESSOAS.find((x) => x.chave === k)!;
      expect(String(depois[k]!.password_hash), k).toMatch(/^\$2y\$12\$/);
      expect(depois[k]!.force_password_change, k).toBe(1);
      expect(
        consultarPhp<boolean>([
          { tipo: 'passwordVerify', senha: ddmmaaaa(p.nascimento), hash: String(depois[k]!.password_hash) },
        ]),
        k,
      ).toEqual([true]);
    }
    for (const chave of SEMPRE_FORA) {
      expect(depois[chave], chave).toEqual(antes[chave]);
    }
  });

  it('opção desconhecida: código 2 e nada gravado', () => {
    expect(() => rodarScript('--aplicar-tudo')).toThrow(/Opção desconhecida: --aplicar-tudo/);
  });
});

describe('quem executa o reenvio está na lista (operador do RH vinculado a funcionário)', () => {
  it('a prévia avisa; ao confirmar, a sessão dele continua e vai à troca obrigatória (antes caía e o resultado se perdia)', async () => {
    await criarPessoa(OPERADOR);
    await conceder(amb.deps.banco.db, 'user', ids.operador!.user, 'rh', [
      'employee_access.view',
      'employee_access.manage',
    ]);
    await limparTentativas(amb.deps);
    const op = new ClientePhp(php.url);
    await op.entrar(OPERADOR.cpf, ANTIGA);

    // escopo padrão: a senha dele já é de custo 12, ele não está na lista e não há aviso
    expect((await op.get(PREVIA)).corpo).not.toContain('data-reenvio="propria-conta"');
    const pagina = await op.get(`${PREVIA}&escopo=todos`);
    expect(pagina.corpo).toContain('data-reenvio="propria-conta"');
    expect(pagina.corpo).toContain(nome(OPERADOR));
    const esperado = esperadoDaPagina(pagina.corpo)!;

    const r = await op.postar(REENVIAR, { escopo: 'todos', esperado, confirmacao: 'REENVIAR' });
    expect(r.status).toBe(302);
    // continua conectado: a página seguinte é a troca obrigatória, não a tela de login
    expect(r.corpo).toContain('Você precisa definir uma nova senha antes de continuar.');
    expect(r.corpo).toContain('a=password_save');
    expect(r.corpo).not.toContain('a=do_login');

    const [u] = await consulta(sql`SELECT password_hash, force_password_change FROM users
      WHERE id = ${ids.operador!.user}`);
    expect(u!.force_password_change).toBe(1);
    expect(
      consultarPhp<boolean>([
        { tipo: 'passwordVerify', senha: ddmmaaaa(OPERADOR.nascimento), hash: String(u!.password_hash) },
      ]),
    ).toEqual([true]);

    // define a senha nova e, de volta à aba do RH, vê o resultado do reenvio
    const troca = await op.postar('index.php?m=auth&a=password_save', {
      new_password: SENHA,
      confirm_password: SENHA,
    });
    expect(textos(troca)).toContain('success: Senha alterada com sucesso.');
    const aviso = textos(await op.get(ABA)).find((t) => t.startsWith('success: Senha padrão reenviada:'));
    expect(aviso).toMatch(/A sua conta também estava na lista: por isso o sistema pediu a sua senha nova\.$/);
    semDadosPessoais(aviso!);
  });
});

describe('regra de elegibilidade (EmployeeAccess::nascimentoValido / motivoForaDoReenvio)', () => {
  it('nascimento entre 100 e 14 anos antes de hoje; a primeira regra que vale é o motivo', () => {
    const codigo = `
      require 'scripts/_cli.php'; require 'core/bootstrap.php';
      require_once 'modules/rh/app/helpers/Autoloader.php'; Autoloader::register();
      $h = '2026-12-09';
      $datas = ['1990-05-17', '1926-12-09', '1926-12-08', '2012-12-09', '2012-12-10', '1900-01-01', '0000-00-00', '2026-02-30', '17/05/1990', '', null];
      $r = ['nasc' => array_map(fn ($d) => EmployeeAccess::nascimentoValido($d, $h), $datas)];
      $ok = ['is_admin' => 0, 'active' => 1, 'username' => '00000001910', 'cpf' => '000.000.019-10', 'status' => 'ativo',
             'senha' => 'outro', 'auth_source' => 'local', 'moodle_user_id' => null, 'anonymized_at' => null, 'birth_date' => '1990-05-17'];
      $casos = [
        $ok, ['senha' => 'custo_12'] + $ok, ['senha' => 'custo_12', 'is_admin' => 1] + $ok, ['is_admin' => 1, 'active' => 0] + $ok,
        ['username' => 'anon_7_9', 'active' => 0] + $ok, ['active' => 0] + $ok, ['status' => 'afastado'] + $ok, ['status' => 'desligado'] + $ok,
        ['senha' => 'sem_senha', 'auth_source' => 'moodle'] + $ok, ['senha' => 'sem_senha', 'moodle_user_id' => 5] + $ok,
        ['senha' => 'sem_senha'] + $ok, ['username' => 'jsilva'] + $ok, ['birth_date' => '0000-00-00'] + $ok,
      ];
      $r['padrao'] = array_map(fn ($c) => EmployeeAccess::motivoForaDoReenvio($c, false, $h), $casos);
      $r['todos'] = array_map(fn ($c) => EmployeeAccess::motivoForaDoReenvio($c, true, $h), array_slice($casos, 0, 3));
      echo json_encode($r);`;
    const saida = execFileSync(process.env.PHP_BIN ?? 'php', ['-r', codigo], {
      cwd: RAIZ,
      env: { ...process.env, UNIFICAR_DB_NAME: BANCO },
      encoding: 'utf8',
    });
    expect(JSON.parse(saida)).toEqual({
      nasc: [true, true, false, true, false, false, false, false, false, false, false],
      padrao: [
        null,
        'ja_custo_12',
        'ja_custo_12',
        'administrador',
        'conta_anonimizada',
        'conta_inativa',
        'funcionario_afastado',
        'funcionario_desligado',
        'conta_so_moodle',
        'conta_so_moodle',
        null,
        'login_diferente_do_cpf',
        'sem_nascimento_valido',
      ],
      todos: [null, null, 'administrador'],
    });
  });
});
