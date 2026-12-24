/**
 * Relatório de indicadores — E/pages/relatorio.php (EF75-EF77): mês e ano
 * na URL (?mes=&ano=, como o GET do PHP; nenhum dado de paciente), as sete
 * seções com o valor do mês e o acumulado, o aviso dos itens ignorados de
 * enf.resultados_encerram e o rodapé. "Imprimir" (impressão do navegador) só
 * com ccih.export; na folha impressa saem o topo, o menu, o formulário, o
 * botão e o aviso (telas.css, .enf-imprimindo-relatorio).
 *
 * web2-04: "Atualizar" não recria o formulário (o foco fica no botão; o
 * relatório anterior continua na tela, esmaecido, até o novo chegar) e o
 * período mostrado é anunciado ("Relatório de <mês> de <ano>").
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Enfermagem } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, Exige, dataBr, hojeSP, nomeDoMes, useEnfermagem } from './comum';

export function Relatorio() {
  return (
    <Exige chave="ccih.view">
      <RelatorioDeIndicadores />
    </Exige>
  );
}

function valorDaLinha(
  c: Enfermagem.ContagemIndicadores,
  chave: Enfermagem.ChaveContagem | Enfermagem.ChavePercentual,
) {
  return (Enfermagem.CHAVES_PERCENTUAL as readonly string[]).includes(chave)
    ? Enfermagem.percentualBr(c[chave])
    : String(c[chave]);
}

function RelatorioDeIndicadores() {
  const { pode } = useEnfermagem();
  useTituloDaTela('Relatório');
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const mes = params.get('mes');
  const ano = params.get('ano');
  const consulta = new URLSearchParams();
  if (mes !== null) consulta.set('mes', mes);
  if (ano !== null) consulta.set('ano', ano);
  const qs = consulta.toString();
  const relatorio = useQuery({
    queryKey: [...CHAVE, 'relatorio', qs],
    queryFn: () => api.get(`/enfermagem/relatorio${qs ? `?${qs}` : ''}`, Enfermagem.RelatorioResposta),
    // O formulário fica montado enquanto o período novo carrega (web2-04).
    placeholderData: keepPreviousData,
  });
  const anuncio =
    relatorio.data && !relatorio.isPlaceholderData
      ? `Relatório de ${Enfermagem.MESES[relatorio.data.mes - 1] ?? ''} de ${relatorio.data.ano}`
      : '';

  // A folha impressa sem o topo e o menu do portal enquanto o relatório está aberto.
  useEffect(() => {
    document.body.classList.add('enf-imprimindo-relatorio');
    return () => document.body.classList.remove('enf-imprimindo-relatorio');
  }, []);

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-clipboard-data me-2" aria-hidden="true" />
          Relatório de indicadores
        </h1>
        <div className="d-flex gap-2 d-print-none">
          {pode('ccih.export') && (
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => window.print()}>
              <i className="bi bi-printer me-1" aria-hidden="true" />
              Imprimir
            </button>
          )}
        </div>
      </div>

      <p className="visually-hidden" role="status" data-teste="periodo-do-relatorio">
        {anuncio}
      </p>

      {relatorio.isPending ? (
        <Carregando />
      ) : relatorio.isError && !relatorio.isPlaceholderData ? (
        <FalhaAoCarregar erro={relatorio.error} />
      ) : (
        <>
          <FormularioDoPeriodo
            mes={relatorio.data.mes}
            ano={relatorio.data.ano}
            aplicar={(m, a) =>
              void navegar(`/enfermagem/relatorio?mes=${encodeURIComponent(m)}&ano=${encodeURIComponent(a)}`)
            }
          />
          <div
            className={relatorio.isPlaceholderData ? 'enf-atualizando' : undefined}
            aria-busy={relatorio.isFetching}
          >
            <Tabela dados={relatorio.data} />
          </div>
        </>
      )}
    </>
  );
}

function FormularioDoPeriodo({
  mes,
  ano,
  aplicar,
}: {
  mes: number;
  ano: number;
  aplicar: (mes: string, ano: string) => void;
}) {
  const [m, setM] = useState(String(mes));
  const [a, setA] = useState(String(ano));
  // O período que chegou (Atualizar, voltar/avançar) aparece nos campos sem recriar o formulário.
  const [mostrado, setMostrado] = useState(`${mes}-${ano}`);
  if (mostrado !== `${mes}-${ano}`) {
    setMostrado(`${mes}-${ano}`);
    setM(String(mes));
    setA(String(ano));
  }
  const anoMax = Enfermagem.anoMaximo(hojeSP());
  function enviar(e: FormEvent) {
    e.preventDefault();
    aplicar(m, a.trim());
  }
  return (
    <form className="card card-body mb-3 d-print-none" onSubmit={enviar} aria-label="Período do relatório">
      <div className="row g-2 align-items-end">
        <div className="col-6 col-md-3">
          <label className="form-label small mb-1" htmlFor="enf-r-mes">
            Mês
          </label>
          <select
            id="enf-r-mes"
            className="form-select form-select-sm"
            value={m}
            onChange={(e) => setM(e.target.value)}
          >
            {Enfermagem.MESES.map((_, i) => (
              <option key={i} value={String(i + 1)}>
                {nomeDoMes(i + 1)}
              </option>
            ))}
          </select>
        </div>
        <div className="col-6 col-md-3">
          <label className="form-label small mb-1" htmlFor="enf-r-ano">
            Ano
          </label>
          <input
            id="enf-r-ano"
            type="number"
            className="form-control form-control-sm"
            min={Enfermagem.ANO_MINIMO}
            max={anoMax}
            value={a}
            onChange={(e) => setA(e.target.value)}
          />
        </div>
        <div className="col-12 col-md-3">
          <button type="submit" className="btn btn-outline-primary btn-sm">
            <i className="bi bi-arrow-repeat me-1" aria-hidden="true" />
            Atualizar
          </button>
        </div>
      </div>
    </form>
  );
}

function Tabela({ dados }: { dados: Enfermagem.RelatorioResposta }) {
  const { doMes, acumulado } = dados;
  return (
    <>
      {dados.ignorados.length > 0 && (
        <div className="alert alert-warning small d-print-none" role="status">
          A configuração <code>enf.resultados_encerram</code> tem itens que não valem e foram ignorados:{' '}
          <strong>{dados.ignorados.join(', ')}</strong>. Valem só as chaves do sistema de resultados sem
          sucesso (nao_atendeu, caixa, incorreto, desligou, recusou, duplicado, faleceu).
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <strong>
            {nomeDoMes(dados.mes)} de {dados.ano}
          </strong>{' '}
          <span className="text-muted small">
            · período {dataBr(dados.periodo.inicio)} a {dataBr(dados.periodo.fim)} (pela data da cirurgia)
          </span>
        </div>
        <div className="table-responsive">
          <table className="table table-sm table-striped mb-0 align-middle" data-teste="tabela-indicadores">
            <caption className="visually-hidden">
              Indicadores de {nomeDoMes(dados.mes)} de {dados.ano} e acumulado
            </caption>
            <thead className="table-light">
              <tr>
                <th scope="col" className="enf-coluna-indicador">
                  Indicador
                </th>
                <th scope="col" className="text-end">
                  Mês
                </th>
                <th scope="col" className="text-end">
                  Acumulado
                </th>
              </tr>
            </thead>
            <tbody>
              {Enfermagem.LINHAS_RELATORIO.map((l, i) =>
                'secao' in l ? (
                  <tr className="table-secondary" key={i}>
                    <th colSpan={3} scope="colgroup" className="small">
                      {l.secao}
                    </th>
                  </tr>
                ) : (
                  <tr className={l.destaque ? 'fw-semibold' : ''} key={i}>
                    <td>{l.rotulo ?? dados.rotuloEncerrado}</td>
                    <td className="text-end">{valorDaLinha(doMes, l.chave)}</td>
                    <td className="text-end text-muted">{valorDaLinha(acumulado, l.chave)}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        <div className="card-footer small text-muted">
          Tudo calculado automaticamente a partir das cirurgias cadastradas. A infecção é contada no mês da
          cirurgia (regra ANVISA); &quot;vigilância pós-alta realizada&quot; = contatos de 30 dias concluídos
          ÷ cirurgias do período.
        </div>
      </div>
    </>
  );
}
