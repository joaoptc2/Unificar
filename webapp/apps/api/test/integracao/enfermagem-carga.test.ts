/**
 * Busca Fonada da CCIH sob carga — revisão 2 (docs/porte-enfermagem.md §17):
 *  - carga2-01: a importação decide a vez ANTES de ler o corpo (envios
 *    recusados com 409 não vão para a memória do processo);
 *  - carga2-02: a leitura do CSV cede o laço de eventos (o /me de outra
 *    sessão responde enquanto alguém reenvia o pior arquivo em laço) — e,
 *    na correção das correções, a linha de vírgulas com uma aspa no fim
 *    (que levava minutos) também é lida em tempo linear;
 *  - carga2-03: a ficha (e a lista, o painel e o relatório) com centenas de
 *    milhares de tentativas distintas lê só os agregados das regras;
 *  - seg2-01: /opcoes e /listas com teto de nomes e uma leitura por vez.
 *
 * Pelo HTTP de verdade (app.listen numa porta livre) quando o que se mede é o
 * corpo do pedido; por inject no resto. Dados fictícios com o prefixo
 * ENF5CG_ (a limpeza apaga só estes).
 */
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { asc, eq, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enfCirurgias, enfTentativas } from '@unificar/db';
import { Enfermagem, Nucleo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import {
  fichaDaCirurgia,
  tentativasAgrupadasParaTeste,
  tentativasEmBloco,
} from '../../src/modulos/enfermagem/consultas';
import { antesDe, derivar, somarDias, type TentativaRegras } from '../../src/modulos/enfermagem/regras';
import { TRAVA_IMPORTACAO } from '../../src/modulos/enfermagem/rotas';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { limparEnfermagem } from '../apoio/enfermagem';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { hojeSaoPaulo } from '../../src/nucleo/datas';
import { multipart } from '../apoio/intranet';

const E = Enfermagem;
const M = E.MENSAGENS_ENFERMAGEM;
const P = 'enf5cg_';
const PAC = 'ENF5CG_';
const SENHA = 'Senha@Forte1';
const BASE = `${API}/enfermagem`;

let amb: AmbienteTeste;
let porta = 0;
const sessoes: Record<string, Sessao> = {};

const PERFIS: Record<string, readonly string[]> = {
  importar: ['ccih.import'],
  ver: ['ccih.view'],
  listas: ['ccih.config'],
};

beforeAll(async () => {
  amb = await montarAmbiente({ modulos: MODULOS });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparEnfermagem(db, PAC);
  const hash = await gerarHashSenha(SENHA);
  for (const [nome, chaves] of Object.entries(PERFIS)) {
    const id = await criarUsuario(db, { username: `${P}${nome}`, hash });
    await conceder(db, 'user', id, 'enfermagem', chaves);
    await limparTentativas(amb.deps);
    sessoes[nome] = (await entrar(amb.app, `${P}${nome}`, SENHA)).sessao!;
  }
  await amb.app.listen({ port: 0, host: '127.0.0.1' });
  porta = (amb.app.server.address() as AddressInfo).port;
}, 60_000);

afterAll(async () => {
  const db = amb.deps.banco.db;
  await limparEnfermagem(db, PAC);
  await limparFixtures(db, P);
  await amb.encerrar();
});

/** Um pedido HTTP de verdade; a resposta conta mesmo se o envio for cortado depois dela. */
function http(
  metodo: string,
  caminho: string,
  sessao: Sessao,
  corpo?: { bytes: Buffer; headers: Record<string, string> },
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; corpo: string }> {
  return new Promise((ok, falha) => {
    let respondeu = false;
    const req = request(
      {
        host: '127.0.0.1',
        port: porta,
        method: metodo,
        path: caminho,
        headers: {
          cookie: `unificar_sessao=${sessao.cookie}`,
          'x-csrf-token': sessao.csrf,
          ...(corpo ? { ...corpo.headers, 'content-length': String(corpo.bytes.length) } : {}),
        },
      },
      (res) => {
        respondeu = true;
        const partes: Buffer[] = [];
        res.on('data', (p: Buffer) => partes.push(p));
        res.on('end', () =>
          ok({ status: res.statusCode ?? 0, headers: res.headers, corpo: Buffer.concat(partes).toString() }),
        );
        res.on('error', () =>
          ok({ status: res.statusCode ?? 0, headers: res.headers, corpo: Buffer.concat(partes).toString() }),
        );
      },
    );
    req.on('error', (e) => {
      if (!respondeu) falha(e);
    });
    req.end(corpo?.bytes);
  });
}

/** Amostras de process.memoryUsage().arrayBuffers enquanto `fazer` roda: o pico acima do começo, em MB. */
async function picoDeBuffers<T>(fazer: () => Promise<T>): Promise<{ valor: T; picoMb: number }> {
  globalThis.gc?.();
  const inicio = process.memoryUsage().arrayBuffers;
  let pico = inicio;
  const relogio = setInterval(() => {
    pico = Math.max(pico, process.memoryUsage().arrayBuffers);
  }, 5);
  try {
    const valor = await fazer();
    return { valor, picoMb: (pico - inicio) / 1024 / 1024 };
  } finally {
    clearInterval(relogio);
  }
}

// ---------------------------------------------------------------------------
// carga2-01: a vez da importação antes do corpo
// ---------------------------------------------------------------------------

describe('carga2-01: importação recusada sem ler o corpo', () => {
  /** Um envio de ~5 MiB (abaixo do teto), montado uma vez e reaproveitado por todos os pedidos. */
  const grande = (() => {
    const linhas = 'DATA,PACIENTE,MEDICO,PROCEDIMENTO\n' + '01/01/2026,P,M,X\n'.repeat(320_000);
    const bytes = Buffer.from(linhas.slice(0, E.TETO_BYTES_IMPORTACAO - 16), 'utf8');
    return multipart({}, { arquivo: { nome: 'planilha.csv', tipo: 'text/csv', bytes } });
  })();

  it('40 envios de 5 MiB ao mesmo tempo com a trava ocupada: todos 409, connection: close, e o processo não guarda os corpos', async () => {
    const outra = await amb.deps.banco.pool.getConnection();
    try {
      // A trava leva o banco no nome (Nucleo.SQL_NOME_DA_TRAVA): outra
      // instalação de teste no mesmo MariaDB não a segura; a espera cobre
      // uma importação deste banco que ainda esteja terminando.
      const [pegou] = await outra.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 60) AS ok`, [
        TRAVA_IMPORTACAO,
      ]);
      expect(Number((pegou as { ok: number | null }[])[0]?.ok)).toBe(1);
      const { valor: respostas, picoMb } = await picoDeBuffers(() =>
        Promise.all(
          Array.from({ length: 40 }, () =>
            http('POST', `${BASE}/importacao`, sessoes.importar!, {
              bytes: grande.payload,
              headers: grande.headers,
            }),
          ),
        ),
      );
      expect(respostas.map((r) => r.status)).toEqual(Array(40).fill(409));
      expect(JSON.parse(respostas[0]!.corpo)).toMatchObject({ mensagem: M.importacaoEmAndamento });
      expect(respostas.every((r) => r.headers.connection === 'close')).toBe(true);
      // Antes: cada envio recusado tinha o corpo inteiro lido para a memória
      // antes da trava — 40 × 5 MiB em Buffers ao mesmo tempo (~200 MB).
      expect(picoMb, `pico de Buffers: ${picoMb.toFixed(0)} MB`).toBeLessThan(40);
    } finally {
      await outra.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [TRAVA_IMPORTACAO]);
      outra.release();
    }
  }, 120_000);

  it('com uma importação em andamento no processo, as outras recebem 409 sem ler o corpo; a primeira termina', async () => {
    const db = amb.deps.banco.db;
    const TRAVA = 'enf5cg_carga2_01';
    await db.execute(
      sql.raw(`CREATE TRIGGER enf5cg_carga2_01 BEFORE INSERT ON enf_cirurgias FOR EACH ROW
      BEGIN IF NEW.paciente = '${PAC}PARADA' THEN DO GET_LOCK('${TRAVA}', 30); DO RELEASE_LOCK('${TRAVA}'); END IF; END`),
    );
    const segura = await amb.deps.banco.pool.getConnection();
    try {
      await segura.query('SELECT GET_LOCK(?, 0)', [TRAVA]);
      const pequena = multipart(
        {},
        {
          arquivo: {
            nome: 'p.csv',
            tipo: 'text/csv',
            bytes: Buffer.from(`DATA,PACIENTE,MEDICO,PROCEDIMENTO\n01/12/2026,${PAC}PARADA,M,X\n`),
          },
        },
      );
      const primeira = http('POST', `${BASE}/importacao`, sessoes.importar!, {
        bytes: pequena.payload,
        headers: pequena.headers,
      });
      let parada = false;
      for (let i = 0; i < 400 && !parada; i++) {
        const [l] = await segura.query(
          "SELECT COUNT(*) AS n FROM information_schema.PROCESSLIST WHERE DB = DATABASE() AND STATE = 'User lock'",
        );
        parada = Number((l as { n: number }[])[0]?.n) > 0;
        if (!parada) await new Promise((r) => setTimeout(r, 25));
      }
      expect(parada).toBe(true);
      const { valor: outras, picoMb } = await picoDeBuffers(() =>
        Promise.all(
          Array.from({ length: 20 }, () =>
            http('POST', `${BASE}/importacao`, sessoes.importar!, {
              bytes: grande.payload,
              headers: grande.headers,
            }),
          ),
        ),
      );
      expect(outras.map((r) => r.status)).toEqual(Array(20).fill(409));
      expect(picoMb, `pico de Buffers: ${picoMb.toFixed(0)} MB`).toBeLessThan(40);
      await segura.query('SELECT RELEASE_LOCK(?)', [TRAVA]);
      const r = await primeira;
      expect(r.status).toBe(200);
      expect(JSON.parse(r.corpo)).toMatchObject({ inseridos: 1 });
    } finally {
      await segura.query('SELECT RELEASE_LOCK(?)', [TRAVA]);
      segura.release();
      await db.execute(sql.raw('DROP TRIGGER IF EXISTS enf5cg_carga2_01'));
      await db.delete(enfCirurgias).where(like(enfCirurgias.paciente, `${PAC}%`));
    }
  }, 120_000);

  it('a importação normal continua: o arquivo inteiro lido, gravado e respondido', async () => {
    const pequena = multipart(
      {},
      {
        arquivo: {
          nome: 'p.csv',
          tipo: 'text/csv',
          bytes: Buffer.from(`DATA,PACIENTE,MEDICO,PROCEDIMENTO\n01/12/2026,${PAC}NORMAL,M,X\n`),
        },
      },
    );
    const r = await http('POST', `${BASE}/importacao`, sessoes.importar!, {
      bytes: pequena.payload,
      headers: pequena.headers,
    });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.corpo)).toMatchObject({ inseridos: 1, pulados: 0 });
  });
});

// ---------------------------------------------------------------------------
// carga2-02: a leitura do CSV não para o processo
// ---------------------------------------------------------------------------

describe('carga2-02: importações seguidas do pior arquivo não param as outras sessões', () => {
  /** p95 do /auth/me de outra sessão, pedido em laço até `parar` (pelo HTTP de verdade). */
  async function sondarMe(parar: () => boolean): Promise<number[]> {
    const tempos: number[] = [];
    while (!parar()) {
      const a = performance.now();
      const r = await http('GET', `${API}/auth/me`, sessoes.ver!);
      tempos.push(performance.now() - a);
      expect(r.status).toBe(200);
      await new Promise((ok) => setTimeout(ok, 5));
    }
    return tempos;
  }
  const p95 = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.95)]!;

  it('durante 10 envios seguidos de 5 MiB de aspas, o /auth/me de outra sessão continua respondendo (p95 e maior trecho parado)', async () => {
    const cab = 'DATA,PACIENTE,MEDICO,PROCEDIMENTO\n';
    const aspas = multipart(
      {},
      {
        arquivo: {
          nome: 'aspas.csv',
          tipo: 'text/csv',
          bytes: Buffer.from(cab + '"'.repeat(E.TETO_BYTES_IMPORTACAO - cab.length - 16), 'latin1'),
        },
      },
    );
    // A referência: o mesmo /me, na mesma máquina e na mesma hora, sem
    // importação (vai no resumo da falha).
    const fimDaBase = performance.now() + 2000;
    const base = await sondarMe(() => performance.now() > fimDaBase);

    const atrasos = monitorEventLoopDelay({ resolution: 5 });
    atrasos.enable();
    await new Promise((r) => setTimeout(r, 30));
    atrasos.reset();
    let enviando = true;
    const sonda = sondarMe(() => !enviando);
    const status: number[] = [];
    try {
      for (let i = 0; i < 10; i++) {
        const r = await http('POST', `${BASE}/importacao`, sessoes.importar!, {
          bytes: aspas.payload,
          headers: aspas.headers,
        });
        status.push(r.status);
        if (r.status === 200) expect(JSON.parse(r.corpo)).toMatchObject({ inseridos: 0 });
      }
    } finally {
      enviando = false;
    }
    const tempos = await sonda;
    await new Promise((r) => setTimeout(r, 20));
    atrasos.disable();
    // Um registro só (o campo entre aspas que nunca fecha) e nenhuma linha válida.
    expect(status).toEqual(Array(10).fill(200));
    const maiorTrecho = atrasos.max / 1e6;
    const resumo = `${tempos.length} pedidos, p95 ${p95(tempos).toFixed(0)} ms (sem importação: ${p95(base).toFixed(0)} ms), maior trecho parado ${maiorTrecho.toFixed(0)} ms`;
    // Antes: cada envio segurava o processo ~1,2 s inteiros lendo as aspas (o
    // /me de qualquer um esperava junto: p95 perto de 1 s, trecho de 1,2 s).
    // Agora, na máquina de testes compartilhada (4 núcleos, carga 10-17, /me
    // sem importação com p95 ~20 ms): p95 80-190 ms, trecho 50-100 ms. O teto
    // de 250 ms separa os dois (docs/porte-enfermagem.md §17, carga2-02); com
    // a máquina mais carregada (carga 20+, o /me sem importação a 45-117 ms),
    // vale 5× o p95 sem importação da mesma hora, se for maior (§18).
    expect(tempos.length, resumo).toBeGreaterThan(20);
    expect(p95(tempos), resumo).toBeLessThan(Math.max(250, 5 * p95(base)));
    expect(maiorTrecho, resumo).toBeLessThan(300);
  }, 180_000);

  /** A promessa, ou a falha `mensagem` se ela não chegar em `ms`. */
  function comPrazo<T>(promessa: Promise<T>, ms: number, mensagem: string): Promise<T> {
    let relogio: NodeJS.Timeout | undefined;
    const prazo = new Promise<never>((_, falha) => {
      relogio = setTimeout(() => falha(new Error(mensagem)), ms);
    });
    return Promise.race([promessa, prazo]).finally(() => clearTimeout(relogio));
  }

  it('correção das correções: envios de 5 MiB de vírgulas com uma aspa no fim (com e sem coluna conhecida) terminam em segundos e o /auth/me de outra sessão continua respondendo', async () => {
    // Antes: cada campo além dos guardados olhava adiante pela linha inteira —
    // 2 MB levavam 39 s (5 MiB, ~9 min) com o /me de outra sessão em p50 de
    // 576 ms, e a trava da importação presa (a de outra pessoa recebia 409).
    const arquivos = ['DATA,PACIENTE,MEDICO,PROCEDIMENTO\n', 'X,Y,Z\n'].map((cab) =>
      multipart(
        {},
        {
          arquivo: {
            nome: 'virgulas.csv',
            tipo: 'text/csv',
            bytes: Buffer.from(`${cab}${','.repeat(E.TETO_BYTES_IMPORTACAO - cab.length - 17)}"`, 'latin1'),
          },
        },
      ),
    );
    const fimDaBase = performance.now() + 2000;
    const base = await sondarMe(() => performance.now() > fimDaBase);

    const atrasos = monitorEventLoopDelay({ resolution: 5 });
    atrasos.enable();
    await new Promise((r) => setTimeout(r, 30));
    atrasos.reset();
    let enviando = true;
    const sonda = sondarMe(() => !enviando);
    const status: number[] = [];
    const duracoes: number[] = [];
    // Os dois arquivos se revezam por pelo menos 4 s (no mínimo 6 envios),
    // para o p95 do /me sair de dezenas de pedidos, e não de uma dúzia.
    const inicio = performance.now();
    try {
      while (duracoes.length < 6 || (performance.now() - inicio < 4000 && duracoes.length < 60)) {
        const arquivo = arquivos[duracoes.length % arquivos.length]!;
        const a = performance.now();
        const r = await comPrazo(
          http('POST', `${BASE}/importacao`, sessoes.importar!, {
            bytes: arquivo.payload,
            headers: arquivo.headers,
          }),
          15_000,
          'a importação de 5 MiB de vírgulas não respondeu em 15 s',
        );
        duracoes.push(performance.now() - a);
        status.push(r.status);
        if (r.status === 200) expect(JSON.parse(r.corpo)).toMatchObject({ inseridos: 0 });
      }
    } finally {
      enviando = false;
    }
    const tempos = await sonda;
    await new Promise((r) => setTimeout(r, 20));
    atrasos.disable();
    expect(status).toEqual(Array(duracoes.length).fill(200));
    const maiorTrecho = atrasos.max / 1e6;
    const resumo = `${duracoes.length} envios, o mais lento em ${Math.max(...duracoes).toFixed(0)} ms; ${tempos.length} pedidos do /me, p95 ${p95(tempos).toFixed(0)} ms (sem importação: ${p95(base).toFixed(0)} ms), maior trecho parado ${maiorTrecho.toFixed(0)} ms`;
    // Agora, na máquina compartilhada (carga 20-23): cada envio em 130-480 ms
    // (o corpo de 5 MiB incluído), p95 do /me de 115-325 ms com 42-55 ms sem
    // importação, trecho de 47-151 ms. O p95 é comparado com o da mesma
    // máquina na mesma hora (5×, nunca menos de 250 ms): com a carga das
    // outras frentes, o /me sem importação já leva o triplo do normal.
    expect(Math.max(...duracoes), resumo).toBeLessThan(5000);
    expect(p95(tempos), resumo).toBeLessThan(Math.max(250, 5 * p95(base)));
    expect(maiorTrecho, resumo).toBeLessThan(300);
  }, 180_000);
});

// ---------------------------------------------------------------------------
// carga2-03: a ficha com centenas de milhares de tentativas distintas
// ---------------------------------------------------------------------------

describe('carga2-03: tentativas para as regras pelo agregado (uma linha por cirurgia)', () => {
  /** Gerador fixo (as falhas se repetem). */
  function sorteio(semente: number) {
    let x = semente;
    return (n: number) => {
      x = (x * 1103515245 + 12345) & 0x7fffffff;
      return x % n;
    };
  }

  it('o derivado (status, alerta, retornos), o total e a data do C10 são os mesmos da lista inteira — datas estranhas e resultados com caixa incluídos', async () => {
    const db = amb.deps.banco.db;
    const sortear = sorteio(20261223);
    const hoje = hojeSaoPaulo();
    const conexao = await amb.deps.banco.pool.getConnection();
    const ids: number[] = [];
    try {
      // Datas zeradas e com mês/dia 0 só entram sem o modo estrito (legado).
      await conexao.query("SET SESSION sql_mode = ''");
      const datasCirurgia = [
        ...Array.from({ length: 12 }, (_, k) => somarDias(hoje, -10 * k)!),
        '2024-02-29',
        '0000-00-00',
        '2026-00-15',
        '2026-12-00',
      ];
      const resultados = [
        'nao_atendeu',
        'atendeu',
        'whatsapp',
        'faleceu',
        'Faleceu',
        'faleceu ',
        'recusou',
        'RECUSOU',
        'duplicado',
        'caixa',
        'x',
      ];
      for (let i = 0; i < 160; i++) {
        const data = datasCirurgia[sortear(datasCirurgia.length)]!;
        const [r] = await conexao.query(
          'INSERT INTO enf_cirurgias (data_cirurgia, medico, paciente, procedimento, protese, prazo_dias, contato60_resultado) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [
            data,
            'DR. FICTICIO',
            `${PAC}EQ${i}`,
            'ABDOMINOPLASTIA',
            sortear(2),
            30,
            sortear(6) === 0 ? 'recusou' : null,
          ],
        );
        const id = (r as { insertId: number }).insertId;
        ids.push(id);
        const marco = somarDias(data, 30);
        const n = sortear(9);
        for (let k = 0; k < n; k++) {
          const opcoes = [
            marco ?? somarDias(hoje, -sortear(60))!,
            marco ? somarDias(marco, -1 - sortear(10))! : '2025-01-01',
            marco ? somarDias(marco, 1 + sortear(10))! : '2025-06-01',
            '0000-00-00',
            '2026-00-10',
          ];
          await conexao.query(
            'INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso) VALUES (?, ?, ?, ?, ?)',
            [
              id,
              ['d30', 'd30', 'd60', 'd90'][sortear(4)],
              opcoes[sortear(opcoes.length)],
              resultados[sortear(resultados.length)],
              sortear(3) === 0 ? 1 : 0,
            ],
          );
        }
      }
    } finally {
      await conexao.query('SET SESSION sql_mode = DEFAULT');
      conexao.release();
    }
    const configuracoes: string[][] = [
      ['faleceu', 'recusou', 'duplicado'],
      [],
      ['faleceu'],
      ['recusou', 'caixa'],
    ];
    const exatas = await tentativasAgrupadasParaTeste(db, ids);
    const falhas: string[] = [];
    let comAgregado = 0;
    for (const encerram of configuracoes) {
      const mapa = await tentativasEmBloco(db, ids, encerram);
      for (const id of ids) {
        const c = (await fichaDaCirurgia(db, id))!;
        const todas: TentativaRegras[] = await db
          .select({
            fase: enfTentativas.fase,
            data: enfTentativas.data,
            resultado: enfTentativas.resultado,
            sucesso: enfTentativas.sucesso,
          })
          .from(enfTentativas)
          .where(eq(enfTentativas.cirurgiaId, id))
          .orderBy(asc(enfTentativas.data), asc(enfTentativas.id));
        const t = mapa.get(id) ?? { regras: [], total: 0 };
        if (t.total !== todas.length) falhas.push(`${id}: total ${t.total} × ${todas.length}`);
        if (JSON.stringify(t.regras) !== JSON.stringify(exatas.get(id)?.regras ?? [])) comAgregado++;
        for (const dia of [hoje, '2026-01-15', '2027-06-01']) {
          const a = derivar(c, t.regras, dia, encerram);
          const b = derivar(c, todas, dia, encerram);
          if (JSON.stringify(a) !== JSON.stringify(b))
            falhas.push(`${id} ${dia} ${encerram.join('|')}: ${JSON.stringify(a)} × ${JSON.stringify(b)}`);
        }
        // C10: a primeira data de sucesso d30 não antes do marco.
        const marco = somarDias(c.dataCirurgia, 30);
        const primeira = (lista: readonly TentativaRegras[]) =>
          lista.find((x) => x.fase === 'd30' && x.sucesso === 1 && !antesDe(String(x.data), marco))?.data ??
          '';
        if (primeira(t.regras) !== primeira(todas))
          falhas.push(`${id}: C10 ${primeira(t.regras)} × ${primeira(todas)}`);
      }
    }
    expect(falhas.slice(0, 5)).toEqual([]);
    // A maior parte saiu do agregado (as de datas estranhas voltam ao exato).
    expect(comAgregado).toBeGreaterThan(100);
  }, 180_000);

  it('a ficha de uma cirurgia com 200 000 tentativas distintas responde em menos de 1 s e com menos de 20 MB a mais', async () => {
    const db = amb.deps.banco.db;
    const hoje = hojeSaoPaulo();
    const id = (
      await db.insert(enfCirurgias).values({
        dataCirurgia: somarDias(hoje, -40)!,
        medico: 'DR. FICTICIO',
        paciente: `${PAC}MUITAS`,
        procedimento: 'ABDOMINOPLASTIA',
        protese: 0,
        prazoDias: 30,
      })
    )[0].insertId;
    // 200 000 combinações distintas de (fase, data, resultado, sucesso).
    await db.execute(
      sql.raw(`INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso)
        SELECT ${Number(id)}, ELT(1 + seq % 3, 'd30', 'd60', 'd90'), DATE_SUB('${hoje}', INTERVAL seq % 3000 DAY),
               CONCAT('r', seq), 0 FROM seq_1_to_200000`),
    );
    const pedir = () =>
      amb.app.inject({ method: 'GET', url: `${BASE}/cirurgias/${id}`, ...comSessao(sessoes.ver!) });
    await pedir(); // aquece rotas e consultas
    globalThis.gc?.();
    const inicio = process.memoryUsage();
    let pico = inicio.heapUsed + inicio.arrayBuffers;
    const amostra = setInterval(() => {
      const m = process.memoryUsage();
      pico = Math.max(pico, m.heapUsed + m.arrayBuffers);
    }, 5);
    const a = performance.now();
    const r = await pedir();
    const ms = performance.now() - a;
    clearInterval(amostra);
    const mb = (pico - inicio.heapUsed - inicio.arrayBuffers) / 1024 / 1024;
    expect(r.statusCode).toBe(200);
    const corpo = r.json<{
      totalTentativas: number;
      tentativas: unknown[];
      derivado: { status: string };
    }>();
    expect(corpo.totalTentativas).toBe(200_000);
    expect(corpo.tentativas).toHaveLength(E.TENTATIVAS_NA_FICHA);
    // ~66 667 d30 depois do marco, nenhuma com sucesso: "não localizado", como na lista inteira.
    expect(corpo.derivado.status).toBe('nao_localizado');
    // Antes: o agrupamento devolvia 200 000 linhas (~5,5 s e +115 MB).
    expect(ms, `${ms.toFixed(0)} ms`).toBeLessThan(1000);
    expect(mb, `${mb.toFixed(1)} MB`).toBeLessThan(20);
  }, 180_000);
});

// ---------------------------------------------------------------------------
// seg2-01: /opcoes e /listas com 100 000 nomes de médicos
// ---------------------------------------------------------------------------

describe('seg2-01: opções e listas com teto de nomes e uma leitura por vez', () => {
  it('100 000 nomes longos: 32 /opcoes e 32 /listas juntos respondem com até o teto, avisando o corte, sem estourar a memória nem parar o processo', async () => {
    const db = amb.deps.banco.db;
    const hoje = hojeSaoPaulo();
    // Nomes fictícios de ~150 caracteres: na lista de médicos e nas cirurgias (DISTINCT).
    const nome = (coluna: string) =>
      `CONCAT('${PAC}MEDICO ', LPAD(${coluna}, 6, '0'), ' ', REPEAT('X', 130))`;
    await db.execute(
      sql.raw(
        `INSERT INTO enf_medicos (nome, ativo, ordem) SELECT ${nome('seq')}, 1, 0 FROM seq_1_to_100000`,
      ),
    );
    await db.execute(
      sql.raw(`INSERT INTO enf_cirurgias (data_cirurgia, medico, paciente, procedimento, protese, prazo_dias)
        SELECT '${hoje}', ${nome('seq + 100000')}, '${PAC}SEG', 'ABDOMINOPLASTIA', 0, 30 FROM seq_1_to_100000`),
    );
    // Quantas leituras da lista de médicos o burst faz (umaLeituraPorVez).
    const pool = amb.deps.banco.pool as unknown as Record<
      'query' | 'execute',
      (...a: unknown[]) => Promise<unknown[]>
    >;
    const originais = { query: pool.query, execute: pool.execute };
    let leituras = 0;
    for (const n of ['query', 'execute'] as const) {
      pool[n] = async function (this: unknown, ...a: unknown[]) {
        const texto = typeof a[0] === 'string' ? a[0] : String((a[0] as { sql?: string })?.sql ?? '');
        if (/from `enf_medicos`/i.test(texto) && /select/i.test(texto) && !/count\(/i.test(texto)) leituras++;
        return originais[n].apply(this, a);
      };
    }
    const atrasos = monitorEventLoopDelay({ resolution: 5 });
    atrasos.enable();
    await new Promise((r) => setTimeout(r, 30));
    atrasos.reset();
    globalThis.gc?.();
    const inicio = process.memoryUsage();
    let pico = inicio.heapUsed + inicio.arrayBuffers;
    const amostra = setInterval(() => {
      const m = process.memoryUsage();
      pico = Math.max(pico, m.heapUsed + m.arrayBuffers);
    }, 5);
    let respostas: Awaited<ReturnType<typeof amb.app.inject>>[];
    try {
      respostas = await Promise.all([
        ...Array.from({ length: 32 }, () =>
          amb.app.inject({ method: 'GET', url: `${BASE}/opcoes`, ...comSessao(sessoes.ver!) }),
        ),
        ...Array.from({ length: 32 }, () =>
          amb.app.inject({ method: 'GET', url: `${BASE}/listas`, ...comSessao(sessoes.listas!) }),
        ),
      ]);
    } finally {
      clearInterval(amostra);
      pool.query = originais.query;
      pool.execute = originais.execute;
      await new Promise((r) => setTimeout(r, 20));
      atrasos.disable();
    }
    const mb = (pico - inicio.heapUsed - inicio.arrayBuffers) / 1024 / 1024;
    const maiorTrecho = atrasos.max / 1e6;
    expect(respostas.map((r) => r.statusCode)).toEqual(Array(64).fill(200));
    const opcoes = respostas[0]!.json<Enfermagem.OpcoesResposta>();
    expect(opcoes.medicos.length).toBeLessThanOrEqual(E.TETO_NOMES_POR_RESPOSTA);
    expect(opcoes.medicosCortados).toBe(true);
    const listas = respostas[32]!.json<Enfermagem.ListasResposta>();
    expect(listas.medicos).toHaveLength(E.TETO_NOMES_POR_RESPOSTA);
    expect(listas.totais.medicos).toBeGreaterThanOrEqual(100_000);
    const maiorCorpo = Math.max(...respostas.map((r) => r.body.length));
    const resumo = `${mb.toFixed(0)} MB a mais, maior trecho parado ${maiorTrecho.toFixed(0)} ms, maior resposta ${(maiorCorpo / 1024).toFixed(0)} KiB, ${leituras} leituras de enf_medicos`;
    // Antes: cada pedido lia, ordenava e mandava os 100 000 (dezenas de MB
    // cada; 64 juntos passavam de 1 GB e seguravam o processo por segundos).
    expect(maiorCorpo, resumo).toBeLessThan(1024 * 1024);
    expect(mb, resumo).toBeLessThan(150);
    expect(maiorTrecho, resumo).toBeLessThan(1000);
    // Uma leitura em curso e no máximo uma seguinte por rota: 64 pedidos, ≤ 4 leituras da lista.
    expect(leituras, resumo).toBeLessThanOrEqual(4);
  }, 300_000);
});
