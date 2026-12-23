/**
 * A espera mínima entre as tentativas da fila de e-mail (decisão do dono,
 * 23/12/2026; XN31; docs/porte-nucleo.md §21) mora num lugar só —
 * Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos, no contrato compartilhado —
 * e é dela que sai a condição do lote de processarFila. Aqui, sem banco: o
 * valor, a conta das 3 tentativas e o SQL da condição com os parâmetros que
 * vão ao MariaDB (a regra em si roda no banco, contra o NOW() dele: o
 * comportamento está em test/integracao/nucleo-fila-espera.test.ts). E os
 * números que a documentação dá para a espera, conferidos contra o timer da
 * tarefa e a constante (V1-R1); a condição do "pior caso" e a conta do
 * servidor calado contra a unit (ver2-carga-01); e o plano dizendo a decisão
 * da cadência (V2-R2).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';
import { condicaoDoLote, condicaoEsperando, ESPERA_ENTRE_TENTATIVAS_MIN } from '../../src/nucleo/email/fila';
import { configDeTeste } from '../apoio/ambiente';
import { consultaDasQueEsperam } from '../apoio/nucleo';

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

  it('a consulta do operador no README do VPS usa os números da fila (a espera, a reserva, as tentativas) e só conta e dá a hora', () => {
    // O README tem uma cópia dos números (não pode chamar o código): mudou a constante, muda a consulta.
    const q = consultaDasQueEsperam().replace(/\s+/g, ' ');
    expect(q).toMatch(
      /^SELECT COUNT\(\*\) AS esperando, MIN\(reserved_at\) \+ INTERVAL \d+ MINUTE AS primeira_volta FROM mail_queue WHERE /,
    );
    const intervalos = [...q.matchAll(/INTERVAL (\d+) MINUTE/g)].map((m) => Number(m[1]));
    expect(intervalos).toEqual([ESPERA_ENTRE_TENTATIVAS_MIN, ESPERA_ENTRE_TENTATIVAS_MIN, F.reservaMinutos]);
    expect(q).toContain(`attempts BETWEEN 1 AND ${F.maxTentativas - 1}`);
    expect(q).toContain('(reserved_by IS NULL OR reserved_at <');
    // Nenhuma coluna da mensagem (LGPD): nem endereço, nem nome, nem assunto, nem corpo, nem o erro.
    expect(q).not.toMatch(/to_email|to_name|subject|body_html|last_error/);
    // A conta direta no banco (o que essa consulta devolve contra o esperaDaFila) está no
    // integracao/nucleo-fila-espera.test.ts, com as oito situações de §21.1.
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

describe('ver2-carga-01 e V2-R2: o pior caso tem condição, e o plano diz a decisão da cadência', () => {
  const nucleo = ler('webapp/docs/porte-nucleo.md');
  const plano = ler('webapp/docs/migracao-total.md');
  const readme = ler('deploy/vps/README.md');
  const unit = ler('deploy/vps/systemd/unificar-tarefa@.service');
  const plano1 = (t: string) => t.replace(/\s+/g, ' ');

  it('ver2-carga-01: o lote inteiro com o servidor calado e o mail.timeout padrão passa do TimeoutStartSec da unit', () => {
    const prazoMin = Number(/^TimeoutStartSec=(\d+)min$/m.exec(unit)![1]);
    const limite = configDeTeste().TAREFAS_FILA_LIMITE;
    const timeoutS = Nucleo.EMAIL_DERIVADOS.tempoLimitePadrao;
    expect([prazoMin, limite, timeoutS]).toEqual([55, 300, 15]);
    // 300 × 15 s = 75 min (uma conversa calada na saudação gasta um mail.timeout) > 55 min
    expect((limite * timeoutS) / 60).toBe(75);
    expect((limite * timeoutS) / 60).toBeGreaterThan(prazoMin);
    // a partir da 25ª mensagem do lote, a 1ª tentativa passa dos 6 min do timer
    expect(Math.ceil((6 * 60) / timeoutS) + 1).toBe(25);
    const s214 = plano1(nucleo.slice(nucleo.indexOf('### 21.4 '), nucleo.indexOf('### 21.5 ')));
    expect(s214).toContain('o servidor recusando a conexão ou respondendo logo');
    expect(s214).toContain('Pior caso, servidor recusando ou respondendo logo');
    expect(s214).toContain(
      `com 300 pendentes e o padrão de 15 s, 75 min, mais que o \`TimeoutStartSec=${prazoMin}min\``,
    );
    expect(s214).toContain('a partir da 25ª');
  });

  it('ver2-carga-01: a XN31, o README do VPS e o plano (§10, item 11) dizem a condição do pior caso', () => {
    const xn31 = nucleo.split('\n').find((l) => l.startsWith('| XN31 |'))!;
    expect(xn31).toContain('em até 6 min com o servidor recusando a conexão ou respondendo logo');
    const r = plano1(readme);
    expect(r).toContain('(no pior caso, com a conexão recusada assim, ~2 h 20 min');
    expect(r).toContain('**Servidor calado** (achado ver2-carga-01)');
    expect(r).toContain('(até 6 min depois, se não houver uma rodada longa no meio');
    const item = plano1(plano.slice(plano.indexOf('11. **Cadência das rotinas:**'), plano.indexOf('12. **')));
    expect(item).toContain('no pior caso com o servidor recusando a conexão ou respondendo logo');
    expect(item).toContain('Com o servidor calado');
  });

  it('V2-R2: o plano (§4.2) diz a decisão da cadência da fila, com a espera (XN31), no texto e na tabela', () => {
    const s42 = plano.slice(plano.indexOf('### 4.2 '), plano.indexOf('### 4.3 '));
    expect(s42).not.toContain('se o dono aprovar');
    expect(s42).not.toMatch(/proposta a cada 5 min/);
    expect(plano1(s42)).toContain(
      'fila de e-mail a cada 5 min, decidido pelo dono em 23/12/2026 (§10, item 11)',
    );
    const linhaFila = s42.split('\n').find((l) => l.startsWith('| Fila de e-mail'))!;
    expect(linhaFila).toContain('decidido em 23/12/2026');
    expect(linhaFila).toContain(
      `${ESPERA_ENTRE_TENTATIVAS_MIN} min entre uma tentativa que falhou e a próxima (XN31`,
    );
  });
});
