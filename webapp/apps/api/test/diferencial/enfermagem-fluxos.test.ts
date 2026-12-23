/**
 * Diferenciais da Busca Fonada da CCIH contra o PHP VIVO
 * (docs/porte-enfermagem.md §7.2): cada caso faz o MESMO GESTO nos dois lados
 * — no PHP (php -S na raiz do repositório, formulário com o token CSRF lido
 * da página, como o navegador) e no app novo (inject) —, sobre cirurgias
 * gêmeas (iguais em tudo menos o id) ou um depois do outro na mesma tabela
 * (o que um lado gravou é apagado antes do outro), e compara:
 *
 *  - as linhas gravadas em enf_cirurgias, enf_tentativas, enf_procedimentos e
 *    enf_medicos (menos ids e carimbos de hora);
 *  - a mensagem: o aviso (flash) da página de destino do PHP × a `mensagem`
 *    da API;
 *  - o derivado depois do gesto: enf_derivar do PHP (harness
 *    php/enfermagem.php) × o `derivado` da ficha do app;
 *  - lista, painel e relatório: os mesmos ids, na mesma ordem, os mesmos
 *    números e as mesmas linhas da tabela (lidos do HTML do PHP).
 *
 * As divergências deliberadas são asseridas dos dois lados (o PHP faz X, o
 * app faz Y): XE2, XE9, XE12, XE13, XE14, XE15, XE17 e XE21 (o percentual
 * nas metades exatas, conforme a versão do PHP). Revisão, rodada 1: as ações
 * da ficha sem ccih.view (seg1-02, 403 dos dois lados) e o BOM com o resto
 * em Windows-1252 (fid1-02, igual nos dois). Sem interoperação (nenhum
 * caso "um lado grava, o outro abre"; plano, §6 item 10). As datas são
 * relativas a hoje, nos dois lados no mesmo dia.
 *
 * O PHP sobe na porta de ENF_PHP_PORTA (a faixa desta frente de trabalho na
 * máquina compartilhada; sem ela, uma porta livre).
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, gt, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enfCirurgias, enfMedicos, enfProcedimentos, enfTentativas } from '@unificar/db';
import { Enfermagem, chavesDoModulo, expandir, presetsDoModulo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  criarCirurgia,
  criarTentativa,
  definirConfigEnf,
  diasAtras,
  limparEnfermagem,
  type NovaCirurgia,
} from '../apoio/enfermagem';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, ServidorPhp, type CamposFormulario } from '../apoio/servidorPhp';

const E = Enfermagem;
const M = E.MENSAGENS_ENFERMAGEM;
const P = 'enf5df_';
const PAC = 'ENF5DF_';
const SENHA = 'Senha@Forte1';
const BASE = `${API}/enfermagem`;
const TODAS = ['ccih.view', 'ccih.manage', 'ccih.classify', 'ccih.import', 'ccih.export', 'ccih.config'];
const aqui = dirname(fileURLToPath(import.meta.url));
/** O PHP dos diferenciais é o 8.4 da produção (PHP_BIN)? O number_format dele não pré-arredonda (XE21). */
const PHP_84 =
  Number(execFileSync(process.env.PHP_BIN ?? 'php', ['-r', 'echo PHP_VERSION_ID;'], { encoding: 'utf8' })) >=
  80400;

let amb: AmbienteTeste;
let php: ServidorPhp;
let cliente: ClientePhp;
let sessao: Sessao;
let usuario: number;

beforeAll(async () => {
  amb = await montarAmbiente({ modulos: MODULOS });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparEnfermagem(db, PAC);
  await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.resultadosEncerram.chave, undefined);
  await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.chave, undefined);
  const porta = Number(process.env.ENF_PHP_PORTA ?? '') || undefined;
  php = await ServidorPhp.iniciar(
    process.env.DB_NAME ?? 'unificar_webapp_test',
    {},
    { sessoesProprias: true, porta },
  );
  usuario = await criarUsuario(db, {
    username: `${P}ccih`,
    hash: await gerarHashSenha(SENHA),
    nome: 'Pessoa CCIH',
  });
  await conceder(db, 'user', usuario, 'enfermagem', TODAS);
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, `${P}ccih`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(`${P}ccih`, SENHA);
}, 60_000);

afterAll(async () => {
  const db = amb.deps.banco.db;
  await limparEnfermagem(db, PAC);
  await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.resultadosEncerram.chave, undefined);
  await definirConfigEnf(db, E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.chave, undefined);
  await limparFixtures(db, P);
  await php?.parar();
  await amb.encerrar();
});

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';
function node(metodo: Metodo, caminho: string, corpo?: unknown) {
  return amb.app.inject({
    method: metodo,
    url: `${BASE}${caminho}`,
    ...comSessao(sessao),
    ...(corpo !== undefined ? { payload: corpo as object } : {}),
  });
}

/** O aviso que a pessoa vê depois do gesto no PHP (o primeiro flash da página de destino). */
const avisoPhp = (r: { avisos: { tipo: string; texto: string }[] }) => r.avisos[0] ?? null;
const TIPO: Record<string, string> = { success: 'sucesso', danger: 'erro', warning: 'aviso' };

/** O aviso equivalente do app: a mensagem da resposta (422 = erro). */
function avisoNode(r: { statusCode: number; json: () => unknown }) {
  const c = r.json() as { mensagem: string; tipo?: string };
  return { tipo: r.statusCode === 422 ? 'erro' : (c.tipo ?? 'sucesso'), texto: c.mensagem };
}

function mesmoAviso(
  rp: { avisos: { tipo: string; texto: string }[] },
  rn: { statusCode: number; json: () => unknown },
) {
  const a = avisoPhp(rp);
  expect(a, 'o PHP não mostrou aviso').not.toBeNull();
  expect(avisoNode(rn)).toEqual({ tipo: TIPO[a!.tipo] ?? a!.tipo, texto: a!.texto });
}

async function linhaCirurgia(id: number) {
  const [c] = await amb.deps.banco.db.select().from(enfCirurgias).where(eq(enfCirurgias.id, id));
  if (!c) return null;
  const { id: _i, createdAt: _c, updatedAt: _u, ...resto } = c;
  return resto;
}

async function linhasTentativas(id: number) {
  const ts = await amb.deps.banco.db
    .select()
    .from(enfTentativas)
    .where(eq(enfTentativas.cirurgiaId, id))
    .orderBy(enfTentativas.id);
  return ts.map(({ id: _i, cirurgiaId: _c, createdAt: _a, ...r }) => r);
}

/** Duas cirurgias iguais (a do PHP e a do app) com as tentativas iguais. */
async function gemeas(c: NovaCirurgia, tentativas: Partial<typeof enfTentativas.$inferInsert>[] = []) {
  const db = amb.deps.banco.db;
  const par: number[] = [];
  for (let i = 0; i < 2; i++) {
    const id = await criarCirurgia(db, { createdBy: usuario, ...c });
    for (const t of tentativas) await criarTentativa(db, { createdBy: usuario, ...t, cirurgiaId: id });
    par.push(id);
  }
  return par as [number, number];
}

/** O derivado do PHP (enf_derivar) × o da ficha do app, normalizado (null ↔ ''). */
async function mesmoDerivado(idPhp: number, idNode: number) {
  const [p] = consultarPhp<Record<string, unknown> | null>([{ tipo: 'derivar', id: idPhp }], HARNESS);
  const f = (await node('GET', `/cirurgias/${idNode}`)).json<Enfermagem.FichaResposta>();
  const d = f.derivado;
  expect({
    protese: d.protese,
    ligarAPartir: d.ligarAPartir ?? '',
    vigiarAte: d.vigiarAte ?? '',
    ligar60: d.ligar60 ?? '',
    ligar90: d.ligar90 ?? '',
    status: d.status,
    alerta: d.alerta,
    r60: d.r60,
    r90: d.r90,
  }).toEqual(p);
}

const HARNESS = resolve(aqui, 'php/enfermagem.php');

/** O mesmo gesto na ficha: PHP (op=...) na gêmea A, app na gêmea B; compara linhas, aviso e derivado. */
async function gestoNaFicha(
  c: NovaCirurgia,
  camposPhp: CamposFormulario,
  metodo: Metodo,
  caminho: (id: number) => string,
  corpo: unknown,
  tentativas: Partial<typeof enfTentativas.$inferInsert>[] = [],
) {
  const [a, b] = await gemeas(c, tentativas);
  const rp = await cliente.postar(`index.php?m=enfermagem&page=paciente&id=${a}`, camposPhp);
  const rn = await node(metodo, caminho(b), corpo);
  mesmoAviso(rp, rn);
  expect(await linhaCirurgia(b)).toEqual(await linhaCirurgia(a));
  expect(await linhasTentativas(b)).toEqual(await linhasTentativas(a));
  if (await linhaCirurgia(a)) await mesmoDerivado(a, b);
  return { a, b, rp, rn };
}

// ---------------------------------------------------------------------------
// 1. Cadastro e edição
// ---------------------------------------------------------------------------

describe('cadastro e edição × editar.php', () => {
  async function cadastrar(campos: {
    data: string;
    paciente: string;
    medico: string;
    celular?: string;
    email?: string;
    procedimento: string;
    protese?: boolean;
  }) {
    const db = amb.deps.banco.db;
    const [marco] = await db.select({ n: sql<number>`COALESCE(MAX(id), 0)` }).from(enfCirurgias);
    const rp = await cliente.postar('index.php?m=enfermagem&page=editar', {
      data_cirurgia: campos.data,
      paciente: campos.paciente,
      medico: campos.medico,
      celular: campos.celular ?? '',
      email: campos.email ?? '',
      procedimento: campos.procedimento,
      ...(campos.protese ? { protese: '1' } : {}),
    });
    const doPhp = await db
      .select()
      .from(enfCirurgias)
      .where(gt(enfCirurgias.id, Number(marco!.n)));
    const medicosPhp = await db
      .select({ nome: enfMedicos.nome, ativo: enfMedicos.ativo })
      .from(enfMedicos)
      .where(like(enfMedicos.nome, `${PAC}%`));
    await limparEnfermagem(db, PAC);
    const rn = await node('POST', '/cirurgias', {
      dataCirurgia: campos.data,
      paciente: campos.paciente,
      medico: campos.medico,
      celular: campos.celular ?? '',
      email: campos.email ?? '',
      procedimento: campos.procedimento,
      protese: campos.protese ?? false,
    });
    const doNode = await db
      .select()
      .from(enfCirurgias)
      .where(gt(enfCirurgias.id, Number(marco!.n)));
    const medicosNode = await db
      .select({ nome: enfMedicos.nome, ativo: enfMedicos.ativo })
      .from(enfMedicos)
      .where(like(enfMedicos.nome, `${PAC}%`));
    const sem = (l: typeof doPhp) => l.map(({ id: _i, createdAt: _c, updatedAt: _u, ...r }) => r);
    expect(sem(doNode)).toEqual(sem(doPhp));
    expect(medicosNode).toEqual(medicosPhp);
    mesmoAviso(rp, rn);
    await limparEnfermagem(db, PAC);
    return { rp, rn };
  }

  const ok = { paciente: `${PAC}Paciente Um`, medico: `${PAC}Dr. Um`, procedimento: 'ABDOMINOPLASTIA' };

  it('válido, com prótese, celular com máscara, e-mail, nome de 201 caracteres', async () => {
    await cadastrar({ ...ok, data: diasAtras(10) });
    await cadastrar({
      ...ok,
      data: diasAtras(10),
      protese: true,
      celular: '(00) 9.0000-0601',
      email: 'a@example.com',
    });
    await cadastrar({
      ...ok,
      data: diasAtras(3),
      paciente: `${PAC}${'X'.repeat(201)}`,
      medico: `  ${PAC}${'M'.repeat(170)}  `,
    });
  });

  it('datas recusadas e campos vazios em várias combinações: as mesmas mensagens juntadas, nada gravado', async () => {
    const anoMax = Number(diasAtras(0).slice(0, 4)) + 1;
    for (const data of ['0026-12-01', '20261-12-01', '2027-02-30', '01/02/2027', '', `${anoMax + 1}-01-01`]) {
      await cadastrar({ ...ok, data });
    }
    await cadastrar({ data: '', paciente: '', medico: '', procedimento: '' });
    await cadastrar({
      data: diasAtras(1),
      paciente: '',
      medico: ok.medico,
      procedimento: '',
      email: 'invalido@',
    });
    await cadastrar({ ...ok, data: diasAtras(1), email: 'x@y' });
  });

  it('médico já sugerido com outra caixa e inativo: nenhuma sugestão nova e continua inativo (EF60)', async () => {
    const db = amb.deps.banco.db;
    const preparar = async () => {
      await limparEnfermagem(db, PAC);
      await db.insert(enfMedicos).values({ nome: `${PAC}DR. CAIXA`, ativo: 0 });
    };
    const medicos = () =>
      db
        .select({ nome: enfMedicos.nome, ativo: enfMedicos.ativo })
        .from(enfMedicos)
        .where(like(enfMedicos.nome, `${PAC}%`));
    const campos = { paciente: `${PAC}CAIXA`, medico: `${PAC}Dr. Caixa`, procedimento: 'ABDOMINOPLASTIA' };
    await preparar();
    const rp = await cliente.postar('index.php?m=enfermagem&page=editar', {
      data_cirurgia: diasAtras(2),
      ...campos,
    });
    const doPhp = await medicos();
    await preparar();
    const rn = await node('POST', '/cirurgias', { dataCirurgia: diasAtras(2), ...campos });
    expect(await medicos()).toEqual(doPhp);
    expect(doPhp).toEqual([{ nome: `${PAC}DR. CAIXA`, ativo: 0 }]);
    mesmoAviso(rp, rn);
    await limparEnfermagem(db, PAC);
  });

  it('edição: o mesmo UPDATE e a mesma mensagem', async () => {
    const [a, b] = await gemeas({ paciente: `${PAC}EDIT`, dataCirurgia: diasAtras(20) });
    const campos = {
      paciente: `${PAC}EDIT NOVO`,
      medico: `${PAC}Dra. Dois`,
      procedimento: 'MAMOPLASTIA',
      celular: '0',
    };
    const rp = await cliente.postar(`index.php?m=enfermagem&page=editar&id=${a}`, {
      data_cirurgia: diasAtras(21),
      ...campos,
      email: '',
      protese: '1',
    });
    const rn = await node('PUT', `/cirurgias/${b}`, {
      dataCirurgia: diasAtras(21),
      ...campos,
      protese: true,
    });
    mesmoAviso(rp, rn);
    const lp = await linhaCirurgia(a);
    const ln = await linhaCirurgia(b);
    // XE12: celular "0" grava NULL no PHP e "0" no app; o resto igual.
    expect([lp!.celular, ln!.celular]).toEqual([null, '0']);
    expect({ ...ln, celular: null }).toEqual(lp);
    await limparEnfermagem(amb.deps.banco.db, PAC);
  });
});

// ---------------------------------------------------------------------------
// 2. Ficha: tentativa, questionário, retornos, avaliação, exclusão
// ---------------------------------------------------------------------------

describe('gravações da ficha × paciente.php', () => {
  const tentativa = (
    c: NovaCirurgia,
    campos: Record<string, string>,
    ts: Partial<typeof enfTentativas.$inferInsert>[] = [],
  ) =>
    gestoNaFicha(
      c,
      { op: 'tentativa', ...campos },
      'POST',
      (id) => `/cirurgias/${id}/tentativas`,
      {
        fase: campos.fase ?? '',
        data: campos.data ?? '',
        resultado: campos.resultado ?? '',
        observacao: campos.observacao ?? '',
      },
      ts,
    );

  it('tentativa com cada resultado, sucesso recusado nas três fases, observação de 501 caracteres', async () => {
    const sem: NovaCirurgia = { paciente: `${PAC}T`, dataCirurgia: diasAtras(40) };
    const com: NovaCirurgia = {
      paciente: `${PAC}TP`,
      dataCirurgia: diasAtras(100),
      protese: 1,
      prazoDias: 90,
    };
    for (const r of E.CHAVES_RESULTADO) await tentativa(sem, { fase: 'd30', resultado: r });
    await tentativa(sem, { resultado: '' });
    await tentativa(sem, { resultado: 'xpto' });
    await tentativa(com, { fase: 'd60', resultado: 'atendeu' });
    await tentativa(com, { fase: 'd90', resultado: 'whatsapp' });
    await tentativa(com, { fase: 'd60', resultado: 'caixa' });
    await tentativa(com, { fase: 'd90', resultado: 'faleceu' });
    await tentativa(sem, { resultado: 'caixa', observacao: ` ${'o'.repeat(501)} ` });
    await tentativa(sem, { resultado: 'caixa', fase: 'xyz', data: diasAtras(2) });
  });

  it('datas: futura, antes da cirurgia, inválida, cirurgia futura com data vazia', async () => {
    const c: NovaCirurgia = { paciente: `${PAC}TD`, dataCirurgia: diasAtras(40) };
    await tentativa(c, { resultado: 'caixa', data: diasAtras(-1) });
    await tentativa(c, { resultado: 'caixa', data: diasAtras(41) });
    await tentativa(c, { resultado: 'caixa', data: '2027-13-01' });
    await tentativa(c, { resultado: 'caixa', data: '31/12/2026' });
    await tentativa({ paciente: `${PAC}TF`, dataCirurgia: diasAtras(-5) }, { resultado: 'caixa' });
  });

  it('XE12: observação "0" grava NULL no PHP e "0" no app', async () => {
    const [a, b] = await gemeas({ paciente: `${PAC}T0`, dataCirurgia: diasAtras(40) });
    await cliente.postar(`index.php?m=enfermagem&page=paciente&id=${a}`, {
      op: 'tentativa',
      resultado: 'caixa',
      observacao: '0',
    });
    await node('POST', `/cirurgias/${b}/tentativas`, { resultado: 'caixa', observacao: '0' });
    const [tp] = await linhasTentativas(a);
    const [tn] = await linhasTentativas(b);
    expect([tp!.observacao, tn!.observacao]).toEqual([null, '0']);
  });

  it('XE17: tentativa d60 numa cirurgia sem prótese — o PHP grava, o app recusa com a mensagem do retorno', async () => {
    const [a, b] = await gemeas({ paciente: `${PAC}T17`, dataCirurgia: diasAtras(70) });
    const rp = await cliente.postar(`index.php?m=enfermagem&page=paciente&id=${a}`, {
      op: 'tentativa',
      fase: 'd60',
      resultado: 'caixa',
    });
    const rn = await node('POST', `/cirurgias/${b}/tentativas`, { fase: 'd60', resultado: 'caixa' });
    expect(avisoPhp(rp)?.texto).toBe(M.tentativaRegistrada);
    expect(await linhasTentativas(a)).toHaveLength(1);
    expect(rn.statusCode).toBe(422);
    expect(rn.json()).toMatchObject({ mensagem: M.semProtese(60) });
    expect(await linhasTentativas(b)).toEqual([]);
  });

  const questionario = (
    c: NovaCirurgia,
    campos: Record<string, string>,
    ts: Partial<typeof enfTentativas.$inferInsert>[] = [],
  ) =>
    gestoNaFicha(
      c,
      { op: 'questionario', ...campos },
      'PUT',
      (id) => `/cirurgias/${id}/questionario`,
      {
        contatoData: campos.contato_data ?? '',
        contatoResultado: campos.contato_resultado ?? '',
        febre: campos.febre ?? '',
        vermelhidao: campos.vermelhidao ?? '',
        dor: campos.dor ?? '',
        secrecao: campos.secrecao ?? '',
        feridaAbriu: campos.ferida_abriu ?? '',
        antibiotico: campos.antibiotico ?? '',
        retornoMedico: campos.retorno_medico ?? '',
        observacoes: campos.observacoes ?? '',
      },
      ts,
    );
  const sete = {
    febre: '0',
    vermelhidao: '1',
    dor: '0',
    secrecao: 'pus',
    ferida_abriu: '0',
    antibiotico: '1',
    retorno_medico: 'extra',
  };

  it('questionário completo, parcial (EF9 ligado e desligado), antecipado, C10, data futura, cirurgia futura', async () => {
    const c: NovaCirurgia = { paciente: `${PAC}Q`, dataCirurgia: diasAtras(40) };
    await questionario(c, {
      ...sete,
      contato_data: diasAtras(5),
      contato_resultado: 'whatsapp',
      observacoes: ' relato ',
    });
    await questionario(c, { febre: '1', contato_data: diasAtras(5) });
    await questionario(c, { ...sete, contato_data: diasAtras(35) });
    await questionario(c, { ...sete, contato_data: diasAtras(35) }, [
      { fase: 'd30', data: diasAtras(6), resultado: 'atendeu', sucesso: 1 },
    ]);
    await questionario({ ...c, contatoData: diasAtras(7) }, { ...sete, contato_data: diasAtras(36) });
    await questionario(c, { ...sete, contato_data: diasAtras(-1) });
    await questionario({ paciente: `${PAC}QF`, dataCirurgia: diasAtras(-3) }, { ...sete });
    await questionario(c, { ...sete, febre: 'sim', secrecao: 'PUS', contato_resultado: 'caixa' });
    await definirConfigEnf(amb.deps.banco.db, E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.chave, 'off');
    try {
      await questionario(c, { febre: '1', contato_data: diasAtras(5) });
    } finally {
      await definirConfigEnf(
        amb.deps.banco.db,
        E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.chave,
        undefined,
      );
    }
  });

  const retorno = (
    c: NovaCirurgia,
    dias: 60 | 90,
    campos: Record<string, string>,
    ts: Partial<typeof enfTentativas.$inferInsert>[] = [],
  ) =>
    gestoNaFicha(
      c,
      { op: `c${dias}`, ...campos },
      'PUT',
      (id) => `/cirurgias/${id}/retornos/${dias}`,
      { data: campos.data ?? '', resultado: campos.resultado ?? '', sinais: campos.sinais ?? '' },
      ts,
    );

  it('retornos: sem prótese, com sucesso, sem sucesso, óbito, antecipado e PDE8 (igual nos dois)', async () => {
    const com: NovaCirurgia = { paciente: `${PAC}R`, dataCirurgia: diasAtras(95), protese: 1, prazoDias: 90 };
    await retorno({ paciente: `${PAC}RS`, dataCirurgia: diasAtras(95) }, 60, { resultado: 'atendeu' });
    await retorno(com, 60, { resultado: 'atendeu', data: diasAtras(30), sinais: '1' });
    await retorno(com, 90, { resultado: 'whatsapp', sinais: '0' });
    await retorno(com, 60, { resultado: 'nao_atendeu', sinais: '1' });
    await retorno(com, 90, { resultado: 'faleceu' });
    await retorno(com, 60, { resultado: 'xpto', data: diasAtras(50) });
    // PDE8: retorno antecipado depois de um realizado sobrescreve (regra mantida nos dois lados).
    await retorno({ ...com, contato60Data: diasAtras(30), contato60Resultado: 'atendeu' }, 60, {
      resultado: 'atendeu',
      data: diasAtras(55),
    });
  });

  it('avaliação da CCIH e exclusão (com a segunda confirmação no app, XE4)', async () => {
    const c: NovaCirurgia = { paciente: `${PAC}A`, dataCirurgia: diasAtras(40) };
    await gestoNaFicha(
      c,
      {
        op: 'ccih',
        classificacao: 'isc_superficial',
        data_diagnostico: diasAtras(2),
        notificado: 'sim',
        responsavel_ccih: ` ${'R'.repeat(170)} `,
      },
      'PUT',
      (id) => `/cirurgias/${id}/avaliacao`,
      {
        classificacao: 'isc_superficial',
        dataDiagnostico: diasAtras(2),
        notificado: 'sim',
        responsavelCcih: ` ${'R'.repeat(170)} `,
      },
    );
    await gestoNaFicha(
      c,
      { op: 'ccih', classificacao: 'xx', data_diagnostico: '', notificado: '', responsavel_ccih: '' },
      'PUT',
      (id) => `/cirurgias/${id}/avaliacao`,
      { classificacao: 'xx', dataDiagnostico: '', notificado: '', responsavelCcih: '' },
    );
    const ts = [{ fase: 'd30' as const, data: diasAtras(3), resultado: 'caixa' }];
    const r = await gestoNaFicha(
      c,
      { op: 'excluir' },
      'DELETE',
      (id) => `/cirurgias/${id}`,
      { confirmacao: 'EXCLUIR' },
      ts,
    );
    expect(await linhaCirurgia(r.a)).toBeNull();
    expect(await linhasTentativas(r.b)).toEqual([]);
  });
});

describe('seg1-02: ações da ficha sem ccih.view × paciente.php (o mesmo gesto, 403 dos dois lados)', () => {
  const contas: Record<string, { cliente: ClientePhp; sessao: Sessao }> = {};
  beforeAll(async () => {
    const db = amb.deps.banco.db;
    for (const [nome, chave] of [
      ['somanage', 'ccih.manage'],
      ['soclassify', 'ccih.classify'],
    ] as const) {
      const id = await criarUsuario(db, { username: `${P}${nome}`, hash: await gerarHashSenha(SENHA) });
      await conceder(db, 'user', id, 'enfermagem', [chave]);
      await limparTentativas(amb.deps);
      const s = (await entrar(amb.app, `${P}${nome}`, SENHA)).sessao!;
      const c = new ClientePhp(php.url);
      await limparTentativas(amb.deps);
      await c.entrar(`${P}${nome}`, SENHA);
      contas[nome] = { cliente: c, sessao: s };
    }
  }, 60_000);

  it('só ccih.manage (tentativa, questionário, retorno, exclusão) e só ccih.classify (avaliação): 403, nada gravado; id inexistente também 403', async () => {
    const [a, b] = await gemeas({
      paciente: `${PAC}SEG102`,
      dataCirurgia: diasAtras(95),
      protese: 1,
      prazoDias: 90,
    });
    const antesA = await linhaCirurgia(a);
    const antesB = await linhaCirurgia(b);
    const gestos: [string, Record<string, string>, Metodo, string, unknown][] = [
      [
        'somanage',
        { op: 'tentativa', resultado: 'nao_atendeu' },
        'POST',
        'tentativas',
        { resultado: 'nao_atendeu' },
      ],
      [
        'somanage',
        { op: 'questionario', febre: '1', secrecao: 'pus' },
        'PUT',
        'questionario',
        { febre: '1', secrecao: 'pus' },
      ],
      [
        'somanage',
        { op: 'c60', resultado: 'atendeu', sinais: '1' },
        'PUT',
        'retornos/60',
        { resultado: 'atendeu', sinais: '1' },
      ],
      ['somanage', { op: 'excluir' }, 'DELETE', '', { confirmacao: 'EXCLUIR' }],
      [
        'soclassify',
        { op: 'ccih', classificacao: 'isc_orgao', notificado: 'nao' },
        'PUT',
        'avaliacao',
        { classificacao: 'isc_orgao', notificado: 'nao' },
      ],
    ];
    for (const [conta, campos, metodo, sufixo, corpo] of gestos) {
      const { cliente: cp, sessao: sn } = contas[conta]!;
      for (const [idPhp, idNode] of [
        [a, b],
        [999999999, 999999999],
      ] as const) {
        const rp = await cp.postar(`index.php?m=enfermagem&page=paciente&id=${idPhp}`, campos);
        const rn = await amb.app.inject({
          method: metodo,
          url: `${BASE}/cirurgias/${idNode}${sufixo ? `/${sufixo}` : ''}`,
          ...comSessao(sn),
          payload: corpo as object,
        });
        expect([rp.status, rn.statusCode], `${conta} ${campos.op ?? ''} ${idPhp}`).toEqual([403, 403]);
        expect(rn.json()).toEqual({ erro: 'permissao', mensagem: M.semPermissao });
        expect(rp.corpo).toContain(M.semPermissao);
      }
    }
    expect(await linhaCirurgia(a)).toEqual(antesA);
    expect(await linhaCirurgia(b)).toEqual(antesB);
    expect(await linhasTentativas(a)).toEqual([]);
    expect(await linhasTentativas(b)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 3 e 4. Lista e painel
// ---------------------------------------------------------------------------

describe('lista × pacientes.php e painel × painel.php', () => {
  beforeAll(async () => {
    const db = amb.deps.banco.db;
    const base = (n: string, dias: number, extra: Partial<NovaCirurgia> = {}) =>
      criarCirurgia(db, {
        paciente: `${PAC}${n}`,
        dataCirurgia: diasAtras(dias),
        createdBy: usuario,
        ...extra,
      });
    for (let i = 0; i < 28; i++) await base(`LIGAR ${String(i).padStart(2, '0')}`, 31 + (i % 5));
    const and1 = await base('ANDAMENTO Ação', 33, { medico: `${PAC}Dra. Ánima` });
    await criarTentativa(db, { cirurgiaId: and1, data: diasAtras(1) });
    const and2 = await base('ANDAMENTO 100%_b', 31, { celular: '00900007777' });
    await criarTentativa(db, { cirurgiaId: and2, data: diasAtras(1) });
    await base('AGUARDA', 3, { procedimento: 'MAMOPLASTIA' });
    const nl = await base('NAO LOC', 60);
    for (let i = 0; i < 3; i++) await criarTentativa(db, { cirurgiaId: nl, data: diasAtras(10 + i) });
    await base('VERMELHO', 95, { protese: 1, prazoDias: 90, contatoData: diasAtras(60), secrecao: 'pus' });
    await base('RETORNO', 92, { protese: 1, prazoDias: 90, contatoData: diasAtras(60), secrecao: 'nao' });
    await base('REALIZADO', 50, { contatoData: diasAtras(10) });
  });

  /** Os ids da lista do PHP, na ordem, e o total do cabeçalho. */
  async function listaPhp(q: Record<string, string>) {
    const r = await cliente.get(
      `index.php?${new URLSearchParams({ m: 'enfermagem', page: 'pacientes', ...q }).toString()}`,
    );
    const ids = [...r.corpo.matchAll(/page=paciente&id=(\d+)" class="fw-semibold/g)].map((m) => Number(m[1]));
    const total = Number(/Pacientes <span class="text-muted fs-6">\((\d+)\)<\/span>/.exec(r.corpo)?.[1]);
    return { ids, total };
  }

  async function listaNode(f: Enfermagem.FiltroCirurgiasEntrada) {
    const r = await node('POST', '/cirurgias/consulta', { todasAsDatas: true, ...f });
    const c = r.json<Enfermagem.ListaCirurgiasResposta>();
    return { ids: c.itens.map((i) => i.id), total: c.paginacao.total };
  }

  it('os mesmos filtros dão os mesmos ids, na mesma ordem, e o mesmo total', async () => {
    const d = diasAtras(33);
    const casos: [Record<string, string>, Enfermagem.FiltroCirurgiasEntrada][] = [
      [{}, {}],
      [{ p: '2' }, { pagina: '2' }],
      [{ p: '99' }, { pagina: '99' }],
      [{ q: PAC }, { busca: PAC }],
      [{ q: `${PAC.toLowerCase()}andamento acao` }, { busca: `${PAC.toLowerCase()}andamento acao` }],
      [{ q: '100%_' }, { busca: '100%_' }],
      [{ q: '7777' }, { busca: '7777' }],
      [{ q: 'dra. anima' }, { busca: 'dra. anima' }],
      [{ status: 'ligar' }, { status: 'ligar' }],
      [{ status: 'em_andamento' }, { status: 'em_andamento' }],
      [
        { status: 'nao_localizado', q: PAC },
        { status: 'nao_localizado', busca: PAC },
      ],
      [{ status: 'xpto' }, { status: 'xpto' }],
      [{ alerta: 'vermelho' }, { alerta: 'vermelho' }],
      [
        { alerta: 'verde', q: PAC },
        { alerta: 'verde', busca: PAC },
      ],
      [
        { protese: '1', q: PAC },
        { protese: '1', busca: PAC },
      ],
      [
        { protese: '0', q: PAC },
        { protese: '0', busca: PAC },
      ],
      [{ proc: 'mamoplastia' }, { procedimento: 'mamoplastia' }],
      [{ medico: `${PAC}dra. anima` }, { medico: `${PAC}dra. anima` }],
      [
        { mes: String(Number(d.slice(5, 7))), ano: d.slice(0, 4), q: PAC },
        { mes: String(Number(d.slice(5, 7))), ano: d.slice(0, 4), busca: PAC },
      ],
      [
        { mes: '13', ano: '2027', q: PAC },
        { mes: '13', ano: '2027', busca: PAC },
      ],
    ];
    for (const [q, f] of casos) {
      expect(await listaNode(f), JSON.stringify(q)).toEqual(await listaPhp(q));
    }
  });

  it('XE14: ano 99999 — o PHP monta um período invertido e esvazia a lista; o app ignora o filtro de mês', async () => {
    const p = await listaPhp({ q: PAC, mes: '1', ano: '99999' });
    const n = await listaNode({ busca: PAC, mes: '1', ano: '99999' });
    expect(p.total).toBe(0);
    expect(n.total).toBe((await listaNode({ busca: PAC })).total);
  });

  it('XE2: cirurgia fora da janela — o PHP lista, o app só com "Todas as datas"', async () => {
    const id = await criarCirurgia(amb.deps.banco.db, {
      paciente: `${PAC}VELHA`,
      dataCirurgia: diasAtras(300),
    });
    try {
      expect((await listaPhp({ q: `${PAC}VELHA` })).ids).toEqual([id]);
      const semJanela = await node('POST', '/cirurgias/consulta', { busca: `${PAC}VELHA` });
      expect(semJanela.json<Enfermagem.ListaCirurgiasResposta>().itens).toEqual([]);
      expect((await listaNode({ busca: `${PAC}VELHA` })).ids).toEqual([id]);
    } finally {
      await amb.deps.banco.db.delete(enfCirurgias).where(eq(enfCirurgias.id, id));
    }
  });

  /** Os números e as listas do painel do PHP, lidos do HTML. */
  async function painelPhp() {
    const html = (await cliente.get('index.php?m=enfermagem&page=painel')).corpo;
    const cartoes = Object.fromEntries(
      [
        ...html.matchAll(
          /<div class="fs-3 fw-bold lh-1 mt-1">(\d+)<\/div>\s*<div class="small text-muted">([^<]+)<\/div>/g,
        ),
      ].map((m) => [m[2], Number(m[1])]),
    );
    const [fila, resto] = html.split('Avisar CCIH</span>');
    const [vermelhos, retornos] = resto!.split('Retornos 60/90 vencidos</span>');
    const ids = (t: string, classe: string) =>
      [...t.matchAll(new RegExp(`page=paciente&id=(\\d+)" class="${classe}`, 'g'))].map((m) => Number(m[1]));
    const badge = (t: string) => Number(/<span class="badge text-bg-[a-z]+">(\d+)<\/span>/.exec(t)?.[1]);
    return {
      cartoes,
      fila: ids(fila!.split('Ligações do dia')[1]!, 'fw-semibold text-decoration-none text-truncate d-block'),
      totalLigar: badge(fila!.split('Ligações do dia')[1]!),
      vermelhos: { total: badge(vermelhos!), ids: ids(vermelhos!, 'text-decoration-none text-truncate') },
      retornos: { total: badge(retornos!), ids: ids(retornos!, 'text-decoration-none text-truncate') },
    };
  }

  it('painel: os mesmos números e as mesmas listas (dentro da janela); os cartões do app levam a listas que batem (XE13)', async () => {
    const [velhas] = await amb.deps.banco.db
      .select({ n: sql<number>`COUNT(*)` })
      .from(enfCirurgias)
      .where(sql`${enfCirurgias.dataCirurgia} < ${diasAtras(180)}`);
    expect(Number(velhas!.n), 'precondição: nenhuma cirurgia fora da janela no banco do teste').toBe(0);
    const p = await painelPhp();
    const n = (await node('GET', '/painel')).json<Enfermagem.PainelResposta>();
    expect(n.cartoes).toEqual({
      ligar: p.cartoes['Ligar (30 dias)'],
      emAndamento: p.cartoes['Em andamento'],
      aguardando: p.cartoes['Aguardando 30 dias'],
      avisarCcih: p.cartoes['Avisar CCIH'],
      retornosVencidos: p.cartoes['Retornos vencidos'],
      naoLocalizados: p.cartoes['Não localizados'],
    });
    expect(n.fila.itens.map((i) => i.id)).toEqual(p.fila);
    expect(n.fila.itens).toHaveLength(Math.min(30, n.fila.total));
    expect(n.cartoes.ligar).toBe(p.totalLigar);
    expect([n.vermelhos.total, n.vermelhos.itens.map((i) => i.id)]).toEqual([
      p.vermelhos.total,
      p.vermelhos.ids,
    ]);
    expect([n.retornos.total, n.retornos.itens.map((i) => i.id)]).toEqual([p.retornos.total, p.retornos.ids]);
    // PDE6 × XE13: o cartão "Retornos vencidos" do PHP leva a protese=1 (outro número); no app, retorno=vencido bate.
    expect((await listaPhp({ protese: '1' })).total).not.toBe(p.cartoes['Retornos vencidos']);
    expect((await listaNode({ retorno: 'vencido' })).total).toBe(n.cartoes.retornosVencidos);
    expect((await listaNode({ status: 'fila' })).total).toBe(n.fila.total);
  });
});

// ---------------------------------------------------------------------------
// 5. Relatório
// ---------------------------------------------------------------------------

describe('relatório × relatorio.php', () => {
  /** As linhas da tabela do PHP (rótulo, mês, acumulado), o aviso dos ignorados e o cabeçalho. */
  async function relatorioPhp(q: string) {
    const html = (await cliente.get(`index.php?m=enfermagem&page=relatorio${q}`)).corpo;
    const ent = (t: string) =>
      t
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'");
    const linhas = [
      ...html.matchAll(
        /<tr class="[^"]*">\s*<td>([^<]*)<\/td>\s*<td class="text-end">([^<]*)<\/td>\s*<td class="text-end text-muted">([^<]*)<\/td>/g,
      ),
    ].map((m) => [ent(m[1]!), ent(m[2]!), ent(m[3]!)]);
    const ignorados = /foram ignorados:\s*<strong>([^<]*)<\/strong>/.exec(html)?.[1] ?? null;
    const cabecalho = /<strong>([^<]+ de \d+)<\/strong>/.exec(html)?.[1];
    return { linhas, ignorados: ignorados === null ? null : ent(ignorados), cabecalho };
  }

  async function relatorioNode(q: string) {
    const r = (await node('GET', `/relatorio${q.replace(/^&/, '?')}`)).json<Enfermagem.RelatorioResposta>();
    const fmt = (
      c: Enfermagem.ContagemIndicadores,
      k: Enfermagem.ChaveContagem | Enfermagem.ChavePercentual,
    ) => ((E.CHAVES_PERCENTUAL as readonly string[]).includes(k) ? E.percentualBr(c[k]) : String(c[k]));
    const linhas: string[][] = [];
    for (const l of E.LINHAS_RELATORIO) {
      if ('secao' in l) continue;
      linhas.push([l.rotulo ?? r.rotuloEncerrado, fmt(r.doMes, l.chave), fmt(r.acumulado, l.chave)]);
    }
    const nome = E.MESES[r.mes - 1]!;
    return {
      linhas,
      ignorados: r.ignorados.length > 0 ? r.ignorados.join(', ') : null,
      cabecalho: `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${r.ano}`,
    };
  }

  it('vários meses, configuração ausente, vazia, com item inválido e sem faleceu; mês e ano inválidos', async () => {
    const db = amb.deps.banco.db;
    const id = await criarCirurgia(db, {
      paciente: `${PAC}REL`,
      dataCirurgia: diasAtras(45),
      protese: 1,
      prazoDias: 90,
      contatoData: diasAtras(10),
      febre: 1,
      classificacao: 'isc_orgao',
      notificado: 'nao',
    });
    await criarTentativa(db, { cirurgiaId: id, resultado: 'recusou' });
    const m = diasAtras(45);
    const chave = E.CONFIGURACOES_ENFERMAGEM.resultadosEncerram.chave;
    try {
      for (const cfg of [undefined, '', 'faleceu, XPTO ,atendeu,caixa', 'recusou,duplicado']) {
        await definirConfigEnf(db, chave, cfg);
        for (const q of [
          `&mes=${Number(m.slice(5, 7))}&ano=${m.slice(0, 4)}`,
          '',
          '&mes=13&ano=1999',
          '&mes=abc',
          '&mes=2&ano=2027',
        ]) {
          expect(await relatorioNode(q), `${String(cfg)} ${q}`).toEqual(await relatorioPhp(q));
        }
      }
    } finally {
      await definirConfigEnf(db, chave, undefined);
    }
  });

  it('percentuais formatados como o enf_pct', () => {
    const valores = [0, 1, 0.45, 2 / 3, 1 / 3, 0.0005, 0.00049999, 0.12345, 12.3456];
    const [p] = consultarPhp<string[]>([{ tipo: 'pct', valores }], HARNESS);
    expect(valores.map(E.percentualBr)).toEqual(p);
  });

  it('XE21 (fid1-01): metades exatas (23/80 = 28,75%) — o app mostra o decimal certo; o PHP 8.4 perde 0,1 ponto, o 8.3 não', () => {
    const valores = [23 / 80, 41 / 80, 29 / 400, 0.45];
    const app = valores.map(E.percentualBr);
    expect(app).toEqual(['28,8%', '51,3%', '7,3%', '45,0%']);
    const [p] = consultarPhp<string[]>([{ tipo: 'pct', valores }], HARNESS);
    expect(p).toEqual(PHP_84 ? ['28,7%', '51,2%', '7,2%', '45,0%'] : app);
  });

  it('XE21 (fid1-01): o mesmo gesto no relatório — 23 de 80 com vigilância e ISC no mês', async () => {
    const db = amb.deps.banco.db;
    // Um mês antigo, sem nenhuma outra cirurgia: só as 80 deste caso entram no "mês".
    const valores: string[] = [];
    for (let i = 0; i < 80; i++) {
      const dia = String(1 + (i % 28)).padStart(2, '0');
      const comContato = i < 23;
      valores.push(
        `('2001-03-${dia}', 'DR. FICTICIO', '${PAC}PCT ${i}', 'ABDOMINOPLASTIA', 0, 30, ${comContato ? `DATE_ADD('2001-03-${dia}', INTERVAL 31 DAY)` : 'NULL'}, ${comContato ? "'isc_superficial'" : 'NULL'})`,
      );
    }
    await db.execute(
      sql.raw(
        `INSERT INTO enf_cirurgias (data_cirurgia, medico, paciente, procedimento, protese, prazo_dias, contato_data, classificacao) VALUES ${valores.join(',')}`,
      ),
    );
    try {
      const q = '&mes=3&ano=2001';
      const doMes = (r: { linhas: string[][] }) => r.linhas.map(([rotulo, mes]) => [rotulo, mes]);
      const n = doMes(await relatorioNode(q));
      const p = doMes(await relatorioPhp(q));
      const vigilancia = n.find(([r]) => r!.startsWith('% de vigilância'))!;
      const taxa = n.find(([r]) => r!.startsWith('Taxa de ISC (%)'))!;
      expect([vigilancia[1], taxa[1]]).toEqual(['28,8%', '28,8%']);
      // Fora os dois percentuais da metade exata, a coluna do mês é igual nos dois lados.
      expect(p).toEqual(PHP_84 ? n.map(([r, v]) => [r, v === '28,8%' ? '28,7%' : v]) : n);
    } finally {
      await db.delete(enfCirurgias).where(like(enfCirurgias.paciente, `${PAC}PCT %`));
    }
  });
});

// ---------------------------------------------------------------------------
// 6 e 7. Importação e modelo
// ---------------------------------------------------------------------------

describe('importação × importar.php', () => {
  async function importar(bytes: Buffer) {
    const db = amb.deps.banco.db;
    await db.delete(enfMedicos).where(like(enfMedicos.nome, `${PAC}%`));
    const rp = await cliente.postar('index.php?m=enfermagem&page=importar', {
      arquivo: new File([bytes], 'planilha.csv', { type: 'text/csv' }),
    });
    const linhas = async () =>
      (
        await db
          .select()
          .from(enfCirurgias)
          .where(like(enfCirurgias.paciente, `${PAC}IMP%`))
          .orderBy(enfCirurgias.id)
      ).map(({ id: _i, createdAt: _c, updatedAt: _u, ...r }) => r);
    const medicos = async () =>
      (
        await db
          .select({ nome: enfMedicos.nome })
          .from(enfMedicos)
          .where(like(enfMedicos.nome, `${PAC}%`))
          .orderBy(enfMedicos.nome)
      ).map((x) => x.nome);
    const doPhp = { linhas: await linhas(), medicos: await medicos() };
    const resumo =
      /<strong>(\d+)<\/strong> cirurgia\(s\) importada\(s\),\s*<strong>(\d+)<\/strong> pulada\(s\)/.exec(
        rp.corpo,
      );
    const errosPhp = [
      ...(/<ul class="small mt-2 mb-0">([\s\S]*?)<\/ul>/.exec(rp.corpo)?.[1] ?? '').matchAll(
        /<li>([^<]*)<\/li>/g,
      ),
    ].map((x) =>
      x[1]!
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>'),
    );
    await limparEnfermagem(db, PAC);
    const mp = (await import('../apoio/intranet')).multipart(
      {},
      { arquivo: { nome: 'planilha.csv', tipo: 'text/csv', bytes } },
    );
    const rn = await amb.app.inject({
      method: 'POST',
      url: `${BASE}/importacao`,
      ...comSessao(sessao, mp.headers),
      payload: mp.payload,
    });
    const doNode = { linhas: await linhas(), medicos: await medicos() };
    await limparEnfermagem(db, PAC);
    return {
      rp,
      rn,
      doPhp,
      doNode,
      resumo: resumo ? [Number(resumo[1]), Number(resumo[2])] : null,
      errosPhp,
    };
  }

  function igualNosDois(r: Awaited<ReturnType<typeof importar>>) {
    const n = r.rn.json<Enfermagem.ResultadoImportacao>();
    expect(r.doNode).toEqual(r.doPhp);
    expect([n.inseridos, n.pulados]).toEqual(r.resumo);
    expect(n.erros).toEqual(r.errosPhp);
    mesmoAviso(r.rp, r.rn);
  }

  const cab = 'DATA DA CIRURGIA;MEDICO;PACIENTE;CELULAR;E-MAIL;PROCEDIMENTO;COLOCOU PROTESE';
  const csv = (linhas: string[], fim = '\r\n') => Buffer.from(linhas.join(fim), 'utf8');

  it('ponto e vírgula, BOM, datas aceitas e recusadas, linhas em branco, repetidas, prótese pelo procedimento', async () => {
    const anoMax = Number(diasAtras(0).slice(0, 4)) + 1;
    const d = diasAtras(5);
    const br = `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
    const curto = `${Number(d.slice(8, 10))}-${Number(d.slice(5, 7))}-${d.slice(2, 4)}`;
    igualNosDois(
      await importar(
        Buffer.concat([
          Buffer.from([0xef, 0xbb, 0xbf]),
          csv([
            cab,
            `${d};${PAC}Dr A;${PAC}IMP UM;(00) 90000-0603;um@example.com;MAMOPLASTIA DE AUMENTO (PRÓTESE);`,
            `${br};${PAC}Dr A;${PAC}IMP DOIS;;;ABDOMINOPLASTIA;x`,
            `${curto};${PAC}Dr B;${PAC}IMP TRES;;;Abdominoplastia;S`,
            `${d}T10:00;${PAC}Dr B;${PAC}IMP QUATRO;;;ABDOMINOPLASTIA;yes`,
            '',
            '   ',
            `31/02/2027;X;${PAC}IMP CINCO;;;ABDOMINOPLASTIA;`,
            `01/01/${anoMax + 1};X;${PAC}IMP SEIS;;;ABDOMINOPLASTIA;`,
            `${d};;${PAC}IMP SETE;;;ABDOMINOPLASTIA;`,
            `${d};${PAC}Dr A;${PAC}imp um;;;mamoplastia de aumento (prótese);`,
            `abc;X;${PAC}IMP OITO;;;P;`,
            `"${d}";"${PAC}Dr ""C""";"${PAC}IMP NOVE";;;"P;Q";1`,
          ]),
        ]),
      ),
    );
  });

  it('vírgula, Windows-1252, 16 erros (só 15 mensagens), repetida já no banco', async () => {
    const db = amb.deps.banco.db;
    const d = diasAtras(8);
    const linhas = ['DATA,MEDICO,PACIENTE,PROCEDIMENTO,PROTESE'];
    for (let i = 0; i < 16; i++) linhas.push(`99/99/2027,X,${PAC}IMP E${i},P,`);
    linhas.push(`${d},Dr. Jo\xe3o,${PAC}IMP Jos\xe9,ABDOMINOPLASTIA,sim`);
    igualNosDois(await importar(Buffer.from(linhas.join('\n'), 'latin1')));
    await criarCirurgia(db, { paciente: `${PAC}IMP JÁ`, dataCirurgia: d, procedimento: 'ABDOMINOPLASTIA' });
    const r = await importar(
      csv(['data;paciente;medico;procedimento', `${d};${PAC}imp ja;X;abdominoplastia`]),
    );
    // A cirurgia já gravada foi apagada pela limpeza entre os lados; o PHP a viu e pulou.
    expect(r.resumo).toEqual([0, 1]);
    await db.delete(enfMedicos).where(eq(enfMedicos.nome, 'Dr. João'));
  });

  it('XE9: "MÉDICO" e "COLOCOU PRÓTESE" no cabeçalho, o apelido "(SIM OU NAO)" e o campo com quebra de linha', async () => {
    const d = diasAtras(6);
    const acentuado = await importar(
      csv([
        'DATA;MÉDICO;PACIENTE;PROCEDIMENTO;COLOCOU PRÓTESE',
        `${d};${PAC}Dr X;${PAC}IMP ACENTO;ABDOMINOPLASTIA;sim`,
      ]),
    );
    expect(acentuado.resumo).toEqual([0, 1]); // o PHP não reconhece MÉDICO: "faltam dados"
    expect(acentuado.rn.json<Enfermagem.ResultadoImportacao>()).toMatchObject({ inseridos: 1, pulados: 0 });
    expect(acentuado.doNode.linhas[0]).toMatchObject({ protese: 1, prazoDias: 90 });
    const apelido = await importar(
      csv([
        'DATA;MEDICO;PACIENTE;PROCEDIMENTO;COLOCOU PROTESE (SIM OU NAO)',
        `${d};X;${PAC}IMP APELIDO;ABDOMINOPLASTIA;sim`,
      ]),
    );
    expect([apelido.doPhp.linhas[0]?.protese, apelido.doNode.linhas[0]?.protese]).toEqual([0, 1]);
    const quebra = await importar(
      csv([
        'DATA;MEDICO;PACIENTE;PROCEDIMENTO',
        `${d};X;"${PAC}IMP LINHA\nDOIS";ABDOMINOPLASTIA`,
        `${d};X;${PAC}IMP DEPOIS;ABDOMINOPLASTIA`,
      ]),
    );
    expect(quebra.doPhp.linhas.map((l) => l.paciente)).toEqual([`${PAC}IMP DEPOIS`]);
    expect(quebra.doNode.linhas.map((l) => l.paciente)).toEqual([
      `${PAC}IMP LINHA\nDOIS`,
      `${PAC}IMP DEPOIS`,
    ]);
  });

  it('correção das correções (carga2-02): campos além das colunas com aspas soltas, aspas depois de espaços e uma aspa aberta no fim de uma linha de delimitadores — o mesmo resultado do PHP', async () => {
    // Os campos depois da última coluna da planilha agora são pulados de uma
    // vez até o próximo campo entre aspas; o resultado tem de ser o do
    // str_getcsv linha a linha do PHP.
    const d = diasAtras(7);
    const r = await importar(
      csv(
        [
          'DATA;MEDICO;PACIENTE;PROCEDIMENTO',
          `${d};X;${PAC}IMP PULO UM;ABDOMINOPLASTIA;a"b;;  "c;d"e;f`,
          `${d};X;${PAC}IMP PULO DOIS;ABDOMINOPLASTIA; x"y" ;"";"""";z`,
          `${d};X;${PAC}IMP PULO TRES;ABDOMINOPLASTIA${';'.repeat(5000)}"`,
        ],
        '\n',
      ),
    );
    igualNosDois(r);
    expect(r.doNode.linhas.map((l) => l.paciente).sort()).toEqual([
      `${PAC}IMP PULO DOIS`,
      `${PAC}IMP PULO TRES`,
      `${PAC}IMP PULO UM`,
    ]);
  });

  it('fid1-02: BOM UTF-8 com o resto em Windows-1252 — os dois reconhecem o cabeçalho e gravam a linha', async () => {
    const d = diasAtras(6);
    const br = `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
    const r = await importar(
      Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(
          `DATA DA CIRURGIA,MEDICO,PACIENTE,CELULAR,E-MAIL,PROCEDIMENTO,COLOCOU PROTESE\r\n${br},${PAC}MED BOM,${PAC}IMP JOS\xc9 BOM,,,ABDOMINOPLASTIA,NAO`,
          'latin1',
        ),
      ]),
    );
    igualNosDois(r);
    expect(r.doNode.linhas.map((l) => l.paciente)).toEqual([`${PAC}IMP JOSÉ BOM`]);
  });

  it('PDE14: arquivo vazio ou com a primeira linha em branco — o PHP responde 500; o app conclui sem gravar', async () => {
    const d = diasAtras(4);
    for (const bytes of [Buffer.alloc(0), csv(['', `${d};X;${PAC}IMP VAZIO;ABDOMINOPLASTIA`])]) {
      const r = await importar(bytes);
      expect(r.rp.status).toBe(500);
      expect(r.doPhp.linhas).toEqual([]);
      expect(r.rn.statusCode).toBe(200);
      expect(r.rn.json<Enfermagem.ResultadoImportacao>().inseridos).toBe(0);
      expect(r.doNode.linhas).toEqual([]);
    }
  });

  it('XE15: o modelo é igual byte a byte fora do e-mail de exemplo', async () => {
    const p = await cliente.baixar('index.php?m=enfermagem&page=importar&modelo=1');
    const n = await node('GET', '/importacao/modelo');
    expect(n.headers['content-type']).toBe(p.cabecalhos.get('content-type'));
    expect(n.headers['content-disposition']).toBe(p.cabecalhos.get('content-disposition'));
    expect(p.bytes.toString('utf8')).toContain('maria@exemplo.com');
    expect(n.rawPayload).toEqual(
      Buffer.from(p.bytes.toString('utf8').replace('maria@exemplo.com', 'maria@example.com'), 'utf8'),
    );
  });
});

// ---------------------------------------------------------------------------
// 8. Listas
// ---------------------------------------------------------------------------

describe('listas × config.php', () => {
  async function estado() {
    const db = amb.deps.banco.db;
    const p = await db
      .select({
        nome: enfProcedimentos.nome,
        protesePadrao: enfProcedimentos.protesePadrao,
        prazoPadrao: enfProcedimentos.prazoPadrao,
        ativo: enfProcedimentos.ativo,
        ordem: enfProcedimentos.ordem,
      })
      .from(enfProcedimentos)
      .where(like(enfProcedimentos.nome, `${PAC}%`))
      .orderBy(enfProcedimentos.id);
    const m = await db
      .select({ nome: enfMedicos.nome, ativo: enfMedicos.ativo })
      .from(enfMedicos)
      .where(like(enfMedicos.nome, `${PAC}%`))
      .orderBy(enfMedicos.id);
    return { p, m };
  }

  /** Prepara o estado, aplica o gesto no PHP, guarda, prepara de novo, aplica no app e compara. */
  async function gesto(
    preparar: () => Promise<{ proc?: number; med?: number }>,
    camposPhp: (x: { proc?: number; med?: number }) => CamposFormulario,
    noApp: (x: { proc?: number; med?: number }) => Promise<{ statusCode: number; json: () => unknown }>,
  ) {
    const db = amb.deps.banco.db;
    const limpar = async () => {
      await db.delete(enfProcedimentos).where(like(enfProcedimentos.nome, `${PAC}%`));
      await db.delete(enfMedicos).where(like(enfMedicos.nome, `${PAC}%`));
    };
    await limpar();
    const x1 = await preparar();
    const rp = await cliente.postar('index.php?m=enfermagem&page=config', camposPhp(x1));
    const doPhp = await estado();
    await limpar();
    const x2 = await preparar();
    const rn = await noApp(x2);
    const doNode = await estado();
    await limpar();
    expect(doNode).toEqual(doPhp);
    const aviso = avisoPhp(rp);
    expect((rn.json() as { mensagem: string | null }).mensagem).toBe(aviso?.texto ?? null);
  }

  const db = () => amb.deps.banco.db;
  const nada = async () => ({});
  const comProc = async () => {
    const [r] = await db()
      .insert(enfProcedimentos)
      .values({ nome: `${PAC}Proc`, protesePadrao: 1, prazoPadrao: 90, ordem: 7 });
    return { proc: r.insertId };
  };
  const comMed = async () => {
    const [r] = await db()
      .insert(enfMedicos)
      .values({ nome: `${PAC}Dra. Lista`, ativo: 0 });
    return { med: r.insertId };
  };

  it('procedimentos: adicionar (repetido com outra caixa, vazio), alternar, remover (inclusive inexistente)', async () => {
    await gesto(
      nada,
      () => ({ op: 'proc_add', nome: ` ${PAC}Novo `, protese: '1' }),
      () => node('POST', '/listas/procedimentos', { nome: ` ${PAC}Novo `, protese: true }),
    );
    await gesto(
      comProc,
      () => ({ op: 'proc_add', nome: `${PAC}PROC` }),
      () => node('POST', '/listas/procedimentos', { nome: `${PAC}PROC` }),
    );
    await gesto(
      nada,
      () => ({ op: 'proc_add', nome: '  ' }),
      () => node('POST', '/listas/procedimentos', { nome: '  ' }),
    );
    await gesto(
      comProc,
      (x) => ({ op: 'proc_toggle', id: String(x.proc) }),
      (x) => node('POST', `/listas/procedimentos/${x.proc}/alternar`),
    );
    await gesto(
      comProc,
      (x) => ({ op: 'proc_del', id: String(x.proc) }),
      (x) => node('DELETE', `/listas/procedimentos/${x.proc}`),
    );
    await gesto(
      comProc,
      () => ({ op: 'proc_del', id: '999999' }),
      () => node('DELETE', '/listas/procedimentos/999999'),
    );
  });

  it('médicos: adicionar (reativa), alternar, remover', async () => {
    await gesto(
      comMed,
      () => ({ op: 'med_add', nome: `${PAC}DRA. LISTA` }),
      () => node('POST', '/listas/medicos', { nome: `${PAC}DRA. LISTA` }),
    );
    await gesto(
      nada,
      () => ({ op: 'med_add', nome: `${PAC}${'M'.repeat(170)}` }),
      () => node('POST', '/listas/medicos', { nome: `${PAC}${'M'.repeat(170)}` }),
    );
    await gesto(
      comMed,
      (x) => ({ op: 'med_toggle', id: String(x.med) }),
      (x) => node('POST', `/listas/medicos/${x.med}/alternar`),
    );
    await gesto(
      comMed,
      (x) => ({ op: 'med_del', id: String(x.med) }),
      (x) => node('DELETE', `/listas/medicos/${x.med}`),
    );
  });

  it('opções: procedimentos ativos e sugestões de médicos (ordem natural sem caixa) iguais às do PHP', async () => {
    const d = db();
    await d
      .insert(enfMedicos)
      .values([
        { nome: `${PAC}dr 10` },
        { nome: `${PAC}Dr 9` },
        { nome: `${PAC}DR 010b` },
        { nome: `${PAC}Inativo`, ativo: 0 },
      ]);
    await criarCirurgia(d, { paciente: `${PAC}OPC`, medico: `${PAC}dr  2` });
    await criarCirurgia(d, { paciente: `${PAC}OPC2`, medico: `${PAC}DR 9` });
    try {
      const [medicos, procs] = consultarPhp<unknown>(
        [{ tipo: 'medicos' }, { tipo: 'procedimentos', ativos: true }],
        HARNESS,
      );
      const n = (await node('GET', '/opcoes')).json<Enfermagem.OpcoesResposta>();
      expect(n.medicos).toEqual(medicos);
      expect(n.procedimentos).toEqual(procs);
    } finally {
      await limparEnfermagem(d, PAC);
    }
  });
});

// ---------------------------------------------------------------------------
// 9. Menu e configuração
// ---------------------------------------------------------------------------

describe('menu × module.php e configuração × lib.php', () => {
  it('o mesmo menu para cada conjunto de permissões', () => {
    const todas = chavesDoModulo('enfermagem');
    const conjuntos: Record<string, string[]> = {
      nenhuma: [],
      'só ver': ['ccih.view'],
      'só exportar': ['ccih.export'],
      'só importar': ['ccih.import'],
      'só listas': ['ccih.config'],
      tudo: todas,
      ...Object.fromEntries(
        Object.entries(presetsDoModulo('enfermagem')).map(([k, p]) => [
          `preset ${k}`,
          expandir('enfermagem', p.chaves),
        ]),
      ),
    };
    const nomes = Object.keys(conjuntos);
    const doPhp = consultarPhp<unknown[]>(
      nomes.map((n) => ({ tipo: 'menu', module: 'enfermagem', granted: conjuntos[n] })),
    );
    const m = MODULOS.find((x) => x.slug === 'enfermagem')!;
    for (const [i, n] of nomes.entries()) {
      const concedidas = new Set(conjuntos[n]);
      const ts = m
        .menu((k) => concedidas.has(k))
        .map((s) => ({
          titulo: s.titulo,
          itens: s.itens.map((it) => ({ rotulo: it.rotulo, icone: it.icone, chave: it.chave })),
        }));
      expect(ts, n).toEqual(doPhp[i]);
    }
  });

  it('enf.resultados_encerram e enf.questionario_exige_todas lidos como o PHP lê', async () => {
    const { lerConfigRegras } = await import('../../src/modulos/enfermagem/consultas');
    const { rotuloEncerrado } = await import('../../src/modulos/enfermagem/regras');
    const d = db0();
    const E1 = E.CONFIGURACOES_ENFERMAGEM.resultadosEncerram.chave;
    const E2 = E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.chave;
    try {
      for (const [v1, v2] of [
        [undefined, undefined],
        [null, null],
        ['', ''],
        [' Recusou , atendeu ,xyz,NAO_ATENDEU,recusou', 'NÃO'],
        ['faleceu', ' off '],
        [',,,', 'False'],
        ['caixa', 'sim'],
      ] as const) {
        await definirConfigEnf(d, E1, v1);
        await definirConfigEnf(d, E2, v2);
        const [p] = consultarPhp<{
          validos: string[];
          ignorados: string[];
          rotulo: string;
          exigeTodas: boolean;
        }>([{ tipo: 'configuracao' }], HARNESS);
        const n = await lerConfigRegras(d);
        expect(
          {
            validos: n.encerram,
            ignorados: n.leitura.ignorados,
            rotulo: rotuloEncerrado(n.encerram),
            exigeTodas: n.exigeTodas,
          },
          `${String(v1)} ${String(v2)}`,
        ).toEqual(p);
      }
    } finally {
      await definirConfigEnf(d, E1, undefined);
      await definirConfigEnf(d, E2, undefined);
    }
  });
});

const db0 = () => amb.deps.banco.db;
