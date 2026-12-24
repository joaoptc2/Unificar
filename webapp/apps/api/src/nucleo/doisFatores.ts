/**
 * Ativar e desativar a verificação em duas etapas pela própria pessoa
 * (docs/porte-administracao.md AD16–AD20; XA8).
 *
 *  - Configurar: segredo novo (Totp::generateSecret, 20 bytes em base32)
 *    guardado no Redis amarrado à sessão (`2fa:configurando:<HMAC da
 *    sessão>`, 10 minutos) — no PHP, na sessão. Um novo clique troca o
 *    segredo; o logout o apaga. A URI otpauth é a do PHP, com o emissor =
 *    nome da marca da unidade da sessão; o QR é desenhado na própria tela.
 *  - Ativar: código válido para o segredo em configuração (janela ±1, só
 *    dígitos, 6) → grava two_factor_secret EM CLARO (ADR 0002; DA6, padrão a
 *    confirmar pelo dono) e two_factor_enabled = 1; audita `2fa.enable` com
 *    `{"qr":"local"}`, a marca que sql/consultas/2fa-qr-externo-producao.sql
 *    usa (U1).
 *  - Desativar: código válido para o segredo gravado → apaga; audita
 *    `2fa.disable`.
 *
 * XA8 (o PHP não tem, PDA10): limite `conf2fa:<id>` em login_attempts (5 em
 * 15 minutos, reservado antes de conferir, como o do login) e o anti-replay
 * do mesmo passo (AntiReplayTotp, compartilhado com a entrada).
 */
import type { Redis } from 'ioredis';
import type { Db } from '@unificar/db';
import { Administracao } from '@unificar/shared';
import { atualizarConta, type GravadorDeContas } from './contas';
import { LimiteLogin } from './limiteLogin';
import { AntiReplayTotp, gerarSegredoTotp, passoDoCodigo } from './totp';

const A = Administracao;

export function chaveDaConfiguracao(chaveDaSessao: string): string {
  return `2fa:configurando:${chaveDaSessao}`;
}

export interface ContextoDoisFatores {
  db: Db;
  redis: Redis;
  gravador: GravadorDeContas;
  /** HMAC da sessão (ArmazemSessoes.chaveDaSessao). */
  chaveDaSessao: string;
  usuario: {
    id: number;
    email: string;
    isAdmin: boolean;
    twoFactorEnabled: boolean;
    twoFactorSecret: string | null;
  };
}

/** O segredo em configuração desta sessão, se houver (para o estado da tela). */
export async function segredoEmConfiguracao(
  redis: Redis,
  chaveDaSessao: string,
  userId: number,
): Promise<string | null> {
  const bruto = await redis.get(chaveDaConfiguracao(chaveDaSessao));
  if (!bruto) return null;
  try {
    const v = JSON.parse(bruto) as { u: number; s: string };
    return v.u === userId && /^[A-Z2-7]{32}$/.test(v.s) ? v.s : null;
  } catch {
    return null;
  }
}

/** Configurar (C/auth.php:238-245): segredo novo, guardado 10 minutos amarrado à sessão. */
export async function configurarDoisFatores(
  ctx: ContextoDoisFatores,
  emissor: string,
): Promise<Administracao.ConfiguracaoDoisFatores> {
  const segredo = gerarSegredoTotp(A.BYTES_SEGREDO_2FA);
  await ctx.redis.set(
    chaveDaConfiguracao(ctx.chaveDaSessao),
    JSON.stringify({ u: ctx.usuario.id, s: segredo }),
    'EX',
    A.VALIDADE_CONFIGURACAO_2FA_S,
  );
  return { chave: segredo, uri: A.uriOtpauth(segredo, ctx.usuario.email, emissor) };
}

export async function descartarConfiguracao(redis: Redis, chaveDaSessao: string): Promise<void> {
  await redis.del(chaveDaConfiguracao(chaveDaSessao));
}

export type ResultadoCodigo = { ok: true } | { ok: false; status: 400 | 429; erro: string; mensagem: string };

function limiteDoCodigo(db: Db): LimiteLogin {
  return new LimiteLogin(db, {
    maxTentativas: A.LIMITE_CODIGO_2FA.tentativas,
    janelaMin: A.LIMITE_CODIGO_2FA.janelaMin,
  });
}

/**
 * Confere o código com o limite `conf2fa:<id>` e o anti-replay: a falha é
 * reservada antes de conferir; o acerto apaga as falhas da chave.
 */
async function conferirCodigo(
  ctx: ContextoDoisFatores,
  segredo: string,
  codigo: string,
  mensagemErro: string,
): Promise<ResultadoCodigo> {
  const limite = limiteDoCodigo(ctx.db);
  const chave = `conf2fa:${ctx.usuario.id}`;
  const reserva = await limite.reservar([chave], null);
  if (reserva.bloqueado) {
    return {
      ok: false,
      status: 429,
      erro: 'bloqueado',
      mensagem: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
    };
  }
  const passo = passoDoCodigo(segredo, codigo, Date.now());
  const aceito = passo !== null && (await new AntiReplayTotp(ctx.redis).reivindicar(ctx.usuario.id, passo));
  if (!aceito) return { ok: false, status: 400, erro: 'codigo', mensagem: mensagemErro };
  await limite.desfazer(reserva);
  await limite.registrarSoChave(chave, true);
  return { ok: true };
}

/** Ativar (C/auth.php:247-262). */
export async function ativarDoisFatores(ctx: ContextoDoisFatores, codigo: string): Promise<ResultadoCodigo> {
  const segredo = await segredoEmConfiguracao(ctx.redis, ctx.chaveDaSessao, ctx.usuario.id);
  if (!segredo) {
    return {
      ok: false,
      status: 400,
      erro: 'configuracao_expirada',
      mensagem: A.MENSAGENS_ADMINISTRACAO.doisFatoresConfigurarDeNovo,
    };
  }
  const r = await conferirCodigo(ctx, segredo, codigo, A.MENSAGENS_ADMINISTRACAO.doisFatoresNaoAtivado);
  if (!r.ok) return r;
  await atualizarConta(ctx.db, ctx.gravador, ctx.usuario.id, {
    campos: { two_factor_secret: segredo, two_factor_enabled: 1 },
  });
  await descartarConfiguracao(ctx.redis, ctx.chaveDaSessao);
  return { ok: true };
}

/** Desativar (C/auth.php:264-276): só com o 2FA ativo e o código do segredo gravado. */
export async function desativarDoisFatores(
  ctx: ContextoDoisFatores,
  codigo: string,
): Promise<ResultadoCodigo> {
  const erro = A.MENSAGENS_ADMINISTRACAO.doisFatoresContinuaAtivo;
  if (!ctx.usuario.twoFactorEnabled || !ctx.usuario.twoFactorSecret) {
    return { ok: false, status: 400, erro: 'codigo', mensagem: erro };
  }
  const r = await conferirCodigo(ctx, ctx.usuario.twoFactorSecret, codigo, erro);
  if (!r.ok) return r;
  await atualizarConta(ctx.db, ctx.gravador, ctx.usuario.id, {
    campos: { two_factor_secret: null, two_factor_enabled: 0 },
  });
  return { ok: true };
}
