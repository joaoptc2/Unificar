/**
 * Peças comuns das telas da Administração do núcleo
 * (docs/porte-administracao.md): a recusa de quem não é admin global, as
 * chaves das consultas, a lista de módulos (ordem, nome e ícone do hospital,
 * para as árvores de permissões e as colunas) e o selo de nível dos itens
 * de verificação (checkup e diagnóstico do e-mail).
 */
import { Outlet, useOutletContext } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Administracao, CATALOGO, Nucleo, ehSlug } from '@unificar/shared';
import { api } from '../../api';
import type { TipoAviso } from '../../avisos';
import { PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';

export const CHAVES_ADMIN = {
  usuarios: ['admin', 'usuarios'] as const,
  grupos: ['admin', 'grupos'] as const,
  modulos: ['admin', 'modulos'] as const,
  configuracoes: ['admin', 'configuracoes'] as const,
  email: ['admin', 'email'] as const,
};

/**
 * As telas do núcleo exigem o admin global (Auth::requireGlobalAdmin, 403
 * "Acesso restrito aos administradores da plataforma."). O servidor recusa
 * do mesmo jeito; aqui a tela nem pede os dados. Rota-mãe das telas do
 * admin global: passa o contexto do shell adiante.
 */
export function AreaDoAdmin() {
  const ctx = useOutletContext<ContextoShell>();
  if (!ctx.me.usuario.admin) {
    return <PaginaDeErro status={403} mensagem={Nucleo.MENSAGENS_NUCLEO.acessoRestritoAdmin} />;
  }
  return <Outlet context={ctx} />;
}

export interface ModuloDaArvore {
  slug: string;
  nome: string;
  icone: string;
}

/**
 * Opções das consultas que alimentam um formulário remontado quando os dados
 * chegam (key = dataUpdatedAt, para voltar com o que ficou no banco depois de
 * gravar): nada de buscar de novo sozinho — com a aba voltando ao foco, com a
 * rede voltando ou com a tela reaberta sobre uma cópia em cache —, senão o
 * formulário é refeito e o que a pessoa digitou some sem aviso (achado do
 * roteiro no ambiente de testes, porte-administracao.md §16). Gravar invalida
 * a consulta e o formulário volta com o que ficou; sair da tela descarta a
 * cópia, e a volta busca de novo antes de mostrar o formulário. O mesmo
 * cuidado do editor da Intranet.
 */
export const OPCOES_DE_FORMULARIO = {
  staleTime: Infinity,
  gcTime: 0,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

/** Administração > Módulos: as linhas na ordem da tabela modules (só lê, XA14). */
export function useModulosAdmin() {
  return useQuery({
    queryKey: CHAVES_ADMIN.modulos,
    queryFn: () => api.get('/admin/modulos', Administracao.ListaModulosAdmin),
  });
}

/**
 * Os módulos do catálogo com permissões, na ordem da Administração >
 * Módulos, com o nome e o ícone do hospital (Modules::all()). Sem a lista
 * (ainda carregando), a ordem e os nomes do catálogo.
 */
export function modulosDaArvore(lista: Administracao.LinhaModuloAdmin[] | undefined): ModuloDaArvore[] {
  const comCatalogo = (slug: string) => ehSlug(slug) && Object.keys(CATALOGO[slug].permissoes).length > 0;
  if (!lista) {
    return Object.entries(CATALOGO)
      .filter(([slug]) => comCatalogo(slug))
      .map(([slug, c]) => ({ slug, nome: c.nome, icone: c.icone }));
  }
  return lista
    .filter((m) => !m.semCatalogo && comCatalogo(m.slug))
    .map((m) => ({ slug: m.slug, nome: m.rotulo ?? m.nome, icone: m.iconeProprio ?? m.icone }));
}

/** O tipo do aviso do servidor ('success' | 'info' | 'warning') no tipo da tela. */
export function tipoDoAviso(tipo: 'success' | 'info' | 'warning'): TipoAviso {
  return tipo === 'success' ? 'sucesso' : tipo === 'warning' ? 'aviso' : 'info';
}

const CLASSE_NIVEL: Record<Administracao.NivelVerificacao, string> = {
  ok: 'text-bg-success',
  aviso: 'text-bg-warning',
  erro: 'text-bg-danger',
  info: 'text-bg-secondary',
};

/** core_mail_badge: "ok", "atenção", "problema" ou "info". */
export function SeloDoNivel({ nivel }: { nivel: Administracao.NivelVerificacao }) {
  return <span className={`badge ${CLASSE_NIVEL[nivel]}`}>{Administracao.ROTULOS_NIVEL[nivel]}</span>;
}

/** core_mail_checklist: a lista de itens com o selo do nível ("Nada a mostrar." vazia). */
export function ListaDeVerificacao({ itens }: { itens: Administracao.ItemVerificacao[] }) {
  if (itens.length === 0) return <p className="text-muted mb-0 p-3">Nada a mostrar.</p>;
  return (
    <ul className="list-group list-group-flush">
      {itens.map((i, n) => (
        <li className="list-group-item d-flex gap-3 align-items-start" key={n}>
          <div className="selo-verificacao">
            <SeloDoNivel nivel={i.nivel} />
          </div>
          <div>
            <div className="fw-semibold">{i.titulo}</div>
            <div className="small text-muted">{i.detalhe}</div>
            {i.acao && (
              <div className="small mt-1">
                <i className="bi bi-arrow-right-short" aria-hidden="true" />
                <strong>O que fazer:</strong> {i.acao}
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
