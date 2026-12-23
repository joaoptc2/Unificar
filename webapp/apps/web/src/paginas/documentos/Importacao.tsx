/**
 * Importar dados — M/views/indicators/import.php (DI71–DI74): o envio do CSV
 * (separador ";", UTF-8) e o quadro "Formato esperado"; o resultado aparece
 * em cima, como no PHP: verde sem erros, amarelo com os 10 primeiros erros e
 * "... e mais N erros", vermelho quando o arquivo é recusado.
 *
 * Do app (XI13): os tetos de tamanho e de linhas aparecem na tela e são
 * conferidos antes de enviar; o envio mostra o andamento e pode ser
 * cancelado (o servidor para na linha corrente); chega-se aqui pelo botão
 * "Importar CSV" da visualização.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi } from '../../api';
import { VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, M, PaginaDeErroDoModulo, useDocumentos } from './comum';
import { CHAVE_IND, MI } from './indicadoresComum';

type Resultado =
  { tipo: 'ok'; r: Documentos.ResultadoImportacao } | { tipo: 'erro'; texto: string } | { tipo: 'cancelado' };

export function Importacao() {
  const { pode } = useDocumentos();
  const id = Number(useParams().id);
  const valido = Number.isInteger(id) && id > 0;
  const consulta = useQuery({
    queryKey: [...CHAVE_IND, 'importacao', id],
    queryFn: () => api.get(`/documentos/indicadores/${id}/importacao`, Documentos.DadosImportacao),
    enabled: valido && pode('indicators.import'),
    retry: false,
    // web1-01: os dados da tela não mudam com a importação; uma nova busca
    // (foco da janela, invalidação) que falhe não pode desmontar o envio.
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    // vc2-web-01 (correção das correções): sem cache depois de sair da tela,
    // como o lançamento e o formulário. Com o `staleTime` infinito e o cache
    // guardado, voltar à importação pela própria aba mostrava o "Formato
    // esperado" de antes, mesmo com as variáveis trocadas em outra aba.
    gcTime: 0,
  });
  useTituloDaTela(consulta.data ? `Importar Dados — ${consulta.data.indicador.nome}` : 'Importar Dados');

  if (!pode('indicators.import')) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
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
  if (consulta.isError && !consulta.data) return <FalhaAoCarregar erro={consulta.error} />;
  if (consulta.isPending) return <Carregando />;
  return <Tela dados={consulta.data} />;
}

function Tela({ dados }: { dados: Documentos.DadosImportacao }) {
  const cliente = useQueryClient();
  const ind = dados.indicador;
  const arquivo = useRef<HTMLInputElement>(null);
  const envio = useRef<AbortController | null>(null);
  const resultadoRef = useRef<HTMLDivElement>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  const idArquivo = useId();
  const megas = Math.round(dados.limites.bytes / (1024 * 1024));

  // Sair da tela no meio do envio cancela o envio (como o navegador com o POST do PHP).
  useEffect(() => () => envio.current?.abort(), []);
  useEffect(() => {
    if (resultado) resultadoRef.current?.focus();
  }, [resultado]);

  async function importar(e: FormEvent) {
    e.preventDefault();
    if (envio.current) return;
    const escolhido = arquivo.current?.files?.[0];
    if (!escolhido) {
      setResultado({ tipo: 'erro', texto: MI.selecioneCsv });
      return;
    }
    if (escolhido.size > dados.limites.bytes) {
      setResultado({ tipo: 'erro', texto: MI.csvGrande });
      return;
    }
    const corpo = new FormData();
    corpo.set('arquivo', escolhido, escolhido.name);
    const controle = new AbortController();
    envio.current = controle;
    setResultado(null);
    setProgresso(0);
    try {
      const r = await api.formulario(
        'POST',
        `/documentos/indicadores/${ind.id}/importacao`,
        Documentos.ResultadoImportacao,
        corpo,
        {
          sinal: controle.signal,
          aoProgresso: (enviados, total) => setProgresso(Math.floor((enviados / total) * 100)),
        },
      );
      setResultado({ tipo: 'ok', r });
      if (arquivo.current) arquivo.current.value = '';
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO) {
        setResultado({ tipo: 'cancelado' });
      } else {
        setResultado({ tipo: 'erro', texto: falha instanceof ErroDaApi ? falha.message : MI.erroAbrirCsv });
      }
    } finally {
      envio.current = null;
      setProgresso(null);
      // As outras telas buscam de novo quando abrirem; esta não (web1-01).
      await cliente.invalidateQueries({ queryKey: CHAVE, refetchType: 'none' });
    }
  }

  const enviando = progresso !== null;
  const exemplo =
    `data;${dados.variaveis.length > 0 ? dados.variaveis.map((v) => v.codigo).join(';') : 'valor'};observacoes\n` +
    `01/01/2025;${dados.variaveis.length > 0 ? dados.variaveis.map(() => '10').join(';') : '95.5'};Valor de exemplo\n`;

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-upload me-2" aria-hidden="true" />
          Importar Dados
        </h1>
        <div className="d-flex gap-2">
          <Link to={`/documentos/indicadores/${ind.id}`} className="btn btn-outline-secondary btn-sm">
            <i className="bi bi-arrow-left me-1" aria-hidden="true" />
            Voltar
          </Link>
        </div>
      </div>
      <p className="text-muted small mb-3 doc-quebra">
        Indicador: <strong>{ind.nome}</strong>
      </p>

      <div ref={resultadoRef} tabIndex={-1} className="doc-foco-resultado">
        {resultado?.tipo === 'ok' && (
          <div
            className={`alert alert-${resultado.r.erros.length === 0 ? 'success' : 'warning'}`}
            role="status"
          >
            <i className="bi bi-check-circle me-2" aria-hidden="true" />
            <strong>{resultado.r.importados}</strong> lançamentos importados de{' '}
            <strong>{resultado.r.total}</strong> linhas.
            {resultado.r.interrompida === 'tempo' && (
              <>
                <br />A importação parou no limite de tempo: as linhas até aqui foram gravadas. Envie o resto
                num arquivo menor.
              </>
            )}
            {resultado.r.interrompida === 'indicador' && (
              <>
                <br />A importação parou porque o indicador foi removido ou deixou de estar entre os seus: as
                linhas até aqui foram gravadas.
              </>
            )}
            {resultado.r.erros.length > 0 && (
              <>
                <br />
                <strong>{resultado.r.erros.length}</strong> erros:
                <ul className="mb-0 mt-1 small">
                  {resultado.r.erros
                    .slice(0, Documentos.TETOS_INDICADORES.errosNaTelaDaImportacao)
                    .map((er, i) => (
                      <li key={i}>{er}</li>
                    ))}
                  {resultado.r.erros.length > Documentos.TETOS_INDICADORES.errosNaTelaDaImportacao && (
                    <li>
                      ... e mais{' '}
                      {resultado.r.erros.length - Documentos.TETOS_INDICADORES.errosNaTelaDaImportacao} erros
                    </li>
                  )}
                </ul>
              </>
            )}
          </div>
        )}
        {resultado?.tipo === 'erro' && (
          <div className="alert alert-danger" role="alert">
            <i className="bi bi-x-circle me-2" aria-hidden="true" />
            {resultado.texto}
          </div>
        )}
        {resultado?.tipo === 'cancelado' && (
          <div className="alert alert-warning" role="status">
            <i className="bi bi-exclamation-triangle me-2" aria-hidden="true" />
            Envio cancelado. As linhas lidas antes do cancelamento podem ter sido gravadas: confira o
            histórico do indicador.
          </div>
        )}
      </div>

      <div className="row g-3">
        <div className="col-lg-7">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold">
              <h2 className="h6 mb-0 fw-semibold">
                <i className="bi bi-filetype-csv me-1" aria-hidden="true" />
                Upload de CSV
              </h2>
            </div>
            <div className="card-body">
              <form onSubmit={(e) => void importar(e)} aria-label="Importar CSV">
                <div className="mb-3">
                  <label className="form-label required" htmlFor={idArquivo}>
                    Arquivo CSV
                  </label>
                  <input
                    ref={arquivo}
                    id={idArquivo}
                    type="file"
                    className="form-control"
                    accept=".csv,.txt"
                    required
                    disabled={enviando}
                    aria-describedby={`${idArquivo}-dica`}
                  />
                  <small className="text-muted" id={`${idArquivo}-dica`}>
                    Separador: ponto-e-vírgula (;). Encoding: UTF-8. Até {megas} MB e {dados.limites.linhas}{' '}
                    linhas.
                  </small>
                </div>
                {enviando ? (
                  <div className="d-flex align-items-center gap-2 flex-wrap">
                    <div className="flex-grow-1" role="status">
                      <label className="d-block mb-1 small text-muted" htmlFor={`${idArquivo}-progresso`}>
                        {progresso < 100 ? `Enviando o arquivo… ${progresso}%` : 'Importando as linhas…'}
                      </label>
                      <progress id={`${idArquivo}-progresso`} className="w-100" max={100} value={progresso}>
                        {progresso}%
                      </progress>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline-danger btn-sm"
                      onClick={() => envio.current?.abort()}
                    >
                      <i className="bi bi-x-lg me-1" aria-hidden="true" />
                      Cancelar envio
                    </button>
                  </div>
                ) : (
                  <button type="submit" className="btn btn-primary">
                    <i className="bi bi-upload me-1" aria-hidden="true" />
                    Importar
                  </button>
                )}
              </form>
            </div>
          </div>
        </div>
        <div className="col-lg-5">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-white fw-semibold">
              <h2 className="h6 mb-0 fw-semibold">
                <i className="bi bi-info-circle me-1" aria-hidden="true" />
                Formato esperado
              </h2>
            </div>
            <div className="card-body small">
              <p>O CSV deve ter cabeçalho na primeira linha com estas colunas:</p>
              <table className="table table-sm mb-2">
                <thead>
                  <tr>
                    <th scope="col">Coluna</th>
                    <th scope="col">Obrigatória</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <code>data</code>
                    </td>
                    <td>Sim (dd/mm/aaaa ou aaaa-mm-dd)</td>
                  </tr>
                  {dados.variaveis.length > 0 ? (
                    dados.variaveis.map((v) => (
                      <tr key={v.id}>
                        <td className="doc-quebra">
                          <code>{v.codigo}</code> <small className="text-muted">({v.rotulo})</small>
                        </td>
                        <td>Sim</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td>
                        <code>valor</code>
                      </td>
                      <td>Sim</td>
                    </tr>
                  )}
                  <tr>
                    <td>
                      <code>observacoes</code>
                    </td>
                    <td>Não</td>
                  </tr>
                </tbody>
              </table>
              <p className="mb-2">
                Números sem ponto de milhar: <code>1250</code> ou <code>1250,5</code> (<code>1.250,5</code>{' '}
                também vale; <code>1.250</code> é recusado, porque pode ser 1250 ou 1,25).
              </p>
              <p className="mb-1">
                <strong>Exemplo:</strong>
              </p>
              <pre className="bg-light p-2 rounded mb-0 doc-exemplo-csv">{exemplo}</pre>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
