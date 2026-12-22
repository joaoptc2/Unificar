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

const e = (t: string) =>
  t
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
const nl2br = (t: string) => t.replace(/(\r\n|\n\r|\n|\r)/g, '<br />$1');

/** renderPrint() (MA94): a página de impressão; `geradoEm` = 'd/m/Y H:i'. O botão vai por script com nonce. */
export function paginaDeImpressao(p: {
  titulo: string;
  organizacao: string;
  geradoEm: string;
  colunas: readonly string[];
  linhas: readonly (readonly string[])[];
  nonce: string;
}): string {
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
  for (const l of p.linhas) {
    h += '<tr>';
    for (const c of l) h += `<td>${nl2br(e(c))}</td>`;
    h += '</tr>';
  }
  h += '</tbody></table>';
  h += '<p class="foot">ManuHosp v5.0.0</p>';
  h += `<script nonce="${p.nonce}">document.getElementById('imprimir').addEventListener('click',function(){window.print();});</script>`;
  h += '</body></html>';
  return h;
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
