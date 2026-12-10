/**
 * Gera test/diferencial/gabaritos/sanitizador.php84.json com o PHP do
 * PHP_BIN, que tem de ser um 8.4 (Dom\HTMLDocument): roda o
 * HtmlSanitizer::clean de verdade (harness.php) sobre as entradas do
 * gabarito e grava o resumo de cada saída. Uso: pnpm gerar:gabarito-sanitizador
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { consultarPhp } from '../../apoio/php';
import { ARQUIVO_GABARITO, entradasDoGabarito, resumo, type GabaritoSanitizador } from './sanitizador';

const [dom] = consultarPhp<string>([{ tipo: 'htmlDom' }]);
if (dom !== 'html5') {
  console.error(`O PHP de PHP_BIN monta o HTML com "${dom}": o gabarito é do PHP 8.4 (Dom\\HTMLDocument).`);
  process.exit(1);
}
const versao = execFileSync(process.env.PHP_BIN ?? 'php', ['-r', 'echo PHP_VERSION;'], { encoding: 'utf8' });
const entradas = entradasDoGabarito();
const [saidas] = consultarPhp<string[]>([{ tipo: 'htmlClean', valores: entradas }]);
const casos: Record<string, string> = {};
entradas.forEach((h, i) => {
  casos[resumo(h)] = resumo(saidas![i]!);
});
const gabarito: GabaritoSanitizador = { php: versao, casos };
writeFileSync(ARQUIVO_GABARITO, `${JSON.stringify(gabarito, null, 2)}\n`);
console.log(`${ARQUIVO_GABARITO}: ${Object.keys(casos).length} casos (PHP ${versao}).`);
