/**
 * Peças comuns das telas do RH, parte (a) (docs/porte-rh.md §3.2): a porta
 * do módulo (RHA2), a entrada (RHA4) e a página desconhecida (RHA7), o aviso
 * do módulo (os alertas do layout do RH somem em 5 s, assets/rh/app.js), as
 * datas como o Sanitize do PHP as escreve, o selo de situação, a paginação
 * do Pagination.php (RHA12) e as recusas do servidor (422 com todas as
 * mensagens, na ordem do PHP, uma por linha — XR12: texto, nunca HTML).
 *
 * Classes e textos são os das views do PHP (modules/rh/app/views).
 */
import '../../estilos/rh.css';
import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { RH } from '@unificar/shared';
import { ErroDaApi } from '../../api';
import { avisar, type TipoAviso } from '../../avisos';
import { PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeNo, temAcessoAo, type Pode } from '../../permissoes';
// parte (d): início
import { AtalhoDaBuscaRh } from './busca/AtalhoDaBusca';
// parte (d): fim

export const M = RH.MENSAGENS_RH;
export const L = RH.LIMITES_RH;

/** Chaves das consultas do módulo. */
export const CHAVE = {
  raiz: ['rh'] as const,
  funcionarios: ['rh', 'funcionarios'] as const,
  ficha: (id: number) => ['rh', 'funcionarios', 'ficha', id] as const,
  opcoes: (id: number) => ['rh', 'funcionarios', 'opcoes', id] as const,
  treinamentos: ['rh', 'treinamentos'] as const,
  configuracao: ['rh', 'configuracao'] as const,
  // Parte (b) (docs/porte-rh.md §21.2).
  vencimentos: ['rh', 'vencimentos'] as const,
  agenda: ['rh', 'agenda'] as const,
  ferias: ['rh', 'ferias'] as const,
  escalas: ['rh', 'escalas'] as const,
  vacinas: ['rh', 'vacinas'] as const,
  vacinasDaFicha: (id: number) => ['rh', 'vacinas', 'ficha', id] as const,
};

/** Os limites de data dos campos (Sanitize::DATE_MIN / DATE_MAX). */
/**
 * Invalida as consultas de uma área do RH menos as do formulário aberto
 * ('editar' e 'opcoes'): depois de excluir, o formulário que vai sair da
 * tela não pede de novo o registro que já não existe (o 404 no console).
 */
export const foraDoFormulario = (q: { queryKey: readonly unknown[] }) =>
  q.queryKey[2] !== 'editar' && q.queryKey[2] !== 'opcoes';

export const LIMITES_DE_DATA = { min: '1900-01-01', max: '2100-12-31' } as const;

/** O aviso do módulo: some em 5 s (assets/rh/app.js); o de erro só no "Fechar". */
export function avisarRh(tipo: TipoAviso, texto: string, rota?: string): void {
  avisar(tipo, texto, rota, { ms: tipo === 'erro' ? 0 : 5000 });
}

/** O texto de uma recusa da API (as mensagens do 422 vêm unidas por quebra de linha). */
export function textoDoErro(e: unknown, reserva = 'Não foi possível concluir. Tente novamente.'): string {
  return e instanceof ErroDaApi ? e.message : reserva;
}

export interface ContextoRh extends ContextoShell {
  pode: Pode<'rh'>;
}

/**
 * Porta das telas do RH dentro do shell — o que o index.php da raiz faz
 * antes de entregar a página ao módulo: módulo desativado → 404, sem nenhuma
 * permissão no módulo → 403. Cada tela confere depois a permissão da sua
 * página (o mapa do R/index.php, RHA2).
 */
export function AreaDoRh() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  if (me.modulosDesativados.includes('rh'))
    return <PaginaDeErro status={404} mensagem="Módulo não encontrado ou desativado." />;
  if (!temAcessoAo(me, 'rh'))
    return (
      <PaginaDeErro status={403} mensagem="Você não tem acesso a este módulo. Solicite ao administrador." />
    );
  if (!me.modulos.some((m) => m.slug === 'rh'))
    return <PaginaDeErro status={404} mensagem="Módulo não encontrado ou desativado." />;
  return (
    <div className="rh-modulo">
      <Outlet context={{ ...ctx, pode: podeNo(me, 'rh') } satisfies ContextoRh} />
      {/* parte (d): início — a busca global (Ctrl+K) em qualquer tela do RH (RHD44). */}
      <AtalhoDaBuscaRh pode={podeNo(me, 'rh')} />
      {/* parte (d): fim */}
    </div>
  );
}

export function useRh(): ContextoRh {
  return useOutletContext<ContextoRh>();
}

/** Página sem a permissão (o core_require do PHP). */
export function SemPermissao() {
  return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
}

/**
 * /rh (RHA4, DR304): o PHP abre o Dashboard para quem tem dashboard.view; sem
 * ele, a Minha Área para quem tem my.view; sem os dois, o primeiro item do
 * menu que a pessoa alcança; sem item, a raiz do portal — nunca um laço
 * (RH.destinoDaEntradaRh, docs/porte-rh-parte-d.md §12.1).
 */
export function EntradaDoRh() {
  const { modulo, pode } = useRh();
  const navegar = useNavigate();
  const destino = modulo
    ? RH.destinoDaEntradaRh({
        podePainel: pode('dashboard.view'),
        podeMinhaArea: pode('my.view'),
        primeiroItemDoMenu:
          modulo.menu.flatMap((s) => s.itens).find((i) => i.rota.startsWith('/rh/'))?.rota ?? null,
      })
    : null;
  useEffect(() => {
    if (destino) void navegar(destino, { replace: true });
  }, [destino, navegar]);
  return null;
}

/** Página desconhecida do módulo: o roteador do PHP volta à raiz (RHA7). */
export function PaginaDesconhecidaDoRh() {
  return <EntradaDoRh />;
}

// ---------------------------------------------------------------------------
// Formatos (H/Sanitize.php)

/** Sanitize::formatDate: vazio → "-"; 'AAAA-MM-DD' → dd/mm/aaaa; outro texto como veio. */
export function dataBr(valor: string | null | undefined): string {
  if (!valor) return '-';
  return /^\d{4}-\d{2}-\d{2}/.test(valor)
    ? `${valor.slice(8, 10)}/${valor.slice(5, 7)}/${valor.slice(0, 4)}`
    : valor;
}

/** Sanitize::formatDateTime: 'AAAA-MM-DD HH:MM:SS' → 'dd/mm/aaaa HH:MM'. */
export function dataHoraBr(valor: string | null | undefined): string {
  if (!valor) return '-';
  return `${dataBr(valor.slice(0, 10))} ${valor.slice(11, 16)}`.trim();
}

/** ucfirst() do PHP. */
export function ucfirst(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** number_format($v, 2, ',', '.'). */
export function reais(valor: number): string {
  const [int, dec] = Math.abs(valor).toFixed(2).split('.') as [string, string];
  return `${valor < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
}

/** number_format($v, 1, ',', '.'). */
export function umaCasa(valor: number): string {
  const [int, dec] = Math.abs(valor).toFixed(1).split('.') as [string, string];
  return `${valor < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
}

/** A situação do funcionário com o selo do style.css (badge-ativo/afastado/desligado). */
export function SeloSituacao({ status, classe = '' }: { status: string; classe?: string }) {
  const cor = ['ativo', 'afastado', 'desligado'].includes(status) ? `badge-${status}` : 'bg-secondary';
  return <span className={`badge ${cor}${classe ? ` ${classe}` : ''}`}>{ucfirst(status)}</span>;
}

/** O nome com "(inativo)" depois, para o valor inativo que já estava gravado (XR1). */
export function rotuloDaOpcao(o: { rotulo: string; inativo: boolean }): string {
  return o.inativo ? `${o.rotulo} (inativo)` : o.rotulo;
}

// ---------------------------------------------------------------------------
// Paginação (H/Pagination.php, RHA12)

/**
 * "«", a primeira, "...", ±2 em volta da atual, "...", a última e "»"; uma
 * página só → nada. Os links mantêm os filtros da URL e trocam só `pagina`.
 */
export function PaginacaoRh({ pagina, paginas }: { pagina: number; paginas: number }) {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  if (paginas <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(params);
    if (p > 1) q.set('pagina', String(p));
    else q.delete('pagina');
    const s = q.toString();
    return s ? `${pathname}?${s}` : pathname;
  };
  const inicio = Math.max(1, pagina - 2);
  const fim = Math.min(paginas, pagina + 2);
  const itens: (number | 'antes' | 'depois')[] = [];
  if (inicio > 1) {
    itens.push(1);
    if (inicio > 2) itens.push('antes');
  }
  for (let i = inicio; i <= fim; i++) itens.push(i);
  if (fim < paginas) {
    if (fim < paginas - 1) itens.push('depois');
    itens.push(paginas);
  }
  return (
    <nav aria-label="Paginação">
      <ul className="pagination pagination-sm justify-content-center mb-0 flex-wrap">
        <li className={`page-item${pagina > 1 ? '' : ' disabled'}`}>
          {pagina > 1 ? (
            <Link className="page-link" to={href(pagina - 1)} aria-label="Página anterior">
              &laquo;
            </Link>
          ) : (
            <span className="page-link" aria-hidden="true">
              &laquo;
            </span>
          )}
        </li>
        {itens.map((i) =>
          typeof i === 'number' ? (
            <li key={i} className={`page-item${i === pagina ? ' active' : ''}`}>
              {i === pagina ? (
                <span className="page-link" aria-current="page">
                  {i}
                </span>
              ) : (
                <Link className="page-link" to={href(i)} aria-label={`Página ${i}`}>
                  {i}
                </Link>
              )}
            </li>
          ) : (
            <li key={i} className="page-item disabled" aria-hidden="true">
              <span className="page-link">...</span>
            </li>
          ),
        )}
        <li className={`page-item${pagina < paginas ? '' : ' disabled'}`}>
          {pagina < paginas ? (
            <Link className="page-link" to={href(pagina + 1)} aria-label="Próxima página">
              &raquo;
            </Link>
          ) : (
            <span className="page-link" aria-hidden="true">
              &raquo;
            </span>
          )}
        </li>
      </ul>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Recusa do servidor no próprio formulário

/**
 * As mensagens de uma recusa (422 com a lista, na ordem do PHP; outra falha
 * com o texto dela), num alerta que recebe o foco — o "Session::flash" de
 * erro que o PHP mostrava no topo da tela recarregada, aqui junto do
 * formulário e com o que foi digitado.
 */
export function ErrosDoFormulario({ erro, rotulo }: { erro: string | null; rotulo?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (erro) ref.current?.focus();
  }, [erro]);
  if (!erro) return null;
  const linhas = erro.split('\n');
  return (
    <div ref={ref} tabIndex={-1} role="alert" className="alert alert-danger" aria-label={rotulo}>
      {linhas.map((l, i) => (
        <span key={i}>
          {i > 0 && <br />}
          {l}
        </span>
      ))}
    </div>
  );
}

/** Estados dentro de um cartão. */
export function CarregandoNoCartao() {
  return (
    <div className="text-center text-muted py-4" role="status">
      <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
      Carregando…
    </div>
  );
}

export function FalhaNoCartao({ mensagem, tentar }: { mensagem: string; tentar: () => void }) {
  return (
    <div className="text-center text-danger py-4" role="alert">
      <i className="bi bi-exclamation-triangle d-block fs-3 mb-2" aria-hidden="true" />
      {mensagem}{' '}
      <button type="button" className="btn btn-link btn-sm" onClick={tentar}>
        Tentar de novo
      </button>
    </div>
  );
}

/** Endereço do download por tipo (RHA19), o mesmo que o tradutor dá aos links antigos. */
export function urlDoArquivo(
  base: string,
  tipo: 'document' | 'certificate' | 'expiration' | 'vaccine',
  id: number,
): string {
  return `${base}/api/rh/arquivos/${tipo}/${id}`;
}

/** Endereço da foto pela rota autenticada (DR5). */
export function urlDaFoto(base: string, id: number, versao = ''): string {
  return `${base}/api/rh/funcionarios/${id}/foto${versao ? `?v=${encodeURIComponent(versao)}` : ''}`;
}

/** date('Y-m-d') do servidor (America/Sao_Paulo), para o valor inicial dos campos de data. */
export function hojeIso(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
