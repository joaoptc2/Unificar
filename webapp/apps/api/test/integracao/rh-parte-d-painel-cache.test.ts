/**
 * Cache do painel do RH com pedidos ao mesmo tempo (docs/porte-rh-parte-d.md
 * §17.7, achado da medição da etapa Integrar): com o cache vazio, os pedidos
 * que chegam juntos esperam UM cálculo por chave (o bloco de vacinas lê todos
 * os ativos e todos os registros na memória; 20 painéis frios ao mesmo tempo
 * passavam de 550 MB de heap com 9 000 ativos), e o cálculo que uma gravação
 * tornou velho (esquecerPainel no meio dele) não é servido a quem chega
 * depois nem gravado no cache.
 *
 * Usa o montarPainel com carregadores de teste (o registro é parâmetro), sobre
 * o Redis do ambiente de testes (o keyPrefix aleatório do ambiente).
 */
import type { FastifyRequest } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chaveDoBlocoDoPainel, chavePainel, esquecerPainel, hoje } from '../../src/modulos/rh/comum';
import {
  LeituraPesadaRhLotada,
  NA_FILA_LEITURA_PESADA_RH,
  VAGAS_LEITURA_PESADA_RH,
  comVagaDeLeituraPesadaRh,
} from '../../src/modulos/rh/leiturasPesadas';
import { CARREGADORES_PAINEL, montarPainel, type ContextoDoPainel } from '../../src/modulos/rh/painel';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';

let amb: AmbienteTeste;
const req = { log: { warn: () => {} } } as unknown as FastifyRequest;
const pode = async () => true;
const contexto = (): ContextoDoPainel => ({ db: amb.deps.banco.db, dia: hoje(), usuarioId: 1 });

/** Uma promessa que o teste resolve quando quer (o cálculo "demorado"). */
function portao<T>() {
  let abrir!: (v: T) => void;
  const aberto = new Promise<T>((r) => (abrir = r));
  return { aberto, abrir };
}

beforeAll(async () => {
  amb = await montarAmbiente();
});

afterAll(async () => {
  await esquecerPainel(amb.deps.redis);
  await amb?.encerrar();
});

describe('cache do painel do RH com pedidos ao mesmo tempo', () => {
  it('10 pedidos com o cache vazio calculam o bloco de vacinas uma vez só e recebem o mesmo valor', async () => {
    await esquecerPainel(amb.deps.redis);
    let calculos = 0;
    const p = portao<void>();
    const registro = {
      vacinas: async () => {
        calculos++;
        await p.aberto;
        return { vencida: 1, vencendo: 2, pendente: 3, funcionarios: 4 };
      },
    };
    const pedidos = Array.from({ length: 10 }, () =>
      montarPainel(amb.deps.redis, contexto(), pode, req, registro),
    );
    await new Promise((r) => setTimeout(r, 50));
    p.abrir();
    const blocos = await Promise.all(pedidos);
    expect(calculos).toBe(1);
    for (const b of blocos)
      expect(b.vacinas).toEqual({ vencida: 1, vencendo: 2, pendente: 3, funcionarios: 4 });
    // O valor foi para o cache: o próximo pedido nem chama o carregador.
    await montarPainel(amb.deps.redis, contexto(), pode, req, registro);
    expect(calculos).toBe(1);
  });

  it('o mesmo vale para o valor comum (blocos sem chave própria)', async () => {
    await esquecerPainel(amb.deps.redis);
    let calculos = 0;
    const p = portao<void>();
    const registro = {
      admissoes_30_dias: async () => {
        calculos++;
        await p.aberto;
        return 7;
      },
    };
    const pedidos = Array.from({ length: 10 }, () =>
      montarPainel(amb.deps.redis, contexto(), pode, req, registro),
    );
    await new Promise((r) => setTimeout(r, 50));
    p.abrir();
    const blocos = await Promise.all(pedidos);
    expect(calculos).toBe(1);
    for (const b of blocos) expect(b.admissoes_30_dias).toBe(7);
    expect(JSON.parse((await amb.deps.redis.get(chavePainel())) ?? 'null')).toEqual({ admissoes_30_dias: 7 });
  });

  it('a gravação no meio do cálculo: quem chega depois espera o velho acabar, recalcula, e o valor velho não vai ao cache', async () => {
    await esquecerPainel(amb.deps.redis);
    const velho = portao<void>();
    const novo = portao<void>();
    let n = 0;
    const registro = {
      vacinas: async () => {
        const meu = ++n;
        await (meu === 1 ? velho.aberto : novo.aberto);
        return { vencida: meu, vencendo: 0, pendente: 0, funcionarios: 0 };
      },
    };
    const antes = montarPainel(amb.deps.redis, contexto(), pode, req, registro);
    await new Promise((r) => setTimeout(r, 30));
    // Uma gravação (cadastro, vacina, desligamento...) esquece o painel enquanto o cálculo corre.
    await esquecerPainel(amb.deps.redis);
    const depois = montarPainel(amb.deps.redis, contexto(), pode, req, registro);
    await new Promise((r) => setTimeout(r, 30));
    // carga1-01: nada de um segundo cálculo ao lado do velho.
    expect(n).toBe(1);
    velho.abrir();
    expect((await antes).vacinas).toEqual({ vencida: 1, vencendo: 0, pendente: 0, funcionarios: 0 });
    await new Promise((r) => setTimeout(r, 30));
    expect(n).toBe(2);
    novo.abrir();
    expect((await depois).vacinas).toEqual({ vencida: 2, vencendo: 0, pendente: 0, funcionarios: 0 });
    const guardado = JSON.parse((await amb.deps.redis.get(chaveDoBlocoDoPainel('vacinas'))) ?? 'null');
    expect(guardado).toEqual({ vencida: 2, vencendo: 0, pendente: 0, funcionarios: 0 });
  });

  it('carga1-01: gravações intercaladas com painéis contínuos nunca abrem dois cálculos da mesma chave', async () => {
    await esquecerPainel(amb.deps.redis);
    let correndo = 0;
    let maximo = 0;
    let calculos = 0;
    const registro = {
      vacinas: async () => {
        calculos++;
        correndo++;
        maximo = Math.max(maximo, correndo);
        await new Promise((r) => setTimeout(r, 40));
        correndo--;
        return { vencida: calculos, vencendo: 0, pendente: 0, funcionarios: 0 };
      },
    };
    const pedidos: Promise<unknown>[] = [];
    // 30 rodadas: um painel e uma gravação a cada 5 ms (o "agressivo" da medição, comprimido).
    for (let i = 0; i < 30; i++) {
      pedidos.push(montarPainel(amb.deps.redis, contexto(), pode, req, registro));
      await esquecerPainel(amb.deps.redis);
      await new Promise((r) => setTimeout(r, 5));
    }
    await Promise.all(pedidos);
    expect(maximo).toBe(1);
    expect(calculos).toBeLessThan(30);
  });

  it('carga1-01: o bloco de vacinas entra nas vagas das leituras pesadas (lotadas, recusa sem calcular)', async () => {
    await esquecerPainel(amb.deps.redis);
    const segura = portao<void>();
    const ocupantes = Array.from({ length: VAGAS_LEITURA_PESADA_RH + NA_FILA_LEITURA_PESADA_RH }, () =>
      comVagaDeLeituraPesadaRh(() => segura.aberto),
    );
    await new Promise((r) => setTimeout(r, 20));
    let calculou = false;
    const espiao = { ...contexto() };
    await expect(
      CARREGADORES_PAINEL.vacinas(espiao).then((v) => {
        calculou = true;
        return v;
      }),
    ).rejects.toBeInstanceOf(LeituraPesadaRhLotada);
    expect(calculou).toBe(false);
    segura.abrir();
    await Promise.all(ocupantes);
    // Com vaga, calcula de novo normalmente.
    await expect(CARREGADORES_PAINEL.vacinas(contexto())).resolves.toHaveProperty('vencida');
  });

  it('carga1-vc-01: sem vaga, o bloco de vacinas sai null para todos os que esperavam, os outros saem inteiros e nada vai ao cache', async () => {
    await esquecerPainel(amb.deps.redis);
    let lotado = true;
    let calculos = 0;
    const p = portao<void>();
    const registro = {
      contagem_por_status: async () => ({ ativo: 1, afastado: 0, desligado: 0, total: 1 }),
      vacinas: async () => {
        await p.aberto;
        if (lotado) throw new LeituraPesadaRhLotada();
        calculos++;
        return { vencida: 3, vencendo: 0, pendente: 0, funcionarios: 0 };
      },
      validacoes_vacina: async () => 2,
    };
    // Cinco painéis frios ao mesmo tempo: um cálculo só, e a recusa dele chega a todos como "indisponível".
    const pedidos = Array.from({ length: 5 }, () =>
      montarPainel(amb.deps.redis, contexto(), pode, req, registro),
    );
    await new Promise((r) => setTimeout(r, 30));
    p.abrir();
    for (const b of await Promise.all(pedidos)) {
      expect(b).toEqual({
        contagem_por_status: { ativo: 1, afastado: 0, desligado: 0, total: 1 },
        vacinas: null,
        validacoes_vacina: 2,
      });
    }
    expect(await amb.deps.redis.get(chaveDoBlocoDoPainel('vacinas'))).toBeNull();
    // Com vaga, o próximo painel calcula e guarda (o null não ficou no cache por 300 s).
    lotado = false;
    expect((await montarPainel(amb.deps.redis, contexto(), pode, req, registro)).vacinas).toEqual({
      vencida: 3,
      vencendo: 0,
      pendente: 0,
      funcionarios: 0,
    });
    expect(calculos).toBe(1);
    expect(JSON.parse((await amb.deps.redis.get(chaveDoBlocoDoPainel('vacinas'))) ?? 'null')).toEqual({
      vencida: 3,
      vencendo: 0,
      pendente: 0,
      funcionarios: 0,
    });
  });

  it('carga1-vc-01: outro erro do bloco não vira "indisponível" (o painel falha como antes)', async () => {
    await esquecerPainel(amb.deps.redis);
    const registro = {
      vacinas: async (): Promise<never> => {
        throw new Error('falha qualquer');
      },
    };
    await expect(montarPainel(amb.deps.redis, contexto(), pode, req, registro)).rejects.toThrow(
      'falha qualquer',
    );
  });
});
