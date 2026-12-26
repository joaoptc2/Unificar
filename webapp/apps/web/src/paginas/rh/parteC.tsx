/**
 * Peças comuns das telas da parte (c) do RH (docs/porte-rh-parte-c.md §15):
 * as chaves das consultas, o cabeçalho das páginas, os selos do PHP
 * (Complaint::badge, o $annBadge dos comunicados), o seletor de departamento
 * com o inativo gravado marcado (XR210–XR212) e os endereços de download.
 *
 * Arquivo próprio desta parte: o comum.tsx da parte (a) é tocado pela (b).
 */
import '../../estilos/rh-parte-c.css';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useBlocker } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { RH } from '@unificar/shared';
import { api, BASE, PREFIXO_API } from '../../api';
import { AVISO_ALTERACOES_DA_TELA, haAlteracoesNaoSalvas, registrarAlteracoes } from '../../sessao';
import { rotuloDaOpcao } from './comum';

export const MC = RH.MENSAGENS_RH_PARTE_C;
export const LC = RH.LIMITES_RH_PARTE_C;

/** Chaves das consultas da parte (c). */
export const CHAVE_C = {
  denuncias: ['rh', 'parteC', 'denuncias'] as const,
  denuncia: (id: number) => ['rh', 'parteC', 'denuncias', id] as const,
  comunicados: ['rh', 'parteC', 'comunicados'] as const,
  pesquisas: ['rh', 'parteC', 'pesquisas'] as const,
  vagas: ['rh', 'parteC', 'vagas'] as const,
  banco: ['rh', 'parteC', 'banco'] as const,
  onboarding: ['rh', 'parteC', 'onboarding'] as const,
  aniversariantes: ['rh', 'parteC', 'aniversariantes'] as const,
  cartaz: ['rh', 'parteC', 'cartaz'] as const,
};

/** O cabeçalho das telas do RH (.page-header do layout do módulo). */
export function Cabecalho({
  icone,
  titulo,
  children,
}: {
  icone: string;
  titulo: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="page-header">
      <h1>
        <i className={`bi ${icone} me-2`} aria-hidden="true" />
        {titulo}
      </h1>
      {children && <div className="d-flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

/** Complaint::badge (RHC9). */
export function seloDenuncia(s: string): string {
  return s === 'em_apuracao'
    ? 'bg-info text-dark'
    : s === 'concluida'
      ? 'bg-success'
      : s === 'arquivada'
        ? 'bg-secondary'
        : 'bg-warning text-dark';
}

/** O $annBadge dos comunicados (RHC26). */
export function seloComunicado(t: string): string {
  return t === 'urgente' ? 'bg-danger' : t === 'celebracao' ? 'bg-success' : 'bg-info text-dark';
}

/** ucfirst do PHP (a situação da pesquisa e da vaga nos cartões). */
export function primeiraMaiuscula(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Download por tipo (RHC6), o mesmo endereço que o tradutor dá aos links antigos. */
export function urlDoArquivoParteC(tipo: 'announcement' | 'resume' | 'complaint', id: number): string {
  return `${BASE}/api/rh/arquivos/${tipo}/${id}`;
}

/**
 * "Departamento-alvo" / "Departamento" com os ativos e o inativo já gravado
 * marcado "(inativo)" (decisão do dono de 23/12/2026; XR210–XR212).
 */
export function OpcoesDeDepartamento({ opcoes }: { opcoes: readonly RH.OpcaoRh[] }) {
  return (
    <>
      {opcoes.map((o) => (
        <option key={o.id} value={o.id}>
          {rotuloDaOpcao(o)}
        </option>
      ))}
    </>
  );
}

async function lerImagem(caminho: string, sinal: AbortSignal): Promise<string> {
  const r = await fetch(`${PREFIXO_API}${caminho}`, { credentials: 'same-origin', signal: sinal });
  if (!r.ok) throw new Error(String(r.status));
  const blob = await r.blob();
  if (!blob.type.startsWith('image/')) throw new Error('tipo');
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () =>
      typeof leitor.result === 'string' ? resolve(leitor.result) : reject(new Error('leitura'));
    leitor.onerror = () => reject(new Error('leitura'));
    leitor.readAsDataURL(blob);
  });
}

/**
 * Uma imagem servida pela API autenticada (a capa do comunicado, a foto do
 * aniversariante; XR229, XR230) como data: — a CSP do app não deixa um
 * <img> apontar para a API (o mesmo caminho da foto da ficha, DR5).
 */
export function useImagemDaApi(caminho: string, ativo: boolean): string | null {
  const consulta = useQuery({
    queryKey: ['rh', 'parteC', 'imagem', caminho],
    queryFn: ({ signal }) => lerImagem(caminho, signal),
    enabled: ativo,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return ativo ? (consulta.data ?? null) : null;
}

/** dd/mm/aaaa de 'AAAA-MM-DD...'; vazio → "". */
export function dataCurta(v: string | null | undefined): string {
  if (!v || !/^\d{4}-\d{2}-\d{2}/.test(v)) return v ?? '';
  return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
}

/** dd/mm/aaaa HH:MM de 'AAAA-MM-DD HH:MM:SS'. */
export function dataHoraCurta(v: string | null | undefined): string {
  if (!v) return '';
  return `${dataCurta(v.slice(0, 10))} ${v.slice(11, 16)}`.trim();
}

/**
 * A hora de uma mensagem da comissão no canal: gravada na hora cheia
 * (XR206), mostrada com a data e "por volta das HH h" (DR209).
 */
export function quandoDaComissao(v: string): string {
  const hora = v.slice(11, 13);
  return hora ? `${dataCurta(v)}, por volta das ${hora} h` : dataCurta(v);
}

/**
 * Revisão 1 (web1-03): o formulário com algo digitado pergunta antes de sair
 * — pelo Voltar da tela, por um link do menu (bloqueio da navegação do app),
 * ao recarregar ou fechar a aba (beforeunload) e no Sair do menu e na faixa
 * de sessão (registrarAlteracoes), como o editor da Intranet. `sujo` diz se
 * há algo não salvo; `liberar()` vem antes de navegar depois de salvar.
 */
export function useAvisoAoSair(sujo: () => boolean): { liberar: () => void } {
  const atual = useRef(sujo);
  const liberado = useRef(false);
  useEffect(() => {
    atual.current = sujo;
  });
  const estaSujo = useCallback(() => !liberado.current && atual.current(), []);
  const bloqueio = useBlocker(
    ({ currentLocation, nextLocation }) =>
      currentLocation.pathname !== nextLocation.pathname && estaSujo() && haAlteracoesNaoSalvas(),
  );
  useEffect(() => {
    if (bloqueio.state !== 'blocked') return;
    if (window.confirm(AVISO_ALTERACOES_DA_TELA)) bloqueio.proceed();
    else bloqueio.reset();
  }, [bloqueio]);
  useEffect(() => registrarAlteracoes(estaSujo, AVISO_ALTERACOES_DA_TELA), [estaSujo]);
  useEffect(() => {
    function antesDeSair(e: BeforeUnloadEvent) {
      if (!estaSujo()) return;
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', antesDeSair);
    return () => window.removeEventListener('beforeunload', antesDeSair);
  }, [estaSujo]);
  return {
    liberar: () => {
      liberado.current = true;
    },
  };
}

/**
 * O envio com progresso e cancelamento (revisão 2, web2-04 e web2-05), o
 * padrão do app (rh/Envios.tsx, web-01 de Documentos): a porcentagem vem do
 * XMLHttpRequest (api.formulario com aoProgresso); sair da tela ou tocar em
 * "Cancelar envio" aborta o pedido; `viva` diz se a tela ainda está aberta —
 * quem chama só avisa e navega com ela aberta (antes, quem saía no meio de um
 * envio lento era trazido de volta à lista quando ele terminava).
 */
export function useEnvioComProgresso() {
  const controle = useRef<AbortController | null>(null);
  const viva = useRef(true);
  const [progresso, setProgresso] = useState<number | null>(null);
  useEffect(() => {
    viva.current = true;
    return () => {
      viva.current = false;
      controle.current?.abort();
    };
  }, []);
  async function enviar<T>(
    metodo: 'POST' | 'PUT',
    caminho: string,
    esquema: z.ZodType<T>,
    dados: FormData,
  ): Promise<T> {
    controle.current?.abort();
    const c = new AbortController();
    controle.current = c;
    setProgresso(0);
    try {
      return await api.formulario(metodo, caminho, esquema, dados, {
        sinal: c.signal,
        aoProgresso: (enviados, total) => {
          if (viva.current && total > 0) setProgresso(Math.round((enviados / total) * 100));
        },
      });
    } finally {
      if (controle.current === c) controle.current = null;
      if (viva.current) setProgresso(null);
    }
  }
  return { enviar, progresso, viva, cancelar: () => controle.current?.abort() };
}

/**
 * A barra do envio (web2-05): a porcentagem quando o navegador a informa; sem
 * ela (o canal, que envia por fetch para não mandar cookie, XR202), a barra
 * animada. Com `aoCancelar`, o botão "Cancelar envio".
 */
export function BarraDeEnvioC({
  progresso,
  aoCancelar,
}: {
  progresso: number | 'sem-porcentagem' | null;
  aoCancelar?: () => void;
}) {
  if (progresso === null) return null;
  const comPorcentagem = typeof progresso === 'number';
  return (
    <div className="d-flex align-items-center gap-2 mt-2">
      <div
        className="progress flex-grow-1"
        role="progressbar"
        aria-label="Envio"
        aria-valuemin={0}
        aria-valuemax={100}
        {...(comPorcentagem ? { 'aria-valuenow': progresso, 'aria-valuetext': `${progresso}%` } : {})}
      >
        <div
          className={
            comPorcentagem ? 'progress-bar' : 'progress-bar progress-bar-striped progress-bar-animated w-100'
          }
          style={comPorcentagem ? { width: `${progresso}%` } : undefined}
        />
      </div>
      {comPorcentagem && (
        <span className="small" aria-hidden="true">
          {progresso}%
        </span>
      )}
      {aoCancelar && (
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={aoCancelar}>
          Cancelar envio
        </button>
      )}
    </div>
  );
}
