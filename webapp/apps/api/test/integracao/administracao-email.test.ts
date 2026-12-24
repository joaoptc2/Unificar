/**
 * Administração > E-mail (docs/porte-administracao.md AD65–AD92; §7.2):
 *
 *  - configuração: normalização, senha cifrada, origem por campo,
 *    "devolver ao arquivo", a trava MAIL_LOCK (DA5);
 *  - a trava de rede (XA17): 127.0.0.1, 169.254.169.254 e 10.0.0.5 recusados;
 *    com EMAIL_REDES_PERMITIDAS=10.0.0.0/8, o 10.0.0.5 aceito; loopback
 *    nunca;
 *  - teste de entrega com o SMTP de teste: a linha antes do envio, o corpo
 *    sem o IP (XA19), a auditoria sem o endereço (XA18), o limite de 12 por
 *    hora somando todos (PDA19), o histórico e o detalhe;
 *  - fila: processar com a trava da tarefa (409 com ela ocupada, XA20),
 *    reenfileirar, a contagem das canceladas pela restauração (AD112);
 *  - layout: gravação, aviso de contraste e a prévia com a CSP de XA23;
 *  - recebimento contra o scripts/imap_falso.py: sucesso, credencial errada,
 *    caixa inexistente, tempo esgotado e a resposta sem De/Assunto (XA22).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Administracao } from '@unificar/shared';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { APP_KEY_TESTE, apagarSettings } from '../apoio/nucleo';
import { RAIZ } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';
import { pegarTrava, soltarTrava } from '../../src/nucleo/tarefas/executor';
import { processarFila } from '../../src/nucleo/email/fila';
import { conferidorDeDestino, ipPermitido } from '../../src/nucleo/email/redeSegura';
import { listaDeIpsIsentos } from '../../src/nucleo/ipsIsentos';
import { configDeTeste } from '../apoio/ambiente';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
const P = 'adm3mail_';
const SENHA = 'Senha@Ficticia1';
// Portas escolhidas pelo sistema ao subir (porta 0): uma porta fixa colidia
// com a de outra frente rodando ao mesmo tempo na máquina (rev3-11).
let PORTA_IMAP = 0;
let PORTA_MUDA = 0;
let amb: AmbienteTeste;
let admin: Sessao;
let smtp: SmtpFalso;
let imap: ChildProcess;
let mudo: Server;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

beforeAll(async () => {
  smtp = await SmtpFalso.iniciar({ auth: '' });
  amb = await montarAmbiente({ extra: { APP_KEY: APP_KEY_TESTE } });
  const { db } = amb.deps.banco;
  await limparFixtures(db, P);
  await apagarSettings(db, 'mail.');
  await db.execute(sql`DELETE FROM mail_tests`);
  await criarUsuario(db, {
    username: `${P}admin`,
    senha: SENHA,
    admin: true,
    email: `${P}admin@example.com`,
    nome: 'Admin Ficticio',
  });
  admin = (await entrar(amb.app, `${P}admin`, SENHA)).sessao!;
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
  PORTA_IMAP = await new Promise<number>((ok, falha) => {
    let saida = '';
    imap.stdout!.on('data', (d: Buffer) => {
      saida += d.toString();
      const m = /pronto (\d+)/.exec(saida);
      if (m) ok(Number(m[1]));
    });
    imap.once('exit', (c) => falha(new Error(`imap_falso saiu com ${c}`)));
  });
  // Porta que aceita e cala (tempo esgotado).
  mudo = createServer(() => undefined);
  await new Promise<void>((ok) => mudo.listen(0, '127.0.0.1', ok));
  PORTA_MUDA = (mudo.address() as AddressInfo).port;
});

afterAll(async () => {
  const { db } = amb.deps.banco;
  await apagarSettings(db, 'mail.');
  await db.execute(sql`DELETE FROM mail_tests`);
  await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`} OR to_email LIKE 'caixa@%'`);
  await db.execute(
    sql`DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
  await smtp.parar();
  imap.kill();
  await new Promise((ok) => mudo.close(ok));
});

const put = (url: string, payload: object) =>
  amb.app.inject({ method: 'PUT', url: `${API}${url}`, ...comSessao(admin), payload });
const post = (url: string, payload?: object) =>
  amb.app.inject({
    method: 'POST',
    url: `${API}${url}`,
    ...comSessao(admin),
    ...(payload ? { payload } : {}),
  });
const get = (url: string) => amb.app.inject({ method: 'GET', url: `${API}${url}`, ...comSessao(admin) });
/** O pedido do quadro da tela num navegador atual (Sec-Fetch-Site: same-origin). */
const doQuadro = (url: string) =>
  amb.app.inject({
    method: 'GET',
    url: `${API}${url}`,
    ...comSessao(admin, { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'iframe' }),
  });

describe('configuração (AD66–AD68)', () => {
  it('normaliza como o MailConfig::save, cifra a senha e diz a origem', async () => {
    const r = await put('/admin/email/configuracao', {
      valores: {
        enabled: '1',
        host: ' 127.0.0.1\r\n',
        port: String(smtp.porta),
        encryption: 'xpto',
        timeout: '99',
        from: 'nao-e-email',
        from_name: 'x'.repeat(300),
      },
      senha: 'segredo-ficticio',
    });
    expect(r.json()).toEqual({ mensagem: M.emailSalvo + M.emailSenhaGuardada });
    const s = new Map(
      linhas<{ setting_key: string; setting_value: string }>(
        await amb.deps.banco.db.execute(
          sql`SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'mail.%'`,
        ),
      ).map((l) => [l.setting_key, l.setting_value]),
    );
    expect(s.get('mail.host')).toBe('127.0.0.1');
    expect(s.get('mail.encryption')).toBe('tls');
    expect(s.get('mail.timeout')).toBe('60');
    // inválido mantém o valor efetivo de agora (vazio: o padrão de fábrica)
    expect(s.get('mail.from')).toBe('');
    expect(s.get('mail.from_name')).toHaveLength(190);
    expect(s.get('mail.pass')!.startsWith('v1:')).toBe(true);
    const tela = (await get('/admin/email/configuracao')).json();
    expect(tela.origens.host).toBe('tela');
    expect(tela.origens.ehlo).toBe('padrao');
    expect(tela.senhaGuardada).toBe(true);
    expect(JSON.stringify(tela)).not.toContain('segredo-ficticio');
    await put('/admin/email/configuracao', {
      valores: { encryption: '', from: `${P}remetente@example.com` },
    });
  });

  it('devolver ao arquivo apaga as chaves de mail.* e a senha', async () => {
    const { db } = amb.deps.banco;
    const antes = linhas<{ setting_key: string }>(
      await db.execute(sql`SELECT setting_key FROM settings WHERE setting_key LIKE 'mail.%'`),
    ).map((l) => l.setting_key);
    const r = await post('/admin/email/configuracao/devolver-ao-arquivo');
    expect(r.json().mensagem).toBe(M.emailDevolvido);
    const depois = linhas<{ n: number }>(
      await db.execute(
        sql`SELECT COUNT(*) AS n FROM settings WHERE setting_key LIKE 'mail.%' AND setting_key NOT LIKE 'mail.layout.%' AND setting_key NOT LIKE 'mail.inbox.%'`,
      ),
    );
    expect(antes.length).toBeGreaterThan(0);
    expect(Number(depois[0]!.n)).toBe(0);
    await put('/admin/email/configuracao', {
      valores: {
        enabled: '1',
        host: '127.0.0.1',
        port: String(smtp.porta),
        encryption: '',
        from: `${P}remetente@example.com`,
      },
    });
  });
});

describe('trava de rede (AD87; XA17)', () => {
  it('a regra dos IPs', () => {
    const exc = listaDeIpsIsentos('10.0.0.0/8, 127.0.0.0/8, 169.254.0.0/16');
    expect(ipPermitido('8.8.8.8', null)).toBe(true);
    expect(ipPermitido('10.0.0.5', null)).toBe(false);
    expect(ipPermitido('10.0.0.5', exc)).toBe(true);
    expect(ipPermitido('127.0.0.1', exc)).toBe(false);
    expect(ipPermitido('169.254.169.254', exc)).toBe(false);
    expect(ipPermitido('::1', exc)).toBe(false);
    expect(ipPermitido('::ffff:10.1.1.1', exc)).toBe(true);
    expect(ipPermitido('fd00::1', null)).toBe(false);
    expect(ipPermitido('192.0.2.10', null)).toBe(false);
  });

  it('ligada: recusa gravar servidor interno; a exceção do servidor aceita 10.0.0.5', async () => {
    const cfg = configDeTeste({ EMAIL_TRAVA_REDE: '1' });
    const conferir = conferidorDeDestino(cfg)!;
    for (const h of ['127.0.0.1', '169.254.169.254', '10.0.0.5', 'localhost']) {
      await expect(conferir(h)).rejects.toThrow(M.enderecoInterno);
    }
    const comExcecao = conferidorDeDestino(
      configDeTeste({ EMAIL_TRAVA_REDE: '1', EMAIL_REDES_PERMITIDAS: '10.0.0.0/8' }),
    )!;
    await expect(comExcecao('10.0.0.5')).resolves.toBe('10.0.0.5');
    await expect(comExcecao('127.0.0.1')).rejects.toThrow();
    const travado = await montarAmbiente({ extra: { EMAIL_TRAVA_REDE: '1' } });
    try {
      const s = (await entrar(travado.app, `${P}admin`, SENHA)).sessao!;
      const r = await travado.app.inject({
        method: 'PUT',
        url: `${API}/admin/email/configuracao`,
        ...comSessao(s),
        payload: { valores: { host: '169.254.169.254' } },
      });
      expect(r.statusCode).toBe(400);
      expect(r.json().mensagem).toBe(M.enderecoInterno);
      const c = await travado.app.inject({
        method: 'PUT',
        url: `${API}/admin/email/recebimento`,
        ...comSessao(s),
        payload: { valores: { host: '10.0.0.5' } },
      });
      expect(c.statusCode).toBe(400);
    } finally {
      await travado.encerrar();
    }
  });
});

describe('teste de entrega e histórico (AD69–AD74; XA18, XA19, PDA19)', () => {
  it('envia pelo SMTP de teste, grava a linha e o detalhe, audita sem o endereço', async () => {
    smtp.limpar();
    const r = await post('/admin/email/teste', { para: ` ${P}destino@example.com `, caminho: 'smtp' });
    expect(r.json()).toMatchObject({ ok: true, codigo: null });
    const id = r.json().id as number;
    expect(smtp.mensagens).toHaveLength(1);
    expect(smtp.mensagens[0]!.dados).toContain('Teste de entrega de e-mail');
    expect(smtp.mensagens[0]!.dados).not.toContain('127.0.0.1');
    const d = (await get(`/admin/email/testes/${id}`)).json();
    expect(d).toMatchObject({
      resultado: 'ok',
      caminho: 'smtp',
      para: `${P}destino@example.com`,
      quem: 'Admin Ficticio',
    });
    expect(d.transcricao).toContain('C: EHLO');
    expect(Object.keys(d.etapas).length).toBeGreaterThan(0);
    const [aud] = linhas<{ details: string; module: string | null; entity_id: string }>(
      await amb.deps.banco.db.execute(
        sql`SELECT details, module, entity_id FROM audit_log WHERE action = 'mail.test' ORDER BY id DESC LIMIT 1`,
      ),
    );
    expect(aud).toEqual({ details: '{"resultado":"aceito"}', module: null, entity_id: String(id) });
    const h = (await get('/admin/email/testes')).json();
    expect(h.testes[0].id).toBe(id);
  });

  it('pela fila: enfileira como teste e fecha a linha com o queue_id', async () => {
    const r = (await post('/admin/email/teste', { para: `${P}fila@example.com`, caminho: 'queue' })).json();
    const d = (await get(`/admin/email/testes/${r.id}`)).json();
    expect(d.fila).toMatchObject({ status: 'pending' });
    const [q] = linhas<{ is_test: number; module: string; ref_type: string }>(
      await amb.deps.banco.db.execute(
        sql`SELECT is_test, module, ref_type FROM mail_queue WHERE id = ${d.fila.id}`,
      ),
    );
    expect(q).toEqual({ is_test: 1, module: 'core', ref_type: 'mail_test' });
  });

  it('endereço inválido não abre teste; o 13º na hora é LIMITE, somando todos', async () => {
    const inv = (await post('/admin/email/teste', { para: 'nao-e-email' })).json();
    expect(inv).toEqual({
      id: null,
      ok: false,
      codigo: 'ENDERECO_INVALIDO',
      mensagem: M.enderecoDestinoInvalido,
    });
    const { db } = amb.deps.banco;
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await db.execute(sql`SELECT COUNT(*) AS n FROM mail_tests`),
    );
    for (let i = Number(n); i < 12; i++) {
      await db.execute(
        sql`INSERT INTO mail_tests (user_id, to_email, path, result) VALUES (NULL, ${`${P}x@example.com`}, 'smtp', 'ok')`,
      );
    }
    const lim = (await post('/admin/email/teste', { para: `${P}y@example.com` })).json();
    expect(lim).toEqual({ id: null, ok: false, codigo: 'LIMITE', mensagem: M.limiteDeTestes });
    expect((await get('/admin/email/teste')).json().restantes).toBe(0);
    await db.execute(sql`DELETE FROM mail_tests`);
  });
});

describe('carga_deploy2-01: testes simultâneos não prendem o pool do banco', () => {
  it('20 "Testar entrega" juntos com o pool padrão (10): todos respondem e /auth/me segue respondendo', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM mail_tests`);
    const t0 = performance.now();
    const pedidos = Array.from({ length: 20 }, (_, i) =>
      post('/admin/email/teste', { para: `${P}pool${i}@example.com`, caminho: 'queue' }),
    );
    // Enquanto os testes disputam a trava, o resto da API precisa de conexão.
    const me = amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(admin) });
    const prazo = <T>(p: Promise<T>, ms: number) =>
      Promise.race([
        p,
        new Promise<never>((_, falha) => setTimeout(() => falha(new Error(`prazo de ${ms} ms`)), ms)),
      ]);
    const respostas = await prazo(Promise.all(pedidos), 15_000);
    expect((await prazo(me, 15_000)).statusCode).toBe(200);
    const t1 = performance.now();
    const depois = await prazo(
      amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(admin) }),
      2_000,
    );
    expect(depois.statusCode).toBe(200);
    expect(performance.now() - t1).toBeLessThan(2_000);
    const codigos = respostas.map((r) => r.json<{ codigo: string | null }>().codigo);
    // 12 por hora; o resto é LIMITE (ou OCUPADO, se a vez não chegou em 5 s).
    expect(codigos.filter((c) => c === null)).toHaveLength(12);
    expect(codigos.every((c) => c === null || c === 'LIMITE' || c === 'OCUPADO')).toBe(true);
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await db.execute(sql`SELECT COUNT(*) AS n FROM mail_tests`),
    );
    expect(Number(n)).toBe(12);
    expect(t1 - t0).toBeLessThan(15_000);
    await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}pool%`}`);
    await db.execute(sql`DELETE FROM mail_tests`);
  }, 40_000);
});

describe('fila (AD75–AD77, AD112; XA20)', () => {
  it('processar com a trava da tarefa; 409 com ela ocupada', async () => {
    const trava = await pegarTrava(amb.deps.banco, 'fila-email');
    try {
      const r = await post('/admin/email/fila/processar');
      expect(r.statusCode).toBe(409);
      expect(r.json().erro).toBe('ocupado');
    } finally {
      await soltarTrava(trava!, 'fila-email');
    }
    const ok = await post('/admin/email/fila/processar');
    expect(ok.statusCode).toBe(200);
    expect(ok.json().enviados).toBeGreaterThanOrEqual(1);
  });

  it('XN31 (rev3-06): o "Processar agora" respeita a espera entre as tentativas; a tela e o diagnóstico mostram as que esperam', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM mail_queue WHERE status = 'pending'`);
    // Uma falha há 5 minutos: a marca da tentativa (reserved_at) com reserved_by nulo.
    await db.execute(sql`INSERT INTO mail_queue (to_email, subject, body_html, status, attempts, reserved_at, last_error)
      VALUES (${`${P}espera@example.com`}, 'Aviso que espera', '<p>x</p>', 'pending', 1, NOW() - INTERVAL 5 MINUTE, 'falha temporária')`);
    const estado = async () =>
      linhas<{ status: string; attempts: number }>(
        await db.execute(
          sql`SELECT status, attempts FROM mail_queue WHERE to_email = ${`${P}espera@example.com`}`,
        ),
      )[0];

    const tela = (await get('/admin/email/fila')).json<Administracao.TelaFila>();
    expect(tela.estatistica.esperando).toBe(1);
    expect(tela.estatistica.proximaTentativa).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    const diag = (await get('/admin/email/diagnostico')).json<{
      fila: { titulo: string; detalhe: string }[];
    }>();
    expect(diag.fila.find((i) => i.titulo === 'Fila')?.detalhe).toContain('1 esperando a próxima tentativa');

    // Antes da espera: o botão não a tenta (nem gasta tentativa).
    smtp.limpar();
    const antes = await post('/admin/email/fila/processar');
    expect(antes.statusCode).toBe(200);
    expect(antes.json()).toMatchObject({ enviados: 0, falhas: 0 });
    expect(await estado()).toEqual({ status: 'pending', attempts: 1 });
    expect(smtp.mensagens.some((m) => m.para.includes(`${P}espera@`))).toBe(false);

    // Passada a espera (60 min): o botão a envia.
    await db.execute(
      sql`UPDATE mail_queue SET reserved_at = NOW() - INTERVAL 61 MINUTE WHERE to_email = ${`${P}espera@example.com`}`,
    );
    const depois = await post('/admin/email/fila/processar');
    expect(depois.json()).toMatchObject({ enviados: 1 });
    expect(await estado()).toMatchObject({ status: 'sent' });
    expect((await get('/admin/email/fila')).json<Administracao.TelaFila>().estatistica.esperando).toBe(0);
  });

  it('XA32 (rev3-03): o teto de bytes vale só para o "Processar agora"; a rodada sem ele (a da tarefa) manda o resto', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`DELETE FROM mail_queue WHERE status = 'pending'`);
    // 52 corpos de ~1 MB (passam do teto de 48 MiB do botão), gerados no próprio banco.
    await db.execute(sql`
      INSERT INTO mail_queue (to_email, subject, body_html, module, ref_type)
      SELECT CONCAT(${P}, 'grande', seq, '@example.com'), 'Comunicado ficticio',
             CONCAT('<p>Comunicado ficticio com foto</p><img src="data:image/jpeg;base64,', REPEAT('/9j/', 262144), '">'),
             'rh', 'announcement'
        FROM seq_1_to_52`);
    const pendentes = async () =>
      Number(
        linhas<{ n: number }>(
          await db.execute(
            sql`SELECT COUNT(*) AS n FROM mail_queue WHERE status = 'pending' AND to_email LIKE ${`${P}grande%`}`,
          ),
        )[0]!.n,
      );
    const botao = (await post('/admin/email/fila/processar')).json<{ enviados: number }>();
    expect(botao.enviados).toBeGreaterThan(0);
    expect(botao.enviados).toBeLessThan(52);
    expect(await pendentes()).toBe(52 - botao.enviados);
    const [{ n: reservadas } = { n: -1 }] = linhas<{ n: number }>(
      await db.execute(
        sql`SELECT COUNT(*) AS n FROM mail_queue WHERE reserved_by IS NOT NULL AND status = 'pending'`,
      ),
    );
    expect(Number(reservadas)).toBe(0);
    // A rodada da tarefa (sem tetoBytes) manda todo o resto de uma vez.
    const tarefa = await processarFila(db, configDeTeste({ APP_KEY: APP_KEY_TESTE }), 300);
    expect(tarefa.enviados).toBe(52 - botao.enviados);
    expect(await pendentes()).toBe(0);
    await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}grande%`}`);
  }, 180_000);

  it('reenfileirar e as canceladas pela restauração', async () => {
    const { db } = amb.deps.banco;
    await db.execute(sql`INSERT INTO mail_queue (to_email, subject, body_html, status, attempts, error_code)
      VALUES (${`${P}r@example.com`}, 'x', '<p>x</p>', 'failed', 3, 'RESTAURACAO')`);
    const tela = (await get('/admin/email/fila')).json();
    expect(tela.canceladasPelaRestauracao).toBe(1);
    expect(tela.linhas[0]).toMatchObject({ estado: 'falhou', codigo: 'RESTAURACAO' });
    const r = (await post('/admin/email/fila/reenfileirar')).json();
    expect(r.mensagem).toMatch(/^\d+ e-mail\(s\) reenfileirado\(s\)\.$/);
  });
});

describe('diagnóstico (AD79–AD83)', () => {
  it('itens do servidor e da fila; portas só do servidor configurado', async () => {
    const d = (await get('/admin/email/diagnostico')).json();
    expect(d.servidor.map((i: { titulo: string }) => i.titulo)).toContain('Servidor informado por IP');
    expect(d.limites).toEqual([...A.LIMITES_DO_TESTE]);
    const p = (await post('/admin/email/diagnostico/portas')).json();
    expect(p.itens.at(-1).titulo).toBe('Como ler');
    expect(p.itens).toHaveLength(5);
  });

  it('XA21: os itens do Node no "Este servidor" e a rotina pelo registro da tarefa fila-email', async () => {
    const d = (await get('/admin/email/diagnostico')).json<{
      servidor: { titulo: string; detalhe: string }[];
      fila: { titulo: string; detalhe: string }[];
    }>();
    // no lugar da versão do PHP e do mail(), a versão do Node que envia
    expect(d.servidor.find((i) => i.titulo === 'Node')?.detalhe).toContain(process.version);
    // a rotina automática lida do registro da tarefa (o PHP olhava o cron)
    const rotina = d.fila.find((i) => i.titulo === 'Rotina automática (fila-email)');
    expect(rotina?.detalhe).toMatch(/^(Nunca registrada\.|Última execução em )/);
  });
});

describe('layout e prévia (AD90–AD92; XA23)', () => {
  it('grava, avisa baixo contraste e a prévia sai com a CSP sem allow-same-origin', async () => {
    const ok = (
      await put('/admin/email/layout', {
        valores: { enabled: '1', header_bg: '#003366', header_text: '#ffffff' },
      })
    ).json();
    expect(ok).toEqual({ mensagem: M.layoutSalvo, tipo: 'success' });
    const ruim = (
      await put('/admin/email/layout', { valores: { text_color: '#eeeeee', card_bg: '#ffffff' } })
    ).json();
    expect(ruim.tipo).toBe('warning');
    expect(ruim.mensagem).toContain('Texto do corpo (1,2:1)');
    const pr = await post('/admin/email/layout/previa', { valores: { header_bg: '#aa0000' } });
    expect(pr.headers['content-type']).toContain('text/html');
    expect(pr.headers['content-security-policy']).toBe(
      "default-src 'none'; img-src data: http://localhost:5173; style-src 'unsafe-inline'; sandbox",
    );
    expect(pr.body).toContain('Exemplo de mensagem do portal');
    expect(pr.body).toContain('#aa0000');
    const r = (await post('/admin/email/layout/restaurar')).json();
    expect(r.mensagem).toBe(M.layoutRestaurado);
  });

  it('GET da prévia (o quadro da tela): valores do endereço, salvos sem eles, a mesma CSP, sem cache', async () => {
    await put('/admin/email/layout', { valores: { header_bg: '#114477' } });
    const csp = "default-src 'none'; img-src data: http://localhost:5173; style-src 'unsafe-inline'; sandbox";
    const doEndereco = await doQuadro(
      `/admin/email/layout/previa?valores=${encodeURIComponent(JSON.stringify({ header_bg: '#bb2200' }))}&n=1`,
    );
    expect(doEndereco.statusCode).toBe(200);
    expect(doEndereco.headers['content-type']).toContain('text/html');
    expect(doEndereco.headers['content-security-policy']).toBe(csp);
    expect(doEndereco.headers['cache-control']).toBe('no-store');
    expect(doEndereco.body).toContain('#bb2200');
    expect(doEndereco.body).not.toContain('#114477');
    // Sem valores, ou com JSON quebrado: a prévia do que está salvo.
    for (const url of ['/admin/email/layout/previa', '/admin/email/layout/previa?valores=%7Bquebrado']) {
      const salvo = await get(url);
      expect(salvo.statusCode).toBe(200);
      expect(salvo.headers['content-security-policy']).toBe(csp);
      expect(salvo.body).toContain('#114477');
    }
    // seg1-04: valores no endereço só do próprio app (o quadro manda same-origin);
    // um link de outro site recebe 403; sem valores, a prévia do que está salvo.
    const valores = encodeURIComponent(
      JSON.stringify({ footer_extra: '<a href="https://atacante.example/entrar">Sua sessao expirou</a>' }),
    );
    const deFora = (url: string, site: string) =>
      amb.app.inject({
        method: 'GET',
        url: `${API}${url}`,
        ...comSessao(admin, {
          'sec-fetch-site': site,
          'sec-fetch-mode': 'navigate',
          'sec-fetch-dest': 'document',
          referer: 'https://atacante.example/',
        }),
      });
    for (const site of ['cross-site', 'same-site', 'none']) {
      const r = await deFora(`/admin/email/layout/previa?valores=${valores}`, site);
      expect([r.statusCode, r.json().erro]).toEqual([403, 'origem']);
      expect(r.body).not.toContain('atacante.example');
    }
    const semValores = await deFora('/admin/email/layout/previa', 'cross-site');
    expect(semValores.statusCode).toBe(200);
    expect(semValores.body).toContain('#114477');
    const doQuadroAtual = await deFora(`/admin/email/layout/previa?valores=${valores}`, 'same-origin');
    expect(doQuadroAtual.statusCode).toBe(200);
    expect(doQuadroAtual.body).toContain('atacante.example/entrar');
    // seg1-04 (correção das correções): sem Sec-Fetch-Site (Safari anterior ao
    // 16.4, iPad e iPhone sem atualização, proxy que tira o cabeçalho), o
    // Origin ou o Referer decidem; de fora, ou ilegível → 403.
    const semFetchMetadata = (url: string, cab: Record<string, string>) =>
      amb.app.inject({ method: 'GET', url: `${API}${url}`, ...comSessao(admin, cab) });
    const origem = amb.deps.config.origem;
    for (const cab of [
      { referer: 'https://atacante.example/' } as Record<string, string>,
      { referer: `https://atacante.example/?volta=${encodeURIComponent(origem)}` },
      { referer: `${origem}.atacante.example/app/admin/email/layout` },
      { referer: 'isto não é um endereço' },
      { origin: 'https://atacante.example' },
      { origin: 'null', referer: `${origem}/app/admin/email/layout` },
    ]) {
      const r = await semFetchMetadata(`/admin/email/layout/previa?valores=${valores}`, cab);
      expect(r.body, JSON.stringify(cab)).not.toContain('atacante.example/entrar');
      expect(r.statusCode, JSON.stringify(cab)).toBe(403);
      expect(r.json().erro).toBe('origem');
    }
    // Sem prova nenhuma (nem Sec-Fetch-Site, nem Origin, nem Referer): os
    // valores do endereço são ignorados; sai a prévia do que está salvo.
    const semProva = await semFetchMetadata(`/admin/email/layout/previa?valores=${valores}`, {});
    expect(semProva.statusCode).toBe(200);
    expect(semProva.body).not.toContain('atacante.example');
    expect(semProva.body).toContain('#114477');
    // O quadro da tela nesses navegadores manda o Referer da própria origem
    // (referrerPolicy="same-origin" no iframe): os valores valem.
    for (const cab of [
      { referer: `${origem}/app/admin/email/layout` } as Record<string, string>,
      { origin: origem },
    ]) {
      const r = await semFetchMetadata(`/admin/email/layout/previa?valores=${valores}`, cab);
      expect(r.statusCode, JSON.stringify(cab)).toBe(200);
      expect(r.body).toContain('atacante.example/entrar');
    }
    // Endereço longo demais é recusado; sem sessão, nada.
    expect((await get(`/admin/email/layout/previa?valores=${'x'.repeat(16_001)}`)).statusCode).toBe(400);
    const anonimo = await amb.app.inject({ method: 'GET', url: `${API}/admin/email/layout/previa` });
    expect(anonimo.statusCode).toBe(401);
    await post('/admin/email/layout/restaurar');
  });

  it('fid1-03: com "Aplicar este layout" desligado, a prévia mostra o corpo cru, como o envio e o PHP', async () => {
    const ligado = await get('/admin/email/layout/previa');
    expect(ligado.body).toContain('<table');
    expect(ligado.body).toContain('Abrir o portal');
    // o switch desligado no formulário (ainda não salvo)
    const desligado = await doQuadro(
      `/admin/email/layout/previa?valores=${encodeURIComponent(JSON.stringify({ enabled: '0' }))}`,
    );
    expect(desligado.statusCode).toBe(200);
    expect(desligado.body).not.toContain('<table');
    expect(desligado.body).not.toContain('Abrir o portal');
    expect(desligado.body).toMatch(/^<p>Este é um exemplo de mensagem do portal/);
    // salvo desligado: o GET sem valores e o POST também
    expect((await put('/admin/email/layout', { valores: { enabled: '0' } })).statusCode).toBe(200);
    expect((await get('/admin/email/layout/previa')).body).not.toContain('<table');
    expect((await post('/admin/email/layout/previa', {})).body).not.toContain('<table');
    // e ligado no formulário, sobre o salvo desligado, a casca volta
    const doForm = await post('/admin/email/layout/previa', { valores: { enabled: '1' } });
    expect(doForm.body).toContain('<table');
    await post('/admin/email/layout/restaurar');
  });
});

describe('recebimento contra o imap_falso.py (AD84–AD89; XA22)', () => {
  const configurar = (valores: Record<string, string>, senha = 'senha-de-teste') =>
    put('/admin/email/recebimento', {
      valores: {
        protocol: 'imap',
        host: '127.0.0.1',
        security: 'none',
        port: String(PORTA_IMAP),
        user: 'caixa@example.com',
        timeout: '3',
        ...valores,
      },
      senha,
    });

  it('grava normalizado (porta, caixa "0" vira INBOX, enabled sempre 0)', async () => {
    expect((await configurar({ mailbox: '0' })).json().mensagem).toBe(M.caixaSalva);
    const t = (await get('/admin/email/recebimento')).json();
    expect(t.valores).toMatchObject({
      mailbox: 'INBOX',
      enabled: '0',
      verify_peer: '0',
      port: String(PORTA_IMAP),
    });
    expect(t.senhaGuardada).toBe(true);
  });

  it('sucesso: o total, sem De nem Assunto de ninguém', async () => {
    const r = (await post('/admin/email/recebimento/teste', { ciclo: false })).json();
    expect(r).toMatchObject({ ok: true, codigo: null, encontrada: null, codigoProcurado: null });
    expect(r.total).toBeGreaterThan(0);
    const tudo = JSON.stringify(r);
    expect(tudo).not.toMatch(/From:|Subject:|hospital\.br|senha-de-teste/);
  });

  it('ciclo: envia pelo SMTP (conta no limite) e procura o código', async () => {
    const r = (
      await post('/admin/email/recebimento/teste', { ciclo: true, para: `${P}ciclo@example.com` })
    ).json();
    expect(r.codigoProcurado).toMatch(/^PORTAL-[0-9A-F]{6}$/);
    expect(r.encontrada).toBe(false);
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await amb.deps.banco.db.execute(sql`SELECT COUNT(*) AS n FROM mail_tests WHERE path = 'smtp'`),
    );
    expect(Number(n)).toBeGreaterThanOrEqual(1);
  }, 15000);

  it('credencial errada, caixa inexistente, tempo esgotado, sem servidor', async () => {
    await configurar({}, 'errada');
    expect((await post('/admin/email/recebimento/teste', { ciclo: false })).json().codigo).toBe(
      'AUTENTICACAO',
    );
    await configurar({ protocol: 'pop3' });
    expect((await post('/admin/email/recebimento/teste', { ciclo: false })).json().codigo).toBe('SAUDACAO');
    await configurar({ port: String(PORTA_MUDA) });
    expect((await post('/admin/email/recebimento/teste', { ciclo: false })).json().codigo).toBe(
      'TEMPO_ESGOTADO',
    );
    await configurar({ host: '' });
    const s = (await post('/admin/email/recebimento/teste', { ciclo: false })).json();
    expect(s).toMatchObject({ codigo: 'SEM_SERVIDOR', mensagem: M.semServidorCaixa });
    const esq = (await post('/admin/email/recebimento/esquecer-senha')).json();
    expect(esq.mensagem).toBe(M.senhaDaCaixaRemovida);
  }, 30000);
});
