/**
 * A espera mínima entre as tentativas da fila de e-mail (decisão do dono,
 * 23/12/2026; XN31; docs/porte-nucleo.md §21) mora num lugar só —
 * Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos, no contrato compartilhado —
 * e é dela que sai a condição do lote de processarFila. Aqui, sem banco: o
 * valor, a conta das 3 tentativas e o SQL da condição com os parâmetros que
 * vão ao MariaDB (a regra em si roda no banco, contra o NOW() dele: o
 * comportamento está em test/integracao/nucleo-fila-espera.test.ts). E os
 * números que a documentação dá para a espera, conferidos contra o timer da
 * tarefa e a constante (V1-R1).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';
import { condicaoDoLote, condicaoEsperando, ESPERA_ENTRE_TENTATIVAS_MIN } from '../../src/nucleo/email/fila';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const ler = (caminho: string) => readFileSync(join(RAIZ, caminho), 'utf8');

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
    for (const q of [
      paraSql(condicaoDoLote()),
      paraSql(condicaoDoLote(true)),
      paraSql(condicaoEsperando()),
    ]) {
      expect(q.sql).toContain('NOW()');
      expect(q.params.every((p) => typeof p === 'number')).toBe(true);
    }
  });

  it('ver1-carga-02: "esperando" é o que o botão com ignorarEspera pega e a tarefa não — sai das duas condições do lote', () => {
    const q = paraSql(condicaoEsperando());
    const botao = paraSql(condicaoDoLote(true));
    const tarefa = paraSql(condicaoDoLote());
    expect(q.sql).toBe(`(${botao.sql} AND NOT ${tarefa.sql})`);
    expect(q.params).toEqual([...botao.params, ...tarefa.params]);
  });
});

describe('os números da documentação batem com o timer e a constante (V1-R1)', () => {
  // O timer da fila: OnCalendar=*:0/5, RandomizedDelaySec=30, AccuracySec=30s — até 6 min entre duas rodadas.
  const timer = ler('deploy/vps/systemd/unificar-tarefa@fila-email.timer');
  const valor = (chave: string) => new RegExp(`^${chave}=(.+)$`, 'm').exec(timer)![1]!;
  const periodoMin = Number(/^\*:0\/(\d+)$/.exec(valor('OnCalendar'))![1]);
  const segundos = (v: string) => Number(/^(\d+)s?$/.exec(v)![1]);
  const entreRodadasMin =
    periodoMin + (segundos(valor('RandomizedDelaySec')) + segundos(valor('AccuracySec'))) / 60;
  const nucleo = ler('webapp/docs/porte-nucleo.md');
  const plano = ler('webapp/docs/migracao-total.md');

  it('o timer dá até 6 min entre duas rodadas', () => {
    expect(entreRodadasMin).toBe(6);
  });

  it('XN31 e §21.4 dão o mesmo "até N min" do timer para a mensagem nova', () => {
    const xn31 = nucleo.split('\n').find((l) => l.startsWith('| XN31 |'))!;
    expect(xn31).toContain(`a mensagem nova continua saindo em até ${entreRodadasMin} min`);
    expect(xn31).not.toMatch(/em até 5 min/);
    expect(nucleo).toContain(`até ${entreRodadasMin} min entre duas rodadas`);
  });

  it('§15.2 (ponta a ponta) diz que entre as rodadas passa a espera, e que a rodada logo depois da falha não conversa', () => {
    const inicio = nucleo.indexOf('- **PHP → Node** (o que estiver pendente no dia da virada)');
    const trecho = nucleo.slice(inicio, nucleo.indexOf('- **Retida**', inicio)).replace(/\s+/g, ' ');
    expect(trecho).not.toContain('gastam uma tentativa por rodada');
    expect(trecho).toContain(`com a espera de ${ESPERA_ENTRE_TENTATIVAS_MIN} min passada entre elas`);
    expect(trecho).toContain('A rodada logo depois da falha não conversa com o servidor');
  });

  it('o plano (§10, item 11) dá o "antes" pelo mesmo critério de pior caso do §21.4', () => {
    const item = plano.slice(plano.indexOf('11. **Cadência das rotinas:**'), plano.indexOf('12. **'));
    const texto = item.replace(/\s+/g, ' ');
    expect(texto).not.toContain('(antes, ~10 min)');
    // antes: 3 tentativas, uma por rodada, cada rodada até 6 min depois da anterior
    expect(texto).toContain(`antes, até cerca de ${Nucleo.FILA_EMAIL.maxTentativas * entreRodadasMin} min`);
  });
});
