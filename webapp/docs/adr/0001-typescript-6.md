# ADR 0001 — TypeScript 6.0.x, não 7.x

**Situação:** aceita (dezembro de 2026).

## Contexto

O npm entrega hoje o TypeScript 7.0.2, o compilador nativo. A fundação
exige ESLint com informação de tipo (typescript-eslint), porque a regra
`no-floating-promises` é obrigatória no servidor.

Verificado na montagem do monorepo:

- `typescript@7.0.2` não expõe a API JavaScript estável do compilador: o
  `package.json` só exporta `./unstable/*` (sync, async, ast, fs...).
- `typescript-eslint@8.74.0` declara `peerDependencies.typescript:
">=4.8.4 <6.1.0"` e, para o compilador nativo, `@typescript/native` só a
  partir de um 7.1 de pré-lançamento (`>=7.1.0-dev...`).
- Vite 8, Vitest 5 e esbuild não usam o compilador do TypeScript (transpilam
  sozinhos) e não pesaram na decisão. O drizzle-kit 0.31.11 carregou a
  configuração em TypeScript sem problema com o 6.0.3, mas o `pull` aborta sem
  mensagem contra o MariaDB 10.11 local (CHECK `json_valid` de outras
  tabelas); por isso o schema é escrito à mão e conferido em teste, e o
  drizzle-kit não ficou no repositório.

## Decisão

Fixar `typescript@6.0.3` (a última 6.0.x, abaixo do teto do
typescript-eslint). `tsc` serve só para checagem de tipos (`noEmit`); quem
gera JavaScript são o esbuild (API) e o Vite (web).

## Consequências

- `pnpm typecheck` e `pnpm lint` funcionam com regras com tipos.
- Revisar quando o typescript-eslint publicar suporte estável ao compilador
  nativo; a troca deve ser só a versão no `package.json` da raiz.
