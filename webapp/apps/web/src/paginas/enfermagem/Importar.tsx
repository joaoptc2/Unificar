/**
 * Importar cirurgias — E/pages/importar.php (EF64-EF74): enviar o CSV (até
 * 5 MB), baixar o modelo, o quadro do resultado com as linhas puladas e o
 * "Como preparar".
 *
 * Diferenças (docs/porte-enfermagem.md §3.1, XE8): o envio pode ser
 * cancelado enquanto o arquivo sobe (a gravação é tudo ou nada, então um
 * envio cortado não deixa metade gravada); quando a subida chega a 100%, o
 * servidor já está gravando e cortar a conexão não desfaz nada — o
 * "Cancelar envio" sai da tela e fica "Gravando a importação… não feche a
 * página." até o resultado (web1-02); o botão fica desabilitado durante o
 * envio; a resposta de "importação em andamento" (409), de arquivo grande
 * demais (413) ou de linhas demais (422) aparece como aviso de erro. O
 * modelo baixa pela API (o service worker nunca guarda /api).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Enfermagem } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi } from '../../api';
import { useTituloDaTela } from '../../titulo';
import { avisarERolar, CHAVE, Exige, hojeSP, useTravaDeEnvio } from './comum';

export function Importar() {
  return (
    <Exige chave="ccih.import">
      <ImportarCirurgias />
    </Exige>
  );
}

function ImportarCirurgias() {
  useTituloDaTela('Importar');
  const cliente = useQueryClient();
  const campo = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [resultado, setResultado] = useState<Enfermagem.ResultadoImportacao | null>(null);
  const [baixando, setBaixando] = useState(false);
  const cancelador = useRef<AbortController | null>(null);
  const trava = useTravaDeEnvio();
  const anoMax = Enfermagem.anoMaximo(hojeSP());

  // Sair da tela no meio do envio cancela o envio.
  useEffect(() => () => cancelador.current?.abort(), []);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!arquivo) {
      avisarERolar('erro', Enfermagem.MENSAGENS_ENFERMAGEM.selecioneCsv);
      return;
    }
    if (!trava.tomar()) return;
    const dados = new FormData();
    dados.append(Enfermagem.CAMPO_ARQUIVO_IMPORTACAO, arquivo);
    const controle = new AbortController();
    cancelador.current = controle;
    setEnviando(true);
    setProgresso(0);
    setResultado(null);
    try {
      const r = await api.formulario(
        'POST',
        '/enfermagem/importacao',
        Enfermagem.ResultadoImportacao,
        dados,
        {
          sinal: controle.signal,
          aoProgresso: (enviados, total) =>
            setProgresso(total > 0 ? Math.round((enviados / total) * 100) : 0),
        },
      );
      setResultado(r);
      avisarERolar(r.tipo, r.mensagem);
      // O arquivo saiu da tela (como o PHP, que volta com o campo vazio).
      setArquivo(null);
      if (campo.current) campo.current.value = '';
      await cliente.invalidateQueries({ queryKey: CHAVE });
    } catch (erro) {
      if (erro instanceof ErroDaApi && erro.codigo === ENVIO_CANCELADO) return;
      avisarERolar(
        'erro',
        erro instanceof ErroDaApi ? erro.message : 'Não foi possível importar. Tente novamente.',
      );
    } finally {
      if (cancelador.current === controle) cancelador.current = null;
      setEnviando(false);
      trava.liberar();
    }
  }

  function cancelar() {
    cancelador.current?.abort();
  }

  async function baixarModelo() {
    if (baixando) return;
    setBaixando(true);
    try {
      await api.baixar('/enfermagem/importacao/modelo', Enfermagem.MODELO_CSV.nomeArquivo, 'text/csv');
    } catch (erro) {
      avisarERolar('erro', erro instanceof ErroDaApi ? erro.message : 'Não foi possível baixar o modelo.');
    } finally {
      setBaixando(false);
    }
  }

  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-upload me-2" aria-hidden="true" />
        Importar cirurgias
      </h1>

      {resultado && (
        <div
          className={`alert alert-${resultado.inseridos > 0 ? 'success' : 'warning'}`}
          role="status"
          data-teste="resultado-importacao"
        >
          <strong>{resultado.inseridos}</strong> cirurgia(s) importada(s),{' '}
          <strong>{resultado.pulados}</strong> pulada(s) (duplicadas ou incompletas).
          {resultado.erros.length > 0 && (
            <ul className="small mt-2 mb-0">
              {resultado.erros.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="row g-3">
        <div className="col-12 col-lg-7">
          <section className="card" aria-labelledby="enf-imp-enviar">
            <div className="card-header">
              <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-imp-enviar">
                Enviar arquivo CSV
              </h2>
            </div>
            <div className="card-body">
              <form onSubmit={(e) => void enviar(e)}>
                <div className="mb-3">
                  <label className="form-label small fw-semibold" htmlFor="arq">
                    Arquivo (.csv, até 5 MB)
                  </label>
                  <input
                    ref={campo}
                    type="file"
                    className="form-control"
                    id="arq"
                    accept=".csv,text/csv"
                    required
                    disabled={enviando}
                    onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
                  />
                </div>
                <div className="d-flex flex-wrap gap-2 align-items-center">
                  <button type="submit" className="btn btn-primary" disabled={enviando}>
                    <i className="bi bi-upload me-1" aria-hidden="true" />
                    Importar
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    disabled={baixando}
                    onClick={() => void baixarModelo()}
                  >
                    <i className="bi bi-download me-1" aria-hidden="true" />
                    Baixar modelo
                  </button>
                  {enviando && progresso < 100 && (
                    <>
                      <span className="small text-muted" role="status">
                        <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                        Enviando… {progresso}%
                      </span>
                      <button type="button" className="btn btn-link btn-sm text-danger" onClick={cancelar}>
                        Cancelar envio
                      </button>
                    </>
                  )}
                  {enviando && progresso >= 100 && (
                    // web1-02: o arquivo inteiro já saiu; o servidor grava tudo ou nada e não
                    // observa a conexão — cancelar aqui só esconderia um resultado já gravado.
                    <span className="small text-muted" role="status" data-teste="importacao-gravando">
                      <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                      {Enfermagem.MENSAGENS_ENFERMAGEM.importacaoGravando}
                    </span>
                  )}
                </div>
              </form>
            </div>
          </section>
        </div>
        <div className="col-12 col-lg-5">
          <section className="card" aria-labelledby="enf-imp-como">
            <div className="card-header">
              <h2 className="fs-6 mb-0 fw-normal lh-base" id="enf-imp-como">
                Como preparar
              </h2>
            </div>
            <div className="card-body small">
              <p>
                Na planilha atual, abra a aba <strong>PACIENTES</strong> e salve como <strong>CSV</strong> (ou
                monte um arquivo com estas colunas):
              </p>
              <ul className="mb-2">
                <li>
                  DATA DA CIRURGIA (dd/mm/aaaa, de {Enfermagem.ANO_MINIMO} a {anoMax})
                </li>
                <li>MEDICO</li>
                <li>PACIENTE</li>
                <li>CELULAR (só números, com DDD)</li>
                <li>E-MAIL (opcional)</li>
                <li>PROCEDIMENTO</li>
                <li>COLOCOU PROTESE (SIM/NAO)</li>
              </ul>
              <p className="mb-0 text-muted">
                Cadastros iguais (mesma pessoa, data e procedimento) são ignorados, então dá para reenviar sem
                duplicar. O prazo de vigilância e as datas de ligar são calculados sozinhos.
              </p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
