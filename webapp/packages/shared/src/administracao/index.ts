/**
 * Contratos de Conta e Administração (etapa 3 da migração total):
 * recuperação de senha, perfil, 2FA, usuários, ficha de permissões, grupos,
 * módulos, Visão geral, Configurações, telas de e-mail, atualizações de
 * banco, checkup e status do backup. Especificação:
 * docs/porte-administracao.md.
 *
 * Exportados pelo @unificar/shared como o namespace `Administracao`
 * (Administracao.PaginaUsuarios...), pelo mesmo motivo de `Nucleo` e
 * `Documentos`: nomes naturais aqui (ParamIdUsuario, LinhaTeste) colidiriam
 * com os dos outros contratos.
 */
export * from './comum';
export * from './conta';
export * from './usuarios';
export * from './permissoes';
export * from './modulos';
export * from './visaoGeral';
export * from './paineis';
export * from './configuracoes';
export * from './email';
export * from './migracoes';
export * from './checkup';
export * from './backup';
export * from './mensagens';
