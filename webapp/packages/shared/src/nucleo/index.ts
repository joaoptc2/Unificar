/**
 * Contratos dos serviços do núcleo (etapas 0 e 1 da migração total):
 * notificações e sino, tradutor de endereços antigos, auditoria, e-mail,
 * limpeza e tarefas agendadas. Especificação: docs/porte-nucleo.md.
 *
 * Exportados pelo @unificar/shared como o namespace `Nucleo`
 * (Nucleo.FeedNotificacoes...), pelo mesmo motivo de `Documentos`: nomes
 * naturais aqui (ParamIdNotificacao, DataHoraBanco) já existem nos outros
 * contratos.
 */
export * from './comum';
export * from './notificacoes';
export * from './tradutor';
export * from './auditoria';
export * from './email';
export * from './limpeza';
export * from './tarefas';
export * from './mensagens';
