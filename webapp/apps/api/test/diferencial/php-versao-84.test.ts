/**
 * Regressões da rodada do PHP 8.4 (a versão da produção; o ambiente local tem
 * o 8.3) — docs/correcoes-php84.md. Cada caso espera o resultado CERTO, o
 * mesmo nas duas versões: rode com o php do PATH e com PHP_BIN apontando um
 * PHP 8.4. Os itens 3, 8 e 9 falham no código antigo com qualquer PHP; o
 * item 1 só falhava no 8.3 (o 8.4 já subtraía) e o 2 só no 8.4 (o round()
 * do 8.3 já dava o resultado esperado).
 *
 *  1. Vaccine::addDays e enf_add_dias com dias negativos: o texto
 *     "+-1 days" somava 1 no PHP 8.3 e subtraía no 8.4 — agora sempre subtrai;
 *  2. round() das fórmulas dos indicadores e do progresso dos planos: o
 *     round() do 8.4 deixou de "pré-arredondar" e 1,005 × 100 (que o ponto
 *     flutuante guarda como 100,49999999999999) dava 100, não 101; um plano
 *     com 40,5% dava 40, não 41;
 *  3. percentuais dos painéis calculados como round(a / b * 100): no 8.4,
 *     23 de 40 (57,5%) aparecia como 57 — multiplicando antes de dividir, 58
 *     nas duas versões. Conferido no código-fonte: nenhuma conta assim sobra;
 *  8. parâmetro de rota em lista ("?m[]=x", "?page[]=x"): aviso "Array to
 *     string conversion" no php_errors.log e erro interno no roteador da
 *     manutenção; nas ações do canal de denúncias, aviso ou erro de tipo —
 *     uma linha de log com o horário de quem denuncia;
 *  9. download do Documentos: "@ob_flush()" sem buffer avisava "Failed to
 *     flush buffer" a cada 8 KB (calado pelo @, mas visto por qualquer
 *     manipulador de erros).
 *
 * O PHP roda com a pasta de dados numa pasta temporária e com um
 * manipulador de erros carregado antes do portal (PHP_INI_SCAN_DIR +
 * auto_prepend_file) que grava TODO aviso, inclusive os calados com @.
 * Dados fictícios (prefixo dv84_, planos 984001 e 984002), apagados no fim.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dv84_';
const SENHA = 'Senha@Forte1';
const PHP = process.env.PHP_BIN ?? 'php';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const COMPANHEIRO = resolve(RAIZ, 'webapp/apps/api/test/diferencial/php/versao84.php');
const PLANOS = [984001, 984002];

let amb: AmbienteTeste;
let php: ServidorPhp;
let hash: string;
let pasta: string;

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}

function companheiro<T>(consultas: Record<string, unknown>[]): T[] {
  const saida = execFileSync(PHP, [COMPANHEIRO], {
    input: JSON.stringify({ consultas }),
    encoding: 'utf8',
    env: { ...process.env, UNIFICAR_DB_NAME: BANCO },
  });
  return (JSON.parse(saida) as { resultados: T[] }).resultados;
}

const lerSeExiste = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
/** O php_errors.log da pasta de dados temporária. */
const logPhp = () => lerSeExiste(join(pasta, 'dados', 'logs', 'php_errors.log'));
/** Todo aviso que o PHP deu nos pedidos deste arquivo, inclusive os calados com @. */
const avisos = () => lerSeExiste(join(pasta, 'avisos.log'));

async function pessoa(nome: string, grants: Record<string, string[]>, admin = false): Promise<ClientePhp> {
  const id = await criarUsuario(amb.deps.banco.db, { username: `${P}${nome}`, hash, admin });
  for (const [modulo, chaves] of Object.entries(grants))
    await conceder(amb.deps.banco.db, 'user', id, modulo, chaves);
  const c = new ClientePhp(php.url);
  await c.entrar(`${P}${nome}`, SENHA);
  return c;
}

async function limparPlanos(): Promise<void> {
  for (const id of PLANOS) {
    await consulta(sql`DELETE FROM plan_plan_items WHERE plan_id = ${id}`);
    await consulta(sql`DELETE FROM plan_plans WHERE id = ${id}`);
  }
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limparPlanos();
  [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]) as [string];
  pasta = mkdtempSync(join(tmpdir(), 'unificar-php84-'));
  const dados = join(pasta, 'dados');
  mkdirSync(join(dados, 'logs'), { recursive: true });
  mkdirSync(join(dados, 'cache'));
  writeFileSync(
    join(pasta, 'config.php'),
    `<?php
$c = require ${JSON.stringify(join(RAIZ, 'config/config.php'))};
$c['paths']['storage'] = ${JSON.stringify(dados)};
return $c;
`,
  );
  // O manipulador de erros carregado antes do portal: o PHP o chama qualquer
  // que seja o error_reporting e mesmo sob @; devolve false para o PHP seguir
  // com o tratamento de sempre (o php_errors.log continua valendo).
  writeFileSync(
    join(pasta, 'avisos.php'),
    `<?php
set_error_handler(static function (int $no, string $msg, string $arq = '', int $linha = 0): bool {
    file_put_contents(${JSON.stringify(join(pasta, 'avisos.log'))},
        "{$no} {$msg} em {$arq}:{$linha} | " . ($_SERVER['REQUEST_URI'] ?? '') . "\\n", FILE_APPEND | LOCK_EX);
    return false;
});
`,
  );
  mkdirSync(join(pasta, 'ini'));
  writeFileSync(join(pasta, 'ini', '99-avisos.ini'), `auto_prepend_file=${join(pasta, 'avisos.php')}\n`);
  php = await ServidorPhp.iniciar(BANCO, {
    UNIFICAR_CONFIG: join(pasta, 'config.php'),
    // o ":" na frente mantém a pasta de .ini de sempre do PHP e acrescenta a nossa
    PHP_INI_SCAN_DIR: `:${join(pasta, 'ini')}`,
  });
});

afterAll(async () => {
  await php?.parar();
  if (pasta) rmSync(pasta, { recursive: true, force: true });
  if (amb) {
    await limparPlanos();
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('1. somar dias negativos subtrai (Vaccine::addDays e enf_add_dias)', () => {
  // [data, dias, esperado]
  const casos: [string, number, string][] = [
    ['2027-02-28', -1, '2027-02-27'],
    ['2027-03-01', -1, '2027-02-28'],
    ['2028-03-01', -1, '2028-02-29'],
    ['2027-01-31', -30, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2027-02-28', 1, '2027-03-01'],
    ['2027-01-31', 30, '2027-03-02'],
    ['2027-01-31', 90, '2027-05-01'],
    ['2027-02-28', 0, '2027-02-28'],
  ];
  it(`${casos.length} casos, as duas funções`, () => {
    const r = companheiro<{ vacina: string | null; enfermagem: string }>(
      casos.map(([data, dias]) => ({ tipo: 'somarDias', data, dias })),
    );
    const obtido = casos.map(([data, dias], i) => [data, dias, r[i]!.vacina, r[i]!.enfermagem]);
    expect(obtido).toEqual(casos.map(([data, dias, esperado]) => [data, dias, esperado, esperado]));
  });

  it('data inválida continua como antes (D7): vacina null, enfermagem devolve a entrada', () => {
    const [r] = companheiro<{ vacina: string | null; enfermagem: string }>([
      { tipo: 'somarDias', data: 'não é data', dias: -1 },
    ]);
    expect(r).toEqual({ vacina: null, enfermagem: 'não é data' });
  });
});

describe('2. round() no PHP 8.4: o decimal que a pessoa espera', () => {
  it('fórmula dos indicadores: round(1.005 * 100) = 101, round(0.285 * 100) = 29', () => {
    const exprs: [string, number][] = [
      ['round(1.005 * 100)', 101],
      ['round(0.285 * 100)', 29],
      ['round(40.5)', 41],
      ['round(2.5)', 3],
      ['round(0 - 2.5)', -3],
      ['round(2.4)', 2],
      ['round(57.5)', 58],
    ];
    const r = consultarPhp<{ ok?: number; erro?: string }>(
      exprs.map(([expr]) => ({ tipo: 'formulaEvaluate', expr, vars: {} })),
    );
    expect(exprs.map(([e], i) => [e, r[i]!.ok])).toEqual(exprs);
  });

  it('progresso do plano nas bordas do ponto flutuante (40,5% → 41; 52,5% → 53)', async () => {
    // Os cenários borda_flutuante_* do golden (tests/caracterizacao/alvos/planejamento.php).
    type Item = [number, number | null, string, string, string, number, number];
    const cenarios: [number, Item[], number, Record<string, number>][] = [
      [
        PLANOS[0]!,
        [
          [1, null, 'objective', 'in_progress', 'high', 0, 1],
          [2, 1, 'goal', 'in_progress', 'low', 0, 1],
          [3, 2, 'task', 'in_progress', 'medium', 95, 1],
          [4, 2, 'task', 'in_progress', 'low', 57, 2],
          [5, 1, 'task', 'in_progress', 'low', 46, 2],
          [6, null, 'task', 'in_progress', 'medium', 5, 2],
        ],
        41,
        { 1: 64, 2: 82, 3: 95, 4: 57, 5: 46, 6: 5 },
      ],
      [
        PLANOS[1]!,
        [
          [1, null, 'objective', 'in_progress', 'high', 0, 1],
          [2, 1, 'goal', 'in_progress', 'medium', 0, 1],
          [3, 2, 'task', 'in_progress', 'high', 29, 1],
          [4, 2, 'task', 'in_progress', 'medium', 7, 2],
          [5, 2, 'task', 'in_progress', 'medium', 82, 3],
          [6, 2, 'task', 'in_progress', 'medium', 19, 4],
          [7, 1, 'task', 'in_progress', 'high', 87, 2],
          [8, null, 'task', 'in_progress', 'low', 13, 2],
        ],
        53,
        { 1: 66, 2: 34, 3: 29, 4: 7, 5: 82, 6: 19, 7: 87, 8: 13 },
      ],
    ];
    for (const [plano, itens] of cenarios) {
      await consulta(sql`INSERT INTO plan_plans (id, title, kind, status, progress)
        VALUES (${plano}, ${`${P}Plano fictício ${plano}`}, 'work_plan', 'active', 0)`);
      for (const [id, pai, tipo, status, prioridade, progresso, ordem] of itens) {
        await consulta(sql`INSERT INTO plan_plan_items
          (id, plan_id, parent_id, kind, title, status, priority, progress, sort_order)
          VALUES (${plano * 1000 + id}, ${plano}, ${pai === null ? null : plano * 1000 + pai}, ${tipo},
                  ${`Item ${id}`}, ${status}, ${prioridade}, ${progresso}, ${ordem})`);
      }
    }
    const r = companheiro<{
      retorno: number;
      plano_progress: number;
      itens_progress: Record<string, number>;
    }>(cenarios.map(([plano]) => ({ tipo: 'progressoDoPlano', plano })));
    expect(r).toEqual(
      cenarios.map(([, , progresso, itens]) => ({
        retorno: progresso,
        plano_progress: progresso,
        itens_progress: Object.fromEntries(Object.entries(itens).map(([k, v]) => [k, v])),
      })),
    );
  });
});

describe('3. percentuais: multiplica por 100 antes de dividir', () => {
  // round(a / b * 100) — a divisão antes da multiplicação por 100, dentro do
  // round. O "Math.round" do JavaScript nas views fica de fora.
  const DIVIDE_ANTES = /(?<![.\w$>])round\((?:(?!\bround\().)*?\/(?:(?!\bround\().)*?\*\s*100\b/;
  function arquivosPhp(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const f = join(dir, e.name);
      if (e.isDirectory()) return arquivosPhp(f);
      return e.name.endsWith('.php') ? [f] : [];
    });
  }

  it('nenhum round(a / b * 100) no core/ e nos módulos', () => {
    const achados: string[] = [];
    for (const f of [...arquivosPhp(join(RAIZ, 'core')), ...arquivosPhp(join(RAIZ, 'modules'))]) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((l, i) => {
          if (DIVIDE_ANTES.test(l)) achados.push(`${f.slice(RAIZ.length + 1)}:${i + 1}`);
        });
    }
    expect(achados).toEqual([]);
  });

  it('a conta multiplicando antes dá a metade exata para cima neste PHP (23/40 → 58; 23/80 → 28,8)', () => {
    const r = spawnSync(PHP, ['-r', 'echo json_encode([round(23 * 100 / 40), round(23 * 100 / 80, 1)]);'], {
      encoding: 'utf8',
    });
    expect(JSON.parse(r.stdout)).toEqual([58, 28.8]);
  });
});

describe('8. parâmetro de rota em lista', () => {
  it('sem login: "?m[]=x&a[]=y" e "?m=auth&a[]=login" abrem a tela de entrar, sem aviso', async () => {
    const c = new ClientePhp(php.url);
    for (const u of ['index.php?m[]=x&a[]=y', 'index.php?m=auth&a[]=login']) {
      const r = await c.get(u);
      expect(r.status, u).toBe(200);
      expect(r.corpo, u).toContain('name="password"');
    }
  });

  it('logado: listas em m, a, page, url, action e tab não dão erro interno', async () => {
    const c = await pessoa('admin', {}, true);
    const urls = [
      'index.php?m=admin&a[]=users',
      'index.php?m=manutencao&page[]=dashboard',
      'index.php?m=documentos&url[]=dashboard',
      'index.php?m=planejamento&page=plans&action[]=list',
      'index.php?m=intranet&page[]=documents',
      'index.php?m=admin&a=module&slug=rh&tab[]=birthdays',
    ];
    for (const u of urls) {
      const r = await c.get(u);
      expect(r.status, u).toBe(200);
    }
  });

  it('canal de denúncias: campo em lista ao abrir e ao acompanhar não deixa rastro no log', async () => {
    const c = await pessoa('denuncia', { rh: ['my.view', 'complaints.create'] });
    // abrir: categoria e assunto em lista → recusado como assunto vazio, nada gravado
    const antes = await consulta(sql`SELECT COUNT(*) AS n FROM rh_complaints`);
    const r = await c.postar('index.php?m=rh&page=complaints&action=store', {
      category: ['assedio'],
      subject: ['x'],
      body: ['y'],
      occurred_at: ['2027-01-01'],
      consent: '1',
    });
    // 302 de volta à aba (a validação recusou: assunto e relato vazios); a
    // gravação iria para o recibo (action=receipt). Antes: erro 500.
    expect(r.status).toBe(302);
    expect(r.destino).toContain('page=my&tab=denuncias');
    expect(await consulta(sql`SELECT COUNT(*) AS n FROM rh_complaints`)).toEqual(antes);
    // acompanhar sem login, protocolo e chave em lista
    const anonimo = new ClientePhp(php.url);
    const t = await anonimo.get('index.php?m=rh&page=complaint_track&protocol[]=1&key[]=2');
    expect(t.status).toBe(200);
  });
});

describe('9. download do Documentos sem aviso de buffer', () => {
  it('stream_download com um buffer aberto: nenhum aviso, nem calado com @', () => {
    const r = spawnSync(PHP, [COMPANHEIRO, 'download'], { encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout.length).toBe(20 * 1024);
  });
});

describe('avisos do PHP', () => {
  it('nada do que se pediu acima deixou aviso (nem calado com @) ou linha no php_errors.log', () => {
    expect(avisos()).toBe('');
    expect(logPhp()).toBe('');
  });
});
