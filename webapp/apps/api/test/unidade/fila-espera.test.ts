/**
 * A espera mínima entre as tentativas da fila de e-mail (decisão do dono,
 * 23/12/2026; XN31; docs/porte-nucleo.md §21) mora num lugar só —
 * Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos, no contrato compartilhado —
 * e é dela que sai a condição do lote de processarFila. Aqui, sem banco: o
 * valor, a conta das 3 tentativas e o SQL da condição com os parâmetros que
 * vão ao MariaDB (a regra em si roda no banco, contra o NOW() dele: o
 * comportamento está em test/integracao/nucleo-fila-espera.test.ts).
 */
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';
import { condicaoDoLote, ESPERA_ENTRE_TENTATIVAS_MIN } from '../../src/nucleo/email/fila';

const F = Nucleo.FILA_EMAIL;
const paraSql = (q: ReturnType<typeof condicaoDoLote>) => new MySqlDialect().sqlToQuery(q);

describe('espera entre as tentativas da fila (XN31)', () => {
  it('o padrão é 60 min, nunca menos que a reserva de 10 min (uma linha em envio não é tomada)', () => {
    expect(F.esperaEntreTentativasMinutos).toBe(60);
    expect(F.reservaMinutos).toBe(10);
    expect(ESPERA_ENTRE_TENTATIVAS_MIN).toBe(60);
    expect(ESPERA_ENTRE_TENTATIVAS_MIN).toBeGreaterThanOrEqual(F.reservaMinutos);
  });

  it('com a espera, as 3 tentativas ficam a 2 h uma da outra no total, como o cron de hora em hora do PHP', () => {
    expect(F.maxTentativas).toBe(3);
    expect((F.maxTentativas - 1) * ESPERA_ENTRE_TENTATIVAS_MIN).toBe(120);
  });

  it('a tarefa: sem reserved_at, livre; sem tentativa gasta, a reserva de 10 min; com tentativa gasta, a espera', () => {
    const q = paraSql(condicaoDoLote());
    expect(q.sql).toBe(
      '(reserved_at IS NULL OR reserved_at < (NOW() - INTERVAL IF(attempts > 0, ?, ?) MINUTE))',
    );
    expect(q.params).toEqual([ESPERA_ENTRE_TENTATIVAS_MIN, F.reservaMinutos]);
  });

  it('o "Processar agora" com ignorarEspera: a marca de uma falha (reserved_by nulo) não segura; a reserva de outra rodada, por 10 min', () => {
    const q = paraSql(condicaoDoLote(true));
    expect(q.sql).toBe(
      '(reserved_by IS NULL OR reserved_at IS NULL OR reserved_at < (NOW() - INTERVAL ? MINUTE))',
    );
    expect(q.params).toEqual([F.reservaMinutos]);
  });

  it('o relógio é o do banco: nenhuma hora do Node entra na condição', () => {
    for (const q of [paraSql(condicaoDoLote()), paraSql(condicaoDoLote(true))]) {
      expect(q.sql).toContain('NOW()');
      expect(q.params.every((p) => typeof p === 'number')).toBe(true);
    }
  });
});
