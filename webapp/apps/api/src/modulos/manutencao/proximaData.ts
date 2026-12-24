/**
 * Próxima data de um plano preventivo (docs/porte-manutencao.md MA217,
 * DM102, XM122): o calcNextDate de M/config.php:529-552 sobre o somarMeses
 * do núcleo (D1: o dia que não existe no mês de destino fica no último dia,
 * como o DATE_ADD do MariaDB).
 *
 *  - monthly, quarterly, semiannual, annual e QUALQUER valor fora do ENUM
 *    (vale como mensal): 1, 3, 6 e 12 meses;
 *  - daily, weekly, biweekly: 1, 7 e 14 dias.
 *
 * Só aceita 'AAAA-MM-DD' de calendário real (XM122: a data vazia, relativa,
 * com hora ou fuso, ou o dia inexistente — D3 a D5 — são recusados com
 * erro; nunca chegam da tela nem do banco estrito). Provado contra o golden
 * da caracterização (1 040 casos, com as 86 saídas do D1).
 *
 * DM102 (padrão a confirmar pelo dono): as duas regras do PHP — a rotina
 * conta a partir de HOJE (M/cron/run.php:153); o botão "Gerar OS" a partir
 * da DATA DO PLANO (M/pages/maintenance.php:89). Trocar é mudar
 * BASE_DA_PROXIMA_DATA.
 */
import { diaValido, formatarDia, somarMeses } from '../../nucleo/datas';

const MESES: Record<string, number> = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };
const DIAS: Record<string, number> = { daily: 1, weekly: 7, biweekly: 14 };

/** De onde a próxima data é contada (DM102): 'hoje' ou 'plano'. */
export const BASE_DA_PROXIMA_DATA = { rotina: 'hoje', botao: 'plano' } as const;

export class DataDoPlanoInvalida extends Error {
  constructor() {
    super('data do plano fora de AAAA-MM-DD');
  }
}

/** calcNextDate($data, $frequencia). Lança DataDoPlanoInvalida (XM122). */
export function proximaDataDoPlano(data: string, frequencia: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new DataDoPlanoInvalida();
  const d = diaValido(data);
  if (!d) throw new DataDoPlanoInvalida();
  const dias = DIAS[frequencia];
  if (dias === undefined) {
    const r = somarMeses(data, MESES[frequencia] ?? 1);
    if (r === null) throw new DataDoPlanoInvalida();
    return r;
  }
  const t = new Date(0);
  t.setUTCFullYear(d.ano, d.mes - 1, d.dia + dias);
  return formatarDia({ ano: t.getUTCFullYear(), mes: t.getUTCMonth() + 1, dia: t.getUTCDate() });
}
