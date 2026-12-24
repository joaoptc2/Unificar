/**
 * Exportação da Manutenção (docs/porte-manutencao.md MA92–MA95; M/export.php):
 *
 *  - CSV: BOM UTF-8 e o fputcsv($fh, $row, ';', '"', '') do PHP — SEM
 *    caractere de escape (a barra invertida não é especial; aspas viram
 *    ""), campo entre aspas quando tem ';', '"', quebra, tabulação ou
 *    espaço, fim de linha "\n" — mais a neutralização de fórmula (XM7: um
 *    campo que começa por =, +, -, @, tabulação ou retorno ganha um ' na
 *    frente; o PHP não neutraliza, PDM11);
 *  - impressão: o HTML do renderPrint, com o rodapé "ManuHosp v5.0.0".
 *
 * As linhas das OS saem já formatadas como o PHP formata (datas e custo).
 */
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { formatarDataPhp, numeroBr } from './comum';

const BOM = '﻿';

/** XM7: o campo vira texto no Excel/LibreOffice em vez de fórmula. */
export function neutralizarFormula(campo: string): string {
  return /^[=+\-@\t\r]/.test(campo) ? `'${campo}` : campo;
}

/** Uma linha do fputcsv(..., ';', '"', '') do PHP 8 (sem escape), sem neutralizar. */
export function linhaCsvSemEscape(campos: readonly string[]): string {
  return campos.map((c) => (/[;"\n\r\t ]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';') + '\n';
}

/** O arquivo inteiro: BOM, cabeçalho e linhas, com a neutralização (XM7). */
export function arquivoCsv(colunas: readonly string[], linhas: readonly (readonly string[])[]): string {
  let saida = BOM + linhaCsvSemEscape(colunas.map(neutralizarFormula));
  for (const l of linhas) saida += linhaCsvSemEscape(l.map(neutralizarFormula));
  return saida;
}

/**
 * Linhas montadas entre uma cedida de vez e outra (carga2-02): o CSV e a
 * impressão de 20 000 a 50 000 OS levavam 0,3–0,9 s num trecho só, e o
 * processo inteiro (login, sino, páginas públicas) esperava junto; duas
 * exportações nas duas vagas somavam as paradas.
 */
export const LINHAS_POR_VEZ = 500;
const cederAVez = () => new Promise<void>((r) => setImmediate(r));

/** `map` em lotes, cedendo a vez ao laço de eventos entre um lote e outro. */
export async function mapearCedendo<A, B>(itens: readonly A[], f: (a: A) => B): Promise<B[]> {
  const saida: B[] = new Array<B>(itens.length);
  for (let i = 0; i < itens.length; i++) {
    if (i > 0 && i % LINHAS_POR_VEZ === 0) await cederAVez();
    saida[i] = f(itens[i]!);
  }
  return saida;
}

/**
 * carga2-01: o tamanho de um pedaço (em unidades de texto). Antes o pedaço
 * era de LINHAS_POR_VEZ linhas, qualquer que fosse o tamanho delas: 490
 * observações de 65 000 quebras viravam um texto só de 223 MB na impressão.
 */
export const TEXTO_POR_PEDACO = 256 * 1024;

/**
 * Os pedaços de `linhas` já escritas por `escrever` — até LINHAS_POR_VEZ
 * linhas ou TEXTO_POR_PEDACO de texto (carga2-01), o que vier antes —,
 * cedendo a vez entre um e outro: a resposta sai em fluxo, sem montar (nem
 * converter para bytes) um texto grande num trecho só. O Readable.from de
 * quem envia só pede o pedaço seguinte quando o anterior saiu (a
 * contrapressão do fluxo).
 */
async function* emLotes<A>(
  inicio: string,
  linhas: readonly A[],
  escrever: (a: A) => string,
  fim: string,
): AsyncGenerator<string> {
  yield inicio;
  let pedaco = '';
  let noPedaco = 0;
  for (const l of linhas) {
    pedaco += escrever(l);
    noPedaco++;
    if (noPedaco >= LINHAS_POR_VEZ || pedaco.length >= TEXTO_POR_PEDACO) {
      yield pedaco;
      pedaco = '';
      noPedaco = 0;
      await cederAVez();
    }
  }
  if (pedaco !== '') yield pedaco;
  if (fim !== '') yield fim;
}

/**
 * carga2-01 (XM131): o teto das exportações (32 MB) vale para o que de fato é
 * escrito — na impressão, o escape do HTML (e(), com o nl2br: cada quebra vira
 * "<br />" e a quebra, cada aspa e apóstrofo uma entidade de 6 bytes, `&` 5,
 * `<` e `>` 4) e a célula; no CSV, as aspas dobradas, as duas aspas do campo e
 * o apóstrofo da fórmula (XM7). 490 observações de 65 000 quebras somavam
 * 32 MB no banco e 223 MB na impressão.
 *
 * vc-carga-01: a conta antes era feita no banco, com um REPLACE por caractere
 * especial sobre cada texto de até 64 KB, no filtro inteiro e sem parar: o
 * REPLACE do MariaDB custa por ocorrência (~0,5 µs), e 1 000 observações de
 * 65 000 aspas levavam 36 s só para chegar ao 413, prendendo a vaga da
 * exportação e um núcleo do banco. Agora a decisão vem em três degraus:
 *
 *  1. a soma crua (SUM(LENGTH), `bytesCrus`) e o mínimo de cada linha
 *     (`bytesFixosPorLinha`): se nem sem escape cabe, 413 sem ler as linhas;
 *  2. senão as linhas são lidas (a exportação as leria de qualquer jeito: a
 *     soma crua já cabe no teto) e o escape é contado no JS, sobre os mesmos
 *     textos e com os mesmos pesos (`bytesDoTextoNaSaida`), parando assim que
 *     passa do teto (`passaDoTetoNaSaida`) — uma leitura linear, sem REPLACE.
 */
export const PESO_NA_SAIDA: Record<'csv' | 'print', Readonly<Record<string, number>>> = {
  csv: { '"': 1 },
  print: { '\n': 6, '\r': 6, '"': 5, "'": 5, '&': 4, '<': 3, '>': 3 },
};
/** O que cada campo soma fora o texto: as aspas e o apóstrofo do CSV; a célula da impressão. */
export const FIXO_POR_CAMPO: Record<'csv' | 'print', number> = { csv: 3, print: 9 };

/** A soma, no banco, dos bytes crus das colunas (sem escape): barata, sem REPLACE. */
export function bytesCrus(colunas: readonly SQLWrapper[]): SQL {
  return sql.join(
    colunas.map((c) => sql`COALESCE(LENGTH(${c}), 0)`),
    sql` + `,
  );
}

/** O mínimo que uma linha soma na saída fora os textos: o fixo de cada campo e a folga da linha. */
export function bytesFixosPorLinha(campos: number, formato: 'csv' | 'print', folga: number): number {
  return campos * FIXO_POR_CAMPO[formato] + folga;
}

/** Os bytes de um texto na saída, fora o fixo do campo: os bytes UTF-8 mais o peso de cada especial. */
export function bytesDoTextoNaSaida(texto: string | null | undefined, formato: 'csv' | 'print'): number {
  if (!texto) return 0;
  const pesos = PESO_NA_SAIDA[formato];
  let extra = 0;
  for (let i = 0; i < texto.length; i++) {
    const p = pesos[texto[i]!];
    if (p !== undefined) extra += p;
  }
  return Buffer.byteLength(texto, 'utf8') + extra;
}

/**
 * Passa do teto na saída? Soma, linha a linha, os textos de `campos` com o
 * escape e o fixo por linha; para na primeira linha que passa do teto e cede
 * a vez ao laço de eventos a cada LINHAS_POR_VEZ linhas.
 */
export async function passaDoTetoNaSaida<A>(
  linhas: readonly A[],
  campos: (a: A) => readonly (string | null | undefined)[],
  formato: 'csv' | 'print',
  porLinha: number,
  teto: number,
): Promise<boolean> {
  let soma = 0;
  for (let i = 0; i < linhas.length; i++) {
    if (i > 0 && i % LINHAS_POR_VEZ === 0) await cederAVez();
    soma += porLinha;
    for (const t of campos(linhas[i]!)) soma += bytesDoTextoNaSaida(t, formato);
    if (soma > teto) return true;
  }
  return false;
}

/** O mesmo arquivo de arquivoCsv, em pedaços (carga2-02). */
export function pedacosDoCsv(
  colunas: readonly string[],
  linhas: readonly (readonly string[])[],
): AsyncGenerator<string> {
  return emLotes(
    BOM + linhaCsvSemEscape(colunas.map(neutralizarFormula)),
    linhas,
    (l) => linhaCsvSemEscape(l.map(neutralizarFormula)),
    '',
  );
}

const e = (t: string) =>
  t
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
const nl2br = (t: string) => t.replace(/(\r\n|\n\r|\n|\r)/g, '<br />$1');

interface DadosDaImpressao {
  titulo: string;
  organizacao: string;
  geradoEm: string;
  colunas: readonly string[];
  linhas: readonly (readonly string[])[];
  nonce: string;
}

function inicioDaImpressao(p: DadosDaImpressao): string {
  let h = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">';
  h += `<title>${e(p.titulo)}</title>`;
  h += `<style nonce="${p.nonce}">
        *{box-sizing:border-box;margin:0;padding:0}
        body{font-family:"Segoe UI",system-ui,sans-serif;color:#0f172a;padding:24px}
        h1{font-size:18px;margin-bottom:4px}
        .sub{color:#64748b;font-size:12px;margin-bottom:16px}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th,td{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top}
        th{background:#f1f5f9;text-transform:uppercase;letter-spacing:.3px;font-size:10px}
        .foot{margin-top:24px;font-size:11px;color:#64748b}
        .no-print{margin-bottom:12px}
        .no-print button{padding:8px 14px;background:#3b82f6;color:#fff;border:none;border-radius:6px;cursor:pointer}
        @media print { .no-print{display:none} body{padding:0} }
    </style></head><body>`;
  h += '<div class="no-print"><button type="button" id="imprimir">Imprimir / Salvar como PDF</button></div>';
  h += `<h1>${e(p.titulo)}</h1>`;
  h += `<p class="sub">${e(p.organizacao)} — gerado em ${p.geradoEm} — ${p.linhas.length} registro(s)</p>`;
  h += '<table><thead><tr>';
  for (const c of p.colunas) h += `<th>${e(c)}</th>`;
  h += '</tr></thead><tbody>';
  return h;
}

function linhaDaImpressao(l: readonly string[]): string {
  let h = '<tr>';
  for (const c of l) h += `<td>${nl2br(e(c))}</td>`;
  return h + '</tr>';
}

function fimDaImpressao(p: DadosDaImpressao): string {
  let h = '</tbody></table>';
  h += '<p class="foot">ManuHosp v5.0.0</p>';
  h += `<script nonce="${p.nonce}">document.getElementById('imprimir').addEventListener('click',function(){window.print();});</script>`;
  h += '</body></html>';
  return h;
}

/** renderPrint() (MA94): a página de impressão; `geradoEm` = 'd/m/Y H:i'. O botão vai por script com nonce. */
export function paginaDeImpressao(p: DadosDaImpressao): string {
  return inicioDaImpressao(p) + p.linhas.map(linhaDaImpressao).join('') + fimDaImpressao(p);
}

/** A mesma página de paginaDeImpressao, em pedaços (carga2-02). */
export function pedacosDaImpressao(p: DadosDaImpressao): AsyncGenerator<string> {
  return emLotes(inicioDaImpressao(p), p.linhas, linhaDaImpressao, fimDaImpressao(p));
}

/** CSP da impressão: só o <style> e o <script> com o nonce. */
export function cspDaImpressao(nonce: string): string {
  return [
    "default-src 'none'",
    `style-src 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    "object-src 'none'",
  ].join('; ');
}

/** As colunas da exportação das OS (MA95). */
export const COLUNAS_OS = [
  'OS',
  'Título',
  'Tipo',
  'Prioridade',
  'Status',
  'Equipamento',
  'Identificação',
  'Responsável',
  'Agendada',
  'Criada',
  'Concluída',
  'Custo',
] as const;

export interface LinhaExportacaoOs {
  osNumber: string;
  title: string;
  type: string;
  priority: string;
  status: string;
  equipment: string | null;
  assetCode: string | null;
  assigned: string | null;
  scheduledDate: string | null;
  createdAt: string | null;
  completedAt: string | null;
  cost: string | null;
}

/** Uma OS como o array_map do PHP a escreve (valores gravados, datas d/m/Y e d/m/Y H:i, "R$ x"). */
export function linhaDaOs(r: LinhaExportacaoOs, formatarCodigo: (c: string) => string): string[] {
  const data = (v: string | null, f: string) => (v ? formatarDataPhp(v, f) : '');
  const custo = r.cost === null ? 0 : Number.parseFloat(r.cost) || 0;
  return [
    r.osNumber,
    r.title,
    r.type,
    r.priority,
    r.status,
    r.equipment ?? '',
    formatarCodigo(r.assetCode ?? ''),
    r.assigned ?? '',
    data(r.scheduledDate, 'd/m/Y'),
    data(r.createdAt, 'd/m/Y H:i'),
    data(r.completedAt, 'd/m/Y H:i'),
    `R$ ${numeroBr(custo)}`,
  ];
}
