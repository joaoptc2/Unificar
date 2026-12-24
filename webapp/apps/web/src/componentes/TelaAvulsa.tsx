/**
 * A tela fora do shell — o Layout::renderBare do PHP (core/views/bare.php):
 * a mesma moldura da entrada, com a marca do PORTAL (logo enviado ou o
 * ícone, nome, mensagem, rodapé e o "lado a lado" com fundo enviado;
 * AP3/AP25 de docs/porte-aparencia.md). Usada pela recuperação e pela
 * redefinição de senha (docs/porte-administracao.md AD2, AD5).
 */
import { useEffect, type ReactNode } from 'react';
import { Avisos } from '../avisos';
import { useMarcaPublica } from '../consultas';
import { aplicarMarca, classeDoCorpo } from '../marca';
import { MolduraDaEntrada } from '../paginas/Entrar';

export function TelaAvulsa({ titulo, children }: { titulo: string; children: ReactNode }) {
  const { data: publica } = useMarcaPublica();
  const entrada = publica?.entrada;
  const lado = entrada?.layout === 'lado_a_lado';
  useEffect(() => {
    classeDoCorpo('portal-bare', lado ? ['is-split'] : []);
  }, [lado]);
  useEffect(() => {
    if (publica) aplicarMarca(publica, titulo, 'marca');
  }, [publica, titulo]);
  return (
    <MolduraDaEntrada nome={publica?.tela.nome ?? ''} entrada={entrada}>
      <h2 className="visually-hidden">{titulo}</h2>
      <Avisos />
      {children}
    </MolduraDaEntrada>
  );
}
