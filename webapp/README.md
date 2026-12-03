# Unificar — app novo (TypeScript)

Código novo do Unificar: API Fastify 5 + PWA React 19 sobre o **mesmo** banco
MariaDB do PHP, convivendo com ele por estrangulamento (o Nginx manda cada
módulo para o lado que estiver pronto). Nesta fase o app vive sob `/app`, com
login próprio contra a mesma tabela `users`.

A arquitetura, as regras de convivência com o PHP e as decisões estão em
[`docs/arquitetura.md`](docs/arquitetura.md).

## Requisitos

- Node 22.22 ou mais novo e pnpm 10 (`corepack enable` ou `npm i -g pnpm@10`)
- MariaDB 10.11 (ou MySQL 8) com o banco do sistema — para desenvolvimento,
  crie um banco local com o script do PHP (na raiz do repositório):

  ```bash
  php scripts/banco-local.php unificar_dev --recriar        # admin / Admin@12345
  ```

- Redis 7 (`redis-server`)
- PHP 8.3+ CLI com `pdo_mysql` — usado pelos testes diferenciais (o PHP de
  verdade é o gabarito) e pelo gerador do catálogo de permissões
- Para o e2e: Chromium do Playwright (`npx playwright install chromium`, se a
  máquina ainda não tiver)

## Primeiros passos

```bash
cd webapp
pnpm install
cp .env.example .env      # ajuste DB_*, REDIS_URL e gere o SESSION_SECRET:
                          #   openssl rand -hex 32
pnpm dev                  # API em :3000 e Vite em http://localhost:5173/app/
```

Em `pnpm dev`, o Vite faz proxy de `/app/api` e do manifesto para a API — o
navegador fala com uma origem só, como em produção. Entre com um usuário do
banco (no banco local: `admin` / `Admin@12345`).

## Comandos (na pasta `webapp/`)

| Comando                   | O que faz                                                                              |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm dev`                | API (tsx watch) + web (Vite)                                                           |
| `pnpm build`              | build do web (`apps/web/dist`, com service worker) e da API (`apps/api/dist/index.js`) |
| `pnpm test`               | Vitest em todos os pacotes: unitários, integração, schema e diferenciais               |
| `pnpm e2e`                | build + Playwright contra o build de produção servido pela API                         |
| `pnpm lint`               | ESLint (com tipos) + Prettier                                                          |
| `pnpm typecheck`          | `tsc` em todos os pacotes                                                              |
| `pnpm format`             | Prettier gravando                                                                      |
| `pnpm gerar:permkeys`     | regenera o catálogo de permissões a partir de `modules/*/module.php`                   |
| `pnpm verificar:permkeys` | falha se o catálogo gerado estiver desatualizado                                       |

### Banco e Redis dos testes

Os testes de integração, schema, diferenciais e o e2e usam o banco
`unificar_webapp_test`:

```bash
php ../scripts/banco-local.php unificar_webapp_test --recriar
```

Por padrão conectam pelo socket `/run/mysqld/mysqld.sock` como `root` sem
senha (o arranjo do ambiente local). Para outro ambiente, exporte
`DB_HOST`/`DB_PORT` (ou `DB_SOCKET`), `DB_USER`, `DB_PASSWORD`, `DB_NAME` e
`REDIS_URL`. O Redis é usado com um prefixo de chaves aleatório por execução,
apagado no fim. Os testes diferenciais chamam o `php` do PATH (ou `PHP_BIN`)
com `UNIFICAR_DB_NAME=unificar_webapp_test`.

## Produção (resumo)

```bash
pnpm install --frozen-lockfile
pnpm build
# API (systemd): node apps/api/dist/index.js com as variáveis do .env.example,
# NODE_ENV=production, APP_URL=https://..., WEB_DIST=<caminho>/apps/web/dist
```

O Nginx encaminha `/app/` para `127.0.0.1:3000` (exemplo em
`docs/arquitetura.md`, §8). A API recusa subir com configuração inválida
(APP_URL sem https em produção, SESSION_SECRET curto ou de exemplo, etc.).

## Estrutura

- `apps/api` — servidor Fastify: contextos público, autenticado, sem rastro e
  estático; porte do núcleo PHP (sessão, login, TOTP, Moodle, permissões, marca,
  auditoria); módulos migrados em `src/modulos`.
- `apps/web` — PWA: entrada, troca de senha, shell com o menu do `/api/auth/me`.
- `packages/shared` — contratos Zod, catálogo de permissões gerado (PermKey),
  normalização de login/CPF, regras da senha.
- `packages/db` — pool mysql2 e schema Drizzle das tabelas que o app toca.
