<?php

declare(strict_types=1);

namespace Core;

/**
 * Sanitizador de HTML por lista de permissão (DOM) para conteúdo produzido
 * pelo editor de documentos (Documentos, Intranet, layouts, comunicados…).
 *
 * Mantém o que o Quill gera (parágrafos, títulos, listas com data-list,
 * span com classes ql-*, cores em style, links, imagens inclusive
 * data:image, tabelas) e descarta scripts, elementos ativos (svg, iframe,
 * object, meta, link, base, form…), manipuladores on*, URLs com esquema
 * perigoso (javascript:, vbscript:, data:text…) e CSS com url()/expression().
 * Usa Dom\HTMLDocument (PHP >= 8.4) e cai para DOMDocument nas versões
 * anteriores; sem DOM disponível, reduz a um strip_tags conservador.
 */
final class HtmlSanitizer
{
    private const ALLOWED_TAGS = [
        'p','br','hr','strong','b','em','i','u','s','strike','del','ins','sub','sup','small','mark',
        'span','div','h1','h2','h3','h4','h5','h6','ul','ol','li','blockquote','pre','code','a','img',
        'table','thead','tbody','tfoot','tr','td','th','caption','colgroup','col','dl','dt','dd',
        'figure','figcaption','section','article','header','footer','address','cite','q','abbr','kbd','samp','var','time',
    ];

    /** Elementos removidos COM o conteúdo (ativos / não textuais). */
    private const DROP_WITH_CONTENT = [
        'script','style','iframe','frame','frameset','object','embed','applet','svg','math',
        'template','noscript','meta','link','base','form','input','button','select','textarea',
        'option','title','head','xml','video','audio','source','track','canvas','map','area','slot','portal',
    ];

    private const ALLOWED_ATTRS = [
        '*'        => ['class','style','title','dir','lang','align','valign','width','height'],
        'a'        => ['href','target','rel','name'],
        'img'      => ['src','alt'],
        'td'       => ['colspan','rowspan'],
        'th'       => ['colspan','rowspan','scope'],
        'ol'       => ['start','type'],
        'li'       => ['value','data-list'],
        'col'      => ['span'],
        'colgroup' => ['span'],
        'time'     => ['datetime'],
    ];

    /** Sanitiza um fragmento HTML. $legacyDom força DOMDocument (testes). */
    public static function clean(string $html, bool $legacyDom = false): string
    {
        if (trim($html) === '') {
            return '';
        }
        // 1ª passada: filtro rápido por regex (script/iframe/object/embed/form/style/select/math, on*, javascript:)
        $html = self::quickFilter($html);
        $html = self::imageAsImg($html);

        $doc = self::parse($html, $legacyDom);
        if ($doc === null) {
            return strip_tags($html, '<p><br><strong><b><em><i><u><s><ul><ol><li><h1><h2><h3><h4><h5><h6><blockquote><pre><code><table><thead><tbody><tr><td><th><span><div><sub><sup><hr>');
        }

        self::walk($doc[1]);

        return self::serialize($doc);
    }

    /**
     * Confere de novo os elementos e atributos de um HTML que JÁ passou pelo
     * clean() e depois recebeu texto de fora — as variáveis do layout
     * ({{titulo}}, {{autor}}...), que o DocLayout substitui DEPOIS da
     * sanitização. Um <a href="{{titulo}}"> passa pelo filtro ("{{titulo}}"
     * parece endereço relativo) e um documento intitulado
     * "javascript:alert(1)//" virava href="javascript:..." no papel — que o
     * PHP serve sem CSP, inclusive na cópia pública sem login (achado seg-06
     * do piloto; no app novo, refiltrarAtributos, divergência D24). O mesmo
     * vale para style="{{titulo}}" com "background:url(//terceiro/...)".
     *
     * Devolve o PRÓPRIO texto quando a caminhada não muda nada (a saída de
     * sempre, byte a byte), ou o resultado da caminhada: o atributo que não
     * passa sai, como em qualquer outro caminho. Sem o filtro rápido, como o
     * porte: o valor substituído chega escapado (core_e) e não abre tag nem
     * fecha aspas — só o valor do atributo precisa da regra de novo.
     */
    public static function recheck(string $html, bool $legacyDom = false): string
    {
        if (trim($html) === '') {
            return $html;
        }
        $doc = self::parse($html, $legacyDom);
        if ($doc === null) {
            return self::clean($html, $legacyDom);
        }
        $antes = self::serialize($doc);
        self::walk($doc[1]);
        $depois = self::serialize($doc);
        return $antes === $depois ? $html : $depois;
    }

    /**
     * Há "{{" dentro de alguma tag? Lê o HTML que o próprio sanitizador
     * serializou: no texto, '<' sai como "&lt;"; dentro da tag, só os valores
     * entre aspas duplas podem ter '>' (o '"' do valor sai como "&quot;").
     * Igual ao variavelDentroDeTag() do app novo.
     */
    public static function placeholderInTag(string $html): bool
    {
        if (!str_contains($html, '{{')) {
            return false;
        }
        $dentro = false;
        $aspas = false;
        $n = strlen($html);
        for ($k = 0; $k < $n; $k++) {
            $c = $html[$k];
            if (!$dentro) {
                if ($c === '<') {
                    $dentro = true;
                }
            } elseif ($c === '{' && $k + 1 < $n && $html[$k + 1] === '{') {
                return true;
            } elseif ($aspas) {
                if ($c === '"') {
                    $aspas = false;
                }
            } elseif ($c === '"') {
                $aspas = true;
            } elseif ($c === '>') {
                $dentro = false;
            }
        }
        return false;
    }

    /**
     * A árvore do fragmento: [documento, body, é HTML5]. Dom\HTMLDocument
     * (PHP >= 8.4) ou DOMDocument; null se nenhum DOM montar.
     * @return array{0: object, 1: object, 2: bool}|null
     */
    private static function parse(string $html, bool $legacyDom): ?array
    {
        $dom = null;
        $root = null;
        $isHtml5 = false;
        $prev = libxml_use_internal_errors(true);
        try {
            if (!$legacyDom && class_exists('Dom\HTMLDocument')) {
                $dom  = \Dom\HTMLDocument::createFromString('<!DOCTYPE html><html><body>' . $html . '</body></html>', LIBXML_NOERROR, 'UTF-8');
                $root = $dom->body;
                $isHtml5 = true;
            } else {
                $dom = new \DOMDocument('1.0', 'UTF-8');
                $dom->loadHTML('<?xml encoding="utf-8" ?><html><body>' . $html . '</body></html>', LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
                $root = $dom->getElementsByTagName('body')->item(0);
            }
        } catch (\Throwable) {
            $dom = null;
        }
        libxml_clear_errors();
        libxml_use_internal_errors($prev);
        return $dom && $root ? [$dom, $root, $isHtml5] : null;
    }

    /** O conteúdo do body serializado (innerHTML no HTML5; saveHTML de cada filho no DOMDocument). */
    private static function serialize(array $doc): string
    {
        [$dom, $root, $isHtml5] = $doc;
        if ($isHtml5) {
            return (string) $root->innerHTML;
        }
        $out = '';
        foreach ($root->childNodes as $c) {
            $out .= $dom->saveHTML($c);
        }
        return $out;
    }

    /**
     * Filtro rápido por regex (compatível com o comportamento anterior do núcleo).
     *
     * select e math saem aqui, antes do parser, como script e style: o bloco
     * inteiro até o fechamento e a tag de abertura solta. Os dois já eram
     * removidos com o conteúdo pela caminhada, mas o QUE fica de fora deles
     * dependia do parser: o lexbor do PHP 8.4 (Dom\HTMLDocument) segue a regra
     * nova do <select> da especificação HTML (conteúdo do select montado como
     * no corpo, <input> fecha o select e reabre a formatação: "<select><s><input>"
     * deixava um <s> de fora), o parse5 do app novo e os navegadores mais
     * antigos seguem a regra antiga; e o lexbor fecha um <h1> com um <mi> do
     * MathML aberto, o que a especificação não faz. Sem as duas tags, os dois
     * parsers montam a mesma árvore (docs/correcoes-php84.md#4-sanitizador-php-84-e-o-porte).
     */
    public static function quickFilter(string $html): string
    {
        $html = preg_replace('#<\s*(script|iframe|object|embed|form|style|select|math)\b[^>]*>.*?<\s*/\s*\1\s*>#is', '', $html) ?? $html;
        $html = preg_replace('#<\s*(script|iframe|object|embed|form|select|math)\b[^>]*/?\s*>#i', '', $html) ?? $html;
        $html = preg_replace('/\son\w+\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', $html) ?? $html;
        $html = preg_replace('/\s(href|src)\s*=\s*(["\']?)\s*javascript:[^"\'>\s]*\2/i', ' $1="#"', $html) ?? $html;
        return $html;
    }

    /**
     * "<image" vira "<img" antes do parser — o que a especificação HTML manda
     * o parser fazer ("image" é "img"). O lexbor do PHP 8.4 faz isso no corpo,
     * mas dentro de tabela (fora de célula e de legenda) descarta a tag em vez
     * de pôr a imagem antes da tabela, como manda a especificação e fazem o
     * parse5 do app novo e os navegadores ("<table><image src=a>" saía
     * "<table></table>"). Só a tag: "<image" seguido de espaço, "/" ou ">",
     * os fins de nome de tag do tokenizador ("<image-x>" é outro elemento).
     */
    private static function imageAsImg(string $html): string
    {
        return preg_replace('#<image(?=[\t\n\f\r />])#i', '<img', $html) ?? $html;
    }

    /** Percorre em pós-ordem (filhos antes) para poder remover/desembrulhar nós. */
    private static function walk(object $node): void
    {
        $children = [];
        foreach ($node->childNodes as $c) {
            $children[] = $c;
        }
        foreach ($children as $child) {
            $type = $child->nodeType;
            if ($type === XML_ELEMENT_NODE) {
                $tag = strtolower((string) $child->localName);
                if (in_array($tag, self::DROP_WITH_CONTENT, true) || str_contains($tag, ':')) {
                    $node->removeChild($child);
                    continue;
                }
                if (!in_array($tag, self::ALLOWED_TAGS, true)) {
                    self::walk($child);
                    while ($child->firstChild) {
                        $node->insertBefore($child->firstChild, $child);
                    }
                    $node->removeChild($child);
                    continue;
                }
                self::walk($child);
                self::attrs($child, $tag);
            } elseif ($type === XML_COMMENT_NODE || $type === XML_PI_NODE || $type === XML_CDATA_SECTION_NODE) {
                $node->removeChild($child);
            }
        }
    }

    private static function attrs(object $el, string $tag): void
    {
        $ok = array_merge(self::ALLOWED_ATTRS['*'], self::ALLOWED_ATTRS[$tag] ?? []);
        $attrs = [];
        foreach ($el->attributes as $a) {
            $attrs[] = [(string) $a->nodeName, (string) $a->nodeValue];
        }
        foreach ($attrs as [$name, $value]) {
            $lname = strtolower($name);
            if (!in_array($lname, $ok, true) || str_starts_with($lname, 'on')) {
                $el->removeAttribute($name);
                continue;
            }
            if ($lname === 'href' || $lname === 'src') {
                $new = self::url($value, $lname === 'src');
                if ($new === null) {
                    $el->removeAttribute($name);
                    continue;
                }
            } elseif ($lname === 'style') {
                $new = self::style($value);
                if ($new === '') {
                    $el->removeAttribute($name);
                    continue;
                }
            } elseif ($lname === 'class') {
                $new = trim(preg_replace('/[^A-Za-z0-9_\- ]+/', '', $value) ?? '');
                if ($new === '') {
                    $el->removeAttribute($name);
                    continue;
                }
            } elseif ($lname === 'target') {
                $new = in_array($value, ['_blank', '_self'], true) ? $value : '_blank';
            } elseif (in_array($lname, ['colspan','rowspan','width','height','start','value','span'], true)) {
                $new = preg_replace('/[^0-9%.]/', '', $value) ?? '';
                if ($new === '') {
                    $el->removeAttribute($name);
                    continue;
                }
            } else {
                $new = preg_replace('/[\x00-\x1F\x7F]/', '', $value) ?? '';
            }
            if ($new !== $value) {
                $el->setAttribute($name, $new);
            }
        }
        if ($tag === 'a' && $el->getAttribute('target') === '_blank') {
            $el->setAttribute('rel', 'noopener noreferrer');
        }
    }

    /**
     * URL de href/src: permite relativas, http(s), mailto, tel e (para src)
     * data:image/*. Qualquer outro esquema é rejeitado (null).
     *
     * O resultado sai sem caracteres de controle e sem espaço nas pontas, e
     * o que sobra vazio é rejeitado como o vazio de entrada: antes, um
     * endereço só de controles (href="&#127;", src=" \x01 ") virava
     * href="" — o trim() não tira o DEL nem os outros controles, a conferência
     * de vazio vinha antes da limpeza —, e uma segunda passada tirava o
     * atributo (a saída não era um ponto fixo do filtro). O mesmo com
     * " http://x" depois de tirar um controle da frente
     * (docs/correcoes-php84.md#5-endereco-vazio-no-sanitizador).
     */
    public static function url(string $value, bool $isSrc = false): ?string
    {
        $v = trim($value);
        if ($v === '') {
            return null;
        }
        $probe = strtolower(preg_replace('/[\x00-\x20\x7F]+|\x{FFFD}/u', '', $v) ?? $v);
        if (preg_match('/^([a-z][a-z0-9+.\-]*):/', $probe, $m)) {
            $scheme = $m[1];
            if ($scheme === 'data') {
                return $isSrc && preg_match('#^data:image/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,[a-z0-9+/=\s]+$#i', $v) ? $v : null;
            }
            if (!in_array($scheme, ['http', 'https', 'mailto', 'tel'], true)) {
                return null;
            }
        }
        $limpo = trim(preg_replace('/[\x00-\x1F\x7F]/', '', $v) ?? '');
        return $limpo === '' ? null : $limpo;
    }

    /**
     * Atributo style: bloqueia url(), expression(), import, binding e esquemas
     * — e as funções que buscam ou desenham uma imagem SEM url():
     * image-set()/-webkit-image-set() aceitam o endereço em string,
     * cross-fade(), element(), image() e src() também, e qualquer "data:".
     * Nenhum formato do editor usa isso. Antes, um style com
     * image-set('https://terceiro/x.png' 1x) buscava a imagem de terceiros no
     * navegador de quem lia (o papel do PHP não tem CSP) e, com
     * image-set('data:...'), fazia o navegador decodificar uma imagem enorme
     * (achado seg-02 do piloto; no app novo, divergência D25 — a mesma regra).
     */
    public static function style(string $value): string
    {
        $v = trim(preg_replace('/[\x00-\x1F\x7F]/', '', $value) ?? '');
        if ($v === '') {
            return '';
        }
        $probe = strtolower(preg_replace('/\s+/', '', $v) ?? $v);
        if (preg_match('/(url\(|expression|javascript:|vbscript:|@import|behavior|binding|<|>|\\\\|image-set\(|cross-fade\(|element\(|image\(|src\(|data:)/', $probe)) {
            return '';
        }
        return $v;
    }
}
