/**
 * Editor visual de diagramas — pages/diagrams.php:513-662 e
 * assets/planejamento/diagram-editor.js (PL135 a PL141), reescrito em
 * React sobre o JSON v1 e a geometria de @unificar/diagramas (padrão a
 * confirmar pelo dono, D3; a decisão está em docs/porte-planejamento.md §5).
 *
 * O cabeçalho do PHP (voltar, título editável, tipo, "vN", cadeado, Salvar,
 * Versões, SVG/PNG/JSON/Imprimir, Propriedades, Salvar como modelo,
 * Visualizar), a barra de ferramentas, a paleta dos 13 tipos (clique insere,
 * arrastar solta no ponto), a área de desenho (editor/Tela.tsx) e o painel de
 * propriedades (forma, conector, diagrama). Acréscimos de acessibilidade:
 * escolher um elemento e conectar dois nós pelo painel (§5, item 3).
 *
 * Salvar manda `versaoBase` (XPL5); no conflito (outra tela salvou antes),
 * a faixa diz quem salvou e quando e oferece sobrescrever (a versão da outra
 * tela fica no histórico, como no PHP), salvar como novo diagrama e baixar o
 * JSON do desenho da tela (web1-05). "● " no título da aba com alterações;
 * aviso ao sair. Imprimir imprime o desenho atual, salvo ou não, numa camada
 * da própria página (sem script inline, XPL13). Com o servidor lotado (429/503
 * "ocupado", com Retry-After — outro salvamento da mesma pessoa, de outra aba
 * ou de outro diagrama, XPL36), o salvar espera o tempo indicado e tenta de
 * novo uma vez; o desenho e a nota continuam na tela (vc-carga-01).
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { estiloNo, TIPOS_NO, type Aresta, type Diagrama, type No, type TipoNo } from '@unificar/diagramas';
import { Planejamento } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { avisar } from '../../avisos';
import { Carregando } from '../../componentes/Estados';
import { Janela } from '../../componentes/Janela';
import { haAlteracoesNaoSalvas, registrarAlteracoes } from '../../sessao';
import { useTituloDaTela } from '../../titulo';
import {
  AvisoDeCanto,
  dataHoraBr,
  L,
  M,
  mensagemDoErro,
  notificar,
  SemPermissao,
  usePlanejamento,
} from './comum';
import { baixarJson, baixarPng, baixarSvg, DesenhoDoDiagrama } from './desenho';
import {
  alinhar,
  colar,
  copiar,
  corDoCampo,
  crescerTela,
  distribuir,
  excluirSelecao,
  inserirNo,
  linkSeguro,
  novoId,
  ORDEM_DA_PALETA,
  reordenar,
  trocarNos,
  type Area,
  type ModoAlinhar,
} from './editor/operacoes';
import { DesenhoDaPaleta, Tela, type TelaApi, type Vista } from './editor/Tela';
import { RecusaDoDiagrama, useDiagrama } from './VerDiagrama';

const AVISO_SAIDA = 'Há alterações não salvas no diagrama.';
const MAX_DESFAZER = 100;

/**
 * vc-carga-01: a recusa de lotação (429/503 "ocupado", XPL31/XPL36) traz Retry-After — o editor
 * avisa, espera o tempo indicado (de 1 a 30 s) e repete o pedido uma vez; o desenho continua na
 * tela. Outra recusa sai como veio.
 */
async function comUmaNovaTentativa<T>(pedido: () => Promise<T>): Promise<T> {
  try {
    return await pedido();
  } catch (e) {
    if (!(e instanceof ErroDaApi) || e.codigo !== 'ocupado' || (e.status !== 429 && e.status !== 503))
      throw e;
    const segundos = Math.min(Math.max(e.esperarSegundos ?? 5, 1), 30);
    notificar(M.salvarDeNovoEm(segundos), 'warning');
    await new Promise((ok) => setTimeout(ok, segundos * 1000));
    return pedido();
  }
}

export function EditorDiagrama() {
  const { id } = useParams();
  const { pode } = usePlanejamento();
  const consulta = useDiagrama(id, pode('diagrams.view'));
  if (!pode('diagrams.view')) return <SemPermissao />;
  if (consulta.isPending) return <Carregando />;
  if (consulta.isError) return <RecusaDoDiagrama erro={consulta.error} />;
  // Sem diagrams.edit, o PHP leva à visualização (diagrams.php:518).
  if (!consulta.data.pode.editar) return <IrParaVisualizar id={consulta.data.diagrama.id} />;
  // Salvar como novo leva a outro diagrama na mesma rota: o editor recomeça do zero.
  return <Editor key={consulta.data.diagrama.id} detalhe={consulta.data} />;
}

function IrParaVisualizar({ id }: { id: number }) {
  return <LinkAutomatico para={`/planejamento/diagramas/${id}`} />;
}

function LinkAutomatico({ para }: { para: string }) {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => ref.current?.click(), []);
  return (
    <Link ref={ref} to={para} replace>
      Visualizar
    </Link>
  );
}

interface Historico {
  passado: Diagrama[];
  futuro: Diagrama[];
}

function Editor({ detalhe }: { detalhe: Planejamento.DetalheDiagramaResposta }) {
  const d0 = detalhe.diagrama;
  const pd = detalhe.pode;
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const { pode } = usePlanejamento();
  const [doc, setDoc] = useState<Diagrama>(detalhe.dados);
  const [sel, setSel] = useState<string[]>([]);
  const [vista, setVista] = useState<Vista>({ x: 0, y: 0, k: 1 });
  const [grade, setGrade] = useState(true);
  const [encaixe, setEncaixe] = useState(true);
  const [hist, setHist] = useState<Historico>({ passado: [], futuro: [] });
  const [titulo, setTitulo] = useState(d0.titulo);
  const [versao, setVersao] = useState(d0.versao);
  const [nota, setNota] = useState('');
  const [salvo, setSalvo] = useState({ doc: JSON.stringify(detalhe.dados), titulo: d0.titulo });
  const [salvando, setSalvando] = useState(false);
  // web1-05: outra tela salvou antes (409) — quem salvou e quando.
  const [conflito, setConflito] = useState<{ versao: number; autor: string | null; em: string } | null>(null);
  const [foco, setFoco] = useState(false);
  const [paleta, setPaleta] = useState<{ tipo: TipoNo; x: number; y: number; moveu: boolean } | null>(null);
  const [janela, setJanela] = useState<'propriedades' | 'modelo' | null>(null);
  // web1-02: no celular (< 576 px) a paleta e o painel abrem como gaveta pelos botões da barra.
  const [gaveta, setGaveta] = useState<'formas' | 'propriedades' | null>(null);
  const [imprimindo, setImprimindo] = useState(false);
  const tela = useRef<TelaApi>(null);
  const area = useRef<Area | null>(null);
  const colagens = useRef(0);
  const insercoes = useRef(0);
  const antesDoCampo = useRef<Diagrama | null>(null);

  const docJson = useMemo(() => JSON.stringify(doc), [doc]);
  const sujo = docJson !== salvo.doc || titulo !== salvo.titulo;
  const estadoSujo = useRef(sujo);
  estadoSujo.current = sujo;

  // "● " no título da aba com alterações (onDirty do PHP).
  useTituloDaTela(`${sujo ? '● ' : ''}${d0.titulo}`);

  // Aviso ao sair: navegação do app, fechar a aba e o Sair do menu.
  const bloqueio = useBlocker(
    ({ currentLocation, nextLocation }) =>
      haAlteracoesNaoSalvas() && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (bloqueio.state !== 'blocked') return;
    if (window.confirm(AVISO_SAIDA)) bloqueio.proceed();
    else bloqueio.reset();
  }, [bloqueio]);
  useEffect(() => registrarAlteracoes(() => estadoSujo.current), []);
  useEffect(() => {
    const antesDeSair = (e: BeforeUnloadEvent) => {
      if (!estadoSujo.current) return;
      e.preventDefault();
      e.returnValue = AVISO_SAIDA;
    };
    window.addEventListener('beforeunload', antesDeSair);
    return () => window.removeEventListener('beforeunload', antesDeSair);
  }, []);
  // Antes do primeiro "ajustar à janela" da área de desenho (que espera o tamanho final).
  useLayoutEffect(() => {
    document.body.classList.add('plan-tela-cheia');
    return () => document.body.classList.remove('plan-tela-cheia');
  }, []);
  useEffect(() => {
    document.body.classList.toggle('pde-focus', foco);
    return () => document.body.classList.remove('pde-focus');
  }, [foco]);

  // ---- documento e desfazer (até 100 passos, PL139)
  const mudar = useCallback((novo: Diagrama) => setDoc(novo), []);
  const gravar = useCallback((novo: Diagrama, antes: Diagrama) => {
    const crescido = crescerTela(novo);
    setDoc(crescido);
    if (crescido === antes || JSON.stringify(crescido) === JSON.stringify(antes)) return;
    setHist((h) => ({ passado: [...h.passado, antes].slice(-MAX_DESFAZER), futuro: [] }));
  }, []);
  const aplicar = useCallback((novo: Diagrama) => gravar(novo, doc), [gravar, doc]);
  function desfazer() {
    const anterior = hist.passado[hist.passado.length - 1];
    if (!anterior) return;
    setHist({ passado: hist.passado.slice(0, -1), futuro: [...hist.futuro, doc] });
    setDoc(anterior);
    setSel((s) => s.filter((x) => existe(anterior, x)));
  }
  function refazer() {
    const proximo = hist.futuro[hist.futuro.length - 1];
    if (!proximo) return;
    setHist({ passado: [...hist.passado, doc], futuro: hist.futuro.slice(0, -1) });
    setDoc(proximo);
    setSel((s) => s.filter((x) => existe(proximo, x)));
  }

  const encaixar = (v: number) =>
    encaixe && doc.canvas.grid > 0 ? Math.round(v / doc.canvas.grid) * doc.canvas.grid : Math.round(v);

  function inserir(tipo: TipoNo, pos?: [number, number]) {
    const t = TIPOS_NO[tipo];
    let x: number;
    let y: number;
    if (pos) {
      x = encaixar(pos[0]);
      y = encaixar(pos[1]);
    } else {
      const c = tela.current?.centro() ?? [doc.canvas.w / 2, doc.canvas.h / 2];
      insercoes.current += 1;
      x = encaixar(c[0] - t.w / 2 + (insercoes.current % 6) * 20);
      y = encaixar(c[1] - t.h / 2 + (insercoes.current % 6) * 20);
    }
    const r = inserirNo(doc, tipo, x, y);
    aplicar(r.doc);
    setSel([r.id]);
    setGaveta((g) => (g === 'formas' ? null : g));
  }

  function excluir() {
    if (!sel.length) return;
    aplicar(excluirSelecao(doc, sel));
    setSel([]);
  }

  function duplicar() {
    const a = copiar(doc, sel);
    if (!a) return;
    area.current = a;
    colagens.current = 0;
    colarArea();
  }
  function colarArea() {
    if (!area.current) return;
    colagens.current += 1;
    const r = colar(doc, area.current, 20 * colagens.current);
    aplicar(r.doc);
    setSel(r.sel);
  }

  // ---- salvar (PL125, PL140; XPL5)
  async function salvar(base?: number): Promise<boolean> {
    if (salvando) return false;
    const t = titulo.trim();
    if (!t) {
      notificar(M.informeTituloDiagrama, 'error');
      return false;
    }
    setSalvando(true);
    try {
      const r = await comUmaNovaTentativa(() =>
        api.put(`/planejamento/diagramas/${d0.id}/desenho`, Planejamento.DesenhoResposta, {
          titulo: t,
          nota,
          dados: doc,
          versaoBase: base ?? versao,
        }),
      );
      setSalvo({ doc: docJson, titulo });
      setVersao(r.versao);
      setNota('');
      setConflito(null);
      notificar(r.mudou ? M.diagramaSalvo(r.versao) : M.diagramaSemAlteracao);
      void cliente.invalidateQueries({ queryKey: ['planejamento', 'diagramas'] });
      return true;
    } catch (e) {
      if (e instanceof ErroDaApi && e.status === 409 && e.codigo === 'conflito') {
        await mostrarConflito();
        return false;
      }
      const texto = mensagemDoErro(e);
      notificar(
        e instanceof ErroDaApi && e.codigo === 'rede'
          ? `Falha de rede ao salvar: ${texto}`
          : `Não foi possível salvar: ${texto}`,
        'error',
      );
      return false;
    } finally {
      setSalvando(false);
    }
  }

  /** web1-05: a versão gravada pela outra tela, com quem a salvou e quando (do histórico). */
  async function mostrarConflito() {
    try {
      const r = await api.get(`/planejamento/diagramas/${d0.id}/versoes`, Planejamento.ListaVersoesResposta);
      const ultima = r.versoes.find((x) => x.versao === r.versaoAtual) ?? r.versoes[0];
      setConflito({ versao: r.versaoAtual, autor: ultima?.autor ?? null, em: dataHoraBr(ultima?.criadoEm) });
    } catch {
      setConflito({ versao: versao + 1, autor: null, em: '' });
    }
  }

  function sobrescrever() {
    if (!conflito || !window.confirm(M.confirmarSobrescreverDiagrama(conflito.versao))) return;
    void salvar(conflito.versao);
  }

  async function salvarComoNovo() {
    if (salvando) return;
    const t = `${titulo.trim() || d0.titulo}${M.sufixoCopia}`.slice(0, L.tituloDiagrama);
    setSalvando(true);
    try {
      const novo = await api.post('/planejamento/diagramas', Planejamento.CriadoResposta, {
        titulo: t,
        tipo: d0.tipo,
        descricao: d0.descricao ?? '',
        planoId: d0.planoId,
        publico: d0.publico,
      });
      await comUmaNovaTentativa(() =>
        api.put(`/planejamento/diagramas/${novo.id}/desenho`, Planejamento.DesenhoResposta, {
          titulo: t,
          nota,
          dados: doc,
          versaoBase: 1,
        }),
      );
      // O desenho foi gravado no novo diagrama: sair daqui não perde nada.
      estadoSujo.current = false;
      setSalvo({ doc: docJson, titulo });
      setConflito(null);
      avisar('sucesso', M.diagramaSalvoComoNovo);
      void cliente.invalidateQueries({ queryKey: ['planejamento', 'diagramas'] });
      void navegar(`/planejamento/diagramas/${novo.id}/editar`);
    } catch (e) {
      notificar(`Não foi possível salvar: ${mensagemDoErro(e)}`, 'error');
    } finally {
      setSalvando(false);
    }
  }

  async function salvarSeSujo(): Promise<boolean> {
    return sujo ? salvar() : true;
  }

  // ---- imprimir o desenho atual (camada de impressão, sem script inline)
  useEffect(() => {
    if (!imprimindo) return;
    document.body.classList.add('pdg-imprimindo');
    const fim = () => setImprimindo(false);
    window.addEventListener('afterprint', fim);
    const t = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', fim);
      document.body.classList.remove('pdg-imprimindo');
    };
  }, [imprimindo]);

  async function exportarPng() {
    if (!(await baixarPng(doc, titulo))) notificar(M.pngFalhou, 'error');
  }

  // ---- atalhos (PL138)
  function teclar(e: KeyboardEvent<HTMLDivElement>) {
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    let tratado = true;
    if (ctrl && (k === 'z' || k === 'Z') && e.shiftKey) refazer();
    else if (ctrl && (k === 'z' || k === 'Z')) desfazer();
    else if (ctrl && (k === 'y' || k === 'Y')) refazer();
    else if (ctrl && (k === 'c' || k === 'C')) {
      const a = copiar(doc, sel);
      if (a) {
        area.current = a;
        colagens.current = 0;
      }
    } else if (ctrl && (k === 'v' || k === 'V')) colarArea();
    else if (ctrl && (k === 'd' || k === 'D')) duplicar();
    else if (ctrl && (k === 'a' || k === 'A'))
      setSel([...doc.nodes.map((n) => n.id), ...doc.edges.map((x) => x.id)]);
    else if (ctrl && (k === 's' || k === 'S')) void salvar();
    else if (ctrl && e.shiftKey && (k === ']' || k === '}')) aplicar(reordenar(doc, sel, true));
    else if (ctrl && e.shiftKey && (k === '[' || k === '{')) aplicar(reordenar(doc, sel, false));
    else if (k === 'Delete' || k === 'Backspace') excluir();
    else if (k === 'Escape') setSel([]);
    else if (k === '+' || k === '=') tela.current?.zoomPor(1.2);
    else if (k === '-' || k === '_') tela.current?.zoomPor(1 / 1.2);
    else if (k === '0') tela.current?.zoom(1);
    else if (k === 'f' || k === 'F') tela.current?.ajustar();
    else if (k === 'F2' || k === 'Enter') {
      if (sel.length === 1) tela.current?.editarTexto(sel[0]!);
      else tratado = false;
    } else if (k.startsWith('Arrow')) {
      const passo = e.shiftKey ? 10 : 1;
      const dx = k === 'ArrowLeft' ? -passo : k === 'ArrowRight' ? passo : 0;
      const dy = k === 'ArrowUp' ? -passo : k === 'ArrowDown' ? passo : 0;
      const ids = new Set(sel);
      const mud = new Map<string, No>();
      for (const n of doc.nodes) if (ids.has(n.id)) mud.set(n.id, { ...n, x: n.x + dx, y: n.y + dy });
      if (mud.size) aplicar(trocarNos(doc, mud));
      else tela.current?.rolar(dx, dy);
    } else tratado = false;
    if (tratado) e.preventDefault();
  }

  // ---- arrastar da paleta
  useEffect(() => {
    if (!paleta) return;
    const mover = (ev: PointerEvent) =>
      setPaleta((p) =>
        p
          ? {
              ...p,
              x: ev.clientX,
              y: ev.clientY,
              moveu: p.moveu || Math.hypot(ev.clientX - p.x, ev.clientY - p.y) >= 4,
            }
          : p,
      );
    const soltar = (ev: PointerEvent) => {
      setPaleta((p) => {
        if (!p) return null;
        const svg = document.querySelector<SVGSVGElement>('.pde-svg');
        const r = svg?.getBoundingClientRect();
        if (!p.moveu) {
          queueMicrotask(() => inserir(p.tipo));
        } else if (
          r &&
          ev.clientX >= r.left &&
          ev.clientX <= r.right &&
          ev.clientY >= r.top &&
          ev.clientY <= r.bottom
        ) {
          const t = TIPOS_NO[p.tipo];
          const wx = (ev.clientX - r.left - vista.x) / vista.k;
          const wy = (ev.clientY - r.top - vista.y) / vista.k;
          queueMicrotask(() => inserir(p.tipo, [wx - t.w / 2, wy - t.h / 2]));
        }
        return null;
      });
    };
    // web2-02: se o navegador assume o gesto (rolar a gaveta "Formas" no celular), vem
    // pointercancel: o arrasto acaba sem inserir nada (o PHP trata o cancel como o up que zera)
    const cancelar = () => setPaleta(null);
    document.addEventListener('pointermove', mover);
    document.addEventListener('pointerup', soltar);
    document.addEventListener('pointercancel', cancelar);
    return () => {
      document.removeEventListener('pointermove', mover);
      document.removeEventListener('pointerup', soltar);
      document.removeEventListener('pointercancel', cancelar);
    };
    // O arrasto atual (tipo e início) basta; inserir lê o documento da hora.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paleta?.tipo]);

  const selNos = doc.nodes.filter((n) => sel.includes(n.id));
  const selArestas = doc.edges.filter((x) => sel.includes(x.id));
  const exportar = `${PREFIXO_API}/planejamento/diagramas/${d0.id}/exportar`;

  const botao = (
    acao: string,
    icone: string,
    rotulo: string,
    onClick: () => void,
    extra: { classe?: string; desabilitado?: boolean; ativo?: boolean; children?: ReactNode } = {},
  ) => (
    <button
      type="button"
      className={`pde-btn ${extra.classe ?? ''}${extra.ativo ? ' active' : ''}`}
      data-act={acao}
      title={rotulo}
      aria-label={rotulo}
      aria-pressed={extra.ativo === undefined ? undefined : extra.ativo}
      disabled={extra.desabilitado}
      onClick={onClick}
    >
      <i className={`bi bi-${icone}`} aria-hidden="true" />
      {extra.children}
    </button>
  );
  const sep = (k: string) => <span className="pde-sep" key={k} aria-hidden="true" />;

  return (
    <div className="pdg-edit">
      <div className="pdg-head">
        <Link
          className="btn btn-sm btn-outline-secondary"
          to="/planejamento/diagramas"
          title="Voltar à lista"
        >
          <i className="bi bi-arrow-left" aria-hidden="true" />
          <span className="d-none d-xl-inline ms-1">Voltar</span>
          <span className="visually-hidden d-xl-none">Voltar à lista</span>
        </Link>
        <h1 className="visually-hidden">Editar diagrama: {d0.titulo}</h1>
        <input
          className="form-control form-control-sm pdg-title"
          id="pdgTitle"
          value={titulo}
          maxLength={L.tituloDiagrama}
          placeholder="Título do diagrama"
          aria-label="Título do diagrama"
          onChange={(e) => setTitulo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
        <span className="badge text-bg-light border pdg-kind">
          {Planejamento.ROTULOS_TIPO_DIAGRAMA[d0.tipo]}
        </span>
        <span className="badge text-bg-secondary" id="pdgVersion" title="Versão atual">
          v{versao}
        </span>
        {!d0.publico && (
          <span className="badge text-bg-warning" title="Privado">
            <i className="bi bi-lock" aria-label="Privado" />
          </span>
        )}
        <span className="flex-grow-1" />
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={salvando}
          onClick={() => void salvar()}
        >
          <i className="bi bi-save me-1" aria-hidden="true" />
          Salvar
        </button>
        <Link className="btn btn-sm btn-outline-secondary" to={`/planejamento/diagramas/${d0.id}/versoes`}>
          <i className="bi bi-clock-history me-1" aria-hidden="true" />
          Versões
        </Link>
        {pd.exportar && (
          <div className="btn-group btn-group-sm" role="group" aria-label="Exportar">
            <button
              type="button"
              className="btn btn-outline-secondary"
              title="Exportar SVG"
              onClick={() => baixarSvg(doc, titulo)}
            >
              <i className="bi bi-filetype-svg me-1" aria-hidden="true" />
              SVG
            </button>
            <button
              type="button"
              className="btn btn-outline-secondary"
              title="Exportar PNG"
              onClick={() => void exportarPng()}
            >
              <i className="bi bi-filetype-png me-1" aria-hidden="true" />
              PNG
            </button>
            <a
              className="btn btn-outline-secondary"
              href={`${exportar}?formato=json`}
              title="Baixar JSON (versão salva)"
              aria-label="Baixar JSON (versão salva)"
              download
            >
              <i className="bi bi-filetype-json" aria-hidden="true" />
            </a>
            <button
              type="button"
              className="btn btn-outline-secondary"
              title="Imprimir"
              onClick={() => setImprimindo(true)}
            >
              <i className="bi bi-printer me-1" aria-hidden="true" />
              Imprimir
            </button>
          </div>
        )}
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          title="Propriedades do diagrama"
          aria-label="Propriedades do diagrama"
          onClick={() => setJanela('propriedades')}
        >
          <i className="bi bi-sliders" aria-hidden="true" />
        </button>
        {pd.criarModelo && (
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            title="Salvar como modelo"
            aria-label="Salvar como modelo"
            onClick={() => setJanela('modelo')}
          >
            <i className="bi bi-bookmark-plus" aria-hidden="true" />
          </button>
        )}
        <Link
          className="btn btn-sm btn-outline-secondary"
          to={`/planejamento/diagramas/${d0.id}`}
          title="Visualizar (somente leitura)"
          aria-label="Visualizar (somente leitura)"
        >
          <i className="bi bi-eye" aria-hidden="true" />
        </Link>
      </div>

      {conflito && (
        <div
          className="alert alert-warning d-flex flex-wrap align-items-center gap-2 m-2 mb-0 py-2"
          role="alert"
          data-teste="conflito-diagrama"
        >
          <span className="me-auto">{M.conflitoDiagrama(conflito.versao, conflito.autor, conflito.em)}</span>
          <button type="button" className="btn btn-sm btn-warning" disabled={salvando} onClick={sobrescrever}>
            Sobrescrever
          </button>
          {pode('diagrams.create') && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              disabled={salvando}
              onClick={() => void salvarComoNovo()}
            >
              Salvar como novo diagrama
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => baixarJson(doc, titulo)}
          >
            Baixar meu desenho (JSON)
          </button>
        </div>
      )}
      <div className="pde">
        <div className="pde-toolbar" role="toolbar" aria-label="Ferramentas do diagrama">
          {botao('save', 'save', 'Salvar (Ctrl+S)', () => void salvar(), {
            classe: `pde-btn-primary${sujo ? ' pde-dirty' : ''}`,
            desabilitado: salvando,
            children: <span className="pde-btn-label">Salvar</span>,
          })}
          {botao(
            'formas',
            'plus-square',
            'Formas',
            () => setGaveta((g) => (g === 'formas' ? null : 'formas')),
            {
              classe: 'pde-so-celular',
              ativo: gaveta === 'formas',
              children: <span className="pde-btn-label">Formas</span>,
            },
          )}
          {botao(
            'propriedades',
            'sliders2',
            'Propriedades',
            () => setGaveta((g) => (g === 'propriedades' ? null : 'propriedades')),
            {
              classe: 'pde-so-celular',
              ativo: gaveta === 'propriedades',
              children: <span className="pde-btn-label">Propriedades</span>,
            },
          )}
          {sep('s1')}
          {botao('undo', 'arrow-counterclockwise', 'Desfazer (Ctrl+Z)', desfazer, {
            desabilitado: !hist.passado.length,
          })}
          {botao('redo', 'arrow-clockwise', 'Refazer (Ctrl+Y)', refazer, {
            desabilitado: !hist.futuro.length,
          })}
          {sep('s2')}
          {botao('zoomOut', 'zoom-out', 'Reduzir (−)', () => tela.current?.zoomPor(1 / 1.2))}
          <button
            type="button"
            className="pde-btn pde-zoom"
            data-act="zoom100"
            title="Zoom 100% (0)"
            onClick={() => tela.current?.zoom(1)}
          >
            {Math.round(vista.k * 100)}%
          </button>
          {botao('zoomIn', 'zoom-in', 'Ampliar (+)', () => tela.current?.zoomPor(1.2))}
          {botao('fit', 'arrows-fullscreen', 'Ajustar à janela (F)', () => tela.current?.ajustar())}
          {sep('s3')}
          {botao('grid', 'grid-3x3', 'Mostrar/ocultar grade', () => setGrade((g) => !g), { ativo: grade })}
          {botao('snap', 'magnet', 'Alinhar à grade (snap)', () => setEncaixe((s) => !s), { ativo: encaixe })}
          {sep('s4')}
          {(
            [
              ['alignLeft', 'align-start', 'Alinhar à esquerda', 'left'],
              ['alignCenter', 'align-center', 'Centralizar horizontalmente', 'center'],
              ['alignRight', 'align-end', 'Alinhar à direita', 'right'],
              ['alignTop', 'align-top', 'Alinhar ao topo', 'top'],
              ['alignMiddle', 'align-middle', 'Centralizar verticalmente', 'middle'],
              ['alignBottom', 'align-bottom', 'Alinhar à base', 'bottom'],
            ] as [string, string, string, ModoAlinhar][]
          ).map(([acao, icone, rotulo, modo]) => (
            <span key={acao}>{botao(acao, icone, rotulo, () => aplicar(alinhar(doc, sel, modo)))}</span>
          ))}
          {botao('distH', 'distribute-horizontal', 'Distribuir horizontalmente', () =>
            aplicar(distribuir(doc, sel, true)),
          )}
          {botao('distV', 'distribute-vertical', 'Distribuir verticalmente', () =>
            aplicar(distribuir(doc, sel, false)),
          )}
          {sep('s5')}
          {botao('front', 'front', 'Trazer para frente (Ctrl+Shift+])', () =>
            aplicar(reordenar(doc, sel, true)),
          )}
          {botao('back', 'back', 'Enviar para trás (Ctrl+Shift+[)', () =>
            aplicar(reordenar(doc, sel, false)),
          )}
          {botao('duplicate', 'files', 'Duplicar (Ctrl+D)', duplicar)}
          {botao('delete', 'trash', 'Excluir (Delete)', excluir)}
          {sep('s6')}
          {pd.exportar && (
            <>
              {botao('exportSvg', 'filetype-svg', 'Exportar SVG', () => baixarSvg(doc, titulo))}
              {botao('exportPng', 'filetype-png', 'Exportar PNG', () => void exportarPng())}
              {botao('print', 'printer', 'Imprimir', () => setImprimindo(true))}
            </>
          )}
          <span className="pde-spacer" />
          <span
            className={`pde-status ${salvando ? 'is-saving' : sujo ? 'is-dirty' : 'is-saved'}`}
            role="status"
            data-teste="estado-do-editor"
          >
            {salvando ? 'Salvando…' : sujo ? 'Alterações não salvas' : `Salvo (v${versao})`}
          </span>
          {botao('fullscreen', 'arrows-angle-expand', 'Modo foco (ocultar menus)', () => setFoco((v) => !v), {
            ativo: foco,
          })}
        </div>
        <div className="pde-body">
          <div
            className={`pde-palette${gaveta === 'formas' ? ' pde-gaveta-aberta' : ''}`}
            role="group"
            aria-label="Formas"
          >
            <div className="pde-pal-title">Formas</div>
            {ORDEM_DA_PALETA.map((tipo) => (
              <button
                type="button"
                key={tipo}
                className="pde-pal-item w-100"
                data-type={tipo}
                title={`${TIPOS_NO[tipo].label} — clique para inserir ou arraste`}
                aria-label={`Inserir ${TIPOS_NO[tipo].label}`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  setPaleta({ tipo, x: e.clientX, y: e.clientY, moveu: false });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    inserir(tipo);
                  }
                }}
              >
                <DesenhoDaPaleta tipo={tipo} />
                <div className="pde-pal-label">{TIPOS_NO[tipo].label}</div>
              </button>
            ))}
            <div className="pde-pal-hint">
              Dica: passe o mouse sobre uma forma e arraste a partir dos pontos azuis para conectar.
            </div>
          </div>
          <Tela
            ref={tela}
            doc={doc}
            sel={sel}
            vista={vista}
            grade={grade}
            encaixe={encaixe}
            mudar={mudar}
            gravar={gravar}
            selecionar={setSel}
            setVista={setVista}
            aoTeclar={teclar}
            paletaArrastando={paleta?.moveu ? paleta.tipo : null}
          />
          <Painel
            doc={doc}
            selNos={selNos}
            selArestas={selArestas}
            nota={nota}
            setNota={setNota}
            aplicar={aplicar}
            mudar={mudar}
            gravar={gravar}
            antes={antesDoCampo}
            selecionar={setSel}
            gavetaAberta={gaveta === 'propriedades'}
          />
        </div>
        {paleta?.moveu && (
          <div
            className="pde-ghost position-fixed"
            style={{ left: `${paleta.x + 8}px`, top: `${paleta.y + 8}px` }}
          >
            {TIPOS_NO[paleta.tipo].label}
          </div>
        )}
      </div>
      <p className="visually-hidden" id="pdeAjudaDaTela">
        Atalhos: Delete exclui, Ctrl+Z desfaz, Ctrl+Y refaz, Ctrl+C, Ctrl+V e Ctrl+D copiam, colam e duplicam,
        Ctrl+A seleciona tudo, setas movem o que está selecionado (Shift move 10), F2 edita o texto, + e −
        mudam o zoom. Para escolher e conectar elementos sem o mouse, use o painel ao lado.
      </p>

      <JanelaPropriedades
        aberta={janela === 'propriedades'}
        fechar={() => setJanela(null)}
        detalhe={detalhe}
        titulo={titulo}
        antes={salvarSeSujo}
        pronto={(r) => {
          setJanela(null);
          avisar(r.tipo, r.mensagem);
          void cliente.invalidateQueries({ queryKey: ['planejamento'] });
        }}
      />
      {pd.criarModelo && (
        <JanelaModelo
          aberta={janela === 'modelo'}
          fechar={() => setJanela(null)}
          detalhe={detalhe}
          titulo={titulo}
          doc={doc}
          pronto={(r) => {
            setJanela(null);
            avisar(r.tipo, r.mensagem);
            void cliente.invalidateQueries({ queryKey: ['planejamento'] });
          }}
        />
      )}
      {imprimindo &&
        createPortal(
          <div className="pdg-camada-impressao">
            <main className="pdg-print-pg pdg-a4">
              <h1>{titulo}</h1>
              <div className="meta">
                {Planejamento.ROTULOS_TIPO_DIAGRAMA[d0.tipo]} · {d0.autor ?? ''} · A4 paisagem
              </div>
              <div className="fig">
                <DesenhoDoDiagrama
                  dados={doc}
                  opcoes={{ fit: true, width: '100%', height: '100%', links: false, id: 'pdp' }}
                  rotulo={`Diagrama: ${titulo}`}
                />
              </div>
            </main>
          </div>,
          document.body,
        )}
      <AvisoDeCanto />
    </div>
  );
}

function existe(d: Diagrama, id: string): boolean {
  return d.nodes.some((n) => n.id === id) || d.edges.some((e) => e.id === id);
}

// ---------------------------------------------------------------- painel de propriedades

function Painel({
  doc,
  selNos,
  selArestas,
  nota,
  setNota,
  aplicar,
  mudar,
  gravar,
  antes,
  selecionar,
  gavetaAberta,
}: {
  doc: Diagrama;
  selNos: No[];
  selArestas: Aresta[];
  nota: string;
  setNota: (v: string) => void;
  aplicar: (d: Diagrama) => void;
  mudar: (d: Diagrama) => void;
  gravar: (d: Diagrama, antes: Diagrama) => void;
  antes: RefObject<Diagrama | null>;
  selecionar: (ids: string[]) => void;
  /** web1-02: no celular, o painel aberto como gaveta pelo botão "Propriedades". */
  gavetaAberta: boolean;
}) {
  const mostrarNo = selNos.length > 0;
  const mostrarAresta = selArestas.length > 0 && !mostrarNo;
  const n = selNos[0];
  const um = selNos.length === 1;
  const e = selArestas[0];
  const total = selNos.length + selArestas.length;
  const [conDe, setConDe] = useState('');
  const [conPara, setConPara] = useState('');

  // Os campos de texto mudam o desenho ao vivo e entram no desfazer ao sair do campo.
  const vivo = {
    onFocus: () => {
      antes.current = doc;
    },
    onBlur: () => {
      if (antes.current && antes.current !== doc) gravar(doc, antes.current);
      antes.current = null;
    },
  };
  function nosMudam(f: (n: No) => No, aoVivo: boolean) {
    const mud = new Map<string, No>();
    for (const x of selNos) mud.set(x.id, f(x));
    const novo = trocarNos(doc, mud);
    if (aoVivo) mudar(novo);
    else aplicar(novo);
  }
  function arestasMudam(f: (e: Aresta) => Aresta, aoVivo: boolean) {
    const ids = new Set(selArestas.map((x) => x.id));
    const novo = { ...doc, edges: doc.edges.map((x) => (ids.has(x.id) ? f(x) : x)) };
    if (aoVivo) mudar(novo);
    else aplicar(novo);
  }
  const num = (v: string, d: number) => {
    const x = parseFloat(v);
    return Number.isFinite(x) ? x : d;
  };
  const sem = <T extends object, K extends keyof T>(o: T, k: K): Omit<T, K> => {
    const { [k]: _fora, ...resto } = o;
    return resto;
  };

  function conectarPeloPainel() {
    if (!conDe || !conPara || conDe === conPara) return;
    const nova: Aresta = { id: novoId(doc, 'e'), from: conDe, to: conPara };
    aplicar({ ...doc, edges: [...doc.edges, nova] });
    selecionar([nova.id]);
  }

  const rotuloDoNo = (x: No) => `${TIPOS_NO[x.type].label}: ${x.text.split('\n')[0]?.slice(0, 40) || x.id}`;
  const st = n ? estiloNo(n) : null;

  return (
    <div
      className={`pde-props${gavetaAberta ? ' pde-gaveta-aberta' : ''}`}
      role="region"
      aria-label="Propriedades"
    >
      {total > 1 && (
        <div className="pde-section pde-multi-info">
          {total} itens selecionados — as alterações valem para todos.
        </div>
      )}
      {mostrarNo && n && st && (
        <div className="pde-section">
          <div className="pde-sec-title">Forma</div>
          <label className="pde-field">
            <span>Texto</span>
            <textarea
              rows={3}
              disabled={!um}
              value={um ? n.text : ''}
              {...vivo}
              onChange={(ev) => nosMudam((x) => ({ ...x, text: ev.target.value.slice(0, 2000) }), true)}
            />
          </label>
          <label className="pde-field">
            <span>Tipo</span>
            <select
              value={n.type}
              onChange={(ev) => nosMudam((x) => ({ ...x, type: ev.target.value as TipoNo }), false)}
            >
              {ORDEM_DA_PALETA.map((t) => (
                <option key={t} value={t}>
                  {TIPOS_NO[t].label}
                </option>
              ))}
            </select>
          </label>
          <div className="pde-row3">
            <label className="pde-field">
              <span>Fundo</span>
              <input
                type="color"
                value={corDoCampo(st.fill)}
                {...vivo}
                onChange={(ev) => nosMudam((x) => ({ ...x, fill: ev.target.value }), true)}
              />
            </label>
            <label className="pde-field">
              <span>Borda</span>
              <input
                type="color"
                value={corDoCampo(st.stroke)}
                {...vivo}
                onChange={(ev) => nosMudam((x) => ({ ...x, stroke: ev.target.value }), true)}
              />
            </label>
            <label className="pde-field">
              <span>Texto</span>
              <input
                type="color"
                value={corDoCampo(st.color, '#212529')}
                {...vivo}
                onChange={(ev) => nosMudam((x) => ({ ...x, color: ev.target.value }), true)}
              />
            </label>
          </div>
          <div className="pde-row3">
            <label className="pde-field">
              <span>Fonte</span>
              <input
                type="number"
                min={6}
                max={120}
                step={1}
                value={st.fontSize}
                {...vivo}
                onChange={(ev) =>
                  nosMudam(
                    (x) => ({
                      ...x,
                      fontSize: Math.round(Math.min(120, Math.max(6, num(ev.target.value, 14)))),
                    }),
                    true,
                  )
                }
              />
            </label>
            <label className="pde-field">
              <span>Alinh.</span>
              <select
                value={st.align}
                onChange={(ev) => nosMudam((x) => ({ ...x, align: ev.target.value as No['align'] }), false)}
              >
                <option value="center">Centro</option>
                <option value="left">Esq.</option>
                <option value="right">Dir.</option>
              </select>
            </label>
            <label className="pde-field">
              <span>Espess.</span>
              <input
                type="number"
                min={0}
                max={20}
                step={0.5}
                value={st.strokeWidth}
                {...vivo}
                onChange={(ev) =>
                  nosMudam(
                    (x) => ({ ...x, strokeWidth: Math.min(20, Math.max(0, num(ev.target.value, 2))) }),
                    true,
                  )
                }
              />
            </label>
          </div>
          <label className="pde-field pde-field-check">
            <span>Negrito</span>
            <input
              type="checkbox"
              checked={!!n.bold}
              onChange={(ev) =>
                nosMudam((x) => (ev.target.checked ? { ...x, bold: true } : sem(x, 'bold')), false)
              }
            />
          </label>
          <label className="pde-field pde-field-check">
            <span>Sem preenchimento</span>
            <input
              type="checkbox"
              checked={st.fill === 'none'}
              onChange={(ev) =>
                nosMudam((x) => (ev.target.checked ? { ...x, fill: 'none' } : sem(x, 'fill')), false)
              }
            />
          </label>
          <div className="pde-row4">
            {(['x', 'y', 'w', 'h'] as const).map((k) => (
              <label className="pde-field" key={k}>
                <span>{k === 'x' ? 'X' : k === 'y' ? 'Y' : k === 'w' ? 'Largura' : 'Altura'}</span>
                <input
                  type="number"
                  step={1}
                  min={k === 'w' || k === 'h' ? 10 : undefined}
                  disabled={(k === 'x' || k === 'y') && !um}
                  value={Math.round(n[k])}
                  {...vivo}
                  onChange={(ev) =>
                    nosMudam(
                      (x) => ({
                        ...x,
                        [k]:
                          k === 'w' || k === 'h'
                            ? Math.max(10, num(ev.target.value, x[k]))
                            : num(ev.target.value, x[k]),
                      }),
                      true,
                    )
                  }
                />
              </label>
            ))}
          </div>
          <label className="pde-field">
            <span>Link (URL)</span>
            <input
              type="url"
              placeholder="https://…"
              disabled={!um}
              defaultValue={um ? (n.link ?? '') : ''}
              key={`${n.id}-link`}
              onBlur={(ev) => {
                const l = linkSeguro(ev.target.value);
                if ((l ?? undefined) !== n.link)
                  nosMudam((x) => (l ? { ...x, link: l } : sem(x, 'link')), false);
              }}
            />
          </label>
        </div>
      )}
      {mostrarAresta && e && (
        <div className="pde-section">
          <div className="pde-sec-title">Conector</div>
          <label className="pde-field">
            <span>Rótulo</span>
            <input
              type="text"
              disabled={selArestas.length !== 1}
              value={selArestas.length === 1 ? (e.label ?? '') : ''}
              {...vivo}
              onChange={(ev) =>
                arestasMudam(
                  (x) =>
                    ev.target.value.trim() ? { ...x, label: ev.target.value.slice(0, 200) } : sem(x, 'label'),
                  true,
                )
              }
            />
          </label>
          <div className="pde-row2">
            <label className="pde-field">
              <span>Linha</span>
              <select
                value={e.style ?? 'solid'}
                onChange={(ev) =>
                  arestasMudam(
                    (x) => (ev.target.value === 'dashed' ? { ...x, style: 'dashed' } : sem(x, 'style')),
                    false,
                  )
                }
              >
                <option value="solid">Sólida</option>
                <option value="dashed">Tracejada</option>
              </select>
            </label>
            <label className="pde-field">
              <span>Setas</span>
              <select
                value={e.arrow ?? 'end'}
                onChange={(ev) =>
                  arestasMudam(
                    (x) =>
                      ev.target.value === 'end'
                        ? sem(x, 'arrow')
                        : { ...x, arrow: ev.target.value as Aresta['arrow'] },
                    false,
                  )
                }
              >
                <option value="end">No fim</option>
                <option value="both">Ambas</option>
                <option value="none">Nenhuma</option>
              </select>
            </label>
          </div>
          <div className="pde-row2">
            <label className="pde-field">
              <span>Traçado</span>
              <select
                value={e.route ?? 'ortho'}
                onChange={(ev) =>
                  arestasMudam(
                    (x) => (ev.target.value === 'straight' ? { ...x, route: 'straight' } : sem(x, 'route')),
                    false,
                  )
                }
              >
                <option value="ortho">Ortogonal</option>
                <option value="straight">Reta</option>
              </select>
            </label>
            <label className="pde-field">
              <span>Espessura</span>
              <input
                type="number"
                min={0.5}
                max={12}
                step={0.5}
                value={e.width ?? 2}
                {...vivo}
                onChange={(ev) =>
                  arestasMudam(
                    (x) => ({ ...x, width: Math.min(12, Math.max(0.5, num(ev.target.value, 2))) }),
                    true,
                  )
                }
              />
            </label>
          </div>
          <div className="pde-row3">
            <label className="pde-field">
              <span>Cor</span>
              <input
                type="color"
                value={corDoCampo(e.color ?? '#495057')}
                {...vivo}
                onChange={(ev) => arestasMudam((x) => ({ ...x, color: ev.target.value }), true)}
              />
            </label>
            {(['fromSide', 'toSide'] as const).map((k) => (
              <label className="pde-field" key={k}>
                <span>{k === 'fromSide' ? 'Saída' : 'Chegada'}</span>
                <select
                  value={e[k] ?? ''}
                  onChange={(ev) =>
                    arestasMudam((x) => (ev.target.value ? { ...x, [k]: ev.target.value } : sem(x, k)), false)
                  }
                >
                  <option value="">Auto</option>
                  <option value="top">Topo</option>
                  <option value="right">Direita</option>
                  <option value="bottom">Base</option>
                  <option value="left">Esquerda</option>
                </select>
              </label>
            ))}
          </div>
        </div>
      )}
      {!mostrarNo && !mostrarAresta && (
        <div className="pde-section">
          <div className="pde-sec-title">Diagrama</div>
          <div className="pde-row3">
            {(
              [
                ['w', 'Largura', 200, 20000, 10],
                ['h', 'Altura', 200, 20000, 10],
                ['grid', 'Grade', 0, 200, 5],
              ] as const
            ).map(([k, rotulo, min, max, passo]) => (
              <label className="pde-field" key={k}>
                <span>{rotulo}</span>
                <input
                  type="number"
                  min={min}
                  max={max}
                  step={passo}
                  value={doc.canvas[k]}
                  {...vivo}
                  onChange={(ev) =>
                    mudar({
                      ...doc,
                      canvas: {
                        ...doc.canvas,
                        [k]: Math.round(Math.min(max, Math.max(min, num(ev.target.value, doc.canvas[k])))),
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
          <label className="pde-field">
            <span>Cor de fundo</span>
            <input
              type="color"
              value={corDoCampo(doc.canvas.bg)}
              {...vivo}
              onChange={(ev) => mudar({ ...doc, canvas: { ...doc.canvas, bg: ev.target.value } })}
            />
          </label>
          <label className="pde-field">
            <span>Nota da próxima versão</span>
            <input
              type="text"
              placeholder="opcional"
              maxLength={L.notaVersao}
              value={nota}
              onChange={(ev) => setNota(ev.target.value)}
            />
          </label>
          <div className="pde-help">
            <b>Atalhos:</b> duplo clique = editar texto · Delete = excluir · Ctrl+Z/Y = desfazer/refazer ·
            Ctrl+C/V/D = copiar/colar/duplicar · Ctrl+A = selecionar tudo · Shift+clique = seleção múltipla ·
            arraste o fundo = selecionar área · Espaço+arraste ou botão do meio = mover a tela · roda = zoom ·
            setas = mover 1px (Shift = 10px).
          </div>
        </div>
      )}
      <div className="pde-section">
        <div className="pde-sec-title">Sem o mouse</div>
        <label className="pde-field">
          <span>Selecionar elemento</span>
          <select
            aria-label="Selecionar elemento"
            value={selNos.length + selArestas.length === 1 ? (n?.id ?? e?.id ?? '') : ''}
            onChange={(ev) => selecionar(ev.target.value ? [ev.target.value] : [])}
          >
            <option value="">—</option>
            {doc.nodes.map((x) => (
              <option key={x.id} value={x.id}>
                {rotuloDoNo(x)}
              </option>
            ))}
            {doc.edges.map((x) => (
              <option key={x.id} value={x.id}>
                Conector: {x.label || x.id}
              </option>
            ))}
          </select>
        </label>
        <div className="pde-row2">
          <label className="pde-field">
            <span>Conectar de</span>
            <select aria-label="Conectar de" value={conDe} onChange={(ev) => setConDe(ev.target.value)}>
              <option value="">—</option>
              {doc.nodes
                .filter((x) => x.type !== 'lane')
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {rotuloDoNo(x)}
                  </option>
                ))}
            </select>
          </label>
          <label className="pde-field">
            <span>para</span>
            <select aria-label="Conectar para" value={conPara} onChange={(ev) => setConPara(ev.target.value)}>
              <option value="">—</option>
              {doc.nodes
                .filter((x) => x.type !== 'lane')
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {rotuloDoNo(x)}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <button
          type="button"
          className="pde-btn w-100 border"
          disabled={!conDe || !conPara || conDe === conPara}
          onClick={conectarPeloPainel}
        >
          Conectar
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- janelas

function JanelaPropriedades({
  aberta,
  fechar,
  detalhe,
  titulo,
  antes,
  pronto,
}: {
  aberta: boolean;
  fechar: () => void;
  detalhe: Planejamento.DetalheDiagramaResposta;
  titulo: string;
  antes: () => Promise<boolean>;
  pronto: (r: Planejamento.AvisoResposta) => void;
}) {
  const d = detalhe.diagrama;
  const [tipo, setTipo] = useState<string>(d.tipo);
  const [descricao, setDescricao] = useState(d.descricao ?? '');
  const [plano, setPlano] = useState(d.planoId ? String(d.planoId) : '');
  const [publico, setPublico] = useState(d.publico);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!aberta) return;
    setTipo(d.tipo);
    setDescricao(d.descricao ?? '');
    setPlano(d.planoId ? String(d.planoId) : '');
    setPublico(d.publico);
    setErro(null);
  }, [aberta, d]);
  const fora = d.planoId && !detalhe.planos.some((p) => p.id === d.planoId);

  async function gravar() {
    setOcupado(true);
    setErro(null);
    try {
      // Grava o desenho antes, se houver alterações (o PHP recarrega a página depois).
      // web2-03: se o desenho não foi salvo (conflito de versão, falha), diz aqui por quê —
      // a faixa com as saídas fica atrás da janela
      if (!(await antes())) {
        setErro(Planejamento.MENSAGENS_PLANEJAMENTO.propriedadesDesenhoNaoSalvo);
        return;
      }
      const r = await api.put(`/planejamento/diagramas/${d.id}/propriedades`, Planejamento.AvisoResposta, {
        titulo,
        tipo,
        descricao,
        planoId: plano ? Number(plano) : null,
        publico,
      });
      pronto(r);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Janela titulo="Propriedades do diagrama" aberta={aberta} fechar={fechar}>
      {() => (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void gravar();
          }}
        >
          <div className="modal-body">
            {erro && (
              <div className="alert alert-danger py-2" role="alert">
                {erro}
              </div>
            )}
            <div className="mb-2">
              <label className="form-label small mb-1" htmlFor="pdgMetaKind">
                Tipo
              </label>
              <select
                id="pdgMetaKind"
                className="form-select form-select-sm"
                value={tipo}
                onChange={(e) => setTipo(e.target.value)}
              >
                {Planejamento.TipoDiagrama.options.map((k) => (
                  <option key={k} value={k}>
                    {Planejamento.ROTULOS_TIPO_DIAGRAMA[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="mb-2">
              <label className="form-label small mb-1" htmlFor="pdgMetaDesc">
                Descrição
              </label>
              <textarea
                id="pdgMetaDesc"
                className="form-control form-control-sm"
                rows={3}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
              />
            </div>
            {(detalhe.planos.length > 0 || d.planoId) && (
              <div className="mb-2">
                <label className="form-label small mb-1" htmlFor="pdgMetaPlan">
                  Plano de trabalho
                </label>
                <select
                  id="pdgMetaPlan"
                  className="form-select form-select-sm"
                  value={plano}
                  onChange={(e) => setPlano(e.target.value)}
                >
                  <option value="">— nenhum —</option>
                  {detalhe.planos.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.titulo}
                    </option>
                  ))}
                  {fora && (
                    <option value={String(d.planoId)}>{d.planoTitulo || `Plano #${d.planoId}`}</option>
                  )}
                </select>
              </div>
            )}
            <div className="form-check mb-1">
              <input
                className="form-check-input"
                type="checkbox"
                id="pdgMetaPublic"
                checked={publico}
                onChange={(e) => setPublico(e.target.checked)}
              />
              <label className="form-check-label" htmlFor="pdgMetaPublic">
                Público
              </label>
            </div>
          </div>
          <div className="modal-footer py-2">
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={fechar}>
              Cancelar
            </button>
            <button className="btn btn-sm btn-primary" type="submit" disabled={ocupado}>
              Gravar
            </button>
          </div>
        </form>
      )}
    </Janela>
  );
}

function JanelaModelo({
  aberta,
  fechar,
  detalhe,
  titulo,
  doc,
  pronto,
}: {
  aberta: boolean;
  fechar: () => void;
  detalhe: Planejamento.DetalheDiagramaResposta;
  titulo: string;
  doc: Diagrama;
  pronto: (r: Planejamento.AvisoResposta) => void;
}) {
  const d = detalhe.diagrama;
  const [modelo, setModelo] = useState('0');
  const [nome, setNome] = useState(d.titulo);
  const [descricao, setDescricao] = useState(d.descricao ?? '');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!aberta) return;
    setNome((n) => n || titulo);
    setErro(null);
    // Ao abrir: o nome digitado antes continua (o PHP só preenche o vazio).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberta]);

  async function gravar() {
    setOcupado(true);
    setErro(null);
    try {
      // O modelo leva o desenho atual do editor (salvo ou não), como o PHP.
      const r = await comUmaNovaTentativa(() =>
        api.post(`/planejamento/diagramas/${d.id}/modelo`, Planejamento.AvisoResposta, {
          nome,
          descricao,
          modeloId: Number(modelo) || null,
          dados: doc,
        }),
      );
      pronto(r);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Janela titulo="Salvar como modelo" aberta={aberta} fechar={fechar}>
      {() => (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void gravar();
          }}
        >
          <div className="modal-body">
            {erro && (
              <div className="alert alert-danger py-2" role="alert">
                {erro}
              </div>
            )}
            <p className="small text-muted">
              O desenho atual do editor será gravado como modelo reutilizável em “Novo diagrama”.
            </p>
            {detalhe.modelosDiagrama.length > 0 && (
              <div className="mb-2">
                <label className="form-label small mb-1" htmlFor="pdgTplSel">
                  Modelo
                </label>
                <select
                  id="pdgTplSel"
                  className="form-select form-select-sm"
                  value={modelo}
                  onChange={(e) => {
                    setModelo(e.target.value);
                    const m = detalhe.modelosDiagrama.find((x) => String(x.id) === e.target.value);
                    setNome(m ? m.nome : titulo);
                  }}
                >
                  <option value="0">— criar novo modelo —</option>
                  {detalhe.modelosDiagrama.map((m) => (
                    <option key={m.id} value={String(m.id)}>
                      Atualizar: {m.nome}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="mb-2">
              <label className="form-label small mb-1" htmlFor="pdgTplName">
                Nome
              </label>
              <input
                id="pdgTplName"
                className="form-control form-control-sm"
                required
                maxLength={L.nomeModelo}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
              />
            </div>
            <div className="mb-1">
              <label className="form-label small mb-1" htmlFor="pdgTplDesc">
                Descrição
              </label>
              <input
                id="pdgTplDesc"
                className="form-control form-control-sm"
                maxLength={L.descricaoModelo}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
              />
            </div>
          </div>
          <div className="modal-footer py-2">
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={fechar}>
              Cancelar
            </button>
            <button className="btn btn-sm btn-primary" type="submit" disabled={ocupado}>
              Gravar modelo
            </button>
          </div>
        </form>
      )}
    </Janela>
  );
}
