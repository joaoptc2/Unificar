/**
 * Contador de notificações do módulo no topo (D121: notifications/count e
 * api/notifications-count — `{count}` das não lidas do módulo). No PHP o
 * contador existe mas nenhuma tela o usa (o app.js procura um #notif-badge
 * que não existe); aqui ele aparece no topo enquanto a pessoa está nas telas
 * de Documentos e leva à tela de notificações do módulo.
 */
import { NavLink } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Documentos } from '@unificar/shared';
import { api } from '../../api';
import { CHAVE } from './chaves';

export const CHAVE_CONTAGEM = [...CHAVE, 'notificacoes', 'contagem'] as const;

export function SinoDosDocumentos() {
  const consulta = useQuery({
    queryKey: CHAVE_CONTAGEM,
    queryFn: () => api.get('/documentos/notificacoes/contagem', Documentos.ContagemNotificacoesResposta),
    refetchInterval: 60_000,
    staleTime: 15_000,
  });
  const n = consulta.data?.naoLidas ?? 0;
  const rotulo =
    n === 0 ? 'Notificações de Documentos' : `Notificações de Documentos: ${n} não lida${n === 1 ? '' : 's'}`;
  return (
    <li className="nav-item">
      <NavLink
        to="/documentos/notificacoes"
        className={({ isActive }) => `nav-link position-relative px-2${isActive ? ' active' : ''}`}
        aria-label={rotulo}
        title={rotulo}
      >
        <i className="bi bi-bell fs-5" aria-hidden="true" />
        {n > 0 && (
          <span
            className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger doc-sino-contador"
            aria-hidden="true"
            data-teste="contador-notificacoes"
          >
            {n > 99 ? '99+' : n}
          </span>
        )}
        <span className="d-lg-none ms-2">Notificações</span>
      </NavLink>
    </li>
  );
}
