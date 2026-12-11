/**
 * web-07: o que foi digitado na janela de Setor ou de Categoria conta como
 * "algo por salvar" para a sessão (registrarAlteracoes). Sem isso, quando
 * outra pessoa entrava no mesmo navegador, a tela passava para ela em
 * silêncio e o segundo "Salvar" gravava e auditava em nome dela — no PHP o
 * mesmo gesto termina em "Token CSRF inválido" e nada é gravado. Com a
 * janela mexida, a tela não adota a outra pessoa (mostra a faixa "Outra
 * pessoa entrou") e o token dela não serve para este envio.
 *
 * Reforço: a janela guarda quem a abriu; se a pessoa da tela mudou antes do
 * envio (janela aberta e ainda não mexida), ela fecha sem enviar.
 */
import { useEffect, useRef } from 'react';
import { usuarioAtualDaTela } from '../../../api';
import { registrarAlteracoes } from '../../../sessao';

export interface AlteracoesDaJanela {
  /** A janela abriu (limpa o "mexida" e guarda quem a abriu). */
  abrir(): void;
  /** Um campo da janela mudou. */
  mexeu(): void;
  /** Salvou ou fechou: nada mais por salvar. */
  limpar(): void;
  /** Quem está na tela não é quem abriu a janela. */
  outraPessoa(): boolean;
}

export function useAlteracoesDaJanela(): AlteracoesDaJanela {
  const mexida = useRef(false);
  const dono = useRef<number | null>(null);
  useEffect(() => registrarAlteracoes(() => mexida.current), []);
  const api = useRef<AlteracoesDaJanela>({
    abrir() {
      mexida.current = false;
      dono.current = usuarioAtualDaTela();
    },
    mexeu() {
      mexida.current = true;
    },
    limpar() {
      mexida.current = false;
    },
    outraPessoa() {
      return dono.current !== usuarioAtualDaTela();
    },
  });
  return api.current;
}
