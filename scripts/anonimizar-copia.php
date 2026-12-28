<?php
/**
 * Anonimiza uma CÓPIA da produção para o ambiente de testes.
 *
 * O padrão do ambiente de testes é o banco com dados fictícios
 * (scripts/ambiente-testes.php). Este script é a opção para quem preferir
 * testar com a ESTRUTURA real (setores, documentos, equipamentos, layouts,
 * planos, grupos e permissões). Ele troca por fictício todo dado pessoal,
 * apaga o que não serve a teste nenhum (auditoria, logs, sessões, tokens,
 * filas de e-mail, chat, canal de denúncias) e redefine as senhas para a
 * senha de teste.
 *
 * O HISTÓRICO PESSOAL SAI INTEIRO (TRATAMENTOS historico_pessoal). Três
 * verificações independentes reprovaram a versão que deslocava as datas de
 * cada pessoa para trás: a própria cópia sempre guardou um jeito de refazer o
 * deslocamento (a agenda sem funcionário, as turmas de treinamento, o dia da
 * semana, a virada do mês da escala, a criação da conta, a ordem dos ids, o
 * rastro dos atestados...) e, com ele, as datas verdadeiras de vacinas,
 * afastamentos e férias. Remendar caminho por caminho não converge. Agora
 * nenhuma data de evento de uma pessoa fica na cópia: vacinas e sorologias,
 * atestados e o rastro deles, férias, escalas, agenda, vencimentos,
 * treinamentos, registros e documentos da ficha, dependentes, pedidos,
 * candidatos, a Minha Área de cada um e a Busca Fonada (paciente e desfecho
 * de infecção) são apagados. Os testes dessas telas usam o banco fictício.
 *
 * TODA coluna de data de toda tabela que fica tem uma classe (DATAS e
 * classe_da_data()): 'ficha' (as datas da ficha do funcionário, sorteadas de
 * novo, uma a uma, sem relação com a original), 'nula' (afastamento e
 * retorno), 'institucional' (as datas planejadas e de vida de documentos,
 * planos, equipamentos, comunicados e pesquisas: validade, próxima revisão,
 * prazo, aquisição...), 'mes' (o dia em que alguém FEZ o trabalho — abriu,
 * atendeu ou fechou o chamado, limpou, alterou ou aprovou o documento,
 * concluiu a ação, o item ou o cartão — vira o 1º dia do mês) ou,
 * por padrão, 'neutra': o dia da anonimização (00:00:00), igual em todas as
 * linhas de todas as tabelas — created_at, updated_at, granted_at, added_at,
 * joined_at, último acesso... (a conta "nascia" no dia da admissão; um
 * cadastro em lote ou o ON UPDATE disparado pelas trocas daqui entregariam o
 * resto). Coluna nova cai sozinha em 'neutra'. A troca das neutras é o
 * ÚLTIMO UPDATE de cada tabela e cita todas elas: nenhum ON UPDATE grava a
 * hora de agora depois dela.
 *
 * Os funcionários ganham NÚMERO INTERNO novo (permutação sorteada, não
 * gravada): quem conhece o id de alguém na produção abre na cópia outra
 * pessoa, que é fictícia. O CPF fictício sai do número novo. Cargo + setor +
 * conselho (sigla) são embaralhados juntos entre os funcionários; o número e
 * a validade do conselho seguem a sigla nova (quem ficou sem sigla fica sem
 * número). O vínculo conta ↔ funcionário é embaralhado. As contas mantêm o
 * número, mas nome, login, e-mail e datas são fictícios ou neutros.
 * Os sorteios usam random_int e não ficam gravados em lugar nenhum.
 *
 * A PESSOA SAI DO TRABALHO (TRATAMENTOS trabalho). Uma quarta verificação
 * independente achou a conta do técnico (o número é o da produção; a
 * especialidade fica) nos chamados que ele atendeu, com o dia e a hora: os
 * dias trabalhados davam a escala 12x36 e os buracos nela, as férias e o
 * atestado. Agora toda coluna de conta de um registro de trabalho (quem
 * abriu, atendeu ou registrou o chamado, limpou, inspecionou, criou, aprovou
 * ou alterou o documento, lançou o indicador, escreveu o plano, o cartão ou
 * o comunicado) vira NULL (regra 'conta_do_trabalho'), e o dia em que o
 * trabalho foi feito vira o 1º dia do mês (classe 'mes'), também no número
 * do chamado, que trazia o dia (OS-AAAAMMDD-XXXX): sem isso, quem sabe que
 * fulano é o único técnico de equipamentos médicos refazia a escala dele
 * pelos chamados desses equipamentos, mesmo sem a conta. As conversas
 * diretas do chat saem (o par de contas). Ficam só as contas que dizem o
 * papel ou dão acesso (CONTAS_QUE_FICAM: grupos, permissões, setores,
 * membros de canal, equipe e quadro, o técnico de cada especialidade, o
 * responsável pelo indicador, o dono do plano, do quadro e do diagrama, quem
 * criou um tema, um layout ou um canal); uma coluna de conta nova, fora das
 * duas listas, faz o script recusar.
 *
 * O LIMITE, dito às claras (o guia repete, e o dono decide se aceita): fica
 * o PAPEL de cada conta (grupos, permissões, setores de documentos, as
 * contas de CONTAS_QUE_FICAM), o MÊS de cada trabalho (quantos chamados de
 * equipamentos médicos houve em julho: a queda num mês sugere que o único
 * técnico se ausentou nele, sem dizer quando nem por quê), as datas
 * planejadas (uma próxima revisão ou manutenção calculada da última ainda
 * entrega o dia daquela) e o texto livre institucional, listado em
 * REVISAR_A_MAO (toda coluna "manter" que alguém digita: a TI revisa antes de
 * liberar). A cópia continua sendo tratada como dado pessoal: banco só para a
 * TI, testadores só pela tela.
 *
 * NUNCA rode na produção. As recusas existem para isso:
 *   - o banco não pode ser o do config.php (o do portal);
 *   - o banco precisa ter sido MARCADO à mão como cópia, depois de restaurado:
 *
 *       INSERT INTO settings (setting_key, setting_value)
 *       VALUES ('ambiente.copia_anonimizavel', '<nome do banco da cópia>');
 *
 *     O valor tem de ser o nome do próprio banco: uma marca que veio dentro de
 *     um dump restaurado com outro nome não vale.
 *
 * Restaure e anonimize numa instância DESCARTÁVEL do MariaDB (a máquina da
 * TI ou um contêiner), nunca no servidor de testes: o redo log do InnoDB
 * guarda os valores originais por semanas, mesmo depois do DROP DATABASE.
 * Leve ao servidor de testes só o dump do banco já anonimizado (o guia,
 * §4.3, tem o passo a passo).
 *
 * Uso:
 *   php scripts/anonimizar-copia.php <banco-copia>            prévia: só contagens
 *   php scripts/anonimizar-copia.php <banco-copia> --aplicar  anonimiza (uma transação por tabela)
 *   php scripts/anonimizar-copia.php --catalogo               a lista de colunas (JSON), sem banco
 *
 *   --esvaziar-desconhecidas   com --aplicar: apaga as linhas das tabelas que
 *                              não estão no catálogo abaixo (sem a opção, uma
 *                              tabela desconhecida faz o --aplicar recusar).
 *
 * Se o --aplicar parar no meio, rodar de novo termina o serviço (o script
 * pode ser repetido; os sorteios saem de novo).
 *
 * A prévia e o resultado mostram só nomes de tabela/coluna e contagens —
 * nenhum valor. Coluna de texto que o catálogo não conhece numa tabela
 * conhecida faz o script recusar: o catálogo tem de ser atualizado junto com
 * o código (é o que o teste tests/ambiente/testar.php confere).
 *
 * Arquivos: o banco guarda só o caminho; este script troca os caminhos de
 * anexos pessoais por NULL (ou 'anonimizado/arquivo-removido'). NÃO copie as
 * pastas uploads/ e storage/ da produção para o servidor de testes (o guia do
 * ambiente diz o que pode ir: no máximo uploads/layouts e a logo).
 *
 * Conexão: DB_HOST (padrão: socket local), DB_PORT, DB_USER (padrão root),
 * DB_PASS — as mesmas do banco-local.php.
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';

// ---------------------------------------------------------------------------
// O catálogo: TODA coluna de texto de TODA tabela do sistema
// (sql/schema.sql, sql/modules/*.sql e sql/migrations/*.sql; o app novo em
// webapp/ usa estas mesmas tabelas e só cria a visão unificar_webapp_contas,
// que não guarda dado). ENUM/SET não entram: só aceitam os valores fixos do
// esquema. Além do texto, as regras pegam datas de nascimento, salário e o id
// do Moodle.
//
// Cada tabela é:
//   'apagar'  => motivo          — todas as linhas saem (log, fila, sessão...)
//   'regras'  => [coluna => regra] — o valor é trocado por fictício
//   'manter'  => [coluna => motivo] — fica como está (estrutura ou dado
//                institucional, não pessoal)
// ---------------------------------------------------------------------------

const ESTR = 'estrutura/configuração do sistema';
const INST = 'dado institucional, não pessoal';
const COD  = 'código, situação ou rótulo gravado pelo sistema';
const HASH = 'resumo (hash) que não revela o conteúdo';

const REGRAS = [
    'nome'                  => "nome trocado por 'Pessoa Fictícia <id>'",
    'nome_funcionario'      => "'Funcionário Fictício <número novo>' (os funcionários ganham número interno novo, sorteado)",
    'nome_medico'           => "'Médico Fictício <id>' (a Busca Fonada é apagada: a lista de médicos fica só com nomes fictícios)",
    'cpf_funcionario'       => 'CPF fictício válido 000.XXX.XXX-XX, gerado do número interno NOVO (sorteado), a partir de 000.000.1XX, longe do 000.000.0XX dos dados semeados (o padrão 000.000.0XX só tem 99 números)',
    'login'                 => "conta de funcionário com login = CPF: o CPF fictício novo; administrador: 'admin' / 'admin<id>'; do Moodle: 'moodle<id>'; outras: 'usuario<id>'",
    'email'                 => "'<prefixo><id>@teste.invalid' (domínio que não existe: nada é entregue)",
    'telefone'              => "'(00) 90000-<id>'",
    'texto'                 => "'[removido na anonimização]'",
    'texto_curto'           => "rótulo genérico ('Registro anonimizado <id>')",
    'html'                  => "'<p>[conteúdo removido na anonimização]</p>'",
    'nulo'                  => 'NULL (vazio em coluna obrigatória)',
    'arquivo'               => "NULL, ou 'anonimizado/arquivo-removido' em coluna obrigatória",
    'arquivo_nome'          => "'arquivo-removido'",
    'token'                 => 'novo valor aleatório (os links e QR da produção deixam de valer)',
    'ip'                    => "NULL, ou '0.0.0.0' em coluna obrigatória",
    'senha'                 => 'hash da senha de teste (contas sem senha do portal continuam sem)',
    'segredo'               => 'NULL (segredo do 2FA: a conta fica sem 2FA)',
    'registro'              => "'REG-FICT-<id>' (número de conselho / CREA); no funcionário, só para quem ficou com sigla de conselho depois do embaralhamento",
    'endereco'              => "'Rua Fictícia'",
    'numero'                => "'<id>'",
    'bairro'                => "'Bairro Fictício'",
    'cidade'                => "'Cidade Fictícia'",
    'uf'                    => "'SP'",
    'cep'                   => "'00000-000'",
    'id_moodle'             => '900000 + id (continua "conta do Moodle", sem apontar para ninguém de lá)',
    'json_lista_vazia'      => "'[]' (JSON com observações livres)",
    'diagrama_vazio'        => 'diagrama vazio (os nós de um organograma têm nomes de pessoas)',
    'canal_nome'            => "'Canal <id>'; o canal geral vira 'Geral' (as conversas diretas saem: TRATAMENTOS conversas_diretas)",
    'canal_slug'            => "'canal-<id>'; 'geral' fica (é o canal padrão em chat_settings)",
    'equipe_nome'           => "'Equipe <id>'",
    'equipe_slug'           => "'equipe-<id>'",
    'conta_do_trabalho'     => 'NULL: quem fez o trabalho (abriu, atendeu ou registrou o chamado, limpou, inspecionou, criou, aprovou ou alterou o documento, lançou o indicador, escreveu o plano, o cartão, o comentário ou o comunicado) sai; o trabalho fica, sem a conta (a conta com a data do trabalho refazia a escala da pessoa e os buracos nela: férias e atestados)',
    'os_numero'             => "'OS-<id com 6 dígitos>' (o número que o sistema gera traz o dia em que o chamado foi aberto: OS-AAAAMMDD-XXXX)",
    'config'                => 'só ficam as chaves EXATAS de configuração conhecidas, sem segredo e sem texto livre (lista CONFIG_MANTER); o resto sai e o sistema volta ao padrão',
];

/** Motivo comum das tabelas de histórico pessoal que saem inteiras (TRATAMENTOS historico_pessoal). */
const HIST = 'histórico de uma pessoa, com datas de eventos dela: sai inteiro (deslocar as datas foi reprovado três vezes: a cópia sempre guardava como refazer o deslocamento); os testes desta tela usam o banco fictício';

/**
 * As classes das colunas de data (TODA coluna de data de toda tabela que
 * fica cai numa delas — as que não estão aqui são 'neutra'):
 *   'ficha'         — sorteada de novo, linha a linha, sem relação com a original (só a ficha do funcionário)
 *   'nula'          — vira NULL
 *   'institucional' — fica como está: datas planejadas e de vida de documentos, planos, equipamentos, comunicados e pesquisas
 *   'mes'           — o 1º dia do mês: o dia em que alguém fez o trabalho (chamado, limpeza, documento, ação, item, cartão)
 *   'neutra'        — o dia da anonimização (00:00:00), igual em todas as linhas de todas as tabelas (NULL continua NULL)
 */
const CLASSES_DATA = [
    'ficha'         => 'sorteada de novo, uma a uma, sem relação com a original (nascimento entre 1960 e 2002; admissão depois dos 18 anos e até 30 dias atrás; desligamento depois da admissão; ASO admissional = admissão; próximo ASO e validade do conselho no próximo ano e meio)',
    'nula'          => 'vira NULL (o funcionário afastado volta a "ativo": o afastamento é dado de saúde)',
    'institucional' => 'fica como está: data planejada ou de vida de um documento, plano, equipamento, comunicado ou pesquisa (validade, próxima revisão, prazo, início e fim, aquisição) — nenhuma é o dia em que uma pessoa fez alguma coisa',
    'mes'           => 'o 1º dia do mês, 00:00:00 (NULL continua NULL): o dia e a hora em que alguém FEZ o trabalho (abriu, atendeu ou fechou o chamado, limpou, alterou ou aprovou o documento, concluiu a ação, o item ou o cartão) saem e o mês fica. Com o dia, quem sabe que fulano é o único no papel (o técnico de equipamentos médicos, a limpeza de um setor) refazia a escala dele e os buracos nela pelos registros desse trabalho, mesmo sem a conta',
    'neutra'        => 'o dia da anonimização (00:00:00), igual em todas as linhas de todas as tabelas; NULL continua NULL. É o padrão: coluna de data que não está em DATAS (inclusive uma coluna nova) é neutra',
];
const DATAS = [
    'rh_employees' => ['birth_date' => 'ficha', 'admission_date' => 'ficha', 'termination_date' => 'ficha', 'council_expiry' => 'ficha',
                       'aso_admissional_date' => 'ficha', 'aso_next_date' => 'ficha', 'leave_date' => 'nula', 'return_date' => 'nula'],
    'doc_documents' => ['approved_at' => 'mes', 'expiration_date' => 'institucional', 'last_reviewed_at' => 'mes',
                        'next_review_date' => 'institucional', 'ack_reset_at' => 'mes'],
    'doc_document_versions'      => ['expiration_date' => 'institucional'],
    'doc_document_history'       => ['created_at' => 'mes'],
    'doc_indicator_actions'      => ['due_date' => 'institucional', 'completed_at' => 'mes', 'verified_at' => 'mes'],
    'doc_indicator_data'         => ['reference_date' => 'institucional'],
    'man_equipment'              => ['acquisition_date' => 'institucional', 'installation_date' => 'institucional', 'deactivation_date' => 'institucional'],
    'man_equipment_calibrations' => ['calibration_date' => 'institucional', 'next_date' => 'institucional'],
    'man_maintenance_plans'      => ['last_executed' => 'mes', 'next_date' => 'institucional'],
    'man_service_orders'         => ['created_at' => 'mes', 'scheduled_date' => 'mes', 'started_at' => 'mes',
                                     'completed_at' => 'mes', 'downtime_start' => 'mes', 'downtime_end' => 'mes'],
    'man_os_history'             => ['created_at' => 'mes'],
    'man_cleaning_executions'    => ['executed_at' => 'mes'],
    'plan_plans'                 => ['start_date' => 'institucional', 'end_date' => 'institucional'],
    'plan_plan_items'            => ['start_date' => 'institucional', 'due_date' => 'institucional', 'completed_at' => 'mes'],
    'plan_boards'                => ['sprint_start' => 'institucional', 'archived_at' => 'mes'],
    'plan_board_cards'           => ['due_date' => 'institucional', 'completed_at' => 'mes'],
    'rh_announcements'           => ['published_at' => 'institucional', 'expires_at' => 'institucional', 'emailed_at' => 'institucional', 'notified_at' => 'institucional'],
    'rh_surveys'                 => ['starts_at' => 'institucional', 'ends_at' => 'institucional', 'emailed_at' => 'institucional', 'notified_at' => 'institucional'],
    'schema_migrations'          => ['applied_at' => 'institucional'],
];

/** O que o script faz além das regras por coluna. */
const TRATAMENTOS = [
    'historico_pessoal'     => 'o histórico de cada pessoa sai inteiro (tabelas com o motivo "histórico de uma pessoa" no catálogo): vacinas e sorologias, pedidos de vacina, atestados e o rastro deles (registros da ficha, agenda, documentos da ficha), férias, escalas, agenda do RH, vencimentos e o histórico de renovação, treinamentos, dependentes, solicitações, integração, leituras de comunicados, respostas de pesquisa, candidatos, ciência de documentos, a Minha Área (eventos, notas, tarefas, solicitações, respostas de formulário) e a Busca Fonada (cirurgias e tentativas de contato). Nenhuma data de evento de uma pessoa fica na cópia',
    'datas'                 => 'toda coluna de data de toda tabela que fica tem uma classe (DATAS): ficha (sorteada de novo), nula, institucional (datas planejadas e de vida), mes (o dia em que alguém fez o trabalho vira o 1º dia do mês) ou — o padrão — neutra (o dia da anonimização, igual em todas as linhas de todas as tabelas). A troca das neutras e dos meses é o último UPDATE de cada tabela e cita todas as colunas com ON UPDATE: nenhum ON UPDATE grava a hora de agora depois',
    'trabalho'              => 'a pessoa sai do trabalho: toda coluna de conta de um registro de trabalho vira NULL (regra conta_do_trabalho: chamados, histórico e anexos dos chamados, limpezas, inspeções, movimentos de estoque, calibrações, documentos, versões e histórico dos documentos, lançamentos, ações e importações dos indicadores, planos, itens, cartões e comentários, comunicados e pesquisas), o dia do trabalho vira o 1º dia do mês (classe mes) e o número do chamado perde o dia (regra os_numero). Ficam só as contas que dizem o papel ou dão acesso (CONTAS_QUE_FICAM); uma coluna de conta nova fora das duas listas faz o script recusar',
    'conversas_diretas'     => 'as conversas diretas do chat saem, com os membros e os favoritos delas: o par de contas dizia quem conversa com quem (as mensagens já saíam)',
    'funcionarios'          => 'número interno novo (permutação sorteada, não gravada; o CPF fictício e o nome saem do número novo); as datas da ficha sorteadas de novo, uma a uma; afastamento e retorno vazios e "afastado" vira "ativo"; cargo + setor + sigla do conselho embaralhados juntos, gênero e contrato embaralhados; número e validade do conselho seguem a sigla nova (sem sigla, sem número); "quem cadastrou" vira a conta da própria pessoa ou vazio',
    'embaralhar_contas'     => 'o vínculo conta ↔ funcionário é embaralhado (as permissões e os setores de documentos de uma conta revelam o papel da pessoa, então a ficha ligada a ela passa a ser outra) e o perfil da conta acompanha o setor da ficha nova',
    'contas'                => 'as contas mantêm o número interno (é o mesmo da produção: por isso nenhum registro de trabalho fica com a conta, e a ficha ligada é outra, fictícia); nome, login, e-mail, telefone, cargo/setor digitados, 2FA e senha são trocados; criação, alteração, troca de senha e último acesso viram o dia da anonimização',
    'limite'                => 'fica o PAPEL de cada conta (grupos, permissões, setores de documentos, membros de canal, equipe e quadro, o técnico de cada especialidade, o responsável pelo indicador, o dono do plano, do quadro e do diagrama), o MÊS de cada trabalho (a queda dos chamados de um papel com uma pessoa só num mês sugere que ela se ausentou nele, sem dizer quando nem por quê), as datas planejadas (uma próxima revisão ou manutenção calculada da última entrega o dia daquela) e o texto livre institucional da lista "revise à mão". A cópia continua sendo tratada como dado pessoal: banco só para a TI, testadores só pela tela',
];

/**
 * Descrições da lista "revise à mão". A LISTA em si é calculada do catálogo
 * (revisar_a_mao()): TODA coluna "manter" de texto que alguém digita na tela
 * — tudo o que não é estrutura (ESTR), código do sistema (COD) ou resumo
 * (HASH). Uma coluna "manter" nova entra sozinha. A prévia e o resultado
 * listam cada uma com quantas linhas têm texto: a TI revisa à mão antes de
 * liberar a cópia para os testadores.
 */
const REVISAR_DESCRICOES = [
    'doc_documents.title'              => 'título do documento (pode citar paciente ou funcionário)',
    'intra_layouts.header_html'        => 'cabeçalho do papel timbrado (pode citar o responsável técnico)',
    'intra_layouts.footer_html'        => 'rodapé do papel timbrado',
    'man_cleaning_schedules.instructions' => 'instruções de limpeza (podem citar paciente em isolamento)',
    'plan_board_columns.name'          => 'coluna do kanban (costuma ter o nome de quem faz)',
    'chat_custom_emojis.name'          => 'nome do emoji (pode ser o apelido de um colega)',
    'user_groups.description'          => 'descrição do grupo de permissões',
];

/**
 * As colunas de CONTA (o número de um usuário) que ficam nas tabelas que
 * ficam: só as que dizem o papel ou dão acesso, e nenhuma delas divide a
 * linha com o dia em que alguém fez um trabalho (o quadro arquivado guarda
 * só o mês). Toda outra coluna de conta de uma tabela que fica está nas
 * regras ('conta_do_trabalho': vira NULL). Uma coluna de conta que não está
 * em nenhuma das duas listas faz o script recusar (o inventário, logo
 * abaixo): coluna nova entra em uma delas, com motivo. "Coluna de conta" =
 * chave estrangeira para users ou man_technicians, ou nome com cara de conta
 * (eh_coluna_de_conta()).
 */
const CONTAS_QUE_FICAM = [
    'user_group_members.user_id'       => 'membro do grupo de permissões (papel)',
    'user_module_access.user_id'       => 'acesso ao módulo (papel)',
    'user_module_access.granted_by'    => 'quem deu o acesso (configuração; a data é neutra)',
    'permission_grants.granted_by'     => 'quem deu a permissão (configuração; a data é neutra)',
    'rh_user_profile.user_id'          => 'o vínculo conta ↔ funcionário (embaralhado: TRATAMENTOS embaralhar_contas)',
    'doc_user_sectors.user_id'         => 'setor de documentos da conta (papel)',
    'chat_channel_members.user_id'     => 'membro de canal (as conversas diretas saem: TRATAMENTOS conversas_diretas)',
    'chat_channel_favorites.user_id'   => 'canal favorito (as conversas diretas saem)',
    'chat_team_members.user_id'        => 'membro de equipe do chat (papel)',
    'chat_channels.created_by'         => 'quem criou o canal (dá a moderação do canal; a data é neutra)',
    'chat_channel_categories.created_by' => 'quem criou a categoria (configuração; a data é neutra)',
    'chat_custom_emojis.created_by'    => 'quem criou o emoji (configuração; a data é neutra)',
    'chat_teams.created_by'            => 'quem criou a equipe (configuração; a data é neutra)',
    'brand_themes.created_by'          => 'quem criou o tema (configuração; a data é neutra)',
    'intra_layouts.created_by'         => 'quem criou o papel timbrado (configuração; a data é neutra)',
    'intra_documents.created_by'       => 'autor do documento da Intranet (as datas da Intranet são neutras)',
    'intra_documents.updated_by'       => 'quem alterou por último o documento da Intranet (as datas são neutras)',
    'intra_document_versions.created_by' => 'autor da versão da Intranet (as datas são neutras)',
    'doc_system_settings.updated_by'   => 'quem mudou a configuração (a data é neutra)',
    'doc_indicators.responsible_user_id' => 'responsável pelo indicador (papel)',
    'doc_indicators.created_by'        => 'quem criou o indicador (configuração; a data é neutra)',
    'man_technicians.user_id'          => 'a conta do técnico de cada especialidade (papel; os chamados ficam sem a conta)',
    'meu_formularios.user_id'          => 'dono do formulário (dá o acesso a ele; a data é neutra)',
    'plan_plans.owner_id'              => 'dono do plano (papel: "meus planos"); as datas do plano são planejadas',
    'plan_boards.created_by'           => 'dono do quadro (dá o acesso ao quadro privado); as datas do quadro são planejadas ou do mês',
    'plan_board_members.user_id'       => 'membro do quadro (dá o acesso)',
    'plan_diagrams.created_by'         => 'dono do diagrama (dá o acesso ao diagrama privado; a data é neutra)',
    'plan_diagrams.updated_by'         => 'quem alterou o diagrama (a data é neutra)',
    'plan_diagram_versions.created_by' => 'autor da versão do diagrama (a data é neutra)',
    'plan_templates.created_by'        => 'quem criou o modelo (configuração; a data é neutra)',
    'rh_recruitment_jobs.created_by'   => 'quem abriu a vaga (configuração; a data é neutra)',
    'rh_rewards.created_by'            => 'quem cadastrou o brinde (configuração; a data é neutra)',
    'rh_employees.created_by'          => '"quem cadastrou" a ficha: vira a conta ligada à própria ficha agora, ou vazio (TRATAMENTOS funcionarios)',
];

const CATALOGO = [
    // ---- Núcleo -----------------------------------------------------------
    'audit_log'        => ['apagar' => 'auditoria: ids de pessoas, detalhes e IP'],
    'login_attempts'   => ['apagar' => 'tentativas de login: logins e IPs'],
    'password_resets'  => ['apagar' => 'tokens de redefinição de senha'],
    'notifications'    => ['apagar' => 'notificações com nomes e mensagens'],
    'mail_queue'       => ['apagar' => 'fila de e-mail: destinatários e corpo das mensagens'],
    'mail_tests'       => ['apagar' => 'testes de e-mail: destinatários, IP e conversa SMTP'],
    'ia_uso'           => ['apagar' => 'uso do assistente por pessoa'],
    'users' => [
        'regras' => ['name' => 'nome', 'username' => 'login', 'email' => 'email', 'password_hash' => 'senha', 'avatar' => 'arquivo',
                     'phone' => 'telefone', 'two_factor_secret' => 'segredo', 'moodle_user_id' => 'id_moodle',
                     // cargo e setor digitados na conta: quase-identificadores (e a ficha do funcionário é embaralhada)
                     'job_title' => 'nulo', 'sector' => 'nulo'],
    ],
    'user_groups'         => ['manter' => ['name' => ESTR, 'description' => ESTR]],
    'user_group_members'  => ['manter' => []],
    'user_module_access'  => ['manter' => ['module_slug' => ESTR, 'role' => ESTR]],
    'permission_grants'   => ['manter' => ['module_slug' => ESTR, 'perm_key' => ESTR]],
    'modules'             => ['manter' => ['slug' => ESTR, 'name' => ESTR, 'label' => ESTR, 'icon' => ESTR, 'custom_icon' => ESTR]],
    'schema_migrations'   => ['manter' => ['filename' => ESTR, 'notes' => ESTR]],
    'settings'            => ['regras' => ['setting_value' => 'config'], 'manter' => ['setting_key' => ESTR]],
    'brand_themes'        => ['manter' => ['name' => INST, 'description' => INST, 'values_json' => ESTR]],
    'intra_layouts'       => ['manter' => ['name' => INST, 'description' => INST, 'page_size' => ESTR, 'header_html' => 'papel timbrado (institucional)',
        'footer_html' => 'papel timbrado (institucional)', 'cover_html' => 'modelo de capa (institucional)', 'custom_css' => ESTR, 'fonts' => ESTR,
        'font_sizes' => ESTR, 'default_font' => ESTR, 'default_font_size' => ESTR, 'logo_path' => 'logo do hospital (institucional)',
        'background_path' => 'fundo do papel timbrado (institucional)', 'cover_background_path' => 'fundo da capa (institucional)']],

    // ---- Chat ---------------------------------------------------------------
    'chat_messages'             => ['apagar' => 'mensagens do chat'],
    'chat_message_attachments'  => ['apagar' => 'anexos das mensagens'],
    'chat_message_reactions'    => ['apagar' => 'reações às mensagens apagadas'],
    'chat_mentions'             => ['apagar' => 'menções nas mensagens apagadas'],
    'chat_bookmarks'            => ['apagar' => 'favoritos de mensagens apagadas'],
    'chat_polls'                => ['apagar' => 'enquetes (perguntas livres)'],
    'chat_poll_options'         => ['apagar' => 'opções das enquetes apagadas'],
    'chat_poll_votes'           => ['apagar' => 'votos por pessoa'],
    'chat_presence'             => ['apagar' => 'status pessoal e último acesso'],
    'chat_export_logs'          => ['apagar' => 'exportações de conversas'],
    'chat_tasks'                => ['apagar' => 'recurso descontinuado (tarefas com texto livre)'],
    'chat_task_assignees'       => ['apagar' => 'recurso descontinuado'],
    'chat_task_comments'        => ['apagar' => 'recurso descontinuado (comentários)'],
    'chat_meetings'             => ['apagar' => 'recurso descontinuado (reuniões, links)'],
    'chat_meeting_participants' => ['apagar' => 'recurso descontinuado'],
    'chat_processes'            => ['apagar' => 'recurso descontinuado'],
    'chat_process_steps'        => ['apagar' => 'recurso descontinuado'],
    'chat_channels' => [
        'regras' => ['name' => 'canal_nome', 'slug' => 'canal_slug', 'description' => 'nulo', 'topic' => 'nulo'],
    ],
    'chat_channel_categories' => ['manter' => ['name' => 'categoria de canais (organização do hospital)']],
    'chat_channel_members'    => ['manter' => []],
    'chat_channel_favorites'  => ['manter' => []],
    'chat_team_members'       => ['manter' => []],
    'chat_custom_emojis'      => ['regras' => ['image_path' => 'arquivo'], 'manter' => ['name' => 'nome do emoji']],
    'chat_settings'           => ['regras' => ['value' => 'config'], 'manter' => ['key' => ESTR]],
    'chat_teams' => [
        'regras' => ['name' => 'equipe_nome', 'slug' => 'equipe_slug', 'description' => 'nulo'],
        'manter' => ['color' => ESTR],
    ],

    // ---- Documentos ---------------------------------------------------------
    'doc_documents' => [
        'regras' => ['responsible' => 'nome', 'observations' => 'texto', 'file_name' => 'arquivo_nome', 'file_path' => 'arquivo',
                     'content_html' => 'html', 'cover_html' => 'nulo', 'created_by' => 'conta_do_trabalho', 'approved_by' => 'conta_do_trabalho'],
        'manter' => ['title' => INST, 'document_code' => INST, 'category' => INST, 'issuing_body' => 'órgão emissor (institucional)',
                     'legal_basis' => INST, 'file_type' => COD, 'mime_type' => COD, 'font_family' => ESTR, 'font_size' => ESTR],
    ],
    'doc_document_versions' => [
        'regras' => ['file_name' => 'arquivo_nome', 'file_path' => 'arquivo', 'content_html' => 'html', 'cover_html' => 'nulo', 'notes' => 'texto',
                     'created_by' => 'conta_do_trabalho'],
        'manter' => ['file_type' => COD, 'mime_type' => COD, 'font_family' => ESTR, 'font_size' => ESTR],
    ],
    'doc_document_history' => [
        'regras' => ['details' => 'nulo', 'user_id' => 'conta_do_trabalho'],
        'manter' => ['event' => COD, 'from_status' => COD, 'to_status' => COD, 'summary' => COD],   // resumo gerado pelo sistema (nomes dos campos alterados)
    ],
    'doc_document_acknowledgments' => ['apagar' => 'ciência de documentos: quem leu o quê, quando e de que IP'],
    'doc_document_categories' => ['manter' => ['name' => INST, 'description' => INST, 'icon' => ESTR]],
    'doc_hospitals' => [
        'regras' => ['email' => 'email'],
        'manter' => ['name' => INST, 'cnpj' => 'CNPJ do hospital (pessoa jurídica)', 'address' => INST, 'phone' => 'telefone do hospital'],
    ],
    'doc_sectors' => ['manter' => ['name' => INST, 'code' => INST, 'description' => INST]],
    'doc_user_sectors' => ['manter' => []],
    'doc_system_settings' => ['regras' => ['setting_value' => 'config'], 'manter' => ['setting_key' => ESTR]],
    'doc_indicators' => ['manter' => ['name' => INST, 'unit' => INST, 'goal' => INST, 'variables' => INST, 'formula' => INST,
        'benchmark_source' => INST, 'accreditation' => INST, 'template_slug' => ESTR, 'category' => INST, 'description' => INST]],
    'doc_indicator_actions' => [
        'regras' => ['description' => 'texto', 'root_cause' => 'texto', 'verification' => 'texto', 'responsible' => 'nome', 'created_by' => 'conta_do_trabalho'],
        'manter' => ['title' => INST],
    ],
    'doc_indicator_data'        => ['regras' => ['observations' => 'texto', 'recorded_by' => 'conta_do_trabalho']],
    'doc_indicator_data_values' => ['manter' => []],
    'doc_indicator_imports'     => ['regras' => ['file_name' => 'arquivo_nome', 'error_log' => 'texto', 'imported_by' => 'conta_do_trabalho']],
    'doc_indicator_variables'   => ['manter' => ['code' => INST, 'label' => INST, 'unit' => INST]],

    // ---- Enfermagem / CCIH --------------------------------------------------
    // A Busca Fonada sai inteira: paciente, datas da cirurgia e desfecho de
    // infecção são dado de saúde, e o deslocamento das datas foi reprovado.
    'enf_cirurgias'     => ['apagar' => 'Busca Fonada: paciente, médico, datas e desfecho de infecção (dado de saúde): sai inteira; os testes da CCIH usam o banco fictício'],
    'enf_tentativas'    => ['apagar' => 'tentativas de contato das cirurgias apagadas'],
    'enf_medicos'       => ['regras' => ['nome' => 'nome_medico']],
    'enf_procedimentos' => ['manter' => ['nome' => 'catálogo de procedimentos da Busca Fonada']],

    // ---- Intranet -----------------------------------------------------------
    'intra_documents' => [
        'regras' => ['content_html' => 'html', 'cover_html' => 'nulo', 'public_token' => 'token'],
        'manter' => ['title' => INST, 'font_family' => ESTR, 'font_size' => ESTR],
    ],
    'intra_document_versions' => [
        'regras' => ['content_html' => 'html', 'cover_html' => 'nulo', 'note' => 'texto'],
        'manter' => ['title' => INST, 'font_family' => ESTR, 'font_size' => ESTR],
    ],

    // ---- Manutenção ---------------------------------------------------------
    'man_hospitals' => [
        'regras' => ['email' => 'email', 'contact_person' => 'nome'],
        'manter' => ['name' => INST, 'cnpj' => 'CNPJ (pessoa jurídica)', 'address' => INST, 'city' => INST, 'state' => INST, 'phone' => 'telefone do hospital'],
    ],
    'man_sectors'              => ['manter' => ['name' => INST, 'description' => INST]],
    'man_equipment_categories' => ['manter' => ['name' => INST, 'description' => INST]],
    'man_equipment' => [
        'regras' => ['qr_token' => 'token', 'deactivation_reason' => 'texto'],
        'manter' => ['code' => INST, 'asset_code' => INST, 'name' => INST, 'manufacturer' => INST, 'model' => INST,
                     'serial_number' => 'número de série do equipamento', 'description' => INST],
    ],
    'man_equipment_calibrations' => [
        'regras' => ['responsible_person' => 'nome', 'certificate_path' => 'arquivo', 'observations' => 'texto', 'created_by' => 'conta_do_trabalho'],
        'manter' => ['responsible_body' => 'empresa calibradora (pessoa jurídica)'],
    ],
    'man_maintenance_plans'  => ['manter' => ['title' => INST, 'description' => INST]],
    'man_os_checklists'      => ['manter' => ['title' => INST, 'items' => INST]],
    'man_service_orders' => [
        'regras' => ['description' => 'texto', 'solution' => 'texto', 'observation' => 'texto', 'photo_path' => 'arquivo',
                     'signature_data' => 'nulo', 'anonymous_token' => 'token', 'tracking_token' => 'token',
                     'title' => 'texto_curto',    // digitado por quem abre o chamado ("cadeira de rodas do paciente ...")
                     'assigned_to' => 'conta_do_trabalho', 'created_by' => 'conta_do_trabalho',
                     'os_number' => 'os_numero'], // OS-AAAAMMDD-XXXX: o dia em que o chamado foi aberto
        'manter' => ['checklist_checked' => COD],   // itens do checklist marcados
    ],
    'man_os_attachments' => ['regras' => ['file_path' => 'arquivo', 'file_name' => 'arquivo_nome', 'uploaded_by' => 'conta_do_trabalho'], 'manter' => ['type' => COD]],
    'man_os_history'     => ['regras' => ['user_name' => 'nome', 'details' => 'texto', 'user_id' => 'conta_do_trabalho'], 'manter' => ['action' => COD]],
    'man_os_parts'       => ['manter' => []],
    'man_parts'          => ['manter' => ['code' => INST, 'name' => INST, 'description' => INST, 'unit' => INST, 'supplier' => 'fornecedor (pessoa jurídica)', 'location' => INST]],
    'man_stock_movements' => ['regras' => ['reason' => 'texto', 'created_by' => 'conta_do_trabalho']],
    'man_technicians' => [
        'regras' => ['name' => 'nome', 'phone' => 'telefone', 'email' => 'email', 'crea' => 'registro'],
        'manter' => ['specialty' => INST],
    ],
    'man_qr_locations'   => ['regras' => ['token' => 'token'], 'manter' => ['name' => INST, 'description' => INST]],
    'man_cleaning_schedules'  => ['manter' => ['title' => INST, 'checklist_items' => INST, 'instructions' => INST]],
    'man_cleaning_executions' => [
        'regras' => ['executed_by_name' => 'nome', 'photo_path' => 'arquivo', 'signature_data' => 'nulo', 'observation' => 'texto',
                     'executed_by_user' => 'conta_do_trabalho'],
        'manter' => ['checked_items' => COD],   // índices dos itens do checklist marcados
    ],
    'man_inspection_routes'     => ['manter' => ['title' => INST, 'description' => INST, 'locations' => INST]],
    'man_inspection_executions' => [
        'regras' => ['executed_by_name' => 'nome', 'results' => 'json_lista_vazia', 'photo_path' => 'arquivo', 'observation' => 'texto',
                     'executed_by' => 'conta_do_trabalho'],
    ],

    // ---- Meu espaço ---------------------------------------------------------
    'meu_email_contas'         => ['apagar' => 'caixa de e-mail pessoal (o login é o e-mail da pessoa)'],
    'meu_eventos'              => ['apagar' => 'agenda pessoal: ' . HIST],
    'meu_notas'                => ['apagar' => 'notas pessoais (não servem a teste)'],
    'meu_tarefas'              => ['apagar' => 'tarefas pessoais: ' . HIST],
    'meu_solicitacoes'         => ['apagar' => 'solicitações entre pessoas: ' . HIST],
    'meu_formularios'          => ['regras' => ['descricao' => 'texto'], 'manter' => ['titulo' => 'nome do formulário']],
    'meu_formulario_campos'    => ['manter' => ['rotulo' => 'pergunta do formulário', 'opcoes' => 'opções da pergunta', 'ajuda' => 'texto de ajuda da pergunta']],
    'meu_formulario_respostas' => ['apagar' => 'respostas de cada pessoa aos formulários'],

    // ---- Planejamento -------------------------------------------------------
    'plan_plans'      => ['regras' => ['description' => 'texto', 'created_by' => 'conta_do_trabalho', 'updated_by' => 'conta_do_trabalho'],
                          'manter' => ['title' => INST, 'sector' => INST]],
    'plan_plan_items' => [
        'regras' => ['description' => 'texto', 'how_text' => 'texto', 'responsible_name' => 'nome', 'responsible_id' => 'conta_do_trabalho'],
        'manter' => ['title' => INST, 'where_text' => INST, 'indicator' => INST],
    ],
    'plan_boards'        => ['regras' => ['description' => 'texto'], 'manter' => ['name' => INST, 'labels' => ESTR]],
    'plan_board_columns' => ['manter' => ['name' => 'nome da coluna do kanban (digitado na tela)', 'color' => ESTR]],
    'plan_board_members' => ['manter' => []],
    'plan_board_cards' => [
        'regras' => ['description' => 'texto', 'checklist' => 'nulo', 'title' => 'texto_curto',   // título digitado ("ligar para ...")
                     'assignee_id' => 'conta_do_trabalho', 'created_by' => 'conta_do_trabalho'],
        'manter' => ['labels' => ESTR, 'color' => ESTR],
    ],
    'plan_card_comments'    => ['regras' => ['body' => 'texto', 'user_id' => 'conta_do_trabalho']],
    'plan_diagrams'         => ['regras' => ['description' => 'texto', 'data' => 'diagrama_vazio', 'thumbnail_svg' => 'nulo'], 'manter' => ['title' => INST]],
    'plan_diagram_versions' => ['regras' => ['data' => 'diagrama_vazio', 'note' => 'texto'], 'manter' => ['title' => INST]],
    'plan_templates'        => ['manter' => ['name' => ESTR, 'description' => ESTR, 'icon' => ESTR, 'data' => ESTR]],   // modelos do sistema

    // ---- RH -----------------------------------------------------------------
    'rh_complaints'         => ['apagar' => 'canal de denúncias: o conteúdo sai inteiro'],
    'rh_complaint_messages' => ['apagar' => 'canal de denúncias: o conteúdo sai inteiro'],
    'rh_public_submissions' => ['apagar' => 'envios públicos de currículo: IP e e-mail'],
    'rh_employees' => [
        'regras' => ['full_name' => 'nome_funcionario', 'cpf' => 'cpf_funcionario', 'phone' => 'telefone',
                     'email' => 'email', 'address_street' => 'endereco', 'address_number' => 'numero', 'address_complement' => 'nulo',
                     'address_neighborhood' => 'bairro', 'address_city' => 'cidade', 'address_state' => 'uf', 'address_zip' => 'cep',
                     'council_number' => 'registro', 'photo' => 'arquivo', 'notes' => 'texto'],
        'manter' => ['regional_council' => COD],   // sigla do conselho (COREN, CRM...): embaralhada junto com cargo e setor
    ],
    'rh_user_profile'          => ['manter' => []],
    'rh_employee_dependents'   => ['apagar' => 'dependentes: ' . HIST],
    'rh_employee_documents'    => ['apagar' => 'documentos da ficha (inclusive atestados): ' . HIST],
    'rh_employee_records'      => ['apagar' => 'registros da ficha (afastamento, retorno, promoção...): ' . HIST],
    'rh_employee_scores'       => ['apagar' => 'pontuações por pessoa (dado de RH; não servem a teste)'],
    'rh_employee_compliments'  => ['apagar' => 'elogios: quem elogiou, o quê e quando (dado de RH; não servem a teste)'],
    'rh_employee_vaccines' => ['apagar' => 'vacinas e sorologias (dado de saúde): ' . HIST],
    'rh_vaccines'          => ['manter' => ['key' => ESTR, 'name' => ESTR, 'target' => ESTR, 'schedule' => ESTR, 'dose_schedule_days' => ESTR,
        'dose_min_gap_days' => ESTR, 'dose_min_from_first_days' => ESTR, 'validity_rule' => ESTR, 'serology' => ESTR, 'notes' => ESTR, 'sources' => ESTR]],
    'rh_vaccine_requests'  => ['apagar' => 'pedidos de vacina: ' . HIST],
    'rh_medical_certificates' => ['apagar' => 'atestados: data, dias, CID e médico (dado de saúde; não servem a teste)'],
    'rh_salary_history'    => ['apagar' => 'histórico salarial (não serve a teste)'],
    'rh_warnings'          => ['apagar' => 'advertências: tipo e data (dado disciplinar; não servem a teste)'],
    'rh_digital_signatures' => ['apagar' => 'assinaturas de documentos pessoais: o que a pessoa assinou, quando, IP e navegador'],
    'rh_candidates'         => ['apagar' => 'candidatos (pessoas de fora do hospital) e as datas de cada etapa: ' . HIST],
    'rh_candidate_progress' => ['apagar' => 'etapas de cada candidato: ' . HIST],
    'rh_recruitment_jobs'   => ['manter' => ['title' => INST, 'description' => INST, 'requirements' => INST]],
    'rh_recruitment_steps'  => ['manter' => ['name' => INST, 'description' => INST]],
    'rh_departments'        => ['manter' => ['name' => INST, 'description' => INST]],
    'rh_job_positions'      => ['manter' => ['title' => INST, 'description' => INST]],
    'rh_announcements' => [
        'regras' => ['title' => 'texto_curto', 'summary' => 'texto', 'body' => 'texto', 'body_html' => 'html', 'image_path' => 'arquivo',
                     'attachment_path' => 'arquivo', 'attachment_name' => 'arquivo_nome', 'created_by' => 'conta_do_trabalho'],
    ],
    'rh_announcement_reads'   => ['apagar' => 'quem leu cada comunicado e quando'],
    'rh_expirations'          => ['apagar' => 'vencimentos (ASO, conselho, documentos) de cada pessoa: ' . HIST],
    'rh_expiration_history'   => ['apagar' => 'renovações dos vencimentos apagados'],
    // A tabela sai inteira, com todas as colunas — inclusive a vacation_id que a
    // migração do D 002 acrescenta (sql/migrations/node/, etapa 11): nada a
    // classificar nela, numa cópia de antes ou de depois do D.
    'rh_schedules'            => ['apagar' => 'agenda do RH (retorno de atestado, férias, vencimentos, turmas — a turma sem funcionário guardava a data verdadeira do treinamento de cada pessoa): ' . HIST],
    'rh_shifts'               => ['apagar' => 'escalas (a escala 12x36 e a virada do mês entregavam o setor e o deslocamento): ' . HIST],
    'rh_shift_templates'      => ['manter' => ['name' => ESTR, 'color' => ESTR]],
    'rh_vacations'            => ['apagar' => 'férias: ' . HIST],
    'rh_requests'             => ['apagar' => 'solicitações ao RH: ' . HIST],
    'rh_training_catalog'     => ['manter' => ['title' => INST, 'description' => INST, 'category' => INST]],
    'rh_training_records'     => ['apagar' => 'treinamentos feitos por cada pessoa: ' . HIST],
    'rh_onboarding_templates' => ['manter' => ['name' => INST]],
    'rh_onboarding_template_items' => ['manter' => ['title' => INST, 'description' => INST, 'responsible_role' => INST]],
    'rh_onboarding_progress'  => ['apagar' => 'integração de cada pessoa: ' . HIST],
    'rh_rewards'              => ['regras' => ['image_path' => 'arquivo'], 'manter' => ['name' => INST, 'description' => INST]],
    'rh_reward_redemptions'   => ['apagar' => 'resgates de brindes pagos com as pontuações apagadas'],
    'rh_surveys'              => ['regras' => ['created_by' => 'conta_do_trabalho'], 'manter' => ['title' => INST, 'description' => INST]],
    'rh_survey_questions'     => ['manter' => ['question' => 'pergunta da pesquisa', 'options' => 'opções da pergunta', 'help_text' => 'ajuda da pergunta']],
    'rh_survey_responses'     => ['apagar' => 'respostas de cada pessoa às pesquisas'],
    'rh_survey_participations' => ['apagar' => 'quem respondeu cada pesquisa e quando'],
];

/**
 * Chaves de configuração que ficam: só chaves EXATAS, tiradas do código
 * (Core\Settings::get/set e as listas de Core\Branding, Core\Cleanup,
 * Core\BackupRestore), sem segredo e sem texto livre. Todas as outras saem e
 * o sistema volta ao padrão de cada uma: e-mail (mail.*, inclusive os modelos
 * mail.layout.*), caixa IMAP, chave da API do assistente, os modelos de texto
 * livre (rh.birthdays.*, brand.login_message, brand.login_footer,
 * brand.home_title, brand.home_subtitle, brand.home_message, brand.custom_css)
 * e QUALQUER chave que esta lista não cite — também uma chave nova sob um
 * prefixo conhecido (backup.destino_senha, security.token_api...). 'padroes' é
 * só para chaves numeradas de nome fixo (a unidade N da identidade visual).
 */
const CONFIG_MANTER = [
    'settings' => [
        'chaves' => [
            // identidade visual (Core\Branding::DEFAULTS, sem os textos livres)
            'brand.name', 'brand.short_name', 'brand.logo', 'brand.logo_light', 'brand.favicon', 'brand.login_bg',
            'brand.primary', 'brand.accent', 'brand.topbar_style', 'brand.topbar_bg', 'brand.sidebar_bg', 'brand.sidebar_text',
            'brand.body_bg', 'brand.font', 'brand.radius', 'brand.density', 'brand.sidebar_width', 'brand.topbar_height',
            'brand.font_size', 'brand.shadow', 'brand.sidebar_mode', 'brand.success', 'brand.warning', 'brand.danger', 'brand.info',
            'brand.theme_mode', 'brand.theme_toggle', 'brand.dark_body_bg', 'brand.dark_sidebar_bg', 'brand.dark_primary',
            'brand.home_greeting', 'brand.home_layout', 'brand.home_columns', 'brand.home_show_desc', 'brand.home_show_icons',
            'brand.home_message_tone', 'brand.login_layout', 'brand.login_card_width', 'brand.preset', 'brand.theme_id',
            // backup agendado (sem destino nem senha: esses ficam no config/env)
            'backup.keep_daily', 'backup.keep_weekly', 'backup.keep_monthly', 'backup.max_mb', 'backup.schedule_enabled',
            'backup.schedule_files', 'backup.schedule_hour', 'backup.schedule_minute',
            // limpeza automática (Core\Cleanup::ALVOS)
            'cleanup.enabled', 'cleanup.last_run_at', 'cleanup.last_run_count', 'cleanup.audit_days', 'cleanup.notifications_days',
            'cleanup.mail_queue_days', 'cleanup.mail_tests_days', 'cleanup.login_attempts_days', 'cleanup.password_resets_days',
            'cleanup.doc_history_days', 'cleanup.logs_days', 'cleanup.backup_tmp_days',
            // demais ajustes de comportamento
            'chat.delete_window_seconds', 'chat.moderator_bypass_delete_window', 'cron.last_run_at', 'cron.sem_isolamento',
            'default_hospital_id', 'org_name', 'enf.questionario_exige_todas', 'enf.resultados_encerram', 'ia.modelo',
            'ia.teto_centavos', 'notifications.poll_active', 'notifications.poll_idle', 'security.force_https',
            'security.hsts_seconds', 'security.hsts_subdomains', 'security.session_epoch', 'seguranca.docroot',
            'restauracao.ambiente',
            // marcas do ambiente de testes (scripts/_ambiente.php)
            'ambiente.testes', 'ambiente.copia_anonimizavel', 'ambiente.anonimizado_em',
        ],
        'padroes' => ['/^brand\.unit\.\d+\.(name|short_name|logo|logo_light|favicon|primary|accent)$/'],
    ],
    'chat_settings'       => ['chaves' => ['max_upload_size', 'default_channel', 'delete_window_seconds', 'moderator_bypass'], 'padroes' => []],
    'doc_system_settings' => ['chaves' => [], 'padroes' => []],
];

const TIPOS_TEXTO = ['char', 'varchar', 'tinytext', 'text', 'mediumtext', 'longtext', 'json',
                     'tinyblob', 'blob', 'mediumblob', 'longblob', 'binary', 'varbinary'];
const TIPOS_DATA = ['date', 'datetime', 'timestamp', 'time', 'year'];

/**
 * Ordem: funcionários (número novo, datas sorteadas, embaralhados), depois o
 * vínculo conta ↔ funcionário (embaralhado), depois as contas (o login novo é
 * o CPF novo do funcionário ligado agora); o resto em ordem alfabética.
 */
const PRIMEIRAS = ['rh_employees', 'rh_user_profile', 'users'];

/** Sigla de conselho que conta como "tem conselho" (vazio e N/A não contam). */
const SEM_CONSELHO = ['', 'N/A', 'NA', '-'];

/**
 * A lista "revise à mão": TODA coluna "manter" de texto que alguém digita na
 * tela — tudo o que não é estrutura (ESTR), código do sistema (COD) ou resumo
 * (HASH). Coluna "manter" nova entra sozinha.
 * @return array<string,string> tabela.coluna => descrição
 */
function revisar_a_mao(): array
{
    $r = [];
    foreach (CATALOGO as $t => $def) {
        foreach ($def['manter'] ?? [] as $c => $motivo) {
            if (!in_array($motivo, [ESTR, COD, HASH], true)) {
                $r["{$t}.{$c}"] = REVISAR_DESCRICOES["{$t}.{$c}"] ?? $motivo;
            }
        }
    }
    ksort($r);
    return $r;
}

/**
 * Coluna de CONTA (o número de um usuário): inteira e com chave estrangeira
 * para users ou man_technicians, ou com nome de conta (user_id, *_user_id,
 * *_by, *_by_user, assigned_to, assignee_id, owner_id, responsible_id,
 * author_id, technician_id). employee_id não entra: as tabelas que ficam com
 * ele já fazem recusar (o histórico pessoal sai inteiro).
 */
function eh_coluna_de_conta(string $coluna, string $tipo, ?string $referencia): bool
{
    if (!in_array($tipo, ['int', 'bigint', 'smallint', 'mediumint', 'tinyint'], true) || $coluna === 'employee_id') {
        return false;
    }
    return in_array($referencia, ['users', 'man_technicians'], true)
        || preg_match('/(^|_)(user_id|user|by|by_user|assigned_to|assignee_id|owner_id|responsible_id|author_id|technician_id)$/', $coluna) === 1;
}

/** A classe de uma coluna de data de uma tabela que fica (DATAS; o padrão é 'neutra'). */
function classe_da_data(string $tabela, string $coluna): string
{
    return DATAS[$tabela][$coluna] ?? 'neutra';
}

// ---------------------------------------------------------------------------

$args = array_slice($argv, 1);
if ($args === ['--catalogo']) {
    echo json_encode(['regras' => REGRAS, 'tabelas' => CATALOGO, 'tratamentos' => TRATAMENTOS, 'revisar_a_mao' => revisar_a_mao(),
        'datas' => DATAS, 'classes_data' => CLASSES_DATA, 'contas_que_ficam' => CONTAS_QUE_FICAM, 'config_manter' => CONFIG_MANTER,
        'tipos_texto' => TIPOS_TEXTO, 'tipos_data' => TIPOS_DATA],
        JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), "\n";
    exit(0);
}

require dirname(__DIR__) . '/core/bootstrap.php';
require __DIR__ . '/_ambiente.php';
ini_set('display_errors', 'stderr');
ini_set('log_errors', '0');

$banco = '';
$aplicar = false;
$esvaziarDesconhecidas = false;
foreach ($args as $a) {
    if ($a === '--aplicar') {
        $aplicar = true;
    } elseif ($a === '--esvaziar-desconhecidas') {
        $esvaziarDesconhecidas = true;
    } elseif (str_starts_with($a, '--')) {
        fwrite(STDERR, "Opção desconhecida: {$a}\n");
        exit(2);
    } elseif ($banco === '') {
        $banco = $a;
    } else {
        fwrite(STDERR, "Só um banco por vez.\n");
        exit(2);
    }
}
if ($banco === '' || !amb_nome_valido($banco)) {
    fwrite(STDERR, "Uso: php scripts/anonimizar-copia.php <banco-copia> [--aplicar] [--esvaziar-desconhecidas]\n"
        . "     php scripts/anonimizar-copia.php --catalogo\n");
    exit(2);
}

function recusar(string $msg): never
{
    fwrite(STDERR, "Recusado, nada foi alterado: {$msg}\n");
    exit(1);
}

if (amb_e_banco_do_portal($banco)) {
    recusar("'{$banco}' é o banco configurado em config.php (o do portal). Este script só roda numa CÓPIA.");
}
$srv = amb_pdo();
if (!amb_banco_existe($srv, $banco)) {
    recusar("o banco '{$banco}' não existe.");
}
if (!amb_marcado_como_copia($srv, $banco)) {
    recusar("o banco '{$banco}' não está marcado como cópia. Depois de restaurar a cópia, marque-a (no banco da cópia):\n"
        . "  INSERT INTO settings (setting_key, setting_value) VALUES ('" . AMB_MARCA_COPIA . "', '{$banco}');");
}

$pdo = amb_pdo($banco);
amb_avisos_do_config();

// ---------------------------------------------------------------------------
// Inventário: o que o banco tem x o que o catálogo conhece
// ---------------------------------------------------------------------------

$st = $pdo->prepare("SELECT c.table_name, c.column_name, c.data_type, c.is_nullable, c.character_maximum_length, c.column_key,
                            c.column_default, c.extra
                       FROM information_schema.columns c
                       JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
                      WHERE c.table_schema = ? AND t.table_type = 'BASE TABLE'
                      ORDER BY c.table_name, c.ordinal_position");
$st->execute([$banco]);
$colunas = [];
foreach ($st->fetchAll() as $r) {
    $r = array_change_key_case($r, CASE_LOWER);
    $colunas[$r['table_name']][$r['column_name']] = $r;
}
// Para que tabela aponta cada chave estrangeira (a cópia pode não ter as chaves: aí vale o nome da coluna).
$st = $pdo->prepare('SELECT table_name, column_name, referenced_table_name FROM information_schema.key_column_usage
                      WHERE table_schema = ? AND referenced_table_name IS NOT NULL');
$st->execute([$banco]);
$referencias = [];
foreach ($st->fetchAll() as $r) {
    $r = array_change_key_case($r, CASE_LOWER);
    $referencias[$r['table_name']][$r['column_name']] = $r['referenced_table_name'];
}

$desconhecidas = [];       // tabelas fora do catálogo
$naoClassificadas = [];    // colunas de texto fora do catálogo, em tabela conhecida
$comFuncionario = [];      // tabelas que ficam com employee_id (o histórico pessoal sai inteiro)
$contasNaoClassificadas = [];   // colunas de conta fora das regras e de CONTAS_QUE_FICAM (TRATAMENTOS trabalho)
$classes = array_fill_keys(array_keys(CLASSES_DATA), 0);
foreach ($colunas as $tabela => $cols) {
    if (!isset(CATALOGO[$tabela])) {
        $desconhecidas[] = $tabela;
        continue;
    }
    $def = CATALOGO[$tabela];
    if (isset($def['apagar'])) {
        continue;
    }
    if (isset($cols['employee_id']) && $tabela !== 'rh_user_profile') {
        $comFuncionario[] = $tabela;
    }
    foreach ($cols as $col => $info) {
        if (in_array($info['data_type'], TIPOS_DATA, true)) {
            $classes[classe_da_data($tabela, $col)]++;
        }
        if (eh_coluna_de_conta($col, $info['data_type'], $referencias[$tabela][$col] ?? null)
            && !isset($def['regras'][$col]) && !isset(CONTAS_QUE_FICAM["{$tabela}.{$col}"])) {
            $contasNaoClassificadas[] = "{$tabela}.{$col}";
        }
        if (!in_array($info['data_type'], TIPOS_TEXTO, true)) {
            continue;
        }
        if (!isset($def['regras'][$col]) && !isset($def['manter'][$col])) {
            $naoClassificadas[] = "{$tabela}.{$col}";
        }
    }
}

/** Quantas linhas a tabela tem (0 se ela não existe nesta cópia). */
function contar(PDO $pdo, string $tabela, string $where = '1'): int
{
    global $colunas;
    if (!isset($colunas[$tabela])) {
        return 0;
    }
    return (int) $pdo->query("SELECT COUNT(*) FROM `{$tabela}` WHERE {$where}")->fetchColumn();
}

/** Linhas de uma tabela de configuração que saem (chave fora de CONFIG_MANTER: só chave exata ou padrão numerado). */
function config_sai(string $tabela, string $chave): bool
{
    $c = CONFIG_MANTER[$tabela] ?? ['chaves' => [], 'padroes' => []];
    if (in_array($chave, $c['chaves'], true)) {
        return false;
    }
    foreach ($c['padroes'] as $re) {
        if (preg_match($re, $chave)) {
            return false;
        }
    }
    return true;
}
function coluna_chave_config(string $tabela): string
{
    return $tabela === 'chat_settings' ? 'key' : 'setting_key';
}

// ---------------------------------------------------------------------------
// Prévia (sempre) — só contagens
// ---------------------------------------------------------------------------

$ordem = array_merge(array_values(array_filter(PRIMEIRAS, fn ($t) => isset($colunas[$t]))),
    array_values(array_filter(array_keys(CATALOGO), fn ($t) => isset($colunas[$t]) && !in_array($t, PRIMEIRAS, true))));
sort($desconhecidas);

echo ($aplicar ? 'ANONIMIZAR' : 'PRÉVIA (nada é gravado)') . " — banco {$banco}\n\n";
$totApagar = 0;
$totValores = 0;
foreach ($ordem as $tabela) {
    $def = CATALOGO[$tabela];
    $n = contar($pdo, $tabela);
    if (isset($def['apagar'])) {
        printf("  %-32s apagar %d linha(s)\n", $tabela, $n);
        $totApagar += $n;
        continue;
    }
    if (empty($def['regras'])) {
        continue;
    }
    $partes = [];
    foreach ($def['regras'] as $col => $regra) {
        if (!isset($colunas[$tabela][$col])) {
            $partes[] = "{$col}: não existe nesta cópia";
            continue;
        }
        if ($regra === 'config') {
            $k = coluna_chave_config($tabela);
            $sai = 0;
            foreach ($pdo->query("SELECT `{$k}` FROM `{$tabela}`")->fetchAll(PDO::FETCH_COLUMN) as $chave) {
                $sai += config_sai($tabela, (string) $chave) ? 1 : 0;
            }
            $partes[] = "{$sai} chave(s) saem";
            $totValores += $sai;
            continue;
        }
        $v = contar($pdo, $tabela, "`{$col}` IS NOT NULL AND `{$col}` <> ''");
        $totValores += $v;
        $partes[] = "{$col}: {$v}";
    }
    printf("  %-32s %d linha(s); trocar %s\n", $tabela, $n, implode(', ', $partes));
}
echo "\n  Total: {$totApagar} linha(s) a apagar; {$totValores} valor(es) a trocar por fictício.\n";

echo "\n  Quase-identificadores e datas (TRATAMENTOS):\n";
echo "    histórico pessoal: sai inteiro (as tabelas com \"apagar\" acima)\n";
printf("    datas das tabelas que ficam: %d coluna(s) — %d da ficha (sorteadas de novo), %d vazias, %d institucionais (ficam), "
    . "%d do trabalho feito (só o mês), %d neutras (o dia da anonimização, em todas as linhas)\n",
    array_sum($classes), $classes['ficha'], $classes['nula'], $classes['institucional'], $classes['mes'], $classes['neutra']);
$nContasTrabalho = 0;
foreach (CATALOGO as $t => $d) {
    foreach ($d['regras'] ?? [] as $c => $regra) {
        $nContasTrabalho += $regra === 'conta_do_trabalho' && isset($colunas[$t][$c]) ? 1 : 0;
    }
}
printf("    a pessoa sai do trabalho: %d coluna(s) de conta de registros de trabalho viram NULL; %d conversa(s) direta(s) do chat saem\n",
    $nContasTrabalho, contar($pdo, 'chat_channels', "`type` = 'direct'"));
printf("    %d funcionário(s): número interno novo (sorteado), datas da ficha sorteadas, cargo + setor + conselho, gênero e contrato "
    . "embaralhados; %d afastado(s) voltam a \"ativo\"\n", contar($pdo, 'rh_employees'), contar($pdo, 'rh_employees', "status = 'afastado'"));
printf("    vínculo conta ↔ funcionário embaralhado em %d conta(s)\n", contar($pdo, 'rh_user_profile', 'employee_id IS NOT NULL'));
echo "    LIMITE: " . TRATAMENTOS['limite'] . ".\n";
echo "\n  Texto livre que FICA na cópia — revise à mão antes de liberar (linhas com texto):\n";
foreach (revisar_a_mao() as $tc => $motivo) {
    [$t, $c] = explode('.', $tc);
    if (isset($colunas[$t][$c])) {
        printf("    %-40s %d — %s\n", $tc, contar($pdo, $t, "`{$c}` IS NOT NULL AND `{$c}` <> ''"), $motivo);
    }
}
if ($desconhecidas) {
    echo "\n  Tabelas fora do catálogo (" . count($desconhecidas) . "):\n";
    foreach ($desconhecidas as $t) {
        printf("    %-30s %d linha(s)%s\n", $t, contar($pdo, $t), $esvaziarDesconhecidas ? ' — serão esvaziadas' : '');
    }
}
if ($naoClassificadas) {
    echo "\n  Colunas de texto que o catálogo não conhece (" . count($naoClassificadas) . "): " . implode(', ', $naoClassificadas) . "\n";
}
if ($comFuncionario) {
    echo "\n  Tabelas que ficam e têm employee_id (" . count($comFuncionario) . "): " . implode(', ', $comFuncionario) . "\n";
}
if ($contasNaoClassificadas) {
    echo "\n  Colunas de conta que o catálogo não conhece (" . count($contasNaoClassificadas) . "): " . implode(', ', $contasNaoClassificadas) . "\n";
}

if ($naoClassificadas) {
    recusar("há colunas de texto fora do catálogo (acima). Classifique cada uma em CATALOGO, no próprio script, e rode de novo.");
}
if ($comFuncionario) {
    recusar("há tabelas que ficam e apontam para um funcionário (acima): o histórico pessoal sai inteiro. Classifique-as como 'apagar' em CATALOGO.");
}
if ($contasNaoClassificadas) {
    recusar("há colunas de conta fora do catálogo (acima): ponha cada uma nas regras ('conta_do_trabalho', se ela diz quem fez um trabalho) "
        . "ou em CONTAS_QUE_FICAM (só se diz o papel ou dá acesso e a linha não tem o dia de um trabalho), no próprio script, e rode de novo.");
}
if ($desconhecidas && !$esvaziarDesconhecidas && $aplicar) {
    recusar("há tabelas fora do catálogo (acima). Classifique-as em CATALOGO ou rode com --esvaziar-desconhecidas para apagar as linhas delas.");
}
if (!$aplicar) {
    echo "\nSomente leitura: nada foi gravado. Para anonimizar: php scripts/anonimizar-copia.php {$banco} --aplicar\n";
    exit(0);
}

// ---------------------------------------------------------------------------
// Aplicar — uma transação por tabela
// ---------------------------------------------------------------------------

$HASH_TESTE = password_hash(AMB_SENHA_TESTE, PASSWORD_BCRYPT, ['cost' => 12]);
// O dia da anonimização: o valor das colunas neutras e a marca
// ambiente.anonimizado_em — só o dia, sem a hora.
$HOJE = date('Y-m-d');
$NEUTRO = $HOJE . ' 00:00:00';
$pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
$pdo->exec("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO'");

/** Coluna numérica da chave primária (para gerar valores por linha), ou null. */
function chave_numerica(array $cols): ?string
{
    foreach ($cols as $c => $i) {
        if ($i['column_key'] === 'PRI' && in_array($i['data_type'], ['int', 'bigint', 'smallint', 'mediumint', 'tinyint'], true)) {
            return $c;
        }
    }
    return null;
}

/** Expressão SQL da regra (as regras que precisam de PHP linha a linha devolvem null). */
function expressao(string $regra, string $col, array $info, string $id): ?string
{
    $c = "`{$col}`";
    $nulo = $info['is_nullable'] === 'YES';
    $len = (int) ($info['character_maximum_length'] ?? 0);
    $seVazio = fn (string $novo) => "IF({$c} IS NULL OR {$c} = '', {$c}, {$novo})";
    $corta = fn (string $expr) => $len > 0 ? "LEFT({$expr}, {$len})" : $expr;
    return match ($regra) {
        'nome'                  => $seVazio($corta("CONCAT('Pessoa Fictícia ', {$id})")),
        'nome_funcionario'      => $seVazio($corta("CONCAT('Funcionário Fictício ', {$id})")),
        'nome_medico'           => $seVazio($corta("CONCAT('Médico Fictício ', {$id})")),
        'email'                 => $seVazio($corta("CONCAT('" . prefixo_email($col) . "', {$id}, '@teste.invalid')")),
        'telefone'              => $seVazio($corta("CONCAT('(00) 90000-', LPAD({$id} % 10000, 4, '0'))")),
        'texto'                 => $seVazio($corta("'[removido na anonimização]'")),
        'texto_curto'           => $seVazio($corta("CONCAT('Registro anonimizado ', {$id})")),
        'html'                  => $seVazio("'<p>[conteúdo removido na anonimização]</p>'"),
        'nulo', 'segredo'       => $nulo ? 'NULL' : "''",
        'conta_do_trabalho'     => $nulo ? 'NULL' : throw new RuntimeException('coluna de conta obrigatória: classifique-a de outro jeito'),
        'os_numero'             => $corta("CONCAT('OS-', LPAD({$id}, 6, '0'))"),
        'arquivo'               => $nulo ? 'NULL' : $seVazio($corta("'anonimizado/arquivo-removido'")),
        'arquivo_nome'          => $seVazio($corta("'arquivo-removido'")),
        'ip'                    => $nulo ? 'NULL' : "'0.0.0.0'",
        'token'                 => $seVazio($corta("SHA2(CONCAT(UUID(), RAND(), {$id}), 256)")),
        'registro'              => $seVazio($corta("CONCAT('REG-FICT-', {$id})")),
        'endereco'              => $seVazio($corta("'Rua Fictícia'")),
        'numero'                => $seVazio($corta("CAST({$id} AS CHAR)")),
        'bairro'                => $seVazio($corta("'Bairro Fictício'")),
        'cidade'                => $seVazio($corta("'Cidade Fictícia'")),
        'uf'                    => $seVazio("'SP'"),
        'cep'                   => $seVazio($corta("'00000-000'")),
        'id_moodle'             => "IF({$c} IS NULL, NULL, 900000 + {$id})",
        'json_lista_vazia'      => "'[]'",
        'canal_nome'            => "IF(`type` = 'direct', CONCAT('dm-', {$id}), IF(`is_general` = 1, 'Geral', " . $corta("CONCAT('Canal ', {$id})") . '))',
        'canal_slug'            => "IF(`type` = 'direct', CONCAT('dm-', {$id}), IF(`is_general` = 1 AND {$c} = 'geral', {$c}, " . $corta("CONCAT('canal-', {$id})") . '))',
        'equipe_nome'           => $corta("CONCAT('Equipe ', {$id})"),
        'equipe_slug'           => $corta("CONCAT('equipe-', {$id})"),
        'diagrama_vazio'        => "'{\"v\":1,\"canvas\":{\"w\":1400,\"h\":900,\"grid\":20},\"nodes\":[],\"edges\":[]}'",
        default                 => null,   // senha, login, cpf_funcionario, config: em PHP
    };
}
function prefixo_email(string $col): string
{
    return $col === 'to_email' ? 'destino' : 'contato';
}

/** Fisher-Yates com random_int (sorteio que não se repete nem se adivinha). */
function embaralhar(array $lista): array
{
    $lista = array_values($lista);
    for ($i = count($lista) - 1; $i > 0; $i--) {
        $j = random_int(0, $i);
        [$lista[$i], $lista[$j]] = [$lista[$j], $lista[$i]];
    }
    return $lista;
}

/** Um dia sorteado (random_int) entre duas datas, inclusive; se $ate vier antes de $de, $de. */
function dia_sorteado(string $de, string $ate): string
{
    $a = new DateTimeImmutable($de . ' 12:00:00', new DateTimeZone('UTC'));
    $b = new DateTimeImmutable($ate . ' 12:00:00', new DateTimeZone('UTC'));
    $dias = (int) $a->diff($b)->format('%r%a');
    return $a->modify('+' . ($dias > 0 ? random_int(0, $dias) : 0) . ' days')->format('Y-m-d');
}
function mais_dias(string $d, int $n): string
{
    return (new DateTimeImmutable($d . ' 12:00:00', new DateTimeZone('UTC')))->modify(sprintf('%+d days', $n))->format('Y-m-d');
}

/**
 * O fim de cada tabela que fica (TRATAMENTOS datas): as colunas 'neutra' viram
 * o dia da anonimização (NULL continua NULL), as 'mes' viram o 1º dia do mês
 * (NULL continua NULL), as 'nula' viram NULL, e as
 * 'institucional' com ON UPDATE são citadas (col = col) para o banco não
 * gravar nelas a hora de agora. É o ÚLTIMO UPDATE da tabela: cita todas as
 * colunas com ON UPDATE, então nenhuma ganha a hora de agora depois dele.
 */
function datas_finais(PDO $pdo, string $tabela, array $cols, string $neutro): int
{
    $sets = [];
    foreach ($cols as $c => $i) {
        if (!in_array($i['data_type'], TIPOS_DATA, true)) {
            continue;
        }
        $classe = classe_da_data($tabela, $c);
        $onUpdate = stripos((string) ($i['extra'] ?? ''), 'on update') !== false;
        if ($classe === 'neutra') {
            $v = $pdo->quote($i['data_type'] === 'date' ? substr($neutro, 0, 10) : $neutro);
            $sets[] = $i['is_nullable'] === 'YES' ? "`{$c}` = IF(`{$c}` IS NULL, NULL, {$v})" : "`{$c}` = {$v}";
        } elseif ($classe === 'mes') {
            if (!in_array($i['data_type'], ['date', 'datetime', 'timestamp'], true)) {
                throw new LogicException("classe 'mes' só vale para data ou data e hora ({$tabela}.{$c})");
            }
            $fmt = $i['data_type'] === 'date' ? '%Y-%m-01' : '%Y-%m-01 00:00:00';
            $sets[] = "`{$c}` = IF(`{$c}` IS NULL, NULL, DATE_FORMAT(`{$c}`, '{$fmt}'))";
        } elseif ($classe === 'nula') {
            $sets[] = "`{$c}` = NULL";
        } elseif ($onUpdate) {
            $sets[] = "`{$c}` = `{$c}`";
        }
    }
    if ($sets === []) {
        return 0;
    }
    $pdo->exec("UPDATE `{$tabela}` SET " . implode(', ', $sets));
    return count($sets);
}

/**
 * Número interno novo para cada funcionário: permutação sorteada de 1..N
 * (anon_func: antigo => novo, temporária desta conexão; não fica gravada).
 * Roda antes das regras: o nome e o CPF fictícios saem do número novo.
 */
function renumerar_funcionarios(PDO $pdo): void
{
    $max = (int) $pdo->query('SELECT COALESCE(MAX(GREATEST(f.antigo, f.novo)), 0) FROM anon_func f')->fetchColumn();
    $desloc = $max + 1;
    $pdo->exec("UPDATE rh_employees e JOIN anon_func f ON f.antigo = e.id SET e.id = f.novo + {$desloc}");
    $pdo->exec("UPDATE rh_employees SET id = id - {$desloc} WHERE id >= {$desloc}");
    // (Sem ALTER TABLE ... AUTO_INCREMENT: ele grava a transação no meio. O
    // contador fica onde estava, acima de todos os números novos.)
}

/** Cargo + setor + conselho (juntos), gênero e contrato: cada grupo embaralhado entre os funcionários. */
function embaralhar_funcionarios(PDO $pdo, array $cols): void
{
    foreach ([['job_position_id', 'department_id', 'regional_council'], ['gender'], ['contract_type']] as $grupo) {
        $grupo = array_values(array_filter($grupo, fn ($c) => isset($cols[$c])));
        if ($grupo === []) {
            continue;
        }
        $linhas = $pdo->query('SELECT id, `' . implode('`, `', $grupo) . '` FROM rh_employees ORDER BY id')->fetchAll();
        $valores = embaralhar(array_map(fn (array $r) => array_map(fn ($c) => $r[$c], $grupo), $linhas));
        $upd = $pdo->prepare('UPDATE rh_employees SET ' . implode(', ', array_map(fn ($c) => "`{$c}` = ?", $grupo)) . ' WHERE id = ?');
        foreach ($linhas as $i => $r) {
            $upd->execute([...$valores[$i], $r['id']]);
        }
    }
}

/**
 * As datas da ficha (DATAS 'ficha'), sorteadas de novo linha a linha, sem
 * relação com a original; o número e a validade do conselho seguem a sigla
 * (embaralhada): sem sigla, sem número nem validade; "afastado" vira "ativo".
 */
function ficha_sorteada(PDO $pdo, array $cols, string $hoje): void
{
    $tem = fn (string $c) => isset($cols[$c]);
    $sel = ['id'];
    foreach (['termination_date', 'aso_admissional_date', 'aso_next_date', 'regional_council', 'status'] as $c) {
        if ($tem($c)) {
            $sel[] = $c;
        }
    }
    $sets = [];
    foreach (['birth_date', 'admission_date', 'termination_date', 'aso_admissional_date', 'aso_next_date', 'council_expiry', 'council_number', 'status'] as $c) {
        if ($tem($c)) {
            $sets[] = "`{$c}` = ?";
        }
    }
    $upd = $pdo->prepare('UPDATE rh_employees SET ' . implode(', ', $sets) . ' WHERE id = ?');
    $ontem = mais_dias($hoje, -1);
    foreach ($pdo->query('SELECT `' . implode('`, `', $sel) . '` FROM rh_employees')->fetchAll() as $r) {
        $nasc = dia_sorteado('1960-01-01', '2002-12-31');
        $adm = dia_sorteado(max(mais_dias($nasc, 18 * 366), '1995-01-02'), mais_dias($hoje, -30));
        $sigla = strtoupper(trim((string) ($r['regional_council'] ?? '')));
        $temConselho = !in_array($sigla, SEM_CONSELHO, true);
        $v = [];
        $v['birth_date'] = $nasc;
        $v['admission_date'] = $adm;
        $v['termination_date'] = ($r['termination_date'] ?? null) !== null ? dia_sorteado(mais_dias($adm, 30), $ontem) : null;
        $v['aso_admissional_date'] = ($r['aso_admissional_date'] ?? null) !== null ? $adm : null;
        $v['aso_next_date'] = ($r['aso_next_date'] ?? null) !== null ? dia_sorteado(mais_dias($hoje, -60), mais_dias($hoje, 540)) : null;
        $v['council_expiry'] = $temConselho ? dia_sorteado(mais_dias($hoje, -60), mais_dias($hoje, 540)) : null;
        $v['council_number'] = $temConselho ? 'REG-FICT-' . $r['id'] : null;
        $v['status'] = ($r['status'] ?? '') === 'afastado' ? 'ativo' : ($r['status'] ?? null);
        $params = [];
        foreach (['birth_date', 'admission_date', 'termination_date', 'aso_admissional_date', 'aso_next_date', 'council_expiry', 'council_number', 'status'] as $c) {
            if ($tem($c)) {
                $params[] = $v[$c];
            }
        }
        $params[] = $r['id'];
        $upd->execute($params);
    }
}

// Sorteios (só na memória e em tabelas temporárias desta conexão: nada disso
// fica gravado na cópia).
// O número novo de cada funcionário: anon_func (antigo => novo).
$pdo->exec('CREATE TEMPORARY TABLE anon_func (antigo INT UNSIGNED PRIMARY KEY, novo INT UNSIGNED NOT NULL UNIQUE)');
$novoFunc = [];
if (isset($colunas['rh_employees'])) {
    $idsFunc = array_map('intval', $pdo->query('SELECT id FROM rh_employees ORDER BY id')->fetchAll(PDO::FETCH_COLUMN));
    foreach (embaralhar(range(1, max(1, count($idsFunc)))) as $i => $novo) {
        if (isset($idsFunc[$i])) {
            $novoFunc[$idsFunc[$i]] = $novo;
        }
    }
    foreach (array_chunk($novoFunc, 500, true) as $lote) {
        $pdo->exec('INSERT INTO anon_func (antigo, novo) VALUES ' . implode(', ', array_map(fn ($a, $n) => "({$a}, {$n})", array_keys($lote), $lote)));
    }
}
// O vínculo conta ↔ funcionário embaralhado, já com os números novos:
// anon_conta diz, por funcionário (número novo), a conta que era dele
// (antiga) e a que passa a ser (nova).
$pdo->exec('CREATE TEMPORARY TABLE anon_conta (employee_id INT UNSIGNED PRIMARY KEY, antiga INT UNSIGNED NULL, nova INT UNSIGNED NULL)');
if (isset($colunas['rh_user_profile'])) {
    $vinculos = array_values(array_filter($pdo->query('SELECT user_id, employee_id FROM rh_user_profile WHERE employee_id IS NOT NULL ORDER BY user_id')->fetchAll(),
        fn (array $v) => isset($novoFunc[(int) $v['employee_id']])));
    $novos = embaralhar(array_map(fn (array $v) => $novoFunc[(int) $v['employee_id']], $vinculos));
    $conta = [];
    foreach ($vinculos as $i => $v) {
        $conta[$novoFunc[(int) $v['employee_id']]]['antiga'] = (int) $v['user_id'];
        $conta[(int) $novos[$i]]['nova'] = (int) $v['user_id'];
    }
    $insConta = $pdo->prepare('INSERT INTO anon_conta (employee_id, antiga, nova) VALUES (?, ?, ?)');
    foreach ($conta as $emp => $c) {
        $insConta->execute([$emp, $c['antiga'] ?? null, $c['nova'] ?? null]);
    }
}

$cpfNovo = [];   // employee_id (número novo) => CPF novo (só na memória)
$feitos = [];
foreach ($ordem as $tabela) {
    $def = CATALOGO[$tabela];
    $cols = $colunas[$tabela];
    $pdo->beginTransaction();
    try {
        if (isset($def['apagar'])) {
            $n = $pdo->exec("DELETE FROM `{$tabela}`");
            $feitos[] = sprintf('%-32s %d linha(s) apagada(s)', $tabela, $n);
            $pdo->commit();
            continue;
        }
        $extra = '';
        if ($tabela === 'rh_employees') {
            renumerar_funcionarios($pdo);
            $extra .= '; número interno novo';
        }
        $id = chave_numerica($cols);
        $sets = [];
        $emPhp = [];
        foreach ($def['regras'] ?? [] as $col => $regra) {
            if (!isset($cols[$col])) {
                continue;
            }
            $expr = $id !== null ? expressao($regra, $col, $cols[$col], "`{$id}`") : null;
            if ($expr !== null) {
                $sets[] = "`{$col}` = {$expr}";
            } else {
                $emPhp[$col] = $regra;
            }
        }
        if ($tabela === 'users') {
            $sets[] = '`two_factor_enabled` = 0';
        }
        if ($tabela === 'chat_channels' && isset($cols['type'])) {
            // TRATAMENTOS conversas_diretas: o par de contas dizia quem conversa com quem.
            $diretas = "SELECT id FROM chat_channels WHERE `type` = 'direct'";
            foreach (['chat_channel_members', 'chat_channel_favorites'] as $ligada) {
                if (isset($colunas[$ligada]['channel_id'])) {
                    $pdo->exec("DELETE FROM `{$ligada}` WHERE channel_id IN (SELECT id FROM ({$diretas}) d)");
                }
            }
            $nDiretas = $pdo->exec("DELETE FROM chat_channels WHERE `type` = 'direct'");
            $extra .= "; {$nDiretas} conversa(s) direta(s) apagada(s), com os membros";
        }
        if ($sets) {
            $pdo->exec("UPDATE `{$tabela}` SET " . implode(', ', $sets));
        }
        foreach ($emPhp as $col => $regra) {
            regra_em_php($pdo, $tabela, $col, $regra, $cols, $id);
        }
        if ($tabela === 'rh_employees') {
            embaralhar_funcionarios($pdo, $cols);
            ficha_sorteada($pdo, $cols, $HOJE);
            if (isset($cols['created_by'])) {
                // "Quem cadastrou": a conta da própria pessoa vira a conta ligada a ela agora; outra conta (o RH) fica vazia.
                $pdo->exec('UPDATE rh_employees t LEFT JOIN anon_conta a ON a.employee_id = t.id
                               SET t.created_by = IF(a.antiga IS NOT NULL AND t.created_by = a.antiga, a.nova, NULL)
                             WHERE t.created_by IS NOT NULL');
            }
            $extra .= '; datas da ficha sorteadas; cargo/setor/conselho, gênero e contrato embaralhados';
        }
        if ($tabela === 'rh_user_profile') {
            $pdo->exec('UPDATE rh_user_profile SET employee_id = NULL WHERE employee_id IS NOT NULL');
            $pdo->exec('UPDATE rh_user_profile p JOIN anon_conta a ON a.nova = p.user_id SET p.employee_id = a.employee_id');
            if (isset($cols['department_id'])) {
                $pdo->exec('UPDATE rh_user_profile p LEFT JOIN rh_employees e ON e.id = p.employee_id SET p.department_id = e.department_id');
            }
            $extra .= '; vínculo conta ↔ funcionário embaralhado';
        }
        $nDatas = datas_finais($pdo, $tabela, $cols, $NEUTRO);
        if ($nDatas > 0) {
            $extra .= "; {$nDatas} coluna(s) de data tratada(s)";
        }
        if ($sets || $emPhp || $extra !== '') {
            $feitos[] = sprintf('%-32s %d linha(s) reescrita(s)%s', $tabela, contar($pdo, $tabela), $extra);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        // Só a classe e o código: a mensagem do banco pode trazer um valor da linha.
        fwrite(STDERR, "\nFalhou na tabela {$tabela} (" . get_class($e) . ' ' . $e->getCode() . "); ela ficou como estava.\n"
            . "As tabelas anteriores já foram anonimizadas. Corrija e rode de novo (o script pode ser repetido).\n");
        exit(1);
    }
}

/** As regras que precisam de PHP (CPF com dígito verificador, login, configuração, senha). */
function regra_em_php(PDO $pdo, string $tabela, string $col, string $regra, array $cols, ?string $id): void
{
    global $cpfNovo, $HASH_TESTE;
    switch ($regra) {
        case 'senha':
            $pdo->prepare("UPDATE `{$tabela}` SET `{$col}` = ? WHERE `{$col}` IS NOT NULL")->execute([$HASH_TESTE]);
            return;
        case 'cpf_funcionario':
            $upd = $pdo->prepare("UPDATE `{$tabela}` SET `{$col}` = ? WHERE `{$id}` = ?");
            // Primeiro um valor provisório único (o índice único de CPF não
            // pode ver dois iguais no meio da troca).
            $pdo->exec("UPDATE `{$tabela}` SET `{$col}` = CONCAT('t', `{$id}`) WHERE `{$col}` IS NOT NULL AND `{$col}` <> ''");
            foreach ($pdo->query("SELECT `{$id}` FROM `{$tabela}` WHERE `{$col}` IS NOT NULL AND `{$col}` <> ''")->fetchAll(PDO::FETCH_COLUMN) as $rid) {
                $n = 100 + (int) $rid;
                if ($n > 999999) {
                    throw new RuntimeException('número fora da faixa de CPF fictício');
                }
                $cpf = amb_cpf($n);
                $upd->execute([$cpf, $rid]);
                $cpfNovo[(int) $rid] = $cpf;
            }
            return;
        case 'login':
            login_ficticio($pdo);
            return;
        case 'config':
            $k = coluna_chave_config($tabela);
            $del = $pdo->prepare("DELETE FROM `{$tabela}` WHERE `{$k}` = ?");
            foreach ($pdo->query("SELECT `{$k}` FROM `{$tabela}`")->fetchAll(PDO::FETCH_COLUMN) as $chave) {
                if (config_sai($tabela, (string) $chave)) {
                    $del->execute([$chave]);
                }
            }
            if ($tabela === 'settings') {
                $ins = $pdo->prepare('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
                                      ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
                $ins->execute(['mail.enabled', '0']);   // vale sobre o config.php: nenhum e-mail sai da cópia
                $ins->execute(['ia.ativo', '0']);
            }
            return;
    }
    throw new LogicException("regra {$regra} sem implementação");
}

/**
 * users.username e users.name. Conta vinculada a funcionário cujo login era o
 * CPF dele: o login vira o CPF fictício novo do funcionário ligado AGORA (a
 * regra "login = CPF" continua valendo, e o reenvio da senha padrão funciona
 * com o nascimento sorteado). Roda depois de rh_employees e rh_user_profile.
 */
function login_ficticio(PDO $pdo): void
{
    global $cpfNovo;
    $temPerfil = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'rh_user_profile'")->fetchColumn() > 0;
    $sql = 'SELECT u.id, u.username, u.is_admin, u.auth_source, u.moodle_user_id, ' . ($temPerfil ? 'p.employee_id' : 'NULL AS employee_id')
         . ' FROM users u' . ($temPerfil ? ' LEFT JOIN rh_user_profile p ON p.user_id = u.id' : '') . ' ORDER BY u.id';
    $linhas = $pdo->query($sql)->fetchAll();
    // Provisório único, para o índice de username não ver repetidos no meio.
    $pdo->exec("UPDATE users SET username = CONCAT('tmp-anon-', id)");
    $upd = $pdo->prepare('UPDATE users SET username = ? WHERE id = ?');
    $nome = $pdo->prepare('UPDATE users u JOIN rh_employees e ON e.id = ? SET u.name = e.full_name WHERE u.id = ?');
    $primeiroAdmin = true;
    foreach ($linhas as $u) {
        $emp = $u['employee_id'] !== null ? (int) $u['employee_id'] : null;
        $eraCpf = (bool) preg_match('/^\d{11}$/', (string) $u['username']);
        if ($emp !== null && isset($cpfNovo[$emp]) && $eraCpf) {
            $novo = $cpfNovo[$emp];
        } elseif ((int) $u['is_admin'] === 1) {
            $novo = $primeiroAdmin ? 'admin' : 'admin' . $u['id'];
            $primeiroAdmin = false;
        } elseif ($u['auth_source'] === 'moodle' || $u['moodle_user_id'] !== null) {
            $novo = 'moodle' . $u['id'];
        } else {
            $novo = 'usuario' . $u['id'];
        }
        $upd->execute([$novo, $u['id']]);
        if ($emp !== null) {
            $nome->execute([$emp, $u['id']]);
        }
    }
}

if ($desconhecidas && $esvaziarDesconhecidas) {
    foreach ($desconhecidas as $t) {
        $pdo->beginTransaction();
        $n = $pdo->exec("DELETE FROM `{$t}`");
        $pdo->commit();
        $feitos[] = sprintf('%-32s %d linha(s) apagada(s) (fora do catálogo)', $t, $n);
    }
}

$pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
// A marca do fim, só com o dia; o updated_at é citado (com o valor neutro) para o ON UPDATE não gravar a hora de agora.
$temUpd = isset($colunas['settings']['updated_at']);
$pdo->prepare('INSERT INTO settings (setting_key, setting_value' . ($temUpd ? ', updated_at' : '') . ') VALUES (?, ?' . ($temUpd ? ', ?' : '') . ')
               ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)' . ($temUpd ? ', updated_at = VALUES(updated_at)' : ''))
    ->execute($temUpd ? [AMB_MARCA_ANONIMIZADO, $HOJE, $NEUTRO] : [AMB_MARCA_ANONIMIZADO, $HOJE]);

echo "\nFeito:\n";
foreach ($feitos as $f) {
    echo "  {$f}\n";
}
echo "\nCópia anonimizada. Senha de todas as contas com senha do portal: " . AMB_SENHA_TESTE . " (só vale no ambiente de testes).\n"
   . "Logins: 'admin' (o primeiro administrador), 'usuario<id>', 'moodle<id>' e, para funcionários, o CPF fictício novo\n"
   . "(o vínculo conta ↔ funcionário foi embaralhado e os funcionários ganharam número interno novo: a ficha ligada a cada conta é outra).\n"
   . "Os CPFs da cópia são fictícios, gerados do número novo (000.XXX.XXX-XX com dígitos válidos), fora do padrão 000.000.0XX\n"
   . "do banco fictício, que só tem 99 números. O histórico pessoal (vacinas, atestados, férias, escalas, agenda, Busca Fonada...) saiu inteiro.\n"
   . "ANTES de liberar para os testadores: revise à mão as colunas de texto livre listadas acima (\"revise à mão\").\n"
   . "A cópia continua sendo tratada como dado pessoal (LIMITE, acima): banco só para a TI, testadores só pela tela.\n";
