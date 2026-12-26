/**
 * Diferencial dos passos da parte (c) da ROTINA do RH num banco SEMEADO pelo
 * scripts/ambiente-testes.php (docs/porte-rh-parte-c.md §7.3 e §17.2, etapa
 * Integrar; RHC82, XR203, DR212, DR219; plano §7.1 e §8.5): os funcionários,
 * as contas e os grupos fictícios de todos os módulos e, por cima, o que só os
 * passos `canal` e `aniversarios` enxergam — aniversariantes do dia (ativos,
 * desligado, afastado), uma conta da comissão do canal (e uma desativada),
 * denúncias e respostas do denunciante em horas cheias diferentes (a da hora
 * corrente, a de fora da janela de 72 horas) e uma mensagem da comissão.
 *
 * Duas cópias do mesmo banco: na do PHP, o que o portal atual faz — o aviso à
 * comissão gravado NO PEDIDO de abertura e de resposta (Complaint::notifyCommittee
 * e ::notifyReply, com a hora cheia do pedido) e o `php cron.php --module=rh`
 * de verdade (aniversários, vencimentos e vacinas da parte b, limpeza da parte
 * a; o mail() num sendmail de teste); na do Node, a tarefa `rh-rotina` (o
 * comando de verdade, com o executor do Node). Comparados:
 *
 *  - os avisos de aniversariantes: os mesmos destinatários, título, mensagem,
 *    link e dia;
 *  - os avisos da comissão: os mesmos destinatários, títulos, mensagens, links
 *    e a MESMA hora cheia (a da denúncia ou da resposta) — menos o da denúncia
 *    da hora corrente, que o Node só grava quando a hora acaba (XR203);
 *  - nada mais muda nas tabelas desta parte nem na fila de e-mail (nenhum dos
 *    dois passos manda e-mail); a saída e o registro do Node só com contagens.
 *    Junção da etapa 6c: a tarefa do Node roda também os passos da parte (b);
 *    o de vencimentos enfileira os alertas que o PHP manda pelo mail() (XR102).
 *    Esses ficam fora do retrato da fila e são conferidos à parte, com os
 *    mesmos assuntos dos dois lados; nenhum outro e-mail vai à fila.
 *
 * O executor trocado no meio (§8.5 do plano, numa terceira cópia): com o
 * executor PHP a tarefa não faz nada; o portal atual avisa (no pedido e no
 * cron); trocado para node, a tarefa não repete nenhum aviso — nem o da
 * denúncia cujo pedido atravessou a hora cheia (a denúncia na hora anterior e
 * o aviso já na seguinte: o passo `canal` procurava o aviso só na hora da
 * denúncia e avisava de novo; XRI201, §17.7) — e não põe nada na fila.
 *
 * Dados fictícios (prefixo rh6cs_, CPF no padrão 000.000.0XX-XX, e-mails
 * @example.com), só nas cópias; pastas de rascunho do sistema, apagadas no fim.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TABELAS_RH_PARTE_C, type Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { conceder, criarUsuario } from '../apoio/fixtures';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const P = 'rh6cs_';
const SEMEADO = nomeDaCopia('rh6c_sem');
const COPIA_PHP = nomeDaCopia('rh6c_sem_php');
const COPIA_NODE = nomeDaCopia('rh6c_sem_node');
const COPIA_TROCA = nomeDaCopia('rh6c_sem_troca');
const BANCOS = [SEMEADO, COPIA_PHP, COPIA_NODE, COPIA_TROCA];
const LADOS = ['php', 'node', 'troca'] as const;
type Lado = (typeof LADOS)[number];
const TITULO_ANIVERSARIO = 'Aniversariante(s) do dia!';

let pasta = '';
let prepend = '';
let caixa = '';
let sendmail = '';
const abertos: Banco[] = [];
/** A hora cheia do banco quando as bordas foram semeadas ("AAAA-MM-DD HH:00:00"). */
let horaAtual = '';
/** Os textos que nunca podem aparecer na saída nem no registro do Node. */
const segredos: string[] = [];

type Linha = Record<string, unknown>;
async function linhas<T = Linha>(b: Banco, consulta: ReturnType<typeof sql> | string): Promise<T[]> {
  const q = typeof consulta === 'string' ? sql.raw(consulta) : consulta;
  return ((await b.db.execute(q)) as unknown as [T[]])[0];
}

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

/** "AAAA-MM-DD HH:00:00" + n horas (texto do banco, sem fuso). */
function somarHoras(hora: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):/.exec(hora)!;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) + n));
  const p = (v: number) => String(v).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:00:00`;
}

const textoDaHora = (v: unknown): string => {
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())} ${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`;
  }
  return String(v);
};

// ---------------------------------------------------------------------------
// Denúncias fictícias (as mesmas nas duas cópias)
// ---------------------------------------------------------------------------

interface Denuncia {
  rotulo: string;
  protocolo: string;
  categoria: string;
  /** Horas antes da hora corrente (0 = a hora corrente). */
  horasAtras: number;
  /** Horas antes da hora corrente em que o denunciante respondeu (null = não respondeu). */
  respostaHorasAtras: number | null;
}

const DENUNCIAS: Denuncia[] = [
  { rotulo: 'A', protocolo: 'DEN-2026-RH6CAA', categoria: 'fraude', horasAtras: 2, respostaHorasAtras: 1 },
  {
    rotulo: 'B',
    protocolo: 'DEN-2026-RH6CBB',
    categoria: 'assedio_moral',
    horasAtras: 1,
    respostaHorasAtras: null,
  },
  // A da hora corrente: o PHP avisou no pedido; o Node só avisa quando a hora acabar (XR203).
  { rotulo: 'C', protocolo: 'DEN-2026-RH6CCC', categoria: 'outro', horasAtras: 0, respostaHorasAtras: null },
  // Fora da janela de 72 horas do passo `canal`: o Node não volta tão longe.
  {
    rotulo: 'D',
    protocolo: 'DEN-2026-RH6CDD',
    categoria: 'seguranca',
    horasAtras: 100,
    respostaHorasAtras: null,
  },
];
/** A denúncia cujo pedido de abertura atravessou a hora cheia (só na cópia da troca). */
const ATRAVESSOU: Denuncia = {
  rotulo: 'E',
  protocolo: 'DEN-2026-RH6CEE',
  categoria: 'conduta',
  horasAtras: 1,
  respostaHorasAtras: null,
};
const ids = new Map<string, number>();

async function gravarDenuncia(b: Banco, d: Denuncia): Promise<number> {
  const hora = somarHoras(horaAtual, -d.horasAtras);
  const chave = createHash('sha256').update(`chave-ficticia-${d.rotulo}`).digest('hex');
  const r = (await b.db.execute(sql`
    INSERT INTO rh_complaints (protocol, key_hash, category, subject, body, status, created_at, updated_at)
    VALUES (${d.protocolo}, ${chave}, ${d.categoria}, ${`${P}assunto ${d.rotulo}`},
            ${`${P}relato fictício da denúncia ${d.rotulo}, com mais de vinte caracteres`}, 'nova', ${hora}, ${hora})`)) as unknown as [
    { insertId: number },
  ];
  const id = Number(r[0].insertId);
  if (d.respostaHorasAtras !== null) {
    await b.db.execute(sql`
      INSERT INTO rh_complaint_messages (complaint_id, author, user_id, body, created_at)
      VALUES (${id}, 'denunciante', NULL, ${`${P}resposta fictícia ${d.rotulo}`},
              ${somarHoras(horaAtual, -d.respostaHorasAtras)})`);
  }
  segredos.push(d.protocolo, `${P}assunto ${d.rotulo}`);
  return id;
}

// ---------------------------------------------------------------------------
// PHP: o aviso gravado no pedido e o cron de verdade
// ---------------------------------------------------------------------------

const raizes = (lado: Lado) => [
  join(pasta, lado, 'storage', 'uploads', 'rh'),
  join(pasta, lado, 'uploads', 'rh'),
];

function configDoLado(lado: Lado): string {
  const arquivo = join(pasta, `config-${lado}.php`);
  writeFileSync(
    arquivo,
    `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, lado, 'storage'))};\n$c['backup']['path'] = ${JSON.stringify(join(pasta, lado, 'backups'))};\nreturn $c;\n`,
  );
  return arquivo;
}

function ambientePhp(banco: string, lado: Lado): NodeJS.ProcessEnv {
  return {
    ...process.env,
    UNIFICAR_CONFIG: configDoLado(lado),
    UNIFICAR_DB_NAME: banco,
    RH_TESTE_UPLOADS: raizes(lado)[1]!,
  };
}

/** `php cron.php --module=rh`, como o unificar-cron.timer o chama (raízes de arquivo do lado). */
function cronPhp(banco: string, lado: Lado): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    [
      '-d',
      `sendmail_path=${sendmail}`,
      '-d',
      `auto_prepend_file=${prepend}`,
      join(RAIZ, 'cron.php'),
      '--module=rh',
    ],
    { cwd: RAIZ, encoding: 'utf8', env: ambientePhp(banco, lado), maxBuffer: 64 * 1024 * 1024 },
  );
}

/**
 * O que o pedido de abertura (ComplaintController::store) ou de resposta
 * (::trackReply) do portal atual grava depois da denúncia: o aviso a cada
 * conta com complaints.view, pelo Complaint do PHP. O aviso sai com a hora
 * cheia do pedido; aqui a hora do pedido é `horaDoPedido` (a da denúncia ou a
 * da resposta, ou a seguinte, no pedido que atravessou a hora cheia).
 */
async function avisoDoPedidoPhp(
  b: Banco,
  banco: string,
  d: Denuncia,
  tipo: 'abertura' | 'resposta',
  horaDoPedido: string,
): Promise<void> {
  const id = ids.get(d.rotulo)!;
  const chamada =
    tipo === 'abertura'
      ? `Complaint::notifyCommittee(${id}, ${JSON.stringify(d.protocolo)}, ${JSON.stringify(d.categoria)});`
      : `Complaint::notifyReply(${id}, ${JSON.stringify(d.protocolo)});`;
  execFileSync(
    process.env.PHP_BIN ?? 'php',
    [
      '-r',
      `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
       require_once ${JSON.stringify(join(RAIZ, 'modules/rh/app/helpers/Autoloader.php'))};
       Autoloader::register();
       ${chamada}`,
    ],
    { cwd: RAIZ, encoding: 'utf8', env: ambientePhp(banco, 'php') },
  );
  const titulo =
    tipo === 'abertura' ? `Nova denúncia ${d.protocolo}` : `Nova mensagem na denúncia ${d.protocolo}`;
  await b.db.execute(sql`
    UPDATE notifications SET created_at = ${horaDoPedido}
     WHERE module = 'rh' AND title = ${titulo} AND created_at >= ${horaAtual}`);
}

/** Os pedidos do portal atual para as denúncias da lista, cada um na hora em que aconteceu. */
async function pedidosDoPhp(b: Banco, banco: string, lista: Denuncia[]): Promise<void> {
  for (const d of lista) {
    await avisoDoPedidoPhp(b, banco, d, 'abertura', somarHoras(horaAtual, -d.horasAtras));
    if (d.respostaHorasAtras !== null) {
      await avisoDoPedidoPhp(b, banco, d, 'resposta', somarHoras(horaAtual, -d.respostaHorasAtras));
    }
  }
}

const ambienteNode = (lado: Lado) => ({
  STORAGE_DIR: join(pasta, lado, 'storage'),
  UPLOADS_DIR: join(pasta, lado, 'uploads'),
});

/** Lê e esvazia a caixa do sendmail de teste (só os assuntos decodificados). */
function esvaziarCaixa(): string[] {
  const assuntos: string[] = [];
  for (const nome of readdirSync(caixa).sort()) {
    const bruto = readFileSync(join(caixa, nome), 'utf8');
    rmSync(join(caixa, nome));
    const b64 = /^Subject: =\?UTF-8\?B\?([^?]*)\?=/m.exec(bruto)?.[1];
    assuntos.push(b64 ? Buffer.from(b64, 'base64').toString('utf8') : '');
  }
  return assuntos.sort();
}

// ---------------------------------------------------------------------------
// O que os dois passos gravam
// ---------------------------------------------------------------------------

interface Aviso {
  u: number;
  mo: string;
  ty: string;
  ti: string;
  me: string;
  li: string;
  ca: string;
  ra: unknown;
}

async function avisosDaParteC(b: Banco, desde: number): Promise<{ canal: Aviso[]; aniversario: Aviso[] }> {
  const todos = (
    await linhas<Aviso>(
      b,
      sql`SELECT user_id AS u, module AS mo, type AS ty, title AS ti, message AS me, link AS li,
                 created_at AS ca, read_at AS ra
            FROM notifications
           WHERE id > ${desde} AND (link LIKE 'index.php?m=rh&page=complaints%' OR title = ${TITULO_ANIVERSARIO})
           ORDER BY ti, u`,
    )
  ).map((l) => ({ ...l, u: Number(l.u), ca: textoDaHora(l.ca) }));
  return {
    canal: todos.filter((a) => a.li.includes('page=complaints')),
    aniversario: todos.filter((a) => a.ti === TITULO_ANIVERSARIO),
  };
}

const horaDoBanco = async (b: Banco) =>
  (await linhas<{ h: string }>(b, "SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00') AS h"))[0]!.h;
const maiorId = async (b: Banco, tabela: string) =>
  Number((await linhas<{ m: number }>(b, `SELECT COALESCE(MAX(id), 0) AS m FROM \`${tabela}\``))[0]!.m);
const contar = async (b: Banco, consulta: string) => Number((await linhas<{ n: number }>(b, consulta))[0]!.n);

/**
 * Retrato das tabelas desta parte e da fila (por id): nada muda nelas na rotina.
 * Da fila ficam de fora os alertas de vencimento da parte (b) (ref_type
 * 'expiration'), que a tarefa do Node enfileira desde a junção da etapa 6c.
 */
async function retratoDaParteC(b: Banco): Promise<string> {
  const partes: string[] = [];
  for (const t of TABELAS_RH_PARTE_C.filter((x) => x !== 'rh_public_submissions')) {
    partes.push(`${t}:${JSON.stringify(await linhas(b, `SELECT * FROM \`${t}\` ORDER BY 1`))}`);
  }
  const fila = await linhas(b, "SELECT * FROM mail_queue WHERE NOT (ref_type <=> 'expiration') ORDER BY 1");
  partes.push(`mail_queue:${JSON.stringify(fila)}`);
  return partes.join('\n');
}

// ---------------------------------------------------------------------------
// Banco semeado
// ---------------------------------------------------------------------------

function semearAmbiente(): void {
  apagarBanco(SEMEADO);
  execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), SEMEADO], {
    cwd: RAIZ,
    stdio: 'ignore',
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
}

/**
 * Os passos olham a hora cheia e o dia do banco: começar a menos de cinco
 * minutos da virada da hora (ou do dia) faria a hora da semeadura e a da
 * execução serem outras. Espera a hora seguinte nesse caso.
 */
async function longeDaViradaDaHora(b: Banco): Promise<void> {
  const [{ seg }] = (await linhas<{ seg: number }>(
    b,
    'SELECT MINUTE(NOW()) * 60 + SECOND(NOW()) AS seg',
  )) as [{ seg: number }];
  if (Number(seg) >= 55 * 60) await new Promise((r) => setTimeout(r, (3600 - Number(seg) + 5) * 1000));
}

async function semearBordas(b: Banco): Promise<void> {
  const [{ h, mmdd }] = (await linhas<{ h: string; mmdd: string }>(
    b,
    "SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:00:00') AS h, DATE_FORMAT(NOW(), '%m-%d') AS mmdd",
  )) as [{ h: string; mmdd: string }];
  horaAtual = h;

  // Aniversariantes do dia: dois ativos, um desligado e um afastado (só os ativos contam).
  const [depto] = await linhas<{ id: number }>(b, 'SELECT id FROM rh_departments ORDER BY id LIMIT 1');
  const ins = (nome: string, n: number, status: string) =>
    b.db.execute(sql`
      INSERT INTO rh_employees (full_name, cpf, birth_date, admission_date, contract_type, status, department_id)
      VALUES (${`${P}${nome}`}, ${`000000097${String(n).padStart(2, '0')}`}, ${`${1980 + n}-${mmdd === '02-29' ? '02-28' : mmdd}`},
              '2020-01-01', 'CLT', ${status}, ${depto?.id ?? null})`);
  await ins('Aniversariante Um', 1, 'ativo');
  await ins('Aniversariante Dois', 2, 'ativo');
  await ins('Aniversariante Desligada', 3, 'desligado');
  await ins('Aniversariante Afastado', 4, 'afastado');
  segredos.push(`${P}Aniversariante`);

  // A comissão do canal (além do administrador global) e uma conta desativada com a mesma chave.
  const comissao = await criarUsuario(b.db, {
    username: `${P}comissao`,
    hash: 'x',
    nome: 'Comissão fictícia',
    email: `${P}comissao@example.com`,
  });
  await conceder(b.db, 'user', comissao, 'rh', ['complaints.view', 'complaints.respond']);
  const desativada = await criarUsuario(b.db, {
    username: `${P}comissao_inativa`,
    hash: 'x',
    nome: 'Comissão inativa fictícia',
    email: `${P}inativa@example.com`,
    ativo: false,
  });
  await conceder(b.db, 'user', desativada, 'rh', ['complaints.view']);
  // Uma conta a mais que vê os aniversariantes (além do teste.rh e do administrador).
  const leitora = await criarUsuario(b.db, {
    username: `${P}aniversarios`,
    hash: 'x',
    nome: 'Leitora fictícia',
    email: `${P}aniversarios@example.com`,
  });
  await conceder(b.db, 'user', leitora, 'rh', ['birthdays.view']);

  for (const d of DENUNCIAS) ids.set(d.rotulo, await gravarDenuncia(b, d));
  // Mensagem da comissão na denúncia A: não avisa ninguém (só a do denunciante avisa).
  await b.db.execute(sql`
    INSERT INTO rh_complaint_messages (complaint_id, author, user_id, body, created_at)
    VALUES (${ids.get('A')!}, 'comissao', ${comissao}, ${`${P}mensagem da comissão`}, ${somarHoras(horaAtual, -1)})`);

  // O e-mail ligado, sem servidor SMTP: o PHP entrega pelo mail() (capturado
  // pelo sendmail do teste) e o Node, se mandasse algo, poria na fila.
  await definirSettings(b.db, { 'mail.enabled': '1', 'mail.host': '' });
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh-parte-c-rotina-'));
  for (const lado of LADOS) {
    mkdirSync(join(pasta, lado, 'storage', 'logs'), { recursive: true });
    mkdirSync(join(pasta, lado, 'storage', 'cache'), { recursive: true });
    for (const r of raizes(lado)) mkdirSync(r, { recursive: true });
  }
  caixa = join(pasta, 'caixa');
  mkdirSync(caixa);
  // O "sendmail" do teste: guarda a mensagem numa pasta; nada sai da máquina.
  sendmail = join(pasta, 'sendmail.sh');
  writeFileSync(sendmail, `#!/bin/sh\nf=$(mktemp "${caixa}/msg.XXXXXX") && cat > "$f"\n`);
  chmodSync(sendmail, 0o755);
  prepend = join(pasta, 'raiz-publica-do-rh.php');
  writeFileSync(prepend, "<?php\ndefine('RH_UPLOADS_PATH', (string) getenv('RH_TESTE_UPLOADS'));\n");

  semearAmbiente();
  const s = abrir(SEMEADO);
  await longeDaViradaDaHora(s);
  await semearBordas(s);
  copiarBanco(COPIA_PHP, SEMEADO);
  copiarBanco(COPIA_NODE, SEMEADO);
  copiarBanco(COPIA_TROCA, SEMEADO);
}, 600_000);

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  for (const b of BANCOS) apagarBanco(b);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe('passos canal e aniversarios no banco do ambiente de testes: PHP × Node', () => {
  it('os mesmos avisos de aniversariantes e da comissão, na mesma hora cheia; nada mais muda e nada vai à fila', async () => {
    const php = abrir(COPIA_PHP);
    const node = abrir(COPIA_NODE);
    await definirSettings(node.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const desdePhp = await maiorId(php, 'notifications');
    const desdeNode = await maiorId(node, 'notifications');
    const parteCPhp = await retratoDaParteC(php);
    const parteCNode = await retratoDaParteC(node);
    expect(parteCNode).toBe(parteCPhp);

    // PHP: os avisos gravados nos pedidos (cada um na sua hora) e o cron.
    await pedidosDoPhp(php, COPIA_PHP, DENUNCIAS);
    const saidaPhp = cronPhp(COPIA_PHP, 'php');
    expect(saidaPhp).toContain('[rh] Verificação de aniversariantes concluída.');
    // Node: a tarefa de verdade.
    const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA_NODE, ambienteNode('node'));
    expect(r.codigo, r.saida).toBe(0);
    expect(await horaDoBanco(node), 'a hora cheia virou durante o teste: repita').toBe(horaAtual);

    const a = await avisosDaParteC(php, desdePhp);
    const b = await avisosDaParteC(node, desdeNode);

    // Aniversariantes: os mesmos avisos (o administrador global, o teste.rh e a leitora), no mesmo dia.
    const semHora = (l: Aviso[]) => l.map(({ ca, ...resto }) => ({ ...resto, dia: ca.slice(0, 10) }));
    expect(a.aniversario.length).toBeGreaterThanOrEqual(3);
    expect(semHora(b.aniversario)).toEqual(semHora(a.aniversario));
    expect(b.aniversario[0]!.me).toBe(
      `Hoje fazem aniversário: ${P}Aniversariante Um, ${P}Aniversariante Dois.`,
    );
    expect(b.aniversario[0]!.li).toBe(`index.php?m=rh&page=birthdays&month=${Number(horaAtual.slice(5, 7))}`);

    // Comissão: os mesmos avisos, com a hora cheia da denúncia ou da resposta;
    // o da denúncia da hora corrente (C) o Node só grava quando a hora acabar (XR203).
    const daHoraCorrente = (l: Aviso) => l.ca === horaAtual;
    expect(a.canal.filter(daHoraCorrente).map((l) => l.ti)).toEqual(
      expect.arrayContaining([`Nova denúncia ${DENUNCIAS[2]!.protocolo}`]),
    );
    expect(b.canal.filter(daHoraCorrente)).toEqual([]);
    // A denúncia D (100 horas atrás) o PHP avisou quando foi aberta; o Node, na
    // época, também teria avisado: a janela de 72 horas do passo não volta lá (DR219).
    const naJanela = (l: Aviso) => l.ca < horaAtual && l.ca >= somarHoras(horaAtual, -72);
    expect(a.canal.filter((l) => l.ti.includes(DENUNCIAS[3]!.protocolo))).toHaveLength(2);
    expect(b.canal).toEqual(a.canal.filter(naJanela));
    // Duas contas (o administrador global e a comissão; a desativada não) × três avisos (A, a resposta de A, B).
    expect(b.canal).toHaveLength(6);
    expect(new Set(b.canal.map((l) => l.u)).size).toBe(2);
    expect(b.canal.some((l) => l.ti.includes(DENUNCIAS[3]!.protocolo))).toBe(false);

    // Nada mais muda nas tabelas desta parte nem na fila de e-mail, dos dois lados.
    expect(await retratoDaParteC(php)).toBe(parteCPhp);
    expect(await retratoDaParteC(node)).toBe(parteCNode);
    // Os e-mails do PHP são só os da parte (b) (vencimentos), pelo mail(); nenhum da parte (c).
    // Os do Node, os mesmos alertas, pela fila (junção da etapa 6c: o passo `vencimentos`
    // roda na mesma tarefa; XR102).
    const assuntosPhp = esvaziarCaixa();
    for (const assunto of assuntosPhp) expect(assunto).toMatch(/^Alerta de Vencimento — /);
    const vencNode = await linhas<{ s: string }>(
      node,
      "SELECT subject AS s FROM mail_queue WHERE ref_type = 'expiration' ORDER BY id",
    );
    expect(vencNode.map((l) => l.s).sort()).toEqual(assuntosPhp);

    // Saída e registro do Node só com contagens (o PHP escreve os nomes: PDR224).
    expect(saidaPhp).toContain(`[ANIVERSARIO] ${P}Aniversariante Um`);
    const [reg] = await linhas<{ v: string }>(
      node,
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('rh-rotina')}`,
    );
    const contagens = JSON.parse(reg!.v).contagens as Record<string, number>;
    expect(contagens).toMatchObject({
      canalDenuncias: 2,
      canalRespostas: 1,
      canalNotificacoes: 6,
      aniversariantes: 2,
      avisosAniversario: a.aniversario.length,
    });
    expect(r.saida).toContain('canal: 2 denúncia(s), 1 resposta(s), 6 notificação(ões)');
    expect(r.saida).toContain(`aniversarios: 2 aniversariante(s), ${a.aniversario.length} aviso(s)`);
    for (const texto of [reg!.v, r.saida]) for (const s of segredos) expect(texto).not.toContain(s);
  }, 300_000);

  it('executor trocado no meio: nenhum aviso repetido, nem o do pedido que atravessou a hora cheia', async () => {
    const t = abrir(COPIA_TROCA);
    ids.set(ATRAVESSOU.rotulo, await gravarDenuncia(t, ATRAVESSOU));
    const notificacoes = () => contar(t, 'SELECT COUNT(*) AS n FROM notifications');
    const fila = () => contar(t, 'SELECT COUNT(*) AS n FROM mail_queue');

    // 1. Executor PHP (o do banco semeado): a tarefa do Node não toca em nada.
    const n0 = await notificacoes();
    const r0 = await rodarComandoDasTarefas(['rh-rotina'], COPIA_TROCA, ambienteNode('troca'));
    expect(r0.codigo, r0.saida).toBe(0);
    expect(r0.saida).toContain(Nucleo.MENSAGENS_NUCLEO.executorEhPhp);
    expect(await notificacoes()).toBe(n0);

    // 2. O portal atual: os avisos nos pedidos — o da denúncia E saiu já na hora
    //    seguinte à dela (o pedido atravessou a hora cheia) — e o cron.
    await pedidosDoPhp(t, COPIA_TROCA, DENUNCIAS);
    await avisoDoPedidoPhp(t, COPIA_TROCA, ATRAVESSOU, 'abertura', horaAtual);
    cronPhp(COPIA_TROCA, 'troca');
    esvaziarCaixa();
    const avisosDoPhp = await avisosDaParteC(t, 0);
    expect(avisosDoPhp.aniversario.length).toBeGreaterThanOrEqual(3);
    expect(avisosDoPhp.canal.filter((l) => l.ti.includes(ATRAVESSOU.protocolo))).toHaveLength(2);
    const n1 = await notificacoes();
    const f1 = await fila();

    // 3. A troca (unificar-executor node): a tarefa roda e não repete nada.
    await definirSettings(t.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    for (let vez = 1; vez <= 2; vez++) {
      const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA_TROCA, ambienteNode('troca'));
      expect(r.codigo, r.saida).toBe(0);
      // A 2ª execução não relê as horas já vistas (revisão 1, carga1-03: o
      // marcador tarefas.rh-rotina.canal_ate_hora guarda a última hora tratada).
      expect(r.saida, `execução ${vez}`).toContain(
        vez === 1
          ? 'canal: 3 denúncia(s), 1 resposta(s), 0 notificação(ões)'
          : 'canal: 0 denúncia(s), 0 resposta(s), 0 notificação(ões)',
      );
      expect(r.saida, `execução ${vez}`).toContain('aniversarios: 2 aniversariante(s), 0 aviso(s)');
      expect(await notificacoes(), `execução ${vez}`).toBe(n1);
      expect(await fila(), `execução ${vez}`).toBe(f1);
      expect(esvaziarCaixa()).toEqual([]);
    }
  }, 300_000);
});
