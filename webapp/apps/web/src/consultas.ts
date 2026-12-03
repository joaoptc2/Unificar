/**
 * Consultas compartilhadas (TanStack Query).
 */
import { useQuery } from '@tanstack/react-query';
import { MarcaPublica, MeResposta } from '@unificar/shared';
import { api, definirCsrf } from './api';

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const me = await api.get('/auth/me', MeResposta);
      definirCsrf(me.csrf);
      return me;
    },
    retry: false,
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
