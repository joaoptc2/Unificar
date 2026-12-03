/**
 * Troca de senha (regras do password_save do PHP, hash legível pelo PHP,
 * revogação das outras sessões) e o segundo fator TOTP (etapa pendente,
 * limite de tentativas "2fa:<id>", anti-replay).
 */
import { and, desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, users } from '@unificar/db';
import { MENSAGENS_SENHA } from '@unificar/shared';
import { MENSAGENS_LOGIN } from '../../src/nucleo/autenticacao';
import { codigoTotp, passoAtual } from '../../src/nucleo/totp';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, valorCookie, type Sessao } from '../apoio/http';
import { consultarPhp } from '../apoio/php';

const P = 'tsenha_';
const SENHA = 'Senha@Forte1';
const SEGREDO = 'JBSWY3DPEHPK3PXP';
let amb: AmbienteTeste;
const ids: Record<string, number> = {};

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  ids.troca = await criarUsuario(db, { username: `${P}troca`, senha: SENHA });
  ids.doisFatores = await criarUsuario(db, { username: `${P}2fa`, senha: SENHA, segredo2fa: SEGREDO });
});

afterAll(async () => {
  await limparFixtures(amb.deps.banco.db, P);
  await limparTentativas(amb.deps);
  await amb.encerrar();
});

beforeEach(async () => {
  await limparTentativas(amb.deps);
});

const trocar = (s: Sessao, corpo: Record<string, string>) =>
  amb.app.inject({ method: 'POST', url: `${API}/auth/senha`, payload: corpo, ...comSessao(s) });

describe('troca de senha', () => {
  it('aplica as regras do PHP, na ordem do PHP', async () => {
    const { sessao } = await entrar(amb.app, `${P}troca`, SENHA);
    const s = sessao!;
    const casos: [Record<string, string>, string][] = [
      [
        { senhaAtual: 'errada', novaSenha: 'outra-senha-1', confirmacao: 'outra-senha-1' },
        MENSAGENS_SENHA.atualIncorreta,
      ],
      [{ novaSenha: 'outra-senha-1', confirmacao: 'outra-senha-1' }, MENSAGENS_SENHA.atualIncorreta],
      [{ senhaAtual: SENHA, novaSenha: 'curta', confirmacao: 'curta' }, MENSAGENS_SENHA.curta],
      [
        { senhaAtual: SENHA, novaSenha: 'outra-senha-1', confirmacao: 'outra-senha-2' },
        MENSAGENS_SENHA.confirmacao,
      ],
    ];
    for (const [corpo, mensagem] of casos) {
      const r = await trocar(s, corpo);
      expect(r.statusCode).toBe(400);
      expect(r.json().mensagem).toBe(mensagem);
    }
  });

  it('grava $2y$12$ que o PHP aceita, mantém esta sessão e derruba as outras', async () => {
    const db = amb.deps.banco.db;
    const atual = (await entrar(amb.app, `${P}troca`, SENHA)).sessao!;
    const outra = (await entrar(amb.app, `${P}troca`, SENHA)).sessao!;
    // "çãõé" tem 4 letras e 8 bytes: o PHP aceita (strlen), então aqui também.
    const nova = 'çãõé';
    const r = await trocar(atual, { senhaAtual: SENHA, novaSenha: nova, confirmacao: nova });
    expect(r.statusCode).toBe(200);

    const [u] = await db.select().from(users).where(eq(users.id, ids.troca!));
    expect(u!.passwordHash).toMatch(/^\$2y\$12\$/);
    expect(u!.forcePasswordChange).toBe(false);
    expect(u!.passwordChangedAt).not.toBeNull();
    expect(consultarPhp<boolean>([{ tipo: 'passwordVerify', senha: nova, hash: u!.passwordHash }])).toEqual([
      true,
    ]);

    const me = (s: Sessao) =>
      amb.app.inject({ method: 'GET', url: `${API}/auth/me`, cookies: { unificar_sessao: s.cookie } });
    expect((await me(atual)).statusCode).toBe(200);
    expect((await me(outra)).statusCode).toBe(401);

    const [linha] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.userId, ids.troca!), eq(auditLog.action, 'password.change')))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(linha).toMatchObject({ entity: 'users', entityId: String(ids.troca), module: null });

    // A senha nova vale no login; a antiga não.
    expect((await entrar(amb.app, `${P}troca`, SENHA)).res.statusCode).toBe(401);
    await limparTentativas(amb.deps);
    expect((await entrar(amb.app, `${P}troca`, nova)).res.statusCode).toBe(200);
  });
});

describe('segundo fator (TOTP)', () => {
  async function etapa1(): Promise<string> {
    const { res } = await entrar(amb.app, `${P}2fa`, SENHA);
    expect(res.json()).toEqual({ etapa: '2fa' });
    expect(valorCookie(res, 'unificar_sessao')).toBeUndefined(); // nenhuma sessão antes do 2º fator
    return valorCookie(res, 'unificar_2fa')!;
  }
  const etapa2 = (pendente: string | undefined, codigo: string) =>
    amb.app.inject({
      method: 'POST',
      url: `${API}/auth/2fa`,
      payload: { codigo },
      ...(pendente ? { cookies: { unificar_2fa: pendente } } : {}),
    });

  it('sem a etapa 1 (ou com ela expirada) recusa', async () => {
    const r = await etapa2(undefined, '123456');
    expect(r.statusCode).toBe(401);
    expect(r.json().mensagem).toBe(MENSAGENS_LOGIN.verificacaoExpirada);
  });

  it('código certo abre a sessão; o mesmo código não serve duas vezes (anti-replay)', async () => {
    const codigo = codigoTotp(SEGREDO, passoAtual(Date.now()));
    const pendente = await etapa1();
    const ok = await etapa2(pendente, codigo);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ etapa: 'ok', trocarSenha: false });
    expect(valorCookie(ok, 'unificar_sessao')).toBeDefined();

    // Reuso do código (outro navegador que o viu): recusado.
    const outra = await etapa1();
    const replay = await etapa2(outra, codigo);
    expect(replay.statusCode).toBe(401);
    expect(replay.json().mensagem).toBe(MENSAGENS_LOGIN.codigoInvalido);
  });

  it('5 códigos errados descartam a etapa e bloqueiam o 2º fator', async () => {
    const pendente = await etapa1();
    for (let i = 0; i < 5; i++) expect((await etapa2(pendente, '000000')).statusCode).toBe(401);
    const bloqueado = await etapa2(pendente, codigoTotp(SEGREDO, passoAtual(Date.now()) + 1));
    expect(bloqueado.statusCode).toBe(429);
    expect(bloqueado.json().mensagem).toBe(MENSAGENS_LOGIN.codigoBloqueado);
    // e a etapa foi descartada
    expect((await etapa2(pendente, '000000')).statusCode).toBe(401);
  });
});
