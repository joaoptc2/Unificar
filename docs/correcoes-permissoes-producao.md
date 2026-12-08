# Correções das permissões: o que fazer em produção

Correções aprovadas pelo dono em 07/12/2026 ("Corrija todos os erros de
php."), a partir dos itens PM1, PM4, PM5, PM6 e PM7 de
[`analise-comportamentos-legado.md`](analise-comportamentos-legado.md#36-permissões)
e das decisões 14, 15 e 34 da seção 4 daquele relatório, sempre na opção da
"Nossa recomendação". PM2 ficou só documentado; PM3 e PM8 continuam como
estão; a regra opcional no banco da decisão 38 ficou de fora desta rodada.

**Nenhuma migração de banco e nenhuma configuração nova.** As correções só
mudam código: `core/src/Perms.php` (cálculo das permissões),
`core/src/Auth.php` (papel de administrador) e `core/controllers/admin.php`
(ficha de permissões e formulário de grupo). O app novo (TypeScript,
`webapp/apps/api/src/nucleo/permissoes.ts`) foi alinhado na mesma regra e o
teste diferencial compara os dois lados. As consultas citadas abaixo estão em
[`sql/consultas/permissoes-producao.sql`](../sql/consultas/permissoes-producao.sql);
a comparação exata com o catálogo dos módulos está em
`scripts/permissoes-revisar.php`. Os dois são somente leitura e mostram o id e
o nome da pessoa, sem CPF, e-mail ou usuário de login.

## 1. O que muda para quem usa

| Item | Antes | Depois |
|---|---|---|
| [PM1](analise-comportamentos-legado.md#perms-ordem-consultas-todos) | Na ficha de permissões de quem é membro de um grupo que concede alguma caixa do **Meu espaço**, só essas caixas apareciam marcadas. Salvar a ficha (mesmo mudando outra coisa) gravava todas as outras como **negação** e respondia "Permissões do usuário atualizadas.": a pessoa perdia e-mail, tarefas, notas, formulários e solicitações | A ficha mostra as 15 caixas do Meu espaço como valem de verdade (todas, menos as negações gravadas). Ao salvar, a ficha muda **só as caixas que o administrador mudou na tela**, aplicadas sobre o estado do momento (uma permissão que um grupo ganhou depois de a ficha abrir não vira negação). O aviso diz quantas permissões foram concedidas e revogadas e lista as revogadas pelo nome; nada mudou → "Nenhuma permissão foi alterada." O registro de auditoria passa a guardar o que mudou |
| [PM7](analise-comportamentos-legado.md#perms-admin-global-da-sessao) | Administrador rebaixado continuava administrador até o próximo login (e podia se promover de volta pela tela de usuários) | O papel é relido do banco a cada tela: rebaixar vale na próxima tela que a pessoa abrir, sem derrubar a sessão. **Promover também vale na hora** |
| [PM5](analise-comportamentos-legado.md#perms-slug-outra-caixa) / [PM6](analise-comportamentos-legado.md#perms-negacao-outra-caixa-todos) | Permissão gravada à mão com maiúsculas ou espaço no fim (`RH`, `Agenda.View`, `rh `) não casava: uma **negação** assim não negava nada | Módulo e chave são lidos quase como o banco os compara (maiúsculas ASCII e espaço no fim não importam; espaço no começo importa, como no banco; acento importa — ver §6). A negação passa a negar; a concessão passa a conceder. O formulário de grupo mostra essas linhas marcadas no módulo certo |
| [PM4](analise-comportamentos-legado.md#perms-chaves-fora-do-catalogo) | Linhas fora do catálogo (`*`, `documents.*`, chave removida de um módulo) contavam: o módulo aparecia no menu e a pessoa entrava em listas de "quem tem a permissão" | Só contam chaves que existem no catálogo do módulo. Nenhuma tela grava linhas assim; só SQL à mão, importação ou chave removida de um módulo |

Telas e textos novos (todos na Administração, só o administrador vê):

- "Permissões do usuário atualizadas: N concedida(s), M revogada(s)." e, se
  houver revogação, "Revogadas: Meu espaço: Caixa de e-mail pessoal — Abrir
  e ler a própria caixa, …";
- "Nenhuma permissão foi alterada.";
- na ficha de um administrador global, quando uma caixa é mudada:
  "Permissões individuais gravadas. Enquanto for administrador global, este
  usuário continua com todas as permissões."

## 2. Antes de publicar

1. Rodar os blocos 4, 5 e 6 de `sql/consultas/permissoes-producao.sql`
   (`mariadb --default-character-set=utf8mb4 <banco> < sql/consultas/permissoes-producao.sql`;
   o arquivo também começa com `SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci`,
   sem o que os nomes acentuados saem trocados; até 08/12/2026 era só
   `SET NAMES utf8mb4`, e na MariaDB 10.11 o bloco 2 parava com "Illegal mix
   of collations" e os blocos 2 a 7 não rodavam — confira que o arquivo
   publicado tem a colação e que a saída chega ao bloco 7) e
   `php scripts/permissoes-revisar.php` (seções 1 e 2). O esperado é **tudo
   vazio**. Cada linha que aparecer muda de efeito no dia da publicação:
   - negação com maiúsculas ou espaço no fim **passa a negar** (a pessoa perde
     o acesso que hoje tem por engano);
   - concessão com maiúsculas ou espaço no fim **passa a conceder**;
   - linha fora do catálogo **deixa de contar** (o módulo some do menu de quem
     só tinha essa linha; nenhuma tela dependia dela).

   Confira cada linha com quem a gravou. Se ela precisa continuar valendo
   como hoje, regrave pela ficha de permissões ou pelo formulário do grupo
   antes de publicar.
2. Rodar o bloco 7 (administradores ativos) e confirmar que a lista está
   certa: depois da publicação, rebaixar alguém tira o acesso na hora.

## 3. Publicar

Só o código. Não é preciso derrubar sessões nem pedir novo login: a correção
do papel de administrador vale na próxima tela de cada sessão aberta.

## 4. Depois de publicar: revisar as negações do Meu espaço (decisão 14)

O defeito gravou dado errado sempre que um administrador salvou a ficha de um
membro de grupo com caixas do Meu espaço. A correção impede negações novas,
mas **não apaga** as antigas: uma negação pode ter sido intencional, e o
registro de auditoria antigo não guarda o que mudou. A revisão é com o dono,
pessoa por pessoa:

1. Rodar os blocos 1, 2 e 3 de `sql/consultas/permissoes-producao.sql` e a
   seção 3 de `php scripts/permissoes-revisar.php`.
   - **"PERFIL DO DEFEITO"** (bloco 1 com `em_grupo_que_concede_meu = 1`):
     membro de grupo que concede caixas do Meu espaço, com negações
     exatamente fora do que o grupo concede — quase certamente gravadas pela
     ficha, não por decisão;
   - **sem grupo que conceda caixas** no Meu espaço: **não exclui o defeito.**
     O cálculo com defeito também partia das concessões **individuais** que a
     pessoa tinha no Meu espaço (houve, por exemplo, gravadas pela ficha entre
     16 e 17/09/2026), e o mesmo salvamento as apagava. O script marca como
     **"POSSÍVEL DEFEITO sem grupo"** quem tem negadas só caixas criadas
     depois da versão inicial do Meu espaço (agenda, notas e tarefas ficaram
     livres; solicitações, e-mail, assistente e formulários, negados) — conferir
     com quem salvou. Os demais sem grupo são provavelmente intencionais, mas
     também valem a pergunta;
   - o bloco 2 mostra quem salvou a ficha e quando (pergunte a essa pessoa).
2. Para cada pessoa a corrigir: abrir
   `index.php?m=admin&a=user_perms&id=<user_id>`, marcar de volta as caixas do
   Meu espaço que não deveriam estar negadas e salvar. O aviso confirma
   "N concedida(s)" e a auditoria registra o que voltou. **Não apague linhas
   por SQL**: a ficha é o caminho com registro.
3. As concessões de grupo no Meu espaço (bloco 3) não precisam ser mexidas:
   depois da correção elas não mudam nada (o Meu espaço já é de todos).

## 5. Como conferir que entrou

- Abrir a ficha de alguém que é membro de um grupo com caixas do Meu espaço:
  as 15 caixas aparecem marcadas (menos as negações gravadas). Salvar sem
  mudar nada responde "Nenhuma permissão foi alterada." e não grava linha.
- Com uma conta de teste administradora logada num navegador, rebaixá-la em
  outro: a próxima tela da conta de teste já não abre a Administração.
- O login pelo Moodle continua igual (conferido com o Moodle ligado: conta
  nova criada pelo Moodle, conta pré-cadastrada sem senha vinculada, e a
  recusa de L6 para conta com senha local).

## 6. O que foi decidido por padrão (para o dono confirmar)

- **A ficha muda só o que o administrador mudou na tela.** É a leitura de
  "impedir que salvar a ficha grave revogação em silêncio": o formulário
  manda o que mostrou (`perms_mostradas`) e o servidor aplica só a diferença.
  Um formulário aberto antes da publicação (sem esse campo) é salvo como
  antes. Na ficha de um **administrador global** o que a tela mostra continua
  sendo o estado gravado quando alguma caixa do módulo muda (a ficha avisa
  que a matriz não vale enquanto ele for administrador); módulo sem mudança
  não grava linha nenhuma — antes, salvar a ficha de um administrador gravava
  uma concessão individual para cada caixa de cada módulo.
- **Promover também vale na hora** (o outro lado de PM7): marcar
  "administrador" dá o acesso na próxima tela, sem novo login.
- **Normalização quase igual à do banco**: minúsculas só em letras ASCII e
  só os espaços do fim. Espaço ou tabulação no começo não são ignorados —
  duas linhas que o banco deixa coexistir nunca viram a mesma chave. **Não
  é igual em tudo:** a collation `utf8mb4_unicode_ci` também ignora acento e
  caixa fora do ASCII (`email.víew` = `email.view` para o índice único), e o
  PHP (e o app novo) não: uma linha assim, que só SQL manual grava, fica fora
  do catálogo e não conta — uma negação assim **não nega**, e o índice único
  impede gravar a chave certa ao lado dela. `php scripts/permissoes-revisar.php`
  (seção 1) aponta essas linhas com "ATENÇÃO: o banco iguala esta linha a …".
  Não é preciso apagá-las por SQL: se a linha deve valer, abra a ficha do
  usuário (ou do grupo), desmarque (ou marque) essa caixa do módulo e salve —
  a gravação do módulo apaga as linhas dele pela mesma collation, inclusive
  a acentuada, e grava a chave certa (conferido em 08/12/2026: a linha
  `email.víew` sumiu e `email.view` foi gravada, sem erro de chave
  duplicada). Se ela não deve valer, nada a fazer: não tem efeito, e a
  próxima gravação do módulo na ficha a apaga. Quem preferir SQL tem o
  modelo comentado no fim de `sql/consultas/permissoes-producao.sql`,
  com o SELECT de conferência antes. Igualar acentos no código também
  seria possível, mas mexeria na regra de permissões de todo mundo por um
  caso que a tela não cria.
- **`inheritedFor` lê como o cálculo de permissões** (chave normalizada e só
  do catálogo), porque a ficha decide por ele quando gravar uma negação.
  Isso muda 2 casos do golden além dos que a análise previa
  (`inheritedFor/9016/documentos` e `inheritedFor/9016/RH`).

## 7. Desfazer

Voltar o código anterior. Nada no banco foi migrado ou reescrito; o que a
publicação grava são salvamentos normais de ficha (com o que mudou na
auditoria). Com o código antigo de volta, a ficha volta a gravar negações em
silêncio (PM1) e o rebaixamento volta a valer só no próximo login (PM7).
