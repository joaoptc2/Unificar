/**
 * Casos do golden da vacinação (tests/caracterizacao/golden/vacina.json) em
 * que o app diverge DE PROPÓSITO do PHP, além das exceções já aprovadas em
 * tests/caracterizacao/excecoes.json (docs/porte-rh.md RHB55; V3 e V6 de
 * docs/analise-comportamentos-legado.md, "corrigir só no TS"). O teste do
 * golden confere os dois lados: com as correções desligadas o motor devolve
 * o golden; ligadas, devolve `saidaDoApp`.
 *
 * Ficam no webapp/ porque o porte não edita tests/ (fora de webapp/). Levá-los
 * ao excecoes.json como `bug_corrigido` é passo do fechamento.
 */

export interface DivergenciaVacina {
  id: string;
  saidaDoApp: { retorno: unknown };
  ref: 'V3' | 'V6';
  motivo: string;
}

export const DIVERGENCIAS_VACINA: DivergenciaVacina[] = [
  {
    id: 'evaluate/covid19/ultima_dose_sem_data',
    ref: 'V3',
    motivo:
      'V3: com reforço, a última dose sem data não dá "em dia" para sempre; vira "pendente" com a nota "Última dose sem data: confira o comprovante.".',
    saidaDoApp: {
      retorno: {
        vaccine: '=entrada.vacina',
        records: '=entrada.registros',
        doses: 1,
        doses_total: 1,
        last: {
          applied_at: null,
          dose_number: 1,
          id: 1,
          kind: 'dose',
          result: null,
          valid_until: null,
          verified: 1,
        },
        valid_until: null,
        next_due: null,
        status: 'pendente',
        unverified: 0,
        serology: null,
        inactive: false,
        alert_days: 60,
        note: 'Última dose sem data: confira o comprovante.',
      },
    },
  },
  {
    id: 'evaluate/degenerada/reforco_negativo_esquema_incompleto',
    ref: 'V6',
    motivo:
      'V6: reforço negativo vale como "sem reforço" (max(0, …)); o esquema incompleto (1 de 3) sai "incompleta" com a próxima dose, em vez de "em dia".',
    saidaDoApp: {
      retorno: {
        vaccine: '=entrada.vacina',
        records: '=entrada.registros',
        doses: 1,
        doses_total: 3,
        last: {
          applied_at: '2026-06-01',
          dose_number: 1,
          id: 1,
          kind: 'dose',
          result: null,
          valid_until: null,
          verified: 1,
        },
        valid_until: null,
        next_due: '2026-07-01',
        status: 'incompleta',
        unverified: 0,
        serology: null,
        inactive: false,
      },
    },
  },
  {
    id: 'evaluate/dt_dtpa/ultima_dose_sem_data',
    ref: 'V3',
    motivo:
      'V3: com reforço, a última dose sem data não dá "em dia" para sempre; vira "pendente" com a nota "Última dose sem data: confira o comprovante.".',
    saidaDoApp: {
      retorno: {
        vaccine: '=entrada.vacina',
        records: '=entrada.registros',
        doses: 3,
        doses_total: 3,
        last: {
          applied_at: null,
          dose_number: 3,
          id: 3,
          kind: 'dose',
          result: null,
          valid_until: null,
          verified: 1,
        },
        valid_until: null,
        next_due: null,
        status: 'pendente',
        unverified: 0,
        serology: null,
        inactive: false,
        alert_days: 180,
        note: 'Última dose sem data: confira o comprovante.',
      },
    },
  },
  {
    id: 'evaluate/influenza/ultima_dose_sem_data',
    ref: 'V3',
    motivo:
      'V3: com reforço, a última dose sem data não dá "em dia" para sempre; vira "pendente" com a nota "Última dose sem data: confira o comprovante.".',
    saidaDoApp: {
      retorno: {
        vaccine: '=entrada.vacina',
        records: '=entrada.registros',
        doses: 1,
        doses_total: 1,
        last: {
          applied_at: null,
          dose_number: 1,
          id: 1,
          kind: 'dose',
          result: null,
          valid_until: null,
          verified: 1,
        },
        valid_until: null,
        next_due: null,
        status: 'pendente',
        unverified: 0,
        serology: null,
        inactive: false,
        alert_days: 60,
        note: 'Última dose sem data: confira o comprovante.',
      },
    },
  },
  {
    id: 'evaluate/meningo_acwy/ultima_dose_sem_data',
    ref: 'V3',
    motivo:
      'V3: com reforço, a última dose sem data não dá "em dia" para sempre; vira "pendente" com a nota "Última dose sem data: confira o comprovante.".',
    saidaDoApp: {
      retorno: {
        vaccine: '=entrada.vacina',
        records: '=entrada.registros',
        doses: 1,
        doses_total: 1,
        last: {
          applied_at: null,
          dose_number: 1,
          id: 1,
          kind: 'dose',
          result: null,
          valid_until: null,
          verified: 1,
        },
        valid_until: null,
        next_due: null,
        status: 'pendente',
        unverified: 0,
        serology: null,
        inactive: false,
        alert_days: 180,
        note: 'Última dose sem data: confira o comprovante.',
      },
    },
  },
];
