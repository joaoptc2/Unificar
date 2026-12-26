/**
 * O RH parte (d) inteiro pela API, rota a rota (docs/porte-rh-parte-d.md
 * §3.1) — o percurso que o usuario-do-banco.test.ts roda com SÓ os GRANT de
 * deploy/vps/mariadb/webapp-privilegios.txt (RHD58, §8): Minha Área (com o
 * pedido de férias), solicitações (criar, listar, em análise, aprovar e a
 * decisão das férias ligadas), brindes (cadastrar e editar com imagem,
 * imagem, resgatar, aprovar, cancelar, excluir com e sem resgates), painel e
 * busca. Os SELECT ... FOR UPDATE do resgate e das respostas passam por aqui.
 *
 * Cada pedido tem de responder o código esperado: um GRANT faltando vira 500
 * ("command denied") e reprova. Dados fictícios: nomes com o prefixo
 * recebido, CPF 000.000.0XX-XX, sem e-mail de pessoa real.
 */
import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { Db } from '@unificar/db';
import type { App } from '../../src/servidor';
import { API, comSessao, type Sessao } from './http';
import { multipart, PNG_1PX } from './intranet';
import { cpfFicticioRh } from './rh-banco';

const RHAPI = `${API}/rh`;

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface PercursoRhD {
  app: App;
  /** Conexão com privilégio total (a do teste), só para preparar e achar ids. */
  raiz: Db;
  sessao: Sessao;
  /** O usuário da sessão (vinculado ao funcionário do percurso). */
  usuarioId: number;
  /** Prefixo dos nomes fictícios. */
  prefixo: string;
  /** CPF fictício do funcionário (base do 000.000.0XX-XX). */
  cpf: number;
}

export interface FixturaRhD {
  funcionario: number;
  solicitacao: number;
  brinde: number;
  resgate: number;
}

const linhas = async <T>(raiz: Db, q: ReturnType<typeof sql>): Promise<T[]> =>
  ((await raiz.execute(q)) as unknown as [T[]])[0];

/** Apaga o que o percurso deixou (pelo prefixo). */
export async function limparPercursoRhD(raiz: Db, prefixo: string): Promise<void> {
  const emps = await linhas<{ id: number }>(
    raiz,
    sql`SELECT id FROM rh_employees WHERE full_name LIKE ${`${prefixo}%`}`,
  );
  const brindes = await linhas<{ id: number }>(
    raiz,
    sql`SELECT id FROM rh_rewards WHERE name LIKE ${`${prefixo}%`}`,
  );
  if (brindes.length) {
    const lista = sql.join(
      brindes.map((b) => sql`${Number(b.id)}`),
      sql`, `,
    );
    await raiz.execute(sql`DELETE FROM rh_reward_redemptions WHERE reward_id IN (${lista})`);
    await raiz.execute(sql`DELETE FROM rh_rewards WHERE id IN (${lista})`);
  }
  if (emps.length) {
    const lista = sql.join(
      emps.map((e) => sql`${Number(e.id)}`),
      sql`, `,
    );
    await raiz.execute(sql`DELETE FROM rh_reward_redemptions WHERE employee_id IN (${lista})`);
    await raiz.execute(sql`DELETE FROM rh_requests WHERE employee_id IN (${lista})`);
    for (const t of ['rh_employee_scores', 'rh_vacations', 'rh_schedules', 'rh_user_profile'])
      await raiz.execute(sql`DELETE FROM ${sql.raw(t)} WHERE employee_id IN (${lista})`);
    await raiz.execute(sql`DELETE FROM rh_employees WHERE id IN (${lista})`);
  }
  await raiz.execute(sql`DELETE FROM rh_departments WHERE name LIKE ${`${prefixo}%`}`);
  await raiz.execute(
    sql`DELETE FROM notifications WHERE title LIKE ${`%${prefixo}%`} OR message LIKE ${`%${prefixo}%`}`,
  );
}

/** O percurso inteiro; devolve os ids para o teste conferir depois. */
export async function percorrerRhParteD(p: PercursoRhD): Promise<FixturaRhD> {
  const { app, raiz, sessao, prefixo: P } = p;

  // Setor, funcionário vinculado à conta da sessão e 30 pontos (pela conexão com privilégio total).
  await raiz.execute(sql`INSERT INTO rh_departments (name, active) VALUES (${`${P}SetorD`}, 1)`);
  const [d] = await linhas<{ id: number }>(
    raiz,
    sql`SELECT id FROM rh_departments WHERE name = ${`${P}SetorD`}`,
  );
  await raiz.execute(sql`
    INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, department_id, status)
    VALUES (${`${P}Pessoa D`}, ${cpfFicticioRh(p.cpf)}, '1990-01-01', 'O', '2020-01-01', ${Number(d!.id)}, 'ativo')`);
  const [e] = await linhas<{ id: number }>(
    raiz,
    sql`SELECT id FROM rh_employees WHERE full_name = ${`${P}Pessoa D`}`,
  );
  const funcionario = Number(e!.id);
  await raiz.execute(sql`DELETE FROM rh_user_profile WHERE user_id = ${p.usuarioId}`);
  await raiz.execute(
    sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${p.usuarioId}, ${funcionario})`,
  );
  await raiz.execute(sql`
    INSERT INTO rh_employee_scores (employee_id, points, reason, category, created_by)
    VALUES (${funcionario}, 30, 'Pontos fictícios', 'outro', ${p.usuarioId})`);

  const pedir = async (method: Metodo, url: string, corpo?: unknown, esperado = 200) => {
    const r = await app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(sessao, corpo === undefined ? {} : { 'content-type': 'application/json' }),
      ...(corpo === undefined ? {} : { payload: JSON.stringify(corpo) }),
    });
    expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(esperado);
    return r;
  };
  const enviar = async (
    method: 'POST' | 'PUT',
    url: string,
    campos: Record<string, string>,
    comImagem: boolean,
  ) => {
    const m = multipart(
      campos,
      comImagem ? { imagem: { nome: 'brinde.png', tipo: 'image/png', bytes: PNG_1PX } } : {},
    );
    const r = await app.inject({
      method,
      url: `${RHAPI}${url}`,
      ...comSessao(sessao, m.headers),
      payload: m.payload,
    });
    expect(r.statusCode, `${method} ${url}: ${r.body.slice(0, 300)}`).toBe(200);
    return r;
  };
  const json = <T>(r: { body: string }) => JSON.parse(r.body) as T;
  const id = (r: { body: string }) => Number(json<{ id: number }>(r).id);

  // ---- Minha Área (RHD7–RHD21) -----------------------------------------------
  const minha = json<{ vinculo: { ok: boolean } }>(await pedir('GET', '/minha-area'));
  expect(minha.vinculo.ok).toBe(true);
  await pedir('GET', '/minha-area/foto', undefined, 404); // sem foto: a leitura passa, 404
  const ferias = json<{ idSolicitacao: number }>(
    await pedir('POST', '/minha-area/ferias', {
      start_date: '2099-03-02',
      end_date: '2099-03-11',
      sold_days: 0,
      notes: '',
    }),
  );

  // ---- solicitações (RHD22–RHD28) --------------------------------------------
  const solicitacao = id(
    await pedir('POST', '/solicitacoes', {
      tipo: 'declaracao',
      assunto: `${P}Pedido`,
      corpo: 'Texto fictício',
    }),
  );
  await pedir('GET', '/solicitacoes');
  await pedir('GET', '/solicitacoes?status=pendente&tipo=declaracao');
  await pedir('POST', `/solicitacoes/${solicitacao}/resposta`, { status: 'em_analise' });
  await pedir('POST', `/solicitacoes/${solicitacao}/resposta`, {
    status: 'aprovada',
    resposta: 'Ok fictício',
  });
  // A decisão das férias pela tela Solicitações (decidirFerias da parte b, com o bloco na agenda).
  await pedir('POST', `/solicitacoes/${ferias.idSolicitacao}/resposta`, { status: 'aprovada' });

  // ---- brindes (RHD29–RHD37) -------------------------------------------------
  const brinde = id(
    await enviar(
      'POST',
      '/brindes',
      { nome: `${P}Caneca`, custo: '10', estoque: '2', ativo: '1', descricao: 'Caneca fictícia' },
      true,
    ),
  );
  await pedir('GET', `/brindes/${brinde}`);
  await enviar(
    'PUT',
    `/brindes/${brinde}`,
    { nome: `${P}Caneca`, custo: '10', estoque: '2', ativo: '1', descricao: 'Nova descrição' },
    true,
  );
  await pedir('GET', `/brindes/${brinde}/imagem`);
  const resgate = id(await pedir('POST', `/brindes/${brinde}/resgate`, {}));
  await pedir('GET', '/brindes');
  await pedir('GET', '/brindes?status=pendente');
  await pedir('POST', `/brindes/resgates/${resgate}/resposta`, { acao: 'aprovar' });
  await pedir('POST', `/brindes/resgates/${resgate}/resposta`, {
    acao: 'cancelar',
    resposta: 'Sem retirada',
  });
  // Com resgates, só desativa; sem resgates (e sem imagem), apaga.
  await pedir('DELETE', `/brindes/${brinde}`);
  const avulso = id(await enviar('POST', '/brindes', { nome: `${P}Avulso`, custo: '5', ativo: '1' }, false));
  await pedir('DELETE', `/brindes/${avulso}`);

  // ---- painel e busca (RHD38–RHD45) ------------------------------------------
  await pedir('GET', '/painel');
  await pedir('POST', '/busca', { termo: `${P}Pessoa` });

  return { funcionario, solicitacao, brinde, resgate };
}
