/**
 * Diferencial da ROTINA do RH num banco SEMEADO pelo scripts/ambiente-testes.php
 * (docs/porte-rh.md §17.2, etapa Integrar; RHA102–RHA107; plano §7.1 e §8.5):
 * os funcionários, vencimentos, vacinas e contas fictícios de todos os módulos
 * e, por cima, o que só a limpeza enxerga — notificações do RH lidas e não
 * lidas antes e depois do prazo, vencimentos renovados com as marcas de aviso,
 * envios do formulário público antes e depois dos 30 dias e, nas duas raízes
 * de arquivo (a privada e a pública legada), arquivos referenciados por três
 * colunas diferentes, órfãos velhos e novos e nomes que o envio não gera.
 *
 * Duas cópias do mesmo banco: o `php cron.php --module=rh` de verdade numa (os
 * quatro passos do module.php: aniversários, vencimentos, vacinas e limpeza;
 * o mail() capturado por um sendmail de teste, nunca enviado) e a tarefa
 * `rh-rotina` do Node (o comando de verdade) na outra. Comparados, por id,
 * todas as tabelas rh_*, notifications, mail_queue, audit_log e settings, e os
 * arquivos que sobram:
 *
 *  - a limpeza (o único passo desta parte) apaga as MESMAS notificações, zera
 *    as MESMAS marcas, apaga os MESMOS envios públicos e os MESMOS órfãos, com
 *    as mesmas linhas de saída;
 *  - o que o PHP faz a mais é das partes (b) e (c) — os avisos de vencimento
 *    e de vacina (notificação, e-mail pelo mail() e a marca no vencimento, na
 *    dose ou no pedido de regularização) e o aviso de aniversariantes — e o
 *    teste lista cada um; o Node não grava nada disso, nem na fila de e-mail
 *    (com o e-mail ligado nas duas cópias);
 *  - a saída do PHP escreve o nome do funcionário e o título do vencimento
 *    (decisão do dono, item 2 de 23/12/2026: a rotina de vencimentos do app,
 *    na parte b, só escreve ids e contagens); a do Node e o registro da
 *    execução não levam nome, CPF, nome de arquivo nem o endereço dos envios.
 *
 * O executor trocado no meio (§8.5 do plano, numa terceira cópia): com o
 * executor PHP a tarefa não faz nada; o cron do PHP limpa e avisa; com o
 * executor trocado para node a tarefa não apaga nem avisa nada em dobro (zero
 * em cada contagem da limpeza, nenhuma marca nova, nenhuma mensagem na fila,
 * nenhum e-mail; só o aviso de conselho dos funcionários que o PHP pulou,
 * XR103); com a trava ocupada ela não faz nada.
 *
 * Etapa 6b (API): a tarefa do Node passou a rodar também os passos de
 * vencimentos e vacinas; o diferencial compara, além da limpeza, os avisos
 * (destinatário, tipo, título, mensagem e link), as marcas, as renovações
 * automáticas e os e-mails (destinatários, assuntos e corpos — o PHP pelo
 * mail(), o app pela fila, XR102).
 *
 * Etapa 6c (junção com a parte b): a tarefa roda antes os passos `canal` e
 * `aniversarios` (docs/porte-rh-parte-c.md §3.6); o diferencial compara os
 * avisos de aniversariantes com os do PHP e admite os da comissão do canal,
 * que só o Node grava pela tarefa da hora (XR203). A comparação só da parte
 * (c), num banco à parte, está em rh-parte-c-rotina-semeado.test.ts.
 *
 * Dados fictícios (prefixo rh6s_, CPF no padrão 000.000.0XX-XX, endereço IP de
 * documentação), só nas cópias; pastas de rascunho do sistema, apagadas no fim.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo, RH } from '@unificar/shared';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';
import { CHAVE_ULTIMA_HORA_DO_CANAL } from '../../src/modulos/rh/canal';

const P = 'rh6s_';
const SEMEADO = nomeDaCopia('rhsem');
const COPIA_PHP = nomeDaCopia('rhsem_php');
const COPIA_NODE = nomeDaCopia('rhsem_node');
const COPIA_TROCA = nomeDaCopia('rhsem_troca');
const BANCOS = [SEMEADO, COPIA_PHP, COPIA_NODE, COPIA_TROCA];
const DIAS_NOTIFICACOES = 60;
const PASTAS = ['documents', 'certificates', 'resumes'] as const;
const IP_ENVIOS = '192.0.2.62';
const LADOS = ['php', 'node', 'troca'] as const;
const MENSAGENS_RH_B = RH.MENSAGENS_RH_B;
/** As tabelas que a rotina do Node pode tocar (limpeza, parte a; vencimentos e vacinas, parte b). */
const TABELAS_DA_ROTINA_NODE = [
  'mail_queue',
  'notifications',
  'rh_employee_vaccines',
  'rh_expirations',
  'rh_public_submissions',
  'rh_vaccine_requests',
  'settings',
];
/** As marcas de aviso que os dois lados gravam (e a limpeza zera nos vencimentos). */
const MARCAS_POR_TABELA: Record<string, string[]> = {
  rh_expirations: ['notified_at', 'notified_expired_at'],
  rh_employee_vaccines: ['alert_notified_at', 'expired_notified_at'],
  rh_vaccine_requests: ['notified_at'],
};
interface Aviso {
  u: number;
  ty: string;
  ti: string;
  me: string;
  li: string;
  mo: string;
}
type Lado = (typeof LADOS)[number];

let pasta = '';
let configPhp = '';
let prepend = '';
let caixa = '';
let sendmail = '';
const abertos: Banco[] = [];
const agora = Math.floor(Date.now() / 1000);
/** Os nomes dos funcionários do ambiente (para conferir que a saída do Node não os leva). */
let nomesDoAmbiente: string[] = [];
let cpfsDoAmbiente: string[] = [];
const referenciados: string[] = [];

function abrir(nome: string): Banco {
  const b = bancoDaCopia(nome);
  abertos.push(b);
  return b;
}

type Linha = Record<string, unknown>;
async function linhas<T = Linha>(b: Banco, consulta: string): Promise<T[]> {
  return ((await b.db.execute(sql.raw(consulta))) as unknown as [T[]])[0];
}

// ---------------------------------------------------------------------------
// Retrato do banco por id e diferença antes × depois
// ---------------------------------------------------------------------------

type Retrato = Map<string, Map<string, Linha>>;

/** Todas as tabelas rh_* e as do núcleo que a rotina pode tocar, por id (settings: pela chave). */
async function retratar(b: Banco): Promise<Retrato> {
  const tabelas = (
    await linhas<{ t: string }>(
      b,
      "SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND (TABLE_NAME LIKE 'rh\\_%' OR TABLE_NAME IN ('notifications','mail_queue','audit_log','settings')) ORDER BY TABLE_NAME",
    )
  ).map((l) => l.t);
  const retrato: Retrato = new Map();
  for (const t of tabelas) {
    const temId = (
      await linhas(
        b,
        `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${t}' AND COLUMN_NAME = 'id'`,
      )
    ).length;
    const chave = t === 'settings' ? 'setting_key' : temId ? 'id' : null;
    const mapa = new Map<string, Linha>();
    for (const [i, l] of (await linhas(b, `SELECT * FROM \`${t}\``)).entries()) {
      mapa.set(chave ? String(l[chave]) : JSON.stringify(l) + i, l);
    }
    retrato.set(t, mapa);
  }
  return retrato;
}

interface Mudancas {
  inseridas: string[];
  apagadas: string[];
  /** id → colunas que mudaram. */
  alteradas: Record<string, string[]>;
}

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function diferenca(antes: Retrato, depois: Retrato): Record<string, Mudancas> {
  const r: Record<string, Mudancas> = {};
  for (const [t, d] of depois) {
    const a = antes.get(t) ?? new Map<string, Linha>();
    const m: Mudancas = { inseridas: [], apagadas: [], alteradas: {} };
    for (const id of d.keys()) if (!a.has(id)) m.inseridas.push(id);
    for (const id of a.keys()) if (!d.has(id)) m.apagadas.push(id);
    for (const [id, la] of a) {
      const ld = d.get(id);
      if (!ld) continue;
      const cols = Object.keys(ld).filter((c) => !igual(la[c], ld[c]));
      if (cols.length > 0) m.alteradas[id] = cols.sort();
    }
    m.inseridas.sort((x, y) => Number(x) - Number(y));
    m.apagadas.sort((x, y) => Number(x) - Number(y));
    if (m.inseridas.length || m.apagadas.length || Object.keys(m.alteradas).length) r[t] = m;
  }
  return r;
}

// ---------------------------------------------------------------------------
// PHP: o cron de verdade, com o mail() num sendmail de teste
// ---------------------------------------------------------------------------

/** As duas raízes de um lado: privada (STORAGE/uploads/rh) e pública legada (UPLOADS/rh). */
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

/**
 * `php cron.php --module=rh`, como o unificar-cron.timer o chama. A raiz
 * pública do RH (UPLOADS_PATH/rh, a pasta uploads/ do repositório) é trocada
 * pela do lado com um auto_prepend_file que define RH_UPLOADS_PATH antes do
 * module.php (o closure 'cron' só a define quando ela não existe).
 */
function cronPhp(banco: string, lado: Lado): string {
  configPhp = configDoLado(lado);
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
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: {
        ...process.env,
        UNIFICAR_CONFIG: configPhp,
        UNIFICAR_DB_NAME: banco,
        RH_TESTE_UPLOADS: raizes(lado)[1]!,
      },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
}

const ambienteNode = (lado: Lado) => ({
  STORAGE_DIR: join(pasta, lado, 'storage'),
  UPLOADS_DIR: join(pasta, lado, 'uploads'),
});

interface EmailCapturado {
  para: string;
  assunto: string;
  /** A parte text/html, decodificada (base64 ou quoted-printable). */
  html: string;
}

/** O corpo de uma parte MIME decodificado pelo Content-Transfer-Encoding. */
function decodificarParte(cabecalho: string, corpo: string): string {
  const cte = /^Content-Transfer-Encoding:\s*(\S+)/im.exec(cabecalho)?.[1]?.toLowerCase() ?? '';
  if (cte === 'base64') return Buffer.from(corpo.replace(/\s+/g, ''), 'base64').toString('utf8');
  if (cte === 'quoted-printable') {
    const bytes = Buffer.from(
      corpo
        .replace(/=\r?\n/g, '')
        .replace(/=([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))),
      'latin1',
    );
    return bytes.toString('utf8');
  }
  return corpo;
}

/** A parte text/html de uma mensagem (simples ou multipart). */
function htmlDaMensagem(cabecalho: string, corpo: string): string {
  const limite = /boundary="?([^";\r\n]+)"?/i.exec(cabecalho)?.[1];
  if (!limite) return decodificarParte(cabecalho, corpo);
  for (const parte of corpo.split(`--${limite}`)) {
    const sep = /\r?\n\r?\n/.exec(parte);
    if (!sep) continue;
    const cab = parte.slice(0, sep.index);
    if (!/Content-Type:\s*text\/html/i.test(cab)) continue;
    return decodificarParte(cab, parte.slice(sep.index + sep[0].length).replace(/\r?\n$/, ''));
  }
  return '';
}

/** Lê e esvazia a caixa do sendmail de teste (destinatário, assunto e corpo HTML decodificados). */
function esvaziarCaixa(): EmailCapturado[] {
  const lidos: EmailCapturado[] = [];
  for (const nome of readdirSync(caixa).sort()) {
    const bruto = readFileSync(join(caixa, nome), 'utf8');
    rmSync(join(caixa, nome));
    const sep = /\r?\n\r?\n/.exec(bruto)!;
    const cabecalho = bruto.slice(0, sep.index);
    const para = /^To: (.*)$/m.exec(cabecalho)![1]!.trim();
    const b64 = /^Subject: =\?UTF-8\?B\?([^?]*)\?=/m.exec(cabecalho)?.[1];
    lidos.push({
      para,
      assunto: b64 ? Buffer.from(b64, 'base64').toString('utf8') : '',
      html: htmlDaMensagem(cabecalho, bruto.slice(sep.index + sep[0].length)),
    });
  }
  return lidos.sort((a, b) => a.para.localeCompare(b.para) || a.assunto.localeCompare(b.assunto));
}

/** As linhas do passo da limpeza, sem o carimbo de hora e sem a marca de simulação. */
function linhasDaLimpeza(saida: string): string[] {
  const todas = saida.split('\n');
  const ini = todas.findIndex((l) => l.includes('[rh] Iniciando limpeza'));
  const fim = todas.findIndex((l) => l.includes('[rh] Limpeza concluída'));
  if (ini < 0 || fim < 0) throw new Error(`saída sem o passo da limpeza:\n${saida.slice(0, 3000)}`);
  return todas
    .slice(ini, fim + 1)
    .map((l) => l.replace(/^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\] /, '').replace(' (simulação)', ''));
}

// ---------------------------------------------------------------------------
// Arquivos nas duas raízes
// ---------------------------------------------------------------------------

/** Nome como o Upload::handle gera: 32 hex + "_" + time() + extensão. */
const nomeUpload = (ext = 'pdf') => `${randomBytes(16).toString('hex')}_${agora - 3 * 86400}.${ext}`;

/** Cria o mesmo arquivo nos três lados, com a mesma data de modificação. */
function arquivoEmTodos(raizIndice: number, sub: string, nome: string, idadeSegundos: number): void {
  for (const lado of LADOS) {
    const dir = join(raizes(lado)[raizIndice]!, sub);
    mkdirSync(dir, { recursive: true });
    const caminho = join(dir, nome);
    writeFileSync(caminho, '%PDF-1.4 fictício\n');
    const t = agora - idadeSegundos;
    utimesSync(caminho, t, t);
  }
}

/** Os arquivos que sobram num lado, relativos à pasta do lado (sem logs, travas e cache do PHP). */
function arquivosQueSobram(lado: Lado): string[] {
  const base = join(pasta, lado);
  const lista: string[] = [];
  const andar = (dir: string) => {
    for (const nome of readdirSync(dir).sort()) {
      const c = join(dir, nome);
      if (statSync(c).isDirectory()) andar(c);
      else lista.push(relative(base, c));
    }
  };
  for (const r of raizes(lado)) andar(r);
  return lista.sort();
}

function semearArquivos(): void {
  for (const [ri] of raizes('php').entries()) {
    for (const [si, sub] of PASTAS.entries()) {
      arquivoEmTodos(ri, sub, referenciados[si]!, 5 * 86400); // referenciado (por outra pasta, vale igual)
      arquivoEmTodos(ri, sub, nomeUpload(), 3 * 86400); // órfão velho: apaga
      arquivoEmTodos(ri, sub, nomeUpload('jpg'), 86400 + 300); // passou da margem de 24 h: apaga
      arquivoEmTodos(ri, sub, nomeUpload(), 86400 - 300); // dentro da margem: fica
      arquivoEmTodos(ri, sub, nomeUpload(), 1800); // novo: fica
      arquivoEmTodos(ri, sub, 'ficha-assinada.pdf', 3 * 86400); // nome que o envio não gera: na dúvida
      arquivoEmTodos(ri, sub, '.gitkeep', 3 * 86400); // oculto: nem conta
    }
    arquivoEmTodos(ri, 'photos', nomeUpload('png'), 3 * 86400); // pasta fora da lista: nunca
    arquivoEmTodos(ri, 'vaccines', nomeUpload(), 3 * 86400); // idem (comprovantes de vacina, parte b)
  }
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

/** O que só a limpeza enxerga, por cima do ambiente (linhas com o prefixo do teste). */
async function semearBordas(b: Banco): Promise<void> {
  const [usuario] = await linhas<{ id: number }>(b, "SELECT id FROM users WHERE username = 'teste.rh'");
  const [joao] = await linhas<{ id: number }>(
    b,
    "SELECT id FROM rh_employees WHERE full_name = 'João Protótipo Dias'",
  );
  const [diego] = await linhas<{ id: number }>(
    b,
    "SELECT id FROM rh_employees WHERE full_name = 'Diego Modelo Costa'",
  );
  const [iris] = await linhas<{ id: number }>(
    b,
    "SELECT id FROM rh_employees WHERE full_name = 'Íris Simulada Barros'",
  );
  expect(
    usuario && joao && diego && iris,
    'o ambiente de testes mudou: faltam contas ou funcionários',
  ).toBeTruthy();

  // Notificações: [módulo, lida, idade em minutos].
  const d = DIAS_NOTIFICACOES * 1440;
  const notificacoes: [string, boolean, number][] = [
    ['rh', true, d + 300], // lida, passou do prazo (cinco minutos): apaga
    ['rh', true, d - 300], // lida, a cinco minutos do prazo: fica
    ['rh', true, 400 * 1440], // lida, muito velha: apaga
    ['rh', false, 400 * 1440], // não lida: fica
    ['documentos', true, 400 * 1440], // outro módulo: fica
    ['manutencao', true, 400 * 1440], // outro módulo: fica
    ['rh', true, 10], // recente: fica
  ];
  for (const [i, [mod, lida, min]] of notificacoes.entries()) {
    await b.db
      .execute(sql`INSERT INTO notifications (user_id, module, type, title, message, link, read_at, created_at)
      VALUES (${usuario!.id}, ${mod}, 'info', ${`${P}aviso ${i}`}, NULL, 'index.php?m=rh&page=employees',
              ${lida ? sql`NOW()` : sql`NULL`}, DATE_SUB(NOW(), INTERVAL ${min} MINUTE))`);
  }

  // Vencimentos renovados com marcas (a limpeza zera) e na janela (o aviso da parte b marca).
  // [funcionário, dias até vencer, alert_days, avisado antes, avisado vencido]
  const vencimentos: [number, number, number, boolean, boolean][] = [
    [joao!.id, 10, 30, false, true], // venceu, foi avisado e foi renovado: zera
    [joao!.id, -5, 30, false, true], // continua vencido e já avisado: fica
    [joao!.id, 100, 30, true, false], // avisado na janela e renovado para fora dela: zera
    [joao!.id, 80, 60, true, true], // as duas marcas, renovado: zera as duas
    [diego!.id, 15, 30, false, false], // na janela, nunca avisado: o aviso da parte (b) marca no PHP
    [iris!.id, -20, 30, false, false], // vencido de desligada: ninguém avisa nem limpa
  ];
  for (const [i, [emp, dias, alerta, aviso, vencido]] of vencimentos.entries()) {
    await b.db.execute(sql`INSERT INTO rh_expirations
        (employee_id, type, title, expiry_date, alert_days, notified_at, notified_expired_at, file_path)
      VALUES (${emp}, 'outro', ${`${P}vencimento ${i}`}, DATE_ADD(CURDATE(), INTERVAL ${dias} DAY), ${alerta},
              ${aviso ? sql`NOW()` : sql`NULL`}, ${vencido ? sql`NOW()` : sql`NULL`}, NULL)`);
  }

  // Conselho regional (revisão 1, fid1-01; DR104): o vencimento `conselho_regional`
  // da mesma data só cobre o aviso do conselho se já avisou ou se alert_days ≥ 30.
  // Diego: conselho em 20 dias e vencimento igual com alert_days 10 (fora da janela
  // dele, nunca avisado) → o app avisa do conselho, com o link do vencimento.
  // João: conselho em 25 dias e vencimento igual com alert_days 30 → o aviso
  // genérico do vencimento cobre (sai nesta rodada, nos dois lados).
  for (const [emp, dias, alerta] of [
    [diego!.id, 20, 10],
    [joao!.id, 25, 30],
  ] as const) {
    await b.db.execute(sql`UPDATE rh_employees
        SET regional_council = 'COREN', council_number = ${`${P}${emp}`},
            council_expiry = DATE_ADD(CURDATE(), INTERVAL ${dias} DAY)
      WHERE id = ${emp}`);
    await b.db.execute(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date, alert_days)
      VALUES (${emp}, 'conselho_regional', ${`${P}conselho ${emp}`}, DATE_ADD(CURDATE(), INTERVAL ${dias} DAY), ${alerta})`);
  }

  // Referências de arquivo em três colunas diferentes (a U3: todas valem para todas as pastas).
  for (let i = 0; i < PASTAS.length; i++) referenciados.push(nomeUpload());
  await b.db.execute(sql`INSERT INTO rh_employee_documents (employee_id, doc_type, title, file_path)
    VALUES (${joao!.id}, 'Certificado', ${`${P}documento`}, ${`storage/uploads/rh/documents/${referenciados[0]}`})`);
  await b.db.execute(sql`INSERT INTO rh_medical_certificates (employee_id, issue_date, days, file_path)
    VALUES (${joao!.id}, CURDATE(), 1, ${`storage/uploads/rh/certificates/${referenciados[1]}`})`);
  await b.db
    .execute(sql`UPDATE rh_training_records SET certificate_path = ${`uploads/rh/documents/${referenciados[2]}`}
    WHERE employee_id = ${joao!.id} ORDER BY id LIMIT 1`);

  // Envios do formulário público (endereço de documentação, sem e-mail).
  for (const dias of [45, 31, 29, 2]) {
    await b.db.execute(sql`INSERT INTO rh_public_submissions (ip_address, submitted_at)
      VALUES (${IP_ENVIOS}, DATE_SUB(NOW(), INTERVAL ${dias} DAY))`);
  }

  // O e-mail ligado, sem servidor SMTP: o PHP entrega pelo mail() (capturado
  // pelo sendmail do teste) e o Node, se mandasse algo, poria na fila.
  await definirSettings(b.db, {
    'cleanup.enabled': '1',
    'cleanup.notifications_days': String(DIAS_NOTIFICACOES),
    'mail.enabled': '1',
    'mail.host': '',
  });
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh-rotina-semeado-'));
  for (const lado of LADOS) {
    mkdirSync(join(pasta, lado, 'storage', 'logs'), { recursive: true });
    mkdirSync(join(pasta, lado, 'storage', 'cache'), { recursive: true });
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
  await semearBordas(s);
  nomesDoAmbiente = (await linhas<{ n: string }>(s, 'SELECT full_name AS n FROM rh_employees')).map(
    (l) => l.n,
  );
  cpfsDoAmbiente = (await linhas<{ c: string }>(s, 'SELECT cpf AS c FROM rh_employees')).map((l) => l.c);
  copiarBanco(COPIA_PHP, SEMEADO);
  copiarBanco(COPIA_NODE, SEMEADO);
  copiarBanco(COPIA_TROCA, SEMEADO);
  semearArquivos();
}, 300_000);

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  for (const b of BANCOS) apagarBanco(b);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

/** As colunas que mudaram, sem o carimbo ON UPDATE do MariaDB (muda junto com qualquer UPDATE). */
const semCarimbo = (cols: string[] | undefined) => (cols ?? []).filter((c) => c !== 'updated_at');

/** O link antigo de uma notificação → a página (`page`) a que ele leva. */
const paginaDoLink = (link: string) => /[?&]page=([a-z_]+)/.exec(link)?.[1] ?? '';

describe('rotina do RH no banco do ambiente de testes: PHP × Node', () => {
  it('a limpeza muda as MESMAS linhas por id e deixa os mesmos arquivos; o resto do PHP é das partes (b) e (c)', async () => {
    const php = abrir(COPIA_PHP);
    const node = abrir(COPIA_NODE);
    await definirSettings(node.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const antesPhp = await retratar(php);
    const antesNode = await retratar(node);
    expect(arquivosQueSobram('node')).toEqual(arquivosQueSobram('php'));

    const saidaPhp = cronPhp(COPIA_PHP, 'php');
    const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA_NODE, ambienteNode('node'));
    expect(r.codigo, r.saida).toBe(0);
    const dPhp = diferenca(antesPhp, await retratar(php));
    const dNode = diferenca(antesNode, await retratar(node));

    // As linhas da limpeza: as mesmas, com as contagens do banco semeado.
    const linhasPhp = linhasDaLimpeza(saidaPhp);
    expect(linhasDaLimpeza(r.saida)).toEqual(linhasPhp);
    expect(linhasPhp).toEqual([
      '[rh] Iniciando limpeza...',
      '  Notificações antigas removidas: 2',
      '  Flags de vencimento resetadas: 3',
      '  Registros de rate-limit removidos: 2',
      '  Arquivos órfãos removidos: 12',
      '  Sem referência, mantido(s) na dúvida (nome que o upload do RH não gera): 6',
      '  Entradas de cache expiradas removidas: 0',
      '[rh] Limpeza concluída.',
    ]);

    // O Node mexe no que a limpeza mexe e, desde a parte (b), no que os passos
    // de vencimentos e vacinas gravam (e, desde a parte (c), nos avisos do canal
    // e dos aniversariantes); grava também o registro da execução.
    for (const t of Object.keys(dNode)) {
      expect(TABELAS_DA_ROTINA_NODE, t).toContain(t);
    }
    // e o marcador do passo canal (parte c, revisão 1, carga1-03): só a última hora tratada
    expect(dNode.settings!.inseridas.concat(Object.keys(dNode.settings!.alteradas)).sort()).toEqual(
      [Nucleo.chaveExecucao('rh-rotina'), CHAVE_ULTIMA_HORA_DO_CANAL].sort(),
    );

    // 1. Notificações apagadas pela limpeza: as mesmas, por id.
    expect(dNode.notifications!.alteradas).toEqual({});
    expect(dNode.notifications!.apagadas).toHaveLength(2);
    expect(dPhp.notifications!.apagadas).toEqual(dNode.notifications!.apagadas);
    expect(dPhp.notifications!.alteradas).toEqual({});

    // 2. Marcas dos vencimentos (limpeza zera, aviso grava): o mesmo estado final, por id e por coluna.
    const finalPhp = await retratar(php);
    const finalNode = await retratar(node);
    const vazio = (v: unknown) => v === null || v === undefined;
    // XR121 (PDR121): o vencido renovado para dentro da janela é avisado como
    // próximo nesta rodada nos dois lados; o PHP zera em seguida a marca do
    // aviso (e avisaria de novo na próxima hora), o app a guarda.
    const xr121: string[] = [];
    for (const [t, cols] of Object.entries(MARCAS_POR_TABELA)) {
      for (const [id, lp] of finalPhp.get(t)!) {
        const ln = finalNode.get(t)!.get(id);
        expect(ln, `${t} ${id}`).toBeDefined();
        const antes = antesNode.get(t)!.get(id);
        for (const c of cols) {
          if (
            t === 'rh_expirations' &&
            c === 'notified_at' &&
            antes &&
            !vazio(antes.notified_expired_at) &&
            vazio(antes.notified_at) &&
            vazio(lp[c]) &&
            !vazio(ln![c])
          ) {
            xr121.push(id);
            continue;
          }
          expect(vazio(ln![c]), `${t} ${id}.${c}`).toBe(vazio(lp[c]));
        }
      }
    }
    for (const id of xr121) {
      expect(dNode.rh_expirations!.alteradas[id], `vencimento ${id}`).toContain('notified_expired_at');
    }
    expect(Object.keys(dNode.rh_expirations!.alteradas).length).toBeGreaterThanOrEqual(3);
    expect(dNode.rh_expirations!.inseridas).toEqual([]);
    expect(dNode.rh_expirations!.apagadas).toEqual([]);

    // 3. Envios públicos: os mesmos apagados.
    expect(dNode.rh_public_submissions!.apagadas).toHaveLength(2);
    expect(dPhp.rh_public_submissions!.apagadas).toEqual(dNode.rh_public_submissions!.apagadas);
    expect(dPhp.rh_public_submissions!.inseridas).toEqual([]);

    // 4. Arquivos: sobram os mesmos nos dois lados; os referenciados, os novos,
    //    os da dúvida e as pastas fora da lista ficam.
    const sobramPhp = arquivosQueSobram('php');
    expect(arquivosQueSobram('node')).toEqual(sobramPhp);
    for (const nome of referenciados) expect(sobramPhp.filter((c) => c.endsWith(nome))).toHaveLength(2);
    expect(sobramPhp.filter((c) => c.endsWith('ficha-assinada.pdf'))).toHaveLength(6);
    expect(sobramPhp.filter((c) => c.endsWith('.gitkeep'))).toHaveLength(6);
    expect(sobramPhp.filter((c) => /\/(photos|vaccines)\//.test(c))).toHaveLength(4);

    // 5. Avisos novos (parte b): os de vencimento e de vacina iguais (destinatário,
    //    tipo, título, mensagem e link); o de conselho segue a DR104 (XR103); os
    //    da parte (c) ficam à parte (abaixo).
    const avisos = async (b: Banco, ids: string[]) =>
      ids.length
        ? await linhas<Aviso>(
            b,
            `SELECT user_id AS u, type AS ty, title AS ti, message AS me, link AS li, module AS mo FROM notifications WHERE id IN (${ids.join(',')})`,
          )
        : [];
    const novasPhp = await avisos(php, dPhp.notifications!.inseridas);
    const novasNode = await avisos(node, dNode.notifications!.inseridas);
    for (const n of [...novasPhp, ...novasNode]) expect(n.mo).toBe('rh');
    const doConselho = (n: Aviso) => n.ti === MENSAGENS_RH_B.avisoConselhoTitulo;
    const daParteC = (n: Aviso) => ['birthdays', 'complaints'].includes(paginaDoLink(n.li));
    const comuns = (l: Aviso[]) =>
      l
        .filter((n) => !doConselho(n) && !daParteC(n))
        .map((n) => JSON.stringify([Number(n.u), n.ty, n.ti, n.me, n.li]))
        .sort();
    expect(comuns(novasNode).length).toBeGreaterThan(0);
    expect(comuns(novasNode)).toEqual(comuns(novasPhp));
    //    Parte (c): os avisos de aniversariantes iguais aos do PHP (RHC82); os da
    //    comissão do canal, das denúncias das últimas horas cheias, só o Node grava,
    //    pela tarefa da hora (XR203: o PHP os grava no pedido); nada além disso.
    const aniversarios = (l: Aviso[]) =>
      l
        .filter((n) => paginaDoLink(n.li) === 'birthdays')
        .map((n) => JSON.stringify([Number(n.u), n.ty, n.ti, n.me, n.li]))
        .sort();
    expect(aniversarios(novasNode)).toEqual(aniversarios(novasPhp));
    expect(novasPhp.filter((n) => paginaDoLink(n.li) === 'complaints')).toEqual([]);
    //    Conselho (XR103): um por destinatário × funcionário; o PHP pula todos
    //    os funcionários do dia depois do primeiro (PDR103), o app não; o que o
    //    vencimento `conselho_regional` da mesma data já avisa fica de fora — só
    //    quando ele já avisou ou tem alert_days ≥ 30 (DR104, revisão 1 fid1-01).
    const cobertos = (
      await linhas<{ n: string }>(
        node,
        `SELECT e.full_name AS n FROM rh_employees e JOIN rh_expirations x ON x.employee_id = e.id
          WHERE x.type = 'conselho_regional' AND x.expiry_date = e.council_expiry
            AND (x.notified_at IS NOT NULL OR x.alert_days >= ${RH.DIAS_AVISO_CONSELHO})`,
      )
    ).map((l) => l.n);
    const chave = (n: Aviso) => `${Number(n.u)}|${n.me}`;
    const conselhoNode = novasNode.filter(doConselho);
    expect(new Set(conselhoNode.map(chave)).size).toBe(conselhoNode.length);
    for (const n of conselhoNode)
      expect(
        cobertos.some((c) => n.me.startsWith(`${c} — `)),
        n.me,
      ).toBe(false);
    // fid1-01: o de alert_days 10 (Diego) avisa, com o link do vencimento; o de 30 (João) não.
    const [diegoC] = await linhas<{ n: string; x: number }>(
      node,
      `SELECT e.full_name AS n, x.id AS x FROM rh_employees e JOIN rh_expirations x ON x.employee_id = e.id
        WHERE e.full_name = 'Diego Modelo Costa' AND x.type = 'conselho_regional'`,
    );
    const avisosDiego = conselhoNode.filter((n) => n.me.startsWith(`${diegoC!.n} — `));
    expect(avisosDiego.length).toBeGreaterThan(0);
    for (const n of avisosDiego)
      expect(n.li).toBe(`index.php?m=rh&page=expirations&action=edit&id=${diegoC!.x}`);
    expect(conselhoNode.filter((n) => n.me.startsWith('João Protótipo Dias — '))).toEqual([]);
    expect(cobertos).toContain('João Protótipo Dias');
    expect(cobertos).not.toContain('Diego Modelo Costa');
    const doNode = new Set(conselhoNode.map(chave));
    for (const n of novasPhp.filter(doConselho)) {
      if (cobertos.some((c) => n.me.startsWith(`${c} — `))) continue;
      expect(doNode.has(chave(n)), n.me).toBe(true);
    }

    // 6. Renovações automáticas abertas pelo aviso de vacina: as mesmas.
    const pedidos = async (b: Banco, ids: string[]) =>
      (ids.length
        ? await linhas<Linha>(
            b,
            `SELECT employee_id, vaccine_id, kind, requested_by, due_date, message, status, notified_at IS NULL AS sem_aviso FROM rh_vaccine_requests WHERE id IN (${ids.join(',')})`,
          )
        : []
      )
        .map((l) => JSON.stringify(l))
        .sort();
    expect(await pedidos(node, dNode.rh_vaccine_requests?.inseridas ?? [])).toEqual(
      await pedidos(php, dPhp.rh_vaccine_requests?.inseridas ?? []),
    );

    // 7. E-mails: os de vencimento (o PHP manda pelo mail(), o app enfileira —
    //    XR102) com os mesmos destinatários, assuntos e corpos; os dos pedidos
    //    de vacina pela fila nos dois.
    const filaNode = await linhas<{ para: string; assunto: string; html: string; ref: string | null }>(
      node,
      dNode.mail_queue?.inseridas.length
        ? `SELECT to_email AS para, subject AS assunto, body_html AS html, ref_type AS ref FROM mail_queue WHERE id IN (${dNode.mail_queue.inseridas.join(',')})`
        : 'SELECT 1 FROM DUAL WHERE 0',
    );
    const filaPhp = await linhas<{ para: string; assunto: string; html: string }>(
      php,
      dPhp.mail_queue?.inseridas.length
        ? `SELECT to_email AS para, subject AS assunto, body_html AS html FROM mail_queue WHERE id IN (${dPhp.mail_queue.inseridas.join(',')})`
        : 'SELECT 1 FROM DUAL WHERE 0',
    );
    const emailsPhp = esvaziarCaixa();
    const normal = (e: { para: string; assunto: string; html: string }) =>
      JSON.stringify([e.para, e.assunto, e.html.replace(/\r\n/g, '\n').trim()]);
    const vencNode = filaNode.filter((e) => e.ref === 'expiration');
    expect(vencNode.length).toBeGreaterThan(0);
    for (const e of emailsPhp) expect(e.assunto).toMatch(/^Alerta de Vencimento — /);
    expect(vencNode.map(normal).sort()).toEqual(emailsPhp.map(normal).sort());
    expect(
      filaNode
        .filter((e) => e.ref !== 'expiration')
        .map(normal)
        .sort(),
    ).toEqual(filaPhp.map(normal).sort());
    expect(dNode.audit_log).toBeUndefined();

    //  - em settings, do lado PHP, só as marcas do cron.php.
    const settingsPhp = dPhp.settings ?? { inseridas: [], apagadas: [], alteradas: {} };
    for (const k of settingsPhp.inseridas.concat(Object.keys(settingsPhp.alteradas))) {
      expect(k).toMatch(/^cron\./);
    }

    // A saída do PHP leva o nome do funcionário (U6 fica no PHP); a do Node e o
    // registro da execução, só ids e contagens (decisão de 23/12/2026, item 2; XR105).
    expect(saidaPhp).toMatch(/\[(ALERTA|VENCIDO)\] .*(Diego Modelo Costa|João Protótipo Dias)/);
    expect(r.saida).toMatch(/\[rh\] vencimentos marcados \(ids\): [\d,]+/);
    expect(r.saida).toMatch(/\[rh\] doses marcadas \(ids\): /);
    const [reg] = await linhas<{ v: string }>(
      node,
      `SELECT setting_value AS v FROM settings WHERE setting_key = '${Nucleo.chaveExecucao('rh-rotina')}'`,
    );
    const contagens = JSON.parse(reg!.v).contagens as Record<string, unknown>;
    expect(contagens).toMatchObject({
      // Os passos da parte (c) (docs/porte-rh-parte-c.md §3.6): só contagens.
      canalDenuncias: expect.any(Number),
      canalRespostas: expect.any(Number),
      canalNotificacoes: expect.any(Number),
      canalAnexos: expect.any(Number),
      aniversariantes: expect.any(Number),
      avisosAniversario: expect.any(Number),
      notificacoesApagadas: 2,
      marcasDeVencimentoZeradas: 3,
      envioPublicoApagados: 2,
      orfaosRemovidos: 12,
      orfaosNaDuvida: 6,
      cacheExpiradoApagado: 0,
      vencimentosComErro: 0,
      vacinasComErro: 0,
      vencimentosEmails: vencNode.length,
    });
    for (const v of Object.values(contagens)) expect(typeof v).toBe('number');
    for (const texto of [reg!.v, r.saida]) {
      for (const nome of nomesDoAmbiente) expect(texto).not.toContain(nome);
      for (const cpf of cpfsDoAmbiente) expect(texto).not.toContain(cpf);
      expect(texto).not.toContain(P);
      expect(texto).not.toMatch(/[0-9a-f]{32}_\d+/);
      expect(texto).not.toContain('ficha-assinada');
      expect(texto).not.toContain(IP_ENVIOS);
      expect(texto).not.toContain('@');
    }
  }, 300_000);

  it('executor trocado no meio: nada apagado nem avisado em dobro', async () => {
    const b = abrir(COPIA_TROCA);
    const contar = async (consulta: string) => Number((await linhas<{ n: number }>(b, consulta))[0]!.n);
    const arquivosAntes = arquivosQueSobram('troca');

    // 1. Executor PHP (o do banco semeado): a tarefa do Node não toca em nada.
    const antes = await retratar(b);
    const n0 = await rodarComandoDasTarefas(['rh-rotina'], COPIA_TROCA, ambienteNode('troca'));
    expect(n0.codigo, n0.saida).toBe(0);
    expect(n0.saida).toContain(Nucleo.MENSAGENS_NUCLEO.executorEhPhp);
    expect(diferenca(antes, await retratar(b))).toEqual({});
    expect(arquivosQueSobram('troca')).toEqual(arquivosAntes);

    // 2. O cron do PHP: limpa, avisa (partes b e c) e manda os e-mails.
    const s1 = cronPhp(COPIA_TROCA, 'troca');
    expect(linhasDaLimpeza(s1)).toContain('  Arquivos órfãos removidos: 12');
    const avisos = await contar("SELECT COUNT(*) AS n FROM notifications WHERE module = 'rh'");
    const emails1 = esvaziarCaixa().length;
    expect(emails1).toBeGreaterThan(0);
    const fila0 = await contar('SELECT COUNT(*) AS n FROM mail_queue');
    const arquivos1 = arquivosQueSobram('troca');
    const depoisPhp = await retratar(b);

    // 3. A troca (unificar-executor node): a tarefa roda e não acha nada a fazer.
    await definirSettings(b.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const n1 = await rodarComandoDasTarefas(['rh-rotina'], COPIA_TROCA, ambienteNode('troca'));
    expect(n1.codigo, n1.saida).toBe(0);
    expect(linhasDaLimpeza(n1.saida)).toEqual([
      '[rh] Iniciando limpeza...',
      '  Notificações antigas removidas: 0',
      '  Flags de vencimento resetadas: 0',
      '  Registros de rate-limit removidos: 0',
      '  Arquivos órfãos removidos: 0',
      '  Sem referência, mantido(s) na dúvida (nome que o upload do RH não gera): 6',
      '  Entradas de cache expiradas removidas: 0',
      '[rh] Limpeza concluída.',
    ]);
    const dTroca = diferenca(depoisPhp, await retratar(b));
    const chavesDoNode = [
      Nucleo.CHAVE_EXECUTOR,
      Nucleo.chaveExecucao('rh-rotina'),
      CHAVE_ULTIMA_HORA_DO_CANAL,
    ];
    // As marcas do PHP valem (DR107): nenhuma dose, pedido ou e-mail novo. Só
    // podem entrar (a) avisos de conselho dos funcionários que o PHP pulou no
    // mesmo dia (PDR103 → XR103), nunca um repetido; e (b) o aviso de próximo
    // dos vencidos renovados que o PHP avisou e, na mesma rodada, teve a marca
    // zerada pela própria limpeza (PDR121): o PHP também avisaria de novo na
    // hora seguinte — o app avisa uma vez e guarda a marca (XR121).
    const dPhpTroca = diferenca(antes, depoisPhp);
    const avisosDoPhp = await linhas<{ ti: string; li: string }>(
      b,
      dPhpTroca.notifications?.inseridas.length
        ? `SELECT title AS ti, link AS li FROM notifications WHERE id IN (${dPhpTroca.notifications.inseridas.join(',')})`
        : 'SELECT 1 FROM DUAL WHERE 0',
    );
    const reavisaveis = new Set(
      [...depoisPhp.get('rh_expirations')!.entries()]
        .filter(([, l]) => l.notified_at === null && l.notified_expired_at === null)
        .map(([id]) => id)
        .filter((id) =>
          avisosDoPhp.some(
            (n) =>
              n.li === `index.php?m=rh&page=expirations&action=edit&id=${id}` &&
              n.ti.startsWith('Vencimento próximo: '),
          ),
        ),
    );
    for (const t of Object.keys(dTroca)) {
      expect(['settings', 'notifications', 'rh_expirations', 'mail_queue'], t).toContain(t);
    }
    for (const k of dTroca.settings!.inseridas.concat(Object.keys(dTroca.settings!.alteradas))) {
      expect(chavesDoNode).toContain(k);
    }
    for (const [id, cols] of Object.entries(dTroca.rh_expirations?.alteradas ?? {})) {
      expect(reavisaveis.has(id), `vencimento ${id}`).toBe(true);
      expect(semCarimbo(cols)).toEqual(['notified_at']);
    }
    const novosNaTroca = dTroca.notifications?.inseridas ?? [];
    expect(dTroca.notifications?.apagadas ?? []).toEqual([]);
    if (novosNaTroca.length) {
      const extras = await linhas<{ u: number; ti: string; me: string; li: string }>(
        b,
        `SELECT user_id AS u, title AS ti, message AS me, link AS li FROM notifications WHERE id IN (${novosNaTroca.join(',')})`,
      );
      const jaTinha = new Set(
        (
          await linhas<{ u: number; me: string }>(
            b,
            `SELECT user_id AS u, message AS me FROM notifications WHERE id NOT IN (${novosNaTroca.join(',')}) AND title = '${MENSAGENS_RH_B.avisoConselhoTitulo}'`,
          )
        ).map((l) => `${Number(l.u)}|${l.me}`),
      );
      for (const n of extras) {
        if (n.ti === MENSAGENS_RH_B.avisoConselhoTitulo) {
          expect(jaTinha.has(`${Number(n.u)}|${n.me}`), n.me).toBe(false);
          continue;
        }
        const id = /[?&]id=(\d+)$/.exec(n.li)?.[1] ?? '';
        expect(n.ti.startsWith('Vencimento próximo: ') && reavisaveis.has(id), n.ti).toBe(true);
      }
    }
    const filaNova = await linhas<{ ref: string; id: number }>(
      b,
      dTroca.mail_queue?.inseridas.length
        ? `SELECT ref_type AS ref, ref_id AS id FROM mail_queue WHERE id IN (${dTroca.mail_queue.inseridas.join(',')})`
        : 'SELECT 1 FROM DUAL WHERE 0',
    );
    for (const e of filaNova) {
      expect(e.ref).toBe('expiration');
      expect(reavisaveis.has(String(e.id))).toBe(true);
    }
    expect(await contar("SELECT COUNT(*) AS n FROM notifications WHERE module = 'rh'")).toBe(
      avisos + novosNaTroca.length,
    );
    expect(await contar('SELECT COUNT(*) AS n FROM mail_queue')).toBe(fila0 + filaNova.length);
    expect(esvaziarCaixa()).toEqual([]);
    expect(arquivosQueSobram('troca')).toEqual(arquivos1);

    // 3b. A rodada seguinte do Node não acha mais nada (XR121: a marca ficou).
    const antes2 = await retratar(b);
    const n1b = await rodarComandoDasTarefas(['rh-rotina'], COPIA_TROCA, ambienteNode('troca'));
    expect(n1b.codigo, n1b.saida).toBe(0);
    const d2 = diferenca(antes2, await retratar(b));
    expect(Object.keys(d2)).toEqual(['settings']);

    // 4. Com a trava ocupada (outra execução no ar), a tarefa não faz nada.
    const conexao = await b.pool.getConnection();
    try {
      await conexao.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 0)`, [
        Nucleo.travaDaTarefa('rh-rotina'),
      ]);
      const n2 = await rodarComandoDasTarefas(['rh-rotina'], COPIA_TROCA, ambienteNode('troca'));
      expect(n2.saida).toContain(Nucleo.MENSAGENS_NUCLEO.tarefaEmAndamento('rh-rotina'));
      expect(n2.saida).not.toContain('[rh] Iniciando limpeza');
    } finally {
      await conexao.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [
        Nucleo.travaDaTarefa('rh-rotina'),
      ]);
      conexao.release();
    }
    expect(arquivosQueSobram('troca')).toEqual(arquivos1);
  }, 300_000);
});
