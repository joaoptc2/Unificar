/**
 * Telas autenticadas fora do shell (o papel timbrado em tela cheia): a mesma
 * porta do shell — sem sessão vai para a entrada, troca de senha pendente
 * vai para a troca — sem o topo e o menu lateral.
 */
import { useEffect, type ReactNode } from 'react';
import { Navigate } from 'react-router';
import type { MeResposta } from '@unificar/shared';
import { ErroDaApi } from '../api';
import { useMe } from '../consultas';
import { aplicarMarca, classeDoCorpo } from '../marca';
import { FalhaAoCarregar } from './Estados';

export function ComSessao({
  titulo,
  children,
}: {
  titulo?: string;
  children: (me: MeResposta) => ReactNode;
}) {
  const { data: me, error, isPending } = useMe();

  useEffect(() => {
    if (me) aplicarMarca(me.marca, titulo);
  }, [me, titulo]);

  if (error instanceof ErroDaApi && error.status === 401) return <Navigate to="/entrar" replace />;
  if (error)
    return (
      <TelaSimples>
        <FalhaAoCarregar erro={error} />
      </TelaSimples>
    );
  if (isPending) return null;
  if (me.usuario.trocarSenha) return <Navigate to="/trocar-senha" replace />;
  return children(me);
}

/** Moldura mínima (fundo do portal) para erros e recusas fora do shell. */
export function TelaSimples({ children }: { children: ReactNode }) {
  useEffect(() => {
    classeDoCorpo('portal-body');
    document.body.classList.add('sem-topo');
  }, []);
  return <main className="container py-4">{children}</main>;
}
