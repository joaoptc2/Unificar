/**
 * A tela da OS — M/pages/service_orders.php, ação edit (MA64–MA75): o
 * formulário (edição com service_orders.edit; só leitura a quem só vê,
 * XM22), as peças com baixa e devolução no estoque, o resumo de custos, a
 * assinatura em canvas, o link anônimo (no formato antigo, DM7) e o
 * histórico da OS.
 *
 * XM10 (PDM1): as listas de equipamento e responsável incluem o valor atual
 * da OS mesmo que ele não esteja mais nelas (equipamento não ativo,
 * responsável sem permissão), marcado — salvar sem mexer mantém o vínculo.
 * DM4: a foto abre só com login, por GET /os/:id/foto (nunca pela pasta
 * pública). No PHP o link abria a imagem numa aba; aqui ela abre numa
 * janela da própria tela (lida com a sessão e mostrada como data:), porque a
 * CSP do app não carrega imagens da API e a aba da imagem crua esbarrava na
 * CSP da resposta.
 */
import { useEffect, useRef, useState, type FormEvent, type PointerEvent as EventoPonteiro } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi, PREFIXO_API } from '../../api';
import { VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { Janela } from '../../componentes/Janela';
import { useTituloDaTela } from '../../titulo';
import {
  avisarManutencao,
  CHAVE,
  floatComoPhp,
  formatarData,
  horaDe,
  L,
  LIMITES_DE_DATA,
  M,
  reais,
  SemPermissao,
  useManutencao,
} from './comum';

const R = Manutencao;

interface CamposOs {
  titulo: string;
  tipo: string;
  prioridade: string;
  equipamentoId: string;
  responsavelId: string;
  dataPrevista: string;
  descricao: string;
  observacao: string;
  solucao: string;
  horasTrabalho: string;
  custoHora: string;
}

function camposDe(o: Manutencao.DetalheOs['os']): CamposOs {
  return {
    titulo: o.titulo,
    tipo: o.tipo,
    prioridade: o.prioridade,
    equipamentoId: o.equipamentoId ? String(o.equipamentoId) : '',
    responsavelId: o.responsavelId ? String(o.responsavelId) : '',
    dataPrevista: o.dataPrevista ?? '',
    descricao: o.descricao ?? '',
    observacao: o.observacao ?? '',
    solucao: o.solucao ?? '',
    horasTrabalho: o.horasTrabalho !== null ? floatComoPhp(o.horasTrabalho) : '',
    custoHora: o.custoHora !== null ? floatComoPhp(o.custoHora) : '',
  };
}

/** date('Y-m-d\TH:i', strtotime(...)) do PHP sobre a data do banco. */
function dataHoraLocal(valor: string): string {
  return valor.slice(0, 16).replace(' ', 'T');
}

export function TelaOs() {
  const { pode } = useManutencao();
  useTituloDaTela('Ordens de Serviço');
  const { id } = useParams();
  const cliente = useQueryClient();
  const detalhe = useQuery({
    queryKey: [...CHAVE.os, 'detalhe', id],
    queryFn: () => api.get(`/manutencao/os/${id}`, R.DetalheOs),
    enabled: pode('service_orders.view'),
  });

  if (!pode('service_orders.view')) return <SemPermissao />;
  if (detalhe.isPending) return <Carregando />;
  if (detalhe.isError) {
    const e = detalhe.error;
    if (e instanceof ErroDaApi && e.status === 404)
      return <VoltarComAviso tipo="erro" texto={M.osNaoEncontrada} para="/manutencao/os" />;
    return <FalhaAoCarregar erro={e} />;
  }
  const d = detalhe.data;
  const atualizar = () => cliente.invalidateQueries({ queryKey: CHAVE.os });
  const edita = pode('service_orders.edit');

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-pencil me-2" aria-hidden="true" />
          Editar OS: {d.os.numero}
        </h1>
        <Link to="/manutencao/os" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" /> Voltar
        </Link>
      </div>
      <FormularioOs key={d.os.id} detalhe={d} edita={edita} />
      <PecasDaOs detalhe={d} edita={edita} atualizar={atualizar} />
      <ResumoDeCustos detalhe={d} />
      <Assinatura detalhe={d} edita={edita} atualizar={atualizar} />
      <LinkAnonimo detalhe={d} edita={edita} atualizar={atualizar} />
      <HistoricoDaOs historico={d.historico} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Formulário (MA64, MA65)

function FormularioOs({ detalhe, edita }: { detalhe: Manutencao.DetalheOs; edita: boolean }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const { os, opcoes } = detalhe;
  const [campos, setCampos] = useState<CamposOs>(() => camposDe(os));
  const [enviando, setEnviando] = useState(false);
  const envio = useRef<AbortController | null>(null);
  useEffect(() => () => envio.current?.abort(), []);

  const campo = (c: keyof CamposOs) => ({
    id: `os-${c}`,
    value: campos[c],
    disabled: !edita,
    onChange: (e: { target: { value: string } }) => setCampos({ ...campos, [c]: e.target.value }),
  });

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!edita || enviando || envio.current) return;
    const dados = new FormData();
    for (const [k, v] of Object.entries(campos) as [keyof CamposOs, string][]) dados.append(k, v);
    const foto = (e.currentTarget.elements.namedItem(R.CAMPO_FOTO_OS) as HTMLInputElement | null)?.files?.[0];
    if (foto && foto.size > 0) dados.append(R.CAMPO_FOTO_OS, foto);
    const controle = new AbortController();
    envio.current = controle;
    setEnviando(true);
    try {
      const r = await api.formulario('PUT', `/manutencao/os/${os.id}`, R.GravacaoOsResposta, dados, {
        sinal: controle.signal,
      });
      await cliente.invalidateQueries({ queryKey: CHAVE.raiz });
      avisarManutencao(r.tipo, r.mensagem, '/manutencao/os');
      if (r.fotoRecusada) avisarManutencao('aviso', M.fotoRecusada, '/manutencao/os');
      void navegar('/manutencao/os');
    } catch (falha) {
      if (falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO) return;
      avisarManutencao('erro', falha instanceof ErroDaApi ? falha.message : M.falhaOperacao);
      window.scrollTo({ top: 0 });
    } finally {
      envio.current = null;
      setEnviando(false);
    }
  }

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-body">
        {!edita && (
          <p className="small text-muted mb-3">
            <i className="bi bi-eye me-1" aria-hidden="true" />
            Somente leitura: você não tem permissão para editar ordens de serviço.
          </p>
        )}
        <form onSubmit={(e) => void salvar(e)} encType="multipart/form-data">
          <div className="row g-3">
            <div className="col-md-4">
              <label className="form-label required" htmlFor="os-titulo">
                Título
              </label>
              <input type="text" className="form-control" required {...campo('titulo')} />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="os-tipo">
                Tipo
              </label>
              <select className="form-select" {...campo('tipo')}>
                {Object.entries(R.ROTULOS_TIPO_OS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="os-prioridade">
                Prioridade
              </label>
              <select className="form-select" {...campo('prioridade')}>
                {Object.entries(R.ROTULOS_CRITICIDADE).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="os-equipamentoId">
                Equipamento (opcional)
              </label>
              <select className="form-select" {...campo('equipamentoId')}>
                <option value="">Nenhum</option>
                {opcoes.equipamentos.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.rotulo}
                    {o.ativo ? '' : ' (não está ativo)'}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="os-responsavelId">
                Responsável
              </label>
              <select className="form-select" {...campo('responsavelId')}>
                <option value="">Nenhum</option>
                {opcoes.responsaveis.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nome}
                    {u.atribuivel ? '' : ' (não pode mais receber OS)'}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="os-dataPrevista">
                Data Prevista
              </label>
              <input
                type="date"
                className="form-control"
                min={LIMITES_DE_DATA.min}
                max={LIMITES_DE_DATA.max}
                {...campo('dataPrevista')}
              />
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="os-descricao">
                Descrição
              </label>
              <textarea className="form-control" rows={3} {...campo('descricao')} />
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="os-observacao">
                Observação
              </label>
              <textarea className="form-control" rows={3} {...campo('observacao')} />
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="os-solucao">
                Solução
              </label>
              <textarea className="form-control" rows={3} {...campo('solucao')} />
            </div>
            {edita && (
              <div className="col-md-6">
                <label className="form-label" htmlFor="os-foto">
                  Foto (substituir)
                </label>
                <input
                  id="os-foto"
                  type="file"
                  className="form-control"
                  name={R.CAMPO_FOTO_OS}
                  accept="image/*"
                />
              </div>
            )}
            <div className="col-md-3">
              <label className="form-label" htmlFor="os-horasTrabalho">
                Horas de Trabalho
              </label>
              <input type="number" className="form-control" step="0.5" min={0} {...campo('horasTrabalho')} />
            </div>
            <div className="col-md-3">
              <label className="form-label" htmlFor="os-custoHora">
                Custo/Hora (R$)
              </label>
              <input type="number" className="form-control" step="0.01" min={0} {...campo('custoHora')} />
            </div>
            {os.inicioParada && (
              <div className="col-md-3">
                <label className="form-label" htmlFor="os-inicio-parada">
                  Início Parada
                </label>
                <input
                  id="os-inicio-parada"
                  type="datetime-local"
                  className="form-control"
                  value={dataHoraLocal(os.inicioParada)}
                  readOnly
                />
              </div>
            )}
            {os.fimParada && (
              <div className="col-md-3">
                <label className="form-label" htmlFor="os-fim-parada">
                  Fim Parada
                </label>
                <input
                  id="os-fim-parada"
                  type="datetime-local"
                  className="form-control"
                  value={dataHoraLocal(os.fimParada)}
                  readOnly
                />
              </div>
            )}
          </div>
          {os.temFoto && <FotoDaOs id={os.id} numero={os.numero} />}
          {edita && (
            <div className="d-flex flex-wrap align-items-center gap-2 mt-3">
              <button type="submit" className="btn btn-primary" disabled={enviando}>
                <i className="bi bi-check-lg me-1" aria-hidden="true" /> Salvar Alterações
              </button>
              {enviando && (
                <>
                  <span className="small text-muted" role="status">
                    <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
                    Enviando…
                  </span>
                  <button
                    type="button"
                    className="btn btn-link btn-sm"
                    onClick={() => envio.current?.abort()}
                  >
                    Cancelar o envio
                  </button>
                </>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Foto da OS (MA66, DM4)

/** Lê a foto com a sessão e devolve um data: (a CSP aceita data: no img-src). */
async function lerFoto(id: number, sinal: AbortSignal): Promise<string> {
  const r = await fetch(`${PREFIXO_API}/manutencao/os/${id}/foto`, {
    credentials: 'same-origin',
    signal: sinal,
  });
  if (!r.ok) throw new Error(String(r.status));
  const blob = await r.blob();
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () =>
      typeof leitor.result === 'string' ? resolve(leitor.result) : reject(new Error('leitura'));
    leitor.onerror = () => reject(new Error('leitura'));
    leitor.readAsDataURL(blob);
  });
}

function FotoDaOs({ id, numero }: { id: number; numero: string }) {
  const [aberta, setAberta] = useState(false);
  const [imagem, setImagem] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    if (!aberta) return;
    const controle = new AbortController();
    setImagem(null);
    setFalhou(false);
    lerFoto(id, controle.signal).then(setImagem, () => {
      if (!controle.signal.aborted) setFalhou(true);
    });
    return () => controle.abort();
  }, [aberta, id]);
  return (
    <>
      <p className="small text-muted mt-2 mb-0">
        Foto atual:{' '}
        <button
          type="button"
          className="btn btn-link btn-sm p-0 align-baseline"
          onClick={() => setAberta(true)}
        >
          <i className="bi bi-image me-1" aria-hidden="true" />
          Abrir foto
        </button>
      </p>
      <Janela
        titulo={`Foto da OS ${numero}`}
        icone="bi-image"
        tamanho="lg"
        aberta={aberta}
        fechar={() => setAberta(false)}
      >
        {() => (
          <>
            <div className="modal-body text-center">
              {falhou ? (
                <p className="text-danger mb-0" role="alert">
                  Não foi possível abrir a foto.
                </p>
              ) : imagem ? (
                <img src={imagem} alt={`Foto da OS ${numero}`} className="img-fluid man-foto-os" />
              ) : (
                <Carregando />
              )}
            </div>
            <div className="modal-footer py-2">
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                onClick={() => setAberta(false)}
              >
                Fechar
              </button>
            </div>
          </>
        )}
      </Janela>
    </>
  );
}

// ---------------------------------------------------------------------------
// Peças (MA69–MA71)

function PecasDaOs({
  detalhe,
  edita,
  atualizar,
}: {
  detalhe: Manutencao.DetalheOs;
  edita: boolean;
  atualizar: () => Promise<void>;
}) {
  const { os, pecas, opcoes } = detalhe;
  const [peca, setPeca] = useState('');
  const [quantidade, setQuantidade] = useState('1');
  const [enviando, setEnviando] = useState(false);
  const [removendo, setRemovendo] = useState<number | null>(null);
  if (pecas.length === 0 && opcoes.pecas.length === 0) return null;

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    try {
      const r = await api.post(`/manutencao/os/${os.id}/pecas`, R.MensagemResposta, {
        pecaId: peca,
        quantidade,
      });
      avisarManutencao(r.tipo, r.mensagem);
      setPeca('');
      setQuantidade('1');
    } catch (falha) {
      avisarManutencao('erro', falha instanceof ErroDaApi ? falha.message : M.falhaAdicionarPeca);
    } finally {
      setEnviando(false);
      await atualizar();
    }
  }

  async function remover(p: Manutencao.PecaDaOs) {
    if (!window.confirm(M.confirmarRemoverPeca)) return;
    setRemovendo(p.id);
    try {
      const r = await api.excluir(`/manutencao/os/${os.id}/pecas/${p.id}`, R.MensagemResposta);
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', falha instanceof ErroDaApi ? falha.message : M.falhaRemoverPeca);
    } finally {
      setRemovendo(null);
      await atualizar();
    }
  }

  return (
    <div className="card border-0 shadow-sm mt-3">
      <div className="card-header bg-white fw-semibold">
        <i className="bi bi-box-seam me-1" aria-hidden="true" /> Peças Utilizadas
      </div>
      <div className="card-body">
        {pecas.length > 0 && (
          <div className="table-responsive mb-3">
            <table className="table table-sm table-hover mb-0 tabela-empilhada">
              <caption className="visually-hidden">Peças utilizadas na OS</caption>
              <thead>
                <tr>
                  <th scope="col">Peça</th>
                  <th scope="col">Código</th>
                  <th scope="col">Qtd</th>
                  <th scope="col">Custo Unit.</th>
                  <th scope="col">Subtotal</th>
                  <th scope="col" className="text-end">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody>
                {pecas.map((p) => (
                  <tr key={p.id}>
                    <td data-rotulo="Peça">{p.nome}</td>
                    <td className="text-muted" data-rotulo="Código">
                      {p.codigo ?? '—'}
                    </td>
                    <td data-rotulo="Qtd">{p.quantidade}</td>
                    <td data-rotulo="Custo Unit.">R$ {reais(p.custoUnitario)}</td>
                    <td data-rotulo="Subtotal">R$ {reais(p.custoUnitario * p.quantidade)}</td>
                    <td className="text-end acoes">
                      {edita && (
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-action"
                          title="Remover"
                          aria-label={`Remover a peça ${p.nome}`}
                          disabled={removendo === p.id}
                          onClick={() => void remover(p)}
                        >
                          <i className="bi bi-trash" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {edita && opcoes.pecas.length > 0 && (
          <form className="row g-2 align-items-end" onSubmit={(e) => void adicionar(e)}>
            <div className="col-md-5">
              <label className="form-label" htmlFor="peca-id">
                Peça
              </label>
              <select
                id="peca-id"
                className="form-select"
                required
                value={peca}
                onChange={(e) => setPeca(e.target.value)}
              >
                <option value="">Selecione...</option>
                {opcoes.pecas.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-3">
              <label className="form-label" htmlFor="peca-quantidade">
                Quantidade
              </label>
              <input
                id="peca-quantidade"
                type="number"
                className="form-control"
                min={1}
                required
                value={quantidade}
                onChange={(e) => setQuantidade(e.target.value)}
              />
            </div>
            <div className="col-md-4">
              <button type="submit" className="btn btn-outline-primary btn-sm" disabled={enviando}>
                <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Adicionar Peça
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Resumo de custos (MA72): peças + mão de obra, sem o max com a coluna cost.

function ResumoDeCustos({ detalhe }: { detalhe: Manutencao.DetalheOs }) {
  const { os, pecas } = detalhe;
  const custoPecas = pecas.reduce((t, p) => t + p.custoUnitario * p.quantidade, 0);
  const horas = os.horasTrabalho ?? 0;
  const custoHora = os.custoHora ?? 0;
  const maoDeObra = horas * custoHora;
  if (custoPecas <= 0 && maoDeObra <= 0) return null;
  return (
    <div className="card border-0 shadow-sm mt-3">
      <div className="card-header bg-white fw-semibold">
        <i className="bi bi-currency-dollar me-1" aria-hidden="true" /> Resumo de Custos
      </div>
      <div className="card-body">
        <div className="row g-2">
          <div className="col-sm-4">
            <small className="text-muted d-block">Custo de Peças</small>
            <strong>R$ {reais(custoPecas)}</strong>
          </div>
          <div className="col-sm-4">
            <small className="text-muted d-block">Custo de Mão de Obra</small>
            <strong>R$ {reais(maoDeObra)}</strong>
            {horas > 0 && (
              <>
                <br />
                <small className="text-muted">
                  {floatComoPhp(horas)}h x R$ {reais(custoHora)}
                </small>
              </>
            )}
          </div>
          <div className="col-sm-4">
            <small className="text-muted d-block">Custo Total</small>
            <strong className="text-primary fs-5">R$ {reais(custoPecas + maoDeObra)}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Assinatura (MA73)

function Assinatura({
  detalhe,
  edita,
  atualizar,
}: {
  detalhe: Manutencao.DetalheOs;
  edita: boolean;
  atualizar: () => Promise<void>;
}) {
  const { os } = detalhe;
  const quadro = useRef<HTMLCanvasElement>(null);
  const desenhando = useRef<{ x: number; y: number } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const mostrarQuadro = !os.assinatura && (os.status === 'completed' || os.status === 'in_progress') && edita;

  function ponto(e: EventoPonteiro<HTMLCanvasElement>) {
    const c = e.currentTarget;
    const r = c.getBoundingClientRect();
    // O quadro encolhe no celular (max-width: 100%): o traço segue o dedo.
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
  }
  function contexto() {
    const ctx = quadro.current?.getContext('2d');
    if (ctx) {
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#0f172a';
    }
    return ctx;
  }
  function comecar(e: EventoPonteiro<HTMLCanvasElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    desenhando.current = ponto(e);
  }
  function mover(e: EventoPonteiro<HTMLCanvasElement>) {
    if (!desenhando.current) return;
    e.preventDefault();
    const p = ponto(e);
    const ctx = contexto();
    if (ctx) {
      ctx.beginPath();
      ctx.moveTo(desenhando.current.x, desenhando.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    desenhando.current = p;
  }
  function parar() {
    desenhando.current = null;
  }
  function limpar() {
    const c = quadro.current;
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const c = quadro.current;
    if (!c || salvando) return;
    // Quadro em branco envia vazio (o servidor responde "Assinatura inválida.").
    const branco = document.createElement('canvas');
    branco.width = c.width;
    branco.height = c.height;
    const assinatura = c.toDataURL() !== branco.toDataURL() ? c.toDataURL('image/png') : '';
    setSalvando(true);
    try {
      const r = await api.put(`/manutencao/os/${os.id}/assinatura`, R.MensagemResposta, { assinatura });
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', falha instanceof ErroDaApi ? falha.message : M.falhaAssinatura);
    } finally {
      setSalvando(false);
      await atualizar();
    }
  }

  if (os.assinatura) {
    return (
      <div className="card border-0 shadow-sm mt-3">
        <div className="card-header bg-white fw-semibold">
          <i className="bi bi-pen me-1" aria-hidden="true" /> Assinatura Digital
        </div>
        <div className="card-body text-center">
          {os.assinatura.startsWith(L.prefixoAssinatura) && (
            <img src={os.assinatura} alt="Assinatura" className="img-fluid rounded border man-assinatura" />
          )}
          <small className="text-muted d-block mt-2">Assinatura registrada</small>
        </div>
      </div>
    );
  }
  if (!mostrarQuadro) return null;
  return (
    <div className="card border-0 shadow-sm mt-3">
      <div className="card-header bg-white fw-semibold">
        <i className="bi bi-pen me-1" aria-hidden="true" /> Assinatura Digital
      </div>
      <div className="card-body">
        <form onSubmit={(e) => void salvar(e)}>
          <div className="mb-3">
            <label className="form-label d-block" htmlFor="sigPad">
              Assinatura do responsável
            </label>
            <canvas
              id="sigPad"
              ref={quadro}
              width={500}
              height={140}
              className="man-quadro-assinatura"
              aria-label="Quadro para desenhar a assinatura com o mouse ou o dedo"
              onPointerDown={comecar}
              onPointerMove={mover}
              onPointerUp={parar}
              onPointerLeave={parar}
              onPointerCancel={parar}
            />
            <div>
              <button type="button" className="btn btn-outline-secondary btn-sm mt-1" onClick={limpar}>
                <i className="bi bi-eraser me-1" aria-hidden="true" /> Limpar
              </button>
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-sm" disabled={salvando}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" /> Salvar Assinatura
          </button>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Link anônimo (MA74, XM19)

function LinkAnonimo({
  detalhe,
  edita,
  atualizar,
}: {
  detalhe: Manutencao.DetalheOs;
  edita: boolean;
  atualizar: () => Promise<void>;
}) {
  const [gerando, setGerando] = useState(false);
  async function gerar() {
    if (gerando) return;
    setGerando(true);
    try {
      const r = await api.post(`/manutencao/os/${detalhe.os.id}/link-anonimo`, R.LinkAnonimoResposta);
      avisarManutencao(r.tipo, r.mensagem);
    } catch (falha) {
      avisarManutencao('erro', falha instanceof ErroDaApi ? falha.message : M.falhaOperacao);
    } finally {
      setGerando(false);
      await atualizar();
    }
  }
  return (
    <div className="card border-0 shadow-sm mt-3">
      <div className="card-header bg-white fw-semibold">
        <i className="bi bi-link-45deg me-1" aria-hidden="true" /> Link Anônimo
      </div>
      <div className="card-body">
        {detalhe.linkAnonimo ? (
          <p className="mb-0 small man-quebra">
            Link: <code>{detalhe.linkAnonimo}</code>
          </p>
        ) : (
          edita && (
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              disabled={gerando}
              onClick={() => void gerar()}
            >
              <i className="bi bi-link-45deg me-1" aria-hidden="true" /> Gerar Link Anônimo
            </button>
          )
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Histórico da OS (MA75)

function HistoricoDaOs({ historico }: { historico: Manutencao.HistoricoDaOs[] }) {
  if (historico.length === 0) return null;
  return (
    <div className="card border-0 shadow-sm mt-3">
      <div className="card-header bg-white fw-semibold">
        <i className="bi bi-clock-history me-1" aria-hidden="true" /> Histórico desta OS
      </div>
      <div className="card-body">
        <ol className="list-unstyled mb-0">
          {historico.map((h, i) => (
            <li key={i} className="d-flex mb-3">
              <div className="me-3 text-center man-historico-quando">
                <small className="text-muted">{formatarData(h.em)}</small>
                <br />
                <small className="text-muted">{horaDe(h.em)}</small>
              </div>
              <div className="border-start border-2 border-primary ps-3 man-quebra">
                <span className="badge bg-primary mb-1">{h.acao}</span>
                {h.detalhes && <p className="mb-0 small">{h.detalhes}</p>}
                <small className="text-muted">por {h.usuario ?? 'Sistema'}</small>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
