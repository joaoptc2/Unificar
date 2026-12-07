#!/usr/bin/env node
/**
 * Medição do PDF gerado no servidor (docs/piloto-intranet.md, "Medições"):
 * tempo (p50/p95) para documentos de ~1, ~10 e ~50 páginas, memória do
 * processo da API e dos Chromium filhos dele, e o comportamento com N
 * pedidos simultâneos (fila de PDF_CONCORRENCIA vagas + PDF_FILA_MAX).
 *
 * Roda contra uma API de pé (o build de produção, de preferência), com uma
 * conta que tenha documents.create/export/delete na Intranet. Cria os
 * documentos de medição ("Medição PDF ...") e os apaga no fim.
 *
 *   MEDIR_SENHA=... node scripts/medir-pdf.mjs --url http://localhost:3000/app \
 *     --login admin --pid <pid do node da API> [--repeticoes 15] [--simultaneos 10]
 *
 * A senha vem só do ambiente (nunca da linha de comando, que fica no
 * histórico). A memória lê /proc (Linux): RSS do processo da API e o PSS
 * somado dele com todos os descendentes (o Chromium e seus processos).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { PDFDocument } from 'pdf-lib';

const { values: arg } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3000/app' },
    login: { type: 'string', default: 'admin' },
    pid: { type: 'string', default: '' },
    repeticoes: { type: 'string', default: '15' },
    simultaneos: { type: 'string', default: '10' },
    json: { type: 'boolean', default: false },
  },
});
const BASE = arg.url.replace(/\/+$/, '');
const ORIGEM = new URL(BASE).origin;
const SENHA = process.env.MEDIR_SENHA ?? '';
const PID = Number(arg.pid) || 0;
const REPETICOES = Number(arg.repeticoes);
const SIMULTANEOS = Number(arg.simultaneos);
if (!SENHA) {
  console.error('Defina MEDIR_SENHA com a senha da conta de medição.');
  process.exit(2);
}

// ---- memória (/proc) ----------------------------------------------------
function rssKb(pid) {
  try {
    const m = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'));
    return m ? Number(m[1]) : 0;
  } catch {
    return 0;
  }
}
function descendentes(raiz) {
  const filhos = new Map();
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, 'utf8');
      const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      if (!filhos.has(ppid)) filhos.set(ppid, []);
      filhos.get(ppid).push(Number(d));
    } catch {
      // processo terminou no meio da leitura
    }
  }
  const r = [];
  const pilha = [...(filhos.get(raiz) ?? [])];
  while (pilha.length) {
    const p = pilha.pop();
    r.push(p);
    pilha.push(...(filhos.get(p) ?? []));
  }
  return r;
}
/**
 * PSS (memória proporcional): a página compartilhada entre os processos do
 * Chromium conta uma vez só, dividida entre eles — somar RSS a contaria em
 * cada processo e inflaria o total.
 */
function pssKb(pid) {
  try {
    const m = /Pss:\s+(\d+) kB/.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'));
    return m ? Number(m[1]) : rssKb(pid);
  } catch {
    return 0;
  }
}
function memoria() {
  if (!PID) return null;
  const api = rssKb(PID);
  const filhos = descendentes(PID);
  const total = pssKb(PID) + filhos.reduce((s, p) => s + pssKb(p), 0);
  return { apiMb: api / 1024, totalMb: total / 1024, processos: filhos.length };
}
let picoApi = 0;
let picoTotal = 0;
function amostrar() {
  const m = memoria();
  if (!m) return;
  picoApi = Math.max(picoApi, m.apiMb);
  picoTotal = Math.max(picoTotal, m.totalMb);
}
function zerarPicos() {
  picoApi = 0;
  picoTotal = 0;
  amostrar();
}

// ---- HTTP ---------------------------------------------------------------
let cookie = '';
let csrf = '';
async function pedir(metodo, caminho, corpo) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: metodo,
    headers: {
      origin: ORIGEM,
      ...(cookie ? { cookie } : {}),
      ...(csrf && metodo !== 'GET' ? { 'x-csrf-token': csrf } : {}),
      ...(corpo ? { 'content-type': 'application/json' } : {}),
    },
    ...(corpo ? { body: JSON.stringify(corpo) } : {}),
  });
  return r;
}
async function entrar() {
  const r = await pedir('POST', '/auth/login', { login: arg.login, senha: SENHA });
  if (r.status !== 200) throw new Error(`login recusado (${r.status}): ${await r.text()}`);
  const c = r.headers.getSetCookie().find((x) => /unificar_sessao=/.test(x));
  cookie = c.split(';')[0];
  csrf = (await r.json()).csrf;
  if (!csrf) throw new Error('login pediu o segundo fator: use uma conta sem 2FA');
}

const paginasDoPdf = async (b) => (await PDFDocument.load(b)).getPageCount();

async function pdf(id) {
  const t0 = performance.now();
  const r = await pedir('GET', `/intranet/documentos/${id}/pdf`);
  const corpo = Buffer.from(await r.arrayBuffer());
  return {
    status: r.status,
    ms: performance.now() - t0,
    paginas: r.status === 200 ? await paginasDoPdf(corpo) : 0,
    bytes: corpo.length,
    erro: r.status === 200 ? '' : corpo.toString('utf8').slice(0, 200),
    retryAfter: r.headers.get('retry-after'),
  };
}

const PARAGRAFO =
  'Texto corrido do documento de medição: parágrafos de tamanho conhecido, com uma lista e uma ' +
  'tabela a cada tanto, para o PDF ter o trabalho de um documento comum da Intranet.';
function conteudo(paragrafos) {
  let html = '<h1>Documento de medição</h1>';
  for (let i = 1; i <= paragrafos; i++) {
    html += `<p>${i}. ${PARAGRAFO}</p>`;
    if (i % 20 === 0) {
      html +=
        '<ol><li data-list="ordered"><span class="ql-ui" contenteditable="false"></span>item um</li>' +
        '<li data-list="ordered"><span class="ql-ui" contenteditable="false"></span>item dois</li></ol>' +
        '<table><tbody><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></tbody></table>';
    }
  }
  return html;
}

const criados = [];
async function criar(titulo, paragrafos, layoutId) {
  const r = await pedir('POST', '/intranet/documentos', {
    titulo,
    conteudoHtml: conteudo(paragrafos),
    layoutId,
  });
  if (r.status !== 200) throw new Error(`criação recusada (${r.status}): ${await r.text()}`);
  const { id } = await r.json();
  criados.push(id);
  return id;
}

/** Ajusta o número de parágrafos até o PDF ter `alvo` páginas (no máximo 4 voltas). */
async function documentoDe(alvo, titulo, layoutId, paragrafosPorPagina) {
  let n = Math.max(3, Math.round(alvo * paragrafosPorPagina) - 2);
  const id = await criar(titulo, n, layoutId);
  for (let volta = 0; volta < 4; volta++) {
    const { paginas } = await pdf(id);
    if (paginas === alvo) break;
    n = Math.max(3, n + Math.round((alvo - paginas) * paragrafosPorPagina) - (paginas > alvo ? 1 : 0));
    const r = await pedir('PUT', `/intranet/documentos/${id}`, {
      titulo,
      conteudoHtml: conteudo(n),
      layoutId,
    });
    if (r.status !== 200) throw new Error(`gravação recusada (${r.status}): ${await r.text()}`);
  }
  return id;
}

function percentil(lista, p) {
  const o = [...lista].sort((a, b) => a - b);
  return o[Math.min(o.length - 1, Math.ceil((p / 100) * o.length) - 1)];
}
const r0 = (n) => Math.round(n);

async function principal() {
  await entrar();
  const editor = await (await pedir('GET', '/intranet/editor')).json();
  const layoutId = editor.layoutAtualId;
  const marca = new Date().toISOString().slice(0, 19);
  const resultado = { url: BASE, layoutId, repeticoes: REPETICOES, simultaneos: SIMULTANEOS };

  const amostrador = setInterval(amostrar, 50);
  resultado.memoriaAntes = memoria();

  // Calibração: parágrafos por página no layout padrão; o primeiro PDF
  // também mede a partida a frio (o navegador abre sob demanda).
  const calib = await criar(`Medição PDF ${marca} calibração`, 60, layoutId);
  const frio = await pdf(calib);
  resultado.partidaAFrio = { ms: r0(frio.ms), paginas: frio.paginas };
  const porPagina = 60 / frio.paginas;

  const docs = [];
  for (const alvo of [1, 10, 50]) {
    docs.push({
      alvo,
      id: await documentoDe(alvo, `Medição PDF ${marca} ${alvo} página(s)`, layoutId, porPagina),
    });
  }

  resultado.sequencial = [];
  for (const d of docs) {
    await pdf(d.id); // aquece este documento (consultas, caches do Chromium)
    zerarPicos();
    const tempos = [];
    let paginas = 0;
    let bytes = 0;
    for (let i = 0; i < REPETICOES; i++) {
      const x = await pdf(d.id);
      if (x.status !== 200) throw new Error(`PDF ${d.id}: ${x.status} ${x.erro}`);
      tempos.push(x.ms);
      paginas = x.paginas;
      bytes = x.bytes;
    }
    amostrar();
    resultado.sequencial.push({
      alvo: d.alvo,
      paginas,
      kb: r0(bytes / 1024),
      p50: r0(percentil(tempos, 50)),
      p95: r0(percentil(tempos, 95)),
      min: r0(Math.min(...tempos)),
      max: r0(Math.max(...tempos)),
      picoApiMb: r0(picoApi),
      picoTotalMb: r0(picoTotal),
    });
  }

  resultado.simultaneo = [];
  for (const d of docs.filter((x) => x.alvo !== 1)) {
    zerarPicos();
    // Enquanto os PDFs saem, o /healthz a cada 50 ms mede quanto a API
    // demora a atender outra pessoa (o event loop é um só).
    const saude = [];
    let medindo = true;
    const sonda = (async () => {
      while (medindo) {
        const t = performance.now();
        await fetch(`${BASE}/api/healthz`);
        saude.push(performance.now() - t);
        await new Promise((r) => setTimeout(r, 50));
      }
    })();
    const t0 = performance.now();
    const respostas = await Promise.all(Array.from({ length: SIMULTANEOS }, () => pdf(d.id)));
    const total = performance.now() - t0;
    medindo = false;
    await sonda;
    amostrar();
    const ok = respostas.filter((x) => x.status === 200);
    const contagem = {};
    for (const x of respostas) contagem[x.status] = (contagem[x.status] ?? 0) + 1;
    resultado.simultaneo.push({
      alvo: d.alvo,
      paginas: ok[0]?.paginas ?? 0,
      status: contagem,
      totalMs: r0(total),
      p50: ok.length
        ? r0(
            percentil(
              ok.map((x) => x.ms),
              50,
            ),
          )
        : null,
      maxMs: ok.length ? r0(Math.max(...ok.map((x) => x.ms))) : null,
      recusas: respostas
        .filter((x) => x.status !== 200)
        .map((x) => ({ status: x.status, ms: r0(x.ms), retryAfter: x.retryAfter, erro: x.erro })),
      picoApiMb: r0(picoApi),
      picoTotalMb: r0(picoTotal),
      healthzP50: r0(percentil(saude, 50)),
      healthzMax: r0(Math.max(...saude)),
    });
  }

  clearInterval(amostrador);
  resultado.memoriaDepois = memoria();
  return resultado;
}

try {
  const r = await principal();
  if (arg.json) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    const m = (x) =>
      x ? `${r0(x.apiMb)} MB (RSS da API) / ${r0(x.totalMb)} MB (PSS com ${x.processos} filhos)` : '—';
    console.log(`API: ${r.url} — layout ${r.layoutId}`);
    console.log(`Memória antes: ${m(r.memoriaAntes)}`);
    console.log(
      `Partida a frio (abre o Chromium): ${r.partidaAFrio.ms} ms, ${r.partidaAFrio.paginas} página(s)`,
    );
    console.log(`\nSequencial (${r.repeticoes} PDFs por documento, depois de aquecer):`);
    console.log('páginas | KB    | p50 ms | p95 ms | mín–máx ms  | pico API MB | pico total MB (PSS)');
    for (const s of r.sequencial) {
      console.log(
        `${String(s.paginas).padStart(7)} | ${String(s.kb).padStart(5)} | ${String(s.p50).padStart(6)} | ` +
          `${String(s.p95).padStart(6)} | ${`${s.min}–${s.max}`.padStart(11)} | ${String(s.picoApiMb).padStart(11)} | ` +
          `${String(s.picoTotalMb).padStart(13)}`,
      );
    }
    console.log(`\n${r.simultaneos} pedidos simultâneos:`);
    for (const s of r.simultaneo) {
      console.log(
        `${s.paginas} páginas: status ${JSON.stringify(s.status)}, total ${s.totalMs} ms, ` +
          `p50 ${s.p50} ms, máx ${s.maxMs} ms, pico ${s.picoApiMb} MB (API) / ${s.picoTotalMb} MB (total); ` +
          `/healthz no meio: p50 ${s.healthzP50} ms, máx ${s.healthzMax} ms`,
      );
      for (const x of s.recusas)
        console.log(`   recusa ${x.status} em ${x.ms} ms (Retry-After ${x.retryAfter}): ${x.erro}`);
    }
    console.log(`\nMemória depois: ${m(r.memoriaDepois)}`);
  }
} finally {
  for (const id of criados) await pedir('DELETE', `/intranet/documentos/${id}`).catch(() => undefined);
}
