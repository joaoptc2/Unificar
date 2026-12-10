# Roteiro de testes — Administração do núcleo

Versão para testes de 09/12/2026. Para a TI e para quem cuida das permissões.
Não é preciso saber programar.

Este roteiro cobre a **Administração** do portal: usuários, grupos e
permissões, módulos, configurações, aparência, atualizações de banco,
checkup, backup, e-mail, auditoria e a configuração dos módulos vista por quem
não é administrador. A aba **Acessos dos funcionários** (criar acesso padrão,
redefinir e reenviar a senha padrão) está no roteiro do RH (`rh.md`); o
cadastro de **Layouts de documentos** (papel timbrado, capa, cabeçalho) está
nos roteiros de Documentos e da Intranet.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes. A senha
  de teste é `Teste@2026` e só existe no ambiente de testes.
- **Dados fictícios:** todos os nomes, CPFs e e-mails são inventados. Não
  digite dado real de ninguém, nem nas observações.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata e a tela). Informe o ID do caso ao relatar.
- **★ Mudou nesta versão:** casos que conferem uma correção desta versão.
- **Cuidado com o que vale para todos:** módulos, configurações e aparência
  mudam a tela de **todos os testadores** ao mesmo tempo. Combine o horário e
  desfaça no fim de cada caso (o roteiro diz como).
- **Dois navegadores:** alguns casos pedem duas sessões ao mesmo tempo (por
  exemplo, Chrome com o `admin` e Firefox, ou uma janela anônima, com outro
  usuário).
- Se precisar voltar tudo ao estado inicial, peça à TI para **zerar o
  ambiente**.

### Contas usadas neste roteiro

| Login | Perfil | O que deve ver na Administração |
|---|---|---|
| `admin` | Administrador global | Tudo: Usuários, Grupos de permissões, Módulos, Configurações, Aparência, Atualizações de banco, Backup, E-mail, Assistente (IA), Auditoria, Layouts de documentos e a configuração de todos os módulos |
| `teste.rh` | RH | Só a configuração do RH (Departamentos, Cargos, Acessos dos funcionários, Aniversariantes (A4), Vacinas (catálogo)) |
| `teste.ccih` | CCIH/SESMT | Só o RH, com a aba Vacinas (catálogo) |
| `teste.qualidade` | Qualidade/Documentos | Layouts de documentos e a configuração de Documentos |
| `teste.enfermagem` | Enfermagem | Não vê o item Administração |
| `teste.semacesso` | Sem acesso | Não vê o item Administração |

A senha de todos é `Teste@2026`. Para abrir a Administração: clique no seu
nome no alto, à direita, e em **Administração**.

## Lista dos casos

| ID | Caso | Perfil | ★ |
|---|---|---|---|
| ADM-01 | Visão geral da Administração (e a barra do alto numa tela comum) | admin | ★ |
| ADM-02 | Lista e busca de usuários | admin | |
| ADM-03 | Criar usuário com troca de senha no primeiro login | admin | |
| ADM-04 | Usuário com dois-pontos é recusado | admin | ★ |
| ADM-05 | Usuário igual ao e-mail de outra conta é recusado | admin | ★ |
| ADM-06 | Desativar e reativar um usuário | admin | |
| ADM-07 | Definir uma senha nova para um usuário | admin | |
| ADM-08 | Grupos de permissões | admin | |
| ADM-09 | Ficha de permissões não apaga o Meu espaço em silêncio | admin | ★ |
| ADM-10 | Salvar a ficha sem mudar nada | admin | ★ |
| ADM-11 | Negar de propósito um item do Meu espaço | admin | ★ |
| ADM-12 | Promover e rebaixar administrador vale na hora | admin + teste.rh | ★ |
| ADM-13 | Ficha de permissões de um administrador global | admin | ★ |
| ADM-14 | Módulos: nome, ordem e ativo | admin | |
| ADM-15 | Configurações | admin | |
| ADM-16 | Aparência: mudar e restaurar | admin | |
| ADM-17 | Aparência: o filtro de segurança do CSS avisa o que mudou | admin | ★ |
| ADM-18 | Atualizações de banco: a migração 022 está aplicada | admin | ★ |
| ADM-19 | Checkup do sistema | admin | |
| ADM-20 | Backup | admin | |
| ADM-21 | E-mail desligado no ambiente de testes | admin | |
| ADM-22 | Auditoria | admin | ★ |
| ADM-23 | Configuração do RH vista pelo perfil RH | teste.rh | |
| ADM-24 | Configuração vista pela CCIH | teste.ccih | |
| ADM-25 | Configuração da Comunicação (chat) | admin | |
| ADM-26 | Não deve acontecer: abrir Usuários sem ser administrador | teste.rh | |
| ADM-27 | Não deve acontecer: abrir aba de configuração sem permissão | teste.ccih | |
| ADM-28 | Não deve acontecer: perfis sem configuração não veem a Administração | teste.enfermagem, teste.semacesso | |
| ADM-29 | Layouts de documentos: quem vê | teste.qualidade, teste.rh | |
| ADM-30 | Administração no celular | admin | |
| ADM-31 | RH — Departamentos: nome repetido ou vazio é recusado | teste.rh | ★ |

---

## Perfil: administrador global (`admin`)

### ADM-01 · Visão geral da Administração (e a barra do alto numa tela comum) ★

**Pré-condição:** logado como `admin` (ele vê todos os módulos, então a
barra do alto fica cheia), de preferência num **notebook comum** (tela de
1366 px) ou num monitor com o Windows em **125%**. Se o seu monitor for
grande, deixe a janela do navegador mais estreita (cerca de metade da tela).

**Passos**
1. Sem rolar a página, olhe a barra azul do alto: o **sino** e o **seu nome**
   aparecem à direita, dentro da tela? Passe o mouse sobre a lista de módulos
   e role para o lado (roda do mouse com Shift, ou arrastando no touchpad).
2. Clique no seu nome no alto, à direita, e em **Administração**.

**Resultado esperado:** passo 1, o sino e o nome ficam visíveis à direita o
tempo todo; só a lista de módulos rola para o lado. Passo 2: abre **Administração da plataforma** com quatro
números (**Usuários**, **Ativos**, **Grupos**, **Contas Moodle**), o quadro
**Atividade recente** (colunas Quando, Usuário, Módulo, Ação) e, embaixo,
**Configuração dos módulos** com os cartões Documentos, Comunicação, RH e
Manutenção. O menu lateral tem **Visão geral**, **Usuários**, **Grupos de
permissões**, **Módulos**, **Configurações**, **Aparência**, **Atualizações de
banco**, **Backup**, **E-mail**, **Assistente (IA)**, **Auditoria** e, em
**Padronização**, **Layouts de documentos**.

> **★ Mudou nesta versão** — **Antes:** com muitos módulos na barra (o
> administrador vê todos), o sino e o menu do nome (Administração, Sair)
> ficavam **fora da tela** em telas de até cerca de 1600 px, e a página não
> rolava para chegar até eles: não dava para abrir a Administração nem sair.
> **Agora:** o sino e o nome ficam sempre à direita e só a lista de módulos
> rola. **Como conferir:** passo 1, numa tela de notebook ou com a janela
> estreita. Anote na observação a largura da tela ou o zoom do Windows, se
> souber.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-02 · Lista e busca de usuários

**Pré-condição:** logado como `admin`.

**Passos**
1. No menu lateral, clique em **Usuários**.
2. Em **Buscar por nome, e-mail ou usuário**, digite `teste` e clique na lupa.
3. Busque `00000000` (o começo do usuário das contas de funcionários, que é o
   CPF só com números) e depois `ana`.

**Resultado esperado:** a lista mostra, para cada pessoa, o nome, o e-mail, o
usuário, os grupos, um número por módulo (quantas permissões tem; "—" quando
nenhuma) e o **Status** (**ativo** ou **inativo**). O `admin` tem o selo
**Admin**; a conta `aluno.moodle` tem o selo do Moodle (chapéu de formatura).
A busca `teste` traz os perfis de teste; `00000000` traz as contas dos
funcionários (Ana, Bruno, Carla, Gabriela, Hugo, Íris e as criadas nos testes);
`ana` traz a Ana Teste da Silva. A conta da Íris aparece **inativo**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-03 · Criar usuário com troca de senha no primeiro login

**Pré-condição:** logado como `admin`. Use só dados fictícios.

**Passos**
1. Em **Usuários**, clique em **Novo usuário**.
2. Preencha **Nome \*** `Teste Roteiro TI (fictício)`, **Usuário \***
   `teste.roteiro`, **E-mail \*** `teste.roteiro@teste.invalid`, **Senha \***
   `Inicial@2026`.
3. Deixe ligado **Ativo**, ligue **Exigir troca de senha no próximo login** e,
   em **Grupos**, marque **Colaboradores (teste)**. Clique em **Salvar**.
4. Em outro navegador, entre com `teste.roteiro` / `Inicial@2026`.

**Resultado esperado:** o passo 3 mostra "Usuário salvo." e abre a ficha
**Permissões — Teste Roteiro TI (fictício)**. No passo 4, a pessoa entra e cai
na tela **Senha e verificação em duas etapas** com "Você precisa definir uma
nova senha antes de continuar.". Depois de trocar, vê os cartões
**Documentos**, **Comunicação** e o Meu espaço.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-04 · Usuário com dois-pontos é recusado ★

**Pré-condição:** logado como `admin`.

**Passos**
1. Em **Usuários**, clique em **Novo usuário**.
2. Preencha **Nome \*** `Teste Dois Pontos (fictício)`, **Usuário \***
   `teste:pontos`, **E-mail \*** `teste.pontos@teste.invalid`, **Senha \***
   `Inicial@2026` e clique em **Salvar**.

**Resultado esperado:** a tela volta com "O nome de usuário não pode conter
":"." e a conta não é criada (não aparece na lista de usuários).

> **★ Mudou nesta versão** — **Antes:** a tela aceitava ":" no usuário, mas o
> login recusa esse texto, e a conta nunca conseguiria entrar. **Agora:** a
> própria tela recusa (o e-mail também não pode ter ":"). **Como conferir:**
> a mensagem acima.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-05 · Usuário igual ao e-mail de outra conta é recusado ★

**Pré-condição:** logado como `admin`. A conta `teste.rh` tem o e-mail
`teste.rh@teste.invalid`.

**Passos**
1. Em **Usuários**, clique em **Novo usuário**.
2. Preencha **Nome \*** `Teste Colisão (fictício)`, **Usuário \***
   `teste.rh@teste.invalid`, **E-mail \*** `teste.colisao@teste.invalid`,
   **Senha \*** `Inicial@2026` e clique em **Salvar**.
3. Repita com **Usuário \*** `teste.colisao` e **E-mail \*** `teste.rh`
   (o navegador pode pedir um e-mail com "@"; se pedir, use
   `teste.rh@teste.invalid` no e-mail).

**Resultado esperado:** nos dois casos, "Já existe um usuário com esse e-mail
ou nome de usuário." e nada é criado.

> **★ Mudou nesta versão** — **Antes:** o e-mail de uma pessoa podia ser o
> usuário de outra; ao entrar com esse texto, o sistema escolhia uma das duas
> contas ao acaso. **Agora:** as telas recusam a colisão e, numa colisão
> antiga, vale o usuário. **Como conferir:** a mensagem acima.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-06 · Desativar e reativar um usuário

**Pré-condição:** logado como `admin`. Use a conta criada no ADM-03
(`teste.roteiro`).

**Passos**
1. Em **Usuários**, clique no lápis (**Editar**) da conta `teste.roteiro`.
2. Clique em **Desativar usuário** e confirme.
3. Em outro navegador, tente entrar com `teste.roteiro` e a senha dele.
4. Volte em **Editar**, ligue **Ativo** e clique em **Salvar**.
5. Tente entrar de novo.

**Resultado esperado:** passo 2, "Usuário desativado." e o status
**inativo**; passo 3, "Credenciais inválidas."; passo 4, "Usuário salvo.";
passo 5, entra. Na ficha do próprio `admin` não aparece o botão **Desativar
usuário** (ninguém se desativa).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-07 · Definir uma senha nova para um usuário

**Pré-condição:** dois navegadores. Navegador B logado como `teste.roteiro`
(do ADM-03). Navegador A como `admin`.

**Passos**
1. No navegador A, em **Usuários**, clique no lápis da conta `teste.roteiro`.
2. Em **Senha (em branco = não alterar)**, digite `Nova@2026x` e clique em
   **Salvar**.
3. No navegador B, clique em qualquer item do menu.
4. No navegador B, entre com `teste.roteiro` / `Nova@2026x`.

**Resultado esperado:** passo 2, "Usuário salvo."; passo 3, a sessão do
navegador B cai e volta à tela de entrada; passo 4, entra.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-08 · Grupos de permissões

**Pré-condição:** logado como `admin`.

**Passos**
1. No menu lateral, clique em **Grupos de permissões**.
2. Clique no lápis do grupo **Teste: RH**.
3. Confira **Dados do grupo**, **Membros** e **Permissões do grupo**. No campo
   **filtrar...** de Membros, digite `rh`.
4. Clique em **Cancelar** sem salvar.

**Resultado esperado:** a lista mostra os grupos "Colaboradores (teste)" e os
"Teste: ...", com a quantidade de membros e de permissões. O formulário do
grupo mostra o nome, a descrição, a lista de membros (com o "Teste RH (perfil
fictício)" marcado) e as caixas de permissão por módulo, com botões de atalho
(ex.: no RH, **Administrador**, **RH**, **Gestor**, **Visualizador**,
**Funcionário**, **Comissão de ética (denúncias)**, **Marcar tudo**,
**Limpar**). O filtro esconde quem não tem "rh" no nome ou e-mail.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-09 · Ficha de permissões não apaga o Meu espaço em silêncio ★

**Pré-condição:** dois navegadores: A com `admin`, B com `teste.rh`. **Este
caso muda um grupo e as permissões do `teste.rh`; o passo 8 desfaz.** **Combine com o RH:** as permissões e o papel do `teste.rh` mudam na hora para quem estiver usando essa conta (faça quando o RH não estiver nas telas do RH, por exemplo nos casos da Minha Área com o Bruno).

**Passos**
1. No navegador A, abra **Grupos de permissões** > lápis de **Colaboradores
   (teste)**.
2. No quadro **Meu espaço**, em **Tarefas**, marque só **Ver as próprias
   tarefas** e clique em **Salvar grupo** ("Grupo salvo.").
3. Abra **Usuários** e clique no escudo (**Permissões**) da linha "Teste RH
   (perfil fictício)".
4. Olhe o quadro **Meu espaço**: conte as caixas marcadas.
5. No quadro **RH**, em **Brindes (troca de pontos)**, desmarque **Excluir
   brindes**. Clique em **Salvar permissões**.
6. No navegador B, abra o cartão do Meu espaço ("Teste") e confira o menu
   lateral.
7. No navegador A, marque de novo **Excluir brindes** e clique em **Salvar
   permissões**.
8. Volte ao grupo **Colaboradores (teste)**, desmarque **Ver as próprias
   tarefas** e clique em **Salvar grupo**.

**Resultado esperado**
- Passo 4: as **15** caixas do Meu espaço aparecem marcadas.
- Passo 5: "Permissões do usuário atualizadas: 0 concedida(s), 1 revogada(s)."
  e "Revogadas: RH: Brindes (troca de pontos) — Excluir brindes.". Nada do
  Meu espaço aparece como revogado.
- Passo 6: o menu do Meu espaço continua com **Hoje**, **Agenda**,
  **Tarefas**, **Notas**, **Solicitações**, **Formulários** e **E-mail**.
- Passo 7: "Permissões do usuário atualizadas: 1 concedida(s), 0
  revogada(s).".

> **★ Mudou nesta versão** — **Antes:** para quem era de um grupo que dava
> alguma caixa do Meu espaço, a ficha mostrava marcadas só essas caixas; salvar
> a ficha (mesmo mudando outra coisa) gravava as outras como **proibidas** e
> dizia só "Permissões do usuário atualizadas.". A pessoa perdia e-mail,
> tarefas, notas, formulários e solicitações sem ninguém saber. **Agora:** a
> ficha mostra o Meu espaço como vale de verdade, salva só o que foi mexido e
> diz o que foi concedido e revogado. **Como conferir:** passos 4, 5 e 6.

> **Decisão para confirmar (DP-34, TI)** — o sistema faz assim:
> **Permissões:** a ficha muda só o que foi mexido; promover vale na hora; o
> código iguala maiúsculas e espaço no fim, mas **não acento** (uma linha
> acentuada gravada por SQL fica sem efeito; o script de revisão a aponta).
> Não há uma alternativa pronta: diga se o seu setor concorda e, se não, o que
> esperava. Além de marcar OK ou Falhou, escreva na observação "confirmo" ou
> "prefiro a alternativa" e por quê (o resultado esperado acima continua
> valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-10 · Salvar a ficha sem mudar nada ★

**Pré-condição:** logado como `admin`.

**Passos**
1. Em **Usuários**, clique no escudo (**Permissões**) da linha "Teste CCIH/SESMT
   (perfil fictício)".
2. Sem mexer em nada, clique em **Salvar permissões**.

**Resultado esperado:** "Nenhuma permissão foi alterada.".

> **★ Mudou nesta versão** — **Antes:** salvar sem mexer regravava a ficha
> inteira e respondia "Permissões do usuário atualizadas." mesmo sem mudança
> (e podia gravar proibições, como no ADM-09). **Agora:** nada é regravado e o
> aviso diz isso. **Como conferir:** a mensagem acima.

> **Decisão para confirmar (DP-34, TI)** — o sistema faz assim:
> **Permissões:** a ficha muda só o que foi mexido; promover vale na hora; o
> código iguala maiúsculas e espaço no fim, mas **não acento** (uma linha
> acentuada gravada por SQL fica sem efeito; o script de revisão a aponta).
> Não há uma alternativa pronta: diga se o seu setor concorda e, se não, o que
> esperava. Além de marcar OK ou Falhou, escreva na observação "confirmo" ou
> "prefiro a alternativa" e por quê (o resultado esperado acima continua
> valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-11 · Negar de propósito um item do Meu espaço ★

**Pré-condição:** dois navegadores: A com `admin`, B com `teste.rh`. O passo 4
desfaz. **Combine com o RH:** as permissões e o papel do `teste.rh` mudam na hora para quem estiver usando essa conta (faça quando o RH não estiver nas telas do RH, por exemplo nos casos da Minha Área com o Bruno).

**Passos**
1. No navegador A, abra a ficha de **Permissões** do "Teste RH (perfil
   fictício)".
2. No quadro **Meu espaço**, em **Caixa de e-mail pessoal**, desmarque **Abrir
   e ler a própria caixa**. Clique em **Salvar permissões**.
3. No navegador B, abra o Meu espaço e confira o menu.
4. No navegador A, marque de novo a caixa e salve.

**Resultado esperado:** passo 2, "Permissões do usuário atualizadas: 0
concedida(s), 1 revogada(s)." e "Revogadas: Meu espaço: Caixa de e-mail
pessoal — Abrir e ler a própria caixa."; passo 3, o item **E-mail** sumiu do
menu do Meu espaço (os outros continuam); depois do passo 4, volta.

> **★ Mudou nesta versão** — a negação continua possível, mas agora ela só é
> gravada quando o administrador desmarca a caixa, e o aviso diz o nome da
> permissão revogada. **Como conferir:** passo 2.

> **Decisão para confirmar (DP-34, TI)** — o sistema faz assim:
> **Permissões:** a ficha muda só o que foi mexido; promover vale na hora; o
> código iguala maiúsculas e espaço no fim, mas **não acento** (uma linha
> acentuada gravada por SQL fica sem efeito; o script de revisão a aponta).
> Não há uma alternativa pronta: diga se o seu setor concorda e, se não, o que
> esperava. Além de marcar OK ou Falhou, escreva na observação "confirmo" ou
> "prefiro a alternativa" e por quê (o resultado esperado acima continua
> valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-12 · Promover e rebaixar administrador vale na hora ★

**Pré-condição:** dois navegadores: A com `admin`, B com `teste.rh` (já
logado, na página Início). O passo 6 desfaz. **Combine com o RH:** as permissões e o papel do `teste.rh` mudam na hora para quem estiver usando essa conta (faça quando o RH não estiver nas telas do RH, por exemplo nos casos da Minha Área com o Bruno).

**Passos**
1. No navegador B, confira os cartões do Início e o menu do nome (tem
   **Administração**, que só mostra a configuração do RH).
2. No navegador A, em **Usuários**, clique no lápis do "Teste RH (perfil
   fictício)", ligue **Administrador global (todas as permissões em todos os
   módulos)** e clique em **Salvar**.
3. No navegador B, **sem sair**, clique no nome do hospital (Início).
4. No navegador B, abra **Administração**.
5. No navegador A, desligue **Administrador global** do "Teste RH" e salve.
6. No navegador B, clique em qualquer página (ex.: Início) e depois tente
   abrir **Administração** > **Usuários** pela barra de endereço
   (`index.php?m=admin&a=users`).

**Resultado esperado**
- Passo 3: aparecem todos os módulos (Documentos, Comunicação, RH, Manutenção,
  Intranet, Planejamento, Enfermagem, Meu espaço).
- Passo 4: a Administração completa, com **Usuários**, **Grupos de
  permissões** etc.
- Passo 6: volta a ver só os cartões de antes; **Usuários** mostra **Acesso
  negado** com "Acesso restrito aos administradores da plataforma.".

> **★ Mudou nesta versão** — **Antes:** o papel de administrador ficava
> guardado na sessão: quem era rebaixado continuava administrador até sair e
> entrar de novo (e podia se promover de volta). **Agora:** o papel é relido a
> cada página, para promover e para rebaixar, sem derrubar a sessão. **Como
> conferir:** passos 3 e 6, sem sair do navegador B.

> **Decisão para confirmar (DP-34, TI)** — o sistema faz assim:
> **Permissões:** a ficha muda só o que foi mexido; promover vale na hora; o
> código iguala maiúsculas e espaço no fim, mas **não acento** (uma linha
> acentuada gravada por SQL fica sem efeito; o script de revisão a aponta).
> Não há uma alternativa pronta: diga se o seu setor concorda e, se não, o que
> esperava. Além de marcar OK ou Falhou, escreva na observação "confirmo" ou
> "prefiro a alternativa" e por quê (o resultado esperado acima continua
> valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-13 · Ficha de permissões de um administrador global ★

**Pré-condição:** logado como `admin`.

**Passos**
1. Em **Usuários**, clique no escudo (**Permissões**) da linha "Administrador
   de Testes".
2. Leia o aviso do alto.
3. Confira as caixas: elas mostram as permissões **individuais e dos grupos**
   dele (as que valem se ele deixar de ser administrador), e não "tudo".
4. No quadro **Comunicação**, marque **Arquivar** e clique em **Salvar
   permissões**.
5. Desmarque de novo **Arquivar** e salve.

**Resultado esperado:** passo 2, o aviso "Este usuário é administrador global
e possui todas as permissões automaticamente — a matriz abaixo não se aplica
enquanto essa opção estiver ativa."; passo 3, no ambiente de testes as caixas
do "Administrador de Testes" vêm desmarcadas (ele não tem permissão
individual nem grupo), menos as do **Meu espaço**, que todo usuário tem; passos 4 e 5, "Permissões individuais gravadas.
Enquanto for administrador global, este usuário continua com todas as
permissões." e a caixa fica como você deixou (marcada no passo 4, desmarcada
no passo 5). Em nenhum momento ele perde acesso a algum módulo.

> **★ Mudou nesta versão** — **Antes:** a mensagem dizia "Permissões do usuário
> atualizadas." e parecia que o administrador tinha perdido a permissão; e a
> ficha mostrava tudo marcado: desmarcar e salvar gravava a retirada, mas a
> caixa voltava marcada e não havia como desfazer pela tela (a retirada
> passava a valer se ele deixasse de ser administrador). **Agora:** a mensagem
> explica que nada muda enquanto ele for administrador global, e a ficha
> mostra e muda as permissões que valeriam sem o papel. **Como conferir:**
> passos 3 a 5.

> **Decisão para confirmar (DP-43, TI)** — o sistema faz assim: **Permissões
> de um administrador global:** a ficha mostra e muda as permissões que valem
> sem o papel (para um administrador sem grupo nem permissão individual, as
> caixas vêm desmarcadas, menos as do Meu espaço, que todo usuário tem). A
> alternativa é: esconder a matriz enquanto ele for administrador. Além de
> marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-14 · Módulos: nome, ordem e ativo

**Pré-condição:** logado como `admin`. **Muda a tela de todos**: combine o
horário e desfaça no passo 5.

**Passos**
1. No menu lateral, clique em **Módulos**.
2. Na linha **Comunicação**, em **Nome no sistema**, digite `Chat do hospital`
   e clique em **Salvar**.
3. Abra o Início: o cartão passa a se chamar "Chat do hospital".
4. Na linha **Planejamento**, desligue **Ativo** e salve. Abra o Início e tente
   `index.php?m=planejamento` pela barra de endereço.
5. Desfaça: apague o texto de **Nome no sistema** da Comunicação, ligue de
   novo **Ativo** no Planejamento e salve.

**Resultado esperado:** passo 2, "Módulos atualizados."; passo 3, o nome novo
aparece no Início e no topo; passo 4, o Planejamento some do Início e o
endereço mostra "Módulo não encontrado ou desativado."; passo 5, tudo volta
como era.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-15 · Configurações

**Pré-condição:** logado como `admin`.

**Passos**
1. No menu lateral, clique em **Configurações**.
2. Leia os quadros **Geral**, **Notificações**, **HTTPS**, a limpeza
   automática, **E-mail (SMTP)** e **Integração Moodle**.
3. Na limpeza, clique em **Simular (só contar)**.

**Resultado esperado:** **Nome da organização (exibido no topo)** mostra
"Hospital Fictício — AMBIENTE DE TESTES". Em **HTTPS**, se o ambiente for
acessado por `http://`, as opções aparecem bloqueadas com o aviso "Esta página
chegou por http. ...". **E-mail (SMTP)** e **Integração Moodle** aparecem
**Desabilitado**/**Desabilitada** (é o esperado no ambiente de testes). A
simulação só conta (não apaga nada).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-16 · Aparência: mudar e restaurar

**Pré-condição:** logado como `admin`. **Muda a tela de todos**: desfaça no
passo 5.

**Passos**
1. No menu lateral, clique em **Aparência**.
2. Em **Cores da marca**, mude a **Cor primária** e veja a
   **Pré-visualização** ao lado (botões **claro** e **escuro**).
3. Em **Página inicial**, leia a ajuda embaixo do campo **Saudação** e mude o
   texto para `Bom plantão, {primeiro_nome}!`.
4. Clique em **Salvar aparência** e abra o Início em outra aba.
5. Desfaça: volte a cor e apague a saudação, ou use **Restaurar padrão**.

**Resultado esperado:** a pré-visualização acompanha as mudanças antes de
salvar; no passo 3 a ajuda diz "{nome} vira o nome completo de quem entrou e
{primeiro_nome}, só o primeiro nome"; o passo 4 mostra "Aparência salva." e o
Início passa a dizer "Bom plantão, Administrador!" com a cor nova (com
`{nome}` apareceria "Bom plantão, Administrador de Testes!"); o passo 5 volta ao normal ("Aparência
salva." ou "Identidade visual restaurada para o padrão.").

> **Decisão para confirmar (DP-42, TI)** — o sistema faz assim: **Saudação da
> página inicial:** `{nome}` continua sendo o nome completo e
> `{primeiro_nome}` o primeiro nome, como na produção; só a ajuda mudou. A
> alternativa é: `{nome}` passar a ser o primeiro nome (muda a tela de quem já
> usa `{nome}`). Além de marcar OK ou Falhou, escreva na observação "confirmo"
> ou "prefiro a alternativa" e por quê (o resultado esperado acima continua
> valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-17 · Aparência: o filtro de segurança do CSS avisa o que mudou ★

**Pré-condição:** logado como `admin`. Anote antes o que já está escrito no
campo do CSS (no ambiente de testes, em geral, está vazio).

**Passos**
1. Em **Aparência**, desça até **CSS do administrador**.
2. Apague o que houver e cole exatamente:
   `@import url(https://exemplo.invalid/estilo.css); .roteiro-teste { color: red; }`
3. Clique em **Salvar aparência**.
4. Confira o texto que ficou no campo.
5. Apague o campo inteiro e clique em **Salvar aparência**.

**Resultado esperado:** passo 3, a mensagem amarela começa com "Aparência
salva, mas: o filtro de segurança alterou o CSS (remove @import, endereço
externo e script, ...". Passo 4, o `@import` sumiu e a regra
`.roteiro-teste { color: red; }` ficou. Passo 5, "Aparência salva.". Em
nenhum momento aparece erro de sistema (página de erro 500).

> **★ Mudou nesta versão** — **Antes:** alguns disfarces de endereço externo
> passavam pelo filtro, o filtro não rodava ao servir o CSS, a tela não dizia
> que tinha mudado o texto, e um certo tipo de escape com barra invertida dava
> erro 500. **Agora:** o filtro fecha esses disfarces, roda também ao servir e
> a tela avisa quando o CSS gravado é diferente do enviado. **Como conferir:**
> passos 3 e 4.

> **Decisão para confirmar (DP-35, TI)** — o sistema faz assim: **Aparência:**
> o filtro do CSS roda também ao servir, então um CSS legítimo com barra
> invertida (`.md\:flex`) muda no dia da publicação. Não há uma alternativa
> pronta: diga se o seu setor concorda e, se não, o que esperava. Além de
> marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-18 · Atualizações de banco: a migração 022 está aplicada ★

**Pré-condição:** logado como `admin`.

**Passos**
1. No menu lateral, clique em **Atualizações de banco**.
2. Procure a linha `022_rh_vacinas_calendario_sorologia.sql`.

**Resultado esperado:** a página **Atualizações de banco de dados** lista as
migrações com **Status** "aplicada"; a 022 está lá, aplicada. Não há nada
pendente.

> **★ Mudou nesta versão** — a migração 022 é nova: ela acrescenta ao catálogo
> de vacinas o calendário por dose e a sorologia obrigatória (veja os casos de
> vacina no roteiro do RH). Sem ela, salvar o catálogo de vacinas dá erro.
> **Como conferir:** passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-19 · Checkup do sistema

**Pré-condição:** logado como `admin`.

**Passos**
1. Em **Atualizações de banco**, clique em **Checkup do sistema**.
2. Leia o resumo e os quadros.

**Resultado esperado:** abre **Checkup de saúde do sistema** com o resumo (ok,
atenção, problema, informação) e o texto "Todos os itens são apenas leitura:
esta página não altera nada no sistema.". No ambiente de testes é normal haver
itens de **Segurança** e **Backup** com problema ou atenção (sem HTTPS, sem
backup agendado); anote só se algum item disser algo sem sentido ou der erro.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-20 · Backup

**Pré-condição:** logado como `admin`. O ambiente de testes só tem dados
fictícios; mesmo assim, não baixe o pacote para fora do computador da TI.

**Passos**
1. No menu lateral, clique em **Backup**.
2. Confira as abas **Cópias**, **Agendamento** e **Como restaurar**.
3. (Opcional, só a TI) Clique em **Gerar backup agora**, sem marcar **incluir
   os arquivos enviados (documentos, fotos, anexos)**.

**Resultado esperado:** a página **Backup e restauração** abre; sem backups,
mostra "Nenhum backup ainda. ...". No passo 3, o pacote aparece na lista
**Cópias guardadas** com data, tamanho e conteúdo.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-21 · E-mail desligado no ambiente de testes

**Pré-condição:** logado como `admin`. **Não configure** nenhum servidor de
e-mail de verdade neste ambiente.

**Passos**
1. No menu lateral, clique em **E-mail**.
2. Confira o selo do alto e as abas **Configuração**, **Layout**, **Teste de
   entrega**, **Recebimento**, **Fila**, **Diagnóstico** e **Histórico de
   testes**.

**Resultado esperado:** o selo **envio desligado** aparece; em **Enviar
e-mails** está escrito "Desligado, nada sai do sistema — comunicados e avisos
ficam esperando na fila.". As abas abrem sem erro.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-22 · Auditoria ★

**Pré-condição:** logado como `admin`. Faça depois do ADM-09 (e, se possível,
depois do reenvio da senha padrão do roteiro do RH).

**Passos**
1. No menu lateral, clique em **Auditoria**.
2. Procure as ações `perms.user_update`, `user.update` e, se o RH já testou o
   reenvio, `employee_access.reset_bulk` e `employee_access.reset`.

**Resultado esperado:** o **Log de auditoria** mostra Quando, Usuário, Módulo,
Ação, Entidade e IP. As ações dos casos feitos aparecem com o horário certo e
o usuário que fez. Nenhuma linha mostra senha, CPF ou data de nascimento.

> **★ Mudou nesta versão** — o registro da ficha de permissões passou a
> guardar o que foi concedido e revogado, e o reenvio da senha padrão registra
> cada conta e um resumo só com contagens. **Como conferir:** as ações acima
> aparecem.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-25 · Configuração da Comunicação (chat)

**Pré-condição:** logado como `admin`.

**Passos**
1. Em **Administração**, abra o cartão **Comunicação**.
2. Confira as abas **Categorias de canais**, **Emojis personalizados** e
   **Mensagens**.
3. Na aba **Mensagens**, confira **Prazo para excluir a própria mensagem**
   (sem mudar).

**Resultado esperado:** a página **Comunicação — configuração** abre com as
três abas; o botão **Abrir o módulo** leva ao chat. Em **Mensagens**, o prazo
padrão é "1 minuto". Os testes do chat estão no roteiro `chat.md`.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil: quem configura só o próprio módulo

### ADM-23 · Configuração do RH vista pelo perfil RH

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Clique no seu nome no alto, à direita, e em **Administração**.
2. Abra o cartão **RH**.

**Resultado esperado:** passo 1, a página **Administração** com "Você tem
acesso às configurações abaixo. A gestão de usuários, grupos e permissões é
feita pelos administradores da plataforma." e só o cartão **RH**. O menu
lateral tem **Visão geral** e **RH** (sem Usuários, Grupos, Módulos...). Passo
2, **RH — configuração** com as abas **Departamentos**, **Cargos**, **Acessos
dos funcionários**, **Aniversariantes (A4)** e **Vacinas (catálogo)**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-31 · RH — Departamentos: nome repetido ou vazio é recusado ★

**Pré-condição:** logado como `teste.rh`. Os departamentos semeados incluem
**Enfermagem** e **Qualidade**.

**Passos**
1. Abra **Administração**, o cartão **RH** e a aba **Departamentos**.
2. Clique em **Novo Departamento**, escreva **Nome** `Enfermagem` e clique em
   **Cadastrar**.
3. Repita o passo 2 com **Nome** `ENFERMAGEM` (só maiúsculas).
4. Na lista, clique no lápis da linha **Qualidade**, troque o **Nome** para
   `Enfermagem` e clique em **Atualizar**.
5. No lápis da **Qualidade** de novo, apague o nome, digite só três espaços e
   clique em **Atualizar**.

**Resultado esperado:** nos passos 2, 3 e 4, a mensagem "Já existe um
departamento com este nome." e nada é gravado (a lista continua com uma
**Enfermagem** e uma **Qualidade**). No passo 5, "Nome é obrigatório." e a
**Qualidade** continua com o nome.

> **★ Mudou nesta versão** — defeito antigo, achado durante a preparação desta
> versão de testes. **Antes:** criar ou renomear para um nome que já existe
> mostrava "Erro interno" (o banco recusa nome repetido), e renomear com o nome
> vazio era aceito. **Agora:** mensagem clara e nada gravado; maiúsculas e
> minúsculas contam como o mesmo nome, como no banco. **Como conferir:**
> passos 2 a 5.
>
> **Decisão para confirmar (DP-16, RH):** "Enfermagem" e "ENFERMAGEM" não
> podem existir ao mesmo tempo. Na observação, escreva "confirmo" ou "prefiro
> a alternativa".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-24 · Configuração vista pela CCIH

**Pré-condição:** logado como `teste.ccih`.

**Passos**
1. Abra **Administração** e o cartão **RH**.

**Resultado esperado:** o cartão **RH** mostra só "Vacinas (catálogo)"; dentro,
só a aba **Vacinas (catálogo)** aparece (é a permissão de gerenciar o catálogo
de vacinas que a CCIH/SESMT tem).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-29 · Layouts de documentos: quem vê

**Pré-condição:** duas contas: `teste.qualidade` e `teste.rh`.

**Passos**
1. Como `teste.qualidade`, abra **Administração** e confira o menu lateral.
2. Clique em **Layouts de documentos**.
3. Como `teste.rh`, abra `index.php?m=admin&a=layouts` pela barra de
   endereço.

**Resultado esperado:** passo 1, aparece **Padronização** > **Layouts de
documentos**; passo 2, abre a lista com o layout padrão (A4, ativo). O
cadastro de layouts é testado nos roteiros de Documentos e da Intranet. Passo
3, **Acesso negado** com "Você não tem permissão para gerenciar layouts de
documentos.".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## O que não deve acontecer

### ADM-26 · Não deve acontecer: abrir Usuários sem ser administrador

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Na barra de endereço, troque o fim do endereço por
   `index.php?m=admin&a=users` e tecle Enter.
2. Repita com `index.php?m=admin&a=groups`, `index.php?m=admin&a=appearance` e
   `index.php?m=admin&a=audit`.

**Resultado esperado:** todas mostram **Acesso negado** com "Acesso restrito
aos administradores da plataforma.". Nenhum dado aparece.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-27 · Não deve acontecer: abrir aba de configuração sem permissão

**Pré-condição:** logado como `teste.ccih`.

**Passos**
1. Abra pela barra de endereço
   `index.php?m=admin&a=module&slug=rh&tab=access`.

**Resultado esperado:** **Acesso negado** com "Você não tem permissão para
esta configuração." (a CCIH não cria nem redefine acessos de funcionários).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ADM-28 · Não deve acontecer: perfis sem configuração não veem a Administração

**Pré-condição:** contas `teste.enfermagem` e `teste.semacesso`.

**Passos**
1. Entre com cada uma e abra o menu do nome, no alto, à direita.
2. Abra `index.php?m=admin` pela barra de endereço.

**Resultado esperado:** o menu do nome não tem **Administração**; o endereço
mostra **Acesso negado** com "Acesso restrito aos administradores da
plataforma.".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Celular

### ADM-30 · Administração no celular

**Pré-condição:** celular com o navegador, logado como `admin`.

**Passos**
1. Abra **Administração** > **Usuários**.
2. Toque no botão de três tracinhos (☰) no alto, à esquerda, para abrir o
   menu lateral.
3. Arraste a tabela de usuários para os lados.
4. Abra a ficha de **Permissões** de um usuário e role até o fim.

**Resultado esperado:** o menu abre e fecha; a tabela rola para os lados sem
quebrar a página; as caixas de permissão dá para marcar com o dedo; o botão
**Salvar permissões** aparece no fim.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |
