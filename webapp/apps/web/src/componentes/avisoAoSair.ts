/**
 * Pergunta antes de sair de um formulário com alterações não salvas: a
 * navegação do app (menu, Voltar, links), o Sair do menu e a faixa de sessão
 * (registrarAlteracoes) e o fechar ou recarregar a aba (beforeunload). O mesmo
 * padrão do RH (paginas/rh/parteC.tsx, useAvisoAoSair), num lugar comum para
 * as telas de outros módulos (revisão 2 do Meu espaço, web2-10); o RH pode
 * passar a importar daqui na junção das frentes.
 *
 * `sujo` é lido na hora de sair; `liberar()` antes de navegar depois de salvar.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { AVISO_ALTERACOES_DA_TELA, haAlteracoesNaoSalvas, registrarAlteracoes } from '../sessao';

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
