/**
 * Casos do golden da Enfermagem (tests/caracterizacao/golden/enfermagem.json)
 * em que o app diverge DE PROPÓSITO do PHP, além das exceções já aprovadas em
 * tests/caracterizacao/excecoes.json (docs/porte-enfermagem.md, §7.1). Cada
 * um com o motivo e o XE; o teste do golden confere os dois lados: o PHP faz
 * o que o golden diz, o app faz o que está aqui.
 *
 * Ficam no webapp/ porque o porte não edita tests/ (fora de webapp/). Levá-los
 * ao excecoes.json como `mudanca_de_regra` é passo do fechamento, com o aval
 * do orquestrador.
 */

export interface DivergenciaDoApp {
  /** Id do caso no golden (com o sufixo @data quando o caso depende de hoje). */
  id: string;
  /** O que o app devolve (no formato do golden). */
  saidaDoApp: { retorno: unknown } | { recusa: true };
  xe: string;
  motivo: string;
}

const somaRecusada = (dias: number, data: string): DivergenciaDoApp => ({
  id: `enf_add_dias/${dias}/${data}`,
  saidaDoApp: { retorno: '' },
  xe: 'XE10',
  motivo:
    data === 'abc'
      ? 'D7: o PHP devolve a própria entrada ("abc" + N = "abc"); o app recusa a data e devolve "sem data".'
      : 'D3/D4: o PHP normaliza o dia inexistente (30/02 vira 02/03); o app recusa a data e devolve "sem data".',
});

const DATAS_REFERENCIA = [
  '2027-01-31',
  '2027-02-28',
  '2027-04-30',
  '2027-12-31',
  '2028-01-01',
  '2028-02-29',
] as const;

export const DIVERGENCIAS_DO_APP: readonly DivergenciaDoApp[] = [
  ...[30, 60, 90, 0, -1].flatMap((d) => [somaRecusada(d, 'abc'), somaRecusada(d, '2027-02-30')]),
  {
    id: 'enf_status/data_texto',
    saidaDoApp: { retorno: 'ligar' },
    xe: 'XE10/PE8',
    motivo:
      'D7: com data "abc" o marco do PHP é "abc" e hoje >= "abc" é falso, então a cirurgia fica "aguardando" para sempre; ' +
      'no app a data ilegível dá datas derivadas vazias e status "Ligar" (como a data vazia já dava no PHP).',
  },
  ...DATAS_REFERENCIA.map((hoje): DivergenciaDoApp => ({
    id: `enf_indicadores/2027-00@${hoje}`,
    saidaDoApp: { recusa: true },
    xe: 'XE11',
    motivo:
      'C5: com mês 0 o PHP monta o período invertido (2027-00-01 a 2026-12-31) e conta o mês vazio; ' +
      'o app recusa o mês fora de 1 a 12 (a rota corrige como a tela, EF75).',
  })),
];
