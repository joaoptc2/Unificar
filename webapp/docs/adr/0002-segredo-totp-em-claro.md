# ADR 0002 — Segredo TOTP lido em claro nesta fase; cifra na F1

**Situação:** aceita (dezembro de 2026). Revisão prevista: F1.

## Contexto

O PHP grava `users.two_factor_secret` em base32, **em claro** (VARCHAR(64)),
e o lê assim no `Totp::verify`. Quem obtiver um dump do banco (backup vazado,
acesso indevido) consegue gerar os códigos do segundo fator de todo mundo —
o que anula o 2FA justamente no cenário em que ele mais importa.

O código novo precisa ler o mesmo campo enquanto o PHP também o lê: cifrar
de um lado só quebraria o login do outro.

## Decisão

- Nesta fase o app novo lê o segredo como está (sem mudar o formato de um dado
  que o PHP ainda lê — regra de `docs/arquitetura.md`, §9).
- Melhoria já entregue: anti-replay do código (último passo aceito por
  usuário no Redis).
- **F1:** cifrar o segredo com uma chave fora do banco (variável de ambiente
  no VPS, lida pelos dois lados), com formato versionado (ex.:
  `v1:<nonce>:<cifra>` com XChaCha20-Poly1305/libsodium, que o PHP já tem
  via `sodium`). Migração em três passos: (1) os dois lados passam a ler
  cifrado **ou** em claro; (2) um script cifra os existentes; (3) a leitura em
  claro é removida. O ativar/desativar 2FA (hoje só no PHP) grava cifrado a
  partir do passo 1.

## Consequências

Até a F1, a proteção do segredo é a do banco e dos backups (permissões do
arquivo, `storage/` fora da área pública, backups cifrados no VPS).
