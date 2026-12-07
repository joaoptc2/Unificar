/**
 * Formatos de exibição iguais aos do PHP. As datas chegam como o banco as
 * guarda ('AAAA-MM-DD HH:MM:SS', fuso -03:00) e são só recortadas: um Date
 * do JavaScript reinterpretaria o horário no fuso do navegador.
 */

/** date('d/m/Y H:i', strtotime(...)). */
export function dataHoraBr(valor: string): string {
  return `${valor.slice(8, 10)}/${valor.slice(5, 7)}/${valor.slice(0, 4)} ${valor.slice(11, 16)}`;
}

/** "paisagem" | "retrato" (documents.php:100, editor.php:158). */
export function orientacaoBr(orientacao: string): string {
  return orientacao === 'landscape' ? 'paisagem' : 'retrato';
}
