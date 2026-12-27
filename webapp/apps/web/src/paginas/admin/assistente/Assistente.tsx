/**
 * Administração › Assistente (IA) (core/controllers/admin_assistente.php;
 * docs/porte-meu-espaco.md MS133–MS140): os avisos, a chave (nunca mostrada
 * de volta), o modelo, o teto do mês, a lista de modelos e preços (DMS6: vem
 * da configuração, nunca do repositório) e o uso do mês. Só o admin global
 * (a AreaDoAdmin recusa os outros; o servidor também).
 */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Meu } from '@unificar/shared';
import { api } from '../../../api';
import { avisar } from '../../../avisos';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { useChaveDoMenu } from '../../../menus';
import { useTituloDaTela } from '../../../titulo';
import '../../../estilos/meu.css';

function dolares(centavos: number): string {
  const [inteiro, frac] = (Math.round(centavos) / 100).toFixed(2).split('.') as [string, string];
  return `${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${frac}`;
}

function textoDoErro(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Não foi possível concluir. Tente novamente.';
}

interface LinhaDoModelo {
  chave: number;
  id: string;
  rotulo: string;
  entrada: string;
  saida: string;
}

let sequencia = 0;
const linha = (m?: Meu.ModeloAssistente): LinhaDoModelo => ({
  chave: ++sequencia,
  id: m?.id ?? '',
  rotulo: m?.rotulo ?? '',
  entrada: m ? String(m.entrada) : '',
  saida: m ? String(m.saida) : '',
});

export function AdminAssistente() {
  useTituloDaTela('Assistente (IA)');
  useChaveDoMenu('assistente');
  const { data, error, isPending } = useQuery({
    queryKey: ['admin', 'assistente'],
    queryFn: () => api.get('/admin/assistente', Meu.ConfiguracaoAssistenteResposta),
  });
  if (isPending) return <Carregando />;
  if (error) return <FalhaAoCarregar erro={error} />;
  return <Tela key={data.atualizadoEm ?? 'nunca'} c={data} />;
}

function Tela({ c }: { c: Meu.ConfiguracaoAssistenteResposta }) {
  const cliente = useQueryClient();
  const [ativo, setAtivo] = useState(c.ativo);
  const [chave, setChave] = useState('');
  const [remover, setRemover] = useState(false);
  const [modelo, setModelo] = useState(c.modelo ?? c.modelos[0]?.id ?? '');
  const [teto, setTeto] = useState(String(c.tetoCentavos));
  const [linhas, setLinhas] = useState<LinhaDoModelo[]>(() =>
    c.modelos.length > 0 ? c.modelos.map((m) => linha(m)) : [linha()],
  );
  const [enviando, setEnviando] = useState(false);
  const [teste, setTeste] = useState<Meu.TesteAssistenteResposta | null>(null);
  /** A chamada de teste pode levar segundos: o botão trava e diz que está testando (web1-03). */
  const [testando, setTestando] = useState(false);
  const tetoNum = Math.max(0, Math.min(Meu.TETO_MAXIMO_CENTAVOS, Number.parseInt(teto, 10) || 0));
  const pct = c.tetoCentavos > 0 ? Math.min(100, Math.round((c.resumo.centavos * 100) / c.tetoCentavos)) : 0;
  const preenchidas = linhas.filter((l) => l.id.trim() !== '' || l.rotulo.trim() !== '');
  /**
   * As opções do "Modelo" acompanham a lista em edição (revisão 2, web2-13:
   * vinham da lista gravada, e escolher um modelo novo pedia salvar duas
   * vezes): cada linha com identificador e rótulo, sem repetir o
   * identificador. O escolhido que saiu da lista continua na caixa, marcado.
   */
  const opcoes = linhas
    .map((l) => ({ id: l.id.trim(), rotulo: l.rotulo.trim() }))
    .filter((o, i, todas) => o.id !== '' && o.rotulo !== '' && todas.findIndex((x) => x.id === o.id) === i);
  const escolhidoSaiu = modelo !== '' && !opcoes.some((o) => o.id === modelo);
  const mudarLinha = (k: number, campo: Partial<LinhaDoModelo>) =>
    setLinhas((ls) => ls.map((l) => (l.chave === k ? { ...l, ...campo } : l)));

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    const modelos = preenchidas.map((l) => ({
      id: l.id.trim(),
      rotulo: l.rotulo.trim(),
      entrada: Number.parseInt(l.entrada, 10) || 0,
      saida: Number.parseInt(l.saida, 10) || 0,
    }));
    const lida = Meu.ListaModelos.safeParse(modelos);
    if (!lida.success) {
      avisar(
        'erro',
        'Confira a lista de modelos: cada um precisa de identificador (letras, números, ponto, hífen, dois-pontos ou sublinhado), rótulo e preços inteiros, sem identificador repetido.',
      );
      // O aviso fica no topo da página: leva a pessoa até ele (revisão 1, web1-02).
      window.scrollTo(0, 0);
      return;
    }
    setEnviando(true);
    try {
      const r = await api.put('/admin/assistente', Meu.GravacaoAssistenteResposta, {
        ativo: ativo ? '1' : '0',
        chave,
        remover_chave: remover ? '1' : '',
        modelo,
        teto,
        modelos: lida.data,
      });
      if (r.aviso) avisar('aviso', r.aviso);
      avisar('sucesso', r.mensagem);
      setChave('');
      cliente.setQueryData(['admin', 'assistente'], r.configuracao);
      // O item "Assistente" do Meu espaço depende desta configuração (MS112).
      await cliente.invalidateQueries({ queryKey: ['me'] });
    } catch (erro) {
      avisar('erro', textoDoErro(erro));
    } finally {
      setEnviando(false);
      // Como as outras telas da Administração: o aviso aparece no topo (web1-02).
      window.scrollTo(0, 0);
    }
  }

  async function testar() {
    if (testando) return;
    setTeste(null);
    setTestando(true);
    try {
      setTeste(await api.post('/admin/assistente/teste', Meu.TesteAssistenteResposta));
    } catch (erro) {
      setTeste({ ok: false, mensagem: textoDoErro(erro) });
    } finally {
      setTestando(false);
    }
    await cliente.invalidateQueries({ queryKey: ['admin', 'assistente'] });
  }

  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-stars me-2" aria-hidden="true" />
        Assistente (IA)
      </h1>

      <div className="alert alert-warning">
        <h2 className="h6 mb-2">
          <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
          Antes de ligar, entenda o que isto significa
        </h2>
        <ul className="mb-0 small">
          <li>
            O texto enviado <strong>sai do hospital</strong> e é processado pela Anthropic. Não é um modelo
            rodando aqui dentro.
          </li>
          <li>
            O sistema recusa texto com marca de CPF, cartão do SUS ou palavras de contexto assistencial. Isso
            é uma <strong>rede, não uma garantia</strong>: nenhum filtro reconhece um relato clínico escrito
            em português corrido. <strong>A política é de vocês.</strong>
          </li>
          <li>
            Fica registrado <strong>que</strong> houve uma chamada, de quem, para quê e de que tamanho —{' '}
            <strong>nunca o conteúdo</strong>. Guardar o texto criaria uma segunda cópia do que se quer
            proteger.
          </li>
          <li>
            Cada uso custa. O teto abaixo é do portal, não da Anthropic: ele impede o gasto, mas a conta
            verdadeira é a do painel da Anthropic.
          </li>
        </ul>
      </div>

      {c.origemModelos === 'nenhuma' && (
        <div className="alert alert-danger" role="alert" data-teste="sem-modelos">
          {Meu.NOVAS_MENSAGENS_MEU.semModelos}
        </div>
      )}
      {c.chaveIlegivel && (
        <div className="alert alert-danger" role="alert">
          A chave guardada não pôde ser lida com a chave desta instalação: o assistente fica desligado até uma
          chave nova ser salva.
        </div>
      )}

      <div className="row g-3">
        <div className="col-12 col-lg-7">
          <section className="card" aria-labelledby="ia-config">
            <h2 className="card-header h6 fw-normal mb-0" id="ia-config">
              Configuração
            </h2>
            <div className="card-body">
              <form onSubmit={(e) => void salvar(e)}>
                <div className="form-check form-switch mb-3">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    role="switch"
                    id="ia_ativo"
                    checked={ativo}
                    onChange={(e) => setAtivo(e.target.checked)}
                  />
                  <label className="form-check-label" htmlFor="ia_ativo">
                    Assistente ligado
                    {!c.temChave && <span className="text-muted small"> — precisa da chave abaixo</span>}
                  </label>
                </div>

                <div className="mb-3">
                  <label className="form-label small fw-semibold" htmlFor="ia_chave">
                    Chave da API (Anthropic)
                  </label>
                  <input
                    className="form-control"
                    id="ia_chave"
                    type="password"
                    autoComplete="off"
                    maxLength={500}
                    aria-describedby="ia_chave_ajuda"
                    placeholder={
                      c.temChave ? '•••••••• (guardada — deixe em branco para manter)' : 'Cole a chave da API'
                    }
                    value={chave}
                    onChange={(e) => setChave(e.target.value)}
                  />
                  <div className="form-text small" id="ia_chave_ajuda">
                    Guardada cifrada com a chave desta instalação. Nunca é exibida de volta.
                    {c.chaveDoAppDeExemplo && (
                      <>
                        <br />
                        <span className="text-danger fw-semibold">
                          A chave do app ainda é a do exemplo: cifrar aqui protege pouco. Troque-a antes.
                        </span>
                      </>
                    )}
                  </div>
                  {c.temChave && (
                    <div className="form-check mt-2">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id="ia_rm"
                        checked={remover}
                        onChange={(e) => setRemover(e.target.checked)}
                      />
                      <label className="form-check-label small" htmlFor="ia_rm">
                        Remover a chave guardada
                      </label>
                    </div>
                  )}
                </div>

                <div className="row g-2 mb-3">
                  <div className="col-12 col-md-7">
                    <label className="form-label small fw-semibold" htmlFor="ia_modelo">
                      Modelo
                    </label>
                    <select
                      className="form-select"
                      id="ia_modelo"
                      value={modelo}
                      aria-describedby="ia_modelo_ajuda"
                      onChange={(e) => setModelo(e.target.value)}
                    >
                      {opcoes.length === 0 && <option value="">(nenhum modelo configurado)</option>}
                      {escolhidoSaiu && <option value={modelo}>{modelo} (fora da lista)</option>}
                      {opcoes.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.rotulo}
                        </option>
                      ))}
                    </select>
                    {escolhidoSaiu && (
                      <div className="form-text small text-danger">
                        O modelo escolhido não está mais na lista: escolha outro antes de salvar.
                      </div>
                    )}
                    <div className="form-text small" id="ia_modelo_ajuda">
                      {c.modelos
                        .map(
                          (m) =>
                            `${m.rotulo.split(' —')[0]}: US$ ${dolares(m.entrada)} / US$ ${dolares(m.saida)} por milhão (entrada/saída)`,
                        )
                        .join(' · ')}
                    </div>
                  </div>
                  <div className="col-12 col-md-5">
                    <label className="form-label small fw-semibold" htmlFor="ia_teto">
                      Teto do mês (centavos de dólar)
                    </label>
                    <input
                      className="form-control"
                      id="ia_teto"
                      type="number"
                      min={0}
                      max={Meu.TETO_MAXIMO_CENTAVOS}
                      aria-describedby="ia_teto_ajuda"
                      value={teto}
                      onChange={(e) => setTeto(e.target.value)}
                    />
                    <div className="form-text small" id="ia_teto_ajuda">
                      {tetoNum > 0 ? `US$ ${dolares(tetoNum)} por mês.` : 'Sem teto — desaconselhado.'}
                    </div>
                  </div>
                </div>

                <fieldset className="mb-3">
                  <legend className="form-label small fw-semibold fs-6">Modelos e preços</legend>
                  <p className="form-text small mt-0">
                    A lista vem desta configuração, não do sistema: identificador do modelo na API, rótulo e
                    preço em centavos de dólar por milhão de tokens de entrada e de saída.
                    {c.origemModelos === 'ambiente' &&
                      ' Hoje ela vem do ambiente do servidor; salvar aqui grava uma lista própria no banco.'}
                  </p>
                  <div className="table-responsive">
                    <table className="table table-sm align-middle mb-2">
                      <thead>
                        <tr>
                          <th scope="col">Identificador</th>
                          <th scope="col">Rótulo</th>
                          <th scope="col">Entrada</th>
                          <th scope="col">Saída</th>
                          <th scope="col">
                            <span className="visually-hidden">Ações</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {linhas.map((l, i) => (
                          <tr key={l.chave}>
                            <td>
                              <input
                                className="form-control form-control-sm"
                                aria-label={`Identificador do modelo ${i + 1}`}
                                maxLength={60}
                                value={l.id}
                                onChange={(e) => mudarLinha(l.chave, { id: e.target.value })}
                              />
                            </td>
                            <td>
                              <input
                                className="form-control form-control-sm"
                                aria-label={`Rótulo do modelo ${i + 1}`}
                                maxLength={120}
                                value={l.rotulo}
                                onChange={(e) => mudarLinha(l.chave, { rotulo: e.target.value })}
                              />
                            </td>
                            <td>
                              <input
                                className="form-control form-control-sm"
                                type="number"
                                min={0}
                                max={1_000_000}
                                aria-label={`Preço de entrada do modelo ${i + 1}`}
                                value={l.entrada}
                                onChange={(e) => mudarLinha(l.chave, { entrada: e.target.value })}
                              />
                            </td>
                            <td>
                              <input
                                className="form-control form-control-sm"
                                type="number"
                                min={0}
                                max={1_000_000}
                                aria-label={`Preço de saída do modelo ${i + 1}`}
                                value={l.saida}
                                onChange={(e) => mudarLinha(l.chave, { saida: e.target.value })}
                              />
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger"
                                aria-label={`Remover o modelo ${i + 1}`}
                                onClick={() => setLinhas((ls) => ls.filter((x) => x.chave !== l.chave))}
                              >
                                <i className="bi bi-trash" aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    onClick={() => setLinhas((ls) => [...ls, linha()])}
                  >
                    <i className="bi bi-plus-lg me-1" aria-hidden="true" />
                    Mais um modelo
                  </button>
                </fieldset>

                <button className="btn btn-primary" disabled={enviando}>
                  <i className="bi bi-check2 me-1" aria-hidden="true" />
                  Salvar
                </button>
              </form>

              {c.temChave && (
                <div className="mt-2">
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    disabled={testando}
                    aria-busy={testando}
                    onClick={() => void testar()}
                  >
                    {testando ? (
                      <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                    ) : (
                      <i className="bi bi-plug me-1" aria-hidden="true" />
                    )}
                    {testando ? 'Testando a conexão…' : 'Testar a conexão'}
                  </button>
                  <span className="form-text small ms-2">Gasta alguns centésimos de centavo.</span>
                  {teste && (
                    <div
                      className={`alert ${teste.ok ? 'alert-success' : 'alert-danger'} small mt-2 mb-0`}
                      role="status"
                    >
                      {teste.mensagem}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="col-12 col-lg-5">
          <section className="card" aria-labelledby="ia-uso">
            <h2 className="card-header h6 fw-normal mb-0" id="ia-uso">
              Uso deste mês
            </h2>
            <div className="card-body">
              {c.tetoCentavos > 0 && (
                <div
                  className="progress mb-2 meu-uso"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${pct}% do teto do mês`}
                >
                  <div
                    className={`progress-bar ${pct >= 90 ? 'bg-danger' : pct >= 70 ? 'bg-warning text-dark' : ''}`}
                    style={{ width: `${pct}%` }}
                  >
                    {pct}%
                  </div>
                </div>
              )}
              <dl className="row mb-0 small">
                <dt className="col-7 fw-normal text-muted">Chamadas</dt>
                <dd className="col-5 text-end">{c.resumo.chamadas}</dd>
                <dt className="col-7 fw-normal text-muted">Gasto estimado</dt>
                <dd className="col-5 text-end">US$ {dolares(c.resumo.centavos)}</dd>
                <dt className="col-7 fw-normal text-muted">Tokens</dt>
                <dd className="col-5 text-end">{c.resumo.tokens.toLocaleString('pt-BR')}</dd>
                <dt className="col-7 fw-normal text-muted">Falhas</dt>
                <dd className="col-5 text-end">{c.resumo.falhas}</dd>
              </dl>
              <p className="form-text small mt-2 mb-0">
                Estimativa pela tabela pública de preços. A cobrança real é a do painel da Anthropic — confira
                lá antes de tirar conclusões sobre a fatura.
              </p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
