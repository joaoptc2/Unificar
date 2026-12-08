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
| [L10](analise-comportamentos-legado.md#login-oraculo-tempo-existencia) | Login inexistente respondia em ~3 ms; existente em ~210 ms | Os dois em ~210 ms (bcrypt contra um hash descartável). Conta com hash de outro custo (as migradas dos sistemas antigos, custo 10, ~55 ms) tem o hash regravado com custo 12 no primeiro login certo; até lá ainda responde mais rápido (bloco 6 do SQL conta quantas faltam) |
| Tela de login | — | Texto fixo, igual para todos: "Não consegue entrar? Depois de algumas tentativas erradas, o acesso fica bloqueado por alguns minutos. Se continuar sem conseguir, procure o RH." |
| [L3](analise-comportamentos-legado.md#login-sucesso-zera-falhas-do-ip) / [L8](analise-comportamentos-legado.md#login-ip-compartilhado-bloqueia-todos) | Login certo apagava as falhas do IP; 5 falhas no IP do hospital bloqueavam todos por 15 min | O login certo apaga só as falhas da própria conta. O IP tem teto próprio (`security.login_max_attempts_ip`, padrão 100) e pode ter IPs/redes isentos (`security.login_ip_exempt`) |
| [L4](analise-comportamentos-legado.md#login-contadores-email-usuario-separados) | Usuário e e-mail da mesma pessoa contavam separado (5 + 5) | Um contador por conta (5 no total, 3 na conta de primeiro acesso) |
| [L7](analise-comportamentos-legado.md#login-troca-senha-sem-limite) | Troca de senha aceitava palpites ilimitados da senha atual | 5 palpites errados em 15 min bloqueiam a troca: "Muitas tentativas. Aguarde alguns minutos e tente novamente." |
| [L9](analise-comportamentos-legado.md#login-chave-interna-2fa-no-campo-login) | "2fa:1" digitado no login travava o 2º fator do usuário 1 | O texto digitado que não é de conta nenhuma conta numa chave própria, `login:<texto>`, que nenhuma comparação do banco iguala às chaves internas (`conta:`, `2fa:`, `senha:`) nem a um IP — inclusive com o dois-pontos de largura total (U+FF1A) ou o pequeno (U+FE55), que a collation da tabela iguala a ":". Login com ":" (ou com bytes que não são UTF-8, que derrubavam o login com erro 500, ou com mais de 190 caracteres, idem) é recusado com "Credenciais inválidas."; a tela de usuários recusa ":" no nome de usuário |
| [L5](analise-comportamentos-legado.md#login-email-ou-usuario-sem-order-by) | O e-mail de uma pessoa podia ser o usuário de outra; o login casava com a que o banco devolvesse | As telas (Administração > Usuários, acesso criado pelo RH, troca de CPF) recusam a colisão; numa colisão que já exista, vale o **usuário**. O e-mail substituto de conta sem e-mail (`<cpf>@sem-email.local` do RH, `<usuario>@moodle.local` do Moodle) também não pode ser o e-mail nem o usuário de outra conta: vira `<cpf>.2@sem-email.local`, `.3`... (antes, se fosse o e-mail de outra, a criação dava erro 500) |
| [L6](analise-comportamentos-legado.md#login-moodle-vincula-por-usuario-email) | Com o Moodle ligado, quem tinha lá o mesmo usuário ou e-mail entrava na conta local de outra pessoa (inclusive o "admin") e trocava o nome e o e-mail dela | Vínculo automático só com conta local **sem senha própria, sem outro vínculo e ativa**. Conta já vinculada entra; usuário do Moodle sem conta local é criado como antes. A recusa responde "Credenciais inválidas." e fica na auditoria (`user.moodle_link_refused`, sem senha nem token). Nome e e-mail vindos do Moodle só em conta sem senha local |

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

Isentar o IP do hospital tira dele o teto do IP, mas não o limite por conta
(5 falhas em 15 min por conta continuam valendo para todos).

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

## 5. Depois de publicar: hashes de outro custo (L10)

O login certo regrava com custo 12 o hash de quem ainda tem outro custo
(as contas migradas dos sistemas antigos), sem mudar a senha nem derrubar
sessões. Rodar o bloco 6 de `sql/consultas/login-producao.sql` de vez em
quando: a linha `$2y$10$` deve diminuir. As contas que sobrarem ali por meses
são de quem não entra mais; avaliar com o RH se devem ser desativadas.

**Decisão pendente do dono (resíduo do L10).** Até o primeiro login certo de
cada pessoa, a senha errada numa conta `$2y$10$` responde em ~55-60 ms,
contra ~200-225 ms do login inexistente (medido na verificação de
07/12/2026): de fora ainda dá para saber que essas contas existem. Ficou
assim (opção a) porque fechar muda o tempo de resposta de todo login dessas
contas e não foi aprovado. Opções:

- (a) aceitar o resíduo, que some sozinho conforme as pessoas entram
  (acompanhar pelo bloco 6) — o que está publicado;
- (b) fechar já: quando o custo do hash gravado for menor que 12, completar
  o tempo com verificações contra um hash descartável do mesmo custo (três de
  custo 10 ≈ uma de custo 12), no PHP e no app novo;
- (c) para as contas que sobrarem no bloco 6 por meses, desativar ou exigir
  troca de senha com o RH.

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
