/**
 * Apoio dos e2e da Conta e da Administração (docs/porte-administracao.md):
 *
 * - o código TOTP calculado no teste (RFC 6238, como o aplicativo
 *   autenticador calcula a partir da chave mostrada na tela);
 * - o IMAP de teste do repositório (scripts/imap_falso.py), com usuário e
 *   senha fictícios trocados na carga, como no teste de integração da API;
 * - o estado do backup que a tela de Backup lê (BACKUP_ESTADO da API do e2e);
 * - o cache do aviso de migrações pendentes no Redis da API: só a chave do
 *   prefixo deste e2e (E2E_REDIS_PREFIX, playwright.config.ts);
 * - a senha das contas do e2e devolvida à do admin do banco local, depois de
 *   um teste que a troca pela tela;
 * - a espera do foco no título depois de navegar, antes de digitar.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import type { abrirBanco } from './banco';
import { RAIZ_PHP } from './php';
import { RAIZ_PUBLICA_E2E } from './uploads';

type Pool = ReturnType<typeof abrirBanco>['pool'];

/** O estado.json do backup que a API do e2e lê (um por porta, como a raiz do PHP). */
export const BACKUP_ESTADO_E2E = join(RAIZ_PUBLICA_E2E, 'storage', 'backup-estado-e2e.json');
/** As migrações do repositório (MIGRACOES_DIR da API do e2e). */
export const MIGRACOES_E2E = resolve(RAIZ_PHP, 'sql/migrations');

const ALFABETO_BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** O passo TOTP de agora (30 s). */
export function passoAtual(): number {
  return Math.floor(Date.now() / 30_000);
}

/** O código de 6 dígitos da chave (base32) no passo dado. */
export function codigoTotp(chave: string, passo: number): string {
  let bits = '';
  for (const c of chave.toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    bits += ALFABETO_BASE32.indexOf(c).toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const h = createHmac('sha1', Buffer.from(bytes)).update(contador).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Espera o relógio chegar ao passo dado (no máximo um passo inteiro). */
export async function esperarPasso(passo: number): Promise<void> {
  while (passoAtual() < passo) await new Promise((ok) => setTimeout(ok, 500));
}

export const CAIXA_IMAP = { usuario: 'caixa@example.com', senha: 'senha-de-teste' } as const;

/**
 * Sobe o imap_falso.py em 127.0.0.1 com as credenciais fictícias, numa porta
 * livre escolhida pelo sistema (porta 0; rev3-11: uma porta fixa colidia com
 * a de outra frente rodando ao mesmo tempo). Devolve o processo e a porta.
 */
export async function subirImapFalso(): Promise<{ processo: ChildProcess; porta: number }> {
  const imap = spawn(
    process.env.PYTHON_BIN ?? 'python3',
    [
      '-I',
      '-B',
      '-c',
      'import importlib.util,sys\n' +
        's=importlib.util.spec_from_file_location("f", sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m)\n' +
        `m.USUARIO=${JSON.stringify(CAIXA_IMAP.usuario)}; m.SENHA=${JSON.stringify(CAIXA_IMAP.senha)}\n` +
        'srv=m.Servidor(("127.0.0.1", 0), m.Sessao); print("pronto", srv.server_address[1], flush=True); srv.serve_forever()',
      resolve(RAIZ_PHP, 'scripts/imap_falso.py'),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const porta = await new Promise<number>((ok, falha) => {
    let saida = '';
    imap.stdout.on('data', (d: Buffer) => {
      saida += d.toString();
      const m = /pronto (\d+)/.exec(saida);
      if (m) ok(Number(m[1]));
    });
    imap.once('exit', (c) => falha(new Error(`imap_falso saiu com ${c}`)));
  });
  return { processo: imap, porta };
}

/** Grava (ou apaga, com null) o estado.json do backup que a tela lê. */
export function gravarEstadoDoBackup(estado: unknown): void {
  if (estado === null) rmSync(BACKUP_ESTADO_E2E, { force: true });
  else writeFileSync(BACKUP_ESTADO_E2E, JSON.stringify(estado));
}

/** Esquece o número de migrações pendentes guardado pela API (5 min no Redis). */
export function esquecerAvisoDeMigracoes(): void {
  const prefixo = process.env.E2E_REDIS_PREFIX;
  if (!prefixo) throw new Error('E2E_REDIS_PREFIX ausente: o playwright.config.ts o define.');
  execFileSync(process.env.REDIS_CLI ?? 'redis-cli', [
    '-u',
    process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
    'DEL',
    `${prefixo}migracoes:pendentes`,
  ]);
}

/** Devolve à conta a senha do e2e (o hash do admin do banco local) e desliga o 2FA. */
export async function restaurarConta(pool: Pool, usuario: string): Promise<void> {
  await pool.query(
    `UPDATE users u JOIN users a ON a.username = 'admin'
        SET u.password_hash = a.password_hash, u.two_factor_enabled = 0, u.two_factor_secret = NULL,
            u.force_password_change = 0, u.active = 1
      WHERE u.username = ?`,
    [usuario],
  );
}

/** O id de uma conta pelo usuário. */
export async function idDoUsuario(pool: Pool, usuario: string): Promise<number> {
  const [linhas] = (await pool.query('SELECT id FROM users WHERE username = ?', [usuario])) as unknown as [
    { id: number }[],
  ];
  const id = linhas[0]?.id;
  if (!id) throw new Error(`conta ${usuario} ausente`);
  return id;
}

/**
 * Depois de uma navegação, o Shell leva o foco ao título da tela assim que ele
 * aparece (web-18; procura o <h1> a cada 50 ms). A pessoa começa a digitar
 * depois disso; o teste espera o mesmo. Sem esta espera, o pressSequentially
 * do teste, mais rápido que qualquer pessoa, digitava a 1ª letra no campo e o
 * resto ia para o título (o "T" no lugar do nome, com a máquina carregada).
 */
export async function esperarTituloFocado(page: Page): Promise<void> {
  await expect(page.locator('#portal-conteudo h1').first()).toBeFocused();
}
/** Prefixo das contas criadas pela tela nos e2e da Administração. */
export const PREFIXO_CONTA_TELA = 'e2e_tela_';

/**
 * Apaga só o que o e2e do E-mail cria: as configurações de e-mail gravadas
 * pela tela (mail.*), os testes de entrega e as mensagens da fila endereçadas
 * às caixas fictícias desses testes. É o que o afterAll dele pode apagar com
 * outros arquivos rodando ao lado: as contas "e2e_tela_*" e os grupos
 * "E2E ..." são de testes de outros arquivos (usuários, sistema) que podem
 * estar no meio, no outro worker.
 */
export async function limparEmailDaAdministracao(pool: Pool): Promise<void> {
  await pool.query("DELETE FROM settings WHERE setting_key LIKE 'mail.%'");
  await pool.query('DELETE FROM mail_tests');
  await pool.query("DELETE FROM mail_queue WHERE to_email LIKE '%.e2e@example.com'");
}

/**
 * Apaga o que os e2e da Administração criaram pela tela: as contas
 * "e2e_tela_*" e os grupos "E2E ..." (com as concessões e os vínculos), e o
 * que o e2e do E-mail grava (limparEmailDaAdministracao). Só antes de tudo
 * (preparar.ts), nunca no afterAll de um arquivo.
 */
export async function limparAdministracao(pool: Pool): Promise<void> {
  await pool.query(
    `DELETE g FROM permission_grants g JOIN users u ON g.subject_type = 'user' AND g.subject_id = u.id
      WHERE u.username LIKE ?`,
    [`${PREFIXO_CONTA_TELA}%`],
  );
  await pool.query('DELETE FROM users WHERE username LIKE ?', [`${PREFIXO_CONTA_TELA}%`]);
  await pool.query(
    `DELETE g FROM permission_grants g JOIN user_groups ug ON g.subject_type = 'group' AND g.subject_id = ug.id
      WHERE ug.name LIKE 'E2E %'`,
  );
  await pool.query("DELETE FROM user_groups WHERE name LIKE 'E2E %'");
  await limparEmailDaAdministracao(pool);
}
