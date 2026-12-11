#!/usr/bin/env node
/**
 * Medição do módulo Documentos (docs/porte-documentos.md, §15.5 "Medições"):
 *
 * - envio de um arquivo de 50 MiB (tempo e pico de memória do processo da API);
 * - 5 envios simultâneos de 50 MiB, de 5 pessoas e da mesma pessoa (teto X14);
 * - a lista dos controlados com N documentos (padrão 5 000): tempo (p50/p95)
 *   e SELECTs por pedido, no app novo e, com --php, na mesma tela do PHP;
 * - o CSV dos controlados, sozinho (pedidos seguidos da mesma pessoa) e com
 *   1, 5 e 10 pedidos simultâneos de pessoas diferentes (o teto é de uma
 *   exportação por pessoa — X14);
 * - "csv-carga" (carga-01, §17): 60 exportações ao mesmo tempo, da mesma
 *   pessoa e de dez pessoas, contra os tetos do CSV (X14) — quantas foram
 *   servidas e recusadas, o pico do processo e se ele continua no ar.
 *
 * SÓ PARA BANCO DE TESTE (o do ambiente de testes, por exemplo): cria cinco
 * contas fictícias "medicao.N" (ADMINISTRADORAS, com a mesma senha da conta de
 * medição; mais dez com "csv" ou "csv-carga") e completa os controlados até
 * --documentos com documentos fictícios do editor ("Medição-porte POP fictício
 * NNNNN", ~20 KB de conteúdo cada, como um POP de verdade). No fim apaga os
 * documentos e as contas que criou — e, com --uploads (o UPLOADS_DIR da API),
 * os arquivos enviados. A auditoria dos envios fica (é só de acréscimo). Se as
 * contas "medicao.N" já existem, o script para antes de medir.
 *
 * Trava contra a produção (medir-documentos-trava.mjs):
 *  - sem --aplicar, o script só mostra o que faria e sai — não abre o banco
 *    nem a API, não grava nada (nem precisa de MEDIR_SENHA e --pid);
 *  - com --aplicar, recusa (código 3, nada gravado) um DB_NAME que não
 *    pareça de teste — o nome tem de conter teste, ensaio, doc1, medicao,
 *    e2e ou _test —, a não ser que o nome do banco seja repetido em
 *    --confirmar-banco <nome> (decisão consciente: cria contas
 *    administradoras temporárias no banco; nunca no da produção em uso).
 *
 *   # o plano, sem gravar:
 *   DB_NAME=unificar_testes node apps/api/scripts/medir-documentos.mjs --etapas lista,csv
 *   # a medição:
 *   MEDIR_SENHA=... DB_NAME=unificar_testes node apps/api/scripts/medir-documentos.mjs --aplicar \
 *     --url http://localhost:3000/app --login teste.qualidade --pid <pid do node da API> \
 *     [--php http://127.0.0.1:8080] [--uploads <UPLOADS_DIR>] [--documentos 5000] \
 *     [--etapas envio,simultaneos,lista,csv,csv-carga]
 *
 * A senha vem só do ambiente (nunca da linha de comando). O banco é lido de
 * DB_SOCKET (padrão /run/mysqld/mysqld.sock) ou DB_HOST/DB_PORT, DB_USER
 * (padrão root), DB_PASSWORD e DB_NAME, como a API. Os SELECTs por pedido
 * saem do Com_select global do MariaDB: rode sem mais ninguém usando o banco.
 * A memória lê /proc (Linux).
 */
import { randomBytes } from 'node:crypto';
import { openAsBlob, readFileSync } from 'node:fs';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import mysql from 'mysql2/promise';
import { decidirModo } from './medir-documentos-trava.mjs';

const { values: arg } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3000/app' },
    php: { type: 'string', default: '' },
    login: { type: 'string', default: 'teste.qualidade' },
    pid: { type: 'string', default: '' },
    uploads: { type: 'string', default: '' },
    documentos: { type: 'string', default: '5000' },
    repeticoes: { type: 'string', default: '20' },
    etapas: { type: 'string', default: 'envio,simultaneos,lista,csv' },
    aplicar: { type: 'boolean', default: false },
    'confirmar-banco': { type: 'string', default: '' },
  },
});
const BASE = arg.url.replace(/\/+$/, '');
const ORIGEM = new URL(BASE).origin;
const PHP = arg.php.replace(/\/+$/, '');
const SENHA = process.env.MEDIR_SENHA ?? '';
const PID = Number(arg.pid) || 0;
const ETAPAS = new Set(arg.etapas.split(',').map((e) => e.trim()));
const REPETICOES = Number(arg.repeticoes);
// Prefixo do título de tudo o que o script cria (e só disso ele apaga no fim).
const TITULO = 'Medição-porte';
// ---- trava contra a produção (antes de abrir o banco ou a API) ---------------
const decisao = decidirModo({
  aplicar: arg.aplicar,
  banco: process.env.DB_NAME,
  confirmarBanco: arg['confirmar-banco'],
});
if (decisao.modo === 'recusar') {
  console.error(`Recusado: ${decisao.motivo}`);
  process.exit(3);
}
if (decisao.modo === 'simular') {
  const quer = (...e) => e.some((x) => ETAPAS.has(x));
  const plano = [
    `Banco (DB_NAME): ${process.env.DB_NAME || '(não definido)'}; API: ${BASE}${PHP ? `; PHP: ${PHP}` : ''}.`,
    `Etapas: ${[...ETAPAS].join(', ')}.`,
  ];
  if (quer('envio', 'simultaneos'))
    plano.push('Enviaria PDFs fictícios de 50 MiB como não controlados "Medição-porte ..." pela API.');
  if (quer('simultaneos')) plano.push('Criaria as contas administradoras medicao.1 a medicao.5.');
  if (quer('lista', 'csv', 'csv-carga'))
    plano.push(
      `Completaria os controlados até ${arg.documentos} com documentos fictícios "Medição-porte POP ...".`,
    );
  if (quer('csv', 'csv-carga')) plano.push('Criaria as contas administradoras medicao.6 a medicao.15.');
  plano.push(
    'No fim apagaria os documentos e as contas que criou' + (arg.uploads ? ' e os arquivos enviados.' : '.'),
  );
  const destino = decidirModo({
    aplicar: true,
    banco: process.env.DB_NAME,
    confirmarBanco: arg['confirmar-banco'],
  });
  plano.push(
    destino.modo === 'aplicar'
      ? `Com --aplicar: seguiria (${destino.motivo})`
      : `Com --aplicar: seria recusado (${destino.motivo})`,
  );
  console.log(`Simulação — ${decisao.motivo}\n- ${plano.join('\n- ')}`);
  process.exit(0);
}
if (!SENHA || !PID) {
  console.error('Defina MEDIR_SENHA no ambiente e passe --pid com o processo da API.');
  process.exit(2);
}

const banco = await mysql.createConnection({
  ...(process.env.DB_HOST
    ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
    : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
  user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME,
  multipleStatements: false,
});
const sql = async (q, p = []) => (await banco.query(q, p))[0];

// ---- medidas ----------------------------------------------------------------
const mib = (b) => Math.round(b / 1048576);
function rss() {
  const m = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${PID}/status`, 'utf8'));
  return m ? Number(m[1]) * 1024 : 0;
}
/** Roda `fn` amostrando o RSS da API a cada 5 ms; devolve resultado, tempo e pico. */
async function comAmostras(fn) {
  let pico = rss();
  let parar = false;
  const amostras = (async () => {
    while (!parar) {
      pico = Math.max(pico, rss());
      await new Promise((r) => setTimeout(r, 5));
    }
  })();
  const t0 = performance.now();
  const r = await fn();
  const ms = performance.now() - t0;
  parar = true;
  await amostras;
  return { r, ms, pico };
}
const percentil = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((q / 100) * s.length))]);
};
async function comSelect() {
  const [linha] = await sql("SHOW GLOBAL STATUS LIKE 'Com_select'");
  return Number(linha.Value);
}

// ---- sessões ----------------------------------------------------------------
async function entrarNoApp(login) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGEM },
    body: JSON.stringify({ login, senha: SENHA }),
  });
  if (r.status !== 200) throw new Error(`login de ${login} no app: ${r.status}`);
  await r.arrayBuffer();
  const cookie = r.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const me = await (await fetch(`${BASE}/api/auth/me`, { headers: { cookie } })).json();
  return { cookie, csrf: me.csrf };
}
async function entrarNoPhp(login) {
  let cookie = '';
  const guardar = (r) => {
    const c = r.headers.getSetCookie().map((x) => x.split(';')[0]);
    if (c.length) cookie = c.join('; ');
  };
  const tela = await fetch(`${PHP}/index.php?m=auth&a=login`);
  guardar(tela);
  const csrf = /name="_csrf_token" value="([^"]+)"/.exec(await tela.text())?.[1] ?? '';
  const r = await fetch(`${PHP}/index.php?m=auth&a=do_login`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ login, password: SENHA, _csrf_token: csrf }),
    redirect: 'manual',
  });
  guardar(r);
  await r.arrayBuffer();
  return cookie;
}

/** Cria as contas fictícias "medicao.N" (de..ate), administradoras, com a senha da conta de medição. */
async function criarContas(de, ate) {
  const [{ password_hash: hash }] = await sql('SELECT password_hash FROM users WHERE username = ?', [
    arg.login,
  ]);
  const criadas = [];
  for (let i = de; i <= ate; i++) {
    await sql(
      `INSERT INTO users (name, username, email, password_hash, is_admin, active, force_password_change)
       VALUES (?, ?, ?, ?, 1, 1, 0)`,
      [`Medição ${i} (fictício)`, `medicao.${i}`, `medicao.${i}@teste.invalid`, hash],
    );
    contas.push(`medicao.${i}`);
    criadas.push(`medicao.${i}`);
  }
  return criadas;
}

/** Cadastra um não controlado com o arquivo (o mesmo formulário da tela). */
async function enviar(sessao, arquivo, titulo) {
  const form = new FormData();
  const campos = {
    controlado: '0',
    titulo,
    categoria: 'Outros',
    origem: 'upload',
    confidencialidade: 'internal',
    revisaoMeses: '12',
    avisoDias: '30',
    status: 'approved',
  };
  for (const [k, v] of Object.entries(campos)) form.append(k, v);
  form.append('arquivo', await openAsBlob(arquivo, { type: 'application/pdf' }), 'medicao.pdf');
  const r = await fetch(`${BASE}/api/documentos/documentos`, {
    method: 'POST',
    headers: { cookie: sessao.cookie, 'x-csrf-token': sessao.csrf, origin: ORIGEM },
    body: form,
  });
  return { status: r.status, corpo: await r.text() };
}

// ---- preparo ----------------------------------------------------------------
const pasta = await mkdtemp(join(tmpdir(), 'medir-documentos-'));
const resultado = {};
const contas = [];
try {
  const qualidade = await entrarNoApp(arg.login);

  if (ETAPAS.has('envio') || ETAPAS.has('simultaneos')) {
    // PDF fictício de exatamente 50 MiB (cabeçalho de PDF + bytes aleatórios).
    const arquivo = join(pasta, 'medicao-50mib.pdf');
    const f = await open(arquivo, 'w');
    const TAM = 50 * 1048576;
    let escrito = (await f.write(Buffer.from('%PDF-1.4\n% arquivo de medição fictício\n'))).bytesWritten;
    const bloco = randomBytes(1048576);
    while (escrito < TAM)
      escrito += (await f.write(bloco.subarray(0, Math.min(bloco.length, TAM - escrito)))).bytesWritten;
    await f.close();
    // Aquecimento: o detector de MIME carrega no primeiro envio (≈ 46 MB, §6.2).
    const pequeno = join(pasta, 'aquecimento.pdf');
    const g = await open(pequeno, 'w');
    await g.write('%PDF-1.4\n% aquecimento fictício\n%%EOF\n');
    await g.close();
    await enviar(qualidade, pequeno, `${TITULO} aquecimento`);

    if (ETAPAS.has('envio')) {
      const antes = rss();
      const ms = [];
      let pico = 0;
      for (let i = 1; i <= 5; i++) {
        const m = await comAmostras(() => enviar(qualidade, arquivo, `${TITULO} 50 MiB ${i}`));
        if (m.r.status !== 200) throw new Error(`envio de 50 MiB: ${m.r.status}`);
        ms.push(m.ms);
        pico = Math.max(pico, m.pico);
      }
      resultado.envio = {
        ms: ms.map(Math.round),
        p50: percentil(ms, 50),
        rssAntesMiB: mib(antes),
        picoMiB: mib(pico),
      };
      console.log('envio de 50 MiB', JSON.stringify(resultado.envio));
    }

    if (ETAPAS.has('simultaneos')) {
      const sessoes = [];
      for (const c of await criarContas(1, 5)) sessoes.push(await entrarNoApp(c));
      for (const [rotulo, quem] of [
        ['cinco pessoas', sessoes],
        ['mesma pessoa', sessoes.map(() => qualidade)],
      ]) {
        const antes = rss();
        const m = await comAmostras(() =>
          Promise.all(
            quem.map(async (s, i) => {
              const t0 = performance.now();
              const r = await enviar(s, arquivo, `${TITULO} simultâneo ${i + 1}`);
              return { status: r.status, ms: Math.round(performance.now() - t0) };
            }),
          ),
        );
        resultado[`simultaneos (${rotulo})`] = {
          respostas: m.r.map((x) => x.status),
          msPorPedido: m.r.map((x) => x.ms),
          totalMs: Math.round(m.ms),
          rssAntesMiB: mib(antes),
          picoMiB: mib(m.pico),
        };
        console.log(`5 envios simultâneos (${rotulo})`, JSON.stringify(resultado[`simultaneos (${rotulo})`]));
      }
    }
  }

  if (ETAPAS.has('lista') || ETAPAS.has('csv') || ETAPAS.has('csv-carga')) {
    const [{ n: ja }] = await sql(
      'SELECT COUNT(*) AS n FROM doc_documents WHERE deleted_at IS NULL AND is_controlled = 1',
    );
    const falta = Number(arg.documentos) - Number(ja);
    if (falta > 0) {
      const setores = (
        await sql('SELECT id FROM doc_sectors WHERE deleted_at IS NULL AND is_active = 1')
      ).map((s) => s.id);
      const conteudo = `<h2>Procedimento fictício</h2>${'<p>Texto fictício de medição para encher o conteúdo do documento.</p>'.repeat(300)}`;
      for (let i = 0; i < falta; i += 500) {
        const linhas = [];
        for (let j = i; j < Math.min(falta, i + 500); j++) {
          const n = Number(ja) + j;
          linhas.push([
            1, // a unidade da instalação
            `${TITULO} POP fictício ${String(n).padStart(5, '0')}`,
            ['POPs', 'Protocolos Clínicos', 'Manuais', 'Normas Técnicas'][n % 4],
            setores.length ? setores[n % setores.length] : null,
            1,
            ['approved', 'approved', 'approved', 'pending_review', 'draft'][n % 5],
            new Date(Date.now() + ((n % 900) - 100) * 86400000).toISOString().slice(0, 10),
            new Date(Date.now() + ((n % 700) - 50) * 86400000).toISOString().slice(0, 10),
            12,
            30,
            `MED-${String(n).padStart(5, '0')}`,
            'Equipe fictícia',
            'internal',
            'editor',
            conteudo,
            1,
            1,
          ]);
        }
        await sql(
          `INSERT INTO doc_documents (hospital_id, title, category, sector_id, is_controlled, status,
             expiration_date, next_review_date, review_interval_months, notify_days_before, document_code,
             responsible, confidentiality, source, content_html, current_version, ack_cycle) VALUES ?`,
          [linhas],
        );
      }
    }
    const [{ n: total }] = await sql(
      'SELECT COUNT(*) AS n FROM doc_documents WHERE deleted_at IS NULL AND is_controlled = 1',
    );
    resultado.documentosControlados = Number(total);

    /** Tempo (p50/p95 de REPETICOES, depois de aquecer) e SELECTs de um pedido. */
    async function medir(fazer) {
      await fazer();
      const a = await comSelect();
      await fazer();
      const selects = (await comSelect()) - a;
      const ms = [];
      for (let i = 0; i < REPETICOES; i++) {
        const t0 = performance.now();
        await fazer();
        ms.push(performance.now() - t0);
      }
      return { p50: percentil(ms, 50), p95: percentil(ms, 95), selects };
    }
    const doApp = (caminho) => async () => {
      const r = await fetch(`${BASE}/api/documentos${caminho}`, { headers: { cookie: qualidade.cookie } });
      if (r.status !== 200) throw new Error(`${caminho}: ${r.status}`);
      return r.arrayBuffer();
    };
    const cookiePhp = PHP ? await entrarNoPhp(arg.login) : '';
    const doPhp = (consulta) => async () => {
      const r = await fetch(`${PHP}/index.php?m=documentos&url=documents${consulta}`, {
        headers: { cookie: cookiePhp },
      });
      const t = await r.text();
      if (r.status !== 200 || !t.includes('Total:')) throw new Error(`PHP ${consulta}: ${r.status}`);
      return t;
    };

    if (ETAPAS.has('lista')) {
      for (const [rotulo, app, php] of [
        ['primeira página', '/controlados', ''],
        ['vencendo', '/controlados?filtro=expiring', '&filter=expiring'],
        ['busca', '/controlados?busca=MED-004', '&search=MED-004'],
        ['página 100', '/controlados?pagina=100', '&page=100'],
      ]) {
        resultado[`lista: ${rotulo}`] = {
          app: await medir(doApp(app)),
          ...(PHP ? { php: await medir(doPhp(php)) } : {}),
        };
        console.log(`lista: ${rotulo}`, JSON.stringify(resultado[`lista: ${rotulo}`]));
      }
    }

    // Dez pessoas para os pedidos simultâneos: o teto é de uma exportação por pessoa.
    const dez = [];
    if (ETAPAS.has('csv') || ETAPAS.has('csv-carga')) {
      for (const c of await criarContas(6, 15)) dez.push(await entrarNoApp(c));
    }
    /** Pedidos simultâneos ao CSV, um por sessão; devolve a contagem por resposta. */
    async function simultaneos(sessoes) {
      const antes = rss();
      const m = await comAmostras(() =>
        Promise.all(
          sessoes.map(async (s) => {
            try {
              const r = await fetch(`${BASE}/api/documentos/controlados/csv`, {
                headers: { cookie: s.cookie },
              });
              const b = await r.arrayBuffer();
              return { status: String(r.status), bytes: b.byteLength };
            } catch (e) {
              return { status: `erro:${e.cause?.code ?? e.message}`, bytes: 0 };
            }
          }),
        ),
      );
      const respostas = {};
      for (const x of m.r) respostas[x.status] = (respostas[x.status] ?? 0) + 1;
      return {
        respostas,
        totalMs: Math.round(m.ms),
        bytesCada: m.r.find((x) => x.status === '200')?.bytes ?? 0,
        rssAntesMiB: mib(antes),
        picoMiB: mib(m.pico),
      };
    }

    if (ETAPAS.has('csv')) {
      resultado.csv = { sozinho: await medir(doApp('/controlados/csv')) };
      for (const n of [1, 5, 10]) resultado.csv[`${n} simultâneo(s)`] = await simultaneos(dez.slice(0, n));
      console.log('CSV', JSON.stringify(resultado.csv));
    }

    if (ETAPAS.has('csv-carga')) {
      // carga-01: antes dos tetos do CSV, 60 pedidos ao mesmo tempo derrubavam o
      // processo (heap de 512 MB esgotado). Agora: uma exportação por pessoa,
      // duas montando ao mesmo tempo e uma fila curta; o resto é recusado na hora.
      for (const [rotulo, quem] of [
        ['mesma pessoa', Array.from({ length: 60 }, () => qualidade)],
        ['dez pessoas', Array.from({ length: 60 }, (_, i) => dez[i % dez.length])],
      ]) {
        const r = await simultaneos(quem);
        const saude = await fetch(`${BASE}/api/healthz`).then(
          (x) => x.status,
          (e) => `erro:${e.cause?.code ?? e.message}`,
        );
        resultado[`csv-carga (${rotulo})`] = { pedidos: quem.length, ...r, healthzDepois: saude };
        console.log(`csv-carga (${rotulo})`, JSON.stringify(resultado[`csv-carga (${rotulo})`]));
      }
    }
  }
} finally {
  // ---- limpeza: só o que o script criou ---------------------------------------
  const criados = await sql('SELECT id, hospital_id, file_path FROM doc_documents WHERE title LIKE ?', [
    `${TITULO} %`,
  ]);
  if (criados.length) {
    const ids = criados.map((d) => d.id);
    const versoes = await sql(
      'SELECT v.file_path, d.hospital_id FROM doc_document_versions v JOIN doc_documents d ON d.id = v.document_id WHERE v.document_id IN (?)',
      [ids],
    );
    for (const t of ['doc_document_acknowledgments', 'doc_document_history', 'doc_document_versions']) {
      await sql(`DELETE FROM ${t} WHERE document_id IN (?)`, [ids]);
    }
    await sql('DELETE FROM doc_documents WHERE id IN (?)', [ids]);
    if (arg.uploads) {
      for (const { file_path: f, hospital_id: h } of [...criados, ...versoes]) {
        if (f)
          await rm(join(arg.uploads, 'documentos', `hospital_${Number(h)}`, basename(f)), { force: true });
      }
    }
  }
  if (contas.length) await sql('DELETE FROM users WHERE username IN (?)', [contas]);
  await banco.end();
  await rm(pasta, { recursive: true, force: true });
}
console.log(JSON.stringify(resultado, null, 1));
