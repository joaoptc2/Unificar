/**
 * Teste de entrega (AD69–AD74) e teste de recebimento sem o ciclo
 * (AD84–AD89) NOS DOIS LADOS (docs/porte-administracao.md §7.1; pendência
 * da revisão 1, fid1-04): o PHP de verdade (php -S, login do administrador,
 * os formulários com o token CSRF) e o app novo (inject), contra o MESMO
 * SMTP de teste, o MESMO scripts/imap_falso.py e o mesmo banco.
 *
 * Entrega direta: uma mensagem de cada lado, iguais depois de normalizadas
 * (Date, Message-ID, fronteira, partes decodificadas e o horário "Enviado
 * em"), menos o IP de quem pediu, que o app não põe no corpo (XA19); a mesma
 * linha em mail_tests (destino, caminho, resultado, código, quem pediu e as
 * etapas) e a auditoria mail.test na mesma linha, com os detalhes sem o
 * endereço no app (XA18, PDA15). Pela fila: o mesmo enfileiramento de teste
 * (assunto, destino, módulo, is_test, corpo) e a linha fechada com o
 * queue_id. Destino inválido: o mesmo texto, nenhuma linha.
 *
 * Recebimento (só abrir a caixa): sucesso com o mesmo total; senha errada e
 * protocolo errado com o mesmo código e o mesmo texto. O PHP responde 500 no
 * fim de cada teste de caixa (PDA22) depois de guardar o resultado na sessão;
 * a aba seguinte mostra o resultado, como veria quem recarregasse a página.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Administracao } from '@unificar/shared';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import {
  apagarSettings,
  APP_KEY_TESTE,
  BANCO_TESTE,
  definirSettings,
  normalizarMensagemSmtp,
} from '../apoio/nucleo';
import { CONFIG_PHP, ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const P = 'adm3ent_';
const SENHA = 'Senha@Ficticia1';
const NOME = 'Admin Ficticio';
/** A porta do imap_falso.py: livre, escolhida pelo sistema na partida. */
let portaImap = 0;
let amb: AmbienteTeste;
let php: ServidorPhp;
let cli: ClientePhp;
let admin: Sessao;
let smtp: SmtpFalso;
let imap: ChildProcess;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}
const db = () => amb.deps.banco.db;
const des = (t: string) =>
  t
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&');

/** O bloco mail do config.php dos testes, lido pelo próprio PHP: a camada do arquivo igual dos dois lados. */
function arquivoDeEmail(): Record<string, string> {
  const m = JSON.parse(
    execFileSync(
      process.env.PHP_BIN ?? 'php',
      ['-r', 'echo json_encode((require $argv[1])["mail"]);', '--', CONFIG_PHP],
      { encoding: 'utf8', env: { ...process.env, UNIFICAR_DB_NAME: BANCO_TESTE } },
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

/**
 * A mensagem comparável: normalizada, sem o horário do envio e sem o IP de
 * quem pediu, que só o PHP põe no corpo (XA19: "Solicitado por <nome> (<ip>)").
 */
function comparavel(dados: string): string {
  return normalizarMensagemSmtp(dados)
    .replace(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}/g, 'DD/MM/AAAA HH:MM:SS')
    .split(`${NOME} (127.0.0.1)`)
    .join(NOME);
}

type LinhaTeste = {
  id: number;
  user_id: number | null;
  user_name: string | null;
  to_email: string;
  path: string;
  result: string;
  error_code: string | null;
  error_message: string | null;
  steps: string | null;
  queue_id: number | null;
};
async function testes(desde: number): Promise<LinhaTeste[]> {
  return linhas<LinhaTeste>(
    await db().execute(sql`
      SELECT id, user_id, user_name, to_email, path, result, error_code, error_message, steps, queue_id
        FROM mail_tests WHERE id > ${desde} ORDER BY id`),
  );
}
async function ultimoTeste(): Promise<number> {
  const [l] = linhas<{ m: number | null }>(await db().execute(sql`SELECT MAX(id) AS m FROM mail_tests`));
  return Number(l?.m ?? 0);
}
/** O que deve ser igual numa linha de mail_tests (as etapas: as mesmas, sem os tempos). */
function essencial(l: LinhaTeste) {
  const etapas = l.steps ? Object.keys(JSON.parse(l.steps) as Record<string, unknown>) : null;
  return {
    user_id: l.user_id,
    user_name: l.user_name,
    to_email: l.to_email,
    path: l.path,
    result: l.result,
    error_code: l.error_code ?? '',
    error_message: l.error_message ?? '',
    etapas,
    naFila: l.queue_id !== null,
  };
}
async function auditoriaDoTeste(id: number) {
  return linhas<{ action: string; entity: string; module: string | null; details: string | null }>(
    await db().execute(sql`
      SELECT action, entity, module, details FROM audit_log
       WHERE action = 'mail.test' AND entity_id = ${String(id)} ORDER BY id`),
  );
}

async function configurarEnvio(): Promise<void> {
  await apagarSettings(db(), 'mail.');
  await definirSettings(db(), {
    'mail.enabled': '0', // o teste de entrega liga o envio à força, nos dois lados
    'mail.host': '127.0.0.1',
    'mail.port': String(smtp.porta),
    'mail.encryption': 'none',
    'mail.user': '',
    'mail.from': 'portal@example.com',
  });
}

beforeAll(async () => {
  smtp = await SmtpFalso.iniciar({ auth: '' });
  // A mesma chave da cifra dos dois lados: a senha da caixa gravada pelo app abre no PHP.
  amb = await montarAmbiente({ extra: { ...arquivoDeEmail(), APP_KEY: APP_KEY_TESTE } });
  await limparFixtures(db(), P);
  await apagarSettings(db(), 'mail.', 'mail.layout.', 'mail.inbox.');
  await db().execute(sql`DELETE FROM mail_tests`);
  php = await ServidorPhp.iniciar(BANCO_TESTE, {}, { sessoesProprias: true });
  await criarUsuario(db(), {
    username: `${P}admin`,
    senha: SENHA,
    admin: true,
    email: `${P}admin@example.com`,
    nome: NOME,
  });
  await limparTentativas(amb.deps);
  admin = (await entrar(amb.app, `${P}admin`, SENHA)).sessao!;
  cli = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cli.entrar(`${P}admin`, SENHA);
  // O IMAP de teste do repositório, com credenciais fictícias trocadas na carga.
  imap = spawn(
    'python3',
    [
      '-I',
      '-c',
      'import importlib.util,sys\n' +
        's=importlib.util.spec_from_file_location("f", sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m)\n' +
        'm.USUARIO="caixa@example.com"; m.SENHA="senha-de-teste"\n' +
        'srv=m.Servidor(("127.0.0.1", 0), m.Sessao); print("pronto", srv.server_address[1], flush=True); srv.serve_forever()',
      resolve(RAIZ, 'scripts/imap_falso.py'),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  await new Promise<void>((ok, falha) => {
    imap.stdout!.on('data', (d: Buffer) => {
      const m = /pronto (\d+)/.exec(d.toString());
      if (m) {
        portaImap = Number(m[1]);
        ok();
      }
    });
    imap.once('exit', (c) => falha(new Error(`imap_falso saiu com ${c}`)));
  });
}, 60_000);

afterAll(async () => {
  imap?.kill();
  await apagarSettings(db(), 'mail.');
  await db().execute(sql`DELETE FROM mail_tests`);
  await db().execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
  await db().execute(
    sql`DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(db(), P);
  await limparTentativas(amb.deps);
  await php?.parar();
  await amb?.encerrar();
  await smtp?.parar();
});

const entregaNoPhp = (para: string, caminho: string) =>
  cli.postar('index.php?m=admin&a=mail_test', { to: para, path: caminho });
const entregaNoNode = (para: string, caminho: string) =>
  amb.app.inject({
    method: 'POST',
    url: `${API}/admin/email/teste`,
    ...comSessao(admin),
    payload: { para, caminho },
  });

describe('teste de entrega: PHP × app (AD69–AD74; XA18, XA19)', () => {
  it('direto pelo SMTP: a mesma mensagem (menos o IP), a mesma linha em mail_tests e a auditoria na linha', async () => {
    await configurarEnvio();
    const para = `${P}destino@example.com`;
    smtp.limpar();
    let marco = await ultimoTeste();
    await entregaNoPhp(para, 'smtp');
    const [lPhp] = await testes(marco);
    expect(smtp.mensagens).toHaveLength(1);
    const doPhp = smtp.mensagens.map((m) => ({ ...m, dados: comparavel(m.dados) }));
    // O corpo do PHP leva o IP de quem pediu (XA19); o do app, não.
    expect(smtp.mensagens[0]!.dados).toContain('127.0.0.1');
    smtp.limpar();
    marco = await ultimoTeste();
    const rn = await entregaNoNode(para, 'smtp');
    expect(rn.json()).toMatchObject({ ok: true, codigo: null });
    const [lNode] = await testes(marco);
    expect(smtp.mensagens).toHaveLength(1);
    expect(smtp.mensagens[0]!.dados).not.toContain('127.0.0.1');
    const doNode = smtp.mensagens.map((m) => ({ ...m, dados: comparavel(m.dados) }));
    expect(doNode).toEqual(doPhp);
    expect(doNode[0]!.dados).toContain('Teste de entrega de e-mail');

    expect(lPhp && lNode).toBeTruthy();
    expect(essencial(lNode!)).toEqual(essencial(lPhp!));
    expect(essencial(lPhp!)).toMatchObject({ result: 'ok', path: 'smtp', to_email: para, user_name: NOME });

    const aPhp = await auditoriaDoTeste(lPhp!.id);
    const aNode = await auditoriaDoTeste(lNode!.id);
    expect(aNode.map(({ details: _d, ...r }) => r)).toEqual(aPhp.map(({ details: _d, ...r }) => r));
    // XA18/PDA15: o PHP guarda o endereço nos detalhes; o app só o resultado.
    expect(aPhp[0]!.details).toContain(para);
    expect(aNode[0]!.details).toBe('{"resultado":"aceito"}');
  }, 40_000);

  it('pela fila: o mesmo enfileiramento de teste e a linha fechada com o queue_id', async () => {
    await configurarEnvio();
    const para = `${P}fila@example.com`;
    const fila = async (id: number) =>
      linhas<Record<string, unknown>>(
        await db().execute(sql`
          SELECT to_email, subject, body_html, module, ref_type, status, is_test FROM mail_queue WHERE id = ${id}`),
      )[0]!;
    let marco = await ultimoTeste();
    await entregaNoPhp(para, 'queue');
    const [lPhp] = await testes(marco);
    marco = await ultimoTeste();
    await entregaNoNode(para, 'queue');
    const [lNode] = await testes(marco);
    expect(essencial(lNode!)).toEqual(essencial(lPhp!));
    expect(essencial(lPhp!)).toMatchObject({ result: 'ok', path: 'queue', naFila: true });
    const qPhp = await fila(Number(lPhp!.queue_id));
    const qNode = await fila(Number(lNode!.queue_id));
    const semVariaveis = (q: Record<string, unknown>) => ({
      ...q,
      body_html: String(q.body_html)
        .replace(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}/g, 'DD/MM/AAAA HH:MM:SS')
        .split(`${NOME} (127.0.0.1)`)
        .join(NOME),
    });
    expect(semVariaveis(qNode)).toEqual(semVariaveis(qPhp));
    expect(qPhp).toMatchObject({ to_email: para, module: 'core', status: 'pending', is_test: 1 });
  }, 40_000);

  it('destino inválido: o mesmo texto dos dois lados e nenhuma linha', async () => {
    const marco = await ultimoTeste();
    const rp = await entregaNoPhp('nao-e-email', 'smtp');
    const aba = await cli.get('index.php?m=admin&a=mail&tab=test');
    expect(rp.avisos.map((a) => a.texto).concat(aba.avisos.map((a) => a.texto))).toContain(
      M.enderecoDestinoInvalido,
    );
    const rn = (await entregaNoNode('nao-e-email', 'smtp')).json();
    expect(rn).toMatchObject({ ok: false, codigo: 'ENDERECO_INVALIDO', mensagem: M.enderecoDestinoInvalido });
    expect(await testes(marco)).toEqual([]);
  }, 30_000);
});

/** O resultado da aba Recebimento do PHP: título, código e texto, ou o total. */
function resultadoDaCaixa(
  html: string,
): { ok: boolean; codigo?: string; mensagem?: string; total?: number } | null {
  const falha = /<p class="mb-1"><strong>([^<]*)<\/strong> — ([^<]*)<\/p>/.exec(html);
  if (falha) return { ok: false, codigo: des(falha[1]!), mensagem: des(falha[2]!) };
  const total = /(\d+) mensagem\(ns\) na caixa\./.exec(html);
  if (total && html.includes('Caixa acessada com sucesso')) return { ok: true, total: Number(total[1]) };
  return null;
}

describe('teste de recebimento (só abrir a caixa): PHP × app contra o imap_falso.py (AD84–AD89)', () => {
  const configurar = async (valores: Record<string, string>, senha: string) => {
    const r = await amb.app.inject({
      method: 'PUT',
      url: `${API}/admin/email/recebimento`,
      ...comSessao(admin),
      payload: {
        valores: {
          protocol: 'imap',
          host: '127.0.0.1',
          security: 'none',
          port: String(portaImap),
          user: 'caixa@example.com',
          mailbox: 'INBOX',
          timeout: '3',
          ...valores,
        },
        senha,
      },
    });
    expect(r.json().mensagem).toBe(M.caixaSalva);
  };
  const caixaNoPhp = async () => {
    // PDA22: o PHP termina em 500 depois de guardar o resultado na sessão.
    await cli.postar('index.php?m=admin&a=mail_inbox_test', { ciclo: '' });
    return resultadoDaCaixa((await cli.get('index.php?m=admin&a=mail&tab=inbox')).corpo);
  };
  const caixaNoNode = async () => {
    const r = (
      await amb.app.inject({
        method: 'POST',
        url: `${API}/admin/email/recebimento/teste`,
        ...comSessao(admin),
        payload: { ciclo: false },
      })
    ).json();
    return r.ok
      ? { ok: true, total: r.total as number }
      : { ok: false, codigo: r.codigo, mensagem: r.mensagem };
  };

  it('sucesso: o mesmo total; senha errada e protocolo errado: o mesmo código e o mesmo texto', async () => {
    await configurar({}, 'senha-de-teste');
    const okPhp = await caixaNoPhp();
    expect(okPhp).toMatchObject({ ok: true });
    expect(okPhp!.total).toBeGreaterThan(0);
    expect(await caixaNoNode()).toEqual(okPhp);

    await configurar({}, 'senha-errada');
    const autPhp = await caixaNoPhp();
    expect(autPhp).toMatchObject({ ok: false, codigo: 'AUTENTICACAO' });
    expect(await caixaNoNode()).toEqual(autPhp);

    await configurar({ protocol: 'pop3' }, 'senha-de-teste');
    const popPhp = await caixaNoPhp();
    expect(popPhp?.ok).toBe(false);
    expect(await caixaNoNode()).toEqual(popPhp);
  }, 60_000);
});
