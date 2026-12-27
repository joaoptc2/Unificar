/**
 * Tarefa `meu-lembretes` (docs/porte-meu-espaco.md §7.2, MS33, DMS1,
 * XMS15): o lembrete vira aviso no sino uma vez só; a marca d'água anda na
 * mesma transação; depois de uma parada a janela é de no máximo 24 h; conta
 * desativada não recebe; `--simular` não grava; a saída, o journal e o
 * registro da execução levam só números (decisão de 23/12) — nem título,
 * nem local, nem nome. Executada pelo executor do núcleo (o mesmo do
 * `dist/tarefas.js meu-lembretes`), com a trava e o executor único.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { criarModuloMeu } from '../../src/modulos/meu/modulo';
import { CHAVE_MARCA_LEMBRETES, rodarLembretes } from '../../src/modulos/meu/lembretes';
import { executarTarefa, listarTarefas } from '../../src/nucleo/tarefas/executor';
import { configDeTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { definirSettings } from '../apoio/nucleo';

const P = 'meu8l_';
const TITULO = 'Consulta sigilosa do Fulano Fictício';
const LOCAL = 'Sala Reservada 7';
let banco: Banco;
let ana = 0;
let ina = 0;
let executorAntes: string | undefined;
let relogio = new Date(Date.UTC(2026, 11, 16, 13, 0, 0)); // 16/12 10:00 em São Paulo
const modulo = () => criarModuloMeu({ relogio: { agora: () => relogio } });

async function linhas<T>(q: ReturnType<typeof sql>): Promise<T[]> {
  return (await banco.db.execute(q))[0] as unknown as T[];
}

async function rodar(simular = false): Promise<{ codigo: number; saida: string }> {
  const out: string[] = [];
  const codigo = await executarTarefa('meu-lembretes', {
    banco,
    config: configDeTeste(),
    modulos: [modulo()],
    simular,
    saida: (l) => out.push(l),
  });
  return { codigo, saida: out.join('\n') };
}

async function avisosDe(u: number) {
  return linhas<{ title: string; message: string; link: string; type: string }>(sql`
    SELECT title, message, link, type FROM notifications WHERE user_id = ${u} AND module = 'meu' ORDER BY id`);
}

beforeAll(async () => {
  banco = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'unificar_webapp_test',
  });
  await limparFixtures(banco.db, P);
  ana = await criarUsuario(banco.db, {
    username: `${P}ana`,
    email: `${P}ana@example.com`,
    nome: 'Ana Lembrete',
  });
  ina = await criarUsuario(banco.db, {
    username: `${P}ina`,
    email: `${P}ina@example.com`,
    nome: 'Ina Lembrete',
    ativo: false,
  });
  const [e] = await linhas<{ v: string | null }>(
    sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'cron.executor'`,
  );
  executorAntes = e?.v ?? undefined;
  await definirSettings(banco.db, { 'cron.executor': 'node', [CHAVE_MARCA_LEMBRETES]: null });
});

afterAll(async () => {
  await banco.db.execute(sql`DELETE FROM notifications WHERE user_id IN (${ana}, ${ina})`);
  await limparFixtures(banco.db, P);
  await definirSettings(banco.db, {
    'cron.executor': executorAntes ?? null,
    [CHAVE_MARCA_LEMBRETES]: null,
    'tarefas.meu-lembretes.ultima_execucao': null,
  });
  await banco.encerrar();
});

describe('meu-lembretes', () => {
  it('declarada no registro de tarefas com a agenda de 5 em 5 minutos', () => {
    expect(listarTarefas([modulo()])).toContainEqual({
      nome: 'meu-lembretes',
      agenda: '*:0/5',
      origem: 'meu',
    });
  });

  it('primeira rodada cria a marca; aviso no horário, uma vez só, só com números na saída', async () => {
    let r = await rodar();
    expect(r.codigo).toBe(0);
    const [m] = await linhas<{ v: string }>(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${CHAVE_MARCA_LEMBRETES}`,
    );
    expect(m?.v).toBe('2026-12-16 10:00:00');
    // Lembrete às 10:02 (compromisso às 10:32, 30 min antes) e outro da conta desativada.
    await banco.db.execute(sql`
      INSERT INTO meu_eventos (user_id, titulo, local, inicio, fim, dia_inteiro, lembrete_min, lembrete_em) VALUES
        (${ana}, ${TITULO}, ${LOCAL}, '2026-12-16 10:32:00', '2026-12-16 11:00:00', 0, 30, '2026-12-16 10:02:00'),
        (${ana}, 'Dia todo', NULL, '2026-12-17 00:00:00', '2026-12-17 23:59:59', 1, 1440, '2026-12-16 00:00:00'),
        (${ina}, 'Da inativa', NULL, '2026-12-16 10:33:00', '2026-12-16 11:00:00', 0, 30, '2026-12-16 10:03:00')`);
    relogio = new Date(Date.UTC(2026, 11, 16, 13, 5, 0)); // 10:05
    r = await rodar();
    expect(r.codigo).toBe(0);
    expect(r.saida).toMatch(/meu-lembretes/);
    expect(r.saida).toMatch(/avisos=1/);
    expect(r.saida).toMatch(/compromissos=2/);
    for (const proibido of [TITULO, LOCAL, 'Ana Lembrete', 'Fulano']) expect(r.saida).not.toContain(proibido);
    const [reg] = await linhas<{ v: string }>(sql`
      SELECT setting_value AS v FROM settings WHERE setting_key = 'tarefas.meu-lembretes.ultima_execucao'`);
    for (const proibido of [TITULO, LOCAL, 'Ana Lembrete']) expect(reg!.v).not.toContain(proibido);
    expect(await avisosDe(ana)).toEqual([
      {
        title: `Lembrete: ${TITULO}`,
        message: `10:32 · ${LOCAL}`,
        link: 'index.php?m=meu&page=agenda&vista=semana&ref=2026-12-16',
        type: 'lembrete',
      },
    ]);
    expect(await avisosDe(ina)).toEqual([]);
    // De novo no mesmo horário e logo depois: nada repete.
    await rodar();
    relogio = new Date(Date.UTC(2026, 11, 16, 13, 10, 0));
    await rodar();
    expect(await avisosDe(ana)).toHaveLength(1);
  });

  it('--simular conta sem gravar aviso nem marca', async () => {
    await banco.db.execute(sql`
      INSERT INTO meu_eventos (user_id, titulo, inicio, fim, dia_inteiro, lembrete_min, lembrete_em)
      VALUES (${ana}, 'Simulado', '2026-12-16 10:20:00', '2026-12-16 10:30:00', 0, 10, '2026-12-16 10:12:00')`);
    relogio = new Date(Date.UTC(2026, 11, 16, 13, 15, 0));
    const r = await rodar(true);
    expect(r.saida).toMatch(/avisos=1/);
    expect(await avisosDe(ana)).toHaveLength(1);
    const [m] = await linhas<{ v: string }>(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${CHAVE_MARCA_LEMBRETES}`,
    );
    expect(m?.v).toBe('2026-12-16 10:10:00');
    await rodar();
    expect(await avisosDe(ana)).toHaveLength(2);
  });

  it('depois de uma parada longa, só as últimas 24 horas', async () => {
    await banco.db.execute(sql`
      INSERT INTO meu_eventos (user_id, titulo, inicio, fim, dia_inteiro, lembrete_min, lembrete_em) VALUES
        (${ana}, 'Velho', '2026-12-17 09:00:00', '2026-12-17 10:00:00', 0, 60, '2026-12-17 08:00:00'),
        (${ana}, 'Recente', '2026-12-19 09:30:00', '2026-12-19 10:00:00', 0, 10, '2026-12-19 09:20:00')`);
    relogio = new Date(Date.UTC(2026, 11, 19, 13, 0, 0)); // 19/12 10:00: três dias parada
    const r = await rodarLembretes(banco.db, { agora: relogio, simular: false, tabela: 'settings' });
    expect(r).toEqual({ avisos: 1, compromissos: 1 });
    expect((await avisosDe(ana)).at(-1)?.title).toBe('Lembrete: Recente');
  });

  it('fid1-03: lembrete que já tinha passado quando o compromisso foi salvo dispara se ainda estiver depois da última rodada; antes dela, não', async () => {
    relogio = new Date(Date.UTC(2026, 11, 19, 13, 20, 0)); // 10:20: rodada, marca em 10:20
    expect(await rodarLembretes(banco.db, { agora: relogio, simular: false, tabela: 'settings' })).toEqual({
      avisos: 0,
      compromissos: 0,
    });
    // Salvos às 10:22, os dois com o horário do lembrete já passado: 10:21 (depois da marca) e 10:19 (antes).
    await banco.db.execute(sql`
      INSERT INTO meu_eventos (user_id, titulo, inicio, fim, dia_inteiro, lembrete_min, lembrete_em) VALUES
        (${ana}, 'Salvo atrasado na janela', '2026-12-19 10:31:00', '2026-12-19 11:00:00', 0, 10, '2026-12-19 10:21:00'),
        (${ana}, 'Salvo atrasado antes da marca', '2026-12-19 10:29:00', '2026-12-19 11:00:00', 0, 10, '2026-12-19 10:19:00')`);
    relogio = new Date(Date.UTC(2026, 11, 19, 13, 25, 0)); // 10:25: próxima rodada
    const antes = (await avisosDe(ana)).length;
    expect(await rodarLembretes(banco.db, { agora: relogio, simular: false, tabela: 'settings' })).toEqual({
      avisos: 1,
      compromissos: 1,
    });
    const novos = (await avisosDe(ana)).slice(antes).map((a) => a.title);
    expect(novos).toEqual(['Lembrete: Salvo atrasado na janela']);
  });
});
