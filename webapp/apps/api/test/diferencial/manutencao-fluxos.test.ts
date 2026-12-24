/**
 * Fluxos da Manutenção (parte a) NOS DOIS LADOS (docs/porte-manutencao.md
 * §7.2): o PHP de verdade (php -S, porta da etapa) e o app novo (inject),
 * com a mesma pessoa e as mesmas entradas. Depois de cada passo se comparam,
 * linha a linha, as gravações (menos ids, datas e o que é sorteado — o
 * código de identificação, os tokens e o número da OS, só conferidos no
 * formato):
 *
 *  - equipamento criado e editado (man_equipment) e a auditoria;
 *  - OS criada, mudança de status, peça adicionada e removida
 *    (man_service_orders, man_os_history, man_os_parts, man_parts,
 *    man_stock_movements) e a auditoria;
 *  - setores e categorias da configuração (man_sectors,
 *    man_equipment_categories);
 *  - a solicitação de limpeza pelo QR do local, sem login: a OS, o
 *    histórico e as notificações dos gestores;
 *  - o texto do aviso (o flash do PHP × a "mensagem" da resposta);
 *  - os totais do histórico com data zero (fid2-02): o app (data zero) igual
 *    ao PHP com a coluna NULL, e o PHP com a data zero diferente (PDM24).
 *
 * Interoperação: o equipamento criado no PHP é editado no app e vice-versa;
 * a OS aberta no app recebe peça no PHP. Dados fictícios.
 */
import { and, desc, eq, gt, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  manEquipment,
  manEquipmentCategories,
  manOsHistory,
  manOsParts,
  manParts,
  manSectors,
  manServiceOrders,
  manStockMovements,
  notifications,
} from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import { duracaoComoPhp } from '../../src/modulos/manutencao/historico';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import {
  chavesDoPreset,
  criarCategoriaMan,
  criarEquipamento,
  criarLocal,
  criarPeca,
  criarSetorMan,
  limparManutencao,
} from '../apoio/manutencao';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const M = Manutencao.MENSAGENS_MANUTENCAO;
const P = 'mt7f_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
const PHP_MAN = 'index.php?m=manutencao&page=';
/**
 * A porta fixa do PHP (faixa 8800–8849 da frente da Manutenção). MAN_PHP_PORTA
 * troca a porta de uma rodada (cada etapa da frente tem a sua).
 */
const PORTA_PHP = Number(process.env.MAN_PHP_PORTA ?? '') || 8802;

let amb: AmbienteTeste;
let php: ServidorPhp;
let pessoa: number;
let gestor: number;
let ts: Sessao;
let cliente: ClientePhp;
let setor: number;
let categoria: number;
const db = () => amb.deps.banco.db;

/** A linha sem id, datas e o que se passa em `fora`. */
function semVolateis<T extends Record<string, unknown>>(linha: T, fora: string[] = []): Partial<T> {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(linha)) {
    if (k === 'id' || /At$|^createdAt|^updatedAt/.test(k) || fora.includes(k)) continue;
    r[k] = v;
  }
  return r as Partial<T>;
}

/** As linhas novas de audit_log da pessoa depois do id `desde`. */
async function auditoriaDesde(desde: number) {
  const linhas = await db()
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.userId, pessoa), gt(auditLog.id, desde)))
    .orderBy(auditLog.id);
  return linhas.map((l) => ({
    acao: l.action,
    modulo: l.module,
    entidade: l.entity,
    detalhes: l.details ?? '',
  }));
}
const ultimoAudit = async () =>
  (await db().select({ id: auditLog.id }).from(auditLog).orderBy(desc(auditLog.id)).limit(1))[0]?.id ?? 0;

const avisoPhp = (r: { avisos: { texto: string }[] }) => r.avisos.map((a) => a.texto).join(' | ');

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', {}, { porta: PORTA_PHP });
  const hash = await gerarHashSenha(SENHA);
  pessoa = await criarUsuario(db(), {
    username: `${P}tecnico`,
    hash,
    nome: 'Pessoa Técnica',
    email: `${P}tecnico@example.com`,
  });
  await conceder(db(), 'user', pessoa, 'manutencao', [
    ...chavesDoPreset('manager'),
    'sectors.view',
    'sectors.create',
    'sectors.edit',
    'sectors.delete',
  ]);
  gestor = await criarUsuario(db(), { username: `${P}gestor`, hash, email: `${P}gestor@example.com` });
  await conceder(db(), 'user', gestor, 'manutencao', chavesDoPreset('manager'));
  await limparTentativas(amb.deps);
  ts = (await entrar(amb.app, `${P}tecnico`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(`${P}tecnico`, SENHA);
  setor = await criarSetorMan(db(), `${P}UTI`);
  categoria = await criarCategoriaMan(db(), `${P}Monitores`);
}, 90_000);

afterAll(async () => {
  await limparManutencao(db(), P);
  await db().delete(auditLog).where(eq(auditLog.userId, pessoa));
  await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
});

const app = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(ts),
  });

describe('equipamentos', () => {
  it('criar e editar: mesmas linhas, mesma auditoria, mesmo aviso; interoperação', async () => {
    const nome = `${P}Monitor multiparâmetro`;
    const campos = {
      nome,
      codigoPatrimonial: 'PAT-0099',
      fabricante: 'Fabricante Fictício',
      modelo: 'MX-1',
      numeroSerie: 'SN-777',
      dataAquisicao: '2024-02-29',
      dataInstalacao: '',
      setorId: String(setor),
      categoriaId: String(categoria),
      criticidade: 'high',
      status: 'maintenance',
      vidaUtilAnos: '10',
      descricao: 'Linha 1\nLinha 2',
    };
    let desde = await ultimoAudit();
    const rp = await cliente.postar(`${PHP_MAN}equipment`, {
      action: 'add',
      name: campos.nome,
      code: campos.codigoPatrimonial,
      manufacturer: campos.fabricante,
      model: campos.modelo,
      serial_number: campos.numeroSerie,
      acquisition_date: campos.dataAquisicao,
      installation_date: campos.dataInstalacao,
      sector_id: campos.setorId,
      category_id: campos.categoriaId,
      criticality: campos.criticidade,
      status: campos.status,
      useful_life_years: campos.vidaUtilAnos,
      description: campos.descricao,
      asset_code: '',
    });
    const auditPhp = await auditoriaDesde(desde);
    desde = await ultimoAudit();
    const rt = await app('POST', `${MAN}/equipamentos`, campos);
    expect(rt.statusCode, rt.body).toBe(200);
    const auditTs = await auditoriaDesde(desde);

    const linhas = await db()
      .select()
      .from(manEquipment)
      .where(eq(manEquipment.name, nome))
      .orderBy(manEquipment.id);
    expect(linhas).toHaveLength(2);
    const [doPhp, doTs] = linhas as [typeof manEquipment.$inferSelect, typeof manEquipment.$inferSelect];
    expect(semVolateis(doTs, ['assetCode', 'qrToken'])).toEqual(semVolateis(doPhp, ['assetCode', 'qrToken']));
    for (const l of [doPhp, doTs]) {
      expect(Manutencao.codigoValido(l.assetCode!)).toBe(true);
      expect(l.qrToken).toMatch(/^[0-9a-f]{32}$/);
    }
    const marcar = (a: { detalhes: string }[], codigo: string) =>
      a.map((x) => ({ ...x, detalhes: x.detalhes.replace(codigo, '<codigo>') }));
    expect(auditPhp.map((a) => a.acao)).toEqual(['create']);
    expect(marcar(auditTs, doTs.assetCode!)).toEqual(marcar(auditPhp, doPhp.assetCode!));
    expect(rt.json().mensagem.replace(Manutencao.formatarCodigo(doTs.assetCode!), '<c>')).toBe(
      avisoPhp(rp).replace(Manutencao.formatarCodigo(doPhp.assetCode!), '<c>'),
    );

    // Edição cruzada: o do PHP no app e o do app no PHP, com a mesma mudança.
    const novoNome = `${P}Monitor editado`;
    desde = await ultimoAudit();
    const et = await app('PUT', `${MAN}/equipamentos/${doPhp.id}`, {
      ...campos,
      nome: novoNome,
      criticidade: 'low',
    });
    expect(et.json().mensagem).toBe(M.equipamentoAtualizado);
    const auditEdTs = await auditoriaDesde(desde);
    desde = await ultimoAudit();
    const ep = await cliente.postar(`${PHP_MAN}equipment`, {
      action: 'edit',
      id: String(doTs.id),
      name: novoNome,
      code: campos.codigoPatrimonial,
      manufacturer: campos.fabricante,
      model: campos.modelo,
      serial_number: campos.numeroSerie,
      acquisition_date: campos.dataAquisicao,
      installation_date: '',
      sector_id: campos.setorId,
      category_id: campos.categoriaId,
      criticality: 'low',
      status: campos.status,
      useful_life_years: campos.vidaUtilAnos,
      description: campos.descricao,
      asset_code: '',
    });
    expect(avisoPhp(ep)).toBe(M.equipamentoAtualizado);
    const auditEdPhp = await auditoriaDesde(desde);
    expect(auditEdPhp.map((a) => a.acao)).toEqual(['update']);
    expect(auditEdTs).toEqual(auditEdPhp);
    const editados = await db()
      .select()
      .from(manEquipment)
      .where(eq(manEquipment.name, novoNome))
      .orderBy(manEquipment.id);
    expect(editados).toHaveLength(2);
    expect(semVolateis(editados[1]!, ['assetCode', 'qrToken'])).toEqual(
      semVolateis(editados[0]!, ['assetCode', 'qrToken']),
    );
    // O código de cada um ficou como estava (código em branco mantém).
    expect(editados.map((e) => e.assetCode)).toEqual([doPhp.assetCode, doTs.assetCode]);
  });

  it('código de identificação inválido e data impossível: o mesmo aviso, nada gravado', async () => {
    for (const [asset, data, aviso] of [
      ['1234 5678 9012', '', M.codigoInvalido],
      ['', '2026-02-30', M.dataEquipamentoInvalida],
    ] as const) {
      const antes = await db().$count(manEquipment, like(manEquipment.name, `${P}%`));
      const rp = await cliente.postar(`${PHP_MAN}equipment`, {
        action: 'add',
        name: `${P}invalido`,
        asset_code: asset,
        acquisition_date: data,
      });
      const rt = await app('POST', `${MAN}/equipamentos`, {
        nome: `${P}invalido`,
        codigo: asset,
        dataAquisicao: data,
      });
      expect(avisoPhp(rp)).toBe(aviso);
      expect(rt.json().mensagem).toBe(aviso);
      expect(await db().$count(manEquipment, like(manEquipment.name, `${P}%`))).toBe(antes);
    }
  });
});

describe('ordens de serviço', () => {
  it('criar, mudar status, peça adicionada e removida: as mesmas gravações', async () => {
    const eqp = await criarEquipamento(db(), `${P}eq da OS`);
    const peca = await criarPeca(db(), `${P}filtro`, 10, { unitCost: '7.25' });
    const titulo = `${P}Troca de filtro`;
    const comum = {
      tipo: 'preventive',
      prioridade: 'high',
      dataPrevista: '2026-12-30',
      descricao: 'd',
      observacao: 'o',
    };
    let desde = await ultimoAudit();
    const rp = await cliente.postar(`${PHP_MAN}service-orders`, {
      action: 'add',
      title: titulo,
      type: comum.tipo,
      priority: comum.prioridade,
      equipment_id: String(eqp),
      assigned_to: String(gestor),
      scheduled_date: comum.dataPrevista,
      description: comum.descricao,
      observation: comum.observacao,
    });
    const auditPhp = await auditoriaDesde(desde);
    desde = await ultimoAudit();
    const rt = await app('POST', `${MAN}/os`, {
      titulo,
      ...comum,
      equipamentoId: String(eqp),
      responsavelId: String(gestor),
    });
    expect(rt.statusCode, rt.body).toBe(200);
    const auditTs = await auditoriaDesde(desde);
    const oss = await db()
      .select()
      .from(manServiceOrders)
      .where(eq(manServiceOrders.title, titulo))
      .orderBy(manServiceOrders.id);
    expect(oss).toHaveLength(2);
    const [osPhp, osTs] = oss as [typeof manServiceOrders.$inferSelect, typeof manServiceOrders.$inferSelect];
    const volateis = ['osNumber', 'anonymousToken', 'trackingToken'];
    expect(semVolateis(osTs, volateis)).toEqual(semVolateis(osPhp, volateis));
    for (const o of [osPhp, osTs]) expect(o.osNumber).toMatch(Manutencao.FORMATO_NUMERO_OS);
    expect(auditPhp.map((a) => a.acao)).toEqual(['create']);
    expect(auditTs).toEqual(auditPhp);
    expect(rt.json().mensagem.replace(osTs.osNumber, '<n>')).toBe(
      avisoPhp(rp).replace(osPhp.osNumber, '<n>'),
    );

    const historico = async (os: number) =>
      (await db().select().from(manOsHistory).where(eq(manOsHistory.osId, os)).orderBy(manOsHistory.id)).map(
        (h) => semVolateis(h, ['osId']),
      );
    expect(await historico(osPhp.id)).toHaveLength(1);
    expect(await historico(osTs.id)).toEqual(await historico(osPhp.id));

    // Status: em andamento e concluída (com assinatura), dos dois lados.
    for (const status of ['in_progress', 'completed'] as const) {
      const assinatura = status === 'completed' ? `data:image/png;base64,${'Q'.repeat(40)}` : '';
      const sp = await cliente.postar(`${PHP_MAN}service-orders&action=edit&id=${osPhp.id}`, {
        action: 'change_status',
        id: String(osPhp.id),
        status,
        signature_data: assinatura,
      });
      const st = await app('POST', `${MAN}/os/${osTs.id}/status`, { status, assinatura });
      expect(st.json().mensagem).toBe(avisoPhp(sp));
    }
    const [aPhp, aTs] = (await db()
      .select()
      .from(manServiceOrders)
      .where(eq(manServiceOrders.title, titulo))
      .orderBy(manServiceOrders.id)) as [
      typeof manServiceOrders.$inferSelect,
      typeof manServiceOrders.$inferSelect,
    ];
    // O fim da parada é o NOW() da conclusão, como os *At: os dois lados
    // concluem com milissegundos de diferença e podem cair em segundos
    // vizinhos. Fica fora da igualdade e é conferido à parte (gravado nos
    // dois, a poucos segundos um do outro).
    const semParada = [...volateis, 'downtimeEnd'];
    expect(semVolateis(aTs, semParada)).toEqual(semVolateis(aPhp, semParada));
    for (const o of [aPhp, aTs]) {
      expect(o.startedAt).not.toBeNull();
      expect(o.completedAt).not.toBeNull();
      expect(o.downtimeEnd).not.toBeNull();
    }
    const instante = (v: string | null) => Date.parse(String(v).replace(' ', 'T'));
    expect(Math.abs(instante(aTs.downtimeEnd) - instante(aPhp.downtimeEnd))).toBeLessThan(5000);
    expect(await historico(osTs.id)).toEqual(await historico(osPhp.id));

    // Peças: 3 em cada OS, depois remove.
    const ap = await cliente.postar(`${PHP_MAN}service-orders&action=edit&id=${osPhp.id}`, {
      action: 'add_part',
      os_id: String(osPhp.id),
      part_id: String(peca),
      quantity: '3',
    });
    const at = await app('POST', `${MAN}/os/${osTs.id}/pecas`, { pecaId: peca, quantidade: 3 });
    expect(at.json().mensagem).toBe(avisoPhp(ap));
    const pecasDa = async (os: number) =>
      (await db().select().from(manOsParts).where(eq(manOsParts.osId, os))).map((p) =>
        semVolateis(p, ['osId']),
      );
    expect(await pecasDa(osPhp.id)).toHaveLength(1);
    expect(await pecasDa(osTs.id)).toEqual(await pecasDa(osPhp.id));
    expect(
      (await db().select({ q: manParts.quantity }).from(manParts).where(eq(manParts.id, peca)))[0]!.q,
    ).toBe(4);
    const movimentos = async (os: number) =>
      (
        await db()
          .select()
          .from(manStockMovements)
          .where(and(eq(manStockMovements.partId, peca), like(manStockMovements.reason, `%#${os}`)))
          .orderBy(manStockMovements.id)
      ).map((m) => ({ ...semVolateis(m), reason: m.reason?.replace(`#${os}`, '#<os>') }));
    expect(await movimentos(osPhp.id)).toHaveLength(1);
    expect(await movimentos(osTs.id)).toEqual(await movimentos(osPhp.id));

    const [opPhp] = await db().select().from(manOsParts).where(eq(manOsParts.osId, osPhp.id));
    const [opTs] = await db().select().from(manOsParts).where(eq(manOsParts.osId, osTs.id));
    const remp = await cliente.postar(`${PHP_MAN}service-orders&action=edit&id=${osPhp.id}`, {
      action: 'remove_part',
      os_id: String(osPhp.id),
      os_part_id: String(opPhp!.id),
    });
    const remt = await app('DELETE', `${MAN}/os/${osTs.id}/pecas/${opTs!.id}`);
    expect(remt.json().mensagem).toBe(avisoPhp(remp));
    expect(
      (await db().select({ q: manParts.quantity }).from(manParts).where(eq(manParts.id, peca)))[0]!.q,
    ).toBe(10);
    expect(await movimentos(osTs.id)).toEqual(await movimentos(osPhp.id));
    expect(await historico(osTs.id)).toEqual(await historico(osPhp.id));
  });

  it('interoperação: a OS aberta no app recebe peça no PHP e o app mostra o total', async () => {
    const peca = await criarPeca(db(), `${P}correia`, 5, { unitCost: '10.00' });
    const r = await app('POST', `${MAN}/os`, { titulo: `${P}Interop` });
    const id = r.json().id as number;
    const ap = await cliente.postar(`${PHP_MAN}service-orders&action=edit&id=${id}`, {
      action: 'add_part',
      os_id: String(id),
      part_id: String(peca),
      quantity: '2',
    });
    expect(avisoPhp(ap)).toBe(M.pecaAdicionada);
    const det = (await app('GET', `${MAN}/os/${id}`)).json();
    expect(det.pecas).toHaveLength(1);
    expect(det.pecas[0]).toMatchObject({ quantidade: 2 });
  });
});

describe('configuração: setores e categorias', () => {
  it('as mesmas linhas e os mesmos avisos pela Administração do PHP e pelo app', async () => {
    const adm = 'index.php?m=admin&a=module&slug=manutencao';
    const sp = await cliente.postar(`${adm}&tab=sectors`, {
      action: 'add_sector',
      sector_name: `${P}Centro cirúrgico`,
      sector_desc: '',
    });
    const st = await app('POST', `${MAN}/configuracao/setores`, {
      nome: `${P}Centro cirúrgico`,
      descricao: '',
    });
    expect(st.json().mensagem).toBe(avisoPhp(sp));
    const setores = await db()
      .select()
      .from(manSectors)
      .where(eq(manSectors.name, `${P}Centro cirúrgico`));
    expect(setores).toHaveLength(2);
    expect(semVolateis(setores[1]!)).toEqual(semVolateis(setores[0]!));
    const cp = await cliente.postar(`${adm}&tab=categories`, {
      action: 'add_category',
      cat_name: `${P}Bombas`,
      cat_desc: 'Infusão',
    });
    const ct = await app('POST', `${MAN}/configuracao/categorias`, {
      nome: `${P}Bombas`,
      descricao: 'Infusão',
    });
    expect(ct.json().mensagem).toBe(avisoPhp(cp));
    const cats = await db()
      .select()
      .from(manEquipmentCategories)
      .where(eq(manEquipmentCategories.name, `${P}Bombas`));
    expect(cats).toHaveLength(2);
    expect(semVolateis(cats[1]!)).toEqual(semVolateis(cats[0]!));
  });

  it('vc-fid-01: só a ação, sem o .view, grava nos dois lados (a rota legada page=admin não pede o .view); a lista pede', async () => {
    const login = `${P}so_acao_config`;
    const id = await criarUsuario(db(), {
      username: login,
      hash: await gerarHashSenha(SENHA),
      email: `${login}@example.com`,
    });
    await conceder(db(), 'user', id, 'manutencao', ['sectors.create', 'categories.create']);
    await limparTentativas(amb.deps);
    const so = new ClientePhp(php.url);
    await so.entrar(login, SENHA);
    await limparTentativas(amb.deps);
    const sessao = (await entrar(amb.app, login, SENHA)).sessao!;
    const noApp = (url: string, payload: Record<string, unknown>) =>
      amb.app.inject({ method: 'POST', url, payload, ...comSessao(sessao) });

    // PHP: o POST da rota legada (pages/admin.php: requireLogin + core_require da ação).
    const sp = await so.postar(`${PHP_MAN}admin`, {
      action: 'add_sector',
      sector_name: `${P}Setor só com a ação`,
      sector_desc: '',
    });
    expect(sp.status).toBe(302);
    const cp = await so.postar(`${PHP_MAN}admin`, {
      tab: 'categories',
      action: 'add_category',
      cat_name: `${P}Categoria só com a ação`,
      cat_desc: '',
    });
    expect(cp.status).toBe(302);
    // App: a mesma pessoa, as mesmas entradas.
    const st = await noApp(`${MAN}/configuracao/setores`, { nome: `${P}Setor só com a ação`, descricao: '' });
    expect(st.statusCode, st.body).toBe(200);
    const ct = await noApp(`${MAN}/configuracao/categorias`, {
      nome: `${P}Categoria só com a ação`,
      descricao: '',
    });
    expect(ct.statusCode, ct.body).toBe(200);
    const setores = await db()
      .select()
      .from(manSectors)
      .where(eq(manSectors.name, `${P}Setor só com a ação`));
    expect(setores).toHaveLength(2);
    expect(semVolateis(setores[1]!)).toEqual(semVolateis(setores[0]!));
    const cats = await db()
      .select()
      .from(manEquipmentCategories)
      .where(eq(manEquipmentCategories.name, `${P}Categoria só com a ação`));
    expect(cats).toHaveLength(2);
    expect(semVolateis(cats[1]!)).toEqual(semVolateis(cats[0]!));
    // A lista pede o .view nos dois: o painel do PHP (requireModule da aba) e o GET do app.
    const painel = await so.get('index.php?m=admin&a=module&slug=manutencao&tab=sectors');
    expect(painel.corpo).not.toContain(`${P}Setor só com a ação`);
    const lista = await amb.app.inject({
      method: 'GET',
      url: `${MAN}/configuracao/setores`,
      ...comSessao(sessao),
    });
    expect(lista.statusCode).toBe(403);
  });
});

describe('QR do local: solicitação de limpeza sem login', () => {
  it('a mesma OS, o mesmo histórico e as mesmas notificações dos gestores', async () => {
    const tPhp = 'a1'.repeat(16);
    const tTs = 'b2'.repeat(16);
    const setorLocal = await criarSetorMan(db(), `${P}Ala C`);
    await criarLocal(db(), `${P}Sala 3`, tPhp, { sectorId: setorLocal });
    await criarLocal(db(), `${P}Sala 3`, tTs, { sectorId: setorLocal });
    const anonimo = new ClientePhp(php.url);
    const pagina = await anonimo.get(`${PHP_MAN}qr-scan&token=${tPhp}`);
    expect(pagina.status).toBe(200);
    const rp = await anonimo.postar(`${PHP_MAN}qr-scan&token=${tPhp}`, { qr_action: 'cleaning' });
    const rt = await amb.app.inject({
      method: 'POST',
      url: `${API}/publico/manutencao/locais/limpeza`,
      payload: { token: tTs },
    });
    expect(rt.statusCode, rt.body).toBe(200);
    const oss = await db()
      .select()
      .from(manServiceOrders)
      .where(eq(manServiceOrders.title, `Solicitacao de limpeza - ${P}Sala 3`))
      .orderBy(manServiceOrders.id);
    expect(oss).toHaveLength(2);
    const [osPhp, osTs] = oss as [typeof manServiceOrders.$inferSelect, typeof manServiceOrders.$inferSelect];
    const volateis = ['osNumber', 'anonymousToken', 'trackingToken'];
    expect(semVolateis(osTs, volateis)).toEqual(semVolateis(osPhp, volateis));
    expect(rt.json().mensagem.replace(osTs.osNumber, '<n>')).toContain(
      M.limpezaRegistrada('<n>', `${P}Sala 3`).slice(0, 20),
    );
    expect(rp.corpo).toContain(osPhp.osNumber);
    const hist = async (os: number) =>
      (await db().select().from(manOsHistory).where(eq(manOsHistory.osId, os))).map((h) =>
        semVolateis(h, ['osId']),
      );
    expect(await hist(osPhp.id)).toHaveLength(1);
    expect(await hist(osTs.id)).toEqual(await hist(osPhp.id));
    const nots = async (os: { id: number; osNumber: string }) =>
      (
        await db()
          .select()
          .from(notifications)
          .where(eq(notifications.link, Manutencao.TEXTOS_GRAVADOS_MANUTENCAO.linkDaOs(os.id)))
          .orderBy(notifications.userId)
      ).map((n) => ({
        ...semVolateis(n, ['link']),
        message: (n.message ?? '').replace(os.osNumber, '<n>'),
      }));
    const doPhp = await nots(osPhp);
    expect(doPhp.length).toBeGreaterThan(0);
    expect(doPhp.map((n) => n.userId)).toContain(gestor);
    expect(await nots(osTs)).toEqual(doPhp);
    await db().execute(
      sql`DELETE FROM notifications WHERE link IN (${Manutencao.TEXTOS_GRAVADOS_MANUTENCAO.linkDaOs(osPhp.id)}, ${Manutencao.TEXTOS_GRAVADOS_MANUTENCAO.linkDaOs(osTs.id)})`,
    );
  });
});

// ---------------------------------------------------------------------------
// Histórico com data zero (fid2-02, XM29, PDM24)
// ---------------------------------------------------------------------------

describe('histórico do equipamento com data zero (0000-00-00)', () => {
  /** Os totais da tela do PHP (equipment_history.php:248-259). */
  function totaisDoPhp(html: string) {
    const parado =
      /Tempo parado<\/small>\s*<div class="fs-5 fw-bold">([^<]*)<\/div>\s*<small class="text-muted">Disponibilidade: ([^<]*)<\/small>/.exec(
        html,
      );
    const mtbf =
      /MTBF \(simples\)<\/small>\s*<div class="fs-5 fw-bold">([^<]*)<\/div>\s*<small class="text-muted">\d+ falha\(s\) corretiva\(s\) desde ([^<]*)<\/small>/.exec(
        html,
      );
    expect(parado, 'totais na página do PHP').not.toBeNull();
    expect(mtbf, 'MTBF na página do PHP').not.toBeNull();
    return { parado: parado![1], disponibilidade: parado![2], mtbf: mtbf![1], desde: mtbf![2] };
  }
  /** Os mesmos textos da tela do app (HistoricoEquipamento.tsx). */
  function totaisDoApp(t: Manutencao.TotaisHistorico) {
    return {
      parado: duracaoComoPhp(t.segundosParado),
      disponibilidade:
        t.disponibilidade !== null ? `${Manutencao.numeroComoPhp(t.disponibilidade, 1)}%` : '—',
      mtbf: t.mtbfDias !== null ? `${Manutencao.numeroComoPhp(t.mtbfDias, 1)} dias` : '—',
      desde: Manutencao.formatarDataComoPhp(t.inicioPeriodo.slice(0, 10)),
    };
  }

  type Caso = {
    nome: string;
    equipamento: { installation_date: string | null; acquisition_date: string | null };
    os: { downtime_start: string | null; downtime_end: string | null };
  };
  const casos: Caso[] = [
    {
      nome: 'instalação zero',
      equipamento: { installation_date: '0000-00-00', acquisition_date: '2015-01-01' },
      os: { downtime_start: '2019-01-01 00:00:00', downtime_end: '2019-01-02 00:00:00' },
    },
    {
      nome: 'início da parada zero',
      equipamento: { installation_date: '2018-01-01', acquisition_date: null },
      os: { downtime_start: '0000-00-00 00:00:00', downtime_end: '2019-01-02 08:00:00' },
    },
    {
      nome: 'aquisição zero sem instalação',
      equipamento: { installation_date: null, acquisition_date: '0000-00-00' },
      os: { downtime_start: null, downtime_end: null },
    },
    {
      nome: 'fim da parada zero',
      equipamento: { installation_date: '2018-01-01', acquisition_date: null },
      os: { downtime_start: '2019-01-01 00:00:00', downtime_end: '0000-00-00 00:00:00' },
    },
    {
      nome: 'mês e dia zero numa data com ano',
      equipamento: { installation_date: '2017-00-00', acquisition_date: '2016-05-00' },
      os: { downtime_start: null, downtime_end: null },
    },
  ];
  const zeroParaNulo = (v: string | null) => (v !== null && /^\d{4}-(00-\d{2}|\d{2}-00)/.test(v) ? null : v);

  /** Um equipamento desativado em 2020 com uma OS corretiva concluída; as datas vão por SQL (o banco aceita a data zero). */
  async function equipamento(nome: string, c: Caso, comZero: boolean): Promise<number> {
    const id = await criarEquipamento(db(), nome, { assetCode: null });
    const d = (v: string | null) => (comZero ? v : zeroParaNulo(v));
    await db().execute(
      sql`UPDATE man_equipment SET status = 'inactive', deactivation_date = '2020-01-01 00:00:00',
          installation_date = ${d(c.equipamento.installation_date)}, acquisition_date = ${d(c.equipamento.acquisition_date)}
          WHERE id = ${id}`,
    );
    // Código válido (Luhn) para o PHP não gravar um no GET.
    const onze = `9${String(id).padStart(10, '0')}`.slice(0, 11);
    await db()
      .update(manEquipment)
      .set({ assetCode: Manutencao.comDigitoVerificador(onze) })
      .where(eq(manEquipment.id, id));
    await db().execute(
      sql`INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title,
          created_at, completed_at, downtime_start, downtime_end)
          VALUES (1, ${id}, ${`OS-Z${id}`}, 'corrective', 'medium', 'completed', ${`${P}Falha ${id}`},
          '2019-01-01 00:00:00', '2019-01-03 00:00:00', ${d(c.os.downtime_start)}, ${d(c.os.downtime_end)})`,
    );
    return id;
  }

  for (const c of casos) {
    it(`${c.nome}: o app conta a data zero como ausente (o PHP com a coluna NULL); o PHP com a data zero dá números absurdos`, async () => {
      const comZero = await equipamento(`${P}Zero ${c.nome}`, c, true);
      const semZero = await equipamento(`${P}Nulo ${c.nome}`, c, false);
      const app = await amb.app.inject({
        method: 'GET',
        url: `${MAN}/equipamentos/${comZero}/historico`,
        ...comSessao(ts),
      });
      expect(app.statusCode, app.body).toBe(200);
      const doApp = totaisDoApp(app.json().totais);
      const phpNulo = totaisDoPhp(
        (await cliente.get(`${PHP_MAN}equipment&action=history&id=${semZero}`)).corpo,
      );
      expect(doApp).toEqual(phpNulo);
      // O desde do app é o da coluna NULL também quando só sobra o cadastro (depois da desativação).
      const phpZero = totaisDoPhp(
        (await cliente.get(`${PHP_MAN}equipment&action=history&id=${comZero}`)).corpo,
      );
      if (c.nome.endsWith('zero') && c.nome !== 'fim da parada zero') expect(phpZero).not.toEqual(phpNulo);
    });
  }
});
