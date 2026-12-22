/**
 * Integração da Manutenção, parte (a) — docs/porte-manutencao.md §7.3:
 * a matriz de permissões de cada rota com os 5 presets, o admin global e
 * quem não tem nada; o CSRF que audita (e o da configuração, que não
 * audita); nenhum GET grava (XM1); as gravações com as mensagens do PHP, a
 * auditoria e o histórico na mesma transação; os tetos (XM9, XM7, MA84);
 * as corridas do estoque (XM3); as fotos na raiz privada só com login (XM4);
 * as páginas públicas (limites, mesma resposta, sem nomes: XM5, XM6); a
 * exportação (XM7, XM8); a busca (XM8, XM13, XM18); as notificações (DM1);
 * nada de dado pessoal no log.
 *
 * Dados fictícios, com o prefixo P no nome; a pasta de fotos é temporária.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { and, desc, eq, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  manEquipment,
  manOsHistory,
  manOsParts,
  manParts,
  manServiceOrders,
  manStockMovements,
  notifications,
} from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { definirModuloAtivo, multipart } from '../apoio/intranet';
import {
  PNG_1PX,
  chavesDoPreset,
  criarCategoriaMan,
  criarEquipamento,
  criarLocal,
  criarOs,
  criarPeca,
  criarSetorMan,
  limparManutencao,
  pastasDeTeste,
} from '../apoio/manutencao';

const M = Manutencao.MENSAGENS_MANUTENCAO;
const T = Manutencao.TEXTOS_GRAVADOS_MANUTENCAO;
const P = 'mt7r_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
const PUB = `${API}/publico/manutencao`;

type Quem = 'admin' | 'gestor' | 'manutencao' | 'limpeza' | 'visualizador' | 'nada';
const sessoes = {} as Record<Quem, Sessao>;
const ids = {} as Record<Quem, number>;
let amb: AmbienteTeste;
let pastas: ReturnType<typeof pastasDeTeste>;
const logs: string[] = [];
const db = () => amb.deps.banco.db;

beforeAll(async () => {
  pastas = pastasDeTeste();
  const destino = new Writable({
    write(c, _e, feito) {
      logs.push(c.toString());
      feito();
    },
  });
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: pastas.uploads,
      STORAGE_DIR: pastas.storage,
      MAN_CSV_MAX_LINHAS: '100000',
      RATE_LIMIT_MAN_PUBLICO_IP: '1000',
    },
    logger: { level: 'info', stream: destino },
  });
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  const presets: Record<Exclude<Quem, 'admin' | 'nada'>, keyof typeof Manutencao.PRESETS_MANUTENCAO> = {
    gestor: 'manager',
    manutencao: 'maintenance',
    limpeza: 'cleaning',
    visualizador: 'viewer',
  };
  for (const q of ['admin', 'gestor', 'manutencao', 'limpeza', 'visualizador', 'nada'] as Quem[]) {
    const login = `${P}${q}`;
    ids[q] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${q}`,
      email: `${login}@example.com`,
      admin: q === 'admin',
    });
    if (q !== 'admin' && q !== 'nada')
      await conceder(db(), 'user', ids[q], 'manutencao', chavesDoPreset(presets[q]));
    // "nada" tem uma chave de outro módulo só para entrar.
    if (q === 'nada') await conceder(db(), 'user', ids[q], 'intranet', ['documents.view']);
    await limparTentativas(amb.deps);
    sessoes[q] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
}, 90_000);

afterAll(async () => {
  await limparManutencao(db(), P);
  await db().delete(auditLog).where(eq(auditLog.module, 'manutencao'));
  await limparFixtures(db(), P);
  await amb?.encerrar();
  pastas?.apagar();
});

const chamar = (
  quem: Quem | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: unknown,
  extra: Record<string, string> = {},
) =>
  amb.app.inject({
    method,
    url,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...(quem ? comSessao(sessoes[quem], extra) : { headers: extra }),
  });

// ---------------------------------------------------------------------------
// Permissões (MA5, §3.1): cada rota nega por padrão
// ---------------------------------------------------------------------------

describe('matriz de permissões', () => {
  it('cada rota com os presets, o admin global e quem não tem nada no módulo', async () => {
    const eq1 = await criarEquipamento(db(), `${P}matriz`, { assetCode: '100000000008' });
    const os1 = await criarOs(db(), `${P}matriz`);
    const setor = await criarSetorMan(db(), `${P}matriz-setor`);
    const categoria = await criarCategoriaMan(db(), `${P}matriz-cat`);
    const local = await criarLocal(db(), `${P}matriz-local`, 'aa11bb22cc33dd44');
    // [método, url, corpo, quem passa da permissão]
    const todos: Quem[] = ['admin', 'gestor', 'manutencao', 'limpeza', 'visualizador', 'nada'];
    const exceto = (...q: Quem[]) => todos.filter((x) => !q.includes(x));
    const matriz: [string, string, unknown, Quem[]][] = [
      ['GET', `${MAN}/equipamentos`, undefined, ['admin', 'gestor', 'manutencao', 'visualizador']],
      ['GET', `${MAN}/equipamentos/opcoes`, undefined, ['admin', 'gestor', 'manutencao', 'visualizador']],
      ['POST', `${MAN}/equipamentos`, { nome: '' }, ['admin', 'gestor', 'manutencao']],
      ['GET', `${MAN}/equipamentos/${eq1}/formulario`, undefined, ['admin', 'gestor', 'manutencao']],
      ['PUT', `${MAN}/equipamentos/${eq1}`, { nome: '' }, ['admin', 'gestor', 'manutencao']],
      ['POST', `${MAN}/equipamentos/999999999/desativar`, {}, ['admin', 'gestor']],
      [
        'GET',
        `${MAN}/equipamentos/${eq1}/historico`,
        undefined,
        ['admin', 'gestor', 'manutencao', 'visualizador'],
      ],
      [
        'POST',
        `${MAN}/equipamentos/${eq1}/codigo`,
        undefined,
        ['admin', 'gestor', 'manutencao', 'visualizador'],
      ],
      [
        'GET',
        `${MAN}/equipamentos/buscar?codigo=`,
        undefined,
        ['admin', 'gestor', 'manutencao', 'visualizador'],
      ],
      [
        'GET',
        `${MAN}/equipamentos/etiquetas?id=${eq1}`,
        undefined,
        ['admin', 'gestor', 'manutencao', 'visualizador'],
      ],
      ['GET', `${MAN}/os`, undefined, ['admin', 'gestor', 'manutencao', 'visualizador']],
      ['GET', `${MAN}/os/opcoes`, undefined, ['admin', 'gestor', 'manutencao', 'visualizador']],
      ['POST', `${MAN}/os`, { titulo: '' }, ['admin', 'gestor', 'manutencao']],
      ['GET', `${MAN}/os/${os1}`, undefined, ['admin', 'gestor', 'manutencao', 'visualizador']],
      ['PUT', `${MAN}/os/${os1}`, { titulo: '' }, ['admin', 'gestor', 'manutencao']],
      ['POST', `${MAN}/os/${os1}/status`, { status: 'xyz' }, ['admin', 'gestor', 'manutencao']],
      ['DELETE', `${MAN}/os/999999999`, undefined, ['admin', 'gestor']],
      ['POST', `${MAN}/os/999999999/link-anonimo`, undefined, ['admin', 'gestor', 'manutencao']],
      ['POST', `${MAN}/os/999999999/pecas`, { pecaId: 1 }, ['admin', 'gestor', 'manutencao']],
      ['DELETE', `${MAN}/os/999999999/pecas/1`, undefined, ['admin', 'gestor', 'manutencao']],
      ['PUT', `${MAN}/os/999999999/assinatura`, { assinatura: '' }, ['admin', 'gestor', 'manutencao']],
      ['GET', `${MAN}/os/${os1}/foto`, undefined, ['admin', 'gestor', 'manutencao', 'visualizador']],
      ['GET', `${MAN}/os/csv`, undefined, ['admin', 'gestor', 'manutencao', 'visualizador']],
      ['GET', `${MAN}/os/impressao`, undefined, ['admin', 'gestor', 'manutencao', 'visualizador']],
      ['GET', `${MAN}/locais-qr`, undefined, ['admin', 'gestor', 'visualizador']],
      ['POST', `${MAN}/locais-qr`, { nome: '' }, ['admin', 'gestor']],
      ['PUT', `${MAN}/locais-qr/${local}`, { nome: '' }, ['admin', 'gestor']],
      ['DELETE', `${MAN}/locais-qr/999999999`, undefined, ['admin', 'gestor']],
      ['GET', `${MAN}/notificacoes`, undefined, exceto('nada')],
      ['POST', `${MAN}/notificacoes/999999999/lida`, undefined, exceto('nada')],
      ['POST', `${MAN}/notificacoes/marcar-todas-lidas`, undefined, exceto('nada')],
      ['POST', `${MAN}/notificacoes/limpar-lidas`, undefined, exceto('nada')],
      ['GET', `${MAN}/busca?q=a`, undefined, exceto('nada')],
      ['GET', `${MAN}/configuracao/setores`, undefined, ['admin']],
      ['POST', `${MAN}/configuracao/setores`, { nome: '' }, ['admin']],
      ['PUT', `${MAN}/configuracao/setores/${setor}`, { nome: '' }, ['admin']],
      ['DELETE', `${MAN}/configuracao/setores/999999999`, undefined, ['admin']],
      ['GET', `${MAN}/configuracao/categorias`, undefined, ['admin', 'gestor', 'manutencao', 'visualizador']],
      ['POST', `${MAN}/configuracao/categorias`, { nome: '' }, ['admin', 'gestor']],
      ['PUT', `${MAN}/configuracao/categorias/${categoria}`, { nome: '' }, ['admin', 'gestor']],
      ['DELETE', `${MAN}/configuracao/categorias/999999999`, undefined, ['admin', 'gestor']],
    ];
    for (const [metodo, url, corpo, passam] of matriz) {
      for (const q of todos) {
        const r = await chamar(q, metodo as 'GET', url, corpo);
        const desc1 = `${metodo} ${url} como ${q}: ${r.statusCode} ${r.body.slice(0, 120)}`;
        if (passam.includes(q)) expect(r.statusCode, desc1).not.toBe(403);
        else expect(r.statusCode, desc1).toBe(403);
      }
    }
    // Sem sessão: 401 em tudo (o 401 vem antes do CSRF).
    for (const [metodo, url, corpo] of matriz) {
      const r = await chamar(null, metodo as 'GET', url, corpo);
      expect(r.statusCode, `${metodo} ${url} sem sessão`).toBe(401);
    }
  });

  it('módulo desativado: 404 em toda rota, inclusive as públicas', async () => {
    await definirModuloAtivo(db(), 'manutencao', false);
    try {
      expect((await chamar('admin', 'GET', `${MAN}/equipamentos`)).statusCode).toBe(404);
      expect((await chamar(null, 'GET', `${PUB}/locais?token=aa`)).statusCode).toBe(404);
    } finally {
      await definirModuloAtivo(db(), 'manutencao', true);
    }
  });
});

// ---------------------------------------------------------------------------
// CSRF (MA11, XM2)
// ---------------------------------------------------------------------------

describe('CSRF', () => {
  it('a recusa nas rotas do módulo audita csrf_rejected; na configuração, não', async () => {
    const semToken = (url: string, payload: unknown) =>
      amb.app.inject({
        method: 'POST',
        url,
        payload: payload as Record<string, unknown>,
        cookies: { unificar_sessao: sessoes.admin.cookie },
      });
    const r = await semToken(`${MAN}/equipamentos?x=1`, { nome: `${P}csrf` });
    expect(r.statusCode).toBe(403);
    const [linha] = await db()
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.userId, ids.admin), eq(auditLog.action, 'csrf_rejected')))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(linha).toMatchObject({
      module: 'manutencao',
      entity: 'request',
      entityId: null,
      details: '/app/api/manutencao/equipamentos?x=1',
    });
    const antes = await db().$count(auditLog, eq(auditLog.action, 'csrf_rejected'));
    expect((await semToken(`${MAN}/configuracao/setores`, { nome: `${P}x` })).statusCode).toBe(403);
    expect(await db().$count(auditLog, eq(auditLog.action, 'csrf_rejected'))).toBe(antes);
    expect(await db().$count(manEquipment, like(manEquipment.name, `${P}csrf%`))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Nenhum GET grava (XM1)
// ---------------------------------------------------------------------------

describe('nenhum GET grava (XM1, DM1, DM6)', () => {
  it('lista, histórico, etiqueta e notificações sem código e com plano atrasado: nada muda', async () => {
    const semCodigo = await criarEquipamento(db(), `${P}sem-codigo`);
    await criarPeca(db(), `${P}baixa`, 1, { minQuantity: 5 });
    await db()
      .execute(sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date)
                           VALUES (1, ${semCodigo}, ${`${P}plano`}, 'monthly', '2020-01-01')`);
    const contar = async () => ({
      equipamentos: await db().$count(manEquipment, sql`asset_code IS NULL OR asset_code = ''`),
      notificacoes: await db().$count(notifications),
      auditoria: await db().$count(auditLog),
      os: await db().$count(manServiceOrders),
    });
    const antes = await contar();
    const lista = await chamar('admin', 'GET', `${MAN}/equipamentos`);
    expect(lista.json().semCodigo).toBeGreaterThan(0);
    const hist = await chamar('admin', 'GET', `${MAN}/equipamentos/${semCodigo}/historico`);
    expect(hist.statusCode).toBe(200);
    expect(hist.json().urlEtiqueta).toBeNull();
    const etq = await chamar('admin', 'GET', `${MAN}/equipamentos/etiquetas?ids=${semCodigo}`);
    expect(etq.body).toContain(M.etiquetasSemCodigo(1));
    const nots = await chamar('admin', 'GET', `${MAN}/notificacoes`);
    const d = nots.json().destaques;
    expect(d.planosAtrasados.map((x: { mensagem: string }) => x.mensagem)).toContain(
      M.manutencaoAtrasada(`${P}plano`, `${P}sem-codigo`),
    );
    expect(d.pecasBaixas.map((x: { mensagem: string }) => x.mensagem)).toContain(
      M.estoqueBaixo(`${P}baixa`, 1, 5),
    );
    expect(await contar()).toEqual(antes);
    await db().execute(sql`DELETE FROM man_maintenance_plans WHERE title = ${`${P}plano`}`);
  });

  it('o botão do histórico e o lote geram o código (POST)', async () => {
    const a = await criarEquipamento(db(), `${P}gerar-a`);
    const r = await chamar('visualizador', 'POST', `${MAN}/equipamentos/${a}/codigo`);
    expect(r.statusCode).toBe(200);
    expect(Manutencao.codigoValido(r.json().codigo)).toBe(true);
    // Repetir devolve o mesmo.
    expect((await chamar('admin', 'POST', `${MAN}/equipamentos/${a}/codigo`)).json().codigo).toBe(
      r.json().codigo,
    );
    await criarEquipamento(db(), `${P}gerar-b`);
    const lote = await chamar('manutencao', 'POST', `${MAN}/equipamentos/codigos`);
    expect(lote.statusCode).toBe(200);
    expect(lote.json().atribuidos).toBeGreaterThan(0);
    expect(
      await db().$count(manEquipment, and(like(manEquipment.name, `${P}gerar%`), sql`asset_code IS NULL`)),
    ).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Equipamentos (MA35–MA38, MA47)
// ---------------------------------------------------------------------------

describe('equipamentos', () => {
  it('cadastro: validações na ordem do PHP, tetos (XM9), código automático e auditoria', async () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ nome: '  ', codigo: '123' }, M.nomeEquipamentoObrigatorio],
      [{ nome: `${P}x`, codigo: '1234 5678 9012' }, M.codigoInvalido],
      [{ nome: `${P}x`, dataAquisicao: '0027-01-31' }, M.dataEquipamentoInvalida],
      [{ nome: `${P}x`, dataInstalacao: '2027-02-30' }, M.dataEquipamentoInvalida],
      [{ nome: `${P}${'x'.repeat(200)}` }, M.nomeEquipamentoLongo],
      [{ nome: `${P}x`, codigoPatrimonial: 'x'.repeat(51) }, M.campoLongo('O código patrimonial', 50)],
      [{ nome: `${P}x`, vidaUtilAnos: '70000' }, M.vidaUtilInvalida],
      [{ nome: `${P}x`, setorId: 999999999 }, M.setorNaoEncontrado],
    ];
    for (const [corpo, mensagem] of casos) {
      const r = await chamar('admin', 'POST', `${MAN}/equipamentos`, corpo);
      expect(r.statusCode, JSON.stringify(corpo)).toBe(422);
      expect(r.json().mensagem).toBe(mensagem);
    }
    const setor = await criarSetorMan(db(), `${P}UTI`);
    const r = await chamar('manutencao', 'POST', `${MAN}/equipamentos`, {
      nome: `  ${P}Monitor  `,
      codigoPatrimonial: '0',
      fabricante: 'Fab',
      setorId: String(setor),
      criticidade: 'xyz',
      status: 'broken',
      vidaUtilAnos: '0',
      dataAquisicao: '2024-02-29',
    });
    expect(r.statusCode).toBe(200);
    const { id, codigo, mensagem } = r.json();
    expect(Manutencao.codigoValido(codigo)).toBe(true);
    expect(codigo[0]).not.toBe('0');
    expect(mensagem).toBe(M.equipamentoAdicionado(codigo));
    const [linha] = await db().select().from(manEquipment).where(eq(manEquipment.id, id));
    expect(linha).toMatchObject({
      name: `${P}Monitor`,
      code: null,
      criticality: 'medium',
      status: 'broken',
      usefulLifeYears: null,
      sectorId: setor,
      acquisitionDate: '2024-02-29',
    });
    expect(linha!.qrToken).toMatch(/^[0-9a-f]{32}$/);
    const [aud] = await db()
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, 'create'),
          eq(auditLog.entity, 'equipment'),
          eq(auditLog.entityId, String(id)),
        ),
      );
    expect(aud).toMatchObject({
      module: 'manutencao',
      details: `asset_code=${codigo}`,
      userId: ids.manutencao,
    });
    // Código informado em uso por outro equipamento.
    const dup = await chamar('admin', 'POST', `${MAN}/equipamentos`, { nome: `${P}y`, codigo });
    expect(dup.json().mensagem).toBe(M.codigoEmUso(codigo));
  });

  it('edição: código em branco mantém; trocado audita; inexistente → 404 (XM21)', async () => {
    const id = await criarEquipamento(db(), `${P}edita`, { assetCode: '100000000016' });
    const r1 = await chamar('admin', 'PUT', `${MAN}/equipamentos/${id}`, { nome: `${P}edita2` });
    expect(r1.json()).toMatchObject({ mensagem: M.equipamentoAtualizado, codigo: '100000000016' });
    const aud = async () =>
      (
        await db()
          .select({ d: auditLog.details })
          .from(auditLog)
          .where(and(eq(auditLog.action, 'update'), eq(auditLog.entityId, String(id))))
          .orderBy(desc(auditLog.id))
          .limit(1)
      )[0]?.d;
    expect(await aud()).toBeNull();
    await chamar('admin', 'PUT', `${MAN}/equipamentos/${id}`, {
      nome: `${P}edita2`,
      codigo: '1000-0000-0024',
    });
    expect(await aud()).toBe('asset_code=100000000024');
    expect(
      (await chamar('admin', 'PUT', `${MAN}/equipamentos/999999999`, { nome: `${P}z` })).json().mensagem,
    ).toBe(M.equipamentoNaoEncontrado);
    const sem = await criarEquipamento(db(), `${P}edita-sem`);
    const r3 = await chamar('admin', 'PUT', `${MAN}/equipamentos/${sem}`, { nome: `${P}edita-sem` });
    expect(Manutencao.codigoValido(r3.json().codigo)).toBe(true);
  });

  it('desativação grava data e motivo; inexistente → 404', async () => {
    const id = await criarEquipamento(db(), `${P}desativa`);
    const r = await chamar('gestor', 'POST', `${MAN}/equipamentos/${id}/desativar`, {
      motivo: '  quebrou  ',
    });
    expect(r.json().mensagem).toBe(M.equipamentoDesativado);
    const [l] = await db().select().from(manEquipment).where(eq(manEquipment.id, id));
    expect(l).toMatchObject({ status: 'inactive', deactivationReason: 'quebrou' });
    expect(l!.deactivationDate).toMatch(/^\d{4}-\d{2}-\d{2} /);
    expect((await chamar('gestor', 'POST', `${MAN}/equipamentos/999999999/desativar`, {})).statusCode).toBe(
      404,
    );
  });

  it('busca por código: 12 dígitos, DV inválido, patrimonial e série exatos', async () => {
    const id = await criarEquipamento(db(), `${P}busca`, {
      assetCode: '100000000032',
      code: `${P}PAT`,
      serialNumber: `${P}SN`,
    });
    const b = async (codigo: string) =>
      (
        await chamar('visualizador', 'GET', `${MAN}/equipamentos/buscar?codigo=${encodeURIComponent(codigo)}`)
      ).json<unknown>();
    expect(await b('1000 0000 0032')).toEqual({ id, aviso: null });
    expect(await b(`${P}PAT`)).toEqual({ id, aviso: null });
    expect(await b(` ${P}SN `)).toEqual({ id, aviso: null });
    expect(await b('1000 0000 0033')).toEqual({ id: null, aviso: M.buscaCodigoDvInvalido('100000000033') });
    expect(await b('zzz')).toEqual({ id: null, aviso: M.buscaNadaEncontrado('zzz') });
    expect(await b('')).toEqual({ id: null, aviso: null });
  });

  it('lista: filtros, curingas escapados (XM13) e paginação estável (XM12)', async () => {
    const cat = await criarCategoriaMan(db(), `${P}cat-lista`);
    for (let i = 0; i < 25; i++) {
      await criarEquipamento(db(), `${P}lista ${String(i).padStart(2, '0')}`, {
        categoryId: cat,
        createdAt: '2026-01-01 10:00:00',
        criticality: i % 2 ? 'high' : 'low',
      });
    }
    const pagina = async (p: number, extra = '') =>
      (await chamar('admin', 'GET', `${MAN}/equipamentos?categoria=${cat}&pagina=${p}${extra}`)).json<{
        itens: { id: number }[];
        paginacao: { total: number };
      }>();
    const p1 = await pagina(1);
    const p2 = await pagina(2);
    expect(p1.paginacao).toMatchObject({ total: 25, pagina: 1, paginas: 2, porPagina: 20 });
    const vistos = new Set([...p1.itens, ...p2.itens].map((x: { id: number }) => x.id));
    expect(vistos.size).toBe(25);
    expect((await pagina(9)).itens).toEqual([]);
    expect((await pagina(1, '&criticidade=high')).paginacao.total).toBe(12);
    expect((await pagina(1, '&criticidade=nao-existe')).paginacao.total).toBe(0);
    expect((await pagina(1, '&busca=%25')).paginacao.total).toBe(0);
    expect((await pagina(1, `&busca=${encodeURIComponent(`${P}lista 0`)}`)).paginacao.total).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// OS (MA62–MA75)
// ---------------------------------------------------------------------------

describe('ordens de serviço', () => {
  it('criação com foto (raiz privada), histórico na transação, auditoria e foto só com login (XM4)', async () => {
    const eqp = await criarEquipamento(db(), `${P}os-equip`);
    const mp = multipart(
      {
        titulo: `${P}Troca`,
        tipo: 'corrective',
        prioridade: 'high',
        equipamentoId: String(eqp),
        responsavelId: String(ids.manutencao),
        dataPrevista: '2026-12-30',
        descricao: 'd',
        observacao: '0',
      },
      { foto: { nome: 'foto.png', tipo: 'image/png', bytes: PNG_1PX } },
    );
    const r = await amb.app.inject({
      method: 'POST',
      url: `${MAN}/os`,
      payload: mp.payload,
      ...comSessao(sessoes.manutencao, mp.headers),
    });
    expect(r.statusCode, r.body).toBe(200);
    const { id, numero, fotoRecusada, mensagem } = r.json();
    expect(numero).toMatch(Manutencao.FORMATO_NUMERO_OS);
    expect(fotoRecusada).toBe(false);
    expect(mensagem).toBe(M.osCriada(numero));
    const [os] = await db().select().from(manServiceOrders).where(eq(manServiceOrders.id, id));
    expect(os).toMatchObject({
      status: 'open',
      type: 'corrective',
      priority: 'high',
      observation: null,
      createdBy: ids.manutencao,
      assignedTo: ids.manutencao,
      scheduledDate: '2026-12-30',
    });
    expect(os!.photoPath).toMatch(/^os_photos\/\d{8}_\d{6}_[0-9a-f]{12}\.png$/);
    expect(existsSync(join(pastas.storage, 'uploads/manutencao', os!.photoPath!))).toBe(true);
    expect(existsSync(join(pastas.uploads, 'manutencao', os!.photoPath!))).toBe(false);
    const hist = await db().select().from(manOsHistory).where(eq(manOsHistory.osId, id));
    expect(hist).toMatchObject([
      {
        action: T.historicoOsCriada,
        details: 'Tipo: corrective, Prioridade: high',
        userName: 'Pessoa manutencao',
      },
    ]);
    // A foto: sem sessão 401, sem permissão 403, com permissão inline, nosniff, sandbox, no-store.
    expect((await chamar(null, 'GET', `${MAN}/os/${id}/foto`)).statusCode).toBe(401);
    expect((await chamar('limpeza', 'GET', `${MAN}/os/${id}/foto`)).statusCode).toBe(403);
    const f = await chamar('visualizador', 'GET', `${MAN}/os/${id}/foto`);
    expect(f.statusCode).toBe(200);
    expect(f.headers['content-type']).toBe('image/png');
    expect(f.headers['x-content-type-options']).toBe('nosniff');
    expect(String(f.headers['content-security-policy'])).toContain('sandbox');
    expect(String(f.headers['content-disposition'])).toMatch(/^inline;/);
    expect(f.headers['cache-control']).toBe('no-store');
    expect(f.rawPayload.equals(PNG_1PX)).toBe(true);
  });

  it('foto recusada (tipo) grava a OS sem ela e avisa (XM14); tipo fora do ENUM → 422 sem gravar (XM9)', async () => {
    const mp = multipart(
      { titulo: `${P}Sem foto` },
      { foto: { nome: 'a.bmp', tipo: 'image/bmp', bytes: Buffer.from('BM0000') } },
    );
    const r = await amb.app.inject({
      method: 'POST',
      url: `${MAN}/os`,
      payload: mp.payload,
      ...comSessao(sessoes.admin, mp.headers),
    });
    expect(r.json()).toMatchObject({ fotoRecusada: true });
    const [os] = await db()
      .select({ foto: manServiceOrders.photoPath, tipo: manServiceOrders.type })
      .from(manServiceOrders)
      .where(eq(manServiceOrders.id, r.json().id));
    expect(os).toEqual({ foto: null, tipo: 'corrective' });
    const antes = await db().$count(manServiceOrders);
    const ruim = await chamar('admin', 'POST', `${MAN}/os`, { titulo: `${P}x`, tipo: 'xyz' });
    expect(ruim.statusCode).toBe(422);
    expect(ruim.json().mensagem).toBe(M.dadosInvalidos);
    expect((await chamar('admin', 'POST', `${MAN}/os`, { titulo: ' ' })).json().mensagem).toBe(
      M.tituloObrigatorio,
    );
    expect(
      (await chamar('admin', 'POST', `${MAN}/os`, { titulo: `${P}x`, dataPrevista: '0026-12-01' })).json()
        .mensagem,
    ).toBe(M.dataOsInvalida);
    expect((await chamar('admin', 'POST', `${MAN}/os`, { titulo: 'x'.repeat(256) })).json().mensagem).toBe(
      M.tituloLongo,
    );
    expect(await db().$count(manServiceOrders)).toBe(antes);
  });

  it('pedido acima de 6 MB → 413 sem gravar (MA84)', async () => {
    const mp = multipart(
      { titulo: `${P}grande` },
      { foto: { nome: 'g.png', tipo: 'image/png', bytes: Buffer.alloc(6 * 1024 * 1024 + 10) } },
    );
    const antes = await db().$count(manServiceOrders);
    const r = await amb.app.inject({
      method: 'POST',
      url: `${MAN}/os`,
      payload: mp.payload,
      ...comSessao(sessoes.admin, mp.headers),
    });
    expect(r.statusCode).toBe(413);
    expect(await db().$count(manServiceOrders)).toBe(antes);
  });

  it('status: tempos e parada nas corretivas, assinatura opcional, histórico e auditoria (MA63)', async () => {
    const id = await criarOs(db(), `${P}status`, { type: 'corrective' });
    const r = await chamar('manutencao', 'POST', `${MAN}/os/${id}/status`, { status: 'in_progress' });
    expect(r.json().mensagem).toBe(M.statusAtualizado);
    let [o] = await db().select().from(manServiceOrders).where(eq(manServiceOrders.id, id));
    expect(o!.startedAt).not.toBeNull();
    expect(o!.downtimeStart).not.toBeNull();
    const inicio = o!.downtimeStart;
    await chamar('manutencao', 'POST', `${MAN}/os/${id}/status`, { status: 'in_progress' });
    [o] = await db().select().from(manServiceOrders).where(eq(manServiceOrders.id, id));
    expect(o!.downtimeStart).toBe(inicio);
    const assinatura = `data:image/png;base64,${'A'.repeat(100)}`;
    await chamar('manutencao', 'POST', `${MAN}/os/${id}/status`, { status: 'completed', assinatura });
    [o] = await db().select().from(manServiceOrders).where(eq(manServiceOrders.id, id));
    expect(o).toMatchObject({ status: 'completed', signatureData: assinatura });
    expect(o!.completedAt).not.toBeNull();
    expect(o!.downtimeEnd).not.toBeNull();
    const hist = await db()
      .select({ d: manOsHistory.details })
      .from(manOsHistory)
      .where(eq(manOsHistory.osId, id));
    expect(hist.map((h) => h.d)).toEqual([
      'Novo status: Em Andamento',
      'Novo status: Em Andamento',
      'Novo status: Concluída',
    ]);
    const [aud] = await db()
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'status_change'), eq(auditLog.entityId, String(id))))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(aud!.details).toBe('Status: completed');
    expect((await chamar('admin', 'POST', `${MAN}/os/${id}/status`, { status: 'xyz' })).statusCode).toBe(422);
    expect((await chamar('admin', 'POST', `${MAN}/os/999999999/status`, { status: 'open' })).statusCode).toBe(
      404,
    );
  });

  it('peças: baixa, soma com o custo atual, insuficiente, remoção e corrida da última unidade (XM3)', async () => {
    const os = await criarOs(db(), `${P}pecas`);
    const peca = await criarPeca(db(), `${P}filtro`, 3, { unitCost: '10.00', code: 'F1' });
    const add = (q: number) =>
      chamar('manutencao', 'POST', `${MAN}/os/${os}/pecas`, { pecaId: peca, quantidade: q });
    expect((await add(2)).json().mensagem).toBe(M.pecaAdicionada);
    await db().update(manParts).set({ unitCost: '12.50' }).where(eq(manParts.id, peca));
    expect((await add(5)).json().mensagem).toBe(M.estoqueInsuficiente);
    expect((await add(0)).json().mensagem).toBe(M.pecaAdicionada);
    const [op] = await db().select().from(manOsParts).where(eq(manOsParts.osId, os));
    expect(op).toMatchObject({ quantity: 3, unitCost: '12.50' });
    expect(
      (await db().select({ q: manParts.quantity }).from(manParts).where(eq(manParts.id, peca)))[0]!.q,
    ).toBe(0);
    const movs = await db().select().from(manStockMovements).where(eq(manStockMovements.partId, peca));
    expect(movs.map((m) => [m.type, m.quantity, m.reason])).toEqual([
      ['exit', 2, T.movimentoSaida(os)],
      ['exit', 1, T.movimentoSaida(os)],
    ]);
    // Corrida: 1 unidade, dois pedidos ao mesmo tempo → um passa.
    const p2 = await criarPeca(db(), `${P}ultima`, 1);
    const [a, b] = await Promise.all([
      chamar('manutencao', 'POST', `${MAN}/os/${os}/pecas`, { pecaId: p2, quantidade: 1 }),
      chamar('admin', 'POST', `${MAN}/os/${os}/pecas`, { pecaId: p2, quantidade: 1 }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(
      (await db().select({ q: manParts.quantity }).from(manParts).where(eq(manParts.id, p2)))[0]!.q,
    ).toBe(0);
    // Remover devolve.
    const rem = await chamar('manutencao', 'DELETE', `${MAN}/os/${os}/pecas/${op!.id}`);
    expect(rem.json().mensagem).toBe(M.pecaRemovida);
    expect(
      (await db().select({ q: manParts.quantity }).from(manParts).where(eq(manParts.id, peca)))[0]!.q,
    ).toBe(3);
    expect(
      (await chamar('manutencao', 'POST', `${MAN}/os/${os}/pecas`, { pecaId: 999999999 })).json().mensagem,
    ).toBe(M.pecaNaoEncontrada);
  });

  it('excluir a OS devolve as peças ao estoque com a movimentação (DM5, XM11)', async () => {
    const os = await criarOs(db(), `${P}exclui`);
    const p1 = await criarPeca(db(), `${P}p1`, 5);
    const p2 = await criarPeca(db(), `${P}p2`, 5);
    await chamar('admin', 'POST', `${MAN}/os/${os}/pecas`, { pecaId: p1, quantidade: 2 });
    await chamar('admin', 'POST', `${MAN}/os/${os}/pecas`, { pecaId: p2, quantidade: 3 });
    const r = await chamar('gestor', 'DELETE', `${MAN}/os/${os}`);
    expect(r.json().mensagem).toBe(M.osExcluida);
    const saldos = await db()
      .select({ id: manParts.id, q: manParts.quantity })
      .from(manParts)
      .where(like(manParts.name, `${P}p_`));
    expect(saldos.map((s) => s.q)).toEqual([5, 5]);
    const entradas = await db()
      .select()
      .from(manStockMovements)
      .where(and(eq(manStockMovements.type, 'entry'), eq(manStockMovements.reason, T.movimentoEntrada(os))));
    expect(entradas).toHaveLength(2);
    expect(await db().$count(manOsHistory, eq(manOsHistory.osId, os))).toBe(0);
    expect((await chamar('gestor', 'DELETE', `${MAN}/os/${os}`)).statusCode).toBe(404);
  });

  it('link anônimo: o segundo pedido devolve o mesmo (XM19), no formato antigo (DM7)', async () => {
    const os = await criarOs(db(), `${P}link`);
    const a = (await chamar('manutencao', 'POST', `${MAN}/os/${os}/link-anonimo`)).json();
    const b = (await chamar('manutencao', 'POST', `${MAN}/os/${os}/link-anonimo`)).json();
    expect(a.token).toMatch(/^[0-9a-f]{32}$/);
    expect(b.token).toBe(a.token);
    expect(a.link).toBe(`http://localhost:5173/index.php?m=manutencao&page=anonymous-os&token=${a.token}`);
    expect(a.mensagem).toBe(M.linkAnonimoGerado(a.token));
  });

  it('edição mantém o equipamento não ativo (XM10) e as opções o trazem marcado', async () => {
    const eqp = await criarEquipamento(db(), `${P}em-manutencao`, { status: 'maintenance' });
    const os = await criarOs(db(), `${P}pdm1`, { equipmentId: eqp });
    const det = (await chamar('visualizador', 'GET', `${MAN}/os/${os}`)).json();
    expect(det.opcoes.equipamentos).toContainEqual({ id: eqp, rotulo: `${P}em-manutencao`, ativo: false });
    const r = await chamar('manutencao', 'PUT', `${MAN}/os/${os}`, {
      titulo: `${P}pdm1`,
      equipamentoId: String(eqp),
      horasTrabalho: '1.5',
      custoHora: '',
    });
    expect(r.json().mensagem).toBe(M.osAtualizada);
    const [o] = await db().select().from(manServiceOrders).where(eq(manServiceOrders.id, os));
    expect(o).toMatchObject({ equipmentId: eqp, laborHours: '1.50', laborCostPerHour: null });
    expect(
      (
        await chamar('manutencao', 'PUT', `${MAN}/os/${os}`, { titulo: `${P}x`, horasTrabalho: '10000' })
      ).json().mensagem,
    ).toBe(M.horasInvalidas);
    expect((await chamar('manutencao', 'PUT', `${MAN}/os/999999999`, { titulo: `${P}x` })).statusCode).toBe(
      404,
    );
  });

  it('assinatura: prefixo e tamanho (MA73)', async () => {
    const os = await criarOs(db(), `${P}assina`);
    const ok = await chamar('manutencao', 'PUT', `${MAN}/os/${os}/assinatura`, {
      assinatura: 'data:image/png;base64,AAA',
    });
    expect(ok.json().mensagem).toBe(M.assinaturaSalva);
    for (const a of ['data:image/jpeg;base64,AA', `data:image/png;base64,${'A'.repeat(150_000)}`]) {
      expect(
        (await chamar('manutencao', 'PUT', `${MAN}/os/${os}/assinatura`, { assinatura: a })).json().mensagem,
      ).toBe(M.assinaturaInvalida);
    }
  });
});

// ---------------------------------------------------------------------------
// Exportação (MA92–MA95, XM7, XM8)
// ---------------------------------------------------------------------------

describe('exportação das OS', () => {
  it('CSV com BOM, ";", neutralização de fórmula e auditoria; Limpeza (só export.view) → 403', async () => {
    await criarOs(db(), `=${P}HIPERLINK("x";"y")`, { cost: '12.30' });
    const r = await chamar('gestor', 'GET', `${MAN}/os/csv`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=UTF-8');
    expect(String(r.headers['content-disposition'])).toMatch(
      /^attachment; filename="ordens_servico_\d{8}_\d{6}\.csv"$/,
    );
    expect(r.body.startsWith('\uFEFFOS;Título;Tipo;')).toBe(true);
    expect(r.body).toContain(`"'=${P}HIPERLINK(""x"";""y"")"`);
    expect(r.body).toContain('R$ 12,30');
    const [aud] = await db()
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'export'), eq(auditLog.userId, ids.gestor)))
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(aud).toMatchObject({ entity: 'service_orders', entityId: null, module: 'manutencao' });
    expect(aud!.details).toMatch(/^count=\d+ format=csv$/);
    expect((await chamar('limpeza', 'GET', `${MAN}/os/csv`)).statusCode).toBe(403);
    const imp = await chamar('gestor', 'GET', `${MAN}/os/impressao`);
    expect(imp.body).toContain('<p class="foot">ManuHosp v5.0.0</p>');
    expect(String(imp.headers['content-security-policy'])).toContain("script-src 'nonce-");
  });
});

// ---------------------------------------------------------------------------
// Tetos de outra configuração: CSV (XM7) e sem raiz privada (DM4)
// ---------------------------------------------------------------------------

describe('tetos de configuração', () => {
  it('CSV acima de MAN_CSV_MAX_LINHAS → 413 sem arquivo; sem STORAGE_DIR a foto é recusada', async () => {
    await criarOs(db(), `${P}teto 1`);
    await criarOs(db(), `${P}teto 2`);
    const outro = await montarAmbiente({
      extra: { MAN_CSV_MAX_LINHAS: '1', UPLOADS_DIR: pastas.uploads, STORAGE_DIR: '' },
    });
    try {
      const s = (await entrar(outro.app, `${P}gestor`, SENHA)).sessao!;
      const r = await outro.app.inject({ method: 'GET', url: `${MAN}/os/csv`, ...comSessao(s) });
      expect(r.statusCode).toBe(413);
      expect(r.headers['content-disposition']).toBeUndefined();
      expect(r.json().mensagem).toBe(M.csvAcimaDoTeto(1));
      const mp = multipart(
        { titulo: `${P}sem raiz` },
        { foto: { nome: 'f.png', tipo: 'image/png', bytes: PNG_1PX } },
      );
      const c = await outro.app.inject({
        method: 'POST',
        url: `${MAN}/os`,
        payload: mp.payload,
        ...comSessao(s, mp.headers),
      });
      expect(c.statusCode, c.body).toBe(200);
      expect(c.json().fotoRecusada).toBe(true);
      const [os] = await db()
        .select({ f: manServiceOrders.photoPath })
        .from(manServiceOrders)
        .where(eq(manServiceOrders.id, c.json().id));
      expect(os!.f).toBeNull();
      expect(existsSync(join(pastas.uploads, 'manutencao'))).toBe(false);
    } finally {
      await outro.encerrar();
    }
  });
});

// ---------------------------------------------------------------------------
// Busca (MA90, XM8, XM13, XM18)
// ---------------------------------------------------------------------------

describe('busca global', () => {
  it('cada bloco com o .view do recurso; "50%" e "OS-2026" não trazem tudo', async () => {
    await criarEquipamento(db(), `${P}busca-g`, { assetCode: '202600000006' });
    await criarOs(db(), `${P}busca-g os`);
    const r = (await chamar('limpeza', 'GET', `${MAN}/busca?q=${P}busca-g`)).json();
    expect(r).toMatchObject({ equipamentos: null, os: null, pecas: null, tecnicos: null });
    const v = (await chamar('visualizador', 'GET', `${MAN}/busca?q=${P}busca-g`)).json();
    expect(v.equipamentos).toHaveLength(1);
    expect(v.os).toHaveLength(1);
    const curto = (await chamar('admin', 'GET', `${MAN}/busca?q=${encodeURIComponent('é')}`)).json();
    expect(curto.curta).toBe(true);
    const pct = (await chamar('admin', 'GET', `${MAN}/busca?q=50%25`)).json();
    expect(pct.equipamentos.every((e: { nome: string }) => e.nome.includes('50%'))).toBe(true);
    const os2026 = (await chamar('admin', 'GET', `${MAN}/busca?q=OS-2026`)).json();
    expect(os2026.equipamentos.some((e: { codigo: string }) => e.codigo === '202600000006')).toBe(false);
    const dig = (await chamar('admin', 'GET', `${MAN}/busca?q=${encodeURIComponent('2026 0000')}`)).json();
    expect(dig.equipamentos.some((e: { codigo: string }) => e.codigo === '202600000006')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Configuração (MA23–MA28) e locais (MA76–MA77)
// ---------------------------------------------------------------------------

describe('configuração e locais', () => {
  it('setores: criar, editar, em uso, excluir; categorias com os próprios textos', async () => {
    expect(
      (await chamar('admin', 'POST', `${MAN}/configuracao/setores`, { nome: ' ' })).json().mensagem,
    ).toBe(M.informeNomeSetor);
    expect(
      (
        await chamar('admin', 'POST', `${MAN}/configuracao/setores`, { nome: `${P}Setor A`, descricao: '' })
      ).json().mensagem,
    ).toBe(M.setorAdicionado);
    const [s] = (await chamar('admin', 'GET', `${MAN}/configuracao/setores`))
      .json()
      .itens.filter((x: { nome: string }) => x.nome === `${P}Setor A`);
    expect(s).toMatchObject({ descricao: null, status: 'active', equipamentos: 0 });
    expect(
      (
        await chamar('admin', 'PUT', `${MAN}/configuracao/setores/${s.id}`, {
          nome: `${P}Setor A`,
          status: 'qualquer',
        })
      ).json().mensagem,
    ).toBe(M.setorAtualizado);
    expect(
      (await chamar('admin', 'PUT', `${MAN}/configuracao/setores/999999999`, { nome: `${P}x` })).json()
        .mensagem,
    ).toBe(M.setorNaoEncontrado);
    await criarEquipamento(db(), `${P}no-setor`, { sectorId: s.id });
    expect((await chamar('admin', 'DELETE', `${MAN}/configuracao/setores/${s.id}`)).json().mensagem).toBe(
      M.setorEmUso(1),
    );
    await db()
      .delete(manEquipment)
      .where(eq(manEquipment.name, `${P}no-setor`));
    expect((await chamar('admin', 'DELETE', `${MAN}/configuracao/setores/${s.id}`)).json().mensagem).toBe(
      M.setorRemovido,
    );
    expect(
      (await chamar('gestor', 'POST', `${MAN}/configuracao/categorias`, { nome: `${P}Cat` })).json().mensagem,
    ).toBe(M.categoriaAdicionada);
  });

  it('locais: criar com link antigo, nome vazio na edição → 422 (XM20), inexistente → 404 (XM21)', async () => {
    const r = (await chamar('gestor', 'POST', `${MAN}/locais-qr`, { nome: `${P}Quarto 201` })).json();
    expect(r.mensagem).toBe(M.localCriado(r.token));
    expect(r.link).toBe(`http://localhost:5173/index.php?m=manutencao&page=qr-scan&token=${r.token}`);
    expect((await chamar('gestor', 'PUT', `${MAN}/locais-qr/${r.id}`, { nome: '' })).json().mensagem).toBe(
      M.nomeLocalObrigatorio,
    );
    expect(
      (await chamar('gestor', 'PUT', `${MAN}/locais-qr/${r.id}`, { nome: `${P}Q`, status: 'outro' }))
        .statusCode,
    ).toBe(400);
    expect((await chamar('gestor', 'PUT', `${MAN}/locais-qr/999999999`, { nome: `${P}Q` })).statusCode).toBe(
      404,
    );
    expect((await chamar('gestor', 'DELETE', `${MAN}/locais-qr/${r.id}`)).json().mensagem).toBe(
      M.localRemovido,
    );
  });
});

// ---------------------------------------------------------------------------
// Páginas públicas (MA78–MA84, XM5, XM6)
// ---------------------------------------------------------------------------

describe('páginas públicas', () => {
  it('limpeza: OS, histórico e notificações numa transação, link antigo, sem token na resposta', async () => {
    const setor = await criarSetorMan(db(), `${P}Ala B`);
    const token = 'ab'.repeat(16);
    await criarLocal(db(), `${P}Banheiro`, token, { sectorId: setor });
    const g = await chamar(null, 'GET', `${PUB}/locais?token=${token}`);
    expect(g.json()).toMatchObject({ nome: `${P}Banheiro`, setor: `${P}Ala B` });
    expect(g.headers['x-robots-tag']).toBe('noindex, nofollow');
    const r = await chamar(null, 'POST', `${PUB}/locais/limpeza`, { token });
    expect(r.statusCode).toBe(200);
    const { numero, mensagem } = r.json();
    expect(mensagem).toBe(M.limpezaRegistrada(numero, `${P}Banheiro`));
    expect(JSON.stringify(r.json())).not.toMatch(/[0-9a-f]{32}/);
    const [os] = await db().select().from(manServiceOrders).where(eq(manServiceOrders.osNumber, numero));
    expect(os).toMatchObject({
      title: `Solicitacao de limpeza - ${P}Banheiro`,
      description: 'Solicitacao de limpeza realizada via QR Code.',
      observation: `Local: ${P}Banheiro - Setor: ${P}Ala B`,
      type: 'corrective',
      createdBy: null,
      equipmentId: null,
    });
    expect(os!.anonymousToken).toMatch(/^[0-9a-f]{32}$/);
    const hist = await db().select().from(manOsHistory).where(eq(manOsHistory.osId, os!.id));
    expect(hist).toMatchObject([
      {
        action: 'Solicitacao de limpeza via QR',
        details: `Local: ${P}Banheiro`,
        userId: null,
        userName: 'Sistema',
      },
    ]);
    const nots = await db()
      .select()
      .from(notifications)
      .where(eq(notifications.link, T.linkDaOs(os!.id)));
    expect(nots.map((x) => x.userId)).toContain(ids.gestor);
    expect(nots.map((x) => x.userId)).not.toContain(ids.visualizador);
    expect(nots[0]).toMatchObject({ type: 'warning', title: 'Solicitacao de limpeza', module: 'manutencao' });
    // Nada auditado nas páginas públicas.
    expect(await db().$count(auditLog, eq(auditLog.entityId, String(os!.id)))).toBe(0);
  });

  it('mesma resposta para token vazio, com outros caracteres, inexistente e de local inativo', async () => {
    await criarLocal(db(), `${P}Inativo`, 'cd'.repeat(16), { status: 'inactive' });
    const vazio = await chamar(null, 'GET', `${PUB}/locais?token=`);
    expect(vazio.json().mensagem).toBe(M.qrSemToken);
    const respostas = await Promise.all(
      ['zz', 'ef'.repeat(16), 'cd'.repeat(16), "' OR 1=1 --"].map((t) =>
        chamar(null, 'GET', `${PUB}/locais?token=${encodeURIComponent(t)}`),
      ),
    );
    for (const r of respostas)
      expect([r.statusCode, r.json().mensagem]).toEqual([404, M.qrLocalNaoEncontrado]);
  });

  it('chamado com foto e sem notificação (DM10); limite por IP (DM8)', async () => {
    const token = '12'.repeat(16);
    await criarLocal(db(), `${P}Copa`, token);
    const mp = multipart(
      { token, titulo: `${P}Pia vazando`, descricao: '' },
      { foto: { nome: 'p.png', tipo: 'image/png', bytes: PNG_1PX } },
    );
    const antesNot = await db().$count(notifications);
    const r = await amb.app.inject({
      method: 'POST',
      url: `${PUB}/locais/chamado`,
      payload: mp.payload,
      headers: mp.headers,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().mensagem).toBe(M.chamadoAberto(r.json().numero, `${P}Copa`));
    const [os] = await db()
      .select()
      .from(manServiceOrders)
      .where(eq(manServiceOrders.osNumber, r.json().numero));
    expect(os).toMatchObject({ title: `${P}Pia vazando`, description: null, observation: `Local: ${P}Copa` });
    expect(os!.photoPath).toMatch(/^os_photos\//);
    expect(await db().$count(notifications)).toBe(antesNot);
    expect((await chamar(null, 'POST', `${PUB}/locais/chamado`, { token, titulo: '' })).json().mensagem).toBe(
      M.informeTituloChamado,
    );
    // Limite por IP: uma instância com limite 2.
    const outro = await montarAmbiente({ extra: { RATE_LIMIT_MAN_PUBLICO_IP: '2' } });
    try {
      const st: number[] = [];
      for (let i = 0; i < 3; i++) {
        st.push(
          (await outro.app.inject({ method: 'POST', url: `${PUB}/locais/limpeza`, payload: { token: '' } }))
            .statusCode,
        );
      }
      expect(st).toEqual([404, 404, 429]);
    } finally {
      await outro.encerrar();
    }
  });

  it('consulta anônima e rastreamento sem nomes (XM6)', async () => {
    const tAnon = '34'.repeat(16);
    const tRast = '56'.repeat(16);
    const os = await criarOs(db(), `${P}publica`, {
      anonymousToken: tAnon,
      trackingToken: tRast,
      assignedTo: ids.gestor,
    });
    await db().insert(manOsHistory).values({
      osId: os,
      userId: ids.gestor,
      userName: 'Pessoa gestor',
      action: 'Status alterado',
      details: 'Novo status: Aberta',
    });
    const a = await chamar(null, 'GET', `${PUB}/os?token=${tAnon}`);
    expect(a.json()).toMatchObject({ titulo: `${P}publica`, status: 'open' });
    const r = await chamar(null, 'GET', `${PUB}/rastreamento?token=${tRast}`);
    expect(r.statusCode).toBe(200);
    expect(r.json().historico).toEqual([
      { acao: 'Status alterado', detalhes: 'Novo status: Aberta', em: expect.any(String) },
    ]);
    expect(r.body).not.toContain('Pessoa gestor');
    expect((await chamar(null, 'GET', `${PUB}/rastreamento?token=zz`)).json().mensagem).toBe(
      M.rastreamentoNaoEncontrado,
    );
    expect((await chamar(null, 'GET', `${PUB}/os?token=`)).json().mensagem).toBe(M.osAnonimaSemToken);
  });
});

// ---------------------------------------------------------------------------
// Notificações (MA85, MA86)
// ---------------------------------------------------------------------------

describe('notificações do módulo', () => {
  it('só as da pessoa e do módulo; destino traduzido; marcar e limpar', async () => {
    const u = ids.visualizador;
    await db()
      .insert(notifications)
      .values([
        {
          userId: u,
          module: 'manutencao',
          type: 'warning',
          title: `${P}n1`,
          message: 'm',
          link: 'index.php?m=manutencao&page=service-orders&action=edit&id=7',
        },
        {
          userId: u,
          module: 'manutencao',
          type: 'info',
          title: `${P}n2`,
          message: 'm',
          link: 'https://outro.example.com/index.php?m=manutencao',
        },
        { userId: u, module: 'documentos', type: 'info', title: `${P}n3`, message: 'm' },
      ]);
    const lista = (await chamar('visualizador', 'GET', `${MAN}/notificacoes`)).json();
    const minhas = lista.itens.filter((i: { titulo: string }) => i.titulo.startsWith(P));
    expect(minhas.map((i: { titulo: string }) => i.titulo).sort()).toEqual([`${P}n1`, `${P}n2`]);
    expect(minhas.find((i: { titulo: string }) => i.titulo === `${P}n1`).destino).toBe(
      '/app/manutencao/os/7',
    );
    expect(minhas.find((i: { titulo: string }) => i.titulo === `${P}n2`).destino).toBeNull();
    expect(JSON.stringify(lista)).not.toContain('index.php');
    const n1 = minhas.find((i: { titulo: string }) => i.titulo === `${P}n1`).id;
    await chamar('visualizador', 'POST', `${MAN}/notificacoes/${n1}/lida`);
    expect((await chamar('visualizador', 'POST', `${MAN}/notificacoes/limpar-lidas`)).json().mensagem).toBe(
      M.lidasRemovidas,
    );
    expect(await db().$count(notifications, like(notifications.title, `${P}n%`))).toBe(2);
    expect(
      (await chamar('visualizador', 'POST', `${MAN}/notificacoes/marcar-todas-lidas`)).json().mensagem,
    ).toBe(M.todasMarcadasLidas);
    const [doc] = await db()
      .select({ lida: notifications.readAt })
      .from(notifications)
      .where(eq(notifications.title, `${P}n3`));
    expect(doc!.lida).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Etiquetas (MA54–MA56, §3.5)
// ---------------------------------------------------------------------------

describe('etiquetas', () => {
  it('HTML com CSP de nonce, teto de 500 ids, ordem pedida e QR no formato antigo', async () => {
    const a = await criarEquipamento(db(), `${P}etq-a`, { assetCode: '100000000040' });
    const b = await criarEquipamento(db(), `${P}etq-b`, { assetCode: '100000000057' });
    const lista = [b, a, ...Array.from({ length: 600 }, (_, i) => 900000000 + i)].join(',');
    const r = await chamar(
      'visualizador',
      'GET',
      `${MAN}/equipamentos/etiquetas?ids=${lista}&size=a4&hide=org,xyz`,
    );
    expect(r.statusCode).toBe(200);
    expect(String(r.headers['content-security-policy'])).toMatch(
      /style-src 'nonce-[^']+'; script-src 'nonce-/,
    );
    expect(r.body).toContain('<title>Etiquetas de equipamento (2)</title>');
    expect(r.body.indexOf(`${P}etq-b`)).toBeLessThan(r.body.indexOf(`${P}etq-a`));
    expect(r.body).toContain('tamanho=a4');
    expect(r.body).toContain('ocultar=org');
    expect(r.body).toContain(
      Manutencao.svgQr(
        'http://localhost:5173/index.php?m=manutencao&page=equipment&action=lookup&code=100000000040',
        148,
      ),
    );
    expect(r.body).toContain('1000 0000 0040');
    expect(r.body).not.toContain('style="');
  });
});

// ---------------------------------------------------------------------------
// LGPD: nada de dado pessoal no log
// ---------------------------------------------------------------------------

describe('LGPD', () => {
  it('o log do servidor não leva nomes, títulos, descrições, e-mails nem tokens dos testes', () => {
    const tudo = logs.join('');
    expect(tudo.length).toBeGreaterThan(0);
    for (const proibido of [
      `${P}Troca`,
      `${P}Banheiro`,
      'Pessoa manutencao',
      '@example.com',
      'ab'.repeat(16),
      `${P}Pia vazando`,
    ]) {
      expect(tudo, proibido).not.toContain(proibido);
    }
  });
});
