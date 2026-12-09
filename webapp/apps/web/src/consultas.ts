/**
 * Consultas compartilhadas (TanStack Query).
 */
import { useQuery } from '@tanstack/react-query';
import { MarcaPublica, MeResposta } from '@unificar/shared';
import { api, definirCsrf, ErroDaApi } from './api';

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const me = await api.get('/auth/me', MeResposta);
      definirCsrf(me.csrf);
      return me;
    },
    // Falha passageira (rede, 502/503 na publicação) repete; recusa (401) não.
    // Com a tela já montada, o shell mostra a faixa e o /me é repetido a cada
    // 15 s até voltar (web-01, web-02) — sem desmontar o que está na tela.
    retry: (falhas, erro) =>
      !(erro instanceof ErroDaApi && erro.status >= 400 && erro.status < 500) && falhas < 2,
    refetchInterval: (q) => (q.state.status === 'error' && q.state.data !== undefined ? 15_000 : false),
    staleTime: 60_000,
  });
}

export function useMarcaPublica() {
  return useQuery({
    queryKey: ['marca'],
    queryFn: () => api.get('/marca', MarcaPublica),
    staleTime: 5 * 60_000,
  });
}
