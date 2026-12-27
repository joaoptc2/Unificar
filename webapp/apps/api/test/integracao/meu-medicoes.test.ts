/**
 * MEDIÇÕES do Meu espaço com volume realista (docs/porte-meu-espaco.md,
 * "Conferência final", §19.3) — não rodam no `pnpm test`: só com MEDIR_MEU=1.
 *
 *   MEDIR_MEU=1 MEDIR_MEU_SAIDA=<arquivo> DB_NAME=<banco de testes> \
 *     npx vitest run test/integracao/meu-medicoes.test.ts
 *
 * Tudo numa CÓPIA do banco de testes (apagada no fim), com dados fictícios
 * ("MEUMED ...", e-mails @example.com). Uma pessoa "carregada" no teto do
 * app: 20 000 compromissos num ano (o teto por pessoa, XMS36), 2 000 notas de
 * 2 KB (300 arquivadas), 5 000 tarefas (3 000 abertas), 10 000 pedidos
 * recebidos e 2 000 enviados com mensagem de 1 KB, 50 formulários com os 8
 * tipos de pergunta e 1 000 envios num deles. E 2 000 outras contas com
 * 5 000 lembretes vencendo na janela da rotina (300 de contas desativadas).
 * Mede no app novo (fastify.inject no mesmo processo) as telas da pessoa
 * carregada, os gestos que gravam, e a rotina `meu-lembretes` pelo comando
 * compilado (um aviso por compromisso, numa transação só).
 *
 * De cada medição: tempo (p50, p95, máximo), consultas ao banco por pedido,
 * pico de memória do processo durante UM pedido e o tamanho da resposta; da
 * rotina, o tempo e o pico (VmHWM) do processo do comando. O resultado sai
 * num JSON por medição (`MEDICAO {...}` e uma linha em MEDIR_MEU_SAIDA), só
 * com números.
 */
import { appendFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { CHAVE_MARCA_LEMBRETES } from '../../src/modulos/meu/lembretes';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo } from '../apoio/intranet';
import {
  apagarBanco,
  contagensDoJournal,
  copiarBanco,
  definirSettings,
  nomeDaCopia,
  rodarComandoDasTarefas,
} from '../apoio/nucleo';

const MEDIR = process.env.MEDIR_MEU === '1';
const COPIA = nomeDaCopia('med_meu');
const PRE = 'MEUMED ';
const LOGIN = 'meu8med_pessoa';
const SENHA = 'Senha@Ficticia1';
const MEUAPI = `${API}/meu`;
const N_EVENTOS = 20_000;
const N_LEMBRETES = 5_000;
const N_INATIVOS_COM_LEMBRETE = 300;

let amb: AmbienteTeste;
let sessao: Sessao;
const ids = { pessoa: 0, outra: 0, formulario: 0, formularioCheio: 0 };

function relatar(nome: string, dados: Record<string, unknown>): void {
  const linha = JSON.stringify({ medicao: nome, ...dados });
  console.log(`MEDICAO ${linha}`);
  if (process.env.MEDIR_MEU_SAIDA) appendFileSync(process.env.MEDIR_MEU_SAIDA, `${linha}\n`);
}

/** Uma sequência 0..n-1 em SQL (até 10^6), para INSERT ... SELECT em lote. */
function sequencia(n: number): string {
  const d =
    '(SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)';
  return `(SELECT s FROM (SELECT a.n + b.n * 10 + c.n * 100 + d.n * 1000 + e.n * 10000 + f.n * 100000 AS s
            FROM ${d} a, ${d} b, ${d} c, ${d} d, ${d} e, ${d} f) q WHERE s < ${n})`;
}

function percentil(valores: number[], p: number): number {
  const ord = [...valores].sort((a, b) => a - b);
  return Math.round(ord[Math.min(ord.length - 1, Math.floor((p / 100) * ord.length))]! * 10) / 10;
}
const mb = (bytes: number) => Math.round((bytes / 1048576) * 10) / 10;

let consultas = 0;
async function instalarContador(banco: Banco): Promise<void> {
  const c = await banco.pool.getConnection();
  const proto = Object.getPrototypeOf((c as unknown as { connection: object }).connection) as Record<
    string,
    unknown
  >;
  c.release();
  for (const nome of ['query', 'execute']) {
    let p = proto;
    while (p && !Object.prototype.hasOwnProperty.call(p, nome)) p = Object.getPrototypeOf(p) as typeof p;
    if (!p) throw new Error(`mysql2 sem ${nome}`);
    const original = p[nome] as (...a: unknown[]) => unknown;
    if ((original as { contado?: boolean }).contado) continue;
    const contado = function (this: unknown, ...a: unknown[]) {
      consultas++;
      return original.apply(this, a);
    };
    (contado as { contado?: boolean }).contado = true;
    p[nome] = contado;
  }
}

setFlagsFromString('--expose-gc');
const coletar = runInNewContext('gc') as () => void;

async function comPico<T>(fn: () => Promise<T>): Promise<{ r: T; picoRssMb: number; picoHeapMb: number }> {
  coletar();
  const antes = process.memoryUsage();
  let rss = antes.rss;
  let heap = antes.heapUsed;
  const t = setInterval(() => {
    const m = process.memoryUsage();
    if (m.rss > rss) rss = m.rss;
    if (m.heapUsed > heap) heap = m.heapUsed;
  }, 2);
  try {
    const r = await fn();
    const m = process.memoryUsage();
    rss = Math.max(rss, m.rss);
    heap = Math.max(heap, m.heapUsed);
    return { r, picoRssMb: mb(rss - antes.rss), picoHeapMb: mb(heap - antes.heapUsed) };
  } finally {
    clearInterval(t);
  }
}

type Metodo = 'GET' | 'POST' | 'PUT';
function node(metodo: Metodo, caminho: string, corpo?: unknown) {
  return amb.app.inject({
    method: metodo,
    url: `${MEUAPI}${caminho}`,
    ...comSessao(sessao),
    ...(corpo !== undefined ? { payload: corpo as object } : {}),
  });
}

async function medir(caminho: string, n = 20) {
  for (let i = 0; i < 2; i++) expect((await node('GET', caminho)).statusCode, caminho).toBe(200);
  const tempos: number[] = [];
  let bytes = 0;
  const c0 = consultas;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    const res = await node('GET', caminho);
    tempos.push(performance.now() - a);
    expect(res.statusCode, caminho).toBe(200);
    bytes = res.rawPayload.length;
  }
  const feitas = consultas - c0;
  const { r: unico, picoRssMb, picoHeapMb } = await comPico(() => node('GET', caminho));
  expect(unico.statusCode).toBe(200);
  return {
    pedidos: n,
    p50Ms: percentil(tempos, 50),
    p95Ms: percentil(tempos, 95),
    maxMs: percentil(tempos, 100),
    consultasPorPedido: Math.round((feitas / n) * 10) / 10,
    picoRssMb,
    picoHeapMb,
    kbResposta: Math.round(bytes / 102.4) / 10,
  };
}

/** Um pedido só (os que gravam): tempo, consultas e pico. */
async function medirUmaVez(metodo: Metodo, caminho: string, corpo?: unknown) {
  const c0 = consultas;
  const a = performance.now();
  const { r, picoRssMb, picoHeapMb } = await comPico(() => node(metodo, caminho, corpo));
  return {
    status: r.statusCode,
    ms: Math.round(performance.now() - a),
    consultas: consultas - c0,
    picoRssMb,
    picoHeapMb,
    corpo: r,
  };
}

const db = () => amb.deps.banco.db;
async function numero(consulta: string): Promise<number> {
  const r = (await db().execute(sql.raw(consulta))) as unknown as [Record<string, unknown>[]];
  return Number(Object.values(r[0][0]!)[0]);
}
const exec = (consulta: string) => db().execute(sql.raw(consulta));

/** AAAA-MM-DD de hoje no fuso de São Paulo (o relógio do módulo, MS4). */
function hojeSp(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

beforeAll(async () => {
  if (!MEDIR) return;
  copiarBanco(COPIA);
  amb = await montarAmbiente({ extra: { DB_NAME: COPIA } });
  await instalarContador(amb.deps.banco);
  await definirModuloAtivo(db(), 'meu', true);
  ids.pessoa = await criarUsuario(db(), {
    username: LOGIN,
    email: `${LOGIN}@example.com`,
    nome: `${PRE}Pessoa Carregada`,
    hash: await gerarHashSenha(SENHA),
  });
  ids.outra = await criarUsuario(db(), {
    username: 'meu8med_outra',
    email: 'meu8med_outra@example.com',
    nome: `${PRE}Outra Pessoa`,
  });
  const hoje = hojeSp();
  const p = ids.pessoa;

  // 20 000 compromissos espalhados no ano de hoje (~55 por dia), 1 em 10 de dia inteiro.
  await exec(`INSERT INTO meu_eventos (user_id, titulo, descricao, local, inicio, fim, dia_inteiro, cor)
              SELECT ${p}, CONCAT('${PRE}compromisso ', s), REPEAT('d', 500), 'Sala fictícia',
                     DATE_FORMAT('${hoje.slice(0, 4)}-01-01', '%Y-%m-%d 00:00:00') + INTERVAL (s % 365) DAY + INTERVAL (7 * 60 + (s % 600)) MINUTE,
                     DATE_FORMAT('${hoje.slice(0, 4)}-01-01', '%Y-%m-%d 00:00:00') + INTERVAL (s % 365) DAY + INTERVAL (8 * 60 + (s % 600)) MINUTE,
                     s % 10 = 0, '#0d5c8f'
                FROM ${sequencia(N_EVENTOS)} q`);
  // 2 000 notas de 2 KB (100 fixadas, 300 arquivadas).
  await exec(`INSERT INTO meu_notas (user_id, titulo, conteudo, cor, fixada, arquivada, updated_at)
              SELECT ${p}, CONCAT('${PRE}nota ', s), REPEAT('Texto fictício da nota. ', 85), IF(s % 3 = 0, '#fff3cd', NULL),
                     s < 100, s >= 1700, NOW() - INTERVAL s MINUTE
                FROM ${sequencia(2000)} q`);
  // 5 000 tarefas: 3 000 abertas ou fazendo (com prazos à volta de hoje), 2 000 concluídas.
  await exec(`INSERT INTO meu_tarefas (user_id, titulo, detalhe, prazo, prioridade, situacao, concluida_em)
              SELECT ${p}, CONCAT('${PRE}tarefa ', s), REPEAT('Detalhe fictício. ', 30),
                     IF(s % 7 = 0, NULL, DATE('${hoje}') + INTERVAL ((s % 90) - 30) DAY),
                     ELT(1 + s % 3, 'baixa', 'normal', 'alta'),
                     IF(s < 3000, IF(s % 5 = 0, 'fazendo', 'aberta'), 'concluida'),
                     IF(s < 3000, NULL, NOW() - INTERVAL s MINUTE)
                FROM ${sequencia(5000)} q`);
  // 10 000 pedidos recebidos (2 000 pendentes) e 2 000 enviados, com mensagem de 1 KB.
  await exec(`INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, mensagem, prioridade, prazo, situacao, resposta, created_at)
              SELECT ${ids.outra}, ${p}, CONCAT('${PRE}pedido recebido ', s), REPEAT('Mensagem fictícia. ', 55),
                     'normal', DATE('${hoje}') + INTERVAL (s % 20) DAY,
                     IF(s < 2000, 'pendente', ELT(1 + s % 4, 'aceita', 'recusada', 'concluida', 'cancelada')),
                     IF(s < 2000, NULL, 'Resposta fictícia.'), NOW() - INTERVAL s MINUTE
                FROM ${sequencia(10000)} q`);
  await exec(`INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, mensagem, prioridade, situacao, created_at)
              SELECT ${p}, ${ids.outra}, CONCAT('${PRE}pedido enviado ', s), REPEAT('Mensagem fictícia. ', 55),
                     'alta', IF(s % 2 = 0, 'pendente', 'aceita'), NOW() - INTERVAL s MINUTE
                FROM ${sequencia(2000)} q`);
  // 50 formulários da pessoa, com os 8 tipos de pergunta; um da outra pessoa para preencher.
  await exec(`INSERT INTO meu_formularios (user_id, titulo, descricao, ativo)
              SELECT ${p}, CONCAT('${PRE}formulário ', s), 'Descrição fictícia.', 1 FROM ${sequencia(50)} q`);
  await exec(`INSERT INTO meu_formularios (user_id, titulo, descricao, ativo)
              VALUES (${ids.outra}, '${PRE}formulário da outra', 'Descrição fictícia.', 1)`);
  ids.formulario = await numero(`SELECT MIN(id) FROM meu_formularios WHERE user_id = ${p}`);
  ids.formularioCheio = await numero(`SELECT id FROM meu_formularios WHERE user_id = ${ids.outra}`);
  await exec(`INSERT INTO meu_formulario_campos (formulario_id, rotulo, tipo, opcoes, obrigatorio, ordem)
              SELECT f.id, CONCAT('Pergunta ', t.n), t.tipo, IF(t.tipo IN ('choice', 'multiple'), 'Um\nDois\nTrês', NULL), t.n = 1, t.n
                FROM meu_formularios f
                JOIN (SELECT 1 n, 'text' tipo UNION ALL SELECT 2, 'textarea' UNION ALL SELECT 3, 'choice'
                      UNION ALL SELECT 4, 'multiple' UNION ALL SELECT 5, 'yes_no' UNION ALL SELECT 6, 'number'
                      UNION ALL SELECT 7, 'date' UNION ALL SELECT 8, 'rating') t
               WHERE f.titulo LIKE '${PRE}%'`);
  // 1 000 envios (pedidos com respostas) para um formulário da pessoa.
  await exec(`INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, formulario_id, titulo, mensagem, situacao)
              SELECT ${ids.outra}, ${p}, ${ids.formulario}, CONCAT('${PRE}envio ', s), 'Fictício.', 'pendente'
                FROM ${sequencia(1000)} q`);

  // A rotina: 2 000 outras contas (300 desativadas) com 5 000 lembretes vencendo
  // nas últimas 2 horas; a marca d'água fica 3 horas atrás.
  const hash = await gerarHashSenha('Fict@2026senha');
  await exec(`INSERT INTO users (name, username, email, password_hash, active, force_password_change)
              SELECT CONCAT('${PRE}conta ', s), CONCAT('meu8med_', s), CONCAT('meu8med', s, '@example.com'),
                     '${hash}', s >= ${N_INATIVOS_COM_LEMBRETE}, 0
                FROM ${sequencia(2000)} q`);
  await exec(`INSERT INTO meu_eventos (user_id, titulo, local, inicio, fim, dia_inteiro, lembrete_min, lembrete_em)
              SELECT u.id, CONCAT('${PRE}lembrete ', k.s), 'Sala fictícia',
                     (UTC_TIMESTAMP() - INTERVAL 3 HOUR) + INTERVAL 30 MINUTE - INTERVAL (k.s % 110) MINUTE,
                     (UTC_TIMESTAMP() - INTERVAL 3 HOUR) + INTERVAL 90 MINUTE - INTERVAL (k.s % 110) MINUTE,
                     0, 30,
                     (UTC_TIMESTAMP() - INTERVAL 3 HOUR) - INTERVAL (k.s % 110) MINUTE
                FROM ${sequencia(N_LEMBRETES)} k
                JOIN (SELECT id, ROW_NUMBER() OVER (ORDER BY id) - 1 AS n FROM users WHERE username LIKE 'meu8med\\_%' AND username <> '${LOGIN}' AND username <> 'meu8med_outra') u
                  ON u.n = k.s % 2000`);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, LOGIN, SENHA)).sessao!;
}, 1_200_000);

afterAll(async () => {
  if (!MEDIR) return;
  await amb?.encerrar();
  apagarBanco(COPIA);
});

describe.runIf(MEDIR)('medições do Meu espaço', () => {
  it('volume', async () => {
    relatar('volume', {
      compromissosDaPessoa: await numero(`SELECT COUNT(*) FROM meu_eventos WHERE user_id = ${ids.pessoa}`),
      notas: await numero(`SELECT COUNT(*) FROM meu_notas WHERE user_id = ${ids.pessoa}`),
      tarefas: await numero(`SELECT COUNT(*) FROM meu_tarefas WHERE user_id = ${ids.pessoa}`),
      pedidosRecebidos: await numero(
        `SELECT COUNT(*) FROM meu_solicitacoes WHERE destinatario_id = ${ids.pessoa}`,
      ),
      pedidosEnviados: await numero(
        `SELECT COUNT(*) FROM meu_solicitacoes WHERE remetente_id = ${ids.pessoa}`,
      ),
      formularios: await numero(`SELECT COUNT(*) FROM meu_formularios WHERE user_id = ${ids.pessoa}`),
      lembretesNaJanela: await numero(`SELECT COUNT(*) FROM meu_eventos WHERE lembrete_em IS NOT NULL`),
    });
  });

  it('telas da pessoa carregada', async () => {
    const hoje = hojeSp();
    const telas: [string, string, number?][] = [
      ['hoje', '/hoje'],
      ['agenda.mes', `/agenda?vista=mes&ref=${hoje}`],
      ['agenda.semana', `/agenda?vista=semana&ref=${hoje}`],
      ['agenda.ano', `/agenda?vista=ano&ref=${hoje}`, 10],
      ['notas', '/notas'],
      ['notas.arquivadas', '/notas?arquivadas=1'],
      ['tarefas', '/tarefas'],
      ['solicitacoes.recebidas', '/solicitacoes?aba=recebidas'],
      ['solicitacoes.recebidasTodas', '/solicitacoes?aba=recebidas&todas=1'],
      ['solicitacoes.ultimaPagina', '/solicitacoes?aba=recebidas&todas=1&pagina=50'],
      ['solicitacoes.enviadas', '/solicitacoes?aba=enviadas&todas=1'],
      ['formularios', '/formularios'],
      ['formularios.edicao', `/formularios/${ids.formulario}`],
      ['formularios.paraResponder', `/formularios/${ids.formularioCheio}/responder`],
      ['pessoas.busca', `/pessoas?q=${encodeURIComponent('MEUMED conta 1')}`],
    ];
    for (const [nome, caminho, n] of telas) relatar(`node.${nome}`, await medir(caminho, n ?? 20));
  });

  it('gestos que gravam', async () => {
    const hoje = hojeSp();
    const gestos: [string, Metodo, string, unknown][] = [
      [
        'agenda.criarNoTeto',
        'POST',
        '/agenda/eventos',
        { titulo: `${PRE}novo`, dia: hoje, hora_inicio: '09:00', hora_fim: '10:00', lembrete_min: '30' },
      ],
      ['notas.criar', 'POST', '/notas', { titulo: `${PRE}nova nota`, conteudo: 'Texto fictício.', cor: '' }],
      ['tarefas.criar', 'POST', '/tarefas', { titulo: `${PRE}nova tarefa`, detalhe: '', prazo: hoje }],
      [
        'solicitacoes.pedir',
        'POST',
        '/solicitacoes',
        {
          destinatario_id: String(ids.outra),
          titulo: `${PRE}novo pedido`,
          mensagem: 'Fictício.',
          prioridade: 'normal',
        },
      ],
    ];
    for (const [nome, metodo, caminho, corpo] of gestos) {
      const m = await medirUmaVez(metodo, caminho, corpo);
      relatar(`node.${nome}`, {
        status: m.status,
        ms: m.ms,
        consultas: m.consultas,
        picoRssMb: m.picoRssMb,
        picoHeapMb: m.picoHeapMb,
      });
      // O 20 001º compromisso esbarra no teto por pessoa (XMS36): 422, sem gravar.
      if (nome === 'agenda.criarNoTeto') expect(m.status, m.corpo.body).toBe(422);
      else expect(m.status, m.corpo.body).toBeLessThan(300);
    }
    const form = (await node('GET', `/formularios/${ids.formularioCheio}/responder`)).json<{
      campos: { id: number; tipo: string }[];
    }>();
    const campo = Object.fromEntries(
      form.campos.map((c) => [
        String(c.id),
        c.tipo === 'multiple'
          ? ['Um']
          : c.tipo === 'choice'
            ? 'Dois'
            : c.tipo === 'yes_no'
              ? 'sim'
              : c.tipo === 'number' || c.tipo === 'rating'
                ? '3'
                : c.tipo === 'date'
                  ? hoje
                  : 'Resposta fictícia',
      ]),
    );
    const envio = await medirUmaVez('POST', `/formularios/${ids.formularioCheio}/envios`, {
      titulo: `${PRE}envio medido`,
      mensagem: '',
      campo,
    });
    relatar('node.formularios.enviar', {
      status: envio.status,
      ms: envio.ms,
      consultas: envio.consultas,
      picoRssMb: envio.picoRssMb,
      picoHeapMb: envio.picoHeapMb,
    });
    expect(envio.status, envio.corpo.body).toBeLessThan(300);
  });

  it('rotina: meu-lembretes pelo comando compilado (um aviso por compromisso)', async () => {
    const tres = new Date(Date.now() - 3 * 3_600_000);
    const marca = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(tres);
    await definirSettings(db(), {
      [Nucleo.CHAVE_EXECUTOR]: Nucleo.EXECUTOR_NODE,
      [CHAVE_MARCA_LEMBRETES]: marca,
    });
    const compilado = existsSync(resolve(import.meta.dirname, '../../dist/tarefas.js'));
    const avisosAntes = await numero(`SELECT COUNT(*) FROM notifications WHERE module = 'meu'`);
    const r = await rodarComandoDasTarefas(['meu-lembretes'], COPIA, {}, { compilado });
    expect(r.codigo, r.saida).toBe(0);
    const { avisos = -1, compromissos = -1 } = contagensDoJournal(r.saida.split('\n'), 'meu-lembretes');
    const gravados = (await numero(`SELECT COUNT(*) FROM notifications WHERE module = 'meu'`)) - avisosAntes;
    relatar('node.rotina', {
      compilado,
      ms: Math.round(r.ms),
      picoMb: compilado ? Math.round((r.picoKiB / 1024) * 10) / 10 : null,
      compromissos,
      avisos,
      gravados,
    });
    // Saída só com números (decisão de 23/12); conta desativada não recebe.
    expect(r.saida).not.toMatch(/MEUMED|@example\.com|Sala fictícia/);
    expect(compromissos).toBe(N_LEMBRETES);
    expect(avisos).toBe(gravados);
    expect(avisos).toBeLessThan(N_LEMBRETES);
    // A segunda rodada não repete nada.
    const deNovo = await rodarComandoDasTarefas(['meu-lembretes'], COPIA, {}, { compilado });
    expect(contagensDoJournal(deNovo.saida.split('\n'), 'meu-lembretes').avisos).toBe(0);
  });
});
