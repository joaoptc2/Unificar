/**
 * A tela fora do shell — o Layout::renderBare do PHP (core/views/bare.php):
 * o cartão centralizado com o logotipo e o nome da organização em cima e o
 * conteúdo embaixo. Usada pela recuperação e pela redefinição de senha
 * (docs/porte-administracao.md AD2, AD5); a entrada tem a sua própria, com
 * o mesmo desenho.
 */
import { useEffect, type ReactNode } from 'react';
import { Avisos } from '../avisos';
import { useMarcaPublica } from '../consultas';
import { aplicarMarca, classeDoCorpo } from '../marca';

export function TelaAvulsa({ titulo, children }: { titulo: string; children: ReactNode }) {
  const { data: publica } = useMarcaPublica();
  useEffect(() => {
    classeDoCorpo('portal-bare');
  }, []);
  useEffect(() => {
    if (publica) aplicarMarca(publica.marca, titulo);
  }, [publica, titulo]);
  return (
    <main className="d-flex flex-column align-items-center justify-content-center min-vh-100">
      <div className="portal-bare-card card shadow-sm">
        <div className="card-body p-4 p-md-5">
          <div className="text-center mb-4">
            <div className="portal-bare-logo">
              <i className="bi bi-grid-3x3-gap-fill" aria-hidden="true" />
            </div>
            <p className="fw-semibold fs-5 mt-2 mb-0">{publica?.marca.nome ?? ''}</p>
            <h1 className="visually-hidden">{titulo}</h1>
          </div>
          <Avisos />
          {children}
        </div>
      </div>
    </main>
  );
}
