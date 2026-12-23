/**
 * Telas autenticadas fora do shell (o papel timbrado em tela cheia): a mesma
 * porta do shell — sem sessão vai para a entrada, troca de senha pendente
 * vai para a troca — sem o topo e o menu lateral.
 */
import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import type { MeResposta } from '@unificar/shared';
import { ErroDaApi } from '../api';
import { useMe } from '../consultas';
import { aplicarMarca, classeDoCorpo } from '../marca';
import { comVolta, entradaComVolta } from '../sessao';
import { AvisoDeSessao } from './AvisoDeSessao';
import { FalhaAoCarregar } from './Estados';

export function ComSessao({
  titulo,
  semMarca = false,
  children,
}: {
  titulo?: string;
  /** A tela aplica a própria marca (a amostra da Aparência, XA6): só a porta da sessão. */
  semMarca?: boolean;
  children: (me: MeResposta) => ReactNode;
}) {
  const { data: me, error } = useMe();
  const local = useLocation();

  useEffect(() => {
    if (me && !semMarca) aplicarMarca(me, titulo);
  }, [me, titulo, semMarca]);

  if (!me) {
    // Sem /me na memória: sem sessão → entrada, com a volta (web-07); outra falha → erro.
    if (error instanceof ErroDaApi && error.status === 401)
      return <Navigate to={entradaComVolta(local)} replace />;
    if (error)
      return (
        <TelaSimples>
          <FalhaAoCarregar erro={error} />
        </TelaSimples>
      );
    return null; // carregando
  }
  if (me.usuario.trocarSenha) return <Navigate to={comVolta('/trocar-senha', local)} replace />;
  return (
    <>
      {/* Falha em segundo plano com a tela montada: a faixa, sem desmontar nada (web-01, web-02). */}
      {error && (
        <div className="container pt-3">
          <AvisoDeSessao erro={error} />
        </div>
      )}
      {children(me)}
    </>
  );
}

/** Moldura mínima (fundo do portal) para erros e recusas fora do shell. */
export function TelaSimples({ children }: { children: ReactNode }) {
  useEffect(() => {
    classeDoCorpo('portal-body');
    document.body.classList.add('sem-topo');
  }, []);
  return <main className="container py-4">{children}</main>;
}
