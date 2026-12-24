/**
 * O "Ciclo completo" do teste de recebimento NOS DOIS LADOS
 * (docs/porte-administracao.md AD88, XA22; revisão 2, fid2-01 e fid2-02):
 * o PHP de verdade (php -S, login do administrador, POST
 * index.php?m=admin&a=mail_inbox_test com o token CSRF) e o app novo
 * (inject), contra o MESMO SMTP de teste e o mesmo banco.
 *
 * - Com "Enviar e-mails" desligado (mail.enabled = 0), nada sai dos dois
 *   lados e a tela mostra a mesma etapa ENVIO com a mensagem do Mailer — o
 *   ciclo é um envio comum (Mailer::sendDetailed sem trocas), não o teste de
 *   entrega, que liga o envio à força (fid2-01).
 * - Ligado, sai UMA mensagem de cada lado e as duas são iguais depois de
 *   normalizadas (Date, Message-ID, fronteira, partes decodificadas e o
 *   código PORTAL-XXXXXX, que é sorteado): o mesmo assunto e o corpo dentro
 *   da casca do portal (fid2-02). E o resultado da procura (sem servidor de
 *   recebimento) é o mesmo.
 *
 * O que diverge de propósito (XA22): o Node grava uma linha em mail_tests
 * para o envio do ciclo (conta no limite de 12 por hora); o PHP não grava. E
 * o PHP responde 500 ao fim de todo teste que chega à procura (PDA22), com o
 * resultado já na sessão; o Node responde o resultado e audita.
 */
import { execFileSync } from 'node:child_process';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { apagarSettings, BANCO_TESTE, definirSettings, normalizarMensagemSmtp } from '../apoio/nucleo';
import { CONFIG_PHP, ClientePhp, ServidorPhp } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';

const N = Nucleo.MENSAGENS_NUCLEO;
const P = 'adm3ciclo_';
const SENHA = 'Senha@Ficticia1';
const DESTINO = `${P}destino@example.com`;
let amb: AmbienteTeste;
let php: ServidorPhp;
let cli: ClientePhp;
let admin: Sessao;
let smtp: SmtpFalso;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}
const db = () => amb.deps.banco.db;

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

/** O resultado da aba Recebimento do PHP: "<strong>CÓDIGO</strong> — mensagem". */
function resultadoDoPhp(html: string): { codigo: string; mensagem: string } | null {
  const m = /<p class="mb-1"><strong>([^<]*)<\/strong> — ([^<]*)<\/p>/.exec(html);
  if (!m) return null;
  const des = (t: string) =>
    t
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'")
      .replace(/&amp;/g, '&');
  return { codigo: des(m[1]!), mensagem: des(m[2]!) };
}

/** A mensagem comparável: normalizada e com o código sorteado trocado. */
function comparavel(dados: string): string {
  return normalizarMensagemSmtp(dados).replace(/PORTAL-[0-9A-F]{6}/g, 'PORTAL-XXXXXX');
}

async function configurar(enabled: '0' | '1'): Promise<void> {
  await apagarSettings(db(), 'mail.');
  await definirSettings(db(), {
    'mail.enabled': enabled,
    'mail.host': '127.0.0.1',
    'mail.port': String(smtp.porta),
    'mail.encryption': 'none',
    'mail.user': '',
    'mail.from': 'portal@example.com',
    'mail.inbox.host': '',
  });
}

async function testesGravados(): Promise<number> {
  const [l] = linhas<{ n: number }>(await db().execute(sql`SELECT COUNT(*) AS n FROM mail_tests`));
  return Number(l?.n ?? 0);
}

beforeAll(async () => {
  smtp = await SmtpFalso.iniciar({ auth: '' });
  amb = await montarAmbiente({ extra: arquivoDeEmail() });
  await limparFixtures(db(), P);
  await apagarSettings(db(), 'mail.', 'mail.layout.');
  await db().execute(sql`DELETE FROM mail_tests`);
  php = await ServidorPhp.iniciar(BANCO_TESTE, {}, { sessoesProprias: true });
  await criarUsuario(db(), {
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
  await apagarSettings(db(), 'mail.');
  await db().execute(sql`DELETE FROM mail_tests`);
  await db().execute(
    sql`DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE username LIKE ${`${P}%`})`,
  );
  await limparFixtures(db(), P);
  await limparTentativas(amb.deps);
  await php?.parar();
  await amb?.encerrar();
  await smtp?.parar();
});

const cicloNoPhp = () => cli.postar('index.php?m=admin&a=mail_inbox_test', { ciclo: '1', para: DESTINO });
const cicloNoNode = () =>
  amb.app.inject({
    method: 'POST',
    url: `${API}/admin/email/recebimento/teste`,
    ...comSessao(admin),
    payload: { ciclo: true, para: DESTINO },
  });

describe('ciclo completo do recebimento: PHP × app (AD88; XA22)', () => {
  it('fid2-01: "Enviar e-mails" desligado — nada sai dos dois lados e a mesma etapa ENVIO', async () => {
    await configurar('0');
    smtp.limpar();
    const antes = await testesGravados();
    const rp = await cicloNoPhp();
    expect(smtp.mensagens).toHaveLength(0);
    const rn = await cicloNoNode();
    expect(rn.statusCode).toBe(200);
    expect(smtp.mensagens).toHaveLength(0);
    const tela = resultadoDoPhp(rp.corpo);
    expect(tela).toEqual({ codigo: 'ENVIO', mensagem: N.envioDesligado });
    expect({ codigo: rn.json().codigo, mensagem: rn.json().mensagem }).toEqual(tela);
    // Nada saiu: o Node não consome o limite de 12 por hora (o PHP nem conta).
    expect(await testesGravados()).toBe(antes);
  }, 30_000);

  it('fid2-02: ligado — uma mensagem de cada lado, iguais, com a casca do portal', async () => {
    await configurar('1');
    smtp.limpar();
    const rp = await cicloNoPhp();
    expect(smtp.mensagens).toHaveLength(1);
    const doPhp = smtp.mensagens.map((m) => ({ ...m, dados: comparavel(m.dados) }));
    smtp.limpar();
    const rn = await cicloNoNode();
    expect(rn.statusCode).toBe(200);
    expect(smtp.mensagens).toHaveLength(1);
    const doNode = smtp.mensagens.map((m) => ({ ...m, dados: comparavel(m.dados) }));
    expect(doNode).toEqual(doPhp);
    // A casca (o layout padrão do portal) envolve o corpo do ciclo.
    expect(doNode[0]!.dados).toContain('<!DOCTYPE html>');
    expect(doNode[0]!.dados).toContain('<title>Teste de recebimento PORTAL-XXXXXX</title>');
    expect(doNode[0]!.dados).toContain('Se esta mensagem chegou, o envio e o recebimento estão funcionando.');
    // A procura, sem servidor de recebimento: o mesmo resultado na tela. O
    // PHP termina em 500 depois de guardar o resultado na sessão (PDA22: o
    // Audit::log recebe os detalhes no lugar do user_id) — a próxima abertura
    // da aba mostra o resultado, como veria quem recarregasse a página.
    expect(rp.status).toBe(500);
    const aba = await cli.get('index.php?m=admin&a=mail&tab=inbox');
    const tela = resultadoDoPhp(aba.corpo);
    expect(tela?.codigo).toBe('SEM_SERVIDOR');
    expect({ codigo: rn.json().codigo, mensagem: rn.json().mensagem }).toEqual(tela);
  }, 40_000);
});
