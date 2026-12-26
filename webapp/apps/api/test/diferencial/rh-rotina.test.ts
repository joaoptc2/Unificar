/**
 * A rotina do RH, parte (a): o R/cron/cleanup.php (o passo que o cron do
 * PHP chama por último no `cron` do módulo) contra a tarefa `rh-rotina` do
 * comando de tarefas, cada um numa CÓPIA do mesmo banco e numa pasta de
 * arquivos idêntica (docs/porte-rh.md §7.1; RHA102–RHA107).
 *
 * Semeado: notificações do RH lidas e não lidas antes e depois do prazo da
 * limpeza do núcleo (a cinco minutos do limite), de outro módulo; vencimentos
 * em cada combinação das marcas de aviso (renovado ou não); envios do
 * formulário público antes e depois dos 30 dias; e, nas duas raízes (a
 * privada e a pública legada) e nas três pastas varridas, arquivos
 * referenciados, órfãos velhos, novos e a cinco minutos da margem de 24 h,
 * nomes que o Upload não gera, ocultos, subpastas e uma pasta fora da lista.
 *
 * Comparados: as linhas da saída (sem o carimbo de hora), os ids que sobram
 * em cada tabela, as marcas dos vencimentos e os arquivos que sobram. Também
 * a limpeza desligada na Administração, a varredura suspensa quando uma
 * coluna de arquivo não pode ser lida, o executor único (com cron.executor
 * diferente de node a tarefa não toca em nada), o --simular (conta o que o
 * PHP apagou, sem apagar) e o registro da execução (só contagens, nenhum
 * nome).
 *
 * Dados fictícios (prefixo rh6r_, CPF no padrão 000.000.0XX-XX, endereço IP
 * de documentação), só nas cópias; pastas de rascunho do sistema, apagadas
 * no fim.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import {
  apagarBanco,
  bancoDaCopia,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const P = 'rh6r_';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const COPIA_PHP = nomeDaCopia('rh_rot_php');
const COPIA_NODE = nomeDaCopia('rh_rot_node');
const DIAS_NOTIFICACOES = 60;
const PASTAS = ['documents', 'certificates', 'resumes'] as const;

let principal: Banco;
let php: Banco;
let node: Banco;
let pasta = '';
let configPhp = '';
const agora = Math.floor(Date.now() / 1000);

type Linha = Record<string, unknown>;
const consulta = async (b: Banco, q: ReturnType<typeof sql>): Promise<Linha[]> =>
  ((await b.db.execute(q)) as unknown as [Linha[]])[0];

/** CPF válido no padrão fictício 000.000.0XX-XX. */
function cpfFicticio(n: number): string {
  const base = `0000000${String(n).padStart(2, '0')}`;
  const dv = (s: string) => {
    let soma = 0;
    for (let i = 0; i < s.length; i++) soma += Number(s[i]) * (s.length + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(base);
  return `${base}${d1}${dv(`${base}${d1}`)}`;
}

/** Nome como o Upload::handle gera: 32 hex + "_" + time() + extensão. */
const nomeUpload = (ext = 'pdf') => `${randomBytes(16).toString('hex')}_${agora - 3 * 86400}.${ext}`;

/** As duas raízes de um lado: privada (STORAGE/uploads/rh) e pública legada (UPLOADS/rh). */
const raizes = (lado: 'php' | 'node') => [
  join(pasta, lado, 'storage', 'uploads', 'rh'),
  join(pasta, lado, 'uploads', 'rh'),
];

/** Cria o mesmo arquivo nos dois lados, com a mesma data de modificação. */
function arquivoNosDois(raizIndice: number, sub: string, nome: string, idadeSegundos: number): void {
  for (const lado of ['php', 'node'] as const) {
    const dir = join(raizes(lado)[raizIndice]!, sub);
    mkdirSync(dir, { recursive: true });
    const caminho = join(dir, nome);
    writeFileSync(caminho, '%PDF-1.4 fictício\n');
    const t = agora - idadeSegundos;
    utimesSync(caminho, t, t);
  }
}

/** Os arquivos (e pastas) que sobram num lado, relativos à pasta do lado. */
function arquivosQueSobram(lado: 'php' | 'node'): string[] {
  const base = join(pasta, lado);
  const lista: string[] = [];
  const andar = (dir: string) => {
    for (const nome of readdirSync(dir).sort()) {
      const c = join(dir, nome);
      if (statSync(c).isDirectory()) {
        if (!['logs', 'cache'].includes(nome) || dir !== join(base, 'storage')) andar(c);
      } else lista.push(relative(base, c));
    }
  };
  andar(base);
  return lista.sort();
}

/**
 * O `cron` do módulo como o cron.php o chama (CRON_AUTORIZADO), com as pastas
 * do lado PHP. Desde a parte (b), os passos de vencimentos e vacinas rodam
 * antes da limpeza nos dois lados (R/module.php:424-427): os avisos que eles
 * gravam não levam o prefixo do teste, e as marcas que gravam são as mesmas.
 */
function limpezaPhp(): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    [
      '-r',
      `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
       require_once ${JSON.stringify(join(RAIZ, 'modules/rh/app/helpers/Autoloader.php'))};
       Autoloader::register();
       define('RH_UPLOADS_PATH', $argv[1]);
       define('CRON_AUTORIZADO', true);
       require ${JSON.stringify(join(RAIZ, 'modules/rh/cron/check_expirations.php'))};
       require ${JSON.stringify(join(RAIZ, 'modules/rh/cron/check_vaccines.php'))};
       require ${JSON.stringify(join(RAIZ, 'modules/rh/cron/cleanup.php'))};`,
      '--',
      raizes('php')[1]!,
    ],
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_DB_NAME: COPIA_PHP, UNIFICAR_CONFIG: configPhp },
    },
  );
}

const ambienteNode = () => ({
  STORAGE_DIR: join(pasta, 'node', 'storage'),
  UPLOADS_DIR: join(pasta, 'node', 'uploads'),
});

/** As linhas do passo, sem o carimbo de hora e sem a marca de simulação. */
function linhasDaLimpeza(saida: string): string[] {
  const todas = saida.split('\n');
  const ini = todas.findIndex((l) => l.includes('[rh] Iniciando limpeza'));
  const fim = todas.findIndex((l) => l.includes('[rh] Limpeza concluída'));
  const erro = todas.findIndex((l) => l.startsWith('[ERRO]'));
  const ate = fim >= 0 ? fim : erro;
  if (ini < 0 || ate < 0) throw new Error(`saída sem o passo da limpeza:\n${saida.slice(0, 2000)}`);
  return todas
    .slice(ini, ate + 1)
    .map((l) => l.replace(/^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\] /, '').replace(' (simulação)', ''));
}

/** O estado das tabelas que a limpeza toca, só das linhas do teste. */
async function estado(b: Banco) {
  return {
    notificacoes: (
      await consulta(b, sql`SELECT id FROM notifications WHERE title LIKE ${`${P}%`} ORDER BY id`)
    ).map((l) => Number(l.id)),
    vencimentos: (
      await consulta(
        b,
        sql`SELECT id, notified_at IS NOT NULL AS a, notified_expired_at IS NOT NULL AS v
              FROM rh_expirations WHERE title LIKE ${`${P}%`} ORDER BY id`,
      )
    ).map((l) => `${Number(l.id)}:${Number(l.a)}${Number(l.v)}`),
    envios: (
      await consulta(b, sql`SELECT id FROM rh_public_submissions WHERE ip_address = '192.0.2.61' ORDER BY id`)
    ).map((l) => Number(l.id)),
  };
}

let usuario = 0;
let empId = 0;
const referenciados: string[] = [];

async function semear(): Promise<void> {
  const b = principal;
  await limparSemeadura(b);
  usuario = Number((await consulta(b, sql`SELECT id FROM users ORDER BY id LIMIT 1`))[0]!.id);
  await b.db.execute(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date)
                         VALUES (${`${P}Pessoa Ficticia`}, ${cpfFicticio(61)}, '1990-01-01', 'O', '2020-01-01')`);
  empId = Number((await consulta(b, sql`SELECT id FROM rh_employees WHERE cpf = ${cpfFicticio(61)}`))[0]!.id);

  // Notificações: [módulo, lida, idade em minutos].
  const d = DIAS_NOTIFICACOES * 1440;
  const notificacoes: [string, boolean, number][] = [
    ['rh', true, d + 300], // lida, passou do prazo (cinco minutos): apaga
    ['rh', true, d - 300], // lida, a cinco minutos do prazo: fica
    ['rh', true, 400 * 1440], // lida, muito velha: apaga
    ['rh', false, 400 * 1440], // não lida: fica
    ['documentos', true, 400 * 1440], // outro módulo: fica
    ['rh', true, 10], // recente: fica
  ];
  for (const [i, [mod, lida, min]] of notificacoes.entries()) {
    await b.db
      .execute(sql`INSERT INTO notifications (user_id, module, type, title, message, read_at, created_at)
      VALUES (${usuario}, ${mod}, 'teste', ${`${P}aviso ${i}`}, NULL,
              ${lida ? sql`NOW()` : sql`NULL`}, DATE_SUB(NOW(), INTERVAL ${min} MINUTE))`);
  }

  // Vencimentos: [dias até vencer, alert_days, avisado antes, avisado vencido, arquivo].
  for (let i = 0; i < PASTAS.length; i++) referenciados.push(nomeUpload());
  const vencimentos: [number, number, boolean, boolean, string | null][] = [
    [10, 30, false, true, null], // venceu, foi avisado e foi renovado: zera
    [-5, 30, false, true, null], // continua vencido: fica
    [100, 30, true, false, null], // avisado na janela e renovado para fora dela: zera
    [20, 30, true, false, null], // ainda na janela: fica
    [50, 60, true, false, null], // janela de 60 dias: fica
    [80, 60, true, true, null], // as duas marcas, renovado: zera as duas
    [5, 30, false, false, `storage/uploads/rh/documents/${referenciados[0]}`],
    [5, 30, false, false, `storage/uploads/rh/certificates/${referenciados[1]}`],
    [5, 30, false, false, `uploads/rh/resumes/${referenciados[2]}`],
  ];
  for (const [i, [dias, alerta, aviso, vencido, arquivo]] of vencimentos.entries()) {
    await b.db.execute(sql`INSERT INTO rh_expirations
        (employee_id, type, title, expiry_date, alert_days, notified_at, notified_expired_at, file_path)
      VALUES (${empId}, 'outro', ${`${P}vencimento ${i}`}, DATE_ADD(CURDATE(), INTERVAL ${dias} DAY), ${alerta},
              ${aviso ? sql`NOW()` : sql`NULL`}, ${vencido ? sql`NOW()` : sql`NULL`}, ${arquivo})`);
  }

  // Envios do formulário público (endereço de documentação, sem e-mail).
  for (const dias of [40, 31, 29, 1]) {
    await b.db.execute(sql`INSERT INTO rh_public_submissions (ip_address, submitted_at)
      VALUES ('192.0.2.61', DATE_SUB(NOW(), INTERVAL ${dias} DAY))`);
  }
}

async function limparSemeadura(b: Banco): Promise<void> {
  await b.db.execute(sql`DELETE FROM notifications WHERE title LIKE ${`${P}%`}`);
  await b.db.execute(sql`DELETE FROM rh_employees WHERE full_name LIKE ${`${P}%`}`);
  await b.db.execute(sql`DELETE FROM rh_public_submissions WHERE ip_address = '192.0.2.61'`);
}

function semearArquivos(): void {
  for (const [ri] of raizes('php').entries()) {
    for (const [si, sub] of PASTAS.entries()) {
      // Referenciado (cada nome numa pasta, mas a referência vale para todas).
      arquivoNosDois(ri, sub, referenciados[si]!, 5 * 86400);
      arquivoNosDois(ri, sub, nomeUpload(), 3 * 86400); // órfão velho: apaga
      arquivoNosDois(ri, sub, nomeUpload('jpg'), 86400 + 300); // passou da margem: apaga
      arquivoNosDois(ri, sub, nomeUpload(), 86400 - 300); // dentro da margem: fica
      arquivoNosDois(ri, sub, nomeUpload(), 3600); // novo: fica
      arquivoNosDois(ri, sub, 'relatorio-final.pdf', 3 * 86400); // nome que o Upload não gera: dúvida
      arquivoNosDois(ri, sub, `${'A'.repeat(32)}_${agora}.pdf`, 3 * 86400); // hex maiúsculo: dúvida
      arquivoNosDois(ri, sub, '.gitkeep', 3 * 86400); // oculto: nem conta
      arquivoNosDois(ri, join(sub, 'subpasta'), nomeUpload(), 3 * 86400); // subpasta: não desce
    }
    arquivoNosDois(ri, 'photos', nomeUpload('png'), 3 * 86400); // pasta fora da lista: nunca
  }
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh-rotina-'));
  for (const lado of ['php', 'node']) {
    mkdirSync(join(pasta, lado, 'storage', 'logs'), { recursive: true });
    mkdirSync(join(pasta, lado, 'storage', 'cache'), { recursive: true });
  }
  configPhp = join(pasta, 'config.php');
  writeFileSync(
    configPhp,
    `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'php', 'storage'))};\n$c['backup']['path'] = ${JSON.stringify(join(pasta, 'php', 'backups'))};\nreturn $c;\n`,
  );
  principal = bancoDaCopia(BANCO);
  await semear();
  copiarBanco(COPIA_PHP);
  copiarBanco(COPIA_NODE);
  // O banco de testes volta como estava: só as cópias ficam com a semeadura.
  await limparSemeadura(principal);
  php = bancoDaCopia(COPIA_PHP);
  node = bancoDaCopia(COPIA_NODE);
  for (const b of [php, node]) {
    await definirSettings(b.db, {
      'cleanup.enabled': '1',
      'cleanup.notifications_days': String(DIAS_NOTIFICACOES),
    });
  }
  semearArquivos();
}, 180_000);

afterAll(async () => {
  await php?.encerrar();
  await node?.encerrar();
  await principal?.encerrar();
  apagarBanco(COPIA_PHP);
  apagarBanco(COPIA_NODE);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe('rotina do RH (limpeza): PHP x Node na mesma base e nas mesmas pastas', () => {
  it('executor PHP: a tarefa do Node não toca em nada', async () => {
    const antes = await estado(php);
    const arquivos = arquivosQueSobram('php');
    const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA_PHP, {
      STORAGE_DIR: join(pasta, 'php', 'storage'),
      UPLOADS_DIR: join(pasta, 'php', 'uploads'),
    });
    expect(r.codigo, r.saida).toBe(0);
    expect(r.saida).toContain('executor é o PHP');
    expect(await estado(php)).toEqual(antes);
    expect(arquivosQueSobram('php')).toEqual(arquivos);
  }, 120_000);

  it('--simular conta o que o PHP apaga, sem apagar; a execução real deixa os dois iguais', async () => {
    await definirSettings(node.db, { 'cron.executor': 'node' });
    const antesNode = await estado(node);
    const arquivosAntes = arquivosQueSobram('node');
    expect(arquivosAntes).toEqual(arquivosQueSobram('php'));

    const sim = await rodarComandoDasTarefas(['rh-rotina', '--simular'], COPIA_NODE, ambienteNode());
    expect(sim.codigo, sim.saida).toBe(0);
    expect(sim.saida).toContain('(simulação)');
    expect(await estado(node)).toEqual(antesNode);
    expect(arquivosQueSobram('node')).toEqual(arquivosAntes);

    const saidaPhp = limpezaPhp();
    const linhasPhp = linhasDaLimpeza(saidaPhp);
    expect(linhasDaLimpeza(sim.saida)).toEqual(linhasPhp);

    const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA_NODE, ambienteNode());
    expect(r.codigo, r.saida).toBe(0);
    expect(linhasDaLimpeza(r.saida)).toEqual(linhasPhp);
    expect(linhasPhp).toEqual([
      '[rh] Iniciando limpeza...',
      '  Notificações antigas removidas: 2',
      '  Flags de vencimento resetadas: 3',
      '  Registros de rate-limit removidos: 2',
      '  Arquivos órfãos removidos: 12',
      '  Sem referência, mantido(s) na dúvida (nome que o upload do RH não gera): 12',
      '  Entradas de cache expiradas removidas: 0',
      '[rh] Limpeza concluída.',
    ]);

    const ePhp = await estado(php);
    const eNode = await estado(node);
    // XR121 (PDR121): o 0, avisado como vencido e renovado para dentro da
    // janela, é avisado como próximo nesta rodada; o PHP zera em seguida as
    // duas marcas (e avisaria de novo na próxima hora), o app guarda a do aviso.
    expect(eNode.vencimentos[0]!.split(':')[1]).toBe('10');
    expect({ ...eNode, vencimentos: eNode.vencimentos.slice(1) }).toEqual({
      ...ePhp,
      vencimentos: ePhp.vencimentos.slice(1),
    });
    expect(ePhp.notificacoes).toHaveLength(4);
    // Com os vencimentos antes da limpeza (parte b): os da janela ganham a
    // marca do aviso nos dois lados; os renovados perdem as marcas antigas (o
    // 0, no PHP, perde as duas — a do aviso que o passo acabou de gravar também).
    expect(ePhp.vencimentos.map((v) => v.split(':')[1])).toEqual([
      '00',
      '01',
      '00',
      '10',
      '10',
      '00',
      '10',
      '10',
      '10',
    ]);
    expect(ePhp.envios).toHaveLength(2);
    const sobramPhp = arquivosQueSobram('php');
    expect(arquivosQueSobram('node')).toEqual(sobramPhp);
    for (const nome of referenciados) expect(sobramPhp.some((c) => c.endsWith(nome))).toBe(true);
    expect(sobramPhp.filter((c) => c.endsWith('.gitkeep'))).toHaveLength(6);
    expect(sobramPhp.filter((c) => c.includes('/subpasta/'))).toHaveLength(6);
    expect(sobramPhp.filter((c) => c.includes('/photos/'))).toHaveLength(2);

    // O registro da execução e a saída: só contagens, nenhum nome.
    const [reg] = await consulta(
      node,
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'tarefas.rh-rotina.ultima_execucao'`,
    );
    const execucao = JSON.parse(String(reg!.v)) as { contagens: Record<string, unknown> };
    expect(execucao.contagens).toMatchObject({
      // Os passos da parte (c) vêm antes dos da parte (b) e da limpeza (docs/porte-rh-parte-c.md §3.6): só contagens.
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
      orfaosNaDuvida: 12,
      cacheExpiradoApagado: 0,
      // Parte (b): os passos anteriores, só contagens.
      vencimentosProximos: 4,
      vencimentosComErro: 0,
      vacinasComErro: 0,
    });
    for (const v of Object.values(execucao.contagens)) expect(typeof v).toBe('number');
    for (const texto of [String(reg!.v), r.saida, sim.saida]) {
      expect(texto).not.toContain(P);
      expect(texto).not.toMatch(/[0-9a-f]{32}_\d+/);
      expect(texto).not.toContain('relatorio-final');
      expect(texto).not.toContain(cpfFicticio(61));
      expect(texto).not.toContain('192.0.2.61');
    }
  }, 300_000);

  it('limpeza desligada na Administração: as notificações ficam, nos dois', async () => {
    for (const b of [php, node]) {
      await definirSettings(b.db, { 'cleanup.enabled': '0' });
      await b.db.execute(sql`INSERT INTO notifications (user_id, module, type, title, read_at, created_at)
        VALUES (${usuario}, 'rh', 'teste', ${`${P}aviso desligada`}, NOW(), DATE_SUB(NOW(), INTERVAL 400 DAY))`);
    }
    const linhasPhp = linhasDaLimpeza(limpezaPhp());
    const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA_NODE, ambienteNode());
    expect(r.codigo, r.saida).toBe(0);
    expect(linhasDaLimpeza(r.saida)).toEqual(linhasPhp);
    expect(linhasPhp[1]).toBe('  Notificações antigas: limpeza desligada na Administração, nada removido');
    const ePhp = await estado(php);
    expect(await estado(node)).toEqual(ePhp);
    expect(ePhp.notificacoes).toHaveLength(5);
    for (const b of [php, node]) await definirSettings(b.db, { 'cleanup.enabled': '1' });
  }, 120_000);

  it('uma coluna de arquivo que não pode ser lida suspende a varredura inteira, nos dois', async () => {
    const orfao = nomeUpload();
    arquivoNosDois(0, 'documents', orfao, 3 * 86400);
    for (const b of [php, node]) {
      await b.db.execute(sql`ALTER TABLE rh_warnings RENAME COLUMN file_path TO file_path_fora`);
    }
    try {
      const linhasPhp = linhasDaLimpeza(limpezaPhp());
      const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA_NODE, ambienteNode());
      // carga1-04 da revisão 1: a varredura suspensa não é "ok" — sai com 1
      // (a unit fica "failed") e o registro diz "falha" (o smoke-test --tarefas reprova).
      expect(r.codigo, r.saida).toBe(1);
      expect(linhasDaLimpeza(r.saida)).toEqual(linhasPhp);
      expect(linhasPhp).toContain(
        '  Arquivos órfãos: limpeza de órfãos suspensa — não foi possível ler rh_warnings.file_path; nada foi apagado',
      );
      for (const lado of ['php', 'node'] as const) {
        expect(arquivosQueSobram(lado).some((c) => c.endsWith(orfao))).toBe(true);
      }
      const [reg] = await consulta(
        node,
        sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'tarefas.rh-rotina.ultima_execucao'`,
      );
      const execucao = JSON.parse(String(reg!.v)) as { situacao: string; contagens: Record<string, unknown> };
      expect(execucao.situacao).toBe('falha');
      expect(execucao.contagens.comErro).toEqual(['orfaos']);
      expect(execucao.contagens.orfaosRemovidos).toBe(0);
    } finally {
      for (const b of [php, node]) {
        await b.db.execute(sql`ALTER TABLE rh_warnings RENAME COLUMN file_path_fora TO file_path`);
      }
    }
    // Com a coluna de volta, o órfão sai nos dois.
    const linhasPhp = linhasDaLimpeza(limpezaPhp());
    const r = await rodarComandoDasTarefas(['rh-rotina'], COPIA_NODE, ambienteNode());
    expect(linhasDaLimpeza(r.saida)).toEqual(linhasPhp);
    expect(linhasPhp).toContain('  Arquivos órfãos removidos: 1');
    expect(arquivosQueSobram('node')).toEqual(arquivosQueSobram('php'));
  }, 180_000);
});
