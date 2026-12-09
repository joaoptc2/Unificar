/**
 * Versão nova publicada (achado web-11): o service worker novo fica
 * esperando e a tela oferece a troca — nunca recarrega sozinha, porque um
 * recarregamento no meio da edição apagaria o texto digitado.
 *
 * Antes, com registerType "autoUpdate" e injectRegister: false, ninguém
 * mandava o SKIP_WAITING: a versão nova só valia depois de fechar TODAS as
 * abas do /app (o F5 não bastava). Agora o main.tsx registra o service
 * worker no modo "prompt" e chama avisarVersaoNova(); o botão "Atualizar"
 * ativa o worker novo e recarrega (com a pergunta de sempre se houver
 * alterações não salvas).
 */
import { useSyncExternalStore } from 'react';
import { haAlteracoesNaoSalvas } from '../sessao';

let atualizar: (() => Promise<void>) | null = null;
let dispensado = false;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

export function avisarVersaoNova(trocar: () => Promise<void>): void {
  atualizar = trocar;
  dispensado = false;
  avisar();
}

const AVISO_RECARREGAR =
  'Há alterações não salvas. Atualizar agora recarrega a página e elas se perdem. Atualizar mesmo assim?';

export function AvisoDeVersao() {
  const visivel = useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => atualizar !== null && !dispensado,
  );
  if (!visivel) return null;
  return (
    <div
      className="portal-aviso-versao alert alert-info shadow d-flex align-items-center gap-2 mb-0"
      role="status"
    >
      <i className="bi bi-arrow-repeat fs-5" aria-hidden="true" />
      <span className="flex-grow-1">Há uma versão nova do sistema.</span>
      <button
        type="button"
        className="btn btn-sm btn-primary"
        onClick={() => {
          if (haAlteracoesNaoSalvas() && !window.confirm(AVISO_RECARREGAR)) return;
          void atualizar?.();
        }}
      >
        Atualizar agora
      </button>
      <button
        type="button"
        className="btn btn-sm btn-link"
        onClick={() => {
          dispensado = true;
          avisar();
        }}
      >
        Depois
      </button>
    </div>
  );
}
