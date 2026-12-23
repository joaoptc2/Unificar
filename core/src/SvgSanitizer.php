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
 *  - recusado ANTES do parser: UTF-8 inválido, byte nulo (é assim que um
 *    texto em UTF-16 ou UTF-32 passa por UTF-8 válido: o libxml o leria na
 *    codificação dele, sem a conferência abaixo), qualquer coisa antes do
 *    primeiro "<" além de até dois BOM e espaços (um terceiro BOM escondia a
 *    declaração XML com outra codificação da conferência), declaração XML
 *    com outra codificação, texto acima de 2 MiB depois das entidades da
 *    Adobe (cada &ns_…; vira até 120 bytes), mais de 64 declarações xmlns no
 *    arquivo (o libxml procura cada prefixo numa pilha linear: declarações
 *    acumuladas em elementos aninhados prendiam a requisição por minutos),
 *    elemento com mais de 256 atributos (a conferência de
 *    repetidos do libxml é quadrática: dezenas de milhares de atributos
 *    prendiam a requisição por minutos), qualquer DOCTYPE ou ENTITY (o
 *    tolerado é o DOCTYPE público do SVG 1.1, que editores antigos gravam,
 *    sem subconjunto interno ou só com as entidades ns_* da Adobe que o
 *    Illustrator grava com "Preservar recursos de edição": ele sai do texto
 *    antes de o parser ver qualquer DOCTYPE, e cada &ns_…; vira o endereço
 *    fixo dela);
 *  - recusado depois: XML malformado (inclusive entidade que não seja das
 *    cinco do XML ou numérica), instrução de processamento, raiz que não
 *    seja <svg> sem prefixo, aninhamento acima de 256 ou mais de 100 000
 *    elementos, e o que só serve a ataque, em QUALQUER espaço de nomes:
 *    script, handler, listener, animate*, set, atributo on* e javascript:.
 *    CDATA vale como texto (no <style>, passa pelo filtro do CSS como
 *    qualquer estilo);
 *  - a árvore é percorrida por namespaceURI + localName, nunca pelo prefixo:
 *    fica só elemento do espaço de nomes do SVG que esteja na lista; o resto
 *    (metadados do Inkscape, foreignObject, image, a, iframe…) sai com o
 *    conteúdo, e comentário sai;
 *  - atributo: só os da lista; href/xlink:href só "#id" (senão recusa);
 *    url(…) só url(#id) (senão recusa); data:, vbscript: e expression(
 *    recusam; nos outros atributos (os de apresentação, como fill, mask e
 *    clip-path, que o navegador lê como CSS), também "\" (escape de CSS:
 *    "u\rl(" é url() para o navegador) e image-set(), image(), src(),
 *    cross-fade(), element() e attr() (buscam endereço sem url());
 *    o estilo (<style> e atributo style) passa pelo CssSanitizer (o mesmo
 *    filtro do CSS livre) e não pode ter "\" nem regra "@".
 *
 * clean() devolve o SVG reescrito (UTF-8, com a declaração XML, no máximo
 * 2 MiB, o teto do envio) ou null, e a tela responde "SVG inválido ou com
 * conteúdo não permitido." com os motivos mais comuns.
 */
final class SvgSanitizer
{
    public const NS_SVG   = 'http://www.w3.org/2000/svg';
    public const NS_XLINK = 'http://www.w3.org/1999/xlink';
    private const NS_XML  = 'http://www.w3.org/XML/1998/namespace';

    public const MAX_ELEMENTOS   = 100000;
    public const MAX_PROFUNDIDADE = 256;
    /** Atributos (inclusive xmlns) num elemento: o maior dos editores comuns fica bem abaixo disso. */
    public const MAX_ATRIBUTOS   = 256;
    /**
     * Declarações xmlns no arquivo inteiro (ajuste da verificação, rodada 2).
     * O Inkscape grava umas 8 e o Illustrator umas 10, todas na raiz. O libxml
     * (2.9) procura cada prefixo numa pilha linear das declarações em vigor:
     * 200 elementos aninhados com 200 declarações cada (cada um dentro do
     * teto de atributos) e 99 mil folhas levavam de 40 a 127 s só no loadXML.
     */
    public const MAX_XMLNS       = 64;
    /** Bytes do texto depois das entidades da Adobe e do SVG limpo: o teto do envio (Branding::uploadImage). */
    public const MAX_BYTES       = 2097152;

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

    /**
     * Atributos de apresentação e geometria aceitos (os dos editores comuns).
     * A lista do app mais systemLanguage e requiredFeatures (ajuste da
     * verificação, rodada 2): sem eles, um <switch> por idioma passava a
     * desenhar sempre o primeiro filho. Nenhum dos dois busca endereço.
     */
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
        . 'media href systemLanguage requiredFeatures';

    /**
     * O DOCTYPE público do SVG 1.1 sem subconjunto interno — o "Salvar como
     * SVG" de editores antigos (Illustrator). Só no prólogo; é retirado do
     * texto antes do parser. A entidade do ataque mora no subconjunto
     * interno ("[ … ]"), que esta expressão não aceita.
     */
    private const DOCTYPE_PADRAO = '/^<!DOCTYPE[ \t\r\n]+svg(?:[ \t\r\n]+PUBLIC[ \t\r\n]+"[^"<>\[\]]*"[ \t\r\n]+"[^"<>\[\]]*")?[ \t\r\n]*>/';

    /**
     * O mesmo DOCTYPE com o subconjunto interno que o Illustrator grava com
     * "Preservar recursos de edição": só entidades ns_* cujo valor é um
     * endereço fixo da Adobe (http://ns.adobe.com/…), sem "%", sem SYSTEM,
     * sem "&" nem "<" no valor. Nada mais entra no subconjunto.
     */
    private const DOCTYPE_ADOBE = '/^<!DOCTYPE[ \t\r\n]+svg[ \t\r\n]+PUBLIC[ \t\r\n]+"[^"<>\[\]]*"[ \t\r\n]+"[^"<>\[\]]*"[ \t\r\n]*\[((?:[ \t\r\n]*<!ENTITY[ \t\r\n]+ns_[A-Za-z0-9_]{1,40}[ \t\r\n]+"http:\/\/ns\.adobe\.com\/[A-Za-z0-9\/._-]{0,100}"[ \t\r\n]*>){1,20})[ \t\r\n]*\][ \t\r\n]*>/';

    /**
     * As funções de CSS que um valor de desenho (atributo ou estilo) pode
     * chamar: cor, conta, transformação, filtro e curva. Nenhuma busca
     * endereço; url() tem regra própria (só #id). Qualquer outra (image-set,
     * -webkit-image-set, image, cross-fade, element, src, paint…) recusa. A
     * mesma lista do app (FUNCOES_DE_DESENHO, revisão 1 da etapa 4, seg1-02).
     */
    private const FUNCOES_DE_DESENHO = 'url rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix icc-color '
        . 'device-cmyk var calc min max clamp translate translatex translatey translatez translate3d scale '
        . 'scalex scaley scalez scale3d rotate rotatex rotatey rotatez rotate3d skew skewx skewy matrix '
        . 'matrix3d perspective blur brightness contrast drop-shadow grayscale hue-rotate invert opacity '
        . 'saturate sepia cubic-bezier steps';

    /** Teto do CSS (todos os <style> e atributos style somados, em unidades UTF-16 como o app). */
    public const TETO_CSS = 131072;

    /**
     * O que o filtro do CSS teria de REMOVER (e por isso voltaria a percorrer
     * o texto inteiro): no SVG isso recusa o arquivo antes do filtro, como no
     * app (PROIBIDO_NO_ESTILO).
     */
    private const PROIBIDO_NO_ESTILO = '/@|<!--|-->|<\/style|<script|expression\(|javascript:|vbscript:|behavior:|-moz-binding|data:/i';

    /** Nome de elemento ou atributo (o mesmo do leitor do app). */
    private const NOME = '/^[A-Za-z_][A-Za-z0-9_.-]*(?::[A-Za-z_][A-Za-z0-9_.-]*)?$/D';

    /** @var array<string, true>|null */
    private static ?array $atributos = null;

    /** @var array<string, true>|null */
    private static ?array $funcoes = null;

    /** Unidades de CSS já entregues ao filtro neste arquivo (teto: TETO_CSS). */
    private static int $cssUsado = 0;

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
        // O byte nulo é UTF-8 válido, e é assim que UTF-16 e UTF-32 passam
        // pela conferência acima: o libxml detecta a codificação sozinho e
        // leria o texto, mas a busca por DOCTYPE e ENTITY abaixo não o
        // enxerga. O app recusa o mesmo arquivo.
        if (str_contains($fonte, "\0")) {
            self::recusar('byte nulo');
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
        // Ajuste da verificação (rodada 2): o XML começa no "<". Um BOM que
        // sobrasse (espaço + BOM, ou três BOM) escondia da conferência abaixo
        // uma declaração com encoding="UTF-7" ou "ISO-8859-1", e o libxml a
        // obedecia (um <rect> escrito em UTF-7 passava, e o teto de atributos
        // era contornado). O app recusa os mesmos arquivos.
        if ($fonte[0] !== '<') {
            self::recusar('texto antes do começo do XML');
        }
        $texto = self::semDoctypePadrao($fonte);
        // As entidades ns_* da Adobe viram o endereço (até 120 bytes cada): o
        // texto não pode passar do teto do envio (um SVG de 1,8 MB virava 36 MB).
        if (strlen($texto) > self::MAX_BYTES) {
            self::recusar('texto grande demais');
        }
        // Declarações xmlns no arquivo inteiro, numa passada (ver MAX_XMLNS).
        $xmlns = preg_match_all('/\sxmlns(?::[^\s=\/>]*)?\s*=/', $texto);
        if ($xmlns === false || $xmlns > self::MAX_XMLNS) {
            self::recusar('declarações xmlns demais');
        }
        // Nenhum DOCTYPE nem ENTITY chega ao parser, nem dentro de comentário.
        if (stripos($texto, '<!DOCTYPE') !== false || stripos($texto, '<!ENTITY') !== false) {
            self::recusar('DOCTYPE ou ENTITY');
        }
        self::conferirAtributosPorElemento($texto);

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
        self::$cssUsado = 0;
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
        $saida = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" . $corpo . "\n";
        // O reescrito também fica no teto do envio (o escape de ">" e de
        // aspas pode crescer o texto; ajuste da verificação, rodada 2).
        if (strlen($saida) > self::MAX_BYTES) {
            self::recusar('SVG limpo grande demais');
        }
        return $saida;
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
            if (preg_match(self::DOCTYPE_ADOBE, substr($fonte, $i, 4096), $m) === 1) {
                // As referências &ns_…; (nos xmlns:x="&ns_extend;" e afins)
                // viram o endereço fixo; uma que não esteja no subconjunto
                // fica e o parser recusa.
                preg_match_all('/<!ENTITY[ \t\r\n]+(ns_[A-Za-z0-9_]+)[ \t\r\n]+"([^"]*)"/', $m[1], $ents, PREG_SET_ORDER);
                $trocas = [];
                foreach ($ents as [, $nome, $valor]) {
                    $trocas['&' . $nome . ';'] = $valor;
                }
                return substr($fonte, 0, $i) . strtr(substr($fonte, $i + strlen($m[0])), $trocas);
            }
            return $fonte;
        }
    }

    /**
     * Teto de atributos por elemento ANTES do parser, numa passada linear: a
     * conferência de atributo repetido do libxml (2.9) é quadrática, e um
     * elemento com 40 000 atributos (430 KB) levava 20 a 30 s só no loadXML.
     * Cada trecho de "<" até o próximo "<" é uma tag e o texto depois dela
     * (valor de atributo não pode ter "<"). Contar "=" é barato e passa do
     * número de atributos; só o trecho com mais de MAX_ATRIBUTOS "=" é contado
     * de perto (nome="… ou nome='…, depois de espaço).
     */
    private static function conferirAtributosPorElemento(string $texto): void
    {
        $n = strlen($texto);
        $pos = 0;
        while (($lt = strpos($texto, '<', $pos)) !== false) {
            $fim = strpos($texto, '<', $lt + 1);
            $tam = ($fim === false ? $n : $fim) - $lt;
            if (substr_count($texto, '=', $lt, $tam) > self::MAX_ATRIBUTOS) {
                $c = preg_match_all('/[ \t\r\n][^ \t\r\n=<>\/"\']+[ \t\r\n]*=[ \t\r\n]*["\']/', substr($texto, $lt, $tam));
                if ($c === false || $c > self::MAX_ATRIBUTOS) {
                    self::recusar('atributos demais num elemento');
                }
            }
            if ($fim === false) {
                break;
            }
            $pos = $fim;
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
                case XML_CDATA_SECTION_NODE:   // texto (o Illustrator grava CSS e dados assim)
                case XML_COMMENT_NODE:
                    break;
                default:
                    // Instrução de processamento, referência a entidade.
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
                if ($f->nodeType === XML_TEXT_NODE || $f->nodeType === XML_CDATA_SECTION_NODE) {
                    $css .= $f->nodeValue;
                }
            }
            $conteudo = self::escaparTexto(self::limparEstilo($css));
        } else {
            foreach ($el->childNodes as $f) {
                if ($f->nodeType === XML_TEXT_NODE || $f->nodeType === XML_CDATA_SECTION_NODE) {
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

    /**
     * Valor que nunca entra (atributo de apresentação e geometria, e o estilo
     * depois do filtro): "\", javascript:, vbscript:, expression(, data:,
     * url() que não seja #id e função fora da lista fechada.
     *
     * O "\" e a lista de funções vêm do ajuste da verificação (U8, rodada 1):
     * fill, stroke, mask, clip-path, filter e marker-* o navegador lê como
     * CSS, e "u\rl(…)", "\000075rl(…)" (escapes) e image-set("http://…" 1x)
     * passavam pela conferência do url() e, abertos direto numa aba sem a
     * CSP, buscavam um host de fora. As mesmas regras do app.
     */
    private static function conferirValor(string $valor): void
    {
        if (str_contains($valor, '\\')) {
            self::recusar('escape de CSS em valor');
        }
        $plano = strtolower(self::semControles($valor));
        if (str_contains($plano, 'javascript:') || str_contains($plano, 'vbscript:') || str_contains($plano, 'expression(')) {
            self::recusar('valor com script');
        }
        if (str_contains($plano, 'data:')) {
            self::recusar('data: em atributo');
        }
        // Todo url( tem de ser url(#id). Contar os dois numa passada só: o
        // laço antigo copiava o resto do texto a cada url( (2 MiB de
        // "url(#a)" levavam de 20 a 40 s). Um url(#id) inteiro não contém
        // outro "(", então cada casamento completo começa num url( e as
        // duas contagens só batem quando todos são internos.
        $todos = preg_match_all('/url\s*\(/i', $valor);
        if ($todos === false) {
            self::recusar('url() que não deu para conferir');
        }
        if ($todos > 0
            && preg_match_all('/url\s*\(\s*([\'"]?)#[A-Za-z_][A-Za-z0-9_.:-]*\1\s*\)/i', $valor) !== $todos) {
            self::recusar('url() externo');
        }
        self::conferirFuncoes($valor);
    }

    /**
     * Toda função chamada no valor (nome colado ao "(", como o CSS lê um
     * token de função) tem de estar na lista fechada.
     */
    private static function conferirFuncoes(string $valor): void
    {
        $funcoes = self::$funcoes ??= array_fill_keys(explode(' ', self::FUNCOES_DE_DESENHO), true);
        // Um casamento por vez, do ponto onde o anterior acabou (como o exec
        // do app): sem guardar a lista inteira de nomes na memória.
        $pos = 0;
        while (($r = preg_match('/([A-Za-z_-][A-Za-z0-9_-]*)\(/', $valor, $m, PREG_OFFSET_CAPTURE, $pos)) === 1) {
            if (!isset($funcoes[strtolower($m[1][0])])) {
                self::recusar('função fora da lista em valor');
            }
            $pos = $m[0][1] + strlen($m[0][0]);
        }
        if ($r === false) {
            self::recusar('função que não deu para conferir');
        }
    }

    /**
     * O estilo (<style> e atributo style), como no app: sem "\", com teto de
     * TETO_CSS somado no arquivo, sem o que o filtro teria de remover e só
     * com funções da lista; depois, o filtro do CSS livre (CssSanitizer) e as
     * regras de valor. O teto e a recusa prévia (ajuste da verificação, U8)
     * deixam o filtro, que é linear (~1 s por MiB), em poucos centésimos.
     */
    private static function limparEstilo(string $css): string
    {
        if (str_contains($css, '\\')) {
            self::recusar('escape em estilo');
        }
        self::$cssUsado += intdiv(strlen((string) mb_convert_encoding($css, 'UTF-16LE', 'UTF-8')), 2);
        if (self::$cssUsado > self::TETO_CSS) {
            self::recusar('CSS demais no SVG');
        }
        if (preg_match(self::PROIBIDO_NO_ESTILO, $css) !== 0) {
            self::recusar('estilo com o que o filtro removeria');
        }
        self::conferirFuncoes($css);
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
