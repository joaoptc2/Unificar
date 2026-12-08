<?php

declare(strict_types=1);

namespace Core;

/**
 * Filtro do CSS livre do administrador (Administração > Aparência).
 *
 * O CSS é servido por uma rota própria com Content-Type: text/css
 * (index.php?m=auth&a=brand_css), e não embutido num <style> da página. Ele
 * passa por clean() ao gravar e de novo ao servir (Branding::customCss): o
 * CSS gravado por uma versão anterior do filtro não escapa do filtro atual.
 * Isso já elimina por construção o ataque clássico — fechar o <style> e
 * abrir um <script>. O filtro aqui é a segunda camada, contra o que CSS
 * consegue fazer sozinho: buscar recurso externo (vazando quem acessou o
 * portal e quando), executar expressão em navegadores antigos, ou trocar o
 * comportamento de um elemento por um arquivo de comportamento.
 *
 * O laço roda até o texto parar de mudar. Um filtro de passe único é
 * contornável escondendo a palavra dentro dela mesma: `@@importimport`
 * vira `@import` depois de uma única remoção.
 *
 * cleanLayout() é a variante para o CSS adicional dos LAYOUTS DE DOCUMENTOS
 * (Core\DocLayout), que entra num <style> da própria página do documento —
 * inclusive na cópia pública, sem login. Mesmas regras, mais estritas onde o
 * <style> embutido exige, e igual ao filtro do app novo
 * (webapp/packages/documentos/src/sanitizarCss.ts, sanitizarCssDoLayout):
 * ver cleanLayout().
 */
final class CssSanitizer
{
    /** Trechos que nunca passam, mesmo escritos de forma torta. */
    private const BLOQUEADOS = [
        '</style',
        '<script',
        '<!--',
        '-->',
        '@import',
        'expression(',
        'javascript:',
        'vbscript:',
        'behavior:',
        '-moz-binding',
        'data:text/html',
    ];

    /**
     * Limpa o CSS. Devolve '' quando o texto não estabiliza dentro do limite
     * de voltas: entregar um texto "quase limpo" seria pior do que recusar —
     * foi assim que um @import aninhado vinte vezes sobrou inteiro.
     *
     * As voltas são as mesmas do cleanLayout() (filtrar()): todos os escapes
     * decodificados, image-set()/src()/image() neutralizados e url(...) lido
     * como o navegador lê. Até 08/12/2026 o clean() só decodificava os
     * escapes hexadecimais e só trocava o url(...) que a regex reconhecia:
     * "@\import", "u\rl(https://…)", image-set("https://…" 1x),
     * url('//host/x?)') e um url( sem fechamento passavam, e o CSS da
     * Aparência é servido em todas as páginas, inclusive a de login.
     */
    public static function clean(string $css): string
    {
        if (trim($css) === '') {
            return '';
        }
        $filtrado = self::filtrar($css);
        if ($filtrado === null) {
            return '';
        }

        // Nenhum sinal de marcação sobrevive. Em CSS, '<' e '>' só aparecem
        // dentro de texto de content:, onde o escape \3c funciona igual —
        // então escapar é seguro e tira do caminho qualquer tentativa de
        // fazer o arquivo passar por HTML em algum navegador antigo.
        $escapado = str_replace(['<', '>'], ['\\3c ', '\\3e '], $filtrado);

        // Comportamento herdado (reproduzido pelo porte, sanitizarCss): o
        // escape conta como "não estabilizou", então qualquer '<' ou '>' —
        // até o combinador ".a > p" — esvazia o CSS inteiro.
        if ($escapado !== $filtrado) {
            return '';
        }

        return trim($escapado);
    }

    /**
     * As voltas comuns ao clean() e ao cleanLayout(), até o texto parar de
     * mudar (um filtro de passe único é contornável escondendo a palavra
     * dentro dela mesma: "@@importimport"). Devolve null quando não
     * estabiliza em 60 voltas.
     */
    private static function filtrar(string $css): ?string
    {
        // Normaliza escapes CSS (\40 import, \0040, etc.), que existem
        // justamente para escrever a mesma palavra de outro jeito, e tira
        // caracteres de controle e o nulo (usados para partir palavras).
        $css = self::semControles(self::decodificarHex($css));

        $antes  = null;
        $limite = 0;
        while ($antes !== $css && $limite++ < 60) {
            $antes = $css;
            $css   = self::semControles(self::decodificarEscapes($css));
            // A regra INTEIRA do @import sai primeiro — inclusive a forma em
            // string, @import "url", que não passa por url(). Se a palavra
            // fosse apagada antes, sobraria o endereço solto no arquivo.
            $css   = preg_replace('/@[ \t\n\x0B\f\r]*import(?![A-Za-z0-9_])[^;{}]*;?/i', '', $css) ?? '';
            foreach (self::BLOQUEADOS as $proibido) {
                $css = str_ireplace($proibido, '', $css);
            }
            $css = self::neutralizarFuncoesDeEndereco($css);
            // url(...) só para caminhos do próprio portal ou dados embutidos
            // de imagem: url externa num CSS público conta o acesso de todo
            // mundo para um terceiro.
            $css = self::trocarUrls($css);
            $css = self::neutralizarUrls($css);
        }
        return $antes === $css ? $css : null;
    }

    /**
     * O endereço aponta para dentro da própria instalação?
     *
     * Atenção ao "//host/arquivo": o navegador o resolve como https://host, e
     * ele começa com '/', então uma checagem ingênua o aceitaria — foi o furo
     * encontrado na revisão. Um CSS público carregado em todas as páginas
     * (inclusive a de login) pedindo um arquivo a terceiro entrega o IP e o
     * horário de cada visitante do hospital.
     *
     * O mesmo vale para tab e quebra de linha no meio: o leitor de endereços
     * do navegador (WHATWG URL) os APAGA antes de tudo, então
     * url('/<tab>/host/x') — escrito também como url('/\9/host/x') — vira
     * "//host/x". Eles saem aqui antes da decisão, como no navegador.
     */
    private static function urlPermitida(string $url): bool
    {
        if ($url === '') {
            return true;
        }
        // Tab e quebras de linha somem (como no navegador); barras invertidas
        // e espaços no começo são truques para contornar a comparação;
        // normaliza antes de decidir.
        $u = ltrim(str_replace('\\', '/', str_replace(["\t", "\n", "\r"], '', $url)));
        if (str_starts_with($u, '//')) {
            return false;   // protocolo-relativo = externo
        }
        if (preg_match('#^[a-z][a-z0-9+.-]*:#i', $u)) {
            // Tem esquema: só imagem embutida passa.
            return preg_match('#^data:image/(png|jpeg|gif|webp|svg\+xml);base64,#i', $u) === 1;
        }
        return str_starts_with($u, '/')
            || str_starts_with($u, './')
            || str_starts_with($u, '../')
            || str_starts_with($u, 'uploads/')
            || str_starts_with($u, 'assets/')
            || !str_contains($u, '/');   // arquivo ao lado, ex.: url(fundo.png)
    }

    /**
     * O CSS tem chance de ter sido alterado pelo filtro? Serve para a tela
     * avisar o administrador em vez de mudar o texto dele em silêncio.
     */
    public static function wouldChange(string $css): bool
    {
        return self::clean($css) !== trim($css);
    }

    /** Caractere de um escape hexadecimal do CSS; '' para nulo, surrogate ou fora do Unicode. */
    private static function caractereDoEscape(int|float $code): string
    {
        if ($code <= 0 || $code >= 0x110000 || ($code >= 0xD800 && $code <= 0xDFFF)) {
            return '';
        }
        return (string) mb_chr((int) $code, 'UTF-8');
    }

    // ------------------------------------------------------------------
    // CSS adicional dos layouts de documentos
    // ------------------------------------------------------------------

    /** Espaços do CSS (e do \s do PCRE sem /u). */
    private const ESPACOS = " \t\n\x0B\f\r";

    /**
     * Filtro do CSS adicional dos layouts (DocLayout::renderHtml e a gravação
     * em Administração > Layouts de documentos).
     *
     * Antes o custom_css entrava cru no <style> do papel: quem tinha
     * layouts.edit (não só o administrador global) fechava o <style> e abria um
     * <script> em todo documento daquele layout, inclusive na cópia pública.
     * As mesmas voltas do clean() (filtrar()), com uma diferença no fim:
     * '<' vira o escape \3c e '>' FICA — o combinador de filhos
     * (.doc-content > p) é CSS legítimo e, sem '<', não fecha o <style> (no
     * clean(), qualquer '<' ou '>' esvazia o texto inteiro). As voltas:
     *
     *  - todos os escapes são decodificados, não só os hexadecimais: para o
     *    navegador "u\rl(" é "url(" e "@\import" é "@import";
     *  - url(...) é lido também como o tokenizador do navegador lê: ')' dentro
     *    de aspas não fecha nada e um url( sem fechamento no fim do texto ainda
     *    busca o endereço;
     *  - a troca de url(...) é percorrida à mão, em tempo linear (a regex custa
     *    tempo quadrático com milhares de "url(" sem ')' e, se estourar o
     *    limite do PCRE, devolveria o texto sem filtrar). O filtro roda a cada
     *    documento aberto;
     *  - image-set() e -webkit-image-set() viram "none" inteiros: eles aceitam
     *    o endereço em string, sem url() ("https://host/x.png" 1x), e o
     *    navegador o busca. src() e image() (as outras funções da
     *    especificação que recebem endereço em string) entram na mesma regra,
     *    para o filtro não depender de nenhum navegador ainda não as ter.
     *
     * Até 08/12/2026 essas voltas eram só do filtro do layout; o clean() da
     * Aparência passou a usá-las também.
     *
     * A cópia pública do PHP não tem CSP: este filtro é a única coisa entre o
     * CSS do layout e um terceiro que receberia o IP e o horário de cada
     * leitor.
     *
     * Texto que não estabiliza volta vazio. O resultado é o mesmo do app novo
     * (sanitizarCssDoLayout), conferido caso a caso nos testes diferenciais.
     */
    public static function cleanLayout(string $css): string
    {
        if (trim($css) === '') {
            return '';
        }
        $css = self::filtrar($css);
        if ($css === null) {
            return '';
        }
        return trim(str_replace('<', '\\3c ', $css));
    }

    /** O CSS do layout será alterado pelo filtro? (aviso no formulário e na gravação) */
    public static function layoutWouldChange(string $css): bool
    {
        return self::cleanLayout($css) !== trim($css);
    }

    /** Escapes hexadecimais (\40 import, \000040...) viram o caractere. Falha do PCRE → ''. */
    private static function decodificarHex(string $css): string
    {
        return preg_replace_callback(
            '/\\\\([0-9a-fA-F]{1,6})[ \t\n\x0B\f\r]?/',
            static fn (array $m): string => self::caractereDoEscape(hexdec($m[1])),
            $css
        ) ?? '';
    }

    /**
     * Todos os escapes: "\" + caractere vale o próprio caractere para o
     * navegador; "\" + quebra de linha (ou no fim do texto) some. Decodificado
     * a cada volta: a remoção de um trecho bloqueado podia juntar "\" e
     * "75rl(" num escape novo, que o navegador leria como "url(".
     */
    private static function decodificarEscapes(string $css): string
    {
        return preg_replace_callback(
            '/\\\\(\r\n|.)?/s',
            static fn (array $m): string => !isset($m[1]) || in_array($m[1], ["\n", "\r\n", "\r", "\f"], true) ? '' : $m[1],
            self::decodificarHex($css)
        ) ?? '';
    }

    /** Caracteres de controle e o nulo (por byte: nenhum byte de UTF-8 multibyte cai nesta faixa). */
    private static function semControles(string $css): string
    {
        return preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', '', $css) ?? '';
    }

    private static function ehEspaco(string $c): bool
    {
        return $c !== '' && str_contains(self::ESPACOS, $c);
    }

    /** Caractere de nome CSS: letra ASCII, dígito, '_', '-' ou qualquer byte não ASCII. */
    private static function ehCaractereDeNome(string $c): bool
    {
        $o = ord($c);
        return ($o >= 0x30 && $o <= 0x39) || ($o >= 0x41 && $o <= 0x5A) || ($o >= 0x61 && $o <= 0x7A)
            || $o === 0x5F || $o === 0x2D || $o >= 0x80;
    }

    /**
     * image-set(...), -webkit-image-set(...), src(...) e image(...) viram
     * "none", do nome ao parêntese que fecha a função. Nessas funções uma
     * string vale como endereço — image-set("https://host/x.png" 1x) busca o
     * arquivo sem nenhum url() —, então a regra dos url() não as alcança.
     *
     * O fim é lido como o navegador lê: strings e comentários não contam, e
     * (), [] e {} aninhados fecham aos pares; sem fechamento, a função vai até
     * o fim do texto. Errar para mais só apaga mais CSS: o nome já basta para
     * neutralizar. Tempo linear.
     */
    private static function neutralizarFuncoesDeEndereco(string $css): string
    {
        $saida      = '';
        $copiadoAte = 0;
        $i          = 0;
        while (($ini = strpos($css, '(', $i)) !== false) {
            $p = $ini;
            while ($p > $copiadoAte && self::ehCaractereDeNome($css[$p - 1])) {
                $p--;
            }
            $nome = strtolower(substr($css, $p, $ini - $p));
            if (preg_match('/^(?:-[a-z0-9]+-)?(?:image-set|image|src)$/', $nome) !== 1) {
                $i = $ini + 1;
                continue;
            }
            $fim        = self::fimDaFuncao($css, $ini + 1);
            $saida     .= substr($css, $copiadoAte, $p - $copiadoAte) . 'none';
            $copiadoAte = $fim;
            $i          = $fim;
        }
        return $saida . substr($css, $copiadoAte);
    }

    /** Posição logo depois do ')' que fecha a função aberta antes de $j (ou o fim do texto). */
    private static function fimDaFuncao(string $css, int $j): int
    {
        $n      = strlen($css);
        $pilha  = [')'];
        $pares  = ['(' => ')', '[' => ']', '{' => '}'];
        while ($j < $n) {
            $c = $css[$j];
            if ($c === '"' || $c === "'") {
                $k = $j + 1;
                while ($k < $n && $css[$k] !== $c && $css[$k] !== "\n" && $css[$k] !== "\r" && $css[$k] !== "\f") {
                    $k++;
                }
                $j = $k < $n && $css[$k] === $c ? $k + 1 : $k;
                continue;
            }
            if ($c === '/' && $j + 1 < $n && $css[$j + 1] === '*') {
                $f = strpos($css, '*/', $j + 2);
                $j = $f === false ? $n : $f + 2;
                continue;
            }
            if (isset($pares[$c])) {
                $pilha[] = $pares[$c];
            } elseif ($c === $pilha[count($pilha) - 1]) {
                array_pop($pilha);
                if ($pilha === []) {
                    return $j + 1;
                }
            }
            $j++;
        }
        return $n;
    }

    /**
     * O mesmo resultado de
     *   preg_replace_callback('/url\(\s*([\'"]?)([^\'")]*)\1\s*\)/i', ...)
     * do clean(), percorrido em tempo linear. Numa posição "url(": pula
     * espaços; com aspas, o conteúdo vai até a próxima aspa/parêntese e
     * precisa fechar com a MESMA aspa seguida de ')'; sem aspas, até a próxima
     * aspa/parêntese e precisa terminar em ')'.
     */
    private static function trocarUrls(string $css): string
    {
        $n          = strlen($css);
        $saida      = '';
        $copiadoAte = 0;
        $i          = 0;
        $parada     = -1; // primeira ' " ou ) a partir do último início (os inícios só crescem)
        while ($i + 4 <= $n) {
            $ini = strpos($css, '(', $i);
            if ($ini === false) {
                break;
            }
            if ($ini < 3) {
                $i = $ini + 1;
                continue;
            }
            $p    = $ini - 3;
            $tres = substr($css, $p, 3);
            if ($p < $i || strtolower($tres) !== 'url') {
                $i = $ini + 1;
                continue;
            }
            $j = $ini + 1;
            while ($j < $n && self::ehEspaco($css[$j])) {
                $j++;
            }
            $aspa   = $j < $n && ($css[$j] === "'" || $css[$j] === '"') ? $css[$j] : '';
            $inicio = $aspa !== '' ? $j + 1 : $j;
            if ($parada < $inicio) {
                $parada = $inicio + strcspn($css, '\'")', $inicio);
            }
            $k     = $parada;
            $casou = false;
            if ($aspa !== '') {
                if ($k < $n && $css[$k] === $aspa) {
                    $k++;
                    while ($k < $n && self::ehEspaco($css[$k])) {
                        $k++;
                    }
                    $casou = $k < $n && $css[$k] === ')';
                }
            } else {
                $casou = $k < $n && $css[$k] === ')';
            }
            if (!$casou) {
                $i = $ini + 1;
                continue;
            }
            $conteudo   = trim(substr($css, $inicio, $parada - $inicio));
            $saida     .= substr($css, $copiadoAte, $p - $copiadoAte)
                        . (self::urlPermitida($conteudo) ? "url('" . $conteudo . "')" : 'none');
            $copiadoAte = $k + 1;
            $i          = $k + 1;
        }
        return $saida . substr($css, $copiadoAte);
    }

    /**
     * Segunda passada sobre url(...), lendo como o tokenizador CSS do
     * navegador: entre aspas, o endereço vai até a aspa de fechamento (um ')'
     * no meio não encerra nada); sem aspas, até ')'; e o fim do texto fecha a
     * string e a função. Endereço externo, ou forma que o navegador não
     * aceita → none. Sem efeito no que a primeira passada já trocou.
     */
    private static function neutralizarUrls(string $css): string
    {
        $n          = strlen($css);
        $baixo      = strtolower($css); // só A-Z (PHP 8.2+): as posições não mudam
        $saida      = '';
        $copiadoAte = 0;
        $i          = 0;
        while (($p = strpos($baixo, 'url(', $i)) !== false) {
            $j = $p + 4;
            while ($j < $n && self::ehEspaco($css[$j])) {
                $j++;
            }
            $valor = null;
            $aspa  = $j < $n && ($css[$j] === "'" || $css[$j] === '"') ? $css[$j] : '';
            if ($aspa !== '') {
                $k = $j + 1;
                while ($k < $n && $css[$k] !== $aspa && $css[$k] !== "\n" && $css[$k] !== "\r" && $css[$k] !== "\f") {
                    $k++;
                }
                if ($k < $n && $css[$k] !== $aspa) {
                    $fim = $k; // quebra de linha na string: string inválida, nada é buscado
                } else {
                    $conteudo = substr($css, $j + 1, $k - $j - 1);
                    $m = $k < $n ? $k + 1 : $n;
                    while ($m < $n && self::ehEspaco($css[$m])) {
                        $m++;
                    }
                    if ($m >= $n || $css[$m] === ')') {
                        $valor = $conteudo;
                        $fim   = $m < $n ? $m + 1 : $n;
                    } else {
                        $fim = $m;
                    }
                }
            } else {
                $k = $j + strcspn($css, ')"\'(' . self::ESPACOS, $j);
                $conteudo = substr($css, $j, $k - $j);
                $m = $k;
                while ($m < $n && self::ehEspaco($css[$m])) {
                    $m++;
                }
                if ($m >= $n || $css[$m] === ')') {
                    $valor = $conteudo;
                    $fim   = $m < $n ? $m + 1 : $n;
                } else {
                    // "bad url": o navegador descarta até o próximo ')'
                    $f   = strpos($css, ')', $m);
                    $fim = $f === false ? $n : $f + 1;
                }
            }
            if ($valor === null || !self::urlPermitida(trim($valor)) || str_contains($valor, "'")) {
                $saida     .= substr($css, $copiadoAte, $p - $copiadoAte) . 'none';
                $copiadoAte = $fim;
            }
            $i = max($fim, $p + 4);
        }
        return $saida . substr($css, $copiadoAte);
    }
}
