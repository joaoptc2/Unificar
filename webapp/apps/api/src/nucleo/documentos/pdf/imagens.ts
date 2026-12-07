/**
 * Conferência das imagens ANTES de abrir o navegador (docs/piloto-intranet.md,
 * §5.3): uma página cheia de imagens enormes é o jeito barato de derrubar o
 * Chromium (uma imagem de 20 000 × 20 000 decodificada ocupa 1,6 GB). As
 * dimensões saem do cabeçalho do arquivo (image-size), sem decodificar.
 */
import { imageSize } from 'image-size';
import { ErroPdf } from './erros';

export interface LimitesImagens {
  megapixelsPorImagem: number;
  megapixelsNoTotal: number;
}

const SVG_BYTES_MAX = 2 * 1024 * 1024;
const DATA_IMAGEM = /data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,([A-Za-z0-9+/=\s]+)/gi;

export function conferirImagens(
  html: string,
  limites: LimitesImagens,
): { imagens: number; megapixels: number } {
  let total = 0;
  let imagens = 0;
  DATA_IMAGEM.lastIndex = 0;
  for (let m = DATA_IMAGEM.exec(html); m; m = DATA_IMAGEM.exec(html)) {
    imagens++;
    const tipo = m[1]!.toLowerCase();
    const bytes = Buffer.from(m[2]!.replace(/\s+/g, ''), 'base64');
    if (tipo === 'svg+xml') {
      // SVG é rasterizado no tamanho exibido: o risco é o tamanho do texto.
      if (bytes.length > SVG_BYTES_MAX) throw new ErroPdf('imagens');
      continue;
    }
    let mp: number;
    try {
      const d = imageSize(bytes);
      mp = ((d.width ?? 0) * (d.height ?? 0)) / 1_000_000;
    } catch {
      continue; // arquivo que não é imagem: o navegador mostra quebrado, não decodifica
    }
    if (mp > limites.megapixelsPorImagem) throw new ErroPdf('imagens');
    total += mp;
    if (total > limites.megapixelsNoTotal) throw new ErroPdf('imagens');
  }
  return { imagens, megapixels: total };
}
