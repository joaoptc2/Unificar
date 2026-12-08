# Correções da Enfermagem/CCIH (vigilância pós-alta): o que fazer em produção

Correções aprovadas pelo dono em 07/12/2026 ("Corrija todos os erros de
php."), a partir dos itens C1, C4 e C6 a C13 de
[`analise-comportamentos-legado.md`](analise-comportamentos-legado.md#33-enfermagemccih-vigilância-pós-alta-de-cirurgia)
e das decisões 2 a 6 e 28 a 31 da seção 4 daquele relatório, sempre na opção
da "Nossa recomendação". C14 ficou só documentado (a contagem da janela não
mudou); C2, C3 e C5 não mudam o PHP.

O app novo (TypeScript) ainda não porta a Enfermagem: quando a tela migrar,
o porte segue as mesmas regras e as saídas de
[`tests/caracterizacao/excecoes.json`](../tests/caracterizacao/excecoes.json).

**Nenhuma migração de banco.** As correções só mudam código
(`modules/enfermagem/lib.php` e as telas `paciente.php`, `editar.php`,
`importar.php` e `relatorio.php`). Duas regras que dependem da CCIH são
configuráveis pela tabela `settings` (seção 4); sem nada gravado, valem os
padrões. As consultas citadas abaixo estão em
[`sql/consultas/enfermagem-producao.sql`](../sql/consultas/enfermagem-producao.sql)
e são todas somente leitura; elas devolvem só o id da cirurgia e datas (abra a
ficha pelo id).

## 1. O que muda para quem usa

| Item | Antes | Depois |
|---|---|---|
| [C6](analise-comportamentos-legado.md#enf-sinais-60-90-sem-alerta) | "Sinais de infecção relatados? = Sim" no retorno de 60/90 dias não mudava nada: a ficha seguia "Sem queixas" e o paciente não aparecia em "Avisar CCIH" | Vira **AVISAR CCIH** (vermelho) no painel, na lista e na ficha, com ou sem o questionário de 30 dias e com ou sem prótese marcada (decisão 2, lado seguro) |
| [C7](analise-comportamentos-legado.md#enf-retorno-60-90-falha-vira-realizado) | Retorno de 60/90 salvo com "NÃO ATENDEU" ficava **Realizado** (e os sinais em branco viravam "Não") | Ligação sem sucesso vira só uma tentativa: "Tentativa registrada; o retorno de 60 dias continua pendente." O retorno só fica Realizado com ATENDEU/WhatsApp; sinais sem resposta ficam "não perguntado". Registros antigos com falha deixam de contar como realizados (voltam a "Vencido — ligar") |
| [C8](analise-comportamentos-legado.md#enf-tentativa-sucesso-sem-questionario) | O formulário de tentativa aceitava "ATENDEU"/"WhatsApp" e fechava o contato de 30 dias sem nenhuma resposta | O formulário só oferece resultados sem sucesso; quem falou com o paciente preenche o questionário ("Conseguiu falar com o paciente? Preencha o questionário de 30 dias ao lado.") |
| [C9](analise-comportamentos-legado.md#enf-questionario-em-branco-sem-queixas) | Questionário salvo com perguntas em "—" virava "Sem queixas" | As 7 perguntas são obrigatórias (no navegador e no servidor): "Responda as 7 perguntas do questionário antes de salvar. Se a ligação caiu, registre uma tentativa (PACIENTE DESLIGOU)." Uma resposta parcial por WhatsApp deixa de poder ser salva (configurável, seção 4) |
| [C10](analise-comportamentos-legado.md#enf-contato-antes-do-dia-30) | Questionário no 10º dia (ou retorno de 60 no 35º) encerrava a vigilância | É aceito e o alerta já vale, mas a vigilância continua: "Questionário registrado ANTES do 30º dia: o alerta já vale, mas a vigilância de 30 dias continua — ligue de novo a partir de dd/mm/aaaa." O paciente volta para a fila no marco (o mesmo "Ligar a partir de" da ficha: cirurgia + 30, + 60, + 90). A ficha mostra "Contato antecipado em ..." e o campo de data volta para hoje. Se o contato de 30 dias **já foi feito** a partir do marco, um questionário com data anterior é recusado (não substitui o contato nem apaga as respostas dele): "O contato de 30 dias já foi realizado em dd/mm/aaaa. Um questionário com data antes do 30º dia (...) não substitui esse contato; para corrigir as respostas, use a data do contato realizado." (ajuste de 08/12/2026) |
| [C11](analise-comportamentos-legado.md#enf-resultados-terminais) | "PACIENTE FALECEU", "RECUSOU" e "DUPLICADO" eram tentativas comuns ("Em andamento"; 3 delas = "Não localizado") | Estado novo **Encerrado** (sai da fila de ligação; os retornos de 60/90 pendentes também ficam "Encerrado"). Óbito relatado em qualquer ligação vira **AVISAR CCIH** e a tela avisa no mesmo instante. O relatório ganha a linha "Encerrado (…)", com os resultados em vigor (seção 4) |
| [C12](analise-comportamentos-legado.md#enf-datas-ano-digitado-errado) / [C13](analise-comportamentos-legado.md#enf-editar-data-strtotime) | "0026-12-07" era gravado como está, "20226-12-07" virava 2006, "2027-02-30" virava 02/03, "01/02/2027" virava 2 de janeiro; a importação aceitava "01/12/2062" | Uma validação só para todas as datas (cirurgia, contato, tentativas, retornos, diagnóstico e importação): AAAA-MM-DD de calendário real, **ano de 2000 ao ano que vem** (decisão 6, opção 1). Contato, tentativas, retornos e diagnóstico também têm de estar **entre a data da cirurgia e hoje**. Data errada: mensagem e nada é gravado. Os campos de data têm `min`/`max`, então o navegador já avisa. Data em branco vale hoje, e numa cirurgia marcada para o futuro a ligação é recusada: "A cirurgia está marcada para dd/mm/aaaa: ainda não há ligação a registrar." (ajuste de 08/12/2026) |
| Retornos de 60/90 sem prótese (ajuste de 08/12/2026) | A ficha não mostra o formulário, mas um envio montado à mão gravava o retorno e dizia "continua pendente" | Recusado: "Cirurgia sem prótese: não há retorno de 60 dias (a vigilância é de 30 dias). Se a cirurgia tem prótese, corrija em Editar." Os sinais já gravados num retorno de cirurgia sem prótese continuam dando AVISAR CCIH (C6) |
| [C1](analise-comportamentos-legado.md#enf-alerta-sinais-sem-questionario) / [C4](analise-comportamentos-legado.md#enf-contar-sinais-sem-data) | O alerta olhava 4 das 7 respostas; o relatório só contava relatos com data de contato | "Questionário preenchido" = data de contato ou qualquer resposta gravada, no alerta e no relatório (decisão 31). Hoje nenhuma tela grava resposta sem data, então o efeito é só para dado carregado à mão |

**O que muda na fila assim que publicar:** voltam a aparecer pacientes que
o sistema dava como encerrados — retornos de 60/90 fechados com ligação sem
sucesso (C7), contatos antecipados (C10) e sinais de 60/90 que nunca viraram
alerta (C6). Rode as consultas antes (seção 2) para a CCIH saber o volume.

## 2. Antes de publicar

Rodar `sql/consultas/enfermagem-producao.sql` (ou os blocos abaixo) e passar o
resultado para a CCIH:

1. **Datas fora da faixa** (blocos 1a, 1b, 1c) — cirurgia com ano abaixo de
   2000 ou depois do ano que vem; contatos/retornos/diagnóstico antes da
   cirurgia ou no futuro. Depois da publicação a ficha recusa salvar essas
   datas sem correção. Corrija a data da cirurgia em **Editar**, conferindo
   com o prontuário. Tentativas com data errada (1c) não são editáveis pela
   tela: só anote.
2. **Quantas ligações vão voltar para a fila** (blocos 2b e 6): retornos
   fechados sem contato e contatos antecipados — no bloco 6, também os
   contatos sem questionário cuja única tentativa de sucesso foi antes do
   30º dia (coluna `motivo`).
3. **Óbitos, recusas e duplicados** (bloco 7): esses passam a "Encerrado"; os
   óbitos passam a "AVISAR CCIH".
4. **Configuração** (bloco 9): conferir se já existe alguma chave `enf.*` em
   `settings` (o normal é vir vazio).

## 3. Depois de publicar (revisão com a CCIH)

Nada é corrigido automaticamente. Cada caso é revisto pela CCIH na própria
ficha:

1. **Sinais de 60/90 dias** (bloco 3) — todos aparecem em vermelho. Avaliar
   cada um, começando pelos sem classificação ou "em investigação", e
   notificar o que for ISC.
2. **Retornos de 60/90 "realizados" sem contato** (bloco 2) — ligar de novo
   para cada um e registrar o retorno de verdade.
3. **Contato de 30 dias só com tentativa de sucesso, sem questionário**
   (bloco 4) — ligar de novo e preencher o questionário, ou anotar por que não.
   Os de `so_antes_do_marco = 1` já voltaram sozinhos para "Ligar" (C10).
4. **Questionários com perguntas sem resposta** (bloco 5) — rever; se preciso,
   ligar e completar.
5. **Óbitos** (bloco 7) — conferir se o óbito pode ser desfecho de infecção
   dentro da janela; **duplicados**: excluir o cadastro repetido pela ficha
   (botão "Excluir cirurgia"), depois de conferir qual é o certo.
6. Respostas sem data de contato (bloco 8) — deve vir vazio.

## 4. Configuração (decisões da CCIH)

As duas regras abaixo são as recomendadas e já valem sem configurar nada. Se a
CCIH decidir diferente, o dono grava a chave em `settings` (é configuração, não
dado de paciente) e a mudança vale na próxima página aberta:

| Chave | Padrão | O que faz |
|---|---|---|
| `enf.questionario_exige_todas` | `1` | `1` = o questionário de 30 dias só salva com as 7 respostas (C9). `0` (ou `nao`, `não`, `false`, `off`, sem diferença de maiúsculas) = aceita resposta parcial (por exemplo, por WhatsApp) — **volta o risco** de "Sem queixas" com pergunta não feita. Qualquer outro valor mantém a exigência |
| `enf.resultados_encerram` | `faleceu,recusou,duplicado` | Resultados de ligação que encerram a vigilância (C11). Vazio = nenhum encerra (como era antes). As chaves são as do sistema, em minúsculas e sem acento — `nao_atendeu`, `caixa`, `incorreto`, `desligou`, `recusou`, `duplicado`, `faleceu` —, lidas sem diferença de maiúsculas e espaços (`Recusou , duplicado` vale). Só valem resultados sem sucesso: `atendeu`, `whatsapp` ou um nome que não existe são ignorados, e o relatório mostra um aviso amarelo com os itens ignorados. A linha "Encerrado (…)" do relatório lista os resultados em vigor. O óbito vira "AVISAR CCIH" sempre, mesmo fora da lista |

```sql
-- Exemplo (só se a CCIH decidir): permitir questionário parcial.
INSERT INTO settings (setting_key, setting_value) VALUES ('enf.questionario_exige_todas', '0')
    ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value);
-- Voltar ao padrão:
DELETE FROM settings WHERE setting_key = 'enf.questionario_exige_todas';
```

## 5. Decisões tomadas por padrão (confirmar com a CCIH)

- **C9:** as 7 respostas são obrigatórias por padrão (configurável, acima).
- **C11:** óbito, recusa e duplicado encerram a vigilância — inclusive quando
  relatados num retorno de 60/90 dias, e os retornos pendentes também ficam
  "Encerrado" (a análise deixava isso em aberto). "Número incorreto" **não**
  encerra (dá para corrigir o número e ligar de novo). O cadastro duplicado
  continua contando no denominador dos indicadores até ser excluído.
- **C10:** o marco é o "Ligar a partir de" que a ficha já mostra (cirurgia +
  30/60/90). A análise propunha data + 29 (cirurgia como dia 1), mas isso
  mudaria a contagem da janela, que o item C14 manda não mudar sem a CCIH.
  Um segundo questionário sobrescreve o primeiro (há um só conjunto de
  respostas): uma queixa do 10º dia some se o do 31º vier sem queixas — a
  ficha avisa o contato antecipado e o alerta antecipado vale até lá.
- **C12:** além da faixa de ano da decisão 6, contato, tentativas, retornos e
  diagnóstico precisam estar entre a data da cirurgia e hoje (uma data no
  futuro, com o C10, encerraria a vigilância sem ninguém ter ligado). A data
  da cirurgia aceita até o fim do ano que vem (cirurgia marcada para
  janeiro); a CCIH pode preferir "até hoje".
- **C6:** os sinais de 60/90 dias valem também para cirurgia sem prótese
  marcada (decisão 2). Um retorno registrado de novo com "Não" substitui o
  "Sim" anterior.
- **C7:** retorno com sinais sem resposta grava "não perguntado" (antes,
  "Não"); a pergunta não ficou obrigatória.

## 6. Testes de caracterização

C1/C4, C6, C10 e C11 mudam 168 casos do golden (55 de `enf_alerta` e 113 de
`enfermagem`); cada um está em `tests/caracterizacao/excecoes.json` com a
saída nova, o tipo (`bug_corrigido` ou `mudanca_de_regra`) e a âncora do item.
O golden não foi regenerado. `php tests/caracterizacao/verificar.php` passa
nos 7 alvos.

## 7. O que fica para depois

- Porte para o TypeScript quando a tela migrar, com as mesmas regras,
  mensagens e as saídas de `excecoes.json`.
- **C5** (mês 13/0 no relatório, "corrigir só no TS"): os 6 casos
  `enf_indicadores/2027-00@*` já têm exceção aqui (ganharam a contagem
  "encerrado" no PHP); `enf_indicadores/2027-13` não mudou. Quem registrar a
  exceção do C5 precisa decidir a saída única desses ids (cada id aceita uma
  exceção só).
- Casos novos no golden (retorno de 60 "não atendeu", contato antecipado,
  "encerrado", sinais de 60/90) entram na próxima regeneração aprovada do
  alvo `enfermagem` (por exemplo, a do PHP 8.4).
- **C14** e o prazo de 30/90 dias (prótese × categoria do procedimento): a
  CCIH confere na nota técnica vigente da ANVISA.
