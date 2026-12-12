/**
 * Serviço de arquivos do núcleo (docs/porte-nucleo.md §3.3, NC53–NC59):
 * envio em fluxo com teto por perfil, MIME real, nome no formato do PHP,
 * gravação atômica, raízes pública e privada com os tokens como o banco os
 * grava, e o download autenticado (por tipo, com a permissão de cada tipo).
 * Tirado de modulos/documentos/arquivos.ts, que passou a usá-lo sem mudar de
 * comportamento.
 */
export * from './download';
export * from './fluxo';
export * from './gravacao';
export * from './mime';
export * from './nomes';
export * from './perfis';
export * from './raizes';
