/**
 * Peças comuns das telas da Busca Fonada da CCIH (docs/porte-enfermagem.md):
 * o contexto do módulo, a recusa por permissão, os selos de status e de
 * alerta (enf_status_meta e enf_alerta_meta, EF10), as datas no formato do
 * PHP (enf_data_br, EF24), o "hoje" de São Paulo e o aviso depois de gravar.
 * As classes e os textos são os das páginas do PHP (modules/enfermagem/pages).
 */
import { useRef, type ReactNode } from 'react';
import { useOutletContext } from 'react-router';
import { Enfermagem } from '@unificar/shared';
import { avisar } from '../../avisos';
import { PaginaDeErro } from '../../componentes/Estados';
import type { ContextoEnfermagem } from './Area';

export { CHAVE_ENFERMAGEM as CHAVE } from './Area';

export const M = Enfermagem.MENSAGENS_ENFERMAGEM;
export const dataBr = Enfermagem.dataBr;

export function useEnfermagem(): ContextoEnfermagem {
  return useOutletContext<ContextoEnfermagem>();
}

type ChaveCcih = Parameters<ContextoEnfermagem['pode']>[0];

/** core_require('ccih.<ação>') da página: sem a chave, a página de erro do PHP. */
export function Exige({ chave, children }: { chave: ChaveCcih; children: ReactNode }) {
  const { pode } = useEnfermagem();
  if (!pode(chave)) return <PaginaDeErro status={403} mensagem={M.semPermissao} />;
  return <>{children}</>;
}

/** Página desconhecida dentro do módulo (E/index.php:27-31). */
export function PaginaDesconhecidaDaEnfermagem() {
  return <PaginaDeErro status={404} mensagem={M.paginaNaoEncontrada} />;
}

export function SeloStatus({ status }: { status: Enfermagem.ChaveStatus }) {
  const s = Enfermagem.SELOS_STATUS[status];
  return <span className={`badge ${s.classe}`}>{s.rotulo}</span>;
}

export function SeloAlerta({ alerta }: { alerta: Enfermagem.ChaveAlerta }) {
  const s = Enfermagem.SELOS_ALERTA[alerta];
  return (
    <span className={`badge ${s.classe}`}>
      {alerta === '' ? (
        <>
          <span aria-hidden="true">{s.rotulo}</span>
          <span className="visually-hidden">Sem alerta</span>
        </>
      ) : (
        s.rotulo
      )}
    </span>
  );
}

/** Mês com a primeira letra maiúscula (o ucfirst das telas, EF10). */
export function nomeDoMes(n: number): string {
  const nome = Enfermagem.MESES[n - 1] ?? '';
  return nome.charAt(0).toLocaleUpperCase('pt-BR') + nome.slice(1);
}

/** O "hoje" do PHP (date('Y-m-d') com o fuso de São Paulo), para placeholders e limites da tela. */
export function hojeSP(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

/**
 * O Flash::set + core_redirect das ações do PHP: o aviso no topo da tela e a
 * página volta ao começo (a página do PHP recarrega no topo). A mensagem
 * vem pronta da API (MensagemResposta); só a tela de quem gravou a vê, e
 * nunca vai para o log nem para a URL (XE16).
 */
export function avisarERolar(tipo: Enfermagem.TipoAviso, texto: string, rota?: string): void {
  avisar(tipo, texto, rota);
  window.scrollTo({ top: 0 });
}

/**
 * Um envio por vez. O duplo clique (ou o Enter repetido) dispara dois
 * "submit" antes de o React redesenhar o botão desabilitado; esta trava é
 * síncrona e ignora o segundo — no PHP, o duplo clique gravava duas
 * tentativas (docs/porte-enfermagem.md §3.1). `liberar` é chamado quando o
 * pedido termina (certo ou errado).
 */
export function useTravaDeEnvio(): { tomar: () => boolean; liberar: () => void } {
  const ocupada = useRef(false);
  return {
    tomar: () => {
      if (ocupada.current) return false;
      ocupada.current = true;
      return true;
    },
    liberar: () => {
      ocupada.current = false;
    },
  };
}
