/**
 * As fontes empacotadas no build (docs/porte-aparencia.md §4, item 1; XA1 —
 * padrão a confirmar pelo dono): o @font-face da fonte escolhida e a lista
 * dos arquivos copiados para `{BASE}/fontes/`. Um ponto só, usado pela folha
 * da marca no servidor (`nucleo/aparencia/folhas.ts`), pela pré-visualização
 * da tela (a amostra) e pelo build da web (que copia os arquivos).
 */
import { FONTES_EMPACOTADAS, INTERVALOS_UNICODE, SUBCONJUNTOS_FONTE } from './catalogos';

/** Um arquivo de fonte: o pacote de onde é copiado e o nome em `{BASE}/fontes/`. */
export interface ArquivoDeFonte {
  pacote: string;
  arquivo: string;
}

/** O nome do arquivo no formato do @fontsource: `<pacote>-<subconjunto>-<peso>-normal.woff2`. */
function nomeDoArquivo(pacote: string, sub: string, peso: number): string {
  return `${pacote.replace(/^@fontsource\//, '')}-${sub}-${peso}-normal.woff2`;
}

/** Todos os arquivos que o build copia (cada fonte × peso × subconjunto). */
export function arquivosDasFontes(): ArquivoDeFonte[] {
  const out: ArquivoDeFonte[] = [];
  for (const f of Object.values(FONTES_EMPACOTADAS)) {
    for (const peso of f.pesos) {
      for (const sub of SUBCONJUNTOS_FONTE)
        out.push({ pacote: f.pacote, arquivo: nomeDoArquivo(f.pacote, sub, peso) });
    }
  }
  return out;
}

/**
 * @font-face da fonte escolhida, se for uma das empacotadas (XA1): os pesos
 * do PHP (Branding::WEB_FONTS), os subconjuntos latin e latin-ext em woff2,
 * servidos do próprio app. As fontes do sistema (system, georgia) não têm
 * arquivo.
 */
export function fontesDaFolha(basePath: string, chaveFonte: string): string {
  if (!Object.hasOwn(FONTES_EMPACOTADAS, chaveFonte)) return '';
  const f = FONTES_EMPACOTADAS[chaveFonte as keyof typeof FONTES_EMPACOTADAS];
  let css = '';
  for (const peso of f.pesos) {
    for (const sub of SUBCONJUNTOS_FONTE) {
      css +=
        `@font-face{font-family:'${f.familia}';font-style:normal;font-display:swap;font-weight:${peso};` +
        `src:url('${basePath}/fontes/${nomeDoArquivo(f.pacote, sub, peso)}') format('woff2');` +
        `unicode-range:${INTERVALOS_UNICODE[sub]};}\n`;
    }
  }
  return css;
}
