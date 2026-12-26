/**
 * A senha da caixa de e-mail pessoal NUNCA vai ao banco (MS91, DMS4, XMS14):
 * vive no hash da sessão no Redis, cifrada (AES-256-GCM) com uma chave que
 * não está no Redis — derivada (HKDF-SHA256) da APP_KEY com o identificador
 * da sessão (o do cookie, que o Redis não guarda: lá só há o HMAC dele) e o
 * id da pessoa. Quem lê o Redis inteiro não lê a senha; outra sessão da
 * mesma pessoa não a decifra. Sai no "Trancar", no logout e na expiração
 * (morre com o hash da sessão). Nunca em log, auditoria ou erro.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { ArmazemSessoes } from '../../../nucleo/sessao';

export const CAMPO_SENHA = 'meu_email_senha';

function chave(appKey: string, idSessao: string, userId: number): Buffer {
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(appKey, 'utf8'),
      Buffer.from(idSessao, 'utf8'),
      `meu.email.senha:${userId}`,
      32,
    ),
  );
}

export function cifrarSenha(senha: string, appKey: string, idSessao: string, userId: number): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave(appKey, idSessao, userId), iv);
  const corpo = Buffer.concat([c.update(senha, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corpo]).toString('base64');
}

export function decifrarSenha(guardado: string, appKey: string, idSessao: string, userId: number): string {
  try {
    const b = Buffer.from(guardado, 'base64');
    if (b.length < 29) return '';
    const d = createDecipheriv('aes-256-gcm', chave(appKey, idSessao, userId), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export interface CofreDaSessao {
  sessoes: ArmazemSessoes;
  appKey: string;
  idSessao: string;
  userId: number;
}

export async function guardarSenha(c: CofreDaSessao, senha: string): Promise<boolean> {
  return c.sessoes.gravarExtra(c.idSessao, CAMPO_SENHA, cifrarSenha(senha, c.appKey, c.idSessao, c.userId));
}

/** A senha desta sessão, ou '' (trancada, outra sessão, chave trocada). */
export async function lerSenha(c: CofreDaSessao): Promise<string> {
  const g = await c.sessoes.lerExtra(c.idSessao, CAMPO_SENHA);
  return g ? decifrarSenha(g, c.appKey, c.idSessao, c.userId) : '';
}

export async function esquecerSenha(c: CofreDaSessao): Promise<void> {
  await c.sessoes.apagarExtra(c.idSessao, CAMPO_SENHA);
}
