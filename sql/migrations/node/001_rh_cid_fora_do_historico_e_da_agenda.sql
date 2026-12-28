-- ============================================================================
--  001 (migração do D, RH parte a): o CID fora do histórico e da agenda
--
--  Revisão 1 da etapa 6a, achado seg1-02 (webapp/docs/porte-rh.md XR29 e
--  PDR12). O PHP copia o CID do atestado, dado de saúde, para dois textos
--  que outras pessoas leem:
--    - rh_employee_records.description (record_type 'afastamento'):
--      "Afastado por atestado médico de N dia(s) (CID X). Retorno previsto: d/m/Y."
--      — o histórico da ficha e a impressão, que quem tem só employees.view vê;
--    - rh_schedules.description (título "Retorno de afastamento"):
--      "Fim previsto do atestado médico (N dia(s)) — CID X" — a agenda.
--  O app novo nunca grava o CID nesses textos (XR2/XR4) e corta o trecho ao
--  ler (porte-rh.md XR29); esta migração apaga o que o PHP gravou, para que
--  nenhuma tela futura (a agenda é da parte b) nem um relatório o mostre.
--
--  É do D porque o PHP não deve aplicá-la: o PHP de produção continua
--  gravando o CID até o D, e uma limpeza antes do D seria refeita pelo
--  próprio PHP no atestado seguinte. Desde a etapa 11 está em
--  sql/migrations/node/, a pasta das migrações do D: o PHP não a enxerga
--  (nem o migrate.php, nem a tela de Atualizações dele) e o executor do Node
--  (sudo unificar-migrar --aplicar, conta de DDL) a aplica no dia da virada,
--  depois que o PHP para de gravar (passo 10 do runbook, webapp/docs/virada.md;
--  migracao-total.md §8.11), com o tempo medido no ensaio (virada.md, tabela
--  das migrações do D).
--
--  Idempotente: a segunda execução não acha mais o padrão. Só troca a parte
--  do CID; a frase, os dias e a data de retorno (estatística, PDR11) ficam.
--  Não depende do texto do CID: o corte vai do " (CID " ao último
--  "). Retorno previsto: dd/mm/aaaa." da frase (o CID pode ter parênteses
--  ou quebra de linha, daí o (?s)).
-- ============================================================================
UPDATE rh_employee_records
   SET description = REGEXP_REPLACE(
         description,
         '(?s)^(Afastado por atestado médico de [0-9]+ dia[(]s[)]) [(]CID .*[)]([.] Retorno previsto: [0-9]{2}/[0-9]{2}/[0-9]{4}[.])$',
         '\\1\\2')
 WHERE record_type = 'afastamento'
   AND description LIKE 'Afastado por atestado médico de % dia(s) (CID %';

UPDATE rh_schedules
   SET description = REGEXP_REPLACE(
         description,
         '(?s)^(Fim previsto do atestado médico [(][0-9]+ dia[(]s[)][)]) — CID .*$',
         '\\1')
 WHERE title = 'Retorno de afastamento'
   AND description LIKE 'Fim previsto do atestado médico (% dia(s)) — CID %';
