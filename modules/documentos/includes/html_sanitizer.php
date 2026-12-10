<?php
/**
 * Sanitizador de HTML do editor de documentos (conteúdo e capa).
 * Ponto único: doc_sanitize_html($html) — delega ao Core\HtmlSanitizer
 * (lista de permissão de tags/atributos via DOM), compartilhado com a
 * Intranet, os layouts e os demais módulos que usam o editor.
 */

function doc_sanitize_html($html, $force_legacy_dom = false) {
    return Core\HtmlSanitizer::clean((string) $html, (bool) $force_legacy_dom);
}

/**
 * Conteúdo da capa digitado no editor, ou '' quando não tem nada visível.
 * O Quill manda '<p><br></p>' com o campo vazio; gravado assim, o papel
 * achava que havia capa própria e não usava o modelo de capa do layout — a
 * capa saía em branco, sem o título. A Intranet já tratava assim
 * (modules/intranet/lib.php, intra_layout_fields_from_post).
 */
function doc_cover_html_or_empty($html) {
    $html = (string) $html;
    return trim(strip_tags($html)) !== '' || str_contains($html, '<img') ? $html : '';
}
