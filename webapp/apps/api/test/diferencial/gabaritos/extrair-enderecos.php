<?php
/**
 * Extrator dos padrões de endereço antigo do PHP (etapa 11; webapp/docs/virada.md
 * V25; migracao-total.md §7.5 e §4.7). Lê o CÓDIGO do PHP (token_get_all, sem
 * executar nada do portal) e imprime em JSON cada padrão de
 * `index.php?m=<módulo>&page|url|a|action=` que os roteadores aceitam:
 *
 *  - núcleo: `m=auth&a=<x>` (os `case` do switch($action) de
 *    core/controllers/auth.php), `m=admin&a=<x>` (os de core/controllers/admin.php)
 *    e o painel de cada módulo na Administração, `m=admin&a=module&slug=<m>&tab=<t>`
 *    (as chaves de 'admin' => 'tabs' do module.php);
 *  - módulos: a raiz (`m=<slug>`), cada rota da tabela do roteador
 *    (modules/<m>/index.php: as chaves do `$routes`/`$validPages`) e as que o
 *    roteador trata antes dela (`$page === 'x'`, `in_array($page, [...])`);
 *  - o segundo nível, onde o roteador despacha pela ação: os métodos públicos
 *    declarados em cada controller (RH e chat: `&action=<método>`), as funções
 *    `<controller>_<ação>` dos Documentos (`url=<controller>/<ação>`) e, nas
 *    páginas dos outros módulos que leem `$action` de `$_GET['action']`, cada
 *    texto comparado com `$action` (===, ==, !==, !=, in_array, switch, match).
 *
 * Uso (pelo gerador ao lado, gerar-enderecos.ts): php extrair-enderecos.php [<raiz do repositório>]
 * A saída é ordenada e não tem número de linha: muda só quando o PHP muda.
 */

declare(strict_types=1);

$raiz = rtrim($argv[1] ?? dirname(__DIR__, 6), '/');
if (!is_file($raiz . '/index.php') || !is_dir($raiz . '/modules')) {
    fwrite(STDERR, "Raiz do repositório não encontrada: {$raiz}\n");
    exit(2);
}

/** @var array<string,string> padrão → arquivo de origem (relativo à raiz) */
$padroes = [];

function registrar(string $padrao, string $origem): void
{
    global $padroes;
    if (!isset($padroes[$padrao])) {
        $padroes[$padrao] = $origem;
    }
}

/** Tokens sem espaço nem comentário. */
function tokens(string $arquivo): array
{
    $saida = [];
    foreach (token_get_all((string) file_get_contents($arquivo)) as $t) {
        if (is_array($t) && in_array($t[0], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT], true)) {
            continue;
        }
        $saida[] = $t;
    }
    return $saida;
}

function texto($t): ?string
{
    if (is_array($t) && $t[0] === T_CONSTANT_ENCAPSED_STRING) {
        $s = $t[1];
        return stripcslashes(substr($s, 1, -1));
    }
    return null;
}

function eh($t, $tipoOuTexto): bool
{
    if (is_string($tipoOuTexto)) {
        return $t === $tipoOuTexto || (is_array($t) && $t[1] === $tipoOuTexto);
    }
    return is_array($t) && $t[0] === $tipoOuTexto;
}

function variavel($t, string $nome): bool
{
    return is_array($t) && $t[0] === T_VARIABLE && $t[1] === $nome;
}

/** Índice do fechamento do '[' / '(' / '{' em $i. */
function fechamento(array $tk, int $i): int
{
    $par = ['[' => ']', '(' => ')', '{' => '}'];
    $abre = is_array($tk[$i]) ? $tk[$i][1] : $tk[$i];
    $fecha = $par[$abre];
    $n = 0;
    for ($j = $i, $c = count($tk); $j < $c; $j++) {
        $v = is_array($tk[$j]) ? $tk[$j][1] : $tk[$j];
        if ($v === $abre || ($abre === '{' && in_array($tk[$j][0] ?? null, [T_CURLY_OPEN, T_DOLLAR_OPEN_CURLY_BRACES], true))) {
            $n++;
        } elseif ($v === $fecha) {
            $n--;
            if ($n === 0) {
                return $j;
            }
        }
    }
    return count($tk) - 1;
}

/** Chaves de texto do primeiro nível de um array literal ('k' => ...), com o primeiro texto de cada valor. */
function chavesDoArray(array $tk, int $abre): array
{
    $fim = fechamento($tk, $abre);
    $chaves = [];
    $nivel = 0;
    for ($j = $abre + 1; $j < $fim; $j++) {
        $v = is_array($tk[$j]) ? $tk[$j][1] : $tk[$j];
        if (in_array($v, ['[', '(', '{'], true)) {
            $nivel++;
            continue;
        }
        if (in_array($v, [']', ')', '}'], true)) {
            $nivel--;
            continue;
        }
        if ($nivel === 0 && ($k = texto($tk[$j])) !== null && eh($tk[$j + 1] ?? null, T_DOUBLE_ARROW)) {
            $valor = null;
            for ($x = $j + 2; $x < $fim; $x++) {
                if (($s = texto($tk[$x])) !== null) {
                    $valor = $s;
                    break;
                }
                if ($tk[$x] === ',' ) {
                    break;
                }
            }
            $chaves[$k] = $valor;
        }
    }
    return $chaves;
}

/** Os textos de um array literal só de valores (['a', 'b']). */
function valoresDoArray(array $tk, int $abre): array
{
    $fim = fechamento($tk, $abre);
    $valores = [];
    for ($j = $abre + 1; $j < $fim; $j++) {
        if (($s = texto($tk[$j])) !== null && !eh($tk[$j + 1] ?? null, T_DOUBLE_ARROW)) {
            $valores[] = $s;
        }
    }
    return $valores;
}

/** O array literal atribuído a $nome (primeira atribuição `$nome = [`), ou null. */
function arrayAtribuido(array $tk, string $nome): ?int
{
    foreach ($tk as $i => $t) {
        if (variavel($t, $nome) && ($tk[$i + 1] ?? null) === '=' && ($tk[$i + 2] ?? null) === '[') {
            return $i + 2;
        }
    }
    return null;
}

/**
 * Textos comparados com a variável $nome: `$v === 'x'` (e ==, !==, !=, nos dois
 * sentidos), `in_array($v, ['x', ...])` ou `in_array($v, $lista)` com a lista
 * literal atribuída no arquivo, `case 'x'` dentro de `switch ($v)` e os braços
 * de `match ($v)`.
 */
function comparadosCom(array $tk, string $nome): array
{
    $ops = [T_IS_IDENTICAL, T_IS_EQUAL, T_IS_NOT_IDENTICAL, T_IS_NOT_EQUAL];
    $achados = [];
    $c = count($tk);
    // switch / match: subject → intervalo do corpo
    $corpos = [];
    for ($i = 0; $i < $c; $i++) {
        if ((eh($tk[$i], T_SWITCH) || eh($tk[$i], T_MATCH)) && ($tk[$i + 1] ?? null) === '(') {
            $fimParen = fechamento($tk, $i + 1);
            if ($fimParen === $i + 3 && variavel($tk[$i + 2], $nome) && ($tk[$fimParen + 1] ?? null) === '{') {
                $corpos[] = [eh($tk[$i], T_SWITCH) ? 'switch' : 'match', $fimParen + 1, fechamento($tk, $fimParen + 1)];
            }
        }
    }
    foreach ($corpos as [$tipo, $ini, $fim]) {
        $nivel = 0;
        for ($j = $ini + 1; $j < $fim; $j++) {
            $v = is_array($tk[$j]) ? $tk[$j][1] : $tk[$j];
            if (in_array($v, ['[', '(', '{'], true)) {
                $nivel++;
            } elseif (in_array($v, [']', ')', '}'], true)) {
                $nivel--;
            }
            if ($nivel !== 0) {
                continue;
            }
            if ($tipo === 'switch' && eh($tk[$j], T_CASE) && ($s = texto($tk[$j + 1] ?? null)) !== null) {
                $achados[] = $s;
            }
            if ($tipo === 'match' && ($s = texto($tk[$j])) !== null
                && (eh($tk[$j + 1] ?? null, T_DOUBLE_ARROW) || ($tk[$j + 1] ?? null) === ',')) {
                $achados[] = $s;
            }
        }
    }
    for ($i = 0; $i < $c; $i++) {
        if (variavel($tk[$i], $nome)) {
            if (in_array($tk[$i + 1][0] ?? null, $ops, true) && ($s = texto($tk[$i + 2] ?? null)) !== null) {
                $achados[] = $s;
            }
            if ($i >= 2 && in_array($tk[$i - 1][0] ?? null, $ops, true) && ($s = texto($tk[$i - 2])) !== null) {
                $achados[] = $s;
            }
        }
        if (eh($tk[$i], T_STRING) && strtolower($tk[$i][1]) === 'in_array' && ($tk[$i + 1] ?? null) === '('
            && variavel($tk[$i + 2] ?? null, $nome) && ($tk[$i + 3] ?? null) === ',') {
            if (($tk[$i + 4] ?? null) === '[') {
                array_push($achados, ...valoresDoArray($tk, $i + 4));
            } elseif (eh($tk[$i + 4] ?? null, T_VARIABLE) && ($lista = arrayAtribuido($tk, $tk[$i + 4][1])) !== null) {
                array_push($achados, ...valoresDoArray($tk, $lista));
            }
        }
    }
    return array_values(array_unique($achados));
}

/** A variável $nome recebe $_GET['<chave>'] em alguma atribuição do arquivo? */
function vemDoGet(array $tk, string $nome, string $chave): bool
{
    $c = count($tk);
    for ($i = 0; $i < $c; $i++) {
        if (variavel($tk[$i], $nome) && ($tk[$i + 1] ?? null) === '=') {
            for ($j = $i + 2; $j < $c && $tk[$j] !== ';'; $j++) {
                if (variavel($tk[$j], '$_GET') && ($tk[$j + 1] ?? null) === '[' && texto($tk[$j + 2] ?? null) === $chave) {
                    return true;
                }
            }
        }
    }
    return false;
}

/** Métodos públicos declarados na classe (sem os mágicos `__*`, que os roteadores não chamam). */
function metodosPublicos(string $arquivo): array
{
    $tk = tokens($arquivo);
    $metodos = [];
    $c = count($tk);
    for ($i = 0; $i < $c; $i++) {
        if (eh($tk[$i], T_FUNCTION) && eh($tk[$i + 1] ?? null, T_STRING)) {
            $privado = false;
            for ($j = $i - 1; $j >= 0 && (eh($tk[$j], T_PUBLIC) || eh($tk[$j], T_PRIVATE) || eh($tk[$j], T_PROTECTED)
                || eh($tk[$j], T_STATIC) || eh($tk[$j], T_FINAL) || eh($tk[$j], T_ABSTRACT)); $j--) {
                if (eh($tk[$j], T_PRIVATE) || eh($tk[$j], T_PROTECTED)) {
                    $privado = true;
                }
            }
            $nome = $tk[$i + 1][1];
            if (!$privado && !str_starts_with($nome, '__')) {
                $metodos[] = $nome;
            }
        }
    }
    return $metodos;
}

/** Funções `<prefixo>_<ação>` declaradas no arquivo → as ações. */
function funcoesComPrefixo(string $arquivo, string $prefixo): array
{
    $tk = tokens($arquivo);
    $acoes = [];
    foreach ($tk as $i => $t) {
        if (eh($t, T_FUNCTION) && eh($tk[$i + 1] ?? null, T_STRING) && str_starts_with($tk[$i + 1][1], $prefixo . '_')) {
            $acoes[] = substr($tk[$i + 1][1], strlen($prefixo) + 1);
        }
    }
    return $acoes;
}

function rel(string $arquivo): string
{
    global $raiz;
    return ltrim(substr($arquivo, strlen($raiz)), '/');
}

// ---------------------------------------------------------------------------
// Núcleo: m=auth e m=admin
// ---------------------------------------------------------------------------

foreach (['auth' => 'core/controllers/auth.php', 'admin' => 'core/controllers/admin.php'] as $m => $arquivo) {
    $tk = tokens("{$raiz}/{$arquivo}");
    registrar("m={$m}", $arquivo);
    foreach (comparadosCom($tk, '$action') as $a) {
        if ($a !== '') {
            registrar("m={$m}&a={$a}", $arquivo);
        }
    }
}

// ---------------------------------------------------------------------------
// Módulos
// ---------------------------------------------------------------------------

$modulos = array_map('basename', glob("{$raiz}/modules/*", GLOB_ONLYDIR) ?: []);
sort($modulos);
foreach ($modulos as $m) {
    $dir = "{$raiz}/modules/{$m}";
    $roteador = "{$dir}/index.php";
    if (!is_file($roteador)) {
        continue;
    }
    registrar("m={$m}", rel($roteador));

    // O painel do módulo na Administração central (module.php → 'admin' → 'tabs').
    if (is_file("{$dir}/module.php")) {
        $tk = tokens("{$dir}/module.php");
        foreach ($tk as $i => $t) {
            if (texto($t) === 'tabs' && eh($tk[$i + 1] ?? null, T_DOUBLE_ARROW) && ($tk[$i + 2] ?? null) === '[') {
                registrar("m=admin&a=module&slug={$m}", rel("{$dir}/module.php"));
                foreach (array_keys(chavesDoArray($tk, $i + 2)) as $aba) {
                    registrar("m=admin&a=module&slug={$m}&tab={$aba}", rel("{$dir}/module.php"));
                }
            }
        }
    }

    $tk = tokens($roteador);
    $chave = vemDoGet($tk, '$url', 'url') ? 'url' : 'page';
    $tabela = arrayAtribuido($tk, '$routes') ?? arrayAtribuido($tk, '$validPages');
    $rotas = $tabela !== null ? chavesDoArray($tk, $tabela) : [];
    // As rotas que o roteador trata antes da tabela (redirecionamentos, login, páginas públicas).
    foreach (comparadosCom($tk, '$page') as $p) {
        $rotas += [$p => null];
    }
    ksort($rotas);
    foreach ($rotas as $rota => $alvo) {
        if ($rota === '') {
            continue;
        }
        registrar("m={$m}&{$chave}={$rota}", rel($roteador));
        if ($alvo === null) {
            continue;
        }
        // Segundo nível: onde o roteador despacha pela ação.
        if ($chave === 'url' && is_file("{$dir}/controllers/{$alvo}.php")) {
            foreach (funcoesComPrefixo("{$dir}/controllers/{$alvo}.php", $alvo) as $acao) {
                registrar("m={$m}&url={$rota}/{$acao}", rel("{$dir}/controllers/{$alvo}.php"));
            }
        } elseif (is_file("{$dir}/app/controllers/{$alvo}.php")) {
            foreach (metodosPublicos("{$dir}/app/controllers/{$alvo}.php") as $acao) {
                registrar("m={$m}&page={$rota}&action={$acao}", rel("{$dir}/app/controllers/{$alvo}.php"));
            }
        } elseif (str_ends_with($alvo, '.php') && is_file("{$dir}/{$alvo}")) {
            $pg = tokens("{$dir}/{$alvo}");
            if (vemDoGet($pg, '$action', 'action')) {
                foreach (comparadosCom($pg, '$action') as $acao) {
                    if ($acao !== '') {
                        registrar("m={$m}&page={$rota}&action={$acao}", rel("{$dir}/{$alvo}"));
                    }
                }
            }
        }
    }
}

ksort($padroes, SORT_STRING);
echo json_encode(['php' => PHP_VERSION, 'padroes' => $padroes], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), "\n";
