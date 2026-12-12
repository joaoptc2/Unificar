<?php
/**
 * Sessão / autenticação do módulo DOCUMENTOS — adaptador do núcleo.
 *
 * A sessão única é iniciada pelo core/bootstrap.php e o login acontece nas
 * telas do núcleo (?m=auth&a=login). Estas funções mantêm a API procedural
 * legada do módulo, delegando para Core\Auth e para as variáveis de sessão
 * garantidas pelo núcleo (user_id, user_name, user_email, hospital_id, ...).
 *
 * Autorização: o núcleo define $GLOBALS['MODULE_PERMS'] por request e expõe
 * core_can('<recurso>.<ação>') / core_require('<recurso>.<ação>').
 *
 * Contexto de SETOR: o módulo tem um seletor global (topo de todas as
 * páginas) com os setores EM QUE O USUÁRIO ESTÁ INCLUÍDO (doc_user_sectors)
 * mais a opção "Todos os setores" (id 0) — que significa "todos os MEUS
 * setores", não todos os do hospital. O setor escolhido fica em
 * $_SESSION['doc_sector_id'] e estreita ainda mais as listagens.
 * Quem administra o hospital inteiro (sectors.view_all ou administrador da
 * plataforma) vê todos os setores. Ver models/sector.php.
 */

/**
 * No-op — a sessão já foi iniciada pelo núcleo (Core\Session::start()).
 * Mantida apenas para compatibilidade de assinatura.
 */
function session_init() {
    // intencionalmente vazio
}

// ── Autenticação ────────────────────────────────────────────────────────────

function is_logged_in() {
    return Core\Auth::check();
}

/**
 * Exige autenticação — redireciona para o login central do núcleo.
 */
function require_login() {
    if (!is_logged_in()) {
        core_redirect('index.php?m=auth&a=login');
    }
}

// ── Dados do usuário (sessão do núcleo) ─────────────────────────────────────

function get_user_id()    { return (int) ($_SESSION['user_id'] ?? 0); }
function get_user_name()  { return $_SESSION['user_name']  ?? ''; }
function get_user_email() { return $_SESSION['user_email'] ?? ''; }

function get_hospital_id()   { return (int) ($_SESSION['hospital_id'] ?? 0); }
function get_hospital_name() { return $_SESSION['hospital_name'] ?? ''; }

// ── Contexto de setor (namespace doc_ na sessão compartilhada) ──────────────

/** Setor em foco (0 = "Todos os setores", sem filtro). */
function get_sector_id()    { return (int) ($_SESSION['doc_sector_id'] ?? 0); }
function get_sector_name()  { return (string) ($_SESSION['doc_sector_name'] ?? ''); }

function switch_sector_context($sector_id, $sector_name) {
    $_SESSION['doc_sector_id']   = (int) $sector_id;
    $_SESSION['doc_sector_name'] = (string) $sector_name;
    return true;
}

/**
 * Garante que o contexto de setor da sessão é válido: se o setor escolhido
 * foi removido/desativado, volta para "Todos os setores". Também limpa
 * chaves legadas da sessão (doc_user_sectors).
 * Chamada no entry do módulo, após os models estarem carregados.
 */
function doc_sectors_ensure_loaded() {
    if (!is_logged_in()) return;
    unset($_SESSION['doc_user_sectors']);
    $sid = get_sector_id();
    if ($sid <= 0) {
        $_SESSION['doc_sector_id']   = 0;
        $_SESSION['doc_sector_name'] = '';
        return;
    }
    try {
        $s = sector_find($sid);
    } catch (Exception $ex) {
        $s = null;
    }
    // O setor precisa existir, estar ativo, ser desta unidade E estar no
    // escopo do usuário. A última condição é o que impede que um setor
    // gravado na sessão continue valendo depois de o vínculo ser removido.
    if (!$s || empty($s['is_active'])
        || (int) $s['hospital_id'] !== get_hospital_id()
        || !doc_sector_allowed($sid)) {
        switch_sector_context(0, '');
    } else {
        $_SESSION['doc_sector_name'] = $s['name'];
    }
}

// ── Flash messages (namespace do módulo) ────────────────────────────────────
//
// set_flash() guarda TEXTO: _doc_flash_html() (helpers.php) escapa na saída,
// então nome de indicador, título e afins entram direto na mensagem. Antes o
// aviso saía como HTML e "Plano de ação vinculado a "<nome>"" rodava o script
// que alguém pusesse no nome do indicador. Só o que já é HTML montado de
// propósito — e com cada pedaço vindo de dado passado por e() — usa
// set_flash_html(): os erros juntados com <br>, o nome do modelo em <strong>.

function set_flash($type, $message) {
    $_SESSION['doc_flash'][$type] = $message;
}

function set_flash_html($type, $html) {
    $_SESSION['doc_flash'][$type] = ['html' => (string) $html];
}

function get_flash($type) {
    $msg = $_SESSION['doc_flash'][$type] ?? null;
    unset($_SESSION['doc_flash'][$type]);
    return $msg;
}

function has_flash($type) {
    return !empty($_SESSION['doc_flash'][$type]);
}
