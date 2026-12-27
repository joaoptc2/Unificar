/**
 * Contraste dos textos de uma tela: a mesma conta do aparencia-revisao3.spec.ts
 * (canvas para compor qualquer sintaxe de cor sobre as camadas de trás; fora o
 * que tem imagem ou gradiente atrás, o escondido, o desabilitado — com o
 * rótulo do controle desabilitado — e a amostra de cor da galeria), para as
 * telas dos módulos que chegaram ao principal antes do tema da marca (junção
 * da etapa 4).
 *
 * O texto dentro de <svg> fica de fora: a cor dele é o `fill`, não o `color`
 * (os gráficos têm teste próprio).
 *
 * Também (Comunicação, etapa 10): a cor do texto de um elemento e o fundo
 * opaco atrás dele (coresDe), com a razão do WCAG (contraste). O
 * getComputedStyle devolve `rgb()`/`rgba()` (canais de 0 a 255) ou, para uma
 * cor feita com `color-mix(in srgb, …)`, `color(srgb r g b)` (canais de 0 a
 * 1): os dois formatos são lidos — ler o segundo como o primeiro daria um
 * quase preto e um contraste falso (vc-web-01).
 *
 * A opacidade dos ancestrais entra na conta (RH parte d, revisão 1,
 * web1-06): um `opacity: 0.6` na linha mistura o texto e o fundo dela com o
 * que está atrás, e a medida sem isso dava a razão da cor cheia (passava um
 * texto que se vê em menos de 4,5:1). Cada nível pinta o fundo sobre o de
 * trás; um nível com opacidade < 1 mistura o que pintou por dentro com o de
 * trás nessa proporção (é o que o navegador faz com o grupo da opacidade).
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
    const rgba = (cor: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = 'rgba(0,0,0,0)';
      ctx.fillStyle = cor;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
    };
    type Rgb = [number, number, number];
    const sobre = (cor: string, base: Rgb): Rgb => {
      const [r, g, b, a] = rgba(cor);
      return [r, g, b].map((v, i) => Math.round(v * a + base[i]! * (1 - a))) as Rgb;
    };
    const misturar = (base: Rgb, dentro: Rgb, o: number): Rgb =>
      base.map((v, i) => Math.round(v * (1 - o) + dentro[i]! * o)) as Rgb;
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
      // O rótulo de um controle desabilitado também é do componente inativo
      // (WCAG 1.4.3): o Bootstrap o esmaece (`.form-check-input:disabled ~
      // .form-check-label { opacity: .5 }`). Achado R8-01 da junção da etapa
      // 8: no ensaio (contas gravadas pela visão) o interruptor "Administrador
      // global" vem desabilitado e o rótulo dele dava 3,12:1.
      const rotulo = el.closest('label');
      if (rotulo?.control?.matches(':disabled')) continue;
      if (el.closest('.form-check-input:disabled ~ .form-check-label')) continue;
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
      // Do <html> até o elemento: o fundo e a opacidade de cada nível.
      const niveis: { bg: string; o: number }[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = getComputedStyle(e);
        niveis.unshift({ bg: c.backgroundColor, o: Number(c.opacity) });
      }
      const pintar = (k: number, base: Rgb, texto: string | null): Rgb => {
        if (k === niveis.length) return texto ? sobre(texto, base) : base;
        const n = niveis[k]!;
        const dentro = pintar(k + 1, sobre(n.bg, base), texto);
        return n.o >= 1 ? dentro : misturar(base, dentro, n.o);
      };
      const comOpacidade = niveis.some((n) => n.o < 1);
      // Sem opacidade nos ancestrais, a conta de sempre (as camadas até o primeiro fundo opaco).
      const fundo = comOpacidade ? pintar(0, [255, 255, 255], null) : compor(camadas);
      const frente = comOpacidade ? pintar(0, [255, 255, 255], cs.color) : compor([...camadas, cs.color]);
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
