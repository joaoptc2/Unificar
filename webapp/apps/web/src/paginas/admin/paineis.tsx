/**
 * Moldura dos painéis de configuração dos módulos na Administração
 * (docs/porte-administracao.md AD54–AD56; C/admin.php:313-388,
 * N/AdminPanel.php:160-185): o cabeçalho "<ícone> <rótulo> — configuração"
 * com "Abrir o módulo", a barra de abas (a escondida só aparece quando é a
 * aberta) e o conteúdo da aba, que cada porte de módulo entrega.
 *
 * O que a pessoa alcança vem do servidor (`paineis` do /auth/me: só as abas
 * alcançáveis, só módulos ativos; a declaração é
 * Administracao.PAINEIS_DOS_MODULOS, conferida contra os module.php). Aqui
 * fica só o que é da tela: o caminho da web de cada aba e onde fica o
 * módulo. Um painel entra no menu e nos cartões quando o porte do módulo
 * registra as telas dele em TELAS_DOS_PAINEIS (hoje, Documentos,
 * Manutenção, Comunicação e RH); os demais entram com o porte de cada um.
 *
 * As recusas são as do PHP: sem painel, sem declaração ou módulo desativado
 * → 404 "Este módulo não possui painel de configuração."; nenhuma aba
 * alcançável → 403 "Você não tem permissão para configurar este módulo.";
 * aba pedida sem permissão → 403 "Você não tem permissão para esta
 * configuração."; sem aba → a primeira alcançável.
 */
import { useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router';
import { Administracao, type MeResposta } from '@unificar/shared';
import { PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeNo, type Pode } from '../../permissoes';
import type { Slug } from '@unificar/shared';

const M = Administracao.MENSAGENS_ADMINISTRACAO;

export interface TelaDoPainel {
  /** "Abrir o módulo". */
  modulo: string;
  /** Caminho da web (depois de /admin/<slug>/) de cada aba que tem lugar na barra. */
  caminhos: Readonly<Record<string, string>>;
  /** A aba do caminho atual (o resto depois de /admin/<slug>/); null = desconhecida. */
  abaDoCaminho: (resto: string) => string | null;
}

/** As telas dos painéis que já existem no app, por módulo. */
export const TELAS_DOS_PAINEIS: Readonly<Partial<Record<Slug, TelaDoPainel>>> = {
  documentos: {
    modulo: '/documentos',
    caminhos: { sectors: 'setores', categories: 'categorias' },
    abaDoCaminho: (resto) => {
      if (/^setores\/[^/]+\/usuarios\/?$/.test(resto)) return 'sector_users';
      if (/^setores\/?$/.test(resto)) return 'sectors';
      if (/^categorias\/?$/.test(resto)) return 'categories';
      return null;
    },
  },
  // Comunicação (docs/porte-chat.md CH38–CH40): a moldura é a do próprio
  // módulo (paginas/admin/chat/Painel.tsx); aqui, o menu e o cartão.
  chat: {
    modulo: '/chat',
    caminhos: { categories: 'categorias', emojis: 'emojis', settings: 'mensagens' },
    abaDoCaminho: (resto) => {
      if (/^categorias\/?$/.test(resto)) return 'categories';
      if (/^emojis\/?$/.test(resto)) return 'emojis';
      if (/^mensagens\/?$/.test(resto)) return 'settings';
      return null;
    },
  },
  // Manutenção, parte (a) (docs/porte-manutencao.md MA22): Setores e Categorias de equipamentos.
  manutencao: {
    modulo: '/manutencao',
    caminhos: { sectors: 'setores', categories: 'categorias' },
    abaDoCaminho: (resto) => {
      if (/^setores\/?$/.test(resto)) return 'sectors';
      if (/^categorias\/?$/.test(resto)) return 'categories';
      return null;
    },
  },
  // RH, parte (a) (docs/porte-rh.md RHA31–RHA38, RHA67–RHA70): Departamentos,
  // Cargos e Acessos; parte (b) (RHB63): Vacinas; parte (c) (RHC4): Aniversariantes (A4).
  rh: {
    modulo: '/rh',
    caminhos: {
      departments: 'departamentos',
      positions: 'cargos',
      access: 'acessos',
      // parte (c): início
      birthdays: 'aniversariantes',
      // parte (c): fim
      vaccines: 'vacinas',
    },
    abaDoCaminho: (resto) => {
      if (/^departamentos(\/novo|\/[^/]+\/editar)?\/?$/.test(resto)) return 'departments';
      if (/^cargos(\/novo|\/[^/]+\/editar)?\/?$/.test(resto)) return 'positions';
      if (/^acessos(\/reenvio)?\/?$/.test(resto)) return 'access';
      if (/^vacinas\/?$/.test(resto)) return 'vaccines';
      // parte (c): início
      if (/^aniversariantes\/?$/.test(resto)) return 'birthdays';
      // parte (c): fim
      return null;
    },
  },
};

/**
 * Os painéis que a pessoa alcança e que têm tela no app (menu e cartões da
 * Visão geral): só entra o painel com ao menos uma aba alcançável que já tem
 * tela (no RH, desde a parte (c), todas as abas do module.php têm tela).
 */
export function paineisNaTela(me: MeResposta): Administracao.PainelDaPessoa[] {
  return me.paineis.filter((p) => {
    const tela = TELAS_DOS_PAINEIS[p.slug as Slug];
    return tela !== undefined && p.abas.some((a) => a.escondida || tela.caminhos[a.chave] !== undefined);
  });
}

export interface ContextoPainel<S extends Slug = Slug> extends ContextoShell {
  pode: Pode<S>;
  painel: Administracao.PainelDaPessoa;
}

/** O contexto da moldura, para as abas de um módulo. */
export function useContextoPainel<S extends Slug>(): ContextoPainel<S> {
  return useOutletContext<ContextoPainel<S>>();
}

export function MolduraDoPainel({ slug, classe }: { slug: Slug; classe?: string }) {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  const { pathname } = useLocation();
  const tela = TELAS_DOS_PAINEIS[slug];
  const declaracao = Administracao.PAINEIS_DOS_MODULOS[slug];
  if (!tela || !declaracao || me.modulosDesativados.includes(slug)) {
    return <PaginaDeErro status={404} mensagem={M.painelInexistente} />;
  }
  const painel = me.paineis.find((p) => p.slug === slug);
  if (!painel || painel.abas.length === 0) {
    return <PaginaDeErro status={403} mensagem={M.painelSemPermissao} />;
  }
  const raiz = `/admin/${slug}`;
  const resto = pathname.startsWith(`${raiz}/`) ? pathname.slice(raiz.length + 1) : '';
  const aba = resto === '' ? null : tela.abaDoCaminho(resto);
  if (resto !== '' && aba !== null && !painel.abas.some((a) => a.chave === aba)) {
    return <PaginaDeErro status={403} mensagem={M.abaSemPermissao} />;
  }
  return (
    <div className={classe}>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <h1 className="h5 mb-0 text-muted">
          <i className={`bi ${painel.icone} me-1`} aria-hidden="true" />
          {painel.rotulo} <span className="text-muted fw-normal">— configuração</span>
        </h1>
        <NavLink className="btn btn-sm btn-outline-secondary ms-auto" to={tela.modulo}>
          <i className="bi bi-box-arrow-up-right me-1" aria-hidden="true" />
          {M.abrirModulo}
        </NavLink>
      </div>
      <nav aria-label="Abas da configuração">
        <ul className="nav nav-tabs mb-3 admin-module-tabs">
          {painel.abas
            // A aba que ainda não tem tela no app (de outra parte do porte) não aparece.
            .filter((a) => (a.escondida ? a.chave === aba : tela.caminhos[a.chave] !== undefined))
            .map((a) => {
              const caminho = a.escondida ? pathname : `${raiz}/${tela.caminhos[a.chave] ?? a.chave}`;
              return (
                <li className="nav-item" key={a.chave}>
                  <NavLink className="nav-link" to={caminho} end>
                    <i className={`bi ${a.icone} me-1`} aria-hidden="true" />
                    {a.rotulo}
                  </NavLink>
                </li>
              );
            })}
        </ul>
      </nav>
      <Outlet context={{ ...ctx, pode: podeNo(me, slug), painel } satisfies ContextoPainel} />
    </div>
  );
}

/** Sem aba no endereço: a primeira alcançável que tem lugar na barra (admin.php: array_key_first). */
export function PrimeiraAbaDoPainel({ slug }: { slug: Slug }) {
  const { painel } = useContextoPainel();
  const navegar = useNavigate();
  const tela = TELAS_DOS_PAINEIS[slug];
  const primeira = painel.abas.find((a) => !a.escondida && tela?.caminhos[a.chave]);
  useEffect(() => {
    if (primeira && tela) void navegar(`/admin/${slug}/${tela.caminhos[primeira.chave]}`, { replace: true });
  }, [primeira, tela, slug, navegar]);
  // Só abas sem tela no app (de outra parte do porte): não há o que abrir.
  if (!primeira) return <PaginaDeErro status={404} mensagem={M.painelInexistente} />;
  return null;
}
