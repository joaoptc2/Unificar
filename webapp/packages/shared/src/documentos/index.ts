/**
 * Contratos do módulo Documentos, parte 1 (documentos controlados e não
 * controlados, formulário e gravação, visualização, papel e PDF, CSV, fluxo
 * de aprovação, ciência, setor em foco, configuração e notificações).
 * Especificação: docs/porte-documentos.md.
 *
 * Exportados pelo @unificar/shared como o namespace `Documentos`
 * (Documentos.ListaDocumentosResposta...): vários nomes naturais aqui
 * (StatusDocumento, DocumentoEmEdicao, ListaDocumentosResposta) já existem
 * nos contratos da Intranet.
 */
export * from './catalogo';
export * from './comum';
export * from './datas';
export * from './mensagens';
export * from './listas';
export * from './formulario';
export * from './detalhe';
export * from './papel';
export * from './setores';
export * from './notificacoes';
