/**
 * Título da aba por tela (web-18): o PHP tem um <title> por página
 * ("Documentos — Portal Corporativo", "Editar documento — …"); antes, o
 * shell punha só o nome do módulo e lista, editor e histórico tinham o mesmo
 * título — ruim para distinguir abas e o histórico do navegador, e uma falha
 * de acessibilidade (WCAG 2.4.2). Cada tela chama useTituloDaTela com o texto
 * do PHP; o shell usa o da tela (ou, sem ele, o nome do módulo).
 */
import { useEffect } from 'react';
import { useMe } from './consultas';
import { aplicarMarca } from './marca';

let tituloDaTela: string | null = null;

/** O título que a tela montada pediu (o shell o reaplica a cada navegação). */
export function tituloAtualDaTela(): string | null {
  return tituloDaTela;
}

export function useTituloDaTela(titulo: string | null | undefined): void {
  const { data: me } = useMe();
  useEffect(() => {
    if (!titulo) return;
    tituloDaTela = titulo;
    if (me) aplicarMarca(me.marca, titulo);
    return () => {
      if (tituloDaTela === titulo) tituloDaTela = null;
    };
  }, [titulo, me]);
}

/** Os títulos do PHP (o <title> de cada página, antes do " — <nome do sistema>"). */
export const TITULOS = {
  documentos: 'Documentos',
  novoDocumento: 'Novo documento',
  editarDocumento: 'Editar documento',
  historico: 'Histórico do documento',
  layouts: 'Layouts de documentos',
  novoLayout: 'Novo layout',
  editarLayout: 'Editar layout',
} as const;
