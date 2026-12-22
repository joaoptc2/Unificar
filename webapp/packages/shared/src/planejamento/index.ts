/**
 * Contratos do módulo Planejamento (Painel, planos de trabalho e a árvore
 * 5W2H, quadros Kanban/Scrum, diagramas com o JSON v1, modelos).
 * Especificação: docs/porte-planejamento.md.
 *
 * Exportados pelo @unificar/shared como o namespace `Planejamento`
 * (Planejamento.ListaPlanosResposta...): vários nomes naturais aqui
 * (StatusPlano, TipoAviso, DataBanco) já existem nos contratos de Documentos
 * e da Intranet.
 */
export * from './comum';
export * from './mensagens';
export * from './painel';
export * from './planos';
export * from './quadros';
export * from './diagramas';
export * from './modelos';
