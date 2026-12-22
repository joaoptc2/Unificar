/**
 * TOTP (RFC 6238) — porte de Core\Totp: 6 dígitos, passo de 30 s, HMAC-SHA1,
 * janela de ±1 passo. Lê users.two_factor_secret como o PHP grava hoje: em
 * base32, EM CLARO (a cifra do segredo é tarefa da F1, docs/adr/0002).
 *
 * Melhoria sobre o PHP: anti-replay. O mesmo código vale por até 90 s
 * (janela ±1); quem o visse por cima do ombro, ou o capturasse num
 * phishing em tempo real, poderia reusá-lo. Aqui o último passo aceito de
 * cada usuário fica no Redis, e um código de passo igual ou anterior é
 * recusado.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PASSO_SEG = 30;

/** Base32 → bytes, tolerante como o PHP (ignora o que não é A-Z2-7). */
export function decodificarBase32(b32: string): Buffer {
  const limpo = b32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const c of limpo) {
    bits += ALFABETO.indexOf(c).toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

/** Bytes → base32 sem preenchimento, como o Totp::base32Encode do PHP. */
export function codificarBase32(bytes: Buffer): string {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let saida = '';
  for (let i = 0; i < bits.length; i += 5) {
    saida += ALFABETO[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  }
  return saida;
}

/** Totp::generateSecret: 20 bytes aleatórios em base32 (32 caracteres). */
export function gerarSegredoTotp(bytes = 20): string {
  return codificarBase32(randomBytes(bytes));
}

export function codigoTotp(segredo: string, passo: number): string {
  const contador = Buffer.alloc(8);
  contador.writeUInt32BE(Math.floor(passo / 2 ** 32), 0);
  contador.writeUInt32BE(passo >>> 0, 4);
  const hmac = createHmac('sha1', decodificarBase32(segredo)).update(contador).digest();
  const deslocamento = hmac[hmac.length - 1]! & 0x0f;
  const valor = (hmac.readUInt32BE(deslocamento) & 0x7fffffff) % 1_000_000;
  return String(valor).padStart(6, '0');
}

export function passoAtual(agoraMs: number): number {
  return Math.floor(agoraMs / 1000 / PASSO_SEG);
}

/**
 * Passo em que o código confere (dentro da janela), ou null. Mesmo filtro
 * do PHP: tira o que não é dígito e exige exatamente 6.
 */
export function passoDoCodigo(segredo: string, codigo: string, agoraMs: number, janela = 1): number | null {
  const digitos = codigo.replace(/\D/g, '');
  if (digitos.length !== 6) return null;
  const atual = passoAtual(agoraMs);
  const recebido = Buffer.from(digitos);
  for (let i = -janela; i <= janela; i++) {
    if (timingSafeEqual(Buffer.from(codigoTotp(segredo, atual + i)), recebido)) {
      return atual + i;
    }
  }
  return null;
}

// Grava o passo só se ele for MAIOR que o último aceito, atomicamente:
// duas requisições simultâneas com o mesmo código não passam as duas.
const SCRIPT_REIVINDICAR = `
local atual = tonumber(redis.call('GET', KEYS[1]) or '-1')
if tonumber(ARGV[1]) <= atual then return 0 end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return 1
`;

export class AntiReplayTotp {
  constructor(private readonly redis: Redis) {}

  /** true se o passo ainda não foi usado por este usuário (e o marca como usado). */
  async reivindicar(userId: number, passo: number): Promise<boolean> {
    // A chave vive o suficiente para cobrir a janela inteira (±1 passo).
    const r = await this.redis.eval(SCRIPT_REIVINDICAR, 1, `totp:ultimo:${userId}`, passo, PASSO_SEG * 4);
    return r === 1;
  }
}
