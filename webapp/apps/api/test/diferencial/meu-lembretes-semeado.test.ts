/**
 * Diferencial da tarefa `meu-lembretes` contra o cron do PHP num banco
 * SEMEADO pelo scripts/ambiente-testes.php (docs/porte-meu-espaco.md §7.2 e
 * §16.2, etapa Integrar; MS32, MS33, DMS1, XMS15, PDMS7; plano §7.1 e §8.5).
 *
 * O PHP grava o lembrete do compromisso (`lembrete_min` e `lembrete_em`,
 * agenda.php:45-47) e nenhuma rotina o lê: o módulo não tem `cron` no
 * manifesto. O app dispara o lembrete como aviso no sino (XMS15). Por cima do
 * banco semeado, os compromissos são criados PELO PHP, com o gesto da pessoa
 * (o formulário da agenda no `php -S`, com as contas fictícias do ambiente):
 * o `lembrete_em` que a tarefa do Node lê é o que o PHP calculou. Depois,
 * cópias do mesmo banco:
 *
 *  - PHP × Node: o `php cron.php --module=meu` não faz nada; o `php cron.php`
 *    completo (todos os módulos) não mexe em meu_* nem grava aviso do módulo;
 *    a tarefa do Node, com o executor do Node, grava um aviso para cada
 *    lembrete vencido na janela (marca d'água, agora] — só das contas ativas,
 *    com o corte U6 no título, a hora e o local na mensagem e o link antigo
 *    da semana —, não muda meu_* nem a fila de e-mail, e repetida não avisa
 *    de novo. Saída e registro só com contagens (decisão de 23/12).
 *  - Executor trocado no meio (§8.5): com o executor PHP a tarefa não faz
 *    nada; o cron do PHP também não; na troca (sem marca d'água, como estará
 *    a produção no dia D) a tarefa olha só os últimos 5 minutos — nenhum
 *    lembrete antigo sai atrasado — e avisa uma vez o que venceu neles;
 *    repetida, e com um cron do PHP esquecido ligado, nenhum aviso em dobro.
 *
 * Dados fictícios (prefixo meu8ls_), só nas cópias; pastas de rascunho do
 * sistema, apagadas no fim.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { agoraSaoPaulo } from '../../src/nucleo/datas';
import { CHAVE_MARCA_LEMBRETES } from '../../src/modulos/meu/lembretes';
import {
  apagarBanco,
  bancoDaCopia,
  contagensDoJournal,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';
import { ClientePhp, CONFIG_PHP, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'meu8ls_';
const SENHA = 'Teste@2026';
const SEMEADO = nomeDaCopia('meu8_sem');
const COPIA_PHP = nomeDaCopia('meu8_sem_php');
const COPIA_NODE = nomeDaCopia('meu8_sem_node');
const COPIA_TROCA = nomeDaCopia('meu8_sem_troca');
const BANCOS = [SEMEADO, COPIA_PHP, COPIA_NODE, COPIA_TROCA];
const TABELAS_MEU = [
  'meu_eventos',
  'meu_notas',
  'meu_tarefas',
  'meu_solicitacoes',
  'meu_formularios',
  'meu_formulario_campos',
  'meu_formulario_respostas',
  'meu_email_contas',
  'ia_uso',
] as const;

let pasta = '';
let configPhp = '';
let sendmail = '';
const abertos: Banco[] = [];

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

/** "AAAA-MM-DD HH:MM:SS" do relógio de parede + n minutos (sem fuso). */
function somarMinutos(dataHora: string, n: number): string {
  const t = new Date(`${dataHora.replace(' ', 'T')}Z`);
  t.setUTCMinutes(t.getUTCMinutes() + n);
  return t.toISOString().slice(0, 19).replace('T', ' ');
}

// ---------------------------------------------------------------------------
// Os compromissos, criados pelo formulário da agenda do PHP
// ---------------------------------------------------------------------------

interface Compromisso {
  rotulo: string;
  conta: 'teste.rh' | 'teste.qualidade' | 'teste.enfermagem';
  titulo: string;
  local: string;
  /** Minutos a partir de agora (relógio de São Paulo) para o início. */
  inicioEmMin: number;
  lembreteMin: 0 | 10 | 30 | 60 | 1440;
  /** O aviso que a tarefa do Node grava na janela da primeira comparação. */
  avisa: boolean;
  /** Entra na janela (mesmo sem aviso: a conta desativada). */
  naJanela: boolean;
}

const TITULO_LONGO = `${P}${'Plantão da emergência com passagem de caso '.repeat(5)}`.slice(0, 200);
const COMPROMISSOS: Compromisso[] = [
  // lembrete_em ≈ agora − 40 min: vence na janela (marca = agora − 2 h).
  {
    rotulo: 'A',
    conta: 'teste.rh',
    titulo: `${P}Consulta A`,
    local: `${P}Sala 3`,
    inicioEmMin: 20,
    lembreteMin: 60,
    avisa: true,
    naJanela: true,
  },
  // Título de 200 caracteres: "Lembrete: " + 200 passa do corte U6 (189 + "…").
  {
    rotulo: 'B',
    conta: 'teste.rh',
    titulo: TITULO_LONGO,
    local: '',
    inicioEmMin: 15,
    lembreteMin: 30,
    avisa: true,
    naJanela: true,
  },
  // lembrete_em no futuro: ainda não.
  {
    rotulo: 'C',
    conta: 'teste.rh',
    titulo: `${P}Reunião C`,
    local: `${P}Auditório`,
    inicioEmMin: 180,
    lembreteMin: 30,
    avisa: false,
    naJanela: false,
  },
  // Sem lembrete: lembrete_em NULL.
  {
    rotulo: 'D',
    conta: 'teste.rh',
    titulo: `${P}Sem lembrete D`,
    local: '',
    inicioEmMin: 25,
    lembreteMin: 0,
    avisa: false,
    naJanela: false,
  },
  // Lembrete antes da marca d'água (já tratado numa rodada anterior).
  {
    rotulo: 'E',
    conta: 'teste.rh',
    titulo: `${P}Antigo E`,
    local: '',
    inicioEmMin: -150,
    lembreteMin: 10,
    avisa: false,
    naJanela: false,
  },
  // 24 horas antes: lembrete_em ≈ agora − 30 min.
  {
    rotulo: 'F',
    conta: 'teste.rh',
    titulo: `${P}Plantão F`,
    local: '',
    inicioEmMin: 24 * 60 - 30,
    lembreteMin: 1440,
    avisa: true,
    naJanela: true,
  },
  // Outra pessoa: lembrete_em ≈ agora − 10 min.
  {
    rotulo: 'G',
    conta: 'teste.qualidade',
    titulo: `${P}Auditoria G`,
    local: `${P}Qualidade`,
    inicioEmMin: 20,
    lembreteMin: 30,
    avisa: true,
    naJanela: true,
  },
  // Conta desativada depois de criar: entra na janela e não recebe.
  {
    rotulo: 'H',
    conta: 'teste.enfermagem',
    titulo: `${P}Passagem H`,
    local: '',
    inicioEmMin: 20,
    lembreteMin: 30,
    avisa: false,
    naJanela: true,
  },
];
/** O que cada rótulo virou no banco: id, dono, início e lembrete_em (gravados pelo PHP). */
const gravados = new Map<string, { id: number; user: number; inicio: string; lembreteEm: string | null }>();
/** A hora em que os compromissos foram criados (relógio de São Paulo). */
let criadosEm = '';

async function criarCompromissosPeloPhp(semeado: Banco): Promise<void> {
  const servidor = await ServidorPhp.iniciar(SEMEADO, {}, { sessoesProprias: true });
  try {
    const clientes = new Map<string, ClientePhp>();
    for (const c of COMPROMISSOS) {
      let cli = clientes.get(c.conta);
      if (!cli) {
        cli = new ClientePhp(servidor.url);
        await cli.entrar(c.conta, SENHA);
        clientes.set(c.conta, cli);
      }
      criadosEm = agoraSaoPaulo(new Date());
      const inicio = somarMinutos(criadosEm, c.inicioEmMin);
      const r = await cli.postar('index.php?m=meu&page=agenda', {
        op: 'criar',
        titulo: c.titulo,
        dia: inicio.slice(0, 10),
        hora_inicio: inicio.slice(11, 16),
        hora_fim: somarMinutos(inicio, 60).slice(11, 16),
        local: c.local,
        descricao: `${P}descrição fictícia`,
        cor: '#0d6efd',
        lembrete_min: String(c.lembreteMin),
      });
      expect(
        r.avisos.map((a) => a.texto),
        `compromisso ${c.rotulo}`,
      ).toContain('Compromisso criado.');
      const [l] = await linhas<{ id: number; user_id: number; inicio: string; lembrete_em: string | null }>(
        semeado,
        sql`SELECT e.id, e.user_id, DATE_FORMAT(e.inicio, '%Y-%m-%d %H:%i:%s') AS inicio,
                   DATE_FORMAT(e.lembrete_em, '%Y-%m-%d %H:%i:%s') AS lembrete_em
              FROM meu_eventos e JOIN users u ON u.id = e.user_id
             WHERE u.username = ${c.conta} AND e.titulo = ${c.titulo}`,
      );
      expect(l, `compromisso ${c.rotulo} gravado`).toBeDefined();
      gravados.set(c.rotulo, {
        id: Number(l!.id),
        user: Number(l!.user_id),
        inicio: l!.inicio,
        lembreteEm: l!.lembrete_em,
      });
    }
  } finally {
    await servidor.parar();
  }
}

// ---------------------------------------------------------------------------
// PHP: o cron (o do módulo e o completo), com o mail() num sendmail de teste
// ---------------------------------------------------------------------------

function cronPhp(banco: string, modulo?: string): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    ['-d', `sendmail_path=${sendmail}`, join(RAIZ, 'cron.php'), ...(modulo ? [`--module=${modulo}`] : [])],
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_CONFIG: configPhp, UNIFICAR_DB_NAME: banco },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
}

function esvaziarCaixa(): number {
  const nomes = readdirSync(join(pasta, 'caixa'));
  for (const n of nomes) rmSync(join(pasta, 'caixa', n));
  return nomes.length;
}

// ---------------------------------------------------------------------------
// Retratos
// ---------------------------------------------------------------------------

async function retratoDoMeu(b: Banco): Promise<string> {
  const partes: string[] = [];
  for (const t of TABELAS_MEU)
    partes.push(`${t}:${JSON.stringify(await linhas(b, `SELECT * FROM \`${t}\` ORDER BY 1`))}`);
  return partes.join('\n');
}

const retratoDaFila = async (b: Banco) =>
  JSON.stringify(await linhas(b, 'SELECT * FROM mail_queue ORDER BY id'));

interface Aviso {
  u: number;
  ty: string;
  ti: string;
  me: string | null;
  li: string;
}
const avisosDoMeu = async (b: Banco): Promise<Aviso[]> =>
  (
    await linhas<Aviso>(
      b,
      "SELECT user_id AS u, type AS ty, title AS ti, message AS me, link AS li FROM notifications WHERE module = 'meu' ORDER BY id",
    )
  ).map((a) => ({ ...a, u: Number(a.u) }));

const marcaDe = async (b: Banco) =>
  (
    await linhas<{ v: string }>(
      b,
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${CHAVE_MARCA_LEMBRETES}`,
    )
  )[0]?.v;

/** O aviso que a tarefa grava para o compromisso (MS33, com o corte U6 do núcleo). */
function avisoEsperado(c: Compromisso): Aviso {
  const g = gravados.get(c.rotulo)!;
  const titulo = `Lembrete: ${c.titulo}`;
  const cortado = Array.from(titulo).length > 190 ? `${Array.from(titulo).slice(0, 189).join('')}…` : titulo;
  const hora = g.inicio.slice(11, 16);
  return {
    u: g.user,
    ty: 'lembrete',
    ti: cortado,
    me: c.local === '' ? hora : `${hora} · ${c.local}`,
    li: `index.php?m=meu&page=agenda&vista=semana&ref=${g.inicio.slice(0, 10)}`,
  };
}

function semDadoPessoal(texto: string): void {
  expect(texto).not.toContain(P);
  expect(texto).not.toMatch(/Teste (RH|Qualidade|Enfermagem)|@example\.com|teste\.(rh|qualidade|enfermagem)/);
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'meu-lembretes-semeado-'));
  mkdirSync(join(pasta, 'php', 'logs'), { recursive: true });
  mkdirSync(join(pasta, 'caixa'));
  sendmail = join(pasta, 'sendmail.sh');
  writeFileSync(sendmail, `#!/bin/sh\ncat > "${join(pasta, 'caixa')}/$(date +%s%N)-$$.eml"\n`);
  chmodSync(sendmail, 0o755);
  configPhp = join(pasta, 'config.php');
  // As travas, os logs e os backups do cron.php ficam na pasta do teste, nunca no storage/ do repositório.
  writeFileSync(
    configPhp,
    `<?php\n$c = require ${JSON.stringify(CONFIG_PHP)};\n$c['paths']['storage'] = ${JSON.stringify(join(pasta, 'php'))};\n$c['backup']['path'] = ${JSON.stringify(join(pasta, 'php', 'backups'))};\nreturn $c;\n`,
  );

  apagarBanco(SEMEADO);
  execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/ambiente-testes.php'), SEMEADO], {
    cwd: RAIZ,
    stdio: 'ignore',
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
  const s = abrir(SEMEADO);
  await criarCompromissosPeloPhp(s);
  // A conta da enfermagem é desativada depois de criar o compromisso.
  await s.db.execute(sql`UPDATE users SET active = 0 WHERE username = 'teste.enfermagem'`);
  // A marca d'água de uma rodada anterior, duas horas atrás.
  await definirSettings(s.db, { [CHAVE_MARCA_LEMBRETES]: somarMinutos(criadosEm, -120) });
  for (const c of [COPIA_PHP, COPIA_NODE, COPIA_TROCA]) copiarBanco(c, SEMEADO);
}, 600_000);

afterAll(async () => {
  for (const b of abertos) await b.encerrar();
  for (const b of BANCOS) apagarBanco(b);
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

describe('lembretes da agenda no banco do ambiente de testes: PHP × Node', () => {
  it('o PHP gravou lembrete_em = início − minutos (o que a tarefa lê) e nenhuma rotina dele o usa', async () => {
    for (const c of COMPROMISSOS) {
      const g = gravados.get(c.rotulo)!;
      expect(g.lembreteEm, c.rotulo).toBe(
        c.lembreteMin === 0 ? null : somarMinutos(g.inicio, -c.lembreteMin),
      );
    }
    const php = abrir(COPIA_PHP);
    const meuAntes = await retratoDoMeu(php);
    const filaAntes = await retratoDaFila(php);
    const avisosAntes = await avisosDoMeu(php);
    // O cron do módulo: o manifesto não tem 'cron' (PDMS7).
    const saidaModulo = cronPhp(COPIA_PHP, 'meu');
    expect(saidaModulo).not.toMatch(/\[meu\]/);
    expect(await retratoDoMeu(php)).toBe(meuAntes);
    expect(await retratoDaFila(php)).toBe(filaAntes);
    expect(await avisosDoMeu(php)).toEqual(avisosAntes);
    // O cron completo (todos os módulos): nenhum mexe em meu_* nem avisa pelo Meu espaço.
    cronPhp(COPIA_PHP);
    esvaziarCaixa();
    expect(await retratoDoMeu(php)).toBe(meuAntes);
    expect(await avisosDoMeu(php)).toEqual(avisosAntes);
  }, 300_000);

  it('a tarefa do Node avisa cada lembrete vencido na janela uma vez, só às contas ativas; nada mais muda', async () => {
    const semeado = abrir(SEMEADO);
    const node = abrir(COPIA_NODE);
    await definirSettings(node.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    const meuAntes = await retratoDoMeu(node);
    const filaAntes = await retratoDaFila(node);
    expect(meuAntes).toBe(await retratoDoMeu(semeado));
    const avisosAntes = await avisosDoMeu(node);

    const r = await rodarComandoDasTarefas(['meu-lembretes'], COPIA_NODE);
    expect(r.codigo, r.saida).toBe(0);
    const contagens = contagensDoJournal(r.saida.split('\n'), 'meu-lembretes');
    const esperados = COMPROMISSOS.filter((c) => c.avisa);
    expect(contagens).toMatchObject({
      avisos: esperados.length,
      compromissos: COMPROMISSOS.filter((c) => c.naJanela).length,
    });
    const novos = (await avisosDoMeu(node)).slice(avisosAntes.length);
    const ordem = (a: Aviso, b: Aviso) => a.li.localeCompare(b.li) || a.ti.localeCompare(b.ti);
    expect([...novos].sort(ordem)).toEqual(esperados.map(avisoEsperado).sort(ordem));
    expect(novos.find((a) => a.ti.startsWith('Lembrete: ' + TITULO_LONGO.slice(0, 20)))!.ti).toMatch(/…$/);
    // A conta desativada não recebe; meu_* e a fila não mudam; a marca anda até agora.
    expect(novos.some((a) => a.u === gravados.get('H')!.user)).toBe(false);
    expect(await retratoDoMeu(node)).toBe(meuAntes);
    expect(await retratoDaFila(node)).toBe(filaAntes);
    expect((await marcaDe(node))! >= criadosEm.slice(0, 16)).toBe(true);

    // Repetida em seguida: nenhum aviso de novo.
    const r2 = await rodarComandoDasTarefas(['meu-lembretes'], COPIA_NODE);
    expect(r2.codigo, r2.saida).toBe(0);
    expect(contagensDoJournal(r2.saida.split('\n'), 'meu-lembretes')).toMatchObject({ avisos: 0 });
    expect((await avisosDoMeu(node)).length).toBe(avisosAntes.length + esperados.length);

    // Saída e registro só com contagens (decisão de 23/12).
    const [reg] = await linhas<{ v: string }>(
      node,
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('meu-lembretes')}`,
    );
    for (const texto of [r.saida, r2.saida, reg!.v]) semDadoPessoal(texto);
  }, 300_000);
});

describe('executor trocado no meio (§8.5): nenhum lembrete em dobro nem atrasado', () => {
  it('PHP → nada; troca sem marca d’água → só os últimos 5 minutos, uma vez; cron do PHP esquecido → nada', async () => {
    const t = abrir(COPIA_TROCA);
    // Como na produção no dia D: o PHP nunca gravou a marca d'água.
    await definirSettings(t.db, { [CHAVE_MARCA_LEMBRETES]: null });
    const meuAntes = await retratoDoMeu(t);
    const avisos0 = (await avisosDoMeu(t)).length;

    // 1. Executor PHP (o do banco semeado): a tarefa do Node não toca em nada.
    const r0 = await rodarComandoDasTarefas(['meu-lembretes'], COPIA_TROCA);
    expect(r0.codigo, r0.saida).toBe(0);
    expect(r0.saida).toContain(Nucleo.MENSAGENS_NUCLEO.executorEhPhp);
    expect((await avisosDoMeu(t)).length).toBe(avisos0);
    expect(await marcaDe(t)).toBeUndefined();
    // 2. O cron do PHP (completo) também não avisa nada.
    cronPhp(COPIA_TROCA);
    esvaziarCaixa();
    expect((await avisosDoMeu(t)).length).toBe(avisos0);

    // 3. Um compromisso cujo lembrete vence agora, gravado como o PHP grava (início − 10 min).
    const agora = agoraSaoPaulo(new Date());
    const inicio = `${somarMinutos(agora, 9).slice(0, 16)}:00`;
    const lembreteEm = somarMinutos(inicio, -10);
    const [linhaRh] = await linhas<{ id: number }>(t, "SELECT id FROM users WHERE username = 'teste.rh'");
    const rh = linhaRh!.id;
    await t.db.execute(sql`
      INSERT INTO meu_eventos (user_id, titulo, local, inicio, fim, dia_inteiro, lembrete_min, lembrete_em)
      VALUES (${rh}, ${`${P}Vence agora`}, NULL, ${inicio}, ${somarMinutos(inicio, 60)}, 0, 10, ${lembreteEm})`);

    // 4. A troca (unificar-executor node): a primeira rodada olha só os últimos
    //    5 minutos — A, B, F e G (vencidos antes da troca) não saem atrasados.
    await definirSettings(t.db, { [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE });
    for (let vez = 1; vez <= 2; vez++) {
      const r = await rodarComandoDasTarefas(['meu-lembretes'], COPIA_TROCA);
      expect(r.codigo, r.saida).toBe(0);
      expect(contagensDoJournal(r.saida.split('\n'), 'meu-lembretes'), `rodada ${vez}`).toMatchObject({
        avisos: vez === 1 ? 1 : 0,
      });
      semDadoPessoal(r.saida);
    }
    // 5. Um cron do PHP esquecido ligado depois da troca: nada também.
    cronPhp(COPIA_TROCA);
    esvaziarCaixa();
    const avisos = (await avisosDoMeu(t)).slice(avisos0);
    expect(avisos).toEqual([
      {
        u: Number(rh),
        ty: 'lembrete',
        ti: `Lembrete: ${P}Vence agora`,
        me: inicio.slice(11, 16),
        li: `index.php?m=meu&page=agenda&vista=semana&ref=${inicio.slice(0, 10)}`,
      },
    ]);
    // A tarefa não muda meu_* (só o compromisso que o teste inseriu é novo).
    const depois = await retratoDoMeu(t);
    expect(depois.split('\n').filter((l) => !l.startsWith('meu_eventos:'))).toEqual(
      meuAntes.split('\n').filter((l) => !l.startsWith('meu_eventos:')),
    );
  }, 300_000);
});
