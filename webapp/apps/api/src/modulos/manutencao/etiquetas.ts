/**
 * Página de etiquetas para impressão (docs/porte-manutencao.md MA54–MA56,
 * §3.5; M/pages/equipment_label.php): HTML próprio, montado no servidor, com
 * o CSS e a barra do PHP, os SVG do QR e do Code 128 do gerador
 * compartilhado (iguais aos do PHP byte a byte) e a CSP com nonce.
 *
 * Diferenças (XM24, PDM21): equipamento sem código fica de FORA, com o aviso
 * (o GET não grava código); o logotipo sai com o endereço certo (o PHP passa
 * a URL já absoluta pelo core_url de novo e ela sai duplicada); os links da
 * barra apontam para esta rota do app e a escolha dos elementos vai em
 * `ocultar` (o `hide` do PHP também é aceito na entrada).
 */
import { Manutencao } from '@unificar/shared';

const {
  ELEMENTOS_ETIQUETA,
  TAMANHOS_ETIQUETA,
  TAMANHO_ETIQUETA_PADRAO,
  LIMITES_MANUTENCAO: L,
  MENSAGENS_MANUTENCAO: M,
  formatarCodigo,
  svgCode128,
  svgQr,
} = Manutencao;

type Tamanho = Manutencao.TamanhoEtiqueta;
type Elemento = Manutencao.ElementoEtiqueta;

const e = (t: string) =>
  t
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

/** (int) trim($v) de cada item de `ids` (só positivos) ou `id`; até 500, sem repetidos, na ordem pedida. */
export function idsDaEtiqueta(ids: string, id: string): number[] {
  const lista: number[] = [];
  const intPhp = (v: string) => {
    const m = /^[ \t\n\r\v\f]*([+-]?\d+)/.exec(v);
    return m ? Number(m[1]) : 0;
  };
  if (ids !== '' && ids !== '0') {
    for (const v of ids.split(',')) {
      const n = intPhp(v.replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, ''));
      if (n > 0 && Number.isSafeInteger(n)) lista.push(n);
    }
  } else if (id !== '' && id !== '0') {
    lista.push(intPhp(id));
  }
  // array_values(array_unique(array_slice($ids, 0, 500))): corta antes de tirar os repetidos.
  return [...new Set(lista.slice(0, L.etiquetasMax))];
}

export interface OpcoesEtiqueta {
  tamanho: Tamanho;
  tinta: 'cor' | 'preto';
  ocultos: Elemento[];
}

/** Tamanho, tinta e elementos ocultos como o PHP os lê (padrões e "todos ocultos → o código volta"). */
export function opcoesDaEtiqueta(c: { tamanho: string; tinta: string; ocultar: string }): OpcoesEtiqueta {
  const tamanho: Tamanho = Object.hasOwn(TAMANHOS_ETIQUETA, c.tamanho)
    ? (c.tamanho as Tamanho)
    : TAMANHO_ETIQUETA_PADRAO;
  const padrao = TAMANHOS_ETIQUETA[tamanho].grade ? 'cor' : 'preto';
  const tinta = c.tinta === 'cor' || c.tinta === 'preto' ? c.tinta : padrao;
  const vistos = new Set<Elemento>();
  for (const k of c.ocultar.split(',')) {
    const t = k.replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '');
    if (t !== '' && Object.hasOwn(ELEMENTOS_ETIQUETA, t)) vistos.add(t as Elemento);
  }
  if (vistos.size === Object.keys(ELEMENTOS_ETIQUETA).length) vistos.delete('code');
  return { tamanho, tinta, ocultos: [...vistos] };
}

export interface ItemEtiqueta {
  id: number;
  nome: string;
  codigo: string;
  codigoPatrimonial: string | null;
  setor: string | null;
}

export interface EntradaDaPagina {
  itens: ItemEtiqueta[];
  /** Quantos ficaram de fora por não ter código (XM24). */
  semCodigo: number;
  ids: number[];
  opcoes: OpcoesEtiqueta;
  organizacao: string;
  paleta: { primary: string; text: string; muted: string; font: string };
  /** URL do logotipo da marca (só na tinta "cor"); vazia = sem logo. */
  logo: string;
  /** URL desta rota (sem a query). */
  urlDaRota: string;
  /** URL do QR de um código (o formato antigo, MA43). */
  urlDoQr: (codigo: string) => string;
  nonce: string;
  /** Os SVG já gerados por svgsDasEtiquetas (código → SVG), para a página não parar o processo. */
  svgs?: SvgsDasEtiquetas;
}

export interface SvgsDasEtiquetas {
  qr: ReadonlyMap<string, string>;
  barra: ReadonlyMap<string, string>;
}

/** Os tamanhos do QR e do Code 128 de um tamanho de etiqueta (os mesmos da página). */
function pixelsDosSvgs(tamanho: OpcoesEtiqueta['tamanho']): { qrPx: number; barPx: number } {
  const cfg = TAMANHOS_ETIQUETA[tamanho];
  return { qrPx: Math.round(cfg.altura * 4), barPx: Math.max(20, Math.round(cfg.altura * 1.1)) };
}

/**
 * Gera os QR e os Code 128 das etiquetas cedendo a vez ao laço de eventos a
 * cada 10 (carga1-02): 500 etiquetas levavam ~1,5 s de CPU num trecho só, e
 * o processo inteiro (login, sino, páginas públicas) esperava junto.
 */
export async function svgsDasEtiquetas(
  itens: readonly ItemEtiqueta[],
  opcoes: OpcoesEtiqueta,
  urlDoQr: (codigo: string) => string,
): Promise<SvgsDasEtiquetas> {
  const { qrPx, barPx } = pixelsDosSvgs(opcoes.tamanho);
  const ocultos = new Set(opcoes.ocultos);
  const qr = new Map<string, string>();
  const barra = new Map<string, string>();
  for (let i = 0; i < itens.length; i++) {
    if (i > 0 && i % 10 === 0) await new Promise<void>((r) => setImmediate(r));
    const c = itens[i]!.codigo;
    if (!ocultos.has('qr') && !qr.has(c)) qr.set(c, svgQr(urlDoQr(c), qrPx));
    if (!ocultos.has('bar') && !barra.has(c)) barra.set(c, svgCode128(c, barPx, false));
  }
  return { qr, barra };
}

/** http_build_query de pares (RFC 1738: espaço vira '+'). */
function query(pares: [string, string][]): string {
  return pares
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%20/g, '+')}`)
    .join('&');
}

/** número como o PHP o escreve no CSS ("7.2", "4"). */
const num = (n: number) => String(Math.round(n * 1e10) / 1e10);

/** A página inteira (o HTML do PHP, com os ajustes do cabeçalho deste arquivo). */
export function paginaDeEtiquetas(p: EntradaDaPagina): string {
  const cfg = TAMANHOS_ETIQUETA[p.opcoes.tamanho];
  const preto = p.opcoes.tinta === 'preto';
  const corDestaque = preto ? '#000000' : p.paleta.primary;
  const corTexto = preto ? '#000000' : p.paleta.text;
  const corFraca = preto ? '#333333' : p.paleta.muted;
  const logo = preto ? '' : p.logo;
  const ocultos = new Set(p.opcoes.ocultos);
  const mostra = (k: Elemento) => !ocultos.has(k);

  const base: [string, string][] =
    p.ids.length === 0 ? [] : p.ids.length > 1 ? [['ids', p.ids.join(',')]] : [['id', String(p.ids[0])]];
  const urlCom = (extra: Partial<Record<'tamanho' | 'tinta', string>>) => {
    const q: [string, string][] = [
      ['tamanho', extra.tamanho ?? p.opcoes.tamanho],
      ['tinta', extra.tinta ?? p.opcoes.tinta],
    ];
    if (ocultos.size > 0) q.push(['ocultar', [...ocultos].join(',')]);
    return `${p.urlDaRota}?${query([...base, ...q])}`;
  };

  const temRodape = mostra('bar') || mostra('code');
  const temTexto = mostra('logo') || mostra('org') || mostra('name') || mostra('sector');
  const barMax = num(Math.max(4, cfg.altura * 0.24));

  const css = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { background: #e5e7eb; font-family: ${p.paleta.font}; color: ${corTexto}; }

    .toolbar { background: #fff; border-bottom: 1px solid #cbd5e1; padding: 10px 16px; display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; font-size: 14px; }
    .toolbar a, .toolbar button { padding: 6px 12px; border: 1px solid #94a3b8; background: #f8fafc; border-radius: 6px; cursor: pointer; text-decoration: none; color: #0f172a; font-size: 14px; }
    .toolbar a.active { background: #2563eb; border-color: #2563eb; color: #fff; }
    .toolbar .btn-print { background: #16a34a; border-color: #16a34a; color: #fff; font-weight: 600; }
    .toolbar .muted { color: #64748b; }
    .toolbar .grupo { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; }
    .toolbar .sep { width: 100%; height: 0; }
    .toolbar .grupo-total { width: 100%; }
    .toolbar .total { margin-left: auto; }
    .toolbar .aviso { width: 100%; color: #92400e; background: #fef3c7; border: 1px solid #fcd34d; border-radius: 6px; padding: 6px 10px; }
    .toolbar label.chk { display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border: 1px solid #cbd5e1; border-radius: 6px; cursor: pointer; user-select: none; background: #f8fafc; }
    .toolbar label.chk input { margin: 0; cursor: pointer; }
    .toolbar label.chk:has(input:checked) { background: #eff6ff; border-color: #93c5fd; }
    .sheet { margin: 12px auto; }

    .label { background: #fff; width: ${cfg.largura}mm; height: ${cfg.altura}mm; padding: 1.2mm 1.6mm; overflow: hidden; display: flex; flex-direction: column; gap: 0.6mm; page-break-inside: avoid; break-inside: avoid; }

    .label .top { display: flex; gap: 1.5mm; flex: 1 1 auto; min-height: 0; align-items: stretch; }
    .label .txt { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 0.3mm; }
    .label .marca  { display: flex; align-items: center; gap: 1mm; min-width: 0; }
    .label .marca img { height: 3.2mm; width: auto; max-width: 16mm; object-fit: contain; display: block; }
    .label .org    { font-size: 2.1mm; color: ${corFraca}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .label .name   { font-weight: bold; font-size: 3.2mm; line-height: 1.15; color: ${corTexto}; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .label .sector { font-size: 2.4mm; color: ${corFraca}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    .label .qr { flex: 0 0 auto; height: 100%; aspect-ratio: 1 / 1; max-width: 100%; }
    .label .qr svg { display: block; width: 100%; height: 100%; }

    .label .bottom { flex: 0 0 auto; display: flex; flex-direction: column; align-items: center; gap: 0.3mm; }
    .label .bar { width: 100%; max-height: ${barMax}mm; }
    .label .bar svg { display: block; width: 100%; height: 100%; max-height: ${barMax}mm; }
    .label .code { font-family: "Courier New", Courier, monospace; font-weight: bold; font-size: ${cfg.altura >= 40 ? '4' : '3.2'}mm; letter-spacing: 0.3mm; text-align: center; line-height: 1.05; white-space: nowrap; color: ${corTexto}; }

    .label.qr-only .top { justify-content: center; }
    .label.qr-only .qr  { height: 100%; }

    .label.no-qr .txt { text-align: left; }
${
  cfg.grade
    ? `
    .sheet { width: 210mm; min-height: 297mm; background: #fff; padding: 0; page-break-after: always; break-after: page; }
    .grid { display: grid; grid-template-columns: repeat(3, 70mm); grid-auto-rows: 37mm; }
    .grid .label { border: 0.2mm dashed #bbb; width: 70mm; height: 37mm; border-left: 1mm solid ${corDestaque}; }
    @page { size: A4 portrait; margin: 0; }
    @media print { .sheet { margin: 0; } .grid .label { border-color: #ddd; } }`
    : `
    .sheet { display: flex; flex-wrap: wrap; gap: 6mm; justify-content: center; max-width: 900px; }
    .label { box-shadow: 0 1px 4px rgba(0,0,0,.25); }
    @page { size: ${cfg.largura}mm ${cfg.altura}mm; margin: 0; }
    @media print {
        .sheet { display: block; margin: 0; max-width: none; }
        .label { box-shadow: none; page-break-after: always; break-after: page; margin: 0; }
        .label:last-child { page-break-after: auto; break-after: auto; }
    }`
}

    @media print { html, body { background: #fff; } .toolbar { display: none; } }
    .empty { background: #fff; padding: 40px; text-align: center; color: #64748b; margin: 40px auto; max-width: 500px; border-radius: 8px; }
`;

  const tamanhos = (Object.keys(TAMANHOS_ETIQUETA) as Tamanho[])
    .map(
      (k) =>
        `<a href="${e(urlCom({ tamanho: k }))}" class="${k === p.opcoes.tamanho ? 'active' : ''}">${e(TAMANHOS_ETIQUETA[k].rotulo)}</a>`,
    )
    .join('\n        ');
  const caixas = (Object.keys(ELEMENTOS_ETIQUETA) as Elemento[])
    .map(
      (k) =>
        `<label class="chk">\n                <input type="checkbox" data-el="${e(k)}" ${mostra(k) ? 'checked' : ''}>\n                ${e(ELEMENTOS_ETIQUETA[k])}\n            </label>`,
    )
    .join('\n            ');

  let corpo: string;
  if (p.itens.length === 0) {
    corpo = `<div class="empty">${e(M.nenhumEquipamentoEtiqueta)}</div>`;
  } else {
    const { qrPx, barPx } = pixelsDosSvgs(p.opcoes.tamanho);
    let classes = 'label';
    if (!mostra('qr')) classes += ' no-qr';
    else if (!temTexto) classes += ' qr-only';
    const lotes: ItemEtiqueta[][] = [];
    if (cfg.grade) for (let i = 0; i < p.itens.length; i += 24) lotes.push(p.itens.slice(i, i + 24));
    else lotes.push(p.itens);
    corpo = lotes
      .map((lote) => {
        const etiquetas = lote
          .map((it) => {
            const partes: string[] = [];
            if (temTexto || mostra('qr')) {
              let txt = '';
              if (temTexto) {
                let marca = '';
                if (mostra('logo') && logo !== '') {
                  marca = `<div class="marca"><img src="${e(logo)}" alt="">${mostra('org') ? `<span class="org">${e(p.organizacao)}</span>` : ''}</div>`;
                } else if (mostra('org')) {
                  marca = `<div class="org">${e(p.organizacao)}</div>`;
                }
                txt =
                  `<div class="txt">${marca}` +
                  (mostra('name') ? `<div class="name">${e(it.nome)}</div>` : '') +
                  (mostra('sector')
                    ? `<div class="sector">${e(it.setor ?? 'Setor não definido')}${it.codigoPatrimonial !== null && it.codigoPatrimonial !== '' && it.codigoPatrimonial !== '0' ? ` · ${e(it.codigoPatrimonial)}` : ''}</div>`
                    : '') +
                  '</div>';
              }
              const qr = mostra('qr')
                ? `<div class="qr">${p.svgs?.qr.get(it.codigo) ?? svgQr(p.urlDoQr(it.codigo), qrPx)}</div>`
                : '';
              partes.push(`<div class="top">${txt}${qr}</div>`);
            }
            if (temRodape) {
              partes.push(
                '<div class="bottom">' +
                  (mostra('bar')
                    ? `<div class="bar">${p.svgs?.barra.get(it.codigo) ?? svgCode128(it.codigo, barPx, false)}</div>`
                    : '') +
                  (mostra('code') ? `<div class="code">${e(formatarCodigo(it.codigo))}</div>` : '') +
                  '</div>',
              );
            }
            return `<div class="${classes}">${partes.join('')}</div>`;
          })
          .join('\n');
        return `<div class="sheet">${cfg.grade ? '<div class="grid">' : ''}${etiquetas}${cfg.grade ? '</div>' : ''}</div>`;
      })
      .join('\n');
  }

  const aviso =
    p.semCodigo > 0 ? `\n    <div class="aviso">${e(M.etiquetasSemCodigo(p.semCodigo))}</div>` : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Etiquetas de equipamento (${p.itens.length})</title>
<style nonce="${p.nonce}">${css}</style>
</head>
<body>
<div class="toolbar">
    <div class="grupo">
        <strong>Tamanho:</strong>
        ${tamanhos}
    </div>
    <div class="sep"></div>
    <div class="grupo">
        <strong>Mostrar:</strong>
            ${caixas}
    </div>
    <div class="sep"></div>
    <div class="grupo">
        <strong>Tinta:</strong>
        <a href="${e(urlCom({ tinta: 'cor' }))}" class="${p.opcoes.tinta === 'cor' ? 'active' : ''}">Cores da marca</a>
        <a href="${e(urlCom({ tinta: 'preto' }))}" class="${p.opcoes.tinta === 'preto' ? 'active' : ''}">Preto puro</a>
        <span class="muted">Térmica monocromática: use preto puro.</span>
    </div>
    <div class="sep"></div>
    <div class="grupo grupo-total">
        <button type="button" class="btn-print" id="btnImprimir">&#9113; Imprimir</button>
        <button type="button" id="btnTudo">Mostrar tudo</button>
        <span class="muted total">${p.itens.length} etiqueta(s) — ${e(p.organizacao)}</span>
    </div>${aviso}
</div>

${corpo}

<script nonce="${p.nonce}">
(function () {
    'use strict';
    // Marcar/desmarcar recarrega com o novo ?ocultar= (o layout é montado no
    // servidor): o que está na tela é exatamente o que sai na impressora.
    var caixas = document.querySelectorAll('.toolbar input[data-el]');

    function aplicar(ocultos) {
        var u = new URL(window.location.href);
        u.searchParams.delete('hide');
        if (ocultos.length) { u.searchParams.set('ocultar', ocultos.join(',')); }
        else                { u.searchParams.delete('ocultar'); }
        window.location.href = u.toString();
    }

    function ocultosAtuais() {
        var fora = [];
        caixas.forEach(function (c) { if (!c.checked) fora.push(c.dataset.el); });
        return fora;
    }

    caixas.forEach(function (c) {
        c.addEventListener('change', function () {
            var fora = ocultosAtuais();
            if (fora.length === caixas.length) {
                fora = fora.filter(function (k) { return k !== 'code'; });
            }
            try { localStorage.setItem('${Manutencao.CHAVE_OCULTOS_ETIQUETA}', fora.join(',')); } catch (e) { /* sem storage */ }
            aplicar(fora);
        });
    });

    document.getElementById('btnImprimir').addEventListener('click', function () { window.print(); });
    document.getElementById('btnTudo').addEventListener('click', function () {
        try { localStorage.removeItem('${Manutencao.CHAVE_OCULTOS_ETIQUETA}'); } catch (e) { /* sem storage */ }
        aplicar([]);
    });

    // Primeira visita sem a escolha na URL: repete a escolha anterior.
    var q = new URL(window.location.href).searchParams;
    if (!q.has('ocultar') && !q.has('hide')) {
        var salvo = null;
        try { salvo = localStorage.getItem('${Manutencao.CHAVE_OCULTOS_ETIQUETA}'); } catch (e) { /* sem storage */ }
        if (salvo) { aplicar(salvo.split(',').filter(Boolean)); }
    }
})();
</script>
</body>
</html>
`;
}

/** CSP da página: só o <style> e o <script> com o nonce; imagens só data: e o logotipo. */
export function cspDaEtiqueta(nonce: string, logo: string): string {
  let origemDoLogo = '';
  if (logo !== '') {
    try {
      const u = new URL(logo);
      origemDoLogo = ` ${u.origin}${u.pathname}`;
    } catch {
      origemDoLogo = '';
    }
  }
  return [
    "default-src 'none'",
    `style-src 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
    `img-src data:${origemDoLogo}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    "object-src 'none'",
  ].join('; ');
}
