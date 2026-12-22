/**
 * Contratos do módulo Documentos. Parte 1 (documentos controlados e não
 * controlados, formulário e gravação, visualização, papel e PDF, CSV, fluxo
 * de aprovação, ciência, setor em foco, configuração e notificações):
 * docs/porte-documentos.md. Parte 2 (indicadores, lançamentos, importação,
 * modelos, planos de ação, Dashboard e rotina de vencimento):
 * docs/porte-documentos-parte2.md.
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
export * from './mensagensIndicadores';
export * from './indicadores';
export * from './lancamentos';
export * from './planos';
export * from './painel';
export * from './numeros';
export * from './formula';
export * from './analise';
export * from './modelos';
