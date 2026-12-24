/**
 * Contraste do WCAG medido nas cores calculadas pela tela. O getComputedStyle
 * devolve `rgb()`/`rgba()` (canais de 0 a 255) ou, para uma cor feita com
 * `color-mix(in srgb, …)`, `color(srgb r g b)` (canais de 0 a 1): os dois
 * formatos são lidos aqui — ler o segundo como o primeiro daria um quase
 * preto e um contraste falso (vc-web-01).
 */
import type { Page } from '@playwright/test';

/** Os canais (0 a 255) e o alfa (0 a 1) de uma cor do getComputedStyle. */
export function canais(cor: string): [number, number, number, number] {
  const n = '([-+]?[\\d.]+(?:e[-+]?\\d+)?)';
  const srgb = new RegExp(`^color\\(srgb\\s+${n}\\s+${n}\\s+${n}(?:\\s*/\\s*${n})?\\)$`, 'i').exec(
    cor.trim(),
  );
  if (srgb) {
    const [r, g, b] = [srgb[1], srgb[2], srgb[3]].map((v) => Math.min(1, Math.max(0, Number(v))) * 255);
    return [r!, g!, b!, srgb[4] === undefined ? 1 : Number(srgb[4])];
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(cor.trim());
  if (!rgb) throw new Error(`cor que o teste não sabe ler: ${cor}`);
  const v = rgb[1]!
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  return [v[0]!, v[1]!, v[2]!, v.length > 3 ? v[3]! : 1];
}

/** Razão de contraste do WCAG entre duas cores opacas. */
export function contraste(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = canais(c)
      .slice(0, 3)
      .map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/** O fundo opaco que se vê: as camadas semitransparentes, de dentro para fora, compostas sobre o branco. */
export function fundoComposto(fundos: readonly string[]): string {
  const camadas: number[][] = [];
  for (const f of fundos) {
    const [r, g, b, a] = canais(f);
    if (a > 0) camadas.push([r, g, b, a]);
    if (a >= 1) break;
  }
  let base = [255, 255, 255];
  for (const [r, g, b, a] of camadas.reverse())
    base = [r!, g!, b!].map((c, i) => c * a! + base[i]! * (1 - a!));
  return `rgb(${base.map((c) => Math.round(c)).join(', ')})`;
}

/** A cor do texto do primeiro elemento do seletor e o fundo opaco atrás dele. */
export async function coresDe(page: Page, seletor: string): Promise<{ cor: string; fundo: string }> {
  const { cor, fundos } = await page
    .locator(seletor)
    .first()
    .evaluate((el) => {
      const fundos: string[] = [];
      for (let n: Element | null = el; n; n = n.parentElement)
        fundos.push(getComputedStyle(n).backgroundColor);
      return { cor: getComputedStyle(el).color, fundos };
    });
  return { cor, fundo: fundoComposto(fundos) };
}
