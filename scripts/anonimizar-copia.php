<?php
/**
 * Anonimiza uma CÓPIA da produção para o ambiente de testes.
 *
 * O padrão do ambiente de testes é o banco com dados fictícios
 * (scripts/ambiente-testes.php). Este script é a opção para quem preferir
 * testar com a estrutura real (setores, documentos, equipamentos, layouts):
 * troca por fictício todo dado pessoal e de saúde, apaga o que não serve a
 * teste nenhum (auditoria, logs, sessões, tokens, filas de e-mail, chat,
 * canal de denúncias) e redefine as senhas para a senha de teste.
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
    'cpf_funcionario'       => 'CPF fictício válido 000.XXX.XXX-XX (a partir de 000.000.1XX, longe do 000.000.0XX dos dados semeados)',
    'cpf_dependente'        => 'CPF fictício válido 000.3XX.XXX-XX',
    'cpf_candidato'         => 'CPF fictício válido 000.6XX.XXX-XX',
    'login'                 => "conta de funcionário com login = CPF: o CPF fictício novo; administrador: 'admin' / 'admin<id>'; do Moodle: 'moodle<id>'; outras: 'usuario<id>'",
    'email'                 => "'<prefixo><id>@teste.invalid' (domínio que não existe: nada é entregue)",
    'telefone'              => "'(00) 90000-<id>'",
    'texto'                 => "'[removido na anonimização]'",
    'texto_curto'           => "rótulo genérico ('Registro anonimizado')",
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
    'nascimento_adulto'     => 'data fictícia entre 1970 e 2002',
    'nascimento_dependente' => 'data fictícia entre 2005 e 2021',
    'salario'               => 'valor fictício (1.500 a 6.375)',
    'id_moodle'             => '900000 + id (continua "conta do Moodle", sem apontar para ninguém de lá)',
    'lote'                  => "'LOTE-ANON'",
    'json_lista_vazia'      => "'[]' (JSON com observações livres)",
    'diagrama_vazio'        => 'diagrama vazio (os nós de um organograma têm nomes de pessoas)',
    'canal_nome'            => "'Canal <id>'; o canal geral vira 'Geral' e as conversas diretas 'dm-<id>' (elas são achadas pelos membros, não pelo nome)",
    'canal_slug'            => "'canal-<id>'; 'geral' fica (é o canal padrão em chat_settings); conversas diretas 'dm-<id>'",
    'equipe_nome'           => "'Equipe <id>'",
    'equipe_slug'           => "'equipe-<id>'",
    'config'                => 'só ficam as chaves de configuração conhecidas e sem segredo (lista CONFIG_MANTER); o resto sai',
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
                     'phone' => 'telefone', 'two_factor_secret' => 'segredo', 'moodle_user_id' => 'id_moodle'],
        'manter' => ['job_title' => 'cargo (rótulo do hospital)', 'sector' => 'setor (rótulo do hospital)'],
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
                     'observacoes' => 'texto', 'responsavel_ccih' => 'nome'],
        'manter' => ['procedimento' => 'procedimento do catálogo', 'contato_resultado' => COD, 'contato60_resultado' => COD, 'contato90_resultado' => COD],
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
                     'signature_data' => 'nulo', 'anonymous_token' => 'token', 'tracking_token' => 'token'],
        'manter' => ['os_number' => COD, 'title' => 'título do chamado (equipamento/serviço)', 'checklist_checked' => 'itens do checklist marcados'],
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
        'regras' => ['description' => 'texto', 'checklist' => 'nulo'],
        'manter' => ['title' => 'título do cartão', 'labels' => ESTR, 'color' => ESTR],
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
    'rh_employee_documents'    => ['regras' => ['file_path' => 'arquivo', 'file_original_name' => 'arquivo_nome', 'notes' => 'texto'], 'manter' => ['title' => 'tipo de documento (RG, CTPS...)']],
    'rh_employee_records'      => ['regras' => ['description' => 'texto', 'old_value' => 'texto', 'new_value' => 'texto']],
    'rh_employee_scores'       => ['regras' => ['reason' => 'texto'], 'manter' => ['category' => COD]],
    'rh_employee_compliments'  => ['regras' => ['message' => 'texto', 'compliment_from' => 'nome']],
    'rh_employee_vaccines' => [
        'regras' => ['batch' => 'lote', 'reason' => 'texto', 'file_path' => 'arquivo', 'file_original_name' => 'arquivo_nome', 'notes' => 'texto'],
        'manter' => ['dose_label' => COD, 'manufacturer' => 'fabricante da vacina', 'result' => 'resultado da sorologia (código: reagente/não reagente)'],
    ],
    'rh_vaccines'          => ['manter' => ['key' => ESTR, 'name' => ESTR, 'target' => ESTR, 'schedule' => ESTR, 'dose_schedule_days' => ESTR,
        'dose_min_gap_days' => ESTR, 'dose_min_from_first_days' => ESTR, 'validity_rule' => ESTR, 'serology' => ESTR, 'notes' => ESTR, 'sources' => ESTR]],
    'rh_vaccine_requests'  => ['regras' => ['message' => 'texto', 'employee_note' => 'texto']],
    'rh_medical_certificates' => ['regras' => ['cid' => 'nulo', 'doctor_name' => 'nome', 'doctor_crm' => 'nulo', 'notes' => 'texto', 'file_path' => 'arquivo']],
    'rh_salary_history'    => ['regras' => ['salary' => 'salario', 'reason' => 'texto']],
    'rh_warnings'          => ['regras' => ['reason' => 'texto', 'witnesses' => 'texto', 'file_path' => 'arquivo']],
    'rh_digital_signatures' => [
        'regras' => ['document_title' => 'texto_curto', 'signer_ip' => 'ip', 'signer_user_agent' => 'nulo'],
        'manter' => ['document_type' => COD, 'content_hash' => HASH],
    ],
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
    'rh_expirations'          => ['regras' => ['description' => 'texto', 'file_path' => 'arquivo'], 'manter' => ['title' => 'tipo de vencimento (ASO, conselho...)']],
    'rh_expiration_history'   => ['regras' => ['notes' => 'texto']],
    'rh_schedules'            => ['regras' => ['title' => 'texto_curto', 'description' => 'texto'], 'manter' => ['color' => ESTR]],
    'rh_shifts'               => ['regras' => ['notes' => 'texto']],
    'rh_shift_templates'      => ['manter' => ['name' => ESTR, 'color' => ESTR]],
    'rh_vacations'            => ['regras' => ['notes' => 'texto']],
    'rh_requests'             => ['regras' => ['subject' => 'texto_curto', 'body' => 'texto', 'response' => 'texto']],
    'rh_training_catalog'     => ['manter' => ['title' => INST, 'description' => INST, 'category' => INST]],
    'rh_training_records'     => ['regras' => ['certificate_path' => 'arquivo', 'notes' => 'texto'], 'manter' => ['title' => 'nome do treinamento']],
    'rh_onboarding_templates' => ['manter' => ['name' => INST]],
    'rh_onboarding_template_items' => ['manter' => ['title' => INST, 'description' => INST, 'responsible_role' => INST]],
    'rh_onboarding_progress'  => ['regras' => ['notes' => 'texto']],
    'rh_rewards'              => ['regras' => ['image_path' => 'arquivo'], 'manter' => ['name' => INST, 'description' => INST]],
    'rh_reward_redemptions'   => ['regras' => ['notes' => 'texto', 'response' => 'texto']],
    'rh_surveys'              => ['manter' => ['title' => INST, 'description' => INST]],
    'rh_survey_questions'     => ['manter' => ['question' => 'pergunta da pesquisa', 'options' => 'opções da pergunta', 'help_text' => 'ajuda da pergunta']],
    'rh_survey_responses'     => ['regras' => ['answer' => 'texto']],
    'rh_survey_participations' => ['manter' => []],
];

/**
 * Chaves de configuração que ficam (as outras saem: e-mail, senhas, chave da
 * API do assistente, caixa IMAP e qualquer chave que o catálogo não conheça —
 * o sistema volta ao padrão de cada uma). Prefixo termina em '.' ou '_'.
 */
const CONFIG_MANTER = [
    'settings' => ['brand.', 'backup.', 'cleanup.', 'security.', 'seguranca.', 'notifications.poll_', 'chat.', 'enf.',
                   'rh.birthdays.', 'cron.', 'mail.layout.', 'default_hospital_id', 'org_name', 'ia.modelo', 'ia.teto_centavos',
                   'ambiente.'],
    'chat_settings'       => ['max_upload_size', 'default_channel', 'delete_window_seconds', 'moderator_bypass'],
    'doc_system_settings' => [],
];

const TIPOS_TEXTO = ['char', 'varchar', 'tinytext', 'text', 'mediumtext', 'longtext', 'json',
                     'tinyblob', 'blob', 'mediumblob', 'longblob', 'binary', 'varbinary'];

/** Ordem: funcionários antes de usuários (o login novo é o CPF novo); o resto em ordem alfabética. */
const PRIMEIRAS = ['rh_employees', 'users'];

// ---------------------------------------------------------------------------

$args = array_slice($argv, 1);
if ($args === ['--catalogo']) {
    echo json_encode(['regras' => REGRAS, 'tabelas' => CATALOGO, 'config_manter' => CONFIG_MANTER, 'tipos_texto' => TIPOS_TEXTO],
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

$st = $pdo->prepare("SELECT c.table_name, c.column_name, c.data_type, c.is_nullable, c.character_maximum_length, c.column_key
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

/** Quantas linhas a tabela tem. */
function contar(PDO $pdo, string $tabela, string $where = '1'): int
{
    return (int) $pdo->query("SELECT COUNT(*) FROM `{$tabela}` WHERE {$where}")->fetchColumn();
}

/** Linhas de uma tabela de configuração que saem (chave fora de CONFIG_MANTER). */
function config_sai(string $tabela, string $chave): bool
{
    foreach (CONFIG_MANTER[$tabela] ?? [] as $p) {
        $prefixo = str_ends_with($p, '.') || str_ends_with($p, '_');
        if ($prefixo ? str_starts_with($chave, $p) : $chave === $p) {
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
        'texto_curto'           => $seVazio($corta("'Registro anonimizado'")),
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
        default                 => null,   // senha, login, cpf_*, nome_medico, config: em PHP
    };
}
function prefixo_email(string $col): string
{
    return $col === 'to_email' ? 'destino' : 'contato';
}

$cpfNovo = [];   // employee_id => CPF novo (só na memória)
$feitos = [];
foreach ($ordem as $tabela) {
    $def = CATALOGO[$tabela];
    $cols = $colunas[$tabela];
    if (!isset($def['apagar']) && empty($def['regras'])) {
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
        foreach ($def['regras'] as $col => $regra) {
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
                $sets[] = '`password_changed_at` = NOW()';
            }
        }
        if ($sets) {
            $pdo->exec("UPDATE `{$tabela}` SET " . implode(', ', $sets));
        }
        foreach ($emPhp as $col => $regra) {
            regra_em_php($pdo, $tabela, $col, $regra, $cols, $id);
        }
        $feitos[] = sprintf('%-32s %d linha(s) reescrita(s)', $tabela, contar($pdo, $tabela));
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
    $mapa = array_combine($lista, array_map(fn ($i) => 'Médico Fictício ' . ($i + 1), array_keys($lista))) ?: [];
    foreach ($tabelas as $t => $c) {
        $upd = $pdo->prepare("UPDATE `{$t}` SET `{$c}` = ? WHERE id = ?");
        foreach ($linhas[$t] ?? [] as $rid => $n) {
            $upd->execute([$mapa[$n], $rid]);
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
$pdo->prepare('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)')
    ->execute([AMB_MARCA_ANONIMIZADO, date('Y-m-d H:i:s')]);

echo "\nFeito:\n";
foreach ($feitos as $f) {
    echo "  {$f}\n";
}
echo "\nCópia anonimizada. Senha de todas as contas com senha do portal: " . AMB_SENHA_TESTE . " (só vale no ambiente de testes).\n"
   . "Logins: 'admin' (o primeiro administrador), 'usuario<id>', 'moodle<id>' e, para funcionários, o CPF fictício novo.\n";
