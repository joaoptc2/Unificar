/**
 * Lançar dados — M/views/indicators/data_form.php (DI60–DI65): a data de
 * referência, uma caixa por variável (ou o valor direto), as observações e o
 * quadro "Resultado calculado", que mostra na hora o valor que o servidor vai
 * gravar (o mesmo motor de fórmulas e a mesma leitura dos números — F7 —
 * de packages/shared) ou o motivo da recusa. Com ?lancamento=<id>, vem
 * preenchido para corrigir; a gravação é pela data (DI63).
 *
 * Do app (XI16): a recusa deixa na tela o que foi digitado, e o formulário só
 * é deixado depois da resposta de sucesso (a rede que cai não perde nada).
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisarDocumentos, VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { registrarAlteracoes } from '../../sessao';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, M, PaginaDeErroDoModulo, useDocumentos } from './comum';
import { CHAVE_IND, MI, SELO_SITUACAO, num } from './indicadoresComum';

const MILHAR = 'Sem ponto de milhar: 1250 (ou 1,25 se for decimal; 1.250,5 também vale).';

export function Lancamento() {
  const { pode } = useDocumentos();
  const id = Number(useParams().id);
  const valido = Number.isInteger(id) && id > 0;
  const [busca] = useSearchParams();
  const lancamento = busca.get('lancamento') ?? '';
  const consulta = useQuery({
    queryKey: [...CHAVE_IND, 'lancamento', id, lancamento],
    queryFn: () =>
      api.get(
        `/documentos/indicadores/${id}/lancamento${lancamento ? `?lancamento=${encodeURIComponent(lancamento)}` : ''}`,
        Documentos.DadosFormularioLancamento,
      ),
    enabled: valido && pode('indicators.record'),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  useTituloDaTela(consulta.data ? `Lançar Dados — ${consulta.data.indicador.nome}` : 'Lançar Dados');

  if (!pode('indicators.record')) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
  if (!valido || (consulta.error instanceof ErroDaApi && consulta.error.status === 404)) {
    return (
      <VoltarComAviso
        documentos
        tipo="erro"
        texto={MI.indicadorNaoEncontrado}
        para="/documentos/indicadores"
      />
    );
  }
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  if (consulta.isPending) return <Carregando />;
  return <Formulario key={`${id}:${lancamento}`} dados={consulta.data} />;
}

/** O valor gravado de uma variável como o PHP o mostra: 4 casas, vírgula, sem zeros à direita. */
function valorDaVariavel(v: string | undefined): string {
  if (v === undefined || v === '') return '';
  return Documentos.numberFormatPhp(Documentos.floatPhp(v), 4, ',', '').replace(/0+$/, '').replace(/,$/, '');
}

/** compute() do data_form.php: o valor que vai ser gravado, ou o aviso de por que não. */
function calcular(
  formula: string | null,
  codigos: string[],
  valores: Record<string, string>,
  direto: string,
): { valor: number | null; aviso: string } {
  const vars: Record<string, number | null> = Object.create(null) as Record<string, number | null>;
  let faltando = false;
  let aviso = '';
  for (const c of codigos) {
    const r = Documentos.lerNumero(valores[c] ?? '');
    vars[c] = r.valor;
    if (r.valor === null) {
      faltando = true;
      if (!aviso && r.ambiguo) aviso = MILHAR;
    }
  }
  if (formula) {
    if (faltando) return { valor: null, aviso };
    try {
      return { valor: Documentos.avaliarFormula(formula, vars), aviso: '' };
    } catch (e) {
      return { valor: null, aviso: MI.erroNaFormula(e instanceof Error ? e.message : String(e)) };
    }
  }
  if (codigos.length > 0) {
    let soma = 0;
    for (const c of codigos) soma += vars[c] ?? 0;
    return faltando ? { valor: null, aviso } : { valor: soma, aviso: '' };
  }
  const r = Documentos.lerNumero(direto);
  return { valor: r.valor, aviso: r.valor === null && r.ambiguo ? MILHAR : '' };
}

const CLASSE_SITUACAO: Record<Documentos.SituacaoMeta, string> = {
  met: 'badge-valido',
  tolerance: 'badge-proximo',
  missed: 'badge-vencido',
};

function Formulario({ dados }: { dados: Documentos.DadosFormularioLancamento }) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const ind = dados.indicador;
  const l = dados.lancamento;
  const aqui = `/documentos/indicadores/${ind.id}`;
  const [data, setData] = useState(l?.data ?? dados.dataPadrao);
  const [valores, setValores] = useState<Record<string, string>>(() => {
    const r: Record<string, string> = {};
    for (const v of dados.variaveis) r[v.codigo] = valorDaVariavel(l?.valoresVariaveis[v.codigo]);
    return r;
  });
  const [direto, setDireto] = useState(l?.valor ?? '');
  const [observacoes, setObservacoes] = useState(l?.observacoes ?? '');
  const [salvando, setSalvando] = useState(false);
  const tocado = useRef(false);
  const idBase = useId();
  const id = (s: string) => `${idBase}-${s}`;

  useEffect(() => registrarAlteracoes(() => tocado.current), []);

  const codigos = dados.variaveis.map((v) => v.codigo);
  const previa = calcular(ind.formula, codigos, valores, direto);
  const situacao =
    previa.valor !== null && ind.metaNumerica !== null
      ? Documentos.situacaoDaMeta(previa.valor, ind.metaNumerica, ind.direcao, ind.tolerancia)
      : null;
  const tol = Documentos.floatPhp(ind.tolerancia);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (salvando) return;
    setSalvando(true);
    try {
      const r = await api.post(
        `/documentos/indicadores/${ind.id}/lancamentos`,
        Documentos.GravacaoLancamentoResposta,
        {
          data,
          valor: direto,
          observacoes,
          valoresVariaveis: valores,
        } satisfies Documentos.CamposLancamento,
      );
      tocado.current = false;
      avisarDocumentos('sucesso', r.mensagem, aqui);
      await cliente.invalidateQueries({ queryKey: CHAVE });
      await navegar(aqui);
    } catch (falha) {
      setSalvando(false);
      if (falha instanceof ErroDaApi && falha.status === 404) {
        avisarDocumentos('erro', falha.message, '/documentos/indicadores');
        await navegar('/documentos/indicadores');
        return;
      }
      // XI16: o que foi digitado continua na tela.
      avisarDocumentos('erro', falha instanceof ErroDaApi ? falha.message : MI.erroLancar);
      window.scrollTo(0, 0);
    }
  }

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-plus-circle me-2" aria-hidden="true" />
          Lançar Dados
        </h1>
        <div className="d-flex gap-2">
          <Link to={aqui} className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Voltar
          </Link>
        </div>
      </div>
      <p className="text-muted small mb-3 doc-quebra">{ind.nome}</p>

      <form onSubmit={(e) => void salvar(e)} aria-label={`Lançar dados: ${ind.nome}`}>
        <div className="row g-3">
          <div className="col-lg-7">
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-calendar me-1" aria-hidden="true" />
                  Período
                </h2>
              </div>
              <div className="card-body">
                <label className="form-label required" htmlFor={id('data')}>
                  Data de referência
                </label>
                <input
                  id={id('data')}
                  type="date"
                  className="form-control"
                  required
                  value={data}
                  aria-describedby={id('data-dica')}
                  onChange={(e) => {
                    tocado.current = true;
                    setData(e.target.value);
                  }}
                />
                <small className="text-muted" id={id('data-dica')}>
                  Se já existir lançamento nesta data, os valores serão substituídos.
                </small>
              </div>
            </div>

            {dados.variaveis.length > 0 ? (
              <div className="card border-0 shadow-sm mb-3">
                <div className="card-header bg-white fw-semibold">
                  <h2 className="h6 mb-0 fw-semibold">
                    <i className="bi bi-box me-1" aria-hidden="true" />
                    Medidas coletadas
                  </h2>
                </div>
                <div className="card-body">
                  <p className="small text-muted mb-3">
                    Preencha os valores brutos. O resultado será <strong>calculado automaticamente</strong>.
                  </p>
                  <div className="row g-3">
                    {dados.variaveis.map((v, i) => (
                      <div className="col-md-6" key={v.id}>
                        <label className="form-label required doc-quebra" htmlFor={id(`var-${i}`)}>
                          {v.rotulo}{' '}
                          <span className="badge bg-light text-dark font-monospace ms-1">{v.codigo}</span>
                          {v.unidade && (
                            <>
                              {' '}
                              <small className="text-muted">({v.unidade})</small>
                            </>
                          )}
                        </label>
                        <input
                          id={id(`var-${i}`)}
                          type="text"
                          inputMode="decimal"
                          className="form-control var-input"
                          required
                          placeholder="0"
                          value={valores[v.codigo] ?? ''}
                          onChange={(e) => {
                            tocado.current = true;
                            setValores((x) => ({ ...x, [v.codigo]: e.target.value }));
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="card border-0 shadow-sm mb-3">
                <div className="card-header bg-white fw-semibold">
                  <h2 className="h6 mb-0 fw-semibold">
                    <i className="bi bi-calculator me-1" aria-hidden="true" />
                    Valor
                  </h2>
                </div>
                <div className="card-body">
                  <label className="form-label required" htmlFor={id('valor')}>
                    Valor do indicador
                  </label>
                  <div className="input-group">
                    <input
                      id={id('valor')}
                      type="text"
                      inputMode="decimal"
                      className="form-control"
                      required
                      placeholder="0"
                      value={direto}
                      onChange={(e) => {
                        tocado.current = true;
                        setDireto(e.target.value);
                      }}
                    />
                    {ind.unidade && <span className="input-group-text doc-quebra">{ind.unidade}</span>}
                  </div>
                </div>
              </div>
            )}

            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <label htmlFor={id('observacoes')} className="mb-0">
                    <i className="bi bi-chat me-1" aria-hidden="true" />
                    Observações
                  </label>
                </h2>
              </div>
              <div className="card-body">
                <textarea
                  id={id('observacoes')}
                  className="form-control"
                  rows={3}
                  placeholder="Notas sobre este lançamento (opcional)"
                  value={observacoes}
                  onChange={(e) => {
                    tocado.current = true;
                    setObservacoes(e.target.value);
                  }}
                />
              </div>
            </div>
          </div>

          <div className="col-lg-5">
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <h2 className="h6 mb-0 fw-semibold">
                  <i className="bi bi-eye me-1" aria-hidden="true" />
                  Resultado calculado
                </h2>
              </div>
              <div className="card-body text-center" role="status" aria-live="polite">
                <div
                  className={`display-6 fw-bold ${previa.valor === null ? 'text-muted' : 'doc-previa-valor'}`}
                >
                  {previa.valor === null ? '—' : previa.valor.toFixed(ind.casas)}
                </div>
                <div className="small text-muted mt-1 doc-quebra">{ind.unidade || 'unidade'}</div>
                <div className="small text-danger mt-1">{previa.aviso}</div>
                {ind.metaNumerica !== null && (
                  <>
                    <hr />
                    <div className="small text-muted doc-quebra">
                      Meta: <strong>{num(ind.metaNumerica, ind.casas)}</strong> {ind.unidade}
                      {tol > 0 && <> (± {num(tol, 2)})</>}
                    </div>
                    <div className="mt-2">
                      {previa.valor === null ? (
                        <span className="badge bg-secondary">Aguardando valor</span>
                      ) : situacao ? (
                        <span className={`badge ${CLASSE_SITUACAO[situacao]}`}>
                          {SELO_SITUACAO[situacao]}
                        </span>
                      ) : (
                        <span className="badge bg-secondary">—</span>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {ind.formula && (
              <div className="card border-0 shadow-sm mb-3">
                <div className="card-header bg-white fw-semibold">
                  <h2 className="h6 mb-0 fw-semibold">
                    <i className="bi bi-calculator me-1" aria-hidden="true" />
                    Fórmula
                  </h2>
                </div>
                <div className="card-body">
                  <code className="d-block bg-light p-2 rounded doc-quebra">{ind.formula}</code>
                </div>
              </div>
            )}

            <button type="submit" className="btn btn-primary w-100" disabled={salvando}>
              {salvando ? (
                <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
              ) : (
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
              )}
              Salvar lançamento
            </button>
          </div>
        </div>
      </form>
    </>
  );
}
