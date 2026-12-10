# Roteiro de testes — Acesso e login

Versão para testes de 09/12/2026. Para os testadores do hospital (enfermagem,
RH, CCIH/SESMT, manutenção, qualidade, TI). Não é preciso saber programar.

Este roteiro cobre a tela de entrada, o primeiro acesso com CPF e data de
nascimento, a troca obrigatória de senha, as travas contra tentativas
erradas, o perfil, a senha e a verificação em duas etapas, o login pelo
Moodle e a entrada no app novo (/app). A redefinição de senhas feita pelo RH
(inclusive o "Reenviar a senha padrão") está no roteiro do RH (`rh.md`), e a
criação de usuários pela TI no roteiro da Administração (`administracao.md`).

## Antes de começar

- **Endereço:** a TI informa o endereço do ambiente de testes. Ele é separado
  da produção: nada do que você fizer aqui muda o portal de verdade.
- **Senha de teste:** `Teste@2026`. Ela só existe no ambiente de testes. Nunca
  use aqui a sua senha da produção, nem esta senha na produção.
- **Dados fictícios:** todos os nomes, CPFs e datas do ambiente são inventados
  (CPFs no formato 000.000.0XX-XX). Não digite dado real de ninguém (nome, CPF,
  nascimento, telefone, senha), nem no campo de observação deste roteiro.
- **Como anotar:** em cada caso, marque **OK** se aconteceu o que está em
  "Resultado esperado"; marque **Falhou** se não aconteceu e escreva em
  "Observação" o que apareceu (a mensagem exata, a tela e o horário). Ao
  relatar um problema, informe o ID do caso (ex.: ACESSO-07).
- **★ Mudou nesta versão:** casos que conferem uma correção desta versão. O
  quadro do caso diz como era antes, como deve ser agora e como conferir.
- **Casos que mudam dados:** alguns casos trocam a senha de uma conta
  fictícia. Depois disso, a conta não volta sozinha ao estado inicial. Quando
  precisar repetir, peça à TI para **zerar o ambiente** (todas as contas voltam
  ao estado da tabela abaixo e as sessões abertas caem).
- **Esperas de 15 minutos:** as travas de tentativas erradas duram 15 minutos.
  Faça esses casos no fim da sessão de testes, ou continue com outros casos
  enquanto espera.

### Contas usadas neste roteiro

| Login | Quem é | Senha | Situação inicial |
|---|---|---|---|
| `admin` | Administrador de Testes | `Teste@2026` | Administrador global |
| `teste.rh` | Perfil do RH | `Teste@2026` | Conta comum |
| `teste.planejamento` | Perfil do Planejamento | `Teste@2026` | Conta comum (usada nas travas) |
| `teste.semacesso` | Perfil sem módulo | `Teste@2026` | Entra, mas só tem o "Meu espaço" |
| `000.000.001-91` | Ana Teste da Silva (enfermagem) | `15031985` (nascimento) | Troca obrigatória no 1º acesso |
| `000.000.003-53` | Carla Exemplo Lima (nasceu em 29/02) | `29021992` | Troca obrigatória |
| `000.000.007-87` | Gabriela Demo Alves (qualidade) | `31121991` | Troca obrigatória |
| `000.000.008-68` | Hugo Ficção Martins (afastado) | `04041979` | Troca obrigatória |
| `000.000.002-72` | Bruno Fictício Souza (manutenção) | `Teste@2026` | Conta já ativa |
| `000.000.009-49` | Íris Simulada Barros (desligada) | `08081993` | Conta desativada: não entra |
| `aluno.moodle` | Conta criada pelo Moodle | sem senha do portal | Só entra com o Moodle de testes ligado |

## Lista dos casos

| ID | Caso | Perfil | ★ |
|---|---|---|---|
| ACESSO-01 | Tela de entrada | qualquer pessoa | ★ |
| ACESSO-02 | Entrar com usuário e senha | conta comum | |
| ACESSO-03 | Entrar pelo e-mail | conta comum | |
| ACESSO-04 | Senha errada | conta comum | |
| ACESSO-05 | Login que não existe | qualquer pessoa | ★ |
| ACESSO-06 | Conta desativada com a senha certa | funcionário desligado | ★ |
| ACESSO-07 | Primeiro acesso com CPF e data de nascimento | funcionário | |
| ACESSO-08 | Troca obrigatória: nada abre antes de trocar | funcionário | |
| ACESSO-09 | Troca obrigatória: senha curta, confirmação diferente e troca certa | funcionário | |
| ACESSO-10 | CPF digitado sem pontos | funcionário | |
| ACESSO-11 | Trava de 3 erros na conta de primeiro acesso (nascida em 29/02) | funcionário | ★ |
| ACESSO-12 | Trava de 5 erros na conta comum | conta comum | |
| ACESSO-13 | O bloqueio de uma pessoa não bloqueia o hospital inteiro | duas pessoas, mesma rede | ★ |
| ACESSO-14 | Usuário e e-mail da mesma pessoa contam juntos | conta comum | ★ |
| ACESSO-15 | Texto com dois-pontos no login | qualquer pessoa | ★ |
| ACESSO-16 | Funcionário afastado no primeiro acesso | funcionário afastado | |
| ACESSO-17 | Sair do portal | conta comum | |
| ACESSO-18 | Esqueci minha senha | qualquer pessoa | |
| ACESSO-19 | Meu perfil | conta comum | |
| ACESSO-20 | Trocar a própria senha | conta comum | |
| ACESSO-21 | Trava de 5 palpites da senha atual na troca de senha | conta comum | ★ |
| ACESSO-22 | Verificação em duas etapas (2FA) | TI | ★ |
| ACESSO-23 | Notificações (sino) | conta comum | |
| ACESSO-24 | Perfil sem módulo nenhum | teste.semacesso | |
| ACESSO-25 | Não deve acontecer: abrir módulo sem permissão pela URL | teste.semacesso | |
| ACESSO-26 | Sessão derrubada quando o RH redefine a senha (no fim do arquivo: faça por último) | funcionário + RH | |
| ACESSO-27 | Entrar pelo celular | qualquer pessoa | |
| ACESSO-28 | Moodle desligado: conta do Moodle não entra | aluno.moodle | |
| ACESSO-29 | Moodle ligado: entrar com a conta do Moodle | aluno.moodle (Moodle de testes) | |
| ACESSO-30 | Moodle ligado: primeiro login cria a conta | novo.moodle (Moodle de testes) | |
| ACESSO-31 | Moodle ligado: variações do usuário contam na mesma trava | aluno.moodle (Moodle de testes) | ★ |
| ACESSO-32 | Moodle ligado: mesmo usuário de uma conta do portal não entra nela | Moodle de homologação | ★ |
| ACESSO-33 | App novo (/app): entrar e trocar a senha obrigatória | funcionário | |
| ACESSO-34 | App novo (/app): tentativas erradas somam com as do portal | conta comum | ★ |

---

## Perfil: qualquer pessoa (tela de entrada)

### ACESSO-01 · Tela de entrada ★

**Pré-condição:** navegador aberto, sem estar logado (se estiver, clique no
seu nome no alto, à direita, e em **Sair**).

**Passos**
1. Abra o endereço do ambiente de testes.
2. Leia a tela.

**Resultado esperado:** a aba do navegador mostra "Entrar — Hospital Fictício —
AMBIENTE DE TESTES". A tela tem os campos **Usuário ou e-mail** e **Senha**, o
botão **Entrar** e o link **Esqueci minha senha**. Embaixo aparece, sempre, o
texto: "Não consegue entrar? Depois de algumas tentativas erradas, o acesso
fica bloqueado por alguns minutos. Se continuar sem conseguir, procure o RH."

> **★ Mudou nesta versão** — **Antes:** quem errava a senha da conta de
> primeiro acesso recebia uma mensagem própria ("Muitas tentativas nesta conta
> de primeiro acesso..."), que revelava que aquele CPF tinha conta e ainda
> usava a data de nascimento. **Agora:** a orientação é um texto fixo, igual
> para todo mundo, e a recusa é sempre "Credenciais inválidas.". **Como
> conferir:** o texto acima aparece antes de qualquer tentativa, e os casos
> ACESSO-04, 05, 06 e 11 mostram a mesma mensagem de recusa.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-02 · Entrar com usuário e senha

**Pré-condição:** conta `teste.rh`, senha `Teste@2026`.

**Passos**
1. Em **Usuário ou e-mail**, digite `teste.rh`.
2. Em **Senha**, digite `Teste@2026`.
3. Clique em **Entrar**.

**Resultado esperado:** abre a página **Início**, com "Olá, Teste 👋" e "Escolha
um módulo para começar.". Aparecem os cartões **Documentos**, **Comunicação**,
**RH** e o cartão do Meu espaço com o primeiro nome da pessoa ("Teste"). No
alto, à direita, aparece o nome "Teste RH (perfil fictício)".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-03 · Entrar pelo e-mail

**Pré-condição:** conta `teste.rh` (e-mail `teste.rh@teste.invalid`).

**Passos**
1. Em **Usuário ou e-mail**, digite `teste.rh@teste.invalid`.
2. Em **Senha**, digite `Teste@2026` e clique em **Entrar**.

**Resultado esperado:** entra na mesma conta do ACESSO-02 (mesmo nome no alto,
mesmos cartões).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-04 · Senha errada

**Pré-condição:** conta `teste.rh`. Faça **uma** tentativa errada só (para não
ativar a trava do ACESSO-12 nesta conta).

**Passos**
1. Em **Usuário ou e-mail**, digite `teste.rh`.
2. Em **Senha**, digite `SenhaErrada1` e clique em **Entrar**.

**Resultado esperado:** a tela de entrada volta com a mensagem em vermelho
"Credenciais inválidas.". O campo do usuário continua preenchido.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-05 · Login que não existe ★

**Pré-condição:** nenhuma.

**Passos**
1. Em **Usuário ou e-mail**, digite `ninguem.aqui`.
2. Em **Senha**, digite `qualquer1` e clique em **Entrar**.

**Resultado esperado:** a mesma mensagem do ACESSO-04, "Credenciais
inválidas.". A tela não diz se o usuário existe ou não.

> **★ Mudou nesta versão** — **Antes:** um login inexistente respondia na hora
> e um login existente demorava um pouco mais; de fora dava para descobrir
> quais CPFs tinham conta. **Agora:** os dois demoram o mesmo e mostram a mesma
> mensagem. **Como conferir:** compare este caso com o ACESSO-04: mesma
> mensagem, sem diferença perceptível de tempo.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-15 · Texto com dois-pontos no login ★

**Pré-condição:** nenhuma.

**Passos**
1. Em **Usuário ou e-mail**, digite `2fa:1`.
2. Em **Senha**, digite `qualquer1` e clique em **Entrar**.

**Resultado esperado:** "Credenciais inválidas.". Nada mais acontece; o
`admin` (que é o usuário número 1) continua entrando normalmente, inclusive
com a verificação em duas etapas, se estiver ligada.

> **★ Mudou nesta versão** — **Antes:** digitar "2fa:1" no login contava como
> tentativa errada do código de verificação do usuário 1 e podia travar a
> verificação em duas etapas dele. **Agora:** texto com ":" é sempre recusado
> e não mexe na conta de ninguém. **Como conferir:** depois deste caso, entre
> com `admin` / `Teste@2026` e confira que entra.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil: funcionário com a senha padrão (CPF + data de nascimento)

### ACESSO-06 · Conta desativada com a senha certa ★

**Pré-condição:** Íris (funcionária desligada), login `000.000.009-49`, data de
nascimento `08081993`. A conta dela está desativada.

**Passos**
1. Em **Usuário ou e-mail**, digite `000.000.009-49`.
2. Em **Senha**, digite `08081993` e clique em **Entrar**.

**Resultado esperado:** "Credenciais inválidas.". Não entra.

> **★ Mudou nesta versão** — **Antes:** com a senha certa aparecia "Usuário
> desativado. Procure o administrador.", o que confirmava a senha para quem
> estava tentando adivinhar. **Agora:** a resposta é a mesma da senha errada.
> **Como conferir:** a mensagem tem de ser exatamente "Credenciais inválidas.",
> nunca "Usuário desativado".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-07 · Primeiro acesso com CPF e data de nascimento

**Pré-condição:** Ana, login `000.000.001-91`, senha `15031985`. Ainda não
entrou (troca obrigatória pendente).

**Passos**
1. Em **Usuário ou e-mail**, digite `000.000.001-91`.
2. Em **Senha**, digite `15031985` e clique em **Entrar**.

**Resultado esperado:** abre a tela **Senha e verificação em duas etapas** com
o aviso amarelo "Você precisa definir uma nova senha antes de continuar.". O
quadro **Alterar senha** tem só **Nova senha (mín. 8 caracteres)** e
**Confirmar nova senha** (não pede a senha atual).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-08 · Troca obrigatória: nada abre antes de trocar

**Pré-condição:** continue logado como Ana, na tela do ACESSO-07 (sem trocar a
senha).

**Passos**
1. Clique no nome do hospital no alto da tela (volta para o Início).
2. Na barra de endereço, troque o fim do endereço por `index.php?m=rh` e
   tecle Enter.
3. Repita com `index.php?m=admin` e com `index.php?m=chat`.

**Resultado esperado:** em todos os passos volta para a tela **Senha e
verificação em duas etapas** com o aviso "Você precisa definir uma nova senha
antes de continuar.". Nenhum módulo abre.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-09 · Troca obrigatória: senha curta, confirmação diferente e troca certa

**Pré-condição:** continue logado como Ana, na tela de troca. **Este caso muda
a senha da Ana**: anote a senha nova numa folha só de testes (é fictícia).

**Passos**
1. Em **Nova senha** e **Confirmar nova senha**, digite `curta1` e clique em
   **Alterar senha**.
2. Em **Nova senha**, digite `NovaSenha@1`; em **Confirmar nova senha**,
   digite `Outra@123`; clique em **Alterar senha**.
3. Em **Nova senha** e **Confirmar nova senha**, digite `NovaSenha@1` e
   clique em **Alterar senha**.
4. Clique no seu nome no alto, à direita, e em **Sair**.
5. Entre de novo com `000.000.001-91` e a senha antiga `15031985`.
6. Entre com `000.000.001-91` e `NovaSenha@1`.

**Resultado esperado**
- Passo 1: o navegador avisa que são precisos pelo menos 8 caracteres (ou a
  tela mostra "A nova senha deve ter pelo menos 8 caracteres.").
- Passo 2: "A confirmação não confere.".
- Passo 3: abre o Início com a mensagem verde "Senha alterada com sucesso." e os
  cartões **Documentos**, **Comunicação**, **RH** e "Ana" (Meu espaço).
- Passo 5: "Credenciais inválidas." (a data de nascimento não vale mais).
- Passo 6: entra direto no Início, sem pedir troca.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-10 · CPF digitado sem pontos

**Pré-condição:** Gabriela, CPF `000.000.007-87`, senha `31121991` (troca
pendente).

**Passos**
1. Em **Usuário ou e-mail**, digite o CPF só com números: `00000000787`.
2. Em **Senha**, digite `31121991` e clique em **Entrar**.

**Resultado esperado:** abre a tela de troca obrigatória, como no ACESSO-07.
Pode trocar a senha (ex.: `NovaSenha@1`) e seguir; a Gabriela é usada no
roteiro do RH (férias no dia 29/02).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-11 · Trava de 3 erros na conta de primeiro acesso (nascida em 29/02) ★

**Pré-condição:** Carla, CPF `000.000.003-53`, nascida em 29/02/1992, senha
`29021992` (troca pendente). Faça este caso no fim da sessão: a conta fica
travada por 15 minutos.

**Passos**
1. Tente entrar com `000.000.003-53` e a senha `01011990` (errada). Repita
   mais duas vezes (3 erros no total).
2. Agora digite a senha **certa**, `29021992`, e clique em **Entrar**.
3. Espere 15 minutos sem tentar de novo.
4. Entre com `000.000.003-53` e `29021992`.

**Resultado esperado**
- Passos 1 e 2: sempre "Credenciais inválidas.", **inclusive com a senha
  certa** no passo 2.
- Passo 4: entra e abre a troca obrigatória (a data 29/02 funciona como
  senha, `29021992`).

> **★ Mudou nesta versão** — **Antes:** a partir da 4ª tentativa aparecia uma
> mensagem própria da conta de primeiro acesso, que confirmava que o CPF
> existia e ainda usava a data de nascimento. **Agora:** a trava de 3 erros
> continua, mas a mensagem é a de sempre, "Credenciais inválidas.", e a tela
> de entrada orienta todo mundo a procurar o RH. **Como conferir:** em nenhum
> momento aparece mensagem diferente de "Credenciais inválidas.".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-16 · Funcionário afastado no primeiro acesso

**Pré-condição:** Hugo (afastado), CPF `000.000.008-68`, senha `04041979`.

**Passos**
1. Entre com `000.000.008-68` e `04041979`.

**Resultado esperado:** abre a troca obrigatória, como no ACESSO-07 (estar
afastado não desativa a conta). Se o hospital preferir que o afastado não
entre, anote em Observação: é uma decisão de regra, não um defeito.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil: conta comum (travas de tentativas erradas)

### ACESSO-12 · Trava de 5 erros na conta comum

**Pré-condição:** conta `teste.planejamento`. A conta fica travada por 15
minutos: faça no fim da sessão.

**Passos**
1. Tente entrar com `teste.planejamento` e a senha `errada123`. Repita até
   completar 5 tentativas erradas.
2. Na 6ª tentativa, digite a senha certa `Teste@2026`.
3. Espere 15 minutos e entre com `teste.planejamento` / `Teste@2026`.

**Resultado esperado**
- Passo 1: cinco vezes "Credenciais inválidas.".
- Passo 2: "Muitas tentativas. Aguarde alguns minutos e tente novamente." (não
  entra, mesmo com a senha certa).
- Passo 3: entra normalmente.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-13 · O bloqueio de uma pessoa não bloqueia o hospital inteiro ★

**Pré-condição:** duas pessoas na rede do hospital (ou dois navegadores no
mesmo computador). Use logo depois do ACESSO-12, com `teste.planejamento`
ainda travado.

**Passos**
1. Confirme que `teste.planejamento` recebe "Muitas tentativas. Aguarde alguns
   minutos e tente novamente.".
2. No mesmo computador (ou outro da mesma rede), entre com `teste.rh` /
   `Teste@2026`.

**Resultado esperado:** o `teste.rh` entra normalmente.

> **★ Mudou nesta versão** — **Antes:** 5 erros vindos do mesmo endereço de
> internet (o hospital inteiro sai por um só) bloqueavam **todo mundo** por 15
> minutos. **Agora:** o endereço tem um teto bem maior (100 erros em 15
> minutos, ajustável pela TI) e o limite de 5 vale por conta. **Como
> conferir:** passo 2.

> **Decisão para confirmar (DP-33, TI)** — o sistema faz assim: teto de 100
> falhas por IP em 15 min no começo, para medir; calibrar depois com o bloco
> 5. A alternativa é: outro valor desde o início. Além de marcar OK ou Falhou,
> escreva na observação "confirmo" ou "prefiro a alternativa" e por quê (o
> resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-14 · Usuário e e-mail da mesma pessoa contam juntos ★

**Pré-condição:** conta `teste.rh` sem tentativas erradas recentes (espere 15
minutos depois do ACESSO-04, ou peça à TI para zerar o ambiente). Fica travada
15 minutos.

**Passos**
1. Tente 3 vezes `teste.rh` com a senha `errada123`.
2. Tente 2 vezes `teste.rh@teste.invalid` com a senha `errada123`.
3. Tente `teste.rh` com a senha certa `Teste@2026`.

**Resultado esperado:** nos passos 1 e 2, "Credenciais inválidas."; no passo 3,
"Muitas tentativas. Aguarde alguns minutos e tente novamente.".

> **★ Mudou nesta versão** — **Antes:** usuário e e-mail contavam separado
> (5 + 5 = 10 palpites por janela de 15 minutos). **Agora:** é um contador por
> conta (5 no total). **Como conferir:** passo 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil: conta comum (sessão, perfil, senha e notificações)

### ACESSO-17 · Sair do portal

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Clique no seu nome no alto, à direita, e em **Sair**.
2. Clique no botão **Voltar** do navegador.
3. Clique em qualquer link da página que aparecer.

**Resultado esperado:** o passo 1 leva à tela de entrada. Nos passos 2 e 3,
nenhuma página do portal fica utilizável: qualquer clique leva de volta à tela
de entrada.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-18 · Esqueci minha senha

**Pré-condição:** nenhuma. No ambiente de testes o envio de e-mail está
desligado de propósito.

**Passos**
1. Na tela de entrada, clique em **Esqueci minha senha**.
2. Digite `teste.rh@teste.invalid` e clique em **Enviar link**.
3. Repita com um e-mail que não existe, `ninguem@teste.invalid`.

**Resultado esperado:** nos dois casos, volta para a tela de entrada com "Se o
e-mail existir, enviaremos as instruções de redefinição." (a tela não revela se
o e-mail existe). Nenhum e-mail chega, porque o envio está desligado neste
ambiente. O link **Voltar ao login** funciona.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-19 · Meu perfil

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Clique no seu nome no alto, à direita, e em **Meu perfil**.
2. Em **Telefone**, digite `(00) 90000-1234` e clique em **Salvar**.
3. Confira o quadro **Meus acessos**.

**Resultado esperado:** o passo 2 mostra "Perfil atualizado." e o telefone
fica gravado. **E-mail** e **Usuário** aparecem cinza (não editáveis). Em
**Meus acessos** aparecem os módulos com a contagem de permissões (ex.: "RH
.../... permissões") e os grupos "Colaboradores (teste)" e "Teste: RH".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-20 · Trocar a própria senha

**Pré-condição:** logado como `teste.rh`. **Este caso muda a senha do
`teste.rh`**: no fim, troque de volta para `Teste@2026`.

> **Combine com o RH antes:** trocar a senha encerra **todas as outras
> sessões** do `teste.rh` (é uma proteção: se alguém soubesse a senha antiga,
> cai). Quem estiver testando o RH com essa conta volta para a tela de entrada
> e perde o que não salvou, e até o passo 4 não consegue entrar com
> `Teste@2026`. Faça antes de o RH começar o roteiro dele (passo 2 da ordem
> sugerida no índice) e só uma pessoa por vez.

**Passos**
1. Clique no seu nome no alto, à direita, e em **Senha e 2FA**.
2. Em **Senha atual**, digite `Teste@2026`; em **Nova senha (mín. 8
   caracteres)** e **Confirmar nova senha**, digite `Provisoria@1`; clique em
   **Alterar senha**.
3. Saia e entre com `teste.rh` / `Provisoria@1`.
4. Volte a **Senha e 2FA** e troque de `Provisoria@1` para `Teste@2026`.

**Resultado esperado:** o passo 2 mostra "Senha alterada com sucesso." e leva
ao Início. O passo 3 entra. O passo 4 também mostra "Senha alterada com
sucesso.".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-21 · Trava de 5 palpites da senha atual na troca de senha ★

**Pré-condição:** logado como Ana com a senha nova do ACESSO-09 (ou outra
conta de funcionário que já trocou a senha). A troca de senha fica travada 15
minutos.

**Passos**
1. Abra **Senha e 2FA**.
2. Em **Senha atual**, digite `errada1`; em **Nova senha (mín. 8 caracteres)**
   e **Confirmar nova senha**, digite `OutraSenha@2`; clique em **Alterar
   senha**. Repita até 5 tentativas, trocando a senha atual errada a cada vez.
3. Na 6ª vez, digite a senha atual **certa**.

**Resultado esperado:** nas 5 primeiras, "Senha atual incorreta."; na 6ª,
"Muitas tentativas. Aguarde alguns minutos e tente novamente." e a senha não
muda.

> **★ Mudou nesta versão** — **Antes:** a troca de senha aceitava palpites sem
> limite da senha atual: quem pegasse uma sessão esquecida aberta no posto
> podia adivinhar a senha e ficar com a conta. **Agora:** 5 palpites errados em
> 15 minutos travam a troca. **Como conferir:** passo 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-22 · Verificação em duas etapas (2FA) ★

**Pré-condição:** só para a TI, com um aplicativo autenticador no celular
(Google Authenticator, Microsoft Authenticator ou parecido). Use a conta
`teste.planejamento` (sem trava ativa).

**Passos**
1. Entre como `teste.planejamento` e abra **Senha e 2FA**.
2. No quadro **Verificação em duas etapas (2FA)**, clique em **Configurar
   2FA**. Adicione a chave mostrada no aplicativo (digite a chave; não é
   preciso ler o QR).
3. Digite o código de 6 dígitos do aplicativo e clique em **Ativar 2FA**.
4. Saia e entre de novo com `teste.planejamento` / `Teste@2026`.
5. Na tela "Digite o código de 6 dígitos do seu aplicativo autenticador.",
   digite `000000` e clique em **Verificar**. Repita até a 6ª vez.
6. Entre de novo com a senha e, agora, digite o código certo.
7. Em **Senha e 2FA**, digite um código atual em **Código** e clique em
   **Desativar**.

**Resultado esperado**
- Passo 3: "Verificação em duas etapas ativada." e o selo **Ativo**.
- Passo 5: "Código inválido. Tente novamente."; na 6ª vez volta à tela de
  entrada com "Muitas tentativas de código. Faça login novamente mais tarde.".
- Passo 6: entra (depois que a trava de 15 minutos passar, se ela tiver
  disparado).
- Passo 7: "Verificação em duas etapas desativada.".

> **★ Mudou nesta versão** — **Antes:** o texto "2fa:1" digitado no login
> travava o código de outra pessoa (ver ACESSO-15), e códigos mandados ao
> mesmo tempo não contavam todos. **Agora:** só os códigos digitados na tela
> do código contam, até 5 por vez. **Como conferir:** passo 5.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-23 · Notificações (sino)

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Clique no sino no alto da tela.
2. Clique em **ver todas**.
3. Clique em **Marcar todas como lidas**.

**Resultado esperado:** o sino abre a lista (ou "Nenhuma notificação."); a
página **Notificações** abre; depois do passo 3 o número do sino vai a 0.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil: sem permissão (o que não deve acontecer)

### ACESSO-24 · Perfil sem módulo nenhum

**Pré-condição:** conta `teste.semacesso` / `Teste@2026`.

**Passos**
1. Entre com `teste.semacesso`.
2. Abra o menu do seu nome no alto, à direita.

**Resultado esperado:** o Início mostra só o cartão do Meu espaço com o nome
"Teste" (o Meu espaço é de todos). No menu do nome aparecem **Meu perfil**,
**Senha e 2FA** e **Sair**; **não** aparece **Administração**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-25 · Não deve acontecer: abrir módulo sem permissão pela URL

**Pré-condição:** logado como `teste.semacesso`.

**Passos**
1. Na barra de endereço, troque o fim do endereço por `index.php?m=rh` e
   tecle Enter.
2. Repita com `index.php?m=chat`, `index.php?m=enfermagem` e
   `index.php?m=admin`.

**Resultado esperado:** passos 1 e os módulos do passo 2: página **Acesso
negado** com "Você não tem acesso a este módulo. Solicite ao administrador.".
Para `index.php?m=admin`: **Acesso negado** com "Acesso restrito aos
administradores da plataforma.". Nenhum dado aparece.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Celular

### ACESSO-27 · Entrar pelo celular

**Pré-condição:** celular na rede do hospital (Wi-Fi), com o navegador do
celular. Conta `teste.rh`.

**Passos**
1. Abra o endereço do ambiente de testes no celular.
2. Entre com `teste.rh` / `Teste@2026`.
3. Abra o cartão **RH** e toque no botão de três tracinhos (☰) no alto, à
   esquerda, para abrir o menu do módulo.
4. Gire o celular (deitado e em pé).

**Resultado esperado:** a tela de entrada cabe na tela sem precisar de zoom; o
teclado não esconde o botão **Entrar**; o menu abre e fecha; nada fica
cortado ao girar.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Moodle

O login pelo Moodle fica **desligado** no ambiente de testes, a não ser que a
TI ligue um Moodle **de testes** (o Moodle falso, só no computador da TI, ou o
Moodle de homologação do hospital). Nunca se usa o Moodle da produção aqui.
Na produção ele continua ligado (decisão do dono).

### ACESSO-28 · Moodle desligado: conta do Moodle não entra

**Pré-condição:** Moodle desligado (o padrão). Conta `aluno.moodle`.

**Passos**
1. Confira a tela de entrada: o campo do usuário diz "seu usuário ou e-mail" e
   não há a frase sobre o Moodle.
2. Entre com `aluno.moodle` e a senha `Moodle@2026`.

**Resultado esperado:** "Credenciais inválidas.". (A conta não tem senha do
portal; só entra pelo Moodle.)

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-29 · Moodle ligado: entrar com a conta do Moodle

**Pré-condição:** a TI ligou o Moodle **de testes** (Moodle falso, contas
`aluno.moodle` e `novo.moodle`, senha `Moodle@2026`).

**Passos**
1. Confira a tela de entrada.
2. Entre com `aluno.moodle` / `Moodle@2026`.
3. Abra **Meu perfil**.
4. No Início, confira os cartões.

**Resultado esperado**
- Passo 1: o campo do usuário diz "usuário do Moodle ou e-mail" e aparece "Você
  pode entrar com suas credenciais do Moodle.".
- Passo 2: entra.
- Passo 3: sob **Usuário** aparece "Conta vinculada ao Moodle.".
- Passo 4: aparece também o cartão **Moodle** ("Plataforma de ensino a
  distância."), que abre em outra aba.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-30 · Moodle ligado: primeiro login cria a conta

**Pré-condição:** Moodle de testes ligado. A conta `novo.moodle` ainda não
existe no portal.

**Passos**
1. Entre com `novo.moodle` / `Moodle@2026`.
2. A TI, como `admin`, abre **Administração** > **Usuários** e busca `novo`.

**Resultado esperado:** o passo 1 entra (sem troca obrigatória). No passo 2 a
conta "Novo Moodle (conta fictícia)" aparece com o selo do Moodle (chapéu de
formatura). Ela só tem o Meu espaço até a TI dar permissões.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-31 · Moodle ligado: variações do usuário contam na mesma trava ★

**Pré-condição:** Moodle de testes ligado. Conta `aluno.moodle`. A conta fica
travada 15 minutos.

**Passos**
1. Tente 5 vezes `aluno.moodle` com a senha `errada123`.
2. Tente `Aluno.Moodle!` (com maiúsculas e ponto de exclamação) com a senha
   certa `Moodle@2026`.
3. Depois de 15 minutos, entre com `Aluno.Moodle` (maiúsculas, sem o "!") e a
   senha certa.

**Resultado esperado:** passo 1, "Credenciais inválidas."; passo 2, "Muitas
tentativas. Aguarde alguns minutos e tente novamente."; passo 3, entra.

> **★ Mudou nesta versão** — **Antes:** o Moodle lê "aluno.moodle!" como
> "aluno.moodle", mas o portal contava cada variação separado: quem trocava um
> caractere a cada tentativa escapava do limite, e a senha certa com uma
> variação entrava na conta bloqueada. **Agora:** as variações contam na mesma
> conta. **Como conferir:** passo 2.

> **Decisão para confirmar (DP-32, TI)** — o sistema faz assim: **Login:**
> `extended_username_chars` desligado, como o padrão do Moodle (confirmar no
> Moodle de produção); o portal não recusa conta do Moodle com usuário de 11
> dígitos (a proteção ficou no RH); sob tentativas simultâneas, a trava pode
> bloquear um pouco antes, nunca depois. Não há uma alternativa pronta: diga
> se o seu setor concorda e, se não, o que esperava. Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-32 · Moodle ligado: mesmo usuário de uma conta do portal não entra nela ★

**Pré-condição:** só com o **Moodle de homologação** do hospital (o Moodle
falso não tem essa conta). A TI cria no Moodle de homologação uma conta de
teste com o usuário `teste.qualidade` e uma senha que **não** é a do portal.

**Passos**
1. Entre no portal com `teste.qualidade` e a senha do Moodle de homologação.
2. Entre com `teste.qualidade` / `Teste@2026` (a senha do portal).

**Resultado esperado:** passo 1, "Credenciais inválidas." (a conta do portal tem
senha própria e não é vinculada à do Moodle); passo 2, entra normalmente na
conta "Teste Qualidade (perfil fictício)", com o nome e o e-mail de sempre.

> **★ Mudou nesta versão** — **Antes:** com o Moodle ligado, quem tinha lá o
> mesmo usuário ou e-mail de uma conta do portal entrava na conta do portal (e
> até na "admin"), e o nome e o e-mail dela eram trocados. **Agora:** o vínculo
> automático só vale para conta sem senha própria, sem outro vínculo e ativa.
> **Como conferir:** passo 1 recusado e, no passo 2, o perfil continua com o
> nome e o e-mail originais.

> **Decisão para confirmar (DP-32, TI)** — o sistema faz assim: **Login:**
> `extended_username_chars` desligado, como o padrão do Moodle (confirmar no
> Moodle de produção); o portal não recusa conta do Moodle com usuário de 11
> dígitos (a proteção ficou no RH); sob tentativas simultâneas, a trava pode
> bloquear um pouco antes, nunca depois. Não há uma alternativa pronta: diga
> se o seu setor concorda e, se não, o que esperava. Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## App novo (/app)

Só se a TI publicou o app novo no ambiente de testes (endereço terminado em
`/app`). As contas e as senhas são as mesmas do portal.

### ACESSO-33 · App novo (/app): entrar e trocar a senha obrigatória

**Pré-condição:** uma conta de funcionário com troca pendente que ainda não foi
usada (ex.: Hugo, `000.000.008-68` / `04041979`, se o ACESSO-16 não trocou a
senha dele; ou peça à TI para zerar o ambiente).

**Passos**
1. Abra o endereço do app novo (`.../app`).
2. Em **CPF, e-mail ou usuário**, digite `000.000.008-68`; em **Senha**,
   `04041979`; clique em **Entrar**.
3. Em **Nova senha** e **Confirme a nova senha**, digite `NovaSenha@1` e
   clique em **Salvar nova senha**.
4. Saia e entre no portal antigo (sem o `/app`) com `000.000.008-68` /
   `NovaSenha@1`.

**Resultado esperado:** o passo 2 abre **Alterar senha** com "Você precisa
definir uma nova senha antes de continuar." (sem o campo **Senha atual**); o
passo 3 entra no app; o passo 4 entra no portal sem pedir troca (a senha vale
nos dois).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ACESSO-34 · App novo (/app): tentativas erradas somam com as do portal ★

**Pré-condição:** conta `teste.rh` sem tentativas erradas recentes. Fica
travada 15 minutos.

**Passos**
1. No portal, tente 3 vezes `teste.rh` com a senha `errada123`.
2. No app novo, tente 2 vezes `teste.rh` com a senha `errada123`.
3. No app novo, tente `teste.rh` com a senha certa.

**Resultado esperado:** passos 1 e 2, "Credenciais inválidas."; passo 3, "Muitas
tentativas. Aguarde alguns minutos e tente novamente.". A tela do app novo
também mostra o texto "Não consegue entrar? Depois de algumas tentativas
erradas, o acesso fica bloqueado por alguns minutos. Se continuar sem
conseguir, procure o RH.".

> **★ Mudou nesta versão** — as correções do login (mesma mensagem para toda
> recusa, um contador por conta, teto por endereço) entraram no portal e no
> app novo ao mesmo tempo, com as mesmas regras. **Como conferir:** os dois
> somam as tentativas na mesma conta (passo 3).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Por último na rodada

### ACESSO-26 · Sessão derrubada quando o RH redefine a senha

> **Faça por último na rodada**, junto com o reenvio da senha padrão (RH-10 a
> RH-12), e avise os outros testadores antes: este caso derruba quem estiver
> logado como Bruno e faz o `Teste@2026` dele parar de funcionar, e é com essa
> senha que RH-37, CHAT-19, DOC-33 e MAN-26 entram como Bruno. Por isso ele
> fica no fim deste arquivo, fora da ordem dos números.

**Pré-condição:** duas pessoas (ou dois navegadores diferentes, por exemplo
Chrome e Firefox). Navegador A: Bruno, `000.000.002-72` / `Teste@2026`.
Navegador B: `teste.rh` / `Teste@2026`. **Este caso volta a senha do Bruno
para a data de nascimento (`10071990`).**

**Passos**
1. No navegador A, entre como Bruno e abra o cartão **RH** (abre a Minha Área).
2. No navegador B, como `teste.rh`, clique em seu nome no alto, à direita, em
   **Administração**, no cartão **RH** e na aba **Acessos dos funcionários**.
3. Na linha do Bruno Fictício Souza, clique em **Redefinir senha** e confirme.
4. No navegador A, clique em qualquer item do menu.
5. No navegador A, entre com `000.000.002-72` e `10071990`.

**Resultado esperado**
- Passo 3: mensagem "Senha de Bruno Fictício Souza redefinida para 10071990
  (troca obrigatória no próximo login).".
- Passo 4: o Bruno volta para a tela de entrada (a sessão dele caiu).
- Passo 5: abre a troca obrigatória.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |
