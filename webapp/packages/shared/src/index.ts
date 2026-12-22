export * from './login';
export * from './senha';
export * from './esquemas';
export * from './permissoes';
export * from './intranet';
// Documentos (parte 1) como namespace: vários nomes coincidem com os da Intranet.
export * as Documentos from './documentos';
// Serviços do núcleo (notificações, auditoria, e-mail, limpeza, tarefas) como namespace.
export * as Nucleo from './nucleo';
// Comunicação (chat) como namespace: nomes como MensagemResposta coincidem com os de outros contratos.
export * as Chat from './chat';
