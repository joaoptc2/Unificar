/**
 * Fluxos da Manutenção, parte (b), NOS DOIS LADOS (docs/porte-manutencao.md
 * §18.7.2): o PHP de verdade (php -S numa raiz pública de teste, com a pasta
 * de uploads temporária que a API também usa) e o app novo (inject), com a
 * mesma pessoa e as mesmas entradas. Depois de cada gesto se comparam, linha
 * a linha, as gravações (menos id, instantes e o que é sorteado — o número da
 * OS e o nome do arquivo, só conferidos no formato), a auditoria e o aviso (o
 * flash do PHP × a "mensagem" da resposta):
 *
 *  - plano: criar, editar (cruzado: o do PHP no app e o do app no PHP),
 *    "Gerar OS" (a OS, o plano avançado pela data do plano, DM102) e excluir;
 *  - calibração com certificado (os bytes do arquivo iguais) e sem; editar;
 *    excluir;
 *  - peça nova com quantidade (a entrada "Estoque inicial"), as três
 *    movimentações, excluir peça livre e peça usada (a recusa);
 *  - técnico: criar, editar, excluir;
 *  - checklist: o JSON dos itens byte a byte; editar; excluir;
 *  - execução de limpeza: conformidade e o resto da linha iguais; as
 *    marcações no formato de cada lado (o PHP: 0/1 por item; o app: a cópia
 *    dos itens junto, DM107), lidas pelo mesmo leitor;
 *  - rota (o JSON dos locais byte a byte), inspeção (o JSON dos resultados) e
 *    excluir a rota (o app com a contagem confirmada, DM108);
 *  - os CSV de calibração e de limpeza: os mesmos bytes (Buffer.compare).
 *
 * Dados fictícios.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Manutencao } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import {
  PNG_1PX,
  chavesDoPreset,
  criarEquipamento,
  criarOs,
  criarSetorMan,
  limparGestao,
  limparManutencao,
} from '../apoio/manutencao';
import { ClientePhp, ServidorPhp, portaPedida, avisosDaPagina } from '../apoio/servidorPhp';

const G = Manutencao.MENSAGENS_GESTAO_MANUTENCAO;
const P = 'mt7gf_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
const PHP_MAN = 'index.php?m=manutencao&page=';
/**
 * Sem MAN_PHP_PORTA, a primeira porta livre de FAIXA_PORTAS_PHP_TESTE (ou a
 * que o sistema der); com ela, essa porta mais o deslocamento deste arquivo.
 */
const PORTA_PHP = portaPedida('MAN_PHP_PORTA', 2);

let amb: AmbienteTeste;
let php: ServidorPhp;
let raiz: RaizDeTeste;
let pessoa: number;
let ts: Sessao;
let cliente: ClientePhp;
let setor: number;
let equipamento: number;
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
const linhas = async <T = Linha>(q: ReturnType<typeof sql>) =>
  ((await db().execute(q)) as unknown as [T[]])[0];

/** A linha sem id, instantes e o que se passa em `fora`. */
function semVolateis(l: Linha, fora: string[] = []): Linha {
  const r: Linha = {};
  for (const [k, v] of Object.entries(l))
    if (!['id', 'created_at', 'updated_at', ...fora].includes(k)) r[k] = v;
  return r;
}

/** As duas linhas (a do PHP primeiro, depois a do app) da tabela com o `onde`. */
async function duas(tabela: string, onde: ReturnType<typeof sql>): Promise<[Linha, Linha]> {
  const r = await linhas(sql`SELECT * FROM ${sql.raw(tabela)} WHERE ${onde} ORDER BY id`);
  expect(r, `${tabela}: ${JSON.stringify(r).slice(0, 300)}`).toHaveLength(2);
  return [r[0]!, r[1]!];
}

const ultimoAudit = async () =>
  Number((await linhas<{ n: number | null }>(sql`SELECT MAX(id) AS n FROM audit_log`))[0]!.n ?? 0);
/** A auditoria da pessoa depois de `desde` (sem o id da entidade, que difere entre os lados). */
const auditoria = async (desde: number) =>
  (
    await linhas<{ a: string; e: string; d: string | null }>(
      sql`SELECT action AS a, entity AS e, details AS d FROM audit_log WHERE user_id = ${pessoa} AND id > ${desde} ORDER BY id`,
    )
  ).map((x) => `${x.a}|${x.e}|${x.d ?? ''}`);

const avisoPhp = (r: { avisos: { texto: string }[] }) => r.avisos.map((a) => a.texto).join(' | ');

const app = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(ts),
  });
const appMultipart = (url: string, campos: Record<string, string>, arquivos = {}) => {
  const m = multipart(campos, arquivos);
  return amb.app.inject({ method: 'POST', url, payload: m.payload, ...comSessao(ts, m.headers) });
};

/**
 * O mesmo gesto nos dois lados, com a auditoria de cada um: devolve o aviso
 * do PHP, a resposta do app e as duas auditorias.
 */
async function gesto(
  noPhp: () => Promise<{ avisos: { texto: string }[] }>,
  noApp: () => Promise<{ statusCode: number; body: string; json: () => { mensagem: string } }>,
) {
  let desde = await ultimoAudit();
  const rp = await noPhp();
  const audPhp = await auditoria(desde);
  desde = await ultimoAudit();
  const ra = await noApp();
  const audApp = await auditoria(desde);
  return { aviso: avisoPhp(rp), ra, audPhp, audApp };
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: raiz.uploads, STORAGE_DIR: join(raiz.publica, 'storage') },
  });
  await limparGestao(db(), P);
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', raiz.ambientePhp, {
    raizPublica: raiz.publica,
    porta: PORTA_PHP,
  });
  const hash = await gerarHashSenha(SENHA);
  pessoa = await criarUsuario(db(), { username: `${P}gestor`, hash, email: `${P}gestor@example.com` });
  await conceder(db(), 'user', pessoa, 'manutencao', chavesDoPreset('manager'));
  await limparTentativas(amb.deps);
  ts = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(`${P}gestor`, SENHA);
  setor = await criarSetorMan(db(), `${P}UTI`);
  equipamento = await criarEquipamento(db(), `${P}Monitor`, { sectorId: setor });
}, 90_000);

afterAll(async () => {
  await limparGestao(db(), P);
  await limparManutencao(db(), P);
  await db().execute(sql`DELETE FROM audit_log WHERE user_id = ${pessoa}`);
  await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
  raiz?.apagar();
});

describe('preventivas', () => {
  it('criar, editar cruzado, "Gerar OS" e excluir: as mesmas linhas, auditoria e avisos', async () => {
    const titulo = `${P}Troca de filtro`;
    const c = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}maintenance`, {
          action: 'add',
          title: titulo,
          equipment_id: String(equipamento),
          frequency: 'monthly',
          next_date: '2027-01-31',
          description: 'Linha 1\nLinha 2',
        }),
      () =>
        app('POST', `${MAN}/preventivas`, {
          titulo,
          equipamentoId: equipamento,
          frequencia: 'monthly',
          proximaData: '2027-01-31',
          descricao: 'Linha 1\nLinha 2',
        }),
    );
    expect(c.aviso).toBe(G.planoCriado);
    expect(c.ra.json().mensagem).toBe(c.aviso);
    expect(c.audApp).toEqual(c.audPhp);
    expect(c.audPhp).toEqual(['create|maintenance_plans|']);
    const [pp, pa] = await duas('man_maintenance_plans', sql`title = ${titulo}`);
    expect(semVolateis(pa)).toEqual(semVolateis(pp));

    // Edição cruzada.
    const titulo2 = `${P}Troca de filtro (trimestral)`;
    const e = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}maintenance`, {
          action: 'edit',
          id: String(pa.id),
          title: titulo2,
          equipment_id: String(equipamento),
          frequency: 'quarterly',
          next_date: '2027-01-31',
          description: '',
          status: 'active',
        }),
      () =>
        app('PUT', `${MAN}/preventivas/${Number(pp.id)}`, {
          titulo: titulo2,
          equipamentoId: equipamento,
          frequencia: 'quarterly',
          proximaData: '2027-01-31',
          descricao: '',
          status: 'active',
        }),
    );
    expect(e.aviso).toBe(G.planoAtualizado);
    expect(e.ra.json().mensagem).toBe(e.aviso);
    expect(e.audApp).toEqual(e.audPhp);
    const [ep, ea] = await duas('man_maintenance_plans', sql`title = ${titulo2}`);
    expect(semVolateis(ea)).toEqual(semVolateis(ep));

    // "Gerar OS": cada lado no seu plano; a próxima data a partir da data do plano (DM102).
    const x = await gesto(
      () => cliente.postar(`${PHP_MAN}maintenance`, { action: 'execute', id: String(ep.id) }),
      () => app('POST', `${MAN}/preventivas/${Number(ea.id)}/executar`, { dataMostrada: '2027-01-31' }),
    );
    const numero = (t: string) => /OS (OS-\d{8}-[0-9A-F]+) criada/.exec(t)?.[1];
    expect(numero(x.aviso)).toBeTruthy();
    expect(x.ra.json().mensagem.replace(numero(x.ra.json().mensagem)!, '<n>')).toBe(
      x.aviso.replace(numero(x.aviso)!, '<n>'),
    );
    expect(x.aviso).toContain('Próxima manutenção: 2027-04-30');
    expect(x.audApp).toEqual(x.audPhp);
    const [op, oa] = await duas('man_service_orders', sql`title = ${`Manutenção: ${titulo2}`}`);
    expect(semVolateis(oa, ['os_number'])).toEqual(semVolateis(op, ['os_number']));
    const [xp, xa] = await duas('man_maintenance_plans', sql`title = ${titulo2}`);
    expect(semVolateis(xa, ['last_executed'])).toEqual(semVolateis(xp, ['last_executed']));
    expect(String(xa.last_executed).slice(0, 10)).toBe(String(xp.last_executed).slice(0, 10));

    const d = await gesto(
      () => cliente.postar(`${PHP_MAN}maintenance`, { action: 'delete', id: String(xp.id) }),
      () => app('DELETE', `${MAN}/preventivas/${Number(xa.id)}`),
    );
    expect(d.aviso).toBe(G.planoRemovido);
    expect(d.ra.json().mensagem).toBe(d.aviso);
    expect(d.audApp).toEqual(d.audPhp);
    expect(await linhas(sql`SELECT id FROM man_maintenance_plans WHERE title = ${titulo2}`)).toEqual([]);
  });
});

describe('calibração', () => {
  it('com certificado (os mesmos bytes no disco) e sem; editar e excluir', async () => {
    const campos = {
      calibration_date: '2026-11-30',
      next_date: '2027-11-30',
      responsible_body: `${P}Laboratório Fictício`,
      responsible_person: 'Pessoa Fictícia',
      result: 'conforme_com_ressalvas',
      cost: '1234,56',
      observations: 'Ajuste de 0,5 %',
    };
    const c = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}calibration`, {
          action: 'add',
          equipment_id: String(equipamento),
          ...campos,
          certificate: new File([PNG_1PX], 'certificado.png', { type: 'image/png' }),
        }),
      () =>
        appMultipart(
          `${MAN}/calibracoes`,
          {
            equipamentoId: String(equipamento),
            dataCalibracao: campos.calibration_date,
            proximaData: campos.next_date,
            orgao: campos.responsible_body,
            responsavel: campos.responsible_person,
            resultado: campos.result,
            custo: campos.cost,
            observacoes: campos.observations,
          },
          { certificado: { nome: 'certificado.png', tipo: 'image/png', bytes: PNG_1PX } },
        ),
    );
    expect(c.aviso).toBe(G.calibracaoRegistrada);
    expect(c.ra.json().mensagem).toBe(c.aviso);
    expect(c.audApp).toEqual(c.audPhp);
    const [cp, ca] = await duas(
      'man_equipment_calibrations',
      sql`responsible_body = ${campos.responsible_body}`,
    );
    expect(semVolateis(ca, ['certificate_path'])).toEqual(semVolateis(cp, ['certificate_path']));
    for (const l of [cp, ca])
      expect(l.certificate_path).toMatch(/^calibrations\/\d{8}_\d{6}_[0-9a-f]{12}\.png$/);
    // O do PHP na pasta pública (o legado); o do app na raiz privada (DM105). Os mesmos bytes.
    const bytesPhp = readFileSync(join(raiz.uploads, 'manutencao', String(cp.certificate_path)));
    const bytesApp = readFileSync(
      join(raiz.publica, 'storage', 'uploads', 'manutencao', String(ca.certificate_path)),
    );
    expect(Buffer.compare(bytesApp, bytesPhp)).toBe(0);
    expect(Buffer.compare(bytesApp, PNG_1PX)).toBe(0);
    // O app serve também o certificado gravado pelo PHP (a pasta pública até o dia D).
    const servido = await app('GET', `${MAN}/calibracoes/${Number(cp.id)}/certificado`);
    expect(servido.statusCode).toBe(200);
    expect(Buffer.compare(servido.rawPayload, PNG_1PX)).toBe(0);

    // Edição sem arquivo: o certificado fica (MA230).
    const e = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}calibration`, {
          action: 'edit',
          id: String(ca.id),
          equipment_id: String(equipamento),
          ...campos,
          result: 'nao_conforme',
          cost: '10.5',
        }),
      () =>
        appMultipart(`${MAN}/calibracoes/${Number(cp.id)}`, {
          equipamentoId: String(equipamento),
          dataCalibracao: campos.calibration_date,
          proximaData: campos.next_date,
          orgao: campos.responsible_body,
          responsavel: campos.responsible_person,
          resultado: 'nao_conforme',
          custo: '10.5',
          observacoes: campos.observations,
        }),
    );
    expect(e.aviso).toBe(G.calibracaoAtualizada);
    expect(e.ra.json().mensagem).toBe(e.aviso);
    expect(e.audApp).toEqual(e.audPhp);
    const [ep, ea] = await duas(
      'man_equipment_calibrations',
      sql`responsible_body = ${campos.responsible_body}`,
    );
    // Cada um ficou com o próprio certificado; o resto, igual.
    expect(semVolateis(ea, ['certificate_path'])).toEqual(semVolateis(ep, ['certificate_path']));
    expect([ep.certificate_path, ea.certificate_path]).toEqual([cp.certificate_path, ca.certificate_path]);

    const d = await gesto(
      () => cliente.postar(`${PHP_MAN}calibration`, { action: 'delete', id: String(ep.id) }),
      () => app('DELETE', `${MAN}/calibracoes/${Number(ea.id)}`),
    );
    expect(d.aviso).toBe(G.calibracaoRemovida);
    expect(d.ra.json().mensagem).toBe(d.aviso);
    expect(d.audApp).toEqual(d.audPhp);
  });
});

describe('estoque', () => {
  it('peça nova com quantidade, as três movimentações, excluir livre e usada', async () => {
    const nome = `${P}Fusível 10A`;
    const c = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}stock`, {
          action: 'add',
          name: nome,
          code: 'FUS-10',
          unit: 'un',
          quantity: '12',
          min_quantity: '3',
          unit_cost: '2.5',
          supplier: 'Fornecedor Fictício',
          location: 'Prateleira A',
          description: '',
        }),
      () =>
        app('POST', `${MAN}/estoque`, {
          nome,
          codigo: 'FUS-10',
          unidade: 'un',
          quantidade: 12,
          minimo: 3,
          custoUnitario: '2.5',
          fornecedor: 'Fornecedor Fictício',
          localizacao: 'Prateleira A',
          descricao: '',
        }),
    );
    expect(c.aviso).toBe(G.pecaAdicionada);
    expect(c.ra.json().mensagem).toBe(c.aviso);
    expect(c.audApp).toEqual(c.audPhp);
    const [pp, pa] = await duas('man_parts', sql`name = ${nome}`);
    expect(semVolateis(pa)).toEqual(semVolateis(pp));
    const movs = async () =>
      (
        await linhas<Linha>(
          sql`SELECT part_id, type, quantity, reason, created_by FROM man_stock_movements WHERE part_id IN (${Number(pp.id)}, ${Number(pa.id)}) ORDER BY id`,
        )
      ).map((m) => ({ ...m, part_id: m.part_id === pp.id ? 'php' : 'app' }));
    for (const [tipo, qtd, motivo] of [
      ['entry', '5', 'Compra'],
      ['exit', '20', 'OS sem número'],
      ['adjustment', '7', 'Inventário'],
    ] as const) {
      const m = await gesto(
        () =>
          cliente.postar(`${PHP_MAN}stock`, {
            action: 'movement',
            part_id: String(pp.id),
            movement_type: tipo,
            movement_qty: qtd,
            reason: motivo,
          }),
        () =>
          app('POST', `${MAN}/estoque/${Number(pa.id)}/movimentacoes`, {
            tipo,
            quantidade: Number(qtd),
            motivo,
          }),
      );
      expect(m.aviso).toBe(G.movimentacaoRegistrada);
      expect(m.ra.json().mensagem).toBe(m.aviso);
      expect(m.audApp).toEqual(m.audPhp);
      const [qp, qa] = await duas('man_parts', sql`name = ${nome}`);
      expect(qa.quantity).toBe(qp.quantity);
    }
    const todas = await movs();
    expect(todas.filter((m) => m.part_id === 'app').map((m) => ({ ...m, part_id: 'x' }))).toEqual(
      todas.filter((m) => m.part_id === 'php').map((m) => ({ ...m, part_id: 'x' })),
    );
    expect(todas.filter((m) => m.part_id === 'php')).toHaveLength(4);

    // Usada numa OS: a mesma recusa; livre: removida.
    const os = await criarOs(db(), `${P}usa`);
    await db().execute(
      sql`INSERT INTO man_os_parts (os_id, part_id, quantity, unit_cost) VALUES (${os}, ${Number(pp.id)}, 1, 0), (${os}, ${Number(pa.id)}, 1, 0)`,
    );
    const u = await gesto(
      () => cliente.postar(`${PHP_MAN}stock`, { action: 'delete', id: String(pp.id) }),
      () => app('DELETE', `${MAN}/estoque/${Number(pa.id)}`),
    );
    expect(u.aviso).toBe(G.pecaUsadaEmOs);
    expect(u.ra.json().mensagem).toBe(u.aviso);
    expect(u.audApp).toEqual(u.audPhp);
    await db().execute(sql`DELETE FROM man_os_parts WHERE os_id = ${os}`);
    const l = await gesto(
      () => cliente.postar(`${PHP_MAN}stock`, { action: 'delete', id: String(pp.id) }),
      () => app('DELETE', `${MAN}/estoque/${Number(pa.id)}`),
    );
    expect(l.aviso).toBe(G.pecaRemovida);
    expect(l.ra.json().mensagem).toBe(l.aviso);
    expect(l.audApp).toEqual(l.audPhp);
    expect(await linhas(sql`SELECT id FROM man_parts WHERE name = ${nome}`)).toEqual([]);
  });
});

describe('técnicos', () => {
  it('criar, editar e excluir', async () => {
    const nome = `${P}Técnica Fictícia`;
    const base = {
      specialty: 'Eletrônica',
      phone: '(00) 0000-0000',
      email: `${P}tec@example.com`,
      crea: 'CREA-0000',
    };
    const c = await gesto(
      () => cliente.postar(`${PHP_MAN}technicians`, { action: 'add', name: nome, ...base }),
      () =>
        app('POST', `${MAN}/tecnicos`, {
          nome,
          especialidade: base.specialty,
          telefone: base.phone,
          email: base.email,
          crea: base.crea,
        }),
    );
    expect(c.aviso).toBe(G.tecnicoAdicionado);
    expect(c.ra.json().mensagem).toBe(c.aviso);
    expect(c.audApp).toEqual(c.audPhp);
    const [tp, ta] = await duas('man_technicians', sql`name = ${nome}`);
    expect(semVolateis(ta)).toEqual(semVolateis(tp));
    const e = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}technicians`, {
          action: 'edit',
          id: String(tp.id),
          name: nome,
          ...base,
          specialty: 'Mecânica',
          status: 'inactive',
        }),
      () =>
        app('PUT', `${MAN}/tecnicos/${Number(ta.id)}`, {
          nome,
          especialidade: 'Mecânica',
          telefone: base.phone,
          email: base.email,
          crea: base.crea,
          status: 'inactive',
        }),
    );
    expect(e.aviso).toBe(G.tecnicoAtualizado);
    expect(e.ra.json().mensagem).toBe(e.aviso);
    expect(e.audApp).toEqual(e.audPhp);
    const [ep, ea] = await duas('man_technicians', sql`name = ${nome}`);
    expect(semVolateis(ea)).toEqual(semVolateis(ep));
    const d = await gesto(
      () => cliente.postar(`${PHP_MAN}technicians`, { action: 'delete', id: String(ep.id) }),
      () => app('DELETE', `${MAN}/tecnicos/${Number(ea.id)}`),
    );
    expect(d.aviso).toBe(G.tecnicoRemovido);
    expect(d.ra.json().mensagem).toBe(d.aviso);
    expect(d.audApp).toEqual(d.audPhp);
  });
});

describe('limpeza', () => {
  it('checklist (o JSON dos itens byte a byte) e execução (conformidade, marcações nos dois formatos)', async () => {
    const titulo = `${P}Checklist do leito`;
    const itens = ' Piso / rodapé \r\nPia "inox"\n\nLixo — 🗑️\nÁlcool 70%\u2028';
    const c = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}cleaning`, {
          action: 'plan_add',
          title: titulo,
          sector_id: String(setor),
          type: 'terminal',
          frequency: 'weekly',
          checklist_items: itens,
          instructions: 'Usar EPI',
        }),
      () =>
        app('POST', `${MAN}/limpeza/checklists`, {
          titulo,
          setorId: setor,
          tipo: 'terminal',
          frequencia: 'weekly',
          itens,
          instrucoes: 'Usar EPI',
        }),
    );
    expect(c.aviso).toBe(G.checklistCriado);
    expect(c.ra.json().mensagem).toBe(c.aviso);
    expect(c.audApp).toEqual(c.audPhp);
    const [kp, ka] = await duas('man_cleaning_schedules', sql`title = ${titulo}`);
    expect(semVolateis(ka)).toEqual(semVolateis(kp));
    expect(Buffer.from(String(ka.checklist_items))).toEqual(Buffer.from(String(kp.checklist_items)));

    const e = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}cleaning`, {
          action: 'plan_edit',
          id: String(kp.id),
          title: titulo,
          sector_id: String(setor),
          type: 'terminal',
          frequency: 'daily',
          checklist_items: 'Piso\nPia\nLixo',
          instructions: '',
        }),
      () =>
        app('PUT', `${MAN}/limpeza/checklists/${Number(ka.id)}`, {
          titulo,
          setorId: setor,
          tipo: 'terminal',
          frequencia: 'daily',
          itens: 'Piso\nPia\nLixo',
          instrucoes: '',
        }),
    );
    expect(e.aviso).toBe(G.checklistAtualizado);
    expect(e.ra.json().mensagem).toBe(e.aviso);
    expect(e.audApp).toEqual(e.audPhp);
    const [ep, ea] = await duas('man_cleaning_schedules', sql`title = ${titulo}`);
    expect(semVolateis(ea)).toEqual(semVolateis(ep));

    // Execução: marcados Piso e Lixo (2 de 3 = 67%).
    const responsavel = `${P}Responsável Fictício`;
    const assinatura = `data:image/png;base64,${PNG_1PX.toString('base64')}`;
    const x = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}cleaning`, {
          action: 'record',
          schedule_id: String(ep.id),
          sector_id: String(setor),
          type: 'terminal',
          executed_by_name: responsavel,
          'checked[0]': '1',
          'checked[1]': '0',
          'checked[2]': '1',
          signature_data: assinatura,
          observation: 'Sem pendências',
        }),
      () =>
        app('POST', `${MAN}/limpeza/execucoes`, {
          checklistId: ea.id,
          setorId: setor,
          tipo: 'terminal',
          responsavel,
          marcados: [0, 2],
          assinatura,
          observacao: 'Sem pendências',
        }),
    );
    expect(x.aviso).toBe(G.limpezaRegistrada);
    expect(x.ra.json().mensagem).toBe(x.aviso);
    expect(x.audApp).toEqual(x.audPhp);
    expect(x.audPhp).toEqual(['create|cleaning_executions|compliance=67']);
    const [xp, xa] = await duas('man_cleaning_executions', sql`executed_by_name = ${responsavel}`);
    expect(semVolateis(xa, ['schedule_id', 'checked_items', 'executed_at'])).toEqual(
      semVolateis(xp, ['schedule_id', 'checked_items', 'executed_at']),
    );
    expect(xp.checked_items).toBe('[1,0,1]');
    const lp = Manutencao.lerMarcacoesLimpeza(String(xp.checked_items));
    const la = Manutencao.lerMarcacoesLimpeza(String(xa.checked_items));
    expect(la.marcados).toEqual(lp.marcados);
    expect(la.itens).toEqual(['Piso', 'Pia', 'Lixo']);
    expect(lp.itens).toBeNull();

    const d = await gesto(
      () => cliente.postar(`${PHP_MAN}cleaning`, { action: 'plan_delete', id: String(ep.id) }),
      () => app('DELETE', `${MAN}/limpeza/checklists/${Number(ea.id)}`),
    );
    expect(d.aviso).toBe(G.checklistRemovido);
    expect(d.ra.json().mensagem).toBe(d.aviso);
    expect(d.audApp).toEqual(d.audPhp);
  });
});

describe('inspeções', () => {
  it('rota (JSON dos locais byte a byte), inspeção (JSON dos resultados) e excluir a rota', async () => {
    const titulo = `${P}Ronda noturna`;
    const locais = 'Corredor A / B\nSala "3"\n  \nCasa de máquinas ⚙️';
    const c = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}inspections`, {
          action: 'add_route',
          title: titulo,
          description: 'Toda noite',
          locations: locais,
        }),
      () => app('POST', `${MAN}/inspecoes/rotas`, { titulo, descricao: 'Toda noite', locais }),
    );
    expect(c.aviso).toBe(G.rotaCriada);
    expect(c.ra.json().mensagem).toBe(c.aviso);
    expect(c.audApp).toEqual(c.audPhp);
    const [rp, ra] = await duas('man_inspection_routes', sql`title = ${titulo}`);
    expect(semVolateis(ra)).toEqual(semVolateis(rp));
    expect(Buffer.from(String(ra.locations))).toEqual(Buffer.from(String(rp.locations)));
    const nomes = Manutencao.lerListaDeTextos(String(rp.locations));

    const executor = `${P}Executor Fictício`;
    const x = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}inspections`, {
          action: 'execute',
          route_id: String(rp.id),
          executed_by_name: executor,
          'results[0][location]': nomes[0]!,
          'results[0][status]': 'pass',
          'results[0][observation]': '',
          'results[1][location]': nomes[1]!,
          'results[1][status]': 'fail',
          'results[1][observation]': ' lâmpada / queimada ',
          'results[2][location]': nomes[2]!,
          'results[2][status]': 'na',
          'results[2][observation]': '',
          observation: 'Ronda ok',
        }),
      () =>
        app('POST', `${MAN}/inspecoes`, {
          rotaId: ra.id,
          executor,
          pontos: [
            { posicao: 0, status: 'pass', observacao: '' },
            { posicao: 1, status: 'fail', observacao: ' lâmpada / queimada ' },
            { posicao: 2, status: 'na', observacao: '' },
          ],
          observacao: 'Ronda ok',
        }),
    );
    expect(x.aviso).toBe(G.inspecaoRegistrada);
    expect(x.ra.json().mensagem).toBe(x.aviso);
    expect(x.audApp).toEqual(x.audPhp);
    const [ip, ia] = await duas('man_inspection_executions', sql`executed_by_name = ${executor}`);
    expect(semVolateis(ia, ['route_id'])).toEqual(semVolateis(ip, ['route_id']));
    expect(Buffer.from(String(ia.results))).toEqual(Buffer.from(String(ip.results)));

    const d = await gesto(
      () => cliente.postar(`${PHP_MAN}inspections`, { action: 'delete_route', id: String(rp.id) }),
      () => app('DELETE', `${MAN}/inspecoes/rotas/${Number(ra.id)}`, { execucoesConfirmadas: 1 }),
    );
    expect(d.aviso).toBe(G.rotaRemovida);
    expect(d.ra.json().mensagem).toBe(d.aviso);
    expect(d.audApp).toEqual(d.audPhp);
    expect(
      await linhas(sql`SELECT id FROM man_inspection_executions WHERE executed_by_name = ${executor}`),
    ).toEqual([]);
  });
});

describe('exportações', () => {
  it('CSV de calibração e de limpeza: os mesmos bytes que o export.php', async () => {
    const eq2 = await criarEquipamento(db(), `${P}Balança; "digital"`);
    await db().execute(sql`INSERT INTO man_equipment_calibrations
      (hospital_id, equipment_id, calibration_date, next_date, responsible_body, result, cost)
      VALUES (1, ${eq2}, '2026-01-15', DATE_ADD(CURDATE(), INTERVAL 10 DAY), ${`${P}Órgão, Ltda`}, 'conforme', 1234.5),
             (1, ${eq2}, '2025-01-15', DATE_SUB(CURDATE(), INTERVAL 5 DAY), NULL, 'nao_conforme', 0)`);
    await db().execute(sql`INSERT INTO man_cleaning_executions
      (hospital_id, sector_id, type, executed_by_name, executed_at, checked_items, compliance_pct, observation)
      VALUES (1, ${setor}, 'concurrent', ${`${P}Pessoa; "aspas"`}, '2026-12-01 08:30:00', '[1]', 100, 'Linha 1\nLinha 2')`);
    for (const [doPhp, doApp] of [
      [`${PHP_MAN}export&type=calibrations&format=csv`, `${MAN}/calibracoes/csv`],
      [
        `${PHP_MAN}export&type=calibrations&format=csv&status=due_soon`,
        `${MAN}/calibracoes/csv?status=due_soon`,
      ],
      [`${PHP_MAN}export&type=cleaning&format=csv`, `${MAN}/limpeza/csv`],
    ] as const) {
      const p = await cliente.baixar(doPhp);
      expect(p.status, doPhp).toBe(200);
      const a = await app('GET', doApp);
      expect(a.statusCode, a.body.slice(0, 200)).toBe(200);
      expect(
        Buffer.compare(a.rawPayload, p.bytes),
        `${doApp}\nPHP:\n${p.bytes.toString('utf8').slice(0, 800)}\napp:\n${a.body.slice(0, 800)}`,
      ).toBe(0);
      expect(a.body).toContain(P);
    }
    // A página de uma lista (o flash do PHP) não carrega nenhum aviso de erro depois das exportações.
    expect(
      avisosDaPagina((await cliente.get(`${PHP_MAN}calibration`)).corpo).filter((x) => x.tipo === 'error'),
    ).toEqual([]);
  });
});
