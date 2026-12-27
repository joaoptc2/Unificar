/**
 * Formulários do Meu espaço (modules/meu/pages/formularios.php e
 * formulario.php; MS71–MS84): "Meus formulários", os de outras pessoas, o
 * construtor e o preenchimento. O construtor e o preenchimento usam o
 * componente de perguntas das pesquisas do RH (RHC52), generalizado com os
 * tipos e os textos do Meu espaço (DMS9); a regra (normalização, conferência)
 * é a do Meu espaço, no servidor.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Meu } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { useAvisoAoSair } from '../../componentes/avisoAoSair';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../componentes/Estados';
import {
  ConstrutorDePerguntas,
  FormularioDeRespostas,
  novaPergunta,
  type PerguntaEditada,
  type PerguntaParaResponder,
  type Respostas,
} from '../../componentes/perguntas/Perguntas';
import { useTituloDaTela } from '../../titulo';
import { ComQuebras, M, SemPermissao, textoDoErro, useGravar, useMeu } from './comum';

type Tipo = Meu.TipoCampoMeu;

/** A gravação do formulário diz se as perguntas ficaram travadas (MS77). */
const Salvo = Meu.GravacaoMeuResposta.extend({ congelado: z.boolean() });

export function Formularios() {
  useTituloDaTela('Formulários');
  const { pode } = useMeu();
  const [params] = useSearchParams();
  const { data, error, isPending } = useQuery({
    queryKey: ['meu', 'formularios'],
    queryFn: () => api.get('/meu/formularios', Meu.ListaFormulariosResposta),
    enabled: pode('formularios.view'),
  });
  if (!pode('formularios.view')) return <SemPermissao />;
  if (isPending) return <Carregando />;
  if (error) return <FalhaAoCarregar erro={error} />;
  const podeMexer = pode('formularios.manage');
  const editar = /^\d{1,10}$/.test(params.get('editar') ?? '') ? Number(params.get('editar')) : null;
  const novo = params.has('novo');
  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-ui-checks me-2" aria-hidden="true" />
          Formulários
        </h1>
        {podeMexer && editar === null && !novo && (
          <Link className="btn btn-primary btn-sm" to="/meu/formularios?novo=1">
            <i className="bi bi-plus-lg me-1" aria-hidden="true" />
            Novo formulário
          </Link>
        )}
      </div>

      {podeMexer && (editar !== null || novo) && (
        <EditorDoFormulario key={editar ?? 'novo'} editar={editar} />
      )}

      <div className="row g-3">
        <div className="col-12 col-lg-6">
          <section className="card h-100" aria-labelledby="meus-formularios">
            <h2 className="card-header h6 fw-normal mb-0" id="meus-formularios">
              Meus formulários
            </h2>
            {data.meus.length === 0 ? (
              <div className="card-body text-muted text-center py-4">
                Nenhum ainda. Crie um para receber pedidos já organizados.
              </div>
            ) : (
              <ul className="list-group list-group-flush">
                {data.meus.map((f) => (
                  <li
                    key={f.id}
                    className="list-group-item d-flex justify-content-between align-items-center gap-2"
                  >
                    <div className="min-w-0">
                      <div className="fw-semibold text-break">
                        {f.titulo}
                        {!f.ativo && <span className="badge text-bg-light border ms-1">inativo</span>}
                      </div>
                      <div className="small text-muted">{f.usos} solicitação(ões) recebida(s)</div>
                    </div>
                    {podeMexer && (
                      <Link
                        className="btn btn-sm btn-outline-secondary"
                        to={`/meu/formularios?editar=${f.id}`}
                        title="Editar"
                        aria-label={`Editar ${f.titulo}`}
                      >
                        <i className="bi bi-pencil" aria-hidden="true" />
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <div className="col-12 col-lg-6">
          <section className="card h-100" aria-labelledby="formularios-de-outros">
            <h2 className="card-header h6 fw-normal mb-0" id="formularios-de-outros">
              Formulários de outras pessoas
            </h2>
            {data.deOutros.length === 0 ? (
              <div className="card-body text-muted text-center py-4">{M.ninguemPublicou}</div>
            ) : (
              <ul className="list-group list-group-flush">
                {data.deOutros.map((f) => (
                  <li
                    key={f.id}
                    className="list-group-item d-flex justify-content-between align-items-center gap-2"
                  >
                    <div className="min-w-0">
                      <div className="fw-semibold text-break">{f.titulo}</div>
                      <div className="small text-muted">{f.donoNome}</div>
                    </div>
                    <Link
                      className="btn btn-sm btn-outline-primary"
                      to={`/meu/formularios/${f.id}/responder`}
                      aria-label={`Preencher ${f.titulo}`}
                    >
                      Preencher
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function EditorDoFormulario({ editar }: { editar: number | null }) {
  const {
    data: f,
    error,
    isPending,
  } = useQuery({
    queryKey: ['meu', 'formulario', editar],
    queryFn: () => api.get(`/meu/formularios/${editar}`, Meu.FormularioResposta),
    enabled: editar !== null,
    retry: false,
  });
  if (editar !== null && isPending) return <Carregando />;
  if (editar !== null && error) {
    return (
      <div className="alert alert-danger" role="alert">
        {error instanceof ErroDaApi && error.status === 404 ? M.formularioNaoEncontrado : textoDoErro(error)}
      </div>
    );
  }
  return <Construtor key={f?.id ?? 'novo'} f={f ?? null} />;
}

function paraEdicao(c: Meu.CampoResposta): PerguntaEditada<Tipo> {
  return {
    ...novaPergunta<Tipo>(c.tipo),
    chave: `c${c.id}`,
    id: c.id,
    question: c.rotulo,
    help_text: c.ajuda ?? '',
    required: c.obrigatorio,
    options: c.opcoes.join('\n'),
  };
}

function Construtor({ f }: { f: Meu.FormularioResposta | null }) {
  const navegar = useNavigate();
  const gravar = useGravar();
  const [titulo, setTitulo] = useState(f?.titulo ?? '');
  const [descricao, setDescricao] = useState(f?.descricao ?? '');
  const [ativo, setAtivo] = useState(f?.ativo ?? true);
  const [perguntas, setPerguntas] = useState<PerguntaEditada<Tipo>[]>(() =>
    f && f.campos.length > 0 ? f.campos.map(paraEdicao) : [novaPergunta<Tipo>('text')],
  );
  const [enviando, setEnviando] = useState(false);
  const congelado = f !== null && f.usos > 0;
  // Sair com perguntas digitadas pergunta antes, como a pesquisa do RH com o mesmo componente (web2-10).
  const [inicial] = useState(() => JSON.stringify({ titulo, descricao, ativo, perguntas }));
  const aviso = useAvisoAoSair(() => JSON.stringify({ titulo, descricao, ativo, perguntas }) !== inicial);
  // "Editar" no fim da lista abria o editor milhares de pixels acima, com o foco parado no link:
  // leva a pessoa até ele e põe o foco no título (revisão 2, web2-05; como o detalhe das Solicitações).
  const cartao = useRef<HTMLElement>(null);
  const campoTitulo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    cartao.current?.scrollIntoView({ block: 'start' });
    campoTitulo.current?.focus({ preventScroll: true });
  }, []);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    const corpo = {
      titulo,
      descricao,
      ativo: ativo ? '1' : '0',
      campos: perguntas.map((p) => ({
        rotulo: p.question,
        tipo: p.type,
        opcoes: p.options,
        obrigatorio: p.required ? '1' : '',
        ajuda: p.help_text,
      })),
    };
    const r = await gravar(
      () =>
        f ? api.put(`/meu/formularios/${f.id}`, Salvo, corpo) : api.post('/meu/formularios', Salvo, corpo),
      { rota: '/meu/formularios' },
    );
    setEnviando(false);
    if (!r) return;
    aviso.liberar();
    await navegar('/meu/formularios');
  }

  async function excluir() {
    if (!f || !window.confirm('Excluir este formulário?')) return;
    await gravar(() => api.excluir(`/meu/formularios/${f.id}`, Meu.GravacaoMeuResposta), {
      rota: '/meu/formularios',
      antesDeRecarregar: () => {
        aviso.liberar();
        return navegar('/meu/formularios', { flushSync: true });
      },
    });
  }

  return (
    <section className="card mb-3 meu-rolar-ate" aria-labelledby="editor-formulario" ref={cartao}>
      <div className="card-header" id="editor-formulario">
        {f ? 'Editar formulário' : 'Novo formulário'}
      </div>
      <div className="card-body">
        {congelado && (
          <div className="alert alert-warning py-2 small">
            <i className="bi bi-lock me-1" aria-hidden="true" />
            Este formulário já gerou <strong>{f.usos}</strong> solicitação(ões), então as{' '}
            <strong>perguntas estão travadas</strong>. Título, descrição e ativo/inativo continuam editáveis.
            Mudar as perguntas agora deixaria as respostas já recebidas apontando para perguntas que não
            existem mais — crie um formulário novo.
          </div>
        )}
        <form onSubmit={(e) => void salvar(e)}>
          <div className="row g-2 mb-3">
            <div className="col-12 col-md-8">
              <label className="form-label small fw-semibold" htmlFor="f_titulo">
                Título
              </label>
              <input
                ref={campoTitulo}
                className="form-control"
                id="f_titulo"
                maxLength={200}
                required
                placeholder="Pedido de material"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-4 d-flex align-items-end">
              <div className="form-check form-switch mb-2">
                <input
                  className="form-check-input"
                  type="checkbox"
                  role="switch"
                  id="f_ativo"
                  checked={ativo}
                  onChange={(e) => setAtivo(e.target.checked)}
                />
                <label className="form-check-label small" htmlFor="f_ativo">
                  Ativo (aceita novos pedidos)
                </label>
              </div>
            </div>
            <div className="col-12">
              <label className="form-label small fw-semibold" htmlFor="f_desc">
                Explicação (opcional)
              </label>
              <textarea
                className="form-control form-control-sm"
                id="f_desc"
                rows={2}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
              />
            </div>
          </div>
          <ConstrutorDePerguntas<Tipo>
            perguntas={perguntas}
            aoMudar={setPerguntas}
            congeladas={congelado}
            tipos={Meu.TIPOS_CAMPO_MEU}
            rotulos={Meu.ROTULOS_TIPO_CAMPO_MEU}
            textos={{
              pergunta: 'Pergunta',
              apoio: 'Dica',
              opcoes: 'Uma opção por linha (só para escolha única e múltipla)',
              congeladas: 'As perguntas estão travadas: o formulário já gerou solicitações.',
              caracteresPergunta: Meu.LIMITES_MEU.caracteresRotulo,
              caracteresApoio: Meu.LIMITES_MEU.caracteresAjuda,
              exigirTexto: false,
            }}
          />
          <div className="mt-3">
            <button className="btn btn-primary btn-sm" disabled={enviando}>
              Salvar
            </button>
            <Link className="btn btn-link btn-sm" to="/meu/formularios">
              Voltar
            </Link>
          </div>
        </form>
        {f && !congelado && (
          <button type="button" className="btn btn-outline-danger btn-sm mt-2" onClick={() => void excluir()}>
            <i className="bi bi-trash me-1" aria-hidden="true" />
            Excluir
          </button>
        )}
      </div>
    </section>
  );
}

/** O campo do Meu espaço no formato do formulário de resposta das pesquisas. */
function paraResponder(c: Meu.CampoResposta): PerguntaParaResponder {
  return {
    id: c.id,
    pergunta: c.rotulo,
    tipo: c.tipo,
    apoio: c.ajuda,
    obrigatoria: c.obrigatorio,
    opcoes: c.opcoes.length > 0 ? { options: c.opcoes } : null,
  };
}

/** Preencher o formulário de outra pessoa (formulario.php; MS79–MS84). */
export function ResponderFormulario() {
  const { pode } = useMeu();
  const { id } = useParams();
  const valido = /^\d{1,10}$/.test(id ?? '');
  const {
    data: f,
    error,
    isPending,
  } = useQuery({
    queryKey: ['meu', 'responder', id],
    queryFn: () => api.get(`/meu/formularios/${id}/responder`, Meu.FormularioResposta),
    enabled: valido && pode('formularios.view'),
    retry: false,
  });
  useTituloDaTela(f?.titulo ?? 'Formulários');
  if (!pode('formularios.view')) return <SemPermissao />;
  if (!valido) return <PaginaDeErro status={404} mensagem={M.formularioDesativado} />;
  if (isPending) return <Carregando />;
  if (error) {
    // O próprio formulário: o PHP avisa e leva à edição (MS79).
    if (error instanceof ErroDaApi && error.codigo === 'formulario_seu') {
      avisar('aviso', M.formularioEhSeu, '/meu/formularios');
      return <Navigate to={`/meu/formularios?editar=${id}`} replace />;
    }
    return <FalhaAoCarregar erro={error} />;
  }
  return <Preencher f={f} />;
}

function Preencher({ f }: { f: Meu.FormularioResposta }) {
  const navegar = useNavigate();
  const gravar = useGravar();
  const [titulo, setTitulo] = useState(f.titulo);
  const [mensagem, setMensagem] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(respostas: Respostas) {
    if (enviando) return;
    if (titulo.trim() === '') {
      avisar('erro', 'Informe o resumo do pedido.');
      return;
    }
    setEnviando(true);
    const r = await gravar(
      () =>
        api.post(`/meu/formularios/${f.id}/envios`, Meu.GravacaoMeuResposta, {
          titulo,
          mensagem,
          campo: respostas,
        }),
      { rota: '/meu/solicitacoes' },
    );
    setEnviando(false);
    if (r) await navegar(`/meu/solicitacoes?aba=enviadas${r.id ? `&ver=${r.id}` : ''}`);
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0 text-break">
          <i className="bi bi-ui-checks me-2" aria-hidden="true" />
          {f.titulo}
        </h1>
        <Link className="btn btn-outline-secondary btn-sm" to="/meu/formularios">
          <i className="bi bi-arrow-left me-1" aria-hidden="true" />
          Voltar
        </Link>
      </div>
      <p className="text-muted">
        Formulário de <strong>{f.donoNome}</strong>. Ao enviar, vira uma solicitação para essa pessoa.
      </p>
      {f.descricao && (
        <div className="alert alert-light border text-break">
          <ComQuebras texto={f.descricao} />
        </div>
      )}
      <div className="card">
        <div className="card-body">
          <FormularioDeRespostas
            perguntas={f.campos.map(paraResponder)}
            enviando={enviando}
            aoEnviar={(r) => void enviar(r)}
            rotulo={`Preencher ${f.titulo}`}
            textoEnviar={`Enviar para ${f.donoNome}`}
            textoCurtoEmLinha
            caracteresTexto={Meu.LIMITES_MEU.caracteresRespostaTexto}
            antes={
              <div className="mb-3">
                <label className="form-label small fw-semibold" htmlFor="fx_titulo">
                  Resumo do pedido
                </label>
                <input
                  className="form-control"
                  id="fx_titulo"
                  maxLength={200}
                  required
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                />
              </div>
            }
            depois={
              <div className="mb-3">
                <label className="form-label small fw-semibold" htmlFor="fx_msg">
                  Observação (opcional)
                </label>
                <textarea
                  className="form-control form-control-sm"
                  id="fx_msg"
                  rows={2}
                  value={mensagem}
                  onChange={(e) => setMensagem(e.target.value)}
                />
              </div>
            }
          />
        </div>
      </div>
    </>
  );
}
