/**
 * Integração do Meu espaço — Hoje, agenda, notas, tarefas, solicitações e
 * formulários (docs/porte-meu-espaco.md §7.3): duas pessoas em TODA rota
 * (nem o administrador vê o que é de outra pessoa), a matriz de permissões
 * de cada rota, o CSRF, os tetos, o 404 sem revelar existência (XMS17), as
 * transições e as corridas (XMS5, XMS6), o "agora" e as vencidas do Hoje
 * (XMS16), o vínculo com pessoa inativa (decisão de 23/12) e a auditoria só
 * com ids. Dados fictícios.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Meu, PERM_KEYS } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { criarModuloMeu } from '../../src/modulos/meu/modulo';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const P = 'meu8o_';
const SENHA = 'Senha@Ficticia1';
const M = Meu.MENSAGENS_MEU;
// 16/12/2026 15:30 em São Paulo (UTC−3).
const AGORA = new Date(Date.UTC(2026, 11, 16, 18, 30, 0));

let amb: AmbienteTeste;
const ids = { ana: 0, bia: 0, adm: 0, inativa: 0, semAgenda: 0 };
const s = {} as Record<'ana' | 'bia' | 'adm' | 'semAgenda', Sessao>;

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';
async function pedir(quem: Sessao | null, metodo: Metodo, url: string, payload?: unknown, semCsrf = false) {
  const base = quem ? comSessao(quem) : { headers: {} as Record<string, string>, cookies: {} };
  const headers: Record<string, string> = { ...base.headers };
  if (semCsrf) delete headers['x-csrf-token'];
  return amb.app.inject({
    method: metodo,
    url: `${API}/meu${url}`,
    cookies: base.cookies,
    headers,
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
    nome: 'Ana Teste Fictícia',
    email: `${P}ana@example.com`,
    senha: SENHA,
  });
  ids.bia = await criarUsuario(db, {
    username: `${P}bia`,
    nome: 'Bia Teste',
    email: `${P}bia@example.com`,
    senha: SENHA,
  });
  ids.adm = await criarUsuario(db, {
    username: `${P}adm`,
    nome: 'Adm Teste',
    email: `${P}adm@example.com`,
    senha: SENHA,
    admin: true,
  });
  ids.inativa = await criarUsuario(db, {
    username: `${P}ina`,
    nome: 'Ina Teste',
    email: `${P}ina@example.com`,
    senha: SENHA,
  });
  ids.semAgenda = await criarUsuario(db, {
    username: `${P}sem`,
    nome: 'Sem Teste',
    email: `${P}sem@example.com`,
    senha: SENHA,
  });
  // Todas as chaves do Meu espaço negadas para quem testa a matriz.
  const chavesMeu = PERM_KEYS.filter((k) => k.startsWith('meu:')).map((k) => k.slice(4));
  await conceder(db, 'user', ids.semAgenda, 'meu', chavesMeu, false);
  for (const n of ['ana', 'bia', 'adm', 'semAgenda'] as const) {
    const login = n === 'semAgenda' ? `${P}sem` : `${P}${n}`;
    const r = await entrar(amb.app, login, SENHA);
    s[n] = r.sessao!;
  }
}, 60_000);

afterAll(async () => {
  await limpar();
  await amb.encerrar();
});

describe('escopo pessoal: duas pessoas e o administrador', () => {
  it('compromisso, nota e tarefa da Ana não aparecem nem se mexem pela Bia nem pelo admin', async () => {
    const ev = await pedir(s.ana, 'POST', '/agenda/eventos', {
      titulo: 'Reunião da Ana',
      dia: '2026-12-16',
      hora_inicio: '14:00',
      hora_fim: '15:00',
    });
    expect(ev.statusCode).toBe(200);
    const evId = ev.json<{ id: number }>().id;
    const nt = await pedir(s.ana, 'POST', '/notas', { titulo: 'Nota da Ana', conteudo: '<p>texto</p>' });
    const ntId = nt.json<{ id: number }>().id;
    const tf = await pedir(s.ana, 'POST', '/tarefas', { titulo: 'Tarefa da Ana' });
    const tfId = tf.json<{ id: number }>().id;

    for (const outro of [s.bia, s.adm]) {
      expect(
        (await pedir(outro, 'GET', '/agenda?vista=mes&ref=2026-12-16')).json<Meu.AgendaResposta>().eventos,
      ).toEqual([]);
      expect((await pedir(outro, 'GET', '/notas')).json<Meu.ListaNotasResposta>().notas).toEqual([]);
      expect((await pedir(outro, 'GET', '/tarefas')).json<Meu.ListaTarefasResposta>().abertas).toEqual([]);
      for (const [m, url, corpo] of [
        ['GET', `/agenda/eventos/${evId}`, undefined],
        ['PUT', `/agenda/eventos/${evId}`, { titulo: 'x', dia: '2026-12-16' }],
        ['DELETE', `/agenda/eventos/${evId}`, undefined],
        ['GET', `/notas/${ntId}`, undefined],
        ['PUT', `/notas/${ntId}`, { titulo: 'x' }],
        ['POST', `/notas/${ntId}/fixar`, undefined],
        ['POST', `/notas/${ntId}/arquivar`, undefined],
        ['DELETE', `/notas/${ntId}`, undefined],
        ['GET', `/tarefas/${tfId}`, undefined],
        ['PUT', `/tarefas/${tfId}`, { titulo: 'x' }],
        ['PUT', `/tarefas/${tfId}/situacao`, { situacao: 'concluida' }],
        ['DELETE', `/tarefas/${tfId}`, undefined],
      ] as const) {
        const r = await pedir(outro, m, url, corpo);
        expect(r.statusCode, `${m} ${url}`).toBe(404);
      }
      const hoje = (await pedir(outro, 'GET', '/hoje')).json<Meu.HojeResposta>();
      expect(hoje.agenda).toEqual([]);
      expect(hoje.notas).toEqual([]);
      expect(hoje.tarefas).toEqual([]);
    }
    // Inexistente: o mesmo 404, o mesmo texto.
    const r1 = await pedir(s.bia, 'GET', `/agenda/eventos/${evId}`);
    const r2 = await pedir(s.bia, 'GET', '/agenda/eventos/4294967000');
    expect(r1.json()).toEqual(r2.json());
    // Nada mudou para a Ana.
    const [linha] = await q<{ titulo: string }>(sql`SELECT titulo FROM meu_eventos WHERE id = ${evId}`);
    expect(linha?.titulo).toBe('Reunião da Ana');
  });

  it('solicitações e formulários: só as pontas veem; terceiros (inclusive admin) recebem 404', async () => {
    const r = await pedir(s.ana, 'POST', '/solicitacoes', { destinatario_id: ids.bia, titulo: 'Pedido A→B' });
    expect(r.statusCode).toBe(200);
    const id = r.json<{ id: number }>().id;
    expect((await pedir(s.bia, 'GET', `/solicitacoes/${id}`)).statusCode).toBe(200);
    expect((await pedir(s.adm, 'GET', `/solicitacoes/${id}`)).statusCode).toBe(404);
    expect(
      (await pedir(s.adm, 'POST', `/solicitacoes/${id}/resposta`, { situacao: 'aceita' })).statusCode,
    ).toBe(404);
    expect((await pedir(s.adm, 'POST', `/solicitacoes/${id}/cancelar`)).statusCode).toBe(404);
    // O remetente não responde o próprio pedido; o destinatário não cancela.
    expect(
      (await pedir(s.ana, 'POST', `/solicitacoes/${id}/resposta`, { situacao: 'aceita' })).statusCode,
    ).toBe(404);
    expect((await pedir(s.bia, 'POST', `/solicitacoes/${id}/cancelar`)).statusCode).toBe(404);
    const lista = (await pedir(s.adm, 'GET', '/solicitacoes?todas=1')).json<Meu.ListaSolicitacoesResposta>();
    expect(lista.itens.find((x) => x.id === id)).toBeUndefined();

    const f = await pedir(s.ana, 'POST', '/formularios', {
      titulo: 'Form da Ana',
      ativo: '1',
      campos: [{ rotulo: 'P1', tipo: 'text' }],
    });
    const fid = f.json<{ id: number }>().id;
    for (const outro of [s.bia, s.adm]) {
      expect((await pedir(outro, 'GET', `/formularios/${fid}`)).statusCode).toBe(404);
      expect((await pedir(outro, 'PUT', `/formularios/${fid}`, { titulo: 'x' })).statusCode).toBe(404);
      expect((await pedir(outro, 'DELETE', `/formularios/${fid}`)).statusCode).toBe(404);
      expect((await pedir(outro, 'GET', `/formularios/${fid}/responder`)).statusCode).toBe(200);
    }
  });
});

describe('matriz de permissões, CSRF e cabeçalhos', () => {
  const rotas: [Metodo, string, unknown?][] = [
    ['GET', '/hoje'],
    ['GET', '/agenda'],
    ['GET', '/agenda/eventos/1'],
    ['POST', '/agenda/eventos', { titulo: 'x', dia: '2026-12-16' }],
    ['PUT', '/agenda/eventos/1', { titulo: 'x', dia: '2026-12-16' }],
    ['DELETE', '/agenda/eventos/1'],
    ['GET', '/notas'],
    ['GET', '/notas/1'],
    ['POST', '/notas', { titulo: 'x' }],
    ['PUT', '/notas/1', { titulo: 'x' }],
    ['POST', '/notas/1/fixar'],
    ['POST', '/notas/1/arquivar'],
    ['DELETE', '/notas/1'],
    ['GET', '/tarefas'],
    ['GET', '/tarefas/1'],
    ['POST', '/tarefas', { titulo: 'x' }],
    ['PUT', '/tarefas/1', { titulo: 'x' }],
    ['PUT', '/tarefas/1/situacao', { situacao: 'aberta' }],
    ['DELETE', '/tarefas/1'],
    ['GET', '/solicitacoes'],
    ['GET', '/solicitacoes/1'],
    ['GET', '/pessoas'],
    ['POST', '/solicitacoes', { titulo: 'x' }],
    ['POST', '/solicitacoes/1/resposta', { situacao: 'aceita' }],
    ['POST', '/solicitacoes/1/cancelar'],
    ['GET', '/formularios'],
    ['GET', '/formularios/1'],
    ['POST', '/formularios', { titulo: 'x' }],
    ['PUT', '/formularios/1', { titulo: 'x' }],
    ['DELETE', '/formularios/1'],
    ['GET', '/formularios/1/responder'],
    ['POST', '/formularios/1/envios', {}],
  ];

  it('sem nenhuma chave do Meu espaço: 403 em toda rota', async () => {
    for (const [m, url, corpo] of rotas) {
      const r = await pedir(s.semAgenda, m, url, corpo);
      expect(r.statusCode, `${m} ${url}`).toBe(403);
    }
  });

  it('sem sessão: 401 em toda rota', async () => {
    for (const [m, url, corpo] of rotas) {
      expect((await pedir(null, m, url, corpo)).statusCode, `${m} ${url}`).toBe(401);
    }
  });

  it('gravação sem o token CSRF: 403 e nada gravado', async () => {
    const antes = await q<{ c: number }>(
      sql`SELECT COUNT(*) AS c FROM meu_tarefas WHERE user_id = ${ids.ana}`,
    );
    const r = await pedir(s.ana, 'POST', '/tarefas', { titulo: 'sem csrf' }, true);
    expect(r.statusCode).toBe(403);
    const depois = await q<{ c: number }>(
      sql`SELECT COUNT(*) AS c FROM meu_tarefas WHERE user_id = ${ids.ana}`,
    );
    expect(Number(depois[0]!.c)).toBe(Number(antes[0]!.c));
  });

  it('chave negada uma a uma: view sem manage lê e não grava', async () => {
    await conceder(amb.deps.banco.db, 'user', ids.bia, 'meu', ['tarefas.manage'], false);
    expect((await pedir(s.bia, 'GET', '/tarefas')).statusCode).toBe(200);
    expect((await pedir(s.bia, 'POST', '/tarefas', { titulo: 'x' })).statusCode).toBe(403);
    await amb.deps.banco.db.execute(sql`
      DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${ids.bia} AND module_slug = 'meu'`);
  });

  it('fid1-01: view negado com a ação concedida → toda rota de escrita responde 403 e nada é gravado (como o core_require do view no topo de cada página do PHP)', async () => {
    const db = amb.deps.banco.db;
    // Cada ação concedida à Bia; o view de cada assunto, negado (o "perfil do defeito" do PM1).
    const acoes = [
      'agenda.manage',
      'notas.manage',
      'tarefas.manage',
      'solicitacoes.enviar',
      'solicitacoes.responder',
      'formularios.manage',
      'email.manage',
      'email.enviar',
    ];
    await conceder(db, 'user', ids.bia, 'meu', acoes, true);
    await conceder(
      db,
      'user',
      ids.bia,
      'meu',
      ['agenda.view', 'notas.view', 'tarefas.view', 'solicitacoes.view', 'formularios.view', 'email.view'],
      false,
    );
    const contar = async () =>
      (
        await q<{ n: number }>(sql`
          SELECT (SELECT COUNT(*) FROM meu_eventos WHERE user_id = ${ids.bia})
               + (SELECT COUNT(*) FROM meu_notas WHERE user_id = ${ids.bia})
               + (SELECT COUNT(*) FROM meu_tarefas WHERE user_id = ${ids.bia})
               + (SELECT COUNT(*) FROM meu_solicitacoes WHERE remetente_id = ${ids.bia} OR destinatario_id = ${ids.bia})
               + (SELECT COUNT(*) FROM meu_formularios WHERE user_id = ${ids.bia})
               + (SELECT COUNT(*) FROM meu_email_contas WHERE user_id = ${ids.bia}) AS n`)
      )[0]!.n;
    const antes = Number(await contar());
    const rotas: [Metodo, string, unknown?][] = [
      ['POST', '/agenda/eventos', { titulo: 'x', data: '2026-12-20' }],
      ['PUT', '/agenda/eventos/999999', { titulo: 'x', data: '2026-12-20' }],
      ['DELETE', '/agenda/eventos/999999'],
      ['POST', '/notas', { titulo: 'x', conteudo: 'x' }],
      ['PUT', '/notas/999999', { titulo: 'x', conteudo: 'x' }],
      ['DELETE', '/notas/999999'],
      ['POST', '/notas/999999/fixar', {}],
      ['POST', '/notas/999999/arquivar', {}],
      ['POST', '/tarefas', { titulo: 'x' }],
      ['PUT', '/tarefas/999999', { titulo: 'x' }],
      ['PUT', '/tarefas/999999/situacao', { situacao: 'feita' }],
      ['DELETE', '/tarefas/999999'],
      ['GET', '/pessoas?q=Ana'],
      ['POST', '/solicitacoes', { para: ids.ana, titulo: 'x', mensagem: 'x' }],
      ['POST', '/solicitacoes/999999/resposta', { acao: 'aceitar' }],
      ['POST', '/solicitacoes/999999/cancelar', {}],
      ['POST', '/formularios', { titulo: 'x', campos: [] }],
      ['PUT', '/formularios/999999', { titulo: 'x', campos: [] }],
      ['DELETE', '/formularios/999999'],
      ['PUT', '/email/conta', { usuario: 'x@example.com', host: '8.8.8.8' }],
      ['POST', '/email/mensagens/1/resposta', { para: 'x@example.com', assunto: 'x', corpo: 'x' }],
    ];
    for (const [metodo, url, corpo] of rotas) {
      const r = await pedir(s.bia, metodo, url, corpo);
      expect(r.statusCode, `${metodo} ${url}`).toBe(403);
    }
    expect(Number(await contar())).toBe(antes);
    // Controle: com o view de volta (só as ações concedidas), a mesma gravação passa.
    await db.execute(sql`
      DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${ids.bia} AND module_slug = 'meu' AND allowed = 0`);
    const ok = await pedir(s.bia, 'POST', '/tarefas', { titulo: 'Controle fid1-01' });
    expect(ok.statusCode).toBe(200);
    await db.execute(sql`DELETE FROM meu_tarefas WHERE user_id = ${ids.bia} AND titulo = 'Controle fid1-01'`);
    await db.execute(sql`
      DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${ids.bia} AND module_slug = 'meu'`);
  });

  it('Cache-Control: no-store em toda resposta do módulo (DMS11)', async () => {
    for (const url of ['/hoje', '/agenda', '/notas', '/tarefas', '/solicitacoes', '/formularios']) {
      expect((await pedir(s.ana, 'GET', url)).headers['cache-control']).toBe('no-store');
    }
  });
});

describe('Hoje (XMS16)', () => {
  it('"agora" num plantão que vira a noite e as vencidas contam todas as abertas', async () => {
    const db = amb.deps.banco.db;
    await db.execute(sql`DELETE FROM meu_tarefas WHERE user_id = ${ids.bia}`);
    await db.execute(sql`DELETE FROM meu_eventos WHERE user_id = ${ids.bia}`);
    for (let i = 0; i < 9; i++) {
      await pedir(s.bia, 'POST', '/tarefas', { titulo: `Vencida ${i}`, prazo: `2026-12-0${i + 1}` });
    }
    await pedir(s.bia, 'POST', '/tarefas', { titulo: 'Sem prazo' });
    // Plantão de 15/12 19:00 a 16/12 19:00 (hora_fim < hora_inicio vira o dia seguinte... aqui é o mesmo horário)
    await db.execute(sql`
      INSERT INTO meu_eventos (user_id, titulo, inicio, fim, dia_inteiro)
      VALUES (${ids.bia}, 'Plantão', '2026-12-15 19:00:00', '2026-12-16 19:00:00', 0)`);
    const h = (await pedir(s.bia, 'GET', '/hoje')).json<Meu.HojeResposta>();
    expect(h.saudacao).toBe('Boa tarde');
    expect(h.primeiroNome).toBe('Bia');
    expect(h.data).toBe('Quarta-feira, 16 de dezembro de 2026');
    expect(h.tarefasVencidas).toBe(9);
    expect(h.tarefas).toHaveLength(Meu.LIMITES_MEU.tarefasNoHoje);
    expect(h.agenda?.[0]).toMatchObject({ titulo: 'Plantão', agora: true });
  });

  it('cartões somem sem o view do assunto (o administrador global tem todas as chaves)', async () => {
    const h = (await pedir(s.ana, 'GET', '/hoje')).json<Meu.HojeResposta>();
    expect(h.agenda).not.toBeNull();
    await conceder(amb.deps.banco.db, 'user', ids.ana, 'meu', ['agenda.view', 'solicitacoes.view'], false);
    const h2 = (await pedir(s.ana, 'GET', '/hoje')).json<Meu.HojeResposta>();
    expect(h2.agenda).toBeNull();
    expect(h2.pendentesRecebidas).toBeNull();
    expect(h2.tarefas).not.toBeNull();
    await amb.deps.banco.db.execute(sql`
      DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${ids.ana} AND module_slug = 'meu'`);
  });
});

describe('agenda', () => {
  it('vistas, rótulos, navegação, plantão nos dois dias e total do mês real', async () => {
    const sem = (await pedir(s.bia, 'GET', '/agenda?semana=2026-12-20')).json<Meu.AgendaResposta>();
    expect(sem).toMatchObject({
      vista: 'semana',
      ref: '2026-12-14',
      rotulo: '14/12/2026 a 20/12/2026',
      anterior: '2026-12-07',
      proximo: '2026-12-21',
    });
    expect(sem.porDia['2026-12-15']).toBeDefined();
    expect(sem.porDia['2026-12-16']).toBeDefined();
    const mes = (await pedir(s.bia, 'GET', '/agenda?vista=xyz&ref=2026-12-31')).json<Meu.AgendaResposta>();
    expect(mes).toMatchObject({
      vista: 'mes',
      ref: '2026-12-01',
      rotulo: 'Dezembro de 2026',
      de: '2026-11-30 00:00:00',
      ate: '2027-01-03 23:59:59',
    });
    const ano = (await pedir(s.bia, 'GET', '/agenda?vista=ano&ref=lixo')).json<Meu.AgendaResposta>();
    expect(ano).toMatchObject({ vista: 'ano', base: '2026-12-16', rotulo: '2026', anterior: '2025-01-01' });
  });

  it('normalização: título e dia, plantão vira o dia seguinte, lembrete, local vazio nulo', async () => {
    expect(
      (await pedir(s.bia, 'POST', '/agenda/eventos', { titulo: '', dia: '2026-12-16' })).json(),
    ).toMatchObject({ mensagem: M.informeTituloEDia });
    const r = await pedir(s.bia, 'POST', '/agenda/eventos', {
      titulo: 'Noite',
      dia: '2026-12-16',
      hora_inicio: '19:00',
      hora_fim: '07:00',
      lembrete_min: '30',
      local: '  ',
    });
    const e = (
      await pedir(s.bia, 'GET', `/agenda/eventos/${r.json<{ id: number }>().id}`)
    ).json<Meu.EventoResposta>();
    expect(e).toMatchObject({
      inicio: '2026-12-16 19:00:00',
      fim: '2026-12-17 07:00:00',
      lembreteMin: 30,
      lembreteEm: '2026-12-16 18:30:00',
      local: null,
    });
  });
});

describe('notas e tarefas', () => {
  it('nota vazia, sanitização, fixar/arquivar e contador', async () => {
    expect((await pedir(s.bia, 'POST', '/notas', { titulo: '', conteudo: '<p> </p>' })).json()).toMatchObject(
      { mensagem: M.notaVazia },
    );
    const r = await pedir(s.bia, 'POST', '/notas', {
      titulo: '0',
      conteudo: '<p>oi</p><script>alert(1)</script>',
      cor: '#123456',
    });
    const id = r.json<{ id: number }>().id;
    const n = (await pedir(s.bia, 'GET', `/notas/${id}`)).json<Meu.NotaResposta>();
    expect(n.titulo).toBeNull();
    expect(n.cor).toBeNull();
    expect(n.conteudo).not.toContain('script');
    expect((await pedir(s.bia, 'POST', `/notas/${id}/fixar`)).json<Meu.NotaResposta>().fixada).toBe(true);
    expect((await pedir(s.bia, 'POST', `/notas/${id}/arquivar`)).json<Meu.NotaResposta>().arquivada).toBe(
      true,
    );
    expect((await pedir(s.bia, 'GET', '/notas')).json<Meu.ListaNotasResposta>().totalArquivadas).toBe(1);
    expect(
      (await pedir(s.bia, 'GET', '/notas?arquivadas=1'))
        .json<Meu.ListaNotasResposta>()
        .notas.map((x) => x.id),
    ).toEqual([id]);
  });

  it('carga1-07: nota de 70 KB grava (MEDIUMTEXT, como no PHP) e a de 100 KB gravada pelo PHP aceita a troca de cor', async () => {
    const db = amb.deps.banco.db;
    const grande = `<p>${'a'.repeat(70_000)}</p>`;
    const r = await pedir(s.bia, 'POST', '/notas', { titulo: 'Grande', conteudo: grande });
    expect(r.statusCode).toBe(200);
    const id = r.json<{ id: number }>().id;
    expect((await pedir(s.bia, 'GET', `/notas/${id}`)).json<Meu.NotaResposta>().conteudo).toBe(grande);
    // Como o PHP grava (até 200 000 caracteres antes do sanitizador), direto no banco.
    const doPhp = `<p>${'b'.repeat(100_000)}</p>`;
    await db.execute(sql`UPDATE meu_notas SET conteudo = ${doPhp} WHERE id = ${id}`);
    const cor = await pedir(s.bia, 'PUT', `/notas/${id}`, {
      titulo: 'Grande',
      conteudo: doPhp,
      cor: '#dcffe4',
    });
    expect(cor.statusCode).toBe(200);
    const n = (await pedir(s.bia, 'GET', `/notas/${id}`)).json<Meu.NotaResposta>();
    expect(n.cor).toBe('#dcffe4');
    expect(n.conteudo).toBe(doPhp);
    // O corte de 200 000 caracteres antes do sanitizador (MS37) continua.
    const muito = await pedir(s.bia, 'POST', '/notas', { titulo: 'Corte', conteudo: 'c'.repeat(250_000) });
    expect(muito.statusCode).toBe(200);
    const cortada = (
      await pedir(s.bia, 'GET', `/notas/${muito.json<{ id: number }>().id}`)
    ).json<Meu.NotaResposta>();
    expect(cortada.conteudo!.length).toBe(200_000);
    await db.execute(sql`DELETE FROM meu_notas WHERE user_id = ${ids.bia} AND titulo IN ('Grande', 'Corte')`);
  });

  it('concluir grava a hora de São Paulo; reabrir limpa; detalhe "0" fica', async () => {
    const id = (await pedir(s.bia, 'POST', '/tarefas', { titulo: 'T', detalhe: '0' })).json<{ id: number }>()
      .id;
    const c = (
      await pedir(s.bia, 'PUT', `/tarefas/${id}/situacao`, { situacao: 'concluida' })
    ).json<Meu.TarefaResposta>();
    expect(c).toMatchObject({ situacao: 'concluida', concluidaEm: '2026-12-16 15:30:00', detalhe: '0' });
    const a = (
      await pedir(s.bia, 'PUT', `/tarefas/${id}/situacao`, { situacao: 'aberta' })
    ).json<Meu.TarefaResposta>();
    expect(a.concluidaEm).toBeNull();
    expect(
      (await pedir(s.bia, 'POST', '/tarefas', { titulo: 'x'.repeat(10), detalhe: 'é'.repeat(40_000) }))
        .statusCode,
    ).toBe(422);
  });
});

describe('solicitações', () => {
  it('ordem das recusas do PHP, pessoa inativa, aviso e auditoria só com ids', async () => {
    await amb.deps.banco.db.execute(sql`UPDATE users SET active = 0 WHERE id = ${ids.inativa}`);
    expect(
      (await pedir(s.ana, 'POST', '/solicitacoes', { destinatario_id: ids.inativa, titulo: '' })).json(),
    ).toMatchObject({ mensagem: M.escolhaPessoaAtiva });
    expect(
      (await pedir(s.ana, 'POST', '/solicitacoes', { destinatario_id: ids.ana, titulo: '' })).json(),
    ).toMatchObject({ mensagem: M.paraVoceMesmo });
    expect(
      (await pedir(s.ana, 'POST', '/solicitacoes', { destinatario_id: ids.bia, titulo: '' })).json(),
    ).toMatchObject({ mensagem: M.descrevaOPedido });
    const r = await pedir(s.ana, 'POST', '/solicitacoes', {
      destinatario_id: ids.bia,
      titulo: 'Linha1\nLinha2',
      mensagem: 'Detalhe',
      prazo: '2026-12-20',
      prioridade: 'alta',
    });
    expect(r.json()).toMatchObject({ mensagem: 'Solicitação enviada para Bia Teste.' });
    const id = r.json<{ id: number }>().id;
    const [aviso] = await q<{
      title: string;
      message: string;
      link: string;
      type: string;
      module: string;
    }>(sql`
      SELECT title, message, link, type, module FROM notifications WHERE user_id = ${ids.bia} ORDER BY id DESC LIMIT 1`);
    expect(aviso).toEqual({
      title: 'Nova solicitação de Ana Teste Fictícia',
      message: 'Linha1\nLinha2',
      link: `index.php?m=meu&page=solicitacoes&ver=${id}`,
      type: 'solicitacao',
      module: 'meu',
    });

    const ok = await pedir(s.bia, 'POST', `/solicitacoes/${id}/resposta`, {
      situacao: 'aceita',
      resposta: 'Feito',
    });
    expect(ok.json()).toMatchObject({ mensagem: M.respostaRegistrada });
    const [t] = await q<{
      titulo: string;
      detalhe: string;
      origem: string;
      origem_id: number;
      prioridade: string;
      prazo: string;
    }>(sql`
      SELECT titulo, detalhe, origem, origem_id, prioridade, prazo FROM meu_tarefas WHERE user_id = ${ids.bia} AND origem_id = ${id}`);
    expect(t).toMatchObject({
      detalhe: 'Solicitação de Ana Teste Fictícia\n\nDetalhe',
      origem: 'solicitacao',
      prioridade: 'alta',
      prazo: '2026-12-20',
    });
    const [aud] = await q<{ action: string; details: string; module: string }>(sql`
      SELECT action, details, module FROM audit_log WHERE user_id = ${ids.bia} AND action = 'meu.solicitacao.responder' ORDER BY id DESC LIMIT 1`);
    expect(aud?.module).toBe('meu');
    expect(JSON.parse(aud!.details)).toEqual({ situacao: 'aceita', remetente: ids.ana });
    const [aviso2] = await q<{ title: string; link: string }>(sql`
      SELECT title, link FROM notifications WHERE user_id = ${ids.ana} ORDER BY id DESC LIMIT 1`);
    expect(aviso2).toEqual({
      title: 'Solicitação Aceita: Linha1 Linha2',
      link: `index.php?m=meu&page=solicitacoes&aba=enviadas&ver=${id}`,
    });
    // aceita → recusada não é transição válida; aceita → concluída é.
    expect(
      (await pedir(s.bia, 'POST', `/solicitacoes/${id}/resposta`, { situacao: 'recusada' })).statusCode,
    ).toBe(409);
    expect(
      (await pedir(s.bia, 'POST', `/solicitacoes/${id}/resposta`, { situacao: 'concluida' })).statusCode,
    ).toBe(200);
    expect((await pedir(s.ana, 'POST', `/solicitacoes/${id}/cancelar`)).statusCode).toBe(409);
  });

  it('corrida de dois "aceitar": uma tarefa só', async () => {
    const id = (
      await pedir(s.ana, 'POST', '/solicitacoes', { destinatario_id: ids.bia, titulo: 'Corrida' })
    ).json<{ id: number }>().id;
    const rs = await Promise.all(
      Array.from({ length: 6 }, () =>
        pedir(s.bia, 'POST', `/solicitacoes/${id}/resposta`, { situacao: 'aceita' }),
      ),
    );
    expect(rs.filter((r) => r.statusCode === 200)).toHaveLength(1);
    const [c] = await q<{ c: number }>(
      sql`SELECT COUNT(*) AS c FROM meu_tarefas WHERE origem = 'solicitacao' AND origem_id = ${id}`,
    );
    expect(Number(c!.c)).toBe(1);
  });

  it('contraparte que ficou inativa: aparece com "(inativo)" e o pedido continua respondível', async () => {
    await amb.deps.banco.db.execute(sql`UPDATE users SET active = 1 WHERE id = ${ids.inativa}`);
    const s2 = (await entrar(amb.app, `${P}ina`, SENHA)).sessao!;
    const id = (
      await pedir(s2, 'POST', '/solicitacoes', { destinatario_id: ids.bia, titulo: 'De quem saiu' })
    ).json<{ id: number }>().id;
    await amb.deps.banco.db.execute(sql`UPDATE users SET active = 0 WHERE id = ${ids.inativa}`);
    const d = (await pedir(s.bia, 'GET', `/solicitacoes/${id}`)).json<Meu.SolicitacaoResposta>();
    expect(d).toMatchObject({ contraparte: 'Ina Teste (inativo)', contraparteAtiva: false });
    expect(
      (await pedir(s.bia, 'POST', `/solicitacoes/${id}/resposta`, { situacao: 'recusada' })).statusCode,
    ).toBe(200);
  });

  it('carga1-05: 3 500 pedidos de 60 KB → a lista vem sem os TEXT, 200 por página, abaixo de 1 MB; o detalhe traz a mensagem', async () => {
    const db = amb.deps.banco.db;
    const car = await criarUsuario(db, {
      username: `${P}car`,
      nome: 'Car Teste',
      email: `${P}car@example.com`,
      senha: SENHA,
    });
    const sCar = (await entrar(amb.app, `${P}car`, SENHA)).sessao!;
    // Gerado no próprio banco (60 KB × 3 500 ≈ 210 MB não passam pelo cliente).
    await db.execute(sql`
      INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, mensagem, resposta, prioridade, situacao, prazo, created_at)
      SELECT ${ids.ana}, ${car}, CONCAT('Carga ', n), REPEAT('m', 61440), REPEAT('r', 1024), 'normal',
             IF(n % 2 = 0, 'pendente', 'aceita'), IF(n % 3 = 0, NULL, '2026-12-20'), '2026-12-10 08:00:00'
        FROM (SELECT a.d + b.d * 10 + c.d * 100 + e.d * 1000 + 1 AS n
                FROM (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
                      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a,
                     (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
                      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b,
                     (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
                      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) c,
                     (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3) e) numeros
       WHERE n <= 3500`);
    try {
      const r = await pedir(sCar, 'GET', '/solicitacoes');
      expect(r.statusCode).toBe(200);
      expect(r.rawPayload.length).toBeLessThan(1024 * 1024);
      const p1 = r.json<Meu.ListaSolicitacoesResposta & { itens: Record<string, unknown>[] }>();
      expect(p1).toMatchObject({ pagina: 1, temMais: true, pendentesRecebidas: 1750 });
      expect(p1.itens).toHaveLength(Meu.LIMITES_MEU.solicitacoesPorPagina);
      expect(p1.itens[0]).not.toHaveProperty('mensagem');
      expect(p1.itens[0]).not.toHaveProperty('resposta');
      // Ordem do PHP: pendentes antes das aceitas, com prazo antes de sem prazo.
      expect(p1.itens[0]).toMatchObject({ situacao: 'pendente', prazo: '2026-12-20' });
      // As páginas cobrem todos, sem repetir, e a última diz que acabou.
      const vistos = new Set<number>();
      let ultima = p1;
      for (let pagina = 1; ; pagina++) {
        const rp = await pedir(sCar, 'GET', `/solicitacoes?pagina=${pagina}`);
        expect(rp.rawPayload.length).toBeLessThan(1024 * 1024);
        ultima = rp.json();
        for (const i of ultima.itens) vistos.add(i.id);
        if (!ultima.temMais) break;
      }
      expect(ultima).toMatchObject({ pagina: 18 });
      expect(ultima.itens).toHaveLength(100);
      expect(vistos.size).toBe(3500);
      // Página fora do padrão vale 1.
      expect((await pedir(sCar, 'GET', '/solicitacoes?pagina=abc')).json()).toMatchObject({ pagina: 1 });
      const d = (
        await pedir(sCar, 'GET', `/solicitacoes/${p1.itens[0]!.id}`)
      ).json<Meu.SolicitacaoResposta>();
      expect(d.mensagem).toHaveLength(61440);
    } finally {
      await db.execute(sql`DELETE FROM meu_solicitacoes WHERE destinatario_id = ${car}`);
    }
  }, 120_000);

  it('busca de pessoas: só ativas, sem a própria, curinga escapado', async () => {
    const todas = (await pedir(s.ana, 'GET', `/pessoas?q=${encodeURIComponent(P)}`)).json<{ id: number }[]>();
    expect(todas.map((p) => p.id)).not.toContain(ids.ana);
    expect(todas.map((p) => p.id)).not.toContain(ids.inativa);
    expect((await pedir(s.ana, 'GET', '/pessoas?q=%25')).json<unknown[]>()).toEqual([]);
  });
});

describe('formulários (XMS6)', () => {
  it('perguntas travadas depois do primeiro pedido; excluir recusado; faltou responder', async () => {
    const fid = (
      await pedir(s.ana, 'POST', '/formularios', {
        titulo: 'Pedido de material',
        ativo: '1',
        campos: [
          { rotulo: 'Item', tipo: 'text', obrigatorio: '1' },
          { rotulo: 'Qtd', tipo: 'number', obrigatorio: '1' },
        ],
      })
    ).json<{ id: number }>().id;
    const f = (await pedir(s.bia, 'GET', `/formularios/${fid}/responder`)).json<Meu.FormularioResposta>();
    const [c1, c2] = f.campos;
    expect((await pedir(s.bia, 'POST', `/formularios/${fid}/envios`, { campo: {} })).json()).toMatchObject({
      mensagem: 'Faltou responder: Item; Qtd.',
    });
    const ok = await pedir(s.bia, 'POST', `/formularios/${fid}/envios`, {
      campo: { [c1!.id]: 'Luvas', [c2!.id]: '12abc' },
    });
    expect(ok.json()).toMatchObject({ mensagem: 'Enviado para Ana Teste Fictícia.' });
    const sol = (
      await pedir(s.ana, 'GET', `/solicitacoes/${ok.json<{ id: number }>().id}`)
    ).json<Meu.SolicitacaoResposta>();
    expect(sol.respostasDoFormulario).toEqual([
      { rotulo: 'Item', tipo: 'text', nota: null, resposta: 'Luvas' },
      { rotulo: 'Qtd', tipo: 'number', nota: 12, resposta: '12' },
    ]);
    const salvo = (
      await pedir(s.ana, 'PUT', `/formularios/${fid}`, { titulo: 'Novo título', ativo: '1', campos: [] })
    ).json<{ congelado: boolean }>();
    expect(salvo.congelado).toBe(true);
    expect(
      (await pedir(s.ana, 'GET', `/formularios/${fid}`)).json<Meu.FormularioResposta>().campos,
    ).toHaveLength(2);
    expect((await pedir(s.ana, 'DELETE', `/formularios/${fid}`)).json()).toMatchObject({
      mensagem: M.formularioCongeladoExcluir(1),
    });
    // O próprio formulário: 409 "é seu"; dono inativo: 404.
    expect((await pedir(s.ana, 'GET', `/formularios/${fid}/responder`)).json()).toMatchObject({
      mensagem: M.formularioEhSeu,
    });
  });

  it('seg1-05: múltipla escolha com 20 000 marcadas passa do TEXT da resposta → 422, nada gravado (antes: 500)', async () => {
    const fid = (
      await pedir(s.ana, 'POST', '/formularios', {
        titulo: 'Múltipla grande',
        ativo: '1',
        campos: [{ rotulo: 'Cores', tipo: 'multiple', opcoes: 'A\nB' }],
      })
    ).json<{ id: number }>().id;
    const campo = (await pedir(s.bia, 'GET', `/formularios/${fid}/responder`)).json<Meu.FormularioResposta>()
      .campos[0]!;
    const antes = await q<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM meu_solicitacoes WHERE formulario_id = ${fid}`,
    );
    const grande = await pedir(s.bia, 'POST', `/formularios/${fid}/envios`, {
      campo: { [campo.id]: Array(20_000).fill('A') },
    });
    expect(grande.statusCode).toBe(422);
    expect(grande.json()).toMatchObject({ mensagem: Meu.NOVAS_MENSAGENS_MEU.textoLongoDemais });
    const depois = await q<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM meu_solicitacoes WHERE formulario_id = ${fid}`,
    );
    expect(Number(depois[0]!.n)).toBe(Number(antes[0]!.n));
    // Controle: 10 000 marcadas cabem (como no PHP, repetição mantida).
    const cabe = await pedir(s.bia, 'POST', `/formularios/${fid}/envios`, {
      campo: { [campo.id]: Array(10_000).fill('A') },
    });
    expect(cabe.statusCode).toBe(200);
  });

  it('corrida salvar perguntas × enviar: as respostas nunca ficam órfãs', async () => {
    const fid = (
      await pedir(s.ana, 'POST', '/formularios', {
        titulo: 'Corrida',
        ativo: '1',
        campos: [{ rotulo: 'A', tipo: 'text' }],
      })
    ).json<{ id: number }>().id;
    const campo = (await pedir(s.bia, 'GET', `/formularios/${fid}/responder`)).json<Meu.FormularioResposta>()
      .campos[0]!;
    await Promise.all([
      pedir(s.bia, 'POST', `/formularios/${fid}/envios`, { campo: { [campo.id]: 'resposta' } }),
      pedir(s.ana, 'PUT', `/formularios/${fid}`, {
        titulo: 'Corrida',
        ativo: '1',
        campos: [{ rotulo: 'B', tipo: 'text' }],
      }),
    ]);
    const orfas = await q<{ c: number }>(sql`
      SELECT COUNT(*) AS c FROM meu_formulario_respostas r
        JOIN meu_solicitacoes s ON s.id = r.solicitacao_id
        LEFT JOIN meu_formulario_campos c ON c.id = r.campo_id
       WHERE s.formulario_id = ${fid} AND c.id IS NULL`);
    expect(Number(orfas[0]!.c)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Revisão 1, carga1-05 estendido (XMS32): as outras listas pessoais com
// texto longo — notas (MEDIUMTEXT, até 200 000 caracteres desde o carga1-07),
// tarefas abertas (detalhe TEXT) e compromissos (descrição TEXT) — também
// tinham resposta sem teto, e uma pessoa derrubava o processo com os
// próprios dados.
describe('carga1-05 estendido: notas, tarefas e agenda com teto por resposta', () => {
  const NUMEROS = `(SELECT a.d + b.d * 10 + c.d * 100 + 1 AS n
      FROM (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
            UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a,
           (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
            UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b,
           (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3) c) numeros`;
  const TETO = Meu.LIMITES_MEU.bytesPorPaginaDaLista * 2;
  let dono = 0;
  let sDono: Sessao;

  beforeAll(async () => {
    dono = await criarUsuario(amb.deps.banco.db, {
      username: `${P}gde`,
      nome: 'Gde Teste',
      email: `${P}gde@example.com`,
      senha: SENHA,
    });
    sDono = (await entrar(amb.app, `${P}gde`, SENHA)).sessao!;
  }, 60_000);

  it('300 notas de 200 000 caracteres (60 MB) → páginas abaixo do teto, que cobrem todas sem repetir', async () => {
    const db = amb.deps.banco.db;
    // Gerado no próprio banco, como o PHP grava (60 MB não passam pelo cliente).
    await db.execute(
      sql.raw(`INSERT INTO meu_notas (user_id, titulo, conteudo, fixada, updated_at)
               SELECT ${dono}, CONCAT('Grande ', n), REPEAT('g', 200000), IF(n <= 5, 1, 0),
                      DATE_ADD('2026-12-01 08:00:00', INTERVAL n MINUTE)
                 FROM ${NUMEROS} WHERE n <= 300`),
    );
    try {
      const r = await pedir(sDono, 'GET', '/notas');
      expect(r.statusCode).toBe(200);
      expect(r.rawPayload.length).toBeLessThan(TETO);
      const p1 = r.json<Meu.ListaNotasResposta>();
      expect(p1.temMais).toBe(true);
      // As fixadas primeiro, depois as mexidas mais recentemente (MS40).
      expect(p1.notas.slice(0, 5).every((n) => n.fixada)).toBe(true);
      expect(p1.notas[5]!.titulo).toBe('Grande 300');
      expect(p1.notas[0]!.conteudo).toHaveLength(200_000);
      const vistas = new Set<number>();
      let ultima = p1;
      let inicio = 0;
      for (let i = 0; i < 100; i++) {
        const rp = await pedir(sDono, 'GET', `/notas${inicio > 0 ? `?inicio=${inicio}` : ''}`);
        expect(rp.rawPayload.length).toBeLessThan(TETO);
        ultima = rp.json<Meu.ListaNotasResposta>();
        for (const n of ultima.notas) {
          expect(vistas.has(n.id)).toBe(false);
          vistas.add(n.id);
        }
        if (!ultima.temMais) break;
        expect(ultima.proximo).toBe(inicio + ultima.notas.length);
        inicio = ultima.proximo;
      }
      expect(vistas.size).toBe(300);
      // Início fora do padrão vale o começo.
      expect(
        (await pedir(sDono, 'GET', '/notas?inicio=abc')).json<Meu.ListaNotasResposta>().notas[0]!.id,
      ).toBe(p1.notas[0]!.id);
      // Notas pequenas: o teto é o número por página.
      await db.execute(sql`DELETE FROM meu_notas WHERE user_id = ${dono}`);
      await db.execute(
        sql.raw(`INSERT INTO meu_notas (user_id, titulo, conteudo)
                 SELECT ${dono}, CONCAT('Pequena ', n), 'p' FROM ${NUMEROS} WHERE n <= 150`),
      );
      const pequenas = (await pedir(sDono, 'GET', '/notas')).json<Meu.ListaNotasResposta>();
      expect(pequenas.notas).toHaveLength(Meu.LIMITES_MEU.notasPorPagina);
      expect(pequenas).toMatchObject({ temMais: true, proximo: Meu.LIMITES_MEU.notasPorPagina });
      const resto = (
        await pedir(sDono, 'GET', `/notas?inicio=${pequenas.proximo}`)
      ).json<Meu.ListaNotasResposta>();
      expect(resto.notas).toHaveLength(50);
      expect(resto.temMais).toBe(false);
      // A outra pessoa não vê nada disso (MS3).
      expect((await pedir(s.bia, 'GET', `/notas?inicio=0`)).json<Meu.ListaNotasResposta>().notas.length).toBe(
        0,
      );
    } finally {
      await db.execute(sql`DELETE FROM meu_notas WHERE user_id = ${dono}`);
    }
  }, 120_000);

  it('300 tarefas abertas com 60 KB de detalhe → páginas abaixo do teto; total e concluídas na primeira', async () => {
    const db = amb.deps.banco.db;
    await db.execute(
      sql.raw(`INSERT INTO meu_tarefas (user_id, titulo, detalhe, prioridade, situacao, prazo, concluida_em)
               SELECT ${dono}, CONCAT('Tarefa ', n), REPEAT('d', 61440), 'normal',
                      IF(n > 300, 'concluida', 'aberta'), IF(n % 2 = 0, NULL, '2026-12-20'),
                      IF(n > 300, '2026-12-15 10:00:00', NULL)
                 FROM ${NUMEROS} WHERE n <= 310`),
    );
    try {
      const r = await pedir(sDono, 'GET', '/tarefas');
      expect(r.statusCode).toBe(200);
      expect(r.rawPayload.length).toBeLessThan(TETO);
      const p1 = r.json<Meu.ListaTarefasResposta>();
      expect(p1).toMatchObject({ totalAbertas: 300, temMais: true });
      expect(p1.concluidas).toHaveLength(10);
      // Ordem do MS12: com prazo antes de sem prazo.
      expect(p1.abertas[0]!.prazo).toBe('2026-12-20');
      const vistas = new Set<number>();
      let inicio = 0;
      for (let i = 0; i < 100; i++) {
        const rp = await pedir(sDono, 'GET', `/tarefas${inicio > 0 ? `?inicio=${inicio}` : ''}`);
        expect(rp.rawPayload.length).toBeLessThan(TETO);
        const pg = rp.json<Meu.ListaTarefasResposta>();
        if (inicio > 0) expect(pg.concluidas).toEqual([]);
        for (const t of pg.abertas) {
          expect(vistas.has(t.id)).toBe(false);
          vistas.add(t.id);
        }
        if (!pg.temMais) break;
        inicio = pg.proximo;
      }
      expect(vistas.size).toBe(300);
    } finally {
      await db.execute(sql`DELETE FROM meu_tarefas WHERE user_id = ${dono}`);
    }
  }, 120_000);

  it('300 compromissos no dia com 60 KB de descrição → a agenda e o Hoje sem a descrição, abaixo de 1 MB; o compromisso aberto traz a descrição', async () => {
    const db = amb.deps.banco.db;
    await db.execute(
      sql.raw(`INSERT INTO meu_eventos (user_id, titulo, descricao, inicio, fim, dia_inteiro)
               SELECT ${dono}, CONCAT('Compromisso ', n), REPEAT('x', 61440),
                      '2026-12-16 08:00:00', '2026-12-16 09:00:00', 0
                 FROM ${NUMEROS} WHERE n <= 300`),
    );
    try {
      const r = await pedir(sDono, 'GET', '/agenda?vista=mes&ref=2026-12-01');
      expect(r.statusCode).toBe(200);
      expect(r.rawPayload.length).toBeLessThan(1024 * 1024);
      const a = r.json<Meu.AgendaResposta & { eventos: Record<string, unknown>[] }>();
      expect(a.eventos).toHaveLength(300);
      expect(a.eventos[0]).not.toHaveProperty('descricao');
      const hoje = await pedir(sDono, 'GET', '/hoje');
      expect(hoje.statusCode).toBe(200);
      expect(hoje.rawPayload.length).toBeLessThan(1024 * 1024);
      const h = hoje.json<Meu.HojeResposta & { agenda: Record<string, unknown>[] }>();
      expect(h.agenda).toHaveLength(300);
      expect(h.agenda[0]).not.toHaveProperty('descricao');
      const um = (
        await pedir(sDono, 'GET', `/agenda/eventos/${a.eventos[0]!.id}`)
      ).json<Meu.EventoResposta>();
      expect(um.descricao).toHaveLength(61440);
    } finally {
      await db.execute(sql`DELETE FROM meu_eventos WHERE user_id = ${dono}`);
    }
  }, 120_000);
});
