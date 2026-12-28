/**
 * Integração da revisão 2 do Meu espaço — organização (docs/porte-meu-espaco.md
 * §17):
 *
 *  - fid2-02: a mensagem do pedido que não cabe no detalhe da tarefa do
 *    aceite é recusada já ao pedir (422); um pedido gravado com a mensagem no
 *    limite (como o PHP grava) é aceito, com o detalhe cortado no TEXT;
 *  - carga2-02: a agenda e o Hoje com teto de compromissos por resposta (o
 *    total contado à parte, `cortado`), o piso de `inicio` e o teto de
 *    compromissos por pessoa ao criar;
 *  - carga2-03: a migração do D que cria o índice de
 *    meu_solicitacoes.formulario_id, aplicada num banco à parte (o banco dos
 *    testes fica igual ao do PHP, como o schema-confere confere): a contagem
 *    deixa de varrer a tabela e as consultas de "Meus formulários" usam o
 *    índice.
 */
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { Meu } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { dividirSql } from '../../src/admin/migracoes';
import { listar as listarFormularios } from '../../src/modulos/meu/formularios';
import { criarModuloMeu } from '../../src/modulos/meu/modulo';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'meu8r2o_';
const SENHA = 'Senha@Ficticia1';
const N = Meu.NOVAS_MENSAGENS_MEU;
const L = Meu.LIMITES_MEU;
// 16/12/2026 15:30 em São Paulo (UTC−3).
const AGORA = new Date(Date.UTC(2026, 11, 16, 18, 30, 0));
const MIGRACAO_INDICE = new URL(
  '../../../../../sql/migrations/node/003_meu_solicitacoes_indice_do_formulario.sql',
  import.meta.url,
);

let amb: AmbienteTeste;
const ids = { ana: 0, bia: 0 };
const s = {} as Record<'ana' | 'bia', Sessao>;

async function pedir(quem: Sessao, metodo: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  return amb.app.inject({
    method: metodo,
    url: `${API}/meu${url}`,
    ...comSessao(quem),
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
}

async function q<T>(texto: ReturnType<typeof sql>): Promise<T[]> {
  return (await amb.deps.banco.db.execute(texto))[0] as unknown as T[];
}

async function limpar() {
  const db = amb.deps.banco.db;
  await db.execute(sql`
    DELETE n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username LIKE ${`${P}%`}`);
  await db.execute(sql`
    DELETE s FROM meu_solicitacoes s JOIN users u ON u.id = s.remetente_id WHERE u.username LIKE ${`${P}%`}`);
  await limparFixtures(db, P);
}

beforeAll(async () => {
  amb = await montarAmbiente({
    modulos: [
      ...MODULOS.filter((m) => m.slug !== 'meu'),
      criarModuloMeu({ relogio: { agora: () => AGORA } }),
    ],
  });
  await limpar();
  const db = amb.deps.banco.db;
  ids.ana = await criarUsuario(db, {
    username: `${P}ana`,
    nome: 'Ana Rev',
    email: `${P}ana@example.com`,
    senha: SENHA,
  });
  ids.bia = await criarUsuario(db, {
    username: `${P}bia`,
    nome: 'Bia Rev',
    email: `${P}bia@example.com`,
    senha: SENHA,
  });
  s.ana = (await entrar(amb.app, `${P}ana`, SENHA)).sessao!;
  s.bia = (await entrar(amb.app, `${P}bia`, SENHA)).sessao!;
}, 60_000);

afterAll(async () => {
  await limpar();
  await amb.encerrar();
});

describe('fid2-02: pedido com mensagem perto de 64 KiB', () => {
  const prefixo = Buffer.byteLength(Meu.MENSAGENS_MEU.detalheDaTarefa('Ana Rev', 'x'), 'utf8') - 1;

  it('a mensagem que não cabe no detalhe da tarefa é recusada já ao pedir; a que cabe exato é aceita', async () => {
    const grande = await pedir(s.ana, 'POST', '/solicitacoes', {
      destinatario_id: String(ids.bia),
      titulo: 'Pedido grande',
      mensagem: 'a'.repeat(65_520),
    });
    expect(grande.statusCode).toBe(422);
    expect(grande.json()).toMatchObject({ mensagem: N.mensagemLongaDemaisParaTarefa });
    const exato = await pedir(s.ana, 'POST', '/solicitacoes', {
      destinatario_id: String(ids.bia),
      titulo: 'Pedido no limite',
      mensagem: 'a'.repeat(L.bytesTexto - prefixo),
    });
    expect(exato.statusCode).toBe(200);
    const id = exato.json<{ id: number }>().id;
    const r = await pedir(s.bia, 'POST', `/solicitacoes/${id}/resposta`, {
      situacao: 'aceita',
      resposta: '',
    });
    expect(r.statusCode).toBe(200);
  });

  it('o pedido gravado com a mensagem no limite do TEXT (como o PHP grava) é aceito, com o detalhe cortado', async () => {
    // Revisão 3 (fid2-02): a mensagem de antes (65 000 bytes) mais o prefixo cabia
    // no TEXT e nunca precisava de corte; agora prefixo + mensagem passam de 65 535.
    const mensagem = 'é'.repeat(32_760);
    expect(Buffer.byteLength(mensagem, 'utf8')).toBe(65_520);
    expect(prefixo + Buffer.byteLength(mensagem, 'utf8')).toBeGreaterThan(L.bytesTexto);
    await amb.deps.banco.db.execute(sql`
      INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, mensagem)
      VALUES (${ids.ana}, ${ids.bia}, 'Pedido antigo', ${mensagem})`);
    const id = (
      await q<{ id: number }>(
        sql`SELECT MAX(id) AS id FROM meu_solicitacoes WHERE titulo = 'Pedido antigo' AND remetente_id = ${ids.ana}`,
      )
    )[0]!.id;
    const r = await pedir(s.bia, 'POST', `/solicitacoes/${id}/resposta`, {
      situacao: 'aceita',
      resposta: '',
    });
    expect(r.statusCode).toBe(200);
    const [linha] = await q<{ situacao: string; tarefa_id: number | null }>(
      sql`SELECT situacao, tarefa_id FROM meu_solicitacoes WHERE id = ${id}`,
    );
    expect(linha).toMatchObject({ situacao: 'aceita' });
    const [t] = await q<{ b: number; detalhe: string }>(
      sql`SELECT OCTET_LENGTH(detalhe) AS b, detalhe FROM meu_tarefas WHERE id = ${linha!.tarefa_id}`,
    );
    // cortado de fato: cabe no TEXT, perto do teto (o corte não parte o 'é' de 2 bytes)
    expect(Number(t!.b)).toBeLessThanOrEqual(L.bytesTexto);
    expect(Number(t!.b)).toBeGreaterThan(L.bytesTexto - 2);
    expect(t!.detalhe.startsWith('Solicitação de Ana Rev\n\néé')).toBe(true);
    expect(t!.detalhe.length).toBeLessThan(Meu.MENSAGENS_MEU.detalheDaTarefa('Ana Rev', mensagem).length);
    expect(t!.detalhe).toBe(
      Meu.MENSAGENS_MEU.detalheDaTarefa('Ana Rev', 'é'.repeat((L.bytesTexto - prefixo) >> 1)),
    );
    expect(t!.detalhe).not.toContain('\uFFFD');
  });
});

describe('carga2-02: tetos da agenda e do Hoje', () => {
  async function semear(quantos: number, ano: number) {
    // Espalhados pelo ano, com título e local de 200 caracteres (o pior caso da medição da revisão).
    await amb.deps.banco.db.execute(
      sql.raw(`
      INSERT INTO meu_eventos (user_id, titulo, local, inicio, fim, dia_inteiro)
      SELECT ${ids.ana}, CONCAT('Compromisso ', seq, ' ', REPEAT('t', 180)), REPEAT('l', 200),
             TIMESTAMP('${ano}-01-01 08:00:00') + INTERVAL (seq % 364) DAY + INTERVAL (seq % 10) HOUR,
             TIMESTAMP('${ano}-01-01 09:00:00') + INTERVAL (seq % 364) DAY + INTERVAL (seq % 10) HOUR,
             0
        FROM seq_1_to_${quantos}`),
    );
  }

  it('vista ano com 5 000 compromissos: o teto da resposta, o total certo e o aviso; mês e Hoje inteiros', async () => {
    await semear(5_000, 2026);
    const respostas = await Promise.all(
      Array.from({ length: 12 }, () => pedir(s.ana, 'GET', '/agenda?vista=ano&ref=2026-06-01')),
    );
    for (const r of respostas) {
      expect(r.statusCode).toBe(200);
      // antes: os 5 000 inteiros (e, com 100 mil, 57 MB por resposta)
      expect(r.rawPayload.length).toBeLessThan(2 * 1024 * 1024);
    }
    const ano = respostas[0]!.json<Meu.AgendaResposta>();
    expect(ano.eventos).toHaveLength(L.compromissosPorResposta);
    expect(ano.cortado).toBe(true);
    expect(ano.totalNoPeriodo).toBe(5_000);
    const mes = (await pedir(s.ana, 'GET', '/agenda?vista=mes&ref=2026-06-01')).json<Meu.AgendaResposta>();
    expect(mes.cortado).toBe(false);
    // a grade do mês leva os dias das semanas vizinhas; o total conta só o mês (MS27)
    expect(mes.totalNoPeriodo).toBeLessThanOrEqual(mes.eventos.length);
    expect(mes.eventos.length).toBeGreaterThan(300);
    const hoje = (await pedir(s.ana, 'GET', '/hoje')).json<Meu.HojeResposta>();
    expect(hoje.agenda!.length).toBeGreaterThan(0);
  });

  it('o compromisso que passa da meia-noite (plantão) continua no dia seguinte, com o piso de início', async () => {
    const r = await pedir(s.ana, 'POST', '/agenda/eventos', {
      titulo: 'Plantão noturno',
      dia: '2026-12-15',
      dia_inteiro: '',
      hora_inicio: '19:00',
      hora_fim: '07:00',
      local: '',
      cor: '',
      descricao: '',
      lembrete_min: '0',
    });
    expect(r.statusCode).toBe(200);
    const dia16 = (
      await pedir(s.ana, 'GET', '/agenda?vista=semana&ref=2026-12-16')
    ).json<Meu.AgendaResposta>();
    expect(dia16.porDia['2026-12-16']?.length ?? 0).toBeGreaterThan(0);
    expect(dia16.eventos.some((e) => e.titulo === 'Plantão noturno')).toBe(true);
  });

  it(`teto de ${L.compromissosPorPessoa} compromissos por pessoa ao criar (editar continua)`, async () => {
    const c = (
      await q<{ c: number }>(sql`SELECT COUNT(*) AS c FROM meu_eventos WHERE user_id = ${ids.ana}`)
    )[0]!.c;
    await semear(L.compromissosPorPessoa - Number(c), 2025);
    const novo = {
      titulo: 'Mais um',
      dia: '2026-12-20',
      dia_inteiro: '1',
      hora_inicio: '',
      hora_fim: '',
      local: '',
      cor: '',
      descricao: '',
      lembrete_min: '0',
    };
    const r = await pedir(s.ana, 'POST', '/agenda/eventos', novo);
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ mensagem: N.compromissosDemais(L.compromissosPorPessoa) });
    const id = (
      await q<{ id: number }>(sql`SELECT MIN(id) AS id FROM meu_eventos WHERE user_id = ${ids.ana}`)
    )[0]!.id;
    expect((await pedir(s.ana, 'PUT', `/agenda/eventos/${id}`, novo)).statusCode).toBe(200);
    // a outra pessoa não é afetada
    expect((await pedir(s.bia, 'POST', '/agenda/eventos', novo)).statusCode).toBe(200);
  }, 60_000);
});

describe('carga2-03: índice de meu_solicitacoes.formulario_id (migração do D)', () => {
  const nome = `${process.env.DB_NAME ?? 'unificar_webapp_test'}_idx`;
  let separado: Banco | null = null;

  afterAll(async () => {
    await separado?.pool.end();
    await amb.deps.banco.pool.query(`DROP DATABASE IF EXISTS \`${nome}\``);
  });

  it('a contagem por formulário deixa de varrer a tabela; a migração é idempotente', async () => {
    const origem = process.env.DB_NAME ?? 'unificar_webapp_test';
    const raiz = amb.deps.banco.pool;
    await raiz.query(`DROP DATABASE IF EXISTS \`${nome}\``);
    await raiz.query(`CREATE DATABASE \`${nome}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    for (const t of ['users', 'meu_formularios', 'meu_solicitacoes']) {
      await raiz.query(`CREATE TABLE \`${nome}\`.\`${t}\` LIKE \`${origem}\`.\`${t}\``);
    }
    // O banco do app já tem a migração do D (etapa 11, V2): a cópia volta ao
    // "antes" dela, para o teste ver o índice entrar.
    await raiz.query(`ALTER TABLE \`${nome}\`.meu_solicitacoes DROP INDEX IF EXISTS idx_meu_sol_form`);
    separado = criarBanco({
      socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? '',
      database: nome,
    });
    const db = separado.db;
    await db.execute(sql`INSERT INTO users (id, username, name, email, active)
                         VALUES (1, 'dona', 'Dona Fictícia', 'dona@example.com', 1)`);
    await db.execute(
      sql.raw(`INSERT INTO meu_formularios (id, user_id, titulo, ativo)
                              SELECT seq, 1, CONCAT('Formulário ', seq), 1 FROM seq_1_to_40`),
    );
    await db.execute(
      sql.raw(`INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, formulario_id, titulo)
               SELECT 1, 1, IF(seq % 4 = 0, 1 + seq % 40, NULL), 'Pedido' FROM seq_1_to_200000`),
    );
    const plano = async () =>
      (
        (await db.execute(
          sql`EXPLAIN SELECT COUNT(*) AS c FROM meu_solicitacoes WHERE formulario_id = ${7}`,
        )) as unknown as [{ type: string; key: string | null; rows: number }[]]
      )[0][0]!;
    const antes = await plano();
    expect(antes.key).toBeNull();
    expect(Number(antes.rows)).toBeGreaterThan(100_000);
    const comandos = dividirSql(readFileSync(MIGRACAO_INDICE, 'utf8'));
    expect(comandos).toHaveLength(1);
    for (let vez = 0; vez < 2; vez++) for (const c of comandos) await db.execute(sql.raw(c));
    const depois = await plano();
    expect(depois.key).toBe('idx_meu_sol_form');
    expect(Number(depois.rows)).toBeLessThan(10_000);
    const t0 = performance.now();
    const lista = await listarFormularios(db, { id: 1, nome: 'Dona Fictícia' });
    expect(performance.now() - t0).toBeLessThan(500);
    expect(lista.meus).toHaveLength(40);
    expect(lista.meus.reduce((soma, f) => soma + f.usos, 0)).toBe(50_000);
  }, 120_000);
});
