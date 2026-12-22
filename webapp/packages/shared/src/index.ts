export * from './login';
export * from './senha';
export * from './esquemas';
export * from './permissoes';
export * from './intranet';
// Documentos (parte 1) como namespace: vários nomes coincidem com os da Intranet.
export * as Documentos from './documentos';
// Serviços do núcleo (notificações, auditoria, e-mail, limpeza, tarefas) como namespace.
export * as Nucleo from './nucleo';
// Aparência, marca e portal inicial (etapa 4) como namespace.
export * as Aparencia from './aparencia';
