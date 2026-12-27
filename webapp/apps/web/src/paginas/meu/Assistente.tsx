/**
 * Assistente (modules/meu/pages/assistente.php; MS111–MS125): as três
 * funções, o texto EXATO que vai sair mostrado antes (prévia assinada pelo
 * servidor, XMS9; já cortado em 24 000 caracteres com aviso, XMS10), a trava
 * das marcas sensíveis com a confirmação e a resposta ao lado. Nada do texto
 * fica guardado no navegador (DMS11): só na memória da tela.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Meu } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { dolares, M, N, SemPermissao, textoDoErro, useMeu } from './comum';

type Funcao = Meu.FuncaoAssistente;

export function Assistente() {
  useTituloDaTela('Assistente');
  const { pode } = useMeu();
  const [params] = useSearchParams();
  const pedida = params.get('funcao') ?? '';
  const funcao: Funcao = (Meu.FUNCOES_ASSISTENTE as readonly string[]).includes(pedida)
    ? (pedida as Funcao)
    : 'organizar';
  const { data, error, isPending } = useQuery({
    queryKey: ['meu', 'assistente'],
    queryFn: () => api.get('/meu/assistente', Meu.AssistenteTela),
    enabled: pode('assistente.usar'),
    retry: false,
  });
  if (!pode('assistente.usar')) return <SemPermissao />;
  if (isPending) return <Carregando />;
  if (error) return <FalhaAoCarregar erro={error} />;
  return <TelaDoAssistente key={funcao} tela={data} funcao={funcao} />;
}

function TelaDoAssistente({ tela, funcao }: { tela: Meu.AssistenteTela; funcao: Funcao }) {
  const f = tela.funcoes.find((x) => x.id === funcao) ?? tela.funcoes[0]!;
  const livre = f.entrada === 'livre';
  const [texto, setTexto] = useState('');
  const [intencao, setIntencao] = useState('');
  const [previa, setPrevia] = useState<Meu.PreviaResposta | null>(null);
  const [confirmo, setConfirmo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resposta, setResposta] = useState('');
  const [saldo, setSaldo] = useState(tela.saldoCentavos);
  const [ocupado, setOcupado] = useState(false);
  const [semNada, setSemNada] = useState(false);
  /**
   * Pelo teclado (revisão 2, web2-07): o botão com o foco era desabilitado
   * enquanto o pedido corria, e o foco caía no <body>. O botão fica
   * habilitado (aria-disabled e aria-busy; o clique é ignorado enquanto
   * ocupado) e, quando o pedido termina, o foco vai para a prévia (depois do
   * "Revisar") ou para o título "Resposta" (depois do envio).
   */
  const [focar, setFocar] = useState<'previa' | 'resposta' | null>(null);
  const refPrevia = useRef<HTMLPreElement>(null);
  const refResposta = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const alvo = focar === 'previa' ? refPrevia.current : focar === 'resposta' ? refResposta.current : null;
    if (!alvo) return;
    alvo.focus();
    setFocar(null);
  }, [focar, previa, resposta]);

  async function pedirPrevia(manterErro = false): Promise<boolean> {
    setOcupado(true);
    if (!manterErro) setErro(null);
    setConfirmo(false);
    try {
      const p = await api.post('/meu/assistente/previa', Meu.PreviaResposta, {
        funcao: f.id,
        texto,
        intencao,
      });
      setPrevia(p);
      setSaldo(p.saldoCentavos);
      return true;
    } catch (e) {
      setPrevia(null);
      if (!livre && e instanceof ErroDaApi && e.status === 422) setSemNada(true);
      else setErro(textoDoErro(e));
      return false;
    } finally {
      setOcupado(false);
    }
  }

  // "Resumir" monta o texto no servidor: a prévia aparece ao abrir a função.
  useEffect(() => {
    if (!livre) void pedirPrevia();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (ocupado || semNada || (!livre && previa === null)) return;
    if (previa === null) {
      if (await pedirPrevia()) setFocar('previa');
      return;
    }
    setOcupado(true);
    setErro(null);
    let refazer = false;
    try {
      const r = await api.post('/meu/assistente/envio', Meu.EnvioResposta, {
        funcao: previa.funcao,
        texto: previa.texto,
        assinatura: previa.assinatura,
        confirmo: confirmo ? '1' : '',
      });
      setResposta(r.resposta);
      setSaldo(r.saldoCentavos);
      setPrevia(null);
      setConfirmo(false);
      setFocar('resposta');
      refazer = true;
    } catch (e2) {
      setErro(textoDoErro(e2));
      // A prévia venceu ou o texto mudou: a pessoa revê o que vai sair.
      if (e2 instanceof ErroDaApi && e2.codigo === 'previa_vencida') {
        setPrevia(null);
        refazer = true;
      }
    } finally {
      setOcupado(false);
    }
    // "Resumir" monta o texto no servidor: sem prévia, pede outra, senão a tela
    // ficava em "Montando o texto…" para sempre (revisão 1, web1-01).
    if (refazer && !livre) await pedirPrevia(true);
  }

  const marcas = previa?.marcas ?? [];
  const mudarTexto = (v: string) => {
    setTexto(v);
    if (livre) setPrevia(null);
  };
  const mudarIntencao = (v: string) => {
    setIntencao(v);
    setPrevia(null);
  };

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-stars me-2" aria-hidden="true" />
          Assistente
        </h1>
        {saldo !== null && <span className="small text-muted">Resta US$ {dolares(saldo)} no mês</span>}
      </div>

      <div className="alert alert-light border small">
        <i className="bi bi-info-circle me-1" aria-hidden="true" />O texto abaixo{' '}
        <strong>sai do hospital</strong> para ser processado. Fica registrado que houve a chamada e de que
        tamanho — <strong>o conteúdo não é guardado</strong>. Não envie dado de paciente.
      </div>

      <nav aria-label="Funções do assistente">
        <ul className="nav nav-pills mb-3 flex-wrap gap-1">
          {tela.funcoes.map((x) => (
            <li key={x.id} className="nav-item">
              <Link
                className={`nav-link ${x.id === f.id ? 'active' : ''}`}
                aria-current={x.id === f.id ? 'page' : undefined}
                to={`/meu/assistente?funcao=${x.id}`}
              >
                {x.rotulo}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="row g-3">
        <div className="col-12 col-lg-6">
          <section className="card h-100" aria-labelledby="assistente-funcao">
            <h2 className="card-header h6 fw-normal mb-0" id="assistente-funcao">
              {f.rotulo}
            </h2>
            <div className="card-body">
              <p className="small text-muted">{f.ajuda}</p>
              <form onSubmit={(e) => void enviar(e)}>
                {livre && (
                  <>
                    <div className="mb-2">
                      <label className="form-label small fw-semibold" htmlFor="a_texto">
                        {f.id === 'responder' ? 'Mensagem recebida' : 'Sua anotação'}
                      </label>
                      <textarea
                        className="form-control"
                        id="a_texto"
                        rows={8}
                        maxLength={tela.tamanhoMax * 2}
                        value={texto}
                        onChange={(e) => mudarTexto(e.target.value)}
                      />
                    </div>
                    {f.id === 'responder' && (
                      <div className="mb-2">
                        <label className="form-label small fw-semibold" htmlFor="a_int">
                          O que responder
                        </label>
                        <input
                          className="form-control"
                          id="a_int"
                          maxLength={500}
                          placeholder="confirmar a reunião e pedir a pauta"
                          value={intencao}
                          onChange={(e) => mudarIntencao(e.target.value)}
                        />
                      </div>
                    )}
                  </>
                )}

                {(previa !== null || !livre) && (
                  <div className="mb-2">
                    <span className="form-label small fw-semibold d-block" id="a_previa_rotulo">
                      O que será enviado
                    </span>
                    {semNada ? (
                      <p className="text-muted small mb-0">
                        Você não tem solicitações abertas — nada a enviar.
                      </p>
                    ) : previa === null ? (
                      <Carregando texto="Montando o texto…" />
                    ) : (
                      <pre
                        ref={refPrevia}
                        className="small bg-body-tertiary border rounded p-2 mb-0 meu-previa"
                        aria-labelledby="a_previa_rotulo"
                        tabIndex={0}
                      >
                        {previa.texto}
                      </pre>
                    )}
                    {previa?.cortado && (
                      <div className="alert alert-warning small mt-2 mb-0">
                        {N.textoCortado(Meu.TAMANHO_MAX_ASSISTENTE)}
                      </div>
                    )}
                  </div>
                )}

                {marcas.length > 0 && (
                  <div className="alert alert-danger small mt-2" role="alert">
                    <strong>Parei antes de enviar.</strong> Encontrei no texto:
                    <ul className="mb-2 mt-1">
                      {marcas.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                    Isto é uma conferência de formato, não de conteúdo — ela não reconhece um relato clínico
                    escrito por extenso. Se você tem certeza de que não há dado de paciente aqui, confirme
                    abaixo.
                    <div className="form-check mt-2">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id="a_conf"
                        checked={confirmo}
                        onChange={(e) => setConfirmo(e.target.checked)}
                      />
                      <label className="form-check-label fw-semibold" htmlFor="a_conf">
                        {M.confirmoSemPaciente}
                      </label>
                    </div>
                  </div>
                )}

                {erro && (
                  <div className="alert alert-danger small mt-2" role="alert">
                    {erro}
                  </div>
                )}

                <button
                  className={`btn btn-primary btn-sm mt-2 ${ocupado || semNada || (!livre && previa === null) ? 'opacity-50' : ''}`}
                  aria-disabled={ocupado || semNada || (!livre && previa === null) || undefined}
                  aria-busy={ocupado || undefined}
                >
                  <i className={`bi ${previa === null ? 'bi-eye' : 'bi-send'} me-1`} aria-hidden="true" />
                  {previa === null
                    ? 'Revisar o que será enviado'
                    : marcas.length > 0
                      ? 'Enviar mesmo assim'
                      : 'Enviar'}
                </button>
              </form>
            </div>
          </section>
        </div>

        <div className="col-12 col-lg-6">
          <section className="card h-100" aria-labelledby="assistente-resposta" aria-live="polite">
            <h2
              className="card-header h6 fw-normal mb-0"
              id="assistente-resposta"
              ref={refResposta}
              tabIndex={-1}
            >
              Resposta
            </h2>
            <div className="card-body">
              {ocupado && previa !== null ? (
                <Carregando texto="Aguardando a resposta…" />
              ) : resposta === '' ? (
                <p className="text-muted text-center py-5 mb-0">A resposta aparece aqui.</p>
              ) : (
                <>
                  <div className="meu-pre">{resposta}</div>
                  <hr />
                  <p className="small text-muted mb-0">
                    Confira antes de usar. O assistente erra, e num hospital o custo de um erro repassado sem
                    leitura não é o mesmo de um erro de digitação.
                  </p>
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
