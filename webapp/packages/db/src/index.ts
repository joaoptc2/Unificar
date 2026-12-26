export * from './conexao';
export * as schema from './schema';
export * from './schema';
// Meu espaço e Assistente (etapa 8; docs/porte-meu-espaco.md, §10): início.
// Exportado à parte, fora do objeto `schema`, até a etapa Deploy do Meu
// espaço conceder os privilégios (o checkup e a lista de privilégios
// percorrem `schema`).
export * from './schema/meu';
// Meu espaço e Assistente: fim.
