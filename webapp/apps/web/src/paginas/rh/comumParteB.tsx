/**
 * Peças comuns das telas do RH, parte (b) (docs/porte-rh.md §21.2):
 * cabeçalho da página, envio multipart com progresso (cancelado ao sair da
 * tela, como o da parte a), a exclusão com a confirmação do PHP
 * (`data-confirm`), o select de funcionários com o valor inativo já gravado
 * marcado "(inativo)" (decisão de 23/12/2026, item 1; DR114) e o selo de
 * situação das listas.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ENVIO_CANCELADO, ErroDaApi } from '../../api';
import { avisarRh, L, rotuloDaOpcao, textoDoErro } from './comum';

export const B = RH.MENSAGENS_RH_B;

/** O cabeçalho das telas do RH (.page-header com o h1 e os botões à direita). */
export function CabecalhoRh({
  icone,
  titulo,
  children,
}: {
  icone: string;
  titulo: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-header">
      <h1>
        <i className={`bi ${icone} me-2`} aria-hidden="true" />
        {titulo}
      </h1>
      {children !== undefined && <div className="d-flex gap-2 flex-wrap">{children}</div>}
    </div>
  );
}

/** O arquivo passa do teto do Upload::handle (5 MB) — conferido antes de subir. */
export function arquivoGrande(arquivo: File | null | undefined): boolean {
  return !!arquivo && arquivo.size > L.bytesUpload;
}

/**
 * Envio multipart com progresso (web-12) e cancelado ao sair da tela (web-01),
 * como o "Enviar Documento" da parte (a); POST para criar, PUT para gravar.
 */
export function useEnvioRh() {
  const controle = useRef<AbortController | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  useEffect(() => () => controle.current?.abort(), []);
  async function enviar(metodo: 'POST' | 'PUT', caminho: string, dados: FormData) {
    controle.current?.abort();
    const c = new AbortController();
    controle.current = c;
    setProgresso(0);
    try {
      return await api.formulario(metodo, caminho, RH.MensagemResposta, dados, {
        sinal: c.signal,
        aoProgresso: (enviados, total) =>
          setProgresso(total > 0 ? Math.round((enviados / total) * 100) : null),
      });
    } finally {
      setProgresso(null);
    }
  }
  return { enviar, progresso };
}

/** O envio foi cancelado por quem saiu da tela: nada a mostrar. */
export function envioCancelado(falha: unknown): boolean {
  return falha instanceof ErroDaApi && falha.codigo === ENVIO_CANCELADO;
}

export function BarraDeEnvio({ progresso }: { progresso: number | null }) {
  if (progresso === null) return null;
  return (
    <div
      className="progress mt-2"
      role="progressbar"
      aria-label="Envio do arquivo"
      aria-valuenow={progresso}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="progress-bar" style={{ width: `${progresso}%` }} />
    </div>
  );
}

/**
 * Uma ação da lista (excluir, aprovar, cancelar…): a confirmação do PHP
 * (`data-confirm`), o aviso com a mensagem do servidor e a lista atualizada
 * sem recarregar a página. Um clique de cada vez (o botão fica ocupado).
 */
export function useAcaoRh(chaves: readonly (readonly unknown[])[]) {
  const cliente = useQueryClient();
  const [ocupado, setOcupado] = useState(false);
  async function fazer(executar: () => Promise<RH.MensagemResposta>, pergunta?: string): Promise<boolean> {
    if (ocupado) return false;
    if (pergunta !== undefined && !window.confirm(pergunta)) return false;
    setOcupado(true);
    try {
      const r = await executar();
      avisarRh(r.tipo, r.mensagem);
      return true;
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
      return false;
    } finally {
      setOcupado(false);
      for (const k of chaves) await cliente.invalidateQueries({ queryKey: k });
    }
  }
  return { ocupado, fazer };
}

/**
 * As opções de funcionário (ou setor) de um select: as ativas e o valor já
 * gravado, se inativo, marcado "(inativo)" (decisão de 23/12/2026, item 1).
 */
export function OpcoesRh({ opcoes }: { opcoes: readonly RH.OpcaoRh[] }) {
  return (
    <>
      {opcoes.map((o) => (
        <option key={o.id} value={String(o.id)}>
          {rotuloDaOpcao(o)}
        </option>
      ))}
    </>
  );
}

/** "AAAA-MM" de hoje em São Paulo (o mês corrente das escalas e da agenda, D10/D11). */
export function mesCorrente(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date()).slice(0, 7);
}

/** "AAAA-MM" mais `n` meses. */
export function somarMes(mes: string, n: number): string {
  const a = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7)) - 1 + n;
  const d = new Date(Date.UTC(a, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Dias do mês "AAAA-MM". */
export function diasNoMes(mes: string): number {
  return new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
}
