# Comportamentos do legado que parecem bug: análise e recomendações

> **Correções feitas (07 e 08/12/2026).** Por decisão do dono ("O login do Moodle pode
> ficar ligado em produção. Corrija todos os erros de php."), os 52 itens desta análise
> com recomendação "Corrigir já no PHP" ou "Corrigir no PHP e no TS quando a tela
> migrar" foram corrigidos no PHP (e no app novo, onde a tela já existe). O que mudou em
> cada item, a migração, as configurações, o que fazer na produção e o que ficou de fora
> estão em [`correcoes-legado.md`](correcoes-legado.md). Este documento continua como a
> análise de origem: os diffs propostos abaixo foram o ponto de partida, e o código
> publicado pode ter ajustes feitos nas verificações (registrados em cada item e nos
> documentos `correcoes-*-producao.md`).

**Data da análise:** 03/12/2026 (as verificações foram refeitas até 07/12/2026).
**Escopo:** os comportamentos listados em [`tests/caracterizacao/README.md`](../tests/caracterizacao/README.md#comportamentos-que-parecem-bug-registrados-não-corrigidos), na seção "Comportamentos que parecem bug (registrados, não corrigidos)". Também entram os sete riscos de login herdados do PHP que [`webapp/docs/arquitetura.md`](../webapp/docs/arquitetura.md) registra como "mantidos por paridade" e os defeitos parecidos encontrados de passagem nas mesmas funções.
**Limitação principal:** o golden foi gerado com PHP 8.3, mas a produção roda PHP 8.4 (ver [seção 7](#7-data-e-limitações)).

Cada item foi analisado e depois verificado por outra pessoa, que tentou derrubar a conclusão. A verificação reproduziu o comportamento chamando o código real, conferiu os casos no golden, procurou todos os caminhos de entrada e aplicou cada correção proposta numa cópia do repositório com `tests/caracterizacao/verificar.php`. Nenhuma correção foi aplicada no repositório. Os únicos arquivos alterados nesta entrega são este documento e uma linha no README de caracterização.

Os termos técnicos usados aqui:

- **Golden:** a gravação de 22.151 respostas do PHP atual.
- **TS:** o sistema novo em TypeScript (`webapp/`).
- **`excecoes.json`:** o arquivo onde o dono aprova uma divergência em relação ao golden.

---

## 1. Resumo

**Foram analisados 74 pontos:**

- 41 vieram das listas: 34 do README de caracterização e 7 riscos de login herdados.
- 33 são achados novos, encontrados de passagem nas mesmas funções.
- Nenhum ponto foi descartado na verificação.
- Em 33 pontos a verificação corrigiu alguma parte da análise: trocou o diff, ajustou o alcance ou a severidade, ou retirou uma referência que não conseguiu confirmar. Os detalhes estão em cada item e na [seção 6.1](#61-o-que-a-verificação-descartou).

| | Itens da lista | Achados novos | Total |
|---|---:|---:|---:|
| Analisados | 41 | 33 | 74 |
| É bug: sim | 32 | 26 | 58 |
| É bug: discutível | 7 | 7 | 14 |
| É bug: não | 2 | 0 | 2 |
| Alcança produção: sim | 17 | 30 | 47 |
| Alcança produção: improvável | 10 | 2 | 12 |
| Alcança produção: não | 14 | 1 | 15 |
| Severidade crítica | 0 | 0 | 0 |
| Severidade alta | 1 | 2 | 3 |
| Severidade média | 7 | 14 | 21 |
| Severidade baixa | 20 | 15 | 35 |
| Severidade nenhuma | 13 | 2 | 15 |
| Recomendação: Corrigir já no PHP | 9 | 14 | 23 |
| Recomendação: Corrigir no PHP e no TS quando a tela migrar | 15 | 14 | 29 |
| Recomendação: Corrigir só no TS (exceção aprovada) | 8 | 1 | 9 |
| Recomendação: Manter como está | 5 | 0 | 5 |
| Recomendação: Só documentar | 4 | 4 | 8 |

**O que os números querem dizer:**

- **Bug de verdade:** 58 dos 74 pontos são defeito, 14 são discutíveis (dependem de regra que o dono precisa definir) e 2 não são bug. Os dois que não são bug:
  - maiúsculas em campos de lista da CCIH: o banco já normaliza;
  - o arredondamento diferente entre PHP 8.3 e 8.4: é o próprio PHP que mudou.
- **Alcançam produção:**
  - **47 pontos podem acontecer com usuários reais hoje.** Três deles com ressalva:
    - um afeta só o processo de teste;
    - um afeta só uma mensagem de erro;
    - um só existe se o login pelo Moodle estiver ligado.
  - **12 são improváveis:** exigem dado gravado à mão no banco, migração antiga ou uma fórmula muito específica.
  - **15 são inalcançáveis**, com prova: a tela, o banco ou o único chamador impede a entrada.
- **Severidade:** nenhum ponto é crítico; 3 são de severidade alta e 21 de severidade média.

### O que pede ação já (corrigir no PHP antes do porte), em ordem de risco

São 23 itens: [D10](#sanitize-date-ddmm-transborda), [D11](#ano-dois-digitos-0027), [V1](#hepb-hpv-intervalo-3a-dose), [V9](#sorologia-resultado-padrao-reagente), [C6](#enf-sinais-60-90-sem-alerta), [C7](#enf-retorno-60-90-falha-vira-realizado), [C8](#enf-tentativa-sucesso-sem-questionario), [C9](#enf-questionario-em-branco-sem-queixas), [C12](#enf-datas-ano-digitado-errado), [C13](#enf-editar-data-strtotime), [F2](#formula-virgula-decimal), [F6](#formula-milhar-e-round-com-casas), [F7](#indicador-valor-com-milhar), [PM1](#perms-ordem-consultas-todos), [PM7](#perms-admin-global-da-sessao), [L1](#login-primeiro-acesso-oraculo), [L3](#login-sucesso-zera-falhas-do-ip), [L4](#login-contadores-email-usuario-separados), [L6](#login-moodle-vincula-por-usuario-email), [L7](#login-troca-senha-sem-limite), [L8](#login-ip-compartilhado-bloqueia-todos), [L9](#login-chave-interna-2fa-no-campo-login), [L10](#login-oraculo-tempo-existencia) (23 itens). Agrupados pelo que precisa ser feito junto:

1. **CCIH: retornos de 60 e 90 dias das cirurgias com prótese (severidade alta).** Itens [C6](#enf-sinais-60-90-sem-alerta) e [C7](#enf-retorno-60-90-falha-vira-realizado).
   - Se a paciente relata sinais de infecção no retorno de 60 ou 90 dias, a ficha continua "Sem queixas" e o caso não aparece em "AVISAR CCIH".
   - Uma única ligação sem resposta marca o retorno como "Realizado".
   - Juntos, os dois defeitos deixam praticamente sem vigilância a janela de 31 a 90 dias, que é justamente a de infecção de implante.
2. **Login pelo Moodle (severidade alta, se estiver ligado).** Item [L6](#login-moodle-vincula-por-usuario-email).
   - Primeiro, confirmar se `moodle.enabled` está ligado em produção.
   - Se estiver, quem tiver no Moodle o mesmo nome de usuário de uma conta do portal entra nessa conta, inclusive na conta "admin". Como o usuário dos funcionários é o CPF, basta saber o CPF de alguém e conseguir criar no Moodle uma conta com ele.
   - Até corrigir, desligar o vínculo automático.
3. **CCIH: contato de 30 dias (média).** Itens [C9](#enf-questionario-em-branco-sem-queixas) e [C8](#enf-tentativa-sucesso-sem-questionario).
   - Um questionário salvo com as perguntas em branco vira "Sem queixas".
   - Uma tentativa registrada como "Atendeu", sem o questionário, encerra o contato sem nenhuma resposta e sem alerta.
4. **Datas com o ano digitado errado (média).** Itens [C12](#enf-datas-ano-digitado-errado), [C13](#enf-editar-data-strtotime), [D11](#ano-dois-digitos-0027) e [D10](#sanitize-date-ddmm-transborda).
   - O Chrome transforma "31/01/27" em 31/01/0027, e o servidor aceita essa data na CCIH, nas vacinas e na manutenção.
   - Na CCIH, a cirurgia sai do indicador do mês. Com o ano trocado para 2062, ela fica "aguardando" por décadas e o paciente nunca entra na fila de ligação.
   - Antes de corrigir, rodar as consultas da [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura).
5. **Vacinação (média).** Itens [V1](#hepb-hpv-intervalo-3a-dose) e [V9](#sorologia-resultado-padrao-reagente).
   - A 3ª dose de hepatite B é cobrada cedo demais. Uma dose aplicada nessa data não vale e precisa ser repetida.
   - Isso dá para resolver hoje, sem implantar nada: basta deixar em branco o campo "Próxima dose (dias)" da hepatite B e do HPV no catálogo.
   - Uma sorologia registrada sem escolher o resultado vira "Reagente (imune)".
6. **Indicadores (média).** Itens [F6](#formula-milhar-e-round-com-casas), [F2](#formula-virgula-decimal) e [F7](#indicador-valor-com-milhar).
   - Um "× 1.000" escrito na fórmula vale × 1, e um valor digitado como "1.250" vale 1,25.
   - Nos indicadores de infecção, em que "quanto menor, melhor", um valor mil vezes menor aparece como "meta atingida".
7. **Permissões (média).** Itens [PM1](#perms-ordem-consultas-todos) e [PM7](#perms-admin-global-da-sessao).
   - Salvar a ficha de permissões de uma pessoa pode revogar em silêncio o e-mail, as tarefas, as notas e as solicitações do "Meu espaço" dela.
   - Um administrador rebaixado continua administrador até sair do sistema e consegue se promover de volta.
8. **Login (média e baixa).** Itens [L1](#login-primeiro-acesso-oraculo), [L10](#login-oraculo-tempo-existencia), [L3](#login-sucesso-zera-falhas-do-ip), [L8](#login-ip-compartilhado-bloqueia-todos), [L7](#login-troca-senha-sem-limite), [L4](#login-contadores-email-usuario-separados) e [L9](#login-chave-interna-2fa-no-campo-login).
   - A mensagem de erro e o tempo de resposta revelam quais CPFs têm conta e quais ainda usam a senha inicial, que é a data de nascimento.
   - O limite de tentativas por IP não protege quem tem uma conta válida, e o mesmo limite bloqueia o hospital inteiro atrás de um IP só.
   - A troca de senha não limita palpites da senha atual.
   - **Ordem obrigatória:** o item [L9](#login-chave-interna-2fa-no-campo-login) tem de entrar antes ou junto de [L4](#login-contadores-email-usuario-separados) e [L7](#login-troca-senha-sem-limite).

Os outros 51 pontos podem esperar a migração da tela correspondente, ou só pedem documentação. As decisões que dependem do dono estão na [seção 4](#4-decisões-que-dependem-de-você).

**Atenção: em alguns pontos as análises se contradizem ou se sobrepõem.** Os principais estão abaixo; a lista completa está na [seção 6.3](#63-divergências-entre-as-análises).

- há duas propostas diferentes para validar a data da cirurgia;
- há uma dúvida sobre como contar o "dia 1" da vigilância;
- vários diffs alteram as mesmas linhas de `Vaccine.php`;
- o número de migração `022` foi usado duas vezes.

---

## 2. Tabela geral

O código na primeira coluna leva à explicação do item. *(novo)* marca os achados que não estavam nas listas.

| Código | Item | Área | Alcança produção? | Severidade | Recomendação |
|---|---|---|---|---|---|
| [D1](#datas-estouro-mes-manutencao) | Próxima manutenção preventiva pula um mês (31/01 mensal dá 03/03) | Datas | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [D2](#datas-estouro-mes-vacina) | Validade de vacina passa do fim do mês (29/02 + 12 meses dá 01/03) | Datas | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [D3](#calcnextdate-data-vazia-hoje) | Próxima manutenção com data vazia parte de hoje | Datas | Não | nenhuma | Corrigir só no TS (exceção aprovada) |
| [D4](#calcnextdate-formato-barra) | 01/02/2027 lido como 2 de janeiro; 31/01/2027 dá erro | Datas | Não | nenhuma | Corrigir só no TS (exceção aprovada) |
| [D5](#calcnextdate-dia-inexistente) | 30/02/2027 aceito no cálculo da manutenção (vira 02/03) | Datas | Não | nenhuma | Corrigir só no TS (exceção aprovada) |
| [D6](#computedates-data-zero) | Data 0000-00-00 gera validade de vacina no ano zero | Datas | Improvável | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [D7](#adddays-data-invalida-silenciosa) | Soma de dias com data inválida devolve a própria entrada ou nada, sem aviso | Datas | Improvável | baixa | Corrigir só no TS (exceção aprovada) |
| [D8](#adddays-dias-negativos-somam) | Somar dias negativos soma em vez de subtrair *(novo)* | Datas | Não | nenhuma | Corrigir só no TS (exceção aprovada) |
| [D9](#executar-plano-os-orfa) | "Executar" plano sem data válida cria OS repetida e não avança o plano *(novo)* | Datas | Improvável | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [D10](#sanitize-date-ddmm-transborda) | Filtro de datas do RH aceita 31/02/2027, 00/00/0000 e ano 0027 *(novo)* | Datas | Sim | baixa | Corrigir já no PHP |
| [D11](#ano-dois-digitos-0027) | Ano digitado com 2 dígitos vira ano 0027 e o servidor aceita *(novo)* | Datas | Sim | média | Corrigir já no PHP |
| [D12](#verificar-nao-aprova-troca-de-id) | excecoes.json não aprova correção que muda o id do caso no teste *(novo)* | Datas | Sim (no processo de teste, não na produção) | baixa | Só documentar |
| [V1](#hepb-hpv-intervalo-3a-dose) | Hepatite B e HPV: 3ª dose cobrada cedo demais | Vacinação | Sim | média | Corrigir já no PHP |
| [V2](#dose-digitada-como-ultima) | Dose numerada como a última, sem as anteriores, fica sem data da próxima | Vacinação | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [V3](#ultima-dose-sem-data) | Última dose sem data: vacina "em dia" para sempre | Vacinação | Não | baixa | Corrigir só no TS (exceção aprovada) |
| [V4](#registro-sem-verified) | Registro sem o campo "verified": contagem diverge do status | Vacinação | Não | nenhuma | Só documentar |
| [V5](#sorologia-com-espaco) | Sorologia " reagente" (com espaço) não é reconhecida | Vacinação | Não | nenhuma | Manter como está |
| [V6](#reforco-negativo) | Reforço negativo deixa esquema incompleto "em dia" | Vacinação | Não | nenhuma | Corrigir só no TS (exceção aprovada) |
| [V7](#hepb-sem-anti-hbs-e-nao-respondedor) | Hepatite B "em dia" sem anti-HBs; não respondedor sai da cobrança com 1 dose extra *(novo)* | Vacinação | Sim | média | Corrigir no PHP e no TS quando a tela migrar |
| [V8](#sorologia-vale-para-qualquer-vacina) | Sorologia reagente deixa qualquer vacina "em dia" para sempre *(novo)* | Vacinação | Sim | média | Corrigir no PHP e no TS quando a tela migrar |
| [V9](#sorologia-resultado-padrao-reagente) | Sorologia sem resultado escolhido é gravada como "reagente (imune)" *(novo)* | Vacinação | Sim | média | Corrigir já no PHP |
| [V10](#dose-antes-do-intervalo-minimo-conta) | Dose aplicada antes do intervalo mínimo conta para completar o esquema *(novo)* | Vacinação | Sim | média | Corrigir no PHP e no TS quando a tela migrar |
| [V11](#dengue-regra-duas-doses) | Dengue: regra de 2 doses não serve para a vacina de dose única *(novo)* | Vacinação | Sim | baixa | Só documentar |
| [V12](#influenza-campanha-nao-implementada) | Influenza: regra de campanha prometida no catálogo não foi implementada *(novo)* | Vacinação | Sim | baixa | Só documentar |
| [V13](#dt-so-reforco-incompleta) | dT: quem registra só o reforço fica "esquema incompleto" *(novo)* | Vacinação | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [V14](#hepb-nao-respondedor-confirmado) | Hepatite B: não respondedor confirmado é cobrado para sempre *(novo)* | Vacinação | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [C1](#enf-alerta-sinais-sem-questionario) | Vermelhidão, dor e antibiótico informados sozinhos não geram alerta | Enfermagem/CCIH | Não | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [C2](#enf-contato-data-zero) | Data de contato "0" e "0000-00-00" | Enfermagem/CCIH | Improvável | baixa | Manter como está |
| [C3](#enf-enum-maiusculas) | "PUS"/"REINTERNACAO" em maiúsculas não contam como sinal forte | Enfermagem/CCIH | Não | nenhuma | Só documentar |
| [C4](#enf-contar-sinais-sem-data) | Relatório: sinais sem data de contato entram no alerta mas não nos relatos | Enfermagem/CCIH | Não | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [C5](#enf-indicadores-mes-invalido) | Relatório com mês 13 (erro) ou mês 0 (período invertido) | Enfermagem/CCIH | Não | nenhuma | Corrigir só no TS (exceção aprovada) |
| [C6](#enf-sinais-60-90-sem-alerta) | Sinais de infecção relatados nos retornos de 60/90 dias não geram alerta *(novo)* | Enfermagem/CCIH | Sim | alta | Corrigir já no PHP |
| [C7](#enf-retorno-60-90-falha-vira-realizado) | Retorno de 60/90 dias fica "Realizado" mesmo quando ninguém atendeu *(novo)* | Enfermagem/CCIH | Sim | alta | Corrigir já no PHP |
| [C8](#enf-tentativa-sucesso-sem-questionario) | Tentativa "Atendeu" sem questionário fecha o contato de 30 dias sem respostas *(novo)* | Enfermagem/CCIH | Sim | média | Corrigir já no PHP |
| [C9](#enf-questionario-em-branco-sem-queixas) | Questionário com perguntas sem resposta vira "Sem queixas" *(novo)* | Enfermagem/CCIH | Sim | média | Corrigir já no PHP |
| [C10](#enf-contato-antes-do-dia-30) | Contato registrado antes do 30º dia encerra a vigilância de 30 dias *(novo)* | Enfermagem/CCIH | Sim | média | Corrigir no PHP e no TS quando a tela migrar |
| [C11](#enf-resultados-terminais) | Óbito, recusa e cadastro duplicado tratados como tentativa comum *(novo)* | Enfermagem/CCIH | Sim | média | Corrigir no PHP e no TS quando a tela migrar |
| [C12](#enf-datas-ano-digitado-errado) | Datas com ano digitado errado aceitas sem aviso (contato, tentativas, retornos, data da cirurgia) *(novo)* | Enfermagem/CCIH | Sim | média | Corrigir já no PHP |
| [C13](#enf-editar-data-strtotime) | Cadastro de cirurgia aceita 30/02, lê 01/02 como 2 de janeiro e aceita ano 0027 *(novo)* | Enfermagem/CCIH | Sim | média | Corrigir já no PHP |
| [C14](#enf-vigilancia-d1) | "Vigiar até" conta a data da cirurgia como dia 0 (janela mostrada com 1 dia a mais) *(novo)* | Enfermagem/CCIH | Sim | nenhuma | Só documentar |
| [F1](#formula-menos-unario) | Sinal de menos depois de / ou ^ engole a conta seguinte | Fórmulas | Improvável | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [F2](#formula-virgula-decimal) | Vírgula decimal ambígua e número com dois separadores truncado | Fórmulas | Sim | média | Corrigir já no PHP |
| [F3](#formula-funcao-sem-parenteses) | Função sem parênteses aceita (abs 5 + 1 = 6) | Fórmulas | Improvável | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [F4](#formula-variavel-texto-e-acento) | Variável com texto vira número; nome acentuado lido como "n" | Fórmulas | Sim (só a mensagem do nome acentuado) | nenhuma | Só documentar |
| [F5](#formula-sqrt-negativo-nan) | Raiz de negativo e contas que estouram dão NAN/INF em vez de erro | Fórmulas | Improvável | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [F6](#formula-milhar-e-round-com-casas) | "1.000" na fórmula vale 1 e "round(x,2)" vira outra conta, sem aviso *(novo)* | Fórmulas | Sim | média | Corrigir já no PHP |
| [F7](#indicador-valor-com-milhar) | Valor de variável digitado ou importado como "1.250" vira 1,25 *(novo)* | Fórmulas | Sim | média | Corrigir já no PHP |
| [F8](#formula-validate-divisao-falsa) | Validação recusa fórmula válida com "Divisão por zero" *(novo)* | Fórmulas | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [F9](#formula-mensagem-unicode-vazia) | Caractere especial (−, ×, ², acento) gera mensagem de erro em branco *(novo)* | Fórmulas | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [F10](#formula-previa-js-diverge) | Prévia no navegador calcula diferente do servidor *(novo)* | Fórmulas | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [F11](#formula-ordem-dos-tokens) | Fórmula sem sentido ("a b +") é aceita e vale a + b *(novo)* | Fórmulas | Improvável | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [P1](#plan-arredondamento-83-84) | Arredondamento do golden (PHP 8.3) difere da produção (PHP 8.4) | Planejamento | Sim | baixa | Manter como está |
| [P2](#plan-progresso-conteiner-sem-limite) | Progresso gravado nos contêineres pode passar de 100 | Planejamento | Não | nenhuma | Corrigir só no TS (exceção aprovada) |
| [P3](#plan-acao-em-objetivo-cancelado) | Ação dentro de objetivo cancelado conta no progresso do plano | Planejamento | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [P4](#plan-acao-aninhada-dupla-contagem) | Ação dentro de ação é contada duas vezes no progresso *(novo)* | Planejamento | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [P5](#plan-acao-em-ramo-concluido) | Objetivo ou meta concluídos não valem 100 quando o plano tem ações *(novo)* | Planejamento | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [PM1](#perms-ordem-consultas-todos) | Permissões do "Meu espaço" dependem da ordem das consultas, e a tela grava o erro como revogação | Permissões | Sim | média | Corrigir já no PHP |
| [PM2](#perms-userswith-ignora-todos) | Lista de quem tem uma permissão do "Meu espaço" sai incompleta | Permissões | Não | nenhuma | Só documentar |
| [PM3](#perms-allowed-dois-nega) | Valor "2" numa permissão individual funciona como negação | Permissões | Improvável | nenhuma | Manter como está |
| [PM4](#perms-chaves-fora-do-catalogo) | Permissões fora do catálogo ("*", chaves removidas) contam | Permissões | Improvável | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [PM5](#perms-slug-outra-caixa) | Módulo gravado em maiúsculas ("RH"): uma negação assim não nega | Permissões | Improvável | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [PM6](#perms-negacao-outra-caixa-todos) | Negação com a chave em maiúsculas não vale no "Meu espaço" | Permissões | Improvável | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [PM7](#perms-admin-global-da-sessao) | Administrador rebaixado continua administrador até o próximo login | Permissões | Sim | média | Corrigir já no PHP |
| [PM8](#perms-effective-ignora-active) | Permissões de usuário inativo são calculadas como se ele estivesse ativo | Permissões | Não | nenhuma | Manter como está |
| [L1](#login-primeiro-acesso-oraculo) | Mensagem e limite de 3 da conta de primeiro acesso revelam que ela ainda usa a senha inicial | Login | Sim | média | Corrigir já no PHP |
| [L2](#login-desativado-confirma-senha) | "Usuário desativado" só aparece com a senha certa e a confirma | Login | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [L3](#login-sucesso-zera-falhas-do-ip) | Login certo apaga as falhas do IP, inclusive contra outras contas | Login | Sim | média | Corrigir já no PHP |
| [L4](#login-contadores-email-usuario-separados) | E-mail e usuário contam separado para a mesma conta (dobra os palpites) | Login | Sim | baixa | Corrigir já no PHP |
| [L5](#login-email-ou-usuario-sem-order-by) | E-mail de uma pessoa igual ao usuário de outra: o login casa com duas contas | Login | Sim | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [L6](#login-moodle-vincula-por-usuario-email) | Com o Moodle ligado, quem tem lá o mesmo usuário ou e-mail entra na conta local de outra pessoa | Login | Sim, se o login pelo Moodle estiver ligado | alta | Corrigir já no PHP |
| [L7](#login-troca-senha-sem-limite) | Troca de senha não limita palpites da senha atual | Login | Sim | média | Corrigir já no PHP |
| [L8](#login-ip-compartilhado-bloqueia-todos) | Cinco erros no IP do hospital bloqueiam o login de todos por 15 min *(novo)* | Login | Sim | média | Corrigir já no PHP |
| [L9](#login-chave-interna-2fa-no-campo-login) | Digitar "2fa:" mais o número de um usuário no login trava o 2º fator dele *(novo)* | Login | Sim | baixa | Corrigir já no PHP |
| [L10](#login-oraculo-tempo-existencia) | Tempo de resposta do login revela quais CPFs têm conta *(novo)* | Login | Sim | baixa | Corrigir já no PHP |

---

## 3. Análise por área

Em cada item:

- uma linha de resumo com o alcance, a severidade, a confiança, se é bug, a recomendação e o resultado da verificação;
- o que acontece, com exemplo;
- quem é afetado e como;
- por que é (ou não é) bug;
- as fontes;
- a recomendação;
- a correção proposta em diff, que **não foi aplicada**;
- quais casos do golden mudariam.

As referências "conferido por busca" indicam que a página oficial não abriu na rede desta sessão e que o trecho foi conferido pelo resultado de busca ou por um espelho.

### 3.1 Datas

As contas de data do legado usam o `strtotime`/`DateTime` do PHP. Em vez de recusar uma data impossível, ele a "conserta": 31/01 + 1 mês vira 03/03, e 30/02 vira 02/03. Os itens abaixo mostram onde isso aparece.

<a id="datas-estouro-mes-manutencao"></a>

#### D1 · Próxima manutenção preventiva pula um mês (31/01 mensal dá 03/03)

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `datas-estouro-mes-manutencao`*

**O que acontece.**

- Um plano de manutenção mensal com próxima data em 31/01/2027 passa para 03/03/2027 quando é executado, e daí para 03/04, 03/05 e assim por diante. Fevereiro fica sem OS.
- Outros exemplos:
  - mensal em 31/03/2027 dá 01/05 e pula abril;
  - trimestral em 30/11/2027 dá 01/03/2028;
  - anual em 29/02/2028 dá 01/03/2029.
- Anual em 31/01 não estoura: continua 31/01.
- Reproduzido com o código real. O bloco da ação "Executar" foi lido do próprio arquivo da página e rodado contra o banco: o 1º clique gravou 03/03/2027 e o 2º, 03/04/2027.

**Quem é afetado e como.**

- **Quem:** a manutenção e a engenharia clínica.
- **Quando acontece:** todo plano mensal com data no dia 29 (fora de ano bissexto), 30 ou 31 pula um mês de calendário uma vez e depois fica preso no dia 1, 2 ou 3. Nos planos trimestral, semestral e anual o deslocamento é de 1 a 3 dias.
- **Caminhos de entrada:**
  - o cron diário (`modules/manutencao/cron/run.php:115-143`);
  - o botão "Executar" da tela de planos (`modules/manutencao/pages/maintenance.php:62-90`);
  - a data nasce num campo de data obrigatório da tela;
  - a migração do legado copia a data como estava.
  - Não há API nem importação que grave esses planos.
- **Risco para o paciente:** não é direto. O intervalo em dias não passa de um mês longo (31 dias).
- **Prejuízo:**
  - o mês sem OS num controle mensal ou numa auditoria. A RDC 509/2021 exige plano de gerenciamento e rotinas registradas;
  - a data diferente da combinada com o setor.
- **É visível:** a tela mostra "Próxima manutenção: 2027-03-03".

**Por que é bug.** Não há intenção de pular o mês. A função veio pronta do sistema legado (commit `b6732fc`), sem comentário sobre fim de mês, e a tela chama a frequência de "Mensal". A verificação corrigiu uma afirmação da análise: o cron sempre partiu da data do dia; o commit `323bb89` só mudou a ordem das operações.

**Fontes.**

- [Manual do PHP, aritmética de datas](https://php.net/manual/en/datetime.examples-arithmetic.php): "January 31st + 1 month will result in March 2nd (leap year) or 3rd (normal year)". Conferido por busca.
- [MariaDB, ADD_MONTHS](https://mariadb.com/kb/en/add_months/): quando o mês de destino tem menos dias, fica o último dia do mês. Conferido no MariaDB 10.11 local: `DATE_ADD('2027-01-31', INTERVAL 1 MONTH)` dá 2027-02-28.
- [MySQL, bug 109941](https://bugs.mysql.com/bug.php?id=109941), fechado como comportamento esperado: "the day is adjusted to be the last day of the month". Conferido por busca.
- [Java, LocalDate.plusMonths](https://developer.android.com/reference/java/time/LocalDate) e [MDN, Temporal.PlainDate.add](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_objects/Temporal/PlainDate/add): a mesma regra do último dia.
- [RFC 7529, seção 4.1](https://www.rfc-editor.org/rfc/rfc7529.html), sobre datas inválidas em recorrências. Texto integral não aberto.
- [ANVISA, RDC 509/2021 (cópia do texto)](https://fitoterapiabrasil.com.br/sites/default/files/legislacao/rdc_509-2021.pdf), art. 5º: plano de gerenciamento e rotinas registradas. O artigo sobre manutenção preventiva não foi lido.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- O cron do PHP e a tela do TS gravam o mesmo campo, por isso a regra tem de ser a mesma nos dois.
- A regra certa é contar o mês de calendário e, quando o dia não existe, ficar no último dia do mês: 31/01 dá 28/02, depois 28/03. É a conta do próprio banco e das bibliotecas de data mais usadas.
- Efeito aceito: depois de fevereiro, um plano "fim de mês" fica no dia 28, porque não existe coluna para guardar o dia original.
- O risco de hoje é baixo e visível, e não justifica mexer no PHP antes do porte.
- **Diff descartado:** o diff original da análise tornava a função estrita, recusando data vazia ou relativa. A verificação mostrou que ele deixaria a verificação automática vermelha para sempre: 468 casos sumiriam do golden e 78 apareceriam com outro id, o que `excecoes.json` não consegue aprovar (ver [D12](#verificar-nao-aprova-troca-de-id)). O diff abaixo corrige só as datas no formato do banco (AAAA-MM-DD) e deixa o resto como está.
- **Como foi conferido:**
  - a conta corrigida foi comparada com `DATE_ADD` do MariaDB em todos os dias de 1900 a 2100, sem nenhuma diferença: 954.382 comparações para o PHP e 807.554 para o módulo TS;
  - no TS passaram o compilador (`tsc`), os testes (vitest, 33) e o eslint.

**Correção proposta (PHP).**

<details>
<summary>calcNextDate: meses de calendário presos ao último dia (32 linhas)</summary>

````diff
diff --git a/modules/manutencao/config.php b/modules/manutencao/config.php
index 8ed61cc..3c85b1c 100644
--- a/modules/manutencao/config.php
+++ b/modules/manutencao/config.php
@@ -492,8 +492,27 @@ function paginate(string $baseQuery, array $params, int $perPage = 20): array
     ];
 }
 
+/**
+ * Próxima data de um plano preventivo. Para data 'Y-m-d' de calendário (o que
+ * a coluna DATE e o date('Y-m-d') do cron entregam), meses são de CALENDÁRIO,
+ * presos ao último dia quando o dia não existe no destino: 31/01 mensal =
+ * 28/02 (o "+1 month" do DateTime dava 03/03 e o plano pulava fevereiro;
+ * 31/03 dava 01/05 e pulava abril). É a conta do DATE_ADD do MariaDB.
+ * Qualquer outra entrada (vazia, relativa, dd/mm, com hora, 0000-00-00) não
+ * chega aqui em produção e segue a conta antiga, de propósito: o golden de
+ * caracterização a registra e o porte em TypeScript a recusa.
+ */
 function calcNextDate(string $currentDate, string $frequency): string
 {
+    $meses = ['monthly' => 1, 'quarterly' => 3, 'semiannual' => 6, 'annual' => 12];
+    $iso = DateTimeImmutable::createFromFormat('!Y-m-d', $currentDate, new DateTimeZone('UTC'));
+    $ehDia = $iso && $iso->format('Y-m-d') === $currentDate && (int) $iso->format('Y') >= 1;
+    if ($ehDia && !in_array($frequency, ['daily', 'weekly', 'biweekly'], true)) {
+        $n    = $meses[$frequency] ?? 1; // fora do mapa: mensal, como antes
+        $alvo = $iso->modify('first day of this month')->modify("+{$n} months");
+        $dia  = min((int) $iso->format('j'), (int) $alvo->format('t'));
+        return $alvo->setDate((int) $alvo->format('Y'), (int) $alvo->format('n'), $dia)->format('Y-m-d');
+    }
     $map = [
         'daily'      => '+1 day',
         'weekly'     => '+1 week',
````

</details>

**Correção proposta (TS).** É o módulo de datas sem o `Date` do JavaScript, que tem o mesmo estouro. O diff também acrescenta o teste `datas.test.ts`.

<details>
<summary>webapp/packages/shared: datas.ts, index.ts e teste (160 linhas)</summary>

````diff
diff -ruN a/webapp/packages/shared/src/datas.ts b/webapp/packages/shared/src/datas.ts
--- /dev/null
+++ b/webapp/packages/shared/src/datas.ts
@@ -0,0 +1,105 @@
+/**
+ * Datas de calendário ('AAAA-MM-DD') sem o Date do JavaScript.
+ *
+ * O Date tem o mesmo estouro do strtotime do PHP (31/01 + 1 mês = 03/03) e
+ * aceita 2027-02-30 como 02/03; além disso mistura fuso. Aqui é só
+ * aritmética de inteiros:
+ *   - somarMeses: mês de calendário; se o dia não existe no mês de destino,
+ *     fica no ÚLTIMO dia dele (31/01 + 1 = 28/02; 29/02/2028 + 12 = 28/02/2029)
+ *     — a mesma conta do DATE_ADD(..., INTERVAL n MONTH) do MariaDB, conferida
+ *     contra ele dia a dia de 1899 a 2101;
+ *   - somarDias: dias exatos (algoritmo days_from_civil de H. Hinnant).
+ * Entrada que não é dia de calendário real (vazia, 0000-00-00, 2027-02-30,
+ * 01/02/2027, "now") é recusada: lerDataISO devolve null e as somas lançam.
+ */
+
+declare const marca: unique symbol;
+/** 'AAAA-MM-DD' já conferida por lerDataISO/exigirDataISO. */
+export type DataISO = string & { readonly [marca]: 'DataISO' };
+
+interface Civil {
+  ano: number;
+  mes: number;
+  dia: number;
+}
+
+const RE_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;
+
+export function bissexto(ano: number): boolean {
+  return ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0);
+}
+
+export function diasNoMes(ano: number, mes: number): number {
+  if (mes === 2) return bissexto(ano) ? 29 : 28;
+  return mes === 4 || mes === 6 || mes === 9 || mes === 11 ? 30 : 31;
+}
+
+function partes(texto: string): Civil | null {
+  const m = RE_DATA.exec(texto);
+  if (!m) return null;
+  const ano = Number(m[1]);
+  const mes = Number(m[2]);
+  const dia = Number(m[3]);
+  if (ano < 1 || mes < 1 || mes > 12 || dia < 1 || dia > diasNoMes(ano, mes)) return null;
+  return { ano, mes, dia };
+}
+
+function formatar({ ano, mes, dia }: Civil): DataISO {
+  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}` as DataISO;
+}
+
+/** A data, se for 'AAAA-MM-DD' de calendário real; senão null. */
+export function lerDataISO(texto: string): DataISO | null {
+  const p = partes(texto);
+  return p ? formatar(p) : null;
+}
+
+/** Como lerDataISO, mas lança: para dado que veio de coluna DATE e "não pode" ser inválido. */
+export function exigirDataISO(texto: string): DataISO {
+  const d = lerDataISO(texto);
+  if (d === null) throw new RangeError(`Data inválida: ${JSON.stringify(texto)}`);
+  return d;
+}
+
+/** Soma (ou subtrai) meses de calendário, presa ao último dia do mês de destino. */
+export function somarMeses(data: DataISO, meses: number): DataISO {
+  if (!Number.isSafeInteger(meses)) throw new RangeError(`Meses inválidos: ${meses}`);
+  const p = partes(data);
+  if (!p) throw new RangeError(`Data inválida: ${JSON.stringify(data)}`);
+  const total = p.ano * 12 + (p.mes - 1) + meses;
+  const ano = Math.floor(total / 12);
+  const mes = total - ano * 12 + 1;
+  if (ano < 1 || ano > 9999) throw new RangeError(`Fora do intervalo: ${data} ${meses >= 0 ? '+' : ''}${meses} meses`);
+  return formatar({ ano, mes, dia: Math.min(p.dia, diasNoMes(ano, mes)) });
+}
+
+function diasDesdeEpoca({ ano, mes, dia }: Civil): number {
+  const y = mes <= 2 ? ano - 1 : ano;
+  const era = Math.floor(y / 400);
+  const yoe = y - era * 400;
+  const doy = Math.floor((153 * (mes + (mes > 2 ? -3 : 9)) + 2) / 5) + dia - 1;
+  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
+  return era * 146097 + doe - 719468;
+}
+
+function civilDeDias(dias: number): Civil {
+  const z = dias + 719468;
+  const era = Math.floor(z / 146097);
+  const doe = z - era * 146097;
+  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
+  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
+  const mp = Math.floor((5 * doy + 2) / 153);
+  const dia = doy - Math.floor((153 * mp + 2) / 5) + 1;
+  const mes = mp + (mp < 10 ? 3 : -9);
+  return { ano: yoe + era * 400 + (mes <= 2 ? 1 : 0), mes, dia };
+}
+
+/** Soma (ou subtrai, com n negativo) dias exatos. */
+export function somarDias(data: DataISO, dias: number): DataISO {
+  if (!Number.isSafeInteger(dias)) throw new RangeError(`Dias inválidos: ${dias}`);
+  const p = partes(data);
+  if (!p) throw new RangeError(`Data inválida: ${JSON.stringify(data)}`);
+  const r = civilDeDias(diasDesdeEpoca(p) + dias);
+  if (r.ano < 1 || r.ano > 9999) throw new RangeError(`Fora do intervalo: ${data} ${dias} dias`);
+  return formatar(r);
+}
diff -ruN a/webapp/packages/shared/test/datas.test.ts b/webapp/packages/shared/test/datas.test.ts
--- /dev/null
+++ b/webapp/packages/shared/test/datas.test.ts
@@ -0,0 +1,40 @@
+import { describe, expect, it } from 'vitest';
+import { exigirDataISO, lerDataISO, somarDias, somarMeses } from '../src/datas';
+
+const d = (s: string) => exigirDataISO(s);
+
+describe('somarMeses (mês de calendário, preso ao último dia — DATE_ADD do MariaDB)', () => {
+  it('não transborda para o mês seguinte', () => {
+    expect(somarMeses(d('2027-01-31'), 1)).toBe('2027-02-28');
+    expect(somarMeses(d('2028-01-31'), 1)).toBe('2028-02-29');
+    expect(somarMeses(d('2027-03-31'), 1)).toBe('2027-04-30');
+    expect(somarMeses(d('2027-11-30'), 3)).toBe('2028-02-29');
+    expect(somarMeses(d('2027-08-31'), 6)).toBe('2028-02-29');
+    expect(somarMeses(d('2028-02-29'), 12)).toBe('2029-02-28');
+    expect(somarMeses(d('2024-02-29'), 120)).toBe('2034-02-28');
+  });
+  it('mantém o dia quando ele existe e aceita meses negativos', () => {
+    expect(somarMeses(d('2027-01-15'), 1)).toBe('2027-02-15');
+    expect(somarMeses(d('2027-12-31'), 1)).toBe('2028-01-31');
+    expect(somarMeses(d('2027-03-31'), -1)).toBe('2027-02-28');
+  });
+});
+
+describe('somarDias (dias exatos, sinal respeitado)', () => {
+  it('soma e subtrai', () => {
+    expect(somarDias(d('2027-01-31'), 30)).toBe('2027-03-02');
+    expect(somarDias(d('2027-01-31'), -1)).toBe('2027-01-30');
+    expect(somarDias(d('2028-02-28'), 1)).toBe('2028-02-29');
+    expect(somarDias(d('2027-12-31'), 1)).toBe('2028-01-01');
+  });
+});
+
+describe('lerDataISO recusa o que não é dia de calendário', () => {
+  it.each(['', 'now', '0000-00-00', '2027-02-30', '2027-13-01', '2027-1-5', '01/02/2027', '31/01/2027', '2027-01-31 10:00:00'])(
+    '%j',
+    (s) => {
+      expect(lerDataISO(s)).toBeNull();
+      expect(() => exigirDataISO(s)).toThrow(RangeError);
+    },
+  );
+});
--- a/webapp/packages/shared/src/index.ts
+++ b/webapp/packages/shared/src/index.ts
@@ -3,3 +3,4 @@
 export * from './esquemas';
 export * from './permissoes';
 export * from './intranet';
+export * from './datas';
````

</details>

**Casos do golden que mudariam.**

- Mudam exatamente 86 casos de `manutencao`, todos com o mesmo id, a mesma entrada e o mesmo "hoje", e todos para o último dia do mês:
  - `monthly`: 2027-01-29, 2027-01-30, 2027-01-31, 2027-03-31, 2027-05-31, 2027-08-31, 2027-10-31, 2028-01-30, 2028-01-31 e 2028-08-31;
  - `quarterly`: 2027-01-31, 2027-03-31, 2027-08-31, 2027-11-30, 2028-01-31 e 2028-08-31;
  - `semiannual`: 2026-12-31, 2027-03-31, 2027-05-31, 2027-08-31, 2027-10-31, 2027-12-31, 2028-08-31 e 2028-12-31;
  - `annual`: 2024-02-29 e 2028-02-29;
  - os mesmos 10 casos mensais em cada uma das 6 frequências fora do mapa.
- Exemplos:
  - `calcNextDate/monthly/2027-01-31` passa de 2027-03-03 para 2027-02-28;
  - `quarterly/2027-11-30` passa de 2028-03-01 para 2028-02-29;
  - `annual/2028-02-29` passa de 2029-03-01 para 2029-02-28.
- Registrar os 86 em `excecoes.json` como `bug_corrigido`, com a saída nova. O TS dá a mesma saída.
- Teste feito: um `excecoes.json` com estes 86 casos, os 79 de vacina ([D2](#datas-estouro-mes-vacina)) e os 16 de enfermagem ([D7](#adddays-data-invalida-silenciosa)) deixou o `verificar.php` dos 7 alvos aprovado ("181 divergência(s) aprovada(s)").

<a id="datas-estouro-mes-vacina"></a>

#### D2 · Validade de vacina passa do fim do mês (29/02 + 12 meses dá 01/03)

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `datas-estouro-mes-vacina`*

**O que acontece.**

- Exemplos da validade calculada:
  - dose aplicada em 31/08/2027 com reforço de 6 meses fica válida até 02/03/2028; o certo seria 29/02/2028;
  - 29/02/2028 com reforço de 12 meses dá 01/03/2029, em vez de 28/02/2029;
  - 31/01/2027 com reforço de 1 mês dá 03/03.
- Com o catálogo atual (influenza 12 meses, COVID-19 12, meningo ACWY 60, dT/dTpa 120), só doses aplicadas em 29/02 são afetadas, e a validade fica 1 dia maior.
- A verificação corrigiu o README: os casos `evaluate/*/ultima_dose_em_31_01_2027` não são afetados. Por exemplo, influenza aplicada em 31/01/2027 vale até 31/01/2028.

**Quem é afetado e como.**

- **Quem:** trabalhadores e RH.
- **Caminhos em que a validade é gravada:**
  - registro de dose pelo RH;
  - validação de comprovante;
  - envio pelo portal do funcionário (todos com campo de data).
- A ficha, o painel, o portal e o cron também recalculam a validade quando ela está vazia.
- Com reforço de 1, 3 ou 6 meses cadastrado pelo RH no catálogo, doses aplicadas nos dias 29 a 31 também são afetadas.
- **Impacto mínimo:**
  - o estouro sempre aumenta a validade, de 1 a 3 dias;
  - o alerta "vencendo" abre 60 ou 180 dias antes;
  - o comitê de vacinação dos EUA (ACIP) aceita 4 dias de tolerância na validação de doses.
- **Ponto de atenção:** a validade fica gravada no banco, então PHP e TS precisam calcular igual. As validades já gravadas com 01/03 não são recalculadas pela correção. Só mudam se o RH editar ou validar de novo, ou com um UPDATE pontual.

**Por que é bug.** A função nasceu no commit `dba1dee` usando `strtotime("+N months")`. O comentário da própria função diz "aplicação + booster_months", ou seja, meses de calendário.

**Fontes.**

- [Immunize.org, o que é um "mês" no espaçamento de vacinas](https://immunize.org/ask-experts/for-the-purpose-of-vaccine-spacing-what-constitutes-a-month-28-days-4-weeks-30-days-or-31-days): para intervalos de 4 meses ou mais, contam-se meses de calendário. Conferido por busca.
- [CDC, notas do calendário infantil e adolescente](https://www.cdc.gov/vaccines/hcp/imz-schedules/child-adolescent-notes.html): "Intervals of ≥4 months are determined by calendar months". Conferido por busca.
- [CDC/ACIP, intervalos entre imunobiológicos](https://www.cdc.gov/vaccines/hcp/acip-recs/general-recs/timing.html): tolerância de 4 dias, que não deve ser usada para agendar. Conferido por busca.
- [Ministério da Saúde, calendário técnico do adulto](https://www.gov.br/saude/pt-br/composicao/svsa/pni/calendario-tecnico/calendario-tecnico-nacional-de-vacinacao-adulto): dT com reforço a cada 10 anos. Conferido por busca.
- [Calendário vacinal dos profissionais de saúde, Prefeitura de São Paulo](https://prefeitura.sp.gov.br/documents/d/saude/calendario-vacinal-profissionais-de-saude-pdf): influenza, uma dose anual. Conferido por busca.
- [Calendário do trabalhador da saúde, SESA-ES (jul/2025)](https://saude.es.gov.br/Media/sesa/Imunização/Calendário%20Nacional%20de%20Vacinação%20do%20trabalhador%20da%20saúde%20-%20JULHO%202025.pdf): o trecho citado pela análise **não** apareceu no texto extraído. O reforço de 10 anos (5 anos em ferimento grave) foi confirmado no calendário da SES-MG.
- [NR-32 (Portaria MTE 485/2005)](https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/inspecao-do-trabalho/seguranca-e-saude-no-trabalho/sst-portarias/2005/portaria_485_aprova_nr_32.pdf), item 32.2.4.17: programa de imunização gratuito e registro. Confirmado só em fontes secundárias; o PDF oficial não abriu.

**Recomendação: corrigir nos dois sistemas quando a tela de vacinas migrar.**

- A regra é mês de calendário preso ao último dia. Quando o dia não existe, o último dia é o lado conservador, porque nunca dá validade maior que a regra.
- Não há urgência no PHP: a diferença é de até 3 dias, sempre para mais.
- **Cuidado no porte:** para que uma única saída esperada sirva ao PHP corrigido e ao TS, o TS deve devolver "sem data" (`[null, null]`) em `computeDates`, e `null` em `addDays`, quando a data não estiver no formato AAAA-MM-DD de calendário.
- O mesmo diff corrige [D6](#computedates-data-zero) e [D8](#adddays-dias-negativos-somam) no PHP.
- **Atenção:** este diff mexe nas mesmas linhas de `evaluate` que os diffs de vacinação [V3](#ultima-dose-sem-data) e [V1](#hepb-hpv-intervalo-3a-dose). Ver a [seção 6.3](#63-divergências-entre-as-análises).

**Correção proposta.**

<details>
<summary>Vaccine.php: meses de calendário e datas inválidas (97 linhas)</summary>

````diff
diff --git a/modules/rh/app/models/Vaccine.php b/modules/rh/app/models/Vaccine.php
index e163678..2b3e3f5 100644
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -111,21 +111,46 @@ class Vaccine extends Model
      * Validade de uma dose segundo o catálogo: só a dose que COMPLETA o
      * esquema (ou um reforço) ganha valid_until = aplicação + booster_months.
      * Doses intermediárias ganham o prazo da próxima dose (next_dose_days).
-     * Devolve [valid_until, next_due].
+     * Devolve [valid_until, next_due]. Data que não é 'Y-m-d' de calendário
+     * real (vazia, 0000-00-00, 2027-02-30) → [null, null].
      */
     public static function computeDates(array $vaccine, int $doseNumber, string $appliedAt): array
     {
-        $ts = strtotime($appliedAt);
-        if (!$ts) {
+        if (self::parseDate($appliedAt) === null) {
             return [null, null];
         }
         $total = max(1, (int) $vaccine['doses_total']);
         if ($doseNumber < $total) {
             $days = (int) ($vaccine['next_dose_days'] ?? 0);
-            return [null, $days > 0 ? date('Y-m-d', strtotime("+{$days} days", $ts)) : null];
+            return [null, $days > 0 ? self::addDays($appliedAt, $days) : null];
         }
         $months = (int) ($vaccine['booster_months'] ?? 0);
-        return [$months > 0 ? date('Y-m-d', strtotime("+{$months} months", $ts)) : null, null];
+        return [$months > 0 ? self::addMonths($appliedAt, $months) : null, null];
+    }
+
+    /** 'Y-m-d' de calendário real → data (meia-noite UTC); qualquer outra coisa → null. */
+    private static function parseDate(string $date): ?DateTimeImmutable
+    {
+        $d = DateTimeImmutable::createFromFormat('!Y-m-d', $date, new DateTimeZone('UTC'));
+        return ($d && $d->format('Y-m-d') === $date && (int) $d->format('Y') >= 1) ? $d : null;
+    }
+
+    /**
+     * Soma meses de CALENDÁRIO. Se o dia não existe no mês de destino, fica no
+     * último dia dele: 31/08 + 6 meses = 28/02 (29/02 em ano bissexto);
+     * 29/02/2028 + 12 meses = 28/02/2029. O "+N months" do strtotime
+     * transbordava para março e dava validade alguns dias MAIOR que a regra.
+     * É a mesma conta do DATE_ADD(..., INTERVAL N MONTH) do MariaDB.
+     */
+    public static function addMonths(string $date, int $months): ?string
+    {
+        $d = self::parseDate($date);
+        if ($d === null) {
+            return null;
+        }
+        $alvo = $d->modify('first day of this month')->modify(sprintf('%+d months', $months));
+        $dia = min((int) $d->format('j'), (int) $alvo->format('t'));
+        return $alvo->setDate((int) $alvo->format('Y'), (int) $alvo->format('n'), $dia)->format('Y-m-d');
     }
 
     /**
@@ -210,8 +235,12 @@ class Vaccine extends Model
         }
 
         $validUntil = $ultima['valid_until'] ?: null;
+        $dataInvalida = false;
         if ($validUntil === null && $months > 0 && !empty($ultima['applied_at'])) {
-            $validUntil = date('Y-m-d', strtotime("+{$months} months", (int) strtotime((string) $ultima['applied_at'])));
+            $validUntil = self::addMonths((string) $ultima['applied_at'], $months);
+            // 0000-00-00 (import/restauração antiga): não inventa validade e
+            // não dá "em dia" — continua vencida, como antes, até o RH corrigir.
+            $dataInvalida = $validUntil === null;
         }
         $out['valid_until'] = $validUntil;
         // Janela de "vencendo": 60 dias para vacinas anuais; 180 dias para
@@ -220,7 +249,10 @@ class Vaccine extends Model
         $janela = $months >= 60 ? self::ALERT_DAYS_LONG : self::ALERT_DAYS;
         $limiteAlerta = date('Y-m-d', strtotime('+' . $janela . ' days'));
         $out['alert_days'] = $janela;
-        if ($validUntil === null) {
+        if ($dataInvalida) {
+            $out['status'] = 'vencida';
+            $out['note'] = 'Data da última dose inválida: corrija o registro.';
+        } elseif ($validUntil === null) {
             $out['status'] = 'em_dia';
         } elseif ($validUntil < $hoje) {
             $out['status'] = 'vencida';
@@ -258,11 +290,11 @@ class Vaccine extends Model
         return $out;
     }
 
-    /** Soma dias a uma data Y-m-d. */
+    /** Soma dias a uma data Y-m-d de calendário real; qualquer outra coisa → null. */
     public static function addDays(string $date, int $days): ?string
     {
-        $ts = strtotime($date);
-        return $ts ? date('Y-m-d', strtotime("+{$days} days", $ts)) : null;
+        $d = self::parseDate($date);
+        return $d ? $d->modify(sprintf('%+d days', $days))->format('Y-m-d') : null;
     }
 
     /** Resumo (contagem por status) de uma avaliação. */
````

</details>

**Casos do golden que mudariam.**

- Mudam exatamente 79 casos de `vacina`, todos com o mesmo id:
  - 23 de `computeDates` por estouro, entre eles `reforco_1_meses/2027-01-31`, `reforco_6_meses/2027-08-31`, `reforco_12_meses/2028-02-29` e `reforco_120_meses/2024-02-29`;
  - 8 de `evaluate`: `{influenza,covid19,dt_dtpa,meningo_acwy}/ultima_dose_em_29_02_{2024,2028}`. Só a validade muda, de 01/03 para 28/02; nenhum status muda;
  - 30 de `computeDates` com data inválida (`0000-00-00`, `2027-02-30` e data com hora, 10 de cada), que passam a "sem data";
  - 8 de `addDays/*/2027-02-30`, que passam a `null`;
  - 10 de `addDays` com dias negativos, que passam a subtrair.
- Todos podem ser aprovados em `excecoes.json` como `bug_corrigido`. Isso foi testado.

<a id="calcnextdate-data-vazia-hoje"></a>

#### D3 · Próxima manutenção com data vazia parte de hoje

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir só no TS (exceção aprovada) · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `calcnextdate-data-vazia-hoje`*

**O que acontece.**

- O cálculo da próxima manutenção com a data vazia (ou "now", ou "today") parte da data de hoje.
- No golden, com o relógio em 31/01/2027, `calcNextDate/monthly/(vazia)@2027-01-31` dá 2027-03-03.
- Com `null`, dá erro de tipo.

**Quem é afetado.** Ninguém, hoje.

- A função só tem dois chamadores: o cron, que passa a data do dia, e o botão "Executar", que passa a data gravada no banco.
- A coluna de data nunca devolve texto vazio.
- A tela recusa a data vazia.
- O MariaDB em modo estrito também recusa (testado: erro 1292).
- Nenhuma API, importação, seed ou código TS chama a função.
- O caso real equivalente (data nula) é tratado em [D9](#executar-plano-os-orfa).

**Por que é bug.** É o PHP tratando texto vazio como "agora". Não houve intenção.

**Recomendação: corrigir só no TS, que deve recusar a data vazia.**

- **Não mexer no PHP:** se o PHP passar a dar erro nesses casos, eles deixam de depender de "hoje" e trocam de id no golden. São 468 casos que somem e 78 que aparecem, e `excecoes.json` não consegue aprovar isso (testado).
- O diff de [D1](#datas-estouro-mes-manutencao) deixa essas entradas exatamente como estão.
- **Nenhum diff.**

**Casos do golden que mudariam.**

- **No PHP:** nenhum (medido).
- **No TS:** os 468 casos `calcNextDate/<13 frequências>/{(vazia),now,today,tomorrow,ultimo_dia_do_mes,mais_um_mes}@<6 datas>` passam a erro.
  - Registrar em `excecoes.json` como `mudanca_de_regra`, sem `saida_esperada`. Assim a entrada só documenta: o PHP continua sendo comparado com o golden, e o comparador do TS não compara esses casos.
  - Uma entrada por id, gerada por script.
  - A verificação corrigiu a análise, que dizia que esses casos passariam a dar erro também no PHP.

<a id="calcnextdate-formato-barra"></a>

#### D4 · 01/02/2027 lido como 2 de janeiro; 31/01/2027 dá erro

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir só no TS (exceção aprovada) · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `calcnextdate-formato-barra`*

**O que acontece.**

- No cálculo da próxima manutenção:
  - "01/02/2027" é lido no formato americano (2 de janeiro) e o mensal dá 02/02/2027;
  - "31/01/2027" dá erro;
  - "31-01-2027", "2027/01/31", "20270131" e "2027-1-5" são aceitos.
- Casos no golden:
  - `calcNextDate/monthly/barra_ambigua` = 2027-02-02;
  - `barra_dia_mes` = erro;
  - `traco_dia_mes` = 2027-03-03.

**Quem é afetado.** Ninguém, hoje. Só chega à função o que está na coluna de data.

- Testado no MariaDB em modo estrito, que é o padrão e que o sistema não altera: "01/02/2027" e "31/01/2027" são recusados.
- Fora do modo estrito, o banco guardaria 0000-00-00, nunca o texto.
- Um envio de formulário forjado cai na mensagem de erro (ao criar o plano) ou em erro 500 (ao editar), e nada é gravado.

**Por que é bug.** É o leitor de datas do PHP, que interpreta a barra no formato americano. Não houve intenção.

**Fonte.** [Manual do PHP, aritmética de datas](https://php.net/manual/en/datetime.examples-arithmetic.php): datas são normalizadas em vez de recusadas. A referência original da análise (PHP bug #76848) não foi encontrada.

**Recomendação: corrigir só no TS, que aceita apenas AAAA-MM-DD.**

- **Não mexer no PHP:** com o diff estrito original, 130 destes casos mudariam no PHP para um valor diferente do que o TS daria, e cada caso só aceita uma saída esperada.
- **Nenhum diff.**

**Casos do golden que mudariam.**

- **No PHP:** nenhum.
- **No TS:** passam a erro 143 casos de formato fora de AAAA-MM-DD ou de dia inexistente, e 65 casos com hora ou fuso. Registrar como `mudanca_de_regra` sem `saida_esperada`, por script. Nos casos que já davam erro no PHP, só muda o tipo do erro.

<a id="calcnextdate-dia-inexistente"></a>

#### D5 · 30/02/2027 aceito no cálculo da manutenção (vira 02/03)

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir só no TS (exceção aprovada) · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `calcnextdate-dia-inexistente`*

**O que acontece.** "2027-02-30" vira 02/03 antes da soma, e o mensal dá 2027-04-02. "0000-00-00" dá -0001-12-30. Casos no golden: `calcNextDate/monthly/30_de_fevereiro` e `calcNextDate/monthly/data_zero`.

**Quem é afetado.** Ninguém, no caso de 30/02.

- A coluna de data recusa 2027-02-30 (testado).
- O campo de data da tela não gera dia inexistente.
- O cron usa a data do dia.
- Já 0000-00-00 é aceito pela coluna (testado). Só chega por migração do legado, SQL manual ou restauração, e o efeito real está em [D9](#executar-plano-os-orfa).

**Por que é bug.** O PHP normaliza a data inexistente. Não houve intenção.

**Recomendação: corrigir só no TS**, que recusa dia inexistente. O caso real (0000-00-00 no botão "Executar") é tratado pelo diff de [D9](#executar-plano-os-orfa). **Nenhum diff.**

**Casos do golden que mudariam.**

- **No PHP:** nenhum.
- **No TS:** `calcNextDate/<13>/30_de_fevereiro` e `calcNextDate/<13>/data_zero` (26 casos) passam a erro. Registrar como `mudanca_de_regra` sem `saida_esperada`.

<a id="computedates-data-zero"></a>

#### D6 · Data 0000-00-00 gera validade de vacina no ano zero

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `computedates-data-zero`*

**O que acontece.**

- Para uma dose com data 0000-00-00:
  - reforço de 1 mês dá validade -0001-12-30;
  - reforço de 12 meses dá 0000-11-30;
  - próxima dose em 30 dias dá -0001-12-30.
- A avaliação mostra "vencida", com validade 0000-11-30.
- O banco aceita 0000-11-30, mas recusa as datas negativas.

**Quem é afetado e como.**

- As telas não produzem essa data:
  - o filtro de datas do RH transforma "0000-00-00" em vazio ("Informe a data");
  - "00/00/0000" vira uma data negativa que o banco recusa, com erro 500 e nada gravado.
- A coluna aceita 0000-00-00 por SQL manual ou restauração. Não há migração do legado para vacinas.
- Se a data existir, a validação do comprovante grava a validade 0000-11-30.
- **Efeito:** pequeno e do lado seguro, porque o status sai "vencida". O problema é a data absurda na tela.
- **Atenção no porte:** devolver só "sem data" para data inválida faria a avaliação cair em "em dia", porque validade vazia quer dizer "sem reforço". O diff trata isso: marca "vencida", com uma nota.

**Por que é bug.** O código tem um `if (!$ts)` que mostra a intenção de recusar data inválida. Falhou porque o PHP devolve um número negativo para 0000-00-00, e não zero.

**Fonte.** [Manual do PHP, aritmética de datas](https://php.net/manual/en/datetime.examples-arithmetic.php): datas fora do calendário são normalizadas.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- É quase inalcançável e o efeito é seguro, então não há urgência.
- A correção já está no diff de [D2](#datas-estouro-mes-vacina): datas inválidas viram "sem data" no cálculo e "vencida, com nota" na avaliação.
- No TS, a avaliação nunca deve dar "em dia" para uma data de última dose inválida.

**Casos do golden que mudariam.**

- `computeDates/{reforco_1,3,6,12,60,120_meses, proxima_em_30,60,90,180_dias}/0000-00-00` (10 casos) passam a "sem data". Isso foi medido.
- Nenhum caso de `evaluate` do golden tem 0000-00-00. Vale acrescentar um caso desses numa próxima regeneração motivada por mudança de teste.

<a id="adddays-data-invalida-silenciosa"></a>

#### D7 · Soma de dias com data inválida devolve a própria entrada ou nada, sem aviso

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir só no TS (exceção aprovada) · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `adddays-data-invalida-silenciosa`*

**O que acontece.**

- A função que soma dias na CCIH (`enf_add_dias`) devolve a própria entrada quando a data é inválida:
  - "abc" + 30 dias dá "abc";
  - "" + 30 dias dá "".
- A função equivalente da vacina (`Vaccine::addDays`) devolve `null`.
- As duas aceitam "2027-02-30" (vira 2027-04-01) e "0000-00-00" (vira -0001-12-30).
- Na CCIH, uma data "abc" deixaria a cirurgia em "aguardando" para sempre.

**Quem é afetado.** Ninguém, hoje.

- A data da cirurgia é uma coluna de data obrigatória.
- A tela normaliza a data e a importação confere com `checkdate`.
- Só 0000-00-00, gravado por SQL manual, chega à função, e aí a cirurgia cai em "ligar" ou "vencido", que é o lado seguro.
- Na vacina, a função só é usada para a sorologia não reagente, com proteção para data vazia.
- **Risco de porte:** copiar o "devolve a entrada" pode deixar uma cirurgia "aguardando" para sempre. O paciente da vigilância pós-alta nunca seria ligado.

**Por que é bug.** A função nasceu com o módulo (commit `4f49891`). Devolver a entrada parece escolha para manter o tipo do retorno, sem pensar no efeito.

**Fontes.**

- [CDC/NHSN, perguntas frequentes sobre infecção de sítio cirúrgico](https://www.cdc.gov/nhsn/faqs/faq-ssi.html): o período de vigilância é definido pela categoria do procedimento, não pela presença de implante. Conferido por busca.
- [Manual de notificação de ISC, SMS Goiânia (2024)](https://saude.goiania.go.gov.br/wp-content/uploads/sites/3/2024/05/Manual___Serie_Assistencia_Segura___Notificacao_ISC_PDF__2_.pdf): 30 dias sem implante e 90 com implante. É o critério anterior.
- [ANVISA, Nota Técnica 03/2026](https://www.gov.br/anvisa/pt-br/centraisdeconteudo/publicacoes/servicosdesaude/notas-tecnicas/notas-tecnicas-vigentes/nota-tecnica-03-2026-criterios-de-iras-02-01-2026.pdf): revisa os critérios de ISC. O capítulo não foi lido.

**Recomendação: corrigir só no TS.** No TS, a soma de dias só aceita data válida, e a CCIH trata data inválida explicitamente: datas derivadas vazias, status "ligar" e um aviso.

- O diff abaixo para o PHP é **opcional** e barato. Ele troca "devolve a entrada" por "devolve vazio" e corrige o sinal dos dias ([D8](#adddays-dias-negativos-somam)).
- **Condição:** se for aplicado no PHP, o TS tem de devolver o mesmo vazio (`''`, e não `null`) para entrada inválida. Senão, uma única saída esperada não serve aos dois. Se o TS preferir `null`, não aplique esta parte no PHP.

````diff
diff --git a/modules/enfermagem/lib.php b/modules/enfermagem/lib.php
index 2b95eb0..ceb7b28 100644
--- a/modules/enfermagem/lib.php
+++ b/modules/enfermagem/lib.php
@@ -118,11 +118,21 @@ function enf_prazo_dias(bool $protese): int
     return $protese ? 90 : 30;
 }
 
-/** Soma dias a uma data 'Y-m-d'. */
+/**
+ * Soma dias a uma data 'Y-m-d' de calendário real. Data inválida (vazia,
+ * 0000-00-00, 2027-02-30, texto) devolve '' — e não a própria entrada: com
+ * '' toda comparação "hoje >= prazo" dá verdadeiro, então a cirurgia cai em
+ * "ligar"/"vencido" (o lado seguro); com a entrada de volta, um texto como
+ * 'abc' ficava "aguardando" para sempre. O sinal de $dias agora vale (o
+ * "+-1 days" de antes SOMAVA um dia).
+ */
 function enf_add_dias(string $data, int $dias): string
 {
-    $ts = strtotime($data);
-    return $ts ? date('Y-m-d', strtotime("+{$dias} days", $ts)) : $data;
+    $d = DateTimeImmutable::createFromFormat('!Y-m-d', $data, new DateTimeZone('UTC'));
+    if (!$d || $d->format('Y-m-d') !== $data || (int) $d->format('Y') < 1) {
+        return '';
+    }
+    return $d->modify(sprintf('%+d days', $dias))->format('Y-m-d');
 }
 
 /**
````

**Casos do golden que mudariam.**

- Com o diff de `lib.php`, mudam exatamente 16 casos de `enfermagem`:
  - `enf_add_dias/*/abc` (5) e `*/2027-02-30` (5) passam a vazio;
  - `enf_add_dias/-1/<5 datas>` passam a subtrair;
  - `enf_status/data_texto` passa de "aguardando" para "ligar".
- Com o diff de `Vaccine.php`, os 8 casos `addDays/*/2027-02-30` passam a `null`.

<a id="adddays-dias-negativos-somam"></a>

#### D8 · Somar dias negativos soma em vez de subtrair

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir só no TS (exceção aprovada) · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `adddays-dias-negativos-somam`*

**O que acontece.** Somar -1 dia a 31/01/2027 dá 01/02/2027, e somar -30 dá 02/03/2027. O texto "+-1 days" é lido pelo PHP como "+1". Vale para `Vaccine::addDays` e para `enf_add_dias`. Casos no golden: `addDays/-1/2027-01-31` = 2027-02-01 e `enf_add_dias/-1/2027-01-31` = 2027-02-01.

**Quem é afetado.** Ninguém, hoje. Todos os chamadores passam números positivos, que vêm de colunas sem sinal. É uma armadilha para o porte e para uso futuro: um "avisar 7 dias antes" com -7 daria 7 dias depois.

**Recomendação: corrigir só no TS**, onde a soma de dias respeita o sinal; isso tem teste e foi conferido com o banco. Os diffs de [D2](#datas-estouro-mes-vacina) e [D7](#adddays-data-invalida-silenciosa) corrigem também no PHP, se forem aplicados. **Nenhum diff próprio.**

**Casos do golden que mudariam.** `addDays/-1/*` e `addDays/-30/*` (10 casos) e `enf_add_dias/-1/*` (5 casos) passam a subtrair. Por exemplo, `addDays/-1/2027-01-31` passa de 2027-02-01 para 2027-01-30. Tipo `bug_corrigido`.

<a id="executar-plano-os-orfa"></a>

#### D9 · "Executar" plano sem data válida cria OS repetida e não avança o plano

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `executar-plano-os-orfa`*

**O que acontece.**

- Quando a próxima data do plano está vazia (nula) ou é 0000-00-00, o botão "Executar" cria a OS e não avança o plano. Cada clique cria mais uma OS.
- Com data nula, o usuário ainda vê um erro 500, depois de a OS já ter sido criada.
- Reproduzido com o bloco real da página contra o banco: o 1º clique deixou 1 OS e o 2º, 2 OS.

**Quem é afetado e como.**

- **Quem:** a manutenção. Ficam OS preventivas duplicadas e o plano parado. Com o erro 500, o usuário acha que nada aconteceu e tenta de novo.
- **De onde vem a data ruim:** criar e editar exigem data, então data nula ou 0000-00-00 só vêm da migração do legado (`sql/legacy-migration/manutencao.sql:161`), de SQL manual ou de restauração.
- O botão aparece para todo plano.
- O cron ignora planos sem data, mas trata 0000-00-00 normalmente e parte de hoje.

**Por que é bug.** A ordem "cria a OS e depois calcula" vem do legado (`b6732fc`) e não usa transação.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- Conferir a data e calcular a próxima **antes** de criar a OS, e criar a OS e avançar o plano numa transação só.
- A verificação trocou o diff da análise, que dependia da versão estrita do cálculo (descartada). O diff abaixo funciona com o cálculo atual ou com o corrigido.
- **Testado:**
  - com 0000-00-00 e com data nula, nenhuma OS é criada e aparece um aviso;
  - um plano em 31/01/2027 cria 1 OS e passa para 28/02 (já com a correção de [D1](#datas-estouro-mes-manutencao)).

<details>
<summary>maintenance.php: conferir a data antes de criar a OS, em transação (41 linhas)</summary>

````diff
diff --git a/modules/manutencao/pages/maintenance.php b/modules/manutencao/pages/maintenance.php
index 217d9a5..23056d3 100644
--- a/modules/manutencao/pages/maintenance.php
+++ b/modules/manutencao/pages/maintenance.php
@@ -72,6 +72,20 @@ if (manPostIsValid()) {
             $plan = $stmt->fetch();
 
             if ($plan) {
+                // Plano sem próxima data válida (NULL ou 0000-00-00, vindos da
+                // migração do legado ou de SQL manual): não cria OS. Antes a OS
+                // era criada e o plano não andava — cada clique criava mais uma
+                // (com NULL, ainda dava erro 500 depois de criar a OS).
+                $atual  = (string) ($plan['next_date'] ?? '');
+                $dAtual = DateTime::createFromFormat('!Y-m-d', $atual);
+                if (!$dAtual || $dAtual->format('Y-m-d') !== $atual || (int) $dAtual->format('Y') < 1) {
+                    flash('error', 'Este plano está sem uma próxima data válida. Edite o plano, informe a data e execute de novo.');
+                    redirect(url('maintenance'));
+                }
+                $nextDate = calcNextDate($atual, $plan['frequency']);
+
+                // OS e avanço do plano juntos: ou os dois, ou nenhum.
+                db()->beginTransaction();
                 // Criar OS automaticamente
                 $osNumber = generateOsNumber();
                 db()->prepare("
@@ -80,13 +94,14 @@ if (manPostIsValid()) {
                 ")->execute([$hid, $plan['equipment_id'], $osNumber, 'Manutenção: '.$plan['title'], $plan['description'], $_SESSION['user_id']]);
 
                 // Atualizar próxima data
-                $nextDate = calcNextDate($plan['next_date'], $plan['frequency']);
                 db()->prepare("UPDATE man_maintenance_plans SET last_executed = NOW(), next_date = ? WHERE id = ?")->execute([$nextDate, $id]);
+                db()->commit();
 
                 auditLog('execute', 'maintenance_plans', $id);
                 flash('success', "OS {$osNumber} criada! Próxima manutenção: {$nextDate}");
             }
         } catch (Exception $ex) {
+            if (db()->inTransaction()) { db()->rollBack(); }
             error_log('manutencao: ' . $ex->getMessage()); flash('error', 'Não foi possível concluir a operação. Tente novamente.');
         }
         redirect(url('maintenance'));
````

</details>

**Casos do golden que mudariam.** Nenhum: a tela não está no golden.

<a id="sanitize-date-ddmm-transborda"></a>

#### D10 · Filtro de datas do RH aceita 31/02/2027, 00/00/0000 e ano 0027

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `sanitize-date-ddmm-transborda`*

**O que acontece.**

- O filtro de datas do RH (`Sanitize::date`) converte datas impossíveis em outras datas:
  - "31/02/2027" vira 2027-03-03;
  - "00/00/0000" vira -0001-11-30;
  - "99/99/2027" vira 2035-06-07;
  - "1/2/27" vira 0027-02-01.
- No formato do campo de data, aceita "0027-01-31" e "1899-12-31".

**Quem é afetado e como.**

- É o filtro de data de todo o RH: 42 chamadas em 14 arquivos, inclusive as vacinas.
- O formato dd/mm só chega por envio montado à mão, o que é improvável.
- O ano 0027 chega pelo uso normal do Chrome ([D11](#ano-dois-digitos-0027)).
- **Efeitos:**
  - a data é trocada em silêncio;
  - "00/00/0000" gera erro 500;
  - com o ano 0027 numa vacina, a validade vai para 0028, o status vira "vencida" sem ser, e a dose vai para o começo da lista e deixa de ser a "última";
  - o mesmo vale em qualquer data do RH: vencimentos, férias, treinamentos.

**Por que é bug.** A intenção era aceitar o formato brasileiro digitado. A função do PHP usada normaliza a data em vez de recusar, e não há limite de ano.

**Recomendação: corrigir já no PHP.**

- São poucas linhas, sem efeito no golden, e fecham em todo o RH um caminho alcançável hoje.
- A verificação estendeu o diff da análise, que só tratava o formato dd/mm. Agora as duas formas exigem dia de calendário real e ano a partir de 1900.
- Nenhuma data legítima do RH (nascimento, admissão, vacina) é anterior a 1900.
- Testado antes e depois com 20 entradas.
- No TS, aplicar o mesmo limite de ano para dados digitados.

````diff
diff --git a/modules/rh/app/helpers/Sanitize.php b/modules/rh/app/helpers/Sanitize.php
index 12af992..851c6d8 100644
--- a/modules/rh/app/helpers/Sanitize.php
+++ b/modules/rh/app/helpers/Sanitize.php
@@ -117,10 +117,17 @@ class Sanitize
     public static function date(?string $value): ?string
     {
         if (empty($value)) return null;
-        $d = \DateTime::createFromFormat('Y-m-d', $value);
-        if ($d && $d->format('Y-m-d') === $value) return $value;
-        $d = \DateTime::createFromFormat('d/m/Y', $value);
-        if ($d) return $d->format('Y-m-d');
+        // Só dia de calendário real e ano plausível (1900 em diante). O
+        // createFromFormat('d/m/Y') sozinho aceitava 31/02/2027 (virava 03/03),
+        // 00/00/0000 e 99/99/2027; e o campo type="date" do Chrome manda
+        // 0027-01-31 quando a pessoa digita o ano com 2 dígitos (31/01/27).
+        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $m)
+            || preg_match('#^(\d{1,2})/(\d{1,2})/(\d{4})$#', $value, $m)) {
+            [$a, $mes, $dia] = strlen($m[1]) === 4 ? [(int) $m[1], (int) $m[2], (int) $m[3]] : [(int) $m[3], (int) $m[2], (int) $m[1]];
+            if ($a >= 1900 && checkdate($mes, $dia, $a)) {
+                return sprintf('%04d-%02d-%02d', $a, $mes, $dia);
+            }
+        }
         return null;
     }
 
````

**Casos do golden que mudariam.** Nenhum: o filtro não está no golden.

<a id="ano-dois-digitos-0027"></a>

#### D11 · Ano digitado com 2 dígitos vira ano 0027 e o servidor aceita

**Alcança produção:** sim · **Severidade:** média · **Confiança:** média · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `ano-dois-digitos-0027`*

**O que acontece.**

- Testado no Google Chrome 158 em português, num campo de data igual ao da tela de vacinas:
  - digitar "31/01/27" (ou "310127") e sair do campo dá 0027-01-31, e o navegador considera a data válida;
  - "150326" dá 0026-03-15.
- O servidor aceita essas datas:
  - no filtro do RH;
  - na vacina (validade 0028-01-31);
  - no cadastro de cirurgia da CCIH;
  - no plano de manutenção (próxima data 0027-03-03);
  - e o banco grava 0027-01-31.

**Quem é afetado e como.**

- Há 52 campos de data nas telas de RH, CCIH e manutenção, e só 2 têm limite mínimo.
- **CCIH (o mais sério):**
  - a cirurgia some do indicador do mês, porque o indicador filtra pelo mês da data da cirurgia;
  - ela aparece como "ligar" já no dia do cadastro;
  - uma ligação feita cedo registra o questionário de 30 dias antes da hora e encerra o contato, perdendo sinais de infecção que surgem depois.
- **Vacina:** aplicação em 0027 e validade em 0028. O status "vencida" sem ser é o lado seguro, mas a dose vai para o começo da lista e deixa de ser a "última".
- **Manutenção:** o cron vê a próxima data no passado e gera a OS no mesmo dia, deslocando o cronograma.
- **Frequência:** depende do hábito de digitar o ano com 2 dígitos. É desconhecida, mas plausível.

**Por que é bug.** As telas confiaram no campo de data do navegador, e o servidor só confere o formato, quando confere.

**Recomendação: corrigir já no PHP.**

- Exigir ano a partir de 1900 no servidor:
  - na CCIH, com o diff de [C13](#enf-editar-data-strtotime) ou o de [C12](#enf-datas-ano-digitado-errado) (ver a divergência na [seção 6.3](#63-divergências-entre-as-análises));
  - no RH, com o diff de [D10](#sanitize-date-ddmm-transborda);
  - na manutenção, com o diff abaixo. Ele aceita de 1900 a 2100 e também evita o erro 500 ao editar com uma data forjada.
- Pôr `min="1900-01-01"` nos campos, para o navegador avisar na hora.
- Antes de corrigir, rodar em produção as três consultas da [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura).
- No TS, validar no servidor e nunca confiar só no campo do navegador.
- A confiança é média só porque a frequência é desconhecida.

<details>
<summary>maintenance.php: próxima data entre 1900 e 2100 (60 linhas)</summary>

````diff
diff --git a/modules/manutencao/pages/maintenance.php b/modules/manutencao/pages/maintenance.php
index 217d9a5..b81ceaf 100644
--- a/modules/manutencao/pages/maintenance.php
+++ b/modules/manutencao/pages/maintenance.php
@@ -8,6 +8,19 @@ requireModule("maintenance");
 $hid    = hospitalId();
 $action = $_GET['action'] ?? 'list';
 
+/**
+ * Próxima data de plano: só AAAA-MM-DD de calendário real, ano 1900 a 2100.
+ * O campo é type="date", mas o Chrome manda 0027-01-31 quando a pessoa digita
+ * o ano com 2 dígitos — e o cron geraria a OS no mesmo dia.
+ */
+if (!function_exists('manDataValida')) {
+    function manDataValida(string $d): bool
+    {
+        return preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $d, $m) === 1
+            && (int) $m[1] >= 1900 && (int) $m[1] <= 2100 && checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
+    }
+}
+
 // ============================================================
 // PROCESSAR POST
 // ============================================================
@@ -24,6 +37,8 @@ if (manPostIsValid()) {
 
         if ($title === '' || $equipmentId < 1 || $nextDate === '') {
             flash('error', 'Título, equipamento e próxima data são obrigatórios.');
+        } elseif (!manDataValida($nextDate)) {
+            flash('error', 'Próxima data inválida. Confira o dia e o ano (4 dígitos).');
         } else {
             try {
                 db()->prepare("
@@ -50,6 +65,8 @@ if (manPostIsValid()) {
 
         if ($title === '' || $nextDate === '') {
             flash('error', 'Título e próxima data são obrigatórios.');
+        } elseif (!manDataValida($nextDate)) {
+            flash('error', 'Próxima data inválida. Confira o dia e o ano (4 dígitos).');
         } else {
             db()->prepare("
                 UPDATE man_maintenance_plans SET title=?, description=?, frequency=?, next_date=?, status=?
@@ -276,7 +293,7 @@ ob_start();
                         </div>
                         <div class="col-md-6">
                             <label class="form-label required">Próxima Data</label>
-                            <input type="date" name="next_date" class="form-control" required>
+                            <input type="date" name="next_date" class="form-control" min="1900-01-01" max="2100-12-31" required>
                         </div>
                         <div class="col-12">
                             <label class="form-label">Descrição</label>
@@ -325,7 +342,7 @@ ob_start();
                         </div>
                         <div class="col-md-4">
                             <label class="form-label required">Próxima Data</label>
-                            <input type="date" name="next_date" class="form-control" value="<?php echo e($p['next_date']); ?>" required>
+                            <input type="date" name="next_date" class="form-control" min="1900-01-01" max="2100-12-31" value="<?php echo e($p['next_date']); ?>" required>
                         </div>
                         <div class="col-md-4">
                             <label class="form-label">Status</label>
````

</details>

**Casos do golden que mudariam.** Nenhum. Este diff aplica sozinho e junto com o de [D9](#executar-plano-os-orfa) (testado).

<a id="verificar-nao-aprova-troca-de-id"></a>

#### D12 · excecoes.json não aprova correção que muda o id do caso no teste

**Alcança produção:** sim (no processo de teste, não na produção) · **Severidade:** baixa · **Confiança:** alta · **É bug?** discutível · **Recomendação:** só documentar · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `verificar-nao-aprova-troca-de-id`*

**O que acontece.**

- O teste aplicou o diff estrito original do cálculo de manutenção e gerou um `excecoes.json` com as 402 saídas novas.
- Mesmo assim, `verificar.php` acusou 547 divergências impossíveis de aprovar:
  - o cabeçalho mudou ("casos: golden=1040 agora=650");
  - 468 casos "sumiram";
  - 78 casos "novos" apareceram.
- O motivo: `verificar.php` (linhas 227-257) só aceita exceção para um caso que "mudou" com a mesma entrada e o mesmo "hoje".

**Quem é afetado.** O processo de teste, não a produção. Qualquer correção no legado que faça um caso deixar de depender do relógio, ou passar a depender, troca o id do caso no golden. Aí a correção aprovada deixaria a verificação vermelha para sempre, e o README proíbe regenerar o golden para mudança do legado. A vacinação tem um caso parecido: uma correção que muda a **entrada** dos casos ([V1](#hepb-hpv-intervalo-3a-dose)).

**Recomendação: só documentar.**

- Escrever no README que uma correção deve preservar a dependência de "hoje" dos casos existentes, como faz o diff corrigido de [D1](#datas-estouro-mes-manutencao).
- Quando isso não for possível, o dono aprova a regeneração daquele alvo no mesmo PR.
- Alternativa técnica: permitir em `excecoes.json` uma entrada que cubra um grupo de ids (por exemplo, prefixo + "@*").
- Para o grupo de datas, com os diffs corrigidos, nada disso é necessário.

**Casos do golden que mudariam.** Nenhum.

### 3.2 Vacinação

As regras ficam em `Vaccine::evaluate` e `Vaccine::computeDates` (`modules/rh/app/models/Vaccine.php`). O catálogo de vacinas é o do seed real (`sql/modules/rh.sql`).

<a id="hepb-hpv-intervalo-3a-dose"></a>

#### V1 · Hepatite B e HPV: 3ª dose cobrada cedo demais

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `hepb-hpv-intervalo-3a-dose`*

**O que acontece.**

- Cada vacina tem um único prazo para "próxima dose" (`next_dose_days`), que vale para todas as doses. Na hepatite B ele é de 30 dias, e por isso a 3ª dose é cobrada 30 dias depois da 2ª.
- Exemplo reproduzido com o código e o catálogo reais, com o relógio em 31/01/2027: 1ª dose em 12/11/2026 e 2ª em 11/01/2027 dão "próxima dose: 10/02/2027".
- No fluxo típico (1ª dose em 01/11 e 2ª em 01/12), a 3ª dose é cobrada em 31/12, 60 dias depois da 1ª.
- No HPV, a 3ª dose é cobrada 60 dias depois da 2ª.
- Se a 3ª dose for aplicada na data sugerida, o sistema passa a mostrar "em dia 3/3".
- O próprio catálogo descreve o esquema certo: "3ª ≥ 2 meses após a 2ª e ≥ 4 meses após a 1ª". Esse texto aparece na mesma linha da tela, ao lado da data errada, então a tela se contradiz.
- Casos no golden: `evaluate/hepatite_b/faltando_uma_dose@2027-01-31` (próxima dose 10/02/2027) e `evaluate/hpv/faltando_uma_dose@2027-01-31` (12/03/2027).

**Quem é afetado e como.**

- **Quem:** todo funcionário que faz o esquema de hepatite B, que é obrigatória para todos. O HPV só aparece para quem tem a vacina registrada.
- **Saúde do trabalhador:** seguir a data mostrada põe a 3ª dose de hepatite B uns 60 dias depois da 1ª. O mínimo é de 8 semanas após a 2ª e 16 semanas (4 meses) após a 1ª. Essa dose não vale e precisa ser repetida.
- Depois dela, o sistema mostra "Em dia", porque não confere intervalo nem exige anti-HBs.
- **O que atenua:**
  - o texto do esquema aparece ao lado da data;
  - o vacinador costuma aprazar a próxima dose no cartão;
  - as solicitações de vacina não usam essa data;
  - o HPV não é vacina ocupacional e não gera alerta.

**Por que é bug.** O catálogo descreve o esquema certo, e o prazo único vem do commit `dba1dee` (06/10/2026). Não há indício de intenção.

**Fontes.**

- [SMS Porto Alegre, nota técnica sobre hepatite B e anti-HBs](https://prefeitura.poa.br/sites/default/files/usu_doc/hotsites/sms/vigilancia-em-saude/31080211-nota-vacina-hepatite-b-e-antihbs%20(1).pdf): "programar a terceira dose para 6 meses após a primeira dose, mantendo o intervalo de pelo menos 8 semanas entre a segunda e a terceira dose". Conferido pelo resumo da busca.
- [SMS Porto Alegre, capacitação sobre hepatite B](https://prefeitura.poa.br/sites/default/files/usu_doc/hotsites/sms/vigilancia-em-saude/Hepatite%20B%20-%20Capacita%C3%A7%C3%A3o%20on%20line.pdf): intervalos mínimos de 1 mês (1ª-2ª), 2 meses (2ª-3ª) e 4 meses (1ª-3ª). Conferido por busca.
- [Prefeitura de São Paulo, calendário do adulto](https://www.prefeitura.sp.gov.br/cidade/secretarias/upload/saude/Calendario%20Vacinal_Adulto_19_10.pdf): a 3ª dose pode vir 2 meses após a 2ª, desde que tenham passado ao menos 4 meses desde a 1ª. Conferido por busca.
- [CDC, esquema do HPV](https://www.cdc.gov/hpv/hcp/schedules-recommendations.html): mínimos de 4 semanas (1ª-2ª), 12 semanas (2ª-3ª) e 5 meses (1ª-3ª). Conferido por busca.
- [CDC, intervalos entre imunobiológicos](https://www.cdc.gov/vaccines/hcp/imz-best-practices/timing-spacing-immunobiologics.html): uma dose dada 5 dias ou mais antes do intervalo mínimo não vale e deve ser repetida. Conferido por busca.
- Não confirmados: o [guia de anti-HBs da USP](https://sites.usp.br/guiacseb/wp-content/uploads/sites/943/2023/09/Doc-tecnico_anti_HBs_vacinacao-31_08_2023-002.pdf), que não abriu, e o [guia rápido da SBIm](https://sbim.org.br/images/guia-rapido-sbim-idadesminimas-intervalosminimos-recuperacao.pdf.pdf_2026-03-11.pdf), em que nenhum trecho com os números foi recuperado.

**Recomendação: corrigir já, em dois passos.**

**Passo 1, hoje, sem implantar nada.** A CCIH ou o RH deixa em branco o campo "Próxima dose (dias)" da hepatite B e do HPV no catálogo.

- A data errada some e fica o texto do esquema.
- O preço é perder também a data da 2ª dose.
- Isso foi reproduzido: com o campo em branco, a vacina fica "incompleta" sem data de próxima dose, depois da 1ª e da 2ª dose.

**Passo 2, a correção no código (diff abaixo).** Cada vacina passa a ter um calendário por dose, configurável no catálogo:

| Vacina | Dias da aplicação desde a 1ª dose | Mínimo entre doses | Mínimo desde a 1ª dose |
|---|---|---|---|
| Hepatite B | 0, 30 e 180 | 28 e 56 | 28 e 112 |
| HPV | 0, 60 e 180 | 28 e 84 | 28 e 150 |

- O diff aplica, passa na checagem do PHP, e a migração 022 roda pelo executor real de migrações e pode ser repetida sem erro.
- **Ressalvas:**
  - **(a) Mínimos:** os valores mínimos (28, 56 e 112 dias) seguem a contagem em semanas do CDC. Os materiais brasileiros falam em 1, 2 e 4 meses (cerca de 30, 60 e 120 dias). Isso não muda a data de alerta, que é dominada pelos 6 meses após a 1ª dose, mas o dono deve escolher.
  - **(b) Ordem da migração:** se alguém rodar `sql/modules/rh.sql` num banco já existente antes da migração 022, as atualizações falham com "coluna desconhecida". Isso foi concluído pela leitura do código, sem executar.
  - **(c) Golden:** para o golden enxergar a correção, o alvo de teste precisa ler as colunas novas. Isso muda a **entrada** de 1.992 casos, e `excecoes.json` não cobre mudança de entrada. O golden de vacina teria de ser regenerado, com aprovação do dono.
- **Alternativa** que não mexe na entrada do golden: deixar o calendário por dose fixo no código PHP, por vacina. O preço é a CCIH não poder configurá-lo.
- O número de migração 022 também é usado por uma proposta de permissões (ver a [seção 6.3](#63-divergências-entre-as-análises)).

<details>
<summary>Calendário por dose (controller, modelo, catálogo, migração 022, rh.sql) (160 linhas)</summary>

````diff
--- a/modules/rh/app/controllers/VaccineController.php
+++ b/modules/rh/app/controllers/VaccineController.php
@@ -333,6 +333,10 @@
             'doses_total' => max(1, min(10, Sanitize::int($_POST['doses_total'] ?? 1))),
             'schedule' => mb_substr(trim((string) ($_POST['schedule'] ?? '')), 0, 200) ?: null,
             'next_dose_days' => Sanitize::int($_POST['next_dose_days'] ?? 0) ?: null,
+            // "0,30,180" — só dígitos e vírgulas; qualquer outra coisa vira NULL (prazo único).
+            'dose_schedule_days' => preg_match('/^\d{1,4}(,\d{1,4})*$/', $s = preg_replace('/\s+/', '', (string) ($_POST['dose_schedule_days'] ?? ''))) ? $s : null,
+            'dose_min_gap_days'  => preg_match('/^\d{1,4}(,\d{1,4})*$/', $s = preg_replace('/\s+/', '', (string) ($_POST['dose_min_gap_days'] ?? ''))) ? $s : null,
+            'dose_min_from_first_days' => preg_match('/^\d{1,4}(,\d{1,4})*$/', $s = preg_replace('/\s+/', '', (string) ($_POST['dose_min_from_first_days'] ?? ''))) ? $s : null,
             'booster_months' => Sanitize::int($_POST['booster_months'] ?? 0) ?: null,
             'validity_rule' => mb_substr(trim((string) ($_POST['validity_rule'] ?? '')), 0, 255) ?: null,
             'serology' => mb_substr(trim((string) ($_POST['serology'] ?? '')), 0, 120) ?: null,
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -21,7 +21,7 @@
 {
     protected static string $table = 'rh_vaccines';
     protected static array $fillable = ['key','name','category','target','doses_total','schedule','next_dose_days',
-        'booster_months','validity_rule','serology','applies_to_all','notes','sources','active','sort_order'];
+        'dose_schedule_days','dose_min_gap_days','dose_min_from_first_days','booster_months','validity_rule','serology','applies_to_all','notes','sources','active','sort_order'];
 
     public const ALERT_DAYS = 60;
     public const ALERT_DAYS_LONG = 180;
@@ -197,7 +197,7 @@
         if (!$completa && $months === 0) {
             $out['status'] = 'incompleta';
             [, $next] = self::computeDates($vaccine, (int) ($ultima['dose_number'] ?: count($doses)), (string) $ultima['applied_at']);
-            $out['next_due'] = $next;
+            $out['next_due'] = self::scheduledNextDue($vaccine, $doses) ?? $next;
             return $out;
         }
         if (!$completa && $months > 0 && count($doses) < $total) {
@@ -205,7 +205,7 @@
             // ainda incompleto.
             $out['status'] = 'incompleta';
             [, $next] = self::computeDates($vaccine, count($doses), (string) $ultima['applied_at']);
-            $out['next_due'] = $next;
+            $out['next_due'] = self::scheduledNextDue($vaccine, $doses) ?? $next;
             return $out;
         }
 
@@ -258,6 +258,56 @@
         return $out;
     }
 
+    /**
+     * Próxima dose pelo CALENDÁRIO DA VACINA, quando o catálogo o tem.
+     *
+     * Um prazo único (next_dose_days) não descreve esquemas de intervalos
+     * desiguais: hepatite B é 0-1-6 meses e HPV a partir de 15 anos é 0, 1–2 e
+     * 6 meses. Três listas por dose (a 1ª posição é a 1ª dose):
+     *   dose_schedule_days        dia RECOMENDADO, contado da 1ª dose (0,30,180)
+     *   dose_min_gap_days         intervalo MÍNIMO desde a dose anterior (0,28,56)
+     *   dose_min_from_first_days  intervalo MÍNIMO desde a 1ª dose (0,28,112)
+     * A próxima dose vence na data recomendada, mas nunca antes de nenhum dos
+     * dois mínimos (quem atrasou a 2ª não é chamado cedo demais para a 3ª).
+     * Conta as doses registradas, não o número digitado. $invalidas são doses
+     * aplicadas antes do mínimo: não contam, mas a repetição também respeita
+     * o intervalo mínimo desde elas. Sem as colunas devolve null e vale o
+     * prazo único (comportamento antigo).
+     */
+    public static function scheduledNextDue(array $vaccine, array $doses, array $invalidas = []): ?string
+    {
+        $plano = self::dayList($vaccine['dose_schedule_days'] ?? null);
+        $n = count($doses);
+        if ($plano === null || $n === 0 || !isset($plano[$n])) {
+            return null;
+        }
+        $datas = array_values(array_filter(array_map(fn ($d) => (string) ($d['applied_at'] ?? ''), $doses)));
+        if ($datas === []) {
+            return null;
+        }
+        sort($datas);
+        $primeira = $datas[0];
+        $todas = array_merge($datas, array_filter(array_map(fn ($d) => (string) ($d['applied_at'] ?? ''), $invalidas)));
+        $anterior = max($todas);
+        $gap    = self::dayList($vaccine['dose_min_gap_days'] ?? null) ?? [];
+        $desde1 = self::dayList($vaccine['dose_min_from_first_days'] ?? null) ?? [];
+        $candidatas = array_filter([
+            self::addDays($primeira, $plano[$n] - $plano[0]), // recomendada
+            self::addDays($anterior, $gap[$n] ?? 0),           // mínimo desde a anterior
+            self::addDays($primeira, $desde1[$n] ?? 0),        // mínimo desde a 1ª
+        ]);
+        return $candidatas ? max($candidatas) : null;
+    }
+
+    /** "0,30,180" → [0, 30, 180]; vazio ou fora do formato → null. */
+    private static function dayList(mixed $csv): ?array
+    {
+        if (!is_string($csv) || !preg_match('/^\s*\d{1,4}(\s*,\s*\d{1,4})*\s*$/', $csv)) {
+            return null;
+        }
+        return array_map('intval', explode(',', $csv));
+    }
+
     /** Soma dias a uma data Y-m-d. */
     public static function addDays(string $date, int $days): ?string
     {
--- a/modules/rh/app/views/vaccines/catalog.php
+++ b/modules/rh/app/views/vaccines/catalog.php
@@ -37,6 +37,9 @@
                     <div class="row g-2">
                         <div class="col-6 mb-2"><label class="form-label small">Próxima dose (dias)</label><input type="number" name="next_dose_days" class="form-control form-control-sm" min="0" value="<?= (int) ($v['next_dose_days'] ?? 0) ?: '' ?>"></div>
                         <div class="col-6 mb-2"><label class="form-label small">Reforço / validade (meses)</label><input type="number" name="booster_months" class="form-control form-control-sm" min="0" value="<?= (int) ($v['booster_months'] ?? 0) ?: '' ?>" placeholder="vazio = sem reforço"></div>
+                        <div class="col-6 mb-2"><label class="form-label small">Dia de cada dose, desde a 1ª</label><input name="dose_schedule_days" class="form-control form-control-sm" maxlength="100" pattern="[0-9, ]*" value="<?= Sanitize::e($v['dose_schedule_days'] ?? '') ?>" placeholder="ex.: 0,30,180 (vazio = prazo único)"></div>
+                        <div class="col-6 mb-2"><label class="form-label small">Intervalo mínimo desde a anterior (dias)</label><input name="dose_min_gap_days" class="form-control form-control-sm" maxlength="100" pattern="[0-9, ]*" value="<?= Sanitize::e($v['dose_min_gap_days'] ?? '') ?>" placeholder="ex.: 0,28,56"></div>
+                        <div class="col-6 mb-2"><label class="form-label small">Intervalo mínimo desde a 1ª (dias)</label><input name="dose_min_from_first_days" class="form-control form-control-sm" maxlength="100" pattern="[0-9, ]*" value="<?= Sanitize::e($v['dose_min_from_first_days'] ?? '') ?>" placeholder="ex.: 0,28,112"></div>
                     </div>
                     <div class="mb-2"><label class="form-label small">Regra de validade (texto)</label><input name="validity_rule" class="form-control form-control-sm" maxlength="255" value="<?= Sanitize::e($v['validity_rule'] ?? '') ?>"></div>
                     <div class="mb-2"><label class="form-label small">Sorologia associada</label><input name="serology" class="form-control form-control-sm" maxlength="120" value="<?= Sanitize::e($v['serology'] ?? '') ?>" placeholder="ex.: Anti-HBs"></div>
--- /dev/null
+++ b/sql/migrations/022_rh_vacinas_intervalos.sql
@@ -0,0 +1,21 @@
+-- ============================================================================
+--  022 — RH/Vacinas: calendário por dose (intervalos desiguais)
+--
+--  Um prazo único (next_dose_days) não descreve esquemas como hepatite B
+--  (0-1-6 meses) e HPV a partir de 15 anos (0, 1–2 e 6 meses): a 3ª dose era
+--  cobrada 30/60 dias depois da 2ª, antes do intervalo mínimo.
+--    dose_schedule_days        dia RECOMENDADO de cada dose, contado da 1ª
+--    dose_min_gap_days         intervalo MÍNIMO desde a dose anterior
+--    dose_min_from_first_days  intervalo MÍNIMO desde a 1ª dose
+--  Hepatite B: 4 semanas entre 1ª e 2ª; 3ª ≥ 8 semanas após a 2ª e ≥ 16
+--  semanas após a 1ª (PNI/MS). HPV 3 doses: 4 semanas; 12 semanas; 5 meses.
+--  Só preenche linhas que ainda têm o valor do seed (não sobrescreve ajuste
+--  feito pela CCIH/RH). Idempotente (o runner tolera "coluna já existe").
+-- ============================================================================
+ALTER TABLE rh_vaccines ADD COLUMN dose_schedule_days VARCHAR(100) NULL COMMENT 'dia recomendado de cada dose contado da 1ª (ex.: 0,30,180)' AFTER next_dose_days;
+ALTER TABLE rh_vaccines ADD COLUMN dose_min_gap_days VARCHAR(100) NULL COMMENT 'intervalo mínimo desde a dose anterior (ex.: 0,28,56)' AFTER dose_schedule_days;
+ALTER TABLE rh_vaccines ADD COLUMN dose_min_from_first_days VARCHAR(100) NULL COMMENT 'intervalo mínimo desde a 1ª dose (ex.: 0,28,112)' AFTER dose_min_gap_days;
+UPDATE rh_vaccines SET dose_schedule_days = '0,30,180', dose_min_gap_days = '0,28,56', dose_min_from_first_days = '0,28,112'
+ WHERE `key` = 'hepatite_b' AND doses_total = 3 AND next_dose_days = 30 AND dose_schedule_days IS NULL;
+UPDATE rh_vaccines SET dose_schedule_days = '0,60,180', dose_min_gap_days = '0,28,84', dose_min_from_first_days = '0,28,150'
+ WHERE `key` = 'hpv' AND doses_total = 3 AND next_dose_days = 60 AND dose_schedule_days IS NULL;
--- a/sql/modules/rh.sql
+++ b/sql/modules/rh.sql
@@ -852,6 +852,9 @@
     doses_total     TINYINT UNSIGNED NOT NULL DEFAULT 1,
     schedule        VARCHAR(200) NULL COMMENT 'esquema em texto (ex.: 3 doses: 0, 1 e 6 meses)',
     next_dose_days  SMALLINT UNSIGNED NULL COMMENT 'prazo padrão até a próxima dose do esquema',
+    dose_schedule_days VARCHAR(100) NULL COMMENT 'dia recomendado de cada dose contado da 1ª (ex.: 0,30,180)',
+    dose_min_gap_days  VARCHAR(100) NULL COMMENT 'intervalo mínimo desde a dose anterior (ex.: 0,28,56)',
+    dose_min_from_first_days VARCHAR(100) NULL COMMENT 'intervalo mínimo desde a 1ª dose (ex.: 0,28,112)',
     booster_months  SMALLINT UNSIGNED NULL COMMENT 'validade/reforço; NULL = sem reforço',
     validity_rule   VARCHAR(255) NULL,
     serology        VARCHAR(120) NULL COMMENT 'sorologia associada (ex.: anti-HBs)',
@@ -1008,5 +1011,12 @@
  'Incluída por completude do calendário SBIm; não obrigatória nem ocupacional.',
  'SBIm adulto 2026/27', 14);
 
+-- Intervalos desiguais (ver migração 022): 3ª dose seis meses após a 1ª,
+-- respeitados os mínimos. Só onde ainda não foi ajustado.
+UPDATE rh_vaccines SET dose_schedule_days = '0,30,180', dose_min_gap_days = '0,28,56', dose_min_from_first_days = '0,28,112'
+ WHERE `key` = 'hepatite_b' AND doses_total = 3 AND next_dose_days = 30 AND dose_schedule_days IS NULL;
+UPDATE rh_vaccines SET dose_schedule_days = '0,60,180', dose_min_gap_days = '0,28,84', dose_min_from_first_days = '0,28,150'
+ WHERE `key` = 'hpv' AND doses_total = 3 AND next_dose_days = 60 AND dose_schedule_days IS NULL;
+
 
 SET FOREIGN_KEY_CHECKS = 1;
````

</details>

Ajuste obrigatório no alvo de teste para o golden enxergar a correção:

````diff
--- a/tests/caracterizacao/alvos/vacina.php
+++ b/tests/caracterizacao/alvos/vacina.php
@@ -76,7 +76,7 @@
             throw new RuntimeException('classe Vaccine não carregou');
         }
         $GLOBALS['carac_catalogo'] = Core\DB::query(
-            'SELECT id, `key`, name, doses_total, next_dose_days, booster_months, applies_to_all, active
+            'SELECT id, `key`, name, doses_total, next_dose_days, dose_schedule_days, dose_min_gap_days, dose_min_from_first_days, booster_months, applies_to_all, active
                FROM rh_vaccines ORDER BY sort_order, name'
         );
         if (count($GLOBALS['carac_catalogo']) === 0) {
````

**Casos do golden que mudariam.**

- **Só com o primeiro diff:** nenhum. O golden não enxerga a correção.
- **Com os dois:** 1.993 divergências: o cabeçalho e 1.992 casos com a entrada mudada. Desses, exatamente 24 mudam a saída, todos na data da próxima dose, nas 6 datas de referência:

| Caso | Antes | Depois |
|---|---|---|
| `evaluate/hepatite_b/faltando_uma_dose@*` | 2027-02-10 (em `@2027-01-31`) | 2027-05-11 |
| `evaluate/hpv/faltando_uma_dose@*` | 2027-03-12 | 2027-05-11 |
| `evaluate/hepatite_b/uma_dose_digitada_como_ultima_do_esquema@*` | sem data | 2027-02-20 |
| `evaluate/hpv/uma_dose_digitada_como_ultima_do_esquema@*` | sem data | 2027-03-22 |

- Como a entrada muda, essas mudanças **não cabem** em `excecoes.json`. O golden tem de ser regenerado, e a diferença entre o golden antigo e o novo é o registro do que mudou.

<a id="dose-digitada-como-ultima"></a>

#### V2 · Dose numerada como a última, sem as anteriores, fica sem data da próxima

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `dose-digitada-como-ultima`*

**O que acontece.**

- Uma dose única de hepatite B registrada como "3ª dose" fica "incompleta 1/3" sem data da próxima dose. O mesmo acontece em tríplice viral, varicela, hepatite A, meningo B, HPV, herpes-zóster e dengue.
- No dT, a ficha mostra "válida até 2037" ao lado de "Esquema incompleto".
- A verificação achou dois caminhos que não exigem ninguém digitar o número:
  - **(1)** o funcionário envia pelo portal a 1ª e a 2ª dose de tríplice viral, o RH recusa a 1ª e valida a 2ª. A 2ª fica numerada como 2, e o resultado é "incompleta 1/2", sem data;
  - **(2)** a numeração automática conta também as doses ainda não validadas. Quando um comprovante é recusado ou excluído, sobra um buraco na numeração.

**Quem é afetado e como.**

- **Quem:** funcionários com doses avulsas.
- **Quando acontece:** é típico na primeira carga de dados, mas recusar comprovante é rotina, então não é raro depois.
- **Efeito:** o status está certo, mas falta a data da próxima dose. Isso atrasa a regularização de vacinas obrigatórias.

**Por que é bug.** O commit `6491882` ("Esquema completo é contar doses") trocou a regra de "completo" para contar doses, mas o cálculo da próxima dose continuou usando o número digitado.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- O impacto é baixo, e a correção termina o que o commit `6491882` começou.
- O diff original conflita com o do item anterior, porque os dois mexem na mesma linha. Existem duas versões:
  - uma para aplicar sozinha;
  - outra para aplicar **depois** do calendário por dose ([V1](#hepb-hpv-intervalo-3a-dose)).
- No porte, vale considerar numerar as doses só pelas validadas. Isso muda o rótulo "Nª dose" no histórico e precisa de decisão.

Versão para aplicar sozinha (modelo e tela):

<details>
<summary>Próxima dose pela contagem, com aviso (36 linhas)</summary>

````diff
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -194,9 +194,16 @@
         $months = (int) ($vaccine['booster_months'] ?? 0);
         $completa = count($doses) >= $total;
 
+        if (!$completa && (int) ($ultima['dose_number'] ?? 0) > count($doses)) {
+            $out['note'] = 'Dose registrada como ' . (int) $ultima['dose_number'] . 'ª sem as anteriores: '
+                . 'registre as doses anteriores do comprovante (só doses comprovadas contam).';
+        }
         if (!$completa && $months === 0) {
             $out['status'] = 'incompleta';
-            [, $next] = self::computeDates($vaccine, (int) ($ultima['dose_number'] ?: count($doses)), (string) $ultima['applied_at']);
+            // Pela CONTAGEM, como o ramo de baixo e o $completa: uma dose avulsa
+            // digitada como "3ª" não encerra o esquema e também não pode
+            // apagar a data da próxima.
+            [, $next] = self::computeDates($vaccine, count($doses), (string) $ultima['applied_at']);
             $out['next_due'] = $next;
             return $out;
         }
--- a/modules/rh/app/views/employees/_vaccines_tab.php
+++ b/modules/rh/app/views/employees/_vaccines_tab.php
@@ -46,10 +46,11 @@
             <tr>
                 <td><span class="fw-semibold"><?= Sanitize::e($v['name']) ?></span> <span class="badge <?= Vaccine::categoryBadge($v['category']) ?> ms-1" style="font-size:.65rem"><?= $v['category'] === 'obrigatoria' ? 'Obrigatória' : ($v['category'] === 'pni_rotina' ? 'PNI' : 'Recomendada') ?></span><?= !empty($x['inactive']) ? ' <span class="badge bg-light text-muted border" style="font-size:.65rem">inativa no catálogo</span>' : '' ?>
                     <small class="text-muted d-block"><?= Sanitize::e($v['schedule'] ?? '') ?></small>
-                    <?php if ($x['serology']): ?><small class="d-block <?= strtolower((string) $x['serology']['result']) === 'reagente' ? 'text-success' : 'text-danger' ?>">Sorologia <?= Sanitize::formatDate($x['serology']['applied_at']) ?>: <?= strtolower((string) $x['serology']['result']) === 'reagente' ? 'reagente (imune)' : 'não reagente — dose extra e nova sorologia' ?></small><?php endif; ?></td>
+                    <?php if ($x['serology']): ?><small class="d-block <?= strtolower((string) $x['serology']['result']) === 'reagente' ? 'text-success' : 'text-danger' ?>">Sorologia <?= Sanitize::formatDate($x['serology']['applied_at']) ?>: <?= strtolower((string) $x['serology']['result']) === 'reagente' ? 'reagente (imune)' : 'não reagente — dose extra e nova sorologia' ?></small><?php endif; ?>
+                    <?php if (!empty($x['note'])): ?><small class="d-block text-danger"><?= Sanitize::e($x['note']) ?></small><?php endif; ?></td>
                 <td><?= $x['status'] === 'nao_aplica' ? '—' : ($x['doses'] > $x['doses_total'] ? $x['doses'] . ' <small class="text-muted">(esquema ' . $x['doses_total'] . ' + reforço)</small>' : $x['doses'] . ' / ' . $x['doses_total']) ?></td>
                 <td class="small"><?= $x['last'] ? Sanitize::formatDate($x['last']['applied_at']) . ($x['last']['batch'] ? '<br><span class="text-muted">lote ' . Sanitize::e($x['last']['batch']) . '</span>' : '') : '—' ?></td>
-                <td class="small"><?= $x['valid_until'] ? 'válida até ' . Sanitize::formatDate($x['valid_until']) : ($x['next_due'] ? 'próxima dose: ' . Sanitize::formatDate($x['next_due']) : ($x['status'] === 'em_dia' ? 'sem reforço' : '—')) ?></td>
+                <td class="small"><?= $x['status'] === 'incompleta' && $x['next_due'] ? 'próxima dose: ' . Sanitize::formatDate($x['next_due']) : ($x['valid_until'] ? 'válida até ' . Sanitize::formatDate($x['valid_until']) : ($x['next_due'] ? 'próxima dose: ' . Sanitize::formatDate($x['next_due']) : ($x['status'] === 'em_dia' ? 'sem reforço' : '—'))) ?></td>
                 <td><span class="badge <?= Vaccine::badge($x['status']) ?>"><?= Vaccine::STATUS_LABELS[$x['status']] ?></span>
                     <?php if ($x['unverified']): ?><span class="badge bg-info text-dark" title="comprovante enviado pelo funcionário">validar</span><?php endif; ?>
                     <?php if ($req): ?><small class="d-block text-muted">solicitação: <?= VaccineRequest::STATUS_LABELS[$req['status']] ?></small><?php endif; ?></td>
````

</details>

Versão para aplicar depois do calendário por dose (só o modelo; a parte da tela é igual à de cima):

````diff
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -194,9 +194,16 @@
         $months = (int) ($vaccine['booster_months'] ?? 0);
         $completa = count($doses) >= $total;
 
+        if (!$completa && (int) ($ultima['dose_number'] ?? 0) > count($doses)) {
+            $out['note'] = 'Dose registrada como ' . (int) $ultima['dose_number'] . 'ª sem as anteriores: '
+                . 'registre as doses anteriores do comprovante (só doses comprovadas contam).';
+        }
         if (!$completa && $months === 0) {
             $out['status'] = 'incompleta';
-            [, $next] = self::computeDates($vaccine, (int) ($ultima['dose_number'] ?: count($doses)), (string) $ultima['applied_at']);
+            // Pela CONTAGEM, como o ramo de baixo e o $completa: uma dose avulsa
+            // digitada como "3ª" não encerra o esquema e também não pode
+            // apagar a data da próxima.
+            [, $next] = self::computeDates($vaccine, count($doses), (string) $ultima['applied_at']);
             $out['next_due'] = self::scheduledNextDue($vaccine, $doses) ?? $next;
             return $out;
         }
````

**Casos do golden que mudariam.**

- **Só este diff:** 54 casos, todos só na saída. São 9 vacinas × 6 datas de `evaluate/*/uma_dose_digitada_como_ultima_do_esquema@*`. Exemplos:
  - `hepatite_b@2027-01-31` passa a 2027-02-20;
  - `hpv` passa a 2027-03-22;
  - no dT entra só a nota.
- Esses cabem em `excecoes.json`.
- **Com o calendário por dose:** mudam 66 saídas, além das 1.992 entradas.

<a id="ultima-dose-sem-data"></a>

#### V3 · Última dose sem data: vacina "em dia" para sempre

**Alcança produção:** não · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir só no TS (exceção aprovada) · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `ultima-dose-sem-data`*

**O que acontece.** Numa vacina com reforço, se a última dose está sem data, a validade não é calculada e o status fica "em dia" para sempre. Exemplos:

- dT com 3 doses e a última sem data;
- influenza, COVID-19 ou meningo ACWY com a única dose sem data.

**Quem é afetado.** Ninguém, hoje.

- Só três pontos gravam a data da dose, e os três a exigem. A busca cobriu o repositório inteiro, inclusive `webapp/`.
- O filtro de datas só devolve data válida ou vazio.
- Só SQL manual cria esse caso.
- **O risco é do porte, e concreto:** registrar doses da infância sem data é justamente o que o RH quer fazer ([V13](#dt-so-reforco-incompleta)). Se o TS aceitar dose sem data, o caso fica alcançável na hora.

**Por que é bug.** A regra "sem validade = em dia" foi pensada para vacina sem reforço.

**Fonte.** [Ministério da Saúde, calendário técnico do adulto](https://www.gov.br/saude/pt-br/vacinacao/calendario-tecnico/calendario-tecnico-nacional-de-vacinacao-adulto): reforço de dT a cada 10 anos após a última dose. Conferido por busca.

**Recomendação: corrigir só no TS.** O TS deve marcar "pendente", com a nota "Última dose sem data: confira o comprovante".

- Esse "pendente" não dispara aviso: o cron só olha "vencida" e "vencendo". Se a ideia é chamar atenção, o painel ou o cron precisam tratar esse estado.
- O diff de referência, para o caso de um dia aplicar no PHP, está abaixo. Ele mexe nas mesmas linhas do diff de [D2](#datas-estouro-mes-vacina) (ver a [seção 6.3](#63-divergências-entre-as-análises)).

````diff
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -220,7 +220,13 @@
         $janela = $months >= 60 ? self::ALERT_DAYS_LONG : self::ALERT_DAYS;
         $limiteAlerta = date('Y-m-d', strtotime('+' . $janela . ' days'));
         $out['alert_days'] = $janela;
-        if ($validUntil === null) {
+        if ($validUntil === null && $months > 0) {
+            // Tem reforço, mas a última dose não tem data nem validade: não dá
+            // para saber se ainda vale. Cobra o comprovante em vez de dar
+            // "em dia" para sempre.
+            $out['status'] = 'pendente';
+            $out['note'] = 'Última dose sem data: confira o comprovante.';
+        } elseif ($validUntil === null) {
             $out['status'] = 'em_dia';
         } elseif ($validUntil < $hoje) {
             $out['status'] = 'vencida';
````

**Casos do golden que mudariam.** `evaluate/{covid19,dt_dtpa,influenza,meningo_acwy}/ultima_dose_sem_data` passam de "em dia" para "pendente", com a nota. Registrar como `bug_corrigido`.

<a id="registro-sem-verified"></a>

#### V4 · Registro sem o campo "verified": contagem diverge do status

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** discutível · **Recomendação:** só documentar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `registro-sem-verified`*

**O que acontece.** Uma hepatite B com 3 doses sem o campo `verified` gera 3 avisos do PHP e o resultado "em dia 3/3, 3 não validadas". O status trata as doses como validadas, mas a contagem trata como não validadas.

**Quem é afetado.** Ninguém. A coluna é obrigatória, com valor padrão 1, e o banco recusa gravar um valor vazio (erro 1048, testado).

**Recomendação: só documentar.**

- No porte, o banco novo entrega esse campo como verdadeiro/falso. A regra equivalente para manter paridade é `Number(r.verified ?? 0) === 0`.
- Correção opcional para o PHP:

````diff
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -160,7 +160,7 @@
             'valid_until'=> $ultima['valid_until'] ?? null,
             'next_due'   => null,
             'status'     => 'pendente',
-            'unverified' => count(array_filter($records, fn ($r) => (int) $r['verified'] === 0)),
+            'unverified' => count(array_filter($records, fn ($r) => (int) ($r['verified'] ?? 1) !== 1)),
             'serology'   => $sorologia,
             'inactive'   => (int) ($vaccine['active'] ?? 1) === 0,
         ];
````

**Casos do golden que mudariam.** Nenhum, se ficar só documentado. Com o diff, mudam 84 casos (14 vacinas × 6 datas de `evaluate/*/registros_sem_campo_verified@*`): a contagem de não validadas vai a 0 e os avisos somem.

<a id="sorologia-com-espaco"></a>

#### V5 · Sorologia " reagente" (com espaço) não é reconhecida

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** discutível · **Recomendação:** manter como está · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `sorologia-com-espaco`*

**O que acontece.** " reagente", "reagente " e "reagente" seguido de quebra de linha não são reconhecidos, e a vacina fica "pendente". "Reagente" e "REAGENTE" são reconhecidos.

**Quem é afetado.** Ninguém. A única gravação do resultado só aceita "reagente" e "não reagente". Não reconhecer é o comportamento mais seguro.

**Recomendação: manter como está.** Não normalizar espaços enquanto a sorologia valer para qualquer vacina ([V8](#sorologia-vale-para-qualquer-vacina)). **Nenhum diff.** Um diff de teste, não recomendado, mudaria 14 casos.

**Casos do golden que mudariam.** Nenhum.

<a id="reforco-negativo"></a>

#### V6 · Reforço negativo deixa esquema incompleto "em dia"

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir só no TS (exceção aprovada) · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `reforco-negativo`*

**O que acontece.** Uma regra de 3 doses com reforço de -12 meses, com só 1 dose aplicada, sai "em dia 1/3".

**Quem é afetado.** Ninguém.

- O catálogo só aceita reforço de 0 para cima (campo com mínimo 0 e coluna sem sinal).
- Testado pelo caminho real: em modo estrito o banco recusa (erro 1264); fora dele, grava 0.
- O sistema não altera o modo do banco.

**Recomendação: corrigir só no TS**, sem depender só do banco. Diff de referência:

````diff
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -191,7 +191,9 @@
         // Reforço/anual: cada dose recomeça a contagem — a última decide.
         // "Completa" é contar as doses: um número de dose digitado à mão não
         // encerra o esquema sozinho (uma 2ª dose avulsa não é esquema de 2).
-        $months = (int) ($vaccine['booster_months'] ?? 0);
+        // Reforço negativo não existe (a coluna é UNSIGNED); vale como "sem
+        // reforço" para o esquema incompleto não escapar dos dois ramos abaixo.
+        $months = max(0, (int) ($vaccine['booster_months'] ?? 0));
         $completa = count($doses) >= $total;
 
         if (!$completa && $months === 0) {
````

**Casos do golden que mudariam.** Um caso, `evaluate/degenerada/reforco_negativo_esquema_incompleto`:

- passa de "em dia" para "incompleta", com próxima dose em 2026-07-01;
- a chave `alert_days` some da saída. A análise original não tinha notado isso, e a exceção precisa trazer a saída completa.

<a id="hepb-sem-anti-hbs-e-nao-respondedor"></a>

#### V7 · Hepatite B "em dia" sem anti-HBs; não respondedor sai da cobrança com 1 dose extra

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `hepb-sem-anti-hbs-e-nao-respondedor`*

**O que acontece.** Reproduzido com o relógio em 30/04/2027:

- a hepatite B com 3 doses e sem sorologia fica "em dia 3/3";
- com um anti-HBs não reagente, passa a "incompleta";
- com uma dose extra, volta a "em dia 4/3". O trabalhador que não responde à vacina sai da cobrança com uma única dose a mais.
- Casos no golden: `evaluate/hepatite_b/esquema_completo_ha_10_dias@2027-01-31` e `sorologia_nao_reagente_antes_da_ultima_dose@2027-01-31`, ambos "em dia".

**Quem é afetado e como.**

- Saúde do trabalhador e NR-32, que exige o controle da eficácia da vacinação.
- O Programa Nacional de Imunizações não faz anti-HBs de rotina, mas abre exceção para profissionais de saúde.
- O teste não costuma ser oferecido de graça pelo SUS, então exigir a sorologia tem custo para o empregador. A decisão precisa envolver o SESMT e o PCMSO.

**Por que é bug.** O comentário do código (linhas 17-18) e o commit `6491882` mostram que a regra da sorologia foi pensada, mas ficou incompleta.

**Fontes.**

- [Guia anti-HBs, CSEB/USP (2023)](https://sites.usp.br/guiacseb/wp-content/uploads/sites/943/2023/09/Doc-tecnico_anti_HBs_vacinacao-31_08_2023-002.pdf): fazer o anti-HBs de 30 a 60 dias após a última dose; se continuar não reagente, completar um segundo esquema. Conferido pelo resumo da busca.
- [SMS Porto Alegre, nota técnica](https://prefeitura.poa.br/sites/default/files/usu_doc/hotsites/sms/vigilancia-em-saude/31080211-nota-vacina-hepatite-b-e-antihbs%20(1).pdf): o PNI não recomenda anti-HBs de rotina, exceto em situações específicas, e lista profissionais de saúde. Conferido por busca.
- [CVE/SES-SP, esquema pré-exposição para profissionais de saúde](https://www.saude.sp.gov.br/resources/cve-centro-de-vigilancia-epidemiologica/areas-de-vigilancia/hepatites/doc/hepa_esq_vac_prof.pdf): anti-HBs negativo 1 a 2 meses após a 3ª dose leva a repetir o esquema. Conferido por busca.
- [NR-32, item 32.2.4.17.3](https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/inspecao-do-trabalho/seguranca-e-saude-no-trabalho/sst-portarias/2005/portaria_485_aprova_nr_32.pdf): "controle da eficácia da vacinação sempre que for recomendado pelo Ministério da Saúde". A frase foi achada num programa de imunização de hospital universitário federal; o PDF oficial não abriu.

**Recomendação: corrigir nos dois sistemas quando a tela migrar, combinado antes com o SESMT.** A mudança põe em "incompleta" todo esquema antigo sem anti-HBs.

- **Defeitos do diff proposto:**
  - a data da sorologia vai para o campo "próxima dose", e as telas mostram "próxima dose: dd/mm", mas é um exame;
  - num esquema antigo, essa data fica anos no passado;
  - o não respondedor confirmado continua sem tratamento ([V14](#hepb-nao-respondedor-confirmado)).
- No porte, usar um campo próprio ("sorologia pendente desde").

<details>
<summary>Sorologia obrigatória (modelo, catálogo, migração 023) (104 linhas)</summary>

````diff
--- a/modules/rh/app/controllers/VaccineController.php
+++ b/modules/rh/app/controllers/VaccineController.php
@@ -336,6 +336,7 @@
             'booster_months' => Sanitize::int($_POST['booster_months'] ?? 0) ?: null,
             'validity_rule' => mb_substr(trim((string) ($_POST['validity_rule'] ?? '')), 0, 255) ?: null,
             'serology' => mb_substr(trim((string) ($_POST['serology'] ?? '')), 0, 120) ?: null,
+            'serology_required' => !empty($_POST['serology_required']) ? 1 : 0,
             'applies_to_all' => !empty($_POST['applies_to_all']) ? 1 : 0,
             'notes' => mb_substr(trim((string) ($_POST['notes'] ?? '')), 0, 2000) ?: null,
             'sort_order' => Sanitize::int($_POST['sort_order'] ?? 0),
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -21,7 +21,7 @@
 {
     protected static string $table = 'rh_vaccines';
     protected static array $fillable = ['key','name','category','target','doses_total','schedule','next_dose_days',
-        'booster_months','validity_rule','serology','applies_to_all','notes','sources','active','sort_order'];
+        'booster_months','validity_rule','serology','serology_required','applies_to_all','notes','sources','active','sort_order'];
 
     public const ALERT_DAYS = 60;
     public const ALERT_DAYS_LONG = 180;
@@ -209,6 +209,18 @@
             return $out;
         }
 
+        // Vacina com sorologia pós-vacinal OBRIGATÓRIA (hepatite B do
+        // trabalhador da saúde: anti-HBs 30–60 dias após a última dose): o
+        // esquema completo só fica "em dia" com a sorologia feita depois dela.
+        if ((int) ($vaccine['serology_required'] ?? 0) === 1 && $months === 0
+            && !($sorologia && (string) $sorologia['applied_at'] >= (string) $ultima['applied_at'])) {
+            $out['status'] = 'incompleta';
+            $out['valid_until'] = $ultima['valid_until'] ?: null;
+            $out['next_due'] = !empty($ultima['applied_at']) ? self::addDays((string) $ultima['applied_at'], 30) : null;
+            $out['note'] = 'Esquema completo: falta a sorologia (' . ($vaccine['serology'] ?? 'pós-vacinal') . ').';
+            return $out;
+        }
+
         $validUntil = $ultima['valid_until'] ?: null;
         if ($validUntil === null && $months > 0 && !empty($ultima['applied_at'])) {
             $validUntil = date('Y-m-d', strtotime("+{$months} months", (int) strtotime((string) $ultima['applied_at'])));
--- a/modules/rh/app/views/employees/_vaccines_tab.php
+++ b/modules/rh/app/views/employees/_vaccines_tab.php
@@ -46,7 +46,8 @@
             <tr>
                 <td><span class="fw-semibold"><?= Sanitize::e($v['name']) ?></span> <span class="badge <?= Vaccine::categoryBadge($v['category']) ?> ms-1" style="font-size:.65rem"><?= $v['category'] === 'obrigatoria' ? 'Obrigatória' : ($v['category'] === 'pni_rotina' ? 'PNI' : 'Recomendada') ?></span><?= !empty($x['inactive']) ? ' <span class="badge bg-light text-muted border" style="font-size:.65rem">inativa no catálogo</span>' : '' ?>
                     <small class="text-muted d-block"><?= Sanitize::e($v['schedule'] ?? '') ?></small>
-                    <?php if ($x['serology']): ?><small class="d-block <?= strtolower((string) $x['serology']['result']) === 'reagente' ? 'text-success' : 'text-danger' ?>">Sorologia <?= Sanitize::formatDate($x['serology']['applied_at']) ?>: <?= strtolower((string) $x['serology']['result']) === 'reagente' ? 'reagente (imune)' : 'não reagente — dose extra e nova sorologia' ?></small><?php endif; ?></td>
+                    <?php if ($x['serology']): ?><small class="d-block <?= strtolower((string) $x['serology']['result']) === 'reagente' ? 'text-success' : 'text-danger' ?>">Sorologia <?= Sanitize::formatDate($x['serology']['applied_at']) ?>: <?= strtolower((string) $x['serology']['result']) === 'reagente' ? 'reagente (imune)' : 'não reagente — dose extra e nova sorologia' ?></small><?php endif; ?>
+                    <?php if (!empty($x['note'])): ?><small class="d-block text-danger"><?= Sanitize::e($x['note']) ?></small><?php endif; ?></td>
                 <td><?= $x['status'] === 'nao_aplica' ? '—' : ($x['doses'] > $x['doses_total'] ? $x['doses'] . ' <small class="text-muted">(esquema ' . $x['doses_total'] . ' + reforço)</small>' : $x['doses'] . ' / ' . $x['doses_total']) ?></td>
                 <td class="small"><?= $x['last'] ? Sanitize::formatDate($x['last']['applied_at']) . ($x['last']['batch'] ? '<br><span class="text-muted">lote ' . Sanitize::e($x['last']['batch']) . '</span>' : '') : '—' ?></td>
                 <td class="small"><?= $x['valid_until'] ? 'válida até ' . Sanitize::formatDate($x['valid_until']) : ($x['next_due'] ? 'próxima dose: ' . Sanitize::formatDate($x['next_due']) : ($x['status'] === 'em_dia' ? 'sem reforço' : '—')) ?></td>
--- a/modules/rh/app/views/my/_vacinas.php
+++ b/modules/rh/app/views/my/_vacinas.php
@@ -15,6 +15,7 @@
                                 <strong><?= Sanitize::e($v['name']) ?></strong>
                                 <small class="text-muted d-block"><?= Sanitize::e($v['schedule'] ?? '') ?></small>
                                 <small class="d-block"><?= $x['status'] === 'nao_aplica' ? 'Não se aplica' : ($x['doses'] > $x['doses_total'] ? $x['doses'] . ' dose(s), esquema completo' : $x['doses'] . ' de ' . $x['doses_total'] . ' dose(s)') ?><?= $x['last'] ? ' · última em ' . Sanitize::formatDate($x['last']['applied_at']) : '' ?><?= $x['valid_until'] ? ' · válida até ' . Sanitize::formatDate($x['valid_until']) : '' ?><?= $x['next_due'] ? ' · próxima dose: ' . Sanitize::formatDate($x['next_due']) : '' ?></small>
+                                <?php if (!empty($x['note'])): ?><small class="text-danger d-block"><?= Sanitize::e($x['note']) ?></small><?php endif; ?>
                                 <?php if ($x['unverified']): ?><small class="text-info d-block"><i class="bi bi-hourglass-split me-1"></i>comprovante enviado, aguardando validação do RH</small><?php endif; ?>
                             </div>
                             <span class="badge <?= Vaccine::badge($x['status']) ?>"><?= Vaccine::STATUS_LABELS[$x['status']] ?></span>
--- a/modules/rh/app/views/vaccines/catalog.php
+++ b/modules/rh/app/views/vaccines/catalog.php
@@ -40,6 +40,7 @@
                     </div>
                     <div class="mb-2"><label class="form-label small">Regra de validade (texto)</label><input name="validity_rule" class="form-control form-control-sm" maxlength="255" value="<?= Sanitize::e($v['validity_rule'] ?? '') ?>"></div>
                     <div class="mb-2"><label class="form-label small">Sorologia associada</label><input name="serology" class="form-control form-control-sm" maxlength="120" value="<?= Sanitize::e($v['serology'] ?? '') ?>" placeholder="ex.: Anti-HBs"></div>
+                    <div class="mb-2 form-check"><input class="form-check-input" type="checkbox" name="serology_required" value="1" id="v_soro" <?= (int) ($v['serology_required'] ?? 0) ? 'checked' : '' ?>><label class="form-check-label small" for="v_soro">Sorologia pós-vacinal obrigatória (esquema completo só fica em dia com ela)</label></div>
                     <div class="mb-2"><label class="form-label small">Observações</label><textarea name="notes" class="form-control form-control-sm" rows="2" maxlength="2000"><?= Sanitize::e($v['notes'] ?? '') ?></textarea></div>
                     <div class="row g-2 align-items-end">
                         <div class="col-7 mb-2"><div class="form-check"><input class="form-check-input" type="checkbox" name="applies_to_all" value="1" id="v_all" <?= (int) ($v['applies_to_all'] ?? 1) ? 'checked' : '' ?>><label class="form-check-label small" for="v_all">Vale para todos (cobra de quem não tem)</label></div></div>
--- /dev/null
+++ b/sql/migrations/023_rh_vacinas_sorologia_obrigatoria.sql
@@ -0,0 +1,10 @@
+-- ============================================================================
+--  023 — RH/Vacinas: sorologia pós-vacinal obrigatória
+--
+--  Hepatite B do trabalhador da saúde: anti-HBs 30 a 60 dias após a última
+--  dose (NR-32 32.2.4.17.3: controle da eficácia quando o MS recomenda). Sem
+--  a sorologia o esquema completo NÃO fica "em dia". Só marca a linha do seed
+--  que ainda tem a sorologia descrita. Idempotente.
+-- ============================================================================
+ALTER TABLE rh_vaccines ADD COLUMN serology_required TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = esquema completo só fica em dia com sorologia posterior à última dose' AFTER serology;
+UPDATE rh_vaccines SET serology_required = 1 WHERE `key` = 'hepatite_b' AND serology IS NOT NULL AND serology_required = 0;
--- a/sql/modules/rh.sql
+++ b/sql/modules/rh.sql
@@ -855,6 +855,7 @@
     booster_months  SMALLINT UNSIGNED NULL COMMENT 'validade/reforço; NULL = sem reforço',
     validity_rule   VARCHAR(255) NULL,
     serology        VARCHAR(120) NULL COMMENT 'sorologia associada (ex.: anti-HBs)',
+    serology_required TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = esquema completo só fica em dia com sorologia posterior à última dose',
     applies_to_all  TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '0 = só aparece se registrada',
     notes           TEXT         NULL,
     sources         TEXT         NULL,
@@ -1008,5 +1009,8 @@
  'Incluída por completude do calendário SBIm; não obrigatória nem ocupacional.',
  'SBIm adulto 2026/27', 14);
 
+-- Anti-HBs pós-vacinal obrigatório para o trabalhador da saúde (migração 023).
+UPDATE rh_vaccines SET serology_required = 1 WHERE `key` = 'hepatite_b' AND serology IS NOT NULL AND serology_required = 0;
+
 
 SET FOREIGN_KEY_CHECKS = 1;
````

</details>

Ajuste no alvo de teste:

````diff
--- a/tests/caracterizacao/alvos/vacina.php
+++ b/tests/caracterizacao/alvos/vacina.php
@@ -76,7 +76,7 @@
             throw new RuntimeException('classe Vaccine não carregou');
         }
         $GLOBALS['carac_catalogo'] = Core\DB::query(
-            'SELECT id, `key`, name, doses_total, next_dose_days, booster_months, applies_to_all, active
+            'SELECT id, `key`, name, doses_total, next_dose_days, booster_months, serology, serology_required, applies_to_all, active
                FROM rh_vaccines ORDER BY sort_order, name'
         );
         if (count($GLOBALS['carac_catalogo']) === 0) {
````

**Casos do golden que mudariam.**

- 1.993 divergências: 1.992 entradas e exatamente 70 saídas.
- As 70 saídas estão em 15 casos de hepatite B: `dose_extra_alem_do_esquema`, `esquema_completo_ha_10_dias`, `esquema_fora_de_ordem`, `inativa_com_esquema`, `registros_sem_campo_verified`, `sorologia_nao_reagente_antes_da_ultima_dose`, os quatro `validade_informada_*` e `validade_vazia_como_texto` (6 datas cada), mais 4 casos de data única.
- Como a entrada muda, isso exige regenerar o golden.

<a id="sorologia-vale-para-qualquer-vacina"></a>

#### V8 · Sorologia reagente deixa qualquer vacina "em dia" para sempre

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `sorologia-vale-para-qualquer-vacina`*

**O que acontece.**

- Uma COVID-19 com apenas uma "sorologia" reagente fica "em dia 0/1". Isso foi reproduzido pelo banco.
- No golden, `evaluate/influenza/sorologia_reagente`, `covid19/sorologia_reagente` e `dt_dtpa/sorologia_reagente` dão "em dia" com 0 doses, em todas as datas.

**Quem é afetado e como.**

- O tipo "Sorologia (exame)" é oferecido para qualquer vacina na ficha do funcionário.
- **Caminho mais provável:** um engano de clique. Ao lançar uma dose de influenza, o RH escolhe sem querer "Sorologia (exame)", que é a 2ª opção do tipo. O resultado já vem "Reagente (imune)" ([V9](#sorologia-resultado-padrao-reagente)), e a influenza fica "em dia" para sempre.
- Influenza e COVID anuais e o reforço de 10 anos do dT deixam de ser cobrados daquele trabalhador, sem prazo e sem aviso do cron.

**Por que é bug.** O comentário do código e o commit `dba1dee` falam só do anti-HBs.

**Fonte.** [Ministério da Saúde, calendário do adulto](https://www.gov.br/saude/pt-br/vacinacao/calendario-tecnico/calendario-tecnico-nacional-de-vacinacao-adulto): o reforço do dT é por data, não por sorologia. Conferido por busca.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- Medir antes em produção quantas sorologias existem em vacinas sem sorologia associada. A análise menciona uma consulta somente leitura para isso.
- **Ressalva de desenho:** o diff usa o campo de texto livre "Sorologia associada" do catálogo como chave. Com o seed atual, a sorologia continua valendo para hepatite B, varicela e hepatite A. Já um IgG de sarampo ou rubéola deixaria de valer na tríplice viral até a CCIH preencher esse campo. Isso precisa estar explicado na tela do catálogo.

````diff
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -142,12 +142,16 @@
         // Só registros VERIFICADOS contam para o status: um comprovante que o
         // funcionário acabou de enviar aparece como "aguardando validação",
         // não como "em dia" — senão a validação do RH seria cosmética.
+        // Sorologia só conta para vacina que tem sorologia no catálogo
+        // (hepatite B, varicela, hepatite A no seed); em influenza, COVID-19,
+        // dT etc. um "reagente" não diz nada sobre a dose do ano/do reforço.
+        $usaSorologia = trim((string) ($vaccine['serology'] ?? '')) !== '';
         $doses = []; $dispensa = null; $sorologia = null;
         foreach ($records as $r) {
             if ((int) ($r['verified'] ?? 1) !== 1) { continue; }
             if ($r['kind'] === 'dose')           { $doses[] = $r; }
             elseif ($r['kind'] === 'dispensa')   { $dispensa = $r; }
-            elseif ($r['kind'] === 'sorologia')  { $sorologia = $r; } // a mais recente vence (ordem por data)
+            elseif ($r['kind'] === 'sorologia' && $usaSorologia) { $sorologia = $r; } // a mais recente vence (ordem por data)
         }
         $ultima = $doses ? $doses[count($doses) - 1] : null;
 
````

Ajuste no alvo de teste:

````diff
--- a/tests/caracterizacao/alvos/vacina.php
+++ b/tests/caracterizacao/alvos/vacina.php
@@ -76,7 +76,7 @@
             throw new RuntimeException('classe Vaccine não carregou');
         }
         $GLOBALS['carac_catalogo'] = Core\DB::query(
-            'SELECT id, `key`, name, doses_total, next_dose_days, booster_months, applies_to_all, active
+            'SELECT id, `key`, name, doses_total, next_dose_days, booster_months, serology, applies_to_all, active
                FROM rh_vaccines ORDER BY sort_order, name'
         );
         if (count($GLOBALS['carac_catalogo']) === 0) {
````

**Casos do golden que mudariam.**

- 2.024 divergências: 178 casos mudam a saída, em 123 ids.
- 6 casos `evaluate/degenerada/*` mudam sem mudar a entrada.
- 4 ids somem e viram 24 ids separados por data, porque passam a depender de "hoje": `evaluate/{influenza,covid19}/{sorologia_nao_reagente_apos_esquema,sorologia_nao_reagente_mesmo_dia_da_ultima_dose}`.
- Exemplos:
  - `influenza/sorologia_reagente` passa de "em dia" para "pendente";
  - `dt_dtpa/sorologia_nao_reagente_apos_esquema` passa de "incompleta" para "em dia", com validade até 2036-05-01;
  - hepatite B e varicela continuam "em dia".
- Exige regenerar o golden.

<a id="sorologia-resultado-padrao-reagente"></a>

#### V9 · Sorologia sem resultado escolhido é gravada como "reagente (imune)"

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `sorologia-resultado-padrao-reagente`*

**O que acontece.**

- Ao gravar uma sorologia, qualquer resultado diferente de "reagente" ou "não reagente" vira "reagente".
- Na tela, o campo de resultado já vem marcado como "Reagente (imune)".
- Gravada assim pelo banco, a sorologia deixou a COVID-19 "em dia".

**Quem é afetado e como.**

- Na ficha do funcionário, basta registrar uma sorologia sem trocar o campo. Um anti-HBs não reagente lançado assim vira "imune" e tira o não respondedor do controle.
- Somado ao item anterior, escolher o tipo errado ao lançar uma dose de qualquer vacina grava um "imune" e encerra a cobrança para sempre.

**Por que é bug.** Não há justificativa registrada para o valor padrão.

**Recomendação: corrigir já no PHP.** A mudança é pequena, não afeta o golden (verificação de vacina sem divergência) e fecha um padrão inseguro que está em produção. O campo de resultado passa a ser obrigatório, com "— escolha —".

<details>
<summary>Resultado de sorologia obrigatório (36 linhas)</summary>

````diff
--- a/modules/rh/app/controllers/VaccineController.php
+++ b/modules/rh/app/controllers/VaccineController.php
@@ -89,6 +89,13 @@
             Session::flash('error', 'Informe a data.');
             header('Location: ' . $back); exit;
         }
+        // Sorologia sem resultado escolhido NÃO vira "reagente (imune)": um
+        // padrão que dá imunidade por omissão encerra a cobrança da vacina.
+        $result = (string) ($_POST['result'] ?? '');
+        if ($kind === 'sorologia' && !in_array($result, ['reagente', 'nao_reagente'], true)) {
+            Session::flash('error', 'Informe o resultado da sorologia.');
+            header('Location: ' . $back); exit;
+        }
         $doseNumber = max(0, min(20, Sanitize::int($_POST['dose_number'] ?? 0)));
         if ($kind === 'dose' && $doseNumber === 0) {
             // Próxima dose: conta as já registradas (reforço/anual continua contando).
@@ -120,7 +127,7 @@
             $applied ?: null, $validUntil,
             mb_substr(trim((string) ($_POST['batch'] ?? '')), 0, 60) ?: null,
             mb_substr(trim((string) ($_POST['manufacturer'] ?? '')), 0, 80) ?: null,
-            $kind === 'sorologia' ? (in_array($_POST['result'] ?? '', ['reagente', 'nao_reagente'], true) ? (string) $_POST['result'] : 'reagente') : null,
+            $kind === 'sorologia' ? $result : null,
             $kind === 'dispensa' ? (mb_substr(trim((string) ($_POST['reason'] ?? '')), 0, 200) ?: 'Dispensa') : null,
             $filePath, $fileName,
             mb_substr(trim((string) ($_POST['notes'] ?? '')), 0, 2000) ?: null,
--- a/modules/rh/app/views/employees/_vaccines_tab.php
+++ b/modules/rh/app/views/employees/_vaccines_tab.php
@@ -24,7 +24,7 @@
             <div class="col-md-3"><label class="form-label small">Fabricante</label><input name="manufacturer" class="form-control form-control-sm" maxlength="80"></div>
             <div class="col-md-3"><label class="form-label small">Validade (se diferente)</label><input type="date" name="valid_until" class="form-control form-control-sm"></div>
             <div class="col-md-3"><label class="form-label small">Rótulo (ex.: Reforço)</label><input name="dose_label" class="form-control form-control-sm" maxlength="40"></div>
-            <div class="col-md-3 vac-sorologia d-none"><label class="form-label small">Resultado</label><select name="result" class="form-select form-select-sm"><option value="reagente">Reagente (imune)</option><option value="nao_reagente">Não reagente</option></select></div>
+            <div class="col-md-3 vac-sorologia d-none"><label class="form-label small">Resultado</label><select name="result" class="form-select form-select-sm"><option value="" selected>— escolha —</option><option value="reagente">Reagente (imune)</option><option value="nao_reagente">Não reagente</option></select></div>
             <div class="col-md-6 vac-dispensa d-none"><label class="form-label small">Motivo da dispensa</label><input name="reason" class="form-control form-control-sm" maxlength="200" placeholder="ex.: já teve a doença / contraindicação médica"></div>
             <div class="col-md-4"><label class="form-label small">Comprovante (PDF/imagem)</label><input type="file" name="file" class="form-control form-control-sm" accept=".pdf,.jpg,.jpeg,.png"></div>
             <div class="col-md-8"><label class="form-label small">Observações</label><input name="notes" class="form-control form-control-sm" maxlength="2000"></div>
````

</details>

**Casos do golden que mudariam.** Nenhum.

<a id="dose-antes-do-intervalo-minimo-conta"></a>

#### V10 · Dose aplicada antes do intervalo mínimo conta para completar o esquema

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `dose-antes-do-intervalo-minimo-conta`*

**O que acontece.**

- O sistema não confere o intervalo entre doses.
- Exemplo do golden: `evaluate/hpv/esquema_completo_ha_10_dias@2027-01-31`, com doses em 0, 60 e 120 dias, dá "em dia".
- Com a correção, o mesmo caso passa a "incompleta 2/3", com próxima dose em 15/04/2027 e uma nota.

**Quem é afetado.**

- Funcionários que tomam a 3ª dose de hepatite B ou HPV cedo demais, o que o item [V1](#hepb-hpv-intervalo-3a-dose) induz.
- A dose inválida passa a contar, e o sistema mostra "em dia".

**Recomendação: corrigir nos dois sistemas, depois do calendário por dose.**

- A verificação achou e corrigiu um defeito no diff da análise: uma dose sem data ocupava a posição de 1ª dose, e a 2ª dose verdadeira era recusada sem motivo.
- **Ressalva clínica:** os mínimos usados seguem o CDC, com 4 dias de tolerância:
  - hepatite B: 28, 56 e 112 dias;
  - HPV: 28, 84 e 150 dias.
- Os materiais brasileiros dão os mínimos da hepatite B em meses e não fixam tolerância. O dono decide com a CCIH.

<details>
<summary>Intervalo mínimo entre doses (aplicar depois do calendário por dose) (94 linhas)</summary>

````diff
--- a/modules/rh/app/models/Vaccine.php
+++ b/modules/rh/app/models/Vaccine.php
@@ -149,6 +149,7 @@
             elseif ($r['kind'] === 'dispensa')   { $dispensa = $r; }
             elseif ($r['kind'] === 'sorologia')  { $sorologia = $r; } // a mais recente vence (ordem por data)
         }
+        [$doses, $invalidas] = self::splitByMinInterval($vaccine, $doses);
         $ultima = $doses ? $doses[count($doses) - 1] : null;
 
         $out = [
@@ -164,6 +165,10 @@
             'serology'   => $sorologia,
             'inactive'   => (int) ($vaccine['active'] ?? 1) === 0,
         ];
+        if ($invalidas) {
+            $out['invalid_doses'] = $invalidas;
+            $out['note'] = count($invalidas) . ' dose(s) aplicada(s) antes do intervalo mínimo não conta(m) e precisa(m) ser repetida(s).';
+        }
 
         if ($dispensa) {
             $out['status'] = 'nao_aplica';
@@ -197,7 +202,7 @@
         if (!$completa && $months === 0) {
             $out['status'] = 'incompleta';
             [, $next] = self::computeDates($vaccine, (int) ($ultima['dose_number'] ?: count($doses)), (string) $ultima['applied_at']);
-            $out['next_due'] = self::scheduledNextDue($vaccine, $doses) ?? $next;
+            $out['next_due'] = self::scheduledNextDue($vaccine, $doses, $invalidas) ?? $next;
             return $out;
         }
         if (!$completa && $months > 0 && count($doses) < $total) {
@@ -205,7 +210,7 @@
             // ainda incompleto.
             $out['status'] = 'incompleta';
             [, $next] = self::computeDates($vaccine, count($doses), (string) $ultima['applied_at']);
-            $out['next_due'] = self::scheduledNextDue($vaccine, $doses) ?? $next;
+            $out['next_due'] = self::scheduledNextDue($vaccine, $doses, $invalidas) ?? $next;
             return $out;
         }
 
@@ -299,6 +304,54 @@
         return $candidatas ? max($candidatas) : null;
     }
 
+    /** Tolerância em dias antes do mínimo (CDC: dose até 4 dias antes ainda vale). */
+    public const MIN_INTERVAL_GRACE_DAYS = 4;
+
+    /**
+     * Separa as doses do ESQUEMA INICIAL aplicadas antes do intervalo mínimo
+     * (dose_min_gap_days desde a dose válida anterior, dose_min_from_first_days
+     * desde a 1ª válida; tolerância MIN_INTERVAL_GRACE_DAYS). Essa dose não
+     * conta e precisa ser repetida. Sem as colunas, todas contam
+     * (comportamento antigo). Doses sem data e reforços além do esquema não
+     * são conferidos (a dose sem data continua contando, mas não ocupa a
+     * posição de 1ª/2ª dose na conferência das demais). Confere na ordem das datas e devolve [válidas,
+     * inválidas] na ordem em que chegaram (a do banco: applied_at, id).
+     */
+    private static function splitByMinInterval(array $vaccine, array $doses): array
+    {
+        $gap    = self::dayList($vaccine['dose_min_gap_days'] ?? null);
+        $desde1 = self::dayList($vaccine['dose_min_from_first_days'] ?? null);
+        if ($gap === null && $desde1 === null) {
+            return [$doses, []];
+        }
+        $porData = $doses;
+        uasort($porData, fn ($x, $y) => [(string) $x['applied_at'], (int) ($x['id'] ?? 0)] <=> [(string) $y['applied_at'], (int) ($y['id'] ?? 0)]);
+        $ok = []; $fora = [];
+        foreach ($porData as $i => $d) {
+            $data = (string) $d['applied_at'];
+            if ($data === '') {
+                continue; // sem data: conta, mas não ocupa posição nem serve de base
+            }
+            $k = count($ok);
+            if ($k > 0) {
+                $limites = [];
+                if (isset($gap[$k]) && (string) $ok[$k - 1]['applied_at'] !== '') {
+                    $limites[] = self::addDays((string) $ok[$k - 1]['applied_at'], $gap[$k] - self::MIN_INTERVAL_GRACE_DAYS);
+                }
+                if (isset($desde1[$k]) && (string) $ok[0]['applied_at'] !== '') {
+                    $limites[] = self::addDays((string) $ok[0]['applied_at'], $desde1[$k] - self::MIN_INTERVAL_GRACE_DAYS);
+                }
+                $limites = array_filter($limites);
+                if ($limites && $data < max($limites)) {
+                    $fora[$i] = $d;
+                    continue;
+                }
+            }
+            $ok[] = $d;
+        }
+        return [array_values(array_diff_key($doses, $fora)), array_values($fora)];
+    }
+
     /** "0,30,180" → [0, 30, 180]; vazio ou fora do formato → null. */
     private static function dayList(mixed $csv): ?array
     {
````

</details>

**Fontes.**

- [CDC, intervalos entre imunobiológicos](https://www.cdc.gov/vaccines/hcp/imz-best-practices/timing-spacing-immunobiologics.html): doses dadas até 4 dias antes do mínimo são válidas; 5 dias ou mais antes, não. Conferido por busca.
- [CDC, esquema do HPV](https://www.cdc.gov/hpv/hcp/schedules-recommendations.html): a dose dada cedo demais deve ser repetida. Conferido por busca.
- Immunize.org: a página citada pela análise não foi conferida.

**Casos do golden que mudariam.** Com o calendário por dose, esta correção e o ajuste do alvo, mudam 96 saídas em 21 ids, além das 1.992 entradas. Exige regenerar o golden.

**Depois da correção (revisão de 08/12/2026).** Sem o "Dia de cada dose" (o catálogo aceita só os mínimos), a próxima dose vinha só do prazo único contado da última dose válida: a dose aplicada na data indicada caía antes do mínimo contado da dose inválida (ou do mínimo desde a 1ª), não contava, e a data não mudava. Agora a próxima dose é a maior entre o prazo único e os dois mínimos (`Vaccine::nextDoseDue`). Três casos novos no alvo `vacina` (`evaluate/degenerada/intervalo_minimo_sem_calendario_dose_invalida`, `…_repeticao_na_data_antiga` e `minimo_desde_a_primeira_sem_calendario`), com a saída nova em `excecoes.json`.

<a id="dengue-regra-duas-doses"></a>

#### V11 · Dengue: regra de 2 doses não serve para a vacina de dose única

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** média · **É bug?** sim · **Recomendação:** só documentar · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `dengue-regra-duas-doses`*

**O que acontece.**

- Uma dose de dengue aplicada em 10/02/2026 fica "incompleta 1/2", pedindo a 2ª dose para 11/05/2026.
- A vacina do Butantan (Butantan-DV) é de **dose única** e está no SUS desde 17/01/2026.
- Desde fevereiro de 2026, os profissionais de saúde da atenção primária estão sendo vacinados com ela.

**Quem é afetado e como.**

- Agora é mais provável haver funcionários com essa dose registrada.
- A pendência é falsa.
- Segundo a Nota Técnica 15/2026, a vacina do Butantan não pode completar o esquema de outra vacina de dengue. Pedir uma "2ª dose" pode levar a uma dose de outro produto que não está indicada.

**Fontes.**

- [Ministério da Saúde, Nota Técnica 15/2026 (erros de imunização com as vacinas dengue)](https://www.gov.br/saude/pt-br/vacinacao/notas-tecnicas/nota-tecnica-no-15-2026-cgfam-dpni-svsa-ms): Butantan em dose única, Takeda em duas doses, e a vacina do Butantan não completa o esquema de outra. Conferido pelo resumo da busca.
- [Agência Gov, vacinação de 1,2 milhão de profissionais de saúde contra a dengue (fev/2026)](https://agenciagov.ebc.com.br/noticias/202602/governo-do-brasil-inicia-vacinacao-de-1-2-milhao-de-profissionais-de-saude-contra-a-dengue-em-todos-os-estados). Conferido por busca.

**Recomendação: só documentar, e resolver por configuração.** Separar no catálogo "Dengue (Butantan-DV)", com 1 dose, e "Dengue (Qdenga)", com 2 doses, sem mexer no código. Pela mudança de público, vale fazer logo.

**Casos do golden que mudariam.** Nenhum.

<a id="influenza-campanha-nao-implementada"></a>

#### V12 · Influenza: regra de campanha prometida no catálogo não foi implementada

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** discutível · **Recomendação:** só documentar · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `influenza-campanha-nao-implementada`*

**O que acontece.**

- O texto da regra no catálogo promete que "a dose da temporada anterior conta como vencendo na campanha". O código, porém, usa só 12 meses a partir da data da dose.
- Com o relógio em 30/04/2027:
  - a dose de 15/08/2026 fica "em dia" até 15/08/2027;
  - a de 20/04/2026 já está "vencida".

**Quem é afetado.** O impacto é baixo: quem se vacinou tarde numa temporada só é lembrado perto do fim da campanha seguinte.

**Recomendação: só documentar.**

**Casos do golden que mudariam.** Nenhum.

<a id="dt-so-reforco-incompleta"></a>

#### V13 · dT: quem registra só o reforço fica "esquema incompleto"

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** média · **É bug?** discutível · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `dt-so-reforco-incompleta`*

**O que acontece.**

- Um reforço de dT aplicado hoje, com numeração automática, fica "incompleta 1/3" e pede a próxima dose em 60 dias.
- Registrado como "3ª dose", continua "incompleta 1/3", e a ficha mostra "válida até 30/04/2037" ao lado de "Esquema incompleto".

**Quem é afetado e como.** É o fluxo normal para quase todo funcionário adulto.

- O catálogo diz "Esquema de infância completo: só o reforço decenal", mas o sistema não tem como registrar "esquema anterior completo, sem datas":
  - toda dose exige data;
  - digitar o número 3 não completa nada;
  - a dispensa vira "Não se aplica" e perde o controle do reforço de 10 anos.
- **Efeitos:**
  - pendência falsa numa vacina obrigatória da NR-32 para boa parte do quadro;
  - incentivo a inventar datas de doses antigas;
  - a tela pede uma dose de dT em 60 dias para quem acabou de tomar o reforço. Segundo o Ministério da Saúde, quem tem esquema completo só precisa de reforço a cada 10 anos, então doses extras não estão indicadas e aumentam as reações locais.

**Fonte.** [Ministério da Saúde, calendário do adulto](https://www.gov.br/saude/pt-br/vacinacao/calendario-tecnico/calendario-tecnico-nacional-de-vacinacao-adulto): "Com esquema básico completo, 1 dose de reforço com dT a cada 10 anos". Conferido por busca.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.** Antes, o dono decide como registrar o esquema da infância completo e comprovado, sem datas. Duas opções:

- um registro próprio, como a dispensa, mas que conta como esquema completo e mantém o reforço pela data da última dose;
- um rótulo de dose "Reforço" que encerra o esquema.

Enquanto isso, explicar ao RH que "incompleta 1/3" no dT, com reforço recente, não pede dose nova. **Nenhum diff.**

**Casos do golden que mudariam.** Depende do desenho escolhido; o mais provável é mudar só casos novos.

<a id="hepb-nao-respondedor-confirmado"></a>

#### V14 · Hepatite B: não respondedor confirmado é cobrado para sempre

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** média · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `hepb-nao-respondedor-confirmado`*

**O que acontece.**

- 6 doses (2024-2025) e 2 anti-HBs não reagentes ficam "incompleta 6/3", com próxima dose em 10/05/2025 e a nota "dose extra e nova sorologia".
- Com uma dispensa acrescentada, o status vira "Não se aplica".

**Quem é afetado e como.**

- A orientação, depois de 2 esquemas completos com anti-HBs negativo, é não vacinar mais, considerar a pessoa suscetível e pesquisar HBsAg.
- O sistema, ao contrário, mantém a pendência para sempre e pede mais doses.
- Se o RH usar a dispensa como saída, a tela mostra "Não se aplica" e esconde a informação que importa num acidente com material biológico: a pessoa é suscetível e precisa de imunoglobulina.

**Por que é bug.** O catálogo diz "não respondedor após 6 doses = suscetível (conduta pós-exposição)", mas o sistema não tem esse estado.

**Fontes.**

- [SMS Porto Alegre, nota técnica](https://prefeitura.poa.br/sites/default/files/usu_doc/hotsites/sms/vigilancia-em-saude/31080211-nota-vacina-hepatite-b-e-antihbs%20(1).pdf): sorologia negativa após o 2º esquema leva a não vacinar mais, considerar suscetível e testar HBsAg. Conferido por busca.
- [Guia anti-HBs, CSEB/USP](https://sites.usp.br/guiacseb/wp-content/uploads/sites/943/2023/09/Doc-tecnico_anti_HBs_vacinacao-31_08_2023-002.pdf): no máximo dois esquemas completos. Conferido pelo resumo da busca.

**Recomendação: corrigir nos dois sistemas, junto com a sorologia obrigatória** ([V7](#hepb-sem-anti-hbs-e-nao-respondedor)). Depois de 2 esquemas completos com anti-HBs negativo, mostrar um estado próprio ("não respondedor — suscetível"), parar de pedir dose e manter o destaque na ficha. **Nenhum diff.**

**Casos do golden que mudariam.** Só casos novos: o golden não tem 6 doses com 2 sorologias.

### 3.3 Enfermagem/CCIH (vigilância pós-alta de cirurgia)

O módulo liga para o paciente depois da cirurgia (contato de 30 dias e, quando há prótese, retornos de 60 e 90 dias), registra um questionário de sinais de infecção e calcula um alerta para a CCIH. As regras ficam em `modules/enfermagem/lib.php`, e as telas em `modules/enfermagem/pages/`.

**Leia os itens C6 a C9 juntos.** Eles mostram como a vigilância pode ser dada como feita sem que alguém tenha falado com o paciente, ou sem que o alerta chegue à CCIH.

<a id="enf-alerta-sinais-sem-questionario"></a>

#### C1 · Vermelhidão, dor e antibiótico informados sozinhos não geram alerta

**Alcança produção:** não · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `enf-alerta-sinais-sem-questionario`*

**O que acontece.**

- O alerta considera "questionário não preenchido" olhando só 4 das 7 respostas. Vermelhidão, dor e antibiótico informados sozinhos são ignorados.
- Das 17.496 combinações possíveis, 54 dão alerta vazio:
  - 38 têm vermelhidão, dor ou antibiótico marcados. Com data de contato, elas dariam 24 alertas amarelos e 14 vermelhos;
  - 14 só têm respostas "não";
  - 2 estão totalmente em branco.
- Exemplo: vermelhidão e dor sem data de contato dão alerta vazio. Com data, dariam **vermelho** (`combinacao/N-N-1-1-N-N-N-N`).

**Quem é afetado.** Ninguém, hoje.

- O único lugar que grava essas respostas é o questionário da ficha, e ele grava a data de contato junto. Essa data nunca fica vazia.
- A importação e o cadastro não gravam respostas.
- Nenhum outro código escreve nessa tabela. A busca cobriu `webapp/`, cron, seeds, migrações, backup e importação.
- Só uma carga manual por SQL criaria o caso, por exemplo para trazer o histórico da planilha.
- **Importa para o porte:** a regra do TS vai valer para o futuro escritor dessa tabela.

**Por que é bug.** O comentário diz "questionário ainda não preenchido", mas a condição olha 4 de 7 respostas, sem explicação. Uma única resposta "febre: não" já conta como preenchido.

**Recomendação: corrigir nos dois sistemas quando a tela migrar, junto com [C4](#enf-contar-sinais-sem-data).** A regra passa a ser "qualquer resposta gravada = questionário preenchido", de modo que um sinal informado nunca fica sem alerta. O alerta e o relatório usam a mesma regra.

<details>
<summary>Questionário preenchido = qualquer resposta (alerta e relatório) (50 linhas)</summary>

````diff
--- a/modules/enfermagem/lib.php
+++ b/modules/enfermagem/lib.php
@@ -191,6 +191,24 @@
 }
 
 /**
+ * O questionário de 30 dias foi preenchido? Há data de contato OU alguma das
+ * sete respostas gravada. Usado pelo alerta e pelos relatos do relatório,
+ * para os dois contarem o mesmo conjunto de cirurgias.
+ */
+function enf_questionario_preenchido(array $c): bool
+{
+    if (!empty($c['contato_data'])) {
+        return true;
+    }
+    foreach (['febre', 'vermelhidao', 'dor', 'secrecao', 'ferida_abriu', 'antibiotico', 'retorno_medico'] as $k) {
+        if (($c[$k] ?? null) !== null) {
+            return true;
+        }
+    }
+    return false;
+}
+
+/**
  * ALERTA a partir do questionário de 30 dias. É TRIAGEM, não diagnóstico.
  *
  *   '' (vazio)  → questionário ainda não preenchido (sem contato);
@@ -206,9 +224,10 @@
  */
 function enf_alerta(array $c): string
 {
-    // Sem contato/questionário: não há alerta ainda.
-    if (empty($c['contato_data']) && $c['febre'] === null && $c['secrecao'] === null
-        && $c['retorno_medico'] === null && $c['ferida_abriu'] === null) {
+    // Sem contato/questionário: não há alerta ainda. Qualquer resposta
+    // gravada (inclusive vermelhidão, dor ou antibiótico sozinhos) conta como
+    // questionário preenchido — sinal informado nunca fica sem alerta.
+    if (!enf_questionario_preenchido($c)) {
         return '';
     }
 
@@ -347,7 +366,7 @@
         $z[$c['_status']]++;
         $z['tent_total'] += count($c['_tentativas']);
 
-        if (!empty($c['contato_data'])) {
+        if (enf_questionario_preenchido($c)) {
             if ((int) ($c['febre'] ?? 0) === 1)       { $z['febre']++; }
             if ((int) ($c['vermelhidao'] ?? 0) === 1) { $z['vermelhidao']++; }
             if ((int) ($c['dor'] ?? 0) === 1)         { $z['dor']++; }
````

</details>

**Casos do golden que mudariam.** Exatamente 56.

- **`enf_alerta`: 55 casos.**
  - 52 combinações passam de vazio para algum alerta: 38 viram amarelo ou vermelho (por exemplo, `combinacao/N-N-1-1-N-N-N-N` vira vermelho) e 14 viram verde.
  - `fora_do_dominio/so_vermelhidao_sem_contato` vira amarelo.
  - `so_dor_e_antibiotico_sem_contato` vira vermelho.
  - `chaves_ausentes/vazio` continua vazio, mas perde 4 avisos do PHP.
- **`enfermagem`: 1 caso.** `enf_contar/memoria/sinais_sem_data_de_contato`: os 7 relatos passam de 0 para 1.
- Este diff mexe no mesmo trecho do diff de [C6](#enf-sinais-60-90-sem-alerta) (ver a [seção 6.3](#63-divergências-entre-as-análises)).

<a id="enf-contato-data-zero"></a>

#### C2 · Data de contato "0" e "0000-00-00"

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** discutível · **Recomendação:** manter como está · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `enf-contato-data-zero`*

**O que acontece.**

- Data de contato "0" conta como "sem contato".
- Data "0000-00-00" conta como "contato feito": o alerta sai verde (ou amarelo, com febre) e o status sai "realizado".
- A data aparece em branco na ficha.

**Quem é afetado.**

- "0" é inalcançável: a tela troca por hoje, e a coluna nunca devolve "0".
- "0000-00-00" só entra com o banco fora do modo estrito, por um envio forjado ou por um navegador sem calendário.
- No VPS, onde o modo é estrito, isso dá erro 500 (testado). O modo do banco da hospedagem atual não está documentado.
- **Efeito:** cosmético. Quando acontece, há respostas gravadas junto, então tratar como contato feito é a leitura correta. O defeito real é a data ilegível e, no modo estrito, um erro 500 em vez de uma mensagem.

**Por que não é bug (discutível).** As funções tratam vazio e nulo igual de propósito. O autor já sabia da data zero, porque a função que formata datas a trata como vazia, mas não validou a entrada.

**Recomendação: manter como está.**

- No porte, ler a data como texto e tratar "0000-00-00" como "contato feito sem data", nunca como data inválida que apague o alerta.
- Validar a data na entrada.
- O diff abaixo, **opcional**, fecha no PHP a data zero no questionário. O diff de [C12](#enf-datas-ano-digitado-errado) é mais amplo.

````diff
--- a/modules/enfermagem/pages/paciente.php
+++ b/modules/enfermagem/pages/paciente.php
@@ -60,6 +60,14 @@
         core_require('ccih.manage');
         $res = $enum('contato_resultado', ['atendeu', 'whatsapp']) ?? 'atendeu';
         $cd  = $dataPost('contato_data') ?? date('Y-m-d');
+        // Data do contato entre a cirurgia e hoje. Barra digitação errada
+        // (ano 0026, mês trocado) e a data "zero": '0000-00-00' vira
+        // '-0001-11-30' no strtotime e, num MySQL sem modo estrito, era
+        // gravada como '0000-00-00' — contato "feito" sem data na ficha.
+        if ($cd < (string) $cir['data_cirurgia'] || $cd > date('Y-m-d')) {
+            Flash::set('error', 'Data do contato inválida: precisa estar entre a data da cirurgia e hoje.');
+            core_redirect($voltar);
+        }
         DB::execute(
             'UPDATE enf_cirurgias SET contato_data=?, contato_resultado=?, febre=?, vermelhidao=?, dor=?,
                     secrecao=?, ferida_abriu=?, antibiotico=?, retorno_medico=?, observacoes=? WHERE id=?',
````

**Casos do golden que mudariam.** Nenhum. `fora_do_dominio/contato_texto_zero` (vazio) e `contato_data_zero` (verde) ficam como estão, e o porte deve reproduzi-los.

<a id="enf-enum-maiusculas"></a>

#### C3 · "PUS"/"REINTERNACAO" em maiúsculas não contam como sinal forte

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** não · **Recomendação:** só documentar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `enf-enum-maiusculas`*

**O que acontece.** Em memória, secreção "PUS" ou retorno "REINTERNACAO" em maiúsculas não contam como sinal forte.

**Quem é afetado.** Ninguém.

- Testado no banco real, com e sem o modo estrito: a coluna de lista devolve sempre "pus" e "reinternacao" em minúsculas, e o alerta sai vermelho.
- A tela só aceita minúsculas.
- A importação não traz esses campos, então a hipótese do README ("de um import") não se aplica.

**Por que não é bug.** O próprio banco normaliza.

**Recomendação: só documentar.** Anotar no README que o caso só existe em memória. **Nenhum diff.**

**Casos do golden que mudariam.** Nenhum.

<a id="enf-contar-sinais-sem-data"></a>

#### C4 · Relatório: sinais sem data de contato entram no alerta mas não nos relatos

**Alcança produção:** não · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `enf-contar-sinais-sem-data`*

**O que acontece.** Lida do banco, uma cirurgia com 7 sinais gravados e sem data de contato aparece assim no relatório mensal:

- **seção 5 (alertas):** vermelho;
- **seção 4 (relatos dos pacientes):** zero.

Ou seja, o relatório mostra um alerta vermelho sem nenhum relato que o explique.

**Quem é afetado.** Ninguém, hoje. A prova é a mesma de [C1](#enf-alerta-sinais-sem-questionario).

**Recomendação: corrigir nos dois sistemas, com o mesmo diff de [C1](#enf-alerta-sinais-sem-questionario).**

**Casos do golden que mudariam.** `enf_contar/memoria/sinais_sem_data_de_contato`: os relatos passam de 0 para 1. Esse caso já está contado nos 56 do item C1.

<a id="enf-indicadores-mes-invalido"></a>

#### C5 · Relatório com mês 13 (erro) ou mês 0 (período invertido)

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir só no TS (exceção aprovada) · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `enf-indicadores-mes-invalido`*

**O que acontece.** O relatório com mês 13 dá erro de tipo. Com mês 0, monta o período invertido de 2027-00-01 a 2026-12-31 e conta zero cirurgias no mês.

**Quem é afetado.** Ninguém. A tela troca mês inválido pelo mês atual (`relatorio.php:12`), e é o único chamador.

**Recomendação: corrigir só no TS.**

- O TS valida mês (1 a 12) e ano no contrato da rota.
- A tela do TS repete a regra da tela PHP (mês inválido vira o mês atual).
- **Nenhum diff.**

**Casos do golden que mudariam.** 7 casos vão para `excecoes.json` como bug corrigido no TS: `enf_indicadores/2027-13` e `enf_indicadores/2027-00@<6 datas>`.

<a id="enf-sinais-60-90-sem-alerta"></a>

#### C6 · Sinais de infecção relatados nos retornos de 60/90 dias não geram alerta

**Alcança produção:** sim · **Severidade:** alta · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `enf-sinais-60-90-sem-alerta`*

**O que acontece.** Reproduzido pela tela, numa cópia do sistema:

- Cenário: cirurgia com prótese há 95 dias, questionário de 30 dias sem queixas, e retornos de 60 e 90 dias salvos com "Sinais de infecção relatados? = Sim".
- Resultado:
  - a ficha mostra "Contato realizado | Sem queixas";
  - o painel não cita o paciente;
  - a lista filtrada por "Avisar CCIH" também não.
- O sinal só aparece como um número somado na seção 6 do relatório.
- O servidor também aceita esses retornos para cirurgia sem prótese.

**Quem é afetado e como.**

- **A janela de risco:** pela regra da ANVISA, a cirurgia com implante de prótese mamária tem 90 dias de vigilância de infecção de sítio cirúrgico. É justamente a janela da infecção profunda e de órgão ou cavidade.
- **O que dá errado:** uma paciente com prótese que relata sinais aos 60 ou 90 dias aparece como "Sem queixas", e a CCIH só descobre se abrir a ficha.
- **Consequência:** sem avaliação da CCIH, o caso também não é classificado nem notificado num indicador de notificação nacional obrigatória.
- **Frequência e gravidade:** é evento raro, mas é exatamente o caso que a vigilância existe para pegar, e infecção de implante costuma exigir a retirada da prótese.

**Por que é bug.** O alerta é calculado "a partir do questionário de 30 dias". Os retornos de 60 e 90 dias ganharam um campo de sinais próprio, mas nada liga esse campo ao alerta. O roteiro manda "AVISAR CCIH no mesmo dia" quando há suspeita.

**Fontes.**

- [ANVISA, Nota Técnica 01/2026 (vigilância das IRAS)](https://www.gov.br/anvisa/pt-br/centraisdeconteudo/publicacoes/servicosdesaude/notas-tecnicas/notas-tecnicas-vigentes/nota-tecnica-01-2026-vigilancia-das-iras-02-01-2026.pdf): "O período de vigilância das ISC relacionadas às cirurgias cesarianas é de 30 dias após o procedimento, enquanto para as demais ISC de notificação nacional obrigatória (implante de prótese mamária...) o período de vigilância de 90 dias". Trecho obtido de resultado de busca; o PDF não abriu.
- [ANVISA, Nota Técnica 03/2026 (critérios diagnósticos)](https://www.gov.br/anvisa/pt-br/centraisdeconteudo/publicacoes/servicosdesaude/notas-tecnicas/notas-tecnicas-vigentes/nota-tecnica-03-2026-criterios-de-iras-02-01-2026.pdf): a análise atribuía a ela a lista com 90 dias, o que **não** foi confirmado. As buscas põem esse prazo nas notas 01/2026 e 02/2026.
- [SES-SC/CEMPI, CEMPI News nº 35](https://www.saude.sc.gov.br/index.php/pt/servicos/coordenacao-estadual-de-monitoramento-e-prevencao-de-infeccao-em-servicos-de-saude-cempi/cempi-news/cempi-news-n-35-novas-notas-tecnicas-anvisa-2026/download): em 2025 muitos serviços monitoravam por só 30 dias, independentemente de prótese; para implante de prótese mamária, 90 dias corridos. Paráfrase da busca.
- [CVE-SP, critérios diagnósticos de IRAS 2025](https://saude.sp.gov.br/resources/cve-centro-de-vigilancia-epidemiologica/areas-de-vigilancia/infeccao-hospitalar/2025/criteriosdiagnosticos_hospitalgeral_cve_2025.pdf): citada pela análise; não foi aberta na verificação.

**Recomendação: corrigir já no PHP.**

- A correção tem 3 linhas e só 3 casos do golden mudam.
- Com ela, um sinal informado no retorno de 60 ou 90 dias vira "AVISAR CCIH" (vermelho), com ou sem o questionário de 30 dias.
- Não restringir à prótese é escolha consciente, para falhar do lado seguro. Isso contraria o nome do caso `enf_contar/memoria/sinais_60_90_sem_protese_nao_contam`, e **o dono deve aprovar essa escolha**.
- A severidade seria média se a CCIH conferisse rotineiramente a seção 6 do relatório.

````diff
--- a/modules/enfermagem/lib.php
+++ b/modules/enfermagem/lib.php
@@ -203,9 +203,17 @@
  * secreção clara, uso de antibiótico após a alta, consulta extra por queixa.
  * A regra espelha o ROTEIRO ("OBSERVAR geralmente é secreção clara ou
  * consulta extra sem outros sinais") e as categorias do relatório.
+ *
+ * Sinais relatados nos retornos de 60/90 dias (prótese) também são FORTES:
+ * é a janela da ISC profunda/órgão-cavidade com implante (até 90 dias), e
+ * valem mesmo sem o questionário de 30 dias.
  */
 function enf_alerta(array $c): string
 {
+    if ((int) ($c['contato60_sinais'] ?? 0) === 1 || (int) ($c['contato90_sinais'] ?? 0) === 1) {
+        return 'vermelho';
+    }
+
     // Sem contato/questionário: não há alerta ainda.
     if (empty($c['contato_data']) && $c['febre'] === null && $c['secrecao'] === null
         && $c['retorno_medico'] === null && $c['ferida_abriu'] === null) {
````

**Casos do golden que mudariam.**

- **`enf_alerta`:** nenhum dos 17.514 casos, porque eles não têm esses campos.
- **`enfermagem`:** exatamente 3 casos:
  - `enf_contar/memoria/retorno_90_com_sinais`: verde de 1 para 0 e vermelho de 0 para 1;
  - `sinais_60_90_sem_protese_nao_contam`: vermelho de 0 para 1;
  - `protese_texto_e_sinais_texto`: vermelho de 0 para 1.
- Convém acrescentar ao teste casos com sinais de 60/90 dias.

Verificado pela tela: com a correção, a ficha mostra "AVISAR CCIH", e o paciente aparece no painel e na lista vermelha.

<a id="enf-retorno-60-90-falha-vira-realizado"></a>

#### C7 · Retorno de 60/90 dias fica "Realizado" mesmo quando ninguém atendeu

**Alcança produção:** sim · **Severidade:** alta · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `enf-retorno-60-90-falha-vira-realizado`*

**O que acontece.** Reproduzido pela tela, numa cópia do sistema:

- Cenário: cirurgia com prótese há 95 dias. O retorno de 60 dias foi salvo com o resultado "NÃO ATENDEU" e a pergunta de sinais em branco.
- O que fica gravado no banco:
  - data do retorno = hoje;
  - resultado = não atendeu;
  - sinais = "não".
- Resultado na tela: o selo do retorno mostra **"Realizado"**.

**Quem é afetado e como.**

- **Por que acontece:** esse formulário é o **único** jeito de registrar uma ligação de 60 ou 90 dias que falhou, porque o formulário de tentativa só serve para o contato de 30 dias.
- **O que dá errado:** uma única ligação sem resposta encerra o retorno sem que ninguém tenha falado com a paciente.
- **Onde o erro aparece:** o caso some de "Retornos vencidos" no painel e entra como contato realizado no relatório.
- **Somado ao item anterior:** a janela de 31 a 90 dias fica praticamente sem vigilância.
- **Frequência provável: alta.** Ligação sem resposta é comum, e o próprio módulo prevê até 3 tentativas no contato de 30 dias.

**Por que é bug.** O comentário diz "pendente quando já venceu e não há contato", e o sistema já separa resultados de sucesso e de falha. Gravar a data numa ligação que falhou é descuido.

**Fontes.**

- [ANVISA, Nota Técnica 01/2026](https://www.gov.br/anvisa/pt-br/centraisdeconteudo/publicacoes/servicosdesaude/notas-tecnicas/notas-tecnicas-vigentes/nota-tecnica-01-2026-vigilancia-das-iras-02-01-2026.pdf): 90 dias de vigilância para implante de prótese mamária. Por busca.
- [CEMPI News nº 35](https://www.saude.sc.gov.br/index.php/pt/servicos/coordenacao-estadual-de-monitoramento-e-prevencao-de-infeccao-em-servicos-de-saude-cempi/cempi-news/cempi-news-n-35-novas-notas-tecnicas-anvisa-2026/download).

**Recomendação: corrigir já no PHP.** A correção mexe em dois lugares:

- **na tela:** o retorno só é fechado quando alguém falou com a paciente. A falha vira só uma tentativa, e "sinais" sem resposta fica como "não perguntado";
- **na regra:** "Realizado" passa a exigir um resultado de sucesso. Isso conserta também os registros já gravados com falha.

Antes de aplicar, revisar o que já está gravado com a consulta da [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura).

**Furos que o diff não fecha:**

- não há saída "não localizado" para 60 e 90 dias. Depois de várias falhas, o caso fica "Vencido — ligar" para sempre. É o lado seguro, mas gera ruído;
- um retorno de 60 dias registrado no 35º dia já fica "Realizado" ([C10](#enf-contato-antes-do-dia-30)).

<details>
<summary>Retorno 60/90 só fecha quando falou com o paciente (56 linhas)</summary>

````diff
--- a/modules/enfermagem/lib.php
+++ b/modules/enfermagem/lib.php
@@ -149,13 +149,18 @@
 
     $c['_status'] = enf_status($c, $tents);
     $c['_alerta'] = enf_alerta($c);
-    // Retornos 60/90: só prótese; 'pendente' quando já venceu e não há contato.
+    // Retornos 60/90: só prótese; 'vencido' quando já venceu e não há contato.
+    // 'realizado' só quando de fato falou com o paciente: uma tentativa sem
+    // sucesso (NÃO ATENDEU, CAIXA POSTAL...) não fecha o retorno. Resultado
+    // NULL (linha sem resultado gravado) continua contando como contato.
     $hoje = date('Y-m-d');
+    $falou = static fn ($data, $res): bool => !empty($data)
+        && ($res === null || enf_resultado_sucesso((string) $res));
     $c['_r60'] = $protese
-        ? ($c['contato60_data'] ? 'realizado' : ($hoje >= $c['_ligar_60'] ? 'vencido' : 'aguardando'))
+        ? ($falou($c['contato60_data'], $c['contato60_resultado'] ?? null) ? 'realizado' : ($hoje >= $c['_ligar_60'] ? 'vencido' : 'aguardando'))
         : 'na';
     $c['_r90'] = $protese
-        ? ($c['contato90_data'] ? 'realizado' : ($hoje >= $c['_ligar_90'] ? 'vencido' : 'aguardando'))
+        ? ($falou($c['contato90_data'], $c['contato90_resultado'] ?? null) ? 'realizado' : ($hoje >= $c['_ligar_90'] ? 'vencido' : 'aguardando'))
         : 'na';
 
     return $c;
--- a/modules/enfermagem/pages/paciente.php
+++ b/modules/enfermagem/pages/paciente.php
@@ -91,16 +91,22 @@
         $pref = $op === 'c60' ? 'contato60' : 'contato90';
         $res  = $enum('resultado', array_keys(enf_resultados())) ?? 'atendeu';
         $cd   = $dataPost('data') ?? date('Y-m-d');
-        $sinais = $simNao('sinais') ?? 0;
-        DB::execute(
-            "UPDATE enf_cirurgias SET {$pref}_data=?, {$pref}_resultado=?, {$pref}_sinais=? WHERE id=?",
-            [$cd, $res, $sinais, $id]
-        );
+        $falou = enf_resultado_sucesso($res);
+        // Só fecha o retorno quando falou com o paciente; sem resposta à
+        // pergunta dos sinais grava NULL ("não perguntado"), não "Não".
+        if ($falou) {
+            DB::execute(
+                "UPDATE enf_cirurgias SET {$pref}_data=?, {$pref}_resultado=?, {$pref}_sinais=? WHERE id=?",
+                [$cd, $res, $simNao('sinais'), $id]
+            );
+        }
         DB::execute(
             'INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso, created_by) VALUES (?,?,?,?,?,?)',
-            [$id, $fase, $cd, $res, enf_resultado_sucesso($res) ? 1 : 0, enf_uid()]
+            [$id, $fase, $cd, $res, $falou ? 1 : 0, enf_uid()]
         );
-        Flash::set('success', 'Retorno de ' . ($op === 'c60' ? '60' : '90') . ' dias registrado.');
+        Flash::set('success', $falou
+            ? 'Retorno de ' . ($op === 'c60' ? '60' : '90') . ' dias registrado.'
+            : 'Tentativa registrada; o retorno de ' . ($op === 'c60' ? '60' : '90') . ' dias continua pendente.');
         core_redirect($voltar);
     }
 
````

</details>

**Casos do golden que mudariam.** Nenhum. Um resultado vazio com data continua "realizado". Vale acrescentar um caso "retorno de 60 dias, não atendeu".

<a id="enf-tentativa-sucesso-sem-questionario"></a>

#### C8 · Tentativa "Atendeu" sem questionário fecha o contato de 30 dias sem respostas

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `enf-tentativa-sucesso-sem-questionario`*

**O que acontece.** Reproduzido pela tela, para uma cirurgia de 40 dias atrás:

- uma tentativa do contato de 30 dias registrada como "ATENDEU", sem o questionário, mostra "Contato realizado | —";
- o formulário de tentativa some;
- o painel deixa de citar o paciente.

Casos no golden: `enf_status/sucesso_d30` = realizado.

**Quem é afetado e como.**

- O caso conta como vigilância realizada e infla o "% de vigilância pós-alta realizada" do relatório.
- Sai da fila de ligação e nunca terá alerta.
- Se o paciente relatou uma queixa e o questionário ficou para depois, a CCIH não é avisada.
- **Frequência provável:** plausível. Basta registrar a ligação primeiro e esquecer o questionário.

**Por que é bug.** O status por tentativa de sucesso é intencional. O que não é intencional é a tela aceitar sucesso no formulário de tentativa, contra a instrução escrita nela mesma ("Se falou, use o questionário ao lado").

**Recomendação: corrigir já no PHP, só na tela.**

- O formulário de tentativa do contato de 30 dias deixa de oferecer e de aceitar "Atendeu" e "WhatsApp". Quem falou com o paciente usa o questionário, que já grava a tentativa de sucesso.
- Para revisar o que já está gravado, usar a consulta da [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura).

````diff
--- a/modules/enfermagem/pages/paciente.php
+++ b/modules/enfermagem/pages/paciente.php
@@ -46,6 +46,14 @@
             Flash::set('error', 'Escolha o resultado da tentativa.');
             core_redirect($voltar);
         }
+        // Falou com o paciente no contato de 30 dias? Então é o questionário
+        // (que já grava a tentativa de sucesso). Uma tentativa de sucesso
+        // avulsa deixaria o status "realizado" sem nenhuma resposta: o
+        // paciente sai da fila de ligação e nunca recebe alerta.
+        if ($fase === 'd30' && enf_resultado_sucesso($res)) {
+            Flash::set('error', 'Conseguiu falar com o paciente? Preencha o questionário de 30 dias ao lado.');
+            core_redirect($voltar);
+        }
         DB::execute(
             'INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso, observacao, created_by)
              VALUES (?,?,?,?,?,?,?)',
@@ -222,7 +230,7 @@
                     <div class="col-7">
                         <label class="form-label small mb-1">Resultado</label>
                         <select class="form-select form-select-sm" name="resultado">
-                            <?php foreach (enf_resultados() as $k => $r): ?>
+                            <?php foreach (enf_resultados() as $k => $r): if ($r[1]) { continue; } ?>
                                 <option value="<?= $k ?>"><?= core_e($r[0]) ?></option>
                             <?php endforeach; ?>
                         </select>
````

**Casos do golden que mudariam.** Nenhum.

<a id="enf-questionario-em-branco-sem-queixas"></a>

#### C9 · Questionário com perguntas sem resposta vira "Sem queixas"

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `enf-questionario-em-branco-sem-queixas`*

**O que acontece.** Reproduzido pela tela. As 7 perguntas foram deixadas em "—" e a data em branco. O sistema gravou:

- a data de contato como hoje;
- as 7 respostas vazias;
- uma tentativa "atendeu" com sucesso.

A ficha mostra "Contato realizado | Sem queixas". No total, 190 combinações com data e ao menos uma pergunta em branco dão alerta verde.

**Quem é afetado e como.** É uma falsa tranquilidade.

- Uma ligação interrompida ou feita pela metade aparece como "Sem queixas" e como vigilância realizada, e a CCIH não olha esses casos.
- O dano está nas perguntas que não foram feitas.
- **Frequência provável:** plausível.

**Por que é bug.** O banco documenta "vazio = não perguntado", e o roteiro manda "faça TODAS, na ordem". A intenção era que "não perguntado" não valesse como "não".

**Recomendação: corrigir já no PHP, só na tela.**

- As 7 perguntas passam a ser obrigatórias, no navegador e no servidor. Uma ligação que caiu vira tentativa ("PACIENTE DESLIGOU").
- **Decisão da CCIH:** uma resposta parcial por WhatsApp deixa de poder ser salva.
- Para revisar o que já está gravado, usar a consulta da [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura).
- No porte, aplicar a mesma validação no contrato do formulário.

<details>
<summary>Questionário exige as 7 respostas (84 linhas)</summary>

````diff
--- a/modules/enfermagem/pages/paciente.php
+++ b/modules/enfermagem/pages/paciente.php
@@ -60,13 +60,24 @@
         core_require('ccih.manage');
         $res = $enum('contato_resultado', ['atendeu', 'whatsapp']) ?? 'atendeu';
         $cd  = $dataPost('contato_data') ?? date('Y-m-d');
+        $resp = [
+            $simNao('febre'), $simNao('vermelhidao'), $simNao('dor'),
+            $enum('secrecao', ['nao', 'clara', 'pus']), $simNao('ferida_abriu'), $simNao('antibiotico'),
+            $enum('retorno_medico', ['nao', 'rotina', 'extra', 'reinternacao', 'reoperacao']),
+        ];
+        // O roteiro manda fazer TODAS as perguntas. Pergunta sem resposta
+        // (NULL = "não perguntado") contaria como "não" e o alerta sairia
+        // "Sem queixas" sem ter perguntado. Ligação interrompida = tentativa
+        // ("PACIENTE DESLIGOU"), não questionário.
+        if (in_array(null, $resp, true)) {
+            Flash::set('error', 'Responda as 7 perguntas do questionário antes de salvar. Se a ligação caiu, registre uma tentativa.');
+            core_redirect($voltar);
+        }
         DB::execute(
             'UPDATE enf_cirurgias SET contato_data=?, contato_resultado=?, febre=?, vermelhidao=?, dor=?,
                     secrecao=?, ferida_abriu=?, antibiotico=?, retorno_medico=?, observacoes=? WHERE id=?',
             [
-                $cd, $res, $simNao('febre'), $simNao('vermelhidao'), $simNao('dor'),
-                $enum('secrecao', ['nao', 'clara', 'pus']), $simNao('ferida_abriu'), $simNao('antibiotico'),
-                $enum('retorno_medico', ['nao', 'rotina', 'extra', 'reinternacao', 'reoperacao']),
+                $cd, $res, ...$resp,
                 mb_substr(trim((string) ($_POST['observacoes'] ?? '')), 0, 5000) ?: null, $id,
             ]
         );
@@ -137,8 +148,8 @@
 $alertaMeta  = enf_alerta_meta();
 $temContato  = !empty($c['contato_data']);
 
-$selNota = static function (?int $v, string $name, bool $enabled): string {
-    $dis = $enabled ? '' : 'disabled';
+$selNota = static function (?int $v, string $name, bool $enabled, bool $obrigatorio = false): string {
+    $dis = ($enabled ? '' : 'disabled') . ($obrigatorio ? ' required' : '');
     $o = static fn ($val, $lbl) => '<option value="' . $val . '"' . ($v === ($val === '' ? null : (int) $val) ? ' selected' : '') . '>' . $lbl . '</option>';
     return '<select class="form-select form-select-sm" name="' . $name . '" ' . $dis . '>'
         . $o('', '—') . $o('1', 'Sim') . $o('0', 'Não') . '</select>';
@@ -268,19 +279,19 @@
 
                     <div class="col-6 col-md-4">
                         <label class="form-label small fw-semibold">1. Febre ≥ 37,8 °C</label>
-                        <?= $selNota($c['febre'] !== null ? (int) $c['febre'] : null, 'febre', $podeMexer) ?>
+                        <?= $selNota($c['febre'] !== null ? (int) $c['febre'] : null, 'febre', $podeMexer, true) ?>
                     </div>
                     <div class="col-6 col-md-4">
                         <label class="form-label small fw-semibold">2. Vermelhidão/calor/inchaço</label>
-                        <?= $selNota($c['vermelhidao'] !== null ? (int) $c['vermelhidao'] : null, 'vermelhidao', $podeMexer) ?>
+                        <?= $selNota($c['vermelhidao'] !== null ? (int) $c['vermelhidao'] : null, 'vermelhidao', $podeMexer, true) ?>
                     </div>
                     <div class="col-6 col-md-4">
                         <label class="form-label small fw-semibold">3. Dor piorando</label>
-                        <?= $selNota($c['dor'] !== null ? (int) $c['dor'] : null, 'dor', $podeMexer) ?>
+                        <?= $selNota($c['dor'] !== null ? (int) $c['dor'] : null, 'dor', $podeMexer, true) ?>
                     </div>
                     <div class="col-6 col-md-4">
                         <label class="form-label small fw-semibold">4. Secreção (líquido)</label>
-                        <select class="form-select form-select-sm" name="secrecao" <?= $podeMexer ? '' : 'disabled' ?>>
+                        <select class="form-select form-select-sm" name="secrecao" required <?= $podeMexer ? '' : 'disabled' ?>>
                             <option value="">—</option>
                             <?php foreach (enf_secrecao_opcoes() as $k => $lbl): ?>
                                 <option value="<?= $k ?>" <?= ($c['secrecao'] ?? '') === $k ? 'selected' : '' ?>><?= core_e($lbl) ?></option>
@@ -289,15 +300,15 @@
                     </div>
                     <div class="col-6 col-md-4">
                         <label class="form-label small fw-semibold">5. Ferida abriu</label>
-                        <?= $selNota($c['ferida_abriu'] !== null ? (int) $c['ferida_abriu'] : null, 'ferida_abriu', $podeMexer) ?>
+                        <?= $selNota($c['ferida_abriu'] !== null ? (int) $c['ferida_abriu'] : null, 'ferida_abriu', $podeMexer, true) ?>
                     </div>
                     <div class="col-6 col-md-4">
                         <label class="form-label small fw-semibold">6. Usou antibiótico</label>
-                        <?= $selNota($c['antibiotico'] !== null ? (int) $c['antibiotico'] : null, 'antibiotico', $podeMexer) ?>
+                        <?= $selNota($c['antibiotico'] !== null ? (int) $c['antibiotico'] : null, 'antibiotico', $podeMexer, true) ?>
                     </div>
                     <div class="col-12 col-md-8">
                         <label class="form-label small fw-semibold">7. Voltou ao médico</label>
-                        <select class="form-select form-select-sm" name="retorno_medico" <?= $podeMexer ? '' : 'disabled' ?>>
+                        <select class="form-select form-select-sm" name="retorno_medico" required <?= $podeMexer ? '' : 'disabled' ?>>
                             <option value="">—</option>
                             <?php foreach (enf_retorno_opcoes() as $k => $lbl): ?>
                                 <option value="<?= $k ?>" <?= ($c['retorno_medico'] ?? '') === $k ? 'selected' : '' ?>><?= core_e($lbl) ?></option>
````

</details>

**Casos do golden que mudariam.** Nenhum. Este diff mexe no mesmo trecho do diff de [C2](#enf-contato-data-zero) (ver a [seção 6.3](#63-divergências-entre-as-análises)).

<a id="enf-contato-antes-do-dia-30"></a>

#### C10 · Contato registrado antes do 30º dia encerra a vigilância de 30 dias

**Alcança produção:** sim · **Severidade:** média · **Confiança:** média · **É bug?** discutível · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `enf-contato-antes-do-dia-30`*

**O que acontece.** Reproduzido pela tela:

- **Contato no 10º dia:** numa cirurgia de 10 dias atrás, um questionário sem queixas salvo hoje mostra "Contato realizado | Sem queixas", e o formulário de tentativa some.
- **Retorno de 60 dias no 35º dia:** numa prótese de 35 dias atrás, o retorno de 60 dias salvo com "atendeu" já fica "Realizado".
- **Datas impossíveis aceitas como contato realizado:**
  - "0026-12-07" é gravado como está;
  - "20226-12-07" vira 2006-12-07.

Caso no golden: `enf_status/contato_registrado`, com cirurgia em 2027-01-01 e contato em 2027-01-20, dá "realizado".

**Quem é afetado e como.**

- **A janela:** a infecção incisional superficial é vigiada nos primeiros 30 dias. Um "sem queixas" no 10º dia não cobre os dias 11 a 30.
- **O que dá errado:** o sistema para de pedir a ligação de 30 dias. Uma infecção que apareça depois fica fora da vigilância e do numerador da taxa.
- **Retornos:** o mesmo vale para o retorno de 60 dias feito no 35º dia.
- **Frequência:** ocasional, por ligação antecipada, paciente que liga antes ou data digitada errada.

**Por que é discutível.** O próprio sistema agenda "Ligar a partir de" para cirurgia + 30 dias, e os retornos para +60 e +90. A intenção, portanto, é que o contato aconteça depois de cada marco. Mas nada diz se a CCIH aceita contato antecipado como política.

**Fontes.**

- [Proqualis/Fiocruz, ficha do indicador de ISC incisional superficial em cesarianas](https://proqualis.fiocruz.br/sites/proqualis.fiocruz.br/files/9Taxa%20de%20infec%C3%A7%C3%A3o%20de%20s%C3%ADtio%20cir%C3%BArgico%20incisional%20superficial%20em%20cesarianas.pdf): "Ocorre nos primeiros 30 dias após o procedimento cirúrgico". Por busca.
- [CDC/NHSN, checklist de ISC 2026](https://www.cdc.gov/nhsn/pdfs/checklists/2026-NHSN-Surgical-Site-Infection-SSI-Checklist.pdf): até 30 dias após o procedimento, "where day 1 = the procedure date". Por busca.

**Recomendação: corrigir nos dois sistemas, com decisão da CCIH.** Há duas saídas:

- bloquear o questionário antes do 30º dia;
- aceitá-lo sem encerrar a vigilância. O alerta de uma queixa antecipada continua saindo.

O diff abaixo faz a segunda opção para o contato de 30 dias, contando a data da cirurgia como dia 1.

- **Efeito colateral:** como há um só conjunto de respostas, o segundo questionário sobrescreve o primeiro. Uma queixa do 10º dia some se o 31º vier sem queixas. O porte pode guardar um questionário por contato.
- **Fica de fora:** a mesma regra deveria valer para os retornos de 60 e 90 dias, e isso não está no diff.
- **Aplicar junto** a validação de data ([C12](#enf-datas-ano-digitado-errado)).
- **Atenção:** este diff adota a contagem "dia 1 = data da cirurgia", que o item [C14](#enf-vigilancia-d1) recomenda não mudar sem decisão da CCIH (ver a [seção 6.3](#63-divergências-entre-as-análises)).

````diff
--- a/modules/enfermagem/lib.php
+++ b/modules/enfermagem/lib.php
@@ -168,13 +168,19 @@
  *   em_andamento   → há tentativa d30 sem sucesso, ainda dentro das 3;
  *   ligar          → já passou dos 30 dias e ninguém ligou;
  *   aguardando     → ainda não fez 30 dias da cirurgia.
+ *
+ * Contato e tentativas ANTES do 30º dia (dia 1 = data da cirurgia, como na
+ * ANVISA) não fecham a vigilância: não cobrem o resto da janela de 30 dias,
+ * e a cirurgia volta para a fila no dia 30.
  */
 function enf_status(array $c, array $tents): string
 {
-    if (!empty($c['contato_data'])) {
+    $dia30 = enf_add_dias((string) $c['data_cirurgia'], 29);
+    if (!empty($c['contato_data']) && (string) $c['contato_data'] >= $dia30) {
         return 'realizado';
     }
-    $d30 = array_filter($tents, fn ($t) => ($t['fase'] ?? 'd30') === 'd30');
+    $d30 = array_filter($tents, fn ($t) => ($t['fase'] ?? 'd30') === 'd30'
+        && (string) ($t['data'] ?? $dia30) >= $dia30);
     foreach ($d30 as $t) {
         if ((int) $t['sucesso'] === 1) {
             return 'realizado';
````

**Casos do golden que mudariam.** Exatamente 1: `enf_status/contato_registrado` passa de "realizado" para "ligar".

<a id="enf-resultados-terminais"></a>

#### C11 · Óbito, recusa e cadastro duplicado tratados como tentativa comum

**Alcança produção:** sim · **Severidade:** média · **Confiança:** média · **É bug?** discutível · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `enf-resultados-terminais`*

**O que acontece.**

- Uma tentativa com resultado "faleceu", "recusou", "duplicado" ou "número incorreto" deixa o status "em andamento".
- Três tentativas "faleceu" dão "não localizado".
- Pela tela: depois de registrar "PACIENTE FALECEU", a ficha mostra "Em andamento | —" e o paciente continua no painel.

**Quem é afetado e como.**

- **Óbito:** um óbito dentro da janela de vigilância não gera aviso. Pode ser desfecho de uma infecção de órgão ou cavidade, que a CCIH deveria investigar, e a família pode receber novas ligações.
- **Recusa:** o roteiro diz "registre PACIENTE RECUSOU e não insista", mas o sistema continua pedindo ligação até completar 3 tentativas.
- **Frequência:** baixa (óbito) a moderada (recusa).

**Por que é discutível.** Esses resultados existem no menu, herdados da planilha, mas o status só distingue sucesso de falha, e não há comentário sobre tratá-los à parte.

**Recomendação: corrigir nos dois sistemas, depois de decidir com a CCIH.**

- A proposta cria um novo estado "Encerrado" e trata o óbito como "AVISAR CCIH".
- Isso muda o formato do relatório, com uma linha e uma chave novas.
- **Pontas soltas do diff:**
  - "duplicado" continua no denominador dos indicadores;
  - o formulário de tentativa continua aparecendo;
  - óbito relatado nos retornos de 60/90 dias não encerra os retornos.

<details>
<summary>Estado "Encerrado" e óbito como AVISAR CCIH (60 linhas)</summary>

````diff
--- a/modules/enfermagem/lib.php
+++ b/modules/enfermagem/lib.php
@@ -96,6 +96,7 @@
         'em_andamento'  => ['Em andamento',       'text-bg-info'],
         'realizado'     => ['Contato realizado',  'text-bg-success'],
         'nao_localizado'=> ['Não localizado',     'text-bg-secondary'],
+        'encerrado'     => ['Encerrado',          'text-bg-dark'],
     ];
 }
 
@@ -149,6 +150,11 @@
 
     $c['_status'] = enf_status($c, $tents);
     $c['_alerta'] = enf_alerta($c);
+    // Óbito relatado em qualquer ligação: a CCIH precisa saber (pode ser
+    // desfecho de uma ISC dentro da janela de vigilância).
+    if (in_array('faleceu', array_column($tents, 'resultado'), true)) {
+        $c['_alerta'] = 'vermelho';
+    }
     // Retornos 60/90: só prótese; 'pendente' quando já venceu e não há contato.
     $hoje = date('Y-m-d');
     $c['_r60'] = $protese
@@ -164,6 +170,8 @@
 /**
  * STATUS do contato de 30 dias, calculado (nunca digitado):
  *   realizado      → já falou com o paciente (tentativa de sucesso na fase d30);
+ *   encerrado      → paciente faleceu, recusou ou é cadastro duplicado (não
+ *                    adianta ligar de novo);
  *   nao_localizado → 3+ tentativas d30, nenhuma de sucesso;
  *   em_andamento   → há tentativa d30 sem sucesso, ainda dentro das 3;
  *   ligar          → já passou dos 30 dias e ninguém ligou;
@@ -180,6 +188,9 @@
             return 'realizado';
         }
     }
+    if (array_intersect(array_column($d30, 'resultado'), ['faleceu', 'recusou', 'duplicado'])) {
+        return 'encerrado';
+    }
     if (count($d30) >= 3) {
         return 'nao_localizado';
     }
@@ -317,7 +328,7 @@
         // 1. cirurgias
         'cirurgias' => 0, 'com_protese' => 0, 'sem_protese' => 0, 'sem_info_protese' => 0,
         // 2. contato 30 dias
-        'realizado' => 0, 'em_andamento' => 0, 'ligar' => 0, 'aguardando' => 0, 'nao_localizado' => 0,
+        'realizado' => 0, 'em_andamento' => 0, 'ligar' => 0, 'aguardando' => 0, 'nao_localizado' => 0, 'encerrado' => 0,
         // 3. tentativas
         'tent_total' => 0,
         // 4. relatos (sobre contatos realizados)
--- a/modules/enfermagem/pages/relatorio.php
+++ b/modules/enfermagem/pages/relatorio.php
@@ -31,6 +31,7 @@
     ['Pendente — já pode ligar', $M['ligar'], $A['ligar'], null, false],
     ['Aguardando os 30 dias', $M['aguardando'], $A['aguardando'], null, false],
     ['Não localizado após 3 tentativas', $M['nao_localizado'], $A['nao_localizado'], null, false],
+    ['Encerrado (faleceu / recusou / duplicado)', $M['encerrado'], $A['encerrado'], null, false],
     ['% de vigilância pós-alta realizada (indicador ANVISA)', enf_pct($M['pct_vigilancia']), enf_pct($A['pct_vigilancia']), null, false, true],
 
     ['3. TENTATIVAS DE LIGAÇÃO', null, null, null, true],
````

</details>

**Casos do golden que mudariam.** Exatamente 112 de `enfermagem`:

- todos os `enf_contar/*` (38) e `enf_indicadores/*` com saída (72) ganham a chave "encerrado", com 0 na maioria;
- `enf_derivar/fixture/cirurgia_17` passa de "não localizado" para "encerrado";
- `enf_contar/todas@*` e `sem_protese@*` passam a ter 1 "não localizado" (eram 2) e 1 "encerrado".

Este diff mexe no mesmo trecho do diff de [C7](#enf-retorno-60-90-falha-vira-realizado).

<a id="enf-datas-ano-digitado-errado"></a>

#### C12 · Datas com ano digitado errado aceitas sem aviso (contato, tentativas, retornos, data da cirurgia)

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `enf-datas-ano-digitado-errado`*

**O que acontece.** Reproduzido pela tela, numa cópia do sistema:

- **Data de contato:**
  - "20226-12-07" (ano com 5 dígitos) é gravada como 2006-12-07;
  - "0026-12-07" é gravada como está, e a ficha mostra "Contato realizado".
- **Data da cirurgia:**
  - "0026-12-01" é gravada como está;
  - "20261-12-01" vira 2001-12-01.
- **Efeito nos prazos:**
  - uma cirurgia com data 2062-12-01 (dígitos trocados) fica "aguardando" até 2062-12-31;
  - com 0026 ou 2001, cai direto em "ligar", e os retornos de 60/90 aparecem como vencidos.

**Quem é afetado e como.**

- **Campos atingidos:** questionário, tentativa, retornos de 60/90, avaliação da CCIH (data do diagnóstico) e data da cirurgia.
- **Como o erro entra:** todos são campos de data do navegador. O calendário do Chrome e do Edge deixa digitar até 6 dígitos no ano, e um ano digitado com 2 dígitos vira 00AA.
- **Importação:** soma 2000 ao ano de 2 dígitos, mas não limita o ano máximo ("01/12/2062" é aceito).
- **Efeitos:**
  - uma cirurgia cadastrada com ano futuro por engano fica "aguardando" por décadas, e o paciente nunca entra na fila de ligação nem no relatório do mês certo;
  - com ano no passado, a cirurgia sai do relatório do mês e cai direto em "ligar" ou "vencido";
  - uma data de contato errada fica gravada como contato realizado, inclusive antes da cirurgia;
  - nada avisa quem digitou.
- **Frequência:** ocasional, por erro de digitação.

**Por que é bug.** O `strtotime` foi usado para aceitar qualquer formato. O importador já valida com `checkdate`, o que mostra que a intenção era recusar data inválida.

**Recomendação: corrigir já no PHP.**

- A correção é só de tela, barata, e não muda nenhum caso do golden.
- **Regras:**
  - data vazia continua valendo "hoje" onde já valia;
  - data preenchida precisa ser AAAA-MM-DD válida, com ano entre 2000 e o ano seguinte. Senão, aparece uma mensagem e nada é gravado.
- **Limite de ano:** o limite "ano seguinte" para a data da cirurgia admite uma cirurgia marcada para janeiro. A CCIH pode preferir "até hoje".
- **Importador:** vale aplicar o mesmo limite de ano (não incluído no diff).
- **Atenção:** este diff e o de [C13](#enf-editar-data-strtotime) mexem nas mesmas linhas de `editar.php`, com limites diferentes. É preciso escolher um (ver a [seção 6.3](#63-divergências-entre-as-análises)).

<details>
<summary>Datas da CCIH: AAAA-MM-DD válida, ano entre 2000 e o ano seguinte (58 linhas)</summary>

````diff
diff --git a/modules/enfermagem/pages/editar.php b/modules/enfermagem/pages/editar.php
index 95fb954..393bfbf 100644
--- a/modules/enfermagem/pages/editar.php
+++ b/modules/enfermagem/pages/editar.php
@@ -20,8 +20,12 @@ if ($id > 0 && $cir === null) {
 if ($_SERVER['REQUEST_METHOD'] === 'POST') {
     Csrf::check();
 
-    $data = trim((string) ($_POST['data_cirurgia'] ?? ''));
-    $data = ($data !== '' && strtotime($data)) ? date('Y-m-d', (int) strtotime($data)) : '';
+    // Só AAAA-MM-DD válida, ano entre 2000 e o ano que vem (o strtotime
+    // aceitava ano '0026' e lia '20261-12-01' como 2001-12-01).
+    $dataBruta = trim((string) ($_POST['data_cirurgia'] ?? ''));
+    $data = (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $dataBruta, $m) === 1
+        && checkdate((int) $m[2], (int) $m[3], (int) $m[1])
+        && (int) $m[1] >= 2000 && (int) $m[1] <= (int) date('Y') + 1) ? $dataBruta : '';
     $medico   = mb_substr(trim((string) ($_POST['medico'] ?? '')), 0, 160);
     $paciente = mb_substr(trim((string) ($_POST['paciente'] ?? '')), 0, 200);
     $celular  = mb_substr(enf_celular((string) ($_POST['celular'] ?? '')), 0, 20);
@@ -31,7 +35,7 @@ if ($_SERVER['REQUEST_METHOD'] === 'POST') {
     $prazo    = enf_prazo_dias($protese === 1);
 
     $erros = [];
-    if ($data === '')      { $erros[] = 'Informe a data da cirurgia.'; }
+    if ($data === '')      { $erros[] = $dataBruta === '' ? 'Informe a data da cirurgia.' : 'Data da cirurgia inválida (confira o ano, com 4 dígitos).'; }
     if ($paciente === '')  { $erros[] = 'Informe o nome do paciente.'; }
     if ($medico === '')    { $erros[] = 'Informe o médico.'; }
     if ($proc === '')      { $erros[] = 'Escolha o procedimento.'; }
diff --git a/modules/enfermagem/pages/paciente.php b/modules/enfermagem/pages/paciente.php
index dd85392..661028b 100644
--- a/modules/enfermagem/pages/paciente.php
+++ b/modules/enfermagem/pages/paciente.php
@@ -32,9 +32,23 @@ if ($_SERVER['REQUEST_METHOD'] === 'POST') {
         $v = (string) ($_POST[$k] ?? '');
         return in_array($v, $ok, true) ? $v : null;
     };
-    $dataPost = static function (string $k): ?string {
+    // Data do formulário: vazia → null (o chamador decide o padrão); só
+    // AAAA-MM-DD de verdade, com ano entre 2000 e o ano que vem. O strtotime
+    // aceitava '0026-12-07' (ano com 2 dígitos) e lia '20226-12-07' (ano com
+    // 5 dígitos, que o <input type="date"> deixa digitar) como 2006-12-07,
+    // gravando outra data sem avisar.
+    $dataPost = static function (string $k) use ($voltar): ?string {
         $v = trim((string) ($_POST[$k] ?? ''));
-        return ($v !== '' && strtotime($v)) ? date('Y-m-d', (int) strtotime($v)) : null;
+        if ($v === '') {
+            return null;
+        }
+        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m) === 1
+            && checkdate((int) $m[2], (int) $m[3], (int) $m[1])
+            && (int) $m[1] >= 2000 && (int) $m[1] <= (int) date('Y') + 1) {
+            return $v;
+        }
+        Flash::set('error', 'Data inválida (' . $v . '). Confira o dia, o mês e o ano com 4 dígitos.');
+        core_redirect($voltar);
     };
 
     if ($op === 'tentativa') {
````

</details>

**Casos do golden que mudariam.** Nenhum. O comportamento do calendário do Chrome com ano de até 6 dígitos não foi testado num navegador por esta análise; o ano de 2 dígitos foi testado no Chrome 158 pela análise de datas ([D11](#ano-dois-digitos-0027)).

<a id="enf-editar-data-strtotime"></a>

#### C13 · Cadastro de cirurgia aceita 30/02, lê 01/02 como 2 de janeiro e aceita ano 0027

**Alcança produção:** sim · **Severidade:** média · **Confiança:** média · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `enf-editar-data-strtotime`*

**O que acontece.** No cadastro da cirurgia, a data é normalizada com `strtotime` (`editar.php:24`):

| Digitado | Gravado |
|---|---|
| "2027-02-30" | 2027-03-02 |
| "01/02/2027" | 2027-01-02 (2 de janeiro) |
| "0000-00-00" | data negativa, que o banco recusa (erro 500) |
| "0027-01-31" | 0027-01-31, aceito pelo banco |

**Quem é afetado e como.**

- **Como o erro entra:** o campo de data não tem limite mínimo nem máximo. Os formatos com barra só chegam por envio montado à mão, mas o ano 0027 chega pelo uso normal do Chrome (testado).
- **Regras desencontradas:** a importação valida com `checkdate`, então as duas entradas do mesmo dado têm regras diferentes.
- **Por que a data importa:** a data da cirurgia decide "ligar a partir de", "vigiar até", os retornos de 60/90 e o mês do indicador.
- **Efeitos do ano 0027:**
  - a cirurgia sai do indicador do mês, e o denominador fica errado;
  - aparece "ligar" já no dia do cadastro;
  - se a equipe ligar logo, o questionário de 30 dias é respondido cedo demais e encerra o contato.

**Por que é bug.** A intenção era normalizar a data, sem perceber que o `strtotime` aceita e corrige datas impossíveis e anos de 2 dígitos.

**Recomendação: corrigir já no PHP.**

- O diff exige ano a partir de 1900 e fecha o caminho do ano 0027.
- Vale também pôr `min="1900-01-01"` no campo.
- No TS, aplicar a mesma validação.
- Antes, contar quantos registros já têm data anterior a 1900 (consulta na [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura)).
- A confiança é média porque a frequência real do erro de digitação é desconhecida.
- **Escolher entre este diff e o de [C12](#enf-datas-ano-digitado-errado):** este cobre só a data da cirurgia e aceita a partir de 1900; o outro cobre também os contatos e aceita de 2000 ao ano seguinte.

````diff
diff --git a/modules/enfermagem/pages/editar.php b/modules/enfermagem/pages/editar.php
index 95fb954..b6885b1 100644
--- a/modules/enfermagem/pages/editar.php
+++ b/modules/enfermagem/pages/editar.php
@@ -20,8 +20,12 @@ if ($id > 0 && $cir === null) {
 if ($_SERVER['REQUEST_METHOD'] === 'POST') {
     Csrf::check();
 
+    // Só AAAA-MM-DD de calendário real (o campo é type="date"). O strtotime
+    // de antes lia 01/02/2027 como 2 de JANEIRO e 2027-02-30 como 02/03 —
+    // a data da cirurgia decide quando ligar (30 dias) e até quando vigiar.
     $data = trim((string) ($_POST['data_cirurgia'] ?? ''));
-    $data = ($data !== '' && strtotime($data)) ? date('Y-m-d', (int) strtotime($data)) : '';
+    $data = (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $data, $mm)
+             && (int) $mm[1] >= 1900 && checkdate((int) $mm[2], (int) $mm[3], (int) $mm[1])) ? $data : '';
     $medico   = mb_substr(trim((string) ($_POST['medico'] ?? '')), 0, 160);
     $paciente = mb_substr(trim((string) ($_POST['paciente'] ?? '')), 0, 200);
     $celular  = mb_substr(enf_celular((string) ($_POST['celular'] ?? '')), 0, 20);
````

**Casos do golden que mudariam.** Nenhum.

<a id="enf-vigilancia-d1"></a>

#### C14 · "Vigiar até" conta a data da cirurgia como dia 0 (janela mostrada com 1 dia a mais)

**Alcança produção:** sim · **Severidade:** nenhuma · **Confiança:** média · **É bug?** discutível · **Recomendação:** só documentar · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `enf-vigilancia-d1`*

**O que acontece.** Para uma cirurgia em 01/10/2026 com prótese, o sistema mostra "vigiar até 30/12/2026" (data + 90).

- Contando a data da cirurgia como dia 1, o 90º dia seria 29/12/2026 (data + 89); para 30 dias, data + 29.
- "Ligar a partir de" e os retornos de 60/90 seguem a mesma conta.

**Quem é afetado.** Ninguém, na prática.

- A janela mostrada tem 1 dia a mais, que é o lado conservador.
- "Vigiar até" é só exibição.
- Só importaria se alguém usasse essa data para encerrar um caso ou calcular um indicador.

**Por que é discutível.** O código usa a conta simples "data + N", sem referência à convenção "dia 1".

**Fontes.**

- [CDC/NHSN, checklist de ISC 2026](https://www.cdc.gov/nhsn/pdfs/checklists/2026-NHSN-Surgical-Site-Infection-SSI-Checklist.pdf): "within 30 days or 90 days after the NHSN operative procedure (where Day 1 = procedure date)". Por busca.
- [CDC/NHSN, perguntas frequentes](https://www.cdc.gov/nhsn/faqs/faq-ssi.html): o período é definido pela categoria do procedimento, não pela presença de implante. Por busca.
- [CVE-SP, critérios diagnósticos 2025](https://saude.sp.gov.br/resources/cve-centro-de-vigilancia-epidemiologica/areas-de-vigilancia/infeccao-hospitalar/2025/criteriosdiagnosticos_hospitalgeral_cve_2025.pdf): 30 ou 90 dias conforme o tipo de procedimento. O trecho literal "D1 = a data do procedimento", citado pela análise, **não** foi confirmado.
- [ANVISA, Nota Técnica 03/2026](https://www.gov.br/anvisa/pt-br/centraisdeconteudo/publicacoes/servicosdesaude/notas-tecnicas/notas-tecnicas-vigentes/nota-tecnica-03-2026-criterios-de-iras-02-01-2026.pdf): revisa os critérios de ISC. O texto integral não foi lido.

**Recomendação: só documentar.**

- Registrar no porte qual convenção vale ("data + N" ou "data + N − 1"), para não haver divergência silenciosa.
- Não mudar sem decisão da CCIH.
- **Para a CCIH conferir:**
  - a função `enf_prazo_dias` usa "tem prótese → 90 dias, senão 30";
  - o NHSN define pela categoria do procedimento;
  - a ANVISA (NT 01/2026, item [C6](#enf-sinais-60-90-sem-alerta)) põe 90 dias para as ISC de notificação nacional obrigatória, como o implante de prótese mamária.
  - A CCIH deve conferir na nota técnica vigente qual regra vale hoje no Brasil.

**Casos do golden que mudariam.** Se o dono decidir pela contagem "dia 1", mudariam as datas `_vigiar_ate` e `_ligar_*` e os status que dependem delas, em `enf_derivar/*` e `enf_status/*`. Se ficar só documentado, nada muda.

### 3.4 Fórmulas (indicadores do módulo de documentos)

O gestor escreve a fórmula de um indicador num campo de texto livre (`modules/documentos/views/indicators/form.php:166`), que é validado por `formula_validate` ao salvar. O valor é calculado por `formula_evaluate` em dois momentos: no lançamento mensal (`controllers/indicators.php:461`) e na importação CSV (`:1000`). O resultado vai para `doc_indicator_data.value` e **nunca é recalculado**.

Os diffs de fórmula foram escritos um por item. Dois deles mexem nas mesmas linhas ([F5](#formula-sqrt-negativo-nan) e [F8](#formula-validate-divisao-falsa)), por isso existe uma versão combinada no [Apêndice A](#apêndice-a-diffs-combinados).

<a id="formula-menos-unario"></a>

#### F1 · Sinal de menos depois de / ou ^ engole a conta seguinte

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `formula-menos-unario`*

**O que acontece.**

| Fórmula | Resultado do sistema | Resultado certo |
|---|---|---|
| `2 ^ -2 * 3` | 0,015625 | 0,75 |
| `1 / -2 * 4` | -0,125 | -2 |
| `a / -b * 100`, com a = 5 e b = 20 | -0,0025 | -25 |
| `a ^ -1 * 100` | 1,27 × 10⁻⁷⁰ | 20 |

- Saem certos: `-a / b * 100`, `2 * -3 * 4` e `1 / (-2) * 4`.
- Uma variável com valor negativo não provoca o defeito; só o sinal de menos escrito na fórmula.
- Num teste com 20.415 expressões geradas, o código atual errou 8.062, todas com "-" logo depois de "/" ou "^". Com a correção, errou 0.

**Quem é afetado e como.**

- **Por onde entra:** a fórmula é texto livre e só passa pela validação.
- **Modelos prontos:** nenhum dos 34 modelos de indicador tem esse padrão.
- **O que dá errado:** o valor sai errado sem aviso e fica gravado.
- **Erro escondido:** a prévia no navegador mostra o valor certo (-25), enquanto o servidor grava -0,0025.
- **Chance de acontecer:** muito baixa, porque indicadores hospitalares quase nunca têm divisor ou expoente com sinal escrito.

**Por que é bug.** O código implementa a negação como "0 - x", e o efeito colateral não foi previsto. O arquivo tem um único commit (`b6732fc`).

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- Corrigir só no TS faria a mesma fórmula dar valores diferentes no mesmo banco, porque a importação CSV continua no PHP.
- Antes da migração, rodar a consulta 1 de auditoria de fórmulas ([seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura)).

````diff
--- a/modules/documentos/includes/formula.php
+++ b/modules/documentos/includes/formula.php
@@ -152,10 +152,14 @@
             $op = $tok['value'];
             while (!empty($stack)) {
                 $top = end($stack);
+                // Menos unário vale mais que * e / (e menos que ^): em
+                // "1 / -2 * 4" ele tem de sair da pilha antes do "*", senão
+                // vira 1 / -(2 * 4). Mantém -2 ^ 2 = -(2 ^ 2).
+                $topPrec = !empty($top['unary']) ? 2.5 : ($prec[$top['value']] ?? null);
                 if ($top['type'] === 'op' && $top['value'] !== '('
-                    && isset($prec[$top['value']])
-                    && ( ($prec[$top['value']] > $prec[$op])
-                       || ($prec[$top['value']] === $prec[$op] && empty($rassoc[$op])) )) {
+                    && $topPrec !== null
+                    && ( ($topPrec > $prec[$op])
+                       || ($topPrec === $prec[$op] && empty($rassoc[$op])) )) {
                     $output[] = array_pop($stack);
                 } elseif ($top['type'] === 'fn') {
                     $output[] = array_pop($stack);
````

**Casos do golden que mudariam.** Exatamente 2:

- `formula/evaluate/unario/divide_negativo_vezes` passa de -0,125 para -2,0;
- `potencia_negativa_vezes` passa de 0,015625 para 0,75.

<a id="formula-virgula-decimal"></a>

#### F2 · Vírgula decimal ambígua e número com dois separadores truncado

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `formula-virgula-decimal`*

**O que acontece.**

| Fórmula | Resultado |
|---|---|
| `max(1,5)` | erro "Argumentos insuficientes para max()" |
| `max(1, 5)` | 5 |
| `1.234,56` | 1,234 |
| `1,000,000` | 1 |
| `1.2.3` | 1,2 |
| `3,14` | 3,14 (vírgula decimal aceita de propósito) |
| `min(0,5, a)` | 0,5 |

- A validação aceita, entre outras, `(casos / cvc_dia) * 1.000` e `round(a / b * 100,2)`.
- Exemplo: com 6 casos e 820 cateteres-dia, `(a / b) * 1.000` dá 0,0073, quando deveria dar 7,317.

**Quem é afetado e como.**

- **Erro visível:** `max(1,5)` só dá uma mensagem confusa.
- **Erro silencioso:** `1.234,56`, `1,000,000` e, principalmente, "× 1.000" dão valor errado sem aviso.
- **Nos indicadores de infecção:** nos modelos de IRAS com meta "quanto menor, melhor" (pneumonia associada à ventilação com meta 10, infecção de corrente sanguínea com meta 3, infecção urinária com meta 5), um valor mil vezes menor aparece como "meta atingida" e pode esconder aumento de infecção.

**Por que é bug.** Aceitar vírgula decimal é intencional, e está comentado no código. Ler "1.000" como 1, aceitar número com dois pontos e confundir a vírgula entre argumentos com a vírgula decimal são efeitos colaterais.

**Recomendação: corrigir já no PHP.**

- **A correção:**
  - na tela de salvar, recusar números com separador de milhar e vírgula colada entre dígitos dentro de uma função;
  - no cálculo, recusar número com dois pontos.
- **Antes e junto:** rodar a consulta 1 de auditoria, que marca `(a / b) * 1.000` e `round(a/b*100,2)` (testado), e recalcular os lançamentos afetados a partir dos valores das variáveis, que ficam guardados.
- **Ressalvas para o dono:**
  - **(1)** editar qualquer campo de um indicador revalida a fórmula. Um indicador já gravado com "× 1.000" ou `max(0,5, a)` não salva até a fórmula ser corrigida. É o efeito desejado, mas precisa ser avisado.
  - **(2)** `a * 1.500` não é pego, porque é ambíguo de verdade: pode ser 1,5 ou 1500.
  - **(3)** para `1.234,56`, a mensagem mostra o texto já convertido ("1.234.56").
- **Testado:** passam a ser recusadas "1.000", "1,000", "10.000", "round(a / b * 100,2)" e "max(1,5)". Continuam aceitas "3,14 * a", "a * 1,5", "max(a,b)", "max(a, 5)" e "(a/b)*1000". Os 34 modelos continuam válidos.

<details>
<summary>Recusar milhar e vírgula ambígua na fórmula (56 linhas)</summary>

````diff
--- a/modules/documentos/includes/formula.php
+++ b/modules/documentos/includes/formula.php
@@ -29,6 +29,8 @@
  */
 function formula_validate($expression, array $allowed_vars) {
     if (trim($expression) === '') return null; // fórmula opcional
+    $ambigua = _formula_ambiguous_number((string) $expression);
+    if ($ambigua !== null) return $ambigua;
     try {
         $dummy = [];
         foreach ($allowed_vars as $v) $dummy[$v] = 1;
@@ -60,6 +62,34 @@
     return array_keys($vars);
 }
 
+/**
+ * Números que o avaliador lê de um jeito e quem escreveu quis outro. Só na
+ * validação (tela de salvar): fórmulas já gravadas continuam avaliando igual.
+ *  - "1.000", "10.000", "1,000": separador de milhar — o avaliador lê 1, 10, 1;
+ *  - "max(1,5)", "round(x*100,2)": vírgula colada entre dígitos dentro de
+ *    função vira ponto decimal (max(1.5), round(x*100.2)).
+ */
+function _formula_ambiguous_number(string $expression): ?string {
+    if (preg_match('/(?<![\d.])[1-9]\d{0,2}(?:[.,]000)+(?![\d.])/', $expression, $m)) {
+        return "O número '{$m[0]}' parece ter separador de milhar; escreva sem ponto (ex.: 1000).";
+    }
+    $stack = [];
+    $len = strlen($expression);
+    for ($i = 0; $i < $len; $i++) {
+        $ch = $expression[$i];
+        if ($ch === '(') {
+            $stack[] = (bool) preg_match('/(?<![A-Za-z0-9_])(?:abs|min|max|round|sqrt)\s*$/', substr($expression, 0, $i));
+        } elseif ($ch === ')') {
+            array_pop($stack);
+        } elseif ($ch === ',' && $stack && end($stack) && $i > 0 && $i + 1 < $len
+                  && ctype_digit($expression[$i - 1]) && ctype_digit($expression[$i + 1])) {
+            return 'Vírgula entre números dentro de função é ambígua: use ponto para decimais (1.5) '
+                 . 'e vírgula seguida de espaço para separar argumentos (max(a, 5)). round() aceita um argumento só.';
+        }
+    }
+    return null;
+}
+
 // ═══════════════════════════════════════════════════════════════════════════
 //  Internos
 // ═══════════════════════════════════════════════════════════════════════════
@@ -85,6 +115,9 @@
             while ($i < $len && (ctype_digit($expression[$i]) || $expression[$i] === '.')) {
                 $num .= $expression[$i++];
             }
+            if (substr_count($num, '.') > 1) {
+                throw new InvalidArgumentException("Número inválido na fórmula: '$num' (não use separador de milhar).");
+            }
             $tokens[] = ['type' => 'num', 'value' => (float) $num];
             continue;
         }
````

</details>

**Casos do golden que mudariam.** Exatamente 4, que passam a dar erro: `formula/evaluate/literal/dois_pontos` (era 1,2), `ponto_duplo` (1,0), `virgula_e_ponto` (1,234) e `virgula_milhar` (1,0). Nenhum caso de validação muda.

<a id="formula-funcao-sem-parenteses"></a>

#### F3 · Função sem parênteses aceita (abs 5 + 1 = 6)

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `formula-funcao-sem-parenteses`*

**O que acontece.**

| Fórmula | Resultado |
|---|---|
| `abs 5` | 5 |
| `abs 5 + 1` | 6 |
| `abs -5` | erro "Argumentos insuficientes para abs()" |
| `sqrt a * 100`, com a = 4 | 200 |
| `round a / b` | round(a) / b |

A validação aceita `sqrt a * 100` e `abs a`.

**Quem é afetado.**

- **Chance:** baixa. A ajuda da tela só mostra exemplos com parênteses.
- **Com variável:** `sqrt a * 100` é aceita e calculada numa ordem que quem escreveu talvez não quisesse. O valor sai errado sem aviso, mas é raro.
- **Com número:** quando vem um número depois da função, aparece erro.
- **Variável com nome de função:** o cadastro aceita variável chamada "min", "max" ou "abs". A fórmula que a usa dá uma mensagem confusa, mas o erro é visível e a fórmula não é salva.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- A regra "função exige parênteses" deixa PHP e TS iguais.
- Aplicar junto com [F11](#formula-ordem-dos-tokens), que tem a mesma raiz.

````diff
--- a/modules/documentos/includes/formula.php
+++ b/modules/documentos/includes/formula.php
@@ -126,6 +126,9 @@
     $prev   = null;
 
     foreach ($tokens as $tok) {
+        if ($prev !== null && $prev['type'] === 'fn' && !($tok['type'] === 'op' && $tok['value'] === '(')) {
+            throw new InvalidArgumentException("Use parênteses depois de {$prev['value']}: {$prev['value']}(...).");
+        }
         if ($tok['type'] === 'num') {
             $output[] = $tok;
         } elseif ($tok['type'] === 'fn') {
@@ -178,6 +181,9 @@
         }
         $prev = $tok;
     }
+    if ($prev !== null && $prev['type'] === 'fn') {
+        throw new InvalidArgumentException("Use parênteses depois de {$prev['value']}: {$prev['value']}(...).");
+    }
     while (!empty($stack)) {
         $top = array_pop($stack);
         if ($top['value'] === '(' || $top['value'] === ')') {
````

**Casos do golden que mudariam.** Exatamente 5:

- `funcao/sem_parenteses` (5,0) e `sem_parenteses_com_operador` (6,0) passam a dar erro;
- `sem_parenteses_negativo`, `sem_parenteses_virgula` e `variavel/nome_de_funcao_como_variavel` só mudam a mensagem, que passa a ser "Use parênteses depois de abs: abs(...)".

<a id="formula-variavel-texto-e-acento"></a>

#### F4 · Variável com texto vira número; nome acentuado lido como "n"

**Alcança produção:** sim (só a mensagem do nome acentuado) · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** discutível · **Recomendação:** só documentar · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `formula-variavel-texto-e-acento`*

**O que acontece.**

- Uma variável com o texto "1,5" vale 1; "abc" vale 0; vazio vale 0.
- Um nome acentuado, como "número", é lido como a variável "n". A mensagem sai "Variável 'n' não definida", ou com meio caractere, se existir uma variável "n".

**Quem é afetado.**

- **Texto virando número:** não chega à produção. Os dois chamadores trocam vírgula por ponto e exigem número antes de calcular. A verificação conferiu os chamadores e procurou recálculo, API, cron e seed.
- **Nome acentuado:** chega à produção, mas só como mensagem enganosa na hora de salvar. A fórmula não é salva, e os códigos de variável não aceitam acento.

**Recomendação: só documentar.**

- No porte, tipar as variáveis como número e marcar os casos de valor em texto como fora do contrato.
- A mensagem do nome acentuado se resolve com [F9](#formula-mensagem-unicode-vazia).
- **Nenhum diff.**

**Casos do golden que mudariam.**

- Nenhum, se ficar só documentado.
- Com o diff de F9, `formula/evaluate/variavel/acentuada` muda de mensagem.
- No comparador do TS, os casos `variavel/*` com valor em texto ficam como não aplicáveis.

<a id="formula-sqrt-negativo-nan"></a>

#### F5 · Raiz de negativo e contas que estouram dão NAN/INF em vez de erro

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `formula-sqrt-negativo-nan`*

**O que acontece.**

- Estas fórmulas dão NAN ("não é número") ou INF (infinito), em vez de erro de fórmula:
  - `sqrt(-1)` dá NAN, e `sqrt(a - b)`, com a = 3 e b = 5, também;
  - `10 ^ 400` dá INF, e `0 ^ -1` também.
- A validação aceita `sqrt(a - b)`.
- No banco em modo estrito, gravar NAN ou INF dá erro (1366, testado com a mesma conexão do sistema). Sem modo estrito, o banco gravaria 0 sem aviso.
- No PHP, `min(5, NAN)` devolve 5, então um NAN no meio da conta pode sumir e virar um número.

**Quem é afetado.** Pede raiz ou potência fracionária de uma diferença que fique negativa com os dados reais. Nenhum modelo tem isso.

- **No lançamento:** o usuário vê "Erro ao salvar dados.", sem saber por quê.
- **Na importação:** aparece uma mensagem técnica cortada.
- **O banco do VPS** não muda o modo estrito, então não fica dado errado.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- A verificação trocou o diff. O original também verificava na hora de salvar a fórmula, quando todas as variáveis valem 1, e passava a **recusar** fórmulas válidas hoje aceitas, como `sqrt(a - b - c)`.
- O diff abaixo verifica só no lançamento, e a cada passo da conta.
- Ele mexe nas mesmas linhas de [F8](#formula-validate-divisao-falsa). Para aplicar os dois, use a versão combinada do [Apêndice A](#apêndice-a-diffs-combinados).

<details>
<summary>NAN/INF viram erro só no lançamento (58 linhas)</summary>

````diff
--- a/modules/documentos/includes/formula.php
+++ b/modules/documentos/includes/formula.php
@@ -36,7 +36,10 @@
         // preferimos falhar com variável não declarada.
         $tokens = _formula_tokenize($expression, $dummy);
         $rpn    = _formula_to_rpn($tokens);
-        _formula_eval_rpn($rpn);
+        // Com todas as variáveis valendo 1, raiz de negativo ou resultado
+        // não finito não dizem nada dos dados reais: isso é checado no
+        // lançamento, não aqui.
+        _formula_eval_rpn($rpn, false);
         return null;
     } catch (Throwable $ex) {
         return $ex->getMessage();
@@ -188,7 +191,7 @@
     return $output;
 }
 
-function _formula_eval_rpn(array $rpn) {
+function _formula_eval_rpn(array $rpn, bool $check_values = true) {
     $stack = [];
     foreach ($rpn as $tok) {
         if ($tok['type'] === 'num') {
@@ -206,6 +209,11 @@
                     $stack[] = $a / $b; break;
                 case '^': $stack[] = pow($a, $b); break;
             }
+            // Checa a cada passo, não só no fim: min(5, NAN) devolve 5 e
+            // 1 / INF dá 0 — o NAN/INF sumiria no meio da conta.
+            if ($check_values && !is_finite((float) end($stack))) {
+                throw new InvalidArgumentException("Resultado inválido: a conta não dá um número finito.");
+            }
         } elseif ($tok['type'] === 'fn') {
             $argc = $tok['argc'];
             if (count($stack) < $argc) throw new InvalidArgumentException("Argumentos insuficientes para {$tok['value']}().");
@@ -213,13 +221,21 @@
             for ($k = 0; $k < $argc; $k++) array_unshift($args, array_pop($stack));
             switch ($tok['value']) {
                 case 'abs':   $stack[] = abs($args[0]); break;
-                case 'sqrt':  $stack[] = sqrt($args[0]); break;
+                case 'sqrt':
+                    if ($check_values && $args[0] < 0) throw new InvalidArgumentException("Raiz quadrada de número negativo.");
+                    $stack[] = sqrt($args[0]); break;
                 case 'round': $stack[] = round($args[0]); break;
                 case 'min':   $stack[] = min($args[0], $args[1]); break;
                 case 'max':   $stack[] = max($args[0], $args[1]); break;
             }
+            if ($check_values && !is_finite((float) end($stack))) {
+                throw new InvalidArgumentException("Resultado inválido: a conta não dá um número finito.");
+            }
         }
     }
     if (count($stack) !== 1) throw new InvalidArgumentException("Expressão inválida.");
+    if ($check_values && !is_finite((float) $stack[0])) {
+        throw new InvalidArgumentException("Resultado inválido: a conta não dá um número finito.");
+    }
     return (float) $stack[0];
 }
````

</details>

**Casos do golden que mudariam.** Exatamente 8, todos de valor não finito para erro:

- `funcao/sqrt_negativo`, `literal/muito_grande`;
- `zero/infinito_menos_infinito`, `zero/overflow_potencia`, `zero/overflow_produto`, `zero/potencia_fracionaria_negativa`, `zero/potencia_zero_negativa` e `zero/raiz_negativa_vezes`.

Nenhum caso de validação muda.

<a id="formula-milhar-e-round-com-casas"></a>

#### F6 · "1.000" na fórmula vale 1 e "round(x,2)" vira outra conta, sem aviso

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `formula-milhar-e-round-com-casas`*

**O que acontece.**

- `(a / b) * 1.000`, com a = 6 e b = 820, dá 0,0073. Com `* 1000`, daria 7,317. A validação aceita.
- `round(a / b * 100,2)` dá 1 com 6/820, e 33 com 1/3, porque vira `round(a/b*100.2)`. Também é aceita.
- Já `round(a / b * 100, 2)`, com espaço, dá "Expressão inválida", um erro visível.
- A prévia no navegador também lê "1.000" como 1.

**Quem é afetado e como.**

- **Quem escreve as fórmulas:** gestores e administradores.
- **Modelos prontos:** usam `* 1000`, sem ponto. Mas um gestor que monta uma fórmula própria pode escrever "1.000", que é como se escreve mil em português.
- **Nos indicadores de infecção:** nos modelos de IRAS com meta "quanto menor, melhor", "× 1.000" deixa o valor mil vezes menor e a meta aparece como atingida.
- **Na tela:** com 2 casas decimais, aparece 0,01. Alguém atento da CCIH pode estranhar o número, mas o selo verde e a série estável não chamam atenção.

**Por que é bug.** É o mesmo efeito colateral de [F2](#formula-virgula-decimal).

**Fontes.**

- [ANVISA, Boletim Segurança do Paciente nº 05 (out/2012)](https://www.gov.br/anvisa/pt-br/centraisdeconteudo/publicacoes/servicosdesaude/boletim-seguranca-do-paciente/boletim-seguranca-do-paciente-e-qualidade-em-servicos-de-saude-no-05-de-outubro-de-2012.pdf/@@download/file): densidade de infecção de corrente sanguínea = casos novos / cateter venoso central-dia × 1000. Só pelo resumo da busca.
- [ANVISA, Boletim nº 14 (indicadores nacionais de IRAS)](https://www.gov.br/anvisa/pt-br/centraisdeconteudo/publicacoes/servicosdesaude/boletim-seguranca-do-paciente/boletim-de-seguranca-do-paciente-e-qualidade-em-servicos-de-saude-no-14-avaliacao-dos-indicadores-nacionais-das-infeccoes-relacionadas-a-assistencia-a-saude-iras-e-resistencia.pdf): monitoramento nacional por 1.000 cateteres-dia. Não aberto.
- [ANVISA, protocolo de prevenção de infecção de corrente sanguínea](https://www.gov.br/anvisa/pt-br/assuntos/servicosdesaude/prevencao-e-controle-de-infeccao-e-resistencia-microbiana/prevencao-das-principais-iras/infeccao-primaria-de-corrente-sanguinea/protocolo-1-prevencao-de-ipcs_1.pdf): ficha do indicador no Apêndice G. Só pelo resumo da busca.
- A ficha do Proqualis citada pela análise foi retirada, porque não pôde ser conferida.

**Recomendação: corrigir já no PHP, com o mesmo diff de [F2](#formula-virgula-decimal).** Rodar a consulta 1 de auditoria (colunas `milhar_1_000` e `virgula_colada_funcao_1_arg`) e recalcular os lançamentos afetados. **Nenhum diff próprio.**

**Casos do golden que mudariam.** Nenhum dos atuais muda por este padrão. Sugere-se acrescentar ao teste casos de validação para "1.000", "1,000", "round(x,2)" e "max(1,5)".

<a id="indicador-valor-com-milhar"></a>

#### F7 · Valor de variável digitado ou importado como "1.250" vira 1,25

**Alcança produção:** sim · **Severidade:** média · **Confiança:** média · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `indicador-valor-com-milhar`*

**O que acontece.**

- No lançamento do indicador e na importação CSV, o valor de cada variável passa por "troca vírgula por ponto e confere se é número". Por isso:
  - "1.250" vira 1,25;
  - "6.000" vira 6;
  - "1.250,5" dá erro visível.
- Exemplo: num indicador como "erros de medicação / doses dispensadas × 1000", com 3 erros e doses digitadas como "12.500", o resultado é 240 em vez de 0,24.
- A prévia da tela mostra o mesmo valor errado.

**Quem é afetado e como.**

- **No lançamento:** os campos da tela aceitam ponto.
- **Na importação CSV:** é o padrão do Excel em português. O Excel grava a célula como aparece, então colunas formatadas com separador de milhar saem como "1.250".
- **Quais números:** denominadores como pacientes-dia, doses dispensadas e cateter-dia passam de mil todo mês.
- **Efeitos:**
  - o valor gravado fica mil vezes maior ou menor, e não é recalculado;
  - na maioria dos casos o resultado é absurdo e aparece "fora da meta", o que ajuda a perceber;
  - se as duas variáveis forem digitadas com separador, a razão pode sair certa por acaso;
  - uma importação inteira formatada errada estraga a série histórica.

**Por que é bug.** O controlador quis aceitar vírgula decimal e não previu o ponto de milhar, que é o jeito comum de escrever em português.

**Recomendação: corrigir já no PHP.**

- **O que a correção faz:**
  - recusa, com mensagem clara, só o que é ambíguo ("1.250", "6.000", "100.000" sem vírgula);
  - passa a aceitar o formato brasileiro completo ("1.250,5" vale 1250,5), que hoje dá erro;
  - o resto continua igual.
- **Dados já gravados:** não dá para auditar com certeza. Procurar nas séries saltos de cerca de mil vezes, e conferir nos valores guardados os números pequenos com três casas decimais (1,25; 6,0) em variáveis de contagem.
- **No porte:** o TS segue a mesma regra.
- **Fica de fora:** a meta do indicador, que também lê "1.000" como 1, mas na tela de cadastro e com o valor visível.
- **Confiança média:** a tela não foi percorrida no navegador. A confiança na conversão em si é alta.

<details>
<summary>Valores com ponto de milhar no lançamento e na importação (84 linhas)</summary>

````diff
--- a/modules/documentos/controllers/indicators.php
+++ b/modules/documentos/controllers/indicators.php
@@ -445,12 +445,12 @@
     $var_values_in = $_POST['var_values'] ?? [];
     $var_values    = [];
     foreach ($variables as $v) {
-        $raw = $var_values_in[$v['code']] ?? '';
-        $raw = is_string($raw) ? str_replace(',', '.', trim($raw)) : $raw;
-        if ($raw === '' || !is_numeric($raw)) {
-            $errors[] = 'Valor numérico obrigatório para: ' . e($v['label']) . '.';
+        $num = _indicators_parse_decimal($var_values_in[$v['code']] ?? '');
+        if ($num === null) {
+            $errors[] = 'Valor numérico obrigatório para: ' . e($v['label'])
+                      . ' (sem ponto de milhar: 1250 ou 1250,5).';
         } else {
-            $var_values[$v['code']] = (float) $raw;
+            $var_values[$v['code']] = $num;
         }
     }
 
@@ -464,11 +464,9 @@
         }
     } elseif (empty($variables)) {
         // Modo legado: valor direto
-        $raw_value = str_replace(',', '.', $raw_value);
-        if ($raw_value === '' || !is_numeric($raw_value)) {
-            $errors[] = 'Valor numérico é obrigatório.';
-        } else {
-            $calc_value = (float) $raw_value;
+        $calc_value = _indicators_parse_decimal($raw_value);
+        if ($calc_value === null) {
+            $errors[] = 'Valor numérico é obrigatório (sem ponto de milhar: 1250 ou 1250,5).';
         }
     } else {
         // Tem variáveis mas sem fórmula: somatório padrão
@@ -680,6 +678,25 @@
 }
 
 /**
+ * Número digitado por gente (vírgula ou ponto decimal). Devolve null se não
+ * for número ou se for AMBÍGUO: "1.250" / "6.000" tanto podem ser milhar
+ * pt-BR quanto 1,25 / 6 — antes viravam 1,25 / 6 sem aviso, e o indicador
+ * saía mil vezes maior ou menor. "1.250,5" (milhar e vírgula decimal, como o
+ * Excel em pt-BR exporta) é lido como 1250,5.
+ */
+function _indicators_parse_decimal($raw): ?float {
+    if (!is_string($raw) && !is_int($raw) && !is_float($raw)) return null;
+    $s = trim((string) $raw);
+    if (preg_match('/^[-+]?\d{1,3}(?:\.\d{3})+,\d+$/', $s)) {
+        $s = str_replace('.', '', $s);
+    } elseif (preg_match('/^[-+]?[1-9]\d{0,2}(?:\.\d{3})+$/', $s)) {
+        return null;
+    }
+    $s = str_replace(',', '.', $s);
+    return ($s !== '' && is_numeric($s)) ? (float) $s : null;
+}
+
+/**
  * Monta mensagem de erro amigável, incluindo detalhe técnico para admins
  * ou quando APP_DEBUG está ligado.
  */
@@ -990,9 +1007,9 @@
 
         $var_values = [];
         foreach ($var_map as $code => $idx) {
-            $raw = str_replace(',', '.', trim($row[$idx] ?? ''));
-            if (!is_numeric($raw)) { $errors[] = "Linha $line: valor inválido para '$code'."; continue 2; }
-            $var_values[$code] = (float) $raw;
+            $num = _indicators_parse_decimal($row[$idx] ?? '');
+            if ($num === null) { $errors[] = "Linha $line: valor inválido para '$code' (sem ponto de milhar)."; continue 2; }
+            $var_values[$code] = $num;
         }
 
         $calc_value = null;
@@ -1000,8 +1017,7 @@
             try { $calc_value = formula_evaluate($indicator['formula'], $var_values); }
             catch (Throwable $ex) { $errors[] = "Linha $line: erro na fórmula."; continue; }
         } elseif ($value_col !== false) {
-            $raw = str_replace(',', '.', trim($row[$value_col] ?? ''));
-            $calc_value = is_numeric($raw) ? (float) $raw : null;
+            $calc_value = _indicators_parse_decimal($row[$value_col] ?? '');
         } else {
             $calc_value = array_sum($var_values);
         }
````

</details>

**Casos do golden que mudariam.** Nenhum: o controlador não está no golden. Testado: "1.250", "6.000" e "100.000" são recusados; "1.250,5" vale 1250,5; "1,25", "1.25", "0.125" e "-3,5" continuam aceitos.

<a id="formula-validate-divisao-falsa"></a>

#### F8 · Validação recusa fórmula válida com "Divisão por zero"

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `formula-validate-divisao-falsa`*

**O que acontece.**

- A fórmula `pacientes_dia / (leitos_dia - leitos_bloqueados) * 100` é recusada ao salvar, com "Divisão por zero".
- O motivo: a validação testa a fórmula com todas as variáveis valendo 1, e 1 − 1 dá zero.
- No lançamento, com 610 / (930 − 124), a mesma fórmula daria 75,68.

**Quem é afetado.** O gestor, que não consegue salvar a fórmula como gostaria. Não gera dado errado.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- A validação deve olhar só a estrutura. O lançamento já acusa divisão por zero com os dados reais.
- A verificação corrigiu a análise: dá para contornar hoje com `pacientes_dia / max(leitos_dia - leitos_bloqueados, 1) * 100`, que passa e dá o valor certo sempre que o divisor for pelo menos 1. Mas é gambiarra.
- Para aplicar junto com [F5](#formula-sqrt-negativo-nan), use a versão combinada do [Apêndice A](#apêndice-a-diffs-combinados).

<details>
<summary>Validação só da estrutura (35 linhas)</summary>

````diff
--- a/modules/documentos/includes/formula.php
+++ b/modules/documentos/includes/formula.php
@@ -36,7 +36,10 @@
         // preferimos falhar com variável não declarada.
         $tokens = _formula_tokenize($expression, $dummy);
         $rpn    = _formula_to_rpn($tokens);
-        _formula_eval_rpn($rpn);
+        // Só a ESTRUTURA: com todas as variáveis valendo 1, "a / (b - 1)"
+        // dava "Divisão por zero" e a fórmula válida era recusada. Se os
+        // dados reais derem divisão por zero, o lançamento é que avisa.
+        _formula_eval_rpn($rpn, false);
         return null;
     } catch (Throwable $ex) {
         return $ex->getMessage();
@@ -188,7 +191,7 @@
     return $output;
 }
 
-function _formula_eval_rpn(array $rpn) {
+function _formula_eval_rpn(array $rpn, bool $check_values = true) {
     $stack = [];
     foreach ($rpn as $tok) {
         if ($tok['type'] === 'num') {
@@ -202,7 +205,10 @@
                 case '-': $stack[] = $a - $b; break;
                 case '*': $stack[] = $a * $b; break;
                 case '/':
-                    if ($b == 0) throw new InvalidArgumentException("Divisão por zero.");
+                    if ($b == 0) {
+                        if ($check_values) throw new InvalidArgumentException("Divisão por zero.");
+                        $stack[] = fdiv($a, $b); break;
+                    }
                     $stack[] = $a / $b; break;
                 case '^': $stack[] = pow($a, $b); break;
             }
````

</details>

**Casos do golden que mudariam.** Exatamente 1: `formula/validate/divisao_por_zero_com_1` deixa de dar "Divisão por zero" e passa a aceitar.

<a id="formula-mensagem-unicode-vazia"></a>

#### F9 · Caractere especial (−, ×, ², acento) gera mensagem de erro em branco

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `formula-mensagem-unicode-vazia`*

**O que acontece.**

- Copiar uma fórmula do Word, de um PDF ou da própria ajuda da tela traz caracteres especiais: o sinal de menos "−", o "×", o "²" ou o espaço sem quebra.
- Com eles, a mensagem de erro termina em meio caractere, e a tela mostra "Fórmula inválida: " em branco.
- A própria ajuda da tela usa o "−" especial em vez do hífen.

**Quem é afetado.** O gestor: a fórmula é recusada sem explicação. Não gera dado errado.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- A verificação melhorou o diff: a dica sobre nome de variável só aparece quando o caractere seguinte é uma letra, como no "ú" de "número".
- A troca do "−" por "-" na ajuda está no diff de [F10](#formula-previa-js-diverge).
- **Atenção:** a versão combinada do [Apêndice A](#apêndice-a-diffs-combinados) traz a versão **original** deste trecho, com a dica enganosa. Ao usá-la, substituir esse trecho pelo diff abaixo.

````diff
--- a/modules/documentos/includes/formula.php
+++ b/modules/documentos/includes/formula.php
@@ -95,6 +95,11 @@
             while ($i < $len && (ctype_alnum($expression[$i]) || $expression[$i] === '_')) {
                 $id .= $expression[$i++];
             }
+            // "número": a leitura parava no "ú" e acusava a variável 'n'.
+            if ($i < $len && preg_match('/\G\p{L}/u', $expression, $mm, 0, $i)) {
+                throw new InvalidArgumentException("Caractere inválido na fórmula: '{$mm[0]}' "
+                    . "(nomes de variáveis só com letras sem acento, números e _).");
+            }
             if (isset($functions[$id])) {
                 $tokens[] = ['type' => 'fn', 'value' => $id, 'argc' => $functions[$id]];
             } else {
@@ -113,6 +118,12 @@
             continue;
         }
 
+        // Fora do ASCII (sinal de menos ou de vezes copiado do Word, "²", espaço
+        // sem quebra): mostra o caractere inteiro, não só o primeiro byte —
+        // meio caractere UTF-8 fazia o e() da tela devolver texto vazio.
+        if (ord($ch) >= 0x80 && preg_match('/\G./su', $expression, $mm, 0, $i)) {
+            $ch = $mm[0];
+        }
         throw new InvalidArgumentException("Caractere inválido na fórmula: '$ch'");
     }
     return $tokens;
````

**Casos do golden que mudariam.** Exatamente 5, só na mensagem:

- `invalida/espaco_sem_quebra`, `expoente_unicode`, `sinal_de_menos_unicode` e `sinal_de_vezes_unicode` passam a mostrar o caractere inteiro;
- `variavel/acentuada` passa a dizer "Caractere inválido na fórmula: 'ú' (nomes de variáveis só com letras sem acento, números e _)."

<a id="formula-previa-js-diverge"></a>

#### F10 · Prévia no navegador calcula diferente do servidor

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `formula-previa-js-diverge`*

**O que acontece.** Antes de salvar, a tela de lançamento mostra uma prévia do valor e o selo de meta, mas a prévia calcula diferente do servidor:

| Fórmula | Prévia | Servidor |
|---|---|---|
| `a ^ 2`, com a = 5 | 7 | 25 |
| `a * 3,14`, com a = 2 | 14 | 6,28 |
| `max(a,1,5)` | 5 | 1,5 |
| `round(a - b)` = round(−2,5) | −2 | −3 |
| `a / -b * 100` | −25 | −0,0025 |
| `min(a, b, 1)` | 1 | erro |
| `-a ^ 2` | −7 | −25 |

No cadastro, o testador de fórmula recusa "^", que o servidor aceita.

**Quem é afetado.** Quem lança: o valor e o status de meta da prévia não são os que ficam gravados.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- No porte, usar um único calculador em TS, no navegador e no servidor.
- A verificação melhorou o diff: o testador do cadastro também passa a usar o arredondamento do servidor e min/max com dois argumentos.
- O caso `a / -b * 100` só fica igual depois do diff de [F1](#formula-menos-unario).

<details>
<summary>Prévia e testador iguais ao servidor (79 linhas)</summary>

````diff
--- a/modules/documentos/views/indicators/data_form.php
+++ b/modules/documentos/views/indicators/data_form.php
@@ -140,6 +140,16 @@
     var goalTol   = <?php echo (float) ($indicator['goal_tolerance'] ?? 0); ?>;
     var decimals  = <?php echo (int) ($indicator['decimal_places'] ?? 2); ?>;
     var FN_NAMES  = ['abs','sqrt','round','min','max'];
+    // Mesmas regras do servidor (includes/formula.php): ^ é potência (no JS é
+    // XOR), vírgula entre dígitos é decimal, round() é meio para longe do zero
+    // (PHP 8.4) e min/max têm 2 argumentos. Sem isto a prévia mostrava 7 para
+    // "a ^ 2" com a = 5 enquanto o servidor gravava 25.
+    var FN_JS = {
+        abs: 'Math.abs', sqrt: 'Math.sqrt',
+        round: '(function(x){var i=Math.trunc(x);return Math.abs(x-i)>=0.5?i+Math.sign(x):i;})',
+        min: '(function(a,b){if(arguments.length!==2)throw new Error("min() recebe 2 argumentos.");return Math.min(a,b);})',
+        max: '(function(a,b){if(arguments.length!==2)throw new Error("max() recebe 2 argumentos.");return Math.max(a,b);})'
+    };
 
     var previewEl = document.getElementById('previewValue');
     var statusEl  = document.getElementById('goalStatus');
@@ -153,8 +163,9 @@
         if (formula) {
             for (var k in vars) if (vars[k] === null) return null;
             try {
-                var safe = formula.replace(/[a-zA-Z_][a-zA-Z0-9_]*/g, function(m) {
-                    if (FN_NAMES.indexOf(m) !== -1) return 'Math.'+m;
+                var safe = formula.replace(/(\d),(\d)/g, '$1.$2').replace(/\^/g, '**')
+                    .replace(/[a-zA-Z_][a-zA-Z0-9_]*/g, function(m) {
+                    if (FN_NAMES.indexOf(m) !== -1) return FN_JS[m];
                     if (!(m in vars)) throw new Error();
                     return '('+vars[m]+')';
                 });
--- a/modules/documentos/views/indicators/form.php
+++ b/modules/documentos/views/indicators/form.php
@@ -166,7 +166,7 @@
                     <input type="text" name="formula" id="formula" class="form-control font-monospace"
                            value="<?php echo e($f('formula')); ?>" placeholder="Ex: (a/b)*100">
                     <div class="mt-2 small text-muted">
-                        <strong>Operadores:</strong> <code>+ − * / ^ ( )</code> &nbsp;
+                        <strong>Operadores:</strong> <code>+ - * / ^ ( )</code> &nbsp;
                         <strong>Funções:</strong> <code>abs, sqrt, round, min, max</code><br>
                         <strong>Exemplos:</strong>
                         <code>(a/b)*100</code> taxa &nbsp;
@@ -318,6 +318,16 @@
     var result    = document.getElementById('formulaResult');
     var formula   = document.getElementById('formula');
     var FN_NAMES  = ['abs','sqrt','round','min','max'];
+    // Mesmas regras do servidor (includes/formula.php): ^ é potência (no JS é
+    // XOR), vírgula entre dígitos é decimal, round() é meio para longe do zero
+    // (PHP 8.4) e min/max têm 2 argumentos. Sem isto a prévia mostrava 7 para
+    // "a ^ 2" com a = 5 enquanto o servidor gravava 25.
+    var FN_JS = {
+        abs: 'Math.abs', sqrt: 'Math.sqrt',
+        round: '(function(x){var i=Math.trunc(x);return Math.abs(x-i)>=0.5?i+Math.sign(x):i;})',
+        min: '(function(a,b){if(arguments.length!==2)throw new Error("min() recebe 2 argumentos.");return Math.min(a,b);})',
+        max: '(function(a,b){if(arguments.length!==2)throw new Error("max() recebe 2 argumentos.");return Math.max(a,b);})'
+    };
 
     function bindRow(row) {
         row.querySelector('.btn-remove-var').addEventListener('click', function() {
@@ -367,12 +377,16 @@
             return;
         }
         try {
-            var safe = expr.replace(/[a-zA-Z_][a-zA-Z0-9_]*/g, function(m) {
-                if (FN_NAMES.indexOf(m) !== -1) return 'Math.'+m;
+            // Confere os caracteres na fórmula digitada (antes das trocas) e
+            // aplica as mesmas regras do servidor: ^ é potência, vírgula entre
+            // dígitos é decimal.
+            if (!/^[\d\s+\-*\/().,^a-zA-Z_]+$/.test(expr)) throw new Error('Caractere inválido.');
+            var safe = expr.replace(/(\d),(\d)/g, '$1.$2').replace(/\^/g, '**')
+                .replace(/[a-zA-Z_][a-zA-Z0-9_]*/g, function(m) {
+                if (FN_NAMES.indexOf(m) !== -1) return FN_JS[m];
                 if (!(m in vars)) throw new Error("Variável '"+m+"' não definida.");
                 return '('+vars[m]+')';
             });
-            if (!/^[\d\s+\-*\/().,Math a-zA-Z_]+$/.test(safe)) throw new Error('Caractere inválido.');
             var fn = new Function('return ('+safe+')');
             var v = fn();
             if (isNaN(v) || !isFinite(v)) throw new Error('Resultado inválido.');
````

</details>

**Casos do golden que mudariam.** Nenhum: o JavaScript das telas não está no golden. Testado no Node com o código extraído dos arquivos já alterados: a prévia passa a dar 25, 6,28, 1,5 e −3 nos quatro primeiros exemplos.

<a id="formula-ordem-dos-tokens"></a>

#### F11 · Fórmula sem sentido ("a b +") é aceita e vale a + b

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `formula-ordem-dos-tokens`*

**O que acontece.**

- A validação aceita fórmulas sem sentido, como `a b +`, `(a b) +` e `round(a, b) +`.
- `a b +`, com a = 5 e b = 20, dá 25.

**Quem é afetado.** Para passar, é preciso juntar dois valores sem operador e sobrar um operador em outro lugar. Um erro de digitação que dê exatamente isso é raro.

**Recomendação: corrigir nos dois sistemas, junto com [F3](#formula-funcao-sem-parenteses).** Nenhum valor válido muda, e as mensagens genéricas "Expressão inválida" viram mensagens que ajudam o gestor.

<details>
<summary>Conferir a ordem dos valores e o número de argumentos (50 linhas)</summary>

````diff
--- a/modules/documentos/includes/formula.php
+++ b/modules/documentos/includes/formula.php
@@ -124,8 +124,19 @@
     $output = [];
     $stack  = [];
     $prev   = null;
+    // Shunting-yard não confere a ORDEM dos tokens: "a b +" (pós-fixa) e
+    // "round(a, b) +" passavam e davam a + b. Dois valores seguidos sem
+    // operador entre eles e argumentos demais numa função viram erro.
+    $after_operand = false;
+    $argcount      = [];   // nº de argumentos de cada '(' aberto, pela posição na pilha
 
     foreach ($tokens as $tok) {
+        $starts_operand = $tok['type'] === 'num' || $tok['type'] === 'fn'
+            || ($tok['type'] === 'op' && $tok['value'] === '(');
+        if ($starts_operand && $after_operand) {
+            throw new InvalidArgumentException("Falta um operador entre dois valores.");
+        }
+        $after_operand = $tok['type'] === 'num' || ($tok['type'] === 'op' && $tok['value'] === ')');
         if ($tok['type'] === 'num') {
             $output[] = $tok;
         } elseif ($tok['type'] === 'fn') {
@@ -135,6 +146,7 @@
                 $output[] = array_pop($stack);
             }
             if (empty($stack)) throw new InvalidArgumentException("Vírgula fora de função.");
+            $argcount[count($stack) - 1] = ($argcount[count($stack) - 1] ?? 1) + 1;
         } elseif ($tok['type'] === 'op' && in_array($tok['value'], ['+', '-', '*', '/', '^'], true)) {
             // Detecta operador unário (-x, +x)
             $is_unary = ($prev === null)
@@ -166,13 +178,19 @@
             $stack[] = $tok;
         } elseif ($tok['value'] === '(') {
             $stack[] = $tok;
+            $argcount[count($stack) - 1] = 1;
         } elseif ($tok['value'] === ')') {
             while (!empty($stack) && end($stack)['value'] !== '(') {
                 $output[] = array_pop($stack);
             }
             if (empty($stack)) throw new InvalidArgumentException("Parênteses desbalanceados.");
+            $nargs = $argcount[count($stack) - 1] ?? 1;
+            unset($argcount[count($stack) - 1]);
             array_pop($stack); // descarta '('
             if (!empty($stack) && end($stack)['type'] === 'fn') {
+                if ($nargs > end($stack)['argc']) {
+                    throw new InvalidArgumentException("Argumentos demais para " . end($stack)['value'] . "().");
+                }
                 $output[] = array_pop($stack);
             }
         }
````

</details>

**Casos do golden que mudariam.** Exatamente 9, todos só de mensagem, porque já eram erro:

- 2 passam a "Argumentos demais para abs()/min()";
- 7 passam a "Falta um operador entre dois valores".

Os 34 modelos continuam válidos.

### 3.5 Planejamento

O progresso de um plano é calculado por `plan_recalc_progress` (`modules/planejamento/lib.php`) a cada mudança de item e aparece no painel, na tela do plano e na impressão.

<a id="plan-arredondamento-83-84"></a>

#### P1 · Arredondamento do golden (PHP 8.3) difere da produção (PHP 8.4)

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** não · **Recomendação:** manter como está · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `plan-arredondamento-83-84`*

**O que acontece.**

- No golden, gerado com PHP 8.3, uma média de 40,49999999999999 vira **41** (`borda_flutuante_40_49999`). Na produção (PHP 8.4), vira **40**.
- A verificação não tinha PHP 8.4 para executar. Em vez disso, transcreveu o arredondamento do código-fonte oficial do PHP 8.4.0 e rodou o `verificar.php` real com ele. Mudaram exatamente 6 casos:

| Caso | PHP 8.3 (golden) | PHP 8.4 |
|---|---|---|
| `formula/.../round_1_005` | 101 | 100 |
| `round_produto_binario` | 29 | 28 |
| `round_quase_meio` | 41 | 40 |
| `round_quase_meio_2` | 1 | 0 |
| `planejamento/.../borda_flutuante_40_49999` | 41 | 40 |
| `borda_flutuante_52_49999` | 53 | 52 |

- O arredondamento do meio exato não muda: 2,5 vira 3 e −2,5 vira −3. O `Math.round` do JavaScript, ao contrário, dá −2 para −2,5.

**Quem é afetado.**

- **Na produção:** só um efeito cosmético, de 1 ponto percentual em bordas raras. Numa amostra de 100.000 médias aleatórias, nenhuma caiu na borda.
- **O risco está no porte.** O item 6 da seção "Como o porte compara" do README de caracterização manda o TS imitar o PHP 8.3. Isso faria o TS divergir da produção, e o mesmo progresso gravado alternaria entre 40 e 41 conforme quem recalculou por último.

**Por que não é bug.** É o arredondamento de cada versão do PHP, que mudou de propósito no 8.4.

**Fontes.**

- [Notas oficiais de migração do PHP 8.4 (UPGRADING)](https://raw.githubusercontent.com/php/php-src/PHP-8.4/UPGRADING): "rounding 0.49999999999999994 to the nearest integer would have resulted in 1.0 instead of the correct result 0.0", e o "pre-rounding" foi removido.
- [Código do round() no PHP 8.4.0](https://raw.githubusercontent.com/php/php-src/php-8.4.0/ext/standard/math.c).
- [PHP issue GH-12143](https://github.com/php/php-src/issues/12143) e [PR #12220](https://github.com/php/php-src/pull/12220), que reescreveu o arredondamento.
- O [PR #12284](https://github.com/php/php-src/pull/12284), citado pela análise como parte da mudança, **não** foi incorporado.

**Recomendação: manter paridade com a produção, isto é, com o PHP 8.4.**

- O TS deve usar a função de arredondamento proposta abaixo, que imita o 8.4.
- O item 6 do README deve ser corrigido. O diff está abaixo, mas **não foi aplicado** nesta entrega, que só podia acrescentar uma linha de referência ao README.
- Antes de comparar o TS com estes casos, regenerar o golden no PHP 8.4. Se o 8.4 mostrar outra coisa, prevalece o 8.4.
- A confiança é alta, com uma ressalva: é transcrição do código, não execução de um PHP 8.4.

<details>
<summary>Correção proposta do item 6 do README (não aplicada) (35 linhas)</summary>

````diff
--- a/tests/caracterizacao/README.md
+++ b/tests/caracterizacao/README.md
@@ -284,11 +284,16 @@
    | `TypeError` | `enf_indicadores` com mês 13 | só "recusou a entrada" |
 5. **`avisos`**: o porte não emite warnings; ignore-os na comparação. Eles estão
    no golden para mostrar onde o legado recebeu algo que não esperava.
-6. **`round()`** do PHP **não** é `Math.round` (meio para longe do zero:
-   `round(-2.5) = -3`; e o pré-arredondamento do PHP 8.3 leva
-   40.49999999999999 a 41) — o porte precisa de uma função de arredondamento
-   compatível, e os casos `formula/evaluate/funcao/round_*` e
-   `planejamento/.../borda_flutuante_*` existem para provar isso.
+6. **`round()`** do PHP **não** é `Math.round`: é meio para longe do zero
+   (`round(-2.5) = -3`; `Math.round(-2.5) = -2`). O porte imita o `round()` da
+   **produção (PHP 8.4)**, que arredonda o double exato, sem o
+   pré-arredondamento do 8.3:
+   `const i = Math.trunc(x); return Math.abs(x - i) >= 0.5 ? i + Math.sign(x) : i;`
+   (com `x` finito e diferente de zero). Os casos `formula/evaluate/funcao/round_quase_meio`,
+   `round_quase_meio_2`, `round_produto_binario`, `round_1_005` e
+   `planejamento/plan_recalc_progress/borda_flutuante_*` foram gerados no 8.3
+   (41, 1, 29, 101, 41, 53) e no 8.4 devem dar 40, 0, 28, 100, 40, 52 — regenere
+   o golden no 8.4 (seção [Versão do PHP](#versão-do-php)) antes de compará-los.
 
 Um comparador mínimo (conferido com Node 22 contra os três maiores goldens):
 
@@ -461,7 +466,9 @@
 **Planejamento**
 
 - Arredondamento do PHP 8.3 com pré-arredondamento: média de
-  40,49999999999999 vira **41** (`borda_flutuante_40_49999`); o progresso
+  40,49999999999999 vira **41** (`borda_flutuante_40_49999`); no PHP 8.4 da
+  produção vira 40 (a conta exata seria 40,5) — diferença de 1 ponto, só
+  nessas bordas; o progresso
   gravado nos contêineres não é limitado a 0..100 (`progress_acima_de_100`
   grava 228 no item).
 - Ação dentro de objetivo **cancelado** continua contando no progresso do
````

</details>

**Casos do golden que mudariam.** Nenhum por mudança de código. Ao regenerar no PHP 8.4, devem mudar os 6 casos da tabela acima.

<a id="plan-progresso-conteiner-sem-limite"></a>

#### P2 · Progresso gravado nos contêineres pode passar de 100

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** discutível · **Recomendação:** corrigir só no TS (exceção aprovada) · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `plan-progresso-conteiner-sem-limite`*

**O que acontece.** No caso `progress_acima_de_100`, o plano fica em 100, mas os itens ficam gravados com 228, 255 e 200.

**Quem é afetado.** Ninguém.

- Todos os pontos que gravam progresso limitam o valor a 0..100. A verificação conferiu cada um, inclusive duplicação de plano e importação de modelo.
- O TS ainda não grava nessas tabelas.
- Só SQL manual ou um dump editado chegariam acima de 100.

**Recomendação: corrigir só no TS.**

- Validar 0..100 na entrada e limitar também no recálculo.
- O caso que diverge (`progress_acima_de_100`, item 1: de 228 para 100) vai para `excecoes.json`.
- O diff para o PHP é opcional.

````diff
--- a/modules/planejamento/lib.php
+++ b/modules/planejamento/lib.php
@@ -496,7 +496,7 @@
         }
         $kids = $children[$id] ?? [];
         if (!$kids) {
-            return (float) $r['progress'];
+            return (float) max(0, min(100, (int) $r['progress']));
         }
         $sum = 0.0;
         $w   = 0;
@@ -539,7 +539,7 @@
     foreach ($eff as $id => $val) {
         $r = $byId[$id];
         if (!empty($children[$id]) && !in_array($r['status'], ['done', 'cancelled'], true)) {
-            $p = (int) round($val);
+            $p = max(0, min(100, (int) round($val)));
             if ($p !== (int) $r['progress']) {
                 DB::execute('UPDATE plan_plan_items SET progress = ? WHERE id = ?', [$p, $id]);
             }
````

**Casos do golden que mudariam.** Um: `planejamento/plan_recalc_progress/progress_acima_de_100`, com o item 1 passando de 228 para 100.

<a id="plan-acao-em-objetivo-cancelado"></a>

#### P3 · Ação dentro de objetivo cancelado conta no progresso do plano

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `plan-acao-em-objetivo-cancelado`*

**O que acontece.**

- No golden, `acao_dentro_de_objetivo_cancelado` dá 25% no plano.
- Dois cenários criados pela verificação:
  - **(1)** um único objetivo, cancelado, com uma ação a 80% e outra concluída: o plano mostra 90%;
  - **(2)** um objetivo A cancelado, com uma ação a 80%, e um objetivo B ativo, com meta e tarefa a 60% e sem ação: o plano mostra 80%. Ele conta o trabalho cancelado e ignora o trabalho real de B.

**Quem é afetado.** Gestores.

- Cancelar um objetivo para guardar o histórico, em vez de excluí-lo, é uso normal da tela.
- O percentual do plano no painel, na tela e na impressão passa a incluir trabalho cancelado.
- Não toca dado clínico.

**Por que é bug.** O comentário da função diz "cancelado não conta", e isso vale quando a conta é feita pelos contêineres. Só a conta pelas ações tem essa exceção.

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- Os dois sistemas gravam o mesmo progresso.
- A verificação trocou o diff. O original deixava o plano em 0% no cenário 2, quando o certo seria 60%.
- Este diff conflita com o de [P4](#plan-acao-aninhada-dupla-contagem). A versão combinada, que inclui também [P5](#plan-acao-em-ramo-concluido), está no [Apêndice A](#apêndice-a-diffs-combinados).

<details>
<summary>Ramo cancelado não conta (31 linhas)</summary>

````diff
--- a/modules/planejamento/lib.php
+++ b/modules/planejamento/lib.php
@@ -516,7 +516,27 @@
 
     $sum = 0.0;
     $w   = 0;
-    $actions = array_filter($byId, fn ($r) => $r['kind'] === 'action');
+    // "Cancelado não conta" vale para o ramo inteiro: ação com objetivo, meta
+    // ou ação cancelados acima dela sai da conta, como já acontece quando o
+    // plano não tem ações e a conta desce pelos contêineres. O filtro vem
+    // ANTES do "?:" para o plano cair nos itens de primeiro nível quando
+    // todas as ações estão em ramos cancelados.
+    // Algum item acima de $r (pai, avô...) satisfaz $pred? Protegido contra
+    // ciclo e contra pai de outro plano (que não está em $byId).
+    $ancestorIs = function (array $r, callable $pred) use ($byId): bool {
+        $seen = [];
+        $p = (int) ($r['parent_id'] ?? 0);
+        while ($p && isset($byId[$p]) && !isset($seen[$p])) {
+            if ($pred($byId[$p])) {
+                return true;
+            }
+            $seen[$p] = true;
+            $p = (int) ($byId[$p]['parent_id'] ?? 0);
+        }
+        return false;
+    };
+    $actions = array_filter($byId, fn ($r) => $r['kind'] === 'action'
+        && !$ancestorIs($r, fn ($a) => $a['status'] === 'cancelled'));
     $pool    = $actions ?: array_filter($byId, fn ($r) => (int) ($r['parent_id'] ?? 0) === 0);
     foreach ($pool as $id => $r) {
         $v = $calc((int) $id);
````

</details>

**Casos do golden que mudariam.**

- Um: `acao_dentro_de_objetivo_cancelado`, com o plano passando de 25% para 0%.
- Com a versão combinada, mudam 3:
  - este, de 25 para 0;
  - `acao_dentro_de_acao`, de 55 para 70;
  - `acao_dentro_de_acao_concluida`, de 83 para 100.
- Vale acrescentar ao golden um caso como o cenário 2.

<a id="plan-acao-aninhada-dupla-contagem"></a>

#### P4 · Ação dentro de ação é contada duas vezes no progresso

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** discutível · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `plan-acao-aninhada-dupla-contagem`*

**O que acontece.**

- Quando uma ação fica dentro de outra ação, a de dentro é contada duas vezes no progresso:
  - `acao_dentro_de_acao` dá 55% no plano, com os itens em 70, 40 e 0;
  - `acao_dentro_de_acao_concluida` dá 83%, com os itens em 10 e 30.
- A tela permite criar uma ação dentro de outra, e a API aceita.

**Quem é afetado.** Gestores: o percentual do plano fica distorcido. Não toca dado clínico.

**Por que é discutível.** O comentário da função não prevê ação dentro de ação, e a sequência padrão da tela é ação seguida de tarefa.

**Recomendação: corrigir nos dois sistemas quando a tela migrar, com a regra definida pelo dono.** Para aplicar junto com [P3](#plan-acao-em-objetivo-cancelado), usar a versão combinada.

````diff
--- a/modules/planejamento/lib.php
+++ b/modules/planejamento/lib.php
@@ -516,7 +516,22 @@
 
     $sum = 0.0;
     $w   = 0;
-    $actions = array_filter($byId, fn ($r) => $r['kind'] === 'action');
+    // Ação dentro de outra ação já entra pela média da ação de cima: contar
+    // as duas pesava a de dentro duas vezes (e uma ação concluída com
+    // subação em aberto puxava o plano para baixo de 100).
+    $underAction = function (array $r) use ($byId): bool {
+        $seen = [];
+        $p = (int) ($r['parent_id'] ?? 0);
+        while ($p && isset($byId[$p]) && !isset($seen[$p])) {
+            if ($byId[$p]['kind'] === 'action') {
+                return true;
+            }
+            $seen[$p] = true;
+            $p = (int) ($byId[$p]['parent_id'] ?? 0);
+        }
+        return false;
+    };
+    $actions = array_filter($byId, fn ($r) => $r['kind'] === 'action' && !$underAction($r));
     $pool    = $actions ?: array_filter($byId, fn ($r) => (int) ($r['parent_id'] ?? 0) === 0);
     foreach ($pool as $id => $r) {
         $v = $calc((int) $id);
````

**Casos do golden que mudariam.** Exatamente 2: `acao_dentro_de_acao` (de 55 para 70) e `acao_dentro_de_acao_concluida` (de 83 para 100).

<a id="plan-acao-em-ramo-concluido"></a>

#### P5 · Objetivo ou meta concluídos não valem 100 quando o plano tem ações

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `plan-acao-em-ramo-concluido`*

**O que acontece.** Cenários criados pela verificação:

- **Com ações:** dois objetivos marcados como concluídos, cada um mostrando 100% na tela, com ações a 0% e 20% dentro. O plano mostra **10%**.
- **A mesma árvore com metas no lugar das ações:** o plano mostra 100%.
- **Concluído no meio da árvore:** um objetivo com uma meta concluída (com uma ação a 0% dentro) e outra meta com uma ação a 50%. O objetivo mostra 75%, e o plano, 25%.

**Quem é afetado.** Gestores.

- Marcar o objetivo como concluído, em vez de cada ação, é um uso natural da tela.
- O plano mostra 10% com todos os objetivos verdes e em 100%, então painel, tela e impressão ficam incoerentes.

**Por que é bug.** O comentário da função diz "item concluído = 100". A conta pelas ações ignora o status dos itens acima delas.

**Recomendação: corrigir nos dois sistemas, junto com P3 e P4, de preferência com a versão combinada.**

<details>
<summary>Ramo concluído vale 100 (33 linhas)</summary>

````diff
--- a/modules/planejamento/lib.php
+++ b/modules/planejamento/lib.php
@@ -516,10 +516,30 @@
 
     $sum = 0.0;
     $w   = 0;
+    // Algum item acima de $r (pai, avô...) satisfaz $pred? Protegido contra
+    // ciclo e contra pai de outro plano (que não está em $byId).
+    $ancestorIs = function (array $r, callable $pred) use ($byId): bool {
+        $seen = [];
+        $p = (int) ($r['parent_id'] ?? 0);
+        while ($p && isset($byId[$p]) && !isset($seen[$p])) {
+            if ($pred($byId[$p])) {
+                return true;
+            }
+            $seen[$p] = true;
+            $p = (int) ($byId[$p]['parent_id'] ?? 0);
+        }
+        return false;
+    };
     $actions = array_filter($byId, fn ($r) => $r['kind'] === 'action');
     $pool    = $actions ?: array_filter($byId, fn ($r) => (int) ($r['parent_id'] ?? 0) === 0);
     foreach ($pool as $id => $r) {
         $v = $calc((int) $id);
+        // Objetivo/meta/ação concluídos acima da ação: o ramo vale 100, como
+        // na conta pelos contêineres ("item concluído = 100"). Sem isto, marcar
+        // o objetivo como concluído deixava o plano parado no % das ações.
+        if ($v !== null && $ancestorIs($r, fn ($a) => $a['status'] === 'done')) {
+            $v = 100.0;
+        }
         if ($v === null) {
             continue;
         }
````

</details>

**Casos do golden que mudariam.**

- Um: `acao_dentro_de_acao_concluida`, de 83 para 100.
- Nos cenários criados, o primeiro passa a 100% e o terceiro a 75%.
- Vale acrescentar ao golden um caso como o primeiro.

**Observação da verificação, sem item próprio.** A regra "plano = média das ações" ignora metas e tarefas fora de ações sempre que existe alguma ação no plano. No caso `hierarquia_com_acoes`, o único objetivo ativo mostra 71% e o plano, 63%. Está escrito no comentário da função, então é discutível, mas convém o dono confirmar antes do porte.

### 3.6 Permissões

As regras ficam em `core/src/Perms.php`. O TS tem o equivalente em `webapp/apps/api/src/nucleo/permissoes.ts`. O "Meu espaço" (`meu`) é o único módulo marcado como "todos": cada pessoa recebe todas as permissões dele, menos as negadas explicitamente.

<a id="perms-ordem-consultas-todos"></a>

#### PM1 · Permissões do "Meu espaço" dependem da ordem das consultas, e a tela grava o erro como revogação

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `perms-ordem-consultas-todos`*

**O que acontece.** Reproduzido pelas telas reais, com banco próprio:

1. O administrador salva, pela tela de Grupos, um grupo com duas permissões do Meu espaço ("agenda: ver" e "agenda: gerenciar") e um membro.
2. O membro abre agenda, e-mail, tarefas, solicitações e notas. As cinco telas abrem.
3. O administrador abre a ficha de permissões desse membro. No Meu espaço, só as duas caixas da agenda aparecem marcadas.
4. O administrador concede outra permissão qualquer (exportar documentos) e salva a ficha como a tela a mostra.
5. O banco ganha **13 negações** no Meu espaço: e-mail, tarefas, notas, formulários, solicitações e assistente.
6. O membro passa a receber "acesso negado" no e-mail, nas tarefas, nas solicitações e nas notas. Só a agenda continua abrindo.

**Por que acontece.**

- O cálculo de permissões guarda em memória, sem a regra "todos", o que leu do banco para o Meu espaço. Se outro módulo é consultado antes, a resposta para o Meu espaço passa a ser só o que o grupo concedeu.
- A ficha de permissões consulta os módulos em ordem, com o Meu espaço por último. Ao salvar, cada caixa desmarcada vira negação gravada.
- Casos no golden: `sequencia/documentos_antes_de_meu`, `sequencia/rh_antes_de_meu` e `sequencia/meu_antes_de_documentos`.

**Quem é afetado e como.**

- **A condição:** a pessoa precisa ter alguma permissão do Meu espaço concedida por grupo, o que só acontece pela tela de Grupos.
- **O gatilho que vai tornar isso provável:** um grupo salvo com "Marcar tudo" no Meu espaço vira parcial assim que o módulo ganha uma permissão nova. O catálogo do Meu espaço já cresceu de 6 para 11, depois 14 e 15 permissões. A partir daí, cada ficha salva de um membro grava a negação da permissão nova.
- **O efeito:** salvar a ficha revoga em silêncio, e de forma persistente, o e-mail pessoal, as tarefas, as notas, os formulários e as solicitações entre colegas. A tela responde "Permissões do usuário atualizadas.", e as solicitações enviadas por colegas deixam de poder ser vistas ou respondidas.
- **O que não acontece:** não há exposição de dados, porque a falha é para o lado fechado. Também não há efeito direto em paciente.
- **Detalhe:** se um administrador puser o Meu espaço em primeiro lugar na tela de Módulos, a ficha mostra as 15 caixas e o defeito some ali.

**Por que é bug.** O tratamento do "todos" (commit `2cb88a5`, 16/09/2026) entrou depois do cache (`23c9c1f`, 10/09/2026) e não foi encaixado nele. O comentário do código diz que, no módulo "todos", a pessoa recebe tudo menos as negações explícitas. O TS registra isso como "diferença deliberada" e não reproduz o defeito.

**Recomendação: corrigir já no PHP.**

- O defeito já grava dado errado sempre que um administrador salva a ficha de um membro de grupo com caixas parciais do Meu espaço. Com a próxima permissão nova, passará a acontecer com todo grupo "Marcar tudo".
- A correção é pequena, muda só três casos do golden e iguala o PHP ao TS.
- **Depois de corrigir, revisar as negações já gravadas:**
  - o alvo são as negações individuais no Meu espaço de membros de grupos que concedem algo nele;
  - o registro de auditoria não guarda o que mudou, então a revisão precisa do dono, porque uma negação pode ter sido intencional.

````diff
--- a/core/src/Perms.php
+++ b/core/src/Perms.php
@@ -188,6 +188,15 @@
         }
 
         foreach ($sets as $slug => $set) {
+            // Módulo 'todos' é resolvido em effective() (tudo menos as
+            // negações explícitas). Gravar aqui as concessões cruas dele
+            // fazia o resultado depender da ordem das consultas no request:
+            // consultado depois de outro módulo, devolvia só o que um grupo
+            // concedeu — e a tela de permissões gravava o resto como negação.
+            $mf = Modules::manifest((string) $slug);
+            if ($mf !== null && !empty($mf['todos'])) {
+                continue;
+            }
             self::$effective[$userId][(string) $slug] = $set;
         }
     }
````

(TS: nenhuma mudança.)

**Casos do golden que mudariam.**

- Exatamente 3 dos 695: `sequencia/documentos_antes_de_meu`, `sequencia/meu_antes_de_documentos` e `sequencia/rh_antes_de_meu`. Eles passam de 2 permissões para as 15 do Meu espaço.
- `sequencia/negacoes_meu_documentos_antes` e `sequencia/grupo_meu_sem_individual_documentos_antes` são casos de controle e não mudam.

<a id="perms-userswith-ignora-todos"></a>

#### PM2 · Lista de quem tem uma permissão do "Meu espaço" sai incompleta

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** sim · **Recomendação:** só documentar · **Verificação:** confirmado, com ajustes na análise · **Origem:** lista do README de caracterização · *id: `perms-userswith-ignora-todos`*

**O que acontece.** A função que lista quem tem uma permissão devolve, para o Meu espaço, só os administradores e quem tem concessão explícita, embora todo mundo tenha a permissão. Exemplo: `usersWith/meu/email.enviar` = [1, 9001, 9010].

**Quem é afetado.** Ninguém. Nenhum dos chamadores (manutenção, documentos, crons e controladores do RH) consulta o Meu espaço.

**Recomendação: só documentar.**

- Aplicar o diff nos dois sistemas só se surgir um chamador para o Meu espaço.
- Outra opção: o TS recusar a chamada nesse caso.

````diff
--- a/core/src/Perms.php
+++ b/core/src/Perms.php
@@ -224,6 +224,14 @@
         foreach (DB::query('SELECT id FROM users WHERE active = 1 AND is_admin = 1') as $r) {
             $ids[(int) $r['id']] = true;
         }
+        // Módulo 'todos': toda pessoa ativa tem a chave sem concessão gravada;
+        // quem tem negação individual sai no filtro final (can()).
+        $mf = Modules::manifest($module);
+        if ($mf !== null && !empty($mf['todos'])) {
+            foreach (DB::query('SELECT id FROM users WHERE active = 1') as $r) {
+                $ids[(int) $r['id']] = true;
+            }
+        }
         // diretos
         $rows = DB::query(
             "SELECT g.subject_id AS uid FROM permission_grants g
````

````diff
--- a/webapp/apps/api/src/nucleo/permissoes.ts
+++ b/webapp/apps/api/src/nucleo/permissoes.ts
@@ -189,6 +189,13 @@
     const admins = await this.db.execute(sql`SELECT id FROM users WHERE active = 1 AND is_admin = 1`);
     for (const r of linhasDe<{ id: number }>(admins)) candidatos.add(Number(r.id));
 
+    // Módulo 'todos': toda pessoa ativa tem a chave sem concessão gravada;
+    // quem tem negação individual sai no filtro final (como no PHP corrigido).
+    if (moduloTodos(modulo)) {
+      const ativos = await this.db.execute(sql`SELECT id FROM users WHERE active = 1`);
+      for (const r of linhasDe<{ id: number }>(ativos)) candidatos.add(Number(r.id));
+    }
+
     const diretos = await this.db.execute(sql`
       SELECT g.subject_id AS uid FROM permission_grants g
         JOIN users u ON u.id = g.subject_id AND u.active = 1
````

**Casos do golden que mudariam, se aplicado.**

- 2 casos: `usersWith/meu/agenda.view` e `usersWith/meu/email.enviar` passam a listar todos os usuários ativos.
- O 9013 continua fora, porque tem negações, e os inativos 9011 e 9012 também.
- O 9014 entra em `agenda.view`, porque a negação dele está em outra caixa ([PM6](#perms-negacao-outra-caixa-todos)).

<a id="perms-allowed-dois-nega"></a>

#### PM3 · Valor "2" numa permissão individual funciona como negação

**Alcança produção:** improvável · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** discutível · **Recomendação:** manter como está · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `perms-allowed-dois-nega`*

**O que acontece.**

- Uma linha de permissão individual com o valor 2 funciona como negação.
- Testado: com um grupo concedendo "ver funcionários" e a linha individual valendo 2, a pessoa recebe "acesso negado".
- No Meu espaço, o mesmo valor 2 é ignorado.

**Quem é afetado.** Ninguém, na prática.

- Todos os pontos do sistema que gravam permissão usam 0 ou 1: telas, script de migração, RH e migrações.
- O valor 2 só entra por SQL manual ou importação.

**Recomendação: manter como está.** É o comportamento mais seguro.

- **Opcional:** acrescentar uma regra no banco (CHECK) que só aceite 0 ou 1.
- Antes, rodar a consulta da [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura), que deve voltar vazia.
- **Atenção:** o número 022 da migração já é usado pela proposta de vacinação. Se a regra for aprovada, é preciso renumerar.

````diff
--- /dev/null
+++ b/sql/migrations/022_permission_grants_allowed_check.sql
@@ -0,0 +1,3 @@
+-- allowed só tem dois significados: 1 concede, 0 nega. Rode antes:
+-- SELECT * FROM permission_grants WHERE allowed NOT IN (0,1);  (deve vir vazio)
+ALTER TABLE permission_grants ADD CONSTRAINT chk_grant_allowed CHECK (allowed IN (0, 1));
````

**Casos do golden que mudariam.** Nenhum sem mudança de código. Com a regra no banco, a situação de teste do usuário 9017 deixa de poder ser gravada. Os casos `effective/9017_allowed_dois/*` e `can/9017/*` teriam de sair do alvo ou virar teste de recusa do banco.

<a id="perms-chaves-fora-do-catalogo"></a>

#### PM4 · Permissões fora do catálogo ("*", chaves removidas) contam

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `perms-chaves-fora-do-catalogo`*

**O que acontece.**

- Permissões gravadas que não existem no catálogo ("*", "documents.*", "documents.fly") entram no cálculo.
- Com isso, "tem a permissão '*'" responde sim, e o módulo aparece no menu.
- Testado: com só a linha avulsa "employees.fly" no RH, todas as telas do RH sem portão próprio deram "acesso negado", redirecionaram ou devolveram lista vazia. Nenhum dado foi exposto.

**Quem é afetado.** Ninguém, na prática.

- Os pontos do sistema que gravam permissão filtram pelo catálogo.
- Sobram três origens: SQL manual, importação e linhas que ficam para trás quando uma ação some de um módulo.
- Nenhum ponto do código usa permissão fora do catálogo.
- **Risco residual:** uma permissão órfã volta a valer se um módulo reintroduzir o mesmo nome com outro sentido.

**Recomendação: corrigir nos dois sistemas quando a tela de permissões migrar.**

- O teste diferencial compara PHP e TS, por isso a mudança tem de entrar nos dois ao mesmo tempo.
- Até lá, comparar as permissões gravadas com o catálogo em produção.
- Se for aplicado junto com [PM5](#perms-slug-outra-caixa), normalizar a caixa antes de validar.

<details>
<summary>PHP: só chaves do catálogo (39 linhas)</summary>

````diff
--- a/core/src/Perms.php
+++ b/core/src/Perms.php
@@ -158,6 +158,14 @@
         self::$loadedAll[$userId] = true;
 
         $sets = [];
+        // Só chaves do catálogo do módulo (o que a tela grava e o admin
+        // global recebe). Linha avulsa ('*', 'documents.*', chave removida
+        // de um module.php) não concede nada nem abre o módulo no menu.
+        $catalogo = [];
+        $valida = function (string $slug, string $key) use (&$catalogo): bool {
+            $catalogo[$slug] ??= array_flip(self::allKeys($slug));
+            return isset($catalogo[$slug][$key]);
+        };
 
         // 1) grupos
         $groupIds = self::groupIdsOf($userId);
@@ -169,7 +177,9 @@
                 $groupIds
             );
             foreach ($rows as $r) {
-                $sets[$r['module_slug']][$r['perm_key']] = true;
+                if ($valida((string) $r['module_slug'], (string) $r['perm_key'])) {
+                    $sets[$r['module_slug']][$r['perm_key']] = true;
+                }
             }
         }
 
@@ -181,7 +191,9 @@
         );
         foreach ($rows as $r) {
             if ((int) $r['allowed'] === 1) {
-                $sets[$r['module_slug']][$r['perm_key']] = true;
+                if ($valida((string) $r['module_slug'], (string) $r['perm_key'])) {
+                    $sets[$r['module_slug']][$r['perm_key']] = true;
+                }
             } else {
                 unset($sets[$r['module_slug']][$r['perm_key']]);
             }
````

</details>

````diff
--- a/webapp/apps/api/src/nucleo/permissoes.ts
+++ b/webapp/apps/api/src/nucleo/permissoes.ts
@@ -96,7 +96,9 @@
             eq(permissionGrants.allowed, true),
           ),
         );
-      for (const l of linhas) conjunto(concedidas, l.m).add(l.k);
+      // Só chaves do catálogo (como no PHP corrigido): linha avulsa ('*',
+      // chave removida de um module.php) não concede nem abre o módulo.
+      for (const l of linhas) if (chavesDoModulo(l.m).includes(l.k)) conjunto(concedidas, l.m).add(l.k);
     }
 
     // Sem ORDER BY, como no PHP: a ordem não altera o resultado, porque a
@@ -108,7 +110,7 @@
       .where(and(eq(permissionGrants.subjectType, 'user'), eq(permissionGrants.subjectId, userId)));
     for (const l of individuais) {
       if (l.a) {
-        conjunto(concedidas, l.m).add(l.k);
+        if (chavesDoModulo(l.m).includes(l.k)) conjunto(concedidas, l.m).add(l.k);
       } else {
         concedidas.get(l.m)?.delete(l.k);
       }
````

**Casos do golden que mudariam.** Exatamente 10, todos do usuário 9016:

- o cálculo de permissões em documentos, "inexistente" e "RH" passa a vazio;
- três verificações de "tem a permissão" passam a "não";
- ele sai de quatro listas de "quem tem a permissão".

<a id="perms-slug-outra-caixa"></a>

#### PM5 · Módulo gravado em maiúsculas ("RH"): uma negação assim não nega

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `perms-slug-outra-caixa`*

**O que acontece.**

- O banco compara o nome do módulo sem diferenciar maiúsculas, mas o cálculo em memória do PHP diferencia.
- Com uma permissão gravada como "RH", o módulo "rh" fica sem a permissão, e "RH" fica com ela.
- **O caso pior**, reproduzido:
  - uma pessoa com grupo que concede "ver funcionários" do RH e uma **negação** individual gravada como "RH" continua com acesso;
  - a tela de funcionários abre para ela.

**Quem é afetado.**

- **Origem:** só dado gravado à mão. O sistema não produz esse caso: a tela valida o módulo e o roteador põe o nome em minúsculas.
- **Autocorreção:** o próximo salvamento da ficha apaga a linha.
- **Efeito na lista do RH:** quem tem uma negação gravada como "RH" continua aparecendo na lista de quem tem a permissão. Por exemplo, continua sendo notificado de denúncias.
- **Por que importa:** uma revogação que não revoga é o pior tipo de falha.

**Recomendação: corrigir nos dois sistemas quando a tela de permissões migrar.**

- Hoje, rodar uma vez em produção a consulta da [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura).
- **Cuidado para o futuro:** o diff põe em minúsculas o que vem do banco, não o catálogo. Hoje nenhuma das 248 permissões tem maiúscula, mas uma permissão nova escrita com maiúsculas deixaria de funcionar em silêncio. Vale um teste que recuse isso no catálogo.

<details>
<summary>PHP: normalizar módulo e chave (51 linhas)</summary>

````diff
--- a/core/src/Perms.php
+++ b/core/src/Perms.php
@@ -133,7 +133,7 @@
                 [$userId, $module]
             );
             foreach ($negados as $n) {
-                unset($set[$n['perm_key']]);
+                unset($set[strtolower(trim((string) $n['perm_key']))]);
             }
             return self::$effective[$userId][$module] = $set;
         }
@@ -169,7 +169,7 @@
                 $groupIds
             );
             foreach ($rows as $r) {
-                $sets[$r['module_slug']][$r['perm_key']] = true;
+                $sets[self::norm($r['module_slug'])][self::norm($r['perm_key'])] = true;
             }
         }
 
@@ -180,10 +180,16 @@
             [$userId]
         );
         foreach ($rows as $r) {
+            // O banco compara module_slug/perm_key sem diferenciar maiúsculas
+            // e ignorando espaço final (collation); o array do PHP diferencia.
+            // Sem normalizar, uma NEGAÇÃO gravada como 'RH' não negava nada
+            // no 'rh' (o grupo continuava concedendo).
+            $slug = self::norm($r['module_slug']);
+            $key  = self::norm($r['perm_key']);
             if ((int) $r['allowed'] === 1) {
-                $sets[$r['module_slug']][$r['perm_key']] = true;
+                $sets[$slug][$key] = true;
             } else {
-                unset($sets[$r['module_slug']][$r['perm_key']]);
+                unset($sets[$slug][$key]);
             }
         }
 
@@ -192,6 +198,11 @@
         }
     }
 
+    private static function norm(mixed $v): string
+    {
+        return strtolower(trim((string) $v));
+    }
+
     public static function can(int $userId, string $module, string $permKey): bool
     {
         return isset(self::effective($userId, $module)[$permKey]);
````

</details>

<details>
<summary>TS: normalizar módulo e chave (47 linhas)</summary>

````diff
--- a/webapp/apps/api/src/nucleo/permissoes.ts
+++ b/webapp/apps/api/src/nucleo/permissoes.ts
@@ -29,6 +29,10 @@
 import { permissionGrants, userGroupMembers, users, type Db } from '@unificar/db';
 import { CATALOGO, chavesDoModulo, ehSlug } from '@unificar/shared';
 
+function norm(v: string): string {
+  return v.trim().toLowerCase();
+}
+
 function moduloTodos(slug: string): boolean {
   return ehSlug(slug) && CATALOGO[slug].todos;
 }
@@ -96,7 +100,7 @@
             eq(permissionGrants.allowed, true),
           ),
         );
-      for (const l of linhas) conjunto(concedidas, l.m).add(l.k);
+      for (const l of linhas) conjunto(concedidas, norm(l.m)).add(norm(l.k));
     }
 
     // Sem ORDER BY, como no PHP: a ordem não altera o resultado, porque a
@@ -107,10 +111,13 @@
       .from(permissionGrants)
       .where(and(eq(permissionGrants.subjectType, 'user'), eq(permissionGrants.subjectId, userId)));
     for (const l of individuais) {
+      // O banco compara slug/chave sem diferenciar maiúsculas e ignorando o
+      // espaço final; o Map diferencia. Sem normalizar, uma NEGAÇÃO gravada
+      // como 'RH' não negava nada no 'rh' (como no PHP corrigido).
       if (l.a) {
-        conjunto(concedidas, l.m).add(l.k);
+        conjunto(concedidas, norm(l.m)).add(norm(l.k));
       } else {
-        concedidas.get(l.m)?.delete(l.k);
+        concedidas.get(norm(l.m))?.delete(norm(l.k));
       }
     }
 
@@ -134,7 +141,7 @@
     const linhas = await this.db.execute(sql`
       SELECT perm_key FROM permission_grants
        WHERE subject_type = 'user' AND subject_id = ${userId} AND module_slug = ${modulo} AND allowed = 0`);
-    const negadas = new Set(linhasDe<{ perm_key: string }>(linhas).map((l) => l.perm_key));
+    const negadas = new Set(linhasDe<{ perm_key: string }>(linhas).map((l) => norm(l.perm_key)));
     this.cacheNegacoesTodos.set(chave, negadas);
     return negadas;
   }
````

</details>

**Casos do golden que mudariam.**

- Exatamente 8: os 6 do usuário 9016, em que "rh" e "RH" trocam de resultado e as listas se invertem;
- mais os 2 de [PM6](#perms-negacao-outra-caixa-todos).

<a id="perms-negacao-outra-caixa-todos"></a>

#### PM6 · Negação com a chave em maiúsculas não vale no "Meu espaço"

**Alcança produção:** improvável · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `perms-negacao-outra-caixa-todos`*

**O que acontece.** No Meu espaço, uma negação individual gravada com outra caixa pode não negar. A verificação separou as causas:

- **módulo em maiúsculas** ("MEU", com a chave "agenda.view"): a negação funciona;
- **chave em maiúsculas** ("meu", com a chave "Agenda.View"): a negação não funciona.

A causa é a caixa da **chave**, e não a do módulo, como o README diz. Caso no golden: `effective/9014_meu_negacao_outra_caixa/meu`.

**Quem é afetado.**

- Só dado gravado à mão.
- O efeito no Meu espaço é mínimo, porque o módulo só mostra o espaço da própria pessoa.

**Recomendação: corrigir nos dois sistemas, com a mesma correção de [PM5](#perms-slug-outra-caixa).** **Nenhum diff próprio.**

**Casos do golden que mudariam.**

- `effective/9014_meu_negacao_outra_caixa/meu` perde "agenda.view".
- `can/9014/meu/agenda.view` passa a "não".

<a id="perms-admin-global-da-sessao"></a>

#### PM7 · Administrador rebaixado continua administrador até o próximo login

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `perms-admin-global-da-sessao`*

**O que acontece.** Reproduzido pelas telas reais, sem nenhum comando direto no banco:

1. Um segundo administrador está logado e abre a administração de usuários, as denúncias do RH e a ficha de permissões de outra pessoa.
2. O administrador principal desmarca "administrador" desse usuário pela tela de usuários. O banco passa a registrá-lo como não administrador.
3. A sessão do rebaixado continua abrindo as três telas.
4. Pior: o rebaixado se promove de volta pela própria tela de usuários, e o banco volta a registrá-lo como administrador.
5. Só um login novo dá "acesso negado".

**Atenuante conferido:** rebaixar e redefinir a senha na mesma tela derruba a sessão antiga.

**Quem é afetado e como.**

- **Segurança da informação:** a sessão só expira depois de 8 horas sem uso, e não há limite absoluto de duração.
- **Quando importa:** um administrador rebaixado por troca de função, desligamento parcial ou resposta a incidente continua com acesso total: RH, saúde do trabalhador (vacinação), canal de denúncias, CCIH e administração de usuários.
- **O que ele pode fazer:** se promover de volta, como foi reproduzido, ou criar outro administrador.
- **Avaliação:** a probabilidade é baixa e o impacto, alto.

**Por que é bug.** É herança do primeiro commit do núcleo (`a93efd6`). O TS mudou de propósito: rebaixar vale na hora.

**Recomendação: corrigir já no PHP.**

- Enquanto o PHP existir, a pessoa rebaixada usa as telas antigas.
- A correção é pequena: o PHP já relê os dados do usuário em toda requisição autenticada.
- **Até corrigir:** para retirar um acesso imediatamente, desativar o usuário ou redefinir a senha junto com o rebaixamento.

<details>
<summary>Papel de administrador lido do banco a cada requisição (34 linhas)</summary>

````diff
--- a/core/src/Auth.php
+++ b/core/src/Auth.php
@@ -253,7 +253,7 @@
         if (!self::check()) {
             return null;
         }
-        if (self::$cachedUser === null) {
+        if (self::$cachedUser === null || (int) self::$cachedUser['id'] !== self::id()) {
             // Só consulta a época quando a coluna existe (migração 019). Sem
             // ela, um SELECT com UNIX_TIMESTAMP(password_changed_at) lançava
             // PDOException e derrubava TODA requisição autenticada com a tela
@@ -278,6 +278,9 @@
                 self::$cachedUser = null;
                 Session::destroy();
                 return null;
+            } else {
+                // Mantém a cópia da sessão igual ao banco (quem ainda a lê).
+                $_SESSION['is_global_admin'] = !empty(self::$cachedUser['is_admin']);
             }
         }
         return self::$cachedUser;
@@ -285,7 +288,11 @@
 
     public static function isGlobalAdmin(): bool
     {
-        return self::check() && !empty($_SESSION['is_global_admin']);
+        // O papel vem da linha de users relida a cada requisição (user()),
+        // não da cópia gravada na sessão no login: rebaixar um administrador
+        // tem de valer na hora (como no app novo), não só no próximo login.
+        $u = self::user();
+        return $u !== null && !empty($u['is_admin']);
     }
 
     public static function requireLogin(): void
````

</details>

(TS: nenhuma mudança.)

**Casos do golden que mudariam.** Exatamente 5:

- `isGlobalAdmin/logado_admin_sem_flag` passa a "sim";
- `isGlobalAdmin/logado_comum_com_flag` passa a "não";
- `sessao/logado_admin_do_banco_sem_flag_na_sessao` passa a ter todas as permissões de documentos;
- `sessao/logado_comum_com_flag_admin_na_sessao` e `sessao/logado_inativo_admin_flag` passam a vazio.

<a id="perms-effective-ignora-active"></a>

#### PM8 · Permissões de usuário inativo são calculadas como se ele estivesse ativo

**Alcança produção:** não · **Severidade:** nenhuma · **Confiança:** alta · **É bug?** discutível · **Recomendação:** manter como está · **Verificação:** confirmado · **Origem:** lista do README de caracterização · *id: `perms-effective-ignora-active`*

**O que acontece.**

- O cálculo de permissões de um usuário inativo dá o que ele teria se estivesse ativo.
- Um administrador inativo é reconhecido como administrador.
- Só a lista de "quem tem a permissão" filtra os inativos.

**Quem é afetado.** Ninguém, de forma explorável.

- A barreira está na sessão: a cada requisição, o sistema relê o usuário e derruba a sessão de quem está inativo. Isso foi testado: a requisição seguinte à desativação volta para o login.
- As rotas públicas não consultam permissão.
- Na administração, a ficha de um inativo mostra o que ele teria se fosse reativado.

**Recomendação: manter como está.**

- Documentar que esse cálculo é "o que a pessoa teria se estivesse ativa".
- Toda decisão de acesso precisa passar pela checagem de login.
- **Nenhum diff.**

**Casos do golden que mudariam.** Nenhum.

### 3.7 Login

Os sete primeiros itens estão em [`webapp/docs/arquitetura.md`](../webapp/docs/arquitetura.md), na seção "Riscos herdados do PHP, mantidos por paridade", como riscos a decidir nos dois sistemas. Os três últimos são achados novos.

**Como foi testado.** Tudo foi reproduzido na tela de login real, com as senhas guardadas no mesmo custo da produção (bcrypt custo 12).

**Os diffs individuais de login conflitam entre si no arquivo `core/src/Auth.php`.** Para aplicar o pacote inteiro no PHP, use a versão combinada do [Apêndice A](#apêndice-a-diffs-combinados), que passou em todos os cenários. Os diffs abaixo mostram cada correção em separado, com a parte do TS.

<a id="login-primeiro-acesso-oraculo"></a>

#### L1 · Mensagem e limite de 3 da conta de primeiro acesso revelam que ela ainda usa a senha inicial

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** riscos herdados listados em webapp/docs/arquitetura.md · *id: `login-primeiro-acesso-oraculo`*

**O que acontece.** Cinco tentativas de senha errada em cada tipo de login dão respostas diferentes:

| Tipo de login | Tentativas 1 a 3 | Tentativas 4 e 5 |
|---|---|---|
| Conta de primeiro acesso | "Credenciais inválidas." (cerca de 210 ms) | "Muitas tentativas nesta conta de primeiro acesso. Aguarde e procure o RH se precisar." (cerca de 4 ms) |
| Conta comum | "Credenciais inválidas." (cerca de 210 ms) | "Credenciais inválidas." (cerca de 210 ms) |
| Login inexistente | "Credenciais inválidas." (cerca de 3 ms) | "Credenciais inválidas." (cerca de 3 ms) |

Quatro tentativas bastam para saber se um CPF ainda usa a senha inicial. A 4ª resposta também chega 50 vezes mais rápido.

**Quem é afetado e como.**

- **Por que é fácil:** a senha inicial é a data de nascimento (ddmmaaaa) e o login é o CPF. A troca obrigatória de senha não pede a senha atual.
- **O ataque:** sabendo quais CPFs ainda usam a senha inicial, o atacante concentra os palpites de data de nascimento nessas contas. Dia e mês costumam ser conhecidos por colegas.
- **O resultado:** ao acertar, ele define a senha nova sem conhecer a anterior e fica com a conta, com acesso à área do funcionário, aos dados pessoais e aos registros de vacinação.

**Por que é bug.** O limite de 3 tentativas é intencional (commit `1247bc2`). A mensagem própria foi uma gentileza, e o documento de arquitetura já lista esse vazamento como risco a decidir.

**Fontes.**

- [OWASP, Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html): responder com mensagem genérica, exista ou não a conta, esteja ou não bloqueada. Conferido por espelho e busca.
- [CWE-204, Observable Response Discrepancy](https://cwe.mitre.org/data/definitions/204.html) e [CWE-208, Observable Timing Discrepancy](https://cwe.mitre.org/data/definitions/208.html).

**Recomendação: corrigir já no PHP.**

- **A correção:** a resposta passa a ser a mesma da senha errada, na mensagem e no tempo (o tempo de conferir uma senha de verdade). O limite de 3 continua.
- **Na tela:** a orientação "procure o RH" deve ir como texto fixo na tela de login, igual para todos. O diff não inclui esse texto; ele precisa ser acrescentado no modelo da tela.
- **Efeito colateral:** quem acerta a data depois de 3 erros recebe "Credenciais inválidas." e pode achar que errou a data.
- **No TS:** fazer igual antes de entrar no ar.
- O mesmo diff fecha [L10](#login-oraculo-tempo-existencia).

<details>
<summary>Mesma resposta e mesmo tempo para todos os casos (PHP e TS) (55 linhas)</summary>

````diff
--- a/core/src/Auth.php
+++ b/core/src/Auth.php
@@ -21,6 +21,8 @@
     private static ?array $cachedUser = null;
     /** Cache por request: users.password_changed_at existe? (migração 019) */
     private static ?bool $pwdCol = null;
+    /** Hash de uma senha aleatória: conferir contra ele gasta o tempo de um bcrypt de verdade. */
+    private const HASH_DESCARTAVEL = '$2y$12$RIhxnVulNq6P2wubjy1i1OPJPrnNyz2NeY5sW.pJLrOKRAsVQKfPq';
 
     /** @return array{ok: bool, error?: string, user?: array} */
     public static function attempt(string $login, string $password): array
@@ -52,13 +54,24 @@
         // conta (3 falhas) encarece a tentativa remota de adivinhar a data.
         // O gate de force_password_change (index.php) completa a defesa:
         // mesmo autenticado, a conta só alcança a tela de troca de senha.
-        if ($user && (int) ($user['force_password_change'] ?? 0) === 1
-            && self::primeiroAcessoBloqueado($login)) {
+        // A contagem roda para TODO login e a recusa é igual à da senha
+        // errada, com o custo de um bcrypt: a mensagem própria (e a resposta
+        // mais rápida) diziam que o login existe e ainda usa a senha inicial
+        // (a data de nascimento). A orientação "procure o RH" vai para o texto
+        // fixo da tela de login, igual para todos.
+        $primeiroAcessoBloqueado = self::primeiroAcessoBloqueado($login);
+        if ($user && (int) ($user['force_password_change'] ?? 0) === 1 && $primeiroAcessoBloqueado) {
+            password_verify($password, self::HASH_DESCARTAVEL);
             RateLimit::record($login, false);
-            return ['ok' => false, 'error' => 'Muitas tentativas nesta conta de primeiro acesso. Aguarde e procure o RH se precisar.'];
+            return ['ok' => false, 'error' => 'Credenciais inválidas.'];
         }
 
-        // 1) Autenticação local
+        // 1) Autenticação local. Sem conta (ou conta só do Moodle), confere
+        //    contra um hash descartável: responder mais rápido dizia, de fora,
+        //    quais logins existem.
+        if (!$user || !$user['password_hash']) {
+            password_verify($password, self::HASH_DESCARTAVEL);
+        }
         if ($user && $user['password_hash'] && password_verify($password, $user['password_hash'])) {
             if (!(int) $user['active']) {
                 RateLimit::record($login, false);
--- a/webapp/apps/api/src/nucleo/autenticacao.ts
+++ b/webapp/apps/api/src/nucleo/autenticacao.ts
@@ -74,8 +74,11 @@
   // logins são de primeiro acesso (senha inicial = data de nascimento).
   const primeiroAcessoBloqueado = await deps.limite.primeiroAcessoBloqueado(login);
   if (usuario?.forcePasswordChange && primeiroAcessoBloqueado) {
+    // Mesma resposta (mensagem, status 401 e tempo de um bcrypt) da senha
+    // errada: a própria dizia que o login existe e usa a senha inicial.
+    await conferirSenha(senha, undefined);
     await deps.limite.registrar(login, ip, false);
-    return recusa('primeiroAcesso');
+    return recusa('invalidas');
   }
 
   // conferirSenha gasta o tempo de um bcrypt mesmo sem usuário (ver senhas.ts).
````

</details>

**Casos do golden que mudariam.** Nenhum: login não está no golden. No TS, o teste `login.test.ts:128-136` passa a esperar a resposta 401 e a mensagem "Credenciais inválidas".

<a id="login-desativado-confirma-senha"></a>

#### L2 · "Usuário desativado" só aparece com a senha certa e a confirma

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** riscos herdados listados em webapp/docs/arquitetura.md · *id: `login-desativado-confirma-senha`*

**O que acontece.** Numa conta desativada, a senha errada dá "Credenciais inválidas.", e a senha certa dá "Usuário desativado. Procure o administrador.". A mensagem confirma qual é a senha.

**Quem é afetado.**

- **Como a conta fica desativada:** desligamento no RH, anonimização pela LGPD ou o botão Desativar.
- **O risco:** quem testa senhas contra a conta de um ex-funcionário descobre a certa e pode reaproveitá-la no Moodle, no e-mail ou numa eventual reativação.
- **O limite:** não dá acesso ao portal enquanto a conta estiver desativada.
- **O contador:** os palpites contam no limite por conta, menos pelo caminho do Moodle, que nem registra a falha.

**Fonte.** [OWASP, Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html): mensagem genérica também para conta "locked or disabled". Conferido por busca.

**Recomendação: corrigir nos dois sistemas, de preferência na mesma entrega das outras mensagens de login.** O caminho do Moodle passa a contar a falha.

<details>
<summary>Conta desativada responde como senha errada (PHP e TS) (49 linhas)</summary>

````diff
--- a/core/src/Auth.php
+++ b/core/src/Auth.php
@@ -62,7 +62,10 @@
         if ($user && $user['password_hash'] && password_verify($password, $user['password_hash'])) {
             if (!(int) $user['active']) {
                 RateLimit::record($login, false);
-                return ['ok' => false, 'error' => 'Usuário desativado. Procure o administrador.'];
+                // Mesma resposta da senha errada: a mensagem própria só
+                // aparecia com a senha CERTA e confirmava a senha de uma
+                // conta desativada (reaproveitável no Moodle, no e-mail...).
+                return ['ok' => false, 'error' => 'Credenciais inválidas.'];
             }
             RateLimit::record($login, true);
             self::establish($user);
@@ -75,7 +78,8 @@
             if ($moodle['ok']) {
                 $user = self::provisionFromMoodle($moodle['user'], $user);
                 if (!(int) $user['active']) {
-                    return ['ok' => false, 'error' => 'Usuário desativado. Procure o administrador.'];
+                    RateLimit::record($login, false);
+                    return ['ok' => false, 'error' => 'Credenciais inválidas.'];
                 }
                 RateLimit::record($login, true);
                 self::establish($user);
--- a/webapp/apps/api/src/nucleo/autenticacao.ts
+++ b/webapp/apps/api/src/nucleo/autenticacao.ts
@@ -82,7 +82,8 @@
   if (await conferirSenha(senha, usuario?.passwordHash)) {
     if (!usuario!.active) {
       await deps.limite.registrar(login, ip, false);
-      return recusa('desativado');
+      // Só aparecia com a senha CERTA: confirmava a senha de conta desativada.
+      return recusa('invalidas');
     }
     await deps.limite.registrar(login, ip, true);
     return { ok: true, usuario: usuario! };
@@ -106,8 +107,10 @@
           deps.log,
         );
       }
-      // Como no PHP: inativo pelo Moodle não conta tentativa.
-      if (!local.active) return recusa('desativado');
+      if (!local.active) {
+        await deps.limite.registrar(login, ip, false);
+        return recusa('invalidas');
+      }
       await deps.limite.registrar(login, ip, true);
       return { ok: true, usuario: local };
     }
````

</details>

**Casos do golden que mudariam.** Nenhum. No TS, o teste `login.test.ts:91-100` muda.

<a id="login-sucesso-zera-falhas-do-ip"></a>

#### L3 · Login certo apaga as falhas do IP, inclusive contra outras contas

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** riscos herdados listados em webapp/docs/arquitetura.md · *id: `login-sucesso-zera-falhas-do-ip`*

**O que acontece.**

- Um login certo apaga todas as falhas registradas para o IP, inclusive as tentadas contra outras contas.
- **Teste:** num IP só, foram 4 palpites contra cada uma de 8 contas, com um login próprio válido a cada 4.
  - Antes da correção, 31 de 32 palpites foram avaliados sem bloqueio do IP. Numa segunda rodada, 40 de 40.
  - Com a correção, o contador do IP só sobe, e 10 palpites são recusados.

**Quem é afetado e como.**

- **Quem consegue explorar:** qualquer um que tenha uma conta válida e ataque do mesmo IP. Atrás do NAT do hospital, os logins dos colegas também zeram o contador.
- **O efeito:** o limite por IP deixa de existir, e fica possível testar senhas comuns contra todas as contas.
- **O que continua valendo:** o limite por conta.

**Por que é bug.** A intenção do primeiro commit era que "quem acertou não deve continuar bloqueado". Sem querer, esse reset é o que torna tolerável o teto de 5 falhas por IP atrás do NAT ([L8](#login-ip-compartilhado-bloqueia-todos)).

**Fontes.**

- [OWASP ASVS, issue 906](https://github.com/OWASP/ASVS/issues/906): só limite por usuário deixa trocar de usuário no mesmo IP; só limite por IP deixa trocar de IP.
- [CWE-307](https://cwe.mitre.org/data/definitions/307.html).

**Recomendação: corrigir já no PHP, em duas etapas.**

- **O problema:** sem o reset, o teto do IP passa a acumular as falhas de **todo o hospital** durante 15 minutos. Com o padrão proposto de 30, uma troca de turno com muita gente errando a senha pode bloquear o login do hospital inteiro.
- **Por que não dá para medir hoje:** o próprio reset apaga as linhas de falha do IP.
- **Etapa 1:** publicar com o teto do IP bem acima de 30, ou com os IPs de saída do hospital isentos (lista na configuração), e registrar as falhas por IP durante algumas semanas.
- **Etapa 2:** ajustar `security.login_max_attempts_ip`.
- **No TS:** a mesma mudança precisa entrar antes de o TS ir ao ar, porque a tabela é a mesma. No diff do TS, o teto do IP tem padrão fixo de 30 e ainda precisa ser ligado à configuração.

<details>
<summary>Sucesso só apaga as falhas da conta; teto próprio para o IP (PHP e TS) (80 linhas)</summary>

````diff
--- a/core/src/RateLimit.php
+++ b/core/src/RateLimit.php
@@ -10,9 +10,13 @@
     public static function isBlocked(string $identifier): bool
     {
         $max    = (int) Config::get('security.login_max_attempts', 5);
+        // Teto próprio, mais alto, para o IP: o hospital inteiro pode sair
+        // por um IP só (NAT), e o sucesso de um login não zera mais as falhas
+        // do IP (ver record()). O limite que protege cada conta é o de cima.
+        $maxIp  = (int) Config::get('security.login_max_attempts_ip', 30);
         $window = (int) Config::get('security.login_lockout_min', 15);
 
-        foreach ([$identifier, Audit::ip()] as $key) {
+        foreach ([[$identifier, $max], [Audit::ip(), $maxIp]] as [$key, $limite]) {
             if ($key === '') {
                 continue;
             }
@@ -21,7 +25,7 @@
                  WHERE identifier = ? AND success = 0 AND attempted_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)',
                 [$key, $window]
             );
-            if ((int) ($row['n'] ?? 0) >= $max) {
+            if ((int) ($row['n'] ?? 0) >= $limite) {
                 return true;
             }
         }
@@ -33,7 +37,10 @@
         DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [$identifier, $success ? 1 : 0]);
         DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [Audit::ip(), $success ? 1 : 0]);
         if ($success) {
-            DB::execute('DELETE FROM login_attempts WHERE identifier IN (?, ?)', [$identifier, Audit::ip()]);
+            // Só as linhas DESTA conta. Apagar também as do IP deixava quem
+            // tem uma conta válida zerar, a cada login próprio, o contador do
+            // IP usado para palpites contra as contas dos outros.
+            DB::execute('DELETE FROM login_attempts WHERE identifier = ?', [$identifier]);
         }
         // Limpeza oportunista
         if (random_int(1, 50) === 1) {
--- a/webapp/apps/api/src/nucleo/limiteLogin.ts
+++ b/webapp/apps/api/src/nucleo/limiteLogin.ts
@@ -26,7 +26,7 @@
 export class LimiteLogin {
   constructor(
     private readonly db: Db,
-    private readonly opcoes: { maxTentativas: number; janelaMin: number },
+    private readonly opcoes: { maxTentativas: number; janelaMin: number; maxTentativasIp?: number },
   ) {}
 
   private async falhasRecentes(identificador: string): Promise<number> {
@@ -41,9 +41,15 @@
   }
 
   async bloqueado(identificador: string, ip: string): Promise<boolean> {
-    for (const chave of [identificador, ip]) {
+    // Teto do IP mais alto (o hospital pode sair por um IP só) — o mesmo
+    // security.login_max_attempts_ip do PHP; o limite por conta é o de cima.
+    const pares: [string, number][] = [
+      [identificador, this.opcoes.maxTentativas],
+      [ip, this.opcoes.maxTentativasIp ?? 30],
+    ];
+    for (const [chave, limite] of pares) {
       if (chave === '') continue;
-      if ((await this.falhasRecentes(chave)) >= this.opcoes.maxTentativas) return true;
+      if ((await this.falhasRecentes(chave)) >= limite) return true;
     }
     return false;
   }
@@ -71,9 +77,9 @@
       { identifier: ip, success: sucesso },
     ]);
     if (sucesso) {
-      await this.db
-        .delete(loginAttempts)
-        .where(sql`${loginAttempts.identifier} IN (${identificador}, ${ip})`);
+      // Só as da conta: apagar as do IP deixava uma conta válida zerar o
+      // contador do IP usado contra as contas dos outros.
+      await this.db.delete(loginAttempts).where(sql`${loginAttempts.identifier} = ${identificador}`);
     }
     if (randomInt(1, 51) === 1) {
       await this.db
````

</details>

**Casos do golden que mudariam.** Nenhum. No TS mudam dois testes de `login.test.ts`:

- linhas 109-115, porque o bloqueio do IP passa a exigir 30 falhas;
- linhas 117-124, porque a linha de falha do IP passa a ficar gravada.

<a id="login-contadores-email-usuario-separados"></a>

#### L4 · E-mail e usuário contam separado para a mesma conta (dobra os palpites)

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** riscos herdados listados em webapp/docs/arquitetura.md · *id: `login-contadores-email-usuario-separados`*

**O que acontece.**

- O limite de tentativas é contado pelo texto digitado. Por isso, o e-mail e o usuário da mesma pessoa contam separado:
  - "maria.souza" recebeu 5 palpites, e "MARIA.SOUZA" nenhum a mais, porque o banco trata as duas formas como iguais;
  - o e-mail dela recebeu mais 5.
- Na conta de primeiro acesso: 3 palpites pelo CPF e mais 3 pelo e-mail automático "CPF@sem-email.local".
- Prova de que os palpites são avaliados de verdade: a senha certa entrou na 6ª tentativa.

**Quem é afetado.** O defeito dobra a velocidade de adivinhação contra cada conta, inclusive as de primeiro acesso, que têm senha fraca.

**Por que é bug.** O comentário do código diz "um teto estrito por conta (3 falhas)", e o código não cumpre isso.

**Recomendação: corrigir já no PHP, mas SÓ junto com [L9](#login-chave-interna-2fa-no-campo-login).**

- **Por que juntos:** a chave nova ("conta:" seguido do número do usuário) pode ser forjada pelo próprio campo de login. Com só este diff, digitar "conta:202" cinco vezes no login bloqueou a conta número 202 com a senha certa. Bastou saber o número, que é sequencial. Com os dois diffs juntos, o bloqueio não acontece.
- **Efeito colateral aceito:** o bloqueio de uma conta por terceiros (5 erros) passa a valer para o usuário e o e-mail ao mesmo tempo.
- **No TS:** a mudança vai junto, porque a tabela é a mesma.
- **Na troca:** as falhas antigas, contadas pelo texto, deixam de contar por até 15 minutos.

<details>
<summary>Um contador por conta (PHP e TS) (125 linhas)</summary>

````diff
--- a/core/src/Auth.php
+++ b/core/src/Auth.php
@@ -36,15 +36,21 @@
             $login = preg_replace('/\D/', '', $login);
         }
 
-        if (RateLimit::isBlocked($login)) {
-            return ['ok' => false, 'error' => 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'];
-        }
-
         $user = DB::queryOne(
             'SELECT * FROM users WHERE (email = ? OR username = ?) LIMIT 1',
             [$login, $login]
         );
 
+        // Um contador por CONTA. Pelo texto digitado, e-mail e usuário da
+        // mesma pessoa eram contadores separados: 5 + 5 palpites por janela
+        // (3 + 3 na conta de primeiro acesso, cujo e-mail do RH é
+        // "<cpf>@sem-email.local", previsível). Login que não casa com
+        // nenhuma conta continua contando pelo texto.
+        $chave = $user ? 'conta:' . (int) $user['id'] : $login;
+        if (RateLimit::isBlocked($chave)) {
+            return ['ok' => false, 'error' => 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'];
+        }
+
         // Trava reforçada para contas de PRIMEIRO ACESSO (força troca de
         // senha). A senha inicial do funcionário é a data de nascimento
         // (ddmmaaaa, baixa entropia e às vezes conhecida). O limite comum
@@ -53,18 +59,18 @@
         // O gate de force_password_change (index.php) completa a defesa:
         // mesmo autenticado, a conta só alcança a tela de troca de senha.
         if ($user && (int) ($user['force_password_change'] ?? 0) === 1
-            && self::primeiroAcessoBloqueado($login)) {
-            RateLimit::record($login, false);
+            && self::primeiroAcessoBloqueado($chave)) {
+            RateLimit::record($chave, false);
             return ['ok' => false, 'error' => 'Muitas tentativas nesta conta de primeiro acesso. Aguarde e procure o RH se precisar.'];
         }
 
         // 1) Autenticação local
         if ($user && $user['password_hash'] && password_verify($password, $user['password_hash'])) {
             if (!(int) $user['active']) {
-                RateLimit::record($login, false);
+                RateLimit::record($chave, false);
                 return ['ok' => false, 'error' => 'Usuário desativado. Procure o administrador.'];
             }
-            RateLimit::record($login, true);
+            RateLimit::record($chave, true);
             self::establish($user);
             return ['ok' => true, 'user' => $user];
         }
@@ -77,13 +83,13 @@
                 if (!(int) $user['active']) {
                     return ['ok' => false, 'error' => 'Usuário desativado. Procure o administrador.'];
                 }
-                RateLimit::record($login, true);
+                RateLimit::record($chave, true);
                 self::establish($user);
                 return ['ok' => true, 'user' => $user];
             }
         }
 
-        RateLimit::record($login, false);
+        RateLimit::record($chave, false);
         return ['ok' => false, 'error' => 'Credenciais inválidas.'];
     }
 
--- a/webapp/apps/api/src/nucleo/autenticacao.ts
+++ b/webapp/apps/api/src/nucleo/autenticacao.ts
@@ -60,31 +60,34 @@
   const login = normalizarLogin(loginBruto);
   if (login === '' || senha === '') return recusa('vazio');
 
-  if (await deps.limite.bloqueado(login, ip)) return recusa('bloqueado');
-
   const [usuario] = await deps.db
     .select()
     .from(users)
     .where(or(eq(users.email, login), eq(users.username, login)))
     .limit(1);
 
+  // Um contador por CONTA (e-mail e usuário eram contadores separados) —
+  // a mesma chave 'conta:<id>' do PHP, que divide a tabela.
+  const chave = usuario ? `conta:${usuario.id}` : login;
+  if (await deps.limite.bloqueado(chave, ip)) return recusa('bloqueado');
+
   // A contagem roda para TODO login, exista a conta ou não. Consultar só
   // quando a conta existe e é de primeiro acesso deixava essas respostas uma
   // consulta mais lentas — e a diferença de tempo apontava, de fora, quais
   // logins são de primeiro acesso (senha inicial = data de nascimento).
-  const primeiroAcessoBloqueado = await deps.limite.primeiroAcessoBloqueado(login);
+  const primeiroAcessoBloqueado = await deps.limite.primeiroAcessoBloqueado(chave);
   if (usuario?.forcePasswordChange && primeiroAcessoBloqueado) {
-    await deps.limite.registrar(login, ip, false);
+    await deps.limite.registrar(chave, ip, false);
     return recusa('primeiroAcesso');
   }
 
   // conferirSenha gasta o tempo de um bcrypt mesmo sem usuário (ver senhas.ts).
   if (await conferirSenha(senha, usuario?.passwordHash)) {
     if (!usuario!.active) {
-      await deps.limite.registrar(login, ip, false);
+      await deps.limite.registrar(chave, ip, false);
       return recusa('desativado');
     }
-    await deps.limite.registrar(login, ip, true);
+    await deps.limite.registrar(chave, ip, true);
     return { ok: true, usuario: usuario! };
   }
 
@@ -108,12 +111,12 @@
       }
       // Como no PHP: inativo pelo Moodle não conta tentativa.
       if (!local.active) return recusa('desativado');
-      await deps.limite.registrar(login, ip, true);
+      await deps.limite.registrar(chave, ip, true);
       return { ok: true, usuario: local };
     }
   }
 
-  await deps.limite.registrar(login, ip, false);
+  await deps.limite.registrar(chave, ip, false);
   return recusa('invalidas');
 }
 
````

</details>

**Casos do golden que mudariam.** Nenhum. No TS mudam `login.test.ts:117-124` e `:138-145`.

**Depois da correção (revisão de 08/12/2026), dois furos que sobravam no "um contador por conta", fechados no PHP e no TS:**

- **Com o Moodle ligado,** o texto digitado ia cru ao `login/token.php`, e o Moodle lê o usuário por `PARAM_USERNAME` (trim, minúsculas, sem espaço, só `[-.@_a-z0-9]`, com `extendedusernamechars` desligado, o padrão). "jsilva!", "j silva" e "jsilva}" entravam no Moodle como "jsilva", mas cada variante era uma chave nova aqui (`login:<variante>`), e a senha certa com uma variante abria a sessão da conta bloqueada e apagava as falhas dela. O Moodle não tem trava própria por padrão (`lockoutthreshold` = 0). Agora o portal manda ao Moodle o usuário já limpo (`MoodleAuth::usuarioDoMoodle` / `usuarioDoMoodle`) e conta o palpite também na chave desse usuário (a conta local que ele casa, ou `login:<usuário limpo>`). A conta que o vínculo automático considera passa a ser a casada pelo usuário limpo: "jsilvá" casava aqui com a conta pré-cadastrada "jsilva" (a collation ignora o acento) enquanto o Moodle autenticava "jsilv", outra pessoa. `moodle.extended_username_chars` / `MOODLE_EXTENDED_USERNAME_CHARS` acompanham o Moodle de produção (padrão desligado). Testes: `test/diferencial/login-moodle-variantes.test.ts`.
- **Tentativas simultâneas** liam a mesma contagem: a ordem era contar, conferir a senha (bcrypt, Moodle) e só então gravar a falha. 30 senhas erradas em paralelo contra uma conta tiveram 17 conferidas no PHP-FPM e 30 no TS. Agora a falha é gravada antes de conferir e a contagem vem depois, já com ela (`RateLimit::reservar` / `LimiteLogin.reservar`): a 6ª requisição vê pelo menos 6 linhas, seja qual for a ordem. A recusa por bloqueio continua sem contar, e o acerto apaga as falhas da conta como antes. Vale também para o `2fa:<id>` e para a `senha:<id>` da troca de senha.

<a id="login-email-ou-usuario-sem-order-by"></a>

#### L5 · E-mail de uma pessoa igual ao usuário de outra: o login casa com duas contas

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir no PHP e no TS quando a tela migrar · **Verificação:** confirmado · **Origem:** riscos herdados listados em webapp/docs/arquitetura.md · *id: `login-email-ou-usuario-sem-order-by`*

**O que acontece.** Reproduzido pela tela real:

- O administrador criou, pela tela de usuários, uma conta "Outra" cujo nome de usuário é igual ao e-mail da Maria. A tela aceitou.
- Na busca do login, o banco devolveu a linha da Maria, que tem o número menor.
- A Outra recebeu "Credenciais inválidas." com o usuário que tinha acabado de receber.

**Quem é afetado.**

- **Onde a colisão nasce:**
  - a tela de usuários confere só usuário com usuário e e-mail com e-mail, e não valida o e-mail no servidor;
  - o RH, ao criar o acesso do funcionário, também confere uma coluna de cada vez;
  - o vínculo com o Moodle insere sem conferir.
- **O efeito:** por si só, não há tomada de conta, porque a senha é conferida contra a linha devolvida. Mas uma das pessoas não entra com aquele texto, e as falhas dela contam no mesmo contador, o que pode bloquear a outra.
- **Com o Moodle ligado,** vira tomada de conta ([L6](#login-moodle-vincula-por-usuario-email)).

**Recomendação: corrigir nos dois sistemas quando a tela migrar.**

- Impedir a colisão onde ela nasce e tornar a busca previsível: vale o nome de **usuário**.
- Antes, rodar a consulta de colisões da [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura). Se vier vazia, o risco é só futuro.
- **Decisão do dono:** quem vence numa colisão que já existe. A alternativa é recusar o login ambíguo.
- Se o Moodle estiver ligado, priorizar junto com o item L6.

<details>
<summary>Busca previsível e colisão recusada na origem (54 linhas)</summary>

````diff
--- a/core/src/Auth.php
+++ b/core/src/Auth.php
@@ -41,8 +41,11 @@
         }
 
         $user = DB::queryOne(
-            'SELECT * FROM users WHERE (email = ? OR username = ?) LIMIT 1',
-            [$login, $login]
+            // Se o e-mail de uma pessoa for o usuário de outra (o banco aceita:
+            // os UNIQUE são separados), vale o USUÁRIO, e não a linha que o
+            // otimizador devolver primeiro.
+            'SELECT * FROM users WHERE (email = ? OR username = ?) ORDER BY (username = ?) DESC, id LIMIT 1',
+            [$login, $login, $login]
         );
 
         // Trava reforçada para contas de PRIMEIRO ACESSO (força troca de
--- a/core/controllers/admin.php
+++ b/core/controllers/admin.php
@@ -678,7 +678,12 @@
             core_redirect('index.php?m=admin&a=users');
         }
 
-        $dupe = DB::queryOne('SELECT id FROM users WHERE (username = ? OR email = ?) AND id <> ?', [$username, $email, $id]);
+        // Cruzado também: usuário de um igual ao e-mail de outro deixa o mesmo
+        // texto de login casar com duas contas.
+        $dupe = DB::queryOne(
+            'SELECT id FROM users WHERE (username IN (?, ?) OR email IN (?, ?)) AND id <> ?',
+            [$username, $email, $email, $username, $id]
+        );
         if ($dupe) {
             Flash::set('error', 'Já existe um usuário com esse e-mail ou nome de usuário.');
             core_redirect('index.php?m=admin&a=' . ($id ? 'user_form&id=' . $id : 'user_form'));
--- a/modules/rh/app/helpers/EmployeeAccess.php
+++ b/modules/rh/app/helpers/EmployeeAccess.php
@@ -302,7 +302,7 @@
     {
         $email = mb_strtolower(trim($email));
         if ($email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL)) {
-            $dup = Core\DB::queryOne('SELECT id FROM users WHERE email = ? LIMIT 1', [$email]);
+            $dup = Core\DB::queryOne('SELECT id FROM users WHERE email = ? OR username = ? LIMIT 1', [$email, $email]);
             if (!$dup) {
                 return $email;
             }
--- a/webapp/apps/api/src/nucleo/autenticacao.ts
+++ b/webapp/apps/api/src/nucleo/autenticacao.ts
@@ -66,6 +66,8 @@
     .select()
     .from(users)
     .where(or(eq(users.email, login), eq(users.username, login)))
+    // e-mail de uma pessoa = usuário de outra: vale o usuário (como no PHP corrigido)
+    .orderBy(sql`(${users.username} = ${login}) DESC`, users.id)
     .limit(1);
 
   // A contagem roda para TODO login, exista a conta ou não. Consultar só
````

</details>

**Casos do golden que mudariam.** Nenhum. Numa colisão que já existe, quem entra por aquele texto passa a ser o dono do usuário, e a dona do e-mail usa o próprio nome de usuário.

<a id="login-moodle-vincula-por-usuario-email"></a>

#### L6 · Com o Moodle ligado, quem tem lá o mesmo usuário ou e-mail entra na conta local de outra pessoa

**Alcança produção:** sim, se o login pelo Moodle estiver ligado · **Severidade:** alta · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** riscos herdados listados em webapp/docs/arquitetura.md · *id: `login-moodle-vincula-por-usuario-email`*

**O que acontece.** Reproduzido com o sistema real, o login pelo Moodle ligado e um Moodle falso local:

1. **Mesmo usuário.**
   - No portal, "jsilva" é o João, que tem senha própria. No Moodle, "jsilva" é a Joana.
   - A Joana entra no portal com "jsilva" e a senha do Moodle, e a sessão é a do João.
   - A conta do João passa a ter o nome "Joana Silva (Moodle)". Com o token de administrador do Moodle configurado, o e-mail do João vira o da Joana.
   - O João continua entrando com a senha dele: as duas pessoas ficam na mesma conta.
2. **Conta "admin".** A conta "admin" do Moodle entra na conta "admin" do portal, que é administrador global, e abre a administração de usuários.
3. **Mesmo e-mail.** Com o token de administrador do Moodle, uma conta "outro.nome" cujo e-mail no Moodle é igual ao de uma pessoa do portal entra na conta dessa pessoa, embora "outro.nome" nem exista no portal. Sem o token, cria uma conta nova.

**Quem é afetado e como.**

- **Precondições:**
  - o login pelo Moodle ligado em produção. Ele vem desligado no exemplo de configuração, mas o checklist de implantação o trata como existente;
  - uma coincidência de identidade entre as duas bases.
- **Caminho mais perigoso:** se o Moodle permitir autocadastro por e-mail, qualquer pessoa cria lá uma conta com o usuário que quiser. Como o usuário dos funcionários criados pelo RH é o CPF, quem souber o CPF de alguém entra na conta dessa pessoa no portal, desde que esse CPF ainda não exista como usuário no Moodle.
- **Atenuante do cenário 2:** o Moodle real não gera token automaticamente para o administrador do site. A documentação antiga diz isso, mas um token pode ser criado à mão.
- **O efeito:** tomada de conta, com as permissões dela (RH, saúde do trabalhador, denúncias, CCIH; no caso do "admin", a plataforma inteira).
- **A tomada persiste:** com o token, o e-mail da vítima é trocado e a redefinição de senha passa a ir para o atacante. A conta continua tomada mesmo se o Moodle for desligado.
- **Rastro:** o nome é sobrescrito, e o vínculo não fica registrado na auditoria.

**Por que é bug.** O desenho do login único supõe que o mesmo nome de usuário seja a mesma pessoa, e isso é falso. Essa regra existe desde o primeiro commit (`a93efd6`), e o TS a repete.

**Fontes.**

- [Moodle Docs, FAQ do Moodle Mobile (versão 2.9)](https://docs.moodle.org/29/en/Moodle_Mobile_FAQ): o token automático não está disponível para administradores do site, que precisam criá-lo à mão. Só encontrado na documentação antiga; a página atual não pôde ser conferida.
- [Moodle Docs, autocadastro por e-mail (5.x)](https://docs.moodle.org/502/en/Email-based_self-registration): permite criar conta pelo botão "Create new account" da página de login.

**Recomendação: corrigir já no PHP.**

- **O que a correção faz:**
  - o vínculo automático só vale para conta sem senha local e sem outro vínculo;
  - a tentativa recusada fica registrada na auditoria.
- **Primeiro, antes de tudo:**
  1. confirmar se o login pelo Moodle está ligado;
  2. revisar, uma a uma, as contas que já têm vínculo com o Moodle e senha própria (consulta na [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura)). Vínculos já gravados continuam valendo, inclusive os errados;
  3. conferir se o Moodle permite autocadastro e restringi-lo;
  4. trocar o nome do usuário "admin" do portal.
- **Contenção, se a correção atrasar e o Moodle estiver ligado:** desligar o vínculo automático, ou o login pelo Moodle.
- **Efeito no uso:** quem tem conta no portal com senha própria e ainda sem vínculo deixa de entrar com a senha do Moodle e passa a usar a do portal.

<details>
<summary>Vínculo automático só para conta sem senha local (PHP e TS) (109 linhas)</summary>

````diff
--- a/core/src/Auth.php
+++ b/core/src/Auth.php
@@ -72,8 +72,9 @@
         // 2) Moodle (auto-provisionamento)
         if (Config::get('moodle.enabled', false)) {
             $moodle = MoodleAuth::attempt($login, $password);
-            if ($moodle['ok']) {
-                $user = self::provisionFromMoodle($moodle['user'], $user);
+            $vinculado = $moodle['ok'] ? self::provisionFromMoodle($moodle['user'], $user) : null;
+            if ($vinculado !== null) {
+                $user = $vinculado;
                 if (!(int) $user['active']) {
                     return ['ok' => false, 'error' => 'Usuário desativado. Procure o administrador.'];
                 }
@@ -87,13 +88,30 @@
         return ['ok' => false, 'error' => 'Credenciais inválidas.'];
     }
 
-    /** Cria/atualiza usuário local a partir dos dados do Moodle. */
-    private static function provisionFromMoodle(array $mUser, ?array $existing): array
+    /**
+     * Cria/atualiza usuário local a partir dos dados do Moodle. null = existe
+     * conta local com esse usuário/e-mail que NÃO pode ser vinculada sozinha.
+     */
+    private static function provisionFromMoodle(array $mUser, ?array $existing): ?array
     {
-        // Tenta casar por moodle_user_id, depois por username/email
-        $local = DB::queryOne('SELECT * FROM users WHERE moodle_user_id = ? LIMIT 1', [$mUser['id']])
-            ?? $existing
-            ?? DB::queryOne('SELECT * FROM users WHERE username = ? OR email = ? LIMIT 1', [$mUser['username'], $mUser['email'] ?? '']);
+        $local = DB::queryOne('SELECT * FROM users WHERE moodle_user_id = ? LIMIT 1', [$mUser['id']]);
+        if ($local === null) {
+            $candidato = $existing ?? DB::queryOne(
+                'SELECT * FROM users WHERE username IN (?, ?) OR email IN (?, ?) LIMIT 1',
+                [$mUser['username'], $mUser['email'] ?? '', $mUser['username'], $mUser['email'] ?? '']
+            );
+            // Nome de usuário ou e-mail iguais NÃO provam que é a mesma pessoa:
+            // vincular por isso entregava a conta local (com as permissões dela)
+            // a quem tivesse no Moodle o mesmo "jsilva", o "admin" do Moodle ou
+            // um e-mail igual. Vínculo automático só para conta sem senha local
+            // e sem outro vínculo; o resto, o administrador vincula.
+            if ($candidato !== null && ($candidato['password_hash'] !== null || !empty($candidato['moodle_user_id']))) {
+                Audit::log('user.moodle_link_refused', 'users', (string) $candidato['id'],
+                    ['moodle_user_id' => (int) $mUser['id']], null);
+                return null;
+            }
+            $local = $candidato;
+        }
 
         if ($local) {
             DB::execute(
--- a/webapp/apps/api/src/nucleo/autenticacao.ts
+++ b/webapp/apps/api/src/nucleo/autenticacao.ts
@@ -90,8 +90,9 @@
 
   if (deps.moodle) {
     const m = await autenticarNoMoodle(deps.moodle, login, senha);
-    if (m) {
-      const { usuario: local, criado } = await provisionarDoMoodle(deps.db, m, usuario ?? null);
+    const vinculo = m ? await provisionarDoMoodle(deps.db, m, usuario ?? null) : null;
+    if (vinculo) {
+      const { usuario: local, criado } = vinculo;
       if (criado) {
         await registrarAuditoria(
           deps.db,
--- a/webapp/apps/api/src/nucleo/moodle.ts
+++ b/webapp/apps/api/src/nucleo/moodle.ts
@@ -15,7 +15,7 @@
  * micropermissões (grupo padrão? preset?) é decisão a tomar junto com a
  * administração de grupos no código novo.
  */
-import { eq, or, sql } from 'drizzle-orm';
+import { eq, inArray, or, sql } from 'drizzle-orm';
 import { users, type Db } from '@unificar/db';
 
 export interface ConfigMoodle {
@@ -120,16 +120,24 @@
   db: Db,
   m: UsuarioMoodle,
   existente: LinhaUsuario | null,
-): Promise<{ usuario: LinhaUsuario; criado: boolean }> {
+): Promise<{ usuario: LinhaUsuario; criado: boolean } | null> {
   const [porMoodle] = await db.select().from(users).where(eq(users.moodleUserId, m.id)).limit(1);
-  let local = porMoodle ?? existente;
+  let local: LinhaUsuario | null = porMoodle ?? null;
   if (!local) {
-    const [porNome] = await db
-      .select()
-      .from(users)
-      .where(or(eq(users.username, m.username), eq(users.email, m.email ?? '')))
-      .limit(1);
-    local = porNome ?? null;
+    let candidato = existente;
+    if (!candidato) {
+      const chaves = [m.username, m.email ?? ''];
+      const [porNome] = await db
+        .select()
+        .from(users)
+        .where(or(inArray(users.username, chaves), inArray(users.email, chaves)))
+        .limit(1);
+      candidato = porNome ?? null;
+    }
+    // Usuário/e-mail iguais não provam que é a mesma pessoa: só vincula
+    // sozinho conta sem senha local e sem outro vínculo (como no PHP corrigido).
+    if (candidato && (candidato.passwordHash !== null || candidato.moodleUserId !== null)) return null;
+    local = candidato;
   }
 
   if (local) {
````

</details>

**Casos do golden que mudariam.** Nenhum. Os testes do TS que vinculam uma conta existente pelo Moodle precisam de ajuste. Eles não foram rodados, porque exigem banco e Redis de teste; o diff do TS compila.

**Testado com o diff:** os três cenários passam a dar "Credenciais inválidas.", as contas locais ficam intactas, a auditoria registra as três recusas, o João continua entrando com a senha dele, e uma conta do Moodle sem par no portal continua sendo criada.

**Risco que sobrou e foi fechado na revisão de 08/12/2026: a ordem inversa (Moodle primeiro, RH depois).** A correção acima fecha "conta do portal primeiro, Moodle depois". Na ordem inversa, alguém cria no Moodle (com o autocadastro por e-mail, qualquer pessoa) um usuário igual ao CPF de um funcionário que ainda não tem acesso ao portal e entra no portal pelo Moodle: a conta local nasce com usuário = CPF, sem senha. Quando o RH cadastrava o funcionário (ou clicava em "Criar acesso"), `EmployeeAccess::ensure` achava "usuário com o CPF" e o vinculava ao funcionário ("senha mantida"): o Meu espaço, as vacinas e as solicitações dele passavam a quem tinha a senha do Moodle, e a redefinição de senha pelo RH não desfazia nada. Agora o RH não vincula sozinho uma conta que veio do Moodle (`moodle_user_id`, `auth_source = 'moodle'`) ou que não tem senha do portal: a tela recusa com a orientação de conferir a identidade e vincular pela ficha ("Vincular usuário existente"), e a recusa fica na auditoria (`employee_access.link_refused`, só ids e motivo). Não recusamos criar pelo Moodle uma conta com usuário de 11 dígitos: Moodle de hospital costuma usar o CPF como usuário, e isso quebraria o login legítimo. Para produção, os blocos 3h e 3i de `sql/consultas/login-producao.sql` listam os vínculos antigos nessa forma e as recusas novas (`docs/correcoes-login-producao.md`). O RH não tem porte no TS.

<a id="login-troca-senha-sem-limite"></a>

#### L7 · Troca de senha não limita palpites da senha atual

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** riscos herdados listados em webapp/docs/arquitetura.md · *id: `login-troca-senha-sem-limite`*

**O que acontece.**

- Com a sessão da vítima aberta, foram feitos 30 palpites errados da senha atual na troca de senha. Todos deram "Senha atual incorreta.", sem bloqueio e sem nenhum registro de tentativa.
- O 31º palpite, o certo, trocou a senha, e a vítima passou a receber "Credenciais inválidas." com a senha antiga.

**Quem é afetado e como.**

- **Precondição:** uma sessão aberta da vítima, por exemplo num computador de posto compartilhado, numa sessão esquecida (o PHP não tem limite absoluto de sessão) ou num cookie furtado.
- **O ataque:** o atacante descobre a senha atual por tentativa, reaproveita-a no Moodle e no e-mail, troca a senha e deixa a vítima de fora. A troca derruba as outras sessões dela.

**Por que é bug.** Omissão: o limite foi pensado só para o login. O TS acrescentou o limite de propósito.

**Fonte.** [CWE-307](https://cwe.mitre.org/data/definitions/307.html).

**Recomendação: corrigir já no PHP, junto com [L9](#login-chave-interna-2fa-no-campo-login).**

- Enquanto as telas PHP existirem, o limite do TS não protege nada.
- O diff usa a mesma chave e a mesma regra do TS: 5 tentativas em 15 minutos.
- **Por que junto com L9:** com só este diff, digitar "senha:207" cinco vezes no campo de login bloqueou por 15 minutos a troca de senha da vítima número 207, mesmo com a senha atual certa. Com o diff de L9 junto, a troca funciona.
- O mesmo vale hoje para o TS, que já usa essa chave.

<details>
<summary>Limite na troca de senha (PHP) (55 linhas)</summary>

````diff
--- a/core/src/RateLimit.php
+++ b/core/src/RateLimit.php
@@ -28,6 +28,26 @@
         return false;
     }
 
+    /** Só a chave, sem o IP: limites que não são de login (a senha atual na troca de senha). */
+    public static function keyBlocked(string $key): bool
+    {
+        $row = DB::queryOne(
+            'SELECT COUNT(*) AS n FROM login_attempts
+             WHERE identifier = ? AND success = 0 AND attempted_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)',
+            [$key, (int) Config::get('security.login_lockout_min', 15)]
+        );
+        return (int) ($row['n'] ?? 0) >= (int) Config::get('security.login_max_attempts', 5);
+    }
+
+    /** Uma linha só (sem a do IP); sucesso apaga as da chave. Mesma semântica do app novo. */
+    public static function recordKey(string $key, bool $success): void
+    {
+        DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [$key, $success ? 1 : 0]);
+        if ($success) {
+            DB::execute('DELETE FROM login_attempts WHERE identifier = ?', [$key]);
+        }
+    }
+
     public static function record(string $identifier, bool $success): void
     {
         DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [$identifier, $success ? 1 : 0]);
--- a/core/controllers/auth.php
+++ b/core/controllers/auth.php
@@ -183,7 +183,14 @@
         $confirm = (string) ($_POST['confirm_password'] ?? '');
 
         $mustChange = !empty($me['force_password_change']);
-        if (!$mustChange && (!$me['password_hash'] || !password_verify($current, (string) $me['password_hash']))) {
+        // Palpites da senha atual limitados como no app novo (5 em 15 min,
+        // chave "senha:<id>", sem linha de IP). Sem limite, quem pega uma
+        // sessão aberta adivinha a senha atual, troca e fica com a conta.
+        $chaveSenha = 'senha:' . (int) Auth::id();
+        if (!$mustChange && RateLimit::keyBlocked($chaveSenha)) {
+            Flash::set('error', 'Muitas tentativas. Aguarde alguns minutos e tente novamente.');
+        } elseif (!$mustChange && (!$me['password_hash'] || !password_verify($current, (string) $me['password_hash']))) {
+            RateLimit::recordKey($chaveSenha, false);
             Flash::set('error', 'Senha atual incorreta.');
         } elseif (strlen($new) < 8) {
             Flash::set('error', 'A nova senha deve ter pelo menos 8 caracteres.');
@@ -199,6 +206,7 @@
             // O próprio usuário trocou a senha: mantém ESTA sessão válida
             // (senão ele se auto-deslogaria); qualquer OUTRA sessão dele cai.
             Auth::refreshOwnPwdEpoch((int) Auth::id());
+            RateLimit::recordKey($chaveSenha, true);
             Core\Audit::log('password.change', 'users', (string) Auth::id());
             Flash::set('success', 'Senha alterada com sucesso.');
             core_redirect('index.php');
````

</details>

**Casos do golden que mudariam.** Nenhum, e nenhum teste do TS muda.

<a id="login-ip-compartilhado-bloqueia-todos"></a>

#### L8 · Cinco erros no IP do hospital bloqueiam o login de todos por 15 min

**Alcança produção:** sim · **Severidade:** média · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `login-ip-compartilhado-bloqueia-todos`*

**O que acontece.** Depois de 5 logins errados de "alguem" num IP, a Maria, o admin e outro usuário, com a senha **certa** e do mesmo IP, receberam "Muitas tentativas. Aguarde alguns minutos e tente novamente.".

**Quem é afetado e como.**

- **Por que todos:** com o portal num VPS, todas as estações do hospital saem pelo mesmo IP público.
- **O gatilho:** qualquer pessoa na rede do hospital, ou uma sequência de 5 erros sem nenhum acerto no meio.
- **O efeito:** novos logins do hospital inteiro ficam bloqueados por 15 minutos, e isso pode ser repetido a cada janela. Quem já está logado continua.
- **O que fica fora de alcance nesse tempo:** protocolos (Documentos), CCIH e RH. Não há efeito direto no cuidado.

**Por que é bug.** O limite por IP supõe um IP por pessoa. Hoje ele só é tolerável porque cada acerto apaga as falhas do IP, que é justamente o item L3.

**Recomendação: corrigir já no PHP, com a mesma correção de [L3](#login-sucesso-zera-falhas-do-ip).**

- Calibrar o teto do IP, ou isentar os IPs do hospital, **antes** de publicar.
- Senão, a correção troca este bloqueio esporádico por um bloqueio em toda troca de turno.
- Não corrigir um item sem o outro.

**Casos do golden que mudariam.** Nenhum.

<a id="login-chave-interna-2fa-no-campo-login"></a>

#### L9 · Digitar "2fa:" mais o número de um usuário no login trava o 2º fator dele

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado, com ajustes na análise · **Origem:** achado novo da análise · *id: `login-chave-interna-2fa-no-campo-login`*

**O que acontece.** Com o administrador (número 1) usando segundo fator:

1. Alguém faz 5 logins com o usuário "2fa:1" e recebe 5 vezes "Credenciais inválidas.". O sistema grava 5 falhas para "2fa:1".
2. O administrador, de outro IP, acerta a senha e o código do segundo fator.
3. Ele volta para a tela de login com "Muitas tentativas de código. Faça login novamente mais tarde.".

Com a correção, nenhuma falha é gravada para "2fa:1", e o administrador entra.

**Quem é afetado.**

- **Quem pode ser travado:** o administrador, ou qualquer usuário com segundo fator, fica sem entrar enquanto o atacante quiser. Bastam 5 pedidos a cada 15 minutos, de um IP só.
- **Por que é fácil:** o administrador inicial é o número 1, e os outros números são sequenciais.
- **No TS:** o problema já existe hoje, porque ele usa a mesma tabela e as mesmas chaves.
- **Depois das correções L4 e L7:** passa a dar para travar também o login ou a troca de senha de qualquer conta, só sabendo o número dela.

**Recomendação: corrigir já no PHP.**

- O login passa a recusar ":" no nome, que não aparece em CPF, em e-mail nem nos usuários criados pelo sistema.
- Antes, conferir com a consulta da [seção 7.1](#71-consultas-para-rodar-em-produção-somente-leitura) que nenhum usuário tem ":" no nome.
- É **pré-requisito** de L4 e L7.

````diff
--- a/core/src/Auth.php
+++ b/core/src/Auth.php
@@ -36,6 +36,13 @@
             $login = preg_replace('/\D/', '', $login);
         }
 
+        // ':' não existe em usuário, CPF ou e-mail e é o separador das chaves
+        // internas de login_attempts ('2fa:<id>', 'senha:<id>'). Sem isto,
+        // digitar "2fa:1" cinco vezes no login travava o 2º fator do usuário 1.
+        if (str_contains($login, ':')) {
+            return ['ok' => false, 'error' => 'Credenciais inválidas.'];
+        }
+
         if (RateLimit::isBlocked($login)) {
             return ['ok' => false, 'error' => 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'];
         }
--- a/webapp/apps/api/src/nucleo/autenticacao.ts
+++ b/webapp/apps/api/src/nucleo/autenticacao.ts
@@ -59,6 +59,9 @@
 ): Promise<ResultadoLogin> {
   const login = normalizarLogin(loginBruto);
   if (login === '' || senha === '') return recusa('vazio');
+  // ':' é o separador das chaves internas ('2fa:<id>', 'senha:<id>') da
+  // tabela login_attempts, que nenhum usuário, CPF ou e-mail tem.
+  if (login.includes(':')) return recusa('invalidas');
 
   if (await deps.limite.bloqueado(login, ip)) return recusa('bloqueado');
 
````

**Casos do golden que mudariam.** Nenhum.

<a id="login-oraculo-tempo-existencia"></a>

#### L10 · Tempo de resposta do login revela quais CPFs têm conta

**Alcança produção:** sim · **Severidade:** baixa · **Confiança:** alta · **É bug?** sim · **Recomendação:** corrigir já no PHP · **Verificação:** confirmado · **Origem:** achado novo da análise · *id: `login-oraculo-tempo-existencia`*

**O que acontece.**

- Com as senhas no mesmo custo da produção, uma senha errada para um login que existe responde em cerca de 205 a 225 ms. Para um login que não existe, em cerca de 3 ms.
- A trava da conta de primeiro acesso também responde em cerca de 4 ms.

**Quem é afetado.** Como o login dos funcionários é o CPF, uma única requisição por CPF diz se a pessoa tem conta no portal. Isso não dá acesso por si só, mas alimenta o ataque às contas de primeiro acesso (L1) e o teste de senhas comuns (L3).

**Por que é bug.** Não há intenção registrada no PHP. O TS corrigiu de propósito, conferindo a senha contra um hash descartável.

**Fonte.** [CWE-208, Observable Timing Discrepancy](https://cwe.mitre.org/data/definitions/208.html).

**Recomendação: corrigir já no PHP.**

- A correção já está no diff de [L1](#login-primeiro-acesso-oraculo): a senha é conferida contra um hash descartável com o mesmo custo de todas as senhas gravadas pelo sistema.
- **Custo:** cerca de 200 ms de processamento por tentativa com login inexistente, o mesmo de uma senha errada.
- **Nenhum diff próprio.**

**Casos do golden que mudariam.** Nenhum.

---

## 4. Decisões que dependem de você

Cada pergunta pede um "aprovo" ou um "não aprovo", e cada uma traz a nossa recomendação. O número entre colchetes leva ao item correspondente.

### A. Para agir já, no PHP em produção

1. **O login pelo Moodle está ligado em produção?** Se estiver, aprovar quatro coisas: a correção do vínculo automático, a revisão dos vínculos já gravados, a troca do nome do usuário "admin" e, até a correção entrar, desligar o vínculo automático. [[L6](#login-moodle-vincula-por-usuario-email)]
   - **Nossa recomendação:** verificar hoje e, se estiver ligado, aprovar tudo.
2. **Aprovar que sinais de infecção relatados nos retornos de 60/90 dias gerem "AVISAR CCIH"**, mesmo sem o questionário de 30 dias e mesmo numa cirurgia sem prótese marcada? [[C6](#enf-sinais-60-90-sem-alerta)]
   - **Nossa recomendação:** aprovar. É o lado seguro.
3. **Aprovar que o retorno de 60/90 dias só fique "Realizado" quando alguém falou com a paciente?** A ligação sem resposta passa a ser só uma tentativa. Inclui revisar os registros já gravados. [[C7](#enf-retorno-60-90-falha-vira-realizado)]
   - **Nossa recomendação:** aprovar.
4. **Aprovar que o formulário de tentativa do contato de 30 dias deixe de aceitar "Atendeu" e "WhatsApp"?** Quem falou com o paciente preenche o questionário. [[C8](#enf-tentativa-sucesso-sem-questionario)]
   - **Nossa recomendação:** aprovar.
5. **Aprovar que o questionário de 30 dias só seja salvo com as 7 perguntas respondidas?** Uma resposta parcial por WhatsApp deixa de poder ser salva. [[C9](#enf-questionario-em-branco-sem-queixas)]
   - **Nossa recomendação:** aprovar, depois de ouvir a CCIH.
6. **Para as datas da CCIH, qual faixa de ano aceitar?** [[C12](#enf-datas-ano-digitado-errado) / [C13](#enf-editar-data-strtotime)]
   - Opção 1: de 2000 ao ano seguinte. É a proposta da análise de enfermagem e cobre a data da cirurgia, os contatos, as tentativas, os retornos e o diagnóstico.
   - Opção 2: de 1900 em diante. É a proposta da análise de datas e cobre só a data da cirurgia.

   - **Nossa recomendação:** a opção 1, por ser mais completa. A CCIH pode preferir "até hoje" para a data da cirurgia. Aplicar o mesmo limite na importação.
7. **Aprovar exigir data de calendário real e ano com 4 dígitos nas telas do RH (a partir de 1900) e na próxima data dos planos de manutenção (1900 a 2100)**, com limite mínimo e máximo nos campos? [[D10](#sanitize-date-ddmm-transborda) / [D11](#ano-dois-digitos-0027)]
   - **Nossa recomendação:** aprovar. Rodar antes as consultas da seção 7.1.
8. **Hepatite B e HPV: aprovar hoje, só por configuração, deixar em branco "Próxima dose (dias)" no catálogo?** A data errada some, mas perde-se a data da 2ª dose. [[V1](#hepb-hpv-intervalo-3a-dose)]
   - **Nossa recomendação:** aprovar hoje.
9. **Hepatite B e HPV, correção definitiva: qual das duas formas?** [[V1](#hepb-hpv-intervalo-3a-dose)]
   - Calendário por dose configurável pela CCIH. Usa colunas novas e exige regenerar o golden de vacina, com a sua aprovação.
   - Calendário fixo no código. Não mexe no golden, mas a CCIH não consegue configurar.

   - **Nossa recomendação:** o calendário configurável, como propõe a análise.
10. **Intervalos mínimos entre doses: semanas do CDC (28, 56 e 112 dias) ou meses dos materiais brasileiros (1, 2 e 4 meses)?** [[V1](#hepb-hpv-intervalo-3a-dose) / [V10](#dose-antes-do-intervalo-minimo-conta)]
    - **Nossa recomendação:** levar à CCIH e ao SESMT. A data de alerta quase não muda com a escolha, porque é dominada pelos 6 meses após a 1ª dose.
11. **Aprovar que a sorologia só seja salva com o resultado escolhido**, sem o valor padrão "Reagente"? [[V9](#sorologia-resultado-padrao-reagente)]
    - **Nossa recomendação:** aprovar.
12. **Aprovar que a fórmula de indicador recuse números com separador de milhar ("1.000") e vírgula colada entre números dentro de função ("round(x,2)", "max(1,5)")?** Indicadores já gravados assim só voltam a salvar depois de corrigidos. [[F6](#formula-milhar-e-round-com-casas) / [F2](#formula-virgula-decimal)]
    - **Nossa recomendação:** aprovar. Rodar a auditoria de fórmulas e recalcular os lançamentos afetados.
13. **Aprovar que valores digitados ou importados como "1.250" (com ponto e sem vírgula) sejam recusados com mensagem, e que "1.250,5" passe a valer 1250,5?** [[F7](#indicador-valor-com-milhar)]
    - **Nossa recomendação:** aprovar.
14. **Aprovar a correção das permissões do "Meu espaço"** e revisar com você, uma a uma, as negações já gravadas nele? [[PM1](#perms-ordem-consultas-todos)]
    - **Nossa recomendação:** aprovar.
15. **Aprovar que rebaixar um administrador valha na hora**, sem esperar o próximo login dele? [[PM7](#perms-admin-global-da-sessao)]
    - **Nossa recomendação:** aprovar. Até a correção entrar, ao rebaixar alguém, redefinir a senha junto.
16. **Aprovar a mensagem única "Credenciais inválidas." para senha errada, conta desativada e trava da conta de primeiro acesso**, com o aviso "procure o RH" como texto fixo na tela de login? [[L1](#login-primeiro-acesso-oraculo) / [L2](#login-desativado-confirma-senha) / [L10](#login-oraculo-tempo-existencia)]
    - **Nossa recomendação:** aprovar. Primeiro acesso e tempo de resposta já; conta desativada junto, quando possível.
17. **Aprovar que um login certo deixe de apagar as falhas do IP, em duas etapas?** Primeiro medir, com teto alto ou com os IPs do hospital isentos; depois calibrar o teto. [[L3](#login-sucesso-zera-falhas-do-ip) / [L8](#login-ip-compartilhado-bloqueia-todos)]
    - **Nossa recomendação:** aprovar as duas etapas.
18. **Aprovar o pacote "um contador por conta + limite na troca de senha + recusar ':' no login"**, sempre os três juntos? [[L4](#login-contadores-email-usuario-separados) / [L7](#login-troca-senha-sem-limite) / [L9](#login-chave-interna-2fa-no-campo-login)]
    - **Nossa recomendação:** aprovar.

### B. Na migração das telas (PHP e TS juntos)

19. **Aprovar que 31/01 + 1 mês passe a dar 28/02 na manutenção preventiva**, e que, depois de fevereiro, um plano "fim de mês" fique no dia 28? Inclui a mesma regra na validade da vacina: 29/02/2028 + 12 meses = 28/02/2029. [[D1](#datas-estouro-mes-manutencao) / [D2](#datas-estouro-mes-vacina)]
    - **Nossa recomendação:** aprovar. Recalcular as validades de vacina já gravadas não é necessário pelo risco, já que a diferença é de 1 a 3 dias a mais. Fica a seu critério, por organização dos dados.
20. **Aprovar que o TS recuse datas inválidas no cálculo da próxima manutenção** (vazia, relativa, dd/mm, 30/02, 0000-00-00), sem mudar o PHP? As divergências seriam registradas em `excecoes.json`, sem saída esperada, por script. [[D3](#calcnextdate-data-vazia-hoje) / [D4](#calcnextdate-formato-barra) / [D5](#calcnextdate-dia-inexistente)]
    - **Nossa recomendação:** aprovar.
21. **Aprovar que "Executar" um plano sem data válida não crie OS** e peça para editar o plano, com a OS e o avanço do plano numa transação só? [[D9](#executar-plano-os-orfa)]
    - **Nossa recomendação:** aprovar.
22. **Hepatite B: aprovar, junto com o SESMT e o PCMSO, duas mudanças?** [[V7](#hepb-sem-anti-hbs-e-nao-respondedor) / [V14](#hepb-nao-respondedor-confirmado)]
    - Exigir o anti-HBs depois do esquema. Todos os esquemas antigos sem anti-HBs passam a "incompleta", e o exame tem custo para o empregador.
    - Criar o estado "não respondedor — suscetível".

    - **Nossa recomendação:** aprovar, com um campo próprio de "sorologia pendente" em vez de reaproveitar "próxima dose".
23. **Aprovar que a sorologia só conte para vacinas que têm sorologia associada no catálogo?** [[V8](#sorologia-vale-para-qualquer-vacina)]
    - **Nossa recomendação:** aprovar. Medir antes em produção e explicar a regra na tela do catálogo.
24. **Aprovar que uma dose aplicada antes do intervalo mínimo não conte**, com 4 dias de tolerância? [[V10](#dose-antes-do-intervalo-minimo-conta)]
    - **Nossa recomendação:** aprovar, depois da pergunta 9.
25. **Dose numerada como a última sem as anteriores: aprovar que a próxima dose seja calculada pela contagem, com aviso?** Numerar as doses só pelas validadas é uma decisão à parte. [[V2](#dose-digitada-como-ultima)]
    - **Nossa recomendação:** aprovar o cálculo pela contagem. A numeração pode ficar para depois, porque muda o rótulo no histórico.
26. **dT: como registrar "esquema da infância completo, sem datas"?** [[V13](#dt-so-reforco-incompleta)]
    - Um registro próprio, que conta como esquema completo e mantém o reforço pela data da última dose.
    - Um rótulo "Reforço" que encerra o esquema.

    - **Nossa recomendação:** o registro próprio, porque deixa explícito que se trata de comprovação sem data. Até lá, orientar o RH.
27. **Dengue: separar já no catálogo "Butantan-DV" (1 dose) e "Qdenga" (2 doses)?** É só configuração. [[V11](#dengue-regra-duas-doses)]
    - **Nossa recomendação:** aprovar já.
28. **CCIH, contato antes do 30º dia: bloquear o questionário ou aceitá-lo sem encerrar a vigilância?** [[C10](#enf-contato-antes-do-dia-30)]
    - **Nossa recomendação:** aceitar sem encerrar, estendendo a mesma regra aos retornos de 60/90 dias.
29. **CCIH: criar o estado "Encerrado" para óbito, recusa e cadastro duplicado, e tratar o óbito como "AVISAR CCIH"?** [[C11](#enf-resultados-terminais)]
    - **Nossa recomendação:** aprovar, com a CCIH.
30. **CCIH: como contar a janela de vigilância, e com qual critério?** [[C14](#enf-vigilancia-d1)]
    - A contagem: data + N, ou data + N − 1, com a cirurgia como dia 1.
    - O prazo de 30 ou 90 dias: pela prótese, como hoje, ou pela categoria do procedimento.

    - **Nossa recomendação:** a CCIH confere na nota técnica vigente da ANVISA. Até lá, documentar e não mudar.
31. **CCIH: "questionário preenchido" passa a significar qualquer resposta gravada, no alerta e no relatório?** [[C1](#enf-alerta-sinais-sem-questionario) / [C4](#enf-contar-sinais-sem-data)]
    - **Nossa recomendação:** aprovar.
32. **Fórmulas: aprovar o pacote de correções?** São seis mudanças: menos depois de "/" e "^", função exige parênteses, ordem dos valores, NAN/INF vira erro, validação só da estrutura e mensagem com o caractere inteiro. A prévia passa a calcular igual ao servidor. [[F1](#formula-menos-unario), [F3](#formula-funcao-sem-parenteses), [F11](#formula-ordem-dos-tokens), [F5](#formula-sqrt-negativo-nan), [F8](#formula-validate-divisao-falsa), [F9](#formula-mensagem-unicode-vazia), [F10](#formula-previa-js-diverge)]
    - **Nossa recomendação:** aprovar, nos dois sistemas.
33. **Planejamento: aprovar a regra do progresso?** [[P3](#plan-acao-em-objetivo-cancelado) / [P4](#plan-acao-aninhada-dupla-contagem) / [P5](#plan-acao-em-ramo-concluido)]
    - Ramo cancelado não conta; ramo concluído vale 100; ação dentro de ação conta uma vez.
    - Confirmar também se, quando o plano tem alguma ação, o progresso deve continuar sendo só a média das ações.

    - **Nossa recomendação:** aprovar a regra e confirmar a média.
34. **Permissões: normalizar maiúsculas e minúsculas e ignorar permissões fora do catálogo quando a tela migrar?** Rodar já as consultas em produção. [[PM5](#perms-slug-outra-caixa) / [PM6](#perms-negacao-outra-caixa-todos) / [PM4](#perms-chaves-fora-do-catalogo)]
    - **Nossa recomendação:** aprovar.
35. **Login: quando o e-mail de uma pessoa é o usuário de outra, quem vence?** As opções são fazer valer o usuário ou recusar o login ambíguo. [[L5](#login-email-ou-usuario-sem-order-by)]
    - **Nossa recomendação:** impedir a colisão na origem e fazer valer o usuário. Rodar a consulta antes.

### C. Processo de teste

36. **Aprovar que o TS imite o arredondamento do PHP 8.4, que é o da produção?** Inclui corrigir o item 6 do README de caracterização e regenerar os goldens no PHP 8.4 assim que houver um disponível. [[P1](#plan-arredondamento-83-84)]
    - **Nossa recomendação:** aprovar.
37. **Aprovar documentar no README que uma correção deve preservar a dependência de "hoje" dos casos**, ou, quando não der, que a regeneração do alvo seja aprovada no mesmo PR? [[D12](#verificar-nao-aprova-troca-de-id)]
    - **Nossa recomendação:** aprovar.
38. **Acrescentar no banco a regra de que permissão individual só vale 0 ou 1?** [[PM3](#perms-allowed-dois-nega)]
    - **Nossa recomendação:** opcional. Se aprovar, renumerar a migração, porque o número 022 já está na proposta de vacinação.

---

## 5. Como uma correção aprovada entra

O mecanismo está descrito em [`tests/caracterizacao/README.md`](../tests/caracterizacao/README.md), na seção "Divergência aprovada pelo dono", e implementado em `tests/caracterizacao/verificar.php` (linhas 88-124 e 219-257).

**Atenção a uma diferença com o pedido desta análise.** O pedido descrevia a correção no PHP como "com golden regenerado". O README diz o contrário: o golden **nunca** é regenerado para "fazer passar" uma mudança do legado. Seguimos o README.

### 5.1 Correção no PHP (passa a valer em produção)

1. Aplicar o diff no PHP.
2. Rodar `php tests/caracterizacao/verificar.php`. Ele acusa cada caso que mudou ("~ mudou").
3. Para cada caso, registrar uma entrada em `tests/caracterizacao/excecoes.json`, com:
   - `alvo` e `id`;
   - `tipo`: `bug_corrigido`;
   - `motivo`;
   - `aprovado_por`;
   - `aprovado_em`, no formato AAAA-MM-DD;
   - `referencia`, com o chamado ou o PR;
   - `saida_esperada`: a saída nova, escrita como o golden escreve. O tipo importa: `62` é inteiro e `62.0` é número com casas decimais.
4. O golden **não** é editado nem regenerado.
   - Para aquele id, o `verificar.php` aceita a saída do golden **ou** a `saida_esperada`. Qualquer terceira saída continua sendo divergência.
   - O comparador do TS passa a cobrar a saída nova.
   - Sem `motivo`, `aprovado_por` ou `aprovado_em`, o verificador recusa o arquivo.
5. **Quando a exceção não serve.** A exceção só cobre a **saída** de um caso com a mesma entrada e o mesmo "hoje". Nos casos abaixo, o golden precisa ser regenerado no mesmo PR, com a sua aprovação explícita, e a diferença entre o golden antigo e o novo vira o registro do que mudou:
   - a correção muda o próprio teste. Exemplo: o alvo de vacina passa a ler colunas novas, e a entrada de 1.992 casos muda ([V1](#hepb-hpv-intervalo-3a-dose));
   - o caso troca de id, porque passa a depender (ou deixa de depender) do relógio ([D12](#verificar-nao-aprova-troca-de-id)).
6. O golden também é regenerado quando muda a versão do PHP de referência, por exemplo no PHP 8.4. A partir daí, ele passa a registrar as saídas já corrigidas.

Exemplo de entrada para uma correção no PHP:

```json
{
  "alvo": "manutencao",
  "id": "calcNextDate/monthly/2027-01-31",
  "tipo": "bug_corrigido",
  "motivo": "31/01 + 1 mês deve cair em 28/02, não em 03/03 (plano mensal pulava fevereiro)",
  "aprovado_por": "nome de quem aprovou",
  "aprovado_em": "AAAA-MM-DD",
  "referencia": "chamado ou PR",
  "saida_esperada": {"retorno": "2027-02-28"}
}
```

### 5.2 Correção só no TS (o PHP continua igual)

- **Com saída esperada.** A entrada em `excecoes.json` traz `saida_esperada`. Como o PHP não mudou, o `verificar.php` continua passando com o golden, e o comparador do TS cobra a saída nova. Exemplos:
  - `progress_acima_de_100` ([P2](#plan-progresso-conteiner-sem-limite));
  - os 4 casos de "última dose sem data" ([V3](#ultima-dose-sem-data)).
- **Sem saída esperada.** A entrada só documenta: o comparador do TS não compara esse caso e o lista no relatório. É o caminho para quando o TS recusa uma entrada que o PHP aceitava. Exemplos:
  - os 468 casos de data relativa ([D3](#calcnextdate-data-vazia-hoje));
  - os 208 de formato ou hora ([D4](#calcnextdate-formato-barra));
  - os 26 de 30/02 e 0000-00-00 ([D5](#calcnextdate-dia-inexistente)).

  Esses casos são gerados por script, uma entrada por id.
- O tipo é `bug_corrigido` ou `mudanca_de_regra`, com `aprovado_por` e `aprovado_em`, como no PHP.

```json
{
  "alvo": "manutencao",
  "id": "calcNextDate/monthly/(vazia)@2027-01-31",
  "tipo": "mudanca_de_regra",
  "motivo": "o porte recusa data vazia em vez de partir de hoje; o PHP não muda (inalcançável)",
  "aprovado_por": "nome de quem aprovou",
  "aprovado_em": "AAAA-MM-DD"
}
```

### 5.3 Regras para a mesma saída valer no PHP e no TS

Cada id aceita **uma** `saida_esperada`. Quando a correção entra nos dois sistemas, o PHP corrigido e o TS precisam dar exatamente a mesma saída nova. As análises apontaram estas condições:

- **Vacina:** o `computeDates` do TS devolve `[null, null]`, e o `addDays` devolve `null`, para data que não seja AAAA-MM-DD de calendário. É o mesmo que o PHP corrigido faz ([D2](#datas-estouro-mes-vacina)).
- **CCIH:** se o diff opcional de `enf_add_dias` entrar no PHP, o TS também devolve vazio (`''`, e não `null`) para data inválida ([D7](#adddays-data-invalida-silenciosa)).
- **Manutenção:** o diff do PHP corrige só datas AAAA-MM-DD, justamente para que os 86 casos que mudam deem a mesma saída no TS. As outras entradas ficam com a conta antiga no PHP e com recusa no TS ([D1](#datas-estouro-mes-manutencao)).
- **Teste combinado:** um `excecoes.json` com as 181 saídas corrigidas do grupo de datas (86 de manutenção, 79 de vacina e 16 de enfermagem) deixou o `verificar.php` dos 7 alvos aprovado.

---

## 6. Itens descartados e achados novos

### 6.1 O que a verificação descartou

**Nenhum dos 74 pontos foi refutado.** Em 33 deles, a verificação descartou ou corrigiu uma parte da análise:

- **Datas.**
  - O diff estrito do cálculo de manutenção foi descartado, porque deixaria a verificação vermelha para sempre. Foi trocado por um que corrige só datas AAAA-MM-DD.
  - O diff do TS não aplicava mais, porque `index.ts` mudou no commit `493968a`. Foi corrigido, e passou no compilador, nos testes e no eslint.
  - Estava errada a afirmação de que o commit `323bb89` "trocou o cron para partir de hoje".
  - A referência ao bug #76848 do PHP não foi encontrada.
  - A frase "30 dias (90 com implante)" é o critério antigo, não o atual.
  - O diff da OS órfã dependia da versão estrita e foi refeito.
  - O diff do filtro de datas do RH só tratava o formato dd/mm e foi estendido ao ano.
  - O README dizia que os casos `ultima_dose_em_31_01_2027` seriam afetados pelo estouro de mês, e eles não são.
- **Vacinação.**
  - Estava errada a afirmação "nem a CCIH/RH consegue corrigir pela configuração": existe a mitigação de deixar o campo em branco.
  - Estava errado o uso de `excecoes.json` para correções que mudam a entrada dos casos.
  - O conflito entre os diffs `b` e `a2` foi resolvido com uma versão rebaseada.
  - Um defeito no diff do intervalo mínimo (a dose sem data ocupava a posição de 1ª dose) foi corrigido.
  - Faltava, no efeito da sorologia, que 4 ids viram 24.
  - Faltava, no efeito do reforço negativo, que a chave `alert_days` some.
  - Os trechos da USP, da SBIm e do Immunize.org não foram confirmados.
- **Enfermagem/CCIH.**
  - O prazo de 90 dias atribuído à Nota Técnica 03/2026 aparece, nas buscas, na Nota Técnica 01/2026.
  - Alguns ids de `enf_contar` citados sem a data não existem no golden e foram trocados pelos ids com data.
  - O item "contato antes do 30º dia" ganhou o caso do retorno de 60 dias.
- **Fórmulas e Planejamento.**
  - O diff de NAN/INF recusava fórmulas válidas e foi trocado.
  - O diff do objetivo cancelado dava 0% num caso em que o certo era 60%, e foi trocado.
  - Era falsa a afirmação de que a fórmula com divisor "não pode ser escrita de nenhum jeito": há um contorno.
  - O PR #12284 do PHP foi citado como incorporado, e não foi.
  - A ficha do Proqualis não pôde ser conferida e foi retirada.
  - Os diffs da mensagem com caracteres especiais e da prévia foram melhorados.
- **Permissões e Login.**
  - Dois casos citados como "mudam" eram de controle e não mudam.
  - O teste do TS de bloqueio do IP existe, ao contrário do "se existirem" da análise.
  - O risco operacional do novo teto do IP atrás do NAT estava subestimado.
  - Os diffs de contador por conta e de troca de senha abriam um bloqueio por terceiros. A recusa de ":" no login virou pré-requisito.
  - Paráfrases da OWASP foram trocadas por definições da CWE.

### 6.2 Achados novos

Defeitos parecidos encontrados de passagem nas mesmas funções, com a mesma estrutura dos itens da lista. Cada um está detalhado na seção da sua área.

| Código | Achado | Severidade | Recomendação |
|---|---|---|---|
| [D8](#adddays-dias-negativos-somam) | Somar dias negativos soma em vez de subtrair | nenhuma | Corrigir só no TS (exceção aprovada) |
| [D9](#executar-plano-os-orfa) | "Executar" plano sem data válida cria OS repetida e não avança o plano | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [D10](#sanitize-date-ddmm-transborda) | Filtro de datas do RH aceita 31/02/2027, 00/00/0000 e ano 0027 | baixa | Corrigir já no PHP |
| [D11](#ano-dois-digitos-0027) | Ano digitado com 2 dígitos vira ano 0027 e o servidor aceita | média | Corrigir já no PHP |
| [D12](#verificar-nao-aprova-troca-de-id) | excecoes.json não aprova correção que muda o id do caso no teste | baixa | Só documentar |
| [V7](#hepb-sem-anti-hbs-e-nao-respondedor) | Hepatite B "em dia" sem anti-HBs; não respondedor sai da cobrança com 1 dose extra | média | Corrigir no PHP e no TS quando a tela migrar |
| [V8](#sorologia-vale-para-qualquer-vacina) | Sorologia reagente deixa qualquer vacina "em dia" para sempre | média | Corrigir no PHP e no TS quando a tela migrar |
| [V9](#sorologia-resultado-padrao-reagente) | Sorologia sem resultado escolhido é gravada como "reagente (imune)" | média | Corrigir já no PHP |
| [V10](#dose-antes-do-intervalo-minimo-conta) | Dose aplicada antes do intervalo mínimo conta para completar o esquema | média | Corrigir no PHP e no TS quando a tela migrar |
| [V11](#dengue-regra-duas-doses) | Dengue: regra de 2 doses não serve para a vacina de dose única | baixa | Só documentar |
| [V12](#influenza-campanha-nao-implementada) | Influenza: regra de campanha prometida no catálogo não foi implementada | baixa | Só documentar |
| [V13](#dt-so-reforco-incompleta) | dT: quem registra só o reforço fica "esquema incompleto" | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [V14](#hepb-nao-respondedor-confirmado) | Hepatite B: não respondedor confirmado é cobrado para sempre | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [C6](#enf-sinais-60-90-sem-alerta) | Sinais de infecção relatados nos retornos de 60/90 dias não geram alerta | alta | Corrigir já no PHP |
| [C7](#enf-retorno-60-90-falha-vira-realizado) | Retorno de 60/90 dias fica "Realizado" mesmo quando ninguém atendeu | alta | Corrigir já no PHP |
| [C8](#enf-tentativa-sucesso-sem-questionario) | Tentativa "Atendeu" sem questionário fecha o contato de 30 dias sem respostas | média | Corrigir já no PHP |
| [C9](#enf-questionario-em-branco-sem-queixas) | Questionário com perguntas sem resposta vira "Sem queixas" | média | Corrigir já no PHP |
| [C10](#enf-contato-antes-do-dia-30) | Contato registrado antes do 30º dia encerra a vigilância de 30 dias | média | Corrigir no PHP e no TS quando a tela migrar |
| [C11](#enf-resultados-terminais) | Óbito, recusa e cadastro duplicado tratados como tentativa comum | média | Corrigir no PHP e no TS quando a tela migrar |
| [C12](#enf-datas-ano-digitado-errado) | Datas com ano digitado errado aceitas sem aviso (contato, tentativas, retornos, data da cirurgia) | média | Corrigir já no PHP |
| [C13](#enf-editar-data-strtotime) | Cadastro de cirurgia aceita 30/02, lê 01/02 como 2 de janeiro e aceita ano 0027 | média | Corrigir já no PHP |
| [C14](#enf-vigilancia-d1) | "Vigiar até" conta a data da cirurgia como dia 0 (janela mostrada com 1 dia a mais) | nenhuma | Só documentar |
| [F6](#formula-milhar-e-round-com-casas) | "1.000" na fórmula vale 1 e "round(x,2)" vira outra conta, sem aviso | média | Corrigir já no PHP |
| [F7](#indicador-valor-com-milhar) | Valor de variável digitado ou importado como "1.250" vira 1,25 | média | Corrigir já no PHP |
| [F8](#formula-validate-divisao-falsa) | Validação recusa fórmula válida com "Divisão por zero" | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [F9](#formula-mensagem-unicode-vazia) | Caractere especial (−, ×, ², acento) gera mensagem de erro em branco | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [F10](#formula-previa-js-diverge) | Prévia no navegador calcula diferente do servidor | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [F11](#formula-ordem-dos-tokens) | Fórmula sem sentido ("a b +") é aceita e vale a + b | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [P4](#plan-acao-aninhada-dupla-contagem) | Ação dentro de ação é contada duas vezes no progresso | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [P5](#plan-acao-em-ramo-concluido) | Objetivo ou meta concluídos não valem 100 quando o plano tem ações | baixa | Corrigir no PHP e no TS quando a tela migrar |
| [L8](#login-ip-compartilhado-bloqueia-todos) | Cinco erros no IP do hospital bloqueiam o login de todos por 15 min | média | Corrigir já no PHP |
| [L9](#login-chave-interna-2fa-no-campo-login) | Digitar "2fa:" mais o número de um usuário no login trava o 2º fator dele | baixa | Corrigir já no PHP |
| [L10](#login-oraculo-tempo-existencia) | Tempo de resposta do login revela quais CPFs têm conta | baixa | Corrigir já no PHP |

### 6.3 Divergências entre as análises

1. **Validação da data da cirurgia na CCIH.**
   - Duas propostas mexem nas mesmas linhas de `modules/enfermagem/pages/editar.php`, com limites diferentes:
     - [C13](#enf-editar-data-strtotime), da análise de datas: ano a partir de 1900;
     - [C12](#enf-datas-ano-digitado-errado), da análise de enfermagem: de 2000 ao ano seguinte, cobrindo também as datas da ficha do paciente.
   - É preciso escolher uma (pergunta 6). O item [D11](#ano-dois-digitos-0027) remete ao diff de C13.
2. **Contagem do "dia 1" da vigilância.**
   - [C14](#enf-vigilancia-d1) recomenda não mudar a contagem sem decisão da CCIH, e descreve ANVISA e NHSN como contando a cirurgia como dia 1.
   - A análise de enfermagem diz que a ANVISA fala em "primeiros 30 dias após", e que o "dia 1" é a convenção do NHSN.
   - O diff de [C10](#enf-contato-antes-do-dia-30) já adota "dia 1 = data da cirurgia" (data + 29), enquanto "Ligar a partir de" continua sendo data + 30.
   - A diferença é de 1 dia, mas precisa de uma única decisão (perguntas 28 e 30).
3. **Prazo de 30 ou 90 dias.**
   - A análise de datas ([C14](#enf-vigilancia-d1)) cita o NHSN: o prazo é pela categoria do procedimento, não pela presença de implante.
   - A análise de enfermagem ([C6](#enf-sinais-60-90-sem-alerta)) cita a ANVISA (NT 01/2026): 90 dias para as infecções de notificação nacional obrigatória, entre elas o implante de prótese mamária.
   - Não chegam a se contradizer, mas deixam em aberto se a regra atual do sistema ("tem prótese → 90") é a certa. Nenhuma das duas leu o texto integral das notas.
4. **`Vaccine.php`.**
   - O diff de datas ([D2](#datas-estouro-mes-vacina)) e o diff [V3](#ultima-dose-sem-data) mexem no mesmo trecho da avaliação: um marca data inválida como "vencida", o outro marca última dose sem data como "pendente". Ao mesclar, é preciso manter os dois.
   - Os diffs [V1](#hepb-hpv-intervalo-3a-dose) e [V2](#dose-digitada-como-ultima) também mexem na avaliação.
   - O tratamento no golden também difere:
     - a análise de datas registra as 79 mudanças de vacina em `excecoes.json`;
     - as correções de vacinação que mudam o alvo de teste exigem regenerar o golden.
   - Nenhuma das análises testou a combinação. Quem aplicar precisa mesclar e rodar o `verificar.php` de novo.
5. **Número de migração 022 usado duas vezes.**
   - `022_rh_vacinas_intervalos.sql` ([V1](#hepb-hpv-intervalo-3a-dose));
   - `022_permission_grants_allowed_check.sql` ([PM3](#perms-allowed-dois-nega), opcional).
   - A sorologia obrigatória usa a `023`. Renumerar o que for aplicado depois.
6. **Diffs que conflitam dentro do mesmo grupo.**
   - **Enfermagem:** C1 com C6; C7 com C11; C9 com C2.
   - **Fórmulas:** F5 com F8. A versão combinada está no Apêndice A, mas traz o trecho **original** de F9.
   - **Planejamento:** P3 com P4. A versão combinada está no Apêndice A e inclui P5.
   - **Login:** os diffs que mexem em `core/src/Auth.php`. A versão combinada do PHP está no Apêndice A.
7. **O README de caracterização diz coisas que as análises corrigiram:**
   - manda o TS imitar o arredondamento do PHP 8.3 ([P1](#plan-arredondamento-83-84));
   - diz que maiúsculas na CCIH viriam "de um import" ([C3](#enf-enum-maiusculas));
   - atribui ao módulo em outra caixa a negação que não vale ([PM6](#perms-negacao-outra-caixa-todos));
   - inclui `ultima_dose_em_31_01_2027` entre os casos afetados pelo estouro de mês ([D2](#datas-estouro-mes-vacina)).

   Esta entrega só podia acrescentar uma linha ao README, então essas correções ficam para um PR próprio.

---

## 7. Data e limitações

- **Data da análise:** 03/12/2026. As verificações foram refeitas até 07/12/2026, e todos os diffs citados aplicam no código atual, conferidos com `git apply --check` em 07/12/2026.
- **Versão do PHP.** O golden foi gerado com PHP 8.3, e a produção roda PHP 8.4. Não houve PHP 8.4 para executar: o apt só tem o 8.3, e iniciar um contêiner foi negado.
  - O arredondamento foi avaliado pelo código-fonte oficial do 8.4 ([P1](#plan-arredondamento-83-84)). Ao regenerar no 8.4, devem mudar 6 casos.
  - As mensagens de erro de data do PHP também podem variar entre versões.
- **Fontes oficiais.** Muitos sites não abriram na rede desta sessão: gov.br, saude.sp.gov.br, cdc.gov, prefeitura.poa.br, sites.usp.br, php.net, mariadb.com, docs.moodle.org e cheatsheetseries.owasp.org, entre outros.
  - Nesses casos, os trechos foram conferidos por resultados de busca ou espelhos, e isso está indicado em cada referência.
  - Não foram lidos na íntegra: a NR-32, o capítulo de infecção de sítio cirúrgico da Nota Técnica ANVISA 03/2026 e a Nota Técnica 01/2026.
- **Modo do banco (`sql_mode`).** O da hospedagem atual é desconhecido. No VPS, ele é o padrão estrito, e vários "inalcançável" dependem disso.
- **Testes do TS.** Os testes de integração não foram rodados, porque exigem MariaDB e Redis de teste. O compilador, os testes unitários e o eslint foram rodados onde está indicado.
- **Frequências.** As frequências reais são desconhecidas. As consultas abaixo medem em produção.
- **Dados.** Não há dados reais de pacientes nem de funcionários nesta análise. Todos os cenários são fictícios, montados em bancos de teste, que foram apagados ao final.
- **Evidências.** Os scripts, as saídas e os diffs das análises ficam numa área temporária desta sessão, que pode ser apagada. Os diffs necessários estão copiados neste documento.

### 7.1 Consultas para rodar em produção (somente leitura)

São as consultas sugeridas pelas análises.

```sql
-- Datas com ano abaixo de 1900 (ano digitado com 2 dígitos) — D11, C12, C13
SELECT COUNT(*) FROM enf_cirurgias WHERE data_cirurgia < '1900-01-01';
SELECT COUNT(*) FROM rh_employee_vaccines WHERE applied_at < '1900-01-01';
SELECT COUNT(*) FROM man_maintenance_plans WHERE next_date < '1900-01-01';

-- Retornos de 60/90 dias fechados com ligação sem sucesso — C7
SELECT id FROM enf_cirurgias
 WHERE (contato60_data IS NOT NULL AND contato60_resultado NOT IN ('atendeu','whatsapp'))
    OR (contato90_data IS NOT NULL AND contato90_resultado NOT IN ('atendeu','whatsapp'));

-- Contato de 30 dias fechado só por tentativa de sucesso, sem questionário — C8
SELECT c.id FROM enf_cirurgias c
 WHERE c.contato_data IS NULL
   AND EXISTS (SELECT 1 FROM enf_tentativas t WHERE t.cirurgia_id = c.id AND t.fase = 'd30' AND t.sucesso = 1);

-- Questionário salvo com perguntas sem resposta — C9
SELECT id FROM enf_cirurgias
 WHERE contato_data IS NOT NULL
   AND (febre IS NULL OR vermelhidao IS NULL OR dor IS NULL OR secrecao IS NULL
        OR ferida_abriu IS NULL OR antibiotico IS NULL OR retorno_medico IS NULL);

-- Permissões com módulo ou chave fora do padrão de caixa/espaço — PM5, PM6
SELECT * FROM permission_grants
 WHERE BINARY module_slug <> LOWER(TRIM(module_slug)) OR BINARY perm_key <> LOWER(TRIM(perm_key));

-- Permissões com valor diferente de 0 e 1 (deve vir vazio) — PM3
SELECT * FROM permission_grants WHERE allowed NOT IN (0,1);

-- E-mail de uma pessoa igual ao usuário de outra — L5
SELECT a.id, a.username, b.id AS outro_id, b.email
  FROM users a JOIN users b ON a.username = b.email AND a.id <> b.id;

-- Contas com vínculo ao Moodle e senha própria (revisar uma a uma) — L6
SELECT id, username, email, name, moodle_user_id FROM users
 WHERE moodle_user_id IS NOT NULL AND password_hash IS NOT NULL;

-- Usuários com ":" no nome (deve vir vazio antes de aplicar L9)
SELECT id, username FROM users WHERE username LIKE '%:%';
```

**Fórmulas e planejamento.** A consulta 1, de auditoria de fórmulas, foi testada pela verificação num banco descartável e marca os padrões de F1, F2, F3 e F6. As consultas 2 e 3 são da análise e não foram testadas pela verificação.

```sql
-- 1) Fórmulas de indicador com os padrões que dão valor errado SEM erro visível.
SELECT id, name, formula,
       formula REGEXP '[/^][[:space:]]*-'                                   AS menos_apos_div_ou_pot,
       formula REGEXP '[0-9][.,][0-9]*[.,][0-9]'                            AS dois_separadores,
       formula REGEXP '(^|[^0-9.])[1-9][0-9]{0,2}([.,]000)+([^0-9.]|$)'     AS milhar_1_000,
       formula REGEXP '(abs|sqrt|round)[[:space:]]*\\([^()]*[0-9],[0-9]'   AS virgula_colada_funcao_1_arg,
       formula REGEXP '(^|[^A-Za-z0-9_])(abs|sqrt|round|min|max)[[:space:]]*[^([:space:]]' AS funcao_sem_parenteses
  FROM doc_indicators
 WHERE deleted_at IS NULL AND formula IS NOT NULL AND formula <> ''
HAVING menos_apos_div_ou_pot OR dois_separadores OR milhar_1_000 OR virgula_colada_funcao_1_arg OR funcao_sem_parenteses;

-- 2) Planos com ação dentro de ramo cancelado (qualquer nível acima) — P3.
WITH RECURSIVE anc AS (
    SELECT id AS item, parent_id AS anc FROM plan_plan_items WHERE kind = 'action'
    UNION ALL
    SELECT anc.item, i.parent_id FROM anc JOIN plan_plan_items i ON i.id = anc.anc WHERE anc.anc IS NOT NULL
)
SELECT DISTINCT a.plan_id, a.id AS acao_id
  FROM anc JOIN plan_plan_items c ON c.id = anc.anc AND c.status = 'cancelled'
           JOIN plan_plan_items a ON a.id = anc.item;

-- 3) Itens com progress fora de 0..100 (não deveria haver nenhum) — P2.
SELECT id, plan_id, progress FROM plan_plan_items WHERE progress > 100;
```

---

## Apêndice A: diffs combinados

Os diffs individuais de alguns grupos conflitam entre si. Estas versões combinadas foram preparadas e testadas pelas verificações. Elas aplicam no código atual, conferidas com `git apply --check` em 07/12/2026.

**Fórmulas: F1, F2, F3, F5, F8 e F9.** Muda 25 casos de `formula`. **Atenção:** o trecho de F9 é a versão original, com a dica enganosa; para a versão corrigida, substituir esse trecho pelo diff do item F9. F7, F10 e F11 vão à parte.

<details>
<summary>formula.php combinado (173 linhas)</summary>

````diff
--- a/modules/documentos/includes/formula.php
+++ b/modules/documentos/includes/formula.php
@@ -29,6 +29,8 @@
  */
 function formula_validate($expression, array $allowed_vars) {
     if (trim($expression) === '') return null; // fórmula opcional
+    $ambigua = _formula_ambiguous_number((string) $expression);
+    if ($ambigua !== null) return $ambigua;
     try {
         $dummy = [];
         foreach ($allowed_vars as $v) $dummy[$v] = 1;
@@ -36,7 +38,10 @@
         // preferimos falhar com variável não declarada.
         $tokens = _formula_tokenize($expression, $dummy);
         $rpn    = _formula_to_rpn($tokens);
-        _formula_eval_rpn($rpn);
+        // Só a ESTRUTURA: com todas as variáveis valendo 1, "a / (b - 1)"
+        // dava "Divisão por zero" e a fórmula válida era recusada. Se os
+        // dados reais derem divisão por zero, o lançamento é que avisa.
+        _formula_eval_rpn($rpn, false);
         return null;
     } catch (Throwable $ex) {
         return $ex->getMessage();
@@ -60,6 +65,34 @@
     return array_keys($vars);
 }
 
+/**
+ * Números que o avaliador lê de um jeito e quem escreveu quis outro. Só na
+ * validação (tela de salvar): fórmulas já gravadas continuam avaliando igual.
+ *  - "1.000", "10.000", "1,000": separador de milhar — o avaliador lê 1, 10, 1;
+ *  - "max(1,5)", "round(x*100,2)": vírgula colada entre dígitos dentro de
+ *    função vira ponto decimal (max(1.5), round(x*100.2)).
+ */
+function _formula_ambiguous_number(string $expression): ?string {
+    if (preg_match('/(?<![\d.])[1-9]\d{0,2}(?:[.,]000)+(?![\d.])/', $expression, $m)) {
+        return "O número '{$m[0]}' parece ter separador de milhar; escreva sem ponto (ex.: 1000).";
+    }
+    $stack = [];
+    $len = strlen($expression);
+    for ($i = 0; $i < $len; $i++) {
+        $ch = $expression[$i];
+        if ($ch === '(') {
+            $stack[] = (bool) preg_match('/(?<![A-Za-z0-9_])(?:abs|min|max|round|sqrt)\s*$/', substr($expression, 0, $i));
+        } elseif ($ch === ')') {
+            array_pop($stack);
+        } elseif ($ch === ',' && $stack && end($stack) && $i > 0 && $i + 1 < $len
+                  && ctype_digit($expression[$i - 1]) && ctype_digit($expression[$i + 1])) {
+            return 'Vírgula entre números dentro de função é ambígua: use ponto para decimais (1.5) '
+                 . 'e vírgula seguida de espaço para separar argumentos (max(a, 5)). round() aceita um argumento só.';
+        }
+    }
+    return null;
+}
+
 // ═══════════════════════════════════════════════════════════════════════════
 //  Internos
 // ═══════════════════════════════════════════════════════════════════════════
@@ -85,6 +118,9 @@
             while ($i < $len && (ctype_digit($expression[$i]) || $expression[$i] === '.')) {
                 $num .= $expression[$i++];
             }
+            if (substr_count($num, '.') > 1) {
+                throw new InvalidArgumentException("Número inválido na fórmula: '$num' (não use separador de milhar).");
+            }
             $tokens[] = ['type' => 'num', 'value' => (float) $num];
             continue;
         }
@@ -95,6 +131,12 @@
             while ($i < $len && (ctype_alnum($expression[$i]) || $expression[$i] === '_')) {
                 $id .= $expression[$i++];
             }
+            if ($i < $len && ord($expression[$i]) >= 0x80) {
+                // "número": a leitura parava no "ú" e acusava a variável 'n'.
+                preg_match('/\G./su', $expression, $mm, 0, $i);
+                throw new InvalidArgumentException("Caractere inválido na fórmula: '" . ($mm[0] ?? '?')
+                    . "' (nomes de variáveis só com letras sem acento, números e _).");
+            }
             if (isset($functions[$id])) {
                 $tokens[] = ['type' => 'fn', 'value' => $id, 'argc' => $functions[$id]];
             } else {
@@ -113,6 +155,12 @@
             continue;
         }
 
+        // Fora do ASCII (sinal de menos ou de vezes copiado do Word, "²", espaço
+        // sem quebra): mostra o caractere inteiro, não o primeiro byte — meio
+        // caractere UTF-8 fazia o e() da tela devolver texto vazio.
+        if (ord($ch) >= 0x80 && preg_match('/\G./su', $expression, $mm, 0, $i)) {
+            $ch = $mm[0];
+        }
         throw new InvalidArgumentException("Caractere inválido na fórmula: '$ch'");
     }
     return $tokens;
@@ -126,6 +174,9 @@
     $prev   = null;
 
     foreach ($tokens as $tok) {
+        if ($prev !== null && $prev['type'] === 'fn' && !($tok['type'] === 'op' && $tok['value'] === '(')) {
+            throw new InvalidArgumentException("Use parênteses depois de {$prev['value']}: {$prev['value']}(...).");
+        }
         if ($tok['type'] === 'num') {
             $output[] = $tok;
         } elseif ($tok['type'] === 'fn') {
@@ -152,10 +203,14 @@
             $op = $tok['value'];
             while (!empty($stack)) {
                 $top = end($stack);
+                // Menos unário vale mais que * e / (e menos que ^): em
+                // "1 / -2 * 4" ele tem de sair da pilha antes do "*", senão
+                // vira 1 / -(2 * 4). Mantém -2 ^ 2 = -(2 ^ 2).
+                $topPrec = !empty($top['unary']) ? 2.5 : ($prec[$top['value']] ?? null);
                 if ($top['type'] === 'op' && $top['value'] !== '('
-                    && isset($prec[$top['value']])
-                    && ( ($prec[$top['value']] > $prec[$op])
-                       || ($prec[$top['value']] === $prec[$op] && empty($rassoc[$op])) )) {
+                    && $topPrec !== null
+                    && ( ($topPrec > $prec[$op])
+                       || ($topPrec === $prec[$op] && empty($rassoc[$op])) )) {
                     $output[] = array_pop($stack);
                 } elseif ($top['type'] === 'fn') {
                     $output[] = array_pop($stack);
@@ -178,6 +233,9 @@
         }
         $prev = $tok;
     }
+    if ($prev !== null && $prev['type'] === 'fn') {
+        throw new InvalidArgumentException("Use parênteses depois de {$prev['value']}: {$prev['value']}(...).");
+    }
     while (!empty($stack)) {
         $top = array_pop($stack);
         if ($top['value'] === '(' || $top['value'] === ')') {
@@ -188,7 +246,7 @@
     return $output;
 }
 
-function _formula_eval_rpn(array $rpn) {
+function _formula_eval_rpn(array $rpn, bool $check_values = true) {
     $stack = [];
     foreach ($rpn as $tok) {
         if ($tok['type'] === 'num') {
@@ -202,7 +260,10 @@
                 case '-': $stack[] = $a - $b; break;
                 case '*': $stack[] = $a * $b; break;
                 case '/':
-                    if ($b == 0) throw new InvalidArgumentException("Divisão por zero.");
+                    if ($b == 0) {
+                        if ($check_values) throw new InvalidArgumentException("Divisão por zero.");
+                        $stack[] = fdiv($a, $b); break;
+                    }
                     $stack[] = $a / $b; break;
                 case '^': $stack[] = pow($a, $b); break;
             }
@@ -213,7 +274,9 @@
             for ($k = 0; $k < $argc; $k++) array_unshift($args, array_pop($stack));
             switch ($tok['value']) {
                 case 'abs':   $stack[] = abs($args[0]); break;
-                case 'sqrt':  $stack[] = sqrt($args[0]); break;
+                case 'sqrt':
+                    if ($check_values && $args[0] < 0) throw new InvalidArgumentException("Raiz quadrada de número negativo.");
+                    $stack[] = sqrt($args[0]); break;
                 case 'round': $stack[] = round($args[0]); break;
                 case 'min':   $stack[] = min($args[0], $args[1]); break;
                 case 'max':   $stack[] = max($args[0], $args[1]); break;
@@ -221,5 +284,8 @@
         }
     }
     if (count($stack) !== 1) throw new InvalidArgumentException("Expressão inválida.");
+    if ($check_values && !is_finite((float) $stack[0])) {
+        throw new InvalidArgumentException("Resultado inválido: a conta não dá um número finito.");
+    }
     return (float) $stack[0];
 }
````

</details>

**Planejamento: P3, P4 e P5.** Muda 3 casos de `planejamento`.

<details>
<summary>plan_recalc_progress combinado (P3, P4 e P5) (37 linhas)</summary>

````diff
--- a/modules/planejamento/lib.php
+++ b/modules/planejamento/lib.php
@@ -516,10 +516,33 @@
 
     $sum = 0.0;
     $w   = 0;
-    $actions = array_filter($byId, fn ($r) => $r['kind'] === 'action');
+    // A conta pelas ações respeita o ramo, como a conta pelos contêineres:
+    //  - ação com algo CANCELADO acima sai da conta (filtro antes do "?:",
+    //    para cair nos itens de primeiro nível se todas saírem);
+    //  - ação dentro de outra ação já entra pela média da de cima;
+    //  - ação com algo CONCLUÍDO acima vale 100.
+    // Algum item acima de $r (pai, avô...) satisfaz $pred? Protegido contra
+    // ciclo e contra pai de outro plano (que não está em $byId).
+    $ancestorIs = function (array $r, callable $pred) use ($byId): bool {
+        $seen = [];
+        $p = (int) ($r['parent_id'] ?? 0);
+        while ($p && isset($byId[$p]) && !isset($seen[$p])) {
+            if ($pred($byId[$p])) {
+                return true;
+            }
+            $seen[$p] = true;
+            $p = (int) ($byId[$p]['parent_id'] ?? 0);
+        }
+        return false;
+    };
+    $actions = array_filter($byId, fn ($r) => $r['kind'] === 'action'
+        && !$ancestorIs($r, fn ($a) => $a['status'] === 'cancelled' || $a['kind'] === 'action'));
     $pool    = $actions ?: array_filter($byId, fn ($r) => (int) ($r['parent_id'] ?? 0) === 0);
     foreach ($pool as $id => $r) {
         $v = $calc((int) $id);
+        if ($v !== null && $ancestorIs($r, fn ($a) => $a['status'] === 'done')) {
+            $v = 100.0;
+        }
         if ($v === null) {
             continue;
         }
````

</details>

**Login (só o PHP): L1, L2, L3, L4, L5, L6, L7 e L9.** Passou em todos os cenários testados pela verificação. Antes de publicar, o teto do IP (L3) precisa ser calibrado.

<details>
<summary>Pacote de login combinado (PHP) (260 linhas)</summary>

````diff
diff --git a/core/controllers/admin.php b/core/controllers/admin.php
index 4a303ef..1fc16a7 100644
--- a/core/controllers/admin.php
+++ b/core/controllers/admin.php
@@ -678,7 +678,12 @@ switch ($action) {
             core_redirect('index.php?m=admin&a=users');
         }
 
-        $dupe = DB::queryOne('SELECT id FROM users WHERE (username = ? OR email = ?) AND id <> ?', [$username, $email, $id]);
+        // Cruzado também: usuário de um igual ao e-mail de outro deixa o mesmo
+        // texto de login casar com duas contas.
+        $dupe = DB::queryOne(
+            'SELECT id FROM users WHERE (username IN (?, ?) OR email IN (?, ?)) AND id <> ?',
+            [$username, $email, $email, $username, $id]
+        );
         if ($dupe) {
             Flash::set('error', 'Já existe um usuário com esse e-mail ou nome de usuário.');
             core_redirect('index.php?m=admin&a=' . ($id ? 'user_form&id=' . $id : 'user_form'));
diff --git a/core/controllers/auth.php b/core/controllers/auth.php
index 98eaac0..f9863c3 100644
--- a/core/controllers/auth.php
+++ b/core/controllers/auth.php
@@ -183,7 +183,14 @@ switch ($action) {
         $confirm = (string) ($_POST['confirm_password'] ?? '');
 
         $mustChange = !empty($me['force_password_change']);
-        if (!$mustChange && (!$me['password_hash'] || !password_verify($current, (string) $me['password_hash']))) {
+        // Palpites da senha atual limitados como no app novo (5 em 15 min,
+        // chave "senha:<id>", sem linha de IP). Sem limite, quem pega uma
+        // sessão aberta adivinha a senha atual, troca e fica com a conta.
+        $chaveSenha = 'senha:' . (int) Auth::id();
+        if (!$mustChange && RateLimit::keyBlocked($chaveSenha)) {
+            Flash::set('error', 'Muitas tentativas. Aguarde alguns minutos e tente novamente.');
+        } elseif (!$mustChange && (!$me['password_hash'] || !password_verify($current, (string) $me['password_hash']))) {
+            RateLimit::recordKey($chaveSenha, false);
             Flash::set('error', 'Senha atual incorreta.');
         } elseif (strlen($new) < 8) {
             Flash::set('error', 'A nova senha deve ter pelo menos 8 caracteres.');
@@ -199,6 +206,7 @@ switch ($action) {
             // O próprio usuário trocou a senha: mantém ESTA sessão válida
             // (senão ele se auto-deslogaria); qualquer OUTRA sessão dele cai.
             Auth::refreshOwnPwdEpoch((int) Auth::id());
+            RateLimit::recordKey($chaveSenha, true);
             Core\Audit::log('password.change', 'users', (string) Auth::id());
             Flash::set('success', 'Senha alterada com sucesso.');
             core_redirect('index.php');
diff --git a/core/src/Auth.php b/core/src/Auth.php
index 8fad7d6..bef9e83 100644
--- a/core/src/Auth.php
+++ b/core/src/Auth.php
@@ -21,6 +21,8 @@ final class Auth
     private static ?array $cachedUser = null;
     /** Cache por request: users.password_changed_at existe? (migração 019) */
     private static ?bool $pwdCol = null;
+    /** Hash de uma senha aleatória: conferir contra ele gasta o tempo de um bcrypt de verdade. */
+    private const HASH_DESCARTAVEL = '$2y$12$RIhxnVulNq6P2wubjy1i1OPJPrnNyz2NeY5sW.pJLrOKRAsVQKfPq';
 
     /** @return array{ok: bool, error?: string, user?: array} */
     public static function attempt(string $login, string $password): array
@@ -36,15 +38,26 @@ final class Auth
             $login = preg_replace('/\D/', '', $login);
         }
 
-        if (RateLimit::isBlocked($login)) {
-            return ['ok' => false, 'error' => 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'];
+        // ':' não existe em usuário, CPF ou e-mail e é o separador das chaves
+        // internas de login_attempts ('2fa:<id>', 'senha:<id>'). Sem isto,
+        // digitar "2fa:1" cinco vezes no login travava o 2º fator do usuário 1.
+        if (str_contains($login, ':')) {
+            return ['ok' => false, 'error' => 'Credenciais inválidas.'];
         }
 
         $user = DB::queryOne(
-            'SELECT * FROM users WHERE (email = ? OR username = ?) LIMIT 1',
-            [$login, $login]
+            // Se o e-mail de uma pessoa for o usuário de outra (o banco aceita:
+            // os UNIQUE são separados), vale o USUÁRIO, e não a linha que o
+            // otimizador devolver primeiro.
+            'SELECT * FROM users WHERE (email = ? OR username = ?) ORDER BY (username = ?) DESC, id LIMIT 1',
+            [$login, $login, $login]
         );
 
+        $chave = $user ? 'conta:' . (int) $user['id'] : $login;
+        if (RateLimit::isBlocked($chave)) {
+            return ['ok' => false, 'error' => 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'];
+        }
+
         // Trava reforçada para contas de PRIMEIRO ACESSO (força troca de
         // senha). A senha inicial do funcionário é a data de nascimento
         // (ddmmaaaa, baixa entropia e às vezes conhecida). O limite comum
@@ -52,19 +65,26 @@ final class Auth
         // conta (3 falhas) encarece a tentativa remota de adivinhar a data.
         // O gate de force_password_change (index.php) completa a defesa:
         // mesmo autenticado, a conta só alcança a tela de troca de senha.
-        if ($user && (int) ($user['force_password_change'] ?? 0) === 1
-            && self::primeiroAcessoBloqueado($login)) {
-            RateLimit::record($login, false);
-            return ['ok' => false, 'error' => 'Muitas tentativas nesta conta de primeiro acesso. Aguarde e procure o RH se precisar.'];
+        $primeiroAcessoBloqueado = self::primeiroAcessoBloqueado($chave);
+        if ($user && (int) ($user['force_password_change'] ?? 0) === 1 && $primeiroAcessoBloqueado) {
+            password_verify($password, self::HASH_DESCARTAVEL);
+            RateLimit::record($chave, false);
+            return ['ok' => false, 'error' => 'Credenciais inválidas.'];
         }
 
         // 1) Autenticação local
+        if (!$user || !$user['password_hash']) {
+            password_verify($password, self::HASH_DESCARTAVEL);
+        }
         if ($user && $user['password_hash'] && password_verify($password, $user['password_hash'])) {
             if (!(int) $user['active']) {
-                RateLimit::record($login, false);
-                return ['ok' => false, 'error' => 'Usuário desativado. Procure o administrador.'];
+                RateLimit::record($chave, false);
+                // Mesma resposta da senha errada: a mensagem própria só
+                // aparecia com a senha CERTA e confirmava a senha de uma
+                // conta desativada (reaproveitável no Moodle, no e-mail...).
+                return ['ok' => false, 'error' => 'Credenciais inválidas.'];
             }
-            RateLimit::record($login, true);
+            RateLimit::record($chave, true);
             self::establish($user);
             return ['ok' => true, 'user' => $user];
         }
@@ -72,28 +92,47 @@ final class Auth
         // 2) Moodle (auto-provisionamento)
         if (Config::get('moodle.enabled', false)) {
             $moodle = MoodleAuth::attempt($login, $password);
-            if ($moodle['ok']) {
-                $user = self::provisionFromMoodle($moodle['user'], $user);
+            $vinculado = $moodle['ok'] ? self::provisionFromMoodle($moodle['user'], $user) : null;
+            if ($vinculado !== null) {
+                $user = $vinculado;
                 if (!(int) $user['active']) {
-                    return ['ok' => false, 'error' => 'Usuário desativado. Procure o administrador.'];
+                    RateLimit::record($chave, false);
+                    return ['ok' => false, 'error' => 'Credenciais inválidas.'];
                 }
-                RateLimit::record($login, true);
+                RateLimit::record($chave, true);
                 self::establish($user);
                 return ['ok' => true, 'user' => $user];
             }
         }
 
-        RateLimit::record($login, false);
+        RateLimit::record($chave, false);
         return ['ok' => false, 'error' => 'Credenciais inválidas.'];
     }
 
-    /** Cria/atualiza usuário local a partir dos dados do Moodle. */
-    private static function provisionFromMoodle(array $mUser, ?array $existing): array
+    /**
+     * Cria/atualiza usuário local a partir dos dados do Moodle. null = existe
+     * conta local com esse usuário/e-mail que NÃO pode ser vinculada sozinha.
+     */
+    private static function provisionFromMoodle(array $mUser, ?array $existing): ?array
     {
-        // Tenta casar por moodle_user_id, depois por username/email
-        $local = DB::queryOne('SELECT * FROM users WHERE moodle_user_id = ? LIMIT 1', [$mUser['id']])
-            ?? $existing
-            ?? DB::queryOne('SELECT * FROM users WHERE username = ? OR email = ? LIMIT 1', [$mUser['username'], $mUser['email'] ?? '']);
+        $local = DB::queryOne('SELECT * FROM users WHERE moodle_user_id = ? LIMIT 1', [$mUser['id']]);
+        if ($local === null) {
+            $candidato = $existing ?? DB::queryOne(
+                'SELECT * FROM users WHERE username IN (?, ?) OR email IN (?, ?) LIMIT 1',
+                [$mUser['username'], $mUser['email'] ?? '', $mUser['username'], $mUser['email'] ?? '']
+            );
+            // Nome de usuário ou e-mail iguais NÃO provam que é a mesma pessoa:
+            // vincular por isso entregava a conta local (com as permissões dela)
+            // a quem tivesse no Moodle o mesmo "jsilva", o "admin" do Moodle ou
+            // um e-mail igual. Vínculo automático só para conta sem senha local
+            // e sem outro vínculo; o resto, o administrador vincula.
+            if ($candidato !== null && ($candidato['password_hash'] !== null || !empty($candidato['moodle_user_id']))) {
+                Audit::log('user.moodle_link_refused', 'users', (string) $candidato['id'],
+                    ['moodle_user_id' => (int) $mUser['id']], null);
+                return null;
+            }
+            $local = $candidato;
+        }
 
         if ($local) {
             DB::execute(
diff --git a/core/src/RateLimit.php b/core/src/RateLimit.php
index fbe6e97..8bfe4f7 100644
--- a/core/src/RateLimit.php
+++ b/core/src/RateLimit.php
@@ -10,9 +10,13 @@ final class RateLimit
     public static function isBlocked(string $identifier): bool
     {
         $max    = (int) Config::get('security.login_max_attempts', 5);
+        // Teto próprio, mais alto, para o IP: o hospital inteiro pode sair
+        // por um IP só (NAT), e o sucesso de um login não zera mais as falhas
+        // do IP (ver record()). O limite que protege cada conta é o de cima.
+        $maxIp  = (int) Config::get('security.login_max_attempts_ip', 30);
         $window = (int) Config::get('security.login_lockout_min', 15);
 
-        foreach ([$identifier, Audit::ip()] as $key) {
+        foreach ([[$identifier, $max], [Audit::ip(), $maxIp]] as [$key, $limite]) {
             if ($key === '') {
                 continue;
             }
@@ -21,19 +25,42 @@ final class RateLimit
                  WHERE identifier = ? AND success = 0 AND attempted_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)',
                 [$key, $window]
             );
-            if ((int) ($row['n'] ?? 0) >= $max) {
+            if ((int) ($row['n'] ?? 0) >= $limite) {
                 return true;
             }
         }
         return false;
     }
 
+    /** Só a chave, sem o IP: limites que não são de login (a senha atual na troca de senha). */
+    public static function keyBlocked(string $key): bool
+    {
+        $row = DB::queryOne(
+            'SELECT COUNT(*) AS n FROM login_attempts
+             WHERE identifier = ? AND success = 0 AND attempted_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)',
+            [$key, (int) Config::get('security.login_lockout_min', 15)]
+        );
+        return (int) ($row['n'] ?? 0) >= (int) Config::get('security.login_max_attempts', 5);
+    }
+
+    /** Uma linha só (sem a do IP); sucesso apaga as da chave. Mesma semântica do app novo. */
+    public static function recordKey(string $key, bool $success): void
+    {
+        DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [$key, $success ? 1 : 0]);
+        if ($success) {
+            DB::execute('DELETE FROM login_attempts WHERE identifier = ?', [$key]);
+        }
+    }
+
     public static function record(string $identifier, bool $success): void
     {
         DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [$identifier, $success ? 1 : 0]);
         DB::execute('INSERT INTO login_attempts (identifier, success) VALUES (?, ?)', [Audit::ip(), $success ? 1 : 0]);
         if ($success) {
-            DB::execute('DELETE FROM login_attempts WHERE identifier IN (?, ?)', [$identifier, Audit::ip()]);
+            // Só as linhas DESTA conta. Apagar também as do IP deixava quem
+            // tem uma conta válida zerar, a cada login próprio, o contador do
+            // IP usado para palpites contra as contas dos outros.
+            DB::execute('DELETE FROM login_attempts WHERE identifier = ?', [$identifier]);
         }
         // Limpeza oportunista
         if (random_int(1, 50) === 1) {
diff --git a/modules/rh/app/helpers/EmployeeAccess.php b/modules/rh/app/helpers/EmployeeAccess.php
index 15caa03..a95e83a 100644
--- a/modules/rh/app/helpers/EmployeeAccess.php
+++ b/modules/rh/app/helpers/EmployeeAccess.php
@@ -302,7 +302,7 @@ class EmployeeAccess
     {
         $email = mb_strtolower(trim($email));
         if ($email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL)) {
-            $dup = Core\DB::queryOne('SELECT id FROM users WHERE email = ? LIMIT 1', [$email]);
+            $dup = Core\DB::queryOne('SELECT id FROM users WHERE email = ? OR username = ? LIMIT 1', [$email, $email]);
             if (!$dup) {
                 return $email;
             }
````

</details>
