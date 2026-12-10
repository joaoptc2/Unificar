# Correções do login (L1–L10): o que fazer em produção

Correções aprovadas pelo dono em 07/12/2026 ("O login do Moodle pode ficar
ligado em produção. Corrija todos os erros de php."), a partir dos itens L1 a
L10 de [`analise-comportamentos-legado.md`](analise-comportamentos-legado.md#37-login)
e das decisões 1, 16, 17, 18 e 35 da seção 4 daquele relatório. Entraram no
PHP e no app novo (TypeScript) com as mesmas regras e as mesmas mensagens.

Nenhuma migração de banco: as correções só mudam código e configuração. As
consultas citadas abaixo estão em
[`sql/consultas/login-producao.sql`](../sql/consultas/login-producao.sql) e
são todas somente leitura.

## 1. O que muda para quem usa

| Item | Antes | Depois |
|---|---|---|
| [L1](analise-comportamentos-legado.md#login-primeiro-acesso-oraculo) | Conta de primeiro acesso: da 4ª tentativa em diante, mensagem própria ("Muitas tentativas nesta conta de primeiro acesso...") em 4 ms | "Credenciais inválidas.", no tempo de uma senha errada — com o Moodle ligado, inclusive a ida ao Moodle (medido com um Moodle de 150 ms: 349–373 ms, como a senha errada). O limite de 3 continua: quem acerta a data depois de 3 erros também recebe "Credenciais inválidas." |
| [L2](analise-comportamentos-legado.md#login-desativado-confirma-senha) | Conta desativada com a senha certa: "Usuário desativado. Procure o administrador." | "Credenciais inválidas." (pelo Moodle também, e a falha passa a contar), no tempo de uma senha errada, também com o Moodle ligado |
| [L10](analise-comportamentos-legado.md#login-oraculo-tempo-existencia) | Login inexistente respondia em ~3 ms; existente em ~210 ms | Os dois em ~210 ms (bcrypt contra um hash descartável). Conta com hash de outro custo (as migradas dos sistemas antigos, custo 10, ~55 ms) tem o hash regravado com custo 12 no primeiro login certo; até lá ainda responde mais rápido (bloco 6 do SQL conta quantas faltam). Decisão de 09/12/2026: reenvio em massa da senha padrão às contas de funcionários, que regrava todas com custo 12 de uma vez (§5) |
| Tela de login | — | Texto fixo, igual para todos: "Não consegue entrar? Depois de algumas tentativas erradas, o acesso fica bloqueado por alguns minutos. Se continuar sem conseguir, procure o RH." |
| [L3](analise-comportamentos-legado.md#login-sucesso-zera-falhas-do-ip) / [L8](analise-comportamentos-legado.md#login-ip-compartilhado-bloqueia-todos) | Login certo apagava as falhas do IP; 5 falhas no IP do hospital bloqueavam todos por 15 min | O login certo apaga só as falhas da própria conta. O IP tem teto próprio (`security.login_max_attempts_ip`, padrão 100) e pode ter IPs/redes isentos (`security.login_ip_exempt`) |
| [L4](analise-comportamentos-legado.md#login-contadores-email-usuario-separados) | Usuário e e-mail da mesma pessoa contavam separado (5 + 5) | Um contador por conta (5 no total, 3 na conta de primeiro acesso) |
| [L7](analise-comportamentos-legado.md#login-troca-senha-sem-limite) | Troca de senha aceitava palpites ilimitados da senha atual | 5 palpites errados em 15 min bloqueiam a troca: "Muitas tentativas. Aguarde alguns minutos e tente novamente." |
| [L9](analise-comportamentos-legado.md#login-chave-interna-2fa-no-campo-login) | "2fa:1" digitado no login travava o 2º fator do usuário 1 | O texto digitado que não é de conta nenhuma conta numa chave própria, `login:<texto>`, que nenhuma comparação do banco iguala às chaves internas (`conta:`, `2fa:`, `senha:`) nem a um IP — inclusive com o dois-pontos de largura total (U+FF1A) ou o pequeno (U+FE55), que a collation da tabela iguala a ":". Login com ":" (ou com bytes que não são UTF-8, que derrubavam o login com erro 500, ou com mais de 190 caracteres, idem) é recusado com "Credenciais inválidas."; a tela de usuários recusa ":" no nome de usuário |
| [L5](analise-comportamentos-legado.md#login-email-ou-usuario-sem-order-by) | O e-mail de uma pessoa podia ser o usuário de outra; o login casava com a que o banco devolvesse | As telas (Administração > Usuários, acesso criado pelo RH, troca de CPF) recusam a colisão; numa colisão que já exista, vale o **usuário**. O e-mail substituto de conta sem e-mail (`<cpf>@sem-email.local` do RH, `<usuario>@moodle.local` do Moodle) também não pode ser o e-mail nem o usuário de outra conta: vira `<cpf>.2@sem-email.local`, `.3`... (antes, se fosse o e-mail de outra, a criação dava erro 500) |
| [L6](analise-comportamentos-legado.md#login-moodle-vincula-por-usuario-email) | Com o Moodle ligado, quem tinha lá o mesmo usuário ou e-mail entrava na conta local de outra pessoa (inclusive o "admin") e trocava o nome e o e-mail dela | Vínculo automático só com conta local **sem senha própria, sem outro vínculo e ativa**. Conta já vinculada entra; usuário do Moodle sem conta local é criado como antes. A recusa responde "Credenciais inválidas." e fica na auditoria (`user.moodle_link_refused`, sem senha nem token). Nome e e-mail vindos do Moodle só em conta sem senha local |
| L4 com o Moodle (revisão de 08/12/2026) | Com o Moodle ligado, "jsilva!", "j silva" ou "jsilva}" entravam no Moodle como "jsilva" (o Moodle limpa o usuário), mas cada variante contava numa chave nova: o limite de 5 por conta não valia para quem entra pelo Moodle, e a senha certa com uma variante entrava na conta bloqueada | O portal manda ao Moodle o usuário como o Moodle o lê (minúsculas, sem espaço, só letras sem acento, dígitos e `- . @ _`) e conta o palpite na conta desse usuário. Variantes passam a receber "Muitas tentativas…" junto com a conta. Quem digita o próprio usuário com maiúsculas ou espaço sobrando continua entrando |
| Tentativas simultâneas (revisão de 08/12/2026) | 30 senhas erradas mandadas ao mesmo tempo contra uma conta tinham 17 conferidas (o limite é 5) | A falha é gravada antes de conferir a senha: no máximo 5 conferidas, as outras recebem "Muitas tentativas…". Vale também para o código do 2º fator e a senha atual na troca de senha |
| L6, ordem inversa (revisão de 08/12/2026) | Uma conta criada pelo login do Moodle com o CPF de um funcionário novo era vinculada a ele quando o RH criava o acesso ("Já existia um usuário com o CPF … — vinculado ao funcionário (senha mantida)"), com o Meu espaço, as vacinas e as solicitações | O RH recusa vincular sozinho uma conta que veio do Moodle ou sem senha do portal: "Já existe um usuário com o CPF …, criado pelo login do Moodle, e ele NÃO foi vinculado ao funcionário: qualquer pessoa pode ter criado essa conta. Confira com o funcionário se a conta é dele … e, se for, vincule pela ficha do funcionário ("Vincular usuário existente")." A recusa fica na auditoria (`employee_access.link_refused`). Conta do portal com senha própria continua sendo vinculada (agora com auditoria `employee_access.link`) |

**Efeito no uso (L6):** quem tem conta no portal com senha própria e ainda não
estava vinculado deixa de entrar com a senha do Moodle e passa a usar a senha
do portal (ou "Esqueci minha senha").

## 2. Antes de publicar

Rodar os blocos 1 a 4 de `sql/consultas/login-producao.sql`:

1. **Usuários ou e-mails com ":"** (bloco 1) — tem de vir vazio. Quem estiver
   ali não entra mais por esse texto: trocar o usuário/e-mail antes.
2. **Colisões e-mail × usuário** (bloco 2) — se vier vazio, o risco era só
   futuro. Cada linha: depois da publicação, o texto em comum entra na conta
   dona do **usuário**; a dona do e-mail passa a entrar pelo próprio usuário.
   Avise as duas pessoas e corrija o e-mail de uma delas.
3. **Login pelo Moodle:** confirmar em `config.php` se `moodle.enabled` está
   `true` (a decisão é manter ligado). No Moodle, conferir se o
   **autocadastro por e-mail** está ligado e restringi-lo: com ele, qualquer
   pessoa cria lá o usuário que quiser (inclusive o CPF de um funcionário).
   Conferir também, em Administração do site > Segurança > Políticas do site,
   se **"Permitir caracteres estendidos nos nomes de usuário"**
   (`extendedusernamechars`) está desligado (o padrão): se estiver ligado,
   gravar `'extended_username_chars' => true` no bloco `moodle` do
   `config.php` e `MOODLE_EXTENDED_USERNAME_CHARS=1` no `webapp.env` (§3); sem
   isso, o portal tiraria do usuário caracteres que o Moodle aceita. Vale
   olhar ainda o **limite de bloqueio de conta** do Moodle
   (`lockoutthreshold`, mesma página; 0 = sem bloqueio, o padrão): o portal
   conta as falhas dele, mas quem vai direto ao Moodle não passa por aqui.
   Depois da publicação, acompanhar os blocos **3h** (funcionários
   vinculados a uma conta que veio do Moodle com usuário de 11 dígitos:
   revisar um a um com a pessoa, e desfazer pela ficha do funcionário o que
   não for dela) e **3i** (recusas novas do RH).
4. **Vínculos já gravados** (blocos 3 a 3f) — vínculos antigos continuam
   valendo, inclusive os errados. Revisar **uma a uma**:
   - as contas com vínculo ao Moodle **e** senha própria (bloco 3),
     começando pelos administradores (3c). Para desfazer um vínculo errado,
     use o modelo (a) comentado no fim do arquivo, uma conta por vez, com o
     SELECT de conferência antes. Atenção ao efeito: no caso mais comum (o
     mesmo usuário ou e-mail nos dois sistemas) a pessoa do Moodle passa a ser
     **recusada** no próximo login, porque o texto dela continua casando com
     a conta que tem senha; ela não ganha conta própria sozinha. Avise-a e
     crie uma conta para ela com outro usuário e e-mail, vinculando pelo
     modelo (c);
   - as contas **só do Moodle** (sem senha) já vinculadas (bloco 3e): o
     código antigo trocava o `moodle_user_id` delas quando entrava alguém de
     outro id do Moodle com o mesmo usuário ou e-mail, e o banco não guarda o
     id anterior. Para cada uma, conferir no Moodle (Administração do site >
     Usuários, ou o web service `core_user_get_users_by_field` com
     `field=id`) se o usuário daquele id é o desta conta. Se não for, corrigir
     pelo modelo (c), depois de confirmar com a pessoa;
   - depois da publicação, acompanhar o bloco 3f (recusas
     `conta_com_outro_vinculo`): pode ser o dono de uma conta cujo vínculo foi
     trocado tentando entrar.
5. **Usuário "admin"** (bloco 4) — recomendação: trocar o nome de usuário da
   conta "admin" do portal por um nome não óbvio (Administração > Usuários) e
   ligar a verificação em duas etapas nela. Depois da troca, o
   `deploy/vps/conferir-telas.sh` precisa de `--usuario <novo nome>` (o
   padrão é `admin`).

## 3. Configuração

No `config.php` de produção, dentro de `security` (o modelo está em
`config/config.example.php`):

```php
'login_max_attempts_ip' => 100,   // etapa 1: alto, para medir
'login_ip_exempt'       => [],    // ex.: ['203.0.113.10'] = IP fixo de saída do hospital
```

Sem as chaves, valem os mesmos padrões (100 e nenhum isento). No
`/etc/unificar/webapp.env` do app novo, os **mesmos** valores:

```sh
LOGIN_MAX_ATTEMPTS_IP=100
LOGIN_IP_EXEMPT=
```

As duas telas de login contam na mesma tabela; valores diferentes fariam uma
bloquear antes da outra. O app novo recusa subir com `LOGIN_IP_EXEMPT`
inválido; o PHP ignora o item inválido.

Escreva IPv4 como IPv4 (`10.9.9.0/24`) e IPv6 nativo como IPv6
(`2001:db8::/32`). Um IPv4 escrito na forma mapeada `::ffff:10.9.9.0/24` é
lido nos dois lados como o IPv4 `10.9.9.0/24` (prefixo de 0 a 32); com
prefixo maior que 32 (`::ffff:10.9.9.0/120`) ou noutra grafia do intervalo
`::ffff:0:0/96`, o PHP ignora o item e o app novo recusa subir. Até
08/12/2026 o app novo lia `::ffff:10.9.9.0/24` como rede IPv6, que isentava
todos os IPv4 (conferido em `webapp/apps/api/test/diferencial/login-ips-isentos.test.ts`).

Uma rede IPv6 isenta só isenta IPv6, e uma rede IPv4 só IPv4, nos dois
lados. Até a revisão de 08/12/2026, no app novo, `::/0`, `::/64` ou `0::/16`
(qualquer `::/N` com N até 80, que contém o intervalo dos IPv4 mapeados)
isentavam também **todos os IPv4**; no PHP, nenhum.

Isentar o IP do hospital tira dele o teto do IP, mas não o limite por conta
(5 falhas em 15 min por conta continuam valendo para todos).

Com o Moodle ligado, um terceiro valor precisa ser igual nos dois lados: o
`extendedusernamechars` do Moodle de produção (passo 3 da §2).

```php
// config.php, dentro de 'moodle'
'extended_username_chars' => false,   // true só se o Moodle aceitar outros caracteres
```

```sh
# webapp.env
MOODLE_EXTENDED_USERNAME_CHARS=0
```

## 4. Depois de publicar: etapa 2 (calibrar o teto do IP)

Sem o reset, o teto do IP acumula as falhas de **todo o hospital** por 15
minutos. A etapa 1 publica com teto alto (100) justamente para medir:

1. Rodar o bloco 5 de `sql/consultas/login-producao.sql` **uma vez por dia**
   durante algumas semanas (a tabela guarda só uns 2 dias) e anotar o maior
   `falhas_em_15_min` de cada dia e o IP (5a), e o total por IP (5b). O bloco
   só conta identificadores que são IP de verdade (`IS_IPV4`/`IS_IPV6`): as
   chaves internas e os textos digitados (`login:<texto>`) ficam de fora.
2. Com a medição, escolher:
   - o teto: o maior valor visto num dia normal (troca de turno incluída), com
     folga de pelo menos o dobro; ou
   - isentar o IP fixo de saída do hospital (se for fixo) e baixar o teto
     para os demais IPs (30 é o valor que a análise sugeriu).
3. Gravar o valor escolhido em `security.login_max_attempts_ip` (e
   `login_ip_exempt`) do `config.php` **e** em `LOGIN_MAX_ATTEMPTS_IP`
   (`LOGIN_IP_EXEMPT`) do `webapp.env`, e reiniciar o app novo.

Sinal de que o teto está baixo demais: vários funcionários do hospital
recebendo "Muitas tentativas" ao mesmo tempo com a senha certa.

## 5. Depois de publicar: hashes de outro custo (L10) e reenvio da senha padrão

O login certo regrava com custo 12 o hash de quem ainda tem outro custo
(as contas migradas dos sistemas antigos), sem mudar a senha nem derrubar
sessões. Rodar o bloco 6 de `sql/consultas/login-producao.sql` de vez em
quando: a linha `$2y$10$` deve diminuir.

**O resíduo.** Até o primeiro login certo de cada pessoa, a senha errada numa
conta `$2y$10$` responde em ~50-60 ms, contra ~200 ms do login inexistente:
de fora ainda dá para saber que essas contas existem (medido em 07/12/2026 e
de novo em 09/12/2026 com o PHP vivo: 51 ms contra 193 ms, razão 0,26). As
opções eram (a) aceitar e esperar as pessoas entrarem, (b) completar o tempo
com verificações extras em todo login dessas contas, (c) exigir a troca de
senha com o RH.

**Decisão do dono (09/12/2026), opção (c) para todos de uma vez:** "As senhas
vamos reenviar, mantendo a mesma lógica de cpf e data de nascimento." Cada
conta de funcionário recebe de novo a senha padrão (usuário = CPF só com
dígitos, senha = data de nascimento `ddmmaaaa`, troca obrigatória no primeiro
acesso), gravada com custo 12. O resíduo some para essas contas na hora: depois
do reenvio, a senha errada numa conta redefinida levou 197 ms, o mesmo do login
inexistente (razão 1,00), no teste
`webapp/apps/api/test/diferencial/php-senhas-reenvio.test.ts`.

> **Atenção:** entre o reenvio e o primeiro acesso de cada pessoa, a senha
> dela é a **data de nascimento**. Quem souber o CPF e a data de nascimento de
> alguém entra na conta antes dela (e é obrigado a trocar a senha, o que tira a
> conta da pessoa). Por isso: avisar as pessoas no mesmo dia do reenvio e
> acompanhar quem ainda não trocou (passo 5).

As defesas do primeiro acesso, que já existiam e continuam valendo:

- **teto de 3 falhas por conta com troca pendente** (`TETO_PRIMEIRO_ACESSO`
  em `core/src/Auth.php`): depois de 3 senhas erradas em 15 minutos, até a
  senha certa recebe "Credenciais inválidas." até a janela passar, no mesmo
  tempo de uma senha errada; o limite comum (5 por conta) e o teto do IP
  também valem. A tela de login diz a todos, em texto fixo, para procurar o RH
  se continuar sem conseguir;
- **troca obrigatória**: com a senha padrão, a pessoa só alcança a tela
  "Senha e verificação em duas etapas" até definir uma senha nova (o bloqueio
  vale para toda rota autenticada, inclusive a Administração, e no app novo,
  que mostra a mesma troca obrigatória);
- quem já usa a verificação em duas etapas continua precisando do código.

### 5.1 O que o reenvio faz e quem fica de fora

Aba **Administração > RH > Acessos dos funcionários > "Reenviar a senha padrão
(CPF + nascimento)"** (mesma permissão do "Criar acessos padrão para todos":
*Criar / redefinir acessos padrão*), ou `php scripts/senhas-reenviar.php`.
Os dois usam a mesma regra (`EmployeeAccess::planoReenvio`) e o bloco 7b do
SQL a repete. Antes de executar, a tela mostra quantas contas serão
redefinidas e quantas ficam de fora, por motivo; quem tem a permissão vê
também os nomes (para avisar). Para executar, digita-se `REENVIAR`; se a
contagem mudou desde que a prévia foi aberta, nada é gravado. Tudo numa
transação: ou todas as contas, ou nenhuma. Cada conta redefinida tem as
sessões abertas encerradas e um registro `employee_access.reset` na auditoria
(com `origem: reenvio_em_massa`); o reenvio inteiro, um
`employee_access.reset_bulk` só com contagens. Se o banco falhar no meio, a
tela mostra "Falha ao gravar: nenhuma senha foi alterada…" e registra no
`php_errors.log` só a classe do erro, o SQLSTATE e o local (nunca a mensagem
do banco, que pode trazer valores da linha); o script mostra "Falhou, nada foi
gravado:" com o mesmo resumo (classe, SQLSTATE e local, também sem a mensagem
do banco). Nos dois casos a transação foi desfeita.

Se a conta de **quem executa** está na lista (um operador do RH vinculado a
funcionário, em geral em "todas as contas"), a prévia avisa. Ao confirmar, a
sessão dele continua e o sistema pede na hora a senha nova dele; o aviso com o
resultado aparece quando ele volta à aba do RH.

- **Escopo padrão (recomendado):** contas vinculadas a funcionário ativo cujo
  hash não é bcrypt de custo 12 (o resíduo do L10), mais as vinculadas sem
  senha local que não são do Moodle. Custo 12 é `$2y$12$` (o que o sistema
  grava) e também `$2a$12$` e `$2b$12$` (contas migradas de outros sistemas):
  o mesmo algoritmo e o mesmo custo, sem o resíduo de tempo, por isso ficam de
  fora como `ja_custo_12` (o login certo as regrava como `$2y$12$`, sem mudar a
  senha). No bloco 7a os três prefixos aparecem em linhas separadas.
- **Todas as contas de funcionários ativos** (opção explícita na tela,
  `--todos` no script): reenvio geral. Quem já trocou a senha também volta
  para a data de nascimento.

Ficam **sempre** de fora:

| Motivo (tela / script / bloco 7b) | O que fazer |
|---|---|
| Administradores globais (`administrador`: "Administrador global" marcado em Administração > Usuários) | Senha de administrador não pode ser a data de nascimento: cada um troca a própria senha em "Senha e 2FA" (as que ainda estão em `$2y$10$` aparecem no bloco 7a) |
| Contas anonimizadas pela LGPD (`conta_anonimizada`) e desativadas (`conta_inativa`) | Nada: não entram |
| Funcionário desligado (`funcionario_desligado`) | Nada |
| Funcionário afastado (`funcionario_afastado`) | Redefinir na ficha do funcionário quando voltar |
| Conta só do Moodle, sem senha do portal (`conta_so_moodle`) | Nada: entra pelo Moodle |
| Login diferente do CPF (`login_diferente_do_cpf`) | O aviso "usuário = CPF" não serviria: redefinir na ficha e dizer à pessoa qual é o login dela |
| Sem data de nascimento válida (`sem_nascimento_valido`): vazia, 0000-00-00, mais de 100 ou menos de 14 anos (1900-01-01 de preenchimento, a data de admissão no lugar da de nascimento) | Corrigir o cadastro e "Redefinir senha" na ficha. O reenvio nunca usa o CPF como senha |
| Senha já com custo 12, o do formato atual (`ja_custo_12`, só no escopo padrão): `$2y$12$`, `$2a$12$` ou `$2b$12$` | Nada (entram com "todas as contas") |

Quem não é administrador global entra no reenvio como qualquer funcionário,
mesmo com permissões amplas num módulo (operadores do RH, da CCIH e outros):
até a pessoa trocar, a senha dessas contas também é a data de nascimento.

Contas **sem funcionário vinculado** com hash antigo (coluna
`sem_funcionario` do bloco 7a: administradores e contas criadas em
Administração > Usuários) não são alcançadas: cada pessoa troca a própria
senha, ou o administrador define uma nova em Administração > Usuários.

A tela redefine até 800 contas de uma vez (cada uma custa um bcrypt de ~0,2 a
0,3 s, e o teto do PHP-FPM é 300 s); acima disso ela manda usar o script.

### 5.2 Passo a passo

0. **Antes do dia do reenvio: tirar o IP do hospital do teto de falhas por
   IP.** O teto (`security.login_max_attempts_ip`, padrão 100 falhas em 15
   minutos) vale para o IP inteiro, e o login certo não apaga mais as falhas
   do IP (correção L3/L8). No dia do reenvio, muita gente entra pelo mesmo IP
   (o do hospital, por causa do NAT) com uma senha nova: quem digita a data
   com barras erra 3 vezes e, a partir daí, a trava do primeiro acesso
   recusa até a senha certa (com a mesma mensagem "Credenciais inválidas."),
   e cada recusa soma no IP. Umas 20 pessoas nessa situação bastam para o
   hospital inteiro receber "Muitas tentativas" por 15 minutos, mesmo com a
   senha certa (reproduzido na revisão de 10/12/2026). O limite por conta (5
   falhas em 15 minutos) continua valendo com a isenção.
   - **Se o IP de saída do hospital for fixo** (confirme com o provedor de
     internet; o bloco 5 de `sql/consultas/login-producao.sql` mostra o IP
     com mais falhas), grave-o como isento **nos dois lados**:
     - no `config.php` da produção (no VPS:
       `/srv/unificar/portal-config/config.php`; na hospedagem, o
       `config.php` da pasta de configuração), dentro de `'security'`:
       `'login_ip_exempt' => ['203.0.113.10'],` (troque pelo IP do
       hospital). O PHP lê o arquivo a cada acesso; não precisa reiniciar;
     - se o app novo estiver publicado, em `/etc/unificar/webapp.env`:
       `LOGIN_IP_EXEMPT=203.0.113.10`, e depois
       `sudo systemctl restart unificar-webapp`.
   - **Se o IP não for fixo**, suba o teto só para o período do reenvio, nos
     dois lados: `'login_max_attempts_ip' => 1000,` no `config.php` e
     `LOGIN_MAX_ATTEMPTS_IP=1000` no `webapp.env` (com o reinício do app
     novo).
   - **Volte ao normal** quando o acompanhamento do passo 5 mostrar que a
     maioria já trocou a senha (ou depois de uma semana): `login_ip_exempt`
     de volta a `[]` (ou só o IP fixo, se a calibração da §4 decidir isentá-lo
     de vez) e `login_max_attempts_ip` de volta ao valor de antes, nos dois
     lados, com o reinício do app novo.
   - De preferência, rode antes alguns dias de medição pelo bloco 5 (§4) e
     reenvie **por setor ou por turno**, não para todos de uma vez.
   - No **ambiente de testes**, se vários setores fizerem os casos de acesso
     (com erros de propósito) na mesma janela de 15 minutos, vale a mesma
     isenção no `config.php` do ambiente de testes
     ([guia, §5](ambiente-de-testes.md#5-publicar-num-vps-de-testes)).
1. **Backup** do banco (o backup diário serve; ou
   `sudo -u unificar php8.4 scripts/backup.php` antes de começar).
2. **Rodar sem gravar:** `php scripts/senhas-reenviar.php` (e
   `php scripts/senhas-reenviar.php --todos`, para comparar) e os blocos 7a e
   7b de `sql/consultas/login-producao.sql`. O script mostra contagens por
   motivo e os ids `conta/funcionário` de cada lista, sem nome, CPF ou data;
   os números devem bater com o bloco 7b e com a prévia da tela. Única
   ressalva (comentário do bloco 7b): quem faz 14 ou 100 anos por estes dias
   pode cair num motivo no 7b e em outro na tela, porque o banco conta pela
   data dele (`CURDATE()`, no fuso da sessão do `mysql`) e a tela pela do
   PHP; uma diferença de uma ou duas contas entre `redefinida` e
   `sem_nascimento_valido` é isso, e some no dia seguinte.
3. **Combinar com o RH como avisar as pessoas**, antes de aplicar: a lista de
   nomes está na prévia da tela (só para quem tem a permissão). Texto
   sugerido: "Seu acesso ao portal foi renovado. Usuário: seu CPF. Senha: sua
   data de nascimento (ddmmaaaa). No primeiro acesso o sistema pede uma senha
   nova." Avisar pessoalmente ou por canal individual (nunca em lista ou mural
   com CPF), no mesmo dia do reenvio; quem estiver de férias ou de folga, no
   primeiro dia de volta (se demorar, combinar com o RH redefinir na ficha só
   nesse dia).
4. **Aplicar**, de preferência fora do horário de troca de turno: pela tela
   (prévia, conferir os números, digitar `REENVIAR`) ou pelo script
   `php scripts/senhas-reenviar.php --aplicar` (obrigatório acima de 800
   contas). Uma trava do banco impede dois reenvios ao mesmo tempo. Rodar de
   novo no escopo padrão é seguro: só pega quem ainda tem hash antigo.
5. **Acompanhar:** bloco 7c (por dia de reenvio: redefinidas, já entraram,
   ainda sem trocar = senha ainda é a data de nascimento) e bloco 7b (a linha
   `redefinida` do escopo padrão vai a 0; se não for, rodar o script sem
   `--aplicar` e ver quem entrou no escopo depois do reenvio). O bloco 7a
   **não** zera: as contas vinculadas que ficam sempre de fora (§5.1:
   administradores, desativadas, desligados, afastados, sem nascimento válido,
   login diferente do CPF) continuam com `$2y$10$` até cada uma ser tratada no
   passo 6. As que ficarem semanas sem trocar: o RH confirma com a pessoa se
   recebeu o aviso. Na auditoria, `employee_access.reset_bulk` registra cada
   reenvio (quem, quando e as contagens).
6. **Tratar à mão quem ficou de fora**, pela tabela da §5.1: administradores
   trocam a própria senha; sem data de nascimento válida, corrigir o cadastro
   e redefinir na ficha; login diferente do CPF e afastados, redefinir na
   ficha e avisar.

## 6. Como foi conferido

- PHP vivo (`php -S`) com um Moodle falso, antes e depois da correção, nos
  três cenários de L6 (mesmo usuário, conta "admin", mesmo e-mail com o token
  administrativo) e nos caminhos legítimos (conta já vinculada, com e sem
  senha local; conta pré-cadastrada sem senha; usuário do Moodle sem conta
  local; senha errada no Moodle). Os modelos (a) e (c) e os blocos 3e/3f
  foram conferidos no mesmo ambiente: vínculo trocado de uma conta só do
  Moodle, dono recusado, listado no 3f, corrigido pelo (c).
- Verificação independente (mesmo dia): dois-pontos Unicode nas chaves
  internas (L9), o tempo das recusas com um Moodle lento (L1/L2), o hash de
  custo 10 (L10) e o e-mail substituto (L5) — reproduzidos antes e depois.
- Testes do app novo: `test/integracao/login.test.ts`, `moodle.test.ts`,
  `revisao-adversarial.test.ts` e os diferenciais
  `test/diferencial/login-paridade.test.ts`, que alterna tentativas entre o
  PHP vivo e o app novo sobre a mesma tabela, e
  `test/diferencial/login-moodle-tempo.test.ts`, que liga o Moodle (falso e
  lento) nos dois e confere que toda recusa faz a mesma ida a ele.
- `php tests/caracterizacao/verificar.php`: os 7 alvos idênticos ao golden
  (o login não tem alvo de golden).
- Revisão final (08/12/2026), PHP vivo antes (HEAD 0717bc4) e depois, com um
  Moodle falso que limpa o usuário como o Moodle de verdade: 5 erradas com
  "jsilva" e a senha certa com "jsilva!" → antes "OK" (sessão aberta na conta
  bloqueada, 13 idas ao Moodle, 6 chaves `login:%`), depois "Muitas
  tentativas…" (6 idas, nenhuma chave `login:%`, as 5 falhas na conta);
  "jsilvá" com a senha do Moodle "jsilv" → antes a conta pré-cadastrada
  "jsilva" ganhava o vínculo do outro (`moodle_user_id` 503), depois fica
  intacta; 30 senhas erradas simultâneas (php -S com 16 workers) → antes 7 e
  8 conferidas, depois 5 em três rodadas; a conta do Moodle com o CPF de um
  funcionário novo → antes vinculada ("senha mantida", Meu espaço e vacinas
  do funcionário abertos ao dono da senha do Moodle), depois recusada com a
  orientação e `employee_access.link_refused` na auditoria. Testes:
  `test/diferencial/login-moodle-variantes.test.ts` (PHP e app novo sobre a
  mesma tabela, inclusive as tentativas simultâneas) e
  `test/diferencial/php-revisao-final.test.ts` (RH).
- Reenvio da senha padrão (09/12/2026), PHP vivo (`php -S`) antes (HEAD
  0ca3aeb) e depois: sonda de tempo do L10 numa conta `$2y$10$` vinculada a
  funcionário: antes 51-53 ms contra 193-200 ms do login inexistente (razão
  0,26); depois do reenvio, 197 ms contra 197 ms (razão 1,00). Teste
  `webapp/apps/api/test/diferencial/php-senhas-reenvio.test.ts`: prévia por
  motivo sem CPF nem data na página, confirmação errada e contagem mudada não
  gravam nada, sem a permissão 403, conta de custo 10 e conta sem senha local
  redefinidas (custo 12, troca obrigatória, sessão aberta derrubada), login
  com CPF + `ddmmaaaa` levando à troca obrigatória no PHP e no app novo,
  administrador, conta desativada, desligado, sem nascimento válido, só do
  Moodle e custo 12 intactos, auditoria só com ids e contagens, o script com e
  sem `--aplicar` e `--todos`, e a regra de elegibilidade caso a caso. Com o
  código antigo, 10 dos 11 casos falham (o que passa é a reprodução do L10
  antes do reenvio). O bloco 7b do SQL deu as mesmas contagens do script nos
  dois escopos, com 15 contas fictícias cobrindo todos os motivos.
- Ajustes da verificação do reenvio (09/12/2026), PHP vivo antes e depois:
  com um gatilho do banco recusando a troca de uma conta, a tela dizia "A
  lista de contas mudou…" e o `php_errors.log` ficava vazio; agora diz "Falha
  ao gravar: nenhuma senha foi alterada…" e o log ganha uma linha com a
  classe, o SQLSTATE (45000/1644) e o local, sem a mensagem do banco. POST com
  `confirmacao[]`/`esperado[]`: antes dois avisos "Array to string
  conversion" no log, agora nenhum (a ação continua recusada). Contas
  `$2a$12$`/`$2b$12$`: antes entravam no escopo padrão e voltavam para a data
  de nascimento; agora ficam em `ja_custo_12` (com "todas as contas", entram).
  Depois do reenvio, o 7a mostrou 6 contas vinculadas ainda em `$2y$10$` (as
  de fora) e o 7b, `redefinida` = 0, como o passo 5 agora diz. Testes:
  `php-senhas-reenvio.test.ts` (o 7b igual à prévia nos dois escopos, os
  casos acima e as contas sem funcionário em `$2b$12$`) e
  `test/unidade/docs-ancoras.test.ts` (todo link com âncora dos
  `docs/correcoes-*.md` chega a um título; o L10 não aparece como pendente).
  Com o código e os documentos antigos, 9 dos 25 casos falham.
- Integração das frentes (09/12/2026), PHP vivo antes e depois: um operador
  do RH sem ser administrador, vinculado a funcionário, que confirmava "todas
  as contas" era desconectado no próprio redirecionamento (a página seguinte
  era a tela de login, sem o aviso do resultado) e não sabia que a senha dele
  passara a ser a data de nascimento; agora a prévia avisa, a sessão continua
  e a página seguinte é a troca obrigatória. Com um gatilho do banco cuja
  mensagem trazia o login (o CPF) da conta, o script imprimia
  "Falhou, nada foi gravado: SQLSTATE[45000]: <<Unknown error>>: 1644
  recusado para <CPF>"; agora imprime só a classe, o SQLSTATE e o local.
  Reenvio sem token CSRF, com o token de outra sessão ou por GET: 403, nada
  gravado; sem login: vai para a tela de login. Testes em
  `php-senhas-reenvio.test.ts`; com o código antigo, 2 dos 16 casos falham
  (o do erro do banco, pelo script, e o do operador).
