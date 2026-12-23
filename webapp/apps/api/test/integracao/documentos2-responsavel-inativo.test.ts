/**
 * web1-03 (revisão 1 da parte 2): o responsável gravado que ficou inativo
 * vem no formulário de edição, marcado (como o setor inativo de XI4). Sem
 * isso o campo abria em "— Não definido —" e "Atualizar" sem mexer em nada
 * apagava o responsável do indicador.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Documentos } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarSetor, limparDocumentos, vincular } from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'tdoc2ri_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;
let amb: AmbienteTeste;
let sessao: Sessao;
let setor = 0;
let responsavel = 0;
const db = () => amb.deps.banco.db;

async function pedir(method: 'GET' | 'POST' | 'PUT', url: string, json?: unknown) {
  const base = comSessao(sessao);
  return amb.app.inject({
    method,
    url,
    cookies: base.cookies,
    headers: { ...base.headers, ...(json !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(json !== undefined ? { payload: JSON.stringify(json) } : {}),
  });
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(db(), P);
  setor = await criarSetor(db(), `${P}Setor`, { codigo: 'TRI' });
  const login = `${P}gestora`;
  const id = await criarUsuario(db(), {
    username: login,
    hash: await gerarHashSenha(SENHA),
    nome: 'Gestora Fictícia',
    email: `${login}@example.com`,
  });
  await conceder(db(), 'user', id, 'documentos', ['indicators.view', 'indicators.create', 'indicators.edit']);
  await vincular(db(), id, setor);
  responsavel = await criarUsuario(db(), {
    username: `${P}resp`,
    hash: await gerarHashSenha(SENHA),
    nome: 'Responsável Fictício',
    email: `${P}resp@example.com`,
  });
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, login, SENHA)).sessao!;
}, 60_000);

afterAll(async () => {
  await db().execute(sql`DELETE FROM doc_indicators WHERE name LIKE ${`${P}%`}`);
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  await amb?.encerrar();
});

describe('web1-03: responsável inativo no formulário de edição', () => {
  it('vem marcado como inativo, e "Atualizar" sem mexer mantém o responsável', async () => {
    const campos: Documentos.CamposIndicador = {
      nome: `${P}Indicador`, periodicidade: 'monthly', unidade: '%', meta: '90', direcao: 'higher_better',
      tolerancia: '', formula: '', tipoGrafico: 'line', categoria: '', casas: '2', descricao: '',
      referencia: '', fonteReferencia: '', responsavelId: String(responsavel), acreditacao: '',
      setorId: String(setor), variaveis: [],
    }; // prettier-ignore
    const c = await pedir('POST', `${DOC}/indicadores`, campos);
    expect(c.statusCode, c.body).toBe(200);
    const id = c.json<Documentos.GravacaoIndicadorResposta>().id;

    const ativo = await pedir('GET', `${DOC}/indicadores/${id}/formulario`);
    const antes = ativo.json<Documentos.DadosFormularioIndicador>();
    expect(antes.responsaveis.find((u) => u.id === responsavel)).toMatchObject({ inativo: false });

    await db().execute(sql`UPDATE users SET active = 0 WHERE id = ${responsavel}`);
    const f = await pedir('GET', `${DOC}/indicadores/${id}/formulario`);
    expect(f.statusCode, f.body).toBe(200);
    const dados = f.json<Documentos.DadosFormularioIndicador>();
    expect(dados.campos.responsavelId).toBe(String(responsavel));
    // O gravado é uma das opções (o <select> abre nele), marcado; só ele entre os inativos.
    expect(dados.responsaveis.filter((u) => u.inativo)).toEqual([
      { id: responsavel, nome: 'Responsável Fictício', inativo: true },
    ]);

    const u = await pedir('PUT', `${DOC}/indicadores/${id}`, dados.campos);
    expect(u.statusCode, u.body).toBe(200);
    const [r] = (await db().execute(
      sql`SELECT responsible_user_id AS r FROM doc_indicators WHERE id = ${id}`,
    )) as unknown as [{ r: number | null }[]];
    expect(Number(r[0]!.r)).toBe(responsavel);

    // O formulário de um indicador novo continua só com os ativos.
    const novo = await pedir('GET', `${DOC}/indicadores/formulario`);
    expect(novo.statusCode, novo.body).toBe(200);
    expect(novo.json<Documentos.DadosFormularioIndicador>().responsaveis.some((x) => x.inativo)).toBe(false);
  });
});
