/**
 * "Baixar PDF" — o PDF gerado no servidor (recurso novo, documents.export;
 * docs/piloto-intranet.md, §5). A impressão do navegador ("Salvar em PDF /
 * Imprimir") continua sendo o caminho de paridade.
 */
import { useState } from 'react';
import { api, ErroDaApi } from '../../api';

export function useBaixarPdf() {
  const [baixando, setBaixando] = useState<number | null>(null);

  /** Lança ErroDaApi com o texto pronto (fila cheia, tempo esgotado...). */
  async function baixar(id: number, versao?: number): Promise<void> {
    setBaixando(id);
    try {
      const v = versao ? `?v=${versao}` : '';
      await api.baixar(`/intranet/documentos/${id}/pdf${v}`, `documento-${id}.pdf`, 'application/pdf');
    } finally {
      setBaixando(null);
    }
  }

  return { baixar, baixando };
}

export function mensagemDoErro(e: unknown): string {
  return e instanceof ErroDaApi ? e.message : 'Não foi possível gerar o PDF agora.';
}
