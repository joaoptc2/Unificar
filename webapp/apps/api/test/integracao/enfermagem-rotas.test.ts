/**
 * Rotas da Busca Fonada da CCIH, de ponta a ponta (inject) —
 * docs/porte-enfermagem.md §7.3:
 *  - matriz de permissões de cada rota (sem acesso, só ver, operador, CCIH,
 *    só importar, só listas, só exportar, administrador global) e módulo
 *    desativado; CSRF; 404 e a ordem 403 → 404 (XE18);
 *  - `Cache-Control: no-store` em toda resposta (XE6);
 *  - gravações da ficha, cadastro, listas e importação com as mensagens e as
 *    linhas gravadas; auditoria só com ids (XE1); log sem dado de paciente
 *    (XE16);
 *  - tetos: lista acima de PE7, arquivo acima de 5 MiB, 10 001 linhas, duas
 *    importações ao mesmo tempo, falha de banco no meio (XE8); vagas dos
 *    cálculos (XE20: painel, lista calculada e relatório esperam na fila ou
 *    recebem 503; o resto não espera);
 *  - exclusão sem confirmação (XE4); janela de vigilância (XE2); filtros
 *    "fila" e "retorno vencido" (XE13); ano do filtro de mês (XE14);
 *  - tradutor dos endereços antigos (EF85, XE3);
 *  - revisão, rodada 1: ações da ficha pedem ccih.view além da chave da
 *    ação (seg1-02); ficha com as últimas TENTATIVAS_NA_FICHA e o total
 *    (carga1-02); vagas por pessoa e desistência na fila (carga1-03); painel
 *    em lotes (carga1-07); importação com aspa solta sem travar o processo
 *    (seg1-01).
 */
import { Writable } from 'node:stream';
import { createConnection } from 'mysql2/promise';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { EventEmitter } from 'node:events';
import { and, desc, eq, gt, gte, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, enfCirurgias, enfMedicos, enfProcedimentos, enfTentativas } from '@unificar/db';
import { Enfermagem, Nucleo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { TRAVA_IMPORTACAO } from '../../src/modulos/enfermagem/rotas';
import { lerConfigRegras, tentativasEmBloco } from '../../src/modulos/enfermagem/consultas';
import { derivar, somarDias } from '../../src/modulos/enfermagem/regras';
import { calculos, comVaga, VagasPorPessoa } from '../../src/modulos/enfermagem/vagas';
import { hojeSaoPaulo } from '../../src/nucleo/datas';
import { Vagas } from '../../src/nucleo/documentos/carga';
import { traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  criarCirurgia,
  criarTentativa,
  definirConfigEnf,
  diasAtras,
  limparEnfermagem,
  tentativasDe,
} from '../apoio/enfermagem';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';

const E = Enfermagem;
const M = E.MENSAGENS_ENFERMAGEM;
const P = 'enf5rt_';
/** O paciente dos testes: fictício, com o prefixo (a limpeza apaga só estes). */
const PAC = 'ENF5RT_';
const SENHA = 'Senha@Forte1';
const BASE = `${API}/enfermagem`;

const linhasDoLog: string[] = [];
const destino = new Writable({
  write(pedaco: Buffer, _c, feito) {
    linhasDoLog.push(pedaco.toString());
    feito();
  },
});

let amb: AmbienteTeste;
const sessoes: Record<string, Sessao> = {};
const ids: Record<string, number> = {};

const PERFIS: Record<string, readonly string[] | 'admin'> = {
  semAcesso: [],
  ver: ['ccih.view'],
  operador: ['ccih.view', 'ccih.manage', 'ccih.export'],
  ccih: ['ccih.view', 'ccih.manage', 'ccih.classify', 'ccih.import', 'ccih.export', 'ccih.config'],
  importar: ['ccih.import'],
  listas: ['ccih.config'],
  exportar: ['ccih.export'],
  // seg1-02: uma chave só, sem ccih.view (o PHP responde 403 às ações da ficha).
  soManage: ['ccih.manage'],
  soClassify: ['ccih.classify'],
  admin: 'admin',
};

beforeAll(async () => {
  amb = await montarAmbiente({ modulos: MODULOS, logger: { level: 'info', stream: destino } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparEnfermagem(db, PAC);
  await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.resultadosEncerram.chave, undefined);
  await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.chave, undefined);
  const hash = await gerarHashSenha(SENHA);
  for (const [nome, chaves] of Object.entries(PERFIS)) {
    const id = await criarUsuario(db, { username: `${P}${nome}`, hash, admin: chaves === 'admin' });
    if (chaves !== 'admin') await conceder(db, 'user', id, 'enfermagem', chaves);
    ids[nome] = id;
    await limparTentativas(amb.deps);
    sessoes[nome] = (await entrar(amb.app, `${P}${nome}`, SENHA)).sessao!;
  }
}, 60_000);

afterAll(async () => {
  const db = amb.deps.banco.db;
  await limparEnfermagem(db, PAC);
  await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.resultadosEncerram.chave, undefined);
  await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.chave, undefined);
  await definirModuloAtivo(db, 'enfermagem', true);
  await db.execute(sql`DELETE FROM modules WHERE slug = 'enfermagem'`);
  await limparFixtures(db, P);
  await amb.encerrar();
});

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';
function pedir(
  perfil: string,
  metodo: Metodo,
  caminho: string,
  corpo?: unknown,
  extra: Record<string, string> = {},
) {
  return amb.app.inject({
    method: metodo,
    url: `${BASE}${caminho}`,
    ...comSessao(sessoes[perfil]!, extra),
    ...(corpo !== undefined ? { payload: corpo as object } : {}),
  });
}

// ---------------------------------------------------------------------------
// Permissões, CSRF, módulo desativado, no-store
// ---------------------------------------------------------------------------

describe('matriz de permissões', () => {
  let cid: number;
  beforeAll(async () => {
    cid = await criarCirurgia(amb.deps.banco.db, { paciente: `${PAC}MATRIZ`, protese: 1, prazoDias: 90 });
  });

  // [método, caminho, corpo, quem passa]
  const rotas = (): [Metodo, string, unknown, string[]][] => {
    const ver = ['ver', 'operador', 'ccih', 'admin'];
    // As ações da ficha pedem ccih.view e a chave da ação (seg1-02); o
    // cadastro e a edição só ccih.manage (editar.php), como as opções do cadastro.
    const mexer = ['operador', 'ccih', 'admin'];
    const cadastro = [...mexer, 'soManage'];
    return [
      ['GET', '/painel', undefined, ver],
      ['POST', '/cirurgias/consulta', {}, ver],
      ['GET', '/opcoes', undefined, [...ver, 'soManage']],
      ['GET', `/cirurgias/${cid}`, undefined, ver],
      ['POST', '/cirurgias', {}, cadastro],
      ['PUT', `/cirurgias/${cid}`, {}, cadastro],
      ['DELETE', `/cirurgias/${cid}`, {}, mexer],
      ['POST', `/cirurgias/${cid}/tentativas`, {}, mexer],
      ['PUT', `/cirurgias/${cid}/questionario`, {}, mexer],
      ['PUT', `/cirurgias/${cid}/retornos/60`, {}, mexer],
      ['PUT', `/cirurgias/${cid}/avaliacao`, { classificacao: 'em_investigacao' }, ['ccih', 'admin']],
      ['GET', '/relatorio', undefined, ver],
      ['GET', '/importacao/modelo', undefined, ['importar', 'ccih', 'admin']],
      ['GET', '/listas', undefined, ['listas', 'ccih', 'admin']],
      ['POST', '/listas/procedimentos', { nome: '' }, ['listas', 'ccih', 'admin']],
      ['POST', '/listas/procedimentos/999999/alternar', undefined, ['listas', 'ccih', 'admin']],
      ['DELETE', '/listas/procedimentos/999999', undefined, ['listas', 'ccih', 'admin']],
      ['POST', '/listas/medicos', { nome: '' }, ['listas', 'ccih', 'admin']],
      ['POST', '/listas/medicos/999999/alternar', undefined, ['listas', 'ccih', 'admin']],
      ['DELETE', '/listas/medicos/999999', undefined, ['listas', 'ccih', 'admin']],
    ];
  };

  it('cada rota × cada perfil: 403 com a mensagem padrão para quem não tem a chave, outro código para quem tem', async () => {
    for (const [metodo, caminho, corpo, passam] of rotas()) {
      for (const perfil of Object.keys(PERFIS)) {
        const r = await pedir(perfil, metodo, caminho, corpo);
        expect(r.headers['cache-control'], `${metodo} ${caminho} ${perfil}`).toBe('no-store');
        if (passam.includes(perfil)) {
          expect(r.statusCode, `${metodo} ${caminho} ${perfil}`).not.toBe(403);
        } else {
          expect(r.statusCode, `${metodo} ${caminho} ${perfil}`).toBe(403);
          expect(r.json()).toEqual({ erro: 'permissao', mensagem: M.semPermissao });
        }
      }
    }
    // A importação (multipart): sem arquivo, quem tem a chave recebe 422; os outros, 403.
    for (const perfil of Object.keys(PERFIS)) {
      const mp = multipart({ outro: 'x' });
      const r = await pedir(perfil, 'POST', '/importacao', mp.payload, mp.headers);
      expect(r.headers['cache-control'], `POST /importacao ${perfil}`).toBe('no-store');
      expect(r.statusCode, `POST /importacao ${perfil}`).toBe(
        ['importar', 'ccih', 'admin'].includes(perfil) ? 422 : 403,
      );
    }
    // A cirurgia da matriz foi apagada sem confirmação? Não: o DELETE sem EXCLUIR recusa.
    expect(await amb.deps.banco.db.select().from(enfCirurgias).where(eq(enfCirurgias.id, cid))).toHaveLength(
      1,
    );
  });

  it('POST sem o token CSRF → 403 antes de qualquer gravação; importação também', async () => {
    const r = await amb.app.inject({
      method: 'POST',
      url: `${BASE}/cirurgias`,
      cookies: { unificar_sessao: sessoes.ccih!.cookie },
      payload: { dataCirurgia: diasAtras(1), paciente: `${PAC}CSRF`, medico: 'X', procedimento: 'Y' },
    });
    expect(r.statusCode).toBe(403);
    expect(r.json<{ erro: string }>().erro).toBe('csrf');
    expect(
      await amb.deps.banco.db
        .select()
        .from(enfCirurgias)
        .where(eq(enfCirurgias.paciente, `${PAC}CSRF`)),
    ).toEqual([]);
  });

  it('sem sessão → 401; módulo desativado → 404 em todas as rotas, antes da sessão e da permissão', async () => {
    const semSessao = await amb.app.inject({ method: 'GET', url: `${BASE}/painel` });
    expect(semSessao.statusCode).toBe(401);
    await definirModuloAtivo(amb.deps.banco.db, 'enfermagem', false);
    try {
      for (const [metodo, caminho, corpo] of rotas()) {
        for (const perfil of ['semAcesso', 'ccih', 'admin']) {
          const r = await pedir(perfil, metodo, caminho, corpo);
          expect(r.statusCode, `${metodo} ${caminho}`).toBe(404);
          expect(r.json()).toEqual({ erro: 'nao_encontrado', mensagem: M.moduloDesativado });
        }
      }
      const anonimo = await amb.app.inject({ method: 'GET', url: `${BASE}/painel` });
      expect(anonimo.statusCode).toBe(404);
    } finally {
      await definirModuloAtivo(amb.deps.banco.db, 'enfermagem', true);
    }
  });

  it('XE18: permissão antes da existência; id inexistente ou malformado → 404 "Cirurgia não encontrada."', async () => {
    expect((await pedir('ver', 'PUT', '/cirurgias/999999999/questionario', {})).statusCode).toBe(403);
    for (const id of ['999999999', '0', '-3', 'abc', '12abc', '1e3']) {
      const r = await pedir('ccih', 'GET', `/cirurgias/${id}`);
      expect(r.statusCode, id).toBe(404);
      expect(r.json()).toEqual({ erro: 'nao_encontrado', mensagem: M.cirurgiaNaoEncontrada });
      const g = await pedir('ccih', 'POST', `/cirurgias/${id}/tentativas`, { resultado: 'caixa' });
      expect(g.statusCode, id).toBe(404);
    }
  });

  it('seg1-02: só ccih.manage ou só ccih.classify → 403 nas ações da ficha (também com id inexistente), nada gravado', async () => {
    const db = amb.deps.banco.db;
    const id = await criarCirurgia(db, {
      paciente: `${PAC}SEG102`,
      dataCirurgia: diasAtras(95),
      protese: 1,
      prazoDias: 90,
    });
    const antes = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id));
    const gestos: [string, Metodo, string, unknown][] = [
      ['soManage', 'POST', `/cirurgias/${id}/tentativas`, { resultado: 'nao_atendeu' }],
      [
        'soManage',
        'PUT',
        `/cirurgias/${id}/questionario`,
        { febre: '1', vermelhidao: '1', dor: '1', secrecao: 'pus' },
      ],
      ['soManage', 'PUT', `/cirurgias/${id}/retornos/60`, { resultado: 'atendeu', sinais: '1' }],
      ['soManage', 'DELETE', `/cirurgias/${id}`, { confirmacao: 'EXCLUIR' }],
      ['soManage', 'DELETE', '/cirurgias/999999999', { confirmacao: 'EXCLUIR' }],
      ['soManage', 'POST', '/cirurgias/999999999/tentativas', { resultado: 'caixa' }],
      ['soClassify', 'PUT', `/cirurgias/${id}/avaliacao`, { classificacao: 'isc_orgao', notificado: 'nao' }],
      ['soClassify', 'PUT', '/cirurgias/999999999/avaliacao', { classificacao: 'isc_orgao' }],
    ];
    for (const [perfil, metodo, caminho, corpo] of gestos) {
      const r = await pedir(perfil, metodo, caminho, corpo);
      expect(r.statusCode, `${perfil} ${metodo} ${caminho}`).toBe(403);
      expect(r.json()).toEqual({ erro: 'permissao', mensagem: M.semPermissao });
    }
    expect(await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id))).toEqual(antes);
    expect(await tentativasDe(db, [id])).toEqual([]);
    // Com ccih.view junto, as mesmas chaves gravam (o operador e a CCIH da matriz).
    expect(
      (await pedir('operador', 'POST', `/cirurgias/${id}/tentativas`, { resultado: 'caixa' })).statusCode,
    ).toBe(200);
    // Cadastro e edição continuam só com ccih.manage (editar.php não pede ccih.view).
    const edicao = await pedir('soManage', 'PUT', `/cirurgias/${id}`, {
      dataCirurgia: diasAtras(95),
      paciente: `${PAC}SEG102`,
      medico: 'DR. FICTICIO',
      procedimento: 'ABDOMINOPLASTIA',
      protese: true,
    });
    expect(edicao.statusCode).toBe(200);
  });

  it('menu: a seção sai mesmo vazia (só ccih.export), com os itens de cada chave', () => {
    const m = MODULOS.find((x) => x.slug === 'enfermagem')!;
    expect(m.menu(() => false)).toEqual([{ titulo: 'Busca Fonada da CCIH', itens: [] }]);
    expect(m.menu((k) => k === 'ccih.import')[0]!.itens.map((i) => i.rota)).toEqual(['/enfermagem/importar']);
  });
});

// ---------------------------------------------------------------------------
// Cadastro e edição (EF56-EF63)
// ---------------------------------------------------------------------------

async function marcoAuditoria(): Promise<number> {
  const [a] = await amb.deps.banco.db
    .select({ id: auditLog.id })
    .from(auditLog)
    .orderBy(desc(auditLog.id))
    .limit(1);
  return a?.id ?? 0;
}

async function auditoriaDepois(marco: number) {
  return amb.deps.banco.db
    .select({
      userId: auditLog.userId,
      module: auditLog.module,
      action: auditLog.action,
      entity: auditLog.entity,
      entityId: auditLog.entityId,
      details: auditLog.details,
    })
    .from(auditLog)
    .where(and(gt(auditLog.id, marco), like(auditLog.action, 'enf.%')))
    .orderBy(auditLog.id);
}

describe('cadastro e edição', () => {
  it('valida na ordem do PHP e junta as mensagens com um espaço (nada gravado)', async () => {
    const r = await pedir('operador', 'POST', '/cirurgias', { dataCirurgia: '', email: 'x@' });
    expect(r.statusCode).toBe(422);
    const corpo = r.json<{ erros: string[]; mensagem: string }>();
    expect(corpo.erros).toEqual([
      M.informeData,
      M.informePaciente,
      M.informeMedico,
      M.escolhaProcedimento,
      M.emailInvalido,
    ]);
    expect(corpo.mensagem).toBe(corpo.erros.join(' '));
    const anoMax = Number(diasAtras(0).slice(0, 4)) + 1;
    for (const d of [
      '0026-12-01',
      '20261-12-01',
      '2027-02-30',
      '01/02/2027',
      `${anoMax + 1}-01-01`,
      ' 1999-12-31 ',
    ]) {
      const x = await pedir('operador', 'POST', '/cirurgias', {
        dataCirurgia: d,
        paciente: `${PAC}DATA`,
        medico: 'M',
        procedimento: 'P',
      });
      expect(x.json<{ erros: string[] }>().erros, d).toEqual([M.dataCirurgiaInvalida(d.trim(), anoMax)]);
    }
  });

  it('cadastra (cortes, celular, prótese, prazo, médico sugerido) e audita só o id', async () => {
    const marco = await marcoAuditoria();
    const longo = `${PAC}${'N'.repeat(250)}`;
    const r = await pedir('operador', 'POST', '/cirurgias', {
      dataCirurgia: ` ${diasAtras(10)} `,
      paciente: `  ${longo}  `,
      medico: `${PAC}Dr. Novo`,
      celular: '(00) 9 0000-0604',
      email: 'paciente@example.com',
      procedimento: 'MAMOPLASTIA',
      protese: true,
    });
    expect(r.statusCode).toBe(201);
    const { id, mensagem } = r.json<{ id: number; mensagem: string }>();
    expect(mensagem).toBe(M.cirurgiaCadastrada);
    const [c] = await amb.deps.banco.db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id));
    expect(c).toMatchObject({
      dataCirurgia: diasAtras(10),
      paciente: longo.slice(0, 200),
      celular: '00900000604',
      email: 'paciente@example.com',
      protese: 1,
      prazoDias: 90,
      createdBy: ids.operador,
    });
    const meds = await amb.deps.banco.db
      .select()
      .from(enfMedicos)
      .where(eq(enfMedicos.nome, `${PAC}Dr. Novo`));
    expect(meds).toHaveLength(1);
    // Mesmo nome com outra caixa: não entra outra sugestão (chave única sem caixa, EF60).
    await pedir('operador', 'PUT', `/cirurgias/${id}`, {
      dataCirurgia: diasAtras(10),
      paciente: longo,
      medico: `${PAC}DR. NOVO`,
      procedimento: 'MAMOPLASTIA',
      celular: '0',
    });
    const meds2 = await amb.deps.banco.db
      .select()
      .from(enfMedicos)
      .where(like(enfMedicos.nome, `${PAC}%`));
    expect(meds2).toHaveLength(1);
    const [editada] = await amb.deps.banco.db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id));
    // XE12: celular "0" grava "0"; sem prótese → 30 dias; e-mail vazio → NULL.
    expect(editada).toMatchObject({ celular: '0', protese: 0, prazoDias: 30, email: null });
    const aud = await auditoriaDepois(marco);
    expect(aud).toEqual([
      {
        userId: ids.operador,
        module: 'enfermagem',
        action: 'enf.cirurgia_criar',
        entity: 'enf_cirurgias',
        entityId: String(id),
        details: null,
      },
      {
        userId: ids.operador,
        module: 'enfermagem',
        action: 'enf.cirurgia_editar',
        entity: 'enf_cirurgias',
        entityId: String(id),
        details: JSON.stringify({ campos: ['medico', 'celular', 'email', 'protese', 'prazo_dias'] }),
      },
    ]);
  });

  it('PUT de id inexistente → 404 antes de validar', async () => {
    const r = await pedir('operador', 'PUT', '/cirurgias/999999999', {});
    expect(r.statusCode).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Ficha: leitura e gravações (EF37-EF55)
// ---------------------------------------------------------------------------

describe('ficha e gravações', () => {
  it('ficha: derivado, tentativas em ordem e padrões dos formulários', async () => {
    const db = amb.deps.banco.db;
    const id = await criarCirurgia(db, {
      paciente: `${PAC}FICHA`,
      dataCirurgia: diasAtras(95),
      protese: 1,
      prazoDias: 90,
      contato60Data: diasAtras(30),
      contato60Resultado: 'atendeu',
      contato60Sinais: 0,
    });
    const t2 = await criarTentativa(db, { cirurgiaId: id, data: diasAtras(60), resultado: 'caixa' });
    const t1 = await criarTentativa(db, { cirurgiaId: id, data: diasAtras(61), resultado: 'nao_atendeu' });
    const r = await pedir('ver', 'GET', `/cirurgias/${id}`);
    expect(r.statusCode).toBe(200);
    const f = r.json<Enfermagem.FichaResposta>();
    expect(f.tentativas.map((t) => t.id)).toEqual([t1, t2]);
    expect(f.derivado).toMatchObject({
      status: 'em_andamento',
      protese: true,
      r60: 'realizado',
      r90: 'vencido',
    });
    expect(f.formularios).toMatchObject({
      dataMinima: diasAtras(95),
      dataMaxima: diasAtras(0),
      exigeTodas: true,
      contatoData: diasAtras(0),
      retornos: {
        '60': { data: diasAtras(30), resultado: 'atendeu', sinais: 0 },
        '90': { data: diasAtras(0), resultado: 'atendeu', sinais: null },
      },
    });
  });

  it('fid2-01: data zerada (0000-00-00) no contato e nos retornos — o padrão do formulário é hoje, e Salvar sem tocar no campo grava hoje', async () => {
    const db = amb.deps.banco.db;
    const hoje = diasAtras(0);
    // Só fora do modo estrito (envio forjado, banco antigo): a análise C2 diz que é improvável.
    const ids: number[] = [];
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET SESSION sql_mode = ''`);
      const [q] = await tx.insert(enfCirurgias).values({
        paciente: `${PAC}ZERADA_Q`,
        dataCirurgia: diasAtras(43),
        medico: 'DR. FICTICIO',
        procedimento: 'ABDOMINOPLASTIA',
        contatoData: '0000-00-00',
        febre: 0,
        vermelhidao: 0,
        dor: 0,
        secrecao: 'nao',
        feridaAbriu: 0,
        antibiotico: 0,
        retornoMedico: 'nao',
      });
      const [p] = await tx.insert(enfCirurgias).values({
        paciente: `${PAC}ZERADA_R`,
        dataCirurgia: diasAtras(104),
        medico: 'DR. FICTICIO',
        procedimento: 'ARTROPLASTIA',
        protese: 1,
        prazoDias: 90,
        contatoData: diasAtras(60),
        contato60Data: '0000-00-00',
        contato60Resultado: 'atendeu',
        contato90Data: '0000-00-00',
        contato90Resultado: 'atendeu',
      });
      ids.push(q.insertId, p.insertId);
      await tx.execute(sql`SET SESSION sql_mode = DEFAULT`);
    });
    const [q, p] = ids as [number, number];
    const fq = (await pedir('ver', 'GET', `/cirurgias/${q}`)).json<Enfermagem.FichaResposta>();
    expect(fq.formularios.contatoData).toBe(hoje);
    const fp = (await pedir('ver', 'GET', `/cirurgias/${p}`)).json<Enfermagem.FichaResposta>();
    expect(fp.formularios.retornos?.['60'].data).toBe(hoje);
    expect(fp.formularios.retornos?.['90'].data).toBe(hoje);

    // O mesmo gesto do PHP: clicar só em Salvar, com o padrão que a tela recebeu.
    const rq = await pedir('operador', 'PUT', `/cirurgias/${q}/questionario`, {
      contatoData: fq.formularios.contatoData,
      contatoResultado: 'atendeu',
      febre: '0',
      vermelhidao: '0',
      dor: '0',
      secrecao: 'nao',
      feridaAbriu: '0',
      antibiotico: '0',
      retornoMedico: 'nao',
    });
    expect(rq.statusCode, rq.body).toBe(200);
    for (const dias of ['60', '90'] as const) {
      const padrao = fp.formularios.retornos![dias];
      const rr = await pedir('operador', 'PUT', `/cirurgias/${p}/retornos/${dias}`, {
        data: padrao.data,
        resultado: padrao.resultado,
        sinais: padrao.sinais === null ? '' : String(padrao.sinais),
      });
      expect(rr.statusCode, rr.body).toBe(200);
    }
    const [cq] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, q));
    const [cp] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, p));
    expect([cq!.contatoData, cp!.contato60Data, cp!.contato90Data]).toEqual([hoje, hoje, hoje]);
  });

  it('carga1-02: com 5 000 tentativas, a ficha traz as 200 mais recentes, o total e o derivado de todas', async () => {
    const db = amb.deps.banco.db;
    const id = await criarCirurgia(db, { paciente: `${PAC}MUITAS`, dataCirurgia: diasAtras(120) });
    // Tentativas sem sucesso, a mais nova com "recusou" (que encerra só se a configuração mandar).
    const valores: string[] = [];
    const resultados = ['nao_atendeu', 'caixa', 'incorreto', 'desligou'];
    for (let i = 0; i < 5000; i++) {
      const data = diasAtras(119 - Math.floor(i / 50));
      valores.push(`(${id}, 'd30', '${data}', '${resultados[i % 4]}', 0, '${'o'.repeat(400)}')`);
    }
    await db.execute(
      sql.raw(
        `INSERT INTO enf_tentativas (cirurgia_id, fase, data, resultado, sucesso, observacao) VALUES ${valores.join(',')}`,
      ),
    );
    const r = await pedir('ver', 'GET', `/cirurgias/${id}`);
    expect(r.statusCode).toBe(200);
    expect(r.rawPayload.length).toBeLessThan(200_000);
    const f = r.json<Enfermagem.FichaResposta>();
    expect(f.totalTentativas).toBe(5000);
    expect(f.tentativas).toHaveLength(E.TENTATIVAS_NA_FICHA);
    // As mais recentes, em ordem de data e id (a última é a última gravada).
    const todas = await db
      .select({
        id: enfTentativas.id,
        fase: enfTentativas.fase,
        data: enfTentativas.data,
        resultado: enfTentativas.resultado,
        sucesso: enfTentativas.sucesso,
      })
      .from(enfTentativas)
      .where(eq(enfTentativas.cirurgiaId, id))
      .orderBy(enfTentativas.data, enfTentativas.id);
    expect(f.tentativas.map((t) => t.id)).toEqual(todas.slice(-E.TENTATIVAS_NA_FICHA).map((t) => t.id));
    // O derivado é o da lista inteira (status "não localizado": 3 ou mais d30 sem sucesso).
    const [c] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id));
    expect(f.derivado).toEqual(derivar(c!, todas, hojeSaoPaulo(), (await lerConfigRegras(db)).encerram));
    expect(f.derivado.status).toBe('nao_localizado');
  });

  it('carga1-02: o agrupamento das tentativas não junta textos que o PHP distingue (caixa, espaço no fim)', async () => {
    // Gravados por fora (a tela só grava as chaves do vocabulário): "faleceu "
    // antes de "faleceu" e "Faleceu" — no PHP, só "faleceu" é óbito. Com o
    // grupo pela comparação do banco (PAD SPACE), "faleceu " e "faleceu"
    // virariam um grupo só, representado pelo primeiro, e o óbito sumiria.
    const db = amb.deps.banco.db;
    const id = await criarCirurgia(db, { paciente: `${PAC}GRUPO`, dataCirurgia: diasAtras(40) });
    for (const resultado of ['faleceu ', 'Faleceu', 'faleceu']) {
      await criarTentativa(db, { cirurgiaId: id, data: diasAtras(5), resultado });
    }
    const todas = await db
      .select({
        fase: enfTentativas.fase,
        data: enfTentativas.data,
        resultado: enfTentativas.resultado,
        sucesso: enfTentativas.sucesso,
      })
      .from(enfTentativas)
      .where(eq(enfTentativas.cirurgiaId, id))
      .orderBy(enfTentativas.data, enfTentativas.id);
    const encerram = (await lerConfigRegras(db)).encerram;
    const agrupadas = (await tentativasEmBloco(db, [id], encerram)).get(id)!;
    expect(agrupadas.total).toBe(3);
    const [c] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id));
    const d = derivar(c!, agrupadas.regras, hojeSaoPaulo(), encerram);
    expect(d).toEqual(derivar(c!, todas, hojeSaoPaulo(), encerram));
    expect(d.alerta).toBe('vermelho');
    // Sem o "faleceu" exato, "faleceu " e "Faleceu" não são óbito (bytes, não collation).
    const sem = await criarCirurgia(db, { paciente: `${PAC}GRUPO2`, dataCirurgia: diasAtras(40) });
    for (const resultado of ['faleceu ', 'Faleceu']) {
      await criarTentativa(db, { cirurgiaId: sem, data: diasAtras(5), resultado });
    }
    const [c2] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, sem));
    const d2 = derivar(
      c2!,
      (await tentativasEmBloco(db, [sem], encerram)).get(sem)!.regras,
      hojeSaoPaulo(),
      encerram,
    );
    expect(d2.alerta).not.toBe('vermelho');
  });

  it('tentativa: resultado, sucesso recusado nas três fases, XE17, data, observação, encerramento e óbito', async () => {
    const db = amb.deps.banco.db;
    const sem = await criarCirurgia(db, { paciente: `${PAC}TENT`, dataCirurgia: diasAtras(40) });
    const com = await criarCirurgia(db, {
      paciente: `${PAC}TENTP`,
      dataCirurgia: diasAtras(100),
      protese: 1,
    });
    const t = (id: number, corpo: object) => pedir('operador', 'POST', `/cirurgias/${id}/tentativas`, corpo);
    expect((await t(sem, {})).json()).toMatchObject({ mensagem: M.escolhaResultado });
    expect((await t(sem, { resultado: 'atendeu' })).json()).toMatchObject({ mensagem: M.falouNoContato30 });
    expect((await t(com, { resultado: 'whatsapp', fase: 'd60' })).json()).toMatchObject({
      mensagem: M.falouNoRetorno(60),
    });
    expect((await t(com, { resultado: 'atendeu', fase: 'd90' })).json()).toMatchObject({
      mensagem: M.falouNoRetorno(90),
    });
    // XE17: d60 numa cirurgia sem prótese
    expect((await t(sem, { resultado: 'caixa', fase: 'd60' })).json()).toMatchObject({
      mensagem: M.semProtese(60),
    });
    expect((await t(sem, { resultado: 'caixa', data: diasAtras(-1) })).json()).toMatchObject({
      mensagem: M.dataForaDoPeriodo('tentativa', diasAtras(-1), E.dataBr(diasAtras(40))),
    });
    expect(await tentativasDe(db, [sem, com])).toEqual([]);
    const ok = await t(sem, { resultado: 'caixa', fase: 'xpto', observacao: ` ${'o'.repeat(600)} ` });
    expect(ok.json()).toEqual({ mensagem: M.tentativaRegistrada, tipo: 'sucesso' });
    const zero = await t(sem, { resultado: 'recusou', observacao: '0' });
    expect(zero.json()).toEqual({ mensagem: M.tentativaEncerrou('PACIENTE RECUSOU'), tipo: 'sucesso' });
    const obito = await t(com, { resultado: 'faleceu', fase: 'd60' });
    expect(obito.json()).toEqual({ mensagem: M.avisoObito(true), tipo: 'aviso' });
    const gravadas = await tentativasDe(db, [sem, com]);
    expect(
      gravadas.map((g) => [g.fase, g.data, g.resultado, g.sucesso, g.observacao?.length ?? null]),
    ).toEqual([
      ['d30', diasAtras(0), 'caixa', 0, 500],
      ['d30', diasAtras(0), 'recusou', 0, 1],
      ['d60', diasAtras(0), 'faleceu', 0, null],
    ]);
    expect(gravadas[1]!.observacao).toBe('0');
  });

  it('cirurgia futura com data vazia → mensagem do PHP; data inválida', async () => {
    const db = amb.deps.banco.db;
    const futura = await criarCirurgia(db, { paciente: `${PAC}FUT`, dataCirurgia: diasAtras(-10) });
    const r = await pedir('operador', 'POST', `/cirurgias/${futura}/tentativas`, { resultado: 'caixa' });
    expect(r.json()).toMatchObject({ mensagem: M.cirurgiaFutura(E.dataBr(diasAtras(-10))) });
    const inv = await pedir('operador', 'POST', `/cirurgias/${futura}/tentativas`, {
      resultado: 'caixa',
      data: '2027-02-30',
    });
    const anoMax = Number(diasAtras(0).slice(0, 4)) + 1;
    expect(inv.json()).toMatchObject({ mensagem: M.dataInvalida('tentativa', '2027-02-30', anoMax) });
  });

  it('questionário: 7 respostas (EF9 ligado e desligado), antecipado, C10, gravação e tentativa única', async () => {
    const db = amb.deps.banco.db;
    const id = await criarCirurgia(db, { paciente: `${PAC}QUEST`, dataCirurgia: diasAtras(40) });
    const q = (corpo: object) => pedir('operador', 'PUT', `/cirurgias/${id}/questionario`, corpo);
    const todas = {
      febre: '0',
      vermelhidao: '0',
      dor: '1',
      secrecao: 'clara',
      feridaAbriu: '0',
      antibiotico: '0',
      retornoMedico: 'nao',
    };
    expect((await q({ febre: '1' })).json()).toMatchObject({ mensagem: M.responda7 });
    // antecipado: antes do marco (dia 10)
    const ant = await q({ ...todas, contatoData: diasAtras(30) });
    expect(ant.json()).toEqual({
      mensagem: M.questionarioAntecipado(E.dataBr(diasAtras(10))),
      tipo: 'sucesso',
    });
    // depois do marco: realizado
    const dep = await q({
      ...todas,
      contatoData: diasAtras(5),
      contatoResultado: 'whatsapp',
      observacoes: '0',
    });
    expect(dep.json()).toEqual({ mensagem: M.questionarioRegistrado, tipo: 'sucesso' });
    // de novo depois do marco: não duplica a tentativa
    await q({ ...todas, contatoData: diasAtras(4) });
    // C10: antecipado depois de realizado → recusa
    const c10 = await q({ ...todas, contatoData: diasAtras(29) });
    expect(c10.json()).toMatchObject({
      mensagem: M.contatoJaRealizado(E.dataBr(diasAtras(4)), E.dataBr(diasAtras(10))),
    });
    const [c] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id));
    expect(c).toMatchObject({
      contatoData: diasAtras(4),
      contatoResultado: 'atendeu',
      dor: 1,
      secrecao: 'clara',
      observacoes: null,
    });
    const ts = await tentativasDe(db, [id]);
    expect(ts.map((t) => [t.data, t.resultado, t.sucesso])).toEqual([
      [diasAtras(30), 'atendeu', 1],
      [diasAtras(5), 'whatsapp', 1],
    ]);
    // EF9 desligado: respostas faltando gravam NULL
    await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.chave, ' NÃO ');
    try {
      const parcial = await q({ febre: '1', contatoData: diasAtras(4) });
      expect(parcial.json()).toEqual({ mensagem: M.questionarioRegistrado, tipo: 'sucesso' });
      const [p] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id));
      expect([p!.febre, p!.dor, p!.secrecao]).toEqual([1, null, null]);
    } finally {
      await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.chave, undefined);
    }
  });

  it('retornos 60/90: sem prótese, sem sucesso, óbito, antecipado e realizado (C7)', async () => {
    const db = amb.deps.banco.db;
    const sem = await criarCirurgia(db, { paciente: `${PAC}RETS`, dataCirurgia: diasAtras(100) });
    const com = await criarCirurgia(db, { paciente: `${PAC}RETP`, dataCirurgia: diasAtras(100), protese: 1 });
    const r = (id: number, dias: number, corpo: object) =>
      pedir('operador', 'PUT', `/cirurgias/${id}/retornos/${dias}`, corpo);
    expect((await r(sem, 60, {})).json()).toMatchObject({ mensagem: M.semProtese(60) });
    expect((await r(com, 60, { resultado: 'caixa', sinais: '1' })).json()).toEqual({
      mensagem: M.retornoPendente(60),
      tipo: 'sucesso',
    });
    let [c] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, com));
    expect([c!.contato60Data, c!.contato60Resultado, c!.contato60Sinais]).toEqual([null, null, null]);
    expect((await r(com, 60, { resultado: 'xpto', data: diasAtras(50), sinais: '1' })).json()).toEqual({
      mensagem: M.retornoAntecipado(60, E.dataBr(diasAtras(40))),
      tipo: 'sucesso',
    });
    expect((await r(com, 90, { data: diasAtras(5), sinais: 'x' })).json()).toEqual({
      mensagem: M.retornoRegistrado(90),
      tipo: 'sucesso',
    });
    expect((await r(com, 90, { resultado: 'faleceu' })).json()).toEqual({
      mensagem: M.avisoObito(true),
      tipo: 'aviso',
    });
    [c] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, com));
    expect(c).toMatchObject({
      contato60Data: diasAtras(50),
      contato60Resultado: 'atendeu',
      contato60Sinais: 1,
      contato90Data: diasAtras(5),
      contato90Resultado: 'atendeu',
      contato90Sinais: null,
    });
    const ts = await tentativasDe(db, [com]);
    expect(ts.map((t) => [t.fase, t.resultado, t.sucesso])).toEqual([
      ['d60', 'caixa', 0],
      ['d60', 'atendeu', 1],
      ['d90', 'atendeu', 1],
      ['d90', 'faleceu', 0],
    ]);
  });

  it('avaliação da CCIH: listas, data do diagnóstico vazia → NULL, responsável "0" grava "0"', async () => {
    const db = amb.deps.banco.db;
    const id = await criarCirurgia(db, { paciente: `${PAC}AVAL`, dataCirurgia: diasAtras(40) });
    const a = await pedir('ccih', 'PUT', `/cirurgias/${id}/avaliacao`, {
      classificacao: 'isc_profunda',
      dataDiagnostico: '',
      notificado: 'xpto',
      responsavelCcih: '0',
    });
    expect(a.json()).toEqual({ mensagem: M.avaliacaoSalva, tipo: 'sucesso' });
    const [c] = await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id));
    expect([c!.classificacao, c!.dataDiagnostico, c!.notificado, c!.responsavelCcih]).toEqual([
      'isc_profunda',
      null,
      null,
      '0',
    ]);
    const futura = await pedir('ccih', 'PUT', `/cirurgias/${id}/avaliacao`, {
      dataDiagnostico: diasAtras(-2),
    });
    expect(futura.statusCode).toBe(422);
  });

  it('XE4: exclusão sem EXCLUIR → 422 e nada apagado; com → cascata e auditoria com a contagem', async () => {
    const db = amb.deps.banco.db;
    const id = await criarCirurgia(db, { paciente: `${PAC}EXCL` });
    await criarTentativa(db, { cirurgiaId: id });
    await criarTentativa(db, { cirurgiaId: id });
    const sem = await pedir('operador', 'DELETE', `/cirurgias/${id}`, { confirmacao: 'excluir' });
    expect(sem.statusCode).toBe(422);
    expect(sem.json()).toMatchObject({ mensagem: M.confirmacaoExclusaoAusente });
    const semCorpo = await pedir('operador', 'DELETE', `/cirurgias/${id}`);
    expect(semCorpo.statusCode).toBe(422);
    expect(await tentativasDe(db, [id])).toHaveLength(2);
    const marco = await marcoAuditoria();
    const ok = await pedir('operador', 'DELETE', `/cirurgias/${id}`, { confirmacao: 'EXCLUIR' });
    expect(ok.json()).toEqual({ mensagem: M.cirurgiaExcluida, tipo: 'sucesso' });
    expect(await db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id))).toEqual([]);
    expect(await tentativasDe(db, [id])).toEqual([]);
    expect((await auditoriaDepois(marco)).map((a) => [a.action, a.entityId, a.details])).toEqual([
      ['enf.cirurgia_excluir', String(id), JSON.stringify({ tentativas: 2 })],
    ]);
  });

  it('recusas das gravações da ficha (404 e 422) não deixam erro no log (achado da etapa Integrar)', async () => {
    // Antes: a rota recebia `undefined` de naFicha (o Reply é thenable) e cada
    // recusa terminava num TypeError "Promise errored, but reply.sent = true".
    const db = amb.deps.banco.db;
    const sem = await criarCirurgia(db, { paciente: `${PAC}RECUSA`, dataCirurgia: diasAtras(40) });
    linhasDoLog.length = 0;
    const recusas: [Metodo, string, unknown, number][] = [
      ['POST', `/cirurgias/${sem}/tentativas`, { resultado: 'atendeu' }, 422],
      ['POST', '/cirurgias/999999999/tentativas', { resultado: 'caixa' }, 404],
      ['POST', '/cirurgias/abc/tentativas', { resultado: 'caixa' }, 404],
      ['PUT', `/cirurgias/${sem}/questionario`, { contatoData: '1999-01-01' }, 422],
      ['PUT', `/cirurgias/${sem}/retornos/60`, { resultado: 'atendeu' }, 422],
      ['PUT', '/cirurgias/999999999/avaliacao', { classificacao: '' }, 404],
      ['DELETE', `/cirurgias/${sem}`, { confirmacao: '' }, 422],
    ];
    for (const [metodo, caminho, corpo, codigo] of recusas) {
      expect((await pedir('ccih', metodo, caminho, corpo)).statusCode, `${metodo} ${caminho}`).toBe(codigo);
    }
    // O erro aparecia depois da resposta terminar: dá tempo à rota de seguir.
    await new Promise((pronto) => setTimeout(pronto, 200));
    const erros = linhasDoLog.filter((l) => /"level":(50|60)/.test(l));
    expect(erros).toEqual([]);
    expect(await tentativasDe(db, [sem])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Painel e lista (EF25-EF36, XE2, XE7, XE13, XE14)
// ---------------------------------------------------------------------------

describe('painel e lista', () => {
  const ids2: Record<string, number> = {};
  beforeAll(async () => {
    const db = amb.deps.banco.db;
    ids2.ligar = await criarCirurgia(db, { paciente: `${PAC}L1 Ação`, dataCirurgia: diasAtras(35) });
    ids2.andamento = await criarCirurgia(db, { paciente: `${PAC}L2 100%_x`, dataCirurgia: diasAtras(36) });
    await criarTentativa(db, { cirurgiaId: ids2.andamento, data: diasAtras(1) });
    ids2.aguardando = await criarCirurgia(db, { paciente: `${PAC}L3`, dataCirurgia: diasAtras(5) });
    ids2.vencido = await criarCirurgia(db, {
      paciente: `${PAC}L4`,
      dataCirurgia: diasAtras(95),
      protese: 1,
      prazoDias: 90,
      contatoData: diasAtras(60),
      secrecao: 'pus',
    });
    ids2.antiga = await criarCirurgia(db, { paciente: `${PAC}L5 ANTIGA`, dataCirurgia: diasAtras(400) });
  });

  async function lista(perfil: string, filtro: Enfermagem.FiltroCirurgiasEntrada) {
    const r = await pedir(perfil, 'POST', '/cirurgias/consulta', filtro);
    expect(r.statusCode, JSON.stringify(r.json())).toBe(200);
    return r.json<Enfermagem.ListaCirurgiasResposta>();
  }
  const nossos = (l: Enfermagem.ListaCirurgiasResposta) =>
    l.itens.filter((i) => i.paciente.startsWith(PAC)).map((i) => i.paciente.split(' ')[0]);

  it('XE2: a janela tira a cirurgia antiga do painel e da lista; "Todas as datas" a traz de volta', async () => {
    const p = await pedir('ver', 'GET', '/painel');
    const painel = p.json<Enfermagem.PainelResposta>();
    expect(painel.janela).toEqual({ dias: 180, desde: diasAtras(180) });
    const naFila = painel.fila.itens.filter((i) => i.paciente.startsWith(PAC)).map((i) => i.id);
    expect(naFila).toContain(ids2.ligar);
    expect(naFila).toContain(ids2.andamento);
    expect(naFila).not.toContain(ids2.antiga);
    expect(painel.vermelhos.itens.map((i) => i.id)).toContain(ids2.vencido);
    expect(painel.retornos.itens.map((i) => i.id)).toContain(ids2.vencido);
    expect(nossos(await lista('ver', { busca: PAC }))).not.toContain(`${PAC}L5`);
    expect(nossos(await lista('ver', { busca: PAC, todasAsDatas: true }))).toContain(`${PAC}L5`);
  });

  it('XE13: o número do cartão é o total da lista com o mesmo filtro (fila, vencidos, status, alerta)', async () => {
    const painel = (await pedir('ver', 'GET', '/painel')).json<Enfermagem.PainelResposta>();
    const total = async (f: Enfermagem.FiltroCirurgiasEntrada) => (await lista('ver', f)).paginacao.total;
    expect(await total({ status: 'ligar' })).toBe(painel.cartoes.ligar);
    expect(await total({ status: 'em_andamento' })).toBe(painel.cartoes.emAndamento);
    expect(await total({ status: 'aguardando' })).toBe(painel.cartoes.aguardando);
    expect(await total({ status: 'nao_localizado' })).toBe(painel.cartoes.naoLocalizados);
    expect(await total({ alerta: 'vermelho' })).toBe(painel.cartoes.avisarCcih);
    expect(await total({ retorno: 'vencido' })).toBe(painel.cartoes.retornosVencidos);
    expect(await total({ status: 'fila' })).toBe(painel.fila.total);
  });

  it('carga1-07: o painel percorre a janela em lotes de 1 000 (nenhuma consulta traz mais) e dá os mesmos números e listas', async () => {
    const db = amb.deps.banco.db;
    // 2 500 cirurgias na janela, com datas que embaralham a fila entre os lotes.
    const valores: string[] = [];
    for (let i = 0; i < 2500; i++) {
      const data = diasAtras(31 + ((i * 37) % 120));
      const contato = i % 11 === 0 ? `'${diasAtras(1)}'` : 'NULL';
      const sec = i % 13 === 0 ? `'pus'` : 'NULL';
      valores.push(
        `('${data}', 'DR. FICTICIO', '${PAC}LOTE ${i}', 'ABDOMINOPLASTIA', ${i % 5 === 0 ? 1 : 0}, ${i % 5 === 0 ? 90 : 30}, ${contato}, ${sec})`,
      );
    }
    await db.execute(
      sql.raw(
        `INSERT INTO enf_cirurgias (data_cirurgia, medico, paciente, procedimento, protese, prazo_dias, contato_data, secrecao) VALUES ${valores.join(',')}`,
      ),
    );
    const [primeira] = await db
      .select({ id: enfCirurgias.id })
      .from(enfCirurgias)
      .where(like(enfCirurgias.paciente, `${PAC}LOTE %`))
      .orderBy(enfCirurgias.id)
      .limit(1);
    for (let i = 0; i < 2500; i += 7) {
      await criarTentativa(db, { cirurgiaId: primeira!.id + i, data: diasAtras(1) });
    }
    // Quantas linhas cada consulta do pool devolve durante o pedido.
    const pool = amb.deps.banco.pool as unknown as Record<
      'query' | 'execute',
      (...a: unknown[]) => Promise<unknown[]>
    >;
    const originais = { query: pool.query, execute: pool.execute };
    let maior = 0;
    for (const nome of ['query', 'execute'] as const) {
      pool[nome] = async function (this: unknown, ...a: unknown[]) {
        const r = await originais[nome].apply(this, a);
        if (Array.isArray(r[0])) maior = Math.max(maior, r[0].length);
        return r;
      };
    }
    let p: Enfermagem.PainelResposta;
    try {
      const r = await pedir('ver', 'GET', '/painel');
      expect(r.statusCode).toBe(200);
      p = r.json<Enfermagem.PainelResposta>();
    } finally {
      pool.query = originais.query;
      pool.execute = originais.execute;
    }
    expect(maior).toBeGreaterThan(0);
    expect(maior).toBeLessThanOrEqual(1000);

    // A conta de antes, com a janela inteira na memória, como referência.
    const hoje = hojeSaoPaulo();
    const desde = somarDias(hoje, -E.JANELA_VIGILANCIA_DIAS)!;
    const linhas = await db
      .select()
      .from(enfCirurgias)
      .where(gte(enfCirurgias.dataCirurgia, desde))
      .orderBy(enfCirurgias.id);
    const { encerram } = await lerConfigRegras(db);
    const mapa = await tentativasEmBloco(
      db,
      linhas.map((l) => l.id),
      encerram,
    );
    const ds = linhas.map((l) => ({ l, d: derivar(l, mapa.get(l.id)?.regras ?? [], hoje, encerram) }));
    const ligar = ds.filter((x) => x.d.status === 'ligar');
    const andamento = ds.filter((x) => x.d.status === 'em_andamento');
    const fila = [...ligar, ...andamento].sort((a, b) => {
      const x = a.d.ligarAPartir ?? '';
      const y = b.d.ligarAPartir ?? '';
      return x < y ? -1 : x > y ? 1 : 0;
    });
    const vermelhos = ds.filter((x) => x.d.alerta === 'vermelho');
    const retornos = ds.filter((x) => x.d.protese && (x.d.r60 === 'vencido' || x.d.r90 === 'vencido'));
    expect(p!.cartoes.ligar).toBe(ligar.length);
    expect(p!.cartoes.emAndamento).toBe(andamento.length);
    expect(p!.fila.total).toBe(fila.length);
    expect(p!.fila.itens.map((i) => i.id)).toEqual(fila.slice(0, E.ITENS_FILA_PAINEL).map((x) => x.l.id));
    expect(p!.vermelhos.total).toBe(vermelhos.length);
    expect(p!.vermelhos.itens.map((i) => i.id)).toEqual(
      vermelhos.slice(0, E.ITENS_ALERTAS_PAINEL).map((x) => x.l.id),
    );
    expect(p!.retornos.total).toBe(retornos.length);
    expect(p!.retornos.itens.map((i) => i.id)).toEqual(
      retornos.slice(0, E.ITENS_ALERTAS_PAINEL).map((x) => x.l.id),
    );
    await db.delete(enfCirurgias).where(like(enfCirurgias.paciente, `${PAC}LOTE %`));
  });

  it('busca com acento, %, _ e sem caixa; status/alerta desconhecido → vazia; mês e ano (XE14)', async () => {
    expect(nossos(await lista('ver', { busca: `${PAC.toLowerCase()}l1 acao` }))).toEqual([`${PAC}L1`]);
    expect(nossos(await lista('ver', { busca: '100%_' }))).toEqual([`${PAC}L2`]);
    expect(nossos(await lista('ver', { busca: '100%x' }))).toEqual([]);
    expect((await lista('ver', { status: 'xpto' })).itens).toEqual([]);
    expect((await lista('ver', { alerta: '' + 'sem' })).paginacao.total).toBe(0);
    const d = diasAtras(400);
    const doMes = await lista('ver', { busca: PAC, mes: String(Number(d.slice(5, 7))), ano: d.slice(0, 4) });
    expect(nossos(doMes)).toEqual([`${PAC}L5`]);
    expect(doMes.janela).toBeNull();
    // XE14: ano acima de 9999 ignora o filtro de mês (e a janela volta)
    const anoGrande = await lista('ver', { busca: PAC, mes: '1', ano: '99999' });
    expect(anoGrande.janela).not.toBeNull();
    expect(nossos(anoGrande)).not.toContain(`${PAC}L5`);
  });

  it('paginação: página além do fim vira a última; menor que 1 vira 1', async () => {
    const r = await lista('ver', { busca: PAC, pagina: '999' });
    expect(r.paginacao.pagina).toBe(r.paginacao.paginas);
    expect((await lista('ver', { busca: PAC, pagina: '-4' })).paginacao.pagina).toBe(1);
  });

  it('PE7: filtro calculado acima de 20 000 cirurgias → 422 com a mensagem; nada lido além da contagem', async () => {
    const db = amb.deps.banco.db;
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET SESSION max_recursive_iterations = 100000`);
      await tx.execute(sql`INSERT INTO enf_cirurgias (data_cirurgia, medico, paciente, procedimento)
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i <= ${E.TETO_CIRURGIAS_POR_CONSULTA})
        SELECT ${diasAtras(10)}, 'DR. CARGA', CONCAT(${`${PAC}CARGA`}, i), 'ABDOMINOPLASTIA' FROM n`);
      await tx.execute(sql`SET SESSION max_recursive_iterations = DEFAULT`);
    });
    try {
      const r = await pedir('ver', 'POST', '/cirurgias/consulta', { status: 'aguardando' });
      expect(r.statusCode).toBe(422);
      expect(r.json()).toMatchObject({ mensagem: M.consultaGrande });
      // XE20: a recusa pelo teto devolve a vaga do cálculo.
      expect(calculos.vagas.estado()).toEqual({ ocupadas: 0, naFila: 0 });
      // Sem filtro calculado, a página sai do banco.
      const p = await lista('ver', {});
      expect(p.itens).toHaveLength(E.POR_PAGINA);
    } finally {
      await db.delete(enfCirurgias).where(like(enfCirurgias.paciente, `${PAC}CARGA%`));
    }
  });

  it('opções: procedimentos ativos e sugestões de médicos', async () => {
    const r = (await pedir('operador', 'GET', '/opcoes')).json<Enfermagem.OpcoesResposta>();
    expect(r.procedimentos.length).toBeGreaterThan(0);
    expect(r.medicos).toContain('DR. FICTICIO');
  });
});

// ---------------------------------------------------------------------------
// Relatório (EF75-EF77)
// ---------------------------------------------------------------------------

describe('relatório', () => {
  it('mês e ano fora da faixa viram os atuais; rótulo e ignorados da configuração', async () => {
    const hoje = diasAtras(0);
    const r = (await pedir('ver', 'GET', '/relatorio?mes=13&ano=1999')).json<Enfermagem.RelatorioResposta>();
    expect([r.mes, r.ano]).toEqual([Number(hoje.slice(5, 7)), Number(hoje.slice(0, 4))]);
    expect(r.rotuloEncerrado).toBe('Encerrado (faleceu / recusou / duplicado)');
    await definirConfigEnf(
      amb.deps.banco.db,
      E.CONFIGURACOES_ENFERMAGEM.resultadosEncerram.chave,
      'atendeu, X ,caixa',
    );
    try {
      const c = (await pedir('ver', 'GET', '/relatorio?mes=2&ano=2027')).json<Enfermagem.RelatorioResposta>();
      expect([c.mes, c.ano]).toEqual([2, 2027]);
      expect(c.periodo).toEqual({ inicio: '2027-02-01', fim: '2027-02-28' });
      expect(c.rotuloEncerrado).toBe('Encerrado (caixa postal)');
      expect(c.ignorados).toEqual(['atendeu', 'x']);
    } finally {
      await definirConfigEnf(
        amb.deps.banco.db,
        E.CONFIGURACOES_ENFERMAGEM.resultadosEncerram.chave,
        undefined,
      );
    }
  });
});

// ---------------------------------------------------------------------------
// Vagas dos cálculos (XE20, achado da medição da etapa Integrar, §15.6)
// ---------------------------------------------------------------------------

describe('XE20: vagas dos cálculos da vigilância', () => {
  const original = calculos.vagas;
  const originalPorPessoa = calculos.porPessoa;
  afterAll(() => {
    calculos.vagas = original;
    calculos.porPessoa = originalPorPessoa;
  });

  /** Uma resposta do Node de mentira: fecha quando o teste manda (a pessoa desistiu). */
  function respostaFalsa() {
    const r = Object.assign(new EventEmitter(), { destroyed: false, writableFinished: false });
    return {
      resposta: r,
      fechar: () => {
        r.destroyed = true;
        r.emit('close');
      },
    };
  }
  /** Uma promessa que o teste resolve na hora que quiser (um cálculo demorado). */
  function adiado() {
    let resolver!: () => void;
    const promessa = new Promise<void>((r) => (resolver = r));
    return { promessa, resolver };
  }
  const tique = () => new Promise((r) => setTimeout(r, 20));
  // Os testes das vagas do processo isolam a fila geral: a fila da pessoa
  // fica larga (os da carga1-03 trocam por uma do padrão).
  beforeEach(() => {
    calculos.porPessoa = new VagasPorPessoa(100, 0, 10_000);
  });

  /** Espera a fila das vagas chegar a `n` pedidos (o pedido passou pela sessão e pela permissão). */
  async function filaCom(v: Vagas, n: number): Promise<void> {
    for (let i = 0; i < 200 && v.estado().naFila < n; i++) await new Promise((r) => setTimeout(r, 10));
    expect(v.estado().naFila).toBe(n);
  }

  it('o padrão do processo: 2 ao mesmo tempo, 30 na fila, 30 s de espera; por pessoa, 1 por vez e 2 esperando', () => {
    expect([E.CALCULOS_SIMULTANEOS, E.CALCULOS_NA_FILA, E.CALCULOS_ESPERA_MS]).toEqual([2, 30, 30_000]);
    expect(E.CALCULOS_POR_PESSOA_NA_FILA).toBe(2);
    expect(original.estado()).toEqual({ ocupadas: 0, naFila: 0 });
    expect(originalPorPessoa.pessoas()).toBe(0);
  });

  it('carga1-03: uma pessoa com 40 cálculos ao mesmo tempo não tira a vaga de outra', async () => {
    calculos.vagas = new Vagas(2, 30, 10_000);
    calculos.porPessoa = new VagasPorPessoa(1, 2, 10_000);
    const lento = adiado();
    let rodaram = 0;
    const deA = Array.from({ length: 40 }, () =>
      comVaga({ pessoa: 1 }, async () => {
        rodaram++;
        await lento.promessa;
        return 'a';
      }),
    );
    await tique();
    // A pessoa A: 1 calculando, 2 esperando a vez dela, 37 recusados na hora.
    expect(rodaram).toBe(1);
    expect(calculos.vagas.estado()).toEqual({ ocupadas: 1, naFila: 0 });
    // A pessoa B pega a outra vaga do processo na hora, com o cálculo de A ainda rodando.
    const deB = await Promise.race([
      comVaga({ pessoa: 2 }, async () => 'b'),
      new Promise((r) => setTimeout(() => r('esperou'), 2000)),
    ]);
    expect(deB).toEqual({ valor: 'b' });
    lento.resolver();
    const fim = await Promise.all(deA);
    expect(fim.filter((x) => 'valor' in x)).toHaveLength(3);
    expect(fim.filter((x) => 'recusa' in x && x.recusa === 'lotado')).toHaveLength(37);
    expect(calculos.vagas.estado()).toEqual({ ocupadas: 0, naFila: 0 });
    expect(calculos.porPessoa.pessoas()).toBe(0);
  });

  it('carga1-03: quem fecha a conexão enquanto espera sai sem calcular, e a vaga volta', async () => {
    calculos.vagas = new Vagas(1, 5, 10_000);
    calculos.porPessoa = new VagasPorPessoa(1, 2, 10_000);
    const soltar = await calculos.vagas.entrar();
    const { resposta, fechar } = respostaFalsa();
    let calculou = false;
    const pedido = comVaga({ pessoa: 3, resposta }, async () => {
      calculou = true;
      return 1;
    });
    await tique();
    expect(calculos.vagas.estado()).toEqual({ ocupadas: 1, naFila: 1 });
    fechar();
    expect(await pedido).toEqual({ recusa: 'desistiu' });
    // A posição na fila do processo só sai quando a vez chega; até lá, a vez da pessoa também fica presa.
    expect(calculos.porPessoa.pessoas()).toBe(1);
    soltar();
    await tique();
    expect(calculou).toBe(false);
    expect(calculos.vagas.estado()).toEqual({ ocupadas: 0, naFila: 0 });
    expect(calculos.porPessoa.pessoas()).toBe(0);
    // Já fechada antes de pedir: nem entra.
    const { resposta: fechada, fechar: fecharJa } = respostaFalsa();
    fecharJa();
    expect(await comVaga({ pessoa: 4, resposta: fechada }, async () => 1)).toEqual({ recusa: 'desistiu' });
    expect(calculos.porPessoa.pessoas()).toBe(0);
  });

  it('carga1-03: a fila da pessoa pelo HTTP — o quarto cálculo da mesma sessão recebe 503; outra sessão sai normal', async () => {
    calculos.vagas = new Vagas(2, 30, 10_000);
    calculos.porPessoa = new VagasPorPessoa(1, 2, 10_000);
    // A vez da pessoa "ver" presa por fora: os pedidos dela esperam na fila dela.
    const presa = await calculos.porPessoa.entrar(ids.ver!);
    const pedidos = [pedir('ver', 'GET', '/painel'), pedir('ver', 'GET', '/relatorio')];
    await tique();
    await tique();
    const terceiro = await pedir('ver', 'GET', '/painel');
    expect(terceiro.statusCode).toBe(503);
    expect(terceiro.json()).toEqual({ erro: 'ocupado', mensagem: M.calculosOcupados });
    expect((await pedir('operador', 'GET', '/painel')).statusCode).toBe(200);
    presa();
    expect((await Promise.all(pedidos)).map((r) => r.statusCode)).toEqual([200, 200]);
  });

  it('vagas ocupadas: painel, lista calculada e relatório esperam na fila e saem quando uma vaga solta', async () => {
    const v = new Vagas(1, 5, 10_000);
    calculos.vagas = v;
    const soltar = await v.entrar();
    const pedidos = [
      pedir('ver', 'GET', '/painel'),
      pedir('ver', 'POST', '/cirurgias/consulta', { status: 'fila' }),
      pedir('ver', 'GET', '/relatorio'),
    ];
    await filaCom(v, 3);
    // O que não calcula não entra na fila: a lista sem filtro calculado e a ficha.
    expect((await pedir('ver', 'POST', '/cirurgias/consulta', {})).statusCode).toBe(200);
    expect(v.estado()).toEqual({ ocupadas: 1, naFila: 3 });
    soltar();
    const r = await Promise.all(pedidos);
    expect(r.map((x) => x.statusCode)).toEqual([200, 200, 200]);
    expect(v.estado()).toEqual({ ocupadas: 0, naFila: 0 });
  });

  it('fila cheia ou espera demais → 503 com a mensagem, Retry-After e o log só com as contagens', async () => {
    const v = new Vagas(1, 1, 150);
    calculos.vagas = v;
    const soltar = await v.entrar();
    try {
      const primeiro = pedir('ver', 'GET', '/painel');
      await filaCom(v, 1);
      const cheia = await pedir('ver', 'GET', '/relatorio');
      expect(cheia.statusCode).toBe(503);
      expect(cheia.headers['retry-after']).toBe('5');
      expect(cheia.headers['cache-control']).toContain('no-store');
      expect(cheia.json()).toEqual({ erro: 'ocupado', mensagem: M.calculosOcupados });
      // O que estava na fila desiste depois da espera máxima.
      const demorou = await primeiro;
      expect(demorou.statusCode).toBe(503);
      expect(demorou.json()).toMatchObject({ mensagem: M.calculosOcupados });
      const recusas = linhasDoLog.filter((l) => l.includes('cálculo da enfermagem recusado'));
      expect(recusas.length).toBeGreaterThanOrEqual(2);
      for (const l of recusas) {
        expect(JSON.parse(l)).toMatchObject({ ocupadas: expect.any(Number), naFila: expect.any(Number) });
        expect(l).not.toContain(PAC);
      }
    } finally {
      soltar();
    }
    // Com a vaga livre, o mesmo pedido sai normal.
    expect((await pedir('ver', 'GET', '/painel')).statusCode).toBe(200);
  });

  it('a vaga volta quando o cálculo termina e quando ele falha (o 422 do teto, no teste de PE7)', async () => {
    const v = new Vagas(1, 0, 0);
    calculos.vagas = v;
    expect((await pedir('ver', 'POST', '/cirurgias/consulta', { alerta: 'vermelho' })).statusCode).toBe(200);
    expect(v.estado()).toEqual({ ocupadas: 0, naFila: 0 });
    await expect(comVaga({ pessoa: 5 }, () => Promise.reject(new Error('falha no cálculo')))).rejects.toThrow(
      'falha no cálculo',
    );
    expect(v.estado()).toEqual({ ocupadas: 0, naFila: 0 });
    expect(calculos.porPessoa.pessoas()).toBe(0);
    expect(await comVaga({ pessoa: 5 }, () => Promise.resolve(7))).toEqual({ valor: 7 });
  });
});

// ---------------------------------------------------------------------------
// Importação (EF64-EF73, XE8, XE9, XE15)
// ---------------------------------------------------------------------------

describe('importação', () => {
  const enviar = (bytes: Buffer, perfil = 'importar', nome = 'planilha.csv') => {
    const mp = multipart({}, { arquivo: { nome, tipo: 'text/csv', bytes } });
    return amb.app.inject({
      method: 'POST',
      url: `${BASE}/importacao`,
      ...comSessao(sessoes[perfil]!, mp.headers),
      payload: mp.payload,
    });
  };
  const csv = (linhas: string[]) => Buffer.from(linhas.join('\r\n'), 'utf8');
  const cab = 'DATA DA CIRURGIA;MÉDICO;PACIENTE;CELULAR;E-MAIL;PROCEDIMENTO;COLOCOU PRÓTESE';

  beforeEach(async () => {
    await limparEnfermagem(amb.deps.banco.db, `${PAC}IMP`);
  });

  it('modelo: BOM, cabeçalho e exemplos com e-mail @example.com (XE15)', async () => {
    const r = await pedir('importar', 'GET', '/importacao/modelo');
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.headers['content-disposition']).toBe('attachment; filename="modelo_busca_fonada.csv"');
    expect(r.rawPayload.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(r.rawPayload.toString('utf8').slice(1).split('\n')[0]).toBe(
      '"DATA DA CIRURGIA",MEDICO,PACIENTE,CELULAR,E-MAIL,PROCEDIMENTO,"COLOCOU PROTESE"',
    );
    expect(r.body).toContain('maria@example.com');
  });

  it('importa (XE9: cabeçalho acentuado, campo com quebra de linha), pula repetidas e inválidas, audita contagens', async () => {
    const marco = await marcoAuditoria();
    const r = await enviar(
      csv([
        cab,
        `${diasAtras(10)};${PAC}DR IMP;${PAC}IMP UM;(00) 9000-0605;um@example.com;MAMOPLASTIA DE AUMENTO (PRÓTESE);`,
        '',
        `01/01/1999;X;${PAC}IMP DOIS;;;ABDOMINOPLASTIA;sim`,
        `;X;${PAC}IMP TRES;;;ABDOMINOPLASTIA;`,
        `${diasAtras(10)};${PAC}DR IMP;${PAC}imp um;;;mamoplastia de aumento (prótese);`,
        `${diasAtras(12)};${PAC}DR IMP;"${PAC}IMP QUATRO\nSEGUNDA";;;ABDOMINOPLASTIA;X`,
      ]),
    );
    expect(r.statusCode).toBe(200);
    const corpo = r.json<Enfermagem.ResultadoImportacao>();
    const anoMax = Number(diasAtras(0).slice(0, 4)) + 1;
    expect(corpo).toEqual({
      inseridos: 2,
      pulados: 3,
      erros: [M.linhaDataInvalida(4, '01/01/1999', anoMax), M.linhaIncompleta(5)],
      mensagem: M.importacaoConcluida(2, 3),
      tipo: 'sucesso',
    });
    const gravadas = await amb.deps.banco.db
      .select()
      .from(enfCirurgias)
      .where(like(enfCirurgias.paciente, `${PAC}IMP%`))
      .orderBy(enfCirurgias.id);
    expect(gravadas.map((g) => [g.paciente, g.protese, g.prazoDias, g.celular, g.medico])).toEqual([
      [`${PAC}IMP UM`, 1, 90, '0090000605', `${PAC}DR IMP`],
      [`${PAC}IMP QUATRO\nSEGUNDA`, 1, 90, null, `${PAC}DR IMP`],
    ]);
    expect((await auditoriaDepois(marco)).map((a) => [a.action, a.entity, a.details])).toEqual([
      ['enf.importacao', null, JSON.stringify({ inseridos: 2, pulados: 3 })],
    ]);
  });

  it('Windows-1252, separador vírgula, prótese "S"; arquivo vazio; sem arquivo', async () => {
    const latin = Buffer.from(
      `DATA,MEDICO,PACIENTE,PROCEDIMENTO,PROTESE\n${diasAtras(3)},Dr. Jo\xe3o,${PAC}IMP Jos\xe9,ABDOMINOPLASTIA,S\n`,
      'latin1',
    );
    const r = (await enviar(latin)).json<Enfermagem.ResultadoImportacao>();
    expect(r.inseridos).toBe(1);
    const [g] = await amb.deps.banco.db
      .select()
      .from(enfCirurgias)
      .where(like(enfCirurgias.paciente, `${PAC}IMP%`));
    expect([g!.paciente, g!.medico, g!.protese]).toEqual([`${PAC}IMP José`, 'Dr. João', 1]);
    await amb.deps.banco.db.delete(enfMedicos).where(eq(enfMedicos.nome, 'Dr. João'));
    const vazio = (await enviar(Buffer.alloc(0))).json<Enfermagem.ResultadoImportacao>();
    expect(vazio).toMatchObject({
      inseridos: 0,
      pulados: 0,
      tipo: 'erro',
      mensagem: M.importacaoConcluida(0, 0),
    });
    const mp = multipart({ outro: 'x' });
    const sem = await amb.app.inject({
      method: 'POST',
      url: `${BASE}/importacao`,
      ...comSessao(sessoes.importar!, mp.headers),
      payload: mp.payload,
    });
    expect(sem.statusCode).toBe(422);
    expect(sem.json()).toMatchObject({ mensagem: M.selecioneCsv });
  });

  it('tetos: 5 MiB + 1 → 413; 10 001 linhas → 422 sem gravar; duas ao mesmo tempo → 409', async () => {
    const grande = await enviar(Buffer.alloc(E.TETO_BYTES_IMPORTACAO + 1, 0x41));
    expect(grande.statusCode).toBe(413);
    expect(grande.json()).toMatchObject({ mensagem: M.arquivoGrande });
    const exato = await enviar(Buffer.alloc(E.TETO_BYTES_IMPORTACAO, 0x41));
    expect(exato.statusCode).toBe(200);
    const muitas = [cab];
    for (let i = 0; i <= E.TETO_LINHAS_IMPORTACAO; i++) {
      muitas.push(`${diasAtras(3)};D;${PAC}IMP ${i};;;P;`);
    }
    const r = await enviar(csv(muitas));
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ mensagem: M.linhasDemais });
    expect(
      await amb.deps.banco.db
        .select()
        .from(enfCirurgias)
        .where(like(enfCirurgias.paciente, `${PAC}IMP%`)),
    ).toEqual([]);
    const outra = await amb.deps.banco.pool.getConnection();
    try {
      // A trava leva o banco no nome (Nucleo.SQL_NOME_DA_TRAVA): só uma
      // importação deste banco a segura; a espera curta cobre uma importação
      // deste mesmo banco que ainda esteja terminando.
      const [pegou] = await outra.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 10) AS ok`, [
        TRAVA_IMPORTACAO,
      ]);
      expect(Number((pegou as { ok: number | null }[])[0]?.ok)).toBe(1);
      const ocupada = await enviar(csv([cab, `${diasAtras(3)};D;${PAC}IMP X;;;P;`]));
      expect(ocupada.statusCode).toBe(409);
      expect(ocupada.json()).toMatchObject({ mensagem: M.importacaoEmAndamento });
    } finally {
      await outra.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [TRAVA_IMPORTACAO]);
      outra.release();
    }
  });

  it('a trava de importação de OUTRO banco no mesmo MariaDB não barra a deste (o nome leva o banco)', async () => {
    const cfg = amb.deps.config;
    // Uma conexão em outro banco (information_schema existe sempre): o
    // DATABASE() dela é outro, e a trava que ela pega tem outro nome.
    const fora = await createConnection({
      socketPath: cfg.DB_SOCKET || undefined,
      host: cfg.DB_SOCKET ? undefined : cfg.DB_HOST,
      port: cfg.DB_PORT,
      user: cfg.DB_USER,
      password: cfg.DB_PASSWORD,
      database: 'information_schema',
    });
    try {
      const [pegou] = await fora.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 0) AS ok`, [
        TRAVA_IMPORTACAO,
      ]);
      expect(Number((pegou as { ok: number | null }[])[0]?.ok)).toBe(1);
      const r = await enviar(csv([cab, `${diasAtras(3)};D;${PAC}IMP OUTRO BANCO;;;P;`]));
      expect(r.statusCode).toBe(200);
      expect(r.json<Enfermagem.ResultadoImportacao>().inseridos).toBe(1);
    } finally {
      await fora.end();
      await amb.deps.banco.db.delete(enfCirurgias).where(like(enfCirurgias.paciente, `${PAC}IMP OUTRO%`));
    }
  });

  it('seg1-01: 10 000 linhas com aspa solta (x",,") não travam o processo — o /me de outra sessão responde durante a importação', async () => {
    const texto = `DATA DA CIRURGIA,MEDICO,PACIENTE\n${'x",,"\n'.repeat(10_000)}`;
    // O laço de eventos do processo, medido por fora: quanto tempo ele ficou
    // sem atender ninguém (o /me abaixo pode cair antes ou depois do trecho travado).
    const atraso = monitorEventLoopDelay({ resolution: 10 });
    atraso.enable();
    let terminou = false;
    const inicio = performance.now();
    const importacao = enviar(Buffer.from(texto, 'utf8')).finally(() => {
      terminou = true;
    });
    const latencias: number[] = [];
    while (!terminou) {
      const a = performance.now();
      const me = await amb.app.inject({ method: 'GET', url: `${API}/auth/me`, ...comSessao(sessoes.ver!) });
      expect(me.statusCode).toBe(200);
      latencias.push(performance.now() - a);
      await new Promise((r) => setTimeout(r, 5));
    }
    const r = await importacao;
    const total = performance.now() - inicio;
    atraso.disable();
    expect(r.statusCode).toBe(200);
    expect(r.json<Enfermagem.ResultadoImportacao>()).toMatchObject({ inseridos: 0, pulados: 10_000 });
    // Antes: ~6 s de CPU síncrona (O(n²)), com o laço de eventos (e o /me) preso o tempo todo.
    expect(atraso.max / 1e6).toBeLessThan(1000);
    expect(total).toBeLessThan(5000);
    expect(Math.max(...latencias)).toBeLessThan(1000);
    // Acima do teto, a recusa sai sem ler o arquivo inteiro.
    const a = performance.now();
    const grande = await enviar(Buffer.from(`DATA,MEDICO\n${'x",,"\n'.repeat(40_000)}`, 'utf8'));
    expect(grande.statusCode).toBe(422);
    expect(grande.json()).toMatchObject({ mensagem: M.linhasDemais });
    expect(performance.now() - a).toBeLessThan(5000);
  });

  it('carga2-04: o médico novo da importação não prende o cadastro com o mesmo médico até o COMMIT', async () => {
    const db = amb.deps.banco.db;
    const novo = `${PAC}DR NOVO CARGA2`;
    // A importação fica parada no meio, com a transação aberta: a 2ª linha espera,
    // dentro de um gatilho, uma trava que o teste segura.
    const TRAVA = 'enf5rt_carga2_04';
    await db.execute(
      sql.raw(`CREATE TRIGGER enf5_carga2_04 BEFORE INSERT ON enf_cirurgias FOR EACH ROW
      BEGIN IF NEW.paciente = '${PAC}IMP C2 PARADA' THEN DO GET_LOCK('${TRAVA}', 30); DO RELEASE_LOCK('${TRAVA}'); END IF; END`),
    );
    const segura = await amb.deps.banco.pool.getConnection();
    try {
      await segura.query('SELECT GET_LOCK(?, 0)', [TRAVA]);
      const importacao = enviar(
        csv([
          cab,
          `${diasAtras(3)};${novo};${PAC}IMP C2 UM;;;P;`,
          `${diasAtras(3)};D;${PAC}IMP C2 PARADA;;;P;`,
        ]),
      );
      // Espera a importação chegar ao gatilho (o médico novo já foi gravado na transação, antes da correção).
      let parada = false;
      for (let i = 0; i < 400 && !parada; i++) {
        const [l] = await segura.query(
          "SELECT COUNT(*) AS n FROM information_schema.PROCESSLIST WHERE DB = DATABASE() AND STATE = 'User lock'",
        );
        parada = Number((l as { n: number }[])[0]?.n) > 0;
        if (!parada) await new Promise((r) => setTimeout(r, 25));
      }
      expect(parada, 'a importação não chegou ao gatilho').toBe(true);
      const cadastro = pedir('operador', 'POST', '/cirurgias', {
        dataCirurgia: diasAtras(2),
        medico: novo,
        paciente: `${PAC}IMP C2 CADASTRO`,
        procedimento: 'P',
      });
      // Antes: o INSERT IGNORE do cadastro esperava a trava X do médico até o COMMIT
      // da importação (aqui, que não vem enquanto o teste segura a trava).
      const r = await Promise.race([cadastro, new Promise<null>((ok) => setTimeout(() => ok(null), 3000))]);
      expect(r, 'o cadastro com o mesmo médico novo esperou a importação').not.toBeNull();
      expect(r!.statusCode, r!.body).toBe(201);
      await segura.query('SELECT RELEASE_LOCK(?)', [TRAVA]);
      const imp = await importacao;
      expect(imp.statusCode).toBe(200);
      expect(imp.json<Enfermagem.ResultadoImportacao>()).toMatchObject({ inseridos: 2 });
      await cadastro;
      // As sugestões de médicos continuam gravadas, uma vez cada.
      expect(await db.select().from(enfMedicos).where(eq(enfMedicos.nome, novo))).toHaveLength(1);
    } finally {
      await segura.query('SELECT RELEASE_LOCK(?)', [TRAVA]);
      segura.release();
      await db.execute(sql.raw('DROP TRIGGER IF EXISTS enf5_carga2_04'));
    }
  }, 120_000);

  it('XE8: falha de banco no meio desfaz tudo (nenhuma linha gravada) e o log não leva a planilha', async () => {
    const db = amb.deps.banco.db;
    await db.execute(
      sql.raw(`CREATE TRIGGER enf5_falha_forcada BEFORE INSERT ON enf_cirurgias FOR EACH ROW
      BEGIN IF NEW.paciente = '${PAC}IMP FALHA' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falha forçada'; END IF; END`),
    );
    linhasDoLog.length = 0;
    try {
      const r = await enviar(
        csv([cab, `${diasAtras(3)};D;${PAC}IMP OK1;;;P;`, `${diasAtras(3)};D;${PAC}IMP FALHA;;;P;`]),
      );
      expect(r.statusCode).toBe(500);
      expect(r.json()).toEqual({ erro: 'importacao_desfeita', mensagem: M.importacaoDesfeita });
      expect(
        await db
          .select()
          .from(enfCirurgias)
          .where(like(enfCirurgias.paciente, `${PAC}IMP%`)),
      ).toEqual([]);
      const log = linhasDoLog.join('');
      expect(log).toContain('importação da enfermagem desfeita');
      expect(log).not.toContain(`${PAC}IMP`);
    } finally {
      await db.execute(sql.raw('DROP TRIGGER IF EXISTS enf5_falha_forcada'));
    }
  });
});

// ---------------------------------------------------------------------------
// Listas (EF79-EF82)
// ---------------------------------------------------------------------------

describe('listas', () => {
  it('procedimento: salvar (repetido com outra caixa reativa), alternar, remover; médico idem; auditoria só com ids', async () => {
    const db = amb.deps.banco.db;
    const marco = await marcoAuditoria();
    const nome = `${PAC}Proc Teste`;
    expect(
      (await pedir('listas', 'POST', '/listas/procedimentos', { nome: `  ${nome}  `, protese: true })).json(),
    ).toEqual({
      mensagem: M.procedimentoSalvo,
    });
    const [p] = await db.select().from(enfProcedimentos).where(eq(enfProcedimentos.nome, nome));
    expect([p!.protesePadrao, p!.prazoPadrao, p!.ativo]).toEqual([1, 90, 1]);
    expect((await pedir('listas', 'POST', `/listas/procedimentos/${p!.id}/alternar`)).json()).toEqual({
      mensagem: null,
    });
    await pedir('listas', 'POST', '/listas/procedimentos', { nome: nome.toUpperCase() });
    const [p2] = await db.select().from(enfProcedimentos).where(eq(enfProcedimentos.id, p!.id));
    expect([p2!.nome, p2!.protesePadrao, p2!.prazoPadrao, p2!.ativo, p2!.ordem]).toEqual([
      nome,
      0,
      30,
      1,
      p!.ordem,
    ]);
    expect((await pedir('listas', 'POST', '/listas/procedimentos', { nome: '   ' })).json()).toEqual({
      mensagem: null,
    });
    expect((await pedir('listas', 'DELETE', `/listas/procedimentos/${p!.id}`)).json()).toEqual({
      mensagem: M.procedimentoRemovido,
    });
    expect((await pedir('listas', 'DELETE', '/listas/procedimentos/999999')).json()).toEqual({
      mensagem: M.procedimentoRemovido,
    });
    const med = `${PAC}Dra. Lista`;
    expect((await pedir('listas', 'POST', '/listas/medicos', { nome: med })).json()).toEqual({
      mensagem: M.medicoSalvo,
    });
    const [m] = await db.select().from(enfMedicos).where(eq(enfMedicos.nome, med));
    await pedir('listas', 'POST', `/listas/medicos/${m!.id}/alternar`);
    expect((await db.select().from(enfMedicos).where(eq(enfMedicos.id, m!.id)))[0]!.ativo).toBe(0);
    await pedir('listas', 'POST', '/listas/medicos', { nome: med });
    expect((await db.select().from(enfMedicos).where(eq(enfMedicos.id, m!.id)))[0]!.ativo).toBe(1);
    expect((await pedir('listas', 'DELETE', `/listas/medicos/${m!.id}`)).json()).toEqual({
      mensagem: M.medicoRemovido,
    });
    const lista = (await pedir('listas', 'GET', '/listas')).json<Enfermagem.ListasResposta>();
    expect(lista.procedimentos.length).toBeGreaterThan(0);
    const aud = await auditoriaDepois(marco);
    expect(aud.map((a) => a.action)).toEqual([
      'enf.procedimento_salvar',
      'enf.procedimento_alternar',
      'enf.procedimento_salvar',
      'enf.procedimento_remover',
      'enf.medico_salvar',
      'enf.medico_alternar',
      'enf.medico_salvar',
      'enf.medico_remover',
    ]);
    expect(aud.every((a) => a.details === null && /^\d+$/.test(a.entityId ?? ''))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// LGPD: auditoria e log sem dado de paciente (XE1, XE16)
// ---------------------------------------------------------------------------

describe('nada de dado de paciente na auditoria nem no log', () => {
  it('um fluxo completo com textos marcados não deixa nenhum deles em audit_log nem no log do servidor', async () => {
    const db = amb.deps.banco.db;
    const marco = await marcoAuditoria();
    linhasDoLog.length = 0;
    const MARCA = `${PAC}SIGILO`;
    const nova = await pedir('operador', 'POST', '/cirurgias', {
      dataCirurgia: diasAtras(40),
      paciente: `${MARCA} PACIENTE`,
      medico: `${MARCA} MEDICO`,
      celular: '00900000606',
      email: 'sigilo@example.com',
      procedimento: `${MARCA} PROCEDIMENTO`,
      protese: true,
    });
    const id = nova.json<{ id: number }>().id;
    await pedir('operador', 'POST', '/cirurgias/consulta', { busca: `${MARCA} BUSCA` });
    await pedir('operador', 'POST', `/cirurgias/${id}/tentativas`, {
      resultado: 'desligou',
      observacao: `${MARCA} OBS`,
    });
    await pedir('operador', 'POST', `/cirurgias/${id}/tentativas`, {
      resultado: 'caixa',
      data: `${MARCA}DATA`,
    });
    await pedir('operador', 'PUT', `/cirurgias/${id}/questionario`, {
      febre: '1',
      vermelhidao: '1',
      dor: '1',
      secrecao: 'pus',
      feridaAbriu: '1',
      antibiotico: '1',
      retornoMedico: 'reoperacao',
      observacoes: `${MARCA} RELATO`,
    });
    await pedir('ccih', 'PUT', `/cirurgias/${id}/avaliacao`, {
      classificacao: 'isc_orgao',
      responsavelCcih: `${MARCA} RESP`,
    });
    await pedir('ccih', 'GET', `/cirurgias/${id}`);
    const aud = await auditoriaDepois(marco);
    expect(aud.length).toBeGreaterThanOrEqual(4);
    const textoAud = JSON.stringify(aud);
    const log = linhasDoLog.join('');
    for (const proibido of [
      MARCA,
      '00900000606',
      'sigilo@example.com',
      'desligou',
      'isc_orgao',
      'reoperacao',
      'pus',
    ]) {
      expect(textoAud, proibido).not.toContain(proibido);
      expect(log, proibido).not.toContain(proibido);
    }
    await db.delete(enfMedicos).where(eq(enfMedicos.nome, `${MARCA} MEDICO`));
  });
});

// ---------------------------------------------------------------------------
// Tradutor dos endereços antigos (EF85, XE3)
// ---------------------------------------------------------------------------

describe('tradutor dos endereços antigos da Enfermagem', () => {
  const t = (q: string) => traduzirEnderecoAntigo(q, { basePath: '/app', modulos: MODULOS });

  it('cada padrão vai ao destino certo', () => {
    expect(t('m=enfermagem')).toEqual({ caminho: '/app/enfermagem', exato: true });
    expect(t('m=enfermagem&page=PAINEL')).toEqual({ caminho: '/app/enfermagem', exato: true });
    expect(
      t('m=enfermagem&page=pacientes&status=ligar&alerta=vermelho&protese=1&mes=3&ano=2027&p=2'),
    ).toEqual({
      caminho: '/app/enfermagem/pacientes?status=ligar&alerta=vermelho&protese=1&mes=3&ano=2027&p=2',
      exato: true,
    });
    expect(t('m=enfermagem&page=paciente&id=42')).toEqual({
      caminho: '/app/enfermagem/cirurgias/42',
      exato: true,
    });
    expect(t('m=enfermagem&page=paciente&id=abc')).toBeNull();
    expect(t('m=enfermagem&page=editar')).toEqual({ caminho: '/app/enfermagem/cirurgias/nova', exato: true });
    expect(t('m=enfermagem&page=editar&id=7')).toEqual({
      caminho: '/app/enfermagem/cirurgias/7/editar',
      exato: true,
    });
    expect(t('m=enfermagem&page=relatorio&mes=2&ano=2027')).toEqual({
      caminho: '/app/enfermagem/relatorio?mes=2&ano=2027',
      exato: true,
    });
    expect(t('m=enfermagem&page=roteiro')?.caminho).toBe('/app/enfermagem/roteiro');
    expect(t('m=enfermagem&page=importar&modelo=1')?.caminho).toBe('/app/enfermagem/importar');
    expect(t('m=enfermagem&page=config')?.caminho).toBe('/app/enfermagem/listas');
    expect(t('m=enfermagem&page=xpto')).toBeNull();
    expect(t('m=enfermagem&page=')).toBeNull();
    expect(t('m=admin&a=module&slug=enfermagem')).toBeNull();
  });

  it('fid2-02: o page baixa só ASCII, como o strtolower do PHP 8 — "İ" (U+0130) não vira "i" e o PHP responde 404', () => {
    // No PHP: preg_replace('/[^a-z0-9\-]/', '', strtolower('PACİENTE')) = 'pacente' → 404.
    for (const page of [
      'PAC%C4%B0ENTE&id=5',
      '%C4%B0MPORTAR',
      'PA%C4%B0NEL',
      'CONF%C4%B0G',
      'RELATOR%C4%B0O&mes=1',
    ]) {
      expect(t(`m=enfermagem&page=${page}`), page).toBeNull();
    }
    // A maiúscula ASCII continua valendo, como no PHP.
    expect(t('m=enfermagem&page=PACIENTE&id=5')?.caminho).toBe('/app/enfermagem/cirurgias/5');
  });

  it('q, proc e medico nunca chegam ao destino; status desconhecido fica de fora; nada sai do domínio', () => {
    const d = t(
      'm=enfermagem&page=pacientes&q=MARIA%20DA%20SILVA&proc=MAMOPLASTIA&medico=DR.%20X&status=MARIA&alerta=%2F%2Fmal.example.com',
    );
    expect(d).toEqual({ caminho: '/app/enfermagem/pacientes', exato: true });
    for (const q of [
      'm=enfermagem&page=paciente&id=1%2F..%2F..%2F',
      'm=enfermagem&page=pacientes&status=%2F%2Fexample.com',
      'm=enfermagem&page=paciente&id=%2F%2Fexample.com',
      'm=enfermagem&page=relatorio&mes=javascript:alert(1)',
    ]) {
      const r = t(q);
      if (r) {
        expect(r.caminho.startsWith('/app/enfermagem')).toBe(true);
        expect(r.caminho).not.toMatch(/\/\/|\\|javascript:|example\.com|MARIA/i);
      }
    }
  });
});
