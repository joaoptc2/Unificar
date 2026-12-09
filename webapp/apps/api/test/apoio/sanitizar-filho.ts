/**
 * Processo filho do teste de heap (test/unidade/sanitizador-heap.test.ts):
 * sanitiza N MB de '<p>a</p>' com o heap que a unit da produção dá ao Node
 * (--max-old-space-size=512) e diz como terminou. Com o defeito do seg-08,
 * o processo morria com "FATAL ERROR: Reached heap limit" antes de responder.
 */
import { HtmlPesadoDemais, sanitizarHtml } from '@unificar/documentos';

const mb = Number(process.argv[2] ?? 8);
const html = '<p>a</p>'.repeat(Math.round((mb * 1_048_576) / 8));
try {
  const s = sanitizarHtml(html);
  process.stdout.write(`ok ${s.length}\n`);
} catch (e) {
  if (!(e instanceof HtmlPesadoDemais)) throw e;
  process.stdout.write('recusado\n');
}
