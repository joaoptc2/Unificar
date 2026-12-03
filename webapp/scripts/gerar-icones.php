<?php
/**
 * Gera os ícones do PWA (apps/web/public/icones) com a GD do PHP — não há
 * logotipo versionado no repositório, e o ícone padrão do portal (a grade
 * 3×3 do bi-grid-3x3-gap-fill sobre a cor institucional #0d5c8f) é o mesmo
 * que o topo e a tela de login mostram quando não há logo.
 *
 *   icon-192.png / icon-512.png  — cantos arredondados (purpose "any")
 *   maskable-512.png             — fundo cheio, desenho dentro da zona
 *                                  segura de 80% (purpose "maskable")
 *
 * Uso: php webapp/scripts/gerar-icones.php
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
if (!function_exists('imagecreatetruecolor')) {
    fwrite(STDERR, "A extensão GD do PHP é necessária.\n");
    exit(1);
}

$destino = dirname(__DIR__) . '/apps/web/public/icones';
@mkdir($destino, 0775, true);

/** Retângulo de cantos arredondados preenchido. */
function retanguloArredondado(GdImage $img, int $x1, int $y1, int $x2, int $y2, int $r, int $cor): void
{
    imagefilledrectangle($img, $x1 + $r, $y1, $x2 - $r, $y2, $cor);
    imagefilledrectangle($img, $x1, $y1 + $r, $x2, $y2 - $r, $cor);
    foreach ([[$x1 + $r, $y1 + $r], [$x2 - $r, $y1 + $r], [$x1 + $r, $y2 - $r], [$x2 - $r, $y2 - $r]] as [$cx, $cy]) {
        imagefilledellipse($img, $cx, $cy, 2 * $r, 2 * $r, $cor);
    }
}

function icone(int $tam, bool $mascaravel, string $arquivo): void
{
    // Desenha em 4× e reduz: a GD não suaviza bordas de elipse sozinha.
    $f = 4;
    $t = $tam * $f;
    $img = imagecreatetruecolor($t, $t);
    imagesavealpha($img, true);
    imagealphablending($img, false);
    $transparente = imagecolorallocatealpha($img, 0, 0, 0, 127);
    imagefilledrectangle($img, 0, 0, $t, $t, $transparente);
    imagealphablending($img, true);

    $azul   = imagecolorallocate($img, 0x0d, 0x5c, 0x8f);
    $branco = imagecolorallocate($img, 0xff, 0xff, 0xff);

    if ($mascaravel) {
        imagefilledrectangle($img, 0, 0, $t, $t, $azul);
    } else {
        retanguloArredondado($img, 0, 0, $t - 1, $t - 1, (int) ($t * 0.18), $azul);
    }

    // Grade 3×3: ocupa 50% do ícone (36% no maskable, dentro da zona segura).
    $lado  = (int) ($t * ($mascaravel ? 0.36 : 0.5));
    $vao   = (int) ($lado * 0.12);
    $q     = (int) (($lado - 2 * $vao) / 3);
    $x0    = (int) (($t - $lado) / 2);
    $y0    = $x0;
    for ($i = 0; $i < 3; $i++) {
        for ($j = 0; $j < 3; $j++) {
            $x = $x0 + $j * ($q + $vao);
            $y = $y0 + $i * ($q + $vao);
            retanguloArredondado($img, $x, $y, $x + $q, $y + $q, (int) ($q * 0.18), $branco);
        }
    }

    $final = imagecreatetruecolor($tam, $tam);
    imagesavealpha($final, true);
    imagealphablending($final, false);
    imagefilledrectangle($final, 0, 0, $tam, $tam, imagecolorallocatealpha($final, 0, 0, 0, 127));
    imagecopyresampled($final, $img, 0, 0, 0, 0, $tam, $tam, $t, $t);
    imagepng($final, $arquivo, 9);
    echo "gerado {$arquivo}\n";
}

icone(192, false, $destino . '/icon-192.png');
icone(512, false, $destino . '/icon-512.png');
icone(512, true, $destino . '/maskable-512.png');
