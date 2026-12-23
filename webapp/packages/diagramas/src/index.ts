/**
 * @unificar/diagramas — o JSON v1 dos diagramas do Planejamento, a validação
 * (cópia de plan_diagram_validate), o texto canônico, a geometria e o SVG do
 * servidor, com o comportamento do PHP (round/number_format, is_numeric,
 * categoria C do PCRE, mbstring). Um código só para a API e o navegador
 * (docs/porte-planejamento.md, §5).
 */
export * from './php';
export * from './valor';
export * from './json';
export * from './validar';
export * from './geometria';
export * from './elementos';
export * from './svg';
export * from './nomes';
export * from './modelos';
export { md5, serializePhp } from './serializar';
