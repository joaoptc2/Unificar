/**
 * Armazém de sessões no Redis: expiração por inatividade (8 h) e por teto
 * absoluto, revogação de todas as sessões de um usuário, ID malformado e a
 * etapa pendente do 2FA. O relógio é injetado; o Redis é o real, com
 * prefixo próprio.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ArmazemSessoes, type NovaSessao } from '../../src/nucleo/sessao';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';

const HORA = 3600_000;
let amb: AmbienteTeste;
let agora = 1_700_000_000_000;
let armazem: ArmazemSessoes;

const nova = (userId: number): NovaSessao => ({
  userId,
  nome: 'Teste',
  email: 't@t',
  avatar: null,
  loginEm: Math.floor(agora / 1000),
  pwdEpoch: 0,
  backupEpoch: 0,
  hospitalId: 1,
  hospitalNome: 'Hospital',
});

beforeAll(async () => {
  amb = await montarAmbiente();
  armazem = new ArmazemSessoes(amb.deps.redis, 'segredo-de-teste-com-mais-de-32-caracteres', {
    inatividadeSeg: 8 * 3600,
    tetoSeg: 12 * 3600,
    agora: () => agora,
  });
});
afterAll(async () => {
  await amb.encerrar();
});

describe('ArmazemSessoes', () => {
  it('cria com ID de 256 bits e CSRF de 64 hex, e guarda só o HMAC do ID no Redis', async () => {
    const { id, sessao } = await armazem.criar(nova(1));
    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sessao.csrf).toMatch(/^[0-9a-f]{64}$/);
    const prefixo = amb.deps.config.REDIS_PREFIX;
    const chaves = await amb.deps.redis.keys(`${prefixo}sess:*`);
    expect(chaves.length).toBeGreaterThan(0);
    expect(chaves.some((c) => c.includes(id))).toBe(false);
  });

  it('renova a inatividade a cada uso', async () => {
    const { id } = await armazem.criar(nova(2));
    agora += 7 * HORA;
    expect(await armazem.ler(id)).not.toBeNull(); // o uso renova
    agora += 4 * HORA; // 11 h desde a criação, 4 h desde o último uso
    expect(await armazem.ler(id)).not.toBeNull();
  });

  it('respeita o teto absoluto mesmo com uso contínuo', async () => {
    const { id } = await armazem.criar(nova(3));
    for (let i = 0; i < 11; i++) {
      agora += HORA;
      expect(await armazem.ler(id)).not.toBeNull();
    }
    agora += 2 * HORA; // 13 h desde a criação
    expect(await armazem.ler(id)).toBeNull();
    agora += 1;
    expect(await armazem.ler(id)).toBeNull(); // e foi apagada
  });

  it('derruba a sessão parada há mais de 8 h', async () => {
    const { id } = await armazem.criar(nova(4));
    agora += 8 * HORA + 1000;
    expect(await armazem.ler(id)).toBeNull();
  });

  it('destruir() apaga; ID malformado ou desconhecido é null', async () => {
    const { id } = await armazem.criar(nova(5));
    await armazem.destruir(id);
    expect(await armazem.ler(id)).toBeNull();
    expect(await armazem.ler('curto')).toBeNull();
    expect(await armazem.ler(undefined)).toBeNull();
    expect(await armazem.ler('x'.repeat(43))).toBeNull();
  });

  it('destruirTodasDoUsuario() poupa só a sessão indicada', async () => {
    const a = await armazem.criar(nova(6));
    const b = await armazem.criar(nova(6));
    const c = await armazem.criar(nova(6));
    const outra = await armazem.criar(nova(7));
    expect(await armazem.destruirTodasDoUsuario(6, b.id)).toBe(2);
    expect(await armazem.ler(a.id)).toBeNull();
    expect(await armazem.ler(b.id)).not.toBeNull();
    expect(await armazem.ler(c.id)).toBeNull();
    expect(await armazem.ler(outra.id)).not.toBeNull();
  });

  it('o toque de cada requisição não desfaz uma gravação concorrente', async () => {
    const { id } = await armazem.criar(nova(8));
    const lidaAntes = (await armazem.ler(id))!; // requisição A lê
    const outra = (await armazem.ler(id))!; // requisição B lê
    outra.pwdEpoch = 99; // B troca a senha e regrava
    await armazem.gravar(id, outra);
    agora += 1000;
    expect(lidaAntes.pwdEpoch).toBe(0);
    expect((await armazem.ler(id))!.pwdEpoch).toBe(99); // o toque de A não regravou os dados
  });

  it('não recria uma sessão que expirou entre a leitura e o toque', async () => {
    const { id, sessao } = await armazem.criar(nova(10));
    await armazem.destruir(id);
    await armazem.gravar(id, sessao);
    expect(await armazem.ler(id)).toBeNull();
  });

  it('a etapa pendente do 2FA dura 5 minutos', async () => {
    const id = await armazem.criarPendente2fa(9);
    expect(await armazem.lerPendente2fa(id)).toEqual({ userId: 9 });
    agora += 301_000;
    expect(await armazem.lerPendente2fa(id)).toBeNull();
  });
});
