/**
 * Peças comuns das telas do Planejamento (docs/porte-planejamento.md): a
 * porta do módulo, as permissões, os selos (plan_status_badge,
 * plan_priority_badge, o tipo de item), as datas e o dinheiro no formato do
 * PHP, o aviso de canto (o .plan-toast dos scripts do módulo) e a
 * confirmação das ações destrutivas. As classes e os textos são os das
 * páginas do PHP (modules/planejamento/pages/*.php).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Outlet, useNavigate, useOutletContext } from 'react-router';
import { Planejamento } from '@unificar/shared';
import { cortarLargura } from '@unificar/diagramas';
import { ErroDaApi, usuarioAtualDaTela } from '../../api';
import { avisar } from '../../avisos';
import { PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeNo, temAcessoAo, type Pode } from '../../permissoes';
import { registrarAlteracoes } from '../../sessao';
import '../../estilos/planejamento.css';

export const M = Planejamento.MENSAGENS_PLANEJAMENTO;
export const L = Planejamento.LIMITES_PLANEJAMENTO;

export interface ContextoPlanejamento extends ContextoShell {
  pode: Pode<'planejamento'>;
}

/**
 * Porta das telas do Planejamento dentro do shell — o que o index.php da
 * raiz faz antes de entregar a página ao módulo: módulo desativado → 404,
 * nenhuma permissão no módulo → 403. Cada tela confere depois a permissão da
 * própria página (PL5), e o servidor confere de novo em cada rota.
 */
export function AreaDoPlanejamento() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  if (me.modulosDesativados.includes('planejamento'))
    return <PaginaDeErro status={404} mensagem="Módulo não encontrado ou desativado." />;
  if (!temAcessoAo(me, 'planejamento'))
    return (
      <PaginaDeErro status={403} mensagem="Você não tem acesso a este módulo. Solicite ao administrador." />
    );
  return (
    <div className="plan-modulo">
      <Outlet context={{ ...ctx, pode: podeNo(me, 'planejamento') } satisfies ContextoPlanejamento} />
    </div>
  );
}

export function usePlanejamento(): ContextoPlanejamento {
  return useOutletContext<ContextoPlanejamento>();
}

/** A recusa de uma página do módulo (core_require): 403 com o texto do núcleo. */
export function SemPermissao() {
  return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
}

/** Página desconhecida no módulo (M/index.php:27, PL3). */
export function PaginaDesconhecidaDoPlanejamento() {
  return <PaginaDeErro status={404} mensagem={M.paginaNaoEncontrada} />;
}

// ---------------------------------------------------------------------------
// Formatos (M/lib.php:112-139)
// ---------------------------------------------------------------------------

/** plan_date_br: 'AAAA-MM-DD' → dd/mm/aaaa; vazio → ''. */
export function dataBr(d: string | null | undefined): string {
  if (!d || d.startsWith('0000-00-00')) return '';
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
}

/** plan_datetime_br: 'AAAA-MM-DD HH:MM:SS' → dd/mm/aaaa HH:ii. */
export function dataHoraBr(d: string | null | undefined): string {
  if (!d) return '';
  return `${dataBr(d)} ${d.slice(11, 16)}`;
}

/** trim($s, ' a') / trim($s, ' –') do PHP: tira esses caracteres das pontas. */
function aparar(s: string, caracteres: string): string {
  let i = 0;
  let f = s.length;
  while (i < f && caracteres.includes(s[i]!)) i++;
  while (f > i && caracteres.includes(s[f - 1]!)) f--;
  return s.slice(i, f);
}

/** "d a d" sem o " a" que sobra quando falta uma das datas (plans.php:445,672). */
export function periodo(inicio: string | null, fim: string | null): string {
  return aparar(`${dataBr(inicio)} a ${dataBr(fim)}`, ' a');
}

/** "d – d" sem o " –" que sobra (plans.php:546). */
export function quando(inicio: string | null, fim: string | null): string {
  return aparar(`${dataBr(inicio)} – ${dataBr(fim)}`, ' –');
}

/**
 * XPL38 (decisão do dono de 23/12/2026): quem já estava gravado e ficou inativo continua
 * nas listas de escolha, marcado "(inativo)", como no X4/XI4 de Documentos e na U7 da Manutenção.
 */
export function rotuloDoUsuario(u: { nome: string; inativo?: true }): string {
  return u.inativo ? `${u.nome} (inativo)` : u.nome;
}

/**
 * XPL38: as opções de UM registro — os ativos e, se houver, o inativo já gravado nesse
 * registro (`gravado`). A lista da API junta os inativos de todos os registros da tela (os
 * responsáveis de todos os cartões do quadro; o do plano e os de todos os itens): oferecer o
 * inativo de outro registro, ou num registro novo, faria a API anulá-lo sem aviso, porque um
 * inativo novo continua anulado. Como na U7 da Manutenção (novo: só os ativos; edição: os
 * ativos e o atual).
 */
export function opcoesDoRegistro<U extends { id: number; inativo?: true }>(
  usuarios: readonly U[],
  gravado: number | null | undefined,
): U[] {
  return usuarios.filter((u) => !u.inativo || u.id === gravado);
}

/** number_format($v, 2, ',', '.') com o "R$ " da tabela 5W2H. */
export function moeda(v: number): string {
  const [inteiro, centavos] = Math.abs(v).toFixed(2).split('.') as [string, string];
  const milhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `R$ ${v < 0 ? '-' : ''}${milhar},${centavos}`;
}

/** mb_strimwidth($s, 0, $n, '…'). */
export const largura = cortarLargura;

/** As iniciais do responsável no cartão (boards.js initials). */
export function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  const a = partes[0]!.charAt(0);
  const b = partes.length > 1 ? partes[partes.length - 1]!.charAt(0) : '';
  return (a + b).toUpperCase();
}

// ---------------------------------------------------------------------------
// Selos (M/lib.php:221-237)
// ---------------------------------------------------------------------------

const ROTULOS_STATUS: Record<string, string> = {
  ...Planejamento.ROTULOS_STATUS_ITEM,
  ...Planejamento.ROTULOS_STATUS_PLANO,
};

/** plan_status_badge (item ou plano). */
export function SeloStatus({ status }: { status: string }) {
  const cor = (Planejamento.CORES_SELO_STATUS as Record<string, string>)[status] ?? 'secondary';
  return <span className={`badge text-bg-${cor}`}>{ROTULOS_STATUS[status] ?? status}</span>;
}

/** plan_priority_badge (item ou cartão). */
export function SeloPrioridade({ prioridade }: { prioridade: string }) {
  const cor = (Planejamento.CORES_SELO_PRIORIDADE as Record<string, string>)[prioridade] ?? 'light border';
  const rotulo = (Planejamento.ROTULOS_PRIORIDADE_CARTAO as Record<string, string>)[prioridade] ?? prioridade;
  return <span className={`badge text-bg-${cor}`}>{rotulo}</span>;
}

/** O selo colorido do tipo de item (.plan-kind-*). */
export function SeloTipoItem({ tipo, curto = false }: { tipo: Planejamento.TipoItem; curto?: boolean }) {
  const rotulo = Planejamento.ROTULOS_TIPO_ITEM[tipo];
  return (
    <span className={`badge plan-kind plan-kind-${tipo}`} title={curto ? rotulo : undefined}>
      {curto ? [...rotulo].slice(0, 3).join('') : rotulo}
    </span>
  );
}

/** A barra de progresso das listas (Bootstrap .progress). */
export function Barra({
  pct,
  altura = 8,
  classe = 'bg-success',
  rotulo,
}: {
  pct: number;
  altura?: number;
  classe?: string;
  rotulo?: string;
}) {
  return (
    <div
      className="progress"
      style={{ height: `${altura}px` }}
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={rotulo ?? `${pct}%`}
    >
      <div className={`progress-bar ${classe}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aviso de canto (o .plan-toast de plans.js/boards.js)
// ---------------------------------------------------------------------------

type TipoToast = 'success' | 'error' | 'warning';
let mostrarToast: (texto: string, tipo: TipoToast) => void = () => undefined;

/** Mostra o aviso de canto das telas com escrita na própria página (árvore, quadro, editor). */
export function notificar(texto: string, tipo: TipoToast = 'success'): void {
  mostrarToast(texto, tipo);
}

/** Onde o aviso de canto aparece (um por tela; some em 3,5 s como no PHP). */
export function AvisoDeCanto() {
  const [aviso, setAviso] = useState<{ texto: string; tipo: TipoToast; n: number } | null>(null);
  useEffect(() => {
    let n = 0;
    mostrarToast = (texto, tipo) => setAviso({ texto, tipo, n: ++n });
    return () => {
      mostrarToast = () => undefined;
    };
  }, []);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 3500);
    return () => clearTimeout(t);
  }, [aviso]);
  return (
    <div
      className={`plan-toast${aviso ? ` show ${aviso.tipo}` : ''}`}
      role={aviso?.tipo === 'error' ? 'alert' : 'status'}
      aria-live={aviso?.tipo === 'error' ? 'assertive' : 'polite'}
      data-teste="aviso-de-canto"
    >
      {aviso?.texto}
    </div>
  );
}

/** A mensagem de um erro da API (ou a genérica, sem conexão). */
export function mensagemDoErro(e: unknown): string {
  if (e instanceof ErroDaApi) return e.message;
  return e instanceof Error ? e.message : 'Erro';
}

// ---------------------------------------------------------------------------
// Ações de formulário (o POST + Flash + redirect do PHP)
// ---------------------------------------------------------------------------

/**
 * Executa uma ação que no PHP era um formulário: a resposta traz o aviso que
 * a tela seguinte mostra. Devolve uma função que roda a ação, mostra o aviso
 * na rota de destino e navega.
 */
export function useAcaoComAviso(algo?: AlgoPorSalvar) {
  const navegar = useNavigate();
  const [ocupado, setOcupado] = useState(false);
  async function executar(
    acao: () => Promise<Planejamento.AvisoResposta>,
    destino: string | ((r: Planejamento.AvisoResposta) => string),
    aoErro?: (mensagem: string) => void,
  ): Promise<boolean> {
    if (ocupado) return false;
    // web1-01: outra pessoa entrou na tela depois de o formulário abrir — não envia.
    if (algo?.outraPessoa()) {
      if (aoErro) aoErro(M.outraPessoaNaTela);
      else avisar('erro', M.outraPessoaNaTela);
      return false;
    }
    setOcupado(true);
    try {
      const r = await acao();
      algo?.limpar();
      const para = typeof destino === 'function' ? destino(r) : destino;
      avisar(r.tipo, r.mensagem, para);
      await navegar(para);
      return true;
    } catch (e) {
      const texto = mensagemDoErro(e);
      if (aoErro) aoErro(texto);
      else avisar('erro', texto);
      return false;
    } finally {
      setOcupado(false);
    }
  }
  return { executar, ocupado };
}

export interface AlgoPorSalvar {
  /** A janela abriu: nada mexido ainda, e quem está na tela passa a ser quem a abriu. */
  abrir: () => void;
  /** Um campo mudou (o onInput do formulário ou da janela). */
  mexeu: () => void;
  /** Salvou (ou desistiu): nada mais por salvar. */
  limpar: () => void;
  /** Quem está na tela não é quem a abriu: nada é enviado em nome da outra pessoa. */
  outraPessoa: () => boolean;
}

/**
 * web1-01 (a regra web-15 do app, como nos Documentos — web-07): o formulário
 * ou a janela mexidos contam como "algo por salvar" para a sessão
 * (registrarAlteracoes). Assim, quando outra pessoa entra no mesmo navegador,
 * a tela não passa para ela em silêncio — aparece a faixa "Outra pessoa
 * entrou", o texto digitado fica e o token dela não serve para este envio.
 * Quem abriu fica guardado (a página, ao montar; a janela, no abrir): com
 * outra pessoa na tela e nada mexido, o envio não sai.
 */
export function useAlgoPorSalvar(): AlgoPorSalvar {
  const mexido = useRef(false);
  const dono = useRef<number | null>(null);
  const [api] = useState<AlgoPorSalvar>(() => {
    dono.current = usuarioAtualDaTela();
    return {
      abrir: () => {
        mexido.current = false;
        dono.current = usuarioAtualDaTela();
      },
      mexeu: () => {
        mexido.current = true;
      },
      limpar: () => {
        mexido.current = false;
      },
      outraPessoa: () => dono.current !== usuarioAtualDaTela(),
    };
  });
  useEffect(() => registrarAlteracoes(() => mexido.current), []);
  return api;
}

/** O cabeçalho das páginas: título com ícone à esquerda e os botões à direita. */
export function Cabecalho({
  icone,
  titulo,
  children,
  alinhar = 'center',
}: {
  icone: string;
  titulo: ReactNode;
  children?: ReactNode;
  alinhar?: 'center' | 'start';
}) {
  return (
    <div className={`d-flex flex-wrap justify-content-between align-items-${alinhar} gap-2 mb-3`}>
      <h1 className="h4 mb-0">
        <i className={`bi ${icone} me-2`} aria-hidden="true" />
        {titulo}
      </h1>
      {children && <div className="d-flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
