/**
 * TOTP: códigos idênticos aos do Core\Totp do PHP (rodado no teste), janela
 * de ±1 passo e o anti-replay no Redis.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AntiReplayTotp, codigoTotp, decodificarBase32, passoDoCodigo } from '../../src/nucleo/totp';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { consultarPhp } from '../apoio/php';

describe('codigoTotp × Totp::code', () => {
  it('gera os mesmos códigos que o PHP', () => {
    const casos = [
      { secret: 'JBSWY3DPEHPK3PXP', slice: 1 },
      { secret: 'JBSWY3DPEHPK3PXP', slice: 59_000_000 },
      { secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', slice: 1 },
      { secret: 'gezd gnbv-gy3t', slice: 12345 }, // tolerância a espaço, hífen e minúscula
      { secret: 'ORSXG5A', slice: 0 }, // bits que não fecham um byte
    ];
    const php = consultarPhp<string>(casos.map((c) => ({ tipo: 'totp', ...c })));
    expect(casos.map((c) => codigoTotp(c.secret, c.slice))).toEqual(php);
  });

  it('vetor da RFC 6238 (SHA-1, T=59 s → 94287082, 6 dígitos: 287082)', () => {
    const segredo = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
    expect(decodificarBase32(segredo).toString()).toBe('12345678901234567890');
    expect(codigoTotp(segredo, Math.floor(59 / 30))).toBe('287082');
  });
});

describe('passoDoCodigo (janela ±1, filtro do PHP)', () => {
  const segredo = 'JBSWY3DPEHPK3PXP';
  const agora = 1_700_000_000_000;
  const passo = Math.floor(agora / 30000);

  it('aceita o passo atual e os vizinhos, e recusa fora da janela', () => {
    expect(passoDoCodigo(segredo, codigoTotp(segredo, passo), agora)).toBe(passo);
    expect(passoDoCodigo(segredo, codigoTotp(segredo, passo - 1), agora)).toBe(passo - 1);
    expect(passoDoCodigo(segredo, codigoTotp(segredo, passo + 1), agora)).toBe(passo + 1);
    expect(passoDoCodigo(segredo, codigoTotp(segredo, passo + 2), agora)).toBeNull();
  });

  it('tira o que não é dígito e exige exatamente 6', () => {
    const c = codigoTotp(segredo, passo);
    expect(passoDoCodigo(segredo, `${c.slice(0, 3)} ${c.slice(3)}`, agora)).toBe(passo);
    expect(passoDoCodigo(segredo, c.slice(0, 5), agora)).toBeNull();
    expect(passoDoCodigo(segredo, c + '1', agora)).toBeNull();
  });
});

describe('anti-replay', () => {
  let amb: AmbienteTeste;
  beforeAll(async () => {
    amb = await montarAmbiente();
  });
  afterAll(async () => {
    await amb.encerrar();
  });

  it('aceita cada passo uma vez e recusa passos anteriores', async () => {
    const ar = new AntiReplayTotp(amb.deps.redis);
    expect(await ar.reivindicar(42, 1000)).toBe(true);
    expect(await ar.reivindicar(42, 1000)).toBe(false);
    expect(await ar.reivindicar(42, 999)).toBe(false);
    expect(await ar.reivindicar(42, 1001)).toBe(true);
    expect(await ar.reivindicar(43, 1000)).toBe(true); // outro usuário, contador próprio
  });
});
