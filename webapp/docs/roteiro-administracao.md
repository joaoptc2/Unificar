# Roteiro de testes — Conta e Administração no app novo

Versão de 23/12/2026, para o app novo (migração total). São os casos de
[`docs/roteiro-de-testes/acesso.md`](../../docs/roteiro-de-testes/acesso.md)
e de
[`docs/roteiro-de-testes/administracao.md`](../../docs/roteiro-de-testes/administracao.md)
reescritos para as telas do app, **com os mesmos códigos**, e um caso novo
(ACESSO-35) para o endereço guardado na entrada
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)).
Na etapa 11 ele substitui aqueles dois arquivos do roteiro do portal. A
execução no ambiente de testes está em
[`porte-administracao.md`, §16.3](porte-administracao.md#163-roteiro-dos-testadores-no-ambiente-de-testes).

Os casos que ficam com outras etapas, e os que deixaram de existir:

| Caso                                                           | Onde fica                                                                                                               |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| ADM-16, ADM-17 (Aparência)                                     | `roteiro-aparencia.md`, da etapa da Aparência                                                                           |
| ADM-23, ADM-24, ADM-27, ADM-31 (configuração do RH), ACESSO-26 | roteiro do RH, na etapa do RH (a configuração do RH e o "Redefinir senha" dos acessos dos funcionários são telas do RH) |
| ADM-25 (configuração da Comunicação)                           | roteiro do chat, na etapa do chat                                                                                       |
| ACESSO-33, ACESSO-34 (o app novo ao lado do portal)            | não se aplicam: o app novo **é** o sistema; não há mais um portal ao lado para comparar                                 |

Para a TI e para quem testa contas e permissões. Não é preciso saber
programar.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes; o app
  fica em `/app`. A senha de teste é `Teste@2026` e só existe no ambiente de
  testes. Nunca use aqui a sua senha da produção, nem esta senha na produção.
- **Dados fictícios:** nomes, CPFs (no formato 000.000.0XX-XX) e e-mails do
  ambiente são inventados. Não digite dado real de ninguém, nem no campo de
  observação. Nas contas que você criar, use e-mail terminado em
  `@example.com`.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **◆ Diferente do portal atual:** casos em que o app faz diferente de
  propósito (segurança, LGPD ou uma decisão do dono). O quadro diz como era e
  como é agora.
- **Casos que mudam dados:** vários casos trocam senhas, criam contas ou
  mudam permissões; cada um diz o que desfaz. Para voltar tudo ao estado
  inicial, peça à TI para **zerar o ambiente** (todas as contas voltam ao
  estado da tabela abaixo e as sessões abertas caem).
- **Esperas de 15 minutos:** as travas de tentativas erradas duram 15
  minutos. Os casos de trava estão no fim (ACESSO-11 a ACESSO-14); faça-os
  por último.
- **Dois navegadores:** alguns casos pedem duas sessões ao mesmo tempo
  (Chrome e Firefox, ou uma janela anônima).
- **O que vale para os módulos:** o Início do app mostra só os módulos que
  já estão no app novo. Os outros (Comunicação, RH, Manutenção,
  Planejamento, Enfermagem, Meu espaço) entram nas etapas deles; até lá, as
  permissões deles aparecem nas fichas e nos grupos, mas o cartão não aparece
  no Início.

### Contas usadas neste roteiro

| Login                | Quem é                               | Senha                   | Situação inicial                                   |
| -------------------- | ------------------------------------ | ----------------------- | -------------------------------------------------- |
| `admin`              | Administrador de Testes              | `Teste@2026`            | Administrador global                               |
| `teste.rh`           | Perfil do RH                         | `Teste@2026`            | Conta comum                                        |
| `teste.planejamento` | Perfil do Planejamento               | `Teste@2026`            | Conta comum (usada no 2FA e numa trava)            |
| `teste.qualidade`    | Qualidade/Documentos                 | `Teste@2026`            | Layouts de documentos e configuração de Documentos |
| `teste.ccih`         | CCIH/SESMT                           | `Teste@2026`            | Conta comum                                        |
| `teste.enfermagem`   | Enfermagem                           | `Teste@2026`            | Não configura módulo nenhum                        |
| `teste.semacesso`    | Sem módulo                           | `Teste@2026`            | Entra, mas não tem módulo nenhum no app            |
| `000.000.001-91`     | Ana Teste da Silva                   | `15031985` (nascimento) | Troca obrigatória no 1º acesso                     |
| `000.000.003-53`     | Carla Exemplo Lima (nasceu em 29/02) | `29021992`              | Troca obrigatória                                  |
| `000.000.007-87`     | Gabriela Demo Alves                  | `31121991`              | Troca obrigatória                                  |
| `000.000.008-68`     | Hugo Ficção Martins (afastado)       | `04041979`              | Troca obrigatória                                  |
| `000.000.009-49`     | Íris Simulada Barros (desligada)     | `08081993`              | Conta desativada: não entra                        |
| `aluno.moodle`       | Conta criada pelo Moodle             | sem senha do portal     | Só entra com o Moodle de testes ligado             |

### O que mudou para todos os casos (◆)

- **As contas de administrador** (a senha, o 2FA, os dados, o papel de
  administrador e a ativação) são alteradas pelo comando do servidor
  `unificar-contas`, que só a TI roda, e não pelas telas: a tela de usuário
  de um administrador mostra "Contas de administrador são alteradas pelo
  comando do servidor (unificar-contas), não por esta tela. Peça ao
  responsável pelo servidor." No portal atual, qualquer administrador mudava
  a senha de outro pela tela. (Decisão DA2, padrão a confirmar pelo dono.)
- **O backup** é feito todo dia pela rotina do servidor; a tela **Backup** só
  mostra o que a rotina registrou e explica como restaurar (no portal atual,
  a tela gerava, baixava e restaurava pacotes). (Decisão DA1, padrão a
  confirmar pelo dono.)

## Lista dos casos

| ID        | Caso                                                                 |
| --------- | -------------------------------------------------------------------- |
| ACESSO-01 | Tela de entrada                                                      |
| ACESSO-02 | Entrar com usuário e senha                                           |
| ACESSO-03 | Entrar pelo e-mail                                                   |
| ACESSO-04 | Senha errada                                                         |
| ACESSO-05 | Login que não existe                                                 |
| ACESSO-15 | Texto com dois-pontos no login                                       |
| ACESSO-35 | O endereço que a pessoa abriu volta depois da entrada                |
| ACESSO-06 | Conta desativada com a senha certa                                   |
| ACESSO-07 | Primeiro acesso com CPF e data de nascimento                         |
| ACESSO-08 | Troca obrigatória: nada abre antes de trocar                         |
| ACESSO-09 | Troca obrigatória: senha curta, confirmação diferente e troca certa  |
| ACESSO-10 | CPF digitado sem pontos                                              |
| ACESSO-16 | Funcionário afastado no primeiro acesso                              |
| ACESSO-17 | Sair                                                                 |
| ACESSO-18 | Esqueci minha senha                                                  |
| ACESSO-19 | Meu perfil                                                           |
| ACESSO-20 | Trocar a própria senha                                               |
| ACESSO-21 | Trava de 5 palpites da senha atual na troca de senha                 |
| ACESSO-22 | Verificação em duas etapas (2FA)                                     |
| ACESSO-23 | Notificações (sino)                                                  |
| ACESSO-24 | Perfil sem módulo nenhum                                             |
| ACESSO-25 | Não deve acontecer: abrir módulo sem permissão pelo endereço         |
| ACESSO-27 | Entrar pelo celular                                                  |
| ACESSO-28 | Moodle desligado: conta do Moodle não entra                          |
| ACESSO-29 | Moodle ligado: entrar com a conta do Moodle                          |
| ACESSO-30 | Moodle ligado: primeiro login cria a conta                           |
| ACESSO-31 | Moodle ligado: variações do usuário contam na mesma trava            |
| ACESSO-32 | Moodle ligado: mesmo usuário de uma conta do portal não entra nela   |
| ADM-01    | Visão geral da Administração (e a barra do alto)                     |
| ADM-02    | Lista e busca de usuários                                            |
| ADM-03    | Criar usuário com troca de senha no primeiro login                   |
| ADM-04    | Usuário com dois-pontos é recusado                                   |
| ADM-05    | Usuário igual ao e-mail de outra conta é recusado                    |
| ADM-06    | Desativar e reativar um usuário                                      |
| ADM-07    | Definir uma senha nova para um usuário                               |
| ADM-08    | Grupos de permissões                                                 |
| ADM-09    | Ficha de permissões não apaga o Meu espaço em silêncio               |
| ADM-10    | Salvar a ficha sem mudar nada                                        |
| ADM-11    | Negar de propósito um item do Meu espaço                             |
| ADM-12    | Promover e rebaixar administrador vale na hora                       |
| ADM-13    | Ficha de permissões de um administrador global                       |
| ADM-14    | Módulos: nome, ordem e ativo                                         |
| ADM-15    | Configurações                                                        |
| ADM-18    | Atualizações de banco                                                |
| ADM-19    | Checkup do sistema                                                   |
| ADM-20    | Backup                                                               |
| ADM-21    | E-mail desligado no ambiente de testes                               |
| ADM-22    | Auditoria                                                            |
| ADM-29    | Layouts de documentos e configuração de Documentos: quem vê          |
| ADM-26    | Não deve acontecer: abrir Usuários sem ser administrador             |
| ADM-28    | Não deve acontecer: perfis sem configuração não veem a Administração |
| ADM-30    | Administração no celular                                             |
| ACESSO-11 | Trava de 3 erros na conta de primeiro acesso (nascida em 29/02)      |
| ACESSO-12 | Trava de 5 erros na conta comum                                      |
| ACESSO-13 | O bloqueio de uma pessoa não bloqueia o hospital inteiro             |
| ACESSO-14 | Usuário e e-mail da mesma pessoa contam juntos                       |

## Entrada (qualquer pessoa)

### ACESSO-01 · Tela de entrada

**Pré-condição:** sem estar logado (se estiver, clique no seu nome no alto,
à direita, e em **Sair**).

**Passos**

1. Abra o endereço do ambiente de testes com `/app` no fim.
2. Leia a tela.

**Resultado esperado:** a aba do navegador mostra "Entrar — Hospital
Fictício — AMBIENTE DE TESTES". A tela tem os campos **CPF, e-mail ou
usuário** e **Senha**, o botão **Entrar** e o link **Esqueci minha senha**.
Embaixo aparece, sempre, o texto: "Não consegue entrar? Depois de algumas
tentativas erradas, o acesso fica bloqueado por alguns minutos. Se continuar
sem conseguir, procure o RH."

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-02 · Entrar com usuário e senha

**Pré-condição:** conta `teste.rh`.

**Passos**

1. Em **CPF, e-mail ou usuário**, digite `teste.rh`; em **Senha**,
   `Teste@2026`; clique em **Entrar**.

**Resultado esperado:** abre o **Início**, com "Olá, Teste 👋", "Escolha um
módulo para começar." e o cartão **Documentos**. No alto, à direita, aparece
o nome "Teste RH (perfil fictício)".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-03 · Entrar pelo e-mail

**Pré-condição:** conta `teste.rh` (e-mail `teste.rh@teste.invalid`).

**Passos**

1. Entre com `teste.rh@teste.invalid` e `Teste@2026`.

**Resultado esperado:** entra na mesma conta do ACESSO-02 (mesmo nome no
alto, mesmo cartão).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-04 · Senha errada

**Pré-condição:** conta `teste.rh`. Faça **uma** tentativa errada só.

**Passos**

1. Entre com `teste.rh` e a senha `SenhaErrada1`.

**Resultado esperado:** a tela de entrada fica, com a mensagem em vermelho
"Credenciais inválidas."; o campo do usuário continua preenchido.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-05 · Login que não existe

**Passos**

1. Entre com `ninguem.aqui` e a senha `qualquer1`.

**Resultado esperado:** a mesma mensagem do ACESSO-04, "Credenciais
inválidas.", sem diferença perceptível de tempo. A tela não diz se o usuário
existe.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-15 · Texto com dois-pontos no login

**Passos**

1. Entre com `2fa:1` e a senha `qualquer1`.
2. Entre com `admin` e `Teste@2026`.

**Resultado esperado:** passo 1, "Credenciais inválidas."; passo 2, entra
normalmente (o texto do passo 1 não mexe na conta de ninguém).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-35 · O endereço que a pessoa abriu volta depois da entrada

Caso novo: no portal atual, quem abria um link de um módulo sem estar logado
caía no Início depois de entrar.

**Pré-condição:** sem estar logado.

**Passos**

1. Abra o endereço do ambiente com `/app/documentos` no fim.
2. Entre com `teste.rh` / `Teste@2026`.

**Resultado esperado:** passo 1, aparece a tela de entrada (o endereço
termina em `/app/entrar?volta=%2Fdocumentos`); passo 2, abre direto o módulo
**Documentos**, não o Início.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Funcionário com a senha padrão (CPF + data de nascimento)

### ACESSO-06 · Conta desativada com a senha certa

**Pré-condição:** Íris (desligada), `000.000.009-49`, nascimento `08081993`.

**Passos**

1. Entre com `000.000.009-49` e `08081993`.

**Resultado esperado:** "Credenciais inválidas." — exatamente essa, nunca
"Usuário desativado". Não entra.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-07 · Primeiro acesso com CPF e data de nascimento

**Pré-condição:** Ana, `000.000.001-91`, senha `15031985` (troca pendente).

**Passos**

1. Entre com `000.000.001-91` e `15031985`.

**Resultado esperado:** abre a tela **Alterar senha** com o aviso amarelo
"Você precisa definir uma nova senha antes de continuar.". Ela tem só **Nova
senha** ("Pelo menos 8 caracteres.") e **Confirme a nova senha**, sem a
**Senha atual**, e o botão **Salvar nova senha**.

> **◆ Diferente do portal atual** — **Antes:** a troca obrigatória abria a
> tela **Senha e verificação em duas etapas**. **Agora:** é uma tela própria,
> só com a troca; a **Senha e 2FA** continua no menu do nome.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-08 · Troca obrigatória: nada abre antes de trocar

**Pré-condição:** continue como Ana, na tela do ACESSO-07, sem trocar.

**Passos**

1. Troque o fim do endereço por `/app/documentos` e tecle Enter.
2. Repita com `/app/admin`, `/app/perfil` e, por último, `/app/`.

**Resultado esperado:** em todos os passos volta a tela **Alterar senha** com
"Você precisa definir uma nova senha antes de continuar.". Nenhum módulo nem
o perfil abrem. (O app guarda o último endereço pedido e o abre depois da
troca; por isso o passo 2 termina no Início.)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-09 · Troca obrigatória: senha curta, confirmação diferente e troca certa

**Pré-condição:** continue como Ana, na tela de troca. **Este caso muda a
senha da Ana** para `NovaSenha@1` (fictícia).

**Passos**

1. Em **Nova senha** e **Confirme a nova senha**, digite `curta1` e clique em
   **Salvar nova senha**.
2. Em **Nova senha**, `NovaSenha@1`; em **Confirme a nova senha**,
   `Outra@123`; clique em **Salvar nova senha**.
3. Nos dois campos, `NovaSenha@1`; clique em **Salvar nova senha**.
4. Clique no seu nome no alto, à direita, e em **Sair**.
5. Entre com `000.000.001-91` e a senha antiga `15031985`.
6. Entre com `000.000.001-91` e `NovaSenha@1`.

**Resultado esperado**

- Passo 1: "A nova senha deve ter pelo menos 8 caracteres.".
- Passo 2: "A confirmação não confere.".
- Passo 3: abre o Início com o cartão **Documentos**.
- Passo 5: "Credenciais inválidas." (a data de nascimento não vale mais).
- Passo 6: entra direto no Início, sem pedir troca.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-10 · CPF digitado sem pontos

**Pré-condição:** Gabriela, `000.000.007-87`, senha `31121991` (troca
pendente).

**Passos**

1. Entre com `00000000787` (só números) e `31121991`.
2. Troque a senha para `NovaSenha@1`.

**Resultado esperado:** passo 1, abre a troca obrigatória, como no
ACESSO-07; passo 2, abre o Início. (A Gabriela é usada depois no roteiro do
RH, com a senha nova.)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-16 · Funcionário afastado no primeiro acesso

**Pré-condição:** Hugo (afastado), `000.000.008-68`, senha `04041979`.

**Passos**

1. Entre com `000.000.008-68` e `04041979`.

**Resultado esperado:** abre a troca obrigatória, como no ACESSO-07 (estar
afastado não desativa a conta). Se o hospital preferir que o afastado não
entre, anote: é uma decisão de regra, não um defeito.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Conta comum: sessão, perfil, senha e notificações

### ACESSO-17 · Sair

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Clique no seu nome no alto, à direita, e em **Sair**.
2. Clique no botão **Voltar** do navegador.
3. Abra `/app/perfil` pela barra de endereço.

**Resultado esperado:** o passo 1 leva à tela de entrada; nos passos 2 e 3,
nenhuma página do app fica utilizável: volta a tela de entrada.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-18 · Esqueci minha senha

**Pré-condição:** nenhuma. No ambiente de testes o envio de e-mail está
desligado de propósito.

**Passos**

1. Na tela de entrada, clique em **Esqueci minha senha**.
2. Leia a tela, digite `teste.rh@teste.invalid` e clique em **Enviar link**.
3. Repita com um e-mail que não existe, `ninguem.roteiro@example.com`.
4. Na tela **Recuperar senha**, clique em **Voltar ao login**.

**Resultado esperado:** passo 2, a tela **Recuperar senha** diz "Informe seu
e-mail e enviaremos um link para redefinir a senha." e, depois do envio,
volta à entrada com "Se o e-mail existir, enviaremos as instruções de
redefinição."; passo 3, a mesma mensagem (a tela não revela se o e-mail
existe); passo 4, volta à entrada. Nenhum e-mail sai: a mensagem do passo 2
fica esperando na **Fila** do e-mail (veja o ADM-21).

> **◆ Diferente do portal atual** — **Antes:** um e-mail que existia
> respondia mais devagar que um que não existia (dava para descobrir quem
> tem conta), e não havia limite de pedidos. **Agora:** os dois demoram o
> mesmo e pedidos demais em pouco tempo recebem "Muitas tentativas. Aguarde
> alguns minutos e tente novamente.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-19 · Meu perfil

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Clique no seu nome no alto, à direita, e em **Meu perfil**.
2. Em **Telefone**, digite `(00) 90000-1234` e clique em **Salvar**.
3. Recarregue a página e confira o quadro **Meus acessos**.

**Resultado esperado:** passo 2, "Perfil atualizado."; passo 3, o telefone
continua gravado; **E-mail** e **Usuário** aparecem cinza (não editáveis);
**Meus acessos** mostra os módulos com a contagem ("Documentos 3/33
permissões", "Comunicação 7/19 permissões", "RH 87/91 permissões", "Meu
espaço 15/15 permissões") e os grupos "Colaboradores (teste)" e "Teste: RH".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-20 · Trocar a própria senha

**Pré-condição:** logado como `teste.rh`. **Este caso muda a senha do
`teste.rh`**; o passo 4 a devolve para `Teste@2026`. Trocar a senha encerra
as **outras** sessões do `teste.rh`: combine com quem estiver usando a conta.

**Passos**

1. Clique no seu nome e em **Senha e 2FA**.
2. Em **Senha atual**, `Teste@2026`; em **Nova senha (mín. 8 caracteres)** e
   **Confirmar nova senha**, `Provisoria@1`; clique em **Alterar senha**.
3. Saia e entre com `teste.rh` / `Provisoria@1`.
4. Em **Senha e 2FA**, troque de `Provisoria@1` para `Teste@2026`.

**Resultado esperado:** passo 2, "Senha alterada com sucesso." e o Início;
passo 3, entra; passo 4, "Senha alterada com sucesso.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-21 · Trava de 5 palpites da senha atual na troca de senha

**Pré-condição:** logado como Ana com a senha nova do ACESSO-09. A troca de
senha da Ana fica travada 15 minutos.

**Passos**

1. Abra **Senha e 2FA**.
2. Em **Senha atual**, `errada1`; nos outros dois campos, `OutraSenha@2`;
   clique em **Alterar senha**. Repita até 5 vezes, mudando a senha atual
   errada a cada vez.
3. Na 6ª vez, digite a senha atual **certa** (`NovaSenha@1`).

**Resultado esperado:** nas 5 primeiras, "Senha atual incorreta."; na 6ª,
"Muitas tentativas. Aguarde alguns minutos e tente novamente." e a senha não
muda (a Ana continua entrando com `NovaSenha@1`).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-22 · Verificação em duas etapas (2FA)

**Pré-condição:** só para a TI, com um aplicativo autenticador no celular.
Conta `teste.planejamento` (sem trava). Dois navegadores.

**Passos**

1. No navegador A, entre como `teste.planejamento` e abra **Senha e 2FA**.
2. No quadro **Verificação em duas etapas (2FA)**, clique em **Configurar
   2FA**. Adicione a chave mostrada no aplicativo (digite a chave ou leia o
   QR).
3. Digite o código do aplicativo e clique em **Ativar 2FA**.
4. No navegador B, entre com `teste.planejamento` / `Teste@2026` e, na tela
   "Digite o código de 6 dígitos do seu aplicativo autenticador.", digite o
   código do aplicativo e clique em **Verificar**.
5. No navegador B, saia, entre de novo com a senha e digite `000000` no
   código, clicando em **Verificar**. Repita até a 6ª vez.
6. No navegador A, em **Senha e 2FA**, digite um código atual no campo ao
   lado de **Desativar** e clique em **Desativar**.

**Resultado esperado**

- Passo 2: a chave aparece por extenso e o QR é desenhado na própria página.
- Passo 3: "Verificação em duas etapas ativada." e o selo **Ativo**.
- Passo 4: entra.
- Passo 5: "Código inválido. Tente novamente."; na 6ª vez volta à tela de
  entrada com "Muitas tentativas de código. Faça login novamente mais
  tarde.".
- Passo 6: "Verificação em duas etapas desativada." (a trava do passo 5 não
  impede de desligar o 2FA numa sessão já aberta).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-23 · Notificações (sino)

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Clique no sino no alto da tela.
2. Clique em **ver todas**.
3. Clique em **Marcar todas como lidas**.

**Resultado esperado:** o sino abre a lista (ou diz que não há
notificações); a página **Notificações** abre; depois do passo 3 o número do
sino some.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Sem permissão (o que não deve acontecer)

### ACESSO-24 · Perfil sem módulo nenhum

**Pré-condição:** conta `teste.semacesso`.

**Passos**

1. Entre com `teste.semacesso`.
2. Abra o menu do seu nome no alto, à direita.

**Resultado esperado:** o Início diz "Você ainda não tem acesso a nenhum
módulo. Solicite a liberação ao administrador da plataforma." (o cartão do
Meu espaço, que é de todos, entra com a etapa do Meu espaço). O menu do nome
tem **Meu perfil**, **Senha e 2FA** e **Sair**; **não** tem
**Administração**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-25 · Não deve acontecer: abrir módulo sem permissão pelo endereço

**Pré-condição:** logado como `teste.semacesso`.

**Passos**

1. Troque o fim do endereço por `/app/documentos` e tecle Enter.
2. Repita com `/app/intranet/documentos` e com `/app/admin`.

**Resultado esperado:** passos 1 e o primeiro do passo 2: **Acesso negado**
com "Você não tem acesso a este módulo. Solicite ao administrador."; para
`/app/admin`: **Acesso negado** com "Acesso restrito aos administradores da
plataforma.". Nenhum dado aparece.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Celular

### ACESSO-27 · Entrar pelo celular

**Pré-condição:** celular na rede do hospital, conta `teste.rh`.

**Passos**

1. Abra o endereço do app no celular e entre com `teste.rh` / `Teste@2026`.
2. Abra o cartão **Documentos** e toque no botão de três tracinhos (☰) no
   alto, para abrir o menu do módulo.
3. Gire o celular (deitado e em pé).

**Resultado esperado:** a tela de entrada cabe sem zoom e sem rolagem para os
lados; o teclado não esconde o botão **Entrar**; o menu abre e fecha; nada
fica cortado ao girar.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Moodle

O login pelo Moodle fica **desligado** no ambiente de testes, a não ser que a
TI ligue um Moodle **de testes** no app (`MOODLE_*` do `webapp.env`: o Moodle
falso, só no computador da TI, ou o Moodle de homologação do hospital —
[guia do ambiente, §6](../../docs/ambiente-de-testes.md#6-moodle-no-ambiente-de-testes)).
Nunca se usa o Moodle da produção aqui.

### ACESSO-28 · Moodle desligado: conta do Moodle não entra

**Pré-condição:** Moodle desligado (o padrão).

**Passos**

1. Confira a tela de entrada.
2. Entre com `aluno.moodle` e a senha `Moodle@2026`.

**Resultado esperado:** passo 1, não há a frase "Você pode entrar com suas
credenciais do Moodle."; passo 2, "Credenciais inválidas." (a conta não tem
senha própria).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-29 · Moodle ligado: entrar com a conta do Moodle

**Pré-condição:** a TI ligou o Moodle **de testes** no app (contas
`aluno.moodle` e `novo.moodle`, senha `Moodle@2026`).

**Passos**

1. Confira a tela de entrada.
2. Entre com `aluno.moodle` / `Moodle@2026`.
3. Abra **Meu perfil**.

**Resultado esperado:** passo 1, aparece "Você pode entrar com suas
credenciais do Moodle."; passo 2, entra; passo 3, sob **Usuário** aparece
"Conta vinculada ao Moodle.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-30 · Moodle ligado: primeiro login cria a conta

**Pré-condição:** Moodle de testes ligado; `novo.moodle` ainda não existe.

**Passos**

1. Entre com `novo.moodle` / `Moodle@2026`.
2. A TI, como `admin`, abre **Administração** › **Usuários** e busca `novo`.

**Resultado esperado:** passo 1, entra (sem troca obrigatória); passo 2, a
conta "Novo Moodle (conta fictícia)" aparece com "Autentica via Moodle". Ela
não tem módulo nenhum até a TI dar permissões.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-31 · Moodle ligado: variações do usuário contam na mesma trava

**Pré-condição:** Moodle de testes ligado. `aluno.moodle` fica travada 15
minutos.

**Passos**

1. Tente 5 vezes `aluno.moodle` com a senha `errada123`.
2. Tente `Aluno.Moodle!` com a senha certa `Moodle@2026`.
3. Depois de 15 minutos, entre com `Aluno.Moodle` e a senha certa.

**Resultado esperado:** passo 1, "Credenciais inválidas."; passo 2, "Muitas
tentativas. Aguarde alguns minutos e tente novamente."; passo 3, entra.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-32 · Moodle ligado: mesmo usuário de uma conta do portal não entra nela

**Pré-condição:** só com o **Moodle de homologação** (o falso não tem essa
conta): a TI cria lá uma conta de teste `teste.qualidade` com uma senha que
**não** é a do portal.

**Passos**

1. Entre no app com `teste.qualidade` e a senha do Moodle de homologação.
2. Entre com `teste.qualidade` / `Teste@2026`.

**Resultado esperado:** passo 1, "Credenciais inválidas."; passo 2, entra na
conta "Teste Qualidade (perfil fictício)", com o nome e o e-mail de sempre.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Administrador global (`admin`)

Para abrir a Administração: clique no seu nome no alto, à direita, e em
**Administração**.

### ADM-01 · Visão geral da Administração (e a barra do alto)

**Pré-condição:** logado como `admin`, num notebook comum (1366 px) ou com a
janela do navegador estreita.

**Passos**

1. Sem rolar a página, olhe a barra do alto: o **sino** e o **seu nome**
   aparecem à direita, dentro da tela?
2. Clique no seu nome e em **Administração**.

**Resultado esperado:** passo 1, o sino e o nome ficam visíveis à direita.
Passo 2: abre **Administração da plataforma** com quatro números
(**Usuários**, **Ativos**, **Grupos**, **Contas Moodle**), o quadro
**Atividade recente** (Quando, Usuário, Módulo, Ação) e **Configuração dos
módulos** com o cartão **Documentos** ("Setores · Categorias · Usuários do
setor"; os cartões dos outros módulos entram nas etapas deles). O menu
lateral tem **Visão geral**, **Usuários**, **Grupos de permissões**,
**Módulos**, **Configurações**, **Atualizações de banco**, **Backup**,
**E-mail**, **Auditoria**, **Padronização** › **Layouts de documentos** e
**Configuração dos módulos** › **Documentos** (a **Aparência** e o
**Assistente (IA)** entram nas etapas deles).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-02 · Lista e busca de usuários

**Pré-condição:** logado como `admin`.

**Passos**

1. No menu lateral, clique em **Usuários**.
2. Em **Buscar por nome, e-mail ou usuário**, digite `teste` e clique na
   lupa.
3. Busque `00000000` e depois `ana`.

**Resultado esperado:** cada linha mostra o nome, o e-mail e o usuário, os
grupos, um número por módulo (quantas permissões tem; "—" quando nenhuma) e o
status (**ativo** ou **inativo**). O `admin` tem o selo **Admin**; a conta
`aluno.moodle` mostra "Autentica via Moodle". A busca `teste` traz os perfis
de teste; `00000000` traz as contas dos funcionários (Ana, Bruno, Carla,
Gabriela, Hugo, Íris); `ana` traz a Ana Teste da Silva. A Íris aparece
**inativo**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-03 · Criar usuário com troca de senha no primeiro login

**Pré-condição:** logado como `admin`. Dados fictícios.

**Passos**

1. Em **Usuários**, clique em **Novo usuário**.
2. Preencha **Nome \*** `Teste Roteiro TI (fictício)`, **Usuário \***
   `teste.roteiro`, **E-mail \*** `teste.roteiro@example.com`, **Senha \***
   `Inicial@2026`.
3. Deixe ligado **Ativo**, ligue **Exigir troca de senha no próximo login**,
   marque o grupo **Colaboradores (teste)** e clique em **Salvar**.
4. Em outro navegador, entre com `teste.roteiro` / `Inicial@2026` e troque a
   senha para `Trocada@2026`.

**Resultado esperado:** passo 3, "Usuário salvo." e abre a ficha
**Permissões — Teste Roteiro TI (fictício)**; passo 4, a pessoa cai na
**Alterar senha** com "Você precisa definir uma nova senha antes de
continuar." e, depois de trocar, vê o cartão **Documentos**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-04 · Usuário com dois-pontos é recusado

**Pré-condição:** logado como `admin`.

**Passos**

1. Em **Usuários** › **Novo usuário**, preencha **Nome \*** `Teste Dois
Pontos (fictício)`, **Usuário \*** `teste:pontos`, **E-mail \***
   `teste.pontos@example.com`, **Senha \*** `Inicial@2026` e clique em
   **Salvar**.

**Resultado esperado:** 'O nome de usuário não pode conter ":".', o que foi
digitado continua nos campos e a conta não é criada.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-05 · Usuário igual ao e-mail de outra conta é recusado

**Pré-condição:** logado como `admin`. A conta `teste.rh` tem o e-mail
`teste.rh@teste.invalid`.

**Passos**

1. Em **Novo usuário**, preencha **Nome \*** `Teste Colisão (fictício)`,
   **Usuário \*** `teste.rh@teste.invalid`, **E-mail \***
   `teste.colisao@example.com`, **Senha \*** `Inicial@2026` e salve.
2. Troque para **Usuário \*** `teste.colisao` e **E-mail \***
   `teste.rh@teste.invalid` e salve.

**Resultado esperado:** nos dois, "Já existe um usuário com esse e-mail ou
nome de usuário." e nada é criado.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-06 · Desativar e reativar um usuário

**Pré-condição:** logado como `admin`; a conta `teste.roteiro` do ADM-03.

**Passos**

1. Em **Usuários**, clique no lápis (**Editar**) da conta `teste.roteiro`.
2. Clique em **Desativar usuário** e confirme.
3. Em outro navegador, tente entrar com `teste.roteiro` / `Trocada@2026`.
4. Volte em **Editar**, ligue **Ativo** e clique em **Salvar**.
5. Tente entrar de novo.
6. Abra **Editar** da sua própria linha ("Administrador de Testes").

**Resultado esperado:** passo 2, "Usuário desativado." e o status
**inativo**; passo 3, "Credenciais inválidas."; passo 4, "Usuário salvo.";
passo 5, entra; passo 6, a tela mostra o aviso das contas de administrador
(◆ DA2), os campos não se editam e não há o botão **Desativar usuário**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-07 · Definir uma senha nova para um usuário

**Pré-condição:** navegador B logado como `teste.roteiro`; navegador A como
`admin`.

**Passos**

1. No A, em **Usuários**, clique no lápis da conta `teste.roteiro`.
2. Em **Senha (em branco = não alterar)**, digite `Nova@2026x` e salve.
3. No B, clique em **Meu perfil** (no menu do nome).
4. No B, entre com `teste.roteiro` / `Nova@2026x`.

**Resultado esperado:** passo 2, "Usuário salvo."; passo 3, a sessão do B
caiu: em vez do perfil, a tela mostra **Sessão encerrada** ("Sua sessão
expirou. Entre novamente.") e o aviso "Sua sessão terminou.", com **Entrar de
novo**; passo 4, entra.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-08 · Grupos de permissões

**Pré-condição:** logado como `admin`.

**Passos**

1. No menu lateral, clique em **Grupos de permissões**.
2. Clique no lápis do grupo **Teste: RH**.
3. Confira os dados, os membros e as permissões; no campo **filtrar...** dos
   membros, digite `rh`.
4. Clique em **Cancelar**.

**Resultado esperado:** a lista mostra "Colaboradores (teste)" e os "Teste:
...", com a quantidade de membros e de permissões. O formulário mostra o
nome, a descrição, os membros (com "Teste RH (perfil fictício)" marcado) e
as caixas de permissão por módulo, com os atalhos (no RH: **Administrador**,
**RH**, **Gestor**, **Visualizador**, **Funcionário**, **Comissão de ética
(denúncias)**, **Marcar tudo**, **Limpar**). O filtro esconde quem não tem
"rh" no nome ou no e-mail. **Cancelar** volta à lista sem gravar.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-09 · Ficha de permissões não apaga o Meu espaço em silêncio

**Pré-condição:** navegador A com `admin`, B com `teste.rh`. **Muda um grupo
e as permissões do `teste.rh`; os passos 7 e 8 desfazem.**

**Passos**

1. No A, abra **Grupos de permissões** › lápis de **Colaboradores (teste)**.
2. No quadro **Meu espaço**, em **Tarefas**, marque **Ver as próprias
   tarefas** e clique em **Salvar grupo**.
3. Abra **Usuários** e clique no escudo (**Permissões**) da linha "Teste RH
   (perfil fictício)".
4. Olhe o quadro **Meu espaço**: conte as caixas marcadas.
5. No quadro **RH**, em **Brindes (troca de pontos)**, desmarque **Excluir
   brindes** e clique em **Salvar permissões**.
6. No B, abra **Meu perfil** e confira **Meus acessos**.
7. No A, marque de novo **Excluir brindes** e salve.
8. Volte ao grupo **Colaboradores (teste)**, desmarque **Ver as próprias
   tarefas** e salve.

**Resultado esperado**

- Passo 2: "Grupo salvo.".
- Passo 4: as **15** caixas do Meu espaço aparecem marcadas.
- Passo 5: "Permissões do usuário atualizadas: 0 concedida(s), 1
  revogada(s)." e "Revogadas: RH: Brindes (troca de pontos) — Excluir
  brindes.". Nada do Meu espaço aparece como revogado.
- Passo 6: "RH 86/91 permissões" e "Meu espaço 15/15 permissões".
- Passo 7: "Permissões do usuário atualizadas: 1 concedida(s), 0
  revogada(s).".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-10 · Salvar a ficha sem mudar nada

**Pré-condição:** logado como `admin`.

**Passos**

1. Em **Usuários**, clique no escudo da linha "Teste CCIH/SESMT (perfil
   fictício)".
2. Sem mexer em nada, clique em **Salvar permissões**.

**Resultado esperado:** "Nenhuma permissão foi alterada.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-11 · Negar de propósito um item do Meu espaço

**Pré-condição:** A com `admin`, B com `teste.rh`. O passo 4 desfaz.

**Passos**

1. No A, abra a ficha de **Permissões** do "Teste RH (perfil fictício)".
2. No quadro **Meu espaço**, em **Caixa de e-mail pessoal**, desmarque
   **Abrir e ler a própria caixa** e clique em **Salvar permissões**.
3. No B, recarregue **Meu perfil** e confira **Meus acessos**.
4. No A, marque de novo a caixa e salve.

**Resultado esperado:** passo 2, "Permissões do usuário atualizadas: 0
concedida(s), 1 revogada(s)." e "Revogadas: Meu espaço: Caixa de e-mail
pessoal — Abrir e ler a própria caixa."; passo 3, "Meu espaço 14/15
permissões"; depois do passo 4, volta a 15/15.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-12 · Promover e rebaixar administrador vale na hora

**Pré-condição:** A com `admin`, B com `teste.rh` (no Início). A TI, no
servidor, com o comando `unificar-contas`. O passo 5 desfaz.

**Passos**

1. No B, confira os cartões do Início e o menu do nome (**Administração**
   não aparece: o `teste.rh` não configura nada no app ainda).
2. No A, em **Usuários**, clique no lápis do "Teste RH (perfil fictício)" e
   olhe a chave **Administrador global**.
3. A TI roda `sudo unificar-contas promover teste.rh`.
4. No B, **sem sair**, clique no nome do hospital (Início) e abra
   **Administração**.
5. A TI roda `sudo unificar-contas rebaixar teste.rh`.
6. No B, clique em **Meu perfil** (no menu do nome).

**Resultado esperado**

- Passo 2: a chave está desligada e bloqueada, com o aviso "Contas de
  administrador são alteradas pelo comando do servidor (unificar-contas), não
  por esta tela. Peça ao responsável pelo servidor.".
- Passo 4: aparecem todos os módulos do app (**Documentos** e **Intranet**)
  e a Administração completa, com **Usuários**, **Grupos de permissões** etc.
- Passo 6: a sessão do B caiu: aparece **Sessão encerrada**, como no
  ADM-07; ao entrar de novo, tem só o que tinha antes, e
  `/app/admin/usuarios` mostra **Acesso negado** com "Acesso restrito aos
  administradores da plataforma.".

> **◆ Diferente do portal atual** — **Antes:** promover e rebaixar era pela
> tela; o rebaixado continuava na sessão. **Agora:** só o comando do servidor
> muda o papel (DA2), a promoção vale na próxima página e o rebaixamento
> derruba as sessões da pessoa.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-13 · Ficha de permissões de um administrador global

**Pré-condição:** logado como `admin`.

**Passos**

1. Em **Usuários**, clique no escudo da linha "Administrador de Testes".
2. Leia o aviso do alto e confira as caixas.
3. No quadro **Comunicação**, em **Canais**, marque **Arquivar** e clique em
   **Salvar permissões**.
4. Desmarque **Arquivar** e salve.

**Resultado esperado:** passo 2, o aviso "Este usuário é administrador global
e possui todas as permissões automaticamente — a matriz abaixo não se aplica
enquanto essa opção estiver ativa." e as caixas desmarcadas, menos as do
**Meu espaço**, que todo usuário tem; passos 3 e 4, "Permissões individuais
gravadas. Enquanto for administrador global, este usuário continua com todas
as permissões." e a caixa fica como você deixou. Ele não perde acesso a
nada.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-14 · Módulos: nome, ordem e ativo

**Pré-condição:** logado como `admin`. **Muda a tela de todos**: combine o
horário; o passo 4 desfaz.

**Passos**

1. No menu lateral, clique em **Módulos**.
2. Na linha **Documentos**, em **Nome no sistema**, digite `Normas e
rotinas` e clique em **Salvar**; abra o Início.
3. Em **Módulos**, desligue **Ativo** na linha **Intranet** e salve; abra o
   Início e depois `/app/intranet/documentos`.
4. Desfaça: apague o **Nome no sistema** dos Documentos, ligue de novo a
   Intranet e salve.

**Resultado esperado:** passos 2 e 3, "Módulos atualizados."; passo 2, o
cartão do Início e o topo passam a dizer "Normas e rotinas"; passo 3, a
Intranet some do Início e o endereço mostra "Módulo não encontrado ou
desativado."; passo 4, tudo volta como era.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-15 · Configurações

**Pré-condição:** logado como `admin`.

**Passos**

1. No menu lateral, clique em **Configurações** e leia os quadros.
2. Na **Limpeza automática**, clique em **Simular (só contar)**.

**Resultado esperado:** **Nome da organização (exibido no topo)** mostra
"Hospital Fictício — AMBIENTE DE TESTES"; o quadro do HTTPS diz "O
redirecionamento para https e o HSTS são configurados no servidor web
(Nginx), não nesta tela."; **E-mail (SMTP)** aparece **Desabilitado** e
**Integração Moodle**, **Desabilitada** (o esperado no ambiente de testes).
Passo 2: "Simulação — seriam removidos N registro(s). ..." e nada é apagado.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-18 · Atualizações de banco

**Pré-condição:** logado como `admin`.

**Passos**

1. No menu lateral, clique em **Atualizações de banco**.
2. Procure as linhas `022_rh_vacinas_calendario_sorologia.sql` e
   `023_rh_pesquisas_anonimas_contador.sql`.

**Resultado esperado:** a página **Atualizações de banco de dados** lista as
migrações com o status "aplicada" e explica que a aplicação é feita no
servidor, pelo responsável (não há botão de aplicar); a 022 e a 023 estão
aplicadas e não há nada pendente.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-19 · Checkup do sistema

**Pré-condição:** logado como `admin`.

**Passos**

1. Em **Atualizações de banco**, clique em **Checkup do sistema**.
2. Leia o resumo e os quadros; clique em **Verificar de novo**.

**Resultado esperado:** abre **Checkup de saúde do sistema** com o resumo
(ok, atenção, problema, informação) e o texto "Todos os itens são apenas
leitura: esta página não altera nada no sistema. ...". No ambiente de testes
é normal haver atenção em **Segurança** (sem https) e em **Rotinas e
e-mail**; anote só o que disser algo sem sentido ou der erro.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-20 · Backup

**Pré-condição:** logado como `admin`.

**Passos**

1. No menu lateral, clique em **Backup** e leia a página.

**Resultado esperado:** a página explica que o backup oficial é feito todo
dia pela rotina do servidor e que gerar, baixar e restaurar não são feitos
por ela; no ambiente de testes, sem a rotina, aparece "Nenhum backup
registrado neste servidor. ..."; o quadro **Como restaurar** fala do
comando `sudo unificar-restaurar`.

> **◆ Diferente do portal atual** — **Antes:** a tela gerava, listava,
> baixava e restaurava pacotes. **Agora:** só mostra o que a rotina do
> servidor registrou (DA1).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-21 · E-mail desligado no ambiente de testes

**Pré-condição:** logado como `admin`. **Não configure** servidor de e-mail
de verdade. Faça depois do ACESSO-18.

**Passos**

1. No menu lateral, clique em **E-mail**.
2. Confira o selo do alto e as abas **Configuração**, **Layout**, **Teste de
   entrega**, **Recebimento**, **Fila**, **Diagnóstico** e **Histórico de
   testes**.

**Resultado esperado:** o selo diz "envio desligado"; em **Enviar e-mails**
está escrito "Desligado, nada sai do sistema — comunicados e avisos ficam
esperando na fila."; as abas abrem sem erro; a **Fila** mostra a mensagem de
redefinição de senha do ACESSO-18 esperando (ou "A fila está vazia.", se o
ACESSO-18 não foi feito).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-22 · Auditoria

**Pré-condição:** logado como `admin`, depois do ADM-09.

**Passos**

1. No menu lateral, clique em **Auditoria**.
2. Procure as ações `perms.user_update`, `perms.group_save`, `user.create`,
   `user.update` e `modules.update`.
3. Numa linha de `login`, clique em **Mostrar IP**.

**Resultado esperado:** o **Log de auditoria** mostra Quando, Usuário,
Módulo, Ação, Entidade e IP, com o filtro **Módulo**. As ações dos casos
feitos aparecem com o horário e quem fez. O IP aparece mascarado (por
exemplo `127.0.0.x`) até clicar em **Mostrar IP**. Nenhuma linha mostra
senha, CPF ou data de nascimento.

> **◆ Diferente do portal atual** — **Antes:** o IP aparecia inteiro para
> qualquer administrador. **Agora:** aparece mascarado e "Mostrar IP" fica
> registrado na própria auditoria.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Quem configura só o próprio módulo

### ADM-29 · Layouts de documentos e configuração de Documentos: quem vê

**Pré-condição:** contas `teste.qualidade` e `teste.rh`.

**Passos**

1. Como `teste.qualidade`, abra **Administração** e confira a página e o
   menu lateral.
2. Clique em **Layouts de documentos**.
3. Como `teste.rh`, abra `/app/admin/layouts` pela barra de endereço.
4. Ainda como `teste.rh`, abra `/app/admin/documentos`.

**Resultado esperado:** passo 1, a página diz "Você tem acesso às
configurações abaixo. A gestão de usuários, grupos e permissões é feita pelos
administradores da plataforma." e só tem o cartão **Documentos**; o menu
lateral tem **Visão geral**, **Padronização** › **Layouts de documentos** e
**Configuração dos módulos** › **Documentos** (sem Usuários, Grupos,
Módulos...). Passo 2, a lista tem o layout "Padrão A4 (retrato)" marcado
como padrão e ativo (o cadastro de layouts é testado nos roteiros de
Documentos e da Intranet). Passo 3, **Acesso negado** com "Você não tem
permissão para gerenciar layouts de documentos."; passo 4, **Acesso negado**
com "Você não tem permissão para configurar este módulo.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## O que não deve acontecer

### ADM-26 · Não deve acontecer: abrir Usuários sem ser administrador

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Abra pela barra de endereço `/app/admin/usuarios`.
2. Repita com `/app/admin/grupos`, `/app/admin/configuracoes` e
   `/app/admin/auditoria`.

**Resultado esperado:** todas mostram **Acesso negado** com "Acesso restrito
aos administradores da plataforma.". Nenhum dado aparece.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-28 · Não deve acontecer: perfis sem configuração não veem a Administração

**Pré-condição:** contas `teste.enfermagem` e `teste.semacesso`.

**Passos**

1. Entre com cada uma e abra o menu do nome.
2. Abra `/app/admin` pela barra de endereço.

**Resultado esperado:** o menu do nome não tem **Administração**; o endereço
mostra **Acesso negado** com "Acesso restrito aos administradores da
plataforma.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Celular

### ADM-30 · Administração no celular

**Pré-condição:** celular com o navegador, logado como `admin`.

**Passos**

1. Abra **Administração** › **Usuários**.
2. Toque no botão de três tracinhos (☰) para abrir o menu lateral.
3. Role a lista de usuários.
4. Abra a ficha de **Permissões** de um usuário e role até o fim.

**Resultado esperado:** o menu abre e fecha; a lista vira cartões, um por
pessoa, sem rolagem para os lados; as caixas de permissão dá para marcar com
o dedo; o botão **Salvar permissões** aparece no fim.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Por último na rodada: as travas

As travas duram 15 minutos. Faça estes casos no fim, ou continue com outros
roteiros enquanto espera.

### ACESSO-11 · Trava de 3 erros na conta de primeiro acesso (nascida em 29/02)

**Pré-condição:** Carla, `000.000.003-53`, senha `29021992` (troca
pendente).

**Passos**

1. Tente entrar com `000.000.003-53` e `01011990` (errada), três vezes.
2. Agora digite a senha **certa**, `29021992`.
3. Espere 15 minutos sem tentar e entre com `000.000.003-53` e `29021992`.

**Resultado esperado:** passos 1 e 2, sempre "Credenciais inválidas.",
**inclusive com a senha certa**; passo 3, entra e abre a troca obrigatória
(a data 29/02 funciona como senha).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-12 · Trava de 5 erros na conta comum

**Pré-condição:** conta `teste.planejamento`.

**Passos**

1. Tente entrar com `teste.planejamento` e `errada123`, cinco vezes.
2. Na 6ª, digite a senha certa `Teste@2026`.
3. Espere 15 minutos e entre com `teste.planejamento` / `Teste@2026`.

**Resultado esperado:** passo 1, cinco vezes "Credenciais inválidas."; passo
2, "Muitas tentativas. Aguarde alguns minutos e tente novamente." (não entra
com a senha certa); passo 3, entra.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-13 · O bloqueio de uma pessoa não bloqueia o hospital inteiro

**Pré-condição:** logo depois do ACESSO-12, com `teste.planejamento` ainda
travado, no mesmo computador.

**Passos**

1. Confirme que `teste.planejamento` recebe "Muitas tentativas. Aguarde
   alguns minutos e tente novamente.".
2. Entre com `teste.rh` / `Teste@2026`.

**Resultado esperado:** o `teste.rh` entra normalmente (o limite por
endereço de internet é bem maior que o por conta).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-14 · Usuário e e-mail da mesma pessoa contam juntos

**Pré-condição:** conta `teste.qualidade` (e-mail
`teste.qualidade@teste.invalid`), sem tentativas erradas recentes. Fica
travada 15 minutos.

**Passos**

1. Tente 3 vezes `teste.qualidade` com `errada123`.
2. Tente 2 vezes `teste.qualidade@teste.invalid` com `errada123`.
3. Tente `teste.qualidade` com a senha certa `Teste@2026`.

**Resultado esperado:** passos 1 e 2, "Credenciais inválidas."; passo 3,
"Muitas tentativas. Aguarde alguns minutos e tente novamente.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |
