/**
 * Calendário — M/pages/calendar.php (MA235–MA236): o mês do endereço
 * (`?mes=AAAA-MM`; fora do padrão, o mês atual de São Paulo), os botões de
 * mês anterior, "Hoje" e próximo, a grade começando na segunda-feira com o
 * dia de hoje marcado, até 3 eventos por dia cortados como o
 * `mb_strimwidth(…, 0, 25, '...')` do PHP (caractere largo conta 2) e
 * "+N mais", e abaixo a lista "Eventos de <Mês Ano> (N)".
 */
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { api } from '../../api';
import { useTituloDaTela } from '../../titulo';
import { CarregandoNoCartao, FalhaNoCartao, formatarData, SemPermissao, useManutencao } from './comum';
import { CHAVE_GESTAO, LG, mensagemDe } from './gestao';

const R = Manutencao;
const COR: Record<Manutencao.EventoCalendario['tipo'], string> = {
  manutencao: 'primary',
  calibracao: 'warning',
};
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

/** AAAA-MM mais `n` meses. */
function somarMes(mes: string, n: number): string {
  const a = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7)) - 1 + n;
  const d = new Date(Date.UTC(a, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function Calendario() {
  const { pode } = useManutencao();
  const [params] = useSearchParams();
  const pedido = R.ConsultaCalendario.parse({ mes: params.get('mes') ?? undefined }).mes;
  const cal = useQuery({
    queryKey: [...CHAVE_GESTAO.calendario, pedido ?? ''],
    queryFn: () => api.get(`/manutencao/calendario${pedido ? `?mes=${pedido}` : ''}`, R.CalendarioResposta),
    enabled: pode('calendar.view'),
  });
  useTituloDaTela(cal.data ? `Calendário — ${cal.data.rotulo}` : 'Calendário');
  if (!pode('calendar.view')) return <SemPermissao />;

  const dados = cal.data;
  const mes = dados?.mes;
  const anterior = mes ? somarMes(mes, -1) : null;
  const proximo = mes ? somarMes(mes, 1) : null;
  const { anoMinimoCalendario, anoMaximoCalendario } = LG;
  const dentro = (m: string | null) =>
    m !== null &&
    Number(m.slice(0, 4)) >= anoMinimoCalendario &&
    Number(m.slice(0, 4)) <= anoMaximoCalendario;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-calendar3 me-2" aria-hidden="true" />
          Calendário{dados ? ` — ${dados.rotulo}` : ''}
        </h1>
        <nav className="d-flex gap-2" aria-label="Meses">
          {dentro(anterior) ? (
            <Link
              className="btn btn-outline-secondary btn-sm"
              to={`/manutencao/calendario?mes=${anterior}`}
              aria-label="Mês anterior"
              title="Mês anterior"
            >
              <i className="bi bi-chevron-left" aria-hidden="true" />
            </Link>
          ) : null}
          <Link className="btn btn-outline-primary btn-sm" to="/manutencao/calendario">
            Hoje
          </Link>
          {dentro(proximo) ? (
            <Link
              className="btn btn-outline-secondary btn-sm"
              to={`/manutencao/calendario?mes=${proximo}`}
              aria-label="Próximo mês"
              title="Próximo mês"
            >
              <i className="bi bi-chevron-right" aria-hidden="true" />
            </Link>
          ) : null}
        </nav>
      </div>

      <div className="d-flex flex-wrap gap-3 mb-3">
        <span>
          <span className="badge bg-primary" aria-hidden="true">
            &nbsp;
          </span>{' '}
          Manutenção preventiva
        </span>
        <span>
          <span className="badge bg-warning" aria-hidden="true">
            &nbsp;
          </span>{' '}
          Calibração
        </span>
      </div>

      {cal.isPending && <CarregandoNoCartao />}
      {cal.isError && (
        <FalhaNoCartao
          mensagem={mensagemDe(cal.error, 'Não foi possível carregar o calendário.')}
          tentar={() => void cal.refetch()}
        />
      )}
      {dados && <Grade dados={dados} />}
    </>
  );
}

function Grade({ dados }: { dados: Manutencao.CalendarioResposta }) {
  const ano = Number(dados.mes.slice(0, 4));
  const mes = Number(dados.mes.slice(5, 7));
  const diasNoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  // ISO: segunda = 1 … domingo = 7 (date('N') do PHP).
  const semana = new Date(Date.UTC(ano, mes - 1, 1)).getUTCDay() || 7;
  const total = Math.ceil((semana - 1 + diasNoMes) / 7) * 7;
  const porDia = new Map<string, Manutencao.EventoCalendario[]>();
  for (const ev of dados.eventos) {
    const l = porDia.get(ev.data) ?? [];
    l.push(ev);
    porDia.set(ev.data, l);
  }
  const semanas: number[][] = [];
  for (let c = 0; c < total; c++) {
    if (c % 7 === 0) semanas.push([]);
    semanas[semanas.length - 1]!.push(c - (semana - 1) + 1);
  }
  const { eventosPorDia, larguraEventoCalendario } = LG;

  return (
    <>
      <div className="card border-0 shadow-sm mb-4">
        <div className="card-body p-0">
          <table className="table table-bordered mb-0 man-calendario">
            <caption className="visually-hidden">Calendário de {dados.rotulo}</caption>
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
                  {s.map((dia, j) => {
                    const valido = dia >= 1 && dia <= diasNoMes;
                    if (!valido) return <td key={j} className="calendar-day is-empty" />;
                    const data = `${dados.mes}-${String(dia).padStart(2, '0')}`;
                    const hoje = data === dados.hoje;
                    const evs = porDia.get(data) ?? [];
                    return (
                      <td
                        key={j}
                        className={`calendar-day${hoje ? ' today' : ''}`}
                        aria-current={hoje ? 'date' : undefined}
                      >
                        <div className={`fw-semibold small${hoje ? ' text-primary' : ''}`}>
                          {dia}
                          {evs.length > 0 && (
                            <span className="visually-hidden">, {evs.length} evento(s)</span>
                          )}
                        </div>
                        {evs.slice(0, eventosPorDia).map((ev, k) => (
                          <div
                            key={k}
                            className={`calendar-event small text-truncate mb-1 man-evento-${COR[ev.tipo]}`}
                            title={ev.titulo}
                          >
                            {R.cortarComoMbStrimwidth(ev.titulo, larguraEventoCalendario, '...')}
                          </div>
                        ))}
                        {evs.length > eventosPorDia && (
                          <div className="text-muted small man-evento-mais">
                            +{evs.length - eventosPorDia} mais
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {dados.eventos.length > 0 && (
        <div className="card border-0 shadow-sm">
          <div className="card-header bg-white fw-semibold">
            <i className="bi bi-list-ul me-1" aria-hidden="true" /> Eventos de {dados.rotulo} (
            {dados.eventos.length})
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 tabela-empilhada">
                <caption className="visually-hidden">Eventos de {dados.rotulo}</caption>
                <thead>
                  <tr>
                    <th scope="col">Data</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Descrição</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.eventos.map((ev, i) => (
                    <tr key={i}>
                      <td data-rotulo="Data" className="text-nowrap">
                        {formatarData(ev.data)}
                      </td>
                      <td data-rotulo="Tipo">
                        <span className={`badge bg-${COR[ev.tipo]}`}>
                          {ev.tipo === 'manutencao' ? 'Manutenção' : 'Calibração'}
                        </span>
                      </td>
                      <td data-rotulo="Descrição" className="man-quebra">
                        {ev.titulo}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
