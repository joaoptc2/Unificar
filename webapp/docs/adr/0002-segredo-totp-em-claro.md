# ADR 0002 — Segredo TOTP lido em claro nesta fase; cifra na F1

**Situação:** aceita (dezembro de 2026). Revista em 23/12/2026 (fim do
documento).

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

## Revisão (23/12/2026): sem prazo de retorno

Com a migração total (12/12/2026) a F1 deixou de existir, e a cifra tinha
ficado para depois do prazo de retorno, porque o PHP de retorno não leria o
segredo cifrado. Em 23/12/2026 o dono decidiu que não há prazo de retorno
(`webapp/docs/migracao-total.md`, §2 e §10, item 1). O que muda:

- O PHP não lê o segredo depois da virada. A cifra é feita **só no Node**, no
  dia da virada ou logo depois, em dois passos: (1) o Node passa a ler cifrado
  **ou** em claro e um comando cifra os existentes (antes, uma migração alarga
  a coluna, hoje `VARCHAR(64)`); (2) a leitura em claro sai. Desde o passo
  (1), toda gravação nova (ativar ou refazer o 2FA) já sai cifrada. O passo
  (2) só vem depois de uma consulta que só conta e mostra zero segredos sem
  o prefixo `v1:`, e um teste ativa o 2FA depois do comando e entra depois
  da retirada da leitura em claro. Os dois formatos convivem só durante a
  conversão.
- O formato versionado (`v1:<nonce>:<cifra>`, XChaCha20-Poly1305) continua a
  proposta e é fixado antes de dimensionar a coluna. A conta, com nonce de
  24 bytes e etiqueta de 16, em base64: o segredo de 32 caracteres base32
  (`Totp::generateSecret(20)`) vira 3 + 32 + 1 + 64 = 100 caracteres.
  Alargar com folga (por exemplo `VARCHAR(255)`).
- A chave fica fora do banco: é a `APP_KEY` do `webapp.env`, que tem de ser
  igual à `app.key` do `config.php` (a mesma que cifra a senha do SMTP). O
  PHP não a usa para o 2FA. O `config.php` sai do servidor na limpeza de
  D+1 e fica só no cofre (`webapp/docs/migracao-total.md`, §8.13).
- Antes da virada nada cifrado vai para produção: o PHP de produção ainda lê
  o campo. A contingência que resta (restaurar o retrato da virada e religar
  o PHP, até a manhã de D+1, prazo confirmado pelo dono em 23/12/2026) usa
  o retrato de antes da cifra, com o
  segredo em claro, e não é afetada.
