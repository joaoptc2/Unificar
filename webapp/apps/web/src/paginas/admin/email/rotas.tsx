/**
 * Administração > E-mail (docs/porte-administracao.md AD65–AD92;
 * C/admin_mail.php:175-229): o título com o estado do envio, o alerta da
 * trava (MAIL_LOCK, DA5) e as sete abas, nesta ordem: Configuração, Layout,
 * Teste de entrega, Recebimento, Fila, Diagnóstico e Histórico de testes.
 * Cada aba é uma rota (/admin/email, /layout, /teste, /recebimento, /fila,
 * /diagnostico, /historico[/:id]) — os mesmos destinos que o tradutor dá aos
 * endereços antigos (AD120).
 */
import { NavLink, Outlet, useOutletContext, type RouteObject } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Administracao } from '@unificar/shared';
import { api } from '../../../api';
import { PaginaDeErro } from '../../../componentes/Estados';
import type { ContextoShell } from '../../../componentes/Shell';
import { CHAVES_ADMIN, OPCOES_DE_FORMULARIO } from '../comum';
import { AbaConfiguracao } from './Configuracao';
import { AbaDiagnostico, AbaFila } from './FilaDiagnostico';
import { AbaLayout } from './Layout';
import { AbaRecebimento } from './Recebimento';
import { AbaHistorico, AbaTeste, DetalheDoTeste } from './Testes';

export const CHAVE_CONFIG_EMAIL = [...CHAVES_ADMIN.email, 'configuracao'] as const;

export function useConfiguracaoEmail() {
  return useQuery({
    queryKey: CHAVE_CONFIG_EMAIL,
    queryFn: () => api.get('/admin/email/configuracao', Administracao.ConfiguracaoEmailTela),
    ...OPCOES_DE_FORMULARIO,
  });
}

function MolduraEmail() {
  const ctx = useOutletContext<ContextoShell>();
  const config = useConfiguracaoEmail();
  const v = config.data?.valores;
  return (
    <>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-envelope-at me-2" aria-hidden="true" />
          E-mail
        </h1>
        {v && (
          <span className="ms-auto small text-muted" data-teste="estado-do-envio">
            {v.enabled === '1' ? (
              <span className="badge text-bg-success">envio ligado</span>
            ) : (
              <span className="badge text-bg-secondary">envio desligado</span>
            )}{' '}
            {v.host ? `· SMTP ${v.host}:${v.port}` : '· sem servidor SMTP'}
          </span>
        )}
      </div>
      {config.data?.travada && (
        <div className="alert alert-info d-flex gap-2">
          <i className="bi bi-lock" aria-hidden="true" />
          <div>
            A configuração está travada no <code>webapp.env</code> (<code>MAIL_LOCK</code>). Os valores abaixo
            são os do arquivo e a gravação está desabilitada — o teste de entrega continua funcionando.
          </div>
        </div>
      )}
      <nav aria-label="Abas do e-mail">
        <ul className="nav nav-tabs mb-3 abas-email">
          {Administracao.ABAS_EMAIL.map((a) => (
            <li className="nav-item" key={a.chave}>
              <NavLink
                className="nav-link"
                to={a.caminho ? `/admin/email/${a.caminho}` : '/admin/email'}
                end={a.caminho === ''}
              >
                <i className={`bi ${a.icone} me-1`} aria-hidden="true" />
                {a.rotulo}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet context={ctx} />
    </>
  );
}

export const rotasDoEmail: RouteObject = {
  path: 'email',
  element: <MolduraEmail />,
  children: [
    { index: true, element: <AbaConfiguracao /> },
    { path: 'layout', element: <AbaLayout /> },
    { path: 'teste', element: <AbaTeste /> },
    { path: 'recebimento', element: <AbaRecebimento /> },
    { path: 'fila', element: <AbaFila /> },
    { path: 'diagnostico', element: <AbaDiagnostico /> },
    { path: 'historico', element: <AbaHistorico /> },
    { path: 'historico/:id', element: <DetalheDoTeste /> },
    { path: '*', element: <PaginaDeErro status={404} mensagem="Aba desconhecida." /> },
  ],
};
