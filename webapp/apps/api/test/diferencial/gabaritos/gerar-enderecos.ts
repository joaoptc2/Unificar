/**
 * Gera test/diferencial/gabaritos/enderecos-antigos.json com o extrator
 * (extrair-enderecos.php) e o PHP do PHP_BIN, que tem de ser um 8.4 (o da
 * produção). Com `--verificar`, só confere: sai 1 e lista o que mudou se o
 * código do PHP tiver padrões que o gabarito não tem (ou o contrário).
 * Uso: PHP_BIN=/caminho/php8.4 pnpm gerar:gabarito-enderecos [-- --verificar]
 */
import { writeFileSync } from 'node:fs';
import { ARQUIVO_GABARITO, diferencas, extrairComPhp, lerGabarito } from './enderecos';

const novo = extrairComPhp();
if (!novo.php.startsWith('8.4.')) {
  console.error(`O PHP de PHP_BIN é o ${novo.php}: o gabarito é do PHP 8.4 (o da produção).`);
  process.exit(1);
}
const total = Object.keys(novo.padroes).length;
if (process.argv.includes('--verificar')) {
  const { soNoA: novos, soNoB: sumidos } = diferencas(novo, lerGabarito());
  if (novos.length || sumidos.length) {
    for (const p of novos) console.error(`+ ${p} (no PHP, fora do gabarito)`);
    for (const p of sumidos) console.error(`- ${p} (no gabarito, fora do PHP)`);
    console.error('O gabarito está atrasado: rode sem --verificar e mapeie os padrões novos no tradutor.');
    process.exit(1);
  }
  console.log(`${ARQUIVO_GABARITO}: em dia (${total} padrões, PHP ${novo.php}).`);
} else {
  writeFileSync(ARQUIVO_GABARITO, `${JSON.stringify(novo, null, 2)}\n`);
  console.log(`${ARQUIVO_GABARITO}: ${total} padrões (PHP ${novo.php}).`);
}
