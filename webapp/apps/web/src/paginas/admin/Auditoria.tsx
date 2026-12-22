/**
 * Log de auditoria da Administração — o `m=admin&a=audit` do PHP
 * (core/controllers/admin.php:1396-1439; docs/porte-nucleo.md NC36): só o
 * administrador global; filtro por módulo ("Todos os módulos", core, admin e
 * os módulos instalados) que troca a lista na hora; colunas Quando, Usuário,
 * Módulo, Ação, Entidade e IP; os detalhes não aparecem.
 *
 * Divergências (docs/porte-nucleo.md §5):
 *  - XN10: o IP vem mascarado (10.0.0.x); o completo de uma linha só por
 *    "Mostrar IP", um POST que registra na auditoria quem viu.
 *  - XN11: 50 por página, por cursor ("Mais antigos"), até o começo da
 *    tabela, em vez das 300 últimas de uma vez.
 *  - PDN3 (corrigido no servidor): o filtro "core" traz também as linhas sem
 *    módulo, que a coluna Módulo rotula "core".
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Nucleo } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { useTituloDaTela } from '../../titulo';

const M = Nucleo.MENSAGENS_NUCLEO;
export const CHAVE_AUDITORIA = ['nucleo', 'auditoria'] as const;

/** date('d/m/Y H:i:s') sobre o texto do banco (recortado, sem reinterpretar o fuso). */
export function quandoCompleto(em: string): string {
  return `${em.slice(8, 10)}/${em.slice(5, 7)}/${em.slice(0, 4)} ${em.slice(11, 19)}`;
}

/** O selo da coluna Módulo: o módulo gravado, ou "core" quando nulo. */
export function SeloDoModulo({ modulo }: { modulo: string | null }) {
  return <span className="badge text-bg-light border">{modulo ?? M.seloModuloNulo}</span>;
}

function CelulaDoIp({ linha }: { linha: Nucleo.LinhaAuditoria }) {
  const [ip, setIp] = useState<string | null | undefined>(undefined);
  const [ocupado, setOcupado] = useState(false);
  const revelado = useRef<HTMLSpanElement>(null);
  // O botão some quando o IP aparece: o foco vai para o IP revelado, e não para o <body> (web1-05).
  useEffect(() => {
    if (ip !== undefined) revelado.current?.focus();
  }, [ip]);
  if (linha.ipMascarado === null) return <>{M.semUsuario}</>;
  if (ip !== undefined)
    return (
      <span ref={revelado} tabIndex={-1} data-teste="ip-revelado">
        {ip ?? M.semUsuario}
      </span>
    );
  async function revelar() {
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await api.post(`/admin/auditoria/${linha.id}/ip`, Nucleo.IpRevelado);
      setIp(r.ip);
    } catch (e) {
      avisar('erro', e instanceof ErroDaApi ? e.message : 'Não foi possível mostrar o IP.');
    } finally {
      setOcupado(false);
    }
  }
  return (
    <span className="d-inline-flex flex-wrap align-items-center gap-1">
      <span data-teste="ip-mascarado">{linha.ipMascarado}</span>
      <button
        type="button"
        className="btn btn-link btn-sm p-0 align-baseline"
        aria-disabled={ocupado}
        onClick={() => void revelar()}
      >
        {M.mostrarIp}
        <span className="visually-hidden">
          {' '}
          de {linha.acao}, {quandoCompleto(linha.em)}
        </span>
      </button>
    </span>
  );
}

export function Auditoria() {
  useTituloDaTela(M.auditoriaAba);
  const { me } = useOutletContext<ContextoShell>();
  const [params, setParams] = useSearchParams();
  const modulo = (params.get('modulo') ?? '').trim();
  const antes = params.get('antes') ?? '';
  const qs = new URLSearchParams({ modulo, antes }).toString();
  const pagina = useQuery({
    queryKey: [...CHAVE_AUDITORIA, qs],
    queryFn: () => api.get(`/admin/auditoria?${qs}`, Nucleo.PaginaAuditoria),
    enabled: me.usuario.admin,
    placeholderData: keepPreviousData,
  });

  // Trocar de página ("Mais antigos"/"Mais recentes") só muda a query: quando a
  // página nova chega, o título vai para a vista e recebe o foco (web1-07) —
  // sem isso a pessoa ficava no meio da página nova, com 30 linhas acima.
  const titulo = useRef<HTMLHeadingElement>(null);
  const antesAnterior = useRef(antes);
  const levarAoTopo = useRef(false);
  if (antesAnterior.current !== antes) {
    antesAnterior.current = antes;
    levarAoTopo.current = true;
  }
  useEffect(() => {
    if (!levarAoTopo.current || !pagina.data || pagina.isPlaceholderData) return;
    levarAoTopo.current = false;
    titulo.current?.scrollIntoView({ block: 'start' });
    titulo.current?.focus({ preventScroll: true });
  });

  // Só o administrador global (Auth::requireGlobalAdmin); o servidor recusa do mesmo jeito.
  if (!me.usuario.admin) return <PaginaDeErro status={403} mensagem={M.acessoRestritoAdmin} />;
  if (pagina.isError && !pagina.data) return <FalhaAoCarregar erro={pagina.error} />;

  const dados = pagina.data;
  // As opções do filtro vêm do servidor; enquanto não chegam, ao menos as fixas e a escolhida.
  const opcoes = [...(dados?.modulos ?? Nucleo.MODULOS_FIXOS_AUDITORIA)];
  if (modulo !== '' && !opcoes.includes(modulo)) opcoes.push(modulo);

  function filtrar(valor: string) {
    // Trocar o módulo volta ao começo (as mais recentes), como o GET do PHP.
    setParams(valor === '' ? {} : { modulo: valor });
  }
  const comFiltro = (extra: Record<string, string>) =>
    `/admin/auditoria?${new URLSearchParams({ ...(modulo ? { modulo } : {}), ...extra }).toString()}`;

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 ref={titulo} tabIndex={-1} className="h4 mb-0">
          <i className="bi bi-journal-text me-2" aria-hidden="true" />
          {M.auditoriaTitulo}
        </h1>
        <form className="d-flex gap-2" role="search" onSubmit={(e) => e.preventDefault()}>
          <label className="visually-hidden" htmlFor="auditoria-modulo">
            Módulo
          </label>
          <select
            id="auditoria-modulo"
            className="form-select form-select-sm"
            value={modulo}
            onChange={(e) => filtrar(e.target.value)}
          >
            <option value="">{M.todosOsModulos}</option>
            {opcoes.map((slug) => (
              <option key={slug} value={slug}>
                {slug}
              </option>
            ))}
          </select>
        </form>
      </div>
      <div className={`card${pagina.isFetching && dados ? ' doc-lista-atualizando' : ''}`}>
        {!dados ? (
          <div className="px-3">
            <Carregando />
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table table-sm table-hover mb-0 tabela-empilhada" data-teste="tabela-auditoria">
              <thead>
                <tr>
                  {M.colunasAuditoria.map((c) => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dados.itens.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-muted text-center py-4">
                      Nenhum registro de auditoria.
                    </td>
                  </tr>
                )}
                {dados.itens.map((l) => (
                  <tr key={l.id}>
                    <td className="text-nowrap" data-rotulo="Quando">
                      {quandoCompleto(l.em)}
                    </td>
                    <td data-rotulo="Usuário">{l.usuario ?? M.semUsuario}</td>
                    <td data-rotulo="Módulo">
                      <SeloDoModulo modulo={l.modulo} />
                    </td>
                    <td data-rotulo="Ação">{l.acao}</td>
                    <td className="small text-muted" data-rotulo="Entidade">
                      {l.entidade}
                    </td>
                    <td className="small text-muted" data-rotulo="IP">
                      <CelulaDoIp linha={l} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {dados && (antes !== '' || dados.proximoAntes !== null) && (
        <nav className="d-flex flex-wrap gap-2 justify-content-end mt-3" aria-label="Páginas da auditoria">
          {antes !== '' && (
            <Link className="btn btn-sm btn-outline-secondary" to={comFiltro({})}>
              <i className="bi bi-chevron-double-left me-1" aria-hidden="true" />
              Mais recentes
            </Link>
          )}
          {dados.proximoAntes !== null && (
            <Link
              className="btn btn-sm btn-outline-secondary"
              to={comFiltro({ antes: String(dados.proximoAntes) })}
            >
              {M.maisAntigos}
              <i className="bi bi-chevron-right ms-1" aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
