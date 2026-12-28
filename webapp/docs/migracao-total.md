# Migração total do PHP para o app novo — plano

Decisão do dono em 12/12/2026: **"Não precisa coexistir os 2 sistemas ao
mesmo tempo, vamos fazer a migração total."** Este documento é o plano dessa
migração: o que falta portar, em que ordem, o que sai do desenho de
convivência, como testar, como virar de uma vez e o que fazer se a virada
der errado.

Decisão do dono em 23/12/2026: **"não precisa fazer a portabilidade de forma
que o sistema funcione ainda no PHP antigo, a prioridade é migrar tudo para
webapp".** Não há prazo de retorno ao PHP. Depois do D, o app novo é o único
dono do banco (§2, item 1). A única contingência é voltar ao retrato da
virada até a manhã de D+1 (§8.12), prazo confirmado pelo dono em 23/12/2026;
depois, só correção para frente.

Decisão do dono em 24/12/2026: **"Não precisa se preocupar com o sistema
atual, apenas com o novo."** O PHP em produção não recebe mais correção,
nem urgente (§2, item 4; §10, itens 4 e 5): os defeitos do PHP achados daqui
em diante, inclusive os de segurança e LGPD, como o PDC20 do chat, são só
registrados no porte da etapa e corrigidos no app novo, e ficam no PHP até
a virada (§2, item 3). O PHP continua sendo a especificação nos testes
(diferenciais e `tests/caracterizacao`) até o congelamento dos gabaritos
(§2, item 2).

Para quem lê:

- **O dono** lê a §1 (o que muda), a §2 (princípios), a §5 (ordem), da §8.10
  à §8.12 (janela, dia da virada e contingência), a §9 (riscos), a §10
  (decisões que são dele) e a §11 (estimativa).
- **Quem porta** lê tudo. O inventário (§3) e os serviços do núcleo (§4) são a
  lista de verificação de cada porte; a §6 diz o que deixa de ser feito.

Fontes: o levantamento do legado (núcleo, `core/`, `index.php`, `cron.php`,
`scripts/`, `sql/` e todos os módulos), o levantamento do que no app novo só
existe por causa da convivência, o desenho da virada e as medições dos portes
já feitos ([`porte-documentos.md`](porte-documentos.md#20-velocidade-do-porte),
§20; [`piloto-intranet.md`](piloto-intranet.md#13-velocidade-do-porte), §13).
As linhas foram contadas com `wc -l` nos arquivos do legado em 12/12/2026.

## Sumário

1. [A decisão e o que muda](#1-a-decisão-e-o-que-muda)
2. [Princípios](#2-princípios)
3. [Inventário por módulo](#3-inventário-por-módulo)
4. [Serviços do núcleo que vêm antes](#4-serviços-do-núcleo-que-vêm-antes)
5. [Ordem proposta](#5-ordem-proposta)
6. [O que sai da convivência](#6-o-que-sai-da-convivência)
7. [Testes durante o porte](#7-testes-durante-o-porte)
8. [A virada](#8-a-virada)
9. [Riscos](#9-riscos)
10. [Decisões do dono](#10-decisões-do-dono)
11. [Estimativa](#11-estimativa)
12. [Documentos ajustados](#12-documentos-ajustados)

---

## 1. A decisão e o que muda

Até 12/12/2026 o desenho era **convivência** (estrangulamento): o app novo
sob `/app`, no mesmo banco e na mesma pasta `uploads/` do PHP, e o Nginx
passando um módulo por vez para o Node, com uma ponte de sessão para quem
pulasse de um lado para o outro ([`arquitetura.md`](arquitetura.md#8-convivência-com-o-php),
§8). Agora passa a haver **um único dia D**:

- **Antes do D**, só o PHP atende usuários. O `/app` fica **desligado** na
  produção (`WEBAPP_PUBLICAR=0`). Se ele estiver ligado hoje (Intranet e
  Documentos parte 1), desligar ou restringir à TI até o D: senão já é
  convivência.
- **No D**, o PHP para de atender e o app novo passa a atender tudo, de uma
  vez.
- **O banco e a pasta `uploads/` continuam os mesmos.** A virada não converte
  dados por si: o app novo lê o banco como o PHP o deixou. No D rodam só as
  migrações que o PHP não tolera, se o porte tiver alguma (§2, item 1).
- **Depois do D**, o esquema é do app novo e muda por migração versionada
  quando isso simplificar ou corrigir defeito. Não há volta ao PHP com os
  dados: só a contingência da manhã de D+1, que restaura o retrato da virada
  (§8.12).

| Tema                       | Convivência (até 12/12/2026)                        | Migração total (a partir de agora)                                                       |
| -------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Quem atende os usuários    | PHP e Node ao mesmo tempo, cada módulo de um lado   | Só o PHP até o D; só o Node depois                                                       |
| Virada                     | Uma linha de Nginx por módulo                       | Uma configuração única, aplicada no D                                                    |
| Sessão                     | Ponte de sessão (F1) a construir                    | Sem ponte: no D todos entram de novo, uma vez                                            |
| Pasta `uploads/`           | Dividida entre dois usuários do sistema, por grupo  | Um só escritor (o Node) a partir do D                                                    |
| Rotinas (cron)             | Ficavam no PHP até cada módulo migrar               | Todas no Node antes do D; o `cron.php` desliga no D                                      |
| E-mail                     | O Node não enviava nada                             | O Node envia tudo (fila, recuperação de senha, alertas)                                  |
| Defeitos do PHP            | Corrigidos nos dois lados juntos                    | Corrigidos só no app novo; o PHP só recebe o que é urgente                               |
| Testes de interoperação    | Requisito de produção (um lado grava, o outro abre) | Saem; o que eles provavam vira teste de leitura sobre um banco congelado (§6, item 10)   |
| O que precisa estar pronto | Cada módulo quando quisesse                         | **Tudo**, inclusive a Administração inteira, a parte 2 dos Documentos e todas as rotinas |
| Esquema e formatos         | Os do PHP, nos dois lados                           | Os do PHP até o D; depois, do app novo, por migração versionada (§2, item 1)             |
| Volta ao PHP               | Cada módulo podia voltar pelo Nginx                 | Sem prazo de retorno (23/12/2026); só o retrato da virada até a manhã de D+1 (§8.12)     |

Deixa de ser necessário: a ponte de sessão, a virada do Nginx por módulo, o
redirecionamento por módulo como etapa própria e a interoperação PHP × Node
como requisito de produção. Desde 23/12/2026, também o PHP lendo o que o
Node grava depois do D. A convivência continua existindo **só no período
de porte e de testes**: no ambiente de testes, os dois podem rodar lado a lado
para comparar e para ensaiar a contingência. Em produção, nunca.

**Pré-requisito duro:** tudo portado antes do D. Hoje o Node tem o login e as
permissões (F0), a Intranet e Documentos parte 1: 21 tabelas no Drizzle,
contra 144 no legado. Faltam cerca de 76 a 82 mil linhas (§11.1).

**Pré-etapa: a produção no VPS antes do D.** O app novo exige o VPS (Node,
Redis, Chromium do PDF). Se a produção ainda estiver na hospedagem
compartilhada, levar o PHP como está para o VPS semanas antes do D
(`deploy/vps/README.md`, §4 a §10: inventário, troca do registro DNS, duas
semanas de volta atrás). Isso não é convivência (só o PHP atende) e segue a
regra do próprio runbook: não trocar de servidor e de sistema no mesmo dia.
Ganho extra: o VPS de verdade passa a existir para medir o que hoje só foi
medido em contêiner (memória, PDF, CSV). Se a produção já estiver no VPS,
conferir que roda o commit esperado, que os timers estão ativos e que o
backup externo tem cópias recentes e um ensaio de restauração.

---

## 2. Princípios

1. **Depois do D, o app novo é o único dono do banco** (decisão do dono de
   23/12/2026). Não há obrigação de manter o PHP lendo o que o Node grava.
   Esquema e formatos podem mudar quando isso simplificar o porte ou corrigir
   defeito, sempre por migração versionada, aplicada pelo executor do Node
   (N11) e conferida pelo `schema-confere`; `ALTER` em tabela legada passa a
   ser permitido.
   - **Onde fica cada migração (proposta).** `sql/migrations/` continua só
     com o que o PHP aplica: as de hoje, as que acompanharem uma correção
     urgente do PHP (item 4) e a do porte que precisar ir antes do D (próximo
     ponto). As outras do porte vão para `sql/migrations/node/`. O PHP não
     enxerga essa subpasta (o `glob` de `Migrations::files()` não desce em
     subpastas): nem o `publicar.sh`, nem a tela de Atualizações de banco, nem
     o aviso de pendência no topo, nem o PHP de um R2 aplicam uma migração do
     D por engano, e o `migrate.php --status` continua sem pendência (§8.1). O
     executor do Node lê as duas pastas, a de cima primeiro (o que a etapa 3
     escreve passa a ler também a `node/`, no merge ou na etapa 11).
   - **Antes do D**, só vai para produção o que o PHP de produção tolera,
     porque o PHP continua atendendo até o D (item 4; as correções urgentes
     de segurança, LGPD e perda de dado seguem valendo). O único caminho até
     a produção antes do D é a publicação do PHP (`publicar.sh`, que roda o
     `migrate.php`), e publicar o PHP só para levar uma migração do porte é
     a exceção proposta no item 4. Por isso uma migração do porte só vai
     antes do D se ficar na pasta de cima, se entrar no mesmo commit também
     no `schema.sql` ou no `sql/modules` e se os goldens de
     `tests/caracterizacao` (`verificar.php`) e os diferenciais passarem num
     banco com ela. O espelho é a convenção do `Migrations.php`: o
     `install.php` e o `banco-local.php` criam o banco por esses arquivos e
     só marcam as migrações como aplicadas, sem rodá-las; sem o espelho, os
     testes rodariam num banco sem a mudança. Senão, ela fica na `node/` e
     roda **no D**, com o tempo medido no ensaio (§8.9), ou logo depois.
   - **Bancos de teste.** O `schema.sql` e o `sql/modules` continuam com o
     esquema do PHP de produção (o de hoje mais as migrações da pasta de
     cima, espelhadas neles), e o `install.php` e o `banco-local.php` marcam
     só as migrações da pasta de cima. Antes da primeira migração do porte
     na pasta de cima entra um teste que compara o esquema criado do `sql/`
     com o de um banco de antes dela em que a migração foi aplicada:
     diferença reprova. O banco dos diferenciais (o PHP como
     especificação, item 2) fica sem as da `node/`; o `schema-confere` roda
     contra o banco com elas aplicadas pelo executor do Node. Um diferencial
     cujo ponto uma migração do D muda roda cada lado no seu banco, das
     mesmas sementes, ou compara com o gabarito congelado (§7.4).
   - Correção que exige mudar índice ou coluna de tabela legada (por exemplo
     a chave única dos lançamentos, DOC4, ou a coluna de referência entre
     férias e agenda, RH5) entra como migração normal: antes do D se o PHP
     tolerar, senão no D.
   - **Não há obrigação de mudar formato que funciona.** Os formatos atuais
     continuam válidos (datas como texto em -03:00, flags 0/1, `DECIMAL` como
     texto, bcrypt `$2y$12$`, JSON da auditoria igual ao do `json_encode`,
     tokens de caminho dos arquivos, link das notificações no formato antigo),
     e o app novo continua lendo os dados antigos, inclusive os links
     antigos, pelo tradutor (§4.7).
   - A contingência até a manhã de D+1 (R2, §8.12) restaura o retrato tirado
     antes das migrações do D e religa o PHP do commit da virada sobre ele.
     Ela não restringe nada disso, **com uma exceção: o canal de denúncias.**
     O R2 reinsere no retrato as denúncias feitas depois do D, porque não há
     como avisar quem denunciou. Até D+1, uma migração do D que mexa em
     `rh_complaints`, nas mensagens do canal, no resumo da chave ou no
     caminho dos anexos só entra com a conversão de volta para o formato do
     retrato, escrita e ensaiada no nível 2 (§8.9). Sem ela, o canal fica até
     D+1 no formato que o PHP do commit da virada lê.
2. **O PHP é a especificação nos testes até a virada.** Os diferenciais contra
   o PHP, os goldens de `tests/caracterizacao` e as regressões do PHP
   continuam valendo durante o porte: servem para portar certo, não para o PHP
   continuar rodando. Antes de desligar o PHP, o que os testes ainda precisam
   é congelado em gabaritos, para a suíte rodar sem PHP (§7.4).
3. **Os defeitos do PHP passam a ser corrigidos só no app novo.**
   - Os **13 que o app já corrige** (PD1, PD3, PD4, PD6, PD8, PD10, PD17,
     PD20, PD21, PD22, PD23, PD25 e PD26, pelas divergências X2–X6, X8, X13 e
     X18–X20 de [`porte-documentos.md`](porte-documentos.md#11-defeitos-do-php-achados-no-porte))
     ficam como estão.
   - Os **14 em paridade** (PD2, PD5, PD7, PD9, PD11, PD12, PD13, PD14, PD15,
     PD16, PD18, PD19, PD24 e PD27, com o R22 da Intranet) entram como
     **correção no app novo**, cada uma com teste e com o diferencial
     registrando a divergência aprovada. Saem do "corrigir nos dois lados
     juntos".
   - **Exceção:** os que mudam regra de negócio ficam para o dono decidir
     antes de corrigir (§10, item 6): **PD2** (remover setor: os documentos
     viram institucionais, visíveis a todos, como a confirmação promete, ou
     continuam com o setor e a mensagem muda), **PD15** (quais transições do
     fluxo de aprovação valem) e **PD19** (o tamanho de fonte padrão do
     documento novo quando o layout não tem um).
   - Os outros 11 são defeito puro (filtro ignorado, perda silenciosa,
     duplicação, escopo, fórmula no CSV, teto ausente, dado preservado) e
     entram direto como correção.
   - Os da parte 2 dos Documentos
     ([`porte-documentos-parte2.md`](porte-documentos-parte2.md#6-defeitos-do-php-achados), §6)
     seguem a mesma regra e ficam no PHP até a virada, com os da parte 1:
     entre eles **PDI1** (remover indicador ignora o escopo de setor; XI1),
     **PDI21** (edição, lançamento, importação e planos sem trava; XI20) e
     **PDI25** (CSV com `\"` que abre um campo novo; XI22). O app já os
     corrige, cada um com teste. O **PDI4** (a rotina de vencimento parava
     com título longo) foi corrigido no PHP pela U6 (urgente, 23/12/2026).
   - Os do chat ([`porte-chat.md`](porte-chat.md#6-defeitos-do-php-achados),
     §6), PDC1 a PDC30, também ficam no PHP até a virada; o app já corrige
     todos, cada um com teste. Isso vale para o **PDC20** (o aviso de
     resposta na thread chega a quem foi removido de um canal privado ou
     saiu dele, com o nome do canal e o começo da resposta), que é LGPD e
     está em produção: por decisão do dono de 24/12/2026 (abertura deste
     documento), o PHP não é corrigido, e o diferencial mantém a divergência
     XC33. O PDC7 (título longo) já tinha sido corrigido no PHP pela U6.
   - Os da Manutenção parte (b)
     ([`porte-manutencao.md`](porte-manutencao.md#186-defeitos-do-php-achados-parte-b),
     §18.6 e §18.16.7), PDM101 a PDM124, também ficam no PHP até a virada; o
     app já corrige todos, cada um com teste. Isso vale para o **PDM121**
     (colisão do número da OS no cron: o passo 1 para e o plano já avançado
     fica sem a OS preventiva do período), que é perda de dado: por decisão
     do dono de 24/12/2026, o PHP não é corrigido; o app sorteia de novo até
     5 vezes e grava o plano e a OS na mesma transação (XM9), e a consulta
     somente leitura dos planos que já perderam a OS fica para a etapa 11
     (§5, junção da etapa 7b).
   - Os do RH parte (a)
     ([`porte-rh.md`](porte-rh.md#6-defeitos-do-php-achados), §6), PDR1 a
     PDR28, também ficam no PHP até a virada; o app já corrige todos, cada
     um com teste. Isso vale para o **PDR1**, que é segurança e está em
     produção: quem opera o RH (`employees.edit` ou
     `employee_access.manage`) vincula a um funcionário a conta de um
     administrador sem 2FA, ou uma conta comum de outra pessoa sem vínculo,
     redefine a senha dela para a data de nascimento do funcionário e entra
     com a conta. Vale também para os que tocam LGPD (**PDR11**, **PDR20**,
     **PDR22**, **PDR23** e **PDR24**: anonimização incompleta, a conta do
     anonimizado com dados da pessoa ou ativa de novo, o nome em títulos
     livres e a ficha do anonimizado recebendo dados). Por decisão do dono
     de 24/12/2026, o PHP não é corrigido; o app fecha o caminho do PDR1
     (XR10, DR19 e a visão `unificar_webapp_contas` sem administradores), e
     a consulta somente leitura dos vínculos de risco já gravados fica para
     a etapa 11 (§5, junção da etapa 6a).
   - Os do RH parte (b)
     ([`porte-rh.md`](porte-rh.md#24-defeitos-do-php-achados-na-parte-b),
     §24, §29.4 e §32.7), PDR101 a PDR132, também ficam no PHP até a virada;
     o app já corrige todos, cada um com teste. Isso vale para os três de
     gravidade alta: **PDR105** (excluir férias apaga da agenda os bloqueios
     de outras férias; XR109), **PDR111** (a troca de plantão não confere de
     quem é o plantão nem quem aprova; XR111) e **PDR123** ("Recusar
     comprovante" apaga um registro de vacina já validado; XR122). Por
     decisão do dono de 24/12/2026, o PHP não é corrigido.
   - Os do RH parte (c)
     ([`porte-rh-parte-c.md`](porte-rh-parte-c.md#6-defeitos-do-php-achados),
     §6), PDR201 a PDR234 (o PDR234, achado na junção da etapa 6d), também
     ficam no PHP até a virada; o app corrige todos, cada um com teste,
     menos os dois que mudam regra de negócio
     (PDR223, o aniversário de 29/02 em ano não bissexto, e PDR225, trocar a
     pesquisa entre anônima e identificada com respostas), que ficam como no
     PHP e vão ao dono (DR212 e DR206). Nenhum é urgente no sentido do PDR1.
     Os de gravidade média são os de anonimato do canal de denúncias
     (**PDR201**, o recibo guardado na sessão ao lado do `user_id`;
     **PDR202**, o IP em claro nas falhas do acompanhamento; **PDR204**, a
     ordem das mensagens situando a resposta do denunciante), o **PDR214**
     (o código de acompanhamento da candidatura mostrado cortado, inútil
     para acompanhar ou excluir os dados; LGPD), o **PDR228** (a candidatura
     pública responde "já se candidatou" antes de conferir a vaga: oráculo
     de e-mail) e o **PDR233** (o corpo do comunicado copiado inteiro na
     fila de e-mail por destinatário, imagens coladas incluídas). Por
     decisão do dono de 24/12/2026, o PHP não é corrigido: cada um fica no
     PHP até a virada, com a descrição, a receita de reprodução e a
     gravidade guardadas em `porte-rh-parte-c.md` §6, e o app já o corrige
     (o XR de cada um).
   - Os do Meu espaço e do Assistente
     ([`porte-meu-espaco.md`](porte-meu-espaco.md#6-defeitos-do-php-achados),
     §6), PDMS1 a PDMS30, também ficam no PHP até a virada; o app já nasce
     sem eles, cada um com a divergência e o teste da §5 daquele documento
     (o PDMS16, a porta SMTP vazia que o PHP grava como 1, no app vira
     recusa ao salvar, sem nada gravado: a porta 1 fica fora da lista de
     portas, XMS8). A exceção é o **PDMS30** (`meu_solicitacoes` sem índice
     em `formulario_id`): só some do app com a migração do dia D
     `003_meu_solicitacoes_indice_do_formulario.sql` (XMS43; §8.1 e o bloco
     "Etapa 11: Meu espaço e Assistente"); até lá o app conta os pedidos de
     cada formulário varrendo a tabela, como o PHP. O **PDMS24** é
     observação sem reprodução no PHP; o app troca a senha também na falha
     de abrir a caixa (XMS42).
     Os de gravidade alta ou de perda de dado: **PDMS1** (a auditoria do
     e-mail pessoal grava o endereço da caixa, o host e o destinatário;
     LGPD), **PDMS2** (linha antiga com segurança "nenhuma" faz o login IMAP
     em texto claro) e **PDMS6** (a trava das perguntas do formulário é lida
     fora da transação: um pedido enviado nesse intervalo perde as
     respostas). Por decisão do dono de 24/12/2026, o PHP não é corrigido.
   - O mesmo vale para os defeitos que as frentes seguintes acharem (RH,
     Meu espaço e etapa 11): ficam no PHP até a virada, com teste e
     divergência registrada no app (decisão de 24/12/2026).
   - Os do RH parte (d)
     ([`porte-rh-parte-d.md`](porte-rh-parte-d.md#6-defeitos-do-php), §6),
     PDR301 a PDR316, seguem essa regra; o app já corrige todos, cada um com
     teste. O mais grave é o **PDR301** (o resgate de brinde sem transação
     nem trava: pedidos ao mesmo tempo passam do saldo de pontos e do
     estoque), com o PDR302, o PDR303 e o PDR305 (respostas sem conferir o
     status atual, que aprovam duas vezes ou decidem as férias de novo). Os
     que tocam LGPD e saúde e estão em produção: o **PDR307** (a busca
     global devolve CPF e e-mail no JSON e recebe o termo na URL), o
     **PDR313** (a busca acha compromissos da agenda pelo CID do atestado) e
     o **PDR314** (a anonimização não apaga os avisos com o nome da pessoa
     nem a observação dos resgates). No app: trava e transação no resgate
     (DR306, com teste de corrida), busca por POST sem CPF nem e-mail
     (DR309, XR309, XR323) e os avisos presos à pessoa na anonimização
     (DR322).
4. **Nenhuma mudança nova no PHP enquanto ele estiver em produção**, além de
   segurança, LGPD ou perda de dado urgentes, sempre com teste e repetidas no
   TypeScript. Isso congela o alvo do porte. Os candidatos achados no
   levantamento estão na §10, item 5. **Exceção proposta (§10, item 4):**
   publicar o PHP só para levar uma migração do porte que ele tolera (item
   1), sem mudar código PHP, aprovada pelo dono caso a caso, com o backup do
   `publicar.sh`, antes do congelamento de T-14 (§8.10) e só com a migração
   espelhada no `schema.sql` ou no `sql/modules` e aprovada pelos goldens e
   pelos diferenciais. Sem a aprovação, a migração fica para o D.
   **Desde 24/12/2026** (decisão do dono, abertura deste documento), nem as
   correções urgentes de segurança, LGPD ou perda de dado entram mais no
   PHP: o defeito achado fica registrado no porte da etapa e é corrigido só
   no app novo. As correções urgentes já feitas (U1–U5 em 12/12/2026, U6–U8
   em 23/12/2026) continuam valendo, com os passos de produção da §10,
   item 5.
5. **Nunca os dois atendendo em produção.** Nem rotinas rodando nos dois
   lados: a fila de e-mail, os avisos e as preventivas têm um só executor de
   cada vez (§8.5).
6. **O canal de denúncias do RH mantém o anonimato estrutural em toda a
   cadeia.** Sem `user_id`, IP, auditoria ou log das ações de quem denuncia: no
   Nginx (inclusive nos redirecionamentos dos endereços antigos e nos erros
   413 e 502), no Node, no worker, nas notificações (hora truncada, sem aviso
   em tempo real), nos e-mails (nenhum) e em qualquer página nova (sem CDN).
   Cada ponto tem teste próprio (§7.5, §8.9).
7. **LGPD em todo o caminho.** Saída de script, log do Node, journal das
   rotinas e auditoria sem nome, CPF, data de nascimento ou senha: só ids e
   contagens. Toda tabela ou coluna nova ou alterada entra na classificação
   do anonimizador no mesmo commit que a cria (N14). Cópias de dados reais
   (snapshot da virada, dump extra, cópia local dos `uploads/`, sessões e
   logs do PHP) têm prazo de destruição (§10, item 15).
8. **As regras dos portes anteriores continuam**: ler só as colunas que a tela
   mostra; todo limite do PHP que "derruba só o pedido" vira teto explícito no
   Node; comparar com o mesmo gesto da pessoa; prever na especificação o que a
   SPA precisa e o PHP tem de graça (cancelar envio, duas abas, rede que cai,
   outra pessoa no mesmo navegador).

> **Frentes em andamento (23/12/2026).** Até esta data o item 1 dizia "mesmo
> banco, mesmo esquema e mesmos formatos até o fim da estabilização": nenhum
> `ALTER` em tabela legada no D nem durante um prazo de retorno de 30 dias
> (proposta), e o app gravando no formato que o PHP lê, para o PHP poder
> voltar com os dados (o antigo R1). As etapas 2, 3, 4, 5, 7a, 9 e 10, cada
> uma no seu branch `migracao/*`, seguem esse princípio antigo até o merge e
> não serão reiniciadas: o código delas funciona sem o PHP. Os ajustes nos
> documentos de porte delas são feitos no merge. As próximas frentes (6 RH,
> 7b Manutenção parte b, 8 Meu espaço, 11 e 12) já usam o princípio novo.
> Para elas valem também, sem mudança, os itens 2 a 8: o PHP como
> especificação até a virada; defeito corrigido só no app, menos os que
> mudam regra de negócio (os da §10, item 6, e os que a especificação do
> módulo marcar assim), que esperam o dono; nenhuma mudança no PHP além das
> urgentes, repetidas no TypeScript; nunca os dois atendendo nem rotina nos
> dois lados (executor único, §8.5); o anonimato estrutural do canal de
> denúncias, que está na frente 6, com a exceção do R2 no item 1; e LGPD,
> com toda tabela ou coluna nova ou alterada na classificação do
> anonimizador no mesmo commit que a cria (N14). As migrações delas vão para
> `sql/migrations/node/` e só chegam à produção antes do D pelo caminho do
> item 1: na pasta de cima, espelhadas no `schema.sql` ou no `sql/modules`,
> com a exceção do item 4 aprovada pelo dono. Nada do app novo é ligado em
> produção antes do D.

---

## 3. Inventário por módulo

Linhas de PHP/JS/CSS do legado (SQL à parte quando indicado). "Já portado" e
"Falta" dizem o estado em 12/12/2026. Complexidade: baixa, média, alta.

### 3.1 Quadro do núcleo

| Módulo                        | Linhas                | Já portado                                            | Falta                                                                      | Depende de                        | Compl. | Rotinas                                        | Integrações                 |
| ----------------------------- | --------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------- | ------ | ---------------------------------------------- | --------------------------- |
| N1. Login, sessão e 2FA       | ≈ 1 860               | Login, 2FA na entrada, troca de senha, sessão, Moodle | Recuperar senha, perfil, ativar e desativar 2FA, volta à URL pretendida    | Sessão, e-mail, permissões, marca | média  | Limpeza de tentativas e pedidos de redefinição | Moodle, SMTP                |
| N2. Permissões e usuários     | ≈ 1 770               | Leitura (efetivas, menu, catálogo gerado)             | Gravação das concessões, telas de usuários, grupos, ficha e módulos        | Sessão, auditoria, catálogo       | alta   | —                                              | —                           |
| N3. Painel e configurações    | ≈ 1 030               | Leitura de `settings`; painel de Documentos           | Visão geral, Configurações, moldura dos painéis dos módulos                | Permissões, e-mail, notificações  | média  | —                                              | —                           |
| N4. E-mail                    | ≈ 4 960               | Nada                                                  | Envio SMTP, fila, casca, cifra das senhas, 7 abas, IMAP                    | `settings`, chave do app, worker  | alta   | Fila a cada rodada; limpeza                    | SMTP, IMAP/POP3, DNS        |
| N5. Notificações e sino       | ≈ 450                 | Só as de Documentos                                   | Serviço `notificar()`, sino no topo, feed, tela geral, tradução de links   | `settings`, worker                | média  | Limpeza das lidas                              | —                           |
| N6. Auditoria                 | ≈ 110                 | Gravação                                              | Tela de consulta com filtro e paginação; atividade recente                 | Sessão                            | baixa  | Limpeza (365 dias)                             | —                           |
| N7. Backup e restauração      | ≈ 7 020               | Só a época de restauração                             | Portar 1:1 ou trocar por dump + cópia externa + tela de status (decisão)   | Banco, arquivos, worker, sessão   | alta   | Backup agendado e retenção                     | Cópia externa (fora do app) |
| N8. Aparência, marca e temas  | ≈ 3 910 (+ 830)       | Paleta clara, cor do topo, unidade, manifesto         | Tela inteira, tema escuro, CSS do admin, logos, temas salvos, Tokens       | `settings`, upload, sanitizadores | alta   | —                                              | Google Fonts e CDN (saem)   |
| N9. Assistente (IA)           | ≈ 630                 | Nada                                                  | Serviço, filtro de marcas, teto mensal, `ia_uso`, tela                     | `settings`, chave do app          | média  | —                                              | API externa de IA           |
| N10. Layouts de documentos    | ≈ 2 990               | Tudo                                                  | Só a virada (endereço das imagens, gabaritos)                              | —                                 | baixa  | —                                              | —                           |
| N11. Instalador e migrações   | ≈ 830 (+ 6 030 SQL)   | Leitura do esquema (21 tabelas)                       | Executor de migrações sem PHP, tela, aviso                                 | Banco, segredos                   | média  | —                                              | —                           |
| N12. Cron e limpeza           | ≈ 710                 | Só o contrato `jobs`                                  | Agendador, travas, jobs do núcleo, tela de prazos                          | E-mail, backup, notificações      | média  | 9 alvos de limpeza                             | systemd                     |
| N13. Saúde do sistema         | ≈ 1 690               | `/healthz`                                            | Checkup para o VPS (reescrito, menor); decidir a sonda de exposição        | Banco, migrações, backup, e-mail  | média  | Sonda a cada 20 h                              | HTTP para a própria URL     |
| N14. Scripts de operação      | ≈ 3 350 (+ 1 940 SQL) | Só as medições do app                                 | Decidir script a script                                                    | Regras dos módulos                | média  | Manuais                                        | —                           |
| N15. Entrada, layout e portal | ≈ 2 220               | Quase tudo                                            | Portal com as opções da marca, tradutor de URLs antigas, aviso de migração | Marca, módulos                    | média  | —                                              | CDN (sai)                   |

### 3.2 Quadro de RH, Enfermagem e Meu espaço

| Módulo                                       | Linhas        | Já portado                             | Falta                                                       | Depende de                                   | Compl. | Rotinas                  | Integrações                |
| -------------------------------------------- | ------------- | -------------------------------------- | ----------------------------------------------------------- | -------------------------------------------- | ------ | ------------------------ | -------------------------- |
| RH1. Base do módulo                          | 2 267 (+ 505) | Catálogo, auditoria, sessão, CSV       | Roteador, menu, painéis na Administração, download privado  | Upload privado, notificações, worker         | média  | `cleanup`                | CDN (sai)                  |
| RH2. Funcionários, acessos, setores e cargos | 4 228         | Login por CPF, regras do Moodle, datas | Cadastro, ficha, acesso ao portal, reenvio em massa, LGPD   | Gravação de contas e concessões              | alta   | —                        | ViaCEP, Moodle             |
| RH3. Ficha funcional                         | 878           | Nada                                   | Tudo (documentos, atestados, salário, pontos, treinamentos) | Upload privado, agenda do RH                 | média  | —                        | —                          |
| RH4. Vencimentos e conselho                  | 862           | Cálculo de dias                        | Telas, rotina, e-mail                                       | Worker, e-mail, notificações                 | média  | `check_expirations`      | SMTP                       |
| RH5. Férias                                  | 402           | Meses de calendário                    | Tudo                                                        | Notificações, agenda                         | baixa  | —                        | —                          |
| RH6. Escalas e agenda                        | 1 094         | Nada                                   | Tudo                                                        | Datas                                        | média  | —                        | FullCalendar (empacotar)   |
| RH7. Vacinação                               | 1 696         | Goldens para conferir                  | Motor, telas, rotina                                        | Worker, fila de e-mail, upload privado       | alta   | `check_vaccines`         | —                          |
| RH8. Canal de denúncias                      | 784           | Contexto sem rastro e Nginx sem log    | Rotas, telas, recibo, anexo, bilhete de uso único           | Contexto sem rastro, notificações            | alta   | —                        | Nenhuma (sem CDN)          |
| RH9. Minha Área, solicitações e brindes      | 1 478         | Shell e menu                           | Tudo                                                        | Vínculo usuário–funcionário                  | média  | —                        | CDN (sai)                  |
| RH10. Comunicados e pesquisas                | 1 760         | Sanitizador e editor                   | Tudo                                                        | Fila de e-mail, upload                       | média  | —                        | —                          |
| RH11. Recrutamento e páginas públicas        | 1 703         | Contexto público, IP do cliente        | Tudo                                                        | Limite de taxa, upload privado               | média  | Limpeza (30 dias)        | CDN (sai)                  |
| RH12. Onboarding                             | 420           | Nada                                   | Tudo                                                        | —                                            | baixa  | —                        | —                          |
| RH13. Aniversariantes                        | 1 192         | Motor do papel e sanitizadores         | Cartaz, configuração, lista, rotina                         | Layouts, Tokens da marca                     | média  | `check_birthdays`        | —                          |
| RH14. Dashboard e busca                      | 725 (+ 121)   | Redis disponível                       | Tudo                                                        | Sino do núcleo                               | baixa  | —                        | Chart.js (empacotar)       |
| ENF. Busca fonada da CCIH                    | 2 443         | Catálogo, goldens                      | Tudo                                                        | `settings`                                   | alta   | —                        | —                          |
| MEU1. Hoje, agenda, notas e tarefas          | 1 332         | Permissões com "todos"                 | Tudo                                                        | —                                            | baixa  | Lembrete (nunca existiu) | —                          |
| MEU2. Solicitações e formulários             | 1 061         | Nada                                   | Tudo                                                        | Notificações, componente das pesquisas do RH | média  | —                        | —                          |
| MEU3. E-mail pessoal                         | 570 (+ 402)   | Nada                                   | Tudo                                                        | Cliente IMAP e SMTP, sessão                  | alta   | —                        | IMAP e SMTP da pessoa, DNS |
| MEU4. Assistente                             | 251 (+ 364)   | Nada                                   | Tudo                                                        | N9                                           | média  | —                        | API de IA                  |

SQL dessas áreas: `rh.sql` 1 030 (43 tabelas `rh_*`), `enfermagem.sql` 161,
`meu.sql` 197, mais as migrações 006, 015–017, 020–022 (~740).

### 3.3 Quadro de Documentos, Intranet e Planejamento

| Módulo                                 | Linhas            | Já portado                              | Falta                                                   | Depende de                             | Compl. | Rotinas                         | Integrações          |
| -------------------------------------- | ----------------- | --------------------------------------- | ------------------------------------------------------- | -------------------------------------- | ------ | ------------------------------- | -------------------- |
| DOC1. Documentos parte 1               | ≈ 6 065           | Tudo (11/12/2026)                       | Só a virada: mapa, menu sem itens externos, entrada, PD | —                                      | baixa  | — (aviso é o DOC9)              | Chromium, libmagic   |
| DOC2. Indicadores                      | 2 623 (+ 175 SQL) | Menu externo, contagem, escopo de setor | Tudo                                                    | Fórmulas, escopo, gráficos empacotados | alta   | — (script de revisão)           | Chart.js (empacotar) |
| DOC3. Motor de fórmulas                | 653               | Goldens e harness para conferir         | Um calculador TS só, para tela e servidor               | —                                      | média  | —                               | —                    |
| DOC4. Lançamentos                      | 372               | Nada                                    | Tudo                                                    | Fórmulas                               | média  | —                               | —                    |
| DOC5. Importação CSV                   | 225               | Envio em fluxo, CSV                     | Tudo                                                    | Lançamentos                            | média  | —                               | —                    |
| DOC6. Modelos de indicador             | 626               | Nada                                    | Catálogo como dado e galeria                            | —                                      | baixa  | —                               | —                    |
| DOC7. Planos de ação                   | 496               | Menu externo, chaves                    | Tudo                                                    | Indicadores                            | média  | —                               | —                    |
| DOC8. Dashboard e conformidade         | 637               | Filtros de lista, notificações          | Tudo                                                    | Indicadores, planos                    | média  | —                               | —                    |
| DOC9. Aviso de vencimento e e-mails    | 257               | Leitura das notificações, `usuariosCom` | Rotina no worker, e-mail                                | Worker, e-mail, `notificar()`          | média  | `check_expiring` (hora em hora) | SMTP                 |
| INT. Intranet                          | 1 400 (+ piloto)  | Tudo (09/12/2026)                       | Só a virada                                             | —                                      | baixa  | —                               | Chromium             |
| PLA1. Base e painel                    | 875               | Catálogo                                | Tudo                                                    | Notificações                           | baixa  | —                               | —                    |
| PLA2. Planos de trabalho (5W2H, Gantt) | 1 661             | Papel e PDF, golden                     | Tudo                                                    | Papel, notificações                    | alta   | — (script de recálculo)         | —                    |
| PLA3. Quadros Kanban/Scrum             | 1 444             | Nada                                    | Tudo                                                    | Planos, notificações                   | média  | —                               | —                    |
| PLA4. Diagramas                        | 3 597             | Nada                                    | Tudo (editor visual de 1 560 linhas)                    | Planos                                 | alta   | —                               | —                    |
| PLA5. Modelos                          | 576               | Nada                                    | Tudo                                                    | —                                      | média  | —                               | —                    |

### 3.4 Quadro de Manutenção e Comunicação

| Módulo                                       | Linhas | Já portado                                | Falta                                 | Depende de                          | Compl. | Rotinas                         | Integrações                     |
| -------------------------------------------- | ------ | ----------------------------------------- | ------------------------------------- | ----------------------------------- | ------ | ------------------------------- | ------------------------------- |
| MAN1. Base, configuração, exportação         | 2 554  | Catálogo, `usuariosCom`, auditoria        | Tudo; `notificar()`; e-mail pela fila | Notificações, e-mail                | média  | (efeito ao abrir Notificações)  | `mail()` (vira fila), CDN (sai) |
| MAN2. Equipamentos, código e etiquetas       | 2 252  | Validação de datas                        | Tudo; Code 128 e QR em TS             | Worker (lote de códigos)            | média  | Lote de códigos                 | —                               |
| MAN3. Ordens de serviço e páginas públicas   | 1 590  | Rotas públicas, limite de taxa disponível | Tudo                                  | Upload, estoque, notificações       | alta   | —                               | CDN (sai)                       |
| MAN4. Preventivas, calibração e rotina       | 1 511  | Datas, contrato `jobs`                    | Tudo                                  | Worker, e-mail, notificações        | alta   | `cron/run.php` (5 tarefas)      | `mail()` (vira fila)            |
| MAN5. Estoque e técnicos                     | 727    | Nada                                      | Tudo                                  | —                                   | baixa  | —                               | —                               |
| MAN6. Limpeza e inspeções                    | 1 130  | Nada                                      | Tudo                                  | Upload                              | média  | —                               | —                               |
| MAN7. Painel, indicadores e relatório ANVISA | 1 190  | Parte das datas                           | Tudo                                  | Datas                               | média  | —                               | Chart.js (empacotar)            |
| CHAT1. Canais, mensagens e tempo real        | 6 137  | Catálogo, Redis, envio em fluxo           | Tudo                                  | Notificações, upload privado, Redis | alta   | Nenhuma (retenção não cumprida) | —                               |
| CHAT2. Configuração na Administração         | 592    | Nada                                      | Tudo                                  | Upload público                      | baixa  | —                               | —                               |

SQL: `manutencao.sql` 411, `chat.sql` 444, `planejamento.sql` 284,
`documentos.sql` 449 (parte 1 já no Drizzle), migrações 005 e 007. As pastas
`sql/legacy-migration` não rodam de novo (duplicariam dados): arquivar.

### 3.5 Detalhe do núcleo

#### N1. Login, sessão e 2FA (com perfil, troca e recuperação de senha)

Login local e pelo Moodle, limite de tentativas na tabela `login_attempts`,
sessão com época de senha e de restauração, troca obrigatória de senha, 2FA
TOTP, perfil, troca de senha, "esqueci a senha" (token guardado como sha256 em
`password_resets`, 30 min), logout, CSRF e avisos entre telas.

- **Já portado** (paridade testada contra o PHP vivo): `nucleo/autenticacao.ts`
  (L1–L10), `limiteLogin.ts`, `ipsIsentos.ts`, `moodle.ts`, `totp.ts` (com
  anti-replay), `senhas.ts`, `sessao.ts`, rotas de entrada, conta e cookies;
  telas `Entrar`, `TrocarSenha`, aviso de sessão.
- **Falta:** recuperação de senha (pela fila de e-mail e com limite por IP e
  por conta, para não revelar se o e-mail existe nem permitir disparo em
  massa); perfil com "Meus acessos" e grupos; ativar e desativar 2FA com o QR
  **gerado no próprio app** e nenhum host externo na tela que mostra o
  segredo (o PHP mandava o segredo a um serviço externo; corrigido no PHP em
  12/12/2026, U1, [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-12122026): o
  porte já nasce assim, e também com a marca da ativação feita pela tela
  nova na auditoria, que a consulta de produção da U1 usa);
  volta à URL pretendida depois do login; acessos padrão das contas do Moodle
  no modelo de micropermissões (decisão do dono); a visão de contas que hoje
  impede o Node de trocar a senha de administrador (§10, item 7).
- **Sensível:** CPF como usuário; senha inicial dos funcionários segue a regra
  do RH (derivada do nascimento); hash e segredo do 2FA; o texto digitado no
  campo de login fica em `login_attempts` (pode ser CPF ou senha digitada no
  campo errado).
- **Riscos:** links de redefinição enviados antes do D quebram (o tradutor os
  leva à tela nova com o token no fragmento `#`, que não vai ao servidor nem
  ao log); todas as sessões do PHP caem no D (avisar); logout por GET no PHP;
  mudança de nome no perfil não é auditada (auditar no app); os testes
  diferenciais do login dependem do PHP rodando (congelar os gabaritos).

#### N2. Permissões e administração de usuários

Micropermissões por módulo: admin global tem tudo; "Meu espaço" tem tudo menos
as negações individuais; nos demais, união dos grupos mais concessão ou
negação individual (a negação vence). Telas só para admin global: usuários
(busca, até 500), criar e editar (com senha inicial ou redefinida pelo admin,
que derruba as sessões), desativar, ficha de permissões (grava só o que mudou
na tela), grupos, Administração > Módulos.

- **Já portado:** a leitura inteira (`nucleo/permissoes.ts`, `modulos.ts`,
  `contextos/acesso.ts` com negação por padrão), o catálogo gerado e o
  diferencial de permissões.
- **Falta:** a gravação (`setUserGrants` com o diff das permissões mostradas,
  `setGroupGrants`), todas as telas, a auditoria das ações, e **inverter a
  fonte do catálogo**: sem PHP, o catálogo e os presets passam a morar no
  TypeScript (§6, item 20).
- **Riscos:** lista cortada em 500 sem paginação (paginar); a auditoria de
  `user.update` não diz o que mudou (dizer, por exemplo a promoção a admin
  global); salvar grupo regrava tudo (dar o mesmo diff da ficha); abrir
  Módulos grava no banco num GET (não repetir); as regras PM1, PM4–PM7, L5 e
  L9 valem também na gravação. É o primeiro bloco depois dos serviços: sem
  ele, quem administra precisa do PHP. `usersWith` escolhe quem recebe os
  avisos de denúncia.

#### N3. Painel da Administração e configurações

Visão geral (contagens, alerta da fila de e-mail, últimas linhas da
auditoria, cartões dos painéis dos módulos), moldura dos painéis de
configuração de cada módulo (abas por permissão), Configurações (nome da
organização, unidade padrão, intervalos do sino, HTTPS e HSTS, prazos da
limpeza, status do e-mail e do Moodle).

- **Já portado:** leitura de `settings` e da marca; o painel de Documentos.
- **Falta:** visão geral, Configurações com gravação, moldura genérica dos
  painéis para os outros módulos.
- **Riscos:** "forçar HTTPS" e HSTS na tela não têm efeito no VPS (quem manda
  é o Nginx): tirar da tela; `default_hospital_id` alimenta o `hospital_id`
  dos módulos multiunidade (manter o comportamento); mapear todas as chaves do
  `config.php` para o `webapp.env` e apagar o `cron_secret`.

#### N4. E-mail (envio, fila, caixa de entrada, layout, testes e diagnóstico)

Cliente SMTP próprio (STARTTLS/SSL, códigos de erro traduzidos, transcrição
sem senha, guarda contra injeção de cabeçalho), casca visual única, fila
`mail_queue` com reserva por bilhete e por linha, 3 tentativas, falha de
configuração "retida" sem gastar tentativa; configuração em `settings`
(`mail.*`) por cima do `config.php`; senhas cifradas (AES-256-GCM com chave
derivada da `app.key`, prefixo `v1:`), usadas também para a caixa IMAP e a
chave da IA; teste de entrega (12 por hora), diagnóstico (DNS, portas), teste
de recebimento e o cliente IMAP do Meu espaço.

- **Já portado:** nada.
- **Falta:** tudo. Ordem dentro do bloco: envio + fila + casca + cifra
  primeiro (dependência de RH, Documentos, Manutenção e da recuperação de
  senha); as telas de configuração, teste e fila; diagnóstico e recebimento
  numa forma mais simples. `scripts/imap_falso.py` serve de servidor de teste
  também para o Node.
- **Sensível:** o corpo dos e-mails na fila tem nome de funcionário e
  assuntos de RH e saúde (vacinas, vencimentos), guardado por 60 dias (rever
  a retenção); `mail_tests` guarda IP e a conversa com o servidor.
- **Riscos:** sem ele a virada para (recuperação de senha, comunicados,
  alertas); dois processadores da fila ao mesmo tempo (§8.5); a chave do app
  precisa ir igual para o `webapp.env`, senão as senhas viram lixo e a fila
  fica retida em silêncio; a tela do admin não tem trava contra apontar SMTP
  ou IMAP para endereço interno (portar a trava que o Meu espaço já tem);
  **nenhum e-mail pode sair do canal de denúncias**.

#### N5. Notificações e sino

Tabela única `notifications` (a coluna `module` diz a origem), contagem,
últimas N, feed com `since`, marcar uma ou todas, sino no topo com um poller
(5 s com a aba ativa, 20 s escondida, configuráveis), avisos no canto, tela das
200 últimas, abrir marca como lida e redireciona.

- **Já portado:** só a parte de Documentos (`rotasNotificacoes.ts`, `Sino.tsx`
  nas telas de Documentos, a cada 60 s).
- **Falta:** o serviço `notificar()` do núcleo (para módulos e worker), o sino
  unificado no Shell, o feed com intervalos lidos de `settings`, os avisos, a
  tela geral e a tradução dos links antigos na hora de mostrar (§4.7).
- **Riscos:** abrir notificação no PHP redireciona para qualquer link gravado
  (no app, só rota interna); "marcar todas" por GET (no app, POST com CSRF);
  **denúncias**: manter a hora truncada, não anunciar em tempo real (ou
  atrasar a entrega) e nunca gravar quem denunciou; polling de 5 s por aba
  gera carga (medir; se trocar por SSE, respeitar o item anterior). Título
  acima de 190 caracteres derrubava quem gravava (modo estrito): corrigido no
  PHP em 23/12/2026 (U6, [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026)), que agora **corta** na
  gravação central (`Notifications::caber()`), também na rotina da
  Manutenção, que grava direto na tabela (ajuste da verificação), e no
  aviso de vencimento do RH, que passou a gravar pela central (conferência
  final); o
  `notificar()` do app **recusa** (XN17). Divergência registrada, sem efeito
  para quem usa.

#### N6. Auditoria

`audit_log` (usuário, módulo, ação, entidade, detalhes em JSON, IP); a falha
ao gravar não derruba a ação. Tela das 300 últimas com filtro por módulo e
atividade recente na Visão geral.

- **Já portado:** a gravação (`nucleo/auditoria.ts`, mesmo formato), e o
  contexto sem rastro não recebe auditoria por construção.
- **Falta:** a tela, com filtro e paginação.
- **Riscos:** o canal de denúncias nunca grava aqui, nem nos jobs do worker; a
  tela mostra IP a qualquer admin global (mascarar ou restringir, decisão); a
  limpeza apaga auditoria com mais de 1 ano (confirmar a política).

#### N7. Backup e restauração

Pacote `.tar.gz` próprio (arquivos e dump do banco em PHP puro com snapshot
consistente, manifesto com sha256), retenção diária, semanal e mensal,
agendamento pela tela, restauração só pela linha de comando com backup de
segurança, conferência por digest, avanço da época de sessão e higiene (fila
de e-mail cancelada, `password_resets` limpos, senhas e 2FA neutralizados no
modo de teste).

- **Já portado:** só o respeito à época de restauração
  (`security.session_epoch`). Fora do app já existem a cópia externa diária
  (`deploy/vps/backup.sh`) e o ensaio de restauração.
- **Falta:** decidir (§10, item 5): portar as ~7 mil linhas para o worker, ou
  fazer do dump do MariaDB + cópia externa o backup oficial, com uma tela de
  status e ensaio no Node e a restauração com época de sessão, limpeza do
  Redis (sessões e bilhetes do canal) e a mesma higiene.
- **Riscos:** o pacote baixado pela tela não tem cifra e pode levar o
  `config.php`; gerar backup dentro da requisição web (no Node, só no
  worker); pacotes antigos só restauram com o código PHP (guardar uma forma
  de restaurá-los); definir qual backup é o oficial antes do D e fazer um
  completo logo antes da virada.

#### N8. Aparência, marca e temas

Identidade em `settings` `brand.*` virando variáveis CSS (paletas clara e
escura, contraste WCAG), logos, favicon, fundo e mensagem da entrada, fonte,
cantos, densidade, menu lateral, tema claro/escuro/automático, página inicial
configurável, CSS livre do administrador (filtrado), temas salvos com retorno
(5 últimos), exportar e importar tema, identidade por unidade, manifesto PWA e
os Tokens que o e-mail, o papel, o cartaz do RH e a etiqueta da manutenção
herdam.

- **Já portado:** parte das chaves, paleta clara, cor do topo, sobreposição
  por unidade, manifesto (`nucleo/marca.ts`, `GET /marca`).
- **Falta:** a tela inteira e a gravação, tema escuro, CSS do admin, logos e
  fundo, página inicial, temas salvos, unidades, Tokens, fontes sem CDN, a
  galeria de superfícies e o teste visual no app. Os dois testes do PHP desta
  área mudam de casa: a paridade da conta de contraste entre servidor e tela
  (`scripts/test_contraste.php`, `Tokens.php` × `assets/core/contrast.js`)
  vira teste do módulo TS único usado nos dois lados, e o teste visual da
  galeria (`scripts/test_visual.mjs`, referências em `scripts/visual-ref/`)
  vira e2e do app, com referências novas tiradas do app.
- **Riscos:** o CSS do admin é vetor de XSS e exfiltração (servir como
  arquivo, sob a CSP, com o `sanitizarCss.ts`); upload de SVG: o PHP aceitava
  SVG com script (`<s:script>` com prefixo, entidade de DTD; PDA1), corrigido
  no PHP em 23/12/2026 (U8, [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026)) com parser e a mesma
  lista de permissões do `svg.ts` (XA3), com as regras de valor e de estilo
  da revisão 1 da etapa 4 (nenhum `\` em valor, só funções da lista fechada,
  teto de 128 KiB de CSS), mais a CSP dos `.svg` de
  `uploads/branding/` no `.htaccess` e no Nginx do `deploy/vps` (o mesmo
  bloco que a etapa 4 pôs no Nginx na revisão 1, copiado igual: a junção não
  conflita); o PHP
  percorre o SVG pelo espaço de nomes e o app pelo nome com prefixo (decidir
  se o app passa a fazer como o PHP); o PHP aceita o que o Illustrator grava
  (entidades `ns_*` da Adobe e `<style>` em CDATA) e recusa elemento com mais
  de 256 atributos, e o app faz o contrário nos dois casos (decidir); desde
  a rodada 2 da verificação, o PHP também mantém `systemLanguage` e
  `requiredFeatures` (o `<switch>` por idioma), recusa mais de 64
  declarações `xmlns` e diz na recusa os motivos mais comuns, e o app não
  (decidir); Google Fonts entrega o IP dos usuários a terceiro
  (empacotar as fontes); a CSP do Node lista o endereço do PHP para as
  imagens (ajustar na virada); estender o diferencial de cores antes de
  desligar o PHP. Sem esta tela no D, o hospital perde o controle da marca.

> **Etapa 4 (23/12/2026).** N8 e a parte da N15 desta etapa (o portal com as
> opções da marca e o cartão do Moodle) portados, revisados em duas rodadas,
> verificados e fechados: [`porte-aparencia.md`](porte-aparencia.md) (§15 a
> §19: estado final, medições, revisões e conferência final; §20: velocidade
> do porte). Os dois testes do PHP mudaram de casa (gabarito de contraste no
> módulo único `tokens.ts`; teste visual da galeria no e2e). Antes do D: o
> `webapp.env` da virada com `UPLOADS_URL=/uploads` (a CSP deixa de listar o
> endereço do PHP), o cabeçalho dos SVG de `uploads/branding` no Nginx (no
> modelo desde a revisão 1) e os GRANT de `brand_themes`. Decisões abertas
> para o dono: as quatro de §4 de lá (fontes empacotadas, CSS livre como
> arquivo, SVG por lista de permissões, CSP sem o PHP) e os defeitos do PHP
> PDA2 (perda de configuração com várias unidades) e PDA17 (o mural leva o
> IP de quem abre o Início a terceiros). O PDA1 (XSS por SVG) foi corrigido
> no PHP pela U8 em 23/12/2026; o que ainda difere do app fica registrado em
> §6 de lá (junção da etapa 4, 24/12/2026).

#### N9. Assistente (IA)

Chamada direta por HTTPS a uma API externa; desligado por padrão; chave
cifrada; modelo numa lista fixa com preço; teto mensal; recusa texto com
marcas óbvias de dado sensível (formato de CPF, de Cartão Nacional de Saúde,
palavras de contexto assistencial); corta em 24 000 caracteres; registra em
`ia_uso` só função, modelo, tokens e custo, nunca o texto.

- **Falta:** tudo (serviço, filtro, teto atômico, registro, tela do admin); a
  tela de uso vem com o Meu espaço (MEU4).
- **Riscos:** o filtro só reconhece formato (manter o aviso e a política);
  lista de modelos e preços fixa no código (revisar com o dono); sem a mesma
  chave do app, a chave da API precisa ser digitada de novo; o log do Node não
  pode registrar o texto nem a resposta. Candidato a corte no D (§10, item 5).

#### N10. Layouts de documentos

Papel timbrado (`intra_layouts`), sanitizadores e editor. **Portado** no
piloto (API, motor em `packages/documentos`, telas, e2e, diferenciais). Falta
só a virada: tirar o endereço do PHP das URLs de imagem e da CSP (renomear
`LEGACY_URL` para `UPLOADS_URL`, §6, item 19) e congelar os gabaritos dos
diferenciais (`sanitizador.php84.json` já é o modelo). R31 e R68 foram
corrigidos nos dois lados em 09/12/2026.

#### N11. Instalador e migrações de banco

`install.php` (tela web que cria o banco, o admin e o `config.php`),
`Migrations` (`sql/migrations/*.sql` idempotentes, `schema_migrations`,
tolerância a "já existe"), tela de Atualizações de banco e aviso de pendência
no topo, `banco-local.php` para testes.

- **Já portado:** leitura do esquema no Drizzle (21 tabelas), conferida pelo
  `schema-confere.test.ts`.
- **Falta:** o dono do esquema depois da virada, que passa a ser só o app
  novo (§2, item 1). Proposta: um comando do Node que lê `sql/migrations`
  (as do PHP) e `sql/migrations/node/` (as do porte, que o PHP não enxerga;
  §2, item 1), com a mesma `schema_migrations` e o
  `split` conferido contra o do PHP por diferencial enquanto o PHP existe; a
  tela e o aviso; o instalador vira etapa do `provisionar.sh` (nunca uma rota
  pública).
- **Riscos:** tolerar "já existe" esconde divergência (rodar o
  `schema-confere` contra a estrutura da produção antes do D); as migrações
  020–022 podem estar pendentes na produção (aplicar e conferir antes); o
  Drizzle deixa de ser só leitura em quase todas as tabelas; as migrações
  que o PHP não tolera ficam na `node/` e rodam no D por este executor,
  depois do retrato da virada (§8.11).

#### N12. Cron e limpeza

`cron.php` pela linha de comando, com trava, roda a parte do núcleo (fila de
e-mail até 300, backup agendado, limpeza, retenção, sonda de exposição a cada
20 h, `cron.last_run_at`) e o cron de cada módulo num subprocesso. A limpeza
tem 9 alvos com prazo e piso (auditoria 365/90, notificações lidas 90/7, fila
60/7, testes de e-mail 30/1, tentativas de login 30/7, pedidos de
redefinição 7/1, histórico de documentos nunca/365, logs 60/7, restos de
backup 2/1), em lotes de 2 000, com simulação, e nunca apaga não lidas,
pendentes nem o último backup.

- **Já portado:** só o contrato `jobs` no `defineModule`.
- **Falta:** o agendador (§4.2), os jobs do núcleo e dos módulos, o registro
  da última execução e a tela de prazos.
- **Riscos:** desligar o timer do PHP e ligar o do Node no mesmo passo (§8.5);
  logs das rotinas sem dado pessoal e sem nada do canal; o histórico de
  documentos "nunca apagar" é prova de quem alterou (não mudar o padrão);
  portar os pisos como estão.

#### N13. Saúde do sistema (checkup e sonda de exposição)

Checkup somente leitura em 6 grupos (banco, PHP, pastas, segurança, rotinas,
backup), cada item com "o que fazer"; a sonda grava um arquivo-isca em cada
pasta sensível e tenta baixá-lo pela própria URL.

- **Já portado:** `/healthz`, `/healthz/pdf`, `/healthz/documentos`; o
  `smoke-test.sh` confere o servidor por fora.
- **Falta:** um checkup do Node para admins (banco, migrações, Redis, worker,
  fila, backup, disco, segredos, versão), reescrito para o VPS. A sonda vira o
  `smoke-test --raiz` diário (§8.5), porque com `ProtectSystem=strict` o Node
  não grava em `config/`.
- **Uso na virada:** o checkup do Node no ar antes de desligar o PHP ajuda a
  conferir fila, worker e backup.

#### N14. Scripts de operação e consultas de produção

`_cli.php` (recusa a web), `ambiente-testes.php` (banco com dados fictícios),
`anonimizar-copia.php` (anonimiza uma cópia da produção; apaga o canal de
denúncias e semeia só fictícios), `senhas-reenviar.php`,
`indicadores-recalcular.php`, `planejamento-recalcular.php`,
`vacinas-revisar.php`, `permissoes-revisar.php`, `layouts-css-filtrado.php` e
as consultas de `sql/consultas`.

- **Proposta, script a script:** rodar **antes** do D e arquivar os de
  revisão e correção (`senhas-reenviar`, `indicadores-recalcular`,
  `planejamento-recalcular`, `vacinas-revisar`, `permissoes-revisar`,
  `layouts-css-filtrado` e as consultas). `ambiente-testes` e
  `anonimizar-copia` continuam em PHP de linha de comando **na máquina da
  TI** enquanto o esquema for o do PHP. Como o esquema pode mudar já antes
  do D (migração que o PHP tolera) e livremente depois (§2, item 1), eles
  precisam ir para TS, ou acompanhar o esquema,
  antes da primeira mudança de esquema, com as mesmas marcas e a mesma
  guarda contra rodar na produção. Toda tabela própria do Node, e toda
  coluna nova ou alterada, entra na classificação do anonimizador no mesmo
  commit que a cria.
- **Os outros arquivos de `scripts/`** (o mapa completo está na §3.9):
  `_ambiente.php` vai junto com `ambiente-testes` e `anonimizar-copia`;
  `backup.php`, `restore.php` e `backup_verify.php` são do N7; `migrate.php`
  e `banco-local.php`, do N11; `imap_falso.py` fica como servidor de teste
  (N4); `test_contraste.php`, `test_visual.mjs` e `visual-ref/` mudam para o
  app (N8). `migrate_role_grants.php` converte os acessos por nível dos
  sistemas antigos (`user_module_access`, que nenhuma tela do PHP lê mais)
  em micropermissões: rodar com `--dry-run` antes do D para confirmar que
  não sobrou ninguém a converter e arquivar junto com `sql/legacy-migration`.
- **Testes em PHP fora do `webapp/`:** `tests/ambiente` (testes dos dois
  scripts acima, o atacante do anonimizador e o Moodle falso do staging)
  acompanha os scripts enquanto eles forem PHP; `tests/caracterizacao`
  (geradores dos goldens) fica no repositório para regerar os gabaritos
  (§7.4).
- **Riscos:** saída sem CPF, nome ou data (hoje só ids: manter); sem PHP no
  servidor estes scripts param lá (por isso a proposta acima).

#### N15. Entrada, bootstrap, layout e portal inicial

Roteamento por `m=`, troca de senha antes de qualquer rota, módulo desativado
= 404, sem permissão = 403, rotas públicas por módulo, duas raízes (código e
área pública), página de erro legível, cabeçalhos de segurança, layout
(topo, menu lateral, sino, menu do usuário, alternar tema, aviso de
migração), portal inicial com cartões, mural e cartão do Moodle.

- **Já portado:** a maior parte (`servidor.ts` com a árvore de contextos,
  `Shell.tsx`, `Inicio.tsx` no formato padrão, `Modulo.tsx`, páginas de erro,
  `nucleo/datas.ts`, `logSeguro.ts`).
- **Falta:** o portal com as opções da marca e o cartão do Moodle, o aviso de
  migração pendente, o tradutor das URLs antigas (§4.7, §8.7), tirar o
  endereço do PHP e os itens "externo" do menu.
- **Riscos:** todas as URLs antigas (favoritos, notificações, e-mails, QR das
  etiquetas, cópias públicas, rotas públicas dos módulos) precisam de destino
  testado; as regras de `uploads/` no Nginx continuam; depois da virada,
  bloquear `*.php` no Nginx; o canal de denúncias continua fora dos logs.

### 3.6 Detalhe de RH, Enfermagem e Meu espaço

O módulo RH tem 19 489 linhas em 150 arquivos, mais 505 em `assets/rh`. A
"área do funcionário" de verdade (férias, vacinas, denúncias, comunicados) é a
**Minha Área do RH**; o `modules/meu` é o **Meu espaço** (agenda, notas,
tarefas, pedidos entre colegas, e-mail e assistente pessoais). Nenhuma tabela
`rh_`, `enf_` ou `meu_` está no Drizzle nem nos privilégios do usuário do
banco do Node. Roteiros manuais: 51 casos de RH, 19 do Meu espaço e 32 da
Enfermagem. O mapa de rotas (`modules/rh/index.php`, 34 rotas, cada uma com um
gate) e o catálogo (`modules/rh/module.php`, 31 recursos, presets) são a lista
de verificação; várias rotas conferem a permissão por ação dentro do
controlador, e o porte repete esses gates ação por ação.

#### RH1. Base do módulo

Roteador interno com mapa rota → permissão e 403 antes de despachar; menu
filtrado; rotas públicas (`public_recruitment`, `privacy`, `complaint_track`);
abas do RH na Administração central (departamentos, cargos, acessos,
aniversariantes A4, catálogo de vacinas); adaptadores finos para o núcleo;
upload seguro (5 MB, extensões fechadas, MIME conferido, nome aleatório,
pastas públicas e privadas separadas); download autenticado por tipo, com
auditoria; limpeza (`cron/cleanup.php`).

- **Arquivos:** públicos em `uploads/rh/{employees,photos,announcements,rewards}`;
  privados em `STORAGE_PATH/uploads/rh/{documents,certificates,resumes,announcement_files,vaccines,complaints}`.
  O banco grava `storage/uploads/...` como **token**, não como caminho; o
  Node precisa ler as duas raízes (a nova e o resto antigo em `uploads/rh`)
  com as mesmas regras contra `..`.
- **Falta:** schema das 43 tabelas, upload e download privado no Node (o
  config só tem `UPLOADS_DIR`), `INSERT` em `notifications`, o worker, as abas
  da Administração, o menu em `defineModule` e o mapa das URLs antigas.
- **Riscos:** a limpeza de órfãos considerava só duas colunas como referência
  da pasta `documents`, e certificados de treinamento e anexos de advertência
  na mesma pasta **eram apagados depois de 24 h**: corrigido no PHP em
  12/12/2026 (U3, [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-12122026)). O
  porte da limpeza já nasce com a correção: todas as colunas de arquivo do
  RH (`Upload::COLUNAS_DE_ARQUIVO`) como referência e, na dúvida, não apagar
  (referência ilegível suspende a rodada); fotos de
  funcionário públicas por URL; avisos com HTML cru no PHP viram texto no
  React; páginas com CDN (empacotar).

#### RH2. Funcionários, acessos ao portal, setores, cargos e LGPD

Cadastro completo (dados pessoais, endereço com busca de CEP, cargo, setor,
contrato, conselho, ASO, foto), vencimentos automáticos de ASO e conselho,
acesso padrão ao portal (`EmployeeAccess::ensure`: login = CPF, senha inicial
pela regra do RH, troca obrigatória, preset "funcionario"), vínculo com conta
existente só quando é do portal com senha própria (L6), ficha funcional com
abas e impressão, CSV, anonimização do desligado, exclusão, sincronização de
login e setor, aba "Acessos dos funcionários" e reenvio em massa da senha
padrão (prévia, confirmação digitada, teto de 800, trava, transação, auditoria
só com ids). Departamentos e cargos.

- **Falta:** tudo, inclusive ampliar os privilégios do banco do Node em
  `users` e `permission_grants` (hoje mínimos) e a gravação de concessões
  (N2).
- **Riscos:** a anonimização gravava a linha inteira (com PII) na auditoria,
  e create/update/delete também, e o título do vencimento do conselho
  guardava o número: corrigido no PHP em 12/12/2026 (U2,
  [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-12122026)). O porte já nasce
  com a auditoria só com ids e nomes de campos (`{"campos": [...]}`), também
  na edição de vencimento, nas férias e nos pontos, e com a anonimização que
  tira o conselho e o número do vencimento e da agenda; a
  anonimização não limpa dependentes, agenda (nome e CID), pedidos, salário,
  advertências, assinaturas e elogios; o CPF de anonimização colide no
  `UNIQUE` (ids 5 e 1005); atestados com CID aparecem para quem tem só
  `employees.view`; o reenvio em massa precisa da mesma trava, da conferência
  "mudou desde a prévia", do teto e da ordem dos motivos; busca e lista
  devolvem CPF em JSON (restringir); a senha inicial aparece no aviso de
  sucesso; a busca de CEP é feita **pelo navegador** direto no ViaCEP
  (`fetch` em `views/employees/form.php`), o que a CSP do app barra (decidir:
  liberar só esse host no `connect-src`, consultar pelo servidor ou tirar a
  busca; o CEP sai para terceiro nos dois primeiros casos).
  `EmployeeAccess.php` (687 linhas) é o trecho mais arriscado do RH depois
  das denúncias e das vacinas.

#### RH3. Ficha funcional

Documentos e EPIs, atestados (CID, médico, CRM, arquivo; marca "afastado",
histórico e compromisso "Retorno de afastamento" na agenda), histórico
salarial, pontos e elogios, catálogo de treinamentos; sem tela: conclusão de
treinamento, advertências, dependentes e assinatura digital (sha256 + IP +
navegador).

- **Riscos:** o CID é copiado para o histórico e para a agenda (quem tem
  `schedules.view` vê); falha de upload ignorada em silêncio; rotas sem tela:
  decidir se portam com tela ou se abandonam (os dados ficam); a aba
  "Treinamentos" da ficha mostra documentos, não os registros de treinamento.

> **Etapa 6a (25/12/2026).** RH1 a RH3 (a parte (a) da etapa 6) portados,
> revisados em duas rodadas, verificados e fechados:
> [`porte-rh.md`](porte-rh.md) (§14 a §17: estado no servidor, nas telas, na
> publicação e na integração, revisões e conferência final; §18: velocidade
> do porte). Os riscos desta seção ficaram assim: o CID não aparece no
> histórico nem na agenda para quem não tem `certificates.view` (XR29; a
> migração do D tira o CID que o PHP já copiou, e ela entra na lista da
> §8.1 na etapa 11); a falha de envio é erro e nada é gravado (XR5); as
> rotas sem tela continuam sem tela (DR3) e a aba Treinamentos da ficha
> continua mostrando os documentos (DR4). O PDR1 (o RH toma a conta de um
> administrador no PHP em produção) é urgente, mas por decisão do dono de
> 24/12/2026 fica no PHP até a virada (§2, item 3); no app, o vínculo e a
> senha padrão só valem para "conta comum" (DR19). As
> partes (b) e (c) acrescentam requisitos ao mesmo documento (§12 de lá:
> rotina, anonimização, valor inativo de vaga, comunicado e pesquisa, tipos
> de download, abas e menu). Na junção ao principal, os arquivos que outras
> frentes também mexem são o menu e as rotas da web (`menus.ts`,
> `main.tsx`, `paineis.tsx`), o catálogo de permissões (bloco `rh`), o
> registro de módulos, `config.ts`, `.env.example`, o
> `webapp.env.modelo`, o arquivo de privilégios do banco, o `checkup.ts` e
> quatro serviços do núcleo (contas, endereços de e-mail, tarefas e perfis
> de arquivo).

#### RH4. Vencimentos, conselho regional e e-mail do RH

Vencimentos por funcionário com histórico de renovação, sincronizados com a
agenda; lista, edição, exclusão, CSV. Rotina horária: aviso por notificação e
e-mail a quem tem `expirations.edit`, uma vez na janela prévia e uma vez
vencido (`notified_at`, `notified_expired_at`); aviso do conselho que vence em
30 dias. E-mail "Alerta de Vencimento" hoje **síncrono, fora da fila**.

- **Riscos:** conselho avisado em dobro e divergente (cadastro e rotina); o
  aviso de conselho usa o mesmo título para todos e só o primeiro do dia
  chega; a rotina imprime nomes no journal (no Node, só ids); no porte, usar a
  fila; **na virada, respeitar as marcas já gravadas** para não avisar de novo.
  Um título de vencimento acima de uns 170 caracteres estourava o título do
  aviso e a rotina do PHP parava, sem marcar nada e repetindo o e-mail de
  hora em hora: corrigido no PHP em 23/12/2026 (U6, conferência final,
  [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026)),
  que corta pelo `Notifications::caber()`; o porte tem de cortar igual (o
  `notificar()` recusa título longo, XN17).

#### RH5. Férias

Cadastro pelo RH, pedido pelo portal (validações, transação com
`rh_requests`), aprovação e recusa com aviso, bloqueio na agenda
(`Ferias: <nome> [vac:<id>]`), período aquisitivo por meses de calendário
(D1).

- **Riscos:** excluir férias apaga da agenda bloqueios de **outras** férias
  (`LIKE` sem os colchetes); a ligação férias–agenda depende do texto do
  título (no porte, coluna de referência, por migração normal: antes do D
  se o PHP tolerar, senão no D; §2, item 1); duas tabelas coerentes na
  mesma transação.

#### RH6. Escalas de plantão e agenda

Escalas por setor e semana, conflito recusado, troca pedida e aprovada, visão
e impressão mensais, agenda do RH (FullCalendar) com o que outros fluxos
gravam.

- **Riscos:** pedido de troca sem conferir se o plantão é de quem pede; a
  agenda mostra CID e nomes; modelos de turno só por SQL; datas com
  `strtotime` (no Node, fuso de São Paulo e as regras D10 e D11).

#### RH7. Vacinação dos funcionários

Catálogo (doses, calendário, intervalos, reforço, validade, sorologia), motor
de situação por funcionário (`Vaccine::evaluate`, 670 linhas, já com V1, V2,
V7–V10, V13, V14, D2 e D6), registro de doses, validação de comprovantes,
pedidos de regularização, envio do comprovante pela Minha Área, rotina horária
que avisa e abre renovação automática (e-mail pela fila).

- **Para conferir:** golden `tests/caracterizacao/golden/vacina.json`, as 11
  saídas do V10 em `excecoes.json` e as regressões do PHP. V3 e V6 entram só
  no porte.
- **Riscos:** qualquer diferença muda quem é cobrado (paridade com o golden
  antes do D); custo da rotina cresce com funcionários × vacinas; e-mail e
  notificação com nome + vacina (revisar o corpo); **na virada, respeitar
  `alert_notified_at`, `expired_notified_at` e os pedidos abertos**.

#### RH8. Canal de denúncias anônimo

Abertura pela Minha Área (funcionário logado, `complaints.create`),
protocolo e chave mostrados uma vez (só o sha256 da chave é gravado),
acompanhamento público sem login, apuração pela comissão (preset "comissao"
fora do "rh"). **Anonimato estrutural:** `rh_complaints` e as mensagens do
denunciante sem `user_id`, `employee_id` nem IP; nenhuma ação do denunciante
audita; horas truncadas (abertura, mensagens, notificações; `updated_at`
igual a `created_at`); anexo renomeado (`anexo.<ext>`, nome físico aleatório,
mtime truncado); falhas do acompanhamento contadas num cookie do navegador e
só as falhas em `login_attempts` como `denuncia@<ip>` por 15 min; nenhum
e-mail.

- **Já portado:** o contexto sem rastro (`contextos/semRastro.ts`: sem log,
  apaga cookie, IP, user-agent e referer, tira `Set-Cookie`, 404 próprio), o
  registro `rotasSemRastro` e o `location ^~ /app/api/sem-rastro` sem log.
- **Falta e decisões de desenho (antes de portar):**
  - como só funcionário abre denúncia **sem gravar quem abriu**: proposta, um
    bilhete de uso único emitido no contexto autenticado, guardado no Redis
    sem vínculo com o usuário, com prazo curto, gasto no contexto sem
    rastro;
  - o recibo sai **na própria resposta do POST**, nunca pela sessão (no PHP,
    a sessão com `user_id` guarda o recibo até a tela ler);
  - o limite de corpo do `location` sem rastro (1 MB) contra o anexo de até
    5 MB: ajustar, com o 413 ainda fora do error log;
  - contar falhas por IP é guardar IP: decidir e registrar a divergência;
  - admin global lê denúncias mesmo fora da comissão (exceção para
    `complaints.*`? §10, item 22);
  - as telas do canal (`/app/...`) precisam de `location` próprio sem
    `access_log` e com `error_log /dev/null`, porque o `/app/` comum grava IP,
    caminho e hora, e o contexto estático do Node loga o caminho;
  - o service worker do app (PWA) não pode guardar as telas nem as respostas
    do canal no cache do navegador, e protocolo e chave nunca vão na URL (no
    PHP o acompanhamento já é por POST): num computador de setor usado por
    várias pessoas, o recibo ou a conversa ficariam para o próximo;
  - **as notificações da comissão só pela tarefa da hora cheia** (decisão da
    revisão 2 do núcleo, achado seg2-01; `porte-nucleo.md` §4.7 e XN29): o
    `notificar` do núcleo recusa notificação do canal, e a gravação é a
    `notificarCanalDaHora`, que aceita só uma hora já encerrada e grava com
    `created_at` = a hora cheia. Gravada na hora da denúncia, a linha deixava
    um buraco no `AUTO_INCREMENT` de `notifications` entre as notificações
    comuns da mesma pessoa e situava a denúncia em segundos. A tarefa do RH
    que avisa a comissão lê as denúncias da hora encerrada (a hora já
    truncada) e chama essa gravação — sem guardar no Redis ou no worker
    nada que ligue a denúncia ao minuto.
- **Revisão de segurança própria** antes da virada, repetindo as sondas de
  `deploy/vps` (access log, error log com 413 e 502 provocados) contra as
  rotas novas. O backup contém as denúncias: protegê-lo.

#### RH9. Minha Área, solicitações ao RH e brindes

Portal do funcionário (abas Início, Férias, Solicitações, Comunicados,
Pesquisas, Brindes, Vacinas, Denúncias), solicitações respondidas pelo RH,
brindes com estoque e resgate por pontos. É a principal tela do perfil
"funcionario".

- **Riscos:** resgate sem trava nem transação (saldo e estoque estouram em
  pedidos simultâneos); quem não tem vínculo com funcionário não pode cair em
  laço de redirecionamento; o formulário de denúncia envia para o contexto
  sem rastro, nunca para a API autenticada.

#### RH10. Comunicados e pesquisas

Comunicados em HTML sanitizado, capa, anexo, público por setor, leitura
registrada, notificação e e-mail pela fila ao publicar. Pesquisas com 8 tipos
de pergunta, anônimas ou identificadas, resposta única, estatísticas.

- **Riscos:** a pesquisa "anônima" era identificável (resposta e
  participação no mesmo segundo, números em ordem de chegada, e o salto do
  contador da tabela): corrigido no PHP em 12/12/2026 (U4,
  [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-12122026)). O porte já nasce
  com a correção: na anônima, a resposta com a data fixa da pesquisa e
  número aleatório abaixo do contador (que fica em 2^41, migração 023), a
  participação só com o dia, e a resposta identificada nunca vizinha de uma
  anônima na sequência (ou uma tabela separada para as anônimas); o corpo do comunicado depende inteiramente do sanitizador (usar o
  mesmo, já conferido); publicar para o hospital inteiro gera muitas linhas de
  uma vez (medir no worker). O componente de perguntas serve também ao Meu
  espaço.

#### RH11. Recrutamento, vagas públicas, banco de talentos e privacidade

Vagas com etapas e kanban; candidatura pública com isca, tempo mínimo, 3 por
hora por IP, aceite LGPD com hora e IP, CPF validado, currículo; acompanhamento
e exclusão pelo token; banco de talentos com CSV; política de privacidade.

- **Riscos:** CSV do banco de talentos sem neutralizar fórmulas, com campos
  vindos de formulário público (neutralizar no app); CDN nas páginas
  públicas; o limite por IP depende da cadeia de proxies do Nginx novo; excluir
  pelo token não apaga as linhas de controle de envio (IP + e-mail). No app,
  `public_recruitment` e `privacy` vão para `rotasPublicas`, `complaint_track`
  para `rotasSemRastro`.

#### RH12. Onboarding e offboarding

Modelos de checklist por setor, atribuição, marcar itens, progresso. Riscos:
a atribuição lista desligados; não há edição de modelo (decisão de produto).

#### RH13. Aniversariantes (cartaz A4 e aviso diário)

Lista do mês, cartaz A4 no papel timbrado em modo visual ou avançado (HTML e
CSS próprios com marcadores), configuração em `settings` `rh.birthdays.*`,
rotina diária que avisa quem tem `birthdays.view`.

- **Riscos:** a rotina imprime nomes no journal; o modo avançado aceita HTML e
  CSS do admin (mesmo sanitizador e filtro); idade e foto no cartaz devem
  continuar desligáveis.

> **Etapa 6c (26/12/2026).** RH8 e RH10 a RH13 (a parte (c) da etapa 6)
> portados, revisados em duas rodadas, verificados e fechados:
> [`porte-rh-parte-c.md`](porte-rh-parte-c.md) (§14 a §21: servidor, telas,
> publicação, integração, revisões e conferência final; §22: velocidade do
> porte). As decisões de desenho do RH8 ficaram assim: o bilhete de uso
> único é assinado com chave que só existe na memória do processo (nada no
> Redis), com a cota por conta e o teto global também na memória (DR201); o
> recibo sai só na resposta do POST (DR202); as falhas do acompanhamento são
> contadas pelo HMAC do endereço com sal que gira na memória, sem IP em
> claro (DR203); o administrador global lê o canal como no PHP, com a opção
> `RH_CANAL_ADMIN_GLOBAL=nao` (DR204, §10 item 22); as telas do canal, o
> pedido do bilhete e as rotas da comissão ficam fora do access log e do
> error log, e o service worker não guarda nada do canal; as notificações da
> comissão saem só do passo `canal` da `rh-rotina`, com a hora cheia
> (DR219). Os arquivos do app que as telas do canal carregam ainda ficam no
> log (DR221): fechar na etapa 11, antes de o canal ir para o app. Dos
> riscos de RH10 a RH13: a pesquisa anônima nasce com a U4 (DR207); o CSV do
> banco de talentos neutraliza fórmulas e audita a exportação (DR216); as
> páginas públicas e o kanban não usam CDN; excluir pelo token apaga também
> o IP e o e-mail dos envios; a atribuição de checklist não lista
> desligados; a rotina de aniversários só escreve contagens (PDR224). Na
> junção, os arquivos comuns que esta parte toca estão na §12 de lá.

#### RH14. Dashboard, busca global e notificações do RH

Contadores, gráficos, próximos vencimentos, aniversariantes, alertas de
vacina, guardados em cache de arquivo por 5 min (no Node, Redis); busca
global em JSON.

- **Riscos:** a busca devolve CPF ao navegador (limitar campos); os blocos por
  permissão ficam fora do cache comum.

> **Etapa 6d (26/12/2026).** RH9 (sem as abas da parte c) e RH14 portados,
> ramo `migracao/etapa6d-rh`
> ([`porte-rh-parte-d.md`](porte-rh-parte-d.md), RHD1 a RHD58). Os riscos
> acima, no app: o resgate trava o funcionário e o brinde e confere saldo e
> estoque na mesma transação (DR306, teste de corrida com duas conexões); a
> entrada do RH sem item de menu nem vínculo vai ao Início, sem laço (DR304,
> DR305); a busca vai no corpo de um POST, sem CPF nem e-mail no JSON nem
> como critério de fragmento (DR309), e não acha a agenda pelo CID (XR323);
> o painel guarda no Redis só os blocos comuns, os blocos por permissão têm
> chave própria (DR308), com um cálculo por chave no processo (XRI301) e o
> bloco de vacinas nas vagas das leituras pesadas (DR323); as notificações
> do RH são o sino do núcleo. O que a junção com a parte (c) acrescenta (as
> abas Comunicados, Pesquisas e Denúncias, os blocos de vagas, candidatos,
> aniversariantes e denúncias, o grupo "Candidatos" da busca e os destinos
> do tradutor) está no §12 daquele documento.

#### ENF. Enfermagem: busca fonada da CCIH

Substitui a planilha da vigilância pós-alta de infecção de sítio cirúrgico:
uma linha por cirurgia, vigilância de 30 dias (90 com prótese), tentativas de
ligação, questionário dos 30 dias, retornos de 60/90, classificação pela CCIH,
status e alerta calculados na hora da tela (já com C1, C4, C6–C13),
indicadores mensais, importação por CSV, listas de procedimentos e médicos.

- **Para conferir:** goldens `enf_alerta.json`, `enfermagem.json` e
  `excecoes.json`; D3–D5, D7, D8 e C5 entram só no porte; C14 em aberto.
- **Sensível:** dado de saúde (paciente, celular, procedimento, sintomas,
  classificação de infecção).
- **Riscos:** nenhuma ação audita (no app, auditar só com ids, sem nome de
  paciente); painel e lista carregam **todas** as cirurgias e tentativas a
  cada abertura (filtrar pela janela de vigilância); a busca por nome vai na
  URL (Nginx e Node não podem gravar a query string); excluir cirurgia apaga
  as tentativas sem segunda confirmação.

> **Etapa 5 (23/12/2026).** ENF portado, revisado em duas rodadas,
> verificado e fechado: [`porte-enfermagem.md`](porte-enfermagem.md) (§13 a
> §19: estado final, medições, revisões e conferência final; §20:
> velocidade do porte). Os quatro riscos acima saíram no app: auditoria só
> com ids (XE1), painel e lista na janela de vigilância de 180 dias (XE2,
> PE1), busca no corpo de um POST e fora da URL (XE3) e exclusão com
> "EXCLUIR" digitado (XE4). Antes do D: o `client_max_body_size` de 6 MiB só
> na rota da importação (feito na etapa 11, [`virada.md`](virada.md) V18; os GRANT das `enf_*` já estão em
> `webapp-privilegios.txt`), o roteiro
> [`roteiro-enfermagem.md`](roteiro-enfermagem.md) no lugar do
> `docs/roteiro-de-testes/enfermagem.md` e, se a base da produção passar de
> uns 25 mil cirurgias, o `memory_limit` do PHP (PDE15). Desde 23/12/2026 não
> há prazo de retorno ao PHP (§2, item 1): o `memory_limit` vale para o PHP
> até o D e para a contingência R2 sobre o retrato da virada, até a manhã de
> D+1 (§8.12).
> Decisões abertas para o dono: PE1 a PE9 e PDE8, PDE11, PDE12 e C14 (§4 e
> §6 de lá); no PHP em produção, PDE9 (nome do paciente no título da aba) e
> PDE16 (percentual do relatório no PHP 8.4).

#### MEU1. Hoje, agenda, notas e tarefas

Organização pessoal de cada pessoa logada; toda consulta e toda escrita filtra
por `user_id` no WHERE (nem o admin vê o de outra pessoa). Riscos: o lembrete
aparece na tela e **nunca dispara** (implementar no worker ou tirar da tela,
decisão); testar toda rota com dois usuários; fuso de São Paulo.

#### MEU2. Solicitações e formulários entre pessoas

Pedidos entre colegas (aceitar vira tarefa, recusar, concluir, cancelar) e
formulários próprios com os 8 tipos de campo das pesquisas do RH. Riscos: o
escopo real vem só do WHERE "sou uma das pontas" (as chaves são de todos);
tarefa e pedido coerentes em transação; travar a edição de formulário já
respondido.

#### MEU3. Caixa de e-mail pessoal (IMAP e SMTP)

Cada pessoa configura a própria caixa (TLS obrigatório), com trava contra
SSRF (todos os IPs resolvidos precisam ser públicos, ao salvar e ao enviar). A
**senha não é gravada no banco**: é digitada uma vez por sessão e guardada só
na sessão; responder sai pelo SMTP da própria pessoa.

- **Riscos:** no Node a sessão fica no Redis, que persiste em disco: cifrar a
  senha na sessão com chave fora do Redis, ou guardar só na memória do
  processo; conectar ao IP já conferido (o DNS pode mudar entre conferir e
  conectar); usar biblioteca IMAP madura com os mesmos limites; a senha nunca
  em mensagem de erro; bloquear imagens remotas no HTML. Exige saída de rede
  para qualquer host público (§10, item 12). Candidato a corte no D.

#### MEU4. Assistente

Três funções sobre os dados da própria pessoa, com o texto exato mostrado
antes de sair, aviso e auditoria quando há marca sensível, teto mensal e
registro em `ia_uso`. O menu só mostra o item quando o assistente está
ligado: o app precisa de menu que consulte a configuração, não só a
permissão. Riscos: teto e registro atômicos; saída HTTPS liberada para a API.

> **Etapa 8 (27/12/2026).** MEU1 a MEU4 e o N9 portados, revisados em duas
> rodadas, verificados e fechados: [`porte-meu-espaco.md`](porte-meu-espaco.md)
> (§13 a §19: servidor, telas, publicação preparada, revisões e conferência
> final; §20: velocidade do porte). Dos riscos acima: toda rota filtra pela
> pessoa no WHERE e é testada com duas pessoas (nem o administrador global
> vê o de outra); o lembrete vira aviso no sino pela tarefa `meu-lembretes`
> (DMS1, aprovado pelo dono em 27/12/2026, §10 item 21); o pedido aceito e
> a tarefa nascem na mesma transação, e o formulário já respondido fica
> congelado na mesma trava do envio (PDMS6 fica no PHP); a caixa de e-mail
> conecta no IP já conferido, com a senha só na sessão, cifrada com chave fora do Redis
> (DMS3, DMS4), e o HTML sai sem imagens remotas; o Assistente nasce
> desligado, com modelos e preços só da configuração (nenhum nome de modelo
> no repositório: na virada, copiar a lista de `core/src/Assistente.php`,
> função `modelos()`) e o teto e o registro atômicos sob `GET_LOCK` (DMS6,
> DMS8); o menu consulta a configuração. E-mail pessoal e Assistente estão
> atrás de interruptores (DMS2): o corte do §10, item 5, é só desligar.
> DMS1, DMS2 e DMS6 foram aprovadas pelo dono em 27/12/2026 (§10, itens 5 e
> 21); DMS3, DMS4, DMS8 e DMS11 seguem como padrão aplicado, à espera do
> dono (§10, itens 12 e 28).

### 3.7 Detalhe de Documentos, Intranet e Planejamento

Valem para todos: (1) mapa de redirecionamento de todos os endereços
`index.php?m=documentos|intranet|planejamento`; (2) notificações já gravadas
com links antigos (Documentos relativo, Planejamento absoluto) traduzidas na
hora de mostrar; (3) o aviso de vencimento roda no Node antes do D; (4) o
usuário do banco do Node ganha escrita em `doc_indicator_*` e `plan_*` e
`INSERT` em `notifications` com link; (5) a ponte de sessão deixa de ser
necessária; (6) o bloco do Nginx do canal de denúncias, no mesmo arquivo que
recebe o mapa da virada, não é tocado.

#### DOC1. Documentos parte 1 (portada)

Portada e publicada em 11/12/2026 ([`porte-documentos.md`](porte-documentos.md)).
Falta para a virada única: o mapa 301 dos endereços antigos
([§5.3](porte-documentos.md#53-links-antigos)), que agora entra no tradutor
único; os itens de menu "externo" (Dashboard, Indicadores, Planos de Ação)
virarem rotas internas; a entrada do módulo (no PHP é o Dashboard; o app manda
para os controlados); as correções dos PD de paridade (§2, item 3); a medição
no VPS; `@fastify/busboy` 3.2.7 a partir de 16/12/2026; e desfazer o que só
existia pela convivência (grupo compartilhado, privilégios pensados para dois
escritores, divergência X1). Logs legados de `modules/documentos/logs` podem
ter títulos e trechos digitados: arquivar e apagar na limpeza.

#### DOC2. Indicadores

Página única com filtros, cartões (na meta, tolerância, fora, sem dados),
gráficos e tabela por categoria com sparkline e tendência; cadastro com
variáveis dinâmicas, fórmula, meta, direção, tolerância, benchmark, setor no
escopo; visualização com estatística descritiva, tendência, comparação, % na
meta, histograma; exportação CSV/JSON; `api/indicator-data`. Escopo de setor
em tudo.

- **Falta:** schema de `doc_indicator_variables`, `doc_indicator_data` e
  `doc_indicator_data_values`, contratos, rotas, telas, biblioteca de
  gráficos empacotada (o PHP usa Chart.js de CDN, barrado pela CSP), porte do
  `analysis.php`, exportação.
- **Riscos:** listas de categorias e acreditações ignoram o escopo; tipos
  `weekly`, `quarterly`, `semester` aparecem mas não salvam; meta e
  tolerância ainda leem "1.000" como 1 (DP-25); lista para em 500 sem
  paginação e carrega séries inteiras (memória no Node); remover variável
  apaga valores em cascata sem confirmação; **não há golden para a análise
  estatística** (fazer um diferencial antes de desligar o PHP).

#### DOC3. Motor de fórmulas

Avaliador seguro sem `eval` (tokenização, shunting-yard, RPN), vírgula como
decimal entre dígitos, recusa de número ambíguo, mensagens exatas,
conferência de NAN/INF a cada passo; o par `formula.php` ↔ `formula.js` já
conferido em 22 421 expressões. **Um módulo TS só** em `packages/shared`,
partindo do `formula.js`, conferido contra o golden `formula.json` (197
casos) e `excecoes.json`. Antes do D, rodar a revisão das fórmulas gravadas
que a validação nova recusa.

#### DOC4. Lançamentos

Lança ou corrige o valor de uma data (fórmula, soma das variáveis ou valor
direto), leitura F7, upsert por (indicador, data) em transação, remoção
lógica.

- **Riscos:** a chave única inclui linhas removidas: remover e lançar de novo
  a mesma data dá "Erro ao salvar dados." (corrigir no app, decisão do dono
  sobre a forma; se a forma mudar o índice, migração normal, §2, item 1);
  data validada só com `strtotime`; mensal com campo de data
  diária; arredondamentos diferentes entre o valor e as variáveis.

#### DOC5. Importação CSV de lançamentos

CSV com `;`, acha as colunas por nome, calcula e faz upsert linha a linha.
Riscos: o BOM não é removido (o CSV exportado pelo próprio sistema não
importa de volta); Latin-1 não casa rótulos acentuados; sem teto de linhas
nem de tempo; mensagem do banco exposta ao usuário. No Node: ler em fluxo,
com teto, tirar o BOM e detectar a codificação (divergência a registrar).

#### DOC6. Modelos de indicador

Catálogo fixo de 34 indicadores hospitalares prontos; "Usar" abre o cadastro
preenchido. No app: catálogo como dado em `packages/shared` e galeria; as
fórmulas dos modelos passam na validação nova.

#### DOC7. Planos de ação (PDCA)

Ações corretivas, preventivas ou de melhoria ligadas a um indicador do
escopo, com status, verificação de eficácia e troca do indicador vinculado.

- **Riscos:** o **XSS armazenado do PHP** (o aviso de vínculo juntava o nome
  do indicador sem escapar e saía como HTML, sem CSP; a categoria escapava do
  atributo do gráfico; o código da variável saía cru na importação e no
  testador de fórmula) foi corrigido no PHP em 12/12/2026 (U5,
  [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-12122026)). O porte já nasce
  com a correção: aviso como texto, nada de HTML montado com dado do usuário
  (`dangerouslySetInnerHTML`), rótulos de gráfico como dado e não como
  atributo; não há edição nem exclusão de ação
  (embora a permissão exista); a troca de status filtra pelo setor em foco.

#### DOC8. Dashboard e Conformidade

Página inicial do módulo no PHP: KPIs de documentos, indicadores e planos,
listas de vencendo e vencidos, notificações recentes e a seção Conformidade.
`reports` só redireciona. No app, vira a entrada `/app/documentos`, com o
mesmo foco de setor da parte 1. Riscos: até 500 indicadores e séries inteiras
na conformidade (memória); janela de "vencendo" fixa em 30 dias contra o
`notify_days_before` da rotina (números diferentes para o mesmo documento).

#### DOC9. Rotina de vencimento e e-mails

Para documentos controlados com validade entre hoje e hoje +
`notify_days_before`: notificação e e-mail por documento e por gestor, a cada
24 h; vencidos só às segundas, a cada 7 dias. Gestores = usuários ativos com
`documents.approve`, de todas as unidades e setores. Dedupe pelo texto
`[doc_id=N]` na mensagem. E-mail síncrono hoje.

- **No Node:** job no agendador, e-mail pela fila, `INSERT` em
  `notifications`; manter o marcador `[doc_id=N]` para não duplicar avisos no
  dia da virada; link no formato antigo, que o tradutor leva à rota nova (a
  etapa 2 grava assim; deixou de ser obrigatório, §4.3); link absoluto com
  `APP_URL` no e-mail; fuso de São Paulo.
- **Riscos:** sem o porte, os avisos param no D; os gestores recebem títulos
  de documentos de setores que não veem (vazamento entre setores: decidir).
  Um título de documento longo fazia o aviso estourar a coluna e a rotina do
  PHP **parava**, deixando os documentos seguintes sem aviso (PDI4):
  corrigido no PHP em 23/12/2026 (U6, [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026)). O PHP corta
  o título pela mesma régua do app (`tituloDaNotificacao`, XI11) e segue
  depois de uma falha, avisando o `cron.php`; o app segue e termina a tarefa
  como `ok` com "Falhas: N" (decidir se o registro da tarefa marca falha).
  **Feito na junção da etapa 2 (24/12/2026):** o caso XI11 de
  `documentos-vencimentos.test.ts` passou a comparar PHP e Node, que gravam o
  mesmo título e avisam todos os gestores; os dois diferenciais da rotina
  rodaram de novo em PHP 8.3 e 8.4.

> **Etapa 2 (23/12/2026).** DOC2 a DOC9 portados no branch
> `migracao/etapa2-documentos-parte2` (juntado ao principal em 24/12/2026): o módulo
> Documentos está inteiro no app, com o Dashboard e a Conformidade como
> entrada `/documentos`, os itens do menu como rotas internas (o que faltava
> do DOC1, fora o mapa 301 da virada), o motor de fórmulas único em
> `packages/shared`, a importação com tetos e BOM/Latin-1, os planos de ação
> e a rotina de vencimento como a tarefa `documentos-vencimentos` do
> agendador (de hora em hora, executor único). Os riscos acima: categorias e
> acreditações no escopo (XI9); periodicidades legadas preservadas (XI5);
> DP-25 corrigido no app com a leitura F7 (XI23); lista com teto de 500 e
> aviso, séries com teto; remover variável pede confirmação (XI6); diferencial
> da análise contra o `analysis.php`; relançar uma data removida reaproveita
> a linha (XI24); os avisos a gestores de todos os setores continuam como no
> PHP até o dono decidir (§10, item 24). Detalhe, padrões a confirmar e
> defeitos do PHP achados: [`porte-documentos-parte2.md`](porte-documentos-parte2.md)
> (§5, §6 e §20).

#### INT. Intranet (portada no piloto)

Fechada em 09/12/2026 ([`piloto-intranet.md`](piloto-intranet.md)). Falta o
mapa do [§3.6](piloto-intranet.md#36-convivência-com-o-php-e-links-antigos)
dentro do tradutor único (o link público antigo
`page=public&token=...` redireciona para sempre), tirar o PHP, os itens
abertos do §11 do piloto e o menu da Administração sem "Configuração dos
módulos". O token público vai na query string: o log de acesso do Nginx não
pode gravá-la (já é assim). Não portar o código morto de `pages/layouts.php`.

#### PLA1. Planejamento: base e Painel

Manifesto com 5 recursos e 4 presets, helpers comuns, API JSON com escrita só
por POST com CSRF; Painel com contagens e pendências. Risco: "Meus cartões
pendentes" não confere a privacidade do quadro.

#### PLA2. Planos de trabalho (árvore 5W2H, progresso, Gantt, impressão)

Planos com árvore objetivo → meta → ação → tarefa (até 4 níveis), campos 5W2H,
progresso recalculado (P3–P5), abas Árvore, Tabela e Gantt, impressão no
papel timbrado. Conferir com o golden `planejamento.json` (27 casos); P2 só no
porte; decisão pendente DP-26. Antes do D, rodar o recálculo do progresso.
Planos não têm privacidade (todo mundo com `plans.view` vê todos). A
notificação grava link absoluto do PHP.

#### PLA3. Quadros Kanban/Scrum

Quadros públicos ou privados, membros, colunas com WIP, cartões arrastáveis
com checklist, comentários e vínculo com ação de plano. Riscos: a privacidade
precisa valer em todas as rotas; concorrência no `sort_order`; exclusão
física em cascata; arrastar acessível no React.

#### PLA4. Diagramas, fluxogramas e mapas de processo

Editor visual próprio (1 560 linhas de JS), JSON v1 validado, versões até
2 MB, miniatura SVG gerada no servidor, histórico com restaurar, exportação
SVG/JSON/PNG, impressão paisagem.

- **Riscos:** reescrever ou embutir o editor sob a CSP; um só código de
  geometria para servidor e navegador; corpo de 2 MB passa do limite padrão do
  Fastify (teto próprio); a miniatura vai crua no HTML da lista (regerar ou
  sanitizar); manter o filtro de links dos nós; a impressão usa script inline
  (barrado pela CSP).

#### PLA5. Modelos predefinidos

Modelos de plano, quadro e diagrama editáveis; os embutidos não podem ser
excluídos. As normalizações precisam ser iguais às do PHP.

> **Etapa 9 (23/12/2026).** PLA1 a PLA5 portados, revisados em duas rodadas,
> verificados e fechados: [`porte-planejamento.md`](porte-planejamento.md)
> (§16 a §20: estado final, medições, revisões e conferência final; §21:
> velocidade do porte). Antes do D, o recálculo do progresso (PLA2) roda uma
> vez, prévia e `--aplicar`, pelo comando do Node
> (`dist/planejamento-recalcular.js`) ou pelo script do PHP, que dão o mesmo
> resultado (§20.3 de lá); depois do D, só o do Node (sem prazo de retorno,
> §2, item 1). Na junção ao principal, o responsável e os membros que ficaram
> inativos deixaram de ser apagados ao salvar (XPL38, §10, item 5).
> Decisões abertas para o dono: D1 a D4 e D8 a D10 (§4 de lá).

### 3.8 Detalhe de Manutenção e Comunicação

Na virada única é preciso manter funcionando as URLs PHP antigas impressas em
etiquetas e adesivos QR, gravadas em notificações e coladas em links já
distribuídos.

#### MAN1. Base do módulo

Adaptador do núcleo (CSRF com auditoria de recusa, flash, upload, `mail()`,
auditoria, `usersWith`, paginação, datas D1/D9/D11, número de OS), roteador
com 3 páginas públicas, 19 recursos e 5 presets, notificações do módulo (que
**criam** avisos ao serem abertas), busca global, exportação CSV e impressão,
setores e categorias na Administração central.

- **Riscos:** links antigos em `notifications.link`; ao trocar `mail()` pela
  fila, alertas que talvez nunca chegaram no VPS passam a chegar (um por
  usuário por alerta: avisar e decidir o volume); CSV sem proteção contra
  fórmula (e escape diferente do `csv.ts` de Documentos); GET com efeito
  colateral (não repetir); a fonte do catálogo deixa de ser o `module.php`.
  O GET de `pages/notifications.php` grava, para quem abre, os avisos
  "Manutenção Atrasada" (plano ativo com data vencida) e "Estoque Baixo", um
  por dia: o estoque baixo a rotina também gera, mas o aviso de plano
  atrasado **só existe ali** (a rotina abre a OS, não avisa). Sem repetir o
  GET, decidir: o aviso passa para a rotina, vira só um destaque na tela,
  sem gravar, ou sai.

#### MAN2. Equipamentos, código de 12 dígitos e etiquetas

CRUD de equipamentos, código único com dígito Luhn, busca por código (leitor
USB ou QR), histórico com custo, tempo parado e MTBF, etiquetas SVG com
Code 128 C e QR (gerador próprio em PHP puro).

- **Riscos:** **as etiquetas QR já coladas apontam para a URL PHP absoluta**
  (`page=equipment&action=lookup&code=...`): o tradutor responde para sempre;
  gerador de QR e Code 128 em TS conferido contra a saída do PHP; atribuição
  de código em lotes (teto por execução).

#### MAN3. Ordens de serviço e páginas públicas

OS interna com status, tempos, mão de obra, foto, peças (baixa e devolução no
estoque), assinatura em canvas, link anônimo; páginas públicas sem login: QR
do local (limpeza ou manutenção), consulta anônima e rastreamento.

- **Riscos:** adesivos QR dos locais e links anônimos já entregues (o
  tradutor responde para sempre, §8.7); formulário público sem CSRF, sem limite de
  taxa e com upload de 5 MB (no app, `rotasPublicas` com limite de taxa e
  teto); rastreamento mostra nomes publicamente e nenhum código gera o token
  (decidir se sai); peças sem transação; excluir OS não devolve as peças;
  fotos de áreas assistenciais podem mostrar pacientes e ficam em pasta
  pública (no app, servir com login). Não é o canal de denúncias: não usar o
  contexto sem rastro. Editar a OS apagava o equipamento que não estava
  ativo e o responsável sem permissão, e editar o local QR apagava o setor
  inativo (PDM1): corrigido no PHP em 23/12/2026 (U7,
  [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026)); o porte já nasce com a correção (XM10). As OS
  que perderam o vínculo antes da correção ficam na consulta
  `manutencao-vinculos-perdidos-producao.sql` (bloco 2): só a OS de plano
  preventivo editada uma vez tem o equipamento religado pelo script; o resto,
  a manutenção confere à mão antes da virada.

#### MAN4. Preventivas, calibração, calendário e rotina

Planos preventivos com reivindicação atômica no botão Executar, calibração
(RDC ANVISA 02/2010), calendário, rotina horária com 5 tarefas (OS dos planos
vencidos, alertas de calibração, estoque baixo, limpeza das notificações
lidas, códigos em lote) e um e-mail por notificação nova.

- **Riscos:** **rodar a rotina duas vezes ao mesmo tempo dobra as OS de
  preventiva** (medido): reivindicação atômica e trava (§8.5); o cron calcula
  a próxima data a partir de hoje e o botão a partir da data do plano
  (decidir e manter igual); paridade com o golden `manutencao.json` (1 040
  casos) e as 86 saídas do D1; D3–D5 só no porte; certificados públicos;
  fuso pelo `hojeSaoPaulo()`. Os avisos da rotina com nome longo de plano,
  equipamento ou peça (prefixo + nome acima de 190 caracteres) estouravam o
  título e não eram gravados nem mandados por e-mail: corrigido no PHP em 23/12/2026
  (U6, ajuste da verificação, [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026)), que corta pelo
  `Notifications::caber()`; a parte (b) do porte (passos 1 a 4) tem de cortar
  igual (o `notificar()` recusa título longo, XN17). A conferência de
  repetição (tipo, título, link e dia) não pode juntar equipamentos
  diferentes: no PHP, o aviso de calibração com título cortado leva o id do
  equipamento no link (ajuste da verificação, rodada 2), e equipamentos com o
  mesmo nome curto ainda viram um aviso só (como sempre foi); com o título
  fixo do app, todos virariam um só se o link não levar o id.

#### MAN5. Estoque e técnicos

Peças com movimentações em transação, exclusão bloqueada se usada em OS;
técnicos com dados pessoais. Riscos: status do técnico sem validação; duas
listas de "técnicos" (as OS usam `users`): decidir se unifica.

#### MAN6. Limpeza hospitalar e inspeções

Checklists com execuções (itens marcados como índices em JSON, foto,
assinatura), rotas de inspeção. Riscos: fotos públicas; editar o checklist
muda o sentido das execuções antigas (guardar cópia dos itens na execução);
a frequência é só rótulo (nenhum alerta). Editar o checklist apagava o setor
inativo: corrigido no PHP em 23/12/2026 (U7,
[correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026)); os checklists que já perderam o setor estão no
bloco 5 da consulta da U7, com os setores das execuções como pista.

#### MAN7. Painel, indicadores, mapa de calor e relatório ANVISA

Riscos: duas definições de MTTR (decidir uma); correções de meses
(`php-meses.test.ts`); Chart.js empacotado; consultas agregadas sem índice
por período.

#### CHAT1. Comunicação: canais, mensagens, threads, presença e busca

Canais públicos, privados e diretos, threads, menções (individuais e
coletivas), edição, exclusão lógica com janela, reações, fixados, favoritos,
presença, "digitando", busca, anexos entregues só a membros. Tempo real por
**polling HTTP** (2 s com a aba visível, 8 s em segundo plano, heartbeat de
30 s); "digitando" em arquivos JSON temporários.

- **Riscos:** decidir entre manter o polling (carga constante no Node e no
  banco) e SSE; presença e "digitando" no Redis com TTL (arquivo não funciona
  com mais de um processo); abas abertas com o JS antigo no D (responder
  forçando recarregar); reescrever o `chat.js` (1 276 linhas) em React sem
  XSS; **LGPD**: a retenção por canal aparece na tela e não é cumprida, a
  exclusão é só lógica e não apaga o anexo, a edição deixa o texto antigo na
  auditoria (decisão do dono: job de retenção, apagar anexos, não gravar
  conteúdo na auditoria); imagens externas embutidas vazam o IP de quem lê;
  cada mensagem gera uma linha de auditoria; menção por nome pode notificar a
  pessoa errada; DM duplicada em corrida; manter `/uploads/chat/attachments`
  negado no Nginx.

#### CHAT2. Configuração na Administração central

Categorias de canais, emojis personalizados (imagem até 10 MB, pública: reduzir
o teto) e a janela de exclusão em `settings`. Emojis migrados do sistema antigo
moram em `avatars/`, os novos em `emojis/`.

### 3.9 Mapa dos arquivos fora dos módulos

Lista de conferência: todo arquivo do legado fora de `modules/` tem um item
do inventário e um destino. Linhas contadas com `wc -l` em 12/12/2026.

| Arquivo                                                                                                                                                                         | Linhas                                     | Item                    | Destino                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/controllers/auth.php`                                                                                                                                                     | 806                                        | N1, N5, N8, N15         | Entrada, 2FA, perfil, segurança e "esqueci a senha" (N1); rotas do sino `notifications*` e `notification_open` (N5); `brand_css` e `manifest` (N8); `portal` (N15). Todas as ações entram no tradutor (`m=auth&a=...`)                              |
| `core/controllers/admin.php`                                                                                                                                                    | 1 700                                      | N2, N3, N4, N6, N11–N13 | Usuários, grupos, ficha e módulos (N2); visão geral, painéis e configurações (N3); fila (N4); auditoria (N6); atualizações de banco (N11); prazos da limpeza (N12); checkup e sonda (N13). Também roteia para os controladores abaixo               |
| `core/controllers/admin_mail.php`                                                                                                                                               | 1 310                                      | N4                      | Telas de e-mail no Node                                                                                                                                                                                                                             |
| `core/controllers/admin_appearance.php`                                                                                                                                         | 1 081                                      | N8                      | Tela de aparência no Node                                                                                                                                                                                                                           |
| `core/controllers/admin_backup.php`                                                                                                                                             | 486                                        | N7                      | Conforme a decisão do backup (§10, item 5)                                                                                                                                                                                                          |
| `core/controllers/admin_layouts.php`                                                                                                                                            | 524                                        | N10                     | Já portado                                                                                                                                                                                                                                          |
| `core/controllers/admin_assistente.php`                                                                                                                                         | 219                                        | N9                      | Tela do Node ou corte (§10, item 5)                                                                                                                                                                                                                 |
| `core/src/Auth.php`, `Session.php`, `Totp.php`, `MoodleAuth.php`, `Csrf.php`, `Flash.php`, `RateLimit.php`                                                                      | 562, 95, 83, 138, 69, 22, 238              | N1                      | Quase tudo já portado; falta o que a N1 lista                                                                                                                                                                                                       |
| `core/src/Perms.php`, `Access.php`, `Modules.php`                                                                                                                               | 503, 89, 120                               | N2                      | Leitura portada; gravação e telas na etapa 3                                                                                                                                                                                                        |
| `core/src/AdminPanel.php`, `Settings.php`, `Config.php`, `Https.php`                                                                                                            | 125, 65, 33, 275                           | N3                      | `Https.php` sai (no VPS quem manda é o Nginx); chaves do `config.php` para o `webapp.env`                                                                                                                                                           |
| `core/src/Mailer.php`, `MailerException.php`, `MailQueue.php`, `MailConfig.php`, `MailSecret.php`, `MailTemplate.php`, `MailTester.php`, `MailDiagnostics.php`, `MailInbox.php` | 554, 29, 250, 288, 108, 255, 278, 314, 478 | N4                      | Etapa 1 (envio, fila, cifra, casca) e telas                                                                                                                                                                                                         |
| `core/src/ImapCliente.php`, `Mime.php`                                                                                                                                          | 402, 347                                   | MEU3, N4                | Cliente IMAP e leitura MIME; só o Meu espaço e o teste de recebimento usam (corte possível, §10, item 12)                                                                                                                                           |
| `core/src/Notifications.php`                                                                                                                                                    | 118                                        | N5                      | Serviço `notificar()` e sino                                                                                                                                                                                                                        |
| `core/src/Audit.php`                                                                                                                                                            | 65                                         | N6                      | Gravação já portada                                                                                                                                                                                                                                 |
| `core/src/Backup.php`, `BackupDump.php`, `BackupRestore.php`                                                                                                                    | 2 459, 1 267, 1 811                        | N7                      | Portar 1:1 ou trocar por dump + cópia externa                                                                                                                                                                                                       |
| `core/src/Branding.php`, `Themes.php`, `Tokens.php`                                                                                                                             | 1 151, 248, 349                            | N8                      | Etapa 4                                                                                                                                                                                                                                             |
| `core/src/Assistente.php`                                                                                                                                                       | 364                                        | N9                      | Etapa 8 ou corte                                                                                                                                                                                                                                    |
| `core/src/DocLayout.php`, `HtmlSanitizer.php`, `CssSanitizer.php`                                                                                                               | 913, 353, 482                              | N10                     | Já portados (`packages/documentos`); servem também ao RH (comunicados, cartaz) e à aparência                                                                                                                                                        |
| `core/src/Migrations.php`                                                                                                                                                       | 280                                        | N11                     | Executor de migrações do Node                                                                                                                                                                                                                       |
| `core/src/Cleanup.php`                                                                                                                                                          | 341                                        | N12                     | Rotina de limpeza no Node (§4.2)                                                                                                                                                                                                                    |
| `core/src/HealthCheck.php`, `Exposicao.php`                                                                                                                                     | 905, 665                                   | N13                     | Checkup reescrito; sonda vira `smoke-test --raiz`                                                                                                                                                                                                   |
| `core/src/Layout.php`, `Datas.php`, `DB.php`                                                                                                                                    | 141, 100, 111                              | N15                     | Já portados (`Shell.tsx`, `nucleo/datas.ts`, `packages/db`)                                                                                                                                                                                         |
| `core/views/layout.php`, `bare.php`                                                                                                                                             | 246, 94                                    | N15                     | Já portados                                                                                                                                                                                                                                         |
| `core/views/surfaces.php`, `appearance_preview.php`                                                                                                                             | 178, 197                                   | N8                      | Galeria de superfícies e prévia no app                                                                                                                                                                                                              |
| `core/bootstrap.php`, `core/helpers.php`, `index.php`                                                                                                                           | 390, 138, 107                              | N15                     | Substituídos pelo `servidor.ts`; `/index.php` passa ao tradutor (§8.7)                                                                                                                                                                              |
| `localizar.php`                                                                                                                                                                 | 108                                        | N15                     | Só serve aos três pontos de entrada do PHP; sai com o PHP                                                                                                                                                                                           |
| `cron.php`                                                                                                                                                                      | 337                                        | N12                     | Trocado pelos timers do Node (§4.2); desliga no D (§8.5)                                                                                                                                                                                            |
| `install.php`                                                                                                                                                                   | 338                                        | N11                     | Vira etapa do `provisionar.sh`, nunca rota pública                                                                                                                                                                                                  |
| `assets/core/app.js`, `app.css`, `contrast.js`                                                                                                                                  | 330, 774, 120                              | N15, N5, N8             | Sino, tema e contraste no app                                                                                                                                                                                                                       |
| `assets/core/doc-editor.js`, `doc-editor.css`, `preview.js`                                                                                                                     | 493, 100, 155                              | N10                     | Já portados                                                                                                                                                                                                                                         |
| `scripts/`                                                                                                                                                                      | ≈ 5 300                                    | N4, N7, N8, N11, N14    | Um a um na N14                                                                                                                                                                                                                                      |
| `tests/ambiente`, `tests/caracterizacao`                                                                                                                                        | —                                          | N14, §7.4               | Ficam no repositório enquanto houver código PHP; o staging usa o Moodle falso de `tests/ambiente`                                                                                                                                                   |
| `sql/schema.sql`, `sql/modules`, `sql/migrations`                                                                                                                               | 4 875                                      | N11                     | Continuam a fonte do esquema: até o D aplicados pelo `migrate.php`; a partir do D, pelo executor do Node, que passa a ser o único dono e pode mudar o esquema; as migrações do porte ficam em `sql/migrations/node/`, que o PHP não lê (§2, item 1) |
| `sql/consultas`, `sql/legacy-migration`                                                                                                                                         | 1 944, 1 154                               | N14, N11                | Consultas rodadas antes do D e arquivadas; `legacy-migration` arquivada (duplicaria dados)                                                                                                                                                          |
| `deploy/vps/systemd/unificar-cron.*`                                                                                                                                            | —                                          | N12                     | Desligado no D, apagado na limpeza (§8.13)                                                                                                                                                                                                          |
| `deploy/vps/systemd/unificar-backup.*`, `unificar-restic-check.*`                                                                                                               | —                                          | N7                      | Ficam: a cópia externa não depende do PHP (o `backup.sh` passa a guardar o `webapp.env` no cofre em vez do `config.php`, §8.8)                                                                                                                      |

---

## 4. Serviços do núcleo que vêm antes

Todos os módulos que faltam dependem destes serviços. Eles entram primeiro
(§5, etapa 1) e cada um nasce com teste próprio e, enquanto o PHP existe, com
diferencial contra ele.

### 4.1 E-mail e fila

- **Envio:** cliente SMTP no Node com os mesmos códigos de erro (para manter o
  estado "retida"), o mesmo remetente, nome, EHLO e tempo limite; casca visual
  única com os Tokens da marca.
- **Fila:** a mesma `mail_queue`, a mesma reserva por bilhete e por linha, 3
  tentativas, retida sem gastar tentativa; processador só no worker (e o
  "Processar agora" da tela pega a mesma trava). Decisão do dono de
  23/12/2026: 60 min de espera entre uma tentativa que falhou e a próxima,
  sem coluna nova (§10, item 11; `porte-nucleo.md` §21).
- **Segredo:** `APP_KEY` no `webapp.env` com o valor **exato** da `app.key` do
  `config.php`; teste diferencial cifrando no PHP e decifrando no Node, e o
  contrário; a tela continua dizendo "senha ilegível" se a chave não bater.
- **Configuração:** o bloco `mail` do `config.php` e o `mail.lock` vão para o
  `webapp.env` (`MAIL_*`) ou fica só o `settings` (decisão do dono).
- **Quem usa:** recuperação de senha, comunicados e pesquisas do RH, pedidos de
  vacina, alertas de vencimento (RH e Documentos), Manutenção, teste da tela.
- **Ambiente de testes:** Mailpit em `127.0.0.1:1025` e `scripts/imap_falso.py`,
  nunca o SMTP da produção.

### 4.2 Tarefas agendadas

Proposta: **timers do systemd chamando comandos do Node**, em vez de uma fila
BullMQ (nada de infraestrutura nova, e a fila do Redis não guardaria o que já
está no banco).

- Cada rotina vira um comando no mesmo build da API (`dist/tarefas.js <nome>`),
  registrado pelo `jobs` do `defineModule`.
- Unit modelo `unificar-tarefa@.service`: `oneshot`, usuário do Node, a mesma
  caixa de endurecimento da unit da API, `ReadWritePaths` só do que a rotina
  grava, saída de rede só para o SMTP.
- Um timer por rotina, com `Persistent=true`; falha aparece no
  `systemctl --failed` e no ping de monitoramento.
- **Trava dupla:** o systemd não sobrepõe a mesma unit `oneshot`, e cada
  comando pega `GET_LOCK('unificar:tarefa:<nome>:<md5 do banco, 7>')` no
  MariaDB (o nome leva o banco, como a trava do RH no PHP).
- **Executor único:** `settings` `cron.executor` = `php` ou `node`; os comandos
  do Node só rodam com `node`. Do lado do PHP, a trava no D é o `ACCOUNT LOCK`
  do usuário do banco do PHP (o `cron.php` não conecta), sem mexer no código
  PHP (§8.5). Serve enquanto o PHP está em produção e à contingência até
  D+1. Na limpeza sai o script do `deploy/vps`; a chave `cron.executor`
  (valor `node`) fica, porque o comando do Node só roda com ela (§8.13).
- **Cadência:** módulos de hora em hora, como hoje (mantém as deduplicações de
  24 h e 7 dias); limpeza e backup, diários; fila de e-mail a cada 5 min,
  decidido pelo dono em 23/12/2026 (§10, item 11), com 60 min entre uma
  tentativa que falhou e a próxima (XN31; `porte-nucleo.md` §21). A sonda de
  exposição vira um timer diário do
  `smoke-test --raiz`.
- **Journal sem dado pessoal:** só ids e contagens; nada do canal de
  denúncias.
- **Teste diferencial de cada rotina** contra a do PHP, na mesma cópia do
  banco (as mesmas linhas criadas), como nos fluxos de Documentos.
- **Ordem que importa:** o `cron.php` faz o backup **antes** da limpeza ("o
  backup do dia é feito antes de qualquer coisa ser apagada") e o RH roda os
  avisos de vencimento **antes** da limpeza que zera as marcas dos
  renovados. Com um timer por rotina, a ordem deixa de ser garantida: a
  limpeza diária só roda depois do backup do dia (encadeada por
  `After=`/`Requires=` ou conferindo o snapshot do dia), e os quatro passos
  do RH ficam num comando só, na ordem de hoje, ou o diferencial prova que a
  ordem não muda o resultado.

Rotinas que existem hoje, todas com destino:

| Rotina (onde está)                                                     | Cadência hoje                      | O que faz                                                                                                                  | No Node                                                                                                                                                                                               |
| ---------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fila de e-mail (`cron.php` → `MailQueue::process(300)`)                | De hora em hora (:05)              | Envia até 300, 3 tentativas, retida sem gastar tentativa                                                                   | Comando próprio, a cada 5 min (decidido em 23/12/2026, §10, item 11); 60 min entre uma tentativa que falhou e a próxima (XN31; `porte-nucleo.md` §21); o "Processar agora" da tela pega a mesma trava |
| Backup agendado (`Backup::runScheduled`) e retenção dos pacotes        | 1ª rodada depois da hora marcada   | Pacote `.tar.gz` interno, diários/semanais/mensais                                                                         | Conforme a decisão do N7; se ficar o dump + cópia externa, sai                                                                                                                                        |
| Limpeza (`Cleanup::run`, 9 alvos)                                      | Cada rodada, se ligada             | Apaga o que passou do prazo, em lotes, com piso                                                                            | Diária, depois do backup; mesmos prazos e pisos                                                                                                                                                       |
| Sonda de exposição (`Exposicao::testar`)                               | A cada 20 h                        | Arquivo-isca nas pastas internas, tenta baixar pela URL                                                                    | Timer diário do `smoke-test --raiz`                                                                                                                                                                   |
| Marcas `cron.last_run_at` e `cron.sem_isolamento`                      | Cada rodada                        | O checkup lê                                                                                                               | O checkup do Node lê o registro das próprias rotinas; as marcas do PHP deixam de ser gravadas                                                                                                         |
| Documentos `cron/check_expiring.php`                                   | De hora em hora                    | Aviso e e-mail de vencendo (24 h) e vencidos (segundas, 7 dias), dedupe por `[doc_id=N]`                                   | Etapa 2 (DOC9)                                                                                                                                                                                        |
| Manutenção `cron/run.php`                                              | De hora em hora                    | OS dos planos vencidos, alertas de calibração, estoque baixo, limpeza das lidas, códigos em lote; um e-mail por aviso novo | Etapa 7 (MAN4), com reivindicação atômica e trava                                                                                                                                                     |
| RH `cron/check_birthdays.php`                                          | De hora em hora                    | Aviso diário de aniversariantes                                                                                            | Etapa 6 (RH13)                                                                                                                                                                                        |
| RH `cron/check_expirations.php`                                        | De hora em hora                    | Vencimentos e conselho; notificação e e-mail síncrono                                                                      | Etapa 6 (RH4), e-mail pela fila, respeitando `notified_at` e `notified_expired_at`                                                                                                                    |
| RH `cron/check_vaccines.php`                                           | De hora em hora                    | Alertas de vacina e renovação automática; e-mail pela fila                                                                 | Etapa 6 (RH7), respeitando as marcas e os pedidos abertos                                                                                                                                             |
| RH `cron/cleanup.php`                                                  | De hora em hora, depois dos avisos | Lidas do RH, marcas dos renovados, `rh_public_submissions` com mais de 30 dias, arquivos órfãos, cache em arquivo          | Etapa 6; órfãos com a regra corrigida (§4.5); o cache vai para o Redis com prazo (sai a limpeza)                                                                                                      |
| Aviso "Manutenção Atrasada" (GET de `manutencao/pages/notifications`)  | Quando alguém abre a tela          | Grava aviso para quem abriu                                                                                                | Etapa 7b: passo 0 da `manutencao-rotina`, um por plano por dia para quem tem `maintenance.edit` (DM101 em `porte-manutencao.md`, padrão a confirmar pelo dono)                                        |
| Lembrete do Meu espaço                                                 | Nunca disparou                     | —                                                                                                                          | §10, item 21                                                                                                                                                                                          |
| Retenção do chat                                                       | Não existe                         | —                                                                                                                          | §10, item 20                                                                                                                                                                                          |
| `unificar-backup.timer` e `unificar-restic-check.timer` (`deploy/vps`) | Diário 02:40; semanal domingo      | Cópia externa (restic) e conferência                                                                                       | Ficam como estão                                                                                                                                                                                      |

### 4.3 Notificações e sino

- Serviço `notificar(destinatarios, modulo, tipo, titulo, mensagem, link)` no
  núcleo, usado por módulos e rotinas, com o `INSERT` concedido ao usuário do
  banco do Node.
- Sino unificado no Shell, com o feed por `since` e os intervalos de
  `settings`, os avisos no canto e os ouvintes por módulo.
- Tela geral de notificações; abrir marca como lida e só redireciona para rota
  interna.
- Links: o tradutor traduz na hora de mostrar todo link gravado no formato
  antigo (§4.7), inclusive os de antes do D, para sempre. Gravar no formato
  antigo deixou de ser obrigatório (decisão de 23/12/2026): o núcleo e as
  etapas em andamento gravam assim (NC16), e passar a gravar a rota nova é
  opcional, quando simplificar. Não há obrigação de mudar. Quem fizer a
  troca primeiro (a etapa 6, se o porte do RH mudar o link do canal, como
  diz o [`porte-nucleo.md`](porte-nucleo.md#47-denúncias-no-sino), §4.7, ou
  uma mudança do núcleo) muda num commit só o contrato `LinkFormatoAntigo`,
  o sino **e a régua que reconhece o canal de denúncias** (`LINK_DO_CANAL`,
  `criterioDoCanal`/`DO_CANAL` e `ehNotificacaoDoCanal`), com os testes do
  anonimato. Sem a régua, a notificação do canal com o link novo deixaria
  de ter a hora truncada, ganharia aviso de canto e o `notificar` deixaria
  de recusá-la (§2, item 6). As já gravadas continuam reconhecidas pelo
  formato antigo.
- **Denúncias:** hora truncada, sem anúncio em tempo real, nunca quem
  denunciou.

### 4.4 Auditoria

A gravação já existe. Falta a tela (filtro por módulo, paginação, IP
mascarado ou restrito, decisão do dono) e a atividade recente. Os jobs do
worker auditam pelo mesmo serviço; o contexto sem rastro e qualquer job ligado
ao canal de denúncias não auditam.

### 4.5 Uploads (arquivos públicos e privados)

Um serviço de arquivos no núcleo, tirado do que Documentos já tem
(`modulos/documentos/arquivos.ts`: envio em fluxo, MIME real pelo libmagic,
nome aleatório, gravação atômica):

- raízes `uploads/` (públicas e privadas) e `storage/uploads` (privadas), com
  os tokens `uploads/...` e `storage/uploads/...` lidos como o banco os grava;
- download autenticado por tipo, conferindo a permissão de cada tipo (o padrão
  do `DownloadController` do RH), com auditoria do lado de quem baixa;
- tetos por rota (RH 5 MB, OS 5 MB, chat 10 MB, Documentos 50 MB) e no Nginx;
- nada de grupo compartilhado com o PHP: cada pasta nova entra no
  `ReadWritePaths` e no passo "sem PHP" do `permissoes.sh` (§8.3);
- as regras de órfãos do RH portadas **corrigidas** (sem apagar certificados de
  treinamento e anexos de advertência).

### 4.6 Administração (contas, permissões, configurações, migrações)

Gravação de contas e concessões (N2), Visão geral e Configurações (N3),
recuperação de senha, perfil e 2FA (N1), executor de migrações (N11), checkup
(N13), backup conforme a decisão (N7). É pré-requisito da virada: no D ninguém
pode precisar do PHP para administrar. Inclui a decisão sobre a visão de
contas dos administradores (§10, item 7).

### 4.7 Tradutor de endereços antigos

Uma função única, no Node, que recebe a query de um `index.php?m=...` antigo e
devolve o caminho novo **sempre relativo ao próprio domínio** (nunca para
fora). Nasce na etapa 1 com os mapas de Documentos parte 1
([§5.3](porte-documentos.md#53-links-antigos)) e da Intranet
([§3.6](piloto-intranet.md#36-convivência-com-o-php-e-links-antigos)); cada
porte acrescenta os padrões do seu módulo. É usada pelo sino (links gravados)
e, no D, pela rota pública que atende `/index.php` (§8.7). Fica para sempre.

---

## 5. Ordem proposta

Princípios da ordem: **dependências primeiro**; cada serviço novo é usado
primeiro por um módulo pequeno antes do grande; os módulos maiores e de mais
risco começam cedo, para os problemas aparecerem com tempo. Como ninguém usa o
app antes do D, a ordem não muda nada para os usuários: só para o risco.

| Etapa | O que                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Por quê                                                                                                                                                              | Linhas (≈)                      |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 0     | Preparação: produção no VPS (se ainda não), PHP congelado, `/app` desligado em produção, itens "remover agora" da §6, regra nova de correção                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Sem isso, o alvo do porte se move e a produção pode ficar em convivência sem querer                                                                                  | —                               |
| 1     | Serviços do núcleo: notificações e sino, uploads, tarefas agendadas, e-mail e fila, tela de auditoria, base do tradutor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Todo módulo que falta depende deles (§4)                                                                                                                             | 5 900                           |
| 2     | **Documentos parte 2**, incluindo agora o **aviso automático de vencimento e os e-mails** (DOC2–DOC9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Primeiro uso do agendador e da fila num módulo pequeno e conhecido (tabelas e foco de setor da parte 1); fecha o primeiro módulo 100% no app, sem itens externos     | 6 100                           |
| 3     | Conta e Administração: recuperação de senha, perfil, 2FA, usuários, grupos, ficha de permissões, módulos, configurações, migrações, checkup, backup                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | O RH grava contas e concessões (acesso dos funcionários); sem isso ninguém administra no D                                                                           | 4 400 (10 400 com o backup 1:1) |
| 4     | Aparência, marca e portal (N8, N15)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | O cartaz do RH, a etiqueta da manutenção e a casca do e-mail usam os Tokens. Pode correr em paralelo com a etapa 5                                                   | 4 700                           |
| 5     | Enfermagem/CCIH                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Pequena, sem arquivo nem rotina, regras clínicas com golden: treina o padrão LGPD (auditoria só com ids) antes do RH                                                 | 2 700                           |
| 6     | **RH**, em três partes: (a) base, funcionários, acessos e ficha; (b) vencimentos, férias, escalas e agenda, vacinação; (c) Minha Área, canal de denúncias, comunicados e pesquisas, recrutamento, onboarding, aniversariantes, dashboard                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | O maior e mais arriscado (LGPD, saúde, anonimato); depende de 1, 3 e 4. A parte (c) termina com a revisão de segurança própria do canal                              | 21 400                          |
| 7     | Manutenção, em duas partes: (a) base, equipamentos, OS e páginas públicas; (b) preventivas e rotina, estoque, limpeza, painéis                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Rotina com reivindicação atômica, páginas públicas com limite de taxa, QR impressos (tradutor). Só depende da etapa 1; pode trocar de lugar com o RH se o RH atrasar | 11 400                          |
| 8     | Meu espaço e Assistente (MEU1–MEU4, N9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Reaproveita o componente de perguntas das pesquisas do RH; o e-mail pessoal e o Assistente: decidido em 27/12/2026 (interruptores; §10 item 5)                       | 4 200                           |
| 9     | Planejamento                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Usa papel, PDF e notificações já prontos; o editor de diagramas é o maior risco técnico                                                                              | 8 400                           |
| 10    | Comunicação (chat)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Nenhum módulo depende dele; tempo real e presença no Redis. Pode trocar de lugar com o Planejamento                                                                  | 7 200                           |
| 11    | Preparação da virada: tradutor completo, modo sem PHP do `deploy/vps` (com o Node instalado na produção sem publicar, §8.1), Nginx sem PHP, levantamento único dos privilégios, gabaritos congelados, conferências de dados, lista das migrações do D com o tempo de cada uma, o `schema-confere` rodando no servidor no D (§8.11, passo 10), contingência R2, simplificar o que só existia para o R1 (lista abaixo), roteiro dos testadores consolidado, ensaio geral — **em andamento (28/12/2026): grupos banco-e-dados (V1–V12) e deploy-sem-php (V13–V24: os modos "instalado sem publicar" e "sem PHP" do `deploy/vps`, o Nginx sem PHP, o `unificar-virada` e o T0 no ensaio local) e tradutor-e-enderecos (V25–V30: o gabarito dos 596 endereços antigos extraído do código do PHP com o destino de cada um, a rota pública do tradutor no Node, 302 até D+1 e 301 depois pelo `ENDERECOS_ANTIGOS_PERMANENTE`, o canal antigo sem PHP pelo mesmo código, o e2e de cada destino e a consulta dos links reais) feitos** (de [`virada.md`](virada.md)) | O mapa depende das rotas de todos os módulos; o ensaio só faz sentido com tudo portado (§8)                                                                          | —                               |
| 12    | Virada (D), contingência até a manhã de D+1 e a limpeza logo depois; estabilização com correção para frente                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | §8.10 a §8.13                                                                                                                                                        | —                               |

Cada etapa de módulo segue o roteiro dos portes anteriores (especificar, API,
telas, integrar, revisar, verificar, fechar), **sem** a interoperação com o
PHP vivo e sem a publicação por módulo (§6). Cada etapa escreve, no seu
fechamento: os padrões de URL antigos do módulo no tradutor; os casos do
roteiro dos testadores reescritos para o app novo; a lista de colunas que o
módulo lê e grava (para o levantamento único de privilégios); as rotinas do
módulo no agendador, com diferencial contra o cron do PHP. As frentes que
começam depois de 23/12/2026 seguem o §2, item 1 novo (nota na §2).

**Etapa 11: Documentos parte 2 (junção da etapa 2, 24/12/2026).** Dois
passos da preparação e do dia da virada:

- antes do dia da troca, rodar a consulta somente leitura das fórmulas
  gravadas que a validação nova recusa
  (`sql/consultas/formulas-planejamento-producao.sql`) e revisar o
  resultado com os gestores dos indicadores (o app só valida ao salvar, como
  o PHP: uma fórmula gravada continua calculando, mas a próxima edição pede
  a correção; `porte-documentos-parte2.md` §12);
- no mesmo passo da virada, ligar o timer
  `unificar-tarefa@documentos-vencimentos` e tirar o `check_expiring` do
  cron do PHP, para os avisos de vencimento nunca rodarem nos dois lados nem
  ficarem sem nenhum (§2, item 5; executor único, §8.5).

**Etapa 11: Manutenção parte (b) (junção da etapa 7b, 24/12/2026).** Antes
do dia da troca, rodar a consulta somente leitura dos planos preventivos
cuja última execução ficou sem a OS (PDM121: o passo 1 do cron do PHP avança
o plano antes de gravar a OS e, na colisão do número, o plano fica sem ela)
— `sql/consultas/manutencao-planos-sem-os-producao.sql`, só ids e
contagens — e passar a lista à manutenção, que confere cada plano pela tela
de Preventivas e abre a OS que faltou (`porte-manutencao.md` §18.16).

**Etapa 11: RH parte (a) (junção da etapa 6a, 25/12/2026).** Três passos da
preparação e do dia da virada:

- antes do dia da troca, rodar a consulta somente leitura dos vínculos de
  conta de risco (PDR1: o RH vincula a um funcionário a conta de um
  administrador ou de outra pessoa e redefine a senha para a data de
  nascimento) — `sql/consultas/rh-vinculos-de-risco-producao.sql`, só ids,
  contagens e marcas 0/1 —, conferir cada conta listada pela Administração e
  desfazer o vínculo ou trocar a senha onde for o caso (`porte-rh.md` §6);
- no dia D, levar
  `webapp/packages/db/migracoes-do-d/001_rh_cid_fora_do_historico_e_da_agenda.sql`
  (XR29: tira o CID que o PHP copiou para o histórico e para a agenda;
  idempotente) para `sql/migrations/node/`, na lista fechada das migrações do
  D (§8.1); até lá ela fica onde está — **feito na etapa 11 (28/12/2026):**
  está em `sql/migrations/node/` e roda no passo 10 do runbook
  ([`virada.md`](virada.md) V3, §4);
- na virada, o modo "sem PHP" do `permissoes.sh` passa ao Node as duas raízes
  de arquivo do RH (`<STORAGE_DIR>/uploads/rh` e `<UPLOADS_DIR>/rh`); até lá
  as pastas são do PHP, o envio de arquivo do RH pelo app é recusado e a
  rotina `rh-rotina` sai com erro sem apagar nada (`porte-rh.md` §16) —
  **feito na etapa 11 (28/12/2026):** `PHP_PUBLICAR=0` no `permissoes.sh`
  ([`virada.md`](virada.md) V14), passo 8 do T0.

**Etapa 11: RH parte (b) (fechamento da etapa 6b, 26/12/2026).** Dois
passos do dia D:

- levar
  `webapp/packages/db/migracoes-do-d/002_rh_agenda_ligada_as_ferias.sql`
  (DR109: a coluna `rh_schedules.vacation_id` com índice e FK para
  `rh_vacations` com ON DELETE CASCADE, preenchida só pelo título exato
  `Ferias: … [vac:N]`; idempotente) para `sql/migrations/node/`, na lista
  fechada das migrações do D junto da 001 (junção da etapa 6a, acima) — até
  lá ela fica onde está e o app liga férias e agenda pelo título
  `[vac:N]` (DR109) —, com o
  que depende dela: o código do app que liga e apaga o bloco de férias pela
  coluna (ainda reconhecendo o título antigo), a coluna no Drizzle com o
  `schema-confere`, o `UPDATE` da coluna em
  `deploy/vps/mariadb/webapp-privilegios.txt` e a classificação da coluna no
  `scripts/anonimizar-copia.php` (`porte-rh.md` §28.1);
  **Feito na etapa 11 (28/12/2026):** em `sql/migrations/node/`, com a
  coluna no Drizzle, o `ferias.ts` ligando, movendo e apagando o bloco pela
  coluna e o GRANT da coluna com a origem `migracao-do-d`
  ([`virada.md`](virada.md) V4 e V6);
- na mesma lista, um índice em `notifications` para a deduplicação do aviso
  de conselho da rotina de vencimentos, que hoje varre a tabela uma vez por
  conselho (`porte-rh.md` §31.3).

**Etapa 11: RH parte (c) (junção da etapa 6c, 26/12/2026).** Passos da
preparação e do dia da virada (`porte-rh-parte-c.md` §16 e §21;
`deploy/vps/README.md`, "RH parte (c) no servidor"):

- antes de o canal de denúncias ir para o app, servir sem log os arquivos
  do app que as telas do canal carregam (DR221): um bloco de estáticos sem
  `access_log` e com `error_log /dev/null` dentro do `^~ /app/` do Nginx, e
  as rotas de arquivo do `contextos/estatico.ts` em `logLevel: 'silent'`;
  sem isso, a lacuna no access log (os arquivos sem página nem API depois),
  cruzada com a hora cheia da denúncia, estreita a lista de quem denunciou —
  **feito na etapa 11 (28/12/2026):** o bloco no `unificar-app.conf` (com as
  telas da comissão) e o contexto estático inteiro silencioso, com o teto
  por IP das folhas da marca sem o endereço no Redis ([`virada.md`](virada.md)
  V17, DV14, DV15);
- conferir na produção a migração 023 (o contador das respostas das
  pesquisas em 2^41, U4): sem ela, o app recusa a resposta anônima com 503
  (DR207);
- no levantamento único dos privilégios, as colunas de `rh_complaints` e
  `rh_complaint_messages` (sem DELETE, sem UPDATE nas mensagens; o INSERT das
  mensagens com a coluna `id`); sem elas, o passo `canal` da `rh-rotina`
  conta `canalSemAcesso` e não avisa a comissão;
- na troca do executor (§8.5), os avisos de aniversário (`check_birthdays`
  do cron do PHP) e os avisos da comissão passam ao passo `aniversarios` e
  ao passo `canal` da `rh-rotina` no mesmo passo, para não rodarem nos dois
  lados nem ficarem sem nenhum;
- na virada, o modo "sem PHP" do `permissoes.sh` passa ao Node as pastas
  `complaints/` (com a área de espera `.espera/`, fora do backup),
  `announcement_files/`, `resumes/` e as capas públicas; até lá o envio de
  arquivo da parte (c) pelo app é recusado no VPS — **feito na etapa 11
  (28/12/2026)** ([`virada.md`](virada.md) V14);
- o Redis da produção com `OBJECT` e `MONITOR` desligados (`rename-command`
  no `redis/unificar.conf`, já no modelo);
- o backup leva as denúncias em claro (DR218): cópia fora do VPS sempre
  cifrada e retenção curta, a confirmar pelo dono.

**Etapa 11: RH parte (d) (fechamento da etapa 6d, 26/12/2026).** Sem
migração do D e sem rotina (o painel fica no Redis, 300 s). Um passo da
virada: o modo "sem PHP" do `permissoes.sh` passa ao Node as subpastas
`rewards/` (imagem do brinde) e `vaccines/` (comprovante enviado pela Minha
Área); até lá o envio desses arquivos pelo app é recusado, como nas partes
(a) e (b), e o Nginx continua servindo de `uploads/rh/rewards` só imagem
(png, jpg, gif e webp), também depois do PHP (`porte-rh-parte-d.md` §16.4).
**Feito na etapa 11 (28/12/2026):** `rewards/` e `vaccines/` passam ao Node
no modo sem PHP ([`virada.md`](virada.md) V14) e o Nginx sem PHP continua
servindo só a imagem do brinde (V16).

**Etapa 11: Meu espaço e Assistente (revisões da etapa 8 e junção,
27/12/2026).** Passos do dia D (`porte-meu-espaco.md` §12.4, onde estão
também os passos da configuração do Assistente e da caixa de e-mail
pessoal):

- levar
  `webapp/packages/db/migracoes-do-d/003_meu_solicitacoes_indice_do_formulario.sql`
  (PDMS30: o índice `idx_meu_sol_form` em `meu_solicitacoes.formulario_id`;
  idempotente) para `sql/migrations/node/`, na lista fechada das migrações
  do D (§8.1), com o índice no schema Drizzle (`meuSolicitacoes`) e no
  `schema-confere`, e o tempo medido no ensaio sobre o volume real (nível
  3). Até lá ela fica onde está; sem ela, "Meus formulários" e abrir, salvar
  ou excluir um formulário contam os pedidos varrendo a tabela (1,9 s com
  400 mil pedidos, segurando o pool de 10 conexões). **Feito na etapa 11
  (28/12/2026):** em `sql/migrations/node/`, com o índice no Drizzle e no
  `schema-confere`; 0,27 s sobre 400 mil pedidos no nível 1
  ([`virada.md`](virada.md) V3, §4).
- se o Assistente não for cortado (§10, item 5): copiar a lista de modelos
  e preços de `core/src/Assistente.php`, função `modelos()`, para a
  configuração do app — a tela Administração > "Assistente (IA)" (grava
  `ia.modelos`, com o modelo padrão do PHP primeiro) ou `IA_MODELOS` no
  `webapp.env` —, sem escrever os nomes em arquivo versionado (decisão do
  dono de 27/12/2026, DMS6); sem a lista, o Assistente fica indisponível.
  Ligado, preencher também `IA_REDES` e rodar
  `provisionar.sh --somente webapp`.
- se o e-mail pessoal ficar ligado (§10, item 5): abrir a saída de rede do
  VPS — `MEU_EMAIL_SAIDA=1` no `webapp.env` e
  `provisionar.sh --somente webapp`, que carrega a regra nftables
  `unificar-saida-webapp` com as portas de `MEU_EMAIL_PORTAS_IMAP` e
  `MEU_EMAIL_PORTAS_SMTP` (padrão 993 e 143, 465 e 587; DMS3, à espera do
  dono no §10, item 28). Sem ela, a caixa responde que não conseguiu
  conectar, mesmo com o interruptor da tela ligado.

**Etapa 11: código e implantação que só existiam para o R1.** Levantado no
código em 23/12/2026, só leitura. Simplificar ou remover na etapa 11; o que
ainda serve ao R2 fica até D+1 e sai na limpeza (§8.13).

- `deploy/vps/executor.sh`, subcomando `php`: o fechamento como
  `INTERROMPIDO` das mensagens que caíram na 3ª tentativa no Node
  (`ERRO_INTERROMPIDO`) só devolvia a fila viva ao PHP. No R2 a fila volta
  ao retrato, então isso sai, com o caso `vc-carga-03` de
  `apps/api/test/integracao/executor-unico.test.ts`. O resto do `php`
  (desligar os timers do Node e gravar `cron.executor = php`) e o
  `destravar-php` ficam para o R2, que roda o `php` duas vezes: antes da
  restauração, para parar o Node, e depois dela, para gravar o valor no
  banco restaurado (§8.12, passos 2 e 4).
- `deploy/vps/lib/comum.sh` (avisos "o retorno é 'unificar-executor php'" e
  "para voltar ao PHP...") e o passo "6. Retorno" do subcomando `tarefas` do `ensaio-local.sh`: o texto
  passa a falar do R2, e o passo vira o ensaio do R2 (com a restauração) ou
  sai com o executor.
- Nginx do modo PHP (`deploy/vps/nginx/unificar-php.conf` e a configuração
  salva no D): os dois acréscimos planejados para o R1 (`/app/` → 302 para
  `/`; rotas novas do canal sem log) ainda não foram escritos. Escrever só
  para valer até D+1, com um terceiro: o `/app/sw.js` que desregistra o
  service worker de quem usou o app no D (§8.12, passo 8). O do canal é
  obrigatório pelo §2, item 6.
- Tradutor (`apps/api/src/nucleo/tradutor.ts`): a rota pública do
  `/index.php` ainda não existe. Nasce com 302 só até D+1 e troca para 301 na
  limpeza, não depois de 30 dias. O cabeçalho do arquivo ("o PHP de retorno
  entender") muda. **Feito no grupo tradutor-e-enderecos (28/12/2026):** a
  rota `/app/api/publico/endereco-antigo` (virada.md V26), o código pelo
  `ENDERECOS_ANTIGOS_PERMANENTE` do `webapp.env` (V27: a limpeza só troca a
  variável) e o cabeçalho sem o PHP de retorno.
- Link das notificações (`packages/shared/src/nucleo/notificacoes.ts`,
  `LinkFormatoAntigo`; `apps/api/src/nucleo/notificacoes.ts`): cai a
  justificativa "quebraria o sino do PHP num retorno"; gravar a rota nova
  vira opção (§4.3). Se alguém fizer a troca, ela inclui a régua do canal de
  denúncias (`LINK_DO_CANAL`, `criterioDoCanal`/`DO_CANAL`,
  `ehNotificacaoDoCanal`) e os testes do anonimato, no mesmo commit. Os
  tokens de arquivo (`apps/api/src/nucleo/arquivos/raizes.ts`) ficam como
  estão; só o comentário muda.
- Fila de e-mail: o cabeçalho de `apps/api/src/nucleo/email/fila.ts` ("para
  que um retorno ao PHP encontre a fila como a deixou") e os blocos "Node →
  PHP" e "XN31: retorno ao PHP no meio da espera" de
  `apps/api/test/diferencial/nucleo-fila-ponta-a-ponta.test.ts` provam só o
  R1: ficam até a etapa 11, que os apaga ou os congela em gabarito (§7.4),
  e deixam de ser requisito de produção. A regra da fila fica.
- 2FA (`apps/api/src/nucleo/totp.ts`): não há leitura em dois formatos
  ainda. Ela nasce com a cifra (no D ou logo depois, §6, item 18) e vive só
  durante a conversão.
- `deploy/vps/smoke-test.sh` sem `--app`, `conferir-telas.sh` e o modo de
  hoje do `permissoes.sh` (o PHP dono dos dados): ficam até D+1, porque o R2
  precisa deles para conferir o PHP e devolver o dono das pastas restauradas;
  saem na limpeza. O `--app` vira o padrão no modo sem PHP (§8.8). O mesmo
  vale para o modo com PHP dos outros scripts do `deploy/vps` listados na
  §8.8.
- Conferir o PHP do commit da virada de vez em quando contra o banco atual
  (antigo §8.12): nenhum código existe e não se escreve.

Nas frentes em andamento (nota da §2), levantado nos branches `migracao/*`
em 23/12/2026, só leitura. Conferir no merge de cada uma; o formato continua
válido e não há obrigação de mudar o que funciona:

- Etapa 10 (chat), `modulos/chat/presenca.ts`: grava `chat_presence` (o
  status escolhido e o `last_seen_at` a cada minuto) só "para o PHP de
  retorno"; a presença do app vive no Redis. Nem o R2 precisa disso, porque
  ele restaura o retrato. Sai se nada do app ler a tabela. (Junção da 10: o
  comentário mudou; a gravação fica até depois da virada, `porte-chat.md`
  §19.9.)
- Testes que provam só o R1, nos diferenciais semeados das rotinas: o passo
  "6. o retorno ao PHP (R1)" de `chat-retencao-semeado.test.ts` (etapa 10;
  saiu na junção da 10),
  o bloco "Retorno R1" de `documentos-vencimentos-semeado.test.ts` (etapa 2;
  saiu na junção da 2) e o passo "6. O retorno (R1...)" de `manutencao-rotina-semeado.test.ts`
  (etapa 7; saiu na junção da 7a). Saem; o resto de cada teste fica.
- Etapa 3: `admin/configuracoes.ts` (`CHAVES_HTTPS_INTOCADAS`, as chaves
  `security.*` intocadas "para o PHP de retorno") e `nucleo/recuperacao.ts`
  (XA2: o link no formato antigo porque "o PHP de retorno o atende"). O
  comportamento pode ficar (o tradutor atende o link antigo; a chave
  intocada não atrapalha); muda o comentário.
- Etapa 7, `modulos/manutencao/enderecosAntigos.ts`: "gravando e imprimindo
  esse formato durante o prazo de retorno". Os QR já colados respondem para
  sempre pelo tradutor; muda só o comentário (mudado na junção da 7a).

---

## 6. O que sai da convivência

Decisões: **remover agora** (não fazer mais, e tirar na etapa 0); **manter
até a virada** (necessário enquanto o PHP está em produção ou para a
contingência até D+1; some na limpeza, §8.13); **manter** (fica depois da virada); **trocar** (sai e entra
outra coisa no lugar). Nada disso foi mudado em código nesta etapa: só a
documentação.

| #   | Item                                                                                                                                                                     | Onde                                                                                                                                                                                                    | Decisão                                 | O que entra no lugar, e quando                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Ponte de sessão com o PHP (F1, as duas opções)                                                                                                                           | `arquitetura.md` §8 e §12; `nucleo/sessao.ts`; `piloto-intranet.md` §11 itens 7 e 25                                                                                                                    | remover agora (**feito em 12/12/2026**) | Nada. No D as sessões do PHP deixam de valer e cada pessoa entra uma vez. O registro da sessão deixa de ser contrato externo                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2   | Menu e telas que apontam para o PHP (`legadoUrl`, `migrado`, `url`, `externo`, `comLegado`, `noPhp`, links da Administração, cartões do Início, "ainda não foi migrado") | `nucleo/modulos.ts`, `modulos/documentos/modulo.ts`, `rotas/conta.ts`, `shared/src/esquemas.ts`, `web/src/menus.ts`, `Shell.tsx`, `Inicio.tsx`, `documentos/comum.tsx`, `NaoEncontrada.tsx`, e2e DOC-01 | remover agora (**feito em 12/12/2026**) | O menu mostra só o que existe no app; módulo não portado não aparece. O DOC-01 confere o menu sem os itens da parte 2 até ela ser portada. Deixa visível o que falta                                                                                                                                                                                                                                                                                                                                                                       |
| 3   | Restrição "a parte 2 não quebra"                                                                                                                                         | `porte-documentos.md` §1, §5.4, §19.5                                                                                                                                                                   | remover agora (**feito em 12/12/2026**) | A parte 2 vira pré-requisito e é a etapa 2. Gravar `doc_sectors` e `doc_user_sectors` com D106–D110 continua (é o comportamento do módulo)                                                                                                                                                                                                                                                                                                                                                                                                 |
| 4   | Virada do Nginx módulo a módulo                                                                                                                                          | `deploy/vps/nginx/unificar.conf`, `unificar-app.conf`, `unificar-php.conf`; `porte-documentos.md` §5.3; `piloto-intranet.md` §3.6; `arquitetura.md` §2 e §8; `deploy/vps/README.md` §19                 | trocar                                  | Configuração única de virada (§8.8): `/app/` no Node; `/index.php` no tradutor (302 em GET até o fim da contingência, na manhã de D+1; 301 depois, §8.7); POST antigo e URL sem destino numa página "este endereço mudou"; `/` → `/app/`; FPM parado; link público da Intranet para sempre. Os mapas continuam sendo escritos por módulo e aplicados de uma vez                                                                                                                                                                            |
| 5   | Desvio do canal de denúncias no Nginx (`map $unificar_denuncia`, `/app/api/sem-rastro`)                                                                                  | `unificar.conf`, `unificar-app.conf`, `deploy/vps/README.md` §15, `contextos/semRastro.ts`                                                                                                              | manter                                  | E estender: o redirecionamento das URLs antigas do canal começa e termina sem log; as telas do canal ganham `location` próprio sem log; o ensaio provoca redirecionamento, 404, 413 e 502 e confere os dois logs vazios                                                                                                                                                                                                                                                                                                                    |
| 6   | Prefixo `BASE_PATH=/app`                                                                                                                                                 | `config.ts`, `servidor.ts`, `contextos/estatico.ts`, `intranet/regras.ts`, `unificar-app.conf`, `webapp.env.modelo`                                                                                     | manter                                  | No D, `/` redireciona para `/app/`. Tirar o prefixo é mudança separada (service worker, PWAs instalados, links públicos já gerados)                                                                                                                                                                                                                                                                                                                                                                                                        |
| 7   | Sessão e cookie próprios do Node                                                                                                                                         | `config.ts`, `nucleo/sessao.ts`, `core/src/Session.php`                                                                                                                                                 | manter                                  | É a sessão que fica; o nome próprio evita choque com o `portal_sess` que continua nos navegadores. Tirar o "até a ponte" dos comentários                                                                                                                                                                                                                                                                                                                                                                                                   |
| 8   | Setor em foco separado do PHP (X1)                                                                                                                                       | `nucleo/sessao.ts`, `documentos/escopo.ts`, `rotasNotificacoes.ts`, `rotasConfiguracao.ts`, `porte-documentos.md` X1                                                                                    | trocar (**feito em 12/12/2026**)        | O código fica; sai a divergência X1 e os comentários. O Dashboard da parte 2 usa o mesmo foco                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 9   | Pasta `uploads/` dividida (grupo `unificar-documentos`, 3770, arquivos 0640, pasta da unidade criada pelo PHP, contorno do EPERM, smoke e ensaio com essas regras)       | `deploy/vps/permissoes.sh`, `lib/webapp.sh`, `provisionar.sh`, `unificar-webapp.service`, `smoke-test.sh`, `ensaio-local.sh`, `documentos/arquivos.ts`, testes de unidade da pasta                      | trocar                                  | Passo único "sem PHP" no `permissoes.sh` (§8.3); grupo removido; o app cria a pasta da unidade; `/healthz/documentos` fica; o contorno do EPERM sai na limpeza (§8.13); módulos novos sem grupo compartilhado                                                                                                                                                                                                                                                                                                                              |
| 10  | Testes de interoperação PHP vivo × app (um lado grava, o outro abre)                                                                                                     | `e2e/documentos-interoperacao.spec.ts`, `e2e/interoperacao-php.spec.ts`, `diferencial/intranet-interoperacao.test.ts`, bloco de `documentos-fluxos.test.ts`, `e2e/apoio/uploads.ts`                     | trocar                                  | Nenhum módulo novo escreve esses testes. No lugar: teste de leitura sobre um banco gravado pelo PHP e congelado. A conferência "o PHP lê o que o app grava" no ensaio saiu com a decisão de 23/12/2026 (não há volta ao PHP com os dados)                                                                                                                                                                                                                                                                                                  |
| 11  | Regra "corrigir no PHP e no app juntos"                                                                                                                                  | `diferencial/php-*.test.ts` (12 arquivos), testes só do PHP no e2e, `porte-documentos.md` §4, §11, §19.6; `piloto-intranet.md` §4, §11                                                                  | trocar                                  | Os testes que existem ficam até a virada. Defeito sem urgência é corrigido só no app (§2, item 3); o PHP só recebe segurança, LGPD e perda de dado                                                                                                                                                                                                                                                                                                                                                                                         |
| 12  | Cron dos Documentos no PHP e o Node sem SMTP                                                                                                                             | `porte-documentos.md` §5.1, §5.2, §19.5; `arquitetura.md` §1 e §12; `unificar-cron.*`; `webapp.env.modelo`; `webapp-privilegios.txt`; `implantacao.test.ts`                                             | trocar                                  | Agendador e e-mail no Node antes da virada (§4.1, §4.2), com o `INSERT` em `notifications`; liga no D e o timer do PHP desliga junto                                                                                                                                                                                                                                                                                                                                                                                                       |
| 13  | Visão `unificar_webapp_contas` sem administradores (pdf2-04, D28)                                                                                                        | `deploy/vps/mariadb/webapp-visoes.sql`, `nucleo/contas.ts`, `rotas/conta.ts`, `config.ts`, `webapp.env.modelo`, `implantacao.test.ts`, `piloto-intranet.md` D28 e §11 item 25                           | trocar                                  | Fica até a virada. Decisão do dono na preparação (§10, item 7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 14  | Publicação opcional e conjunta com o PHP (`WEBAPP_PUBLICAR`, `publicar.sh` com backup e migrações do PHP, reload do FPM, smoke `--app`, 503 "o resto continua")          | `provisionar.sh`, `publicar.sh`, `smoke-test.sh`, `sudoers/unificar-deploy`, `unificar-app.conf`, `deploy/vps/README.md` §19 e §20                                                                      | manter até a virada                     | Modo "sem PHP" escrito uma vez, na etapa 11 (§8.8), e um modo "instalado sem publicar" (Node, Redis, Chromium e build na produção desde T-7, sem `location /app/` no Nginx; §8.1). Até o D, `WEBAPP_PUBLICAR=1` só no VPS de testes                                                                                                                                                                                                                                                                                                        |
| 15  | Unit do Node como serviço secundário (`CPUWeight=50`, `MemoryMax=1536M`, OOM antes do PHP)                                                                               | `unificar-webapp.service`, `webapp.env.modelo`, `deploy/vps/README.md` §3 e §20                                                                                                                         | manter até a virada                     | No D: sai o peso reduzido; o teto de memória é medido no ensaio com todos os módulos; o Chromium continua morrendo antes do Node; `ReadWritePaths` ganha as pastas dos módulos; o endurecimento fica                                                                                                                                                                                                                                                                                                                                       |
| 16  | Mesmo esquema com o PHP como dono (migrações só pelo PHP, Node sem DDL)                                                                                                  | `arquitetura.md` §9, `schema-confere.test.ts`, `sql/migrations`, `scripts/migrate.php`, `publicar.sh` passo 6                                                                                           | manter até a virada                     | A partir do D, o executor de migrações do Node (N11) é o único dono, inclusive para `ALTER` em tabela legada (§2, item 1); o usuário de banco só para DDL e o `schema-confere` contra as migrações do app vêm na etapa 11, sem esperar prazo                                                                                                                                                                                                                                                                                               |
| 17  | Nomes de arquivo no formato `uniqid('doc_', true)`                                                                                                                       | `documentos/arquivos.ts`, `porte-documentos.md` §6.3                                                                                                                                                    | manter                                  | O formato continua válido; depois do D pode virar sorteio simples, se simplificar (sem obrigação)                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 18  | Segredo do 2FA lido em claro (ADR 0002)                                                                                                                                  | `adr/0002-segredo-totp-em-claro.md`, `nucleo/totp.ts`, `arquitetura.md` §12                                                                                                                             | manter até a virada                     | Cifra só no Node, no D ou logo depois (decisão de 23/12/2026): um comando do Node cifra todos (uma migração SQL não tem a `APP_KEY`), depois de uma migração que alarga `users.two_factor_secret` (hoje `VARCHAR(64)`; no formato proposto no ADR, o segredo de 32 caracteres vira 100; alargar com folga, por exemplo `VARCHAR(255)`, §8.4), que o PHP tolera; o build que lê os dois formatos já grava só cifrado; a leitura em claro sai quando uma consulta que só conta mostrar zero segredos sem o prefixo `v1:`. Não se mexe no PHP |
| 19  | `LEGACY_URL` nas imagens dos layouts e na CSP                                                                                                                            | `nucleo/documentos/arquivos.ts`, `pagina.ts`, `servidor.ts`, `rotas/layouts.ts`, `unificar.conf`                                                                                                        | manter até a virada                     | O Nginx continua servindo as imagens; na limpeza a variável vira `UPLOADS_URL`. A regra da CSP não muda                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 20  | Catálogo de permissões gerado dos `module.php`                                                                                                                           | `webapp/scripts/exportar-manifestos.php`, `gerar-permkeys.mjs`, `catalogo.gerado.ts`, `nucleo/modulos.ts`, `arquitetura.md` §6 e §7                                                                     | manter até a virada                     | No fim do porte, o arquivo gerado é congelado como fonte TS em cada `defineModule`; saem o exportador e o `--verificar`                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 21  | Diferenciais de funções e de menu contra o PHP                                                                                                                           | `test/diferencial/*`, `diferencial/php/`, `diferencial/gabaritos/`, `test/apoio/php.ts`                                                                                                                 | manter até a virada                     | Congelados em gabaritos antes de desligar o PHP (§7.4); o que não valer congelar é apagado                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 22  | Fluxos nos dois lados, paridade de impressão, `login-paridade`, e2e com `php -S`                                                                                         | `intranet-fluxos`, `documentos-fluxos`, `*-impressao`, `login-paridade.test.ts`, `barra-do-editor.spec.ts`, `servidorPhp.ts`, `playwright.config.ts`                                                    | manter até a virada                     | São diferenciais (PHP como gabarito). O `login-paridade` perde a alternância entre as duas telas; sem interoperação, PHP e API do e2e podem ter pastas de uploads separadas                                                                                                                                                                                                                                                                                                                                                                |
| 23  | Valores do `config.php` copiados no `webapp.env` (`LOGIN_*`, `MOODLE_*`, `APP_NAME`) e o teste do limite compartilhado                                                   | `webapp.env.modelo`, `nucleo/limiteLogin.ts`, `integracao/login.test.ts`, `arquitetura.md` §5                                                                                                           | manter até a virada                     | A tabela e as chaves ficam (são dado); somem os dois arquivos com os mesmos valores e o teste da contagem cruzada                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 24  | Privilégios do banco por coluna, levantados módulo a módulo                                                                                                              | `webapp-privilegios.txt`, `lib/webapp.sh`, `usuario-do-banco.test.ts`, `porte-documentos.md` §6.6 e §16.1                                                                                               | manter                                  | O privilégio mínimo continua. Caem as exclusões "isso é do PHP"; o levantamento passa a ser único, sobre o e2e inteiro, na etapa 11; ficam as restrições de segurança (sem DELETE onde a exclusão é lógica, sem ler o IP da ciência)                                                                                                                                                                                                                                                                                                       |
| 25  | O app grava no formato que o PHP lê                                                                                                                                      | `packages/db/src/conexao.ts`, `schema/flag.ts`, `nucleo/senhas.ts`, `nucleo/auditoria.ts`, `arquitetura.md` §9                                                                                          | manter                                  | Ler é obrigatório (todo o banco foi escrito assim). Gravar igual deixou de ser obrigatório depois do D (23/12/2026): os formatos atuais continuam válidos, e mudar um é migração versionada, só quando simplificar ou corrigir defeito (§2, item 1)                                                                                                                                                                                                                                                                                        |
| 26  | Estados gravados pelo PHP respeitados na hora (época de restauração, módulos desativados, época de senha, chave do cache do layout)                                      | `nucleo/autenticacao.ts`, `sessao.ts`, `modulos.ts`, `nucleo/documentos/carga.ts`, `piloto-intranet.md` §11 item 26                                                                                     | manter                                  | As leituras ficam; quem grava muda (a restauração e a tela de módulos são portadas). O resumo do texto cru na chave do cache pode sair depois do D                                                                                                                                                                                                                                                                                                                                                                                         |
| 27  | Ensaio local e e2e externo montados para a convivência                                                                                                                   | `deploy/vps/ensaio/ensaio-local.sh`, `e2e/apoio/externo.ts`, `playwright.config.ts`                                                                                                                     | trocar                                  | Ensaio geral da virada (§8.9); saem as partes do grupo compartilhado                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 28  | Documentação da estratégia de convivência                                                                                                                                | `arquitetura.md`, `piloto-intranet.md`, `porte-documentos.md`, `deploy/vps/README.md` §19 e §20, `webapp/package.json`, `webapp/README.md`                                                              | trocar                                  | Notas datadas acrescentadas nesta etapa (§12), sem apagar o histórico; o resto na limpeza                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

> **Etapa 0 no código (12/12/2026).** Feitos os itens 1, 2, 3 e 8 (e, do item
> 28, a descrição do `webapp/package.json`), conforme a coluna "O que entra no
> lugar":
>
> - **1 e 7:** saíram do código as menções à ponte de sessão e o "até a
>   ponte" (`nucleo/sessao.ts`, `documentos/escopo.ts`); o registro da sessão
>   é só a sessão do app.
> - **2:** o `/me` traz só os módulos definidos no app (`defineModule`), sem
>   `migrado`, `url` nem `legadoUrl`; o `ItemMenu` perdeu o `externo`, e o
>   `comLegado` e o `noPhp` saíram. O topo, o menu lateral e o Início mostram
>   só módulos e telas do app; a Administração mostra só os layouts e o painel
>   de Documentos (a Visão geral e os itens do admin global entram com o porte
>   de cada tela: a auditoria na etapa 1, o resto na etapa 3); a página de não
>   encontrado diz só "O endereço não existe.". As permissões e os módulos desativados continuam vindo para
>   o catálogo inteiro (regras que olham outros módulos, como os layouts). O
>   DOC-01 confere o menu de Documentos sem a parte 2 e sem nenhum
>   `index.php`; o e2e do shell confere o Início e o topo só com Intranet e
>   Documentos para o administrador global.
> - **3:** saíram as referências à parte 2 "continuar no PHP" (o X16 fica até
>   a etapa 2 portar o Dashboard). Gravar `doc_sectors` e `doc_user_sectors`
>   com D106–D110 não mudou.
> - **8:** o setor em foco continua na sessão do app, sem a divergência X1 e
>   sem os comentários dela.
>
> Os testes de interoperação continuam até a virada (item 10). O `LEGACY_URL`
> continua só para as imagens dos layouts e a CSP (item 19). Detalhes e
> decisões em [`porte-nucleo.md`](porte-nucleo.md#13-etapa-0-o-que-sai-do-código), §1.3.

> **Etapa 3 (24/12/2026).** Item 20, em parte: o catálogo de permissões passou
> a ser escrito à mão em `packages/shared/src/permissoes/catalogo.ts` (um
> arquivo só, não um em cada `defineModule`: as regras que olham outros
> módulos leem o catálogo inteiro), e o gerador virou o conferidor
> `scripts/conferir-catalogo.mjs` (`pnpm conferir:catalogo`; o
> `pnpm verificar:permkeys` ficou como nome antigo). O
> `exportar-manifestos.php` fica como lado PHP do conferidor enquanto o PHP
> existir; sai na etapa 11, com o conferidor. Detalhes em
> [`porte-administracao.md`](porte-administracao.md#20-fechamento-24122026),
> §20.2.

---

## 7. Testes durante o porte

### 7.1 Em cada módulo

- **Diferenciais com o PHP como gabarito**, como nos portes anteriores
  (funções, regras, fluxos com o mesmo gesto, impressão), enquanto o PHP
  existir. Os goldens de `tests/caracterizacao` (vacina, enfermagem,
  manutenção, fórmulas, planejamento) são obrigatórios antes do D.
- **Sem interoperação** (um lado grava, o outro abre): não se escreve mais.
- **Correções dos defeitos do PHP** só no app, com o diferencial registrando a
  divergência aprovada (§2, item 3).
- **Rotinas:** diferencial contra o cron do PHP na mesma cópia do banco
  (mesmas notificações, mesmas marcas, mesmos e-mails na fila).
- **LGPD:** testes que procuram dado pessoal nos logs do Node e no journal das
  rotinas, como os de `logSeguro`.

> **Etapa 1 (22/12/2026).** Três regras do núcleo que cada módulo segue
> (`porte-nucleo.md` §16.6 e §19): a auditoria grava sempre por
> `registrarAuditoria` — o usuário do banco de produção recusa o `INSERT` do
> Drizzle, que cita `id` e `created_at`; as notificações saem pelo
> `notificar`, com o link no formato antigo (NC16), que o tradutor traduz na
> hora de mostrar (desde 23/12/2026, opcional: §4.3) — e as do canal de denúncias só pela tarefa da hora cheia
> (`notificarCanalDaHora`, RH8); e cada divergência deliberada da
> especificação do módulo tem o comentário que a cita no código (no núcleo,
> um teste confere isso).

### 7.2 Staging no VPS de testes

- Um VPS de testes com o app novo publicado com **todos os módulos já
  portados** e as rotinas ligadas, e-mail num Mailpit, Moodle de homologação
  ou o falso, restrição de rede obrigatória ([guia, §5](../../docs/ambiente-de-testes.md#5-publicar-num-vps-de-testes)).
  O PHP fica instalado ali só para comparar (diferenciais) e para ensaiar a
  contingência (§8.12).
- **Dados:** o alvo é uma **cópia anonimizada da produção**, porque mostra o
  volume e as formas reais dos dados. Mas a cópia anonimizada está marcada
  "não usar com os testadores" (DP-44) até uma nova verificação independente
  e exige que o dono aceite os riscos que sobram (DP-39), e ela não traz os
  arquivos ([guia, §4.5](../../docs/ambiente-de-testes.md#45-o-que-o-script-não-trata-revisar-antes-de-liberar)).
  Até as duas decisões, o staging usa os dados **fictícios** do
  `scripts/ambiente-testes.php` (opção A), e o volume real é visto só no ensaio
  técnico da TI na máquina da produção (§8.9, nível 3).
- Toda tabela ou coluna nova ou alterada entra na classificação do
  anonimizador no mesmo commit que a cria (N14), antes de a cópia ser
  gerada.

### 7.3 Roteiro dos testadores no app novo, módulo a módulo

Os 310 casos de `docs/roteiro-de-testes` (117 com ★) descrevem telas e rótulos
do PHP. Cada porte reescreve, no seu fechamento, os casos do seu módulo para o
app novo, **mantendo os códigos** (RH-16, DOC-05...) para comparar. Os
testadores rodam o roteiro do módulo no staging assim que ele é publicado lá;
os achados voltam como correção com teste. Casos novos da migração total:
endereços antigos (favorito, notificação, e-mail, QR impresso, cópia
pública), rotinas (cada timer disparado à mão, com a notificação e o e-mail no
Mailpit) e o canal de denúncias (a TI confere os dois logs). Critério de aceite proposto: nenhuma falha bloqueante; todos os ★
e os "não deve acontecer" OK.

### 7.4 Antes de desligar o PHP: gabaritos congelados

Os diferenciais que ainda servem são congelados em gabaritos JSON (servem
para portar e corrigir certo, não para o PHP continuar rodando), pelo
caminho que já existe em `diferencial/gabaritos/sanitizador.php84.json` (com o
gerador ao lado), para a suíte rodar sem PHP. O que não valer congelar é
apagado. O `login-paridade` fica só com regras e mensagens. O PHP sai do
servidor, não da máquina da TI: os gabaritos podem ser regerados enquanto o
código PHP existir no repositório.

### 7.5 Testes novos da migração total

- **Tradutor:** a lista de padrões extraída do código PHP (81 padrões de
  `?m=<módulo>&page|url|a|action=`, mais `m=auth` e `m=admin`) e os padrões
  reais de `notifications.link` (consulta que agrupa sem id e sem valor):
  todo padrão tem destino, e um e2e abre cada destino. Nenhum destino sai do
  domínio.
- **Leitura de banco congelado:** um banco semeado pelo PHP uma vez (ou uma
  cópia anonimizada), lido pelo app sem PHP vivo e sem dado pessoal real.
- **Canal de denúncias:** redirecionamento (302 e 301), 404, 413 e 502
  provocados nas URLs antigas e nas rotas novas, com access log e error log
  vazios; o service worker não guarda nada das telas do canal.
- **Redirecionamento sem cache:** até o fim da contingência (manhã de D+1) o
  tradutor responde 302 (nunca 301), e um teste confere o código e a troca
  para 301 na limpeza, para um R2 não deixar navegadores presos em `/app/`
  (§8.7).
- **Contingência:** no ensaio geral, o R2 cronometrado (§8.9): restaurar o
  retrato da virada, religar o PHP e conferir o canal de denúncias
  reinserido (com a conversão de volta, se houver), a fila sem reenvio do
  que o Node já mandou e um navegador que usou o app no D caindo no PHP (o
  `/app/sw.js` do modo PHP desregistra o service worker).

---

## 8. A virada

### 8.1 Pré-condições (conferidas em T-7 e de novo em T-1)

- Todos os módulos portados, com o roteiro dos testadores aceito no staging.
- Ensaio geral feito (§8.9) com os tempos anotados, inclusive o das migrações
  do D e o da contingência R2 (o roteiro no nível 2; a restauração sobre o
  volume real no nível 3).
- Lista das migrações do D fechada (as que o PHP não tolera, §2, item 1).
  **Desde a etapa 11 (28/12/2026) em `sql/migrations/node/`**, lida pelo
  executor do Node depois da pasta de cima, com o tempo de cada uma no
  nível 1 em [`virada.md`](virada.md) §4 (as quatro em 1,7 s, o
  `schema-confere` em 1,4 s) e a quarta,
  `004_notificacoes_indice_da_deduplicacao.sql` (o índice das deduplicações
  do RH e da Manutenção), escrita nesta etapa. Antes, à espera em
  `webapp/packages/db/migracoes-do-d/` até esta etapa levá-la para
  `sql/migrations/node/` (as frentes de porte não escrevem fora de
  `webapp/` e `deploy/vps/`):
  `001_rh_cid_fora_do_historico_e_da_agenda.sql` (RH, `porte-rh.md` XR29:
  tira o CID do histórico e da agenda gravados pelo PHP; idempotente),
  `002_rh_agenda_ligada_as_ferias.sql` (RH, `porte-rh.md` DR109: a coluna
  `rh_schedules.vacation_id`; bloco "Etapa 11: RH parte (b)" da §5) e
  `003_meu_solicitacoes_indice_do_formulario.sql` (Meu espaço,
  `porte-meu-espaco.md` PDMS30: o índice de `meu_solicitacoes.formulario_id`;
  bloco "Etapa 11: Meu espaço e Assistente" da §5). Cada
  uma
  com o tempo de cada uma medido no ensaio sobre o volume real (nível 3),
  rodadas com a mesma conta de DDL da produção, e o caminho do
  `schema-confere` no servidor definido e cronometrado (§8.11, passo 10).
- `scripts/migrate.php --status` sem pendência na produção (em especial 019,
  020, 021 e 022). As da `sql/migrations/node/` não aparecem nele (§2,
  item 1).
- Scripts de revisão rodados no PHP e arquivados (N14).
- `webapp.env` completo: `APP_KEY`, `MOODLE_*`, `MAIL_*`, `LOGIN_*`,
  `APP_URL` igual ao `app.base_url`.
- **O Node já instalado na produção desde T-7, sem publicar:** Node, Redis,
  Chromium do PDF, a unit, as units das rotinas (desabilitadas) e o build do
  commit da virada conferido, com o Nginx ainda sem `location /app/` e a
  unit parada (ou ouvindo só em 127.0.0.1 para o ensaio técnico, §8.9). Hoje
  o `provisionar.sh` amarra instalar a publicar (`WEBAPP_PUBLICAR=1` faz as
  duas coisas): o modo "instalado sem publicar" é escrito na etapa 11. Sem
  isso, a janela do D teria de instalar pacotes e construir o app, o que não
  cabe em 60 a 90 min nem foi ensaiado. A lista de privilégios do Node
  separa as tabelas que só nascem nas migrações do D (por exemplo, com uma
  origem própria na `webapp-privilegios.txt`): o `webapp_sql_privilegios`
  recusa uma tabela "drizzle" que não existe, e a instalação de T-7 vem
  antes dessas migrações. Elas ganham GRANT no passo 10 do runbook.
- `migrate_role_grants.php --dry-run` sem nada a converter (N14).
- Decisões do dono da §10 respondidas, em especial a contingência (quem dá
  a ordem de acionar o R2, ainda sem proposta, e com quais critérios, que
  têm proposta na §8.12; o prazo, até a manhã de D+1, foi confirmado em
  23/12/2026), janela, visão de contas, backup oficial e cortes de escopo.

> **Etapa 1 (22/12/2026).** Mais três pré-condições do núcleo
> (`porte-nucleo.md` §19.4): (a) medir no VPS, num banco de teste, com
> `nucleo-medicoes.test.ts` (§15.5; o SMTP real fica de fora); (b) pôr no
> monitoramento o `sudo unificar-smoke-test --tarefas` (sem url-base), que
> reprova tarefa parada, retida ou com registro velho (§16.6); (c) ~~a decisão
> da cadência da fila × as 3 tentativas antes de `TAREFAS_NODE=1` (§14.4;
> §10, item 11)~~ (decidida em 23/12/2026: 60 min entre as tentativas;
> `porte-nucleo.md` §21).

### 8.2 Dados: o que conferir

A virada não converte dados por si: no D rodam só as migrações que o PHP não
tolera, se o porte tiver alguma (§2, item 1; lista e tempos fechados na
etapa 11). Conferir em T-7 e repetir em T0:

1. Estrutura: um dump `--no-data` da produção (sem linha de dado) comparado com
   o banco criado do `sql/`, e o `schema-confere` rodando contra essa
   estrutura, com as migrações da `sql/migrations/node/` aplicadas numa
   cópia, para **todas** as tabelas que o Node declara; colação
   `utf8mb4_unicode_ci` em todas.
2. Valores que o Node pode ler diferente, por consultas que **só contam**,
   sem valor, num arquivo novo em `sql/consultas/`: flags fora de 0/1, datas
   `0000-00-00` ou inválidas, texto que não é UTF-8, hash fora de `$2y$12$`,
   JSON inválido, caminho de arquivo com formato inesperado.
3. Contagens por tabela antes e depois da janela (as do `backup.sh`): iguais
   quer dizer que ninguém gravou durante o congelamento.
4. As chaves de `settings` que o Node passa a usar (`security.session_epoch`,
   `default_hospital_id`, `mail.*`, prazos da limpeza, marca e tema,
   `cron.last_run_at`).

> **Etapa 1 (22/12/2026).** No item 4: os prazos da limpeza
> (`cleanup.audit_days`, `cleanup.mail_queue_days`,
> `cleanup.doc_history_days`), quando existem, têm de estar só com dígitos,
> a forma que a tela grava — um valor como `" 400"` faz a limpeza do Node não
> apagar nada naquele alvo (XN30 de `porte-nucleo.md`). A consulta só lê
> `settings` e devolve nenhuma linha quando está tudo certo:
> `SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'cleanup.%_days' AND setting_value NOT REGEXP '^[0-9]{1,5}$'`.
> Se o dono decidir (§10, item 22), roda-se uma vez, com backup, a correção
> de dados que tira o segundo exato das notificações antigas do canal de
> denúncias (`porte-nucleo.md` §16.6).

### 8.3 Arquivos e permissões

Nenhum arquivo muda de lugar ou de nome. Modo novo **"sem PHP"** no
`permissoes.sh`: dono dos dados passa a ser o usuário do Node
(`unificar-webapp`); o usuário do Nginx lê só as pastas públicas (0755/0644);
as privadas ficam 0750/0640, sem travessia para o Nginx (a segunda tranca,
além do `deny`); `ReadWritePaths` da unit passam a ser `uploads/` e
`storage/uploads` (não a `storage/` inteira). Na contingência (R2, até D+1),
o modo de hoje do mesmo script (o do PHP) devolve o dono das pastas
restauradas ao usuário do PHP (ensaiar). Um comando confere, para cada caminho de
arquivo gravado no banco, se o arquivo existe, mostrando **só** tabela,
coluna e contagem: roda antes do D (linha de base, o PHP já pode ter órfãos) e
depois.

### 8.4 Sessões, senhas, 2FA e Moodle

- **Sessões:** sem ponte, todos entram de novo no D. Apagar os arquivos de
  sessão do PHP depois da virada (têm nome e e-mail). Se o `/app` já foi usado
  na produção, apagar as chaves do `REDIS_PREFIX`. A senha da caixa pessoal do
  Meu espaço só vivia na sessão do PHP: cada pessoa digita de novo.
  Inatividade de 8 h (igual ao PHP); teto absoluto de 12 h, novo no Node
  (decisão por causa dos plantões, §10, item 9).
- **Senhas:** o bcrypt do Node confere `$2y$` direto, testado nos dois
  sentidos, e grava `$2y$12$` (depois do D não precisa mais seguir o PHP, mas
  não há obrigação de mudar); ninguém precisa trocar de senha; o limite de tentativas continua
  pela mesma tabela e as mesmas chaves.
- **2FA:** o Node lê o segredo em claro, como o PHP gravou. A cifra só no
  Node (§6, item 18) pode ir no D ou logo depois (decisão de 23/12/2026: não
  depende mais de prazo), em três passos: uma migração que alarga
  `users.two_factor_secret` (hoje `VARCHAR(64)`), que o PHP tolera e pode
  ir antes do D (§2, item 4); o build que lê os dois formatos no ar; e um
  comando do Node que cifra todos de uma vez (uma migração SQL não tem a
  `APP_KEY`), com a chave conferida antes contra a do cofre. O tamanho da
  coluna sai do formato fixado: no proposto pelo ADR 0002
  (`v1:<nonce>:<cifra>`, XChaCha20-Poly1305, nonce de 24 bytes e etiqueta de
  16, em base64), o segredo de 32 caracteres base32 (20 bytes) vira
  3 + 32 + 1 + 64 = 100 caracteres; alargar com folga (por exemplo
  `VARCHAR(255)`). Desde o build da leitura dupla, toda gravação nova
  (ativar ou refazer o 2FA) já sai cifrada. A leitura em claro só sai
  depois de uma consulta que só conta e mostra zero segredos sem o prefixo
  `v1:`; um teste ativa o 2FA depois do comando e entra depois da retirada
  da leitura em claro. Desde a cifra, o login de quem usa 2FA depende da
  `APP_KEY` (§9). O Node acrescenta anti-replay. O código continua no mesmo
  aplicativo.
- **Recuperação de senha:** link pedido pouco antes do D vai para a tela nova
  com o token no fragmento.
- **Moodle:** `MOODLE_*` no `webapp.env`, copiados do `config.php`, e o
  `provisionar.sh --somente webapp` libera a saída de rede da unit.

### 8.5 Rotinas sem dupla execução

1. `systemctl disable --now unificar-cron.timer` e esperar o
   `unificar-cron.service` ficar inativo.
2. `cron_secret` vazio (o Nginx já não executa `cron.php`); se a hospedagem
   antiga ainda existir, o cron do painel fica desligado.
3. `ACCOUNT LOCK` no usuário do banco do PHP: o `cron.php` não conecta mais.
4. `settings` `cron.executor = 'node'`; os comandos do Node só rodam com esse
   valor. A contingência (R2, até D+1) troca de volta (§8.12).
5. Virar longe do minuto :05.
6. A primeira rodada de cada rotina no Node é disparada à mão e conferida
   (journal sem dado pessoal, notificações e fila como esperado); só depois os
   timers são ativados.

Rodar duas vezes em sequência é seguro (deduplicações, marcas `notified_at`,
`next_date`, reserva da fila); rodar ao mesmo tempo não é (as OS de preventiva
dobram, medido), daí as travas. Opcional, se o dono quiser dupla proteção:
três linhas no último `cron.php` para sair sem fazer nada quando
`cron.executor` não for `php` (seria a única mudança no PHP, justificada por
integridade de dados).

> **Etapa 1 no `deploy/vps` (12/12/2026).** Os passos 1, 2 (o `cron_secret`),
> 3 e 4 viraram o `unificar-executor` (`deploy/vps/executor.sh`): `node`
> desliga o `unificar-cron.timer`, espera o `cron.php` em andamento, confere o
> `cron_secret` vazio e grava `cron.executor`; `travar-php` aplica o
> `ACCOUNT LOCK` (recusa com o PHP-FPM no ar); `php` e `destravar-php` faziam
> o retorno R1 (desde 23/12/2026, só a contingência R2 até D+1, §8.12; o que
> só servia ao R1 está na lista da etapa 11, §5); `estado` sai com 1 se as rotinas puderem rodar nos dois lados.
> As tarefas do Node (`unificar-tarefa@<nome>`, um timer por tarefa) são
> instaladas desligadas (`TAREFAS_NODE=0`); o passo 6 é ligar com
> `TAREFAS_NODE=1` depois da rodada à mão. Ensaiado localmente, sem nada
> ligado em produção (`porte-nucleo.md` §14, `deploy/vps/README.md` §20). A
> opção das três linhas no `cron.php` não foi feita. Achado no ensaio: o
> `cron.php` sai com 0 mesmo sem conseguir conectar (PDN10), então o
> `systemctl --failed` não mostra a trava — quem a confere é o `estado`.

### 8.6 E-mail

A fila pendente no D é enviada pelo Node (mesma tabela, mesma reserva). No D:
Administração > E-mail > Testar (tela do Node) para um endereço da TI e a fila
zerando. Os links dos e-mails podem seguir no formato antigo
(`index.php?m=...`), que o tradutor redireciona, ou passar à rota nova:
deixou de ser obrigatório (§4.3). SPF, DKIM e DMARC não mudam com o mesmo SMTP autenticado.
Saída de rede: rotinas e fila numa unit com só o host SMTP liberado; a API
com o Moodle e a API de IA; o e-mail pessoal exige decisão (§10, item 12).

### 8.7 Endereços antigos

O Nginx manda `/index.php` (com a query) para uma rota pública do Node, sem
sessão, que usa o tradutor (§4.7): **302** em GET e HEAD para o caminho novo
**até o fim da contingência** (manhã de D+1, §8.12), e **301** depois, na
limpeza (§8.13);
padrão sem equivalente exato, **302** para a página inicial do módulo com
aviso; **POST antigo** (formulário aberto antes do D): página "o portal foi
atualizado, abra de novo", sem reenviar o corpo. O `start_url` do manifesto do
PHP (`index.php`) cai no mesmo caminho.

Por que 302 até D+1: o navegador guarda um 301 sem prazo. Se o R2 for
acionado, quem já passou por um endereço antigo continuaria sendo mandado
pelo próprio navegador para `/app/...`, que no modo PHP não existe, e o
favorito, o link do e-mail e o QR impresso parariam de funcionar justamente
na volta. Com 302 o navegador pergunta ao servidor toda vez, e o servidor
responde conforme o lado que estiver no ar. Passada a contingência, o 301 é
seguro. (Até 23/12/2026 o 302 valia por todo o prazo de retorno, proposto em
30 dias.) Os QR e os links impressos não
dependem do código: cada leitura chega ao servidor e o tradutor responde para
sempre. Os mapas 301 dos documentos do porte (Documentos §5.3, Intranet §3.6)
seguem esta regra.

**Canal de denúncias:** o desvio do Nginx continua (`$unificar_denuncia` manda
para o bloco interno sem `access_log` e com `error_log /dev/null`). Esse bloco
passa a responder o redirecionamento (302 até D+1, 301 depois)
para a página nova do canal, **descartando** qualquer protocolo ou chave da
query, sem passar pelo tradutor comum se ele registrar algo.

### 8.8 Nginx e PHP-FPM depois da virada

- **Site novo** (um modo do modelo `nginx/unificar.conf`, por exemplo
  `PHP_PUBLICAR=0`): `location = /` → 302 para `/app/`;
  `location = /index.php` → tradutor; `/app/` como hoje, com
  `access_log off` nos estáticos e `access_log off` + `error_log /dev/null` nas **rotas de tela** do
  canal (um `map` por `$uri`); limites de corpo por rota; `/uploads/` com as
  mesmas regras; as pastas internas continuam negadas; o `log_format` perde
  `m`/`page`/`a`/`action` e fica com `$uri`, sem query. O `unificar-php.conf`
  deixa de ser incluído, mas o arquivo fica até D+1, para a contingência
  (§8.12).
- **PHP-FPM:** `systemctl disable --now php8.4-fpm`; pacote, pool e
  `config.php` ficam (desligado, não removido) até a limpeza de D+1 (§8.13);
  o usuário do PHP no MariaDB ganha `ACCOUNT LOCK`; o `unificar-cron.timer`
  fica desabilitado.
- **Scripts com modo "sem PHP"** (escritos na etapa 11): `provisionar.sh`,
  `publicar.sh` (sem `php -l`, backup por `mariadb-dump` ou snapshot da cópia
  externa no lugar do `scripts/backup.php`, migrações pelo executor do Node,
  sem reload do FPM), `permissoes.sh`, `smoke-test.sh` (o `--app` vira o
  principal), `conferir-telas.sh`, `restaurar-ensaio.sh`, `backup.sh` (o
  `webapp.env`, com `APP_KEY` e `SESSION_SECRET`, fica no cofre, não na cópia
  externa) e `ensaio-local.sh`. O modo de hoje (com PHP) de cada um fica só
  até D+1, para o R2 (§8.12), e sai na limpeza (§8.13).
- **Memória e disponibilidade:** sai o FPM (24 processos, ~1,5 GB) e entra o
  Node com todos os módulos: medir e acertar o `MemoryMax` (hoje 1536M, medido
  só com Intranet e Documentos). Um restart do Node passa a derrubar o portal
  inteiro: considerar duas instâncias atrás de um `upstream` para publicar sem
  derrubar. O Redis passa a ser crítico para entrar.

### 8.9 Ensaio

- **Nível 1, local** (`deploy/vps/ensaio/ensaio-local.sh`, modo novo sem
  PHP): tudo no Node, tradutor, timers, `permissoes.sh` sem PHP, canal sem
  rastro com 413 e 502 provocados e nada nos logs.
- **Nível 2, VPS de testes com dados fictícios:** (1) provisionar como a
  produção estará na véspera (PHP no ar, Node instalado sem publicar); (2)
  semear com `scripts/ambiente-testes.php <banco> --portal-de-testes`; (3) os
  testadores usam o PHP por um dia, para gerar dado novo; (4) a TI executa o
  roteiro da virada, cronometrado; (5) os testadores rodam o roteiro no app
  novo; (6) a TI executa o R2, cronometrado (§8.12), com uma correção do
  Node publicada entre a virada e o R2 (para ensaiar a republicação do
  código do passo 9): restaura o retrato da virada, religa o PHP e confere
  que ele abre o que existia antes do D, que o `cron.executor` ficou `php`,
  que uma denúncia aberta no app volta com o mesmo protocolo e a mesma chave
  (passando pela conversão de volta, se houver), sem nada nos logs, e que a
  comissão do canal recebe a notificação dela, que um endereço antigo aberto
  no D volta ao PHP (sem redirecionamento guardado no navegador), que um
  navegador que usou o app no D (favorito de `/app/` e app instalado) cai
  no PHP, e que nenhum e-mail já enviado pelo Node sai de novo; (7) refazer
  a virada. Nos passos (4) e (7), as migrações do D rodam com a mesma conta
  de DDL da produção, nunca como root.
- **Nível 2 com a cópia anonimizada**, se o dono aceitar os riscos que sobram
  (DP-39) e a nova verificação independente aprovar o anonimizador (DP-44)
  (§10, item 10): repetir o nível 2 sobre uma cópia da produção anonimizada
  pelo [guia, §4.3](../../docs/ambiente-de-testes.md#43-passo-a-passo) (o
  dump vai de servidor para servidor, a anonimização roda na instância
  descartável e só a cópia anonimizada chega ao VPS de testes), com as
  tabelas novas do Node já na classificação do anonimizador. É o ensaio que
  mostra volume e formas reais com os testadores; a cópia não traz os
  arquivos (a conferência dos arquivos fica no nível 3) e é apagada no fim
  ([guia, §4.7](../../docs/ambiente-de-testes.md#47-no-fim-do-teste-apagar)).
  Sem as duas decisões, este passo não acontece e o volume real é visto só no
  nível 3.
- **Nível 3, técnico, na máquina da produção** (sem levar dado real para outro
  servidor): `unificar-restaurar-ensaio --manter` cria um banco e uma pasta de
  ensaio; uma segunda instância do Node na caixa da unit, sem saída de rede,
  sem e-mail e sem rotinas, aponta para eles; rodar a conferência dos arquivos
  referenciados, decifrar a senha do SMTP com a `APP_KEY` (sem enviar), as
  contagens, as migrações do D (com o tempo de cada uma, rodadas com a mesma
  conta de DDL da produção), o `schema-confere` pelo caminho escolhido para
  o D (§8.11, passo 10), o tradutor sobre os links reais das notificações,
  as telas principais com uma conta da TI, e medir. Anotar também o tempo do
  próprio `unificar-restaurar-ensaio` (banco e arquivos reais, baixados da
  cópia externa) e o de um dump do banco real (o `mariadb-dump` do banco de
  ensaio, ou o do `unificar-backup` diário): somados à cópia e à reinserção
  do canal medidas no nível 2, são o tempo do R2 sobre o volume real
  (§8.12). Apagar tudo no fim (é uma cópia completa de dados de saúde e de
  RH).

### 8.10 Janela, calendário e comunicação

- **Janela:** um dia de menor movimento, combinado com a enfermagem do
  plantão; fora de fechamento de mês e de escala, fora das trocas de plantão
  (7 h e 19 h). Janela técnica de 60 a 90 min, mais o tempo das migrações do
  D, se houver (medido no nível 3 do ensaio), e 1 h de conferência pelos
  usuários-chave, com decisão formal de seguir ou acionar a contingência
  (§8.12; o tempo do R2, também medido no nível 3, diz quanto o portal fica
  fora se ela for acionada). Durante a janela:
  chamados e avisos em papel nos setores críticos; o canal de denúncias mostra
  só a página de manutenção, sem log.
- **Calendário:** T-30 anúncio; T-21 ensaio completo no VPS de testes com o
  roteiro; T-14 congelamento do código (só correção; nenhuma migração do
  porte vai mais para a produção antes do D, §2, item 4) e apresentação das
  telas novas aos usuários-chave; T-7 pré-condições e segundo aviso a todos; T-1
  snapshot, ensaio de restauração e reunião de seguir ou não; D; D+1 (fim da
  contingência e começo da limpeza); D+7; D+30 (balanço da estabilização: um
  ciclo mensal das rotinas e o primeiro ensaio mensal de restauração, já sem
  volta ao PHP).
- **O que comunicar:** data, hora e duração; todos entram de novo com o mesmo
  usuário e a mesma senha; favoritos, links de e-mail e QR continuam
  funcionando; o código do 2FA continua no mesmo aplicativo; a senha do e-mail
  pessoal do Meu espaço precisa ser digitada de novo; o que mudou de propósito
  (sair exige clique, a sessão cai em 12 h, o mesmo código de 2FA não vale
  duas vezes); onde pedir ajuda, com horário estendido da TI nos 3 primeiros
  dias.

### 8.11 Runbook do dia D

1. Página de manutenção no ar (sem log para as rotas do canal).
2. Conferir que não há cron rodando; desligar o timer do PHP
   (`systemctl disable --now unificar-cron.timer`); `cron_secret` vazio; se a
   hospedagem antiga ainda existir, o cron do painel dela desligado (§8.5).
3. Contagens por tabela, `unificar-backup` (anotar o ID do snapshot da
   virada), dump local extra em `/srv/unificar/backups` (modo 0600), contagem
   de arquivos e de bytes por pasta de uploads.
4. `scripts/migrate.php --status` sem pendência (ele não vê as da
   `sql/migrations/node/`, que rodam no passo 10).
5. `settings` `cron.executor = 'node'`, pelo
   `unificar-executor node --confirmar`, sempre depois do retrato do passo 3.
6. Salvar, para a contingência até D+1 (§8.12), a configuração do Nginx do
   PHP e uma cópia 0600 do `/etc/unificar/unificar.env` e do
   `/etc/unificar/publicar.conf` de antes do D, fora da cópia externa (o
   `unificar.env` tem a chave do repositório do backup). O passo 10 muda os
   dois, e o `backup.sh` não guarda o `unificar.env`.
7. `systemctl disable --now php8.4-fpm`; `ACCOUNT LOCK` no usuário do PHP;
   apagar as sessões do PHP; se o `/app` chegou a ser usado na produção,
   apagar as chaves do `REDIS_PREFIX` (§8.4).
8. `permissoes.sh` sem PHP.
9. Conferir o `webapp.env` (`APP_KEY`, `MOODLE_*`, `MAIL_*`, `LOGIN_*`,
   `APP_URL`, `UPLOADS_URL=/uploads` — [`porte-aparencia.md`](porte-aparencia.md), XA4).
10. Aplicar o modo sem PHP, nesta ordem: `provisionar.sh` nas etapas nginx,
    systemd e sudoers; as migrações do D, se houver (lista e tempos da etapa
    11), pelo executor do Node com o usuário de DDL (a mesma conta dos
    níveis 2 e 3 do ensaio, com os privilégios conferidos contra a lista
    fechada; DROP só se alguma migração precisar); o `schema-confere`
    contra o banco (migração que falhou no meio ou `schema-confere`
    reprovado: parar e acionar o R2, §8.12, porque DDL no MariaDB não volta
    atrás sozinho). Hoje o `schema-confere` é um teste do vitest sobre o
    banco de testes e não vai no build de produção (`pnpm deploy --prod`):
    a etapa 11 define como ele roda aqui (um comando de produção no `dist/`
    que faz a mesma comparação, com a mesma lista de tabelas, ou um
    `mariadb-dump --no-data` levado a uma máquina com o vitest), e o
    caminho escolhido é cronometrado nos níveis 2 e 3; os privilégios do
    usuário do Node de novo (o `webapp_banco`, hoje na etapa webapp do
    `provisionar.sh`), para as tabelas e colunas novas; se a cifra do 2FA for no D, o comando que cifra
    os segredos (§8.4); ligar a unit do Node. Tudo isso medido no ensaio. O
    Node, o Redis, o Chromium e o build do commit da virada já estão no
    servidor desde T-7 (§8.1); se o commit mudou depois disso, publicar antes
    da janela, nunca durante.
11. Conferir `/healthz`, o PDF e a pasta de documentos.
12. `smoke-test --app --raiz --log-acesso`.
13. Conferência de arquivos referenciados igual à linha de base.
14. O tradutor com a lista de endereços antigos, conferindo que responde 302
    (não 301) até o fim da contingência (§8.7).
15. Disparar cada rotina à mão e ver o journal limpo; ativar os timers.
16. E-mail de teste e fila andando.
17. Login local, login pelo Moodle e 2FA.
18. Um usuário-chave por módulo faz o seu fluxo principal: upload e download de
    anexo do chat e do RH, um documento, uma OS, uma ligação da busca fonada.
19. Canal de denúncias: abrir e acompanhar, e conferir que nada aparece no
    access log nem no error log.
20. Decisão formal de seguir ou acionar a contingência (R2), com os
    usuários-chave, pelos critérios da §8.12.
21. Contagens de novo e tirar a página de manutenção.
22. Aviso geral.
23. Acompanhar o journal do `unificar-webapp` e o access log por 2 h.
24. D+1: rotinas da madrugada, backup e `systemctl --failed` vazio; fim da
    contingência e começo da limpeza (§8.13).

### 8.12 Contingência

Não há prazo de retorno ao PHP (decisão do dono de 23/12/2026; §10, item 1).
Fica uma contingência curta, o R2, até a manhã de D+1: prazo confirmado pelo
dono em 23/12/2026 (resposta "Manter a rede"). Depois dela, só correção para
frente. Os critérios para acioná-lo seguem como proposta (abaixo); quem dá a
ordem fica para o dono decidir (ainda sem proposta).

**R2, "volta ao retrato".** Restaura o retrato da virada (o snapshot do passo
3 do runbook, tirado com a página de manutenção no ar e o cron do PHP
desligado, antes das migrações do D) e religa o PHP do commit da virada sobre
ele. Como o PHP roda só sobre o retrato anterior ao D, o R2 não restringe o
porte (§2, item 1), com uma exceção: o canal de denúncias, cujas linhas
gravadas depois do D voltam ao retrato (passo 7). Perde-se o que foi digitado
depois do D; a lista do que redigitar sai da auditoria guardada no passo 3,
para quem tem direito de ver. Passos, escritos e ensaiados na etapa 11
(§8.9):

1. Página de manutenção (sem log nas rotas do canal).
2. Parar o Node: `unificar-executor php --confirmar` desliga os timers das
   tarefas do Node e espera as que estão rodando (o `cron.executor` que ele
   grava se perde na restauração; o passo 4 o grava de novo);
   `systemctl disable --now` da unit do Node, para ela não voltar num
   reboot; voltar as cópias do `unificar.env` e do `publicar.conf` guardadas
   no passo 6 do runbook (modo com PHP, `TAREFAS_NODE=0`), para um
   `provisionar.sh` rodado depois não religar o modo sem PHP.
3. Guardar o que o retrato vai apagar, em arquivos 0600 em
   `/srv/unificar/backups`: (a) um dump do banco de depois do D, de onde saem
   a lista do que redigitar (da `audit_log`, só ids, módulo, ação e entidade;
   o canal não audita) e as mensagens da fila que o Node já enviou; (b) à
   parte, as linhas de `rh_complaints` e das mensagens do canal criadas
   depois do D (elas não têm quem denunciou, por desenho) e os anexos delas.
   O canal não tem auditoria nem como avisar quem denunciou: por isso a
   cópia.
4. Restaurar o banco do retrato da virada, com `DROP DATABASE` e
   `CREATE DATABASE` antes de importar: o dump não tem `CREATE DATABASE`, e
   importar por cima deixaria as tabelas criadas no D, ou depois, com dados
   de depois do D. O dump local extra do passo 3 do runbook evita baixar o
   banco da cópia externa. Logo depois, `unificar-executor php --confirmar`
   de novo, para gravar `cron.executor = php` no banco restaurado. Não se
   conta com o valor do retrato: se o `node --confirmar` rodou antes do
   retrato, ele traz `node`, e então o `estado` sai com 1, o
   `destravar-php` avisa e qualquer `provisionar.sh` com a etapa systemd
   desliga o timer do PHP: a fila, as vacinas e as preventivas parariam sem
   erro.
5. Restaurar os arquivos (`uploads/` e os anexos de `storage/`) numa pasta
   vazia e trocar pela atual (ou `rsync --delete`), para não ficarem órfãos,
   com dado de saúde e de RH, os anexos gravados depois do D. Depois,
   `permissoes.sh` no modo de hoje (o do PHP), para o usuário do PHP voltar a
   ser dono das pastas restauradas.
6. Fila e rotinas: o retrato traz como `pending` o que o Node enviou no D.
   Antes de religar o timer do PHP, marcar como enviadas no banco restaurado
   as mensagens que o dump do passo 3 mostra enviadas. Os avisos das rotinas
   que o Node já deu (vencimentos, vacinas, aniversariantes) podem sair de
   novo, porque as marcas de deduplicação voltam às de antes do D: aceitar e
   avisar (passo 11), ou copiar as marcas do dump, se o ensaio mostrar que é
   simples.
7. Reinserir as denúncias copiadas, com o mesmo protocolo e o mesmo resumo da
   chave, para o acompanhamento continuar funcionando, e devolver os anexos à
   pasta. Se uma migração do D mexeu nessas tabelas, no resumo da chave ou no
   caminho dos anexos, as linhas passam antes pela conversão de volta (§2,
   item 1). O PHP só avisa a comissão na abertura e na mensagem de quem
   denunciou (`notifyCommittee`, `notifyReply`), e o retrato não tem as
   notificações que o Node deu: na reinserção, recriar para a comissão uma
   notificação por denúncia ou mensagem reinserida, no formato do PHP e com
   a hora truncada (como o `truncarHoraDasNotificacoes`); se o ensaio
   mostrar que não é simples, avisar a comissão por fora, sem protocolo em
   canal aberto. Nada disso passa por log nem por auditoria. A cópia do
   passo 3 (b) é destruída logo depois.
8. Nginx, systemd, sudoers e scripts no modo PHP: o `provisionar.sh` no
   modo de hoje nessas etapas, a partir do `unificar.env` do passo 2 (a
   configuração do Nginx salva no D, passo 6 do runbook, fica de reserva).
   A etapa scripts volta o `unificar-publicar` e o `publicar.conf` do modo
   PHP. A etapa systemd liga o `unificar-cron.timer`, porque o executor já é
   `php` (passo 4): desligá-lo logo em seguida
   (`systemctl disable --now unificar-cron.timer`); ele volta no fim do
   passo 9, depois de conferido o código. O modelo do modo
   PHP traz três acréscimos escritos na etapa 11: as **rotas novas do canal
   de denúncias** num `location` sem `access_log` e com `error_log /dev/null`,
   que redireciona para o canal do PHP (quem abriu denúncia no D guardou o
   endereço novo e não pode deixar IP e hora no log do modo PHP); `/app/`
   respondendo 302 para `/`; e `/app/sw.js` respondido com 200 por um service
   worker que se desregistra e recarrega as abas. Este último é preciso
   porque quem usou o app no D tem o service worker instalado: ele responde
   as telas de `/app/` do cache, sem passar pelo servidor (o 302 nunca seria
   visto), e a tela quebraria nas chamadas à API. O ensaio diz se vale somar
   `Clear-Site-Data` nas respostas de `/app/`.
9. `unificar-executor destravar-php --confirmar`; religar o PHP-FPM
   (`systemctl enable --now php8.4-fpm`). Só então conferir que a pasta do
   código tem o PHP do commit da virada: se uma correção publicada depois do
   D trocou o código, republicar o commit da virada, como o usuário de
   deploy, com o `unificar-publicar --ref <commit da virada>` e as opções
   `--sem-migracao --sem-webapp --sem-backup --sem-smoke`. Antes do
   destravar e do PHP-FPM no ar, o `publicar.sh` falharia no backup (o
   usuário do banco do PHP travado) e no reload do PHP-FPM; sem
   `--sem-webapp`, ele religaria o Node; o banco acabou de ser restaurado,
   e o smoke é o do passo 11. Por último, religar o timer do PHP
   (`systemctl enable --now unificar-cron.timer`).
10. Apagar as chaves do `REDIS_PREFIX` (sessões do Node e bilhetes do canal).
11. `smoke-test` sem `--app` e `conferir-telas`; tirar a página de
    manutenção; avisar todos: entrar de novo, redigitar o que foi feito
    depois do D, e e-mails e avisos que podem chegar repetidos.

Como o tradutor responde 302 até D+1 (§8.7), nenhum navegador guarda
redirecionamento para o app. O tempo do R2 é o do roteiro cronometrado no
nível 2, com a restauração medida no nível 3 sobre o volume real: o tempo do
`unificar-restaurar-ensaio` (banco e arquivos reais), mais o do dump do
banco de depois do D (passo 3 (a), do tamanho do banco real) e a cópia e a
reinserção do canal (§8.9). É esse número que vai para a janela (§8.10) e
para a decisão de quem dá a ordem de acionar o R2 e com quais critérios
(§10, item 1). O antigo R1, sem restauração, estava estimado em 15 a 20
min. Avaliar no ensaio uma cópia local dos `uploads/` no passo 3 do runbook,
para o R2 não depender da rede da cópia externa. Essa cópia local, se for
feita, existe com ou sem o R2 e é destruída na limpeza de D+1 (§8.13); o dump
de depois do D e os arquivos que sobrarem da troca de pasta entram no prazo
de destruição (§10, item 15).

**Critérios para acionar o R2 (proposta):** login falhando para muita gente;
rotina clínica sem contorno por mais de 2 h (busca fonada, vacinação,
atestados); perda ou corrupção de dado; canal de denúncias aparecendo em
algum log; Node reiniciando em laço; migração do D que falhou no meio ou
`schema-confere` reprovado (runbook, passo 10). Passada a manhã de D+1, os
mesmos problemas viram correção para frente, com prioridade máxima.

> **Até 23/12/2026** havia também o R1, "volta com os dados" (o padrão):
> religar o PHP sobre o banco atual durante um prazo de retorno de 30 dias
> (proposta), com o `unificar-executor php` fechando como `INTERROMPIDO` as
> mensagens da fila que o Node deixou reservadas. Isso obrigava o app a gravar
> no formato que o PHP lê, proibia `ALTER` em tabela legada até o fim do prazo
> e pedia o PHP do commit da virada conferido de vez em quando contra o banco
> atual. A decisão do dono tirou o R1 e o prazo; o que só existia para ele
> está na lista da etapa 11 (§5).

### 8.13 Depois da contingência: limpeza

Quando o R2 expira (manhã de D+1, prazo confirmado pelo dono em
23/12/2026):

- `apt purge php8.4-*` e retirar o PPA; apagar pool, socket, sessões do PHP,
  `unificar-cron.*`, o código PHP do servidor (ficam `uploads/` e
  `storage/uploads`), `storage/logs` (o `php_errors.log` pode ter dado
  pessoal), `storage/cache` e `modules/rh/storage/cache` (cache do painel do
  RH com nomes, "digitando" do chat, cache de Documentos) e
  `modules/documentos/logs`; guardar uma cópia do `config.php` no cofre e
  apagar a do servidor; `DROP USER` do usuário do PHP no banco.
- Trocar o 302 do tradutor (e do bloco do canal) por 301 (§8.7): `ENDERECOS_ANTIGOS_PERMANENTE=1` no `webapp.env`, `provisionar.sh --somente nginx` e reiniciar o Node, sem commit ([`virada.md`](virada.md) §9, L2).
- Os itens "manter até a virada" da §6 que ainda existirem: `UPLOADS_URL`,
  contorno do EPERM, e o que o `deploy/vps` guardava para o R2: o script
  `unificar-executor`, com o `php` e o `destravar-php`; o modo com PHP dos
  scripts da §8.8 (`provisionar.sh`, `publicar.sh`, `permissoes.sh`,
  `smoke-test.sh` sem `--app`, `conferir-telas.sh`, `restaurar-ensaio.sh`,
  `backup.sh` e `ensaio-local.sh`); e o `unificar-php.conf` com os
  acréscimos da contingência. A chave
  `cron.executor` (valor `node`) fica: o comando das tarefas do Node só roda
  com ela e, sem ela, não faz nada, sai com 0 e não grava registro. Tirar
  essa checagem do Node só com mudança de código testada e publicada depois
  da estabilização.
- Também não esperam a limpeza: o executor de migrações, o usuário de DDL e
  o catálogo congelado entram na etapa 11 (§6, itens 16 e 20); a cifra do
  2FA vai no D ou logo depois (o código pode ser escrito antes, mas nada
  cifrado vai para produção antes do D; §6, item 18); os nomes de arquivo
  não têm obrigação de mudar e, se mudarem, é depois do D (§6, item 17).
- Destruir a cópia local dos `uploads/` do passo 3 do runbook, se tiver sido
  feita, e as cópias do `unificar.env`, do `publicar.conf` e da configuração
  do Nginx do passo 6, haja ou não R2. Destruir, no prazo decidido, o
  snapshot da virada, o dump extra e os pacotes do backup interno (§10,
  item 15).
- `ambiente-testes` e `anonimizar-copia` (N14): em TS, ou acompanhando o
  esquema, antes da primeira mudança de esquema, que pode vir antes desta
  limpeza.

---

## 9. Riscos

| Risco                                                                                                                                                         | Mitigação                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Escopo:** tudo precisa estar portado antes do D; um módulo atrasado atrasa tudo, com o PHP congelado o tempo todo                                           | Ordem por dependência e risco (§5); cortes de escopo decididos cedo (§10, item 5); medir o ritmo a cada etapa                                                                                                                                                                                                                                              |
| **Big bang:** todos os defeitos aparecem no mesmo dia, em todos os setores de um hospital 24 h                                                                | Ensaio completo, usuários-chave, plano em papel, contingência R2 pronta e cronometrada até D+1 (§8.12); depois, correção para frente com horário estendido da TI                                                                                                                                                                                           |
| Sem volta com os dados: passada a manhã de D+1, um defeito grave só se resolve corrigindo para frente                                                         | Ensaio completo e roteiro dos testadores aceito antes do D; critérios do R2 claros na janela e até D+1 (§8.12); horário estendido da TI; correção sempre com teste                                                                                                                                                                                         |
| Mudança de esquema antes do D quebra o PHP de produção, ou as migrações do D alongam a janela                                                                 | Antes do D, só o que o PHP tolera, espelhado no `schema.sql` e aprovado pelos goldens e pelos diferenciais, com a exceção do §2, item 4; migrações do D em `sql/migrations/node/`, que o PHP não aplica, numa lista fechada na etapa 11, com o tempo medido no nível 3 do ensaio e somado à janela (§8.10); migração que falha no meio aciona o R2 (§8.12) |
| `APP_KEY` ausente ou diferente: senhas do SMTP, da caixa IMAP e chave da IA ilegíveis; fila retida em silêncio; depois da cifra do 2FA, ninguém com 2FA entra | Diferencial cifra no PHP e decifra no Node; conferência no ensaio técnico; teste de envio no D; antes da cifra do 2FA, a chave do cofre conferida no nível 3 (§8.4)                                                                                                                                                                                        |
| Rotinas em dobro (OS de preventiva e e-mails duplicados) ou sem rodar (alertas de vacina, vencimentos, calibração)                                            | Trava dupla, executor único, `ACCOUNT LOCK` do PHP, primeira rodada à mão (§8.5)                                                                                                                                                                                                                                                                           |
| **Canal de denúncias:** o anonimato pode cair por fora do código (logs das telas, 413/502, redirecionamento, CDN, log do Node, limite por IP)                 | Cada ponto com teste próprio; revisão de segurança própria antes do D; ensaio com erros provocados                                                                                                                                                                                                                                                         |
| Endereços antigos sem tradução (QR colados, links públicos, e-mails antigos); tradutor virando redirecionamento aberto                                        | Lista de padrões do código e do banco, e2e de cada destino, destino sempre relativo                                                                                                                                                                                                                                                                        |
| Com o Node dono de todas as pastas de dados, um furo no Node alcança mais arquivos                                                                            | Pastas privadas sem travessia para o Nginx; download só pela API com permissão por tipo                                                                                                                                                                                                                                                                    |
| Saída de rede do Node (SMTP, Moodle, IA, IMAP arbitrário) desfaz o bloqueio de hoje e abre SSRF                                                               | Units separadas com saída restrita; trava de SSRF portada; decisão sobre o e-mail pessoal                                                                                                                                                                                                                                                                  |
| Um processo só: queda do Node derruba o portal; memória medida só com dois módulos; Redis crítico                                                             | Medir com todos os módulos; duas instâncias; Redis monitorado                                                                                                                                                                                                                                                                                              |
| Ninguém troca a senha de um administrador sem o PHP (visão de contas)                                                                                         | Decisão antes do D (§10, item 7)                                                                                                                                                                                                                                                                                                                           |
| Dados de formato estranho na produção (flags 2, datas zero, texto não UTF-8, hashes antigos)                                                                  | Consultas de contagem na estrutura real (§8.2) e ensaio técnico                                                                                                                                                                                                                                                                                            |
| Ensaio com dados reais limitado (cópia anonimizada não aprovada, sem arquivos)                                                                                | Ensaio técnico da TI na própria máquina da produção (§8.9)                                                                                                                                                                                                                                                                                                 |
| Mudar de servidor e de sistema no mesmo dia, se a produção ainda estiver na hospedagem                                                                        | Pré-etapa com semanas de folga (§1)                                                                                                                                                                                                                                                                                                                        |
| LGPD: snapshot, dump extra, sessões e logs do PHP e pacotes do backup são cópias de dados de saúde e de RH                                                    | Prazo de destruição decidido e registrado (§10, item 15)                                                                                                                                                                                                                                                                                                   |
| Formulário aberto antes do D e enviado depois perde o que foi digitado (uma denúncia, uma OS, uma ligação da CCIH)                                            | Página de manutenção antes; aviso; página "abra de novo"; para o canal, nada é guardado nem registrado                                                                                                                                                                                                                                                     |
| Alertas que não chegavam (`mail()` da manutenção no VPS) passam a chegar todos de uma vez                                                                     | Avisar os usuários; decidir o volume (§10, item 23)                                                                                                                                                                                                                                                                                                        |
| Redirecionamento 301 guardado pelo navegador prende o usuário em `/app/` depois de um R2                                                                      | 302 até o fim da contingência (D+1), 301 só depois (§8.7); no modo PHP, `/app/` responde 302 para `/` e `/app/sw.js` desregistra o service worker instalado no D (§8.12)                                                                                                                                                                                   |
| Instalar Node, Redis, Chromium e build dentro da janela do D                                                                                                  | Instalado sem publicar desde T-7 (§8.1); na janela só se troca o Nginx e se liga a unit                                                                                                                                                                                                                                                                    |
| Rotinas separadas em timers perdem a ordem de hoje (backup antes da limpeza; avisos do RH antes de zerar as marcas)                                           | Encadear ou manter num comando só, com diferencial (§4.2)                                                                                                                                                                                                                                                                                                  |
| R2 apaga denúncias feitas depois do D sem como avisar quem denunciou                                                                                          | Copiar e reinserir as linhas e anexos do canal antes e depois de restaurar, com a conversão de volta quando uma migração do D mexer no canal (§2, item 1; §8.12)                                                                                                                                                                                           |
| R2 reenvia e-mails que o Node já mandou e repete avisos das rotinas                                                                                           | Marcar como enviadas as que o dump de depois do D mostra enviadas; avisos repetidos no aviso geral (§8.12)                                                                                                                                                                                                                                                 |

---

## 10. Decisões do dono

Cada item tem uma proposta; o dono confirma ou escolhe outra.

1. **Prazo de retorno: decidido em 23/12/2026 — não há.** Palavras do dono:
   "não precisa fazer a portabilidade de forma que o sistema funcione ainda
   no PHP antigo, a prioridade é migrar tudo para webapp". O R1 ("volta com
   os dados") deixou de existir, e o app novo passa a ser o único dono do
   banco depois do D (§2, item 1). Antes, a proposta era 30 dias
   (alternativas: 14 ou 60). **Contingência R2: prazo confirmado pelo dono
   em 23/12/2026** (resposta "Manter a rede"): restaurar o retrato da
   virada e religar o PHP do commit da virada, perdendo o que foi digitado
   depois, vale até a manhã de D+1; depois, só correção para frente (§8.12).
   **Fica para o dono:** com quais critérios acioná-la (proposta na §8.12)
   e quem dá a ordem (ainda sem proposta), sabendo o tempo do R2 medido no
   nível 3 do ensaio (§8.9).
2. **Data e janela do D** e o tempo máximo de portal fora do ar que o hospital
   aceita (proposta: 60 a 90 min de janela técnica, mais o tempo das
   migrações do D medido no nível 3 do ensaio; se o R2 for acionado, mais o
   tempo dele, também medido no nível 3).
3. **Onde a produção está hoje.** Se ainda estiver na hospedagem, aprovar levar
   o PHP como está para o VPS semanas antes do D.
4. **Congelar o PHP** durante o porte: só correções urgentes de segurança,
   LGPD ou perda de dado, repetidas no TypeScript. Exceção proposta (§2,
   item 4): publicar o PHP, sem mudar código, só para levar uma migração do
   porte que ele tolera, aprovada pelo dono caso a caso, com backup, antes de
   T-14 e espelhada no `schema.sql` ou no `sql/modules`. A alternativa é
   rodar todas as migrações do porte no D (a do 2FA, §8.4, inclusive).
   **Decidido em 24/12/2026:** "Não precisa se preocupar com o sistema
   atual, apenas com o novo." Nenhuma correção mais no PHP, nem urgente
   (§2, item 4); a exceção proposta acima não muda código PHP e continua
   como estava.
5. **Escopo e correções urgentes.**
   - Cortes possíveis no D (cada um reduz horas, §11.7): backup e restauração
     pela tela (trocar por dump do MariaDB + cópia externa + tela de status:
     proposta), Assistente, e-mail pessoal do Meu espaço, sonda de exposição,
     tela de Atualizações de banco.
   - **Assistente e e-mail pessoal: aprovado pelo dono em 27/12/2026**
     (resposta "Aprovo" às três escolhas do Meu espaço). Os dois são
     portados inteiros, cada um atrás de um interruptor (`ia.ativo`,
     desligado por padrão; `meu.email.ativo`, ligado como no PHP), de modo
     que o corte no D seja só desligar: o item some do menu e as rotas
     respondem 404
     ([`porte-meu-espaco.md`](porte-meu-espaco.md#4-decisões), DMS2). Na
     mesma resposta, os modelos e preços do Assistente vêm só da
     configuração (tela Administração > "Assistente (IA)" ou `IA_MODELOS`
     no ambiente do servidor), nunca escritos no repositório (DMS6); sem a
     lista, o Assistente fica indisponível e a tela do administrador avisa.
     A terceira escolha aprovada é o lembrete (item 21).
   - **Correções urgentes no PHP: feitas em 12/12/2026.** Os cinco
     candidatos do levantamento foram corrigidos no PHP, cada um com teste de
     regressão e verificação independente
     ([correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-12122026)): o QR do 2FA
     feito na própria página, sem host externo na tela (U1, item N1); a
     auditoria do RH só com ids e nomes de campos (U2, RH2); a limpeza de
     órfãos que não apaga mais certificados e advertências (U3, RH1); a
     pesquisa anônima sem horário nem número que liguem a resposta à pessoa,
     com a migração 023 (U4, RH10); e o XSS dos avisos de Documentos (U5,
     DOC7). O app novo porta cada um já com a correção. **Fica para o
     dono:** rodar as consultas somente leitura e, depois do backup, os
     scripts com `--aplicar` (U2, U4); avisar as pessoas com o segredo do 2FA
     exposto para reconfigurar, ou decidir forçar a desativação em massa
     (U1); recuperar do backup os arquivos já apagados (U3); decidir se trava
     a troca "anônima" ↔ "identificada" com respostas registradas (U4); e
     decidir se as outras telas do PHP passam a servir o Bootstrap localmente
     (ou com SRI) até o D (U1).
   - **Correções urgentes no PHP: mais três em 23/12/2026**, autorizadas
     pelo dono, no mesmo formato
     ([correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026)): a rotina de vencimento de Documentos que
     parava com título longo (U6, DOC9, PDI4); editar na Manutenção sem
     apagar o equipamento, o responsável e o setor que saíram da lista (U7,
     MAN3 e MAN6, PDM1); e o SVG com script na Aparência (U8, N8, PDA1). O
     app novo já trata os três. **Na produção, nesta ordem** (passos
     documentados em `docs/correcoes-legado.md`, §5 item 12 e §6 item 11):
     antes de publicar, as consultas somente leitura
     `documentos-titulo-longo-producao.sql`,
     `manutencao-vinculos-perdidos-producao.sql` e
     `aparencia-svg-producao.sql`; junto com a publicação, o cabeçalho dos
     `.svg` de `uploads/branding/` no servidor web (o `.htaccess` novo na
     hospedagem, conferido com `curl -sI`; no VPS,
     `provisionar.sh --somente nginx` e o teste de fumaça com `--raiz`);
     depois do backup,
     `scripts/aparencia-svg-conferir.php` sem e com `--aplicar`, e
     `scripts/manutencao-vinculos-perdidos.php --publicado-em='<hora da publicação>'`
     sem e com `--aplicar` (sem a data, o `--aplicar` recusa), cada um
     rodado de novo no fim para conferir que não sobra nada; a U6 não tem
     script (a próxima rodada do cron avisa quem ficou sem aviso). Esses
     passos continuam valendo com a decisão de 23/12/2026 (sem prazo de
     retorno, item 1): a correção é no PHP de produção e vem antes da
     virada. **Fica para o dono:** passar à manutenção a lista das OS,
     locais e checklists para conferir à mão (U7); e se o app
     passa a percorrer o SVG pelo espaço de nomes, como o PHP, e a aceitar o
     que o Illustrator grava (entidades `ns_*` da Adobe e `<style>` em
     CDATA), que o PHP voltou a aceitar no ajuste da verificação, e o
     `<switch>` por idioma (`systemLanguage`), que o PHP aceita desde a
     rodada 2 (U8).
   - **Decisão do dono em 23/12/2026: o resto do tipo da U7 fica para o app
     novo.** Não haverá correção no PHP para os formulários de fora da
     Manutenção com o mesmo defeito (editar apaga o vínculo com o que ficou
     inativo): no RH, departamento e cargo do funcionário, cargo, vaga do
     recrutamento, comunicado e pesquisa (que, ao perder o departamento,
     passam a valer para todos); em Documentos, o indicador; no
     Planejamento, responsável do plano, do item e do cartão e membros do
     quadro; na Administração, os membros do grupo. Também fica como está a
     saída da rotina de vencimentos do RH, que escreve o nome do funcionário
     no journal do cron (não é efeito da U6). O defeito continua na produção
     até a virada, e os registros que perderem o vínculo até lá ficam como
     estiverem (não há como recuperar o valor antigo). O app não repete
     nenhum deles: o valor gravado continua aceito mesmo inativo e aparece
     marcado "(inativo)", e escolher um inativo novo continua recusado.
     Documentos parte 2 já faz assim (XI4, PDI24); o Planejamento e os
     grupos da Administração ganham a correção na junção de cada um ao
     branch principal; o RH já nasce assim na etapa 6, com a rotina de
     vencimentos escrevendo só ids e contagens.
6. **Defeitos do PHP que mudam regra de negócio** (o resto entra como correção
   no app, §2, item 3): **PD2** (documentos de setor removido viram
   institucionais, visíveis a todos, ou a mensagem muda); **PD15** (quais
   transições do fluxo de aprovação valem); **PD19** (tamanho de fonte padrão
   do documento novo quando o layout não tem um). E as decisões tomadas por
   padrão ainda pendentes das notas da versão
   ([§7](../../docs/notas-da-versao.md#7-decisões-tomadas-por-padrão-precisam-do-aval-de-quem-usa)),
   como DP-25 e DP-26: não haverá PHP para cair de volta no comportamento
   antigo.
7. **Senha de administrador sem o PHP:** a visão de contas de hoje não enxerga
   administradores. Opções: a visão passa a incluir administradores e a troca
   de senha de admin exige na própria rota a senha atual e o 2FA (o mais
   simples); um verificador separado fora do alcance do SQL do Node (o mais
   forte, item 25 do §11 do piloto); ou um comando de root por SSH.
8. **Acessos padrão das contas criadas pelo login do Moodle**
   (`moodle.default_access`) no modelo de micropermissões.
9. **Teto absoluto de sessão de 12 h** no app novo, diante dos plantões de
   12 h: manter, subir ou desligar.
10. **Ensaio com dados reais:** aceitar os riscos da cópia anonimizada (DP-39)
    e encomendar a nova verificação independente (DP-44), ou ficar com dados
    fictícios mais o ensaio técnico da TI na máquina da produção (proposta,
    até as duas decisões).
11. **Cadência das rotinas:** manter de hora em hora (proposta) e passar a fila
    de e-mail para cada 5 min. **Fila: decidido pelo dono em 23/12/2026 —
    "Espaçar as tentativas".** A fila continua a cada 5 min e a 1ª tentativa
    de uma mensagem sai na primeira rodada; depois de uma falha que gasta
    tentativa, a próxima só vem passados 60 min
    (`Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos`, o único lugar do
    valor). As 3 tentativas cobrem cerca de 2 h, como o cron de hora em hora
    do PHP; no pior caso com o servidor recusando a conexão ou respondendo
    logo, uma mensagem leva **cerca de 2 h 20 min** do enfileiramento à falha
    definitiva (antes, até cerca de 18 min, com ~10 min entre a 1ª e a 3ª
    tentativa; o mesmo critério de `porte-nucleo.md` §21.4). Com o servidor
    calado (aceita a conexão e não responde), cada mensagem gasta o
    `mail.timeout` e a rodada fica longa: com 300 pendentes e 15 s, passa dos
    55 min do prazo da unit, o resto do lote fica para a rodada seguinte e as
    tentativas atrasam (a 1ª das últimas pode passar de 1 h). Sem coluna
    nova: a marca da última tentativa é o `reserved_at` com `reserved_by`
    nulo, que o PHP lê como uma reserva vencida em 10 min e processa
    normalmente (provado contra o PHP de verdade). Desde 23/12/2026 isso
    deixou de ser requisito: o retorno R1 não existe, e na contingência R2
    (só até a manhã de D+1, item 1) o PHP volta sobre o retrato da virada,
    de antes de o Node rodar a fila, sem marca nenhuma (§8.12). A falha de
    configuração (retida) não espera; a linha que derruba a tarefa espera
    como as outras; o "Processar agora" da etapa 3 pode ignorar a espera
    (`ignorarEspera`), se o dono quiser; a rodada, o `--simular` e a
    estatística da fila contam as que esperam e dizem quando a primeira volta
    (`porte-nucleo.md` §21, XN31).
12. **Saída de rede do Node para o e-mail pessoal:** aceitar servidores IMAP
    arbitrários com trava de SSRF numa unit própria, ou não portar o e-mail
    pessoal. **Padrão aplicado na etapa 8, à espera do dono** (DMS3, item
    28): IMAP e SMTP de qualquer host público, com a saída do VPS fechada
    até `MEU_EMAIL_SAIDA=1`.
13. **Configuração de e-mail:** manter o bloco do arquivo (vira `webapp.env`) e
    o `mail.lock`, ou deixar só a tela.
14. **Endereços antigos:** tradutor para sempre (proposta, por causa dos QR
    impressos), com 302 até o fim da contingência (D+1) e 301 depois (§8.7),
    ou reimprimir as etiquetas com o endereço novo.
15. **Prazo de destruição**, depois da contingência (D+1): snapshot da virada,
    dump extra, logs e sessões do PHP, pacotes do backup interno, `config.php`
    no servidor; se o R2 for acionado, também o dump do banco de depois do D
    e os arquivos que sobrarem da troca de pasta (a cópia do canal é
    destruída logo depois da reinserção, §8.12). A cópia local dos
    `uploads/` do passo 3 do runbook, se houver, e as cópias do
    `unificar.env`, do `publicar.conf` e da configuração do Nginx do passo 6
    são destruídas na limpeza de D+1, haja ou não R2 (§8.13).
16. **Cifra do segredo do 2FA:** proposta, no D ou logo depois (não depende
    mais de prazo de retorno: decisão de 23/12/2026), por um comando do Node,
    depois de alargar a coluna (§8.4).
17. **Roteiro dos testadores:** quem reescreve, quando é cada rodada e o
    critério de aceite (proposta na §7.3).
18. **Comunicação e suporte:** quem avisa os setores, o treinamento dos
    usuários-chave, o plano em papel e o horário estendido da TI.
19. **Endereço do app:** manter `/app` no D (proposta, já testado) ou mover
    para a raiz depois.
20. **Retenção do chat** (LGPD): cumprir a retenção por canal com um job,
    apagar os anexos das mensagens excluídas, não gravar conteúdo na
    auditoria. Padrão adotado na etapa 10, a confirmar: rotina diária às
    03:40, depois do backup; texto e anexo da excluída apagados na hora;
    avisos do chat sem o trecho da mensagem; conversa direta sem prazo
    (como no PHP) — [`porte-chat.md`](porte-chat.md#195-decisões-do-dono-padrão-a-confirmar-pelo-dono), §19.5.
21. **Lembrete do Meu espaço: aprovado pelo dono em 27/12/2026 —
    implementado no app.** O lembrete da agenda vira aviso no sino (sem
    e-mail) por uma tarefa do agendador, `meu-lembretes` (executor único,
    timer a cada 5 minutos, fuso de São Paulo, sem aviso repetido; a saída
    só com contagens)
    ([`porte-meu-espaco.md`](porte-meu-espaco.md#4-decisões), DMS1). Antes,
    a proposta era implementar no worker ou tirar da tela.
22. **Canal de denúncias:** exceção para que o administrador global não leia
    denúncias fora da comissão; contar ou não as falhas do acompanhamento por
    IP.
23. **Volume de e-mails da manutenção** quando a fila passar a entregar o que
    o `mail()` não entregava. (Etapa 7b: o padrão é um e-mail por pessoa por
    aviso novo, só com o e-mail ligado na Administração; a contagem esperada
    está na DM106 de `porte-manutencao.md`.)
24. **Avisos de vencimento de Documentos** para gestores de setores que eles
    não veem: manter (como hoje) ou restringir ao escopo.
25. **RH parte (b): as decisões DR101 a DR140**
    ([`porte-rh.md`](porte-rh.md#22-decisões-da-parte-b-padrão-a-confirmar-pelo-dono),
    §22, mais DR136–DR138 na §29.4, DR139 na §33.2 e DR140 na §34.2),
    tomadas por padrão na etapa 6b e já aplicadas no app; cada uma se troca
    sem refazer o resto. As que mais pesam: a ligação férias–agenda pela
    coluna `vacation_id`, aplicada no D, e até lá pelo título `[vac:N]`
    (DR109); o aviso do conselho um por destinatário × funcionário × janela,
    contando o que o PHP já gravou (DR104, DR136); troca de plantão e modelos
    de turno sem tela no RH, como no PHP (DR110, DR111); a Agenda na grade do
    mês da Manutenção, sem as visões de semana e dia (DR112); o e-mail da
    vacina pela fila (DR138); as vagas das leituras pesadas, com 503 e
    `Retry-After` quando lotadas (DR139); e o compromisso que passa da
    meia-noite com a caixa "termina no dia seguinte" (DR140).
26. **RH parte (c): as decisões DR201 a DR221**
    ([`porte-rh-parte-c.md`](porte-rh-parte-c.md#4-decisões-tomadas-por-padrão-a-confirmar-pelo-dono),
    §4), tomadas por padrão nas etapas da parte (c) e já aplicadas no app
    (menos a DR217, que é a decisão de 23/12/2026 sobre o valor inativo);
    cada uma se troca sem refazer o resto. Em destaque:
    **DR204** — o administrador global lê as denúncias, como no PHP
    (paridade); a exceção do item 22 já está pronta e é só configuração:
    `RH_CANAL_ADMIN_GLOBAL=nao` faz o canal da comissão, o anexo, o item do
    menu e o aviso da hora cheia exigirem a chave `complaints.*` dada;
    **DR215** — a política de privacidade com data fixa de atualização e o
    texto do PHP, que promete guardar currículos por até 12 meses sem
    nenhuma rotina que aplique isso (PDR219): rotina de retenção ou outro
    texto; **DR218** — o backup leva as denúncias em claro: arquivo `0600`,
    cópia fora do VPS sempre cifrada, retenção curta e a restauração de
    ensaio pelo anonimizador (a guarda do backup é tarefa da etapa 11).
    As outras: o bilhete de uso único para abrir a denúncia (DR201), o
    recibo só na resposta (DR202), as falhas do acompanhamento por chave
    derivada (DR203), o que a anonimização limpa (DR205), a troca anônima ↔
    identificada com respostas (DR206), a pesquisa anônima no desenho da U4
    (DR207), o comunicado para o hospital inteiro em lote (DR208), as
    mensagens da comissão com a hora cheia (DR209), o código da candidatura
    inteiro (DR210), o onboarding sem edição de modelo (DR211), a rotina de
    aniversários (DR212), as páginas próprias do funcionário (DR213), o
    e-mail do comunicado sem a capa (DR214), a auditoria do CSV do banco de
    talentos (DR216), a tarefa da hora cheia do canal (DR219), o
    recrutamento público fora do contexto sem rastro (DR220) e os arquivos
    do app abertos pelas telas do canal, que ainda ficam no log (DR221, com
    prazo: a etapa 11, antes de o canal ir para o app).

27. **RH parte (d): as decisões DR301 a DR323**
    ([`porte-rh-parte-d.md`](porte-rh-parte-d.md#4-decisões), §4), tomadas
    por padrão nas etapas da parte (d) e já aplicadas no app; cada uma se
    troca sem refazer o resto (é uma função ou uma constante). Em destaque,
    as marcadas "padrão a confirmar pelo dono": **DR304** — o destino da
    entrada `/rh` (painel, Minha Área, primeiro item do menu ou o núcleo);
    **DR305** — a Minha Área sem vínculo de funcionário mostra o aviso e
    para; **DR306** — o resgate de brinde numa transação que trava o
    funcionário e o brinde (saldo e estoque conferidos com as linhas
    travadas); **DR308** — o cache do painel no Redis por bloco, 300 s
    (comum, próprio, por usuário; na junção, vagas e candidatos vão no comum
    e não são apagados por gravação, como no PHP); **DR309** — a busca por
    `POST` com o termo fora da URL e do log, de 2–100 caracteres (422 fora
    da faixa), até 5 por grupo, sem e-mail nem CPF parcial como critério; e
    **DR322** — na anonimização saem os avisos do RH que a pessoa gerou,
    achados pela identidade.
28. **Meu espaço e Assistente (etapa 8): as decisões à espera do dono**
    ([`porte-meu-espaco.md`](porte-meu-espaco.md#4-decisões), §4), tomadas
    por padrão na etapa 8 e já aplicadas no app; cada uma se troca sem
    refazer o resto. Padrão aplicado, à espera do dono:
    **DMS3** (o item 12) — IMAP e SMTP de qualquer host público, com a
    trava de SSRF ao salvar e ao conectar, a conexão no IP conferido e só
    nas portas da lista (`MEU_EMAIL_PORTAS_IMAP` e `MEU_EMAIL_PORTAS_SMTP`,
    padrão 993 e 143, 465 e 587); no VPS a saída fica fechada até
    `MEU_EMAIL_SAIDA=1` no `webapp.env` (troca: uma lista fixa de hosts);
    **DMS4** — a senha da caixa nunca no banco: só na sessão do Redis,
    cifrada com chave derivada da `APP_KEY`, apagada no "Trancar", no logout
    e na expiração; **DMS8** — o teto mensal único e atômico do Assistente:
    sob trava, a reserva pelo custo máximo é gravada antes de cada chamada e
    acertada na volta; sem a trava em 5 s, recusa com o texto do teto; e
    **DMS11** — nada pessoal no navegador: as respostas do Meu espaço com
    `no-store`, nada no cache do service worker nem no `localStorage`. DMS1,
    DMS2 e DMS6 não estão à espera: foram aprovadas pelo dono em 27/12/2026
    (itens 5 e 21).

> **Etapa 1 (22/12/2026).** O que o núcleo deixou para o dono
> (`porte-nucleo.md` §19.4): ~~no item 11, a fila a cada 5 min com as 3
> tentativas sem espera faz uma queda de 15 min do SMTP virar `failed` (no
> PHP, de hora em hora, eram ~2 h) — espera mínima entre tentativas, fila de
> hora em hora ou aceitar e monitorar (§14.4)~~ (decidido em 23/12/2026:
> espera mínima de 60 min, item 11); no item 13, a configuração
> do e-mail no `webapp.env` ou só na tela; o IP da auditoria mascarado, com
> "Mostrar IP" auditado, ou restrito por permissão (N6; §4.3); no item 22, a
> correção opcional das notificações antigas do canal com o segundo exato
> (§16.6); e a cor do texto esmaecido do sino, com contraste de 3,29:1 no
> topo escuro da marca padrão, igual no PHP (PDN17): manter ou escurecer
> (etapa 4).

> **Etapa 8 (27/12/2026).** As decisões do Meu espaço e do Assistente
> ([`porte-meu-espaco.md`](porte-meu-espaco.md#4-decisões), §4, DMS1 a
> DMS13) foram tomadas por padrão e já estão no app. As três escolhas do
> Meu espaço têm a marca **aprovado pelo dono em 27/12/2026** (resposta
> "Aprovo"): (1) **item 21** — o lembrete da agenda implementado no app
> como aviso no sino (sem e-mail) pela tarefa `meu-lembretes` do agendador,
> a cada 5 minutos, sem repetir (DMS1); (2) **item 5** — Assistente e
> e-mail pessoal portados inteiros, cada um atrás de um interruptor
> (`ia.ativo`, desligado por padrão como no PHP; `meu.email.ativo`, ligado
> como no PHP), de modo que o corte no D seja só desligar, e o item some do
> menu (DMS2); (3) os modelos e preços do Assistente vêm da configuração
> (tela Administração > "Assistente (IA)" ou `IA_MODELOS` no ambiente do
> servidor), nunca escritos no repositório; sem a lista, o Assistente fica
> indisponível com aviso ao administrador (DMS6). Continuam como padrão
> aplicado, à espera do dono (item 28), e se trocam sem refazer o resto:
> **item 12** — o app aceita IMAP e SMTP de qualquer host público, com a
> trava de SSRF ao salvar e ao conectar, a conexão no IP conferido e só nas
> portas configuradas; o `deploy/vps` deixa a saída fechada até
> `MEU_EMAIL_SAIDA=1` (DMS3); a senha da caixa só na sessão, cifrada com
> chave derivada da `APP_KEY` (DMS4); o teto mensal reservado e registrado
> sob trava antes de cada chamada (DMS8); e nada pessoal no cache do
> navegador (DMS11).

---

## 11. Estimativa

Horas de **relógio** de trabalho do mesmo tipo dos portes anteriores
(especificar, implementar, revisar, verificar, fechar). Não incluem o tempo
de calendário dos testadores, das decisões do dono e do calendário da virada
(do anúncio, em T-30, ao balanço de D+30; até 23/12/2026, ao fim do prazo de
retorno).

### 11.1 Linhas que faltam

Do inventário (§3), PHP/JS/CSS mais o SQL das tabelas que entram no Drizzle.
Os blocos separam o tipo de trabalho, porque o ritmo muda com ele.

| Bloco                                                                        | O que entra                                                                                                                                                                                                                                                                                                                         | Linhas (≈)   |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| A. Módulos "como a parte 1" (telas, fluxos, arquivos)                        | Documentos parte 2 (5 889 + 175 SQL = 6 064), Planejamento (8 153 + 284 = 8 437), Manutenção (10 954 + 425 = 11 379), Comunicação (6 729 + 467 = 7 196), Meu espaço sem e-mail e assistente (2 393 + 361 = 2 754)                                                                                                                   | **35 800**   |
| B. Módulos "como o piloto" (LGPD, saúde, regras com muitos ramos, anonimato) | RH (19 489 + 505 de assets + 1 424 SQL = 21 418), Enfermagem (2 443 + 300 = 2 743), e-mail pessoal e assistente do Meu espaço (821 + 42 = 863)                                                                                                                                                                                      | **25 000**   |
| C. Núcleo (o que falta)                                                      | Login ~370 (trechos medidos de `auth.php`), permissões ~900, painel e configurações ~800, e-mail ~4 700 (sem o IMAP falso), notificações ~450, auditoria ~50, aparência ~4 300, assistente ~630, migrações ~430, cron e limpeza ~710, checkup ~850 (reescrito, metade), portal e tradutor ~400 = ~14 600; backup substituído ~1 000 | **15 600**   |
| Total                                                                        | Com o backup substituído                                                                                                                                                                                                                                                                                                            | **≈ 76 400** |
| Total com o backup portado 1:1                                               | + ~6 000 (7 020 − o que a substituição já conta)                                                                                                                                                                                                                                                                                    | **≈ 82 400** |

Bate com os ~81 mil de [`porte-documentos.md`](porte-documentos.md#207-estimativa-do-resto),
§20.7, que contava o legado inteiro menos o já portado. Fora da conta:
`ambiente-testes` e `anonimizar-copia` (~2 400; vão para TS, ou acompanham o
esquema, antes da primeira mudança de esquema, N14 e §11.8) e o
`sql/legacy-migration` (não roda de novo).

### 11.2 Ritmos medidos

| Medição                                                                                        | Linhas de PHP por hora de relógio |
| ---------------------------------------------------------------------------------------------- | --------------------------------: |
| Documentos parte 1 até o fechamento (duas rodadas de revisão, mesmo rigor do piloto)           |                              ~464 |
| ... com a verificação independente e a conferência final                                       |                              ~352 |
| ... com as sondas de carga ao vivo                                                             |                              ~309 |
| Piloto da Intranet (duas rodadas e fechamento, com os custos únicos do motor e do PDF)         |                              ~190 |
| Comunicação (chat, etapa 10) até o fechamento (duas rodadas e conferência final)               |                              ~240 |
| ... com a verificação independente e a correção das correções                                  |                              ~225 |
| Manutenção parte (b) (etapa 7b), nível 3 (duas rodadas, sondas, verificação e fechamento)      |                              ~250 |
| Meu espaço e Assistente (etapa 8) no nível 1 (duas rodadas e fechamento)                       |                              ~195 |
| ... com a verificação independente e a correção das correções                                  |                              ~170 |
| RH (etapa 6 completa: partes (a), (b), (c) e (d) concluídas), parte (a) no nível 1             |                              ~370 |
| ... parte (a) no nível 2 (com a verificação independente e a correção das correções)           |                              ~320 |
| ... parte (b) com uma rodada de revisão, a correção e o fechamento (nível 1 com uma rodada só) |                              ~200 |
| ... parte (b) com a verificação independente e a correção das correções                        |                              ~180 |
| ... parte (c) com duas rodadas de revisão, as correções e o fechamento (nível 1)               |                              ~250 |
| ... parte (c) com a verificação independente e a correção das correções                        |                              ~230 |
| ... parte (d) com uma rodada de revisão, a correção e o fechamento (nível 1 com uma rodada só) |                              ~140 |
| ... parte (d) com a verificação independente e a correção das correções                        |                              ~120 |

Entre os níveis da parte 1: 464 → 352 é ×1,32 em horas; 464 → 309 é ×1,50.
O chat, posto no bloco A, andou no ritmo do bloco B (o tempo real, os avisos
que o PHP grava sem o id da mensagem e o deploy por coluna;
[`porte-chat.md`](porte-chat.md#197-velocidade-do-porte), §19.7).

### 11.3 Conta do porte (nível 1: duas rodadas e fechamento)

Ritmo por bloco, no nível 1:

- **A:** 400 a 464 linhas/h (464 é a parte 1; 400 para o chat em tempo real e
  o editor de diagramas). 35 800 / 464 = **77 h**; 35 800 / 400 = **90 h**.
- **B:** 190 a 310 linhas/h (do ritmo do piloto a dois terços do da parte 1,
  464 × 2/3 ≈ 310). 25 000 / 310 = **81 h**; 25 000 / 190 = **132 h**.
- **C:** 310 a 464 linhas/h (o protocolo do SMTP e do IMAP e a restauração
  puxam para baixo; as telas de CRUD da Administração, para o ritmo da parte
  1). 15 600 / 464 = **34 h**; 15 600 / 310 = **50 h**.

Porte no nível 1: **192 a 272 h**. Com o backup portado 1:1: +6 000 / 464 a
6 000 / 310 = **+13 a +19 h**.

Nos outros níveis, as mesmas horas × 1,32 (com a verificação independente e a
conferência final) e × 1,50 (com as sondas ao vivo): **253 a 359 h** e **288 a
408 h**. O × 1,50 em tudo é teto: as sondas só valem nos módulos com carga.

### 11.4 Desconto do que era só da convivência

Os ritmos medidos incluem trabalho de convivência que não vai mais acontecer:
a interoperação pela tela (35 a 50 min por módulo), a pasta compartilhada na
publicação (~30 min por módulo com arquivos), a publicação por módulo (20 a 30
min) e os achados e a manutenção dos testes de interoperação (30 a 60 min por
módulo com arquivos). Por unidade de porte do tamanho da parte 1:

- módulo com tela, editor ou arquivos: **1 h 45 a 2 h 40**;
- CRUD sem arquivo nem editor: **45 min a 1 h 15**.

Unidades restantes: **8 pesadas** (núcleo de serviços com telas de e-mail,
aparência, Documentos parte 2, RH a, b e c, Manutenção a, chat) e **5 CRUD**
(Administração, Enfermagem, Meu espaço, Manutenção b, Planejamento). Desconto:
8 × (1 h 45 a 2 h 40) + 5 × (45 min a 1 h 15) = **18 a 28 h**. Também deixam de
acontecer custos únicos que não estavam nas horas: a ponte de sessão inteira,
o lado PHP da cifra do 2FA e as correções em dobro (PHP + TypeScript + teste do
PHP), que já tinham gerado ~4 700 linhas de testes só do PHP.

### 11.5 O que a migração total acrescenta

Trabalho que o estrangulamento espalhava (ou adiava indefinidamente) e que
agora vira uma etapa única antes do D:

| Item                                                                                                                                                       |       Horas |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------: |
| Tradutor de endereços antigos e mapa completo, com e2e de cada destino                                                                                     |      8 a 12 |
| Modo "sem PHP" do `deploy/vps` (provisionar, publicar, permissões, smoke, backup, ensaio), modo "instalado sem publicar", Nginx sem PHP, units das rotinas |     10 a 16 |
| Levantamento único dos privilégios do banco (sobre o e2e inteiro) e a mudança da visão de contas                                                           |       3 a 5 |
| Conferências de dados (estrutura, formatos, arquivos referenciados)                                                                                        |       4 a 6 |
| Gabaritos congelados e teste de leitura sobre banco congelado (no lugar da interoperação)                                                                  |       4 a 8 |
| Revisão de segurança própria do canal de denúncias na cadeia nova (Nginx, Node, worker)                                                                    |       3 a 5 |
| Roteiro dos testadores consolidado para o app novo (310 casos; cada porte reescreve os do seu módulo)                                                      |      8 a 12 |
| Ensaio geral: nível 1 local, nível 2 no VPS de testes (virada e contingência R2 cronometradas), nível 3 técnico                                            |     13 a 20 |
| Dia D e acompanhamento até D+7                                                                                                                             |      8 a 12 |
| **Total**                                                                                                                                                  | **61 a 96** |

O núcleo inteiro (e-mail, rotinas, backup, administração, aparência), que o
estrangulamento podia deixar no PHP, já está no bloco C.

### 11.6 Total

Conta: porte (§11.3) − desconto (§11.4) + acréscimos (§11.5). Na ponta baixa,
o maior desconto; na alta, o menor.

| Nível de rigor                                    | Porte     | − Convivência | + Virada | **Total**       | Com o backup 1:1 |
| ------------------------------------------------- | --------- | ------------- | -------- | --------------- | ---------------- |
| 1. Duas rodadas de revisão e fechamento           | 192 a 272 | 28 a 18       | 61 a 96  | **225 a 350 h** | +13 a +19 h      |
| 2. + verificação independente e conferência final | 253 a 359 | 28 a 18       | 61 a 96  | **286 a 437 h** | +17 a +26 h      |
| 3. + sondas de carga ao vivo (teto)               | 288 a 408 | 28 a 18       | 61 a 96  | **321 a 486 h** | +19 a +29 h      |

**Recomendação: ~270 a 420 h.** Nível 2 para o bloco B e o núcleo (dado
sensível, anonimato, contas e permissões: 107 a 174 h e 45 a 66 h), nível 1
para o bloco A (77 a 90 h), sondas ao vivo só onde há carga (envio de arquivos,
PDF, polling do chat, rotinas sobre muitas linhas: +8 a +15 h), menos o
desconto (18 a 28 h) e mais a virada (61 a 96 h): 229 + 8 − 28 + 61 ≈ 270;
330 + 15 − 18 + 96 ≈ 423.

Comparação: a estimativa anterior (estrangulamento) era de 180 a 300, 240 a
400 ou 270 a 460 h para o resto, mais 12 a 23 h da parte 2 dos Documentos. A
migração total **não fica mais barata em horas**: troca o trabalho espalhado
por módulo (interoperação, pasta dividida, publicação por módulo, correção em
dobro) por uma etapa única de virada, e passa a exigir antes do D o que podia
ficar no PHP por tempo indeterminado. O ganho é outro: um sistema só para
manter, sem convivência em produção, e um dia de risco concentrado, ensaiado
e com uma contingência curta (até a manhã de D+1).

### 11.7 O que muda a conta

- **Cortes no D** (§10, item 5), no nível 1: Assistente (~880 linhas, 2 a 4 h),
  e-mail pessoal (~1 300 com o cliente IMAP, 4 a 7 h), sonda de exposição e
  checkup reduzido (2 a 3 h), tela de Atualizações de banco (~1 h). Juntos,
  9 a 15 h.
- **Backup 1:1** em vez da substituição: +13 a +29 h, conforme o nível.
- **Pré-etapa do VPS**, se a produção ainda estiver na hospedagem: poucas horas
  de TI, mas duas semanas de calendário de volta atrás antes de começar a
  contar o D.
- **Ritmo real:** medir ao fim de cada etapa (como §20 de
  `porte-documentos.md`) e refazer esta conta. O primeiro ponto de
  conferência é a etapa 2 (Documentos parte 2): se ela sair perto de 6 100
  linhas em 13 a 15 h no nível 1, a faixa vale.

> **Etapa 1 medida (22/12/2026).** A etapa 1 portou ~4 370 linhas de PHP
> (3 200 de código; `porte-nucleo.md` §20) — menos que as 5 900 da §5,
> porque as telas do e-mail, o IMAP e o backup ficaram para a etapa 3 — em
> ~6 h de construção e ~10 h de revisão e correção (duas rodadas, a
> verificação independente e a correção das correções), mais a conferência
> final. No nível 1 (construção, duas rodadas e a conferência final no papel
> do fechamento, ~13,4 h) foram ~330 linhas por hora, a ponta baixa da faixa
> do bloco C (310 a 464); no nível 2 (~17,4 h), ~250, também na ponta baixa
> (235 a 351). Construir saiu rápido (~720 linhas por hora); revisar,
> verificar e corrigir custou ~65% do tempo e confirmou
> 44 defeitos, a maior parte no protocolo do e-mail e na fila, no anonimato
> do canal de denúncias, nos privilégios e no executor da publicação e nos
> gestos do sino como SPA. O que isso muda na conta: o resto do bloco C
> (~11 200 linhas: telas do e-mail e IMAP, administração, aparência,
> migrações, checkup, backup) entra no ritmo de baixo, 11 200 / 310 ≈ 36 h
> no nível 1 (~48 h no nível 2), em vez de 24 a 36 h pela regra de três da
> §11.3, e os serviços de protocolo e de infraestrutura que restam (IMAP,
> backup) levam verificação independente; os blocos A e B ficam como estão
> até a etapa 2 medir. O resto da migração, já sem a etapa 1 (que levou
> ~17,4 h), fica em **~227 a 336 h no nível 1** (A 77 a 90 + B 81 a 132 + C 36,
> − convivência 28 a 18, + virada 61 a 96) e **~289 a 419 h no nível 2**;
> a recomendação da §11.6, refeita do mesmo jeito (nível 2 para B e C, nível
> 1 para A, sondas onde há carga), passa a **~275 a 405 h para o resto** —
> antes, ~270 a 420 h com a etapa 1 dentro. Em resumo: a etapa 1 custou a
> ponta alta das horas que a faixa previa para ela, e o núcleo que falta
> deve ser contado do mesmo jeito. As horas são de trabalho: etapas em
> paralelo, em ramos próprios, encurtam o calendário, não as horas.

> **Etapa 2 medida (23/12/2026).** A etapa 2 (Documentos parte 2) portou as ~6 100
> linhas previstas (5 728 dos arquivos só dela, 174 de SQL e os trechos divididos
> com a parte 1; [`porte-documentos-parte2.md`](porte-documentos-parte2.md), §21)
> em 27 h 25 de relógio com todo o rigor (~225 linhas por hora) e 24 h 08 no
> nível 1 (~255 por hora), contra as 13 a 15 h desta seção. Construir saiu a
> ~365 linhas por hora; revisar, verificar e corrigir levou 39% do tempo (42
> achados, quase todos de memória e carga, de gesto da SPA e de fidelidade fina).
> Parte da diferença é do ambiente (duas retomadas depois de reinícios e a máquina
> dividida entre frentes). Pela regra acima, a faixa do bloco A não vale como está:
> no ritmo medido, o resto do bloco A (29 700 linhas) fica em ~117 h no nível 1,
> em vez de 64 a 74 h — a refazer quando outra etapa do bloco A fechar.
>
> Conciliação na junção (24/12/2026): são horas de relógio de parede, com as
> frentes em paralelo na mesma máquina (como na nota da etapa 3), e outras
> duas etapas do bloco A já fecharam: a Manutenção parte (a) saiu em ~24,7 h
> no nível 3, dentro da faixa prevista
> ([`porte-manutencao.md`](porte-manutencao.md), §17.5), e o Planejamento em
> ~385 linhas por hora no nível 1, logo abaixo dos 400
> ([`porte-planejamento.md`](porte-planejamento.md), §21.4). Com as três, a
> faixa do bloco A vale para os módulos de tela e CRUD; o ritmo desta etapa
> (~255 por hora) vale para os de memória e carga, e os ~117 h acima são o
> teto do resto do bloco A, não a conta nova.

> **Etapa 3 medida (24/12/2026).** A etapa 3 (Conta e Administração) portou
> ~6 560 linhas de PHP (5 240 de código; `porte-administracao.md` §21) — mais
> que as 4 400 da §5, porque `admin.php` e `admin_mail.php` entraram inteiros
> e o checkup contou inteiro; o backup ficou fora (DA1). Pelas datas dos
> commits, a construção levou ~19,2 h, revisar, verificar e corrigir ~10,1 h,
> e o fechamento ~1,4 h. É relógio de parede, com as frentes da migração
> rodando em paralelo na mesma máquina e dividindo as vagas do `pesado.sh` e
> do `ensaio.sh`: os números são teto e não somam com os da etapa 1, medidos
> pelo relógio dos agentes. No nível 1 (construção, duas rodadas e o
> fechamento, ~27 h) foram ~240 linhas por hora, abaixo da faixa do bloco C
> (310 a 464); no nível 2 (~30,7 h), ~210. As revisões confirmaram 34
> achados, a maior parte nas telas, na recuperação de senha e nas telas do
> e-mail; o fechamento achou uma divergência de fidelidade e um defeito novo
> do PHP (PDA23). O que isso muda na conta: confirma a nota da etapa 1 — o
> resto do bloco C (aparência, assistente, backup) entra no ritmo de baixo —
> e mostra que as telas de CRUD da Administração não saíram no ritmo da parte
> 1 de Documentos, como a §11.3 supunha para elas. A recomendação refeita na
> nota da etapa 1 (~275 a 405 h para o resto) fica como está até uma etapa
> medida pelo relógio dos agentes confirmar ou não esse ritmo.

> **Etapa 7b medida (24/12/2026).** A Manutenção parte (b) portou 4 532
> linhas de PHP em 12 arquivos
> ([`porte-manutencao.md`](porte-manutencao.md#1821-velocidade-do-porte-parte-b),
> §18.21) em ~18 h 10 de relógio no nível 3 (duas rodadas, as sondas de carga
> dos revisores, a verificação independente e o fechamento): ~250 linhas por
> hora, contra a faixa de 14,7 a 17,0 h desta seção para o nível 3 (13,5 a
> 16,2 h com o desconto da §11.4). A construção saiu a ~540 linhas por hora
> (8 h 20); revisar, verificar e corrigir levou 8 h 05 (27 achados e 7 pontos
> da verificação). É relógio de parede, com as frentes em paralelo na mesma
> máquina, como nas notas das etapas 2 e 3. Com a parte (a) (~24,7 h no nível
> 3, `porte-manutencao.md` §17.5), a etapa 7 fecha nas duas partes em ~43 h.
> O que isso muda na conta: confirma a conciliação da nota da etapa 2 — a
> faixa do bloco A vale para construir os módulos de tela e CRUD, e o que
> passa do teto está na revisão —; os ~117 h do resto do bloco A continuam o
> teto, não a conta nova.

> **Etapa 6a medida (25/12/2026).** A parte (a) do RH portou 7 274 linhas de
> PHP (5 805 de código; `porte-rh.md` §18) — 34% das 21 400 que a §5 dá à
> etapa 6 inteira, perto do terço que a divisão em três partes supunha (sem o
> SQL, que entrou no schema). Pelas datas dos commits, a construção levou
> ~12,6 h, revisar, verificar e corrigir ~8,8 h, e o fechamento ~1,3 h; é
> relógio de parede com as frentes em paralelo dividindo o `pesado.sh`, como
> na nota da etapa 3. No nível 1 (construção, duas rodadas e o fechamento,
> ~19,8 h) foram ~370 linhas por hora, acima da faixa do bloco B (190 a 310);
> no nível 2 (~22,7 h), ~320, logo acima do teto dela. As revisões confirmaram
> 37 achados (a maior parte nos acessos ao portal, na anonimização e nas
> telas), a verificação independente reabriu 2 e o fechamento só achou lacunas
> de teste e de documento. O que isso muda na conta: o bloco B não precisa do
> ritmo do piloto (190) quando o núcleo, a etapa 3 e os portes de módulo já
> entregaram arquivos, tarefas, contas e privilégios; para as partes (b) e
> (c), que têm mais telas, rotinas e o canal de denúncias com a revisão de
> segurança própria, o ritmo desta parte é teto razoável, e a ponta de cima da
> faixa (310) segue como a conta prudente. A recomendação da nota da etapa 1
> (~275 a 405 h para o resto) fica como está.

> **Etapa 6b medida (26/12/2026).** A parte (b) do RH portou 3 785 linhas de
> PHP (3 123 de código; `porte-rh.md` §36) — 18% das 21 400 que a §5 dá à
> etapa 6; com a parte (a), 11 059 linhas (52%). Pelas datas dos commits, a
> construção levou ~14,6 h (260 linhas por hora, contra ~580 na parte a), a
> rodada única de revisão com a correção ~2,9 h, a verificação independente
> com a correção das correções ~2,1 h e o fechamento ~1,8 h; é relógio de
> parede com as frentes em paralelo dividindo o `pesado.sh`. Com uma rodada
> de revisão só, o equivalente ao nível 1 (~19,3 h) deu ~200 linhas por hora,
> na ponta de baixo da faixa do bloco B (190 a 310); com a verificação e a
> correção das correções (~21,4 h), ~180, logo abaixo dela. A revisão
> confirmou 19 achados, a verificação reabriu 2 e o fechamento achou uma
> migração do D que faltava, uma rota antiga sem tradução e uma corrida na
> validação de comprovante. O que isso muda na conta: a parte (b) andou na
> metade do ritmo da parte (a) — o motor de vacinas, as duas rotinas com
> corrida e as telas que no PHP eram bibliotecas de CDN pesam mais por linha
> que os cadastros da parte (a) —; para a parte (c), com o canal de denúncias
> e a revisão de segurança própria, a ponta de baixo do bloco B (190) é a
> conta prudente. A recomendação da nota da etapa 1 (~275 a 405 h para o
> resto) fica como está.

> **Etapa 6c medida (26/12/2026).** A parte (c) do RH (canal de denúncias,
> comunicados e pesquisas, recrutamento com as vagas públicas, onboarding e
> aniversariantes) portou 6 073 linhas de PHP (5 135 de código;
> `porte-rh-parte-c.md` §22) — 28% das 21 400 que a §5 dá à etapa 6; a Minha
> Área e o painel, que a §5 punha nesta parte, ficaram para a parte (d).
> Pelas datas dos commits, a construção levou 14,0 h, as duas rodadas de
> revisão com as correções ~8,5 h, a verificação independente com a correção
> das correções ~2,2 h e o fechamento ~2,0 h; relógio de parede com as
> frentes em paralelo (a parte b andou ao mesmo tempo). Construindo, ~430
> linhas por hora; no nível 1 (~24,5 h), ~250, no meio da faixa do bloco B
> (190 a 310); no nível 2 (~26,6 h), ~230. As revisões confirmaram 50 achados
> (29 e 21), as de gravidade alta quase todas no canal; a verificação
> independente reabriu 1 e o fechamento só achou lacunas de teste e de
> documento. O que isso muda na conta: o canal custou o que a §5 previa (a
> revisão de segurança própria), e o ritmo ficou abaixo da parte (a) (370);
> para a parte (d), sem o canal e com o componente de perguntas pronto, o
> ritmo desta parte (~250, dentro da faixa do bloco B) é a conta prudente e o
> da parte (a) é o teto, e a recomendação da nota da etapa 1 (~275 a 405 h
> para o resto) fica como está.

> **Etapa 6d medida (26/12/2026).** A parte (d) do RH (Minha Área sem as abas
> da parte c, solicitações, brindes, painel, busca e notificações) portou
> 2 282 linhas de PHP (1 984 de código; `porte-rh-parte-d.md` §21) — 11% das
> 21 400 que a §5 dá à etapa 6. Pelas datas dos commits, a construção levou
> ~11,6 h (≈ 197 linhas por hora, contra ~580 na parte a e ~260 na b), a
> rodada única de revisão com a correção ~3,0 h, a verificação independente
> com a correção das correções ~3,0 h e o fechamento ~1,5 h; é relógio de
> parede com as frentes em paralelo dividindo o `pesado.sh`. Com uma rodada
> de revisão só, o equivalente ao nível 1 (~16,1 h) deu ~140 linhas por hora,
> abaixo da faixa do bloco B (190 a 310); com a verificação e a correção das
> correções (~19,1 h), ~120. A revisão confirmou 13 achados (mais 2 na rodada
> final), a verificação reabriu 1 e achou 1 regressão da própria correção, e
> o fechamento achou lacunas de documento e o roteiro dos testadores quebrado
> desde a revisão 1 (o roteiro executado não entra no `pnpm e2e`; as etapas
> de correção precisam rodá-lo de novo). O que isso muda na conta: o
> custo fixo de cada parte (especificar, publicar com ensaio, integrar com
> roteiro e medições, a revisão com quatro lentes, as rodadas do e2e
> completo e o fechamento em cópia limpa) não encolhe com o tamanho do PHP;
> uma parte pequena (abaixo de ~3 000 linhas) sai por ~15 a 20 h de relógio,
> não pelo ritmo do bloco B. Para o resto do plano, juntar módulos pequenos
> numa etapa só barateia mais que dividi-los. A recomendação da nota da etapa
> 1 (~275 a 405 h para o resto) fica como está.

> **Etapa 8 medida (27/12/2026).** O Meu espaço e o Assistente (MEU1 a MEU4
> e N9) portaram 4 743 linhas de PHP (3 710 de código;
> `porte-meu-espaco.md` §20) — 113% das 4 200 da §5, com o SQL e o cliente
> IMAP com o leitor MIME, que a §11.1 punha no bloco C. Pelas datas dos
> commits, a construção levou 11 h 15 (~420 linhas por hora), as duas
> rodadas de revisão com as correções ~9,7 h, a verificação independente
> com a correção das correções ~3,7 h e o fechamento ~3,5 h; relógio de
> parede com as frentes em paralelo (a parte d do RH andou ao mesmo tempo).
> No nível 1 (~24,5 h), ~195 linhas por hora, na ponta de baixo do bloco B
> (190 a 310); no nível 2 (~28,1 h), ~170. Pelos blocos da §11.1, a etapa
> daria ~11,6 a 15,7 h no nível 1; mediu 1,6 a 2,1 vezes isso. As revisões
> confirmaram 54 achados (25 e 29; o crítico e os altos quase todos na caixa
> de e-mail), a verificação reabriu 7 e o fechamento achou uma falha de
> publicação (um 301 do Nginx que só o smoke completo do ensaio mostrou) e
> dois testes que dependiam do ambiente. O
> que isso muda na conta: as telas de organização pessoal andaram no ritmo
> do bloco A, mas a caixa de e-mail (rede externa, servidor hostil) e o
> Assistente (dinheiro e dado sensível) se comportaram como o bloco B, com
> achados de carga do nível 3; módulo pequeno com rede externa ou dado
> sensível deve ser contado no bloco B. A recomendação da nota da etapa 1
> (~275 a 405 h para o resto) fica como está.

> **Etapa 11, grupo banco-e-dados (28/12/2026).** O primeiro grupo da
> preparação da virada (V1 a V12 de [`virada.md`](virada.md): as migrações
> do D em `sql/migrations/node/` com o executor das duas pastas, os dois
> bancos de teste, a origem `migracao-do-d` dos privilégios, os GRANT da
> Aparência, o `schema-confere` de produção, a medição das migrações do D, a
> consulta de dados e a conferência de arquivos) levou uma sessão de cerca
> de 1 h de relógio para o código e os testes dirigidos, mais a rodada dos
> diferenciais (~11 min no banco sem as do D). As migrações do D cabem com
> folga na janela: 1,7 s as quatro no nível 1; o nível 3 dá o número real.
> O que fica para a rodada 2 da etapa (ensaio completo) e para os grupos
> seguintes está em `virada.md` §7 a §10. A recomendação da nota da etapa 1
> fica como está.

> **Etapa 11, grupo deploy-sem-php (28/12/2026).** O segundo grupo (V13 a
> V24 de [`virada.md`](virada.md): os modos "instalado sem publicar" e "sem
> PHP" de `provisionar.sh`, `permissoes.sh`, `publicar.sh`, `backup.sh`,
> `restaurar-ensaio.sh`, `conferir-telas.sh` e `smoke-test.sh`; o Nginx sem
> PHP com os limites por prefixo da API e os arquivos do canal sem log; as
> units do modo e o `unificar-smoke.timer`; o `unificar-virada` com a
> página de manutenção; o T0 no ensaio local) levou duas sessões de cerca de
> duas horas de relógio cada (a primeira interrompida no meio de uma rodada),
> com nove rodadas do `ensaio-local.sh tudo-virada`: as três primeiras
> pararam em defeitos do próprio ensaio; a quinta achou quatro defeitos de
> verdade (o `permissoes.sh` sem PHP parando no meio, o HSTS do Node no
> tradutor, o emoji do chat que o Nginx não lia e duas conferências do
> smoke que esperavam o modo PHP), corrigidos com teste. O T0 técnico mediu
> cerca de 47 s no nível 1, longe dos 60 a 90 min de janela (a última rodada só reprovou nas conferências do tradutor, cuja rota pública no Node é de outro grupo); o que pesa no D
> é o volume real (o backup, o `permissoes.sh` e as migrações do D no nível
> 3). A recomendação da nota da etapa 1 fica como está.

> **Etapa 11, grupo tradutor-e-enderecos (28/12/2026).** O terceiro grupo
> (V25 a V30 de [`virada.md`](virada.md): o gabarito dos endereços antigos
> extraído do código do PHP — 596 padrões, contra os "81 mais `m=auth` e
> `m=admin`" estimados, porque o segundo nível (as ações de cada rota) entrou
> —, o destino esperado de cada um, a rota pública do tradutor no Node com
> as páginas "este endereço mudou" e "o portal foi atualizado", o código
> 302/301 pelo `ENDERECOS_ANTIGOS_PERMANENTE`, o canal antigo sem PHP pelo
> mesmo código, o e2e de cada destino e a consulta dos links reais) levou
> uma sessão de cerca de 1 h 45 de relógio, com duas rodadas do ensaio
> (`subir`, `validar`, `webapp`, `tarefas`, `virada`, `webapp-testar` com o
> e2e dos endereços): a primeira achou um defeito do próprio ensaio (o
> passo 15 morria calado), a segunda saiu toda com código 0 — inclusive o
> smoke sem PHP, que só esperava a rota do tradutor. O e2e abre as 229
> telas distintas em menos de 2 min. A recomendação da nota da etapa 1 fica
> como está.

### 11.8 Sem prazo de retorno (23/12/2026)

O que a decisão do dono muda na conta, com os números deste documento:

- **O que era só do R1 não tem hora separada nas faixas.** Era o fechamento
  `INTERROMPIDO` (já pago, abaixo), a conferência "o PHP lê o que o app
  grava" e a conferência periódica do PHP contra o banco atual (nenhuma das
  duas foi escrita nem tinha linha própria), dentro do retorno cronometrado
  no ensaio (13 a 20 h). O 302 do tradutor e o seu teste não saem: servem ao
  R2, só que valem até D+1, e ficam dentro dos 8 a 12 h do tradutor e do
  mapa completo. Não dá para dizer quanto de cada faixa era do R1; as faixas
  da §11.5 e da §11.6 ficam como estão até a etapa 11 medir.
- **O ensaio troca o R1 pelo R2** e passa a medir as migrações do D. O R2
  restaura o banco e os arquivos, guarda o banco de depois do D, acerta a
  fila e o canal e desregistra o service worker, o que o R1 não fazia. O
  ensaio desses passos fica dentro dos 13 a 20 h do ensaio. Já escrevê-los,
  com os acréscimos do Nginx do modo PHP (as rotas do canal, o 302 de
  `/app/` e o `/app/sw.js`), não está em nenhuma linha da §11.5 (a linha do
  `deploy/vps`, de 10 a 16 h, é a do modo sem PHP): fica como acréscimo não
  quantificado até a etapa 11 medir. O saldo não dá para quantificar antes
  disso.
- **O porte pode ficar mais simples**, porque gravar no formato que o PHP lê
  deixou de ser obrigatório (§2, item 1). Nenhum porte mediu esse custo à
  parte; o efeito aparece, se aparecer, no ritmo das próximas etapas (§11.7).
- **Já pago, não volta:** o fechamento `INTERROMPIDO` do subcomando `php` do
  `unificar-executor` e os testes "Node → PHP" da fila, feitos na etapa 1 (dentro das
  ~17,4 h medidas).
- **Pode entrar antes do D:** `ambiente-testes` e `anonimizar-copia` (~2 400
  linhas, fora da conta da §11.1) precisam ir para TS, ou acompanhar o
  esquema, antes da primeira mudança de esquema. No ritmo do bloco C (310 a
  464 linhas por hora, §11.3), a reescrita em TS custaria ~5 a 8 h
  (2 400 / 464 ≈ 5; 2 400 / 310 ≈ 8). Acompanhar o esquema em PHP custa
  menos, mas não há medida.
- **Calendário:** a limpeza vem em D+1, não em D+30 (29 dias antes). Isso não
  muda as horas de relógio.

Em resumo: a recomendação da §11.6 e a conta refeita na nota da etapa 1
(~275 a 405 h para o resto) ficam como estão, mais 5 a 8 h se a reescrita dos
dois scripts vier antes do D. O desconto do R1 só pode ser medido na etapa 11.

---

## 12. Documentos ajustados

Nesta etapa, só documentação (nenhum código de produção mudou). Em cada
documento abaixo entrou uma nota datada **"Migração total (12/12/2026)"** com
referência a este arquivo, sem apagar o histórico:

- [`arquitetura.md`](arquitetura.md): a abertura (o estrangulamento deixa de
  ser o destino), o §1 (o worker vira timers do systemd), o §2 (o Nginx deixa
  de rotear por módulo), o §4 (o registro de sessão deixa de ser contrato com
  a ponte), o §8 (a convivência fica só no período de porte e testes, não há
  virada por módulo nem ponte de sessão) e o §12 (a ponte sai das
  pendências).
- [`porte-documentos.md`](porte-documentos.md): a abertura (a parte 2 é a
  próxima etapa), o §3.4 (X1 sem ponte), o §4 e o §11 (os PD de paridade
  passam a ser corrigidos só no app), o §5 (convivência, cron, links antigos e
  "a parte 2 não quebra"), o §12, o §19.5 e o §19.6, e o §20.7 (estimativa).
- [`piloto-intranet.md`](piloto-intranet.md): o §3.6 (links antigos), o §11
  (itens 7 e 25) e o §13.6 (estimativa).
- [`../README.md`](../README.md): a abertura.
- `deploy/vps/README.md`: a abertura (a "primeira etapa do estrangulamento"
  passa a ser só a mudança de servidor), o §19 (a convivência com o Node) e o
  §20 (em produção o `/app` não é publicado antes do D).

Ficam para a limpeza da etapa 0 (código, fora desta etapa): a descrição do
`webapp/package.json` ("convivendo com o PHP pelo padrão strangler") e os
comentários "até a ponte" no código (§6, itens 1, 7 e 8).
**Feito em 12/12/2026** (etapa 0 no código, nota da §6).

> **Decisão de 23/12/2026 (sem prazo de retorno).** Neste documento mudaram a
> abertura, a §1, a §2 (item 1, com o lugar das migrações do porte, o
> espelho no `schema.sql` e a exceção do canal no R2; item 4, com a exceção
> proposta; item 7; e a nota das frentes em andamento), a §3 (N11, N14,
> RH5, DOC4, DOC9 e o mapa dos arquivos), a §4 (executor e links), a §5
> (etapas 11 e 12, a lista do que só existia para o R1 e a das frentes em
> andamento), a §6, a §7, a §8 (a §8.12 virou "Contingência" e a §8.13,
> "Depois da contingência: limpeza"), a §9, a §10 (itens 1, 2, 4, 11, 14, 15
> e 16) e a §11 (nova §11.8). Fora dele, ganharam nota datada:
>
> - [`arquitetura.md`](arquitetura.md): a abertura, o §5 (a cifra do 2FA no D
>   ou logo depois), o §9 (esquema e formatos: antes da virada, só o que o
>   PHP tolera; depois, o app é o único dono; as migrações do porte na
>   `sql/migrations/node/`) e o §12 (pendências).
> - [`adr/0002-segredo-totp-em-claro.md`](adr/0002-segredo-totp-em-claro.md):
>   a situação e a revisão no fim (a cifra só no Node, no D ou logo depois).
> - [`../README.md`](../README.md): a abertura.
> - [`piloto-intranet.md`](piloto-intranet.md): o §3.6 (302 só até D+1) e o
>   §13.6 (estimativa).
> - [`porte-documentos.md`](porte-documentos.md): a abertura, o §5 (o 301 do
>   §5.3), o §6.3 (nomes de arquivo) e o §20.7 (estimativa).
> - [`porte-nucleo.md`](porte-nucleo.md): a nota do topo e as passagens sobre
>   o executor, a fila (XN31), o link das notificações, o índice das
>   notificações e o 302 do tradutor.
> - `deploy/vps/README.md`: o §19 (nota datada "Sem prazo de retorno" e a
>   frase do PHP-FPM) e o §20, em "Tarefas agendadas do app novo" (a fila em
>   voo, os comandos e os itens `php` e `destravar-php` do
>   `unificar-executor`, o bloco do dia da virada e o parágrafo
>   "Contingência R2").
>
> **Confirmação do dono (23/12/2026, resposta "Manter a rede").** A
> contingência R2 vale até a manhã de D+1; depois, só correção para frente.
> Mudaram a abertura, a §8.1 (decisões respondidas), a §8.12, a §8.13 e a
> §10, item 1; os critérios para acionar o R2 seguem como proposta (§8.12) e
> quem dá a ordem fica para o dono decidir (ainda sem proposta). Fora dele, a
> mesma frase entrou nas notas de 23/12/2026 de
> [`arquitetura.md`](arquitetura.md), do
> [`adr/0002-segredo-totp-em-claro.md`](adr/0002-segredo-totp-em-claro.md),
> do [`piloto-intranet.md`](piloto-intranet.md) (§3.6), do
> [`porte-documentos.md`](porte-documentos.md) (§5), do
> [`porte-nucleo.md`](porte-nucleo.md) (nota do topo) e do
> `deploy/vps/README.md` (§19 e "Contingência R2").
>
> Fica pendente: o código e os scripts que ainda citam o R1 (por exemplo,
> `deploy/vps/executor.sh` e `deploy/vps/lib/comum.sh`, listados na §5, na
> etapa 11) e os documentos de porte das frentes em andamento, ajustados no
> merge de cada uma (nota da §2).
