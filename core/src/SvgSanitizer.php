<?php

declare(strict_types=1);

namespace Core;

/**
 * Limpeza do SVG enviado na Aparência como logo, logo para fundo escuro,
 * favicon ou fundo do login (correção urgente U8, 23/12/2026).
 *
 * Até a U8 a limpeza era por expressões regulares (Branding::sanitizeSvg) e
 * deixava passar um <s:script> com o prefixo s ligado ao espaço de nomes do
 * SVG e uma entidade de DTD que se expandia em <script>. O arquivo vai para
 * uploads/branding e, aberto direto numa aba, rodava script na origem do
 * portal com a sessão de quem abriu.
 *
 * Agora o texto é lido por um parser XML de verdade (DOMDocument, sem rede,
 * sem DTD, sem expandir entidade) e o arquivo gravado é REESCRITO a partir da
 * árvore lida — nunca o original. As regras e as listas de permissões são as
 * do app novo (webapp/apps/api/src/nucleo/aparencia/svg.ts, XA3 de
 * webapp/docs/porte-aparencia.md), para os dois aceitarem e recusarem os
 * mesmos arquivos:
 *
 *  - recusado ANTES do parser: UTF-8 inválido, declaração XML com outra
 *    codificação, qualquer DOCTYPE ou ENTITY (o único tolerado é o DOCTYPE
 *    público do SVG 1.1 sem subconjunto interno, que editores antigos
 *    gravam: ele sai do texto antes de o parser ver qualquer DOCTYPE);
 *  - recusado depois: XML malformado (inclusive entidade que não seja das
 *    cinco do XML ou numérica), CDATA, instrução de processamento, raiz que
 *    não seja <svg> sem prefixo, aninhamento acima de 256 ou mais de 100 000
 *    elementos, e o que só serve a ataque, em QUALQUER espaço de nomes:
 *    script, handler, listener, animate*, set, atributo on* e javascript:;
 *  - a árvore é percorrida por namespaceURI + localName, nunca pelo prefixo:
 *    fica só elemento do espaço de nomes do SVG que esteja na lista; o resto
 *    (metadados do Inkscape, foreignObject, image, a, iframe…) sai com o
 *    conteúdo, e comentário sai;
 *  - atributo: só os da lista; href/xlink:href só "#id" (senão recusa);
 *    url(…) só url(#id) (senão recusa); data:, vbscript: e expression(
 *    recusam; o estilo (<style> e atributo style) passa pelo CssSanitizer
 *    (o mesmo filtro do CSS livre) e não pode ter "\" nem regra "@".
 *
 * clean() devolve o SVG reescrito (UTF-8, com a declaração XML) ou null, e a
 * tela responde "SVG inválido ou com conteúdo não permitido.".
 */
final class SvgSanitizer
{
    public const NS_SVG   = 'http://www.w3.org/2000/svg';
    public const NS_XLINK = 'http://www.w3.org/1999/xlink';
    private const NS_XML  = 'http://www.w3.org/XML/1998/namespace';

    public const MAX_ELEMENTOS   = 100000;
    public const MAX_PROFUNDIDADE = 256;

    /** Elementos de desenho aceitos (o resto sai com o conteúdo). Mesma lista do app. */
    private const ELEMENTOS = [
        'svg', 'g', 'defs', 'title', 'desc', 'symbol', 'use', 'switch',
        'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
        'text', 'tspan', 'textPath', 'linearGradient', 'radialGradient', 'stop',
        'clipPath', 'mask', 'pattern', 'marker', 'style', 'filter',
        'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite',
        'feDropShadow', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR',
        'feGaussianBlur', 'feMerge', 'feMergeNode', 'feMorphology', 'feOffset',
    ];

    /** Elementos que só existem para atacar: o arquivo inteiro é recusado. */
    private const PROIBIDOS = [
        'script', 'handler', 'listener', 'set',
        'animate', 'animateMotion', 'animateTransform', 'animateColor',
    ];

    /** Elementos em que um href "#id" faz sentido. */
    private const COM_REFERENCIA = ['use', 'linearGradient', 'radialGradient', 'pattern', 'textPath', 'filter'];

    /** Atributos de apresentação e geometria aceitos (os dos editores comuns). Mesma lista do app. */
    private const ATRIBUTOS = 'id class style transform d x y x1 y1 x2 y2 cx cy r rx ry fx fy fr width height viewBox '
        . 'preserveAspectRatio points pathLength fill fill-opacity fill-rule stroke stroke-width '
        . 'stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset '
        . 'stroke-opacity opacity offset stop-color stop-opacity gradientUnits gradientTransform '
        . 'spreadMethod clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits '
        . 'patternUnits patternContentUnits patternTransform font-family font-size font-weight '
        . 'font-style font-variant font-stretch text-anchor dominant-baseline alignment-baseline '
        . 'baseline-shift letter-spacing word-spacing text-decoration writing-mode dx dy rotate '
        . 'textLength lengthAdjust startOffset method spacing display visibility overflow color '
        . 'version enable-background filter filterUnits primitiveUnits in in2 result stdDeviation '
        . 'mode operator k1 k2 k3 k4 values type flood-color flood-opacity radius tableValues '
        . 'slope intercept amplitude exponent markerWidth markerHeight refX refY orient markerUnits '
        . 'marker-start marker-mid marker-end vector-effect paint-order shape-rendering '
        . 'text-rendering color-interpolation color-interpolation-filters isolation mix-blend-mode '
        . 'media href';

    /**
     * O DOCTYPE público do SVG 1.1 sem subconjunto interno — o "Salvar como
     * SVG" de editores antigos (Illustrator). Só no prólogo; é retirado do
     * texto antes do parser. A entidade do ataque mora no subconjunto
     * interno ("[ … ]"), que esta expressão não aceita.
     */
    private const DOCTYPE_PADRAO = '/^<!DOCTYPE[ \t\r\n]+svg(?:[ \t\r\n]+PUBLIC[ \t\r\n]+"[^"<>\[\]]*"[ \t\r\n]+"[^"<>\[\]]*")?[ \t\r\n]*>/';

    /** Nome de elemento ou atributo (o mesmo do leitor do app). */
    private const NOME = '/^[A-Za-z_][A-Za-z0-9_.-]*(?::[A-Za-z_][A-Za-z0-9_.-]*)?$/D';

    /** @var array<string, true>|null */
    private static ?array $atributos = null;

    /** O SVG reescrito, ou null quando não dá para confiar nele. */
    public static function clean(string $svg): ?string
    {
        $anterior = libxml_use_internal_errors(true);
        libxml_clear_errors();   // só os erros DESTE texto contam
        try {
            return self::limpar($svg);
        } catch (\DomainException $e) {
            return null;
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($anterior);
        }
    }

    private static function recusar(string $motivo): never
    {
        throw new \DomainException($motivo);
    }

    private static function limpar(string $fonte): string
    {
        if (!mb_check_encoding($fonte, 'UTF-8')) {
            self::recusar('UTF-8 inválido');
        }
        // BOM (até dois, como o leitor do app) e espaços antes da declaração
        // XML: o app os aceita, e o libxml recusaria a declaração fora do começo.
        for ($i = 0; $i < 2 && str_starts_with($fonte, "\xEF\xBB\xBF"); $i++) {
            $fonte = substr($fonte, 3);
        }
        $fonte = ltrim($fonte, " \t\r\n");
        if ($fonte === '') {
            self::recusar('vazio');
        }
        $texto = self::semDoctypePadrao($fonte);
        // Nenhum DOCTYPE nem ENTITY chega ao parser, nem dentro de comentário.
        if (stripos($texto, '<!DOCTYPE') !== false || stripos($texto, '<!ENTITY') !== false) {
            self::recusar('DOCTYPE ou ENTITY');
        }

        $doc = new \DOMDocument();
        // Sem LIBXML_NOENT (não expande entidade), sem DTDLOAD/DTDATTR (não lê
        // DTD), sem XINCLUDE, sem PARSEHUGE (ficam os tetos do libxml) e sem
        // rede (NONET).
        try {
            $ok = $doc->loadXML($texto, LIBXML_NONET);
        } catch (\ValueError $e) {
            self::recusar('texto que o parser não aceita');
        }
        foreach (libxml_get_errors() as $erro) {
            if ($erro->level >= LIBXML_ERR_ERROR) {
                self::recusar('XML malformado');
            }
        }
        if ($ok === false || $doc->doctype !== null) {
            self::recusar('XML malformado ou com DOCTYPE');
        }

        $raiz = $doc->documentElement;
        if (!$raiz instanceof \DOMElement || $raiz->localName !== 'svg' || (string) $raiz->prefix !== ''
            || ($raiz->namespaceURI !== null && $raiz->namespaceURI !== self::NS_SVG)) {
            self::recusar('raiz não é <svg>');
        }
        // Raiz sem xmlns (o app aceita e grava com o do SVG): os elementos sem
        // espaço de nomes contam como do SVG.
        $nsDesenho = $raiz->namespaceURI;

        // Fora da raiz só pode haver comentário (a declaração XML não é nó).
        foreach ($doc->childNodes as $no) {
            if ($no !== $raiz && $no->nodeType !== XML_COMMENT_NODE) {
                self::recusar('nó fora da raiz');
            }
        }

        $elementos = 0;
        self::varrer($raiz, 1, $elementos);

        $usaXlink = false;
        $corpo = self::escrever($raiz, $nsDesenho, $usaXlink, true);
        if ($usaXlink) {
            $corpo = preg_replace(
                '/^<svg xmlns="' . preg_quote(self::NS_SVG, '/') . '"/',
                '<svg xmlns="' . self::NS_SVG . '" xmlns:xlink="' . self::NS_XLINK . '"',
                $corpo,
                1
            ) ?? $corpo;
        }
        return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" . $corpo . "\n";
    }

    /**
     * Confere a declaração XML (só UTF-8) e retira do prólogo o DOCTYPE
     * público do SVG 1.1 sem subconjunto interno. Qualquer outro "<!" no
     * prólogo que não seja comentário fica, e é recusado logo depois.
     */
    private static function semDoctypePadrao(string $fonte): string
    {
        $i = 0;
        $n = strlen($fonte);
        if (preg_match('/^<\?xml[ \t\r\n?]/', $fonte) === 1) {
            $fim = strpos($fonte, '?>');
            if ($fim === false) {
                self::recusar('declaração XML aberta');
            }
            $decl = substr($fonte, 0, $fim);
            if (preg_match('/encoding\s*=\s*["\']([^"\']*)["\']/i', $decl, $m) === 1
                && preg_match('/^utf-?8$/i', $m[1]) !== 1) {
                self::recusar('codificação diferente de UTF-8');
            }
            $i = $fim + 2;
        }
        for (;;) {
            while ($i < $n && strpos(" \t\r\n", $fonte[$i]) !== false) {
                $i++;
            }
            if (substr_compare($fonte, '<!--', $i, 4) === 0) {
                $fim = strpos($fonte, '-->', $i + 4);
                if ($fim === false) {
                    return $fonte;   // o parser recusa
                }
                $i = $fim + 3;
                continue;
            }
            if (preg_match(self::DOCTYPE_PADRAO, substr($fonte, $i, 300), $m) === 1) {
                return substr($fonte, 0, $i) . substr($fonte, $i + strlen($m[0]));
            }
            return $fonte;
        }
    }

    /**
     * Percorre a árvore INTEIRA (inclusive o que vai ser descartado): tetos
     * de tamanho e profundidade, e o que só serve a ataque recusa o arquivo,
     * em qualquer espaço de nomes e com qualquer prefixo.
     */
    private static function varrer(\DOMElement $el, int $profundidade, int &$elementos): void
    {
        // O app só empilha elemento com fechamento separado: uma folha logo
        // abaixo do teto ainda passa lá, e passa aqui.
        if ($profundidade > self::MAX_PROFUNDIDADE + 1
            || ($profundidade === self::MAX_PROFUNDIDADE + 1 && $el->hasChildNodes())) {
            self::recusar('aninhamento fundo demais');
        }
        if (++$elementos > self::MAX_ELEMENTOS) {
            self::recusar('elementos demais');
        }
        // Nomes como o leitor do app aceita (ASCII, no máximo um prefixo).
        if (preg_match(self::NOME, $el->nodeName) !== 1) {
            self::recusar('nome de elemento');
        }
        if (in_array($el->localName, self::PROIBIDOS, true)) {
            self::recusar('elemento proibido');
        }
        foreach ($el->attributes as $a) {
            if (preg_match(self::NOME, $a->nodeName) !== 1) {
                self::recusar('nome de atributo');
            }
            if (preg_match('/^on/i', (string) $a->localName) === 1) {
                self::recusar('atributo de evento');
            }
            if (str_contains(strtolower(self::semControles((string) $a->value)), 'javascript:')) {
                self::recusar('valor com script');
            }
        }
        foreach ($el->childNodes as $filho) {
            switch ($filho->nodeType) {
                case XML_ELEMENT_NODE:
                    self::varrer($filho, $profundidade + 1, $elementos);
                    break;
                case XML_TEXT_NODE:
                case XML_COMMENT_NODE:
                    break;
                default:
                    // CDATA, instrução de processamento, referência a entidade.
                    self::recusar('nó não permitido');
            }
        }
    }

    private static function ehDesenho(\DOMElement $el, ?string $nsDesenho): bool
    {
        $ns = $el->namespaceURI;
        return ($ns === self::NS_SVG || ($ns === null && $nsDesenho === null))
            && in_array($el->localName, self::ELEMENTOS, true);
    }

    private static function escrever(\DOMElement $el, ?string $nsDesenho, bool &$usaXlink, bool $raiz): string
    {
        $nome = (string) $el->localName;
        $attrs = $raiz ? ' xmlns="' . self::NS_SVG . '"' : '';
        foreach ($el->attributes as $a) {
            $ns = $a->namespaceURI;
            $local = (string) $a->localName;
            $valor = (string) $a->value;
            if ($ns === self::NS_XML) {
                if ($local === 'space' && ($valor === 'preserve' || $valor === 'default')) {
                    $attrs .= ' xml:space="' . $valor . '"';
                }
                continue;
            }
            $xlink = $ns === self::NS_XLINK && $local === 'href';
            if ($xlink || ($ns === null && $local === 'href')) {
                if (!in_array($nome, self::COM_REFERENCIA, true)
                    || preg_match('/^#[A-Za-z_][A-Za-z0-9_.:-]*$/D', $valor) !== 1) {
                    self::recusar('referência que não é interna');
                }
                if ($xlink) {
                    $usaXlink = true;
                }
                $attrs .= ' ' . ($xlink ? 'xlink:href' : 'href') . '="' . self::escaparAtributo($valor) . '"';
                continue;
            }
            if ($ns !== null || !isset(self::atributos()[$local])) {
                continue;
            }
            if ($local === 'style') {
                $limpo = self::limparEstilo($valor);
                if ($limpo !== '') {
                    $attrs .= ' style="' . self::escaparAtributo($limpo) . '"';
                }
                continue;
            }
            self::conferirValor($valor);
            $attrs .= ' ' . $local . '="' . self::escaparAtributo($valor) . '"';
        }

        $conteudo = '';
        if ($nome === 'style') {
            $css = '';
            foreach ($el->childNodes as $f) {
                if ($f->nodeType === XML_ELEMENT_NODE) {
                    self::recusar('elemento dentro de <style>');
                }
                if ($f->nodeType === XML_TEXT_NODE) {
                    $css .= $f->nodeValue;
                }
            }
            $conteudo = self::escaparTexto(self::limparEstilo($css));
        } else {
            foreach ($el->childNodes as $f) {
                if ($f->nodeType === XML_TEXT_NODE) {
                    $conteudo .= self::escaparTexto((string) $f->nodeValue);
                } elseif ($f instanceof \DOMElement && self::ehDesenho($f, $nsDesenho)) {
                    $conteudo .= self::escrever($f, $nsDesenho, $usaXlink, false);
                }
                // Comentário e elemento fora da lista (ou de outro espaço de
                // nomes): fora, com o conteúdo.
            }
        }
        return '<' . $nome . $attrs . '>' . $conteudo . '</' . $nome . '>';
    }

    /** @return array<string, true> */
    private static function atributos(): array
    {
        return self::$atributos ??= array_fill_keys(explode(' ', self::ATRIBUTOS), true);
    }

    /** O valor sem os caracteres de controle e espaços (U+0000 a U+0020), como o navegador os ignora num esquema. */
    private static function semControles(string $v): string
    {
        return preg_replace('/[\x00-\x20]+/', '', $v) ?? '';
    }

    /** Valor que nunca entra: javascript:, vbscript:, expression(, data: e url() que não seja #id. */
    private static function conferirValor(string $valor): void
    {
        $plano = strtolower(self::semControles($valor));
        if (str_contains($plano, 'javascript:') || str_contains($plano, 'vbscript:') || str_contains($plano, 'expression(')) {
            self::recusar('valor com script');
        }
        if (str_contains($plano, 'data:')) {
            self::recusar('data: em atributo');
        }
        if (preg_match_all('/url\s*\(/i', $valor, $m, PREG_OFFSET_CAPTURE) > 0) {
            foreach ($m[0] as [$achado, $pos]) {
                $resto = substr($valor, $pos + strlen($achado));
                if (preg_match('/^\s*([\'"]?)#[A-Za-z_][A-Za-z0-9_.:-]*\1\s*\)/', $resto) !== 1) {
                    self::recusar('url() externo');
                }
            }
        }
    }

    private static function limparEstilo(string $css): string
    {
        if (str_contains($css, '\\')) {
            self::recusar('escape em estilo');
        }
        $limpo = CssSanitizer::clean($css);
        if (str_contains($limpo, '@')) {
            self::recusar('regra @ em estilo');
        }
        self::conferirValor($limpo);
        return $limpo;
    }

    /** O \r só chega aqui por "&#13;" (o parser troca o \r\n do arquivo por \n): volta como referência. */
    private static function escaparTexto(string $t): string
    {
        return str_replace(['&', '<', '>', "\r"], ['&amp;', '&lt;', '&gt;', '&#13;'], $t);
    }

    private static function escaparAtributo(string $t): string
    {
        return str_replace(['"', "\t", "\n"], ['&quot;', '&#9;', '&#10;'], self::escaparTexto($t));
    }
}
