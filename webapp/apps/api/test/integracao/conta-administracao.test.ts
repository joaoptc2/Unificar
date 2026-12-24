/**
 * Conta (docs/porte-administracao.md AD1–AD20, AD118; §7.2):
 *
 *  - recuperação de senha: o mesmo corpo e status com e sem conta, o
 *    trabalho depois da resposta, 429 por IP, silêncio por conta, o link no
 *    formato antigo do APP_URL na fila, nada para conta só do Moodle nem
 *    para e-mail substituto (XA1–XA3); redefinição com token usado,
 *    expirado, de conta inativa; os outros pedidos invalidados; as sessões
 *    derrubadas (XA4); nada de e-mail, token ou senha no log;
 *  - perfil: tetos, auditoria só com nomes de campo, "Meus acessos" (XA5,
 *    XA6);
 *  - 2FA: o segredo amarrado à sessão, a URI do PHP, anti-replay, limite
 *    conf2fa, a marca {"qr":"local"} (XA8);
 *  - conta só do Moodle define a senha local provando a do Moodle (XA7);
 *  - acessos padrão das contas criadas pelo Moodle (DA3).
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Administracao, expandir, presetsDoModulo } from '@unificar/shared';
import { montarAmbiente, limparTentativas, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarGrupo, adicionarAoGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { codigoTotp, passoAtual } from '../../src/nucleo/totp';
import { sha256Hex } from '../../src/nucleo/recuperacao';
import { abrirCorpoDaRedefinicao, MARCADOR_LINK_REDEFINICAO } from '../../src/nucleo/linkDeRedefinicao';
import { definirSettings, normalizarMensagemSmtp } from '../apoio/nucleo';
import { SmtpFalso } from '../apoio/smtpFalso';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
const P = 'adm3cta_';
const SENHA = 'Senha@Ficticia1';
let amb: AmbienteTeste;
let moodle: Server;
const logs: string[] = [];

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

async function esperar<T>(f: () => Promise<T | null | undefined>, ms = 5000): Promise<T> {
  const fim = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > fim) throw new Error('tempo esgotado esperando');
    await new Promise((r) => setTimeout(r, 50));
  }
}

const CONTAS_MOODLE: Record<string, { senha: string; id: number; nome: string }> = {
  [`${P}moodle`]: { senha: 'senha-do-moodle', id: 9301, nome: 'Aluno Ficticio Moodle' },
  [`${P}novomoodle`]: { senha: 'senha-novo', id: 9302, nome: 'Novo Ficticio Moodle' },
};

beforeAll(async () => {
  moodle = createServer((req, res) => {
    let corpo = '';
    req.on('data', (c: Buffer) => (corpo += c.toString()));
    req.on('end', () => {
      const p = new URLSearchParams(corpo);
      res.setHeader('content-type', 'application/json');
      const porToken = (t: string | null) => (t?.startsWith('tok-u:') ? t.slice(6) : '');
      if (req.url === '/login/token.php') {
        const u = (p.get('username') ?? '').trim().toLowerCase();
        const ok = CONTAS_MOODLE[u]?.senha === p.get('password');
        res.end(JSON.stringify(ok ? { token: `tok-u:${u}` } : { error: 'Invalid login' }));
      } else if (
        p.get('wsfunction') === 'core_webservice_get_site_info' &&
        CONTAS_MOODLE[porToken(p.get('wstoken'))]
      ) {
        const u = porToken(p.get('wstoken'));
        const c = CONTAS_MOODLE[u]!;
        res.end(JSON.stringify({ userid: c.id, username: u, fullname: c.nome }));
      } else {
        res.end(JSON.stringify({ exception: 'x', message: 'negado' }));
      }
    });
  });
  await new Promise<void>((ok) => moodle.listen(0, '127.0.0.1', ok));
  const porta = (moodle.address() as AddressInfo).port;
  const destino = new Writable({
    write(c, _e, pronto) {
      logs.push(String(c));
      pronto();
    },
  });
  amb = await montarAmbiente({
    extra: {
      MOODLE_ENABLED: '1',
      MOODLE_URL: `http://127.0.0.1:${porta}`,
      MOODLE_DEFAULT_ACCESS: 'intranet:leitor,rh:funcionario',
      RECUPERACAO_POR_IP: '4',
      RECUPERACAO_POR_CONTA: '2',
      // seg2-01: o IP de saída do hospital (NAT), isento do teto do IP.
      LOGIN_IP_EXEMPT: '198.51.100.0/24',
    },
    logger: { level: 'trace', stream: destino },
  });
  await limparFixtures(amb.deps.banco.db, P);
});

afterAll(async () => {
  const { db } = amb.deps.banco;
  await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
  await db.execute(
    sql`DELETE FROM password_resets WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await db.execute(
    sql`DELETE FROM audit_log WHERE entity = 'users' AND entity_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
  await new Promise((ok) => moodle.close(ok));
});

/** Zera os contadores da recuperação (por IP e por conta) no Redis do teste. */
async function zerarContadores(): Promise<void> {
  const chaves = await amb.deps.redis.keys(`${amb.deps.config.REDIS_PREFIX}recuperar:*`);
  if (chaves.length)
    await amb.deps.redis.del(...chaves.map((c) => c.slice(amb.deps.config.REDIS_PREFIX.length)));
}

async function idDe(username: string): Promise<number> {
  const [l] = linhas<{ id: number }>(
    await amb.deps.banco.db.execute(sql`SELECT id FROM users WHERE username = ${username}`),
  );
  return Number(l!.id);
}

beforeEach(async () => {
  await limparTentativas(amb.deps);
  await zerarContadores();
});

describe('recuperação de senha (AD3–AD6; XA1–XA4)', () => {
  const pedir = (email: string) =>
    amb.app.inject({ method: 'POST', url: `${API}/auth/recuperar-senha`, payload: { email } });

  it('responde igual com e sem conta e só enfileira para conta ativa com senha local', async () => {
    const { db } = amb.deps.banco;
    // O Node é quem manda a fila: o corpo vai guardado (seg1-02).
    await definirSettings(db, { 'cron.executor': 'node' });
    const idOk = await criarUsuario(db, { username: `${P}rec`, senha: SENHA, email: `${P}rec@example.com` });
    await criarUsuario(db, { username: `${P}soMoodle`, hash: null, email: `${P}somoodle@example.com` });
    await criarUsuario(db, {
      username: `${P}inativa`,
      senha: SENHA,
      ativo: false,
      email: `${P}inativa@example.com`,
    });
    await criarUsuario(db, { username: `${P}subst`, senha: SENHA, email: `${P}subst@sem-email.local` });
    const respostas = [];
    for (const e of [
      ` ${P}REC@example.com `,
      `${P}somoodle@example.com`,
      `${P}inativa@example.com`,
      `${P}nada@example.com`,
    ]) {
      const r = await pedir(e);
      respostas.push([r.statusCode, r.body]);
    }
    expect(new Set(respostas.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(respostas[0]).toEqual([200, JSON.stringify({ mensagem: M.recuperacaoEnviada })]);
    const fila = await esperar(async () => {
      const l = linhas<{
        to_email: string;
        subject: string;
        body_html: string;
        module: string | null;
        ref_type: string;
        ref_id: number;
      }>(
        await db.execute(
          sql`SELECT to_email, subject, body_html, module, ref_type, ref_id FROM mail_queue WHERE to_email LIKE ${`${P}%`}`,
        ),
      );
      return l.length > 0 ? l : null;
    });
    expect(fila).toHaveLength(1);
    expect(fila[0]).toMatchObject({
      to_email: `${P}rec@example.com`,
      subject: 'Redefinição de senha',
      module: null,
      ref_type: 'password_reset',
    });
    // seg1-02: na fila, o marcador no lugar do link e o token só cifrado;
    // o link (formato antigo, do APP_URL) é montado na hora do envio.
    expect(fila[0]!.body_html).not.toMatch(/[0-9a-f]{64}/);
    expect(fila[0]!.body_html).toContain(`<a href="${MARCADOR_LINK_REDEFINICAO}">`);
    const aberto = abrirCorpoDaRedefinicao(
      fila[0]!.body_html,
      amb.deps.config.APP_KEY,
      amb.deps.config.APP_URL,
    )!;
    expect(aberto).toMatch(
      /^<p>Para redefinir sua senha, acesse: <a href="http:\/\/localhost:5173\/index\.php\?m=auth&a=reset&token=[0-9a-f]{64}">[^<]+<\/a><\/p><p>O link vale por 30 minutos\.<\/p>$/,
    );
    // com outra APP_KEY o token não abre: a mensagem não sairia
    expect(abrirCorpoDaRedefinicao(fila[0]!.body_html, 'outra-chave', amb.deps.config.APP_URL)).toBeNull();
    const [pr] = linhas<{ user_id: number; token_hash: string; validade: number }>(
      await db.execute(
        sql`SELECT user_id, token_hash, TIMESTAMPDIFF(MINUTE, created_at, expires_at) AS validade FROM password_resets WHERE id = ${fila[0]!.ref_id}`,
      ),
    );
    expect(pr).toMatchObject({ user_id: idOk, validade: 30 });
    const token = /token=([0-9a-f]{64})/.exec(aberto)![1]!;
    expect(pr!.token_hash).toBe(sha256Hex(token));
    await definirSettings(db, { 'cron.executor': null });
  });

  it('seg1-02: com o PHP como executor (ou a chave ausente), o e-mail sai na hora e nada da redefinição fica na fila', async () => {
    const { db } = amb.deps.banco;
    const smtp = await SmtpFalso.iniciar();
    // Uma porta onde nada escuta: o SMTP fora do ar.
    const fechada = await new Promise<number>((ok) => {
      const s = createServer();
      s.listen(0, '127.0.0.1', () => {
        const porta = (s.address() as AddressInfo).port;
        s.close(() => ok(porta));
      });
    });
    const conta = await criarUsuario(db, {
      username: `${P}recphp`,
      senha: SENHA,
      email: `${P}recphp@example.com`,
    });
    const pedidosDaConta = async () =>
      linhas<{ id: number; token_hash: string }>(
        await db.execute(
          sql`SELECT id, token_hash FROM password_resets WHERE user_id = ${conta} ORDER BY id`,
        ),
      );
    const semTokenNaFila = async () => {
      const fila = linhas<{ to_email: string; ref_type: string | null; body_html: string }>(
        await db.execute(sql`SELECT to_email, ref_type, body_html FROM mail_queue`),
      );
      expect(fila.filter((l) => l.to_email.startsWith(P))).toEqual([]);
      for (const l of fila) expect(l.body_html).not.toMatch(/token=[0-9a-f]{64}/);
    };
    try {
      await definirSettings(db, {
        'mail.enabled': '1',
        'mail.host': '127.0.0.1',
        'mail.port': String(smtp.porta),
        'mail.encryption': '',
        'mail.user': '',
        'mail.pass': '',
        'mail.from': 'portal@example.com',
        'mail.from_name': 'Portal Ficticio',
        'mail.timeout': '5',
        'mail.lock': null,
      });
      await db.execute(sql`DELETE FROM mail_queue WHERE to_email LIKE ${`${P}%`}`);
      for (const executor of [null, 'php', ' PHP ']) {
        await zerarContadores();
        await definirSettings(db, { 'cron.executor': executor });
        smtp.limpar();
        const antes = (await pedidosDaConta()).length;
        expect((await pedir(`${P}recphp@example.com`)).statusCode).toBe(200);
        // Chega ao SMTP logo depois da resposta, sem rodada de fila nenhuma.
        const msg = await esperar(async () =>
          smtp.mensagens.find((m) => m.para === `${P}recphp@example.com`),
        );
        const dados = normalizarMensagemSmtp(msg.dados);
        expect(dados).toContain('Subject: =?UTF-8?');
        const token =
          /http:\/\/localhost:5173\/index\.php\?m=auth&(?:amp;)?a=reset&(?:amp;)?token=([0-9a-f]{64})/.exec(
            dados,
          )?.[1];
        expect(token, `executor ${String(executor)}`).toMatch(/^[0-9a-f]{64}$/);
        const pedidos = await pedidosDaConta();
        expect(pedidos).toHaveLength(antes + 1);
        expect(pedidos.at(-1)!.token_hash).toBe(sha256Hex(token!));
        // Nada da redefinição na fila; nenhuma linha da fila com um link de redefinição.
        await semTokenNaFila();
      }
      // SMTP fora do ar: o pedido fica gravado (o PHP também grava antes de
      // mandar), nada vai para a fila e a pessoa pede outro, como no PHP.
      await zerarContadores();
      await definirSettings(db, { 'cron.executor': null, 'mail.port': String(fechada) });
      const linhasDeLog = logs.length;
      const antes = (await pedidosDaConta()).length;
      expect((await pedir(`${P}recphp@example.com`)).statusCode).toBe(200);
      await esperar(async () =>
        logs.slice(linhasDeLog).some((l) => l.includes('o envio na hora não foi aceito')) ? true : null,
      );
      expect((await pedidosDaConta()).length).toBe(antes + 1);
      await semTokenNaFila();
      const falha = logs.slice(linhasDeLog).find((l) => l.includes('o envio na hora não foi aceito'))!;
      expect(JSON.parse(falha)).toMatchObject({ conta, codigo: 'CONEXAO' });
    } finally {
      await smtp.parar();
      await definirSettings(db, {
        'cron.executor': null,
        'mail.enabled': null,
        'mail.host': null,
        'mail.port': null,
        'mail.encryption': null,
        'mail.user': null,
        'mail.pass': null,
        'mail.from': null,
        'mail.from_name': null,
        'mail.timeout': null,
      });
    }
  });

  it('seg1-02: os envios na hora têm teto por processo; no teto, nem link nem e-mail, e a vaga volta depois', async () => {
    // O PHP manda dentro do pedido (o pool do PHP-FPM limita); o Node manda
    // depois da resposta, então o teto é explícito (LIMITES_RECUPERACAO).
    // Os pedidos vêm do IP de saída do hospital (LOGIN_IP_EXEMPT, sem o teto
    // do IP): muita gente atrás do NAT pedindo ao mesmo tempo.
    const doNat = (email: string) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/recuperar-senha`,
        payload: { email },
        remoteAddress: '198.51.100.9',
      });
    const { db } = amb.deps.banco;
    const teto = A.LIMITES_RECUPERACAO.enviosNaHora;
    const smtp = await SmtpFalso.iniciar({ demoraNoFim: 1500 });
    const emails = Array.from({ length: teto + 2 }, (_, i) => `${P}teto${i}@example.com`);
    const contas: number[] = [];
    for (const [i, email] of emails.entries())
      contas.push(await criarUsuario(db, { username: `${P}teto${i}`, senha: SENHA, email }));
    const pedidosDasContas = async () =>
      Number(
        linhas<{ n: number }>(
          await db.execute(
            sql`SELECT COUNT(*) AS n FROM password_resets WHERE user_id IN (${sql.join(contas, sql`, `)})`,
          ),
        )[0]!.n,
      );
    try {
      await definirSettings(db, {
        'mail.enabled': '1',
        'mail.host': '127.0.0.1',
        'mail.port': String(smtp.porta),
        'mail.encryption': '',
        'mail.user': '',
        'mail.pass': '',
        'mail.from': 'portal@example.com',
        'mail.from_name': 'Portal Ficticio',
        'mail.timeout': '5',
        'mail.lock': null,
        'cron.executor': null,
      });
      const linhasDeLog = logs.length;
      const respostas = await Promise.all(emails.map((e) => doNat(e)));
      expect(respostas.map((r) => r.statusCode)).toEqual(emails.map(() => 200));
      // Os que passaram do teto saem logo, só com o id e o código.
      const noTeto = () => logs.slice(linhasDeLog).filter((l) => l.includes('ENVIOS_SIMULTANEOS'));
      await esperar(async () => (noTeto().length >= 2 ? true : null));
      // Os do teto chegam ao SMTP e terminam (o servidor demora a responder ao fim).
      const enviados = () => logs.slice(linhasDeLog).filter((l) => l.includes('e-mail enviado na hora'));
      await esperar(async () => (enviados().length >= teto ? true : null), 10_000);
      expect(smtp.mensagens).toHaveLength(teto);
      expect(enviados()).toHaveLength(teto);
      expect(noTeto()).toHaveLength(2);
      const recusadas = noTeto().map((l) => (JSON.parse(l) as { conta: number }).conta);
      for (const c of recusadas) expect(contas).toContain(c);
      // Só os do teto geraram link no banco; nada na fila.
      expect(await pedidosDasContas()).toBe(teto);
      const fila = linhas<{ n: number }>(
        await db.execute(sql`SELECT COUNT(*) AS n FROM mail_queue WHERE to_email LIKE ${`${P}teto%`}`),
      );
      expect(Number(fila[0]!.n)).toBe(0);
      // A vaga volta: o pedido de quem ficou de fora, feito de novo, sai.
      smtp.limpar();
      await zerarContadores();
      const deNovo = emails[contas.indexOf(recusadas[0]!)]!;
      expect((await doNat(deNovo)).statusCode).toBe(200);
      await esperar(async () => smtp.mensagens.find((m) => m.para === deNovo), 10_000);
      expect(await pedidosDasContas()).toBe(teto + 1);
    } finally {
      await smtp.parar();
      await definirSettings(db, {
        'mail.enabled': null,
        'mail.host': null,
        'mail.port': null,
        'mail.encryption': null,
        'mail.user': null,
        'mail.pass': null,
        'mail.from': null,
        'mail.from_name': null,
        'mail.timeout': null,
      });
    }
  });

  it('limite por conta é silencioso; por IP, 429 (XA1)', async () => {
    const { db } = amb.deps.banco;
    const conta = await idDe(`${P}rec`);
    await db.execute(sql`DELETE FROM password_resets WHERE user_id = ${conta}`);
    for (let i = 0; i < 3; i++) expect((await pedir(`${P}rec@example.com`)).statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 400));
    // Cada pedido aceito grava um pedido de redefinição (e o e-mail, na hora ou
    // pela fila, conforme o executor): o terceiro passa do teto da conta.
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await db.execute(sql`SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ${conta}`),
    );
    expect(Number(n)).toBe(2);
    const r = await pedir(`${P}rec@example.com`);
    expect(r.statusCode).toBe(200);
    const bloqueado = await pedir(`${P}rec@example.com`);
    expect(bloqueado.statusCode).toBe(429);
  });

  it('seg2-01: IP de LOGIN_IP_EXEMPT (o NAT do hospital) sem o teto do IP; os outros, 429 no 5º', async () => {
    const de = (ip: string, email: string) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/recuperar-senha`,
        payload: { email },
        remoteAddress: ip,
      });
    const isento: number[] = [];
    for (let i = 0; i < 6; i++)
      isento.push((await de('198.51.100.7', `${P}naoexiste${i}@example.com`)).statusCode);
    expect(isento).toEqual([200, 200, 200, 200, 200, 200]);
    const outro: number[] = [];
    for (let i = 0; i < 5; i++)
      outro.push((await de('203.0.113.50', `${P}naoexiste${i}@example.com`)).statusCode);
    expect(outro).toEqual([200, 200, 200, 200, 429]);
    // O IP isento nem é contado (nenhuma chave dele no Redis).
    const chaves = await amb.deps.redis.keys(`${amb.deps.config.REDIS_PREFIX}recuperar:ip:*`);
    expect(chaves).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 200));
  });

  it('redefine: valida token, regra da senha, invalida os outros pedidos e derruba as sessões (XA4)', async () => {
    const { db } = amb.deps.banco;
    const [{ id } = { id: -1 }] = linhas<{ id: number }>(
      await db.execute(sql`SELECT id FROM users WHERE username = ${`${P}rec`}`),
    );
    const t1 = 'a'.repeat(64);
    const t2 = 'b'.repeat(64);
    const t3 = 'c'.repeat(64);
    await db.execute(sql`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES
      (${id}, ${sha256Hex(t1)}, DATE_ADD(NOW(), INTERVAL 30 MINUTE)),
      (${id}, ${sha256Hex(t2)}, DATE_ADD(NOW(), INTERVAL 30 MINUTE)),
      (${id}, ${sha256Hex(t3)}, DATE_SUB(NOW(), INTERVAL 1 MINUTE))`);
    const sessao = (await entrar(amb.app, `${P}rec`, SENHA)).sessao!;
    const red = (token: string, nova: string, confirmacao = nova) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/redefinir-senha`,
        payload: { token, nova, confirmacao },
      });
    expect((await red('nao-hex', 'Nova@Senha12')).json().mensagem).toBe(M.linkInvalido);
    expect((await red(t3, 'Nova@Senha12')).json().mensagem).toBe(M.linkInvalido);
    expect((await red(t1, 'curta')).json().mensagem).toBe(M.senhaCurtaOuDivergente);
    expect((await red(t1, 'Nova@Senha12', 'outra@senha12')).json().mensagem).toBe(M.senhaCurtaOuDivergente);
    const ok = await red(t1, 'Nova@Senha12');
    expect(ok.json()).toEqual({ ok: true });
    expect((await red(t2, 'Outra@Senha12')).json().mensagem).toBe(M.linkInvalido);
    expect(
      (await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(sessao) })).statusCode,
    ).toBe(401);
    expect((await entrar(amb.app, `${P}rec`, 'Nova@Senha12')).sessao).not.toBeNull();
    const [aud] = linhas<{ user_id: number; details: string | null }>(
      await db.execute(
        sql`SELECT user_id, details FROM audit_log WHERE action = 'password.reset' AND entity_id = ${String(id)} ORDER BY id DESC LIMIT 1`,
      ),
    );
    expect(aud).toEqual({ user_id: id, details: null });
    // conta desativada depois do pedido
    const t4 = 'd'.repeat(64);
    await db.execute(
      sql`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (${id}, ${sha256Hex(t4)}, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
    );
    await db.execute(sql`UPDATE users SET active = 0 WHERE id = ${id}`);
    expect((await red(t4, 'Mais@Senha12')).json().mensagem).toBe(M.linkInvalido);
    await db.execute(sql`UPDATE users SET active = 1 WHERE id = ${id}`);
  });

  it('seg1-01: troca pela dona, senha, e-mail e ativação pelo admin derrubam o link pendente', async () => {
    const { db } = amb.deps.banco;
    const idAdm = await criarUsuario(db, {
      username: `${P}adm1`,
      senha: SENHA,
      email: `${P}adm1@example.com`,
      admin: true,
    });
    const id = await criarUsuario(db, {
      username: `${P}alvo1`,
      senha: SENHA,
      email: `${P}alvo1@example.com`,
    });
    expect(idAdm).toBeGreaterThan(0);
    let n = 0;
    const novoLink = async () => {
      const t = (++n).toString(16).padStart(2, '0').repeat(32);
      await db.execute(sql`INSERT INTO password_resets (user_id, token_hash, expires_at)
        VALUES (${id}, ${sha256Hex(t)}, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`);
      return t;
    };
    const red = (token: string) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/redefinir-senha`,
        payload: { token, nova: 'Invasor@Senha12', confirmacao: 'Invasor@Senha12' },
      });
    const recusou = async (token: string) => {
      const r = await red(token);
      expect([r.statusCode, r.json().erro]).toEqual([400, 'link_invalido']);
    };
    const adm = (await entrar(amb.app, `${P}adm1`, SENHA)).sessao!;
    const dados = {
      nome: 'Alvo Ficticio',
      usuario: `${P}alvo1`,
      email: `${P}alvo1@example.com`,
      ativo: true,
    };
    const gravar = (extra: Record<string, unknown>) =>
      amb.app.inject({
        method: 'PUT',
        url: `${API}/admin/usuarios/${id}`,
        ...comSessao(adm),
        payload: { ...dados, ...extra },
      });

    // a) a própria pessoa troca a senha pela tela
    let t = await novoLink();
    const dona = (await entrar(amb.app, `${P}alvo1`, SENHA)).sessao!;
    const troca = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/senha`,
      ...comSessao(dona),
      payload: { senhaAtual: SENHA, novaSenha: 'Dona@Senha123', confirmacao: 'Dona@Senha123' },
    });
    expect(troca.statusCode).toBe(200);
    await recusou(t);
    // b) o admin redefine a senha (com troca obrigatória)
    t = await novoLink();
    expect((await gravar({ senha: 'Admin@Senha123', trocaObrigatoria: true })).statusCode).toBe(200);
    await recusou(t);
    const [{ f } = { f: -1 }] = linhas<{ f: number }>(
      await db.execute(sql`SELECT force_password_change AS f FROM users WHERE id = ${id}`),
    );
    expect(Number(f)).toBe(1);
    // c) o admin troca só o e-mail (o canal da recuperação)
    t = await novoLink();
    dados.email = `${P}alvo1.novo@example.com`;
    expect((await gravar({})).statusCode).toBe(200);
    await recusou(t);
    // d) desativar e reativar
    t = await novoLink();
    const des = await amb.app.inject({
      method: 'POST',
      url: `${API}/admin/usuarios/${id}/desativar`,
      ...comSessao(adm),
    });
    expect(des.statusCode).toBe(200);
    expect((await gravar({ ativo: true })).statusCode).toBe(200);
    await recusou(t);
    // e) reativar pelo formulário (a conta inativa com um link do tempo em que estava ativa)
    await db.execute(sql`UPDATE users SET active = 0 WHERE id = ${id}`);
    t = await novoLink();
    expect((await gravar({ ativo: true })).statusCode).toBe(200);
    await recusou(t);
    // controle: mudar só o nome não derruba o link (nada de credencial nem de canal)
    t = await novoLink();
    expect((await gravar({ nome: 'Alvo Ficticio Renomeado' })).statusCode).toBe(200);
    expect((await red(t)).json()).toEqual({ ok: true });
  });

  it('seg1-03: o mesmo token em pedidos simultâneos vale uma vez só (um 200, uma auditoria)', async () => {
    const { db } = amb.deps.banco;
    const id = await criarUsuario(db, {
      username: `${P}corrida`,
      senha: SENHA,
      email: `${P}corrida@example.com`,
    });
    const t = 'e'.repeat(64);
    await db.execute(sql`INSERT INTO password_resets (user_id, token_hash, expires_at)
      VALUES (${id}, ${sha256Hex(t)}, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`);
    const senhas = ['Vitima@Senha12', 'Invasor@Senha12', 'Terceiro@Senha12'];
    const rs = await Promise.all(
      senhas.map((nova) =>
        amb.app.inject({
          method: 'POST',
          url: `${API}/auth/redefinir-senha`,
          payload: { token: t, nova, confirmacao: nova },
        }),
      ),
    );
    const status = rs.map((r) => r.statusCode).sort();
    expect(status).toEqual([200, 400, 400]);
    for (const r of rs.filter((x) => x.statusCode === 400)) expect(r.json().erro).toBe('link_invalido');
    const [{ n } = { n: -1 }] = linhas<{ n: number }>(
      await db.execute(
        sql`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'password.reset' AND entity_id = ${String(id)}`,
      ),
    );
    expect(Number(n)).toBe(1);
    // a senha que ficou é a do pedido que venceu a corrida
    const venceu = senhas[rs.findIndex((r) => r.statusCode === 200)]!;
    expect((await entrar(amb.app, `${P}corrida`, venceu)).sessao).not.toBeNull();
  });

  it('nada de e-mail, token ou senha no log', () => {
    const tudo = logs.join('\n');
    expect(tudo).not.toContain(`${P}rec@example.com`);
    expect(tudo).not.toContain(`${P}recphp@example.com`);
    expect(tudo).not.toContain('Nova@Senha12');
    expect(tudo).not.toMatch(/token=[0-9a-f]{64}/);
  });
});

describe('perfil e "Meus acessos" (AD8–AD10; XA5, XA6)', () => {
  let s: Sessao;
  let id = 0;
  beforeAll(async () => {
    const { db } = amb.deps.banco;
    id = await criarUsuario(db, {
      username: `${P}perfil`,
      senha: SENHA,
      email: `${P}perfil@example.com`,
      nome: 'Perfil Ficticio',
    });
    const gz = await criarGrupo(db, `${P}Zeta`);
    const ga = await criarGrupo(db, `${P}Alfa`);
    await adicionarAoGrupo(db, gz, id);
    await adicionarAoGrupo(db, ga, id);
    await conceder(db, 'group', ga, 'intranet', ['documents.view']);
    s = (await entrar(amb.app, `${P}perfil`, SENHA)).sessao!;
  });

  it('mostra os acessos com N/T e os grupos em ordem alfabética', async () => {
    const p = (await amb.app.inject({ method: 'GET', url: `${API}/conta/perfil`, ...comSessao(s) })).json();
    expect(p.grupos).toEqual([`${P}Alfa`, `${P}Zeta`]);
    const intra = p.acessos.find((a: { slug: string }) => a.slug === 'intranet');
    expect(intra.efetivas).toBe(1);
    expect(p.acessos.find((a: { slug: string }) => a.slug === 'meu')).toBeTruthy();
  });

  it('grava com tetos e audita só os nomes das colunas', async () => {
    const tentar = (nome: string, telefone = '') =>
      amb.app.inject({
        method: 'PUT',
        url: `${API}/conta/perfil`,
        ...comSessao(s),
        payload: { nome, telefone },
      });
    expect((await tentar('  ')).json().mensagem).toBe(M.informeONome);
    expect((await tentar('x'.repeat(151))).json().mensagem).toBe(M.nomeLongo);
    expect((await tentar('Ok', '9'.repeat(41))).json().mensagem).toBe(M.telefoneLongo);
    const r = await tentar(' Nome Novo Ficticio ', ' (00) 0000-0000 ');
    expect(r.json()).toEqual({ ok: true, mensagem: M.perfilAtualizado });
    const [aud] = linhas<{ details: string }>(
      await amb.deps.banco.db.execute(
        sql`SELECT details FROM audit_log WHERE action = 'profile.update' AND entity_id = ${String(id)}`,
      ),
    );
    expect(JSON.parse(aud!.details)).toEqual({ campos: ['name', 'phone'] });
    const me = (await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(s) })).json();
    expect(me.usuario.nome).toBe('Nome Novo Ficticio');
  });
});

describe('2FA (AD16–AD20; XA8)', () => {
  let s: Sessao;
  let id = 0;
  beforeAll(async () => {
    id = await criarUsuario(amb.deps.banco.db, {
      username: `${P}dois`,
      senha: SENHA,
      email: `${P}dois@example.com`,
    });
    s = (await entrar(amb.app, `${P}dois`, SENHA)).sessao!;
  });

  it('configura (segredo na sessão, URI do PHP), ativa com auditoria {"qr":"local"} e recusa o mesmo código', async () => {
    const c = (
      await amb.app.inject({ method: 'POST', url: `${API}/conta/2fa/configurar`, ...comSessao(s) })
    ).json();
    expect(c.chave).toMatch(/^[A-Z2-7]{32}$/);
    expect(c.uri).toBe(A.uriOtpauth(c.chave, `${P}dois@example.com`, 'Portal Corporativo'));
    const est = (
      await amb.app.inject({ method: 'GET', url: `${API}/conta/seguranca`, ...comSessao(s) })
    ).json();
    expect(est.doisFatores).toBe('configurando');
    // outra sessão da mesma pessoa não vê o segredo
    const outra = (await entrar(amb.app, `${P}dois`, SENHA)).sessao!;
    const semCfg = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/ativar`,
      ...comSessao(outra),
      payload: { codigo: codigoTotp(c.chave, passoAtual(Date.now())) },
    });
    expect(semCfg.json().mensagem).toBe(M.doisFatoresConfigurarDeNovo);
    const errado = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/ativar`,
      ...comSessao(s),
      payload: { codigo: '000000' },
    });
    expect(errado.json().mensagem).toBe(M.doisFatoresNaoAtivado);
    const codigo = codigoTotp(c.chave, passoAtual(Date.now()));
    const ok = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/ativar`,
      ...comSessao(s),
      payload: { codigo },
    });
    expect(ok.json()).toEqual({ ok: true, mensagem: M.doisFatoresAtivado });
    const [u] = linhas<{ two_factor_secret: string; two_factor_enabled: number }>(
      await amb.deps.banco.db.execute(
        sql`SELECT two_factor_secret, two_factor_enabled FROM users WHERE id = ${id}`,
      ),
    );
    expect(u).toEqual({ two_factor_secret: c.chave, two_factor_enabled: 1 });
    const [aud] = linhas<{ details: string; module: string | null }>(
      await amb.deps.banco.db.execute(
        sql`SELECT details, module FROM audit_log WHERE action = '2fa.enable' AND entity_id = ${String(id)}`,
      ),
    );
    expect(aud).toEqual({ details: '{"qr":"local"}', module: null });
    // o mesmo código não desativa (anti-replay)
    const replay = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/desativar`,
      ...comSessao(s),
      payload: { codigo },
    });
    expect(replay.json().mensagem).toBe(M.doisFatoresContinuaAtivo);
  });

  it('limite conf2fa: 5 palpites em 15 minutos, depois 429', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${API}/conta/2fa/desativar`,
        ...comSessao(s),
        payload: { codigo: '111111' },
      });
      expect(r.statusCode).toBe(400);
    }
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/conta/2fa/desativar`,
      ...comSessao(s),
      payload: { codigo: '111111' },
    });
    expect(r.statusCode).toBe(429);
  });
});

describe('Moodle: senha local pela senha do Moodle (XA7) e acessos padrão (DA3)', () => {
  it('a conta criada pelo Moodle recebe as concessões dos presets de MOODLE_DEFAULT_ACCESS', async () => {
    const r = await entrar(amb.app, `${P}novomoodle`, 'senha-novo');
    expect(r.sessao).not.toBeNull();
    const [u] = linhas<{ id: number }>(
      await amb.deps.banco.db.execute(sql`SELECT id FROM users WHERE username = ${`${P}novomoodle`}`),
    );
    const g = linhas<{ module_slug: string; perm_key: string; allowed: number; granted_by: number | null }>(
      await amb.deps.banco.db
        .execute(sql`SELECT module_slug, perm_key, allowed, granted_by FROM permission_grants
        WHERE subject_type = 'user' AND subject_id = ${u!.id} ORDER BY module_slug, perm_key`),
    );
    const esperado = [
      ...expandir('intranet', presetsDoModulo('intranet').leitor!.chaves).map(
        (k) => ['intranet', k] as const,
      ),
      ...expandir('rh', presetsDoModulo('rh').funcionario!.chaves).map((k) => ['rh', k] as const),
    ]
      .sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1))
      .map(([m, k]) => ({ module_slug: m, perm_key: k, allowed: 1, granted_by: null }));
    expect(g).toEqual(esperado);
  });

  it('conta só do Moodle define a senha local provando a do Moodle', async () => {
    const s = (await entrar(amb.app, `${P}moodle`, 'senha-do-moodle')).sessao!;
    const errada = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/senha`,
      ...comSessao(s),
      payload: { senhaAtual: 'errada', novaSenha: 'Local@Senha12', confirmacao: 'Local@Senha12' },
    });
    expect(errada.statusCode).toBe(400);
    const ok = await amb.app.inject({
      method: 'POST',
      url: `${API}/auth/senha`,
      ...comSessao(s),
      payload: { senhaAtual: 'senha-do-moodle', novaSenha: 'Local@Senha12', confirmacao: 'Local@Senha12' },
    });
    expect(ok.json()).toEqual({ ok: true });
    const [u] = linhas<{ password_hash: string | null }>(
      await amb.deps.banco.db.execute(sql`SELECT password_hash FROM users WHERE username = ${`${P}moodle`}`),
    );
    expect(u!.password_hash?.startsWith('$2y$12$')).toBe(true);
  });
});
