/**
 * A grade do mês (segunda a domingo, o dia de hoje marcado), comum ao
 * Calendário da Manutenção (M/pages/calendar.php, MA235) e à Agenda do RH
 * (docs/porte-rh.md DR112: a Agenda do PHP usava o FullCalendar de CDN, que
 * a CSP do app bloqueia). A grade só desenha a tabela e as células; o que vai
 * dentro de cada dia (número, eventos, "+N mais") é de quem a usa.
 */
import type { ReactNode } from 'react';

const DIAS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const NOMES_DIAS = [
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
  'domingo',
];

export interface DiaDaGrade {
  /** AAAA-MM-DD. */
  data: string;
  numero: number;
  hoje: boolean;
}

export function GradeDoMes({
  mes,
  hoje,
  legenda,
  classe,
  conteudo,
  aoClicarNoDia,
}: {
  /** AAAA-MM. */
  mes: string;
  /** AAAA-MM-DD de hoje (São Paulo). */
  hoje: string;
  /** O nome da tabela para o leitor de tela. */
  legenda: string;
  /** Classe a mais da tabela. */
  classe?: string;
  conteudo: (dia: DiaDaGrade) => ReactNode;
  /** Clique no fundo da célula (o dateClick do FullCalendar); o teclado usa o que o conteúdo puser. */
  aoClicarNoDia?: (dia: DiaDaGrade) => void;
}) {
  const ano = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7));
  const diasNoMes = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  // ISO: segunda = 1 … domingo = 7 (date('N') do PHP).
  const semana = new Date(Date.UTC(ano, m - 1, 1)).getUTCDay() || 7;
  const total = Math.ceil((semana - 1 + diasNoMes) / 7) * 7;
  const semanas: number[][] = [];
  for (let c = 0; c < total; c++) {
    if (c % 7 === 0) semanas.push([]);
    semanas[semanas.length - 1]!.push(c - (semana - 1) + 1);
  }

  return (
    <table className={`table table-bordered mb-0${classe ? ` ${classe}` : ''}`}>
      <caption className="visually-hidden">{legenda}</caption>
      <thead>
        <tr className="text-center bg-light">
          {DIAS.map((d, i) => (
            <th key={d} scope="col" className={i >= 5 ? 'text-muted' : undefined}>
              <abbr title={NOMES_DIAS[i]}>{d}</abbr>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {semanas.map((s, i) => (
          <tr key={i}>
            {s.map((numero, j) => {
              if (numero < 1 || numero > diasNoMes) return <td key={j} className="calendar-day is-empty" />;
              const data = `${mes}-${String(numero).padStart(2, '0')}`;
              const dia: DiaDaGrade = { data, numero, hoje: data === hoje };
              return (
                <td
                  key={j}
                  className={`calendar-day${dia.hoje ? ' today' : ''}`}
                  aria-current={dia.hoje ? 'date' : undefined}
                  onClick={
                    aoClicarNoDia
                      ? (e) => {
                          // Só o fundo da célula: os botões e links de dentro têm a sua ação.
                          if ((e.target as HTMLElement).closest('a, button')) return;
                          aoClicarNoDia(dia);
                        }
                      : undefined
                  }
                >
                  {conteudo(dia)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
