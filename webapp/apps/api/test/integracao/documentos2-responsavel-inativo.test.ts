/**
 * web1-03 (revisão 1 da parte 2): o responsável gravado que ficou inativo
 * vem no formulário de edição, marcado (como o setor inativo de XI4). Sem
 * isso o campo abria em "— Não definido —" e "Atualizar" sem mexer em nada
 * apagava o responsável do indicador (PDI24). Junção ao principal
 * (24/12/2026): um responsável inativo novo não entra; um id que não existe
 * segue o PHP (a chave estrangeira recusa a gravação e nada muda).
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Documentos } from '@unificar/shared';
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
    await db().execute(sql`UPDATE users SET active = 1 WHERE id = ${responsavel}`);
  });

  // Decisão do dono de 23/12/2026 (plano §10, item 5): o gravado continua
  // mesmo inativo, mas um inativo NOVO não entra — nem no cadastro nem
  // trocando o responsável na edição (o <select> só lista os ativos; pela
  // API, o campo fica "Não definido", como o setor de XI4).
  it('um responsável inativo novo não é gravado, no cadastro nem na edição', async () => {
    const outro = await criarUsuario(db(), {
      username: `${P}outro`,
      hash: await gerarHashSenha(SENHA),
      nome: 'Outro Fictício',
      email: `${P}outro@example.com`,
    });
    await db().execute(sql`UPDATE users SET active = 0 WHERE id = ${outro}`);
    const gravadoDe = async (id: number) => {
      const [r] = (await db().execute(
        sql`SELECT responsible_user_id AS r FROM doc_indicators WHERE id = ${id}`,
      )) as unknown as [{ r: number | null }[]];
      return r[0]!.r === null ? null : Number(r[0]!.r);
    };
    const campos: Documentos.CamposIndicador = {
      nome: `${P}Novo inativo`, periodicidade: 'monthly', unidade: '%', meta: '90', direcao: 'higher_better',
      tolerancia: '', formula: '', tipoGrafico: 'line', categoria: '', casas: '2', descricao: '',
      referencia: '', fonteReferencia: '', responsavelId: String(outro), acreditacao: '',
      setorId: String(setor), variaveis: [],
    }; // prettier-ignore
    const c = await pedir('POST', `${DOC}/indicadores`, campos);
    expect(c.statusCode, c.body).toBe(200);
    const id = c.json<Documentos.GravacaoIndicadorResposta>().id;
    expect(await gravadoDe(id)).toBeNull();

    // Com um ativo gravado, trocar por um inativo também não grava (vira "sem responsável").
    const comAtivo = await pedir('PUT', `${DOC}/indicadores/${id}`, {
      ...campos,
      responsavelId: String(responsavel),
    });
    expect(comAtivo.statusCode, comAtivo.body).toBe(200);
    expect(await gravadoDe(id)).toBe(responsavel);
    const troca = await pedir('PUT', `${DOC}/indicadores/${id}`, campos);
    expect(troca.statusCode, troca.body).toBe(200);
    expect(await gravadoDe(id)).toBeNull();
  });

  // Um id que não existe não é "inativo": segue o caminho do PHP — vai para a
  // gravação e a chave estrangeira de responsible_user_id recusa, com a
  // mensagem de erro do PHP; nada é gravado nem trocado (o diferencial de
  // regras confere a mesma resposta no PHP de verdade).
  it('um responsável que não existe: a chave estrangeira recusa, como no PHP, e nada muda', async () => {
    const [m] = (await db().execute(sql`SELECT COALESCE(MAX(id), 0) + 1000 AS n FROM users`)) as unknown as [
      { n: number }[],
    ];
    const inexistente = String(Number(m[0]!.n));
    const nome = `${P}Inexistente`;
    const campos: Documentos.CamposIndicador = {
      nome, periodicidade: 'monthly', unidade: '%', meta: '90', direcao: 'higher_better',
      tolerancia: '', formula: '', tipoGrafico: 'line', categoria: '', casas: '2', descricao: '',
      referencia: '', fonteReferencia: '', responsavelId: inexistente, acreditacao: '',
      setorId: String(setor), variaveis: [],
    }; // prettier-ignore
    const contar = async () => {
      const [r] = (await db().execute(
        sql`SELECT COUNT(*) AS n FROM doc_indicators WHERE name = ${nome}`,
      )) as unknown as [{ n: number }[]];
      return Number(r[0]!.n);
    };
    const c = await pedir('POST', `${DOC}/indicadores`, campos);
    expect(c.statusCode, c.body).toBe(500);
    expect(c.json<{ mensagem: string }>().mensagem).toBe(Documentos.MENSAGENS_INDICADORES.erroCriar);
    expect(await contar()).toBe(0);

    // Na edição, o responsável gravado continua e o indicador não muda.
    const ok = await pedir('POST', `${DOC}/indicadores`, { ...campos, responsavelId: String(responsavel) });
    expect(ok.statusCode, ok.body).toBe(200);
    const id = ok.json<Documentos.GravacaoIndicadorResposta>().id;
    const u = await pedir('PUT', `${DOC}/indicadores/${id}`, { ...campos, meta: '80' });
    expect(u.statusCode, u.body).toBe(500);
    expect(u.json<{ mensagem: string }>().mensagem).toBe(Documentos.MENSAGENS_INDICADORES.erroAtualizar);
    const [r] = (await db().execute(
      sql`SELECT responsible_user_id AS r, goal AS g FROM doc_indicators WHERE id = ${id}`,
    )) as unknown as [{ r: number | null; g: string | null }[]];
    expect([Number(r[0]!.r), r[0]!.g]).toEqual([responsavel, '90']);
  });
});
