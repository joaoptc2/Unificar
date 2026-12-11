/**
 * Peças comuns das telas do módulo Documentos (parte 1,
 * docs/porte-documentos.md): a porta do módulo, os selos de status e de
 * situação, o ícone do documento, as datas no formato do PHP e a paginação
 * (pagination_html). As classes e os textos são os das views do PHP
 * (modules/documentos/views/documents/*).
 */
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Link, Outlet, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { Documentos } from '@unificar/shared';
import { avisarDocumentos } from '../../avisos';
import { PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeNo, temAcessoAo, type Pode } from '../../permissoes';
import { SeletorDeSetor } from './SeletorDeSetor';

export const M = Documentos.MENSAGENS_DOCUMENTOS;

export interface ContextoDocumentos extends ContextoShell {
  pode: Pode<'documentos'>;
  /** A página de erro do módulo esconde o seletor do setor em foco (fid-05). */
  esconderSeletor: (esconder: boolean) => void;
}

/**
 * Porta das telas de Documentos dentro do shell — o que o index.php da raiz
 * faz antes de entregar a página ao módulo (D5): módulo desativado → 404,
 * sem nenhuma permissão no módulo → 403. Cada tela confere depois a
 * permissão da própria ação (o core_require de cada controller).
 *
 * Em cima de todas as telas do módulo, o seletor do setor em foco (D16).
 * Os avisos das rotas que o navegador abre direto (download: o 303 com
 * ?aviso=<código>, §3.1) viram o aviso da tela — só pelo mapa fixo, nunca
 * com texto vindo da URL.
 */
export function AreaDosDocumentos() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  const [params] = useSearchParams();
  const local = useLocation();
  const navegar = useNavigate();
  const codigo = params.get('aviso');
  const [semSeletor, esconderSeletor] = useState(false);

  useEffect(() => {
    if (codigo === null) return;
    const texto = (Documentos.AVISOS_POR_CODIGO as Record<string, string>)[codigo];
    const tipo = codigo === 'arquivo-enviado' ? 'info' : 'erro';
    if (texto) avisarDocumentos(tipo, texto, local.pathname);
    const resto = new URLSearchParams(params);
    resto.delete('aviso');
    const qs = resto.toString();
    void navegar(`${local.pathname}${qs ? `?${qs}` : ''}`, { replace: true });
  }, [codigo, params, local.pathname, navegar]);

  if (me.modulosDesativados.includes('documentos'))
    return <PaginaDeErro status={404} mensagem={M.moduloDesativado} />;
  if (!temAcessoAo(me, 'documentos')) return <PaginaDeErro status={403} mensagem={M.semAcessoAoModulo} />;
  if (!me.modulos.some((m) => m.slug === 'documentos'))
    return <PaginaDeErro status={404} mensagem={M.moduloDesativado} />;
  return (
    <div className="doc-modulo">
      {!semSeletor && <SeletorDeSetor />}
      <Outlet
        context={{ ...ctx, pode: podeNo(me, 'documentos'), esconderSeletor } satisfies ContextoDocumentos}
      />
    </div>
  );
}

export function useDocumentos(): ContextoDocumentos {
  return useOutletContext<ContextoDocumentos>();
}

/**
 * A página de erro de uma tela do módulo (o 403 do core_require, o 404 da
 * ação desconhecida): como o Core\Layout::renderError do PHP, sem a barra do
 * setor em foco — no PHP o seletor só entra pela view() do módulo
 * (M/includes/helpers.php:166-171), e a página de erro não passa por ela
 * (fid-05).
 */
export function PaginaDeErroDoModulo({ status, mensagem }: { status: number; mensagem: string }) {
  const { esconderSeletor } = useDocumentos();
  useLayoutEffect(() => {
    esconderSeletor(true);
    return () => esconderSeletor(false);
  }, [esconderSeletor]);
  return <PaginaDeErro status={status} mensagem={mensagem} />;
}

/** Página desconhecida dentro do módulo (M/index.php:93). */
export function PaginaDesconhecidaDoModulo() {
  return <PaginaDeErroDoModulo status={404} mensagem={M.paginaNaoEncontrada} />;
}

/**
 * /documentos (X16): o PHP abre o Dashboard (parte 2); o app novo leva aos
 * controlados quando há documents.view, senão ao primeiro item do menu.
 */
export function EntradaDosDocumentos() {
  const { pode, modulo } = useDocumentos();
  const navegar = useNavigate();
  const primeiro = modulo?.menu.flatMap((s) => s.itens)[0];
  const destino = pode('documents.view') ? '/documentos/controlados' : primeiro;
  useEffect(() => {
    if (typeof destino === 'string') void navegar(destino, { replace: true });
    else if (destino?.externo) window.location.assign(destino.rota);
    else if (destino) void navegar(destino.rota, { replace: true });
  }, [destino, navegar]);
  if (!destino) return <PaginaDeErroDoModulo status={403} mensagem={M.semPermissao} />;
  return null;
}

// ---------------------------------------------------------------------------
// Formatos (M/includes/helpers.php:202-210)
// ---------------------------------------------------------------------------

/** empty() do PHP num texto: vazio, nulo ou "0". */
export function vazio(v: string | null | undefined): boolean {
  return v === null || v === undefined || v === '' || v === '0';
}

/** `$valor ?: '—'` das views. */
export function ouTraco(v: string | null | undefined): string {
  return vazio(v) ? '—' : (v as string);
}

/** format_date(): 'AAAA-MM-DD' → dd/mm/aaaa; vazio → "—". */
export function dataBr(valor: string | null | undefined): string {
  if (!valor) return '—';
  return `${valor.slice(8, 10)}/${valor.slice(5, 7)}/${valor.slice(0, 4)}`;
}

/** format_datetime(): 'AAAA-MM-DD HH:MM:SS' → dd/mm/aaaa hh:mm; vazio → "—". */
export function dataHoraBr(valor: string | null | undefined): string {
  if (!valor) return '—';
  return `${dataBr(valor)} ${valor.slice(11, 16)}`;
}

// ---------------------------------------------------------------------------
// Selos e ícones (views/documents/index.php, view.php)
// ---------------------------------------------------------------------------

const CLASSES_STATUS: Record<Documentos.StatusDocumento, string> = {
  draft: 'bg-secondary',
  pending_review: 'bg-warning text-dark',
  approved: 'bg-success',
  expired: 'bg-danger',
  archived: 'bg-dark',
};

/** Selo do status ($status_labels das views). */
export function SeloStatus({
  status,
  pequeno = false,
}: {
  status: Documentos.StatusDocumento;
  pequeno?: boolean;
}) {
  return (
    <span className={`badge ${CLASSES_STATUS[status]}${pequeno ? ' doc-selo-pequeno' : ''}`}>
      {Documentos.ROTULOS_STATUS_DOCUMENTO[status]}
    </span>
  );
}

const CLASSES_SITUACAO: Record<Documentos.ClasseSituacao, string> = {
  vencido: 'badge-vencido',
  proximo: 'badge-proximo',
  valido: 'badge-valido',
  sem_validade: 'bg-light text-dark',
};

/** Selo da situação pela contagem de dias (D27): "Vence em N dias", "Sem validade"... */
export function SeloSituacao({ dias }: { dias: number | null }) {
  const s = Documentos.situacaoDaValidade(dias);
  return <span className={`badge ${CLASSES_SITUACAO[s.classe]}`}>{s.rotulo}</span>;
}

/** Ícone antes do título: "Escrito no sistema" (editor) ou o da extensão (file_icon). */
export function IconeDoDocumento({
  origem,
  extensao,
}: {
  origem: Documentos.OrigemDocumento;
  extensao: string | null;
}) {
  if (origem === 'editor')
    return (
      <i
        className="bi bi-file-earmark-richtext text-primary me-1"
        title="Escrito no sistema"
        aria-hidden="true"
      />
    );
  if (extensao) return <i className={`bi ${Documentos.iconeDoArquivo(extensao)} me-1`} aria-hidden="true" />;
  return null;
}

// ---------------------------------------------------------------------------
// Paginação (pagination_html: «, 1, …, atual ± 2, …, última, »)
// ---------------------------------------------------------------------------

export function Paginacao({
  paginacao,
  rotulo,
}: {
  paginacao: Documentos.Paginacao;
  /** Nome acessível da navegação. */
  rotulo: string;
}) {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const { pagina: atual, paginas } = paginacao;
  if (paginas <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(params);
    q.delete('pagina');
    q.set('pagina', String(p));
    return `${pathname}?${q.toString()}`;
  };
  const itens: ReactNode[] = [];
  const link = (
    p: number,
    texto: ReactNode,
    chave: string,
    opcoes: { inativo?: boolean; ativo?: boolean; nome?: string } = {},
  ) => (
    <li
      key={chave}
      className={`page-item${opcoes.inativo ? ' disabled' : ''}${opcoes.ativo ? ' active' : ''}`}
    >
      {opcoes.inativo ? (
        <span className="page-link" aria-label={opcoes.nome}>
          {texto}
        </span>
      ) : (
        <Link
          className="page-link"
          to={href(p)}
          aria-label={opcoes.nome}
          aria-current={opcoes.ativo ? 'page' : undefined}
        >
          {texto}
        </Link>
      )}
    </li>
  );
  itens.push(link(Math.max(1, atual - 1), '«', 'ant', { inativo: atual <= 1, nome: 'Página anterior' }));
  const inicio = Math.max(1, atual - 2);
  const fim = Math.min(paginas, atual + 2);
  if (inicio > 1) {
    itens.push(link(1, '1', 'p1'));
    if (inicio > 2)
      itens.push(
        <li key="r1" className="page-item disabled">
          <span className="page-link">…</span>
        </li>,
      );
  }
  for (let p = inicio; p <= fim; p++) itens.push(link(p, String(p), `p${p}`, { ativo: p === atual }));
  if (fim < paginas) {
    if (fim < paginas - 1)
      itens.push(
        <li key="r2" className="page-item disabled">
          <span className="page-link">…</span>
        </li>,
      );
    itens.push(link(paginas, String(paginas), `p${paginas}`));
  }
  itens.push(
    link(Math.min(paginas, atual + 1), '»', 'prox', { inativo: atual >= paginas, nome: 'Próxima página' }),
  );
  return (
    <nav className="mt-3" aria-label={rotulo}>
      <ul className="pagination pagination-sm justify-content-center mb-0 flex-wrap">{itens}</ul>
    </nav>
  );
}

/** Erro de uma consulta dentro de um cartão: o texto da API e "Tentar de novo". */
export function FalhaNaLista({ mensagem, tentar }: { mensagem: string; tentar: () => void }) {
  return (
    <div className="text-center text-danger py-5" role="alert">
      <i className="bi bi-exclamation-triangle display-6 d-block mb-2" aria-hidden="true" />
      {mensagem}{' '}
      <button type="button" className="btn btn-link btn-sm" onClick={tentar}>
        Tentar de novo
      </button>
    </div>
  );
}

export { CHAVE } from './chaves';
