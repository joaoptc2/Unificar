/**
 * Gera src/unicode.gerado.ts: as tabelas Unicode que o PHP usa no texto dos
 * diagramas, lidas dos próprios binários do PHP (8.3 e 8.4):
 *
 *  - C: os code points da categoria C do PCRE (`/[^\P{C}\n\t]/u` em
 *    plan_diagram_text) — Cc, Cf, Cs, Co e os NÃO ATRIBUÍDOS na versão do
 *    Unicode daquele PCRE (o 8.3 local traz a PCRE2 10.42, Unicode 14; o 8.4,
 *    a 10.44, Unicode 15). O \p{C} do JavaScript segue o Unicode do Node, mais
 *    novo: por isso a tabela é do PHP, inteira, e não a diferença;
 *  - U: os que o mbstring trata como maiúscula (mb_strtoupper($c) === $c e
 *    mb_strtolower($c) !== $c), a largura 0,68 de plan_diagram_char_w;
 *  - W: os que o mb_strwidth conta como 2 (os cortes com mb_strimwidth das
 *    telas: Painel, listas de quadros, diagramas e modelos — fid1-01). O
 *    script confere que nenhum outro conta diferente de 1.
 *
 * Uso: node scripts/gerar-unicode.mjs [php8.3] [php8.4]
 * (padrão: /usr/bin/php e /opt/php84/bin/php). Rodar de novo quando o PHP da
 * produção mudar de versão da PCRE ou do mbstring.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const codigo = `
$c = []; $u = []; $w = []; $ic = null; $iu = null; $iw = null; $pc = false; $pu = false; $pw = false; $outras = [];
for ($cp = 0; $cp <= 0x110000; $cp++) {
    if ($cp >= 0xD800 && $cp <= 0xDFFF) { $isC = true; $isU = false; $isW = false; }
    elseif ($cp === 0x110000) { $isC = false; $isU = false; $isW = false; }
    else {
        $ch = mb_chr($cp, 'UTF-8');
        $isC = preg_match('/\\p{C}/u', $ch) === 1;
        $isU = mb_strtoupper($ch) === $ch && mb_strtolower($ch) !== $ch;
        $lw = mb_strwidth($ch, 'UTF-8');
        $isW = $lw === 2;
        if ($lw !== 1 && $lw !== 2) $outras[] = $cp;
    }
    if ($isC !== $pc) { if ($isC) $ic = $cp; else $c[] = [$ic, $cp - 1]; $pc = $isC; }
    if ($isU !== $pu) { if ($isU) $iu = $cp; else $u[] = [$iu, $cp - 1]; $pu = $isU; }
    if ($isW !== $pw) { if ($isW) $iw = $cp; else $w[] = [$iw, $cp - 1]; $pw = $isW; }
}
echo json_encode(['C' => $c, 'U' => $u, 'W' => $w, 'outras' => $outras, 'pcre' => PCRE_VERSION, 'php' => PHP_VERSION]);
`;

const binarios = { 8.3: process.argv[2] ?? '/usr/bin/php', 8.4: process.argv[3] ?? '/opt/php84/bin/php' };
const faixas = (lista) =>
  lista.map(([a, b]) => (a === b ? a.toString(16) : `${a.toString(16)}-${b.toString(16)}`)).join(',');
let saida = `/**
 * GERADO por scripts/gerar-unicode.mjs — não editar à mão. Faixas de code
 * points (hexadecimal, "a-b" ou "a"), lidas dos binários do PHP.
 */
`;
for (const [versao, bin] of Object.entries(binarios)) {
  const t = JSON.parse(execFileSync(bin, ['-r', codigo], { encoding: 'utf8', maxBuffer: 64 << 20 }));
  const nome = versao.replace('.', '');
  if (t.outras.length > 0)
    throw new Error(`mb_strwidth fora de 1 e 2 no PHP ${t.php}: ${t.outras.slice(0, 10)}`);
  saida += `
/** PHP ${t.php}, PCRE2 ${t.pcre}: categoria C. */
export const C_${nome} = '${faixas(t.C)}';
/** PHP ${t.php}: maiúsculas pelo mbstring. */
export const U_${nome} = '${faixas(t.U)}';
/** PHP ${t.php}: largura 2 no mb_strwidth (os outros contam 1). */
export const W_${nome} = '${faixas(t.W)}';
`;
}
writeFileSync(new URL('../src/unicode.gerado.ts', import.meta.url), saida);
console.log('src/unicode.gerado.ts gerado');
