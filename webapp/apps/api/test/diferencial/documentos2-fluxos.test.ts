/**
 * Fluxos dos Documentos, parte 2, NOS DOIS LADOS e interoperação —
 * docs/porte-documentos-parte2.md §7.2. O PHP de verdade (php -S numa raiz
 * pública temporária) e o app novo (inject), com a mesma pessoa, sobre
 * indicadores gêmeos. Depois de cada gesto se compara, linha a linha:
 *  - doc_indicators (menos id, nome e datas), doc_indicator_variables,
 *    doc_indicator_data, doc_indicator_data_values e doc_indicator_actions;
 *  - as linhas novas de audit_log da pessoa (ação, módulo, detalhes no
 *    formato do audit_log() do módulo), com os ids trocados por marcadores;
 *  - o texto do aviso (o flash do PHP × a "mensagem" da resposta);
 *  - os bytes do CSV exportado.
 * As divergências aprovadas aparecem como tais: o relançamento da data
 * removida (XI24: o PHP recusa, o app reaproveita a linha).
 * Interoperação: o indicador criado de um lado é editado, lançado e lido do
 * outro (o PHP lê o que o app gravou e vice-versa).
 * Dados fictícios.
 */
import { gt, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog } from '@unificar/db';
import { Documentos } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarSetor, limparDocumentos, raizDeTeste, vincular, type RaizDeTeste } from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import { ClientePhp, ServidorPhp, type CamposFormulario } from '../apoio/servidorPhp';

const P = 'df2_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
const PHP = 'index.php?m=documentos&url=';
const CHAVES = [
  'dashboard.view', 'indicators.view', 'indicators.create', 'indicators.edit', 'indicators.delete',
  'indicators.record', 'indicators.export', 'indicators.import', 'actions.view', 'actions.create', 'actions.edit',
]; // prettier-ignore

let raiz: RaizDeTeste;
let amb: AmbienteTeste;
let php: ServidorPhp;
let cliente: ClientePhp;
let sessao: Sessao;
let pessoa = 0;
let setor = 0;
const db = () => amb.deps.banco.db;

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

async function pedir(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, json?: unknown) {
  const base = comSessao(sessao);
  const headers: Record<string, string> = { ...base.headers };
  if (json !== undefined) headers['content-type'] = 'application/json';
  return amb.app.inject({
    method,
    url,
    cookies: base.cookies,
    headers,
    ...(json !== undefined ? { payload: JSON.stringify(json) } : {}),
  });
}

/** O texto dos avisos (flash) da página do PHP, sem as tags do ícone. */
function textoDosAvisos(r: { avisos: { texto: string }[] }): string {
  return r.avisos.map((a) => a.texto.replace(/<[^>]*>/g, '').trim()).join('\n');
}

async function idPeloNome(nome: string): Promise<number> {
  const [r] = linhas<{ id: number }>(
    await db().execute(sql`SELECT id FROM doc_indicators WHERE name = ${nome} AND deleted_at IS NULL`),
  );
  return Number(r!.id);
}

async function indicador(id: number) {
  const [r] = linhas<Record<string, unknown>>(
    await db().execute(sql`
      SELECT hospital_id, sector_id, type, unit, goal, variables, formula, goal_numeric, goal_direction, goal_tolerance,
             benchmark_value, benchmark_source, responsible_user_id, accreditation, template_slug, chart_type, category,
             decimal_places, description, created_by, deleted_at IS NOT NULL AS removido
        FROM doc_indicators WHERE id = ${id}`),
  );
  return { ...r, removido: Number(r!.removido) };
}

async function variaveis(id: number) {
  return linhas(
    await db().execute(sql`SELECT code, label, unit, display_order FROM doc_indicator_variables
                            WHERE indicator_id = ${id} ORDER BY display_order, id`),
  );
}

async function lancamentos(id: number) {
  const ls = linhas<Record<string, unknown>>(
    await db().execute(sql`
      SELECT d.id, DATE_FORMAT(d.reference_date, '%Y-%m-%d') AS data, d.value, d.observations, d.recorded_by,
             d.deleted_at IS NOT NULL AS removido
        FROM doc_indicator_data d WHERE d.indicator_id = ${id} ORDER BY d.reference_date, d.id`),
  );
  const r: Record<string, unknown>[] = [];
  for (const l of ls) {
    const vals = linhas<{ code: string; value: string }>(
      await db().execute(sql`SELECT v.code, dv.value FROM doc_indicator_data_values dv
                              JOIN doc_indicator_variables v ON v.id = dv.variable_id
                             WHERE dv.data_id = ${l.id as number} ORDER BY v.code`),
    );
    const { id: _id, ...resto } = l;
    r.push({ ...resto, removido: Number(resto.removido), valores: vals });
  }
  return r;
}

/** Os lançamentos sem a linha removida de 01/11/2026 (o relançamento dela diverge de propósito, XI24). */
async function lancamentosSemXI24(id: number) {
  return (await lancamentos(id)).filter((l) => l.data !== '2026-11-01');
}

async function acoes(id: number) {
  return linhas<Record<string, unknown>>(
    await db().execute(sql`
      SELECT title, description, action_type, root_cause, responsible, DATE_FORMAT(due_date, '%Y-%m-%d') AS prazo,
             status, created_by, verification, completed_at IS NOT NULL AS concluida, verified_at IS NOT NULL AS verificada,
             data_id
        FROM doc_indicator_actions WHERE indicator_id = ${id} ORDER BY title, id`),
  ).map((a) => ({ ...a, concluida: Number(a.concluida), verificada: Number(a.verificada) }));
}

async function marco(): Promise<number> {
  const [r] = linhas<{ m: number | null }>(await db().execute(sql`SELECT MAX(id) AS m FROM audit_log`));
  return Number(r?.m ?? 0);
}

/** As linhas novas de auditoria da pessoa, com os ids trocados por marcadores. */
async function auditoria(desde: number, trocas: Record<string, number>) {
  const r = await db()
    .select({
      acao: auditLog.action,
      modulo: auditLog.module,
      entidade: auditLog.entity,
      detalhes: auditLog.details,
    })
    .from(auditLog)
    .where(gt(auditLog.id, desde))
    .orderBy(auditLog.id);
  return r
    .filter((a) => a.modulo === 'documentos')
    .map((a) => {
      let d = a.detalhes ?? '';
      // Só as chaves que levam id: um "value=90" não vira marca quando o
      // lançamento removido tem o id 90 (o banco do e2e adianta os ids).
      for (const [marca, id] of Object.entries(trocas))
        d = d.replace(new RegExp(`(^|, )(id|indicator|data|action)=${id}(?=\\D|$)`, 'g'), `$1$2=${marca}`);
      return { ...a, detalhes: d };
    });
}

function camposPhp(nome: string, extra: CamposFormulario = {}): CamposFormulario {
  return {
    name: nome,
    type: 'monthly',
    unit: '%',
    goal: '95,5',
    goal_direction: 'higher_better',
    goal_tolerance: '0,5',
    formula: '(num / den) * 100',
    chart_type: 'bar',
    category: `${P}Qualidade`,
    decimal_places: '3',
    description: 'Fictício <b>com</b> tags & "aspas"',
    benchmark_value: '90',
    benchmark_source: 'ONA',
    responsible_user_id: String(pessoa),
    accreditation: 'JCI',
    sector_id: String(setor),
    var_code: ['num', 'den'],
    var_label: ['Conformes', 'Total'],
    var_unit: ['casos', ''],
    ...extra,
  };
}

function camposNode(
  nome: string,
  extra: Partial<Documentos.CamposIndicador> = {},
): Documentos.CamposIndicador {
  return {
    nome,
    periodicidade: 'monthly',
    unidade: '%',
    meta: '95,5',
    direcao: 'higher_better',
    tolerancia: '0,5',
    formula: '(num / den) * 100',
    tipoGrafico: 'bar',
    categoria: `${P}Qualidade`,
    casas: '3',
    descricao: 'Fictício <b>com</b> tags & "aspas"',
    referencia: '90',
    fonteReferencia: 'ONA',
    responsavelId: String(pessoa),
    acreditacao: 'JCI',
    setorId: String(setor),
    variaveis: [
      { codigo: 'num', rotulo: 'Conformes', unidade: 'casos' },
      { codigo: 'den', rotulo: 'Total', unidade: '' },
    ],
    ...extra,
  };
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads } });
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', raiz.ambientePhp, {
    raizPublica: raiz.publica,
  });
  setor = await criarSetor(db(), `${P}Enfermagem`, { codigo: 'ENF' });
  const hash = await gerarHashSenha(SENHA);
  const login = `${P}gestora`;
  pessoa = await criarUsuario(db(), {
    username: login,
    hash,
    nome: 'Gestora Fictícia',
    email: `${login}@example.com`,
  });
  await conceder(db(), 'user', pessoa, 'documentos', CHAVES);
  await vincular(db(), pessoa, setor);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, login, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(login, SENHA);
}, 90_000);

afterAll(async () => {
  const like = `${P}%`;
  await db()
    .execute(sql`DELETE v FROM doc_indicator_data_values v JOIN doc_indicator_data d ON d.id = v.data_id
                          JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${like}`);
  await db().execute(
    sql`DELETE d FROM doc_indicator_data d JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(
    sql`DELETE a FROM doc_indicator_actions a JOIN doc_indicators i ON i.id = a.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(
    sql`DELETE v FROM doc_indicator_variables v JOIN doc_indicators i ON i.id = v.indicator_id WHERE i.name LIKE ${like}`,
  );
  await db().execute(sql`DELETE FROM doc_indicators WHERE name LIKE ${like}`);
  await php?.parar();
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  await amb?.encerrar();
  raiz?.apagar();
});

describe('indicadores gêmeos: o mesmo gesto no PHP e no app grava as mesmas linhas', () => {
  let doPhp = 0;
  let doNode = 0;

  it('cadastro (DI27–DI34): linha do indicador, variáveis, aviso e auditoria', async () => {
    const m1 = await marco();
    const r = await cliente.postar(`${PHP}indicators/store`, camposPhp(`${P}Taxa (php)`));
    doPhp = await idPeloNome(`${P}Taxa (php)`);
    const aPhp = await auditoria(m1, { ID: doPhp });
    const m2 = await marco();
    const n = await pedir('POST', `${DOC}/indicadores`, camposNode(`${P}Taxa (node)`));
    expect(n.statusCode, n.body).toBe(200);
    doNode = n.json<Documentos.GravacaoIndicadorResposta>().id;
    const aNode = await auditoria(m2, { ID: doNode });
    expect(await indicador(doNode)).toEqual(await indicador(doPhp));
    expect(await variaveis(doNode)).toEqual(await variaveis(doPhp));
    expect(textoDosAvisos(r)).toContain(n.json<Documentos.GravacaoIndicadorResposta>().mensagem);
    expect(aNode.map((a) => ({ ...a, detalhes: a.detalhes.replace('(node)', '') }))).toEqual(
      aPhp.map((a) => ({ ...a, detalhes: a.detalhes.replace('(php)', '') })),
    );
  });

  it('validação: o mesmo aviso de erro e nada gravado', async () => {
    const r = await cliente.postar(`${PHP}indicators/store`, camposPhp('', { formula: 'num +' }));
    const n = await pedir('POST', `${DOC}/indicadores`, camposNode('', { formula: 'num +' }));
    expect(n.statusCode).toBe(422);
    const textoPhp = textoDosAvisos(r);
    for (const e of n.json<Documentos.ErroValidacaoDocumento>().erros) expect(textoPhp).toContain(e);
  });

  it('edição (DI35): trocar campos e uma variável; as mesmas linhas', async () => {
    const extraPhp = {
      id: String(doPhp),
      unit: 'pontos',
      goal: '80',
      var_label: ['Conformes (rev.)', 'Total'],
    };
    const r = await cliente.postar(`${PHP}indicators/update`, camposPhp(`${P}Taxa (php)`, extraPhp));
    const n = await pedir('PUT', `${DOC}/indicadores/${doNode}`, {
      ...camposNode(`${P}Taxa (node)`, { unidade: 'pontos', meta: '80' }),
      variaveis: [
        { codigo: 'num', rotulo: 'Conformes (rev.)', unidade: 'casos' },
        { codigo: 'den', rotulo: 'Total', unidade: '' },
      ],
    });
    expect(n.statusCode, n.body).toBe(200);
    expect(await indicador(doNode)).toEqual(await indicador(doPhp));
    expect(await variaveis(doNode)).toEqual(await variaveis(doPhp));
    expect(textoDosAvisos(r)).toContain(n.json<Documentos.GravacaoIndicadorResposta>().mensagem);
  });

  it('lançamentos (DI60–DI66): fórmula, vírgula decimal, correção na mesma data, remoção; auditoria', async () => {
    const m1 = await marco();
    const lancarPhp = (data: string, num: string, den: string, obs = '') =>
      cliente.postar(`${PHP}indicators/store_data`, {
        indicator_id: String(doPhp),
        reference_date: data,
        observations: obs,
        'var_values[num]': num,
        'var_values[den]': den,
      });
    const lancarNode = (data: string, num: string, den: string, obs = '') =>
      pedir('POST', `${DOC}/indicadores/${doNode}/lancamentos`, {
        data,
        observacoes: obs,
        valoresVariaveis: { num, den },
      });
    for (const [data, num, den, obs] of [
      ['2026-09-01', '3', '1250', 'Fictícia <i>obs</i>'],
      ['2026-10-01', '2,5', '7', ''],
      ['2026-11-01', '9', '10', ''],
      ['2026-10-01', '5', '7', 'corrigida'],
    ] as const) {
      const a = await lancarPhp(data, num, den, obs);
      const b = await lancarNode(data, num, den, obs);
      expect(b.statusCode, b.body).toBe(200);
      expect(textoDosAvisos(a)).toContain(b.json<Documentos.GravacaoLancamentoResposta>().mensagem);
    }
    expect(await lancamentos(doNode)).toEqual(await lancamentos(doPhp));
    const [remPhp] = linhas<{ id: number }>(
      await db().execute(
        sql`SELECT id FROM doc_indicator_data WHERE indicator_id = ${doPhp} AND reference_date = '2026-11-01'`,
      ),
    );
    const [remNode] = linhas<{ id: number }>(
      await db().execute(
        sql`SELECT id FROM doc_indicator_data WHERE indicator_id = ${doNode} AND reference_date = '2026-11-01'`,
      ),
    );
    await cliente.postar(`${PHP}indicators/delete_data`, {
      data_id: String(remPhp!.id),
      indicator_id: String(doPhp),
    });
    const del = await pedir('DELETE', `${DOC}/indicadores/${doNode}/lancamentos/${remNode!.id}`);
    expect(del.statusCode, del.body).toBe(200);
    expect(await lancamentos(doNode)).toEqual(await lancamentos(doPhp));
    const aPhp = (await auditoria(m1, { IP: doPhp, DP: remPhp!.id })).filter((a) =>
      a.detalhes.includes('indicator=IP'),
    );
    const aNode = (await auditoria(m1, { IP: doNode, DP: remNode!.id })).filter((a) =>
      a.detalhes.includes('indicator=IP'),
    );
    const semIdDoLancamento = (xs: typeof aPhp) =>
      xs.map((a) => ({ ...a, detalhes: a.detalhes.replace(/data=\d+/, 'data=N') }));
    expect(semIdDoLancamento(aNode)).toEqual(semIdDoLancamento(aPhp));
    expect(aNode.some((a) => a.acao === 'indicator_data_deleted' && a.detalhes.includes('data=DP'))).toBe(
      true,
    );
  });

  it('XI24: relançar a data removida — o PHP recusa ("Erro ao salvar dados."), o app reaproveita a linha', async () => {
    const r = await cliente.postar(`${PHP}indicators/store_data`, {
      indicator_id: String(doPhp),
      reference_date: '2026-11-01',
      'var_values[num]': '1',
      'var_values[den]': '2',
    });
    const n = await pedir('POST', `${DOC}/indicadores/${doNode}/lancamentos`, {
      data: '2026-11-01',
      valoresVariaveis: { num: '1', den: '2' },
    });
    const textoPhp = textoDosAvisos(r);
    if (textoPhp.includes(Documentos.MENSAGENS_INDICADORES.erroLancar)) {
      const reaproveitado = n.json<Documentos.GravacaoLancamentoResposta>();
      expect(reaproveitado).toMatchObject({ reaproveitado: true });
      // Volta os gêmeos ao mesmo estado visível (a linha removida dos dois lados).
      const del = await pedir('DELETE', `${DOC}/indicadores/${doNode}/lancamentos/${reaproveitado.id}`);
      expect(del.statusCode, del.body).toBe(200);
    } else {
      // um PHP que já reaproveite: os dois lados iguais
      expect(await lancamentos(doNode)).toEqual(await lancamentos(doPhp));
    }
  });

  it('importação CSV (DI71–DI74): as mesmas linhas e os mesmos números na auditoria', async () => {
    const csv = Buffer.from(
      'data;num;den;observacoes\n01/08/2026;2;100;Fictícia\n2026-07-01;1,5;100;\nxx;1;1;\n',
      'utf8',
    );
    const m1 = await marco();
    await cliente.postar(`${PHP}indicators/import&id=${doPhp}`, {
      csv_file: new File([csv], 'dados.csv', { type: 'text/csv' }),
    });
    const aPhp = await auditoria(m1, { IP: doPhp });
    const m2 = await marco();
    const mp = multipart({}, { arquivo: { nome: 'dados.csv', tipo: 'text/csv', bytes: csv } });
    const n = await amb.app.inject({
      method: 'POST',
      url: `${DOC}/indicadores/${doNode}/importacao`,
      cookies: comSessao(sessao).cookies,
      headers: { ...comSessao(sessao).headers, ...mp.headers },
      payload: mp.payload,
    });
    expect(n.statusCode, n.body).toBe(200);
    const aNode = await auditoria(m2, { IP: doNode });
    expect(aNode.filter((a) => a.acao === 'indicator_imported')).toEqual(
      aPhp.filter((a) => a.acao === 'indicator_imported'),
    );
    expect(await lancamentosSemXI24(doNode)).toEqual(await lancamentosSemXI24(doPhp));
  });

  it('exportação CSV (DI68): os mesmos bytes', async () => {
    const a = await cliente.baixar(`${PHP}indicators/export&id=${doPhp}&format=csv`);
    const b = await pedir('GET', `${DOC}/indicadores/${doNode}/exportar?formato=csv`);
    expect(a.status).toBe(200);
    expect(b.statusCode).toBe(200);
    expect(Buffer.from(b.rawPayload).toString('utf8')).toBe(a.bytes.toString('utf8'));
  });

  it('planos de ação (DI83–DI85): criar, trocar situação com verificação, revincular; as mesmas linhas', async () => {
    const outroPhp = await cliente.postar(`${PHP}indicators/store`, camposPhp(`${P}Outro (php)`));
    expect(outroPhp.status).toBe(302);
    const outroP = await idPeloNome(`${P}Outro (php)`);
    const outroN = (await pedir('POST', `${DOC}/indicadores`, camposNode(`${P}Outro (node)`))).json<{
      id: number;
    }>().id;
    const acao = {
      title: `${P}Revisar protocolo`,
      description: 'Descrição fictícia',
      action_type: 'preventive',
      root_cause: 'Causa fictícia',
      responsible: 'Equipe fictícia',
      due_date: '2027-01-15',
    };
    const r = await cliente.postar(`${PHP}indicators/action_store`, { indicator_id: String(doPhp), ...acao });
    const n = await pedir('POST', `${DOC}/planos-de-acao`, {
      indicadorId: String(doNode),
      titulo: acao.title,
      descricao: acao.description,
      tipo: acao.action_type,
      causaRaiz: acao.root_cause,
      responsavel: acao.responsible,
      prazo: acao.due_date,
    });
    expect(n.statusCode, n.body).toBe(200);
    expect(textoDosAvisos(r)).toContain(n.json<Documentos.MensagemResposta>().mensagem);
    expect(await acoes(doNode)).toEqual(await acoes(doPhp));
    const idAcao = async (ind: number) =>
      Number(
        linhas<{ id: number }>(
          await db().execute(sql`SELECT id FROM doc_indicator_actions WHERE indicator_id = ${ind}`),
        )[0]!.id,
      );
    const aP = await idAcao(doPhp);
    const aN = await idAcao(doNode);
    await cliente.postar(`${PHP}indicators/action_update_status`, {
      action_id: String(aP),
      new_status: 'done',
      verification: 'Verificada (fictícia)',
    });
    const s = await pedir('POST', `${DOC}/planos-de-acao/${aN}/situacao`, {
      situacao: 'done',
      verificacao: 'Verificada (fictícia)',
    });
    expect(s.statusCode, s.body).toBe(200);
    expect(await acoes(doNode)).toEqual(await acoes(doPhp));
    await cliente.postar(`${PHP}indicators/action-relink`, {
      action_id: String(aP),
      indicator_id: String(outroP),
    });
    const v = await pedir('POST', `${DOC}/planos-de-acao/${aN}/vinculo`, { indicadorId: String(outroN) });
    expect(v.statusCode, v.body).toBe(200);
    expect(await acoes(outroN)).toEqual(await acoes(outroP));
    expect(await acoes(doNode)).toEqual([]);
    expect(await acoes(doPhp)).toEqual([]);
  });
});

describe('interoperação: o que um lado grava, o outro lê e continua', () => {
  it('indicador do PHP: o app edita, lança e mostra; indicador do app: o PHP lança e mostra', async () => {
    await cliente.postar(`${PHP}indicators/store`, camposPhp(`${P}Interop (php)`));
    const doPhp = await idPeloNome(`${P}Interop (php)`);
    const n = await pedir('POST', `${DOC}/indicadores/${doPhp}/lancamentos`, {
      data: '2026-05-01',
      valoresVariaveis: { num: '1', den: '4' },
    });
    expect(n.statusCode, n.body).toBe(200);
    const pagina = await cliente.get(`${PHP}indicators/view&id=${doPhp}`);
    expect(pagina.status).toBe(200);
    expect(pagina.corpo).toContain('01/05/2026');
    expect(pagina.corpo).toContain('25,000');
    const e = await pedir(
      'PUT',
      `${DOC}/indicadores/${doPhp}`,
      camposNode(`${P}Interop (php)`, { unidade: 'taxa' }),
    );
    expect(e.statusCode, e.body).toBe(200);

    const criado = await pedir('POST', `${DOC}/indicadores`, camposNode(`${P}Interop (node)`));
    const doNode = criado.json<{ id: number }>().id;
    await cliente.postar(`${PHP}indicators/store_data`, {
      indicator_id: String(doNode),
      reference_date: '2026-06-01',
      'var_values[num]': '3',
      'var_values[den]': '4',
    });
    const v = (await pedir('GET', `${DOC}/indicadores/${doNode}`)).json<Documentos.DetalheIndicador>();
    expect(v.lancamentos.map((l) => [l.data, l.valor])).toEqual([['2026-06-01', '75.0000']]);
    expect(v.lancamentos[0]!.variaveis).toEqual({ num: '3.000000', den: '4.000000' });
  });
});
