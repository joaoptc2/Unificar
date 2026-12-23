/**
 * Visão geral da Administração — o `m=admin` (a=index) do PHP
 * (core/controllers/admin.php:241-306). Como no PHP, duas telas:
 *
 *  - administrador global: "Administração da plataforma" com a atividade
 *    recente (as 12 últimas linhas da auditoria; docs/porte-nucleo.md NC37)
 *    e os cartões de "Configuração dos módulos";
 *  - quem só entra na Administração por um módulo ou pelos layouts
 *    (AdminPanel::canAccess): "Administração", o texto do PHP e os cartões.
 *
 * Os quatro números do topo (Usuários, Ativos, Grupos, Contas Moodle) e o
 * alerta da fila de e-mails entram com as telas de usuários e de e-mail, na
 * etapa 3 da migração total; a atividade recente e os cartões são desta.
 * Sem acesso: 403 "Acesso restrito aos administradores da plataforma.".
 */
import { Link, useOutletContext } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Nucleo, type MeResposta } from '@unificar/shared';
import { api } from '../../api';
import { Carregando, PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import {
  abasDoPainelDaManutencao,
  abasDoPainelDeDocumentos,
  podeAdministrar,
  podeConfigurarDocumentos,
  podeConfigurarManutencao,
} from '../../menus';
import { useTituloDaTela } from '../../titulo';
import { CHAVE_AUDITORIA, SeloDoModulo } from './Auditoria';

const M = Nucleo.MENSAGENS_NUCLEO;

/** date('d/m H:i') sobre o texto do banco. */
function quandoCurto(em: string): string {
  return `${em.slice(8, 10)}/${em.slice(5, 7)} ${em.slice(11, 16)}`;
}

/** admin_module_cards: um cartão por módulo cujo painel a pessoa alcança (hoje, Documentos e Manutenção). */
function CartoesDosModulos({ me }: { me: MeResposta }) {
  const cartoes: { rota: string; icone: string; nome: string; abas: string[] }[] = [];
  if (podeConfigurarDocumentos(me))
    cartoes.push({
      rota: '/admin/documentos',
      icone: 'bi-file-earmark-text',
      nome: 'Documentos',
      abas: abasDoPainelDeDocumentos(me),
    });
  if (podeConfigurarManutencao(me))
    cartoes.push({
      rota: '/admin/manutencao',
      icone: 'bi-tools',
      nome: 'Manutenção',
      abas: abasDoPainelDaManutencao(me),
    });
  if (cartoes.length === 0) return null;
  return (
    <>
      <h2 className="h6 text-uppercase text-muted mt-4 mb-2">Configuração dos módulos</h2>
      <div className="row g-3">
        {cartoes.map((c) => (
          <div key={c.rota} className="col-12 col-sm-6 col-lg-4 col-xl-3">
            <Link className="card portal-module-card h-100" to={c.rota}>
              <div className="card-body d-flex flex-column gap-2">
                <div className="module-icon">
                  <i className={`bi ${c.icone}`} aria-hidden="true" />
                </div>
                <div className="fw-semibold text-body">{c.nome}</div>
                <div className="small text-muted">{c.abas.join(' · ')}</div>
              </div>
            </Link>
          </div>
        ))}
      </div>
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
      <AtividadeRecente />
      <CartoesDosModulos me={me} />
    </>
  );
}
