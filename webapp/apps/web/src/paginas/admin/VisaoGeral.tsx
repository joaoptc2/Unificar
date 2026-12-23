/**
 * Visão geral da Administração — o `m=admin` (a=index) do PHP
 * (core/controllers/admin.php:241-309; docs/porte-administracao.md
 * AD51–AD54). Como no PHP, duas telas:
 *
 *  - administrador global: "Administração da plataforma" com os quatro
 *    números (Usuários, Ativos, Grupos, Contas Moodle), o alerta da fila de
 *    e-mails (pendentes ou com falha), a atividade recente (as 12 últimas
 *    linhas da auditoria; docs/porte-nucleo.md NC37) e os cartões de
 *    "Configuração dos módulos";
 *  - quem só entra na Administração por um módulo ou pelos layouts
 *    (AdminPanel::canAccess): "Administração", o texto do PHP e os cartões.
 *
 * Sem acesso: 403 "Acesso restrito aos administradores da plataforma.".
 */
import { Link, useOutletContext } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Administracao, Nucleo, type MeResposta } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeAdministrar } from '../../menus';
import { useTituloDaTela } from '../../titulo';
import { CHAVE_AUDITORIA, SeloDoModulo } from './Auditoria';
import { paineisNaTela } from './paineis';

const M = Nucleo.MENSAGENS_NUCLEO;

/** date('d/m H:i') sobre o texto do banco. */
function quandoCurto(em: string): string {
  return `${em.slice(8, 10)}/${em.slice(5, 7)} ${em.slice(11, 16)}`;
}

/** admin_module_cards: um cartão por painel alcançável, com as abas (as escondidas contam) separadas por " · ". */
function CartoesDosModulos({ me }: { me: MeResposta }) {
  const paineis = paineisNaTela(me);
  if (paineis.length === 0) return null;
  return (
    <>
      <h2 className="h6 text-uppercase text-muted mt-4 mb-2">Configuração dos módulos</h2>
      <div className="row g-3">
        {paineis.map((p) => (
          <div className="col-12 col-sm-6 col-lg-4 col-xl-3" key={p.slug}>
            <Link className="card portal-module-card h-100" to={`/admin/${p.slug}`}>
              <div className="card-body d-flex flex-column gap-2">
                <div className="module-icon">
                  <i className={`bi ${p.icone}`} aria-hidden="true" />
                </div>
                <div className="fw-semibold text-body">{p.rotulo}</div>
                <div className="small text-muted">
                  {p.abas.map((a) => a.rotulo).join(Administracao.SEPARADOR_ABAS)}
                </div>
              </div>
            </Link>
          </div>
        ))}
      </div>
    </>
  );
}

const NUMEROS = [
  { chave: 'usuarios', rotulo: 'Usuários', icone: 'bi-people', cor: 'primary' },
  { chave: 'ativos', rotulo: 'Ativos', icone: 'bi-person-check', cor: 'success' },
  { chave: 'grupos', rotulo: 'Grupos', icone: 'bi-diagram-3', cor: 'info' },
  { chave: 'contasMoodle', rotulo: 'Contas Moodle', icone: 'bi-mortarboard', cor: 'secondary' },
] as const;

/** Os quatro números e o alerta da fila (AD52, AD53). */
function Numeros() {
  const visao = useQuery({
    queryKey: ['admin', 'visao-geral'],
    queryFn: () => api.get('/admin/visao-geral', Administracao.VisaoGeral),
  });
  if (visao.isPending) return <Carregando />;
  if (visao.isError) {
    return (
      <div className="alert alert-danger small">Não foi possível carregar os números da plataforma.</div>
    );
  }
  const v = visao.data;
  return (
    <>
      <div className="row g-3 mb-4" data-teste="numeros-da-plataforma">
        {NUMEROS.map((n) => (
          <div className="col-6 col-lg-3" key={n.chave}>
            <div className="card h-100">
              <div className="card-body d-flex align-items-center gap-3">
                <span className={`fs-3 text-${n.cor}`}>
                  <i className={`bi ${n.icone}`} aria-hidden="true" />
                </span>
                <div>
                  <div className="fs-4 fw-semibold">{v[n.chave]}</div>
                  <div className="small text-muted">{n.rotulo}</div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      {(v.fila.pendentes > 0 || v.fila.falhas > 0) && (
        <div className="alert alert-info py-2 small" data-teste="alerta-fila">
          <i className="bi bi-envelope-paper me-1" aria-hidden="true" />
          Fila de e-mails: <strong>{v.fila.pendentes}</strong> pendente(s), <strong>{v.fila.falhas}</strong>{' '}
          com falha — <Link to="/admin/email/fila">gerenciar</Link>.
        </div>
      )}
    </>
  );
}

function AtividadeRecente() {
  const recentes = useQuery({
    queryKey: [...CHAVE_AUDITORIA, 'recentes'],
    queryFn: () => api.get('/admin/auditoria/recentes', Nucleo.AtividadeRecente),
  });
  return (
    <div className="card">
      <div className="card-header">
        <h2 className="h6 mb-0 fw-normal">{M.atividadeRecente}</h2>
      </div>
      {recentes.isPending ? (
        <div className="px-3">
          <Carregando />
        </div>
      ) : recentes.isError ? (
        <div className="card-body text-danger small">Não foi possível carregar a atividade recente.</div>
      ) : (
        <div className="table-responsive">
          <table className="table table-sm mb-0 tabela-empilhada" data-teste="atividade-recente">
            <thead>
              <tr>
                <th scope="col">Quando</th>
                <th scope="col">Usuário</th>
                <th scope="col">Módulo</th>
                <th scope="col">Ação</th>
              </tr>
            </thead>
            <tbody>
              {recentes.data.itens.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-muted text-center py-3">
                    Nenhum registro de auditoria.
                  </td>
                </tr>
              )}
              {recentes.data.itens.map((l) => (
                <tr key={l.id}>
                  <td className="text-nowrap" data-rotulo="Quando">
                    {quandoCurto(l.em)}
                  </td>
                  <td data-rotulo="Usuário">{l.usuario ?? M.semUsuario}</td>
                  <td data-rotulo="Módulo">
                    <SeloDoModulo modulo={l.modulo} />
                  </td>
                  <td data-rotulo="Ação">{l.acao}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function VisaoGeral() {
  useTituloDaTela('Administração');
  const { me } = useOutletContext<ContextoShell>();
  if (!podeAdministrar(me)) return <PaginaDeErro status={403} mensagem={M.acessoRestritoAdmin} />;
  if (!me.usuario.admin) {
    return (
      <>
        <h1 className="h4 mb-3">
          <i className="bi bi-gear me-2" aria-hidden="true" />
          Administração
        </h1>
        <p className="text-muted">
          Você tem acesso às configurações abaixo. A gestão de usuários, grupos e permissões é feita pelos
          administradores da plataforma.
        </p>
        <CartoesDosModulos me={me} />
      </>
    );
  }
  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-gear me-2" aria-hidden="true" />
        Administração da plataforma
      </h1>
      <Numeros />
      <AtividadeRecente />
      <CartoesDosModulos me={me} />
    </>
  );
}
