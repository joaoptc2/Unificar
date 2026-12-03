/**
 * Entrada de um módulo migrado (ex.: /intranet). As telas do módulo chegam
 * com ele; aqui fica a apresentação, e o menu lateral já vem do servidor.
 */
import { useOutletContext } from 'react-router';
import type { ContextoShell } from '../componentes/Shell';
import { NaoEncontrada } from './NaoEncontrada';

export function Modulo() {
  const { modulo } = useOutletContext<ContextoShell>();
  if (!modulo) return <NaoEncontrada />;
  return (
    <>
      <h1 className="h4 mb-1">
        <i className={`bi ${modulo.icone} me-2`} aria-hidden="true" />
        {modulo.nome}
      </h1>
      <p className="text-muted">{modulo.descricao}</p>
    </>
  );
}
