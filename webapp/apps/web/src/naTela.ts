/**
 * A tela que grava e, no fim, navega (para a lista, para a ficha) não pode
 * puxar de volta quem já saiu dela enquanto o pedido corria (web1-01 do RH,
 * revisão 1). O pedido NÃO é cancelado: o servidor pode já ter gravado, e
 * cancelar no navegador só esconderia isso. A tela confere, quando a resposta
 * chega, se a pessoa ainda está nela (montada e no mesmo endereço); se saiu,
 * o resultado vira um aviso na tela onde ela está, sem navegar.
 *
 * Uso: `const aindaAqui = useAindaNaTela();` e, ao começar a gravar,
 * `const naTela = aindaAqui();` — `naTela()` diz, na volta, se dá para seguir.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

export function useAindaNaTela(): () => () => boolean {
  const { key } = useLocation();
  const atual = useRef({ montada: false, chave: key });
  useEffect(() => {
    atual.current = { montada: true, chave: key };
    return () => {
      atual.current = { ...atual.current, montada: false };
    };
  }, [key]);
  return useCallback(() => {
    const chave = atual.current.chave;
    return () => atual.current.montada && atual.current.chave === chave;
  }, []);
}
