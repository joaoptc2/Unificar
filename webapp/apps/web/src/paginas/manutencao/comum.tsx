/**
 * Peças comuns das telas do módulo Manutenção, parte (a)
 * (docs/porte-manutencao.md): a porta do módulo, a entrada (MA7), os selos
 * de status, criticidade e prioridade (assets/manutencao/style.css), as
 * datas e os valores no formato do PHP (formatDate, number_format), a
 * paginação (paginationLinks, MA20), o aviso do módulo (MA12) e o aviso do
 * sistema operacional (MA89).
 *
 * As classes e os textos são os das páginas do PHP (modules/manutencao/pages).
 */
import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { Manutencao } from '@unificar/shared';
import { avisar, type TipoAviso } from '../../avisos';
import { PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { ouvirNovidades } from '../../notificacoes';
import { podeNo, temAcessoAo, type Pode } from '../../permissoes';

export const M = Manutencao.MENSAGENS_MANUTENCAO;
export const L = Manutencao.LIMITES_MANUTENCAO;

/** Chaves das consultas do módulo (limpas no logout com as do núcleo, §3.2). */
export const CHAVE = {
  raiz: ['manutencao'] as const,
  equipamentos: ['manutencao', 'equipamentos'] as const,
  opcoesEquipamento: ['manutencao', 'equipamentos', 'opcoes'] as const,
  os: ['manutencao', 'os'] as const,
  locais: ['manutencao', 'locais-qr'] as const,
  notificacoes: ['manutencao', 'notificacoes'] as const,
  busca: ['manutencao', 'busca'] as const,
  configuracao: ['manutencao', 'configuracao'] as const,
};

/**
 * O aviso do módulo (MA12): um por vez, com "Fechar", some em 5 s — o de
 * ERRO não some sozinho (web2-02: em 5 s a pessoa ainda não o tinha visto).
 */
export function avisarManutencao(tipo: TipoAviso, texto: string, rota?: string): void {
  avisar(tipo, texto, rota, { ms: tipo === 'erro' ? 0 : 5000 });
}

/** O resultado de uma ação que não troca de tela (peça, assinatura, link, status). */
export interface ResultadoDaAcao {
  tipo: TipoAviso;
  texto: string;
  /** Muda a cada ação (o mesmo texto duas vezes volta a levar o foco). */
  vez: number;
}

let vezes = 0;
export const resultado = (tipo: TipoAviso, texto: string): ResultadoDaAcao => ({ tipo, texto, vez: ++vezes });

const CLASSE_DO_AVISO: Record<TipoAviso, string> = {
  sucesso: 'success',
  erro: 'danger',
  aviso: 'warning',
  info: 'info',
};

/**
 * O resultado junto da ação (web2-02): no PHP a ação recarregava a página e o
 * aviso aparecia no topo, à vista; aqui a tela não muda, e o aviso no topo do
 * conteúdo ficava fora da vista (e sumia em 5 s, com o foco no body). Este
 * aviso aparece dentro do cartão da ação, recebe o foco (e com ele a
 * rolagem) e só some na próxima ação ou no "Fechar".
 */
export function AvisoDaAcao({
  resultado: r,
  fechar,
}: {
  resultado: ResultadoDaAcao | null;
  fechar: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (r) ref.current?.focus();
  }, [r]);
  if (!r) return null;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={r.tipo === 'erro' ? 'alert' : 'status'}
      className={`alert alert-${CLASSE_DO_AVISO[r.tipo]} alert-dismissible py-2 small man-aviso-da-acao`}
    >
      {r.texto}
      <button type="button" className="btn-close py-2" aria-label="Fechar" onClick={fechar} />
    </div>
  );
}

export interface ContextoManutencao extends ContextoShell {
  pode: Pode<'manutencao'>;
}

/**
 * Porta das telas da Manutenção dentro do shell — o que o index.php da raiz
 * faz antes de entregar a página ao módulo (MA4): módulo desativado → 404,
 * sem nenhuma permissão no módulo → 403. Cada tela confere depois o `.view`
 * do seu recurso (MA5). Aqui também mora o aviso do sistema operacional
 * (MA89), que só vale nas telas do módulo.
 */
export function AreaDaManutencao() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  useAvisoDoSistema();
  // A ordem de Documentos (e do PHP, MA2): desativado → 404; sem nenhuma
  // permissão → 403 "Acesso negado" (MAN-26); fora do catálogo → 404.
  if (me.modulosDesativados.includes('manutencao'))
    return <PaginaDeErro status={404} mensagem="Módulo não encontrado ou desativado." />;
  if (!temAcessoAo(me, 'manutencao'))
    return (
      <PaginaDeErro status={403} mensagem="Você não tem acesso a este módulo. Solicite ao administrador." />
    );
  if (!me.modulos.some((m) => m.slug === 'manutencao'))
    return <PaginaDeErro status={404} mensagem="Módulo não encontrado ou desativado." />;
  return (
    <div className="man-modulo">
      <Outlet context={{ ...ctx, pode: podeNo(me, 'manutencao') } satisfies ContextoManutencao} />
    </div>
  );
}

export function useManutencao(): ContextoManutencao {
  return useOutletContext<ContextoManutencao>();
}

/**
 * MA89 (assets/manutencao/app.js:130-187): nas telas do módulo, se a pessoa
 * JÁ concedeu a permissão de notificação do navegador (nenhuma tela pede),
 * cada novidade do feed do sino vira uma notificação do sistema com o título
 * (ou "Manutenção") e a mensagem. As do canal de denúncias nunca chegam aqui
 * (o sino não as anuncia, XN4).
 */
function useAvisoDoSistema(): void {
  useEffect(
    () =>
      ouvirNovidades((itens) => {
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
        for (const n of itens) {
          try {
            new Notification(n.titulo || 'Manutenção', { body: n.mensagem || '' });
          } catch {
            // Navegador que só aceita notificação pelo service worker: sem aviso.
          }
        }
      }),
    [],
  );
}

/** Página sem o `.view` do recurso (o 403 do manPagePermission, MA5). */
export function SemPermissao() {
  return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
}

/** Página desconhecida dentro do módulo: o roteador do PHP leva ao Painel (MA7); aqui, à entrada. */
export function PaginaDesconhecidaDaManutencao() {
  return <EntradaDaManutencao />;
}

/**
 * As telas que o app já tem (parte a). O menu do servidor já traz os itens da
 * parte (b) nas posições do PHP (MA265), mas as telas deles chegam com a
 * etapa das telas da 7b: até lá a entrada não leva a eles (o caminho de um
 * deles cai aqui, na página desconhecida do módulo, e daqui no primeiro item
 * que tem tela, sem voltar para si mesmo).
 */
const TEM_TELA = /^\/manutencao\/(equipamentos|os|locais-qr|notificacoes|busca)(\/|$)/;

/**
 * /manutencao (MA7, MA266): o PHP abre o Painel; até a tela dele chegar, o
 * app leva ao primeiro item do menu que a pessoa alcança e que já tem tela (o
 * padrão do X16 de Documentos); sem item, "sem permissão".
 */
export function EntradaDaManutencao() {
  const { modulo } = useManutencao();
  const navegar = useNavigate();
  const destino = modulo?.menu.flatMap((s) => s.itens).find((i) => TEM_TELA.test(i.rota))?.rota;
  useEffect(() => {
    if (destino) void navegar(destino, { replace: true });
  }, [destino, navegar]);
  if (!destino) return <SemPermissao />;
  return null;
}

// ---------------------------------------------------------------------------
// Formatos (M/config.php)

/**
 * formatDate() (MA15): vazio → "-"; 'AAAA-MM-DD' ou 'AAAA-MM-DD hh:mm:ss' →
 * dd/mm/aaaa (com `hora`, dd/mm/aaaa hh:mm); outro texto sai como está. A
 * mesma conta do servidor (Manutencao.formatarDataComoPhp): o dia que não
 * existe normalizado e a hora que não existia em São Paulo (início do
 * horário de verão, até 2018) uma hora depois, como o PHP (fid2-03).
 */
export function formatarData(valor: string | null | undefined, hora = false): string {
  const comHora = hora && valor !== null && valor !== undefined && valor.length > 10;
  return Manutencao.formatarDataComoPhp(valor, comHora ? 'd/m/Y H:i' : 'd/m/Y');
}

/** formatDate($data, 'H:i') de uma data do banco (histórico da OS), com a hora da virada como o PHP (fid2-03). */
export function horaDe(valor: string): string {
  return valor.length > 10 ? Manutencao.formatarDataComoPhp(valor, 'H:i') : '';
}

/** number_format($v, 2, ',', '.') do PHP 8.4 (a mesma função do servidor: fid1-01). */
export function reais(valor: number): string {
  return Manutencao.numeroComoPhp(valor, 2);
}

/** number_format($v, 1, ',', '.') do PHP 8.4. */
export function umaCasa(valor: number): string {
  return Manutencao.numeroComoPhp(valor, 1);
}

/** O float do PHP impresso como texto (`echo 1.5` → "1.5", `echo 2.0` → "2"). */
export function floatComoPhp(valor: number): string {
  return Number.isInteger(valor) ? String(valor) : String(Number(valor.toPrecision(14)));
}

/** `$valor ?? '—'` das telas (o nulo vira travessão; o vazio fica vazio, como o PHP). */
export function ouTraco(valor: string | null | undefined): string {
  return valor ?? '—';
}

// ---------------------------------------------------------------------------
// Selos (assets/manutencao/style.css: badge-<valor>)

const R = Manutencao;

export function SeloCriticidade({ valor }: { valor: string }) {
  return <span className={`badge badge-${valor}`}>{R.rotuloOuCru(R.ROTULOS_CRITICIDADE, valor)}</span>;
}

export function SeloStatusEquipamento({ valor, classe = '' }: { valor: string; classe?: string }) {
  return (
    <span className={`badge badge-${valor}${classe ? ` ${classe}` : ''}`}>
      {R.rotuloOuCru(R.ROTULOS_STATUS_EQUIPAMENTO, valor)}
    </span>
  );
}

/** Status da OS: "Ag. Peça" (histórico, busca) ou, com `lista`, "Aguardando Peça" (MA33, MA59). */
export function SeloStatusOs({ valor, lista = false }: { valor: string; lista?: boolean }) {
  return (
    <span className={`badge badge-${valor}`}>
      {R.rotuloOuCru(lista ? R.ROTULOS_STATUS_OS_LISTA : R.ROTULOS_STATUS_OS, valor)}
    </span>
  );
}

export function SeloAtivo({ valor }: { valor: string }) {
  return <span className={`badge badge-${valor}`}>{valor === 'active' ? 'Ativo' : 'Inativo'}</span>;
}

// ---------------------------------------------------------------------------
// Paginação (paginationLinks, M/config.php:560-590)

/**
 * A primeira, a última e ±2 em volta da atual, com "…" nos saltos; uma página
 * só → nada. Os links mantêm os filtros da URL e trocam só `pagina`.
 */
export function PaginacaoManutencao({ paginacao }: { paginacao: Manutencao.Paginacao }) {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const itens = Manutencao.itensDaPaginacao(paginacao.pagina, paginacao.paginas);
  if (itens.length === 0) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(params);
    q.set('pagina', String(p));
    return `${pathname}?${q.toString()}`;
  };
  return (
    <nav className="pagination man-paginacao" aria-label="Paginação">
      {itens.map((item, i) =>
        item === '…' ? (
          <span key={`r${i}`} className="px-1 text-muted" aria-hidden="true">
            …
          </span>
        ) : (
          <Link
            key={item.pagina}
            to={href(item.pagina)}
            className={item.atual ? 'active' : undefined}
            aria-current={item.atual ? 'page' : undefined}
            aria-label={`Página ${item.pagina}`}
          >
            {item.pagina}
          </Link>
        ),
      )}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Estados dentro de um cartão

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

/** O valor de texto de um campo do FormData (um arquivo vira vazio). */
export function textoDoCampo(valor: FormDataEntryValue | null): string {
  return typeof valor === 'string' ? valor : '';
}

/** Os limites dos campos de data (MA14: min "1900-01-01", max "2100-12-31"). */
export const LIMITES_DE_DATA = { min: L.dataMinima, max: L.dataMaxima } as const;

/** O endereço da página de etiquetas (abre em nova aba, como o target="_blank" do PHP). */
export function urlDasEtiquetas(base: string, ids: number[]): string {
  return ids.length === 1
    ? `${base}/manutencao/equipamentos/etiquetas?id=${ids[0]}`
    : `${base}/manutencao/equipamentos/etiquetas?ids=${ids.join(',')}`;
}
