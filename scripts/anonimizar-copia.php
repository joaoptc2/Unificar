<?php
/**
 * Anonimiza uma CÓPIA da produção para o ambiente de testes.
 *
 * O padrão do ambiente de testes é o banco com dados fictícios
 * (scripts/ambiente-testes.php). Este script é a opção para quem preferir
 * testar com a estrutura real (setores, documentos, equipamentos, layouts):
 * troca por fictício todo dado pessoal e de saúde, apaga o que não serve a
 * teste nenhum (auditoria, logs, sessões, tokens, filas de e-mail, chat,
 * canal de denúncias, atestados, advertências, elogios, pontuações, salários)
 * e redefine as senhas para a senha de teste.
 *
 * Sem nome, CPF e nascimento os colegas do hospital ainda reconheceriam a
 * pessoa pelos QUASE-IDENTIFICADORES ("o enfermeiro da CCIH admitido em
 * 01/06/2016"). Por isso (TRATAMENTOS, abaixo): as datas de cada funcionário
 * andam todas para trás um mesmo número de dias sorteado por pessoa (os
 * intervalos ficam: as regras de vacina continuam testáveis); cargo + setor,
 * gênero e contrato são embaralhados entre os funcionários; o vínculo conta ↔
 * funcionário é embaralhado (as permissões de uma conta revelam o papel da
 * pessoa); na Busca Fonada as datas de cada cirurgia andam juntas e o
 * procedimento é sorteado do catálogo. Os sorteios usam random_int e não
 * ficam gravados em lugar nenhum. Texto livre que fica (títulos, papel
 * timbrado...) sai listado em REVISAR_A_MAO: a TI revisa antes de liberar.
 *
 * Nada na cópia pode andar JUNTO com o deslocamento e ainda ter um valor que
 * se calcula sem ele — senão "valor conhecido − valor na cópia" devolve o
 * deslocamento e, com ele, as datas originais. Por isso: o nascimento
 * fictício sai do número interno e NÃO anda; as colunas que o sistema grava
 * sozinho (created_at, updated_at, toda coluna com DEFAULT CURRENT_TIMESTAMP
 * ou ON UPDATE) viram o dia da anonimização, igual em todas as linhas (um
 * cadastro em lote, como o da implantação, ou o ON UPDATE disparado pelas
 * próprias trocas daqui entregariam o deslocamento de todos); a hora das
 * datas deslocadas vira 00:00:00 (linhas de pessoas diferentes com a mesma
 * hora, ao segundo, vieram do mesmo instante — uma rodada do cron); e
 * ambiente.anonimizado_em guarda só o dia.
 *
 * O LIMITE, dito às claras (o guia repete, e o dono decide se aceita): o
 * deslocamento atrapalha reconhecer alguém navegando pela tela, mas NÃO torna
 * a cópia anônima. Quem tiver o banco e souber a data verdadeira de um evento
 * comum a muitas pessoas — o fim da escala do mês, uma turma de treinamento,
 * o dia D da campanha de vacina — estima o deslocamento delas com poucos
 * dias de erro. A cópia continua sendo dado pessoal: banco só para a TI,
 * testadores só pela tela. O padrão do ambiente é o banco fictício.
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
 * Uso:
 *   php scripts/anonimizar-copia.php <banco-copia>            prévia: só contagens
 *   php scripts/anonimizar-copia.php <banco-copia> --aplicar  anonimiza (uma transação por tabela)
 *   php scripts/anonimizar-copia.php --catalogo               a lista de colunas (JSON), sem banco
 *
 *   --esvaziar-desconhecidas   com --aplicar: apaga as linhas das tabelas que
 *                              não estão no catálogo abaixo (sem a opção, uma
 *                              tabela desconhecida faz o --aplicar recusar).
 *
 * Se o --aplicar parar no meio, rodar de novo termina o serviço, mas as
 * tabelas já feitas ganham um segundo deslocamento de datas e as outras só
 * um: para datas coerentes entre as tabelas, restaure a cópia e rode do zero.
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
    'nome_funcionario'      => "'Funcionário Fictício <id>'",
    'nome_paciente'         => "'Paciente Fictício <id>'",
    'nome_medico'           => "'Médico Fictício <n>' (o mesmo nome vira o mesmo médico nas duas tabelas da CCIH)",
    'cpf_funcionario'       => 'CPF fictício válido 000.XXX.XXX-XX (a partir de 000.000.1XX, longe do 000.000.0XX dos dados semeados: o padrão 000.000.0XX só tem 99 números; fictício do mesmo jeito, gerado do número interno)',
    'cpf_dependente'        => 'CPF fictício válido 000.3XX.XXX-XX',
    'cpf_candidato'         => 'CPF fictício válido 000.6XX.XXX-XX',
    'login'                 => "conta de funcionário com login = CPF: o CPF fictício novo; administrador: 'admin' / 'admin<id>'; do Moodle: 'moodle<id>'; outras: 'usuario<id>'",
    'email'                 => "'<prefixo><id>@teste.invalid' (domínio que não existe: nada é entregue)",
    'telefone'              => "'(00) 90000-<id>'",
    'texto'                 => "'[removido na anonimização]'",
    'texto_curto'           => "rótulo genérico ('Registro anonimizado <id>')",
    'procedimento'          => 'procedimento sorteado do catálogo da Busca Fonada (enf_procedimentos), com a mesma indicação de prótese',
    'html'                  => "'<p>[conteúdo removido na anonimização]</p>'",
    'nulo'                  => 'NULL (vazio em coluna obrigatória)',
    'arquivo'               => "NULL, ou 'anonimizado/arquivo-removido' em coluna obrigatória",
    'arquivo_nome'          => "'arquivo-removido'",
    'token'                 => 'novo valor aleatório (os links e QR da produção deixam de valer)',
    'ip'                    => "NULL, ou '0.0.0.0' em coluna obrigatória",
    'senha'                 => 'hash da senha de teste (contas sem senha do portal continuam sem)',
    'segredo'               => 'NULL (segredo do 2FA: a conta fica sem 2FA)',
    'registro'              => "'REG-FICT-<id>' (número de conselho / CREA)",
    'endereco'              => "'Rua Fictícia'",
    'numero'                => "'<id>'",
    'bairro'                => "'Bairro Fictício'",
    'cidade'                => "'Cidade Fictícia'",
    'uf'                    => "'SP'",
    'cep'                   => "'00000-000'",
    'nascimento_adulto'     => 'data fictícia entre 1970 e 2001, tirada do número interno (id); NÃO anda com o deslocamento da pessoa (andando, "data fictícia − data na cópia" entregava o deslocamento)',
    'nascimento_dependente' => 'data fictícia entre 2005 e 2020, tirada do número interno (id); NÃO anda com o deslocamento do funcionário',
    'salario'               => 'valor fictício (1.500 a 6.375)',
    'id_moodle'             => '900000 + id (continua "conta do Moodle", sem apontar para ninguém de lá)',
    'lote'                  => "'LOTE-ANON'",
    'json_lista_vazia'      => "'[]' (JSON com observações livres)",
    'diagrama_vazio'        => 'diagrama vazio (os nós de um organograma têm nomes de pessoas)',
    'canal_nome'            => "'Canal <id>'; o canal geral vira 'Geral' e as conversas diretas 'dm-<id>' (elas são achadas pelos membros, não pelo nome)",
    'canal_slug'            => "'canal-<id>'; 'geral' fica (é o canal padrão em chat_settings); conversas diretas 'dm-<id>'",
    'equipe_nome'           => "'Equipe <id>'",
    'equipe_slug'           => "'equipe-<id>'",
    'config'                => 'só ficam as chaves EXATAS de configuração conhecidas, sem segredo e sem texto livre (lista CONFIG_MANTER); o resto sai e o sistema volta ao padrão',
];

/** Quantos dias para trás as datas andam: sorteio por pessoa (funcionário ou conta) e por cirurgia. */
const DESLOCAMENTO_PESSOA = [30, 400];
const DESLOCAMENTO_CIRURGIA = [15, 120];

/** O que o script faz além das regras por coluna: os quase-identificadores. */
const TRATAMENTOS = [
    'datas_por_funcionario' => 'todas as datas de cada funcionário — a ficha (admissão, desligamento, afastamento, retorno, ASO...) e toda tabela com employee_id (vacinas e sorologias, férias, escalas, vencimentos, treinamentos, solicitações...), e as tabelas sem employee_id ligadas a uma delas por chave estrangeira (o histórico de renovação dos vencimentos) — andam para trás o mesmo número de dias, sorteado por pessoa (30 a 400): os intervalos ficam e nenhuma data fica igual à original; nas colunas com hora, a hora vira 00:00:00. Não andam: o nascimento fictício (regra própria) e as colunas de registro do sistema (registro_do_sistema)',
    'registro_do_sistema'   => 'nas tabelas com datas deslocadas (ficha, tabelas do funcionário e as ligadas a elas, contas, cirurgias e tentativas), as colunas que o sistema grava sozinho — created_at, updated_at e toda coluna com DEFAULT CURRENT_TIMESTAMP ou ON UPDATE — viram o dia da anonimização (00:00:00), igual em todas as linhas: deslocadas com a pessoa, um cadastro em lote (a implantação) ou o ON UPDATE disparado pelas trocas daqui entregariam o deslocamento',
    'embaralhar_funcionarios' => 'cargo + setor + sigla do conselho (juntos), gênero e tipo de contrato são embaralhados entre os funcionários; as escalas e o perfil da conta acompanham o setor novo',
    'embaralhar_contas'     => 'o vínculo conta ↔ funcionário é embaralhado (as permissões e os setores de documentos de uma conta revelam o papel da pessoa, então a ficha ligada a ela passa a ser outra); nas tabelas do funcionário, "quem fez" (created_by, approved_by...) vira a conta nova da própria pessoa quando era ela, ou fica vazio quando era outra',
    'datas_das_contas'      => 'o último acesso de cada conta anda para trás um número de dias sorteado por conta (30 a 400), com a hora em 00:00:00; criação, alteração e troca de senha viram o dia da anonimização (registro_do_sistema)',
    'busca_fonada'          => 'as datas de cada cirurgia (cirurgia, contatos de 30/60/90 dias, diagnóstico, tentativas de contato) andam para trás juntas, um número de dias sorteado por cirurgia (15 a 120); o procedimento é sorteado do catálogo; a numeração dos médicos fictícios é sorteada',
    'limite'                => 'o deslocamento atrapalha reconhecer alguém pela tela, mas não torna a cópia anônima: quem tiver o banco e souber a data verdadeira de um evento comum a muitas pessoas (o fim da escala do mês, uma turma de treinamento, o dia D da campanha de vacina) estima o deslocamento delas com poucos dias de erro. A cópia continua sendo dado pessoal: banco só para a TI, testadores só pela tela',
];

/**
 * Texto livre digitado pelos usuários que FICA na cópia (é dado institucional
 * na maioria das vezes, mas alguém pode ter escrito um nome ali). A prévia e o
 * resultado listam estas colunas com quantas linhas têm texto: a TI revisa à
 * mão antes de liberar a cópia para os testadores.
 */
const REVISAR_A_MAO = [
    'doc_documents.title'              => 'título do documento (pode citar paciente ou funcionário)',
    'doc_indicator_actions.title'      => 'título do plano de ação do indicador',
    'intra_documents.title'            => 'título do documento da Intranet',
    'intra_document_versions.title'    => 'título nas versões da Intranet',
    'intra_layouts.header_html'        => 'cabeçalho do papel timbrado (pode citar o responsável técnico)',
    'intra_layouts.footer_html'        => 'rodapé do papel timbrado',
    'intra_layouts.cover_html'         => 'modelo de capa',
    'man_equipment.description'        => 'descrição do equipamento',
    'man_maintenance_plans.title'      => 'título do plano de manutenção',
    'man_maintenance_plans.description' => 'descrição do plano de manutenção',
    'meu_formularios.titulo'           => 'título do formulário',
    'meu_formulario_campos.rotulo'     => 'pergunta do formulário',
    'plan_plans.title'                 => 'título do plano',
    'plan_plan_items.title'            => 'título da ação do plano',
    'plan_plan_items.where_text'       => '"onde" da ação do plano',
    'plan_boards.name'                 => 'nome do quadro kanban',
    'plan_diagrams.title'              => 'título do diagrama',
    'plan_diagram_versions.title'      => 'título nas versões do diagrama',
    'user_groups.name'                 => 'nome do grupo de permissões',
    'user_groups.description'          => 'descrição do grupo de permissões',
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
    'brand_themes'        => ['manter' => ['name' => INST, 'description' => INST, 'values_json' => 'cores e fontes da identidade visual']],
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
                     'content_html' => 'html', 'cover_html' => 'nulo'],
        'manter' => ['title' => INST, 'document_code' => INST, 'category' => INST, 'issuing_body' => 'órgão emissor (institucional)',
                     'legal_basis' => INST, 'file_type' => COD, 'mime_type' => COD, 'font_family' => ESTR, 'font_size' => ESTR],
    ],
    'doc_document_versions' => [
        'regras' => ['file_name' => 'arquivo_nome', 'file_path' => 'arquivo', 'content_html' => 'html', 'cover_html' => 'nulo', 'notes' => 'texto'],
        'manter' => ['file_type' => COD, 'mime_type' => COD, 'font_family' => ESTR, 'font_size' => ESTR],
    ],
    'doc_document_history' => [
        'regras' => ['details' => 'nulo'],
        'manter' => ['event' => COD, 'from_status' => COD, 'to_status' => COD, 'summary' => 'resumo gerado pelo sistema (nomes dos campos alterados)'],
    ],
    'doc_document_acknowledgments' => ['regras' => ['ip_address' => 'ip'], 'manter' => ['document_status' => COD]],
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
        'regras' => ['description' => 'texto', 'root_cause' => 'texto', 'verification' => 'texto', 'responsible' => 'nome'],
        'manter' => ['title' => INST],
    ],
    'doc_indicator_data'        => ['regras' => ['observations' => 'texto']],
    'doc_indicator_data_values' => ['manter' => []],
    'doc_indicator_imports'     => ['regras' => ['file_name' => 'arquivo_nome', 'error_log' => 'texto']],
    'doc_indicator_variables'   => ['manter' => ['code' => INST, 'label' => INST, 'unit' => INST]],

    // ---- Enfermagem / CCIH --------------------------------------------------
    'enf_cirurgias' => [
        'regras' => ['medico' => 'nome_medico', 'paciente' => 'nome_paciente', 'celular' => 'telefone', 'email' => 'email',
                     'observacoes' => 'texto', 'responsavel_ccih' => 'nome', 'procedimento' => 'procedimento'],
        'manter' => ['contato_resultado' => COD, 'contato60_resultado' => COD, 'contato90_resultado' => COD],
    ],
    'enf_medicos'       => ['regras' => ['nome' => 'nome_medico']],
    'enf_procedimentos' => ['manter' => ['nome' => 'catálogo de procedimentos']],
    'enf_tentativas'    => ['regras' => ['observacao' => 'texto'], 'manter' => ['resultado' => COD]],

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
        'regras' => ['responsible_person' => 'nome', 'certificate_path' => 'arquivo', 'observations' => 'texto'],
        'manter' => ['responsible_body' => 'empresa calibradora (pessoa jurídica)'],
    ],
    'man_maintenance_plans'  => ['manter' => ['title' => INST, 'description' => INST]],
    'man_os_checklists'      => ['manter' => ['title' => INST, 'items' => INST]],
    'man_service_orders' => [
        'regras' => ['description' => 'texto', 'solution' => 'texto', 'observation' => 'texto', 'photo_path' => 'arquivo',
                     'signature_data' => 'nulo', 'anonymous_token' => 'token', 'tracking_token' => 'token',
                     'title' => 'texto_curto'],   // digitado por quem abre o chamado ("cadeira de rodas do paciente ...")
        'manter' => ['os_number' => COD, 'checklist_checked' => 'itens do checklist marcados'],
    ],
    'man_os_attachments' => ['regras' => ['file_path' => 'arquivo', 'file_name' => 'arquivo_nome'], 'manter' => ['type' => COD]],
    'man_os_history'     => ['regras' => ['user_name' => 'nome', 'details' => 'texto'], 'manter' => ['action' => COD]],
    'man_os_parts'       => ['manter' => []],
    'man_parts'          => ['manter' => ['code' => INST, 'name' => INST, 'description' => INST, 'unit' => INST, 'supplier' => 'fornecedor (pessoa jurídica)', 'location' => INST]],
    'man_stock_movements' => ['regras' => ['reason' => 'texto']],
    'man_technicians' => [
        'regras' => ['name' => 'nome', 'phone' => 'telefone', 'email' => 'email', 'crea' => 'registro'],
        'manter' => ['specialty' => INST],
    ],
    'man_qr_locations'   => ['regras' => ['token' => 'token'], 'manter' => ['name' => INST, 'description' => INST]],
    'man_cleaning_schedules'  => ['manter' => ['title' => INST, 'checklist_items' => INST, 'instructions' => INST]],
    'man_cleaning_executions' => [
        'regras' => ['executed_by_name' => 'nome', 'photo_path' => 'arquivo', 'signature_data' => 'nulo', 'observation' => 'texto'],
        'manter' => ['checked_items' => 'itens do checklist marcados'],
    ],
    'man_inspection_routes'     => ['manter' => ['title' => INST, 'description' => INST, 'locations' => INST]],
    'man_inspection_executions' => [
        'regras' => ['executed_by_name' => 'nome', 'results' => 'json_lista_vazia', 'photo_path' => 'arquivo', 'observation' => 'texto'],
    ],

    // ---- Meu espaço ---------------------------------------------------------
    'meu_email_contas'         => ['apagar' => 'caixa de e-mail pessoal (o login é o e-mail da pessoa)'],
    'meu_eventos'              => ['regras' => ['titulo' => 'texto_curto', 'descricao' => 'texto', 'local' => 'nulo'], 'manter' => ['cor' => ESTR]],
    'meu_notas'                => ['regras' => ['titulo' => 'texto_curto', 'conteudo' => 'html'], 'manter' => ['cor' => ESTR]],
    'meu_tarefas'              => ['regras' => ['titulo' => 'texto_curto', 'detalhe' => 'texto'], 'manter' => ['origem' => COD]],
    'meu_solicitacoes'         => ['regras' => ['titulo' => 'texto_curto', 'mensagem' => 'texto', 'resposta' => 'texto']],
    'meu_formularios'          => ['regras' => ['descricao' => 'texto'], 'manter' => ['titulo' => 'nome do formulário']],
    'meu_formulario_campos'    => ['manter' => ['rotulo' => 'pergunta do formulário', 'opcoes' => 'opções da pergunta', 'ajuda' => 'texto de ajuda da pergunta']],
    'meu_formulario_respostas' => ['regras' => ['resposta' => 'texto']],

    // ---- Planejamento -------------------------------------------------------
    'plan_plans'      => ['regras' => ['description' => 'texto'], 'manter' => ['title' => INST, 'sector' => INST]],
    'plan_plan_items' => [
        'regras' => ['description' => 'texto', 'how_text' => 'texto', 'responsible_name' => 'nome'],
        'manter' => ['title' => INST, 'where_text' => INST, 'indicator' => INST],
    ],
    'plan_boards'        => ['regras' => ['description' => 'texto'], 'manter' => ['name' => INST, 'labels' => ESTR]],
    'plan_board_columns' => ['manter' => ['name' => ESTR, 'color' => ESTR]],
    'plan_board_members' => ['manter' => []],
    'plan_board_cards' => [
        'regras' => ['description' => 'texto', 'checklist' => 'nulo', 'title' => 'texto_curto'],   // título digitado ("ligar para ...")
        'manter' => ['labels' => ESTR, 'color' => ESTR],
    ],
    'plan_card_comments'    => ['regras' => ['body' => 'texto']],
    'plan_diagrams'         => ['regras' => ['description' => 'texto', 'data' => 'diagrama_vazio', 'thumbnail_svg' => 'nulo'], 'manter' => ['title' => INST]],
    'plan_diagram_versions' => ['regras' => ['data' => 'diagrama_vazio', 'note' => 'texto'], 'manter' => ['title' => INST]],
    'plan_templates'        => ['manter' => ['name' => ESTR, 'description' => ESTR, 'icon' => ESTR, 'data' => 'modelos do sistema']],

    // ---- RH -----------------------------------------------------------------
    'rh_complaints'         => ['apagar' => 'canal de denúncias: o conteúdo sai inteiro'],
    'rh_complaint_messages' => ['apagar' => 'canal de denúncias: o conteúdo sai inteiro'],
    'rh_public_submissions' => ['apagar' => 'envios públicos de currículo: IP e e-mail'],
    'rh_employees' => [
        'regras' => ['full_name' => 'nome_funcionario', 'cpf' => 'cpf_funcionario', 'birth_date' => 'nascimento_adulto', 'phone' => 'telefone',
                     'email' => 'email', 'address_street' => 'endereco', 'address_number' => 'numero', 'address_complement' => 'nulo',
                     'address_neighborhood' => 'bairro', 'address_city' => 'cidade', 'address_state' => 'uf', 'address_zip' => 'cep',
                     'council_number' => 'registro', 'photo' => 'arquivo', 'notes' => 'texto'],
        'manter' => ['regional_council' => 'sigla do conselho (COREN, CRM...)'],
    ],
    'rh_user_profile'          => ['manter' => []],
    'rh_employee_dependents'   => ['regras' => ['full_name' => 'nome', 'cpf' => 'cpf_dependente', 'birth_date' => 'nascimento_dependente', 'notes' => 'texto']],
    'rh_employee_documents'    => ['regras' => ['file_path' => 'arquivo', 'file_original_name' => 'arquivo_nome', 'notes' => 'texto', 'title' => 'texto_curto']],
    'rh_employee_records'      => ['regras' => ['description' => 'texto', 'old_value' => 'texto', 'new_value' => 'texto']],
    'rh_employee_scores'       => ['apagar' => 'pontuações por pessoa (dado de RH; não servem a teste)'],
    'rh_employee_compliments'  => ['apagar' => 'elogios: quem elogiou, o quê e quando (dado de RH; não servem a teste)'],
    'rh_employee_vaccines' => [
        'regras' => ['batch' => 'lote', 'reason' => 'texto', 'file_path' => 'arquivo', 'file_original_name' => 'arquivo_nome', 'notes' => 'texto'],
        'manter' => ['dose_label' => COD, 'manufacturer' => 'fabricante da vacina', 'result' => 'resultado da sorologia (código: reagente/não reagente)'],
    ],
    'rh_vaccines'          => ['manter' => ['key' => ESTR, 'name' => ESTR, 'target' => ESTR, 'schedule' => ESTR, 'dose_schedule_days' => ESTR,
        'dose_min_gap_days' => ESTR, 'dose_min_from_first_days' => ESTR, 'validity_rule' => ESTR, 'serology' => ESTR, 'notes' => ESTR, 'sources' => ESTR]],
    'rh_vaccine_requests'  => ['regras' => ['message' => 'texto', 'employee_note' => 'texto']],
    'rh_medical_certificates' => ['apagar' => 'atestados: data, dias, CID e médico (dado de saúde; não servem a teste)'],
    'rh_salary_history'    => ['apagar' => 'histórico salarial (não serve a teste)'],
    'rh_warnings'          => ['apagar' => 'advertências: tipo e data (dado disciplinar; não servem a teste)'],
    'rh_digital_signatures' => ['apagar' => 'assinaturas de documentos pessoais: o que a pessoa assinou, quando, IP e navegador'],
    'rh_candidates' => [
        'regras' => ['full_name' => 'nome', 'email' => 'email', 'phone' => 'telefone', 'cpf' => 'cpf_candidato', 'experience' => 'texto',
                     'resume_path' => 'arquivo', 'notes' => 'texto', 'access_token' => 'token', 'lgpd_consent_ip' => 'ip'],
        'manter' => ['area' => 'área de interesse (rótulo)'],
    ],
    'rh_candidate_progress' => ['regras' => ['notes' => 'texto']],
    'rh_recruitment_jobs'   => ['manter' => ['title' => INST, 'description' => INST, 'requirements' => INST]],
    'rh_recruitment_steps'  => ['manter' => ['name' => INST, 'description' => INST]],
    'rh_departments'        => ['manter' => ['name' => INST, 'description' => INST]],
    'rh_job_positions'      => ['manter' => ['title' => INST, 'description' => INST]],
    'rh_announcements' => [
        'regras' => ['title' => 'texto_curto', 'summary' => 'texto', 'body' => 'texto', 'body_html' => 'html', 'image_path' => 'arquivo',
                     'attachment_path' => 'arquivo', 'attachment_name' => 'arquivo_nome'],
    ],
    'rh_announcement_reads'   => ['manter' => []],
    'rh_expirations'          => ['regras' => ['description' => 'texto', 'file_path' => 'arquivo', 'title' => 'texto_curto']],   // título digitado ("ASO de ...")
    'rh_expiration_history'   => ['regras' => ['notes' => 'texto']],
    'rh_schedules'            => ['regras' => ['title' => 'texto_curto', 'description' => 'texto'], 'manter' => ['color' => ESTR]],
    'rh_shifts'               => ['regras' => ['notes' => 'texto']],
    'rh_shift_templates'      => ['manter' => ['name' => ESTR, 'color' => ESTR]],
    'rh_vacations'            => ['regras' => ['notes' => 'texto']],
    'rh_requests'             => ['regras' => ['subject' => 'texto_curto', 'body' => 'texto', 'response' => 'texto']],
    'rh_training_catalog'     => ['manter' => ['title' => INST, 'description' => INST, 'category' => INST]],
    'rh_training_records'     => ['regras' => ['certificate_path' => 'arquivo', 'notes' => 'texto', 'title' => 'texto_curto']],   // digitado por registro
    'rh_onboarding_templates' => ['manter' => ['name' => INST]],
    'rh_onboarding_template_items' => ['manter' => ['title' => INST, 'description' => INST, 'responsible_role' => INST]],
    'rh_onboarding_progress'  => ['regras' => ['notes' => 'texto']],
    'rh_rewards'              => ['regras' => ['image_path' => 'arquivo'], 'manter' => ['name' => INST, 'description' => INST]],
    'rh_reward_redemptions'   => ['apagar' => 'resgates de brindes pagos com as pontuações apagadas'],
    'rh_surveys'              => ['manter' => ['title' => INST, 'description' => INST]],
    'rh_survey_questions'     => ['manter' => ['question' => 'pergunta da pesquisa', 'options' => 'opções da pergunta', 'help_text' => 'ajuda da pergunta']],
    'rh_survey_responses'     => ['regras' => ['answer' => 'texto']],
    'rh_survey_participations' => ['manter' => []],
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

/**
 * Ordem: funcionários (embaralhados e com as datas deslocadas), depois o
 * vínculo conta ↔ funcionário (embaralhado), depois as contas (o login novo é
 * o CPF novo do funcionário ligado agora); o resto em ordem alfabética.
 */
const PRIMEIRAS = ['rh_employees', 'rh_user_profile', 'users'];

// ---------------------------------------------------------------------------

$args = array_slice($argv, 1);
if ($args === ['--catalogo']) {
    echo json_encode(['regras' => REGRAS, 'tabelas' => CATALOGO, 'tratamentos' => TRATAMENTOS, 'revisar_a_mao' => REVISAR_A_MAO,
        'config_manter' => CONFIG_MANTER, 'tipos_texto' => TIPOS_TEXTO],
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

$desconhecidas = [];       // tabelas fora do catálogo
$naoClassificadas = [];    // colunas de texto fora do catálogo, em tabela conhecida
foreach ($colunas as $tabela => $cols) {
    if (!isset(CATALOGO[$tabela])) {
        $desconhecidas[] = $tabela;
        continue;
    }
    $def = CATALOGO[$tabela];
    if (isset($def['apagar'])) {
        continue;
    }
    foreach ($cols as $col => $info) {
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

/**
 * As tabelas "do funcionário" (tabela => coluna com o id dele): a ficha e
 * toda tabela que fica e tem employee_id. As datas delas andam juntas, por
 * pessoa. Tabela nova com employee_id entra sozinha.
 * @return array<string,string>
 */
function tabelas_por_funcionario(array $colunas): array
{
    $t = isset($colunas['rh_employees']) ? ['rh_employees' => 'id'] : [];
    foreach ($colunas as $tabela => $cols) {
        if ($tabela !== 'rh_user_profile' && isset($cols['employee_id']) && isset(CATALOGO[$tabela]) && !isset(CATALOGO[$tabela]['apagar'])) {
            $t[$tabela] = 'employee_id';
        }
    }
    return $t;
}
$porFuncionario = tabelas_por_funcionario($colunas);

/**
 * Tabelas SEM employee_id ligadas por chave estrangeira a uma tabela do
 * funcionário (ex.: rh_expiration_history → rh_expirations). As datas delas
 * repetem datas da pessoa — a validade nova da renovação é a validade atual
 * do vencimento — e andam junto com ela: paradas, "data original − data
 * deslocada" entregava o deslocamento. Tabela nova assim entra sozinha.
 * @return array<string, array{0:string,1:string,2:string}> tabela => [coluna da chave, tabela do funcionário, coluna referenciada]
 */
function tabelas_ligadas_ao_funcionario(PDO $pdo, string $banco, array $colunas, array $porFuncionario): array
{
    $st = $pdo->prepare('SELECT table_name, column_name, referenced_table_name, referenced_column_name FROM information_schema.key_column_usage
                          WHERE table_schema = ? AND referenced_table_name IS NOT NULL ORDER BY table_name, column_name');
    $st->execute([$banco]);
    $r = [];
    foreach ($st->fetchAll() as $k) {
        $k = array_change_key_case($k, CASE_LOWER);
        $t = (string) $k['table_name'];
        $ref = (string) $k['referenced_table_name'];
        if (isset($r[$t]) || isset($porFuncionario[$t]) || !isset($porFuncionario[$ref]) || !isset($colunas[$t])
            || in_array($t, ['rh_user_profile', 'users', 'enf_cirurgias', 'enf_tentativas'], true)
            || !isset(CATALOGO[$t]) || isset(CATALOGO[$t]['apagar'])) {
            continue;
        }
        $r[$t] = [(string) $k['column_name'], $ref, (string) $k['referenced_column_name']];
    }
    return $r;
}
$ligadas = tabelas_ligadas_ao_funcionario($pdo, $banco, $colunas, $porFuncionario);

/** As tabelas cujas datas andam: as do funcionário, as ligadas a elas, as contas, as cirurgias e as tentativas. @return list<string> */
function tabelas_deslocadas(array $colunas, array $porFuncionario, array $ligadas): array
{
    return array_values(array_filter(array_merge(array_keys($porFuncionario), array_keys($ligadas), ['users', 'enf_cirurgias', 'enf_tentativas']),
        fn (string $t) => isset($colunas[$t])));
}
$deslocadas = tabelas_deslocadas($colunas, $porFuncionario, $ligadas);

/**
 * Colunas de registro do sistema (TRATAMENTOS registro_do_sistema): data/hora
 * que o banco grava sozinho — DEFAULT CURRENT_TIMESTAMP ou ON UPDATE.
 * @return list<string>
 */
function colunas_de_registro(array $cols): array
{
    $r = [];
    foreach ($cols as $c => $i) {
        if (in_array($i['data_type'], ['date', 'datetime', 'timestamp'], true)
            && (stripos((string) ($i['column_default'] ?? ''), 'current_timestamp') === 0 || stripos((string) ($i['extra'] ?? ''), 'on update') !== false)) {
            $r[] = $c;
        }
    }
    return $r;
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

echo "\n  Quase-identificadores (TRATAMENTOS):\n";
printf("    datas de %d funcionário(s) andam para trás %d a %d dias (sorteio por pessoa), em %d tabela(s): %s\n",
    contar($pdo, 'rh_employees'), DESLOCAMENTO_PESSOA[0], DESLOCAMENTO_PESSOA[1], count($porFuncionario) + count($ligadas),
    implode(', ', array_merge(array_keys($porFuncionario), array_map(fn ($t, $l) => "{$t} (por {$l[1]})", array_keys($ligadas), $ligadas))));
printf("    cargo + setor, gênero e contrato embaralhados entre %d funcionário(s)\n", contar($pdo, 'rh_employees'));
printf("    vínculo conta ↔ funcionário embaralhado em %d conta(s)\n", contar($pdo, 'rh_user_profile', 'employee_id IS NOT NULL'));
printf("    último acesso de %d conta(s) anda para trás %d a %d dias\n", contar($pdo, 'users'), DESLOCAMENTO_PESSOA[0], DESLOCAMENTO_PESSOA[1]);
printf("    Busca Fonada: datas de %d cirurgia(s) andam para trás %d a %d dias; procedimento sorteado do catálogo\n",
    contar($pdo, 'enf_cirurgias'), DESLOCAMENTO_CIRURGIA[0], DESLOCAMENTO_CIRURGIA[1]);
$nReg = 0;
foreach ($deslocadas as $t) {
    $nReg += count(colunas_de_registro($colunas[$t]));
}
printf("    %d coluna(s) de registro do sistema (created_at, updated_at...) em %d tabela(s) com datas deslocadas viram o dia da anonimização\n",
    $nReg, count($deslocadas));
echo "    LIMITE: " . TRATAMENTOS['limite'] . ".\n";
echo "\n  Texto livre que FICA na cópia — revise à mão antes de liberar (linhas com texto):\n";
foreach (REVISAR_A_MAO as $tc => $motivo) {
    [$t, $c] = explode('.', $tc);
    if (isset($colunas[$t][$c])) {
        printf("    %-36s %d — %s\n", $tc, contar($pdo, $t, "`{$c}` IS NOT NULL AND `{$c}` <> ''"), $motivo);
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

if ($naoClassificadas) {
    recusar("há colunas de texto fora do catálogo (acima). Classifique cada uma em CATALOGO, no próprio script, e rode de novo.");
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
// O dia da anonimização: o valor neutro das colunas de registro do sistema
// (registro_do_sistema) e a marca ambiente.anonimizado_em — só o dia, sem a hora.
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
        'nome_paciente'         => $seVazio($corta("CONCAT('Paciente Fictício ', {$id})")),
        'email'                 => $seVazio($corta("CONCAT('" . prefixo_email($col) . "', {$id}, '@teste.invalid')")),
        'telefone'              => $seVazio($corta("CONCAT('(00) 90000-', LPAD({$id} % 10000, 4, '0'))")),
        'texto'                 => $seVazio($corta("'[removido na anonimização]'")),
        'texto_curto'           => $seVazio($corta("CONCAT('Registro anonimizado ', {$id})")),
        'html'                  => $seVazio("'<p>[conteúdo removido na anonimização]</p>'"),
        'nulo', 'segredo'       => $nulo ? 'NULL' : "''",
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
        'lote'                  => $seVazio($corta("'LOTE-ANON'")),
        // Só do id: o nascimento fica de fora de deslocar_datas (não anda com a pessoa).
        'nascimento_adulto'     => "IF({$c} IS NULL, NULL, DATE_ADD('1970-01-01', INTERVAL ({$id} * 97) % 11680 DAY))",
        'nascimento_dependente' => "IF({$c} IS NULL, NULL, DATE_ADD('2005-01-01', INTERVAL ({$id} * 53) % 5840 DAY))",
        'salario'               => "IF({$c} IS NULL, NULL, 1500 + ({$id} % 40) * 125)",
        'id_moodle'             => "IF({$c} IS NULL, NULL, 900000 + {$id})",
        'json_lista_vazia'      => "'[]'",
        'canal_nome'            => "IF(`type` = 'direct', CONCAT('dm-', {$id}), IF(`is_general` = 1, 'Geral', " . $corta("CONCAT('Canal ', {$id})") . '))',
        'canal_slug'            => "IF(`type` = 'direct', CONCAT('dm-', {$id}), IF(`is_general` = 1 AND {$c} = 'geral', {$c}, " . $corta("CONCAT('canal-', {$id})") . '))',
        'equipe_nome'           => $corta("CONCAT('Equipe ', {$id})"),
        'equipe_slug'           => $corta("CONCAT('equipe-', {$id})"),
        'diagrama_vazio'        => "'{\"v\":1,\"canvas\":{\"w\":1400,\"h\":900,\"grid\":20},\"nodes\":[],\"edges\":[]}'",
        default                 => null,   // senha, login, cpf_*, nome_medico, procedimento, config: em PHP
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

/** Tabela temporária (só desta conexão; some no fim) com um deslocamento sorteado por id. */
function sortear_deslocamentos(PDO $pdo, string $tmp, array $ids, array $faixa): void
{
    $pdo->exec("CREATE TEMPORARY TABLE `{$tmp}` (pessoa BIGINT UNSIGNED PRIMARY KEY, dias INT NOT NULL)");
    foreach (array_chunk(array_values(array_unique(array_map('intval', $ids))), 500) as $lote) {
        $pdo->exec("INSERT INTO `{$tmp}` (pessoa, dias) VALUES "
            . implode(', ', array_map(fn (int $id) => '(' . $id . ', ' . random_int($faixa[0], $faixa[1]) . ')', $lote)));
    }
}

/**
 * As colunas de data/hora da tabela andam para trás o deslocamento da pessoa
 * (a coluna $chave aponta para ela na tabela temporária $tmp). Não andam: as
 * de $exceto, as que têm regra no catálogo (o nascimento fictício: andando,
 * "data fictícia − data na cópia" entregava o deslocamento) e as de registro
 * do sistema (essas viram o valor neutro em neutralizar_registro). Nas
 * colunas com hora, a hora vira 00:00:00: linhas de pessoas diferentes com a
 * mesma hora ao segundo vieram do mesmo instante (uma rodada do cron, um
 * lote) e entregariam a diferença entre os deslocamentos.
 * @param list<string> $exceto colunas que ficam como estão
 */
function deslocar_datas(PDO $pdo, string $tabela, array $cols, string $chave, string $tmp, array $exceto = []): int
{
    $exceto = array_merge($exceto, array_keys(CATALOGO[$tabela]['regras'] ?? []), colunas_de_registro($cols));
    $datas = array_keys(array_filter($cols, fn (array $i, string $c) => in_array($i['data_type'], ['date', 'datetime', 'timestamp'], true)
        && !in_array($c, $exceto, true), ARRAY_FILTER_USE_BOTH));
    if ($datas === [] || !isset($cols[$chave])) {
        return 0;
    }
    $sets = array_map(function (string $c) use ($cols) {
        $novo = $cols[$c]['data_type'] === 'date' ? "t.`{$c}` - INTERVAL d.dias DAY" : "CAST(DATE(t.`{$c}`) - INTERVAL d.dias DAY AS DATETIME)";
        return "t.`{$c}` = IF(t.`{$c}` IS NULL OR t.`{$c}` < '1000-01-01', t.`{$c}`, {$novo})";
    }, $datas);
    return (int) $pdo->exec("UPDATE `{$tabela}` t JOIN `{$tmp}` d ON d.pessoa = t.`{$chave}` SET " . implode(', ', $sets));
}

/**
 * As colunas de registro do sistema (created_at, updated_at...) de uma tabela
 * com datas deslocadas viram o dia da anonimização em TODAS as linhas. Roda
 * por último na tabela: o ON UPDATE das trocas anteriores gravou a hora de
 * agora nelas, e este UPDATE, que as cita, não dispara o ON UPDATE de novo.
 */
function neutralizar_registro(PDO $pdo, string $tabela, array $cols, string $neutro): void
{
    $reg = colunas_de_registro($cols);
    if ($reg !== []) {
        $pdo->prepare("UPDATE `{$tabela}` SET " . implode(', ', array_map(fn (string $c) => "`{$c}` = ?", $reg)))
            ->execute(array_fill(0, count($reg), $neutro));
    }
}

/**
 * "Quem fez" (created_by, approved_by, verified_by...) nas tabelas do
 * funcionário: a conta da própria pessoa vira a conta ligada a ela agora;
 * qualquer outra conta (o RH que aprovou, a chefia...) fica vazia — ela
 * religaria a ficha à conta e ao papel de quem a atende. $junta liga a linha
 * ao funcionário quando a tabela não tem a coluna dele (tabelas ligadas).
 */
function remapear_quem_fez(PDO $pdo, string $tabela, array $cols, string $chave, string $junta = ''): void
{
    foreach ($cols as $c => $i) {
        if (preg_match('/_by$/', $c) && in_array($i['data_type'], ['int', 'bigint', 'mediumint', 'smallint'], true)) {
            $pdo->exec("UPDATE `{$tabela}` t {$junta} LEFT JOIN anon_conta a ON a.employee_id = {$chave}
                           SET t.`{$c}` = IF(a.antiga IS NOT NULL AND t.`{$c}` = a.antiga, a.nova, NULL)
                         WHERE t.`{$c}` IS NOT NULL");
        }
    }
}

/**
 * Tabela ligada (tabelas_ligadas_ao_funcionario): as datas andam com a pessoa
 * da linha referenciada, e o "quem fez" segue a mesma regra das tabelas do
 * funcionário. anon_ligada (temporária desta conexão): linha => dias e funcionário.
 */
function tratar_ligada(PDO $pdo, string $tabela, array $cols, array $lig, array $porFuncionario, ?string $pk): void
{
    [$fk, $ref, $refCol] = $lig;
    if ($pk === null) {
        throw new LogicException("tabela {$tabela} ligada ao funcionário sem chave numérica");
    }
    $pdo->exec('DROP TEMPORARY TABLE IF EXISTS anon_ligada');
    $pdo->exec('CREATE TEMPORARY TABLE anon_ligada (pessoa BIGINT UNSIGNED PRIMARY KEY, dias INT NOT NULL, funcionario INT UNSIGNED NOT NULL)');
    $pdo->exec("INSERT INTO anon_ligada (pessoa, dias, funcionario)
                SELECT t.`{$pk}`, d.dias, d.pessoa FROM `{$tabela}` t
                  JOIN `{$ref}` r ON r.`{$refCol}` = t.`{$fk}`
                  JOIN anon_pessoa d ON d.pessoa = r.`{$porFuncionario[$ref]}`");
    remapear_quem_fez($pdo, $tabela, $cols, 'l.funcionario', "LEFT JOIN anon_ligada l ON l.pessoa = t.`{$pk}`");
    deslocar_datas($pdo, $tabela, $cols, $pk, 'anon_ligada');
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

// Sorteios (só na memória e em tabelas temporárias desta conexão: nada disso
// fica gravado na cópia). O que impede recalcular o deslocamento a partir da
// própria cópia — e o limite disso — está no comentário do início do arquivo.
if (isset($colunas['rh_employees'])) {
    sortear_deslocamentos($pdo, 'anon_pessoa', $pdo->query('SELECT id FROM rh_employees')->fetchAll(PDO::FETCH_COLUMN), DESLOCAMENTO_PESSOA);
}
if (isset($colunas['users'])) {
    sortear_deslocamentos($pdo, 'anon_conta_dias', $pdo->query('SELECT id FROM users')->fetchAll(PDO::FETCH_COLUMN), DESLOCAMENTO_PESSOA);
}
if (isset($colunas['enf_cirurgias'])) {
    sortear_deslocamentos($pdo, 'anon_cirurgia', $pdo->query('SELECT id FROM enf_cirurgias')->fetchAll(PDO::FETCH_COLUMN), DESLOCAMENTO_CIRURGIA);
}
// O vínculo conta ↔ funcionário embaralhado: anon_conta diz, por funcionário,
// a conta que era dele (antiga) e a que passa a ser (nova).
$pdo->exec('CREATE TEMPORARY TABLE anon_conta (employee_id INT UNSIGNED PRIMARY KEY, antiga INT UNSIGNED NULL, nova INT UNSIGNED NULL)');
if (isset($colunas['rh_user_profile'])) {
    $vinculos = $pdo->query('SELECT user_id, employee_id FROM rh_user_profile WHERE employee_id IS NOT NULL ORDER BY user_id')->fetchAll();
    $novos = embaralhar(array_column($vinculos, 'employee_id'));
    $conta = [];
    foreach ($vinculos as $i => $v) {
        $conta[(int) $v['employee_id']]['antiga'] = (int) $v['user_id'];
        $conta[(int) $novos[$i]]['nova'] = (int) $v['user_id'];
    }
    $insConta = $pdo->prepare('INSERT INTO anon_conta (employee_id, antiga, nova) VALUES (?, ?, ?)');
    foreach ($conta as $emp => $c) {
        $insConta->execute([$emp, $c['antiga'] ?? null, $c['nova'] ?? null]);
    }
}

$cpfNovo = [];   // employee_id => CPF novo (só na memória)
$feitos = [];
foreach ($ordem as $tabela) {
    $def = CATALOGO[$tabela];
    $cols = $colunas[$tabela];
    $especial = isset($porFuncionario[$tabela]) || isset($ligadas[$tabela])
        || in_array($tabela, ['rh_user_profile', 'users', 'enf_cirurgias', 'enf_tentativas'], true);
    if (!isset($def['apagar']) && empty($def['regras']) && !$especial) {
        continue;
    }
    $pdo->beginTransaction();
    try {
        if (isset($def['apagar'])) {
            $n = $pdo->exec("DELETE FROM `{$tabela}`");
            $feitos[] = sprintf('%-32s %d linha(s) apagada(s)', $tabela, $n);
            $pdo->commit();
            continue;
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
        // Login e nome de quem tem conta: antes do UPDATE em massa, que troca o nome.
        if ($tabela === 'users') {
            $sets[] = '`two_factor_enabled` = 0';
            if (isset($cols['password_changed_at'])) {
                // A senha de teste é de hoje (o portal derruba sessão anterior a
                // ela); só o dia, como as colunas de registro.
                $sets[] = '`password_changed_at` = ' . $pdo->quote($NEUTRO);
            }
        }
        if ($sets) {
            $pdo->exec("UPDATE `{$tabela}` SET " . implode(', ', $sets));
        }
        foreach ($emPhp as $col => $regra) {
            regra_em_php($pdo, $tabela, $col, $regra, $cols, $id);
        }
        // Quase-identificadores (TRATAMENTOS).
        $extra = '';
        if ($tabela === 'rh_employees') {
            embaralhar_funcionarios($pdo, $cols);
            $extra .= '; cargo/setor, gênero e contrato embaralhados';
        }
        if ($tabela === 'rh_user_profile') {
            $pdo->exec('UPDATE rh_user_profile SET employee_id = NULL WHERE employee_id IS NOT NULL');
            $pdo->exec('UPDATE rh_user_profile p JOIN anon_conta a ON a.nova = p.user_id SET p.employee_id = a.employee_id');
            if (isset($cols['department_id'])) {
                $pdo->exec('UPDATE rh_user_profile p JOIN rh_employees e ON e.id = p.employee_id SET p.department_id = e.department_id');
            }
            $extra .= '; vínculo conta ↔ funcionário embaralhado';
        }
        if ($tabela === 'users') {
            // password_changed_at fica no dia de hoje (a senha de teste acabou de ser gravada).
            deslocar_datas($pdo, 'users', $cols, 'id', 'anon_conta_dias', ['password_changed_at']);
            $extra .= '; último acesso deslocado';
        }
        if (isset($porFuncionario[$tabela])) {
            remapear_quem_fez($pdo, $tabela, $cols, "t.`{$porFuncionario[$tabela]}`");
            if ($tabela === 'rh_shifts' && isset($cols['department_id'])) {
                $pdo->exec('UPDATE rh_shifts s JOIN rh_employees e ON e.id = s.employee_id SET s.department_id = e.department_id');
            }
            deslocar_datas($pdo, $tabela, $cols, $porFuncionario[$tabela], 'anon_pessoa');
            $extra .= '; datas deslocadas por funcionário';
        }
        if (isset($ligadas[$tabela])) {
            tratar_ligada($pdo, $tabela, $cols, $ligadas[$tabela], $porFuncionario, $id);
            $extra .= "; datas deslocadas com o funcionário (por {$ligadas[$tabela][1]})";
        }
        if ($tabela === 'enf_cirurgias') {
            deslocar_datas($pdo, $tabela, $cols, 'id', 'anon_cirurgia');
            $extra .= '; datas deslocadas por cirurgia';
        }
        if ($tabela === 'enf_tentativas') {
            deslocar_datas($pdo, $tabela, $cols, 'cirurgia_id', 'anon_cirurgia');
            $extra .= '; datas deslocadas com a cirurgia';
        }
        if (in_array($tabela, $deslocadas, true) && colunas_de_registro($cols) !== []) {
            neutralizar_registro($pdo, $tabela, $cols, $NEUTRO);
            $extra .= '; registro do sistema no dia de hoje';
        }
        $feitos[] = sprintf('%-32s %d linha(s) reescrita(s)%s', $tabela, contar($pdo, $tabela), $extra);
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        // Só a classe e o código: a mensagem do banco pode trazer um valor da linha.
        fwrite(STDERR, "\nFalhou na tabela {$tabela} (" . get_class($e) . ' ' . $e->getCode() . "); ela ficou como estava.\n"
            . "As tabelas anteriores já foram anonimizadas. Corrija e rode de novo (o script pode ser repetido).\n");
        exit(1);
    }
}

/** As regras que precisam de PHP (CPF com dígito verificador, login, mapa de médicos, configuração, senha). */
function regra_em_php(PDO $pdo, string $tabela, string $col, string $regra, array $cols, ?string $id): void
{
    global $cpfNovo, $HASH_TESTE;
    switch ($regra) {
        case 'senha':
            $pdo->prepare("UPDATE `{$tabela}` SET `{$col}` = ? WHERE `{$col}` IS NOT NULL")->execute([$HASH_TESTE]);
            return;
        case 'cpf_funcionario':
        case 'cpf_dependente':
        case 'cpf_candidato':
            $base = ['cpf_funcionario' => 100, 'cpf_dependente' => 300000, 'cpf_candidato' => 600000][$regra];
            $upd = $pdo->prepare("UPDATE `{$tabela}` SET `{$col}` = ? WHERE `{$id}` = ?");
            // Primeiro um valor provisório único (o índice único de CPF não
            // pode ver dois iguais no meio da troca).
            $pdo->exec("UPDATE `{$tabela}` SET `{$col}` = CONCAT('t', `{$id}`) WHERE `{$col}` IS NOT NULL AND `{$col}` <> ''");
            foreach ($pdo->query("SELECT `{$id}` FROM `{$tabela}` WHERE `{$col}` IS NOT NULL AND `{$col}` <> ''")->fetchAll(PDO::FETCH_COLUMN) as $rid) {
                $n = $base + (int) $rid;
                if ($n > 999999) {
                    throw new RuntimeException('id fora da faixa de CPF fictício');
                }
                $cpf = amb_cpf($n);
                $upd->execute([$cpf, $rid]);
                if ($tabela === 'rh_employees') {
                    $cpfNovo[(int) $rid] = $cpf;
                }
            }
            return;
        case 'login':
            login_ficticio($pdo);
            return;
        case 'nome_medico':
            medicos_ficticios($pdo);
            return;
        case 'procedimento':
            procedimentos_ficticios($pdo, $tabela, $col, $cols, $id);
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
 * CPF dele: o login vira o CPF fictício novo (a regra "login = CPF" continua
 * valendo, e o reenvio da senha padrão funciona com o nascimento fictício).
 * Roda depois de rh_employees (o CPF antigo já saiu de lá: a comparação usa o
 * login atual, que ainda é o CPF antigo, contra o vínculo).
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

/** O mesmo nome de médico vira o mesmo nome fictício em enf_medicos e enf_cirurgias (as duas de uma vez). */
function medicos_ficticios(PDO $pdo): void
{
    static $feito = false;
    if ($feito) {
        return;
    }
    $feito = true;
    $tabelas = [];
    foreach (['enf_medicos' => 'nome', 'enf_cirurgias' => 'medico'] as $t => $c) {
        if ((int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = '{$t}'")->fetchColumn()) {
            $tabelas[$t] = $c;
        }
    }
    // Primeiro lê tudo (id => nome atual), depois troca linha a linha: trocar
    // "WHERE nome = ?" em sequência encadearia um nome já trocado num seguinte.
    $linhas = [];
    $nomes = [];
    foreach ($tabelas as $t => $c) {
        foreach ($pdo->query("SELECT id, `{$c}` AS n FROM `{$t}` WHERE `{$c}` IS NOT NULL AND `{$c}` <> ''")->fetchAll() as $r) {
            $linhas[$t][(int) $r['id']] = (string) $r['n'];
            $nomes[(string) $r['n']] = true;
        }
    }
    $lista = array_keys($nomes);
    sort($lista);
    // Numeração sorteada: em ordem alfabética, "Médico Fictício 1" seria o primeiro nome real da lista.
    $mapa = array_combine($lista, array_map(fn ($i) => 'Médico Fictício ' . ($i + 1), embaralhar(array_keys($lista)))) ?: [];
    foreach ($tabelas as $t => $c) {
        // Provisório único antes (enf_medicos.nome é UNIQUE e a numeração
        // sorteada pode trocar dois nomes de lugar numa segunda rodada).
        $pdo->exec("UPDATE `{$t}` SET `{$c}` = CONCAT('tmp-anon-', id) WHERE `{$c}` IS NOT NULL AND `{$c}` <> ''");
        $upd = $pdo->prepare("UPDATE `{$t}` SET `{$c}` = ? WHERE id = ?");
        foreach ($linhas[$t] ?? [] as $rid => $n) {
            $upd->execute([$mapa[$n], $rid]);
        }
    }
}

/**
 * Procedimento da Busca Fonada sorteado do catálogo ativo (enf_procedimentos), com a
 * mesma indicação de prótese da cirurgia (o prazo de vigilância continua
 * fazendo sentido); sem catálogo, um rótulo genérico.
 */
function procedimentos_ficticios(PDO $pdo, string $tabela, string $col, array $cols, ?string $id): void
{
    global $colunas;
    if ($id === null) {
        throw new LogicException('procedimento sem chave numérica');
    }
    $cat = [0 => [], 1 => []];
    if (isset($colunas['enf_procedimentos'])) {
        $temProt = isset($colunas['enf_procedimentos']['protese_padrao']);
        $soAtivos = isset($colunas['enf_procedimentos']['ativo']) ? ' WHERE ativo = 1' : '';
        foreach ($pdo->query('SELECT nome' . ($temProt ? ', protese_padrao' : '') . ' FROM enf_procedimentos' . $soAtivos)->fetchAll() as $r) {
            $cat[(int) ($r['protese_padrao'] ?? 0) ? 1 : 0][] = (string) $r['nome'];
        }
    }
    $todos = array_merge($cat[0], $cat[1]);
    $len = (int) ($cols[$col]['character_maximum_length'] ?? 0);
    $upd = $pdo->prepare("UPDATE `{$tabela}` SET `{$col}` = ? WHERE `{$id}` = ?");
    $temProtese = isset($cols['protese']);
    foreach ($pdo->query("SELECT `{$id}` AS id" . ($temProtese ? ', protese' : '') . " FROM `{$tabela}`")->fetchAll() as $r) {
        $lista = $cat[(int) ($r['protese'] ?? 0) ? 1 : 0] ?: $todos;
        $novo = $lista ? $lista[random_int(0, count($lista) - 1)] : 'Procedimento anonimizado';
        $upd->execute([$len > 0 ? mb_substr($novo, 0, $len) : $novo, $r['id']]);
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
$pdo->prepare('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)')
    ->execute([AMB_MARCA_ANONIMIZADO, $HOJE]);   // só o dia (TRATAMENTOS registro_do_sistema)

echo "\nFeito:\n";
foreach ($feitos as $f) {
    echo "  {$f}\n";
}
echo "\nCópia anonimizada. Senha de todas as contas com senha do portal: " . AMB_SENHA_TESTE . " (só vale no ambiente de testes).\n"
   . "Logins: 'admin' (o primeiro administrador), 'usuario<id>', 'moodle<id>' e, para funcionários, o CPF fictício novo\n"
   . "(o vínculo conta ↔ funcionário foi embaralhado: a ficha ligada a cada conta é outra). Os CPFs da cópia são fictícios,\n"
   . "gerados do número interno (000.XXX.XXX-XX com dígitos válidos), fora do padrão 000.000.0XX do banco fictício, que só tem 99 números.\n"
   . "ANTES de liberar para os testadores: revise à mão as colunas de texto livre listadas acima (\"revise à mão\").\n"
   . "A cópia continua sendo dado pessoal (LIMITE, acima): banco só para a TI, testadores só pela tela.\n";
