export * from './conexao';
export * as schema from './schema';
export * from './schema';
// Parte (c) do RH (docs/porte-rh-parte-c.md, §10): exportada à parte, fora do
// objeto `schema`, até a etapa Deploy desta parte conceder os privilégios
// (o checkup e a lista de privilégios percorrem `schema`).
export * from './schema/rh-parte-c';
