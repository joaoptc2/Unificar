/**
 * E-mail do núcleo (docs/porte-nucleo.md NC17–NC33): configuração efetiva,
 * cifra das senhas compatível com o PHP, mensagem MIME, cliente SMTP com os
 * códigos do PHP, casca visual e a fila mail_queue. As telas da etapa 3
 * (configurar, testar, diagnosticar, fila) usam estas funções.
 */
export * from './casca';
export * from './config';
export * from './enderecos';
export * from './envio';
export * from './fila';
export * from './mensagem';
export * from './redeSegura';
export * from './segredo';
export * from './smtp';
