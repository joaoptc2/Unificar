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
 * SÓ PARA BANCO DE TESTE (o do ambiente de testes, por exemplo). Cada
 * execução sorteia uma marca (8 letras hexadecimais) e tudo o que cria leva
 * no título "Medição-porte <marca> ...": um documento de conferência (o
 * primeiro envio), os PDFs de 50 MiB e os controlados fictícios do editor que
 * completam a lista até --documentos ("Medição-porte <marca> POP fictício
 * NNNNN", ~20 KB de conteúdo cada, como um POP de verdade). Com "simultaneos"
 * cria cinco contas fictícias "medicao.N" (ADMINISTRADORAS), e mais dez com
 * "csv" ou "csv-carga", com uma senha sorteada na hora, que só existe na
 * memória do script. No fim — também com Ctrl+C, SIGTERM ou SIGHUP, ou depois
 * de um erro — apaga SÓ o que esta execução criou (v3-trava_deploy-01/02):
 * os documentos pelos ids que guardou e pela marca dela (o título comparado
 * byte a byte), e as contas pelos ids; com --uploads (o UPLOADS_DIR da API),
 * os arquivos desses documentos. Sem nada criado, nada é apagado. A auditoria
 * dos envios fica (é só de acréscimo). Só um SIGKILL pula a limpeza.
 *
 * A marca sai na saída no começo de cada medição ("Marca desta execução:
 * <marca>"): é ela que --remover-sobras=<marca> pede depois de um SIGKILL.
 *
 * Antes de medir (nada é criado antes disso):
 *  - se já há contas "medicao.N" no banco (sobra de uma medição cortada por
 *    SIGKILL, ou de uma versão anterior deste script), para com o código 4;
 *  - --remover-sobras, SEM a marca, só LISTA o que achou e sai: as marcas
 *    ("Medição-porte <8 hex> ...", byte a byte) com quantos documentos cada
 *    uma tem e as contas medicao.N — nada é apagado (§21.6: um documento de
 *    outra pessoa cujo título imite a marca, "Medição-porte deadbeef ...",
 *    era apagado junto);
 *  - --remover-sobras=<marca> (a marca da execução interrompida, 8 letras
 *    hexadecimais) apaga os documentos DESSA marca (com --uploads, os
 *    arquivos) e as contas medicao.N do script (só as de e-mail
 *    medicao.N@teste.invalid), e sai; as outras marcas ficam;
 *  - o documento de conferência é enviado pela API do --url e tem de aparecer
 *    no banco de DB_NAME (v3-trava_deploy-03): se não aparece, a API grava em
 *    outro banco — o script o remove pela API e para com o código 5, sem
 *    medir.
 *
 * Trava contra a produção (medir-documentos-trava.mjs):
 *  - sem --aplicar, o script só mostra o que faria e sai — não abre o banco
 *    nem a API, não grava nada (nem precisa de MEDIR_SENHA e --pid);
 *  - com --aplicar, recusa (código 3, nada gravado) um DB_NAME que não
 *    pareça de teste — um segmento do nome (separado por "_") tem de ser
 *    teste, testes, ensaio, doc1, medicao, e2e ou test, e nenhum pode
 *    lembrar cópia de dados reais (restauro, prod, producao, real) —, a não
 *    ser que o nome do banco seja repetido em --confirmar-banco <nome>
 *    (decisão consciente: cria contas administradoras temporárias no banco;
 *    nunca no da produção em uso).
 *
 *   # o plano, sem gravar:
 *   DB_NAME=unificar_testes node apps/api/scripts/medir-documentos.mjs --etapas lista,csv
 *   # a medição:
 *   MEDIR_SENHA=... DB_SOCKET=/run/mysqld/mysqld.sock DB_NAME=unificar_testes \
 *     node apps/api/scripts/medir-documentos.mjs --aplicar \
 *     --url http://127.0.0.1:3000/app --login teste.qualidade --pid <pid do node da API> \
 *     [--php http://127.0.0.1:8080] [--uploads <UPLOADS_DIR>] [--documentos 5000] \
 *     [--etapas envio,simultaneos,lista,csv,csv-carga] [--origem <APP_URL da API>]
 *   # sobras de uma medição cortada por SIGKILL: listar, depois apagar a marca dela
 *   DB_NAME=unificar_testes node apps/api/scripts/medir-documentos.mjs --aplicar --remover-sobras
 *   DB_NAME=unificar_testes node apps/api/scripts/medir-documentos.mjs --aplicar \
 *     --remover-sobras=<marca> [--uploads <UPLOADS_DIR>]
 *
 * O --url é a API ligada ao banco de DB_NAME (no VPS, uma segunda instância
 * da API, na caixa da unit, com o banco de teste — README do webapp,
 * "Medição de Documentos"). Os pedidos vão SEM cabeçalho Origin, que a API
 * aceita (não vêm de navegador); --origem manda um, se for preciso — tem de
 * ser a APP_URL da API (v3-trava_deploy-04: antes ia a origem do --url, e uma
 * API em produção, com APP_URL https, recusava o login com 403).
 *
 * A senha vem só do ambiente (nunca da linha de comando). O banco é lido como
 * a API o lê (v3-trava_deploy-03): DB_SOCKET, quando definido, vence
 * DB_HOST/DB_PORT; sem nenhum dos dois, o socket /run/mysqld/mysqld.sock.
 * DB_USER (padrão root), DB_PASSWORD e DB_NAME, como a API. Os SELECTs por
 * pedido saem do Com_select global do MariaDB: rode sem mais ninguém usando o
 * banco. A memória lê /proc (Linux). Num erro, só a mensagem é mostrada
 * (nunca o SQL, que levava o hash de senha das contas).
 */
import { randomBytes } from 'node:crypto';
import { openAsBlob, readFileSync } from 'node:fs';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { hash as hashBcrypt } from '@node-rs/bcrypt';
import mysql from 'mysql2/promise';
import {
  conexaoDoBanco,
  decidirModo,
  ehContaDeMedicao,
  ehTituloDeMedicao,
} from './medir-documentos-trava.mjs';

// "--remover-sobras" sozinho (sem valor) é o pedido de listar: vira "--remover-sobras=" (§21.6).
const argumentos = process.argv
  .slice(2)
  .map((a, i, todos) =>
    a === '--remover-sobras' && (i + 1 >= todos.length || todos[i + 1].startsWith('--'))
      ? '--remover-sobras='
      : a,
  );
const { values: arg } = parseArgs({
  args: argumentos,
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:3000/app' },
    php: { type: 'string', default: '' },
    login: { type: 'string', default: 'teste.qualidade' },
    pid: { type: 'string', default: '' },
    uploads: { type: 'string', default: '' },
    documentos: { type: 'string', default: '5000' },
    repeticoes: { type: 'string', default: '20' },
    etapas: { type: 'string', default: 'envio,simultaneos,lista,csv' },
    origem: { type: 'string', default: '' },
    aplicar: { type: 'boolean', default: false },
    'confirmar-banco': { type: 'string', default: '' },
    // ausente: medir; '' (sem valor): listar as sobras; <marca>: apagar as dessa marca
    'remover-sobras': { type: 'string' },
  },
});
const BASE = arg.url.replace(/\/+$/, '');
// v3-trava_deploy-04: sem Origin, a não ser que a pessoa diga qual (a APP_URL da API).
const ORIGEM = arg.origem ? new URL(arg.origem).origin : '';
const comOrigem = (cabecalhos) => (ORIGEM ? { ...cabecalhos, origin: ORIGEM } : cabecalhos);
const PHP = arg.php.replace(/\/+$/, '');
const SENHA = process.env.MEDIR_SENHA ?? '';
const PID = Number(arg.pid) || 0;
const ETAPAS = new Set(arg.etapas.split(',').map((e) => e.trim()));
const REPETICOES = Number(arg.repeticoes);
// A marca desta execução: o título de tudo o que ela cria começa com MARCADO.
const MARCA = randomBytes(4).toString('hex');
const MARCADO = `Medição-porte ${MARCA}`;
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
    'Pararia antes de medir se já houver contas medicao.N no banco (--remover-sobras lista as sobras; --remover-sobras=<marca> apaga as de uma marca).',
    'Enviaria pela API um documento de conferência "Medição-porte <marca> conferência" e pararia se ele não aparecer no banco de DB_NAME.',
  ];
  if (quer('envio', 'simultaneos'))
    plano.push(
      'Enviaria PDFs fictícios de 50 MiB como não controlados "Medição-porte <marca> ..." pela API.',
    );
  if (quer('simultaneos'))
    plano.push('Criaria as contas administradoras medicao.1 a medicao.5 (senha sorteada, só na memória).');
  if (quer('lista', 'csv', 'csv-carga'))
    plano.push(
      `Completaria os controlados até ${arg.documentos} com documentos fictícios "Medição-porte <marca> POP ...".`,
    );
  if (quer('csv', 'csv-carga'))
    plano.push('Criaria as contas administradoras medicao.6 a medicao.15 (senha sorteada, só na memória).');
  plano.push(
    'No fim (também com Ctrl+C ou SIGTERM) apagaria só os documentos e as contas que esta execução criou' +
      (arg.uploads ? ', com os arquivos deles.' : '.'),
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
const SOBRAS = arg['remover-sobras'];
if (SOBRAS !== undefined && SOBRAS !== '' && !/^[0-9a-f]{8}$/.test(SOBRAS)) {
  console.error(
    '--remover-sobras=<marca>: a marca são 8 letras hexadecimais minúsculas (a que a execução interrompida ' +
      'mostrou no começo); sem a marca, --remover-sobras só lista as sobras.',
  );
  process.exit(2);
}
if (SOBRAS === undefined && (!SENHA || !PID)) {
  console.error('Defina MEDIR_SENHA no ambiente e passe --pid com o processo da API.');
  process.exit(2);
}

/** Erro com código de saída próprio e mensagem para a pessoa. */
class Parada extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}
/** A mensagem de um erro, sem o SQL (que levava o hash de senha) nem a pilha. */
function mensagemSegura(e) {
  if (e instanceof Parada) return e.message;
  const m = e instanceof Error ? e.message : String(e);
  return e && typeof e === 'object' && 'code' in e && e.code && !m.startsWith(String(e.code))
    ? `${e.code}: ${m}`
    : m;
}

// ---- Ctrl+C, SIGTERM, SIGHUP: parar e limpar (v3-trava_deploy-02) -------------
const parada = new AbortController();
let sinal = '';
function aoSinal(nome) {
  if (sinal) {
    console.error(`${nome}: já estou apagando o que esta execução criou; aguarde.`);
    return;
  }
  sinal = nome;
  console.error(`${nome}: parando a medição e apagando o que esta execução criou...`);
  parada.abort(new Parada(nome === 'SIGINT' ? 130 : nome === 'SIGHUP' ? 129 : 143, `interrompido (${nome})`));
}
for (const nome of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(nome, () => aoSinal(nome));
/** Ponto de parada dos laços: depois de um sinal, sai para a limpeza. */
function seguir() {
  if (parada.signal.aborted) throw parada.signal.reason;
}

let banco;
try {
  banco = await mysql.createConnection({
    ...conexaoDoBanco(process.env),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME,
    multipleStatements: false,
  });
} catch (e) {
  console.error(`Erro ao abrir o banco: ${mensagemSegura(e)}`);
  process.exit(1);
}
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
  try {
    const r = await fn();
    return { r, ms: performance.now() - t0, pico };
  } finally {
    parar = true;
    await amostras;
  }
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
async function entrarNoApp(login, senha = SENHA) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: comOrigem({ 'content-type': 'application/json' }),
    body: JSON.stringify({ login, senha }),
    signal: parada.signal,
  });
  await r.arrayBuffer();
  if (r.status !== 200) throw new Parada(1, `login de ${login} no app (${BASE}): ${r.status}`);
  const cookie = r.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const me = await (
    await fetch(`${BASE}/api/auth/me`, { headers: { cookie }, signal: parada.signal })
  ).json();
  return { cookie, csrf: me.csrf };
}
async function entrarNoPhp(login) {
  let cookie = '';
  const guardar = (r) => {
    const c = r.headers.getSetCookie().map((x) => x.split(';')[0]);
    if (c.length) cookie = c.join('; ');
  };
  const tela = await fetch(`${PHP}/index.php?m=auth&a=login`, { signal: parada.signal });
  guardar(tela);
  const csrf = /name="_csrf_token" value="([^"]+)"/.exec(await tela.text())?.[1] ?? '';
  const r = await fetch(`${PHP}/index.php?m=auth&a=do_login`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ login, password: SENHA, _csrf_token: csrf }),
    redirect: 'manual',
    signal: parada.signal,
  });
  guardar(r);
  await r.arrayBuffer();
  return cookie;
}

// ---- o que esta execução criou (e só isso é apagado no fim) ------------------
/** Ids dos documentos criados (os que a API devolveu e os dos INSERTs em lote). */
const criados = new Set();
/** Ids das contas "medicao.N" criadas. */
const contas = [];
let senhaDasContas = '';
let hashDasContas = '';

/**
 * Cria as contas fictícias "medicao.N" (de..ate), administradoras, com uma
 * senha sorteada nesta execução (só na memória; v3-trava_deploy-02 — antes,
 * o hash da conta de medição era copiado, e uma conta esquecida entrava com
 * a senha dela).
 */
async function criarContas(de, ate) {
  if (!hashDasContas) {
    senhaDasContas = randomBytes(18).toString('base64url');
    hashDasContas = await hashBcrypt(senhaDasContas, { cost: 12, version: '2y' });
  }
  const criadas = [];
  for (let i = de; i <= ate; i++) {
    seguir();
    const r = await sql(
      `INSERT INTO users (name, username, email, password_hash, is_admin, active, force_password_change)
       VALUES (?, ?, ?, ?, 1, 1, 0)`,
      [`Medição ${i} (fictício)`, `medicao.${i}`, `medicao.${i}@teste.invalid`, hashDasContas],
    );
    contas.push(r.insertId);
    criadas.push(`medicao.${i}`);
  }
  return criadas;
}

/** Cadastra um não controlado com o arquivo (o mesmo formulário da tela); guarda o id. */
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
    headers: comOrigem({ cookie: sessao.cookie, 'x-csrf-token': sessao.csrf }),
    body: form,
    signal: parada.signal,
  });
  const corpo = await r.text();
  let id = 0;
  if (r.status === 200) {
    try {
      id = Number(JSON.parse(corpo).id) || 0;
    } catch {
      id = 0;
    }
    if (id) criados.add(id);
  }
  return { status: r.status, corpo, id };
}

/**
 * Apaga os documentos de `ids` (ciências, linha do tempo, versões e, com
 * --uploads, os arquivos deles e das versões) — nada além desses ids.
 */
async function apagarDocumentos(ids) {
  if (!ids.length) return 0;
  const docs = await sql('SELECT id, hospital_id, file_path FROM doc_documents WHERE id IN (?)', [ids]);
  if (!docs.length) return 0;
  const achados = docs.map((d) => d.id);
  const versoes = await sql(
    'SELECT v.file_path, d.hospital_id FROM doc_document_versions v JOIN doc_documents d ON d.id = v.document_id WHERE v.document_id IN (?)',
    [achados],
  );
  for (const t of ['doc_document_acknowledgments', 'doc_document_history', 'doc_document_versions']) {
    await sql(`DELETE FROM ${t} WHERE document_id IN (?)`, [achados]);
  }
  await sql('DELETE FROM doc_documents WHERE id IN (?)', [achados]);
  if (arg.uploads) {
    for (const { file_path: f, hospital_id: h } of [...docs, ...versoes]) {
      if (f) await rm(join(arg.uploads, 'documentos', `hospital_${Number(h)}`, basename(f)), { force: true });
    }
  }
  return achados.length;
}

/** Documentos com o título que começa com `prefixo`, comparado byte a byte (sem caixa nem acento). */
async function documentosComTitulo(prefixo) {
  return (
    await sql('SELECT id, title FROM doc_documents WHERE title COLLATE utf8mb4_bin LIKE ?', [
      `${prefixo.replace(/[\\%_]/g, '\\$&')}%`,
    ])
  ).map((d) => ({ id: Number(d.id), titulo: String(d.title) }));
}

/** No fim, com erro ou com sinal: só o que esta execução criou. */
async function limpar(pasta) {
  // A marca pega também o documento que a API gravou sem chegar a devolver
  // o id (o envio cortado por um sinal).
  for (const d of await documentosComTitulo(`${MARCADO} `)) criados.add(d.id);
  const docs = await apagarDocumentos([...criados]);
  if (contas.length) await sql('DELETE FROM users WHERE id IN (?)', [contas]);
  if (pasta) await rm(pasta, { recursive: true, force: true });
  if (docs || contas.length) {
    console.error(
      `Limpeza: ${docs} documento(s) e ${contas.length} conta(s) desta execução (marca ${MARCA}) apagados.`,
    );
  }
}

// ---- antes de medir: sobras de outra medição ---------------------------------
const sobras = (await sql("SELECT id, username, email FROM users WHERE username LIKE 'medicao.%'")).filter(
  (u) => /^medicao\.\d+$/.test(u.username),
);
if (SOBRAS !== undefined) {
  const nossas = sobras.filter((u) => ehContaDeMedicao(u.username, u.email));
  const outras = sobras.filter((u) => !ehContaDeMedicao(u.username, u.email));
  // Os documentos com o formato da marca, por marca (só ids e contagens na saída: nada do título).
  const porMarca = new Map();
  for (const d of await documentosComTitulo('Medição-porte ')) {
    if (!ehTituloDeMedicao(d.titulo)) continue;
    const marca = d.titulo.slice('Medição-porte '.length, 'Medição-porte '.length + 8);
    porMarca.set(marca, [...(porMarca.get(marca) ?? []), d.id]);
  }
  const contagem = (marcas) => marcas.map((m) => `${m} (${porMarca.get(m).length})`).join(', ');
  if (SOBRAS === '') {
    // §21.6: sem a marca, só a lista — um título de outra pessoa pode ter o mesmo formato.
    const linhas = [...porMarca].map(([m, ids]) => `Marca ${m}: ${ids.length} documento(s).`);
    if (!linhas.length) linhas.push('Nenhum documento com a marca do script ("Medição-porte <8 hex> ...").');
    linhas.push(
      nossas.length
        ? `Contas medicao.N do script: ${nossas.map((u) => u.username).join(', ')}.`
        : 'Nenhuma conta medicao.N do script.',
    );
    if (outras.length) {
      linhas.push(
        `Contas medicao.N de outro e-mail (nunca apagadas): ${outras.map((u) => u.username).join(', ')}.`,
      );
    }
    linhas.push(
      'Nada foi apagado. Para apagar os documentos de UMA marca e as contas do script, rode de novo com ' +
        '--remover-sobras=<marca> — a marca que a execução interrompida mostrou no começo ("Marca desta execução"). ' +
        'Confira antes: um documento de outra pessoa pode ter um título no mesmo formato.',
    );
    console.log(linhas.join('\n'));
    await banco.end();
    process.exit(0);
  }
  if (nossas.length) await sql('DELETE FROM users WHERE id IN (?)', [nossas.map((u) => u.id)]);
  const apagados = await apagarDocumentos(porMarca.get(SOBRAS) ?? []);
  console.log(
    `Sobras removidas (marca ${SOBRAS}): ${nossas.length} conta(s) medicao.N e ${apagados} documento(s)` +
      (arg.uploads ? ' (com os arquivos).' : ' (sem --uploads: os arquivos ficaram na pasta).'),
  );
  if (outras.length) {
    console.log(
      `Não removidas (o e-mail não é o das contas de medição): ${outras.map((u) => u.username).join(', ')}.`,
    );
  }
  const ficaram = [...porMarca.keys()].filter((m) => m !== SOBRAS);
  if (ficaram.length) console.log(`Ficaram (outras marcas): ${contagem(ficaram)}.`);
  await banco.end();
  process.exit(0);
}
if (sobras.length) {
  console.error(
    `Já há contas ${sobras.map((u) => u.username).join(', ')} no banco "${process.env.DB_NAME}" — sobra de uma ` +
      'medição interrompida? Nada foi medido nem gravado. Rode --remover-sobras para listar as marcas e as contas ' +
      'que ficaram (nada é apagado) e --remover-sobras=<marca>, com a marca que a execução interrompida mostrou ' +
      'no começo, para apagar os documentos dela e as contas medicao.N de e-mail medicao.N@teste.invalid.',
  );
  await banco.end();
  process.exit(4);
}

// ---- medição -----------------------------------------------------------------
console.log(
  `Marca desta execução: ${MARCA} (títulos "${MARCADO} ..."). Se ela for cortada sem limpar (kill -9), ` +
    `--remover-sobras=${MARCA} apaga o que ficou.`,
);
const pasta = await mkdtemp(join(tmpdir(), 'medir-documentos-'));
const resultado = {};
let codigo = 0;
try {
  seguir();
  const qualidade = await entrarNoApp(arg.login);

  // Conferência (v3-trava_deploy-03): o documento enviado pela API do --url
  // tem de aparecer no banco de DB_NAME — senão a API grava em outro banco, e
  // o que ela gravasse ficaria lá (a limpeza olha o banco de DB_NAME). Serve
  // também de aquecimento: o detector de MIME carrega no primeiro envio
  // (≈ 46 MB, §6.2).
  const pequeno = join(pasta, 'conferencia.pdf');
  const g = await open(pequeno, 'w');
  await g.write('%PDF-1.4\n% conferência fictícia\n%%EOF\n');
  await g.close();
  const tituloDaConferencia = `${MARCADO} conferência`;
  const conf = await enviar(qualidade, pequeno, tituloDaConferencia);
  if (conf.status !== 200 || !conf.id) throw new Parada(1, `envio de conferência pela API: ${conf.status}`);
  const [noBanco] = await sql('SELECT title FROM doc_documents WHERE id = ?', [conf.id]);
  if (!noBanco || noBanco.title !== tituloDaConferencia) {
    criados.delete(conf.id); // não está neste banco: a limpeza daqui não o alcança
    const r = await fetch(`${BASE}/api/documentos/documentos/${conf.id}`, {
      method: 'DELETE',
      headers: comOrigem({ cookie: qualidade.cookie, 'x-csrf-token': qualidade.csrf }),
      signal: parada.signal,
    }).then(
      (x) => x.status,
      (e) => `erro: ${mensagemSegura(e)}`,
    );
    throw new Parada(
      5,
      `A API de ${BASE} não grava no banco de DB_NAME ("${process.env.DB_NAME}"): o documento de conferência ` +
        `${conf.id} ("${tituloDaConferencia}") não apareceu nele. Nada foi medido. O documento foi removido pela ` +
        `API (resposta ${r}; no banco dela ele fica como removido). Aponte --url para uma API ligada a esse banco ` +
        '(DB_SOCKET/DB_HOST e DB_NAME iguais aos dela).',
    );
  }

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

    if (ETAPAS.has('envio')) {
      const antes = rss();
      const ms = [];
      let pico = 0;
      for (let i = 1; i <= 5; i++) {
        seguir();
        const m = await comAmostras(() => enviar(qualidade, arquivo, `${MARCADO} 50 MiB ${i}`));
        if (m.r.status !== 200) throw new Parada(1, `envio de 50 MiB: ${m.r.status}`);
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
      for (const c of await criarContas(1, 5)) sessoes.push(await entrarNoApp(c, senhaDasContas));
      for (const [rotulo, quem] of [
        ['cinco pessoas', sessoes],
        ['mesma pessoa', sessoes.map(() => qualidade)],
      ]) {
        seguir();
        const antes = rss();
        const m = await comAmostras(() =>
          Promise.all(
            quem.map(async (s, i) => {
              const t0 = performance.now();
              const r = await enviar(s, arquivo, `${MARCADO} simultâneo ${i + 1}`);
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
        seguir();
        const linhas = [];
        for (let j = i; j < Math.min(falta, i + 500); j++) {
          const n = Number(ja) + j;
          linhas.push([
            1, // a unidade da instalação
            `${MARCADO} POP fictício ${String(n).padStart(5, '0')}`,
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
        const r = await sql(
          `INSERT INTO doc_documents (hospital_id, title, category, sector_id, is_controlled, status,
             expiration_date, next_review_date, review_interval_months, notify_days_before, document_code,
             responsible, confidentiality, source, content_html, current_version, ack_cycle) VALUES ?`,
          [linhas],
        );
        // Os ids do lote (v3-trava_deploy-01), conferidos pela marca.
        const ultimo = Number(r.insertId) + Number(r.affectedRows) - 1;
        for (const d of await sql(
          'SELECT id FROM doc_documents WHERE id BETWEEN ? AND ? AND title COLLATE utf8mb4_bin LIKE ?',
          [r.insertId, ultimo, `${MARCADO} %`],
        ))
          criados.add(Number(d.id));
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
        seguir();
        const t0 = performance.now();
        await fazer();
        ms.push(performance.now() - t0);
      }
      return { p50: percentil(ms, 50), p95: percentil(ms, 95), selects };
    }
    const doApp = (caminho) => async () => {
      const r = await fetch(`${BASE}/api/documentos${caminho}`, {
        headers: { cookie: qualidade.cookie },
        signal: parada.signal,
      });
      if (r.status !== 200) throw new Parada(1, `${caminho}: ${r.status}`);
      return r.arrayBuffer();
    };
    const cookiePhp = PHP ? await entrarNoPhp(arg.login) : '';
    const doPhp = (consulta) => async () => {
      const r = await fetch(`${PHP}/index.php?m=documentos&url=documents${consulta}`, {
        headers: { cookie: cookiePhp },
        signal: parada.signal,
      });
      const t = await r.text();
      if (r.status !== 200 || !t.includes('Total:')) throw new Parada(1, `PHP ${consulta}: ${r.status}`);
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
      for (const c of await criarContas(6, 15)) dez.push(await entrarNoApp(c, senhaDasContas));
    }
    /** Pedidos simultâneos ao CSV, um por sessão; devolve a contagem por resposta. */
    async function simultaneos(sessoes) {
      seguir();
      const antes = rss();
      const m = await comAmostras(() =>
        Promise.all(
          sessoes.map(async (s) => {
            try {
              const r = await fetch(`${BASE}/api/documentos/controlados/csv`, {
                headers: { cookie: s.cookie },
                signal: parada.signal,
              });
              const b = await r.arrayBuffer();
              return { status: String(r.status), bytes: b.byteLength };
            } catch (e) {
              return { status: `erro:${e.cause?.code ?? e.message}`, bytes: 0 };
            }
          }),
        ),
      );
      seguir();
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
        const saude = await fetch(`${BASE}/api/healthz`, { signal: parada.signal }).then(
          (x) => x.status,
          (e) => `erro:${e.cause?.code ?? e.message}`,
        );
        resultado[`csv-carga (${rotulo})`] = { pedidos: quem.length, ...r, healthzDepois: saude };
        console.log(`csv-carga (${rotulo})`, JSON.stringify(resultado[`csv-carga (${rotulo})`]));
      }
    }
  }
  seguir();
  console.log(JSON.stringify(resultado, null, 1));
} catch (e) {
  const motivo = parada.signal.aborted ? parada.signal.reason : e;
  codigo = motivo instanceof Parada ? motivo.codigo : 1;
  if (!parada.signal.aborted) console.error(`Erro: ${mensagemSegura(e)}`);
} finally {
  // ---- limpeza: só o que esta execução criou ------------------------------------
  try {
    await limpar(pasta);
  } catch (e) {
    codigo = codigo || 1;
    console.error(
      `A limpeza falhou (${mensagemSegura(e)}): confira os documentos "${MARCADO} ..." e as contas medicao.N ` +
        `(--remover-sobras=${MARCA}).`,
    );
  }
  await banco.end();
}
process.exit(codigo);
