/**
 * Peças comuns das telas do Meu espaço (docs/porte-meu-espaco.md, §3.2): a
 * porta do módulo, as permissões, as datas no formato do PHP e a gravação
 * com o aviso de volta. Tudo aqui é PESSOAL (MS3): nenhuma consulta leva o id
 * de outra pessoa; o servidor filtra por quem está logado. Nada do módulo vai
 * para o localStorage nem para o cache do service worker (DMS11): as
 * respostas chegam com `no-store` e as consultas vivem só na memória.
 */
import { useQueryClient } from '@tanstack/react-query';
import { Outlet, useOutletContext } from 'react-router';
import { Meu } from '@unificar/shared';
import { ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { PaginaDeErro, SEM_PERMISSAO } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeNo, temAcessoAo, type Pode } from '../../permissoes';

export const M = Meu.MENSAGENS_MEU;
export const N = Meu.NOVAS_MENSAGENS_MEU;

export interface ContextoMeu extends ContextoShell {
  pode: Pode<'meu'>;
}

/**
 * Porta das telas do Meu espaço — o que o index.php faz antes de entregar a
 * página ao módulo: módulo desativado → 404; sem nenhuma permissão no módulo
 * (todas negadas por chave) → 403. Cada tela confere depois a da página
 * (MS8), e o servidor confere de novo em cada rota.
 */
export function AreaDoMeu() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  if (me.modulosDesativados.includes('meu'))
    return <PaginaDeErro status={404} mensagem="Módulo não encontrado ou desativado." />;
  if (!temAcessoAo(me, 'meu'))
    return (
      <PaginaDeErro status={403} mensagem="Você não tem acesso a este módulo. Solicite ao administrador." />
    );
  return (
    <div className="meu-modulo">
      <Outlet context={{ ...ctx, pode: podeNo(me, 'meu') } satisfies ContextoMeu} />
    </div>
  );
}

export function useMeu(): ContextoMeu {
  return useOutletContext<ContextoMeu>();
}

/** A recusa de uma página do módulo (core_require): 403 com o texto do núcleo. */
export function SemPermissao() {
  return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
}

/** Página desconhecida no Meu espaço (index.php; MS6). */
export function PaginaDesconhecidaDoMeu() {
  return <PaginaDeErro status={404} mensagem={M.paginaNaoEncontrada} />;
}

// ---------------------------------------------------------------------------
// Datas (o date() do PHP sobre os textos do banco)

/** 'AAAA-MM-DD…' → d/m/Y. */
export function dataBr(d: string | null | undefined): string {
  if (!d) return '';
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
}

/** 'AAAA-MM-DD…' → d/m. */
export function diaMes(d: string): string {
  return `${d.slice(8, 10)}/${d.slice(5, 7)}`;
}

/** 'AAAA-MM-DD HH:MM:SS' → H:i. */
export function hora(d: string): string {
  return d.slice(11, 16);
}

/** 'AAAA-MM-DD HH:MM:SS' → d/m/Y H:i. */
export function dataHoraBr(d: string | null | undefined): string {
  return d ? `${dataBr(d)} ${hora(d)}` : '';
}

/** O dia de hoje no relógio de São Paulo (MS4), AAAA-MM-DD. */
export function hojeEmSaoPaulo(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: Meu.FUSO_MEU,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora);
}

/** Soma dias a um AAAA-MM-DD (sem fuso: dia de calendário). */
export function somarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** Dia da semana ISO (1 = segunda … 7 = domingo) de um AAAA-MM-DD. */
export function diaDaSemana(iso: string): number {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number) as [number, number, number];
  return ((new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 6) % 7) + 1;
}

/** number_format(centavos / 100, 2, ',', '.'). */
export function dolares(centavos: number): string {
  const [inteiro, frac] = (Math.round(centavos) / 100).toFixed(2).split('.') as [string, string];
  return `${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${frac}`;
}

/** Texto com as quebras de linha do nl2br(core_e(...)) do PHP (o React já escapa). */
export function ComQuebras({ texto }: { texto: string }) {
  const linhas = texto.split(/\r\n|\r|\n/);
  return (
    <>
      {linhas.map((l, i) => (
        <span key={i}>
          {i > 0 && <br />}
          {l}
        </span>
      ))}
    </>
  );
}

/**
 * html_entity_decode do que o sanitizador gravou: a edição da nota mostra o
 * texto como foi digitado (correção já em produção, notas.php:102; MS44).
 * Só entidades: as marcas continuam como estão, como no PHP.
 */
export function decodificarEntidades(html: string): string {
  const nomeadas: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return html.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (todo, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : todo;
    }
    return nomeadas[e.toLowerCase()] ?? todo;
  });
}

// ---------------------------------------------------------------------------
// Gravação

/** A mensagem da recusa da API (ou a falha de rede) para o aviso da tela. */
export function textoDoErro(e: unknown): string {
  if (e instanceof ErroDaApi) return e.message;
  return 'Não foi possível concluir. Tente novamente.';
}

/**
 * Grava, mostra o aviso que o PHP mostraria e recarrega as consultas do
 * módulo. Devolve o resultado (ou null na recusa, já avisada).
 */
export function useGravar() {
  const cliente = useQueryClient();
  return async function gravar<T extends object>(
    acao: () => Promise<T>,
    opcoes: {
      rota?: string;
      silencioso?: boolean;
      /**
       * Antes de recarregar as listas (a exclusão do que está aberto na
       * edição): sai da edição, para a tela não pedir de novo o que acabou de
       * sumir (404), como o redirect do PHP depois de excluir. A navegação
       * vai com `flushSync`, para a tela sair da edição antes do recarregar.
       */
      antesDeRecarregar?: () => unknown;
    } = {},
  ): Promise<T | null> {
    try {
      const r = await acao();
      const mensagem = 'mensagem' in r && typeof r.mensagem === 'string' ? r.mensagem : '';
      if (!opcoes.silencioso && mensagem) avisar('sucesso', mensagem, opcoes.rota);
      await opcoes.antesDeRecarregar?.();
      await cliente.invalidateQueries({ queryKey: ['meu'] });
      return r;
    } catch (e) {
      avisar('erro', textoDoErro(e));
      // O aviso fica no topo da página: leva a pessoa até ele (revisão 2, web2-06;
      // no celular e no construtor longo a recusa aparecia fora da tela).
      window.scrollTo(0, 0);
      return null;
    }
  };
}

/**
 * O fundo do cartão da nota: a cor gravada, como o `style="background:…"` do
 * PHP (notas.php:113, hoje.php:138) — também a de fora da paleta, que linhas
 * antigas ainda têm. Pelo CSSOM (a prop `style` do React), que a CSP aceita;
 * só cor #rrggbb (o PHP escapava; aqui nada além da cor entra).
 */
export function fundoDaNota(cor: string | null): { backgroundColor: string } | undefined {
  return cor && /^#[0-9a-f]{6}$/i.test(cor) ? { backgroundColor: cor } : undefined;
}
