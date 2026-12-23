/**
 * O SVG estático do diagrama — plan_diagram_svg de
 * modules/planejamento/lib/diagram.php (PL123, PL124), texto igual byte a
 * byte ao do PHP para a mesma entrada e o mesmo PHP (os números passam pelo
 * number_format do perfil: o 8.3 e o 8.4 arredondam diferente nas bordas).
 * As formas, os textos e as setas vêm da árvore de elementos.ts — a mesma
 * que o navegador desenha; aqui ela só é escrita como texto.
 */
import { arvoreDoDiagrama, type Elemento, type OpcoesSvg } from './elementos';
import { PERFIL_PADRAO, type PerfilPhp } from './php';
import type { Diagrama } from './validar';

export { numeroSvg, type OpcoesSvg } from './elementos';

/** htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8'). */
export function xml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&apos;',
  );
}

/** Atributos que o PHP escreve sem escape (constantes com aspas simples). */
const SEM_ESCAPE = new Set(['font-family']);

/** Escreve um elemento como o PHP o concatena: `<tag a="v"/>` ou `<tag a="v">…</tag>`. */
export function serializarElemento(e: Elemento): string {
  let s = `<${e.tag}`;
  for (const [nome, valor] of e.attrs) s += ` ${nome}="${SEM_ESCAPE.has(nome) ? valor : xml(valor)}"`;
  if (e.texto !== undefined) return `${s}>${e.texto === ' ' ? ' ' : xml(e.texto)}</${e.tag}>`;
  if (e.filhos !== undefined) return `${s}>${e.filhos.map(serializarElemento).join('')}</${e.tag}>`;
  return `${s}/>`;
}

/**
 * plan_diagram_svg($data, $opts). `dados` pode ser o documento já
 * normalizado ou qualquer valor (modelo do PHP ou objeto JavaScript): a
 * validação roda de novo, como no PHP.
 */
export function svgDoDiagrama(
  dados: unknown,
  opcoes: OpcoesSvg = {},
  perfil: PerfilPhp = PERFIL_PADRAO,
): string {
  return serializarElemento(arvoreDoDiagrama(dados, opcoes, perfil));
}

/** O limite da miniatura gravada (PDG_THUMB_MAX_BYTES): acima disso, nenhuma. */
export const MINIATURA_MAX_BYTES = 262144;

/** pdg_thumb: miniatura (100% × 100%, sem links, prefixo pdt{id}) ou null acima de 256 KB. */
export function miniaturaDoDiagrama(
  dados: Diagrama,
  id: number,
  perfil: PerfilPhp = PERFIL_PADRAO,
): string | null {
  const svg = svgDoDiagrama(dados, { thumb: true, links: false, id: `pdt${id}` }, perfil);
  return new TextEncoder().encode(svg).length > MINIATURA_MAX_BYTES ? null : svg;
}
