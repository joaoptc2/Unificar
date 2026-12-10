# Roteiro de testes: índice

**Versão para testes de 09/12/2026, índice atualizado em 10/12/2026.** Este
roteiro é para os testadores do
hospital (enfermagem, RH, CCIH/SESMT, manutenção, qualidade/documentos e
TI). Não é preciso saber programar: cada caso diz com que usuário entrar, o
que clicar e o que deve aparecer.

- O que mudou nesta versão: [notas da versão](../notas-da-versao.md).
- Como a TI monta e zera o ambiente: [guia do ambiente de testes](../ambiente-de-testes.md).

## Índice

São **310 casos** em 10 arquivos. Os **117** marcados com ★ conferem uma
mudança desta versão.

| Módulo | Arquivo | Casos | ★ | Quem testa | Usuários principais |
|---|---|---:|---:|---|---|
| Acesso e login | [acesso.md](acesso.md) | 34 | 12 | TI (os outros setores só o ACESSO-01 e a entrada com o próprio usuário; ordem sugerida, passo 2) | `admin`, `teste.rh`, `teste.planejamento`, `teste.semacesso`, funcionários fictícios, `aluno.moodle` |
| Administração | [administracao.md](administracao.md) | 31 | 12 | TI; RH no ADM-23 e no ADM-31 | `admin`, `teste.rh`, `teste.ccih`, `teste.enfermagem`, `teste.semacesso` |
| RH (inclui vacinação, Minha Área e denúncia) | [rh.md](rh.md) | 51 | 27 | RH; CCIH/SESMT nas vacinas (sem sobreposição: ordem sugerida, passo 3) | `teste.rh`, `teste.ccih`, `teste.enfermagem`, Bruno, Gabriela |
| Meu espaço | [meu.md](meu.md) | 19 | 2 | todos | `teste.rh`, `teste.qualidade`, `teste.semacesso`, Ana |
| Enfermagem / CCIH (Busca Fonada) | [enfermagem.md](enfermagem.md) | 32 | 15 | enfermagem e CCIH | `teste.enfermagem`, `teste.ccih` |
| Comunicação (chat) | [chat.md](chat.md) | 20 | 1 | todos | qualquer perfil com chat |
| Documentos (qualidade) | [documentos.md](documentos.md) | 38 | 17 | qualidade | `teste.qualidade`, `teste.enfermagem`, Bruno, Ana |
| Intranet (portal e app novo) | [intranet.md](intranet.md) | 40 | 15 | qualidade/comunicação | `teste.intranet.editor`, `teste.intranet.leitor`, `admin` |
| Manutenção | [manutencao.md](manutencao.md) | 27 | 12 | manutenção | `teste.manutencao` |
| Planejamento | [planejamento.md](planejamento.md) | 18 | 4 | qualidade/gestão | `teste.planejamento` |
| **Total** | | **310** | **117** | | |

A senha de todos os usuários `teste.*`, do `admin` e do Bruno é
**`Teste@2026`**. Ela só existe no ambiente de testes, e o ambiente só abre
na rede do hospital (a TI restringe o acesso; de fora, ele recusa ou pede uma
senha a mais): não tente abri-lo de casa nem passe o endereço adiante. A
lista completa de usuários, com o que cada perfil vê, está no
[guia do ambiente, §8](../ambiente-de-testes.md#8-usuários-de-teste-e-o-que-cada-perfil-vê).

## Como usar o roteiro

1. **Pegue com a TI** o endereço do ambiente de testes e os arquivos do seu
   módulo. Abra o ambiente no Chrome ou no Edge (se usar outro navegador,
   anote qual).
2. **Leia "Antes de começar"** do arquivo: lá estão as contas, os dados
   fictícios e os cuidados daquele módulo.
3. **Siga os casos na ordem do arquivo.** Cada caso tem:
   - um **código** (por exemplo RH-15), que identifica o caso no relato;
   - a **pré-condição** (com que usuário entrar e o que precisa existir);
   - os **passos**, numerados, com os nomes dos botões e menus;
   - o **resultado esperado**;
   - nos casos com ★, o quadro **"Mudou nesta versão"**: como era antes, como
     deve ser agora e como conferir;
   - a tabela **OK / Falhou / Observação**.
4. **Marque** OK se aconteceu o que está no resultado esperado, ou Falhou se
   não aconteceu. Em Falhou, preencha o [modelo de relato](#modelo-de-relato-de-problema).
5. **Casos "Não deve acontecer"** conferem que um perfil sem permissão **não**
   consegue abrir uma tela (inclusive digitando o endereço). Aqui o "OK" é
   ver a recusa.
6. **Casos de decisão** (lista abaixo): além de OK ou Falhou, diga se o seu
   setor concorda com o comportamento.

**Cuidados**

- **Só dados fictícios.** Todos os nomes, CPFs e datas do ambiente são
  inventados (CPFs no formato `000.000.0XX-XX`). Não digite dado real de
  ninguém (nome, CPF, nascimento, telefone, senha, paciente), nem na
  observação. Para cadastrar alguém, use os dados que o caso indica.
- **Nunca use a sua senha da produção** no ambiente de testes, nem a de teste
  na produção.
- **Casos que mudam dados** (trocar senha, reenviar a senha padrão, excluir)
  deixam o ambiente diferente para os próximos casos. Para repetir do zero,
  peça à TI para **zerar o ambiente**.
- **Travas de 15 minutos:** os casos de tentativas erradas de senha
  bloqueiam a conta por 15 minutos. Faça-os no fim da sessão, ou continue com
  outros casos enquanto espera.
- **Impressão:** quando o caso pede "Imprimir", use "Salvar como PDF" no
  diálogo do navegador.
- **Casos condicionais:** os casos do Moodle ligado (ACESSO-29 a ACESSO-32) e
  do app novo (ACESSO-33, ACESSO-34 e INTNOVA-01 a INTNOVA-12) só valem se a
  TI ligou o Moodle de testes ou publicou o app novo. Se não, marque "não
  se aplica" na observação.

### Contas fictícias usadas por mais de um arquivo

Algumas contas de funcionário aparecem em vários roteiros. Quem troca a senha
de uma delas (a troca obrigatória do primeiro acesso, por exemplo) muda a
conta para todos. Combine na equipe quem usa cada conta e anote a senha nova
na planilha da rodada (são contas fictícias, só do ambiente de testes).

| Conta | Casos | Cuidado |
|---|---|---|
| Ana, `000.000.001-91` | ACESSO-07, ACESSO-09, ACESSO-21, CHAT-10, DOC-34, MEU-18 | ACESSO-07/09 fazem a troca obrigatória: os outros casos usam a senha nova; ACESSO-21 trava a troca de senha dela por 15 minutos |
| Gabriela, `000.000.007-87` | ACESSO-10, RH-30, RH-38, RH-39, INTNOVA-11 | Idem (ACESSO-10 faz a troca obrigatória) |
| Hugo, `000.000.008-68` | ACESSO-16, ACESSO-33, INTNOVA-11 | Idem |
| Carla, `000.000.003-53` | ACESSO-11 | Trava por 15 minutos depois de 3 erros |
| Bruno, `000.000.002-72` | ACESSO-26, RH-11, RH-37, CHAT-19, DOC-33, MAN-26 | ACESSO-26 e RH-11 voltam a senha dele para a data de nascimento: faça-os por último |
| Fábio, `000.000.006-04` | RH-43 | O acesso dele é criado no RH-43 (pelo RH) |
| `teste.rh` | ACESSO-02 a 04, 14, 17, 19, 20, 23, 26, 27; ADM-09, ADM-11, ADM-12; todo o [rh.md](rh.md) | ACESSO-20 troca a senha e **derruba as outras sessões** dele; ACESSO-14 trava a conta por 15 minutos; ADM-09/11/12 mudam as permissões e o papel dele na hora. Combine com o RH (ordem sugerida) |
| `teste.planejamento` | ACESSO-12, 13, 22; todo o [planejamento.md](planejamento.md) | ACESSO-12/13 travam a conta por 15 minutos; ACESSO-22 liga a verificação em duas etapas até o passo 7. Combine com a qualidade |

## Ordem sugerida

Uma rodada cabe em dois ou três dias. A TI zera o ambiente no começo de cada
rodada. Só existe **uma** conta de cada tipo (um `teste.rh`, uma Ana, um
Bruno...), e vários casos mudam o estado delas (senha, trava, permissões):
por isso a ordem abaixo diz quem faz cada caso e quando.

1. **TI, antes de todos:** zerar o ambiente; conferir que o endereço do
   ambiente de testes só abre na rede do hospital (ou pede a senha básica:
   [guia, §5, item 6](../ambiente-de-testes.md#5-publicar-num-vps-de-testes));
   confirmar se o Moodle de testes e o app novo estão ligados e distribuir as
   contas. A conferência automática (`tests/ambiente/testar.php`) é opcional:
   ela confere os scripts do ambiente numa máquina da TI, com bancos
   próprios; ela **não** examina o ambiente publicado.
2. **TI, primeiro dia, início, sozinha:** [acesso.md](acesso.md) até
   ACESSO-10, o ACESSO-16 e de ACESSO-17 a ACESSO-25, **menos o ACESSO-21**
   (que fica para o passo 4). Esses casos usam as contas fixas `teste.rh`,
   `teste.planejamento`, Ana, Gabriela, Hugo e Íris e mudam o estado delas:
   feitos por dois setores, o segundo recebe "Credenciais inválidas." ou é
   derrubado (o ACESSO-20 encerra as outras sessões do `teste.rh`). Enquanto
   isso, os outros setores só conferem o ACESSO-01 (a tela de entrada) e
   entram com o próprio usuário. **O RH e a qualidade (Planejamento) começam
   o passo 3 quando a TI avisar que terminou o passo 2.**
3. **Por setor, em paralelo:**
   - **TI:** [administracao.md](administracao.md). ADM-09, ADM-11 e ADM-12
     mudam as permissões e o papel do `teste.rh` na hora: combine com o RH
     (por exemplo, quando o RH estiver nos casos da Minha Área com o Bruno);
   - **RH:** [rh.md](rh.md), **menos** o reenvio (RH-10 a RH-12, passo 5) e
     **menos os casos de vacina da CCIH** (RH-14 a RH-27, RH-46 e RH-51); faz
     o **passo 1 do RH-43** (criar o acesso do Fábio) e avisa a CCIH;
     [meu.md](meu.md) e, na Administração, ADM-23 e ADM-31. Os casos de
     vacina são **só** da CCIH: o `teste.rh` também pode registrar vacinas, e
     a mesma dose gravada pelos dois setores muda o resultado esperado de
     RH-14 a RH-23;
   - **CCIH/SESMT:** as vacinas de [rh.md](rh.md), na ordem do arquivo: RH-14,
     **RH-43** (logo depois do passo 1 feito pelo RH; ele fica antes do RH-15
     no arquivo de propósito), RH-15 a RH-27, RH-46 e RH-51 (este depois do
     RH-20). O RH-27 usa a Laura, cadastrada pelo RH no RH-05: confira com o
     RH antes. E a parte da CCIH de [enfermagem.md](enfermagem.md) (ENF-23,
     ENF-27, ENF-28);
   - **Enfermagem:** [enfermagem.md](enfermagem.md) e RH-45;
   - **Qualidade/documentos:** [documentos.md](documentos.md),
     [intranet.md](intranet.md) e [planejamento.md](planejamento.md);
   - **Manutenção:** [manutencao.md](manutencao.md);
   - **Todos, quando sobrar tempo:** [chat.md](chat.md) e os casos de celular
     do próprio módulo.
4. **TI, fim do primeiro dia:** as travas de 15 minutos (ACESSO-11 a
   ACESSO-15 e ACESSO-21) e, se ligados, Moodle e app novo (ACESSO-28 a
   ACESSO-34). Avise antes: ACESSO-12/13 travam o `teste.planejamento` (a
   qualidade) e ACESSO-14 trava o `teste.rh` (o RH) por 15 minutos.
5. **Por último na rodada** (mudam as senhas de várias contas fictícias):
   ACESSO-26 (no fim do [acesso.md](acesso.md)) e o reenvio da senha padrão
   (RH-10 a RH-12). Avise os outros testadores antes: quem estiver logado
   com uma conta de funcionário cai.
6. **TI, no fim:** juntar os relatos ([guia, §11](../ambiente-de-testes.md#11-como-os-testadores-relatam-problemas-e-como-a-ti-junta-os-resultados)),
   zerar o ambiente para a próxima rodada e, se a próxima rodada demorar,
   desligar o servidor de testes.

## Decisões para confirmar durante o teste

Onde havia mais de um caminho razoável, o sistema faz o mais conservador.
Cada decisão abaixo precisa do aval de quem usa. Cada caso indicado tem o
quadro **"Decisão para confirmar (DP-nn, setor)"**, com o que o sistema faz
e a alternativa. Ao passar por ele, o setor responde **"confirmo"** ou
**"prefiro a alternativa"** (e por quê), no campo de observação ou no modelo
de relato, **mesmo quando marca OK**. O texto completo de
cada decisão, com a alternativa, está nas
[notas da versão, §7](../notas-da-versao.md#7-decisões-tomadas-por-padrão-precisam-do-aval-de-quem-usa).

| Código | Decisão (o que o sistema faz) | Quem confirma | Onde aparece no roteiro |
|---|---|---|---|
| DP-01 | Anti-HBs reagente **antes do fim do esquema** continua deixando a hepatite B "Em dia" (V7) | CCIH/SESMT | RH-51 (e RH-16, depois do esquema) |
| DP-02 | Anti-HBs obrigatório na hepatite B, colhido a partir de 30 dias da última dose (V7) | CCIH/SESMT | RH-15, RH-26, RH-43 |
| DP-03 | Intervalos mínimos do PNI, tolerância de 4 dias (V10) | CCIH/SESMT | RH-19, RH-20 |
| DP-04 | "Não respondedor" depois de 2 esquemas com anti-HBs não reagente (V14) | CCIH/SESMT | RH-27 |
| DP-05 | Sorologia recusada em vacina sem "Sorologia associada" (V8) | CCIH/SESMT | RH-18 |
| DP-06 | "Esquema anterior completo" é um registro próprio, um por vacina (V13) | CCIH/SESMT | RH-22 |
| DP-07 | Validades de vacina já gravadas não são recalculadas (D2) | SESMT e RH | sem caso (só na produção) |
| DP-08 | Questionário de 30 dias só com as 7 respostas (C9) | CCIH | ENF-11 |
| DP-09 | Óbito, recusa e duplicado encerram a vigilância; "número incorreto" não (C11) | CCIH | ENF-15, ENF-16 |
| DP-10 | Marco = cirurgia + 30, 60 ou 90 dias; segundo questionário substitui o primeiro (C10) | CCIH | ENF-13, ENF-14 |
| DP-11 | Data da cirurgia até o fim do ano que vem; contatos entre a cirurgia e hoje (C12) | CCIH | ENF-05, ENF-17, ENF-18 |
| DP-12 | Sinais no retorno de 60/90 dias dão alerta também sem prótese (C6) | CCIH | ENF-19, ENF-22 |
| DP-13 | Prazo de 30 ou 90 dias não mudou (C14) | CCIH | sem caso (conferir na nota técnica vigente da ANVISA) |
| DP-14 | **Data inválida forjada num campo opcional do RH grava vazio, sem aviso** | RH e TI | RH-06 e "Mudanças desta versão sem caso pela tela" de [rh.md](rh.md) |
| DP-15 | Correção em lote das férias só mexe no que o portal calculou | RH | sem caso (só na produção) |
| DP-16 | Nome de departamento: maiúsculas e minúsculas contam como o mesmo nome | RH | ADM-31 |
| DP-17 | Reenvio: quem executa e está na lista continua logado e troca a senha na hora | RH | sem caso (no ambiente, `teste.rh` não é funcionário) |
| DP-18 | Reenvio, escopo padrão: só quem não tem a senha no formato atual | RH e TI | RH-10 |
| DP-19 | **Reenvio: senhas `$2a$12$`/`$2b$12$` contam como custo 12 e ficam fora do escopo padrão** | TI e RH | sem caso (o ambiente não tem essas senhas) |
| DP-20 | **Reenvio: contas com permissões amplas que não são administrador global entram** | RH e TI | sem caso pela tela (no ambiente, nenhuma conta de funcionário tem permissões amplas): RH e TI decidem antes do reenvio na produção |
| DP-21 | Reenvio: administradores, desligados, afastados, login diferente do CPF e nascimento inválido sempre de fora | RH | RH-10, RH-11 (Hugo e Íris) |
| DP-22 | Datas da manutenção só de 1900 a 2100 (D11) | Manutenção | MAN-05, MAN-10, MAN-15 |
| DP-23 | Peça usada em OS não pode ser excluída (tirar de uso = Inativo) | Manutenção | MAN-18 |
| DP-24 | **Validade de documento com ano de 1 a 1899 continua aceita** (só o ano 0 é recusado) | Qualidade | DOC-10 |
| DP-25 | Meta, tolerância e referência externa ainda leem "1.000" como 1 | Qualidade | DOC-20 |
| DP-26 | Ação cancelada sai do progresso do plano (P3) | Qualidade/gestão | PLAN-06 |
| DP-27 | Texto da capa entre o cabeçalho e o rodapé; o que não couber fica cortado; layout de capa "degenerado" fica como antes (R68) | Qualidade | INT-04, DOC-16, PLAN-11, INTNOVA-05 |
| DP-28 | Correção da faixa alta só quando sobram 4 cm de texto por folha | Qualidade | INT-28, INTNOVA-10 |
| DP-29 | Documento antigo pode ganhar uma versão a mais na 1ª vez que é salvo sem mexer (R31) | Qualidade | DOC-11, INT-06 (os semeados já estão na forma nova) |
| DP-30 | Dashboard de Documentos: números sem link para quem não tem a permissão | Qualidade | DOC-33 |
| DP-31 | Leitor da Intranet vê e abre rascunhos (comportamento de sempre) | Qualidade e dono | INT-23 |
| DP-32 | Login pelo Moodle: caracteres estendidos desligados; conta do Moodle com 11 dígitos não é recusada pelo portal | TI | ACESSO-31, ACESSO-32 |
| DP-33 | Teto de 100 falhas por IP em 15 minutos, para medir (L8) | TI | ACESSO-13 |
| DP-34 | Ficha de permissões muda só o que foi mexido; maiúsculas contam como iguais, acento não | TI | ADM-09 a ADM-12 |
| DP-35 | Filtro do CSS da Aparência roda também ao servir | TI | ADM-17 |
| DP-36 | No papel timbrado, um link montado com uma variável que o filtro de segurança não aceita sai sem destino, sem aviso na tela | dono, com quem desenvolve (a TI do hospital só toma conhecimento) | sem caso pela tela |
| DP-37 | O papel timbrado do portal não ganhou nesta versão uma proteção extra do navegador (a "política de conteúdo", CSP); os caminhos de ataque achados foram fechados de outro jeito | dono, com quem desenvolve (a TI do hospital só toma conhecimento) | sem caso pela tela |
| DP-38 | A referência dos testes automáticos de comparação ("caracterização") continua a gerada no PHP 8.3; no PHP 8.4 da produção só o cabeçalho de versão muda | dono, com quem desenvolve (a TI do hospital só toma conhecimento) | sem caso pela tela |
| DP-39 | Cópia anonimizada da produção não é usada (riscos que o dono precisa aceitar; o anonimizador foi redesenhado, corrigido de novo depois da 4ª verificação e espera nova verificação independente) | dono | sem caso pela tela: [guia, §4.1](../ambiente-de-testes.md#41-quando-faz-sentido) e [§4.6](../ambiente-de-testes.md#46-riscos-que-sobram-o-dono-precisa-aceitar) |
| DP-40 | Ação que teve subitens fica com a média deles depois que eles são excluídos | gestão/qualidade | PLAN-07 |
| DP-41 | Notas do Meu espaço continuam texto simples (sem negrito nem lista com marcadores) | todos | MEU-09 |
| DP-42 | `{nome}` na saudação é o nome completo; `{primeiro_nome}`, o primeiro | TI | ADM-16 |
| DP-43 | Ficha de permissões de um administrador global mostra as permissões sem o papel | TI | ADM-13 |
| DP-44 | A opção B (cópia anonimizada) fica nesta versão marcada "não usar com os testadores até nova verificação independente"; alternativa: retirá-la desta versão | dono | sem caso pela tela: [guia, §4](../ambiente-de-testes.md#4-opção-b-cópia-anonimizada-da-produção) |
| DP-45 | O filtro de segurança do editor tira `select` e `math` e troca `image` por `img` antes de ler o texto, no portal e no app novo, para os dois darem o mesmo resultado no PHP 8.4 (só muda para texto colado com essas marcações, que o editor não gera) | dono, com quem desenvolve (a TI do hospital só toma conhecimento) | sem caso pela tela: [PHP 8.4, item 4](../correcoes-php84.md#4-sanitizador-php-84-e-o-porte) |
| DP-46 | Percentuais e progressos exatamente no meio (40,5%, 57,5%) arredondam para cima também no PHP 8.4 da produção, como na conta à mão | dono, com quem desenvolve (Qualidade e gestão tomam conhecimento: nos painéis e planos, 1 ponto a mais só nesses casos) | sem caso pela tela: [PHP 8.4, item 2](../correcoes-php84.md#2-round-no-php-84) |
| DP-47 | Os CPFs da cópia anonimizada começam em 000.000.1XX (fora do padrão 000.000.0XX dos dados fictícios, que só tem 99 números) | dono e TI | sem caso pela tela (a cópia anonimizada não é usada): [guia, §4.3](../ambiente-de-testes.md#43-passo-a-passo) |
| DP-48 | O portal de testes publicado só abre de dentro da rede do hospital (ou com uma senha básica na frente), porque todas as contas usam a senha `Teste@2026`; não há senha sorteada por conta | dono e TI | sem caso pela tela: [guia, §5, item 6](../ambiente-de-testes.md#5-publicar-num-vps-de-testes) |
| DP-49 | As imagens públicas de `/uploads` (emojis, avatares, fotos) continuam abertas a quem souber o endereço exato, também no portal de testes | dono e TI | sem caso pela tela: [guia, §5, item 6](../ambiente-de-testes.md#5-publicar-num-vps-de-testes) |

## Modelo de relato de problema

Copie, preencha e entregue à TI (na planilha ou no formulário da rodada). Um
relato por problema.

```text
Código do caso: (ex.: RH-15; fora do roteiro, escreva a tela e o menu)
Módulo:
Setor de quem testou: (ex.: CCIH; o nome da pessoa não é necessário)
Usuário de teste: (ex.: teste.ccih ou 000.000.002-72)
Data e hora: (aproximadas)
Navegador e aparelho: (Chrome, Edge ou Firefox; computador ou celular)

O que fiz (passo a passo):
1.
2.
3.

O que esperava:

O que aconteceu:

Mensagem exata da tela: (copie o texto, com a pontuação)

Acontece sempre? (sim / só às vezes / só uma vez)
Captura de tela: (anexe; só do ambiente de testes)

Se for um caso de decisão (DP-..): confirmo / prefiro a alternativa, porque:
```

Lembretes:

- **Nada de dado real** no relato nem na captura: no ambiente de testes só
  há dados fictícios; não digite o seu CPF, a sua senha nem dado de paciente.
- **Nunca capture a tela da produção** para comparar.
- A senha `Teste@2026` pode aparecer no relato: ela só vale no ambiente de
  testes.
- Se viu uma **versão a mais** no histórico de um documento, diga com que
  navegador salvou e com qual abriu.
- Antes de relatar, veja se o comportamento já está nas
  [limitações conhecidas](../notas-da-versao.md#6-limitações-e-riscos-conhecidos)
  ou nos [defeitos conhecidos](../ambiente-de-testes.md#13-defeitos-conhecidos-não-são-desta-versão).
