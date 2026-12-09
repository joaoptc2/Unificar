/**
 * Teto de requisições por IP no contexto público (@fastify/rate-limit com
 * contadores no Redis). É uma camada a mais, separada do limite de FALHAS
 * de login (login_attempts), que segue a semântica do PHP.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { API } from '../apoio/http';

let amb: AmbienteTeste;
beforeAll(async () => {
  amb = await montarAmbiente({
    extra: {
      RATE_LIMIT_LOGIN_PER_MIN: '3',
      RATE_LIMIT_PUBLIC_PER_MIN: '5',
      RATE_LIMIT_PAPEL_PUBLICO_PER_MIN: '2',
    },
  });
  await limparTentativas(amb.deps);
});
afterAll(async () => {
  await limparTentativas(amb.deps);
  await amb.encerrar();
});

describe('teto por IP', () => {
  it('login: a 4ª requisição no minuto recebe 429; outro IP segue livre', async () => {
    const tentar = (ip: string) =>
      amb.app.inject({
        method: 'POST',
        url: `${API}/auth/login`,
        payload: { login: '', senha: '' },
        headers: { 'x-forwarded-for': ip },
      });
    for (let i = 0; i < 3; i++) expect((await tentar('192.0.2.1')).statusCode).toBe(400);
    const barrado = await tentar('192.0.2.1');
    expect(barrado.statusCode).toBe(429);
    expect(barrado.json()).toEqual({
      erro: 'muitas_requisicoes',
      mensagem: 'Muitas requisições. Aguarde um minuto e tente novamente.',
    });
    expect((await tentar('192.0.2.2')).statusCode).toBe(400);
  });

  it('a página da cópia pública tem teto próprio, menor (seg-03)', async () => {
    const pagina = () =>
      amb.app.inject({
        method: 'GET',
        url: `${API}/publico/intranet/documento/pagina?token=00`,
        headers: { 'x-forwarded-for': '192.0.2.30' },
      });
    const json = () =>
      amb.app.inject({
        method: 'GET',
        url: `${API}/publico/intranet/documento?token=00`,
        headers: { 'x-forwarded-for': '192.0.2.30' },
      });
    const codigos = [];
    for (let i = 0; i < 3; i++) codigos.push((await pagina()).statusCode);
    expect(codigos).toEqual([404, 404, 429]);
    // o JSON da cópia (leve) continua no teto comum do contexto público
    expect((await json()).statusCode).toBe(404);
  });

  it('o X-Forwarded-For só vale vindo do proxy local (127.0.0.1)', async () => {
    const deFora = (n: number) =>
      amb.app.inject({
        method: 'GET',
        url: `${API}/marca`,
        remoteAddress: '198.51.100.20',
        headers: { 'x-forwarded-for': `10.9.9.${n}` },
      });
    // Trocar o X-Forwarded-For a cada pedido não escapa do teto: vale o IP real.
    const codigos = [];
    for (let i = 0; i < 6; i++) codigos.push((await deFora(i)).statusCode);
    expect(codigos).toEqual([200, 200, 200, 200, 200, 429]);
  });
});
