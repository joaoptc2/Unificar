/**
 * Diferencial da ROTINA da Manutenção num banco SEMEADO pelo
 * scripts/ambiente-testes.php (docs/porte-manutencao.md §16.2, etapa
 * Integrar; MA45, MA99, MA104, MA105; plano §7.1 e §8.5): os dados fictícios
 * e coerentes de todos os módulos — os 5 equipamentos do ambiente sem código,
 * as peças com o fusível abaixo do mínimo, os planos com a próxima data no
 * futuro — e, por cima, três equipamentos de borda (código vazio num inativo,
 * um código inválido já gravado e um válido).
 *
 * Duas cópias do mesmo banco: o `php cron.php --module=manutencao` numa e a
 * tarefa `manutencao-rotina` do Node (o comando de verdade) na outra.
 * Comparados, por id, TODAS as tabelas man_*, notifications, mail_queue,
 * audit_log e settings:
 *
 *  - o passo 5 muda as MESMAS linhas, só na coluna do código, com a mesma
 *    linha de saída; o código inválido e o válido ficam;
 *  - os passos 1–4 (parte b) fazem o mesmo dos dois lados nesta base: o aviso
 *    de estoque baixo do fusível, para as mesmas pessoas, e a mesma auditoria
 *    cron_run (o diferencial com casos de borda de cada passo é o
 *    manutencao-rotina-gestao.test.ts);
 *  - o e-mail fica desligado no ambiente: o mail() do PHP manda assim mesmo
 *    (PDM22) e o Node não enfileira nada (MA222); numa terceira cópia com o
 *    e-mail ligado, os e-mails do PHP (o mail() nativo, capturado por um
 *    sendmail de teste, nunca enviado) contra a FILA do núcleo: os mesmos
 *    destinatários, o mesmo assunto e o mesmo corpo HTML (decodificados),
 *    um por usuário com e-mail por alerta (DM2, DM106).
 *
 * O executor trocado no meio (§8.5 do plano, numa terceira cópia com mais de
 * 5 000 equipamentos sem código): com o executor PHP a tarefa não faz nada;
 * o cron do PHP atribui os primeiros 5 000 e avisa; com o executor trocado
 * para node a tarefa termina o resto sem tocar nos códigos que o PHP deu, sem
 * notificação nem e-mail; com a trava ocupada ela não faz nada. O passo "de
 * volta ao PHP" (o retorno R1) saiu em 23/12/2026, com a decisão sem prazo
 * de retorno (migracao-total.md §2.1; na contingência R2 o PHP volta sobre o
 * retrato da virada). O registro da execução e a saída levam só contagens.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { manEquipment, type Banco } from '@unificar/db';
import { Manutencao, Nucleo } from '@unificar/shared';
import { gestoresDoAviso } from '../../src/modulos/manutencao/avisos';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const P = 'mt7s_';
const SEMEADO = nomeDaCopia('mansem');
const COPIA_PHP = nomeDaCopia('mansem_php');
const COPIA_NODE = nomeDaCopia('mansem_node');
const COPIA_TROCA = nomeDaCopia('mansem_troca');
const COPIA_EMAIL = nomeDaCopia('mansem_email');
const BANCOS = [SEMEADO, COPIA_PHP, COPIA_NODE, COPIA_TROCA, COPIA_EMAIL];
const EXTRAS_TROCA = 5003;
const CODIGO_INVALIDO = '123';
const CODIGO_VALIDO = '100000000008';

let pasta = '';
let configPhp = '';
let caixa = '';
let sendmail = '';
const abertos: Banco[] = [];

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

/** Todas as tabelas man_* e as do núcleo que a rotina pode tocar, por id (settings: pela chave). */
async function retratar(b: Banco): Promise<Retrato> {
  const tabelas = (
    await linhas<{ t: string }>(
      b,
      "SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND (TABLE_NAME LIKE 'man\\_%' OR TABLE_NAME IN ('notifications','mail_queue','audit_log','settings')) ORDER BY TABLE_NAME",
    )
  ).map((l) => l.t);
  const retrato: Retrato = new Map();
  for (const t of tabelas) {
    const chave = t === 'settings' ? 'setting_key' : 'id';
    const mapa = new Map<string, Linha>();
    for (const l of await linhas(b, `SELECT * FROM \`${t}\``)) mapa.set(String(l[chave]), l);
    retrato.set(t, mapa);
  }
  return retrato;
}

interface Mudancas {
  inseridas: string[];
  apagadas: string[];
  /** id → colunas que mudaram (os valores de updated_at não entram na comparação). */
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
    if (m.inseridas.length || m.apagadas.length || Object.keys(m.alteradas).length) r[t] = m;
  }
  return r;
}

// ---------------------------------------------------------------------------
// PHP: o cron de verdade, com o mail() num sendmail de teste
// ---------------------------------------------------------------------------

function cronPhp(banco: string): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    ['-d', `sendmail_path=${sendmail}`, join(RAIZ, 'cron.php'), '--module=manutencao'],
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_CONFIG: configPhp, UNIFICAR_DB_NAME: banco },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
}

interface EmailCapturado {
  para: string;
  assunto: string;
  html: string;
}

/** Lê e esvazia a caixa do sendmail de teste: destinatário, assunto e o HTML decodificados. */
function esvaziarCaixa(): EmailCapturado[] {
  const lidos: EmailCapturado[] = [];
  for (const nome of readdirSync(caixa).sort()) {
    const bruto = readFileSync(join(caixa, nome), 'utf8');
    rmSync(join(caixa, nome));
    const fim = /\r?\n\r?\n/.exec(bruto)!;
    const cabecalho = bruto.slice(0, fim.index);
    const corpo = bruto.slice(fim.index + fim[0].length);
    const para = /^To: (.*)$/m.exec(cabecalho)![1]!.trim();
    const b64 = /^Subject: =\?UTF-8\?B\?([^?]*)\?=/m.exec(cabecalho)![1]!;
    const html =
      /Content-Type: text\/html; charset=UTF-8\r?\nContent-Transfer-Encoding: 8bit\r?\n\r?\n([\s\S]*?)\r?\n\r?\n--=_b_/.exec(
        corpo,
      )![1]!;
    lidos.push({ para, assunto: Buffer.from(b64, 'base64').toString('utf8'), html });
  }
  return lidos.sort((a, b) => a.para.localeCompare(b.para));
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

const semCodigo = async (b: Banco) =>
  Number(
    (
      await linhas<{ n: number }>(
        b,
        "SELECT COUNT(*) AS n FROM man_equipment WHERE asset_code IS NULL OR asset_code = ''",
      )
    )[0]!.n,
  );

const codigos = async (b: Banco) =>
  new Map(
    (
      await linhas<{ id: number; c: string }>(
        b,
        "SELECT id, asset_code AS c FROM man_equipment WHERE asset_code IS NOT NULL AND asset_code <> '' ORDER BY id",
      )
    ).map((l) => [l.id, l.c]),
  );

/** O que importa de uma notificação (o id e as datas são de cada lado). */
const notificacoesDoModulo = async (b: Banco) =>
  (
    await linhas<{ u: number; ty: string; ti: string; me: string; li: string | null }>(
      b,
      "SELECT user_id AS u, type AS ty, title AS ti, message AS me, link AS li FROM notifications WHERE module = 'manutencao' ORDER BY user_id, type, title",
    )
  ).map((l) => ({ ...l, u: Number(l.u) }));

const linhaDoPasso5 = (saida: string) =>
  /Códigos de identificação atribuídos: \d+\.(?: Restam \d+ para a próxima execução\.)?/.exec(saida)?.[0];

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'man7-rotina-semeado-'));
  mkdirSync(join(pasta, 'storage', 'logs'), { recursive: true });
  caixa = join(pasta, 'caixa');
  mkdirSync(caixa);
  configPhp = join(pasta, 'config.php');
  writeFileSync(
    configPhp,
    `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'storage'))};\n$c['backup']['path'] = ${JSON.stringify(join(pasta, 'backups'))};\nreturn $c;\n`,
  );
  // O "sendmail" do teste: guarda a mensagem numa pasta; nada sai da máquina.
  sendmail = join(pasta, 'sendmail.sh');
  writeFileSync(sendmail, `#!/bin/sh\nf=$(mktemp "${caixa}/msg.XXXXXX") && cat > "$f"\n`);
  chmodSync(sendmail, 0o755);

  semearAmbiente();
  const s = abrir(SEMEADO);
  await s.db.insert(manEquipment).values([
    { hospitalId: 1, name: `${P}inativo sem código`, assetCode: '', status: 'inactive' },
    { hospitalId: 1, name: `${P}código inválido`, assetCode: CODIGO_INVALIDO },
    { hospitalId: 1, name: `${P}código válido`, assetCode: CODIGO_VALIDO },
  ]);
  copiarBanco(COPIA_PHP, SEMEADO);
  copiarBanco(COPIA_NODE, SEMEADO);
  copiarBanco(COPIA_EMAIL, SEMEADO);
  // A terceira cópia, para a troca do executor: mais de um lote de 5 000.
  const extras = Array.from({ length: EXTRAS_TROCA }, (_, i) => ({ hospitalId: 1, name: `${P}eq ${i}` }));
  for (let i = 0; i < extras.length; i += 1000)
    await s.db.insert(manEquipment).values(extras.slice(i, i + 1000));
  copiarBanco(COPIA_TROCA, SEMEADO);
}, 300_000);

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  for (const b of BANCOS) apagarBanco(b);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe('rotina da Manutenção no banco do ambiente de testes: PHP × Node', () => {
  it('as mesmas linhas por id no passo 5; o resto do PHP é da parte (b); e-mails do PHP = fila do adaptador', async () => {
    const php = abrir(COPIA_PHP);
    const node = abrir(COPIA_NODE);
    await definirSettings(node.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const antesPhp = await retratar(php);
    const antesNode = await retratar(node);
    const faltavam = await semCodigo(php);
    // Os 5 do ambiente e o inativo com código vazio.
    expect(faltavam).toBe(6);

    const saidaPhp = cronPhp(COPIA_PHP);
    const r = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA_NODE);
    expect(r.codigo, r.saida).toBe(0);
    const dPhp = diferenca(antesPhp, await retratar(php));
    const dNode = diferenca(antesNode, await retratar(node));

    // Passo 5: a mesma linha de saída e as MESMAS linhas, só no código.
    expect(linhaDoPasso5(saidaPhp)).toBe('Códigos de identificação atribuídos: 6.');
    expect(linhaDoPasso5(r.saida)).toBe('Códigos de identificação atribuídos: 6.');
    const eqPhp = dPhp.man_equipment!;
    const eqNode = dNode.man_equipment!;
    expect(eqNode.inseridas).toEqual([]);
    expect(eqNode.apagadas).toEqual([]);
    expect(Object.keys(eqNode.alteradas).sort()).toEqual(Object.keys(eqPhp.alteradas).sort());
    expect(Object.keys(eqNode.alteradas)).toHaveLength(6);
    for (const d of [eqPhp, eqNode])
      for (const cols of Object.values(d.alteradas))
        expect(cols.filter((c) => c !== 'updated_at')).toEqual(['asset_code']);
    for (const b of [php, node]) {
      const c = await codigos(b);
      for (const v of c.values()) if (v !== CODIGO_INVALIDO) expect(Manutencao.codigoValido(v), v).toBe(true);
      expect([...c.values()]).toContain(CODIGO_INVALIDO);
      expect([...c.values()]).toContain(CODIGO_VALIDO);
      expect(await semCodigo(b)).toBe(0);
    }

    // Nenhuma outra tabela man_* mudou de nenhum dos dois lados (nesta base os
    // planos estão no futuro e não há calibração: os passos 1 e 2 não fazem nada).
    const outrasMan = (d: Record<string, Mudancas>) =>
      Object.keys(d).filter((t) => t.startsWith('man_') && t !== 'man_equipment');
    expect(outrasMan(dPhp)).toEqual([]);
    expect(outrasMan(dNode)).toEqual([]);
    // A rotina inteira dos dois lados (parte b): as mesmas tabelas mudaram.
    expect(Object.keys(dNode).sort()).toEqual(Object.keys(dPhp).sort());
    expect(Object.keys(dPhp).sort()).toEqual(['audit_log', 'man_equipment', 'notifications', 'settings']);
    // Em settings, o Node grava só o registro da execução; o PHP, só as marcas do cron.php do núcleo.
    expect(dNode.settings!.inseridas.concat(Object.keys(dNode.settings!.alteradas))).toEqual([
      Nucleo.chaveExecucao('manutencao-rotina'),
    ]);
    for (const k of dPhp.settings!.inseridas.concat(Object.keys(dPhp.settings!.alteradas)))
      expect(k).toMatch(/^cron\./);
    // A auditoria cron_run: a mesma linha (só números) dos dois lados.
    const auditoria = async (b: typeof php, ids: string[]) =>
      linhas<{ action: string; details: string; module: string }>(
        b,
        `SELECT action, details, module FROM audit_log WHERE id IN (${ids.join(',')})`,
      );
    expect(await auditoria(php, dPhp.audit_log!.inseridas)).toEqual([
      { action: 'cron_run', details: 'os=0 calib=0 stock=1 codes=6', module: 'manutencao' },
    ]);
    expect(await auditoria(node, dNode.audit_log!.inseridas)).toEqual(
      await auditoria(php, dPhp.audit_log!.inseridas),
    );
    // O aviso de estoque baixo do fusível (passo 3): as mesmas notificações, para as mesmas pessoas.
    const [fusivel] = await linhas<{ id: number; q: number; m: number }>(
      php,
      "SELECT id, quantity AS q, min_quantity AS m FROM man_parts WHERE code = 'FUS-10'",
    );
    const aviso = {
      tipo: 'stock_low',
      titulo: 'Estoque baixo: Fusível 10A',
      mensagem: `Quantidade atual: ${fusivel!.q} / mínimo: ${fusivel!.m}.`,
      link: `index.php?m=manutencao&page=stock&action=edit&id=${fusivel!.id}`,
    };
    const doPhp = await notificacoesDoModulo(php);
    expect(doPhp.length).toBe(dPhp.notifications!.inseridas.length);
    expect(new Set(doPhp.map((n) => `${n.ty}|${n.ti}|${n.me}|${n.li}`))).toEqual(
      new Set([`${aviso.tipo}|${aviso.titulo}|${aviso.mensagem}|${aviso.link}`]),
    );
    expect(await notificacoesDoModulo(node)).toEqual(doPhp);
    expect(dNode.notifications!.apagadas).toEqual(dPhp.notifications!.apagadas);
    const gestores = await gestoresDoAviso(node.db, 'stock.edit', { comEmail: true });
    expect(gestores.map((g) => g.id).sort((a, b) => a - b)).toEqual(
      [...new Set(doPhp.map((n) => n.u))].sort((a, b) => a - b),
    );
    // E-mail desligado no ambiente (mail.enabled = 0): o mail() do PHP manda assim mesmo
    // (PDM22); o Node grava as notificações e não põe nada na fila (MA222, DM106).
    const emailsPhp = esvaziarCaixa();
    expect(emailsPhp.length).toBeGreaterThan(0);
    expect(dNode.mail_queue).toBeUndefined();
    expect(dPhp.mail_queue).toBeUndefined();
    const [reg] = await linhas<{ v: string }>(
      node,
      `SELECT setting_value AS v FROM settings WHERE setting_key = '${Nucleo.chaveExecucao('manutencao-rotina')}'`,
    );
    expect(JSON.parse(reg!.v).contagens).toEqual({
      atrasos: 0,
      os: 0,
      calibracoes: 0,
      estoque: 1,
      notificacoesApagadas: dPhp.notifications!.apagadas.length,
      codigos: 6,
      restam: 0,
    });
    expect(reg!.v + r.saida).not.toMatch(/Fusível|Monitor|Gerador|@|mt7s_/);

    // Com o e-mail ligado (numa terceira cópia do mesmo banco), a fila do núcleo leva
    // exatamente o que o mail() do PHP levou: os mesmos destinatários, o mesmo assunto e o
    // mesmo corpo HTML (decodificados), um por pessoa com e-mail por alerta novo (DM2, DM106).
    const comEmail = abrir(COPIA_EMAIL);
    await definirSettings(comEmail.db, {
      [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE,
      'mail.enabled': '1',
    });
    const antesEmail = await retratar(comEmail);
    const r2 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA_EMAIL);
    expect(r2.codigo, r2.saida).toBe(0);
    const dEmail = diferenca(antesEmail, await retratar(comEmail));
    const fila = await linhas<{ para: string; assunto: string; html: string; ref: string; modulo: string }>(
      comEmail,
      `SELECT to_email AS para, subject AS assunto, body_html AS html, ref_type AS ref, module AS modulo FROM mail_queue WHERE id IN (${dEmail.mail_queue!.inseridas.join(',')}) ORDER BY to_email`,
    );
    expect(fila.map((f) => ({ para: f.para, assunto: f.assunto, html: f.html }))).toEqual(emailsPhp);
    expect(new Set(fila.map((f) => `${f.modulo}|${f.ref}`))).toEqual(new Set(['manutencao|stock_low']));
    expect(await notificacoesDoModulo(comEmail)).toEqual(doPhp);
    expect(fila.length).toBe(gestores.filter((g) => g.email && g.email.trim() !== '').length);
  }, 180_000);

  it('executor trocado no meio: nenhum código refeito, nenhum aviso nem e-mail em dobro', async () => {
    const b = abrir(COPIA_TROCA);
    const total = await semCodigo(b);
    expect(total).toBe(6 + EXTRAS_TROCA);

    // 1. Executor PHP (o do banco semeado): a tarefa do Node não toca em nada.
    const n0 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA_TROCA);
    expect(n0.saida).toContain(Nucleo.MENSAGENS_NUCLEO.executorEhPhp);
    expect(await semCodigo(b)).toBe(total);

    // 2. O cron do PHP: os primeiros 5 000, o aviso do fusível e os e-mails.
    const s1 = cronPhp(COPIA_TROCA);
    expect(linhaDoPasso5(s1)).toBe(
      `Códigos de identificação atribuídos: 5000. Restam ${total - 5000} para a próxima execução.`,
    );
    const doPhp = await codigos(b);
    const avisos = (await notificacoesDoModulo(b)).length;
    expect(avisos).toBeGreaterThan(0);
    const emails1 = esvaziarCaixa().length;
    expect(emails1).toBeGreaterThan(0);
    const fila0 = (await linhas<{ n: number }>(b, 'SELECT COUNT(*) AS n FROM mail_queue'))[0]!.n;

    // 3. A troca (unificar-executor node): a tarefa termina o resto.
    await definirSettings(b.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const n1 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA_TROCA);
    expect(n1.codigo, n1.saida).toBe(0);
    expect(linhaDoPasso5(n1.saida)).toBe(`Códigos de identificação atribuídos: ${total - 5000}.`);
    expect(await semCodigo(b)).toBe(0);
    const depois = await codigos(b);
    for (const [id, c] of doPhp) expect(depois.get(id), `equipamento ${id}`).toBe(c);
    expect(new Set(depois.values()).size).toBe(depois.size);
    expect((await notificacoesDoModulo(b)).length).toBe(avisos);
    expect((await linhas<{ n: number }>(b, 'SELECT COUNT(*) AS n FROM mail_queue'))[0]!.n).toBe(fila0);

    // 4. Com a trava ocupada (outra execução no ar), a tarefa não faz nada.
    const conexao = await b.pool.getConnection();
    try {
      // O nome completo da trava leva o MD5 do banco (carga1-06, SQL_NOME_DA_TRAVA).
      await conexao.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 0)`, [
        Nucleo.travaDaTarefa('manutencao-rotina'),
      ]);
      const n2 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA_TROCA);
      expect(n2.saida).toContain(Nucleo.MENSAGENS_NUCLEO.tarefaEmAndamento('manutencao-rotina'));
      expect(linhaDoPasso5(n2.saida)).toBeUndefined();
    } finally {
      await conexao.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [
        Nucleo.travaDaTarefa('manutencao-rotina'),
      ]);
      conexao.release();
    }

    // 5. De novo, sem trava: nada a fazer, a mesma linha do PHP com zero.
    const n3 = await rodarComandoDasTarefas(['manutencao-rotina'], COPIA_TROCA);
    expect(linhaDoPasso5(n3.saida)).toBe('Códigos de identificação atribuídos: 0.');
    expect(await codigos(b)).toEqual(depois);
  }, 300_000);
});
