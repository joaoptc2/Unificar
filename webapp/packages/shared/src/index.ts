export * from './login';
export * from './senha';
export * from './emailPhp';
export * from './esquemas';
export * from './permissoes';
export * from './intranet';
// Documentos (parte 1) como namespace: vários nomes coincidem com os da Intranet.
export * as Documentos from './documentos';
// Serviços do núcleo (notificações, auditoria, e-mail, limpeza, tarefas) como namespace.
export * as Nucleo from './nucleo';
// Manutenção (parte a) como namespace: vários nomes coincidem com os de Documentos e da Intranet.
export * as Manutencao from './manutencao';
// Planejamento (etapa 9) como namespace: StatusPlano, DataBanco e outros coincidem com os de Documentos.
export * as Planejamento from './planejamento';
// Aparência, marca e portal inicial (etapa 4) como namespace.
export * as Aparencia from './aparencia';
// Conta e Administração (etapa 3) como namespace.
export * as Administracao from './administracao';
// Enfermagem (Busca Fonada da CCIH) como namespace: vários nomes coincidem com os de outros módulos.
export * as Enfermagem from './enfermagem';
// Comunicação (chat) como namespace: nomes como MensagemResposta coincidem com os de outros contratos.
export * as Chat from './chat';
// RH (etapa 6, parte a) como namespace: ParamId, Paginacao e outros coincidem com os de outros módulos.
export * as RH from './rh';
// Meu espaço e Assistente (etapa 8): início (docs/porte-meu-espaco.md §9).
export * as Meu from './meu';
// Meu espaço e Assistente: fim.
