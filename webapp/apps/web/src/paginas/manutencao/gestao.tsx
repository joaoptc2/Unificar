/**
 * Peças comuns das telas da parte (b) da Manutenção (docs/porte-manutencao.md
 * §18): os cartões de número (stat-card do assets/manutencao/style.css), os
 * selos de situação e de conformidade, os botões de CSV e impressão (só a
 * quem pode exportar, XM114), o arquivo lido com a sessão (certificado e
 * fotos só com login, DM105) e o quadro da assinatura da limpeza.
 */
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import type { PointerEvent as EventoPonteiro } from 'react';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../api';
import { Carregando } from '../../componentes/Estados';
import { Janela } from '../../componentes/Janela';
import { registrarAlteracoes } from '../../sessao';
import { avisarManutencao } from './comum';

export const G = Manutencao.MENSAGENS_GESTAO_MANUTENCAO;
export const LG = Manutencao.LIMITES_GESTAO_MANUTENCAO;

/** Chaves das consultas da parte (b) (debaixo de ['manutencao']: saem no logout com as outras). */
export const CHAVE_GESTAO = {
  painel: ['manutencao', 'painel'] as const,
  preventivas: ['manutencao', 'preventivas'] as const,
  calibracoes: ['manutencao', 'calibracoes'] as const,
  calendario: ['manutencao', 'calendario'] as const,
  estoque: ['manutencao', 'estoque'] as const,
  tecnicos: ['manutencao', 'tecnicos'] as const,
  limpeza: ['manutencao', 'limpeza'] as const,
  inspecoes: ['manutencao', 'inspecoes'] as const,
  indicadores: ['manutencao', 'indicadores'] as const,
  mapa: ['manutencao', 'mapa-de-calor'] as const,
  anvisa: ['manutencao', 'anvisa'] as const,
};

// ---------------------------------------------------------------------------
// Algo por salvar (web1-03)

export interface AlteracoesDoFormulario {
  /** Um campo mudou (ou a assinatura foi riscada). */
  mexeu: () => void;
  /** Salvou, cancelou ou fechou: nada mais por salvar. */
  limpar: () => void;
}

/**
 * web1-03: o que foi digitado num formulário da Manutenção conta como "algo
 * por salvar" para a sessão (registrarAlteracoes, como Documentos/Formulario
 * e a janela de Setor, web-15/web-07). Sem isso, quando outra pessoa entrava
 * no mesmo navegador, a tela passava para ela em silêncio e o "Salvar"
 * gravava a limpeza, a inspeção ou a calibração em nome dela. Com o
 * formulário mexido, a tela não adota a outra pessoa (faixa "Outra pessoa
 * entrou") e o token dela não vai neste envio.
 */
export function useAlteracoesDoFormulario(jaMexido = false): AlteracoesDoFormulario {
  const sujo = useRef(jaMexido);
  useEffect(() => registrarAlteracoes(() => sujo.current), []);
  return useRef<AlteracoesDoFormulario>({
    mexeu: () => {
      sujo.current = true;
    },
    limpar: () => {
      sujo.current = false;
    },
  }).current;
}

/**
 * seg1-02/DM114: a lista inteira tem teto de linhas e de bytes; quando corta,
 * diz quantas mostra de quantas e o que fazer (filtrar ou excluir as velhas).
 */
export function AvisoDeListaCortada({
  mostradas,
  total,
  cortada,
  coisas,
}: {
  mostradas: number;
  total: number;
  cortada: boolean;
  coisas: string;
}) {
  if (!cortada) return null;
  return (
    <div className="alert alert-warning small m-2 mb-0" role="status">
      <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
      {G.listaInteiraCortada(mostradas, total, coisas)}
    </div>
  );
}

/** O texto de um campo do formulário (arquivo ou ausente → o padrão). */
export function campoDe(f: FormData, nome: string, padrao = ''): string {
  const v = f.get(nome);
  return typeof v === 'string' ? v : padrao;
}

/** A mensagem de uma falha da API (ou o texto da tela, quando não veio do servidor). */
export function mensagemDe(falha: unknown, padrao: string): string {
  return falha instanceof ErroDaApi ? falha.message : padrao;
}

// ---------------------------------------------------------------------------
// Cartões (stat-card)

export type CorDoCartao = 'primary' | 'info' | 'danger' | 'warning' | 'secondary' | 'success';

/**
 * Um cartão de número do PHP (`card stat-card`): o ícone num quadrado de cor
 * clara, o valor em destaque e o rótulo em maiúsculas.
 */
export function CartaoNumero({
  icone,
  cor,
  valor,
  rotulo,
  corDoValor,
  coluna = 'col-6 col-md-4',
  altura = false,
}: {
  icone: string;
  cor: CorDoCartao;
  valor: ReactNode;
  rotulo: string;
  corDoValor?: CorDoCartao;
  coluna?: string;
  altura?: boolean;
}) {
  return (
    <div className={coluna}>
      <div className={`card stat-card shadow-sm${altura ? ' h-100' : ''}`}>
        <div className="card-body d-flex align-items-center">
          <div className={`stat-icon bg-${cor} bg-opacity-10 text-${cor} me-3`} aria-hidden="true">
            <i className={`bi ${icone}`} />
          </div>
          <div>
            <div className={`stat-value${corDoValor ? ` text-${corDoValor}` : ''}`}>{valor}</div>
            <div className="stat-label">{rotulo}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Selos

/** Situação da calibração (calibStatus, MA227): a classe do selo do PHP. */
const CLASSE_SITUACAO: Record<Manutencao.SituacaoCalibracao, string> = {
  vencida: 'critical',
  urgente: 'high',
  a_vencer: 'medium',
  em_dia: 'completed',
  indefinida: 'cancelled',
};

export function SeloSituacao({ situacao }: { situacao: Manutencao.SituacaoCalibracao }) {
  return (
    <span className={`badge badge-${CLASSE_SITUACAO[situacao]}`}>
      {Manutencao.ROTULOS_SITUACAO_CALIBRACAO[situacao]}
    </span>
  );
}

/** Conformidade e "% OK" (≥ 90 verde, ≥ 70 amarelo, senão vermelho; sem valor, cinza). */
export function classeDaPorcentagem(pct: number | null): string {
  if (pct === null) return 'bg-secondary';
  return pct >= 90 ? 'badge-completed' : pct >= 70 ? 'badge-medium' : 'badge-critical';
}

/** Rótulo de um ENUM; valor fora da lista aparece cru (como o PHP). */
export const rotulo = (rotulos: Readonly<Record<string, string>>, valor: string) =>
  Manutencao.rotuloOuCru(rotulos, valor);

// ---------------------------------------------------------------------------
// CSV e impressão (MA263, MA264)

/**
 * "CSV" e "Imprimir" do PHP. O CSV baixa com a sessão (o servidor manda o
 * nome do arquivo); a impressão abre a página do servidor numa aba. Quem
 * chama mostra os botões só a quem tem `export.view` e o `.view` do tipo
 * (XM114: no PHP apareciam a todos e o clique dava 403).
 */
export function BotoesDeExportar({
  caminho,
  consulta = '',
  consultaImpressao,
  nomeCsv,
  rotuloCsv = 'CSV',
  rotuloImprimir = 'Imprimir',
}: {
  caminho: string;
  consulta?: string;
  consultaImpressao?: string;
  nomeCsv: string;
  rotuloCsv?: string;
  rotuloImprimir?: string;
}) {
  const [baixando, setBaixando] = useState(false);
  const q = consulta ? `?${consulta}` : '';
  const qi = consultaImpressao !== undefined ? (consultaImpressao ? `?${consultaImpressao}` : '') : q;
  async function baixar() {
    if (baixando) return;
    setBaixando(true);
    try {
      await api.baixar(`${caminho}/csv${q}`, nomeCsv, 'text/csv');
    } catch (falha) {
      avisarManutencao('erro', mensagemDe(falha, 'Não foi possível gerar o arquivo.'));
    } finally {
      setBaixando(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-outline-primary btn-sm"
        aria-disabled={baixando}
        onClick={() => void baixar()}
      >
        <i className="bi bi-download me-1" aria-hidden="true" /> {rotuloCsv}
      </button>
      <a
        className="btn btn-outline-primary btn-sm"
        href={`${PREFIXO_API}${caminho}/impressao${qi}`}
        target="_blank"
        rel="noopener"
      >
        <i className="bi bi-printer me-1" aria-hidden="true" /> {rotuloImprimir}
      </a>
    </>
  );
}

// ---------------------------------------------------------------------------
// Arquivos lidos com a sessão (DM105, MA271)

/** O nome do arquivo do Content-Disposition (filename* primeiro). */
function nomeDaResposta(disposicao: string | null, reserva: string): string {
  if (!disposicao) return reserva;
  const estrela = /filename\*=UTF-8''([^;]+)/i.exec(disposicao);
  if (estrela?.[1]) {
    try {
      return decodeURIComponent(estrela[1]);
    } catch {
      /* cai no filename simples */
    }
  }
  return /filename="([^"]+)"/i.exec(disposicao)?.[1] ?? reserva;
}

function comoDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () =>
      typeof leitor.result === 'string' ? resolve(leitor.result) : reject(new Error('leitura'));
    leitor.onerror = () => reject(new Error('leitura'));
    leitor.readAsDataURL(blob);
  });
}

/**
 * O botão que abre um arquivo do módulo com a sessão (certificado de
 * calibração, foto da limpeza ou da inspeção). Imagem abre numa janela (a CSP
 * do app só aceita `data:` no img-src, e a aba crua da API tem a CSP
 * `default-src 'none'`, XMW1); PDF e o resto baixam com o nome do servidor.
 * No PHP o link apontava para a pasta pública (PDM117).
 */
export function BotaoDoArquivo({
  caminho,
  titulo,
  alt,
  className,
  rotuloAcessivel,
  title,
  nomeReserva,
  children,
}: {
  caminho: string;
  titulo: string;
  alt: string;
  className: string;
  rotuloAcessivel: string;
  title?: string;
  nomeReserva: string;
  children: ReactNode;
}) {
  const [aberta, setAberta] = useState(false);
  const [imagem, setImagem] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [lendo, setLendo] = useState(false);

  async function abrir() {
    if (lendo) return;
    setLendo(true);
    try {
      const r = await fetch(`${PREFIXO_API}${caminho}`, { credentials: 'same-origin' });
      if (!r.ok) throw new Error(String(r.status));
      const tipo = r.headers.get('content-type') ?? '';
      const blob = await r.blob();
      if (tipo.startsWith('image/')) {
        setImagem(await comoDataUrl(blob));
        setFalhou(false);
        setAberta(true);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nomeDaResposta(r.headers.get('content-disposition'), nomeReserva);
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setImagem(null);
      setFalhou(true);
      setAberta(true);
    } finally {
      setLendo(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={className}
        title={title}
        aria-label={rotuloAcessivel}
        aria-disabled={lendo}
        onClick={() => void abrir()}
      >
        {children}
      </button>
      <Janela titulo={titulo} icone="bi-image" tamanho="lg" aberta={aberta} fechar={() => setAberta(false)}>
        {() => (
          <>
            <div className="modal-body text-center">
              {falhou ? (
                <p className="text-danger mb-0" role="alert">
                  Não foi possível abrir o arquivo.
                </p>
              ) : imagem ? (
                <img src={imagem} alt={alt} className="img-fluid man-foto-os" />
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
// Assinatura (M/pages/cleaning.php:400-470)

export interface QuadroDeAssinaturaApi {
  /** O PNG desenhado (dataURL) ou nulo com o quadro em branco (vazia não vai, MA249). */
  valor(): string | null;
  limpar(): void;
}

/**
 * O quadro de 500×140 da assinatura, desenhado com mouse, dedo ou caneta
 * (eventos de ponteiro). O traço segue o dedo mesmo com o quadro encolhido no
 * celular. Nada vai para o navegador além do próprio canvas (MA272).
 */
export function QuadroDeAssinatura({ id, ref }: { id: string; ref: Ref<QuadroDeAssinaturaApi> }) {
  const quadro = useRef<HTMLCanvasElement>(null);
  const desenhando = useRef<{ x: number; y: number } | null>(null);

  function limpar() {
    const c = quadro.current;
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
  }
  useImperativeHandle(ref, () => ({
    valor() {
      const c = quadro.current;
      if (!c) return null;
      const branco = document.createElement('canvas');
      branco.width = c.width;
      branco.height = c.height;
      return c.toDataURL() !== branco.toDataURL() ? c.toDataURL('image/png') : null;
    },
    limpar,
  }));

  function ponto(e: EventoPonteiro<HTMLCanvasElement>) {
    const c = e.currentTarget;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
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
    const ctx = quadro.current?.getContext('2d');
    if (ctx) {
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#0f172a';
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

  return (
    <>
      <canvas
        id={id}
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
    </>
  );
}

// ---------------------------------------------------------------------------
// Erro dentro de uma janela (recebe o foco, como na Nova OS: web2-02)

export function ErroNaJanela({ erro, vez }: { erro: string | null; vez: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (erro) ref.current?.focus();
  }, [erro, vez]);
  if (!erro) return null;
  return (
    <div ref={ref} tabIndex={-1} className="alert alert-danger py-2 small" role="alert">
      {erro}
    </div>
  );
}

/**
 * A barra de progresso do PHP (`progress` + `progress-bar`), com o número para o leitor.
 * web1-04: nas cores claras (warning, info, light) o texto da barra é escuro; o PHP deixa
 * branco sobre o amarelo (1,63:1, PDM123), corrigido aqui.
 */
export const CORES_DE_TEXTO_ESCURO: ReadonlySet<string> = new Set(['warning', 'info', 'light']);
export function Barra({
  pct,
  cor,
  texto,
  rotuloAcessivel,
}: {
  pct: number;
  cor?: string;
  texto?: ReactNode;
  rotuloAcessivel: string;
}) {
  const largura = Math.max(0, Math.min(100, pct));
  return (
    <div
      className="progress man-barra"
      role="progressbar"
      aria-label={rotuloAcessivel}
      aria-valuenow={largura}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {/* Sem cor, a do tema (a barra do PHP sem classe pega a primária do portal). */}
      <div
        className={`progress-bar bg-${cor ?? 'primary'}${CORES_DE_TEXTO_ESCURO.has(cor ?? '') ? ' text-dark' : ''}`}
        style={{ width: `${largura}%` }}
      >
        {texto}
      </div>
    </div>
  );
}
