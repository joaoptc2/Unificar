/**
 * ROTINAS que tocam o que Conta e Administração grava, num banco SEMEADO
 * pelo scripts/ambiente-testes.php (docs/porte-administracao.md §16.2, etapa
 * Integrar). O módulo não tem rotina própria (AD121): os pedidos de
 * recuperação de senha (password_resets) e os testes de entrega (mail_tests e
 * a mensagem de teste na fila) são tratados pelas rotinas do núcleo — a fila
 * de e-mail e a limpeza. Aqui elas rodam sobre as linhas que as TELAS do app
 * gravaram, com o gesto de quem usa:
 *
 *  - pelo app (fastify.inject): "Esqueci minha senha" de três contas
 *    semeadas, de um e-mail sem conta e de uma conta desativada — com o PHP
 *    como executor da fila, o e-mail de redefinição sai NA HORA, como o
 *    forgot_send do PHP, e nada dele entra na fila (seg1-02 da correção das
 *    correções); o administrador dispara dois testes de entrega pela fila e
 *    um direto;
 *  - parte das linhas envelhecida além do prazo da limpeza;
 *  - duas cópias do mesmo banco: o `php cron.php --module=core` (o cron do
 *    PHP, com a fila, o backup agendado desligado e a limpeza) numa; as
 *    tarefas do Node (`tarefas.ts fila-email` e `tarefas.ts limpeza`, os
 *    comandos de verdade) na outra, com o mesmo SMTP de teste local.
 *
 * Comparados por id: as linhas da fila (estado, tentativas, reserva, envio),
 * o que chegou ao servidor (o corpo decodificado, a casca), os pedidos de
 * recuperação e os testes de entrega que ficaram, as notificações (nenhuma
 * nova dos dois lados, AD121) e a auditoria da limpeza.
 *
 * E a troca do executor no meio (plano §8.5): com `cron.executor = php` o
 * comando do Node não faz nada; o PHP entrega; trocado para `node`, o Node
 * não reenvia o que o PHP já entregou, entrega o que entrar depois, e um cron
 * do PHP esquecido ligado também não reenvia — cada mensagem chega uma vez.
 *
 * LGPD: os endereços das contas semeadas são lidos do banco (nenhum fica
 * escrito aqui); a saída dos comandos (o journal) não pode ter endereço,
 * assunto, nome ou link com token.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { agoraSaoPaulo } from '../../src/nucleo/datas';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { API, comSessao, entrar } from '../apoio/http';
import {
  APP_KEY_TESTE,
  BANCO_TESTE,
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  normalizarMensagemSmtp,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';

const SEMEADO = nomeDaCopia('admrot');
const COPIA_PHP = nomeDaCopia('admrot_php');
const COPIA_NODE = nomeDaCopia('admrot_node');
const COPIA_TROCA = nomeDaCopia('admrot_troca');
const BANCOS = [SEMEADO, COPIA_PHP, COPIA_NODE, COPIA_TROCA];
const SENHA_SEMEADA = 'Teste@2026';
/** Os destinos dos testes de entrega (o administrador digita; fictícios). */
const DESTINO_FILA = 'entrega.fila.adm3@example.com';
const DESTINO_DIRETO = 'entrega.direto.adm3@example.com';

let pasta: string;
let configPhp: string;
let servidor: SmtpFalso;
const abertos: Banco[] = [];
const ambientes: AmbienteTeste[] = [];

/**
 * As tarefas do Node numa cópia, esperando a vez quando a trava da tarefa
 * está com outro. GET_LOCK('unificar:tarefa:<nome>') é do SERVIDOR MariaDB,
 * não do banco: na máquina compartilhada, outra frente que roda ao mesmo
 * tempo o nucleo-tarefas.test.ts (que segura a trava de propósito) ou a
 * própria fila faz esta execução sair sem fazer nada ("já há uma execução…
 * em andamento") — a rodada da correção das correções viu isso. Uma trava
 * presa por ESTE teste continuaria ocupada e o teste falharia do mesmo jeito.
 */
async function tarefasDoNode(
  argumentos: [string],
  banco: string,
  extra?: Record<string, string>,
): Promise<Awaited<ReturnType<typeof rodarComandoDasTarefas>>> {
  const ocupada = Nucleo.MENSAGENS_NUCLEO.tarefaEmAndamento(argumentos[0]);
  for (let vez = 1; ; vez++) {
    const r = await rodarComandoDasTarefas(argumentos, banco, extra);
    if (!r.saida.includes(ocupada) || vez >= 30) return r;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
}

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'admin-rotinas-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  mkdirSync(join(pasta, 'backups', 'tmp'), { recursive: true });
  configPhp = join(pasta, 'config.php');
  // As travas, os logs e os backups do cron.php ficam na pasta do teste, nunca no repositório.
  writeFileSync(
    configPhp,
    `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};
$c['backup']['path'] = ${JSON.stringify(join(pasta, 'backups'))};
return $c;
`,
  );
  writeFileSync(
    join(pasta, 'comprovante.json'),
    JSON.stringify({ fim: agoraSaoPaulo(), snapshot: 'abcdef12' }),
  );
  servidor = await SmtpFalso.iniciar();
}, 60_000);

afterAll(async () => {
  for (const a of ambientes) await a.encerrar();
  for (const b of abertos) await b.encerrar();
  await servidor?.parar();
  for (const b of BANCOS) apagarBanco(b);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

async function linhasDe<T>(b: Banco, consulta: string): Promise<T[]> {
  const r = (await b.db.execute(sql.raw(consulta))) as unknown as [T[]];
  return r[0];
}

async function numeros(b: Banco, consulta: string): Promise<number[]> {
  return (await linhasDe<Record<string, unknown>>(b, consulta)).map((l) => Number(Object.values(l)[0]));
}

interface LinhaFila {
  id: number;
  to_email: string;
  subject: string;
  body_html: string;
  module: string | null;
  ref_type: string | null;
  is_test: number;
  status: string;
  attempts: number;
  error_code: string | null;
  delivery: string | null;
  reservado: number;
  enviado: number;
}

async function fila(b: Banco): Promise<LinhaFila[]> {
  const r = await linhasDe<LinhaFila>(
    b,
    `SELECT id, to_email, subject, body_html, module, ref_type, is_test, status, attempts, error_code,
            delivery, reserved_by IS NOT NULL AS reservado, sent_at IS NOT NULL AS enviado
       FROM mail_queue ORDER BY id`,
  );
  return r.map((l) => ({
    ...l,
    id: Number(l.id),
    is_test: Number(l.is_test),
    attempts: Number(l.attempts),
    reservado: Number(l.reservado),
    enviado: Number(l.enviado),
  }));
}

/** O que o servidor recebeu desde a última captura, normalizado (partes decodificadas). */
function capturar() {
  const r = servidor.mensagens.map((m) => ({ para: m.para, dados: normalizarMensagemSmtp(m.dados) }));
  servidor.limpar();
  return r;
}

/** `php cron.php --module=core` sem bloquear o processo (o SMTP de teste roda aqui). */
function cronDoPhp(banco: string): Promise<{ codigo: number | null; saida: string }> {
  return new Promise((ok, falha) => {
    const filho = spawn(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'cron.php'), '--module=core'], {
      cwd: RAIZ,
      env: { ...process.env, UNIFICAR_CONFIG: configPhp, UNIFICAR_DB_NAME: banco },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let saida = '';
    filho.stdout.on('data', (d: Buffer) => (saida += d.toString('utf8')));
    filho.stderr.on('data', (d: Buffer) => (saida += d.toString('utf8')));
    filho.on('error', falha);
    filho.on('close', (codigo) => ok({ codigo, saida }));
  });
}

const AMBIENTE_LIMPEZA = (dir: string) => ({
  LIMPEZA_EXIGE_BACKUP: '1',
  BACKUP_COMPROVANTE: join(pasta, 'comprovante.json'),
  BACKUP_DIR: join(dir, 'backups'),
  LIMPEZA_LOGS_DIRS: '',
});

/** Nenhum endereço, assunto, nome ou token na saída de um comando (o journal). */
function semDadoPessoal(saida: string): void {
  expect(saida).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  expect(saida).not.toMatch(/token=|[0-9a-f]{64}/);
  for (const proibido of ['Redefinição', 'Teste de entrega', 'Fictíci', 'perfil fictício']) {
    expect(saida).not.toContain(proibido);
  }
}

/** Configuração comum das cópias: SMTP de teste, backup agendado desligado, a sonda de exposição pulada. */
async function configurarCopia(b: Banco, executor: 'php' | 'node'): Promise<void> {
  await definirSettings(b.db, {
    'mail.enabled': '1',
    'mail.host': '127.0.0.1',
    'mail.port': String(servidor.porta),
    'mail.encryption': '',
    'mail.user': '',
    'mail.pass': '',
    'mail.from': 'portal@example.com',
    'mail.from_name': 'Portal Fictício',
    'mail.reply_to': '',
    'mail.ehlo': 'portal.example.com',
    'mail.timeout': '5',
    'mail.fallback_mail': '0',
    'mail.lock': null,
    'cron.executor': executor,
    'backup.schedule_enabled': '0',
    'exposicao.tentado_em': agoraSaoPaulo(),
    'cleanup.enabled': '1',
    'cleanup.password_resets_days': '7',
    'cleanup.mail_tests_days': '30',
  });
}

// ---------------------------------------------------------------------------

describe('rotinas do núcleo sobre o que a Conta e a Administração gravam (banco semeado)', () => {
  it('cron do PHP × tarefas do Node: as mesmas linhas, as mesmas mensagens, nenhuma notificação; troca do executor sem envio em dobro', async () => {
    // 1. O banco do ambiente de testes, do zero, pelo script dos testadores.
    apagarBanco(SEMEADO);
    execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), SEMEADO], {
      cwd: RAIZ,
      stdio: 'ignore',
      env: { ...process.env, UNIFICAR_DB_NAME: BANCO_TESTE },
    });
    const semeado = abrir(SEMEADO);
    // Os pedidos entram com o PHP como executor da fila (plano §8.5): o cron do
    // PHP não sabe abrir o corpo guardado, então o e-mail de redefinição sai
    // na hora, pelo envio do núcleo, e o link nunca vai para a fila (seg1-02
    // da correção das correções). As cópias vêm depois, com o executor Node.
    await configurarCopia(semeado, 'php');
    const emails = await linhasDe<{ username: string; email: string; active: number }>(
      semeado,
      `SELECT username, email, active FROM users
        WHERE username IN ('teste.rh', 'teste.qualidade', 'teste.planejamento', '00000000949') ORDER BY username`,
    );
    const ativos = emails.filter((e) => Number(e.active) === 1).map((e) => e.email);
    const desativada = emails.find((e) => Number(e.active) === 0)?.email;
    expect(ativos).toHaveLength(3);
    const notificacoesAntes = await numeros(semeado, 'SELECT id FROM notifications ORDER BY id');

    // 2. Os gestos no app, sobre o banco semeado.
    const amb = await montarAmbiente({ extra: { DB_NAME: SEMEADO } });
    ambientes.push(amb);
    const pedidos = [...ativos, 'ninguem.semconta.adm3@example.com', ...(desativada ? [desativada] : [])];
    for (const email of pedidos) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${API}/auth/recuperar-senha`,
        payload: { email },
      });
      expect(r.statusCode).toBe(200);
    }
    // O trabalho roda depois da resposta: os três e-mails (só as contas ativas
    // com senha local) chegam ao SMTP sem rodada de fila nenhuma.
    await expect.poll(() => servidor.mensagens.length, { timeout: 15_000 }).toBe(3);
    await new Promise((ok) => setTimeout(ok, 100)); // o QUIT do último envio
    const recuperacoes = capturar();
    expect(recuperacoes.map((m) => m.para).sort()).toEqual([...ativos].sort());
    for (const m of recuperacoes)
      expect(m.dados).toMatch(/index\.php\?m=auth&(amp;)?a=reset&(amp;)?token=[0-9a-f]{64}/);
    expect((await numeros(semeado, 'SELECT COUNT(*) FROM password_resets'))[0]).toBe(3);
    // Nada da redefinição na fila; nenhuma linha dela com um link de redefinição.
    expect(
      (await numeros(semeado, "SELECT COUNT(*) FROM mail_queue WHERE ref_type = 'password_reset'"))[0],
    ).toBe(0);
    for (const l of await fila(semeado)) expect(l.body_html).not.toMatch(/token=[0-9a-f]{64}/);

    const { sessao } = await entrar(amb.app, 'admin', SENHA_SEMEADA);
    expect(sessao).not.toBeNull();
    for (const [para, caminho] of [
      [DESTINO_FILA, 'queue'],
      [DESTINO_FILA, 'queue'],
      [DESTINO_DIRETO, 'smtp'],
    ] as const) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${API}/admin/email/teste`,
        payload: { para, caminho },
        ...comSessao(sessao!),
      });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json<{ ok: boolean }>().ok).toBe(true);
    }
    // O teste direto já chegou ao servidor (não passa pela fila nem pelas rotinas).
    expect(capturar().map((m) => m.para)).toEqual([DESTINO_DIRETO]);
    await amb.encerrar();
    ambientes.pop();

    // 3. Parte das linhas além do prazo da limpeza (7 dias os pedidos, 30 os testes).
    await semeado.db.execute(sql`UPDATE password_resets SET created_at = NOW() - INTERVAL 8 DAY,
                                   expires_at = NOW() - INTERVAL 8 DAY ORDER BY id LIMIT 1`);
    await semeado.db.execute(
      sql`UPDATE mail_tests SET created_at = NOW() - INTERVAL 31 DAY ORDER BY id LIMIT 1`,
    );
    const resetsAntes = await numeros(semeado, 'SELECT id FROM password_resets ORDER BY id');
    const testesAntes = await numeros(semeado, 'SELECT id FROM mail_tests ORDER BY id');
    const filaAntes = await fila(semeado);
    expect(filaAntes.filter((l) => l.status === 'pending')).toHaveLength(2); // os 2 testes pela fila
    expect(filaAntes.filter((l) => l.is_test === 1).map((l) => l.ref_type)).toEqual([
      'mail_test',
      'mail_test',
    ]);

    // Nenhuma linha da fila com o link de redefinição (seg1-02).
    for (const l of filaAntes) expect(l.body_html).not.toMatch(/token=[0-9a-f]{64}/);
    await definirSettings(semeado.db, { 'cron.executor': 'node' });
    copiarBanco(COPIA_PHP, SEMEADO);
    copiarBanco(COPIA_NODE, SEMEADO);
    copiarBanco(COPIA_TROCA, SEMEADO);
    const bPhp = abrir(COPIA_PHP);
    const bNode = abrir(COPIA_NODE);
    const bTroca = abrir(COPIA_TROCA);
    await configurarCopia(bPhp, 'php');

    // 4. O cron do PHP numa cópia; as tarefas do Node na outra.
    const php = await cronDoPhp(COPIA_PHP);
    await new Promise((ok) => setTimeout(ok, 100)); // o QUIT do último envio
    const doPhp = capturar();
    expect(php.codigo, php.saida).toBe(0);
    expect(php.saida).toContain('[core] e-mails: 2 enviado(s), 0 falha(s), 0 reagendado(s), 0 retida(s)');
    semDadoPessoal(php.saida);

    const filaNode = await tarefasDoNode(['fila-email'], COPIA_NODE);
    await new Promise((ok) => setTimeout(ok, 100));
    const limpezaNode = await tarefasDoNode(['limpeza'], COPIA_NODE, AMBIENTE_LIMPEZA(join(pasta, 'node')));
    const doNode = capturar();
    expect(filaNode.codigo, filaNode.saida).toBe(0);
    expect(filaNode.saida).toContain('fila-email: 2 enviado(s), 0 falha(s), 0 reagendado(s), 0 retida(s)');
    expect(limpezaNode.codigo, limpezaNode.saida).toBe(0);
    semDadoPessoal(filaNode.saida);
    semDadoPessoal(limpezaNode.saida);

    // As mesmas linhas da fila, por id; as mesmas mensagens no servidor (a casca decodificada).
    const lPhp = await fila(bPhp);
    expect(await fila(bNode)).toEqual(lPhp);
    expect(lPhp.filter((l) => l.status === 'sent').map((l) => l.id)).toEqual(
      filaAntes.filter((l) => l.status === 'pending').map((l) => l.id),
    );
    expect(doNode).toEqual(doPhp);
    expect(doPhp.map((m) => m.para)).toEqual([DESTINO_FILA, DESTINO_FILA]);

    // A limpeza: os mesmos pedidos e testes apagados (os velhos), os mesmos que ficaram.
    const resetsPhp = await numeros(bPhp, 'SELECT id FROM password_resets ORDER BY id');
    const testesPhp = await numeros(bPhp, 'SELECT id FROM mail_tests ORDER BY id');
    expect(await numeros(bNode, 'SELECT id FROM password_resets ORDER BY id')).toEqual(resetsPhp);
    expect(await numeros(bNode, 'SELECT id FROM mail_tests ORDER BY id')).toEqual(testesPhp);
    expect(resetsPhp).toEqual(resetsAntes.slice(1));
    expect(testesPhp).toEqual(testesAntes.slice(1));
    // Nenhuma notificação nova (AD121), dos dois lados; a limpeza auditada nos dois.
    expect(await numeros(bPhp, 'SELECT id FROM notifications ORDER BY id')).toEqual(notificacoesAntes);
    expect(await numeros(bNode, 'SELECT id FROM notifications ORDER BY id')).toEqual(notificacoesAntes);
    for (const b of [bPhp, bNode]) {
      expect((await numeros(b, "SELECT COUNT(*) FROM audit_log WHERE action = 'cleanup.run'"))[0]).toBe(1);
    }

    // 5. A troca do executor no meio (§8.5), na terceira cópia.
    await configurarCopia(bTroca, 'php');
    const recusado = await rodarComandoDasTarefas(['fila-email'], COPIA_TROCA);
    expect(recusado.codigo, recusado.saida).toBe(0);
    expect(recusado.saida).toContain('executor é o PHP');
    expect(capturar()).toEqual([]);
    expect(await fila(bTroca)).toEqual(filaAntes);

    const r1 = await cronDoPhp(COPIA_TROCA);
    await new Promise((ok) => setTimeout(ok, 100));
    expect(r1.codigo, r1.saida).toBe(0);
    const entregues = capturar();
    expect(entregues).toHaveLength(2);

    await definirSettings(bTroca.db, { 'cron.executor': 'node' });
    const r2 = await tarefasDoNode(['fila-email'], COPIA_TROCA);
    expect(r2.codigo, r2.saida).toBe(0);
    expect(r2.saida).toContain('fila-email: 0 enviado(s)');
    expect(capturar()).toEqual([]);

    // Um pedido novo depois da troca: o Node entrega uma vez; o cron do PHP esquecido não reenvia.
    // Com o Node como executor, a fila guarda o corpo sem o token em claro
    // (seg1-02); a API e as tarefas leem a mesma APP_KEY, como na produção.
    const ambTroca = await montarAmbiente({ extra: { DB_NAME: COPIA_TROCA, APP_KEY: APP_KEY_TESTE } });
    ambientes.push(ambTroca);
    const novo = await ambTroca.app.inject({
      method: 'POST',
      url: `${API}/auth/recuperar-senha`,
      payload: { email: ativos[1] },
    });
    expect(novo.statusCode).toBe(200);
    await ambTroca.encerrar();
    ambientes.pop();
    const pendentes = (await fila(bTroca)).filter((l) => l.status === 'pending');
    expect(pendentes).toHaveLength(1);
    expect(pendentes[0]!.body_html).not.toMatch(/[0-9a-f]{64}/);
    const r3 = await tarefasDoNode(['fila-email'], COPIA_TROCA);
    await new Promise((ok) => setTimeout(ok, 100));
    expect(r3.saida).toContain('fila-email: 1 enviado(s)');
    const r4 = await cronDoPhp(COPIA_TROCA);
    await new Promise((ok) => setTimeout(ok, 100));
    expect(r4.saida).toContain('[core] e-mails: 0 enviado(s)');
    const depois = capturar();
    expect(depois.map((m) => m.para)).toEqual([ativos[1]]);
    // Cada linha da fila foi entregue uma vez só, somando os dois executores.
    const total = [...entregues, ...depois].map((m) => m.para).sort();
    const linhasEnviadas = (await fila(bTroca))
      .filter((l) => l.status === 'sent')
      .map((l) => l.to_email)
      .sort();
    expect(total).toEqual(linhasEnviadas);
    for (const s of [r1.saida, r2.saida, r3.saida, r4.saida]) semDadoPessoal(s);
  }, 300_000);
});
