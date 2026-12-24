/**
 * Contraste dos textos de uma tela: a mesma conta do aparencia-revisao3.spec.ts
 * (canvas para compor qualquer sintaxe de cor sobre as camadas de trás; fora o
 * que tem imagem ou gradiente atrás, o escondido, o desabilitado e a amostra
 * de cor da galeria), para as telas dos módulos que chegaram ao principal
 * antes do tema da marca (junção da etapa 4).
 *
 * O texto dentro de <svg> fica de fora: a cor dele é o `fill`, não o `color`
 * (os gráficos têm teste próprio).
 */
import type { Page } from '@playwright/test';

export interface Medida {
  onde: string;
  razao: number;
  grande: boolean;
}

export async function medirContraste(page: Page, escopo: string): Promise<Medida[]> {
  return page.evaluate((sel) => {
    const tela = document.createElement('canvas');
    tela.width = tela.height = 1;
    const ctx = tela.getContext('2d', { willReadFrequently: true })!;
    const compor = (cores: string[]): [number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 1, 1);
      for (const c of cores) {
        ctx.fillStyle = '#000000';
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
      }
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0]!, d[1]!, d[2]!];
    };
    const opaca = (cor: string): boolean => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = 'rgba(0,0,0,0)';
      ctx.fillStyle = cor;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data[3] === 255;
    };
    const lum = ([r, g, b]: [number, number, number]) => {
      const f = (v: number) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const saida: { onde: string; razao: number; grande: boolean }[] = [];
    const raiz = document.querySelector(sel);
    if (!raiz) return saida;
    for (const el of [raiz, ...raiz.querySelectorAll('*')] as HTMLElement[]) {
      const proprio = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
      if (!proprio) continue;
      if (el.closest('svg, option')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el.closest('.visually-hidden, [hidden], [aria-hidden="true"], .portal-amostra-cor')) continue;
      if (el.closest('button:disabled, fieldset:disabled, .disabled, [aria-disabled="true"]')) continue;
      if ((el as HTMLInputElement).disabled) continue;
      let invisivel = false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.1) invisivel = true;
      }
      if (invisivel) continue;
      const camadas: string[] = [];
      let comImagem = false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        const bg = cs.backgroundColor;
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
          camadas.unshift(bg);
          if (opaca(bg)) break;
        }
        if (cs.backgroundImage !== 'none') {
          comImagem = true;
          break;
        }
      }
      if (comImagem) continue;
      const cs = getComputedStyle(el);
      const fundo = compor(camadas);
      const frente = compor([...camadas, cs.color]);
      const a = lum(fundo);
      const b = lum(frente);
      const tamanho = parseFloat(cs.fontSize);
      const negrito = Number(cs.fontWeight) >= 700;
      const texto = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      saida.push({
        onde: `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${texto.slice(0, 30)}"`,
        razao: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100,
        grande: tamanho >= 24 || (negrito && tamanho >= 18.66),
      });
    }
    return saida;
  }, escopo);
}

/** As peças abaixo de 4,5:1 (3:1 no texto grande). */
export const abaixoDoMinimo = (medidas: Medida[]) => medidas.filter((m) => m.razao < (m.grande ? 3 : 4.5));
