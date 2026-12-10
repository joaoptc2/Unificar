# Ambiente de testes: guia para a TI

**Versão para testes de 09/12/2026, guia atualizado em 10/12/2026.** Este
guia é para a **TI do hospital**:
montar o ambiente, entregar os usuários aos testadores, zerar entre as
rodadas e juntar os resultados. Os testadores (enfermagem, RH, CCIH/SESMT,
manutenção, qualidade/documentos e TI) usam o
[roteiro de testes](roteiro-de-testes/README.md), um arquivo por módulo.
O que muda nesta versão está nas [notas da versão](notas-da-versao.md).

Resumo em quatro linhas:

1. O ambiente de testes é um portal igual ao da produção, com **outro banco,
   outro endereço e nenhuma ligação com a produção**.
2. O padrão é um banco **só com dados inventados** (opção A, seção 3). A
   cópia anonimizada da produção (opção B, seção 4) **não deve ser usada com
   os testadores até uma nova verificação independente**: o anonimizador
   foi reprovado quatro vezes e corrigido de novo depois da última; o dono
   decide se ela fica nesta versão.
3. Todos os usuários de teste entram com a senha **`Teste@2026`**, que só
   existe no ambiente de testes (seção 8). Por isso o ambiente publicado
   fica **restrito à rede do hospital** (seção 5, item 6: obrigatório).
4. Entre uma rodada e outra, o ambiente volta ao estado inicial com um
   comando (seção 10).

---

## Sumário

1. [O que é, e por que fica separado da produção](#1-o-que-é-e-por-que-fica-separado-da-produção)
2. [Duas opções de dados](#2-duas-opções-de-dados)
3. [Opção A: dados fictícios (padrão)](#3-opção-a-dados-fictícios-padrão)
4. [Opção B: cópia anonimizada da produção](#4-opção-b-cópia-anonimizada-da-produção)
5. [Publicar num VPS de testes](#5-publicar-num-vps-de-testes)
6. [Moodle no ambiente de testes](#6-moodle-no-ambiente-de-testes)
7. [E-mail no ambiente de testes](#7-e-mail-no-ambiente-de-testes)
8. [Usuários de teste e o que cada perfil vê](#8-usuários-de-teste-e-o-que-cada-perfil-vê)
9. [O que já vem semeado](#9-o-que-já-vem-semeado)
10. [Zerar o ambiente entre rodadas](#10-zerar-o-ambiente-entre-rodadas)
11. [Como os testadores relatam problemas e como a TI junta os resultados](#11-como-os-testadores-relatam-problemas-e-como-a-ti-junta-os-resultados)
12. [Se algo der errado](#12-se-algo-der-errado)
13. [Defeitos conhecidos (não são desta versão)](#13-defeitos-conhecidos-não-são-desta-versão)
14. [Apêndice: catálogo do anonimizador](#apêndice-catálogo-do-anonimizador)

---

## 1. O que é, e por que fica separado da produção

O ambiente de testes roda **o mesmo código** que vai para a produção, mas
num banco próprio e num endereço próprio. Os testadores podem criar, editar,
excluir e errar à vontade: nada do que fizerem lá chega ao portal de
verdade.

Ele fica separado por três motivos:

- **LGPD.** O portal guarda dados de saúde (vacinas, atestados, a Busca
  Fonada da CCIH) e de RH (CPF, nascimento, salário). Testar com esses dados
  espalharia dado pessoal para mais pessoas e mais máquinas sem necessidade.
  Por isso o padrão é um banco **sem nenhuma pessoa de verdade**.
- **Segurança.** O ambiente de testes tem uma senha conhecida por todos os
  testadores. Se ele falasse com o banco, o Moodle, o e-mail ou o backup da
  produção, essa senha conhecida abriria portas de verdade. E, aberto para a
  internet, ela deixaria qualquer pessoa entrar como administrador do
  servidor de testes: por isso ele só abre na rede do hospital (seção 5,
  item 6).
- **Tranquilidade para testar.** Um teste que apaga, reenvia senhas ou muda
  permissões não pode correr o risco de atingir pessoas reais.

**Regras que valem sempre**

- A senha de teste é **`Teste@2026`** e só existe no ambiente de testes.
  Nunca use uma senha da produção no ambiente de testes, nem a de teste na
  produção.
- O ambiente de testes **nunca** aponta para o banco, o Moodle, o servidor de
  e-mail (SMTP), o bucket de backup ou o `config.php` da produção.
- Os dois scripts deste guia **se recusam** a rodar no banco configurado no
  `config.php` da máquina (o banco do próprio portal). A única exceção é
  controlada: `--portal-de-testes`, só para um banco vazio ou criado pelo
  próprio script (seção 5).
- Os scripts são publicados junto com o código (pasta `scripts/`), então
  também existem no servidor da produção. Lá eles recusam: o banco do
  `config.php` da produção tem tabelas e não tem a marca do script.
- Capturas de tela: no banco fictício não há dado real, então pode. Na
  cópia anonimizada, só depois do `--aplicar` e da revisão da seção 4.5.
  Nunca da produção.

---

## 2. Duas opções de dados

| | **A. Dados fictícios** (padrão) | **B. Cópia anonimizada da produção** |
|---|---|---|
| Script | `scripts/ambiente-testes.php` | `scripts/anonimizar-copia.php` |
| O que tem | Pessoas, documentos, chamados e casos inventados, montados para exercitar cada correção desta versão | A estrutura real (setores, documentos, equipamentos, layouts, planos, grupos e permissões), com as pessoas trocadas por fictícias e **sem o histórico delas** (vacinas, atestados, férias, escalas, agenda, Busca Fonada) |
| Dado pessoal | Nenhum | A cópia **continua sendo dado pessoal** pela LGPD (seção 4.6) |
| Quem pode ver o banco | Qualquer pessoa da TI | Só a TI que montou; testadores só pela tela |
| Trabalho | Um comando, ~3 segundos | Dump, restauração, marca, prévia, anonimização, revisão à mão |
| Zerar entre rodadas | Um comando (seção 10) | Restaurar a cópia e anonimizar de novo |
| Recomendação | **Use esta.** O roteiro de testes foi escrito para ela | **Não usar com os testadores até nova verificação independente** (seção 4.1). Depois dela, só se o teste precisar da estrutura real e o dono aceitar por escrito os riscos (seção 4.6) |

---

## 3. Opção A: dados fictícios (padrão)

### 3.1 O que o script faz

`php scripts/ambiente-testes.php <banco>`:

- cria o banco pelo `scripts/banco-local.php` (esquema, módulos e migrações,
  inclusive a 022);
- grava logo no começo uma marca no próprio banco: primeiro no comentário
  do banco (só enquanto o esquema é criado) e, logo depois, na chave
  `ambiente.testes` da tabela `settings`, quando o comentário sai. É por essa
  marca que o script reconhece depois um banco que ele mesmo criou. Um dump
  importado por cima de um banco semeado troca a tabela `settings` e leva a
  marca junto: a partir daí o script trata o banco como alheio e recusa,
  também com `--recriar`;
- semeia, **usando as regras do próprio sistema** (acesso padrão do
  funcionário, presets de permissão, validade de vacina, meses de
  calendário), um usuário por perfil, dez funcionários fictícios e os casos
  das correções desta versão (seção 9);
- deixa o envio de e-mail desligado no banco (`mail.enabled = 0` em
  `settings`);
- termina mostrando "Ambiente de testes pronto no banco ..." e a lista de
  usuários. **Sem essa linha, o semeio não terminou** (seção 12).

Os nomes são claramente inventados ("Ana Teste da Silva", "Paciente
Fictício 01"), os CPFs seguem o padrão `000.000.0XX-XX` com dígitos
verificadores válidos e os e-mails usam domínios que não entregam nada
(`@teste.invalid`, `@sem-email.local`, `@moodle.local`).

O script **recusa** (e não cria nem apaga nada) quando:

- o banco é o do `config.php` (o do portal), sem `--portal-de-testes`;
- o nome difere do banco do portal, ou de um banco que já existe, só nas
  maiúsculas/minúsculas (no Linux seriam bancos diferentes e o esquema
  falharia no meio);
- o banco existe, tem tabelas e não foi criado por este script — com ou sem
  `--recriar`;
- o banco foi criado pelo script e falta `--recriar` (inclusive quando o
  semeio anterior parou no meio).

Um banco que existe **vazio** (criado pela TI, sem tabelas) é aceito.

### 3.2 Num computador da TI

Requisitos:

- PHP 8.3 ou 8.4 com as **mesmas extensões que o VPS exige** (lista do
  `deploy/vps/provisionar.sh`): `pdo_mysql`, `mbstring`, `curl`, `gd`,
  `intl`, **`dom`/`xml`**, `zip`, `fileinfo`, `openssl`, `sodium` e `zlib`.
  No Ubuntu: `apt install php8.3-cli php8.3-mysql php8.3-mbstring
  php8.3-curl php8.3-gd php8.3-intl php8.3-xml php8.3-zip` (`fileinfo`,
  `openssl`, `sodium` e `zlib` já vêm no pacote comum). **Sem a `dom`**
  (pacote `php8.3-xml`), o filtro de HTML do editor cai, sem aviso, para um
  modo simplificado: links e imagens dos documentos somem ao salvar e os
  testadores relatariam defeitos que não existem. A conferência automática
  (3.3) recusa rodar sem ela;
- MariaDB 10.11 ou 11.x rodando;
- o repositório na versão a testar (um `git clone` serve: ele **não** traz
  `config.php`, e o passo 2 cria um só para o teste).

```bash
cd Unificar
# 1. Criar o banco de testes com os dados fictícios (~3 segundos).
#    Rode SEM as variáveis UNIFICAR_DB_NAME e UNIFICAR_CONFIG no ambiente
#    (num clone novo, o aviso "nenhum config.php encontrado" é normal).
#    Conexão: DB_HOST, DB_PORT, DB_USER, DB_PASS (as mesmas do
#    scripts/banco-local.php); sem DB_HOST, usa o socket local como root.
php scripts/ambiente-testes.php unificar_testes

# 2. Criar um config só para o teste, FORA do repositório, a partir do
#    modelo (e-mail e Moodle já vêm desligados nele: mail.enabled e
#    moodle.enabled = false). Se o MariaDB desta máquina não aceita o root
#    sem senha, ajuste no arquivo db.user e db.pass (os do passo 1).
CFG=~/unificar-config-testes.php
sed -e "s/'portal_unificado'/'unificar_testes'/" \
    -e "s/troque-esta-chave-por-um-valor-aleatorio/$(openssl rand -hex 32)/" \
    config/config.example.php > "$CFG"

# 3. Servir o portal com esse config (a variável vale só para este comando).
UNIFICAR_CONFIG="$CFG" php -S 127.0.0.1:8080

# 4. Abrir http://127.0.0.1:8080. A tela tem de ser "Entrar — Hospital
#    Fictício — AMBIENTE DE TESTES". Entrar com um usuário da seção 8.
```

> **Se aparecer a tela "Instalação", pare: não preencha nada.** Ela aparece
> quando o portal não achou config nenhum (faltou o `UNIFICAR_CONFIG` do
> passo 3). Instalar por cima do banco de testes troca a senha do `admin` e
> o nome do hospital (some o aviso "AMBIENTE DE TESTES") e grava um config
> fixo na pasta `<repositório>-config`, ao lado do clone, que passa a valer
> no lugar do `config/config.php` e faz o comando de zerar (seção 10)
> recusar. Se isso aconteceu: apague a pasta `<repositório>-config` e semeie
> de novo com `--recriar`. Só abrir a tela de Instalação já cria essa pasta,
> vazia: pode apagá-la.

Atalho para quem já tem o `config/config.php` de desenvolvimento que lê o
nome do banco da variável `UNIFICAR_DB_NAME`:
`UNIFICAR_DB_NAME=unificar_testes php -S 127.0.0.1:8080` no lugar dos passos
2 e 3.

**App novo (/app, a Intranet em TypeScript):** opcional. Siga o
`webapp/README.md` (`pnpm dev`) com `DB_NAME=unificar_testes`. Os mesmos
usuários e senhas valem lá.

### 3.3 Conferência automática do ambiente

A TI pode conferir quando quiser que o semeador, as telas e o anonimizador
estão funcionando (leva cerca de 1 minuto; a última rodada completa, de
10/12/2026, com a parte do navegador, terminou com `PASSOU: 189 ok, 0
falha(s)`):

```bash
php tests/ambiente/testar.php --banco=unificar_teste_ambiente --porta=18740
```

- A parte "navegador" abre e salva cada documento semeado no Chromium (com o
  editor do app novo) e precisa do `webapp/` instalado e do Chromium do
  Playwright. Numa máquina nova (Node 22 e pnpm instalados), com acesso à
  internet:
  `cd webapp && pnpm install --frozen-lockfile && pnpm exec playwright install chromium`.
  (O `--offline` só funciona onde o pnpm já tem os pacotes guardados; numa
  máquina nova ele para com `ERR_PNPM_NO_OFFLINE_TARBALL`.) Sem o `webapp/`
  ou sem o Chromium, o teste **falha de propósito** e diz o comando que
  falta. Para rodar só o resto: `--so=semeador,tela,anonimizador`.
- Antes de tudo, a conferência confere as extensões do PHP (3.2) e **recusa
  rodar** sem alguma delas, dizendo qual falta: sem a `dom`, ela passaria
  numa máquina em que o editor dos testadores perde links e imagens.
- A parte "semeador" também semeia um banco "daqui a 200 dias", para conferir
  que os dados continuam coerentes com o tempo. Para isso precisa do
  `faketime` (`apt install faketime`); sem ele, essa conferência falha.
- A saída não tem dado pessoal: pode ser enviada ao suporte.
- A pasta `tests/` não vai para o servidor publicado: rode a conferência numa
  máquina da TI com o repositório. Ela confere **os scripts** (semeador,
  telas, anonimizador) com bancos próprios, que cria e apaga; **não**
  examina o ambiente publicado. Para o VPS de testes, quem confere é o
  `smoke-test.sh` do `deploy/vps` (rodado pelo `unificar-publicar`) e o
  ACESSO-01 do roteiro.

---

## 4. Opção B: cópia anonimizada da produção

> **Não use a opção B com os testadores até uma nova verificação
> independente.** O anonimizador foi reprovado três vezes por verificações
> independentes, cada vez por um caminho diferente, e foi redesenhado em
> 10/12/2026; uma quarta verificação, no mesmo dia, ainda refez as férias e
> o atestado de um técnico pelos chamados que ele atendeu, e o script foi
> corrigido de novo (seção 4.1). A correção passou no teste automático de
> atacante, mas ainda não foi conferida por ninguém de fora. A decisão de
> manter a opção B nesta versão ou retirá-la é do dono (DP-44 nas
> [notas da versão](notas-da-versao.md#7-decisões-tomadas-por-padrão-precisam-do-aval-de-quem-usa)).
> A opção A (banco fictício) é a recomendada e cobre todo o roteiro.

### 4.1 Quando faz sentido

Só quando o teste depende da **estrutura real** e não dá para imitá-la com
dados fictícios: por exemplo, conferir os layouts timbrados de verdade, a
árvore real de setores e permissões, ou o volume real de documentos,
equipamentos e planos. Para conferir as correções desta versão, o banco
fictício basta: o roteiro foi escrito para ele.

A cópia anonimizada **não traz o histórico das pessoas** (seção 4.4):
vacinas, atestados, férias, escalas, agenda do RH, vencimentos,
treinamentos, dependentes, a Minha Área e a Busca Fonada saem inteiros.
Os casos do roteiro dessas telas só funcionam no banco fictício.

Antes de começar, o dono precisa **aceitar por escrito os riscos da seção
4.6** (DP-39). Se não aceitar, fique com a opção A.

**Situação do anonimizador (10/12/2026), dita às claras:**

- A versão anterior deslocava para trás todas as datas de cada pessoa, um
  número de dias sorteado por pessoa. Três verificações independentes
  reprovaram esse desenho, cada uma por um caminho novo: na 1ª, datas que
  não andavam; na 2ª, o nascimento fictício tirado do número interno, as
  datas que o sistema grava sozinho e os dependentes; na 3ª, a agenda do RH
  (as turmas e reuniões sem funcionário guardavam a data verdadeira), o dia
  da semana, a virada do mês da escala, a criação da conta no dia da
  admissão, os números internos iguais aos da produção e o rastro dos
  atestados. Com qualquer um desses caminhos, a própria cópia devolvia o
  deslocamento de cada pessoa e, com ele, as datas verdadeiras de vacinas,
  afastamentos e férias.
- Remendar caminho por caminho não convergia. Por isso o script foi
  **redesenhado** (seção 4.4): o histórico de cada pessoa sai inteiro, a
  ficha do funcionário ganha datas sorteadas de novo (sem relação com as
  verdadeiras) e número interno novo, e toda coluna de data de toda tabela
  que fica tem uma classe declarada no script.
- O teste automático (`tests/ambiente/testar.php`) agora faz o papel do
  atacante com um histórico fictício de três anos gravado no ritmo da
  produção e tenta **todos** os caminhos das três verificações, mais a
  comparação pelo número interno. Resultado: nenhuma data original e nenhum
  fato de saúde recuperado. O mesmo teste, rodado contra o script anterior,
  recupera a admissão exata de 7 a 11 dos 40 funcionários fictícios
  (conforme o sorteio) e, pelo número interno, as vacinas dos 40, os
  afastamentos de 19 e os 25 atestados.
- Uma **quarta verificação independente** (10/12/2026) atacou o redesenho
  por um caminho que o teste não cobria: o **trabalho**. A conta do técnico
  de equipamentos médicos tem o mesmo número da produção e a especialidade
  dele fica na cópia; os chamados que ele atendeu ficavam com a conta e com
  o dia e a hora. Os dias trabalhados davam a escala 12x36 e os buracos
  nela: as férias e o atestado, com no máximo 1 dia de erro. O mesmo valia
  para as limpezas, o histórico dos documentos e as conversas diretas do
  chat (o par de contas).
- **Correção (no fechamento desta versão):** a pessoa sai do trabalho. Toda
  coluna de conta de um registro de trabalho (quem abriu, atendeu ou
  registrou o chamado, limpou, inspecionou, criou, aprovou ou alterou o
  documento, lançou o indicador, escreveu o plano, o cartão, o comentário
  ou o comunicado) vira vazia; o dia em que o trabalho foi feito fica só
  com o mês (1º dia do mês), também no número do chamado, que trazia o dia
  (`OS-AAAAMMDD-XXXX`); as conversas diretas saem. Sem o dia, quem sabe que
  fulano é o único técnico de equipamentos médicos não refaz mais a escala
  dele pelos chamados desses equipamentos. Uma coluna de conta nova, que o
  script não conheça, faz o script recusar.
- O teste automático ganhou o caminho **trabalho**: seis meses de chamados,
  limpezas e histórico de documentos de três pessoas que são as únicas no
  papel (técnico e limpeza em 12x36, qualidade em dias úteis), cada uma com
  férias e atestado. No banco sem anonimizar, o atacante acha as 6
  ausências pela conta e pelo papel, e as 2 do técnico pelo número do
  chamado; com o script de antes da correção, acha as mesmas 6, 6 e 2 na
  cópia; com o script corrigido, 0, 0 e 0, e nenhuma conversa direta.
- **Ainda não houve verificação independente desta correção.** Até lá, a
  opção B não deve ser usada com os testadores.

### 4.2 Cuidados (valem do começo ao fim)

- **Quem faz:** só a TI.
- **Onde restaurar e anonimizar:** numa **instância descartável** do
  MariaDB, de preferência em memória (seção 4.3), **nunca no servidor de
  testes**. O InnoDB guarda no arquivo de refazer (redo log) os valores que
  passaram pelo banco, por semanas, mesmo depois do `DROP DATABASE`: quem
  tivesse acesso de root ao disco do servidor (ou a um snapshot do VPS no
  provedor) leria nomes, CPFs, atestados e hashes de senha originais. O
  servidor de testes só recebe o dump do banco **já anonimizado**.
- **Quem pode acessar o banco da cópia:** só a TI que a montou. Os
  testadores usam **só a tela** do portal de testes; ninguém recebe dump,
  planilha ou acesso direto ao banco.
- **Onde fica:** a cópia **nunca** fica acessível fora do ambiente de
  testes: nada de dump em e-mail, pendrive, notebook pessoal, nuvem pessoal
  ou pasta compartilhada. O ambiente de testes fica restrito à rede do
  hospital (seção 5, item 6, obrigatório nas duas opções).
- **Quanto tempo:** só durante a rodada de testes. **No fim, apague** (seção
  4.7).
- **Backups do servidor de testes:** com a cópia anonimizada, desligue o
  backup para fora (`RESTIC_REPOSITORY` vazio) ou use um repositório só de
  testes, apagado no fim junto com a cópia.

### 4.3 Passo a passo

Numa máquina Linux da TI com o repositório na versão a testar, o MariaDB
10.11 instalado (só os programas: a instância abaixo é outra) e memória
livre para o banco inteiro (o diretório fica em `/dev/shm`, na memória, e
some ao desligar a instância ou a máquina). Comandos como root
(`sudo -i`):

1. **Dump** da produção como no [`deploy/vps/README.md`](../deploy/vps/README.md#7-migração-do-banco),
   §7, trazido de servidor para servidor direto para a pasta da instância
   descartável (nunca por e-mail, pendrive ou notebook pessoal).
2. **Subir a instância descartável** (só aceita conexão da própria máquina;
   a senha vale só para ela):
   ```bash
   D=$(mktemp -d -p /dev/shm anon.XXXX)
   mariadb-install-db --datadir="$D/dados" --auth-root-authentication-method=socket --skip-test-db
   mariadbd --no-defaults --user=root --datadir="$D/dados" --socket="$D/sock" \
            --port=33099 --bind-address=127.0.0.1 --skip-log-bin --pid-file="$D/pid" &
   SENHA=$(openssl rand -hex 16)
   mariadb --socket="$D/sock" -e "CREATE USER anon@'127.0.0.1' IDENTIFIED BY '$SENHA';
                                  GRANT ALL ON *.* TO anon@'127.0.0.1'"
   export DB_HOST=127.0.0.1 DB_PORT=33099 DB_USER=anon DB_PASS="$SENHA"
   ```
3. **Restaurar** (com outro nome, nunca o do `config.php` da máquina):
   ```bash
   mariadb -h 127.0.0.1 -P 33099 -u anon -p"$SENHA" -e "CREATE DATABASE unificar_copia CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
   zcat "$D"/portal-*.sql.gz | mariadb -h 127.0.0.1 -P 33099 -u anon -p"$SENHA" --default-character-set=utf8mb4 unificar_copia
   ```
4. **Marcar como cópia** (passo humano, de propósito; o valor tem de ser o
   nome do próprio banco, então uma marca que venha dentro de um dump
   restaurado com outro nome não vale):
   ```bash
   mariadb -h 127.0.0.1 -P 33099 -u anon -p"$SENHA" -e "INSERT INTO unificar_copia.settings (setting_key, setting_value) VALUES ('ambiente.copia_anonimizavel', 'unificar_copia')"
   ```
5. **Prévia** (só nomes de tabela e coluna e contagens, nenhum valor):
   `php scripts/anonimizar-copia.php unificar_copia`.
   Se aparecerem "tabelas fora do catálogo" (sobras de sistemas antigos),
   decida: classificar no script ou apagar as linhas delas com
   `--esvaziar-desconhecidas`. Uma coluna de texto nova numa tabela
   conhecida, ou uma tabela que fica e aponta para um funcionário, faz o
   script recusar sempre: o catálogo tem de ser atualizado junto com o
   código.
6. **Anonimizar:** `php scripts/anonimizar-copia.php unificar_copia --aplicar`
   (uma transação por tabela). Se parar no meio, rodar de novo termina o
   serviço.
7. **Revisar à mão** (seção 4.5) antes de tirar o dump.
8. **Tirar o dump só do banco anonimizado** e **apagar a instância
   descartável** (com ela vão o dump da produção, o redo log e tudo o que
   passou por ela):
   ```bash
   mysqldump -h 127.0.0.1 -P 33099 -u anon -p"$SENHA" --single-transaction --routines --triggers --events \
             --hex-blob --default-character-set=utf8mb4 --skip-dump-date unificar_copia | gzip > /root/copia-anonimizada.sql.gz
   mariadb-admin --socket="$D/sock" shutdown
   rm -rf "$D"
   unset DB_HOST DB_PORT DB_USER DB_PASS SENHA
   ```
9. **No servidor de testes**, restaurar só `copia-anonimizada.sql.gz` (de
   servidor para servidor) num banco `unificar_copia`, apontar o
   `config.php` do ambiente de testes para ele (e, com o /app publicado, o
   `DB_NAME` do `webapp.env`, seguido de `provisionar.sh --somente webapp`)
   e apagar o arquivo (`shred -u copia-anonimizada.sql.gz`).
10. **Entrar:** `admin` (o primeiro administrador), `usuario<id>`,
    `moodle<id>` ou, para funcionários, o **CPF fictício novo** (veja em RH >
    Funcionários). A senha é `Teste@2026` em todas as contas que tinham
    senha do portal; as contas sem senha do portal (só Moodle) continuam
    sem. Os CPFs da cópia são fictícios, mesmo fora do padrão
    `000.000.0XX` do banco fictício: o script os gera do **número interno
    novo** de cada funcionário (`000.000.1XX` em diante; com mais de 899
    funcionários aparecem `000.001.XXX` e seguintes), sempre começando com
    000 e com dígitos verificadores válidos. O CPF verdadeiro de ninguém
    fica na cópia, e o número interno de cada funcionário na cópia **não é
    o da produção** (quem abrir na cópia o número de alguém da produção vê
    outra pessoa, fictícia).

### 4.4 O que o script trata

A lista completa está no próprio script (`CATALOGO`, `DATAS`,
`TRATAMENTOS`, `CONFIG_MANTER`) e no [apêndice](#apêndice-catálogo-do-anonimizador).
Em resumo:

- **O histórico de cada pessoa sai inteiro:** vacinas e sorologias, pedidos
  de vacina, atestados e todo o rastro deles (registros da ficha, retorno na
  agenda, documentos da ficha), férias, escalas, agenda do RH, vencimentos e
  renovações, treinamentos feitos, dependentes, solicitações ao RH,
  integração, leituras de comunicados, respostas de pesquisa, candidatos,
  ciência de documentos, a Minha Área (eventos, notas, tarefas,
  solicitações, respostas de formulário) e a Busca Fonada (cirurgias e
  tentativas de contato). Nenhuma data de evento de uma pessoa fica na
  cópia. Saem também, como antes: auditoria, tentativas de login,
  redefinições de senha, notificações, fila e testes de e-mail, uso do
  assistente, mensagens e anexos do chat (os canais ficam, renomeados),
  caixas de e-mail pessoais, envios públicos de currículo, **todo o canal de
  denúncias**, advertências, elogios, pontuações (e resgates de brindes),
  histórico salarial e assinaturas de documentos.
- **Toda coluna de data de toda tabela que fica tem uma classe** (`DATAS`
  no script):
  - **neutra** (o padrão, também para uma coluna nova): o dia da
    anonimização às 00:00, igual em todas as linhas de todas as tabelas —
    cadastro e alteração de cada linha, concessão de módulo e de
    permissão, entrada em grupo, setores de documentos, membros de canal e
    de quadro, criação, troca de senha e último acesso das contas. A troca
    das neutras é a última de cada tabela e cita todas as colunas que o
    banco atualiza sozinho, então nenhuma ganha a hora de agora depois;
  - **institucional** (fica como está): as datas planejadas e de vida de
    documentos (validade, próxima revisão), equipamentos (aquisição,
    instalação, calibração feita pela empresa calibradora), planos de
    manutenção (próxima data), planos e quadros (início, fim, prazo),
    indicadores (mês de referência, prazo da ação), comunicados e
    pesquisas. Nenhuma é o dia em que uma pessoa fez alguma coisa;
  - **do mês** (só o 1º dia do mês, 00:00): o dia em que alguém **fez** o
    trabalho — abertura, agendamento, início, fim e parada dos chamados,
    histórico dos chamados, limpezas, histórico, aprovação, revisão e
    ciência dos documentos, conclusão e verificação das ações dos
    indicadores, última manutenção feita, itens e cartões concluídos,
    quadro arquivado;
  - **ficha** (só na ficha do funcionário): nascimento, admissão,
    desligamento, ASO e validade do conselho, **sorteados de novo**, um a
    um, sem relação com os verdadeiros (nascimento entre 1960 e 2002,
    admissão depois dos 18 anos e até 30 dias atrás);
  - **vazia:** afastamento e retorno; quem estava "afastado" volta a
    "ativo".
- **Funcionários:** nome, CPF, e-mail, telefone, endereço, foto e
  observações viram fictícios; **número interno novo** (sorteado, não fica
  gravado; o CPF e o nome fictícios saem dele); cargo + setor + sigla do
  conselho são embaralhados juntos, e gênero e tipo de contrato são
  embaralhados; o número e a validade do conselho seguem a sigla nova (quem
  ficou sem sigla fica sem número).
- **Contas:** nome, login, e-mail, telefone, cargo e setor digitados,
  segredo do 2FA e senha são trocados; o vínculo conta ↔ funcionário é
  embaralhado (as permissões de uma conta revelam o papel da pessoa, então a
  ficha ligada a ela passa a ser outra). O número interno das contas fica o
  mesmo da produção.
- **A pessoa sai do trabalho:** nenhum registro de trabalho fica com a
  conta de quem o fez — chamados (quem abriu e quem atendeu), histórico e
  fotos dos chamados, limpezas, inspeções, movimentos de estoque,
  calibrações, documentos (quem criou e quem aprovou), versões e histórico
  dos documentos, lançamentos, ações e importações dos indicadores, planos
  (quem criou e alterou), itens (responsável), cartões (responsável e quem
  criou), comentários, comunicados e pesquisas. O número do chamado vira
  `OS-<número>` (o do sistema trazia o dia). Ficam só as contas que dizem o
  papel ou dão acesso (lista "Contas que ficam" no apêndice): grupos,
  permissões, setores de documentos, membros de canal, equipe e quadro, o
  técnico de cada especialidade, o responsável pelo indicador e o dono do
  plano, do quadro privado e do diagrama privado (sem eles, o dono perderia
  o acesso). Na tela da cópia, por isso, "Minhas OS", "meus itens" e "meus
  cartões" começam vazios, e os chamados e documentos antigos aparecem sem
  autor; o que os testadores criarem na cópia grava normalmente.
- **Chat:** as conversas diretas saem, com os membros e os favoritos (o par
  de contas dizia quem conversa com quem); os canais ficam, renomeados.
- **Busca Fonada:** além das cirurgias e tentativas apagadas, a lista de
  médicos fica só com nomes fictícios ("Médico Fictício <n>").
- **Configurações:** só ficam as chaves exatas conhecidas, sem segredo e sem
  texto livre (marca, cores, backup agendado, limpeza, segurança...). Saem
  SMTP, caixa IMAP, chave do assistente, os modelos de texto livre (e-mail,
  aniversariantes, mensagens da tela de login e da página inicial, CSS) e
  qualquer chave que a lista não cite. O e-mail fica desligado.
- **Fica como está:** o que é estrutura ou institucional (setores,
  categorias, equipamentos, layouts, catálogos de vacinas, treinamentos e
  procedimentos, documentos, planos, quadros, grupos e permissões), com o
  texto livre listado para revisão (seção 4.5).

### 4.5 O que o script não trata (revisar antes de liberar)

1. **Texto livre que fica.** A prévia e o resultado listam **toda** coluna
   de texto que alguém digita na tela e que fica na cópia (mais de cem:
   títulos de documentos, cabeçalho, rodapé e capa dos layouts
   ("Responsável técnico: Dr. ..."), nomes de equipamentos e peças,
   instruções de limpeza, colunas do kanban, categorias do chat, nomes de
   emoji, perguntas e opções de formulários e pesquisas, descrições de
   cargos, indicadores, grupos...), cada uma com quantas linhas têm texto.
   Troque ali, pela tela da cópia ou no banco da instância descartável,
   qualquer nome de pessoa ou de paciente. A lista é calculada do catálogo:
   uma coluna nova entra sozinha. A lista completa está no apêndice ("Texto
   livre que fica").
2. **Fora do banco** (o script não alcança):
   - `uploads/` e `storage/` da produção: **não copie**. Atestados,
     documentos de funcionários, anexos do chat, fotos de OS e comprovantes
     de vacina moram lá, e `storage/backups` tem dumps completos. No máximo
     `uploads/branding` (logo) e `uploads/layouts` (papel timbrado);
   - `config.php` e `/etc/unificar/webapp.env`: escreva novos (seção 5); a
     chave do Moodle (`moodle.admin_token`), a senha do SMTP e a `app.key` da
     produção não vão para o ambiente de testes;
   - sessões: as do PHP ficam em arquivos do servidor e as do /app no Redis.
     O servidor de testes tem os seus, vazios. Não copie
     `/var/lib/php/sessions` nem o Redis da produção.

### 4.6 Riscos que sobram (o dono precisa aceitar)

- **O papel de cada conta fica.** As contas continuam com os grupos,
  permissões, setores de documentos, canais e quadros da produção, e com os
  papéis da lista "Contas que ficam" (o técnico de cada especialidade, o
  responsável por cada indicador, o dono de cada plano). Quem conhece a
  estrutura reconhece "a conta do técnico de equipamentos médicos", só que
  com nome fictício. A ficha ligada a ela é outra, fictícia; o histórico
  pessoal saiu; e nenhum registro de trabalho fica com a conta.
- **Os números das contas são os da produção** (o dos funcionários, não).
  O script não os renumera porque centenas de colunas apontam para elas; é
  por isso que a conta sai de todo registro de trabalho.
- **O mês de cada trabalho fica.** Os chamados, as limpezas e o histórico
  dos documentos ficam com o mês. Quem sabe que fulano é o único no papel
  (o único técnico de equipamentos médicos, a única limpeza de um setor)
  vê, pela quantidade de chamados ou limpezas por mês, que houve menos
  trabalho em julho: isso sugere uma ausência naquele mês, sem dizer em que
  dias, por quanto tempo nem por quê (férias, atestado ou pouca demanda).
- **Datas planejadas calculadas de uma execução.** Algumas datas que ficam
  saem de um trabalho feito: a próxima revisão de um documento (a última
  revisão mais o intervalo) e a próxima manutenção de um plano (a última
  mais a frequência). Elas ainda entregam o dia daquela revisão ou
  manutenção. São poucas por pessoa e não formam uma escala, e quem as fez
  não está na linha.
- **O texto livre institucional** depende da revisão à mão (seção 4.5).
- **A cópia continua sendo tratada como dado pessoal (LGPD):** banco só
  para a TI, testadores só pela tela, nenhum dump da cópia circulando,
  ambiente restrito à rede do hospital.
- **O redesenho ainda não foi conferido por uma verificação independente**
  (seção 4.1). O teste automático confere todos os caminhos que já se
  conhecem; um caminho novo só uma revisão de fora acharia.

Se o dono não aceitar, use só o banco fictício, que não tem nenhum desses
riscos. A aceitação fica registrada nas
[decisões das notas da versão](notas-da-versao.md#7-decisões-tomadas-por-padrão-precisam-do-aval-de-quem-usa)
(DP-39), e a decisão de manter ou retirar a opção B desta versão, na DP-44.

### 4.7 No fim do teste: apagar

1. Apagar o banco da cópia no servidor de testes:
   `mariadb -e "DROP DATABASE unificar_copia"` (confira o nome antes: nunca
   o banco da produção).
2. Apagar o que tenha sobrado de dump (`shred -u`), os pacotes do backup
   interno do servidor de testes (Administração > Backup, ou a pasta
   `backups`) e o repositório de backup de testes, se houver.
3. Voltar o `config.php` do ambiente de testes para o banco fictício (ou
   desligar o servidor de testes).
4. Se, por engano, a cópia da produção foi restaurada ou anonimizada no
   próprio servidor de testes (contra a seção 4.3), o `DROP DATABASE` **não
   basta**: o redo log do MariaDB guarda os valores originais por semanas
   (e apagar o arquivo `ib_logfile0` impede o MariaDB 10.11 de subir).
   Descarte o VPS de testes e os snapshots dele no provedor, e monte outro
   pela seção 5.
5. Registrar quando a cópia foi criada e apagada e quem teve acesso.

---

## 5. Publicar num VPS de testes

Siga o [`deploy/vps/README.md`](../deploy/vps/README.md) num **VPS separado**
(nunca o da produção), com estas diferenças:

1. **§5 Provisionamento:** um `/etc/unificar/unificar.env` **próprio**:
   - `DOMINIO` com um **endereço próprio de testes** (ex.:
     `portal-testes.<domínio do hospital>`), com o DNS apontando para o VPS
     de testes. Use um nome que deixe claro que é teste;
   - `DB_NOME=unificar_testes`, uma senha de banco nova
     (`openssl rand -base64 32`) e a chave SSH do deploy;
   - **não** reaproveite segredos da produção (senha do banco, senha do
     restic, chaves do bucket);
   - backup para fora: deixe `RESTIC_REPOSITORY` vazio (o provisionamento
     avisa que o backup para fora fica desligado) ou use um repositório só de
     testes.
2. **Certificado:** até o certbot rodar, o Nginx usa um certificado
   provisório autoassinado (o navegador avisa). Com o DNS do endereço de
   testes já apontando para o VPS, rode
   `sudo ./provisionar.sh --somente certificado --certificado` (README §5 e
   §9). Não use o certificado da produção.
3. **§6 config.php:** aqui **não** comece pelo config da hospedagem. Escreva
   um novo a partir do `config/config.example.php`:
   - `app.key` **nova** (aleatória);
   - `app.base_url` com o endereço de testes;
   - `db.*` com os valores do `.env` de testes;
   - `mail.enabled = false` (seção 7);
   - `moodle.enabled = false`, ou o Moodle de homologação (seção 6), sem o
     `moodle.admin_token` da produção;
   - `cron_secret = ''`.
4. **§7 Migração do banco:** no lugar de importar um dump, semeie o banco que
   o `provisionar.sh` criou vazio (como root; o root entra no MariaDB pelo
   socket):
   ```bash
   php8.4 /srv/unificar/portal/scripts/ambiente-testes.php unificar_testes --portal-de-testes
   unificar-permissoes        # por garantia
   ```
   `--portal-de-testes` é a única forma de semear o banco que o `config.php`
   do próprio portal usa, e só funciona se ele estiver **vazio** (recém-criado)
   ou já tiver sido criado por este script. Num banco com dados que não veio
   deste script (a produção, por exemplo), o script recusa, com ou sem a
   opção.
5. **§8 Primeiro deploy:** pule a cópia de `uploads/` e `storage/` da
   hospedagem (o banco fictício não tem anexos). Se quiser a logo e o papel
   timbrado reais, copie só `uploads/branding` e `uploads/layouts`.
6. **Acesso restrito à rede do hospital (obrigatório, nas duas opções).** No
   ambiente de testes a senha de todas as contas, inclusive a do `admin`
   (administrador global, sem troca obrigatória nem segundo fator), é
   `Teste@2026` e está escrita nos roteiros entregues aos testadores; e o
   endereço `portal-testes.<domínio>` aparece nos registros públicos de
   certificados. Aberto para a internet, qualquer pessoa que tenha visto um
   roteiro entraria como administrador, de casa ou depois da rodada, e
   poderia publicar uma página sem login com o domínio do hospital (golpe),
   mandar e-mail pelo servidor, baixar backups ou apagar o aviso "AMBIENTE DE
   TESTES" do nome. **Antes de entregar o endereço aos testadores:**
   - crie **um** arquivo em `/etc/unificar/nginx-acesso.d/` (a pasta é
     criada pelo `provisionar.sh`). O que estiver nela **nunca** é regravado
     por um novo provisionamento. **Não** escreva a restrição no arquivo do
     site (`/etc/nginx/sites-available/unificar.conf`): ele é regravado a
     partir do modelo a cada `provisionar.sh` (`--somente nginx`, `webapp`,
     `certificado`...) e a linha some sem aviso;
   - **por IP** (o preferido), com o IP de saída do hospital no lugar do
     exemplo:
     ```bash
     sudo tee /etc/unificar/nginx-acesso.d/10-hospital.conf >/dev/null <<'FIM'
     allow 203.0.113.10;   # IP de saída do hospital (troque pelo verdadeiro)
     allow 127.0.0.1;      # o próprio servidor (smoke-test e conferências)
     allow ::1;
     deny all;
     FIM
     ```
   - **ou por senha básica** na frente, se o hospital não tiver IP fixo de
     saída (o servidor continua entrando sem ela):
     ```bash
     sudo sh -c 'printf "testes:%s\n" "$(openssl passwd -apr1)" > /etc/unificar/nginx-acesso.senhas'
     sudo chown root:www-data /etc/unificar/nginx-acesso.senhas
     sudo chmod 640 /etc/unificar/nginx-acesso.senhas
     sudo tee /etc/unificar/nginx-acesso.d/10-senha.conf >/dev/null <<'FIM'
     satisfy any;
     allow 127.0.0.1;
     allow ::1;
     deny all;
     auth_basic "Portal de testes";
     auth_basic_user_file /etc/unificar/nginx-acesso.senhas;
     FIM
     ```
     O `openssl passwd -apr1` pede a senha (duas vezes). Entregue-a aos
     testadores junto com o endereço, **não** escrita nos roteiros;
   - aplique: `sudo nginx -t && sudo systemctl reload nginx`;
   - confira **de fora** da rede do hospital (um celular no 4G): o endereço
     tem de responder "403 Forbidden" (por IP) ou pedir usuário e senha
     (senha básica). De dentro, aparece a tela de entrada do portal.

   Vale para o portal e para o /app. Só as imagens públicas de `/uploads`
   (emojis, avatares e fotos, que no banco fictício não são de ninguém)
   continuam abertas a quem souber o endereço exato. O ensaio local do
   `deploy/vps` confere isso a cada rodada (`ensaio-local.sh testar`, parte
   "Restrição de rede da TI"). Entre rodadas, mantenha a restrição; se a
   próxima rodada demorar, desligue o servidor de testes; no fim dos testes,
   descarte o VPS de testes.
7. **§20 App novo (/app), se o piloto da Intranet for testado:** siga o
   README (`WEBAPP_PUBLICAR=1` no `unificar.env`). O
   `/etc/unificar/webapp.env` do VPS de testes é **gerado pelo
   `provisionar.sh` do próprio VPS de testes** (segredos novos: senha do
   banco do Node, senha do Redis, `SESSION_SECRET`). **Nunca copie o
   `webapp.env` da produção.** Confira nele:
   - `DB_NAME=unificar_testes` (o banco de testes);
   - `MOODLE_ENABLED=0`, `MOODLE_URL=` vazio e `MOODLE_ADMIN_TOKEN=` vazio,
     ou, para testar o login pelo Moodle, a URL e o token do **Moodle de
     homologação** (seção 6), nunca os da produção;
   - o /app não manda e-mail (não há configuração de e-mail no
     `webapp.env`).

   Depois de cada semeio com `--recriar`, rode
   `sudo /srv/unificar/repo/deploy/vps/provisionar.sh --somente webapp` (o
   `DROP DATABASE` leva junto a visão `unificar_webapp_contas` de que o Node
   precisa) e reinicie o `unificar-webapp`.

Para publicar uma versão nova no VPS de testes, use o mesmo
`unificar-publicar` da produção (README §11), apontando para o commit que vai
ser testado.

---

## 6. Moodle no ambiente de testes

Na produção, o login pelo Moodle **continua ligado** (decisão do dono:
"O login do Moodle pode ficar ligado em produção"). No ambiente de testes, o
cuidado é o contrário: ele nunca pode apontar para o Moodle da produção.

O login pelo Moodle existe em dois lugares, e os dois têm de apontar para o
mesmo lugar seguro: o portal PHP (bloco `moodle` do `config.php`) e o app
novo /app (`MOODLE_ENABLED`, `MOODLE_URL`, `MOODLE_SERVICE` e
`MOODLE_ADMIN_TOKEN` no `/etc/unificar/webapp.env`; localmente, no `.env` do
`webapp/`).

- **O padrão é o Moodle desligado** nos dois (`moodle.enabled = false` no
  config; `MOODLE_ENABLED=0`, `MOODLE_URL=` e `MOODLE_ADMIN_TOKEN=` vazios no
  `webapp.env`). O semeador avisa se o `config.php` da máquina estiver com o
  Moodle ligado. A conta `aluno.moodle` existe para conferir como uma conta
  "do Moodle" aparece (sem senha do portal) e a regra que impede vinculá-la a
  um funcionário pelo CPF.
- **Nunca** aponte o ambiente de testes para o Moodle da produção: quem
  entrasse no ambiente de testes com a senha do Moodle estaria digitando a
  senha real num servidor de testes.
- **Para testar o login pelo Moodle:** use o **Moodle de homologação** do
  hospital, se houver, com contas de teste; ou, **só num computador da TI**,
  o Moodle falso:

  ```bash
  php -S 127.0.0.1:18741 tests/ambiente/moodle-falso.php
  ```

  e, no config do ambiente de testes:
  `'moodle' => ['enabled' => true, 'url' => 'http://127.0.0.1:18741', 'service' => 'moodle_mobile_app', 'admin_token' => 'token-falso-admin', 'default_access' => [], 'link_label' => 'Moodle']`;
  para o /app local, no `.env` do `webapp/`: `MOODLE_ENABLED=1`,
  `MOODLE_URL=http://127.0.0.1:18741`, `MOODLE_ADMIN_TOKEN=token-falso-admin`.
  Contas do Moodle falso (senha `Moodle@2026`): `aluno.moodle` (entra na
  conta já semeada) e `novo.moodle` (o primeiro login cria a conta no
  portal). O Moodle falso só responde pelo servidor embutido do PHP e não vai
  para o VPS (a pasta `tests/` não é publicada).
- **No VPS de testes**, ligar o Moodle no /app (só o de homologação) exige
  rodar `provisionar.sh --somente webapp` depois de editar o `webapp.env`:
  com o Moodle desligado, o serviço do Node não fala com nada fora da
  máquina. O token de administrador é o do Moodle de homologação; o da
  produção nunca vai para o ambiente de testes.

---

## 7. E-mail no ambiente de testes

- O banco semeado já vem com `mail.enabled = 0` em `settings`, que vale sobre
  o `config.php`, a menos que o config tenha `mail.lock = true`. Nesse caso,
  desligue no próprio config (o semeador avisa).
- Os e-mails dos dados fictícios são `@teste.invalid`, `@sem-email.local` ou
  `@moodle.local`: domínios que não entregam nada.
- O /app não manda e-mail (o `webapp.env` não tem configuração de e-mail).
- **Nunca** configure o SMTP da produção no ambiente de testes. Para ver os
  e-mails que o sistema mandaria, use um capturador local (por exemplo,
  Mailpit em `127.0.0.1:1025`) como SMTP do ambiente de testes; a fila fica em
  Administração > E-mail.

---

## 8. Usuários de teste e o que cada perfil vê

Senha de todos os perfis abaixo: **`Teste@2026`** (sem troca obrigatória).
Por isso o acesso ao VPS de testes fica restrito à rede do hospital (seção 5,
item 6).

| Login | Perfil | O que vê |
|---|---|---|
| `admin` | Administrador global | Tudo, inclusive a Administração (usuários, permissões, layouts, e-mail, backup, auditoria) |
| `teste.rh` | RH (preset RH) | RH completo: funcionários, acessos (CPF + nascimento, reenvio da senha padrão), férias, escalas, agenda, vencimentos, treinamentos, vacinas, comunicados |
| `teste.ccih` | CCIH/SESMT | Busca Fonada completa (preset CCIH) e, no RH, funcionários (consulta), vacinas (registrar, validar, catálogo) e atestados |
| `teste.manutencao` | Manutenção (preset Gestor) | Painel, equipamentos, ordens de serviço, preventivas, calibração, estoque, técnicos, indicadores |
| `teste.qualidade` | Qualidade/Documentos (preset Gestor + layouts) | Documentos controlados (aprovar, ciência), indicadores, planos de ação, setores, categorias e cadastro de layouts |
| `teste.intranet.editor` | Intranet, editor | Criar, editar e exportar documentos da Intranet; histórico e restauração; vê os layouts. **Não** publica, não liga a cópia pública e não exclui (isso é com o `admin`: INT-20 e INT-22; o INT-18 confere a recusa) |
| `teste.intranet.leitor` | Intranet, leitor | Lê e exporta os documentos da Intranet, **também os rascunhos** (comportamento de sempre, seção 13). Não abre o editor nem o histórico |
| `teste.planejamento` | Planejamento (preset Gestor) | Planos, quadros kanban, diagramas, modelos |
| `teste.enfermagem` | Enfermagem | Busca Fonada (operador: cadastrar cirurgias e registrar ligações) e, no RH, escalas e agenda (consulta) |
| `teste.semacesso` | Sem acesso | Entra, mas não vê módulo nenhum: só o próprio Meu espaço, que todo usuário tem (para conferir o "sem permissão") |
| `aluno.moodle` | Conta criada pelo Moodle | Sem senha do portal: só entra com o Moodle de testes ligado (seção 6) |

Todos (menos `teste.semacesso`) estão também no grupo "Colaboradores
(teste)": chat e leitura/ciência de documentos. As permissões são as de
verdade do sistema, gravadas nos grupos "Teste: ..." a partir dos presets dos
módulos (Administração > Permissões mostra tudo).

**Funcionários com acesso padrão (login = CPF, com ou sem pontuação)**

| Login (CPF fictício) | Funcionário(a) | Senha |
|---|---|---|
| `000.000.001-91` | Ana Teste da Silva (enfermagem) | `15031985` (nascimento), troca obrigatória no 1º acesso |
| `000.000.003-53` | Carla Exemplo Lima (nasceu em 29/02) | `29021992`, troca obrigatória |
| `000.000.007-87` | Gabriela Demo Alves (qualidade) | `31121991`, troca obrigatória |
| `000.000.008-68` | Hugo Ficção Martins (afastado) | `04041979`, troca obrigatória |
| `000.000.002-72` | Bruno Fictício Souza (manutenção) | `Teste@2026`, conta já ativa |
| `000.000.009-49` | Íris Simulada Barros (desligada) | conta desativada: não entra |

Diego, Elisa, Fábio e João não têm conta. O RH pode criar pela ficha, para
testar o acesso padrão (o roteiro do RH usa o Fábio).

**Atenção:** quem trocar a senha de uma conta fictícia muda o estado dela
até a próxima vez que o ambiente for zerado (seção 10). Combine com os
testadores quem usa quais contas de funcionário, para um não atrapalhar o
outro.

---

## 9. O que já vem semeado

| Onde | Caso | Quem entra |
|---|---|---|
| RH > Vacinas e ficha | Carla: tudo em dia · Diego: influenza e dT vencidas (atrasada) · Elisa: hepatite B com 2 doses (esquema incompleto) · **Fábio: hepatite B com 3 doses e sem anti-HBs → "sorologia pendente (colher a partir de dd/mm)", não "Em dia" (V7)** · Ana: comprovante de influenza aguardando validação | `teste.ccih`, `teste.rh` |
| RH > Férias / Minha Área | Gabriela pediu férias começando em **29/02/2028**: o período aquisitivo começa em 28/02/2027 (não em 01/03). Para testar um pedido novo, entre como Gabriela e peça férias começando em **29/02/2032** (outro ano bissexto): o período gravado começa em **28/02/2031**. Pedir de novo 29/02/2028 é recusado ("Você já possui férias... nesse período"), porque esse pedido já existe. João tem férias já gozadas começando em 29/02/2024; as da Ana estão aprovadas para daqui a pouco mais de um mês | `teste.rh`, Gabriela |
| Documentos | "POP — Higienização das mãos": validade **31/08** e revisão a cada 6 meses → próxima revisão em **28 ou 29/02**. Edite a validade para outro dia 31 e confira | `teste.qualidade` |
| Documentos | Um alvará vencendo em 20 dias, um plano vencido, um protocolo aguardando aprovação | `teste.qualidade` |
| Só no banco (sem tela nesta versão) | Conclusões do NR-32 em 31/08 com validade de 6 meses gravadas vencendo em 28/02 (ou 29/02). Nenhuma tela mostra a conclusão de um treinamento: a aba Treinamentos da ficha lista documentos, a página Treinamentos só avisa o que vence em 30 dias e nenhum formulário registra a conclusão (o RH-34 diz isso). Não há o que conferir pela tela | — |
| Manutenção | Chamados abertos nos dias **29, 30 e 31** dos últimos meses: o gráfico "OS por mês" do painel mostra 6 meses, sem repetir nem pular. Plano mensal com próxima data em **31/01**: o botão **Gerar OS** (ícone verde ▶ na linha do plano, no item **Manutenção** do menu do módulo) leva a próxima para 28/02 (não 03/03). Não confundir com o botão "Executar" da Limpeza, que abre o checklist | `teste.manutencao` |
| Intranet | "Manual de boas-vindas": capa de um layout **com cabeçalho**; o cabeçalho não pode cobrir o título da capa (R68). Tem duas versões com textos diferentes, para comparar e restaurar no histórico | `teste.intranet.editor` |
| Intranet e Documentos | "Cor e fundo no mesmo trecho": abra e salve sem mexer; não pode surgir versão nova no histórico (R31). Vale para todo documento semeado: eles já estão gravados como o editor grava (fonte Arial 11pt do layout), então o aviso tem de ser "Documento salvo (sem alterações de conteúdo)." (Intranet) ou "Documento atualizado com sucesso!" sem "Nova versão registrada." (Documentos). Documento novo nasce em Arial 11pt | `teste.intranet.editor`, `teste.qualidade` |
| RH > Escalas e Agenda | Escalas 12x36 do mês atual e do próximo (inclui os dias 29 a 31); eventos de treinamento, reunião e vencimento | `teste.rh`, `teste.enfermagem` |
| Comunicação (chat) | Canais Geral, Plantão da enfermagem, Manutenção e uma conversa direta | qualquer perfil com chat |
| Planejamento | Plano de ação, quadro kanban e um fluxograma | `teste.planejamento` |
| Busca Fonada (CCIH) | 7 cirurgias fictícias: no prazo sem contato, contato sem sinais, **sinais que viram "AVISAR CCIH"**, sinais no retorno de 60 dias (prótese), caso classificado e notificado, tentativa sem sucesso e uma cirurgia com prótese com os retornos de 60 e 90 dias feitos, classificada sem infecção | `teste.enfermagem`, `teste.ccih` |
| Login | CPF + nascimento com troca obrigatória; CPF com pontuação; conta desativada; reenvio da senha padrão (seu nome no alto > **Administração** > cartão **RH** > aba **Acessos dos funcionários**; ou RH > Configurações do módulo) | funcionários, `teste.rh` |
| Meu espaço | Agenda pessoal (inclui o último dia do mês), notas, tarefas e uma solicitação entre perfis | `teste.rh`, `teste.qualidade` |

As datas dos casos "relativos" (vacinas, chamados, escalas, férias da Ana)
são calculadas no dia em que o banco é criado. Se o ambiente ficar parado
muito tempo, zere-o antes da rodada seguinte.

---

## 10. Zerar o ambiente entre rodadas

```bash
# num computador da TI (sem UNIFICAR_CONFIG nem UNIFICAR_DB_NAME no ambiente;
# com eles, o script reconhece o banco como o do portal e recusa)
php scripts/ambiente-testes.php unificar_testes --recriar

# no VPS de testes (o banco é o do portal)
php8.4 /srv/unificar/portal/scripts/ambiente-testes.php unificar_testes --recriar --portal-de-testes
sudo /srv/unificar/repo/deploy/vps/provisionar.sh --somente webapp   # só se o /app estiver publicado
sudo systemctl restart unificar-webapp                               # idem
```

- O resultado é sempre o mesmo (o teste automático confere), com as datas
  relativas ao dia de hoje.
- Todas as contas voltam ao estado da seção 8 e as sessões abertas caem (a
  senha de cada conta é regravada, e o portal derruba a sessão anterior à
  troca de senha). Avise os testadores antes.
- Tudo o que os testadores cadastraram some. Antes de zerar, confira se
  algum relato ainda precisa do dado para ser reproduzido.
- O script só apaga um banco que ele mesmo criou.
- Zerar volta a senha do `admin` para `Teste@2026`: a restrição de rede do
  VPS de testes (seção 5, item 6) continua valendo e não precisa ser refeita
  (fica fora do banco e fora do arquivo que o provisionamento regrava).

Sugestão de rotina: zerar **no começo de cada rodada** (um dia de testes, ou
uma semana) e sempre que a TI publicar uma versão nova no ambiente de testes.

---

## 11. Como os testadores relatam problemas e como a TI junta os resultados

### 11.1 O que o testador anota

Cada caso do roteiro tem uma tabela "OK / Falhou / Observação". Quando algo
não sai como o "Resultado esperado", o testador preenche o **modelo de relato
de problema** do [índice do roteiro](roteiro-de-testes/README.md#modelo-de-relato-de-problema):

- o **ID do caso** (ex.: RH-15) ou, fora do roteiro, a tela e o menu;
- o **usuário de teste** com que entrou (ex.: `teste.ccih`);
- **data e hora** aproximadas (para a TI achar no log);
- o **navegador** (Chrome, Edge, Firefox) e se foi no computador ou no
  celular;
- os **passos** que fez, na ordem;
- o que **esperava** e o que **aconteceu**, com a **mensagem exata** da tela;
- se acontece **sempre** ou só às vezes.

Nos casos com o quadro **"Decisão para confirmar (DP-nn, setor)"**, o setor
responde **"confirmo"** ou **"prefiro a alternativa"** na observação **mesmo
quando marca OK** (o sistema fez o que estava previsto; a pergunta é se o
setor concorda). A TI junta essas respostas na lista de decisões (11.3).

### 11.2 Capturas de tela sem dado real

- No banco fictício, todos os nomes, CPFs e datas são inventados: pode
  capturar a tela inteira.
- Nunca digite dado real (seu nome, seu CPF, sua senha, dado de paciente) no
  ambiente de testes, nem no campo de observação do roteiro. Se precisar de
  um nome ou CPF, use os da seção 8.
- Na cópia anonimizada (opção B), capture só depois da revisão da seção 4.5
  e, na dúvida, recorte a parte da tela que importa.
- Nunca capture a tela da produção para comparar.
- A senha `Teste@2026` pode aparecer no relato: ela só vale no ambiente de
  testes.

### 11.3 Como a TI junta os resultados

1. **Um lugar só para os relatos**, de acesso restrito à equipe de testes
   (uma planilha compartilhada ou um formulário). Sugestão de colunas: ID do
   relato, ID do caso, módulo, testador (o setor basta), usuário de teste,
   data e hora, navegador, resumo, esperado, aconteceu, mensagem, captura,
   classificação, situação.
2. **Classificar cada relato** assim que chega:
   - **defeito desta versão** (algo que o roteiro diz que mudou e não
     mudou, ou que piorou);
   - **defeito antigo** (já existia na produção);
   - **defeito conhecido** (já listado na seção 13 ou nas
     [notas da versão](notas-da-versao.md#6-limitações-e-riscos-conhecidos)):
     não precisa ir adiante como defeito (a resposta a uma decisão, como a
     DP-31 do leitor da Intranet, vai para a lista de decisões);
   - **decisão a confirmar** (o sistema faz o que foi decidido por padrão,
     mas o setor discorda: vai para a lista do
     [índice do roteiro](roteiro-de-testes/README.md#decisões-para-confirmar-durante-o-teste));
   - **dúvida de uso** (não é defeito).
3. **Reproduzir** os defeitos no ambiente de testes antes de passar adiante,
   com os mesmos passos e o mesmo usuário. Se precisar do log, o
   `storage/logs/php_errors.log` do ambiente de testes só tem dado fictício.
4. **Contar por módulo**, no fim de cada rodada: casos executados, OK,
   falhou, não executados, e os relatos por classificação. O índice do
   roteiro tem a quantidade de casos de cada módulo.
5. **Entregar ao dono** a lista de defeitos (com o ID do caso e os passos) e
   a lista de decisões que os setores confirmaram ou contestaram, com quem
   confirmou (o setor; o nome da pessoa não é necessário).
6. Zerar o ambiente (seção 10) e começar a rodada seguinte.

---

## 12. Se algo der errado

- **"Recusado: ... é o banco configurado em config.php":** está certo.
  Escolha outro nome (ou, no VPS de testes, use `--portal-de-testes`).
- **"Recusado: ... difere ... só nas maiúsculas/minúsculas":** escreva o nome
  do banco exatamente como está no servidor (no Linux, `UNIFICAR_TESTES` e
  `unificar_testes` são bancos diferentes, e criar um ao lado do outro falha
  no meio).
- **"Recusado: ... já existe ... e não foi criado por este script":** o banco
  tem outra coisa; use outro nome. O script nunca apaga um banco que não
  criou.
- **O semeio parou no meio** (queda, Ctrl+C, erro): o semeio só terminou se a
  última parte da saída mostra "Ambiente de testes pronto no banco ..." e a
  lista de usuários. Sem isso, **não libere o portal para os testadores**:
  rode de novo com `--recriar` (no VPS de testes, `--recriar
  --portal-de-testes`). Rodar de novo sem `--recriar` recusa e diz "o semeio
  anterior parou no meio ... não use este ambiente para testar". O banco pela
  metade tem a marca do script desde a criação e é zerado. Se ainda assim
  recusar (banco pela metade criado por uma versão anterior do script, que
  gravava a marca só no fim), apague o banco e rode de novo:
  `mariadb -e "DROP DATABASE unificar_testes"` (confira o nome antes: nunca o
  banco da produção).
- **Apareceu a tela "Instalação" num computador da TI:** não preencha. O
  portal não achou config (faltou o `UNIFICAR_CONFIG` da seção 3.2). Se já
  preencheu, apague a pasta `<repositório>-config` (ao lado do clone) e
  semeie de novo com `--recriar`.
- **De fora da rede do hospital, o portal de testes abre normalmente:** a
  restrição da seção 5, item 6, não está valendo. Confira se o arquivo está
  em `/etc/unificar/nginx-acesso.d/` (e não no arquivo do site) e rode
  `sudo nginx -t && sudo systemctl reload nginx`.
- **O /app não abre depois de zerar:** rode `provisionar.sh --somente webapp`
  e reinicie o `unificar-webapp` (seção 10).
- **Página com erro no ambiente semeado:** rode `php tests/ambiente/testar.php`
  numa máquina da TI e mande a saída para o suporte (ela não tem dado
  pessoal), junto com o relato do testador.

---

## 13. Defeitos conhecidos (não são desta versão)

Os testadores vão ver estes comportamentos. Eles já estão anotados e não
precisam ser relatados de novo:

- **Intranet: o leitor vê e abre rascunhos.** Quem tem só "ler" na Intranet
  vê os rascunhos na lista e os abre para ver e imprimir (editor e histórico
  dão "acesso negado"). É o comportamento de sempre. Não é relatado como
  defeito, mas se o leitor deve ou não ver rascunhos é uma decisão para
  confirmar (DP-31): a Qualidade responde no INT-23, e o dono decide.
- **Layout sem fonte padrão.** Num layout sem fonte e tamanho padrão, o
  editor escolhe para o documento a 1ª opção da lista (Arial 8pt): documento
  novo nasce em 8pt e um documento antigo sem fonte gravada ganha uma versão
  no 1º "Salvar". No ambiente de testes, os layouts já têm Arial 11pt; na
  produção, a TI pode conferir em Administração > Layouts de documentos.
- Os itens "o que ainda acontece" do editor e da impressão estão nas
  [notas da versão](notas-da-versao.md#6-limitações-e-riscos-conhecidos)
  (por exemplo, a versão a mais na primeira vez que um documento antigo é
  aberto e salvo sem mexer).

---

## Apêndice: catálogo do anonimizador

Gerado de `php scripts/anonimizar-copia.php --catalogo` em 10/12/2026 (a mesma
lista que o script usa; se o script mudar, gere de novo).

| Tabela | O que acontece | Colunas trocadas (regra) | Colunas que ficam |
|---|---|---|---|
| `audit_log` | apagada inteira | — (auditoria: ids de pessoas, detalhes e IP) | — |
| `login_attempts` | apagada inteira | — (tentativas de login: logins e IPs) | — |
| `password_resets` | apagada inteira | — (tokens de redefinição de senha) | — |
| `notifications` | apagada inteira | — (notificações com nomes e mensagens) | — |
| `mail_queue` | apagada inteira | — (fila de e-mail: destinatários e corpo das mensagens) | — |
| `mail_tests` | apagada inteira | — (testes de e-mail: destinatários, IP e conversa SMTP) | — |
| `ia_uso` | apagada inteira | — (uso do assistente por pessoa) | — |
| `users` | reescrita | `name` (nome), `username` (login), `email` (email), `password_hash` (senha), `avatar` (arquivo), `phone` (telefone), `two_factor_secret` (segredo), `moodle_user_id` (id_moodle), `job_title` (nulo), `sector` (nulo) | — |
| `user_groups` | fica (estrutura) | — | `name`, `description` |
| `user_group_members` | fica (estrutura) | — | — |
| `user_module_access` | fica (estrutura) | — | `module_slug`, `role` |
| `permission_grants` | fica (estrutura) | — | `module_slug`, `perm_key` |
| `modules` | fica (estrutura) | — | `slug`, `name`, `label`, `icon`, `custom_icon` |
| `schema_migrations` | fica (estrutura) | — | `filename`, `notes` |
| `settings` | reescrita | `setting_value` (config) | `setting_key` |
| `brand_themes` | fica (estrutura) | — | `name`, `description`, `values_json` |
| `intra_layouts` | fica (estrutura) | — | `name`, `description`, `page_size`, `header_html`, `footer_html`, `cover_html`, `custom_css`, `fonts`, `font_sizes`, `default_font`, `default_font_size`, `logo_path`, `background_path`, `cover_background_path` |
| `chat_messages` | apagada inteira | — (mensagens do chat) | — |
| `chat_message_attachments` | apagada inteira | — (anexos das mensagens) | — |
| `chat_message_reactions` | apagada inteira | — (reações às mensagens apagadas) | — |
| `chat_mentions` | apagada inteira | — (menções nas mensagens apagadas) | — |
| `chat_bookmarks` | apagada inteira | — (favoritos de mensagens apagadas) | — |
| `chat_polls` | apagada inteira | — (enquetes (perguntas livres)) | — |
| `chat_poll_options` | apagada inteira | — (opções das enquetes apagadas) | — |
| `chat_poll_votes` | apagada inteira | — (votos por pessoa) | — |
| `chat_presence` | apagada inteira | — (status pessoal e último acesso) | — |
| `chat_export_logs` | apagada inteira | — (exportações de conversas) | — |
| `chat_tasks` | apagada inteira | — (recurso descontinuado (tarefas com texto livre)) | — |
| `chat_task_assignees` | apagada inteira | — (recurso descontinuado) | — |
| `chat_task_comments` | apagada inteira | — (recurso descontinuado (comentários)) | — |
| `chat_meetings` | apagada inteira | — (recurso descontinuado (reuniões, links)) | — |
| `chat_meeting_participants` | apagada inteira | — (recurso descontinuado) | — |
| `chat_processes` | apagada inteira | — (recurso descontinuado) | — |
| `chat_process_steps` | apagada inteira | — (recurso descontinuado) | — |
| `chat_channels` | reescrita | `name` (canal_nome), `slug` (canal_slug), `description` (nulo), `topic` (nulo) | — |
| `chat_channel_categories` | fica (estrutura) | — | `name` |
| `chat_channel_members` | fica (estrutura) | — | — |
| `chat_channel_favorites` | fica (estrutura) | — | — |
| `chat_team_members` | fica (estrutura) | — | — |
| `chat_custom_emojis` | reescrita | `image_path` (arquivo) | `name` |
| `chat_settings` | reescrita | `value` (config) | `key` |
| `chat_teams` | reescrita | `name` (equipe_nome), `slug` (equipe_slug), `description` (nulo) | `color` |
| `doc_documents` | reescrita | `responsible` (nome), `observations` (texto), `file_name` (arquivo_nome), `file_path` (arquivo), `content_html` (html), `cover_html` (nulo), `created_by` (conta_do_trabalho), `approved_by` (conta_do_trabalho) | `title`, `document_code`, `category`, `issuing_body`, `legal_basis`, `file_type`, `mime_type`, `font_family`, `font_size` |
| `doc_document_versions` | reescrita | `file_name` (arquivo_nome), `file_path` (arquivo), `content_html` (html), `cover_html` (nulo), `notes` (texto), `created_by` (conta_do_trabalho) | `file_type`, `mime_type`, `font_family`, `font_size` |
| `doc_document_history` | reescrita | `details` (nulo), `user_id` (conta_do_trabalho) | `event`, `from_status`, `to_status`, `summary` |
| `doc_document_acknowledgments` | apagada inteira | — (ciência de documentos: quem leu o quê, quando e de que IP) | — |
| `doc_document_categories` | fica (estrutura) | — | `name`, `description`, `icon` |
| `doc_hospitals` | reescrita | `email` (email) | `name`, `cnpj`, `address`, `phone` |
| `doc_sectors` | fica (estrutura) | — | `name`, `code`, `description` |
| `doc_user_sectors` | fica (estrutura) | — | — |
| `doc_system_settings` | reescrita | `setting_value` (config) | `setting_key` |
| `doc_indicators` | fica (estrutura) | — | `name`, `unit`, `goal`, `variables`, `formula`, `benchmark_source`, `accreditation`, `template_slug`, `category`, `description` |
| `doc_indicator_actions` | reescrita | `description` (texto), `root_cause` (texto), `verification` (texto), `responsible` (nome), `created_by` (conta_do_trabalho) | `title` |
| `doc_indicator_data` | reescrita | `observations` (texto), `recorded_by` (conta_do_trabalho) | — |
| `doc_indicator_data_values` | fica (estrutura) | — | — |
| `doc_indicator_imports` | reescrita | `file_name` (arquivo_nome), `error_log` (texto), `imported_by` (conta_do_trabalho) | — |
| `doc_indicator_variables` | fica (estrutura) | — | `code`, `label`, `unit` |
| `enf_cirurgias` | apagada inteira | — (Busca Fonada: paciente, médico, datas e desfecho de infecção (dado de saúde): sai inteira; os testes da CCIH usam o banco fictício) | — |
| `enf_tentativas` | apagada inteira | — (tentativas de contato das cirurgias apagadas) | — |
| `enf_medicos` | reescrita | `nome` (nome_medico) | — |
| `enf_procedimentos` | fica (estrutura) | — | `nome` |
| `intra_documents` | reescrita | `content_html` (html), `cover_html` (nulo), `public_token` (token) | `title`, `font_family`, `font_size` |
| `intra_document_versions` | reescrita | `content_html` (html), `cover_html` (nulo), `note` (texto) | `title`, `font_family`, `font_size` |
| `man_hospitals` | reescrita | `email` (email), `contact_person` (nome) | `name`, `cnpj`, `address`, `city`, `state`, `phone` |
| `man_sectors` | fica (estrutura) | — | `name`, `description` |
| `man_equipment_categories` | fica (estrutura) | — | `name`, `description` |
| `man_equipment` | reescrita | `qr_token` (token), `deactivation_reason` (texto) | `code`, `asset_code`, `name`, `manufacturer`, `model`, `serial_number`, `description` |
| `man_equipment_calibrations` | reescrita | `responsible_person` (nome), `certificate_path` (arquivo), `observations` (texto), `created_by` (conta_do_trabalho) | `responsible_body` |
| `man_maintenance_plans` | fica (estrutura) | — | `title`, `description` |
| `man_os_checklists` | fica (estrutura) | — | `title`, `items` |
| `man_service_orders` | reescrita | `description` (texto), `solution` (texto), `observation` (texto), `photo_path` (arquivo), `signature_data` (nulo), `anonymous_token` (token), `tracking_token` (token), `title` (texto_curto), `assigned_to` (conta_do_trabalho), `created_by` (conta_do_trabalho), `os_number` (os_numero) | `checklist_checked` |
| `man_os_attachments` | reescrita | `file_path` (arquivo), `file_name` (arquivo_nome), `uploaded_by` (conta_do_trabalho) | `type` |
| `man_os_history` | reescrita | `user_name` (nome), `details` (texto), `user_id` (conta_do_trabalho) | `action` |
| `man_os_parts` | fica (estrutura) | — | — |
| `man_parts` | fica (estrutura) | — | `code`, `name`, `description`, `unit`, `supplier`, `location` |
| `man_stock_movements` | reescrita | `reason` (texto), `created_by` (conta_do_trabalho) | — |
| `man_technicians` | reescrita | `name` (nome), `phone` (telefone), `email` (email), `crea` (registro) | `specialty` |
| `man_qr_locations` | reescrita | `token` (token) | `name`, `description` |
| `man_cleaning_schedules` | fica (estrutura) | — | `title`, `checklist_items`, `instructions` |
| `man_cleaning_executions` | reescrita | `executed_by_name` (nome), `photo_path` (arquivo), `signature_data` (nulo), `observation` (texto), `executed_by_user` (conta_do_trabalho) | `checked_items` |
| `man_inspection_routes` | fica (estrutura) | — | `title`, `description`, `locations` |
| `man_inspection_executions` | reescrita | `executed_by_name` (nome), `results` (json_lista_vazia), `photo_path` (arquivo), `observation` (texto), `executed_by` (conta_do_trabalho) | — |
| `meu_email_contas` | apagada inteira | — (caixa de e-mail pessoal (o login é o e-mail da pessoa)) | — |
| `meu_eventos` | apagada inteira | — (agenda pessoal: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `meu_notas` | apagada inteira | — (notas pessoais (não servem a teste)) | — |
| `meu_tarefas` | apagada inteira | — (tarefas pessoais: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `meu_solicitacoes` | apagada inteira | — (solicitações entre pessoas: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `meu_formularios` | reescrita | `descricao` (texto) | `titulo` |
| `meu_formulario_campos` | fica (estrutura) | — | `rotulo`, `opcoes`, `ajuda` |
| `meu_formulario_respostas` | apagada inteira | — (respostas de cada pessoa aos formulários) | — |
| `plan_plans` | reescrita | `description` (texto), `created_by` (conta_do_trabalho), `updated_by` (conta_do_trabalho) | `title`, `sector` |
| `plan_plan_items` | reescrita | `description` (texto), `how_text` (texto), `responsible_name` (nome), `responsible_id` (conta_do_trabalho) | `title`, `where_text`, `indicator` |
| `plan_boards` | reescrita | `description` (texto) | `name`, `labels` |
| `plan_board_columns` | fica (estrutura) | — | `name`, `color` |
| `plan_board_members` | fica (estrutura) | — | — |
| `plan_board_cards` | reescrita | `description` (texto), `checklist` (nulo), `title` (texto_curto), `assignee_id` (conta_do_trabalho), `created_by` (conta_do_trabalho) | `labels`, `color` |
| `plan_card_comments` | reescrita | `body` (texto), `user_id` (conta_do_trabalho) | — |
| `plan_diagrams` | reescrita | `description` (texto), `data` (diagrama_vazio), `thumbnail_svg` (nulo) | `title` |
| `plan_diagram_versions` | reescrita | `data` (diagrama_vazio), `note` (texto) | `title` |
| `plan_templates` | fica (estrutura) | — | `name`, `description`, `icon`, `data` |
| `rh_complaints` | apagada inteira | — (canal de denúncias: o conteúdo sai inteiro) | — |
| `rh_complaint_messages` | apagada inteira | — (canal de denúncias: o conteúdo sai inteiro) | — |
| `rh_public_submissions` | apagada inteira | — (envios públicos de currículo: IP e e-mail) | — |
| `rh_employees` | reescrita | `full_name` (nome_funcionario), `cpf` (cpf_funcionario), `phone` (telefone), `email` (email), `address_street` (endereco), `address_number` (numero), `address_complement` (nulo), `address_neighborhood` (bairro), `address_city` (cidade), `address_state` (uf), `address_zip` (cep), `council_number` (registro), `photo` (arquivo), `notes` (texto) | `regional_council` |
| `rh_user_profile` | fica (estrutura) | — | — |
| `rh_employee_dependents` | apagada inteira | — (dependentes: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_employee_documents` | apagada inteira | — (documentos da ficha (inclusive atestados): histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_employee_records` | apagada inteira | — (registros da ficha (afastamento, retorno, promoção...): histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_employee_scores` | apagada inteira | — (pontuações por pessoa (dado de RH; não servem a teste)) | — |
| `rh_employee_compliments` | apagada inteira | — (elogios: quem elogiou, o quê e quando (dado de RH; não servem a teste)) | — |
| `rh_employee_vaccines` | apagada inteira | — (vacinas e sorologias (dado de saúde): histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_vaccines` | fica (estrutura) | — | `key`, `name`, `target`, `schedule`, `dose_schedule_days`, `dose_min_gap_days`, `dose_min_from_first_days`, `validity_rule`, `serology`, `notes`, `sources` |
| `rh_vaccine_requests` | apagada inteira | — (pedidos de vacina: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_medical_certificates` | apagada inteira | — (atestados: data, dias, CID e médico (dado de saúde; não servem a teste)) | — |
| `rh_salary_history` | apagada inteira | — (histórico salarial (não serve a teste)) | — |
| `rh_warnings` | apagada inteira | — (advertências: tipo e data (dado disciplinar; não servem a teste)) | — |
| `rh_digital_signatures` | apagada inteira | — (assinaturas de documentos pessoais: o que a pessoa assinou, quando, IP e navegador) | — |
| `rh_candidates` | apagada inteira | — (candidatos (pessoas de fora do hospital) e as datas de cada etapa: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_candidate_progress` | apagada inteira | — (etapas de cada candidato: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_recruitment_jobs` | fica (estrutura) | — | `title`, `description`, `requirements` |
| `rh_recruitment_steps` | fica (estrutura) | — | `name`, `description` |
| `rh_departments` | fica (estrutura) | — | `name`, `description` |
| `rh_job_positions` | fica (estrutura) | — | `title`, `description` |
| `rh_announcements` | reescrita | `title` (texto_curto), `summary` (texto), `body` (texto), `body_html` (html), `image_path` (arquivo), `attachment_path` (arquivo), `attachment_name` (arquivo_nome), `created_by` (conta_do_trabalho) | — |
| `rh_announcement_reads` | apagada inteira | — (quem leu cada comunicado e quando) | — |
| `rh_expirations` | apagada inteira | — (vencimentos (ASO, conselho, documentos) de cada pessoa: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_expiration_history` | apagada inteira | — (renovações dos vencimentos apagados) | — |
| `rh_schedules` | apagada inteira | — (agenda do RH (retorno de atestado, férias, vencimentos, turmas — a turma sem funcionário guardava a data verdadeira do treinamento de cada pessoa): histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_shifts` | apagada inteira | — (escalas (a escala 12x36 e a virada do mês entregavam o setor e o deslocamento): histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_shift_templates` | fica (estrutura) | — | `name`, `color` |
| `rh_vacations` | apagada inteira | — (férias: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_requests` | apagada inteira | — (solicitações ao RH: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_training_catalog` | fica (estrutura) | — | `title`, `description`, `category` |
| `rh_training_records` | apagada inteira | — (treinamentos feitos por cada pessoa: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_onboarding_templates` | fica (estrutura) | — | `name` |
| `rh_onboarding_template_items` | fica (estrutura) | — | `title`, `description`, `responsible_role` |
| `rh_onboarding_progress` | apagada inteira | — (integração de cada pessoa: histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício) | — |
| `rh_rewards` | reescrita | `image_path` (arquivo) | `name`, `description` |
| `rh_reward_redemptions` | apagada inteira | — (resgates de brindes pagos com as pontuações apagadas) | — |
| `rh_surveys` | reescrita | `created_by` (conta_do_trabalho) | `title`, `description` |
| `rh_survey_questions` | fica (estrutura) | — | `question`, `options`, `help_text` |
| `rh_survey_responses` | apagada inteira | — (respostas de cada pessoa às pesquisas) | — |
| `rh_survey_participations` | apagada inteira | — (quem respondeu cada pesquisa e quando) | — |

**Regras:**

- `nome`: nome trocado por 'Pessoa Fictícia <id>'
- `nome_funcionario`: 'Funcionário Fictício <número novo>' (os funcionários ganham número interno novo, sorteado)
- `nome_medico`: 'Médico Fictício <id>' (a Busca Fonada é apagada: a lista de médicos fica só com nomes fictícios)
- `cpf_funcionario`: CPF fictício válido 000.XXX.XXX-XX, gerado do número interno NOVO (sorteado), a partir de 000.000.1XX, longe do 000.000.0XX dos dados semeados (o padrão 000.000.0XX só tem 99 números)
- `login`: conta de funcionário com login = CPF: o CPF fictício novo; administrador: 'admin' / 'admin<id>'; do Moodle: 'moodle<id>'; outras: 'usuario<id>'
- `email`: '<prefixo><id>@teste.invalid' (domínio que não existe: nada é entregue)
- `telefone`: '(00) 90000-<id>'
- `texto`: '[removido na anonimização]'
- `texto_curto`: rótulo genérico ('Registro anonimizado <id>')
- `html`: '<p>[conteúdo removido na anonimização]</p>'
- `nulo`: NULL (vazio em coluna obrigatória)
- `arquivo`: NULL, ou 'anonimizado/arquivo-removido' em coluna obrigatória
- `arquivo_nome`: 'arquivo-removido'
- `token`: novo valor aleatório (os links e QR da produção deixam de valer)
- `ip`: NULL, ou '0.0.0.0' em coluna obrigatória
- `senha`: hash da senha de teste (contas sem senha do portal continuam sem)
- `segredo`: NULL (segredo do 2FA: a conta fica sem 2FA)
- `registro`: 'REG-FICT-<id>' (número de conselho / CREA); no funcionário, só para quem ficou com sigla de conselho depois do embaralhamento
- `endereco`: 'Rua Fictícia'
- `numero`: '<id>'
- `bairro`: 'Bairro Fictício'
- `cidade`: 'Cidade Fictícia'
- `uf`: 'SP'
- `cep`: '00000-000'
- `id_moodle`: 900000 + id (continua "conta do Moodle", sem apontar para ninguém de lá)
- `json_lista_vazia`: '[]' (JSON com observações livres)
- `diagrama_vazio`: diagrama vazio (os nós de um organograma têm nomes de pessoas)
- `canal_nome`: 'Canal <id>'; o canal geral vira 'Geral' (as conversas diretas saem: TRATAMENTOS conversas_diretas)
- `canal_slug`: 'canal-<id>'; 'geral' fica (é o canal padrão em chat_settings)
- `equipe_nome`: 'Equipe <id>'
- `equipe_slug`: 'equipe-<id>'
- `conta_do_trabalho`: NULL: quem fez o trabalho (abriu, atendeu ou registrou o chamado, limpou, inspecionou, criou, aprovou ou alterou o documento, lançou o indicador, escreveu o plano, o cartão, o comentário ou o comunicado) sai; o trabalho fica, sem a conta (a conta com a data do trabalho refazia a escala da pessoa e os buracos nela: férias e atestados)
- `os_numero`: 'OS-<id com 6 dígitos>' (o número que o sistema gera traz o dia em que o chamado foi aberto: OS-AAAAMMDD-XXXX)
- `config`: só ficam as chaves EXATAS de configuração conhecidas, sem segredo e sem texto livre (lista CONFIG_MANTER); o resto sai e o sistema volta ao padrão

**Classes das colunas de data** (toda coluna de data de toda tabela que fica cai numa delas):

- `ficha`: sorteada de novo, uma a uma, sem relação com a original (nascimento entre 1960 e 2002; admissão depois dos 18 anos e até 30 dias atrás; desligamento depois da admissão; ASO admissional = admissão; próximo ASO e validade do conselho no próximo ano e meio)
- `nula`: vira NULL (o funcionário afastado volta a "ativo": o afastamento é dado de saúde)
- `institucional`: fica como está: data planejada ou de vida de um documento, plano, equipamento, comunicado ou pesquisa (validade, próxima revisão, prazo, início e fim, aquisição) — nenhuma é o dia em que uma pessoa fez alguma coisa
- `mes`: o 1º dia do mês, 00:00:00 (NULL continua NULL): o dia e a hora em que alguém FEZ o trabalho (abriu, atendeu ou fechou o chamado, limpou, alterou ou aprovou o documento, concluiu a ação, o item ou o cartão) saem e o mês fica. Com o dia, quem sabe que fulano é o único no papel (o técnico de equipamentos médicos, a limpeza de um setor) refazia a escala dele e os buracos nela pelos registros desse trabalho, mesmo sem a conta
- `neutra`: o dia da anonimização (00:00:00), igual em todas as linhas de todas as tabelas; NULL continua NULL. É o padrão: coluna de data que não está em DATAS (inclusive uma coluna nova) é neutra

Colunas que não são neutras (todas as outras colunas de data das tabelas que ficam são `neutra`):

- `rh_employees`: `birth_date` (ficha), `admission_date` (ficha), `termination_date` (ficha), `council_expiry` (ficha), `aso_admissional_date` (ficha), `aso_next_date` (ficha), `leave_date` (nula), `return_date` (nula)
- `doc_documents`: `approved_at` (mes), `expiration_date` (institucional), `last_reviewed_at` (mes), `next_review_date` (institucional), `ack_reset_at` (mes)
- `doc_document_versions`: `expiration_date` (institucional)
- `doc_document_history`: `created_at` (mes)
- `doc_indicator_actions`: `due_date` (institucional), `completed_at` (mes), `verified_at` (mes)
- `doc_indicator_data`: `reference_date` (institucional)
- `man_equipment`: `acquisition_date` (institucional), `installation_date` (institucional), `deactivation_date` (institucional)
- `man_equipment_calibrations`: `calibration_date` (institucional), `next_date` (institucional)
- `man_maintenance_plans`: `last_executed` (mes), `next_date` (institucional)
- `man_service_orders`: `created_at` (mes), `scheduled_date` (mes), `started_at` (mes), `completed_at` (mes), `downtime_start` (mes), `downtime_end` (mes)
- `man_os_history`: `created_at` (mes)
- `man_cleaning_executions`: `executed_at` (mes)
- `plan_plans`: `start_date` (institucional), `end_date` (institucional)
- `plan_plan_items`: `start_date` (institucional), `due_date` (institucional), `completed_at` (mes)
- `plan_boards`: `sprint_start` (institucional), `archived_at` (mes)
- `plan_board_cards`: `due_date` (institucional), `completed_at` (mes)
- `rh_announcements`: `published_at` (institucional), `expires_at` (institucional), `emailed_at` (institucional), `notified_at` (institucional)
- `rh_surveys`: `starts_at` (institucional), `ends_at` (institucional), `emailed_at` (institucional), `notified_at` (institucional)
- `schema_migrations`: `applied_at` (institucional)

**Contas que ficam** (as únicas colunas de conta que ficam: dizem o papel ou dão acesso; toda outra coluna de conta de uma tabela que fica vira NULL pela regra `conta_do_trabalho`, e uma coluna de conta nova fora das duas listas faz o script recusar):

- `user_group_members.user_id`: membro do grupo de permissões (papel)
- `user_module_access.user_id`: acesso ao módulo (papel)
- `user_module_access.granted_by`: quem deu o acesso (configuração; a data é neutra)
- `permission_grants.granted_by`: quem deu a permissão (configuração; a data é neutra)
- `rh_user_profile.user_id`: o vínculo conta ↔ funcionário (embaralhado: TRATAMENTOS embaralhar_contas)
- `doc_user_sectors.user_id`: setor de documentos da conta (papel)
- `chat_channel_members.user_id`: membro de canal (as conversas diretas saem: TRATAMENTOS conversas_diretas)
- `chat_channel_favorites.user_id`: canal favorito (as conversas diretas saem)
- `chat_team_members.user_id`: membro de equipe do chat (papel)
- `chat_channels.created_by`: quem criou o canal (dá a moderação do canal; a data é neutra)
- `chat_channel_categories.created_by`: quem criou a categoria (configuração; a data é neutra)
- `chat_custom_emojis.created_by`: quem criou o emoji (configuração; a data é neutra)
- `chat_teams.created_by`: quem criou a equipe (configuração; a data é neutra)
- `brand_themes.created_by`: quem criou o tema (configuração; a data é neutra)
- `intra_layouts.created_by`: quem criou o papel timbrado (configuração; a data é neutra)
- `intra_documents.created_by`: autor do documento da Intranet (as datas da Intranet são neutras)
- `intra_documents.updated_by`: quem alterou por último o documento da Intranet (as datas são neutras)
- `intra_document_versions.created_by`: autor da versão da Intranet (as datas são neutras)
- `doc_system_settings.updated_by`: quem mudou a configuração (a data é neutra)
- `doc_indicators.responsible_user_id`: responsável pelo indicador (papel)
- `doc_indicators.created_by`: quem criou o indicador (configuração; a data é neutra)
- `man_technicians.user_id`: a conta do técnico de cada especialidade (papel; os chamados ficam sem a conta)
- `meu_formularios.user_id`: dono do formulário (dá o acesso a ele; a data é neutra)
- `plan_plans.owner_id`: dono do plano (papel: "meus planos"); as datas do plano são planejadas
- `plan_boards.created_by`: dono do quadro (dá o acesso ao quadro privado); as datas do quadro são planejadas ou do mês
- `plan_board_members.user_id`: membro do quadro (dá o acesso)
- `plan_diagrams.created_by`: dono do diagrama (dá o acesso ao diagrama privado; a data é neutra)
- `plan_diagrams.updated_by`: quem alterou o diagrama (a data é neutra)
- `plan_diagram_versions.created_by`: autor da versão do diagrama (a data é neutra)
- `plan_templates.created_by`: quem criou o modelo (configuração; a data é neutra)
- `rh_recruitment_jobs.created_by`: quem abriu a vaga (configuração; a data é neutra)
- `rh_rewards.created_by`: quem cadastrou o brinde (configuração; a data é neutra)
- `rh_employees.created_by`: "quem cadastrou" a ficha: vira a conta ligada à própria ficha agora, ou vazio (TRATAMENTOS funcionarios)

**Tratamentos** (além das regras por coluna):

- `historico_pessoal`: o histórico de cada pessoa sai inteiro (tabelas com o motivo "histórico de uma pessoa" no catálogo): vacinas e sorologias, pedidos de vacina, atestados e o rastro deles (registros da ficha, agenda, documentos da ficha), férias, escalas, agenda do RH, vencimentos e o histórico de renovação, treinamentos, dependentes, solicitações, integração, leituras de comunicados, respostas de pesquisa, candidatos, ciência de documentos, a Minha Área (eventos, notas, tarefas, solicitações, respostas de formulário) e a Busca Fonada (cirurgias e tentativas de contato). Nenhuma data de evento de uma pessoa fica na cópia
- `datas`: toda coluna de data de toda tabela que fica tem uma classe (DATAS): ficha (sorteada de novo), nula, institucional (datas planejadas e de vida), mes (o dia em que alguém fez o trabalho vira o 1º dia do mês) ou — o padrão — neutra (o dia da anonimização, igual em todas as linhas de todas as tabelas). A troca das neutras e dos meses é o último UPDATE de cada tabela e cita todas as colunas com ON UPDATE: nenhum ON UPDATE grava a hora de agora depois
- `trabalho`: a pessoa sai do trabalho: toda coluna de conta de um registro de trabalho vira NULL (regra conta_do_trabalho: chamados, histórico e anexos dos chamados, limpezas, inspeções, movimentos de estoque, calibrações, documentos, versões e histórico dos documentos, lançamentos, ações e importações dos indicadores, planos, itens, cartões e comentários, comunicados e pesquisas), o dia do trabalho vira o 1º dia do mês (classe mes) e o número do chamado perde o dia (regra os_numero). Ficam só as contas que dizem o papel ou dão acesso (CONTAS_QUE_FICAM); uma coluna de conta nova fora das duas listas faz o script recusar
- `conversas_diretas`: as conversas diretas do chat saem, com os membros e os favoritos delas: o par de contas dizia quem conversa com quem (as mensagens já saíam)
- `funcionarios`: número interno novo (permutação sorteada, não gravada; o CPF fictício e o nome saem do número novo); as datas da ficha sorteadas de novo, uma a uma; afastamento e retorno vazios e "afastado" vira "ativo"; cargo + setor + sigla do conselho embaralhados juntos, gênero e contrato embaralhados; número e validade do conselho seguem a sigla nova (sem sigla, sem número); "quem cadastrou" vira a conta da própria pessoa ou vazio
- `embaralhar_contas`: o vínculo conta ↔ funcionário é embaralhado (as permissões e os setores de documentos de uma conta revelam o papel da pessoa, então a ficha ligada a ela passa a ser outra) e o perfil da conta acompanha o setor da ficha nova
- `contas`: as contas mantêm o número interno (é o mesmo da produção: por isso nenhum registro de trabalho fica com a conta, e a ficha ligada é outra, fictícia); nome, login, e-mail, telefone, cargo/setor digitados, 2FA e senha são trocados; criação, alteração, troca de senha e último acesso viram o dia da anonimização
- `limite`: fica o PAPEL de cada conta (grupos, permissões, setores de documentos, membros de canal, equipe e quadro, o técnico de cada especialidade, o responsável pelo indicador, o dono do plano, do quadro e do diagrama), o MÊS de cada trabalho (a queda dos chamados de um papel com uma pessoa só num mês sugere que ela se ausentou nele, sem dizer quando nem por quê), as datas planejadas (uma próxima revisão ou manutenção calculada da última entrega o dia daquela) e o texto livre institucional da lista "revise à mão". A cópia continua sendo tratada como dado pessoal: banco só para a TI, testadores só pela tela

**Texto livre que fica — revisar à mão antes de liberar a cópia** (toda coluna "manter" que alguém digita na tela; a prévia mostra quantas linhas têm texto em cada uma):

- `brand_themes.description`: dado institucional, não pessoal
- `brand_themes.name`: dado institucional, não pessoal
- `chat_channel_categories.name`: categoria de canais (organização do hospital)
- `chat_custom_emojis.name`: nome do emoji (pode ser o apelido de um colega)
- `doc_document_categories.description`: dado institucional, não pessoal
- `doc_document_categories.name`: dado institucional, não pessoal
- `doc_documents.category`: dado institucional, não pessoal
- `doc_documents.document_code`: dado institucional, não pessoal
- `doc_documents.issuing_body`: órgão emissor (institucional)
- `doc_documents.legal_basis`: dado institucional, não pessoal
- `doc_documents.title`: título do documento (pode citar paciente ou funcionário)
- `doc_hospitals.address`: dado institucional, não pessoal
- `doc_hospitals.cnpj`: CNPJ do hospital (pessoa jurídica)
- `doc_hospitals.name`: dado institucional, não pessoal
- `doc_hospitals.phone`: telefone do hospital
- `doc_indicator_actions.title`: dado institucional, não pessoal
- `doc_indicator_variables.code`: dado institucional, não pessoal
- `doc_indicator_variables.label`: dado institucional, não pessoal
- `doc_indicator_variables.unit`: dado institucional, não pessoal
- `doc_indicators.accreditation`: dado institucional, não pessoal
- `doc_indicators.benchmark_source`: dado institucional, não pessoal
- `doc_indicators.category`: dado institucional, não pessoal
- `doc_indicators.description`: dado institucional, não pessoal
- `doc_indicators.formula`: dado institucional, não pessoal
- `doc_indicators.goal`: dado institucional, não pessoal
- `doc_indicators.name`: dado institucional, não pessoal
- `doc_indicators.unit`: dado institucional, não pessoal
- `doc_indicators.variables`: dado institucional, não pessoal
- `doc_sectors.code`: dado institucional, não pessoal
- `doc_sectors.description`: dado institucional, não pessoal
- `doc_sectors.name`: dado institucional, não pessoal
- `enf_procedimentos.nome`: catálogo de procedimentos da Busca Fonada
- `intra_document_versions.title`: dado institucional, não pessoal
- `intra_documents.title`: dado institucional, não pessoal
- `intra_layouts.background_path`: fundo do papel timbrado (institucional)
- `intra_layouts.cover_background_path`: fundo da capa (institucional)
- `intra_layouts.cover_html`: modelo de capa (institucional)
- `intra_layouts.description`: dado institucional, não pessoal
- `intra_layouts.footer_html`: rodapé do papel timbrado
- `intra_layouts.header_html`: cabeçalho do papel timbrado (pode citar o responsável técnico)
- `intra_layouts.logo_path`: logo do hospital (institucional)
- `intra_layouts.name`: dado institucional, não pessoal
- `man_cleaning_schedules.checklist_items`: dado institucional, não pessoal
- `man_cleaning_schedules.instructions`: instruções de limpeza (podem citar paciente em isolamento)
- `man_cleaning_schedules.title`: dado institucional, não pessoal
- `man_equipment.asset_code`: dado institucional, não pessoal
- `man_equipment.code`: dado institucional, não pessoal
- `man_equipment.description`: dado institucional, não pessoal
- `man_equipment.manufacturer`: dado institucional, não pessoal
- `man_equipment.model`: dado institucional, não pessoal
- `man_equipment.name`: dado institucional, não pessoal
- `man_equipment.serial_number`: número de série do equipamento
- `man_equipment_calibrations.responsible_body`: empresa calibradora (pessoa jurídica)
- `man_equipment_categories.description`: dado institucional, não pessoal
- `man_equipment_categories.name`: dado institucional, não pessoal
- `man_hospitals.address`: dado institucional, não pessoal
- `man_hospitals.city`: dado institucional, não pessoal
- `man_hospitals.cnpj`: CNPJ (pessoa jurídica)
- `man_hospitals.name`: dado institucional, não pessoal
- `man_hospitals.phone`: telefone do hospital
- `man_hospitals.state`: dado institucional, não pessoal
- `man_inspection_routes.description`: dado institucional, não pessoal
- `man_inspection_routes.locations`: dado institucional, não pessoal
- `man_inspection_routes.title`: dado institucional, não pessoal
- `man_maintenance_plans.description`: dado institucional, não pessoal
- `man_maintenance_plans.title`: dado institucional, não pessoal
- `man_os_checklists.items`: dado institucional, não pessoal
- `man_os_checklists.title`: dado institucional, não pessoal
- `man_parts.code`: dado institucional, não pessoal
- `man_parts.description`: dado institucional, não pessoal
- `man_parts.location`: dado institucional, não pessoal
- `man_parts.name`: dado institucional, não pessoal
- `man_parts.supplier`: fornecedor (pessoa jurídica)
- `man_parts.unit`: dado institucional, não pessoal
- `man_qr_locations.description`: dado institucional, não pessoal
- `man_qr_locations.name`: dado institucional, não pessoal
- `man_sectors.description`: dado institucional, não pessoal
- `man_sectors.name`: dado institucional, não pessoal
- `man_technicians.specialty`: dado institucional, não pessoal
- `meu_formulario_campos.ajuda`: texto de ajuda da pergunta
- `meu_formulario_campos.opcoes`: opções da pergunta
- `meu_formulario_campos.rotulo`: pergunta do formulário
- `meu_formularios.titulo`: nome do formulário
- `plan_board_columns.name`: coluna do kanban (costuma ter o nome de quem faz)
- `plan_boards.name`: dado institucional, não pessoal
- `plan_diagram_versions.title`: dado institucional, não pessoal
- `plan_diagrams.title`: dado institucional, não pessoal
- `plan_plan_items.indicator`: dado institucional, não pessoal
- `plan_plan_items.title`: dado institucional, não pessoal
- `plan_plan_items.where_text`: dado institucional, não pessoal
- `plan_plans.sector`: dado institucional, não pessoal
- `plan_plans.title`: dado institucional, não pessoal
- `rh_departments.description`: dado institucional, não pessoal
- `rh_departments.name`: dado institucional, não pessoal
- `rh_job_positions.description`: dado institucional, não pessoal
- `rh_job_positions.title`: dado institucional, não pessoal
- `rh_onboarding_template_items.description`: dado institucional, não pessoal
- `rh_onboarding_template_items.responsible_role`: dado institucional, não pessoal
- `rh_onboarding_template_items.title`: dado institucional, não pessoal
- `rh_onboarding_templates.name`: dado institucional, não pessoal
- `rh_recruitment_jobs.description`: dado institucional, não pessoal
- `rh_recruitment_jobs.requirements`: dado institucional, não pessoal
- `rh_recruitment_jobs.title`: dado institucional, não pessoal
- `rh_recruitment_steps.description`: dado institucional, não pessoal
- `rh_recruitment_steps.name`: dado institucional, não pessoal
- `rh_rewards.description`: dado institucional, não pessoal
- `rh_rewards.name`: dado institucional, não pessoal
- `rh_survey_questions.help_text`: ajuda da pergunta
- `rh_survey_questions.options`: opções da pergunta
- `rh_survey_questions.question`: pergunta da pesquisa
- `rh_surveys.description`: dado institucional, não pessoal
- `rh_surveys.title`: dado institucional, não pessoal
- `rh_training_catalog.category`: dado institucional, não pessoal
- `rh_training_catalog.description`: dado institucional, não pessoal
- `rh_training_catalog.title`: dado institucional, não pessoal

**Configurações que ficam** (só estas chaves exatas; todas as outras saem e o sistema volta ao padrão): em `settings`, `brand.name`, `brand.short_name`, `brand.logo`, `brand.logo_light`, `brand.favicon`, `brand.login_bg`, `brand.primary`, `brand.accent`, `brand.topbar_style`, `brand.topbar_bg`, `brand.sidebar_bg`, `brand.sidebar_text`, `brand.body_bg`, `brand.font`, `brand.radius`, `brand.density`, `brand.sidebar_width`, `brand.topbar_height`, `brand.font_size`, `brand.shadow`, `brand.sidebar_mode`, `brand.success`, `brand.warning`, `brand.danger`, `brand.info`, `brand.theme_mode`, `brand.theme_toggle`, `brand.dark_body_bg`, `brand.dark_sidebar_bg`, `brand.dark_primary`, `brand.home_greeting`, `brand.home_layout`, `brand.home_columns`, `brand.home_show_desc`, `brand.home_show_icons`, `brand.home_message_tone`, `brand.login_layout`, `brand.login_card_width`, `brand.preset`, `brand.theme_id`, `backup.keep_daily`, `backup.keep_weekly`, `backup.keep_monthly`, `backup.max_mb`, `backup.schedule_enabled`, `backup.schedule_files`, `backup.schedule_hour`, `backup.schedule_minute`, `cleanup.enabled`, `cleanup.last_run_at`, `cleanup.last_run_count`, `cleanup.audit_days`, `cleanup.notifications_days`, `cleanup.mail_queue_days`, `cleanup.mail_tests_days`, `cleanup.login_attempts_days`, `cleanup.password_resets_days`, `cleanup.doc_history_days`, `cleanup.logs_days`, `cleanup.backup_tmp_days`, `chat.delete_window_seconds`, `chat.moderator_bypass_delete_window`, `cron.last_run_at`, `cron.sem_isolamento`, `default_hospital_id`, `org_name`, `enf.questionario_exige_todas`, `enf.resultados_encerram`, `ia.modelo`, `ia.teto_centavos`, `notifications.poll_active`, `notifications.poll_idle`, `security.force_https`, `security.hsts_seconds`, `security.hsts_subdomains`, `security.session_epoch`, `seguranca.docroot`, `restauracao.ambiente`, `ambiente.testes`, `ambiente.copia_anonimizavel`, `ambiente.anonimizado_em` e as chaves da identidade visual por unidade que casam com `/^brand\.unit\.\d+\.(name|short_name|logo|logo_light|favicon|primary|accent)$/`; em `chat_settings`, `max_upload_size`, `default_channel`, `delete_window_seconds`, `moderator_bypass`; em `doc_system_settings`, nenhuma.
