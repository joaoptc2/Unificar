/**
 * U7 das correções urgentes da migração total (docs/correcoes-legado.md):
 * editar na Manutenção do PHP apagava o vínculo com o que tinha saído da
 * lista do formulário — perda de dado (PDM1 em webapp/docs/porte-manutencao.md,
 * no branch da etapa 7).
 *
 * As listas da edição só traziam o que estava ativo; o navegador mandava
 * "Nenhum" e o UPDATE gravava NULL:
 *  - OS (pages/service_orders.php): o equipamento que não está 'active' (em
 *    manutenção, quebrado, inativo — justamente o que tem OS aberta) e o
 *    responsável que perdeu service_orders.edit ou foi desligado;
 *  - local QR (pages/qr_locations.php) e checklist de limpeza
 *    (pages/cleaning.php): o setor inativo.
 * Agora o valor atual entra na lista, marcado e escolhido.
 *
 * O gesto testado é o do navegador (php -S de verdade): abrir a tela, ler o
 * formulário como ele é enviado (o <option selected> de cada lista, os campos
 * escondidos e os textos) e enviar sem mexer. Antes da correção o vínculo
 * virava NULL; agora fica. Escolher "Nenhum" de propósito continua limpando,
 * trocar por outro continua trocando, e os formulários de criação continuam
 * só com o que está ativo.
 *
 * Também o script scripts/manutencao-vinculos-perdidos.php (religa só a OS
 * com evidência inequívoca do equipamento de nascença; o resto vira lista,
 * só com ids) e a consulta sql/consultas/manutencao-vinculos-perdidos-producao.sql
 * (as mesmas OS, nas mesmas situações).
 *
 * Dados fictícios (prefixo u7v_, OS U7V-*, e-mails @example.com), apagados no
 * fim. Não usa o Redis. As sessões do PHP ficam numa pasta temporária do
 * teste, apagada no fim.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, type DefaultTreeAdapterTypes as T } from 'parse5';
import { criarBanco, type Banco } from '@unificar/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { ClientePhp, CONFIG_PHP, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'u7v_';
const SENHA = 'Senha@Forte1';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const OS = 'index.php?m=manutencao&page=service-orders';
const QR = 'index.php?m=manutencao&page=qr-locations';
const LIMPEZA = 'index.php?m=manutencao&page=cleaning&action=plans';
const MARCA_ROTINA = 'Gerado automaticamente pelo plano de manutenção #';

let banco: Banco;
let php: ServidorPhp;
let cliente: ClientePhp;
const u: Record<'gestor' | 'tecnico' | 'semPermissao' | 'desligado', number> = {
  gestor: 0,
  tecnico: 0,
  semPermissao: 0,
  desligado: 0,
};
const setor = { ativo: 0, inativo: 0 };
const eq = { ativo: 0, manutencao: 0, quebrado: 0, inativo: 0 };

// ------------------------------------------------------------------ banco
type Linha = Record<string, unknown>;
async function q(texto: string, params: unknown[] = []): Promise<Linha[]> {
  const [linhas] = await banco.pool.query(texto, params);
  return linhas as Linha[];
}
async function inserir(texto: string, params: unknown[]): Promise<number> {
  const [r] = await banco.pool.query(texto, params);
  return (r as { insertId: number }).insertId;
}
async function um(texto: string, params: unknown[] = []): Promise<unknown> {
  const [l] = await q(texto, params);
  return l ? Object.values(l)[0] : undefined;
}
const idOuNulo = (v: unknown) => (v === null || v === undefined ? null : Number(v));

let numeroOs = 0;
async function criarOs(o: {
  equipamento?: number | null;
  responsavel?: number | null;
  criador?: number | null;
  criadaEm?: string;
  tipo?: string;
  descricao?: string | null;
}): Promise<number> {
  numeroOs++;
  return inserir(
    `INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title,
                                     description, assigned_to, created_by, created_at)
     VALUES (1, ?, ?, ?, 'medium', 'open', ?, ?, ?, ?, ?)`,
    [
      o.equipamento ?? null,
      `U7V-${String(numeroOs).padStart(3, '0')}`,
      o.tipo ?? 'corrective',
      `${P}OS fictícia ${numeroOs}`,
      o.descricao ?? null,
      o.responsavel ?? null,
      o.criador === undefined ? u.gestor : o.criador,
      o.criadaEm ?? '2026-12-01 08:00:00',
    ],
  );
}
async function historico(os: number, acao: string, quando: string): Promise<void> {
  await q(
    `INSERT INTO man_os_history (os_id, user_id, user_name, action, details, created_at)
     VALUES (?, NULL, 'Sistema', ?, NULL, ?)`,
    [os, acao, quando],
  );
}
async function auditoria(o: {
  usuario: number | null;
  acao: string;
  entidade: string;
  id: number;
  quando: string;
}): Promise<void> {
  await q(
    `INSERT INTO audit_log (user_id, module, action, entity, entity_id, details, ip_address, created_at)
     VALUES (?, 'manutencao', ?, ?, ?, NULL, '127.0.0.1', ?)`,
    [o.usuario, o.acao, o.entidade, String(o.id), o.quando],
  );
}

async function limpar(): Promise<void> {
  const oss = (await q(`SELECT id FROM man_service_orders WHERE os_number LIKE 'U7V-%'`)).map((l) => l.id);
  const locais = (await q(`SELECT id FROM man_qr_locations WHERE name LIKE ?`, [`${P}%`])).map((l) => l.id);
  const listas = (await q(`SELECT id FROM man_cleaning_schedules WHERE title LIKE ?`, [`${P}%`])).map(
    (l) => l.id,
  );
  const equips = (await q(`SELECT id FROM man_equipment WHERE name LIKE ?`, [`${P}%`])).map((l) => l.id);
  const planos = (await q(`SELECT id FROM man_maintenance_plans WHERE title LIKE ?`, [`${P}%`])).map(
    (l) => l.id,
  );
  for (const [entidade, ids] of [
    ['service_orders', oss],
    ['qr_locations', locais],
    ['cleaning_schedules', listas],
    ['equipment', equips],
    ['maintenance_plans', planos],
  ] as const) {
    if (ids.length) {
      await q(`DELETE FROM audit_log WHERE module = 'manutencao' AND entity = ? AND entity_id IN (?)`, [
        entidade,
        ids.map(String),
      ]);
    }
  }
  if (listas.length) await q(`DELETE FROM man_cleaning_executions WHERE schedule_id IN (?)`, [listas]);
  await q(`DELETE FROM man_service_orders WHERE os_number LIKE 'U7V-%'`);
  await q(`DELETE FROM man_qr_locations WHERE name LIKE ?`, [`${P}%`]);
  await q(`DELETE FROM man_cleaning_schedules WHERE title LIKE ?`, [`${P}%`]);
  await q(`DELETE FROM man_maintenance_plans WHERE title LIKE ?`, [`${P}%`]);
  await q(`DELETE FROM man_equipment WHERE name LIKE ?`, [`${P}%`]);
  await q(`DELETE FROM man_sectors WHERE name LIKE ?`, [`${P}%`]);
}

// ------------------------------------------------------------------ formulário como o navegador envia
function elementos(
  raiz: T.ParentNode,
  filtro: (e: T.Element) => boolean,
  acc: T.Element[] = [],
): T.Element[] {
  for (const n of raiz.childNodes) {
    if ('tagName' in n) {
      if (filtro(n)) acc.push(n);
      elementos((n as Partial<T.Template>).content ?? n, filtro, acc);
    }
  }
  return acc;
}
const atributo = (e: T.Element, nome: string) => e.attrs.find((a) => a.name === nome)?.value;
function texto(e: T.ParentNode): string {
  let s = '';
  for (const n of e.childNodes) {
    if (n.nodeName === '#text') s += (n as T.TextNode).value;
    else if ('childNodes' in n) s += texto(n);
  }
  return s;
}

interface Opcao {
  valor: string;
  texto: string;
  escolhida: boolean;
}
interface Formulario {
  acao: string;
  campos: Record<string, string>;
  opcoes: Record<string, Opcao[]>;
}

/**
 * O formulário da página que tem os campos `marca` (ex.: action=edit, id=7),
 * com os valores que o navegador mandaria sem a pessoa mexer em nada: o
 * value de cada input (menos arquivo e botões), o texto das textareas e, de
 * cada select, a opção marcada (a última com selected; sem nenhuma, a
 * primeira).
 */
function formulario(html: string, marca: Record<string, string>): Formulario {
  for (const f of elementos(parse(html), (e) => e.tagName === 'form')) {
    const campos: Record<string, string> = {};
    const opcoes: Record<string, Opcao[]> = {};
    for (const c of elementos(f, (e) => ['input', 'select', 'textarea'].includes(e.tagName))) {
      const nome = atributo(c, 'name');
      if (!nome) continue;
      if (c.tagName === 'input') {
        const tipo = (atributo(c, 'type') ?? 'text').toLowerCase();
        if (['file', 'submit', 'button', 'reset', 'image'].includes(tipo)) continue;
        if ((tipo === 'checkbox' || tipo === 'radio') && atributo(c, 'checked') === undefined) continue;
        campos[nome] = atributo(c, 'value') ?? '';
      } else if (c.tagName === 'textarea') {
        campos[nome] = texto(c);
      } else {
        const ops = elementos(c, (e) => e.tagName === 'option').map((o) => ({
          valor: atributo(o, 'value') ?? texto(o),
          texto: texto(o).trim(),
          escolhida: atributo(o, 'selected') !== undefined,
        }));
        opcoes[nome] = ops;
        const escolhida = [...ops].reverse().find((o) => o.escolhida) ?? ops[0];
        if (escolhida) campos[nome] = escolhida.valor;
      }
    }
    if (Object.entries(marca).every(([k, v]) => campos[k] === v)) {
      delete campos._csrf_token; // o ClientePhp manda o da sessão
      return { acao: atributo(f, 'action') ?? '', campos, opcoes };
    }
  }
  throw new Error(`formulário ${JSON.stringify(marca)} não encontrado na página`);
}

/** O caminho relativo para onde o formulário vai (sem action: a própria página). */
function destino(f: Formulario, pagina: string): string {
  if (!f.acao) return pagina;
  const url = new URL(f.acao, `${php.url}/${pagina}`);
  return `${url.pathname.replace(/^\//, '')}${url.search}`;
}

/** Abre a página, lê o formulário e o envia como o navegador (com `mudar` aplicado por cima). */
async function enviar(
  pagina: string,
  marca: Record<string, string>,
  mudar: Record<string, string> = {},
): Promise<{ antes: Formulario; avisos: string[] }> {
  const tela = await cliente.get(pagina);
  expect(tela.status, tela.corpo.slice(0, 500)).toBe(200);
  const f = formulario(tela.corpo, marca);
  const r = await cliente.postar(destino(f, pagina), { ...f.campos, ...mudar });
  return { antes: f, avisos: r.avisos.map((a) => a.texto) };
}

const escolhida = (f: Formulario, campo: string) => f.opcoes[campo]!.find((o) => o.escolhida);
const valores = (f: Formulario, campo: string) => f.opcoes[campo]!.map((o) => o.valor);

// ------------------------------------------------------------------ preparo
beforeAll(async () => {
  banco = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: BANCO,
  });
  await limpar();
  await limparFixtures(banco.db, P);
  await q('DELETE FROM login_attempts');
  const hash = await gerarHashSenha(SENHA);
  const pessoa = (nome: string, extra: { admin?: boolean; ativo?: boolean } = {}) =>
    criarUsuario(banco.db, {
      username: `${P}${nome}`,
      hash,
      nome: `Pessoa Fictícia U7 ${nome}`,
      email: `${P}${nome}@example.com`,
      ...extra,
    });
  u.gestor = await pessoa('gestor', { admin: true });
  u.tecnico = await pessoa('tecnico');
  u.semPermissao = await pessoa('sem_permissao');
  u.desligado = await pessoa('desligado', { ativo: false });
  await conceder(banco.db, 'user', u.tecnico, 'manutencao', ['service_orders.view', 'service_orders.edit']);
  await conceder(banco.db, 'user', u.desligado, 'manutencao', ['service_orders.view', 'service_orders.edit']);

  setor.ativo = await inserir(`INSERT INTO man_sectors (hospital_id, name, status) VALUES (1, ?, 'active')`, [
    `${P}Setor em uso`,
  ]);
  setor.inativo = await inserir(
    `INSERT INTO man_sectors (hospital_id, name, status) VALUES (1, ?, 'inactive')`,
    [`${P}Setor desativado`],
  );
  for (const status of ['ativo', 'manutencao', 'quebrado', 'inativo'] as const) {
    const s = { ativo: 'active', manutencao: 'maintenance', quebrado: 'broken', inativo: 'inactive' }[status];
    eq[status] = await inserir(
      `INSERT INTO man_equipment (hospital_id, code, name, status) VALUES (1, ?, ?, ?)`,
      [`U7V-${status}`, `${P}Monitor ${status}`, s],
    );
  }

  php = await ServidorPhp.iniciar(BANCO, {}, { sessoesProprias: true });
  cliente = new ClientePhp(php.url);
  await cliente.entrar(`${P}gestor`, SENHA);
}, 60_000);

afterAll(async () => {
  await php?.parar();
  if (banco) {
    await limpar();
    await limparFixtures(banco.db, P);
    await banco.encerrar();
  }
});

// ------------------------------------------------------------------ OS
describe('OS: salvar sem mexer mantém o equipamento e o responsável que saíram da lista (U7)', () => {
  const casos = [
    {
      nome: 'equipamento em manutenção, responsável sem service_orders.edit',
      eq: 'manutencao',
      resp: 'semPermissao',
    },
    { nome: 'equipamento quebrado, responsável desligado', eq: 'quebrado', resp: 'desligado' },
    { nome: 'equipamento inativo, sem responsável', eq: 'inativo', resp: null },
  ] as const;

  for (const c of casos) {
    it(c.nome, async () => {
      const equipamento = eq[c.eq];
      const responsavel = c.resp ? u[c.resp] : null;
      const os = await criarOs({ equipamento, responsavel });
      const { antes, avisos } = await enviar(`${OS}&action=edit&id=${os}`, {
        action: 'edit',
        id: String(os),
      });
      expect(avisos).toContain('OS atualizada!');

      // o que importa: o vínculo continua (antes da correção, os dois viravam NULL)
      const [l] = await q('SELECT equipment_id, assigned_to FROM man_service_orders WHERE id = ?', [os]);
      expect({ equipamento: idOuNulo(l!.equipment_id), responsavel: idOuNulo(l!.assigned_to) }).toEqual({
        equipamento,
        responsavel,
      });

      // e a tela mostrava o valor atual, escolhido e marcado
      expect(escolhida(antes, 'equipment_id')).toEqual({
        valor: String(equipamento),
        texto: `U7V-${c.eq} - ${P}Monitor ${c.eq} (não está ativo)`,
        escolhida: true,
      });
      if (responsavel) {
        expect(escolhida(antes, 'assigned_to')).toEqual({
          valor: String(responsavel),
          texto: `Pessoa Fictícia U7 ${c.resp === 'semPermissao' ? 'sem_permissao' : 'desligado'} (não pode mais receber OS)`,
          escolhida: true,
        });
      } else {
        expect(escolhida(antes, 'assigned_to')).toBeUndefined(); // "Nenhum", a primeira
        expect(antes.campos.assigned_to).toBe('');
      }
      // o histórico registra a edição, como antes
      expect(
        await um(`SELECT COUNT(*) FROM man_os_history WHERE os_id = ? AND action = 'OS editada'`, [os]),
      ).toBe(1);
    });
  }

  it('escolher "Nenhum" de propósito continua apagando equipamento e responsável', async () => {
    const os = await criarOs({ equipamento: eq.manutencao, responsavel: u.semPermissao });
    const { avisos } = await enviar(
      `${OS}&action=edit&id=${os}`,
      { action: 'edit', id: String(os) },
      { equipment_id: '', assigned_to: '' },
    );
    expect(avisos).toContain('OS atualizada!');
    const [l] = await q('SELECT equipment_id, assigned_to FROM man_service_orders WHERE id = ?', [os]);
    expect([l!.equipment_id, l!.assigned_to]).toEqual([null, null]);
  });

  it('trocar por um equipamento ativo e um responsável que pode receber OS continua trocando', async () => {
    const os = await criarOs({ equipamento: eq.quebrado, responsavel: u.desligado });
    await enviar(
      `${OS}&action=edit&id=${os}`,
      { action: 'edit', id: String(os) },
      { equipment_id: String(eq.ativo), assigned_to: String(u.tecnico) },
    );
    const [l] = await q('SELECT equipment_id, assigned_to FROM man_service_orders WHERE id = ?', [os]);
    expect([idOuNulo(l!.equipment_id), idOuNulo(l!.assigned_to)]).toEqual([eq.ativo, u.tecnico]);
  });

  it('as listas continuam só com o que está ativo: na OS de outro equipamento e na criação de OS', async () => {
    const os = await criarOs({ equipamento: eq.ativo, responsavel: u.tecnico });
    const edicao = formulario((await cliente.get(`${OS}&action=edit&id=${os}`)).corpo, {
      action: 'edit',
      id: String(os),
    });
    const foraDeUso = [eq.manutencao, eq.quebrado, eq.inativo].map(String);
    const semAcesso = [u.semPermissao, u.desligado].map(String);
    for (const v of foraDeUso) expect(valores(edicao, 'equipment_id')).not.toContain(v);
    for (const v of semAcesso) expect(valores(edicao, 'assigned_to')).not.toContain(v);
    expect(escolhida(edicao, 'equipment_id')?.texto).toBe(`U7V-ativo - ${P}Monitor ativo`);
    expect(escolhida(edicao, 'assigned_to')?.valor).toBe(String(u.tecnico));
    expect(valores(edicao, 'assigned_to')).toContain(String(u.tecnico));

    const criacao = formulario((await cliente.get(OS)).corpo, { action: 'add' });
    expect(valores(criacao, 'equipment_id')).toContain(String(eq.ativo));
    for (const v of foraDeUso) expect(valores(criacao, 'equipment_id')).not.toContain(v);
    for (const v of semAcesso) expect(valores(criacao, 'assigned_to')).not.toContain(v);
  });
});

// ------------------------------------------------------------------ locais QR
describe('Local QR: salvar sem mexer mantém o setor inativo (U7)', () => {
  const local = async (nome: string, setorId: number | null) =>
    inserir(`INSERT INTO man_qr_locations (hospital_id, sector_id, name, token) VALUES (1, ?, ?, ?)`, [
      setorId,
      `${P}${nome}`,
      `u7v${nome}${Date.now()}`.slice(0, 60),
    ]);

  it('o setor inativo continua, e a janela de edição o mostra escolhido e marcado', async () => {
    const id = await local('Quarto fictício', setor.inativo);
    const { antes, avisos } = await enviar(QR, { action: 'edit', id: String(id) });
    expect(avisos).toContain('Local atualizado!');
    expect(idOuNulo(await um('SELECT sector_id FROM man_qr_locations WHERE id = ?', [id]))).toBe(
      setor.inativo,
    );
    expect(escolhida(antes, 'sector_id')).toEqual({
      valor: String(setor.inativo),
      texto: `${P}Setor desativado (inativo)`,
      escolhida: true,
    });
  });

  it('escolher "Nenhum" de propósito continua apagando o setor; o setor ativo continua normal', async () => {
    const id = await local('Banheiro fictício', setor.inativo);
    await enviar(QR, { action: 'edit', id: String(id) }, { sector_id: '0' });
    expect(await um('SELECT sector_id FROM man_qr_locations WHERE id = ?', [id])).toBeNull();

    const outro = await local('Corredor fictício', setor.ativo);
    const { antes } = await enviar(QR, { action: 'edit', id: String(outro) });
    expect(idOuNulo(await um('SELECT sector_id FROM man_qr_locations WHERE id = ?', [outro]))).toBe(
      setor.ativo,
    );
    expect(escolhida(antes, 'sector_id')?.texto).toBe(`${P}Setor em uso`);
    expect(valores(antes, 'sector_id')).not.toContain(String(setor.inativo));
  });

  it('o novo local continua só com os setores ativos', async () => {
    const criacao = formulario((await cliente.get(QR)).corpo, { action: 'add' });
    expect(valores(criacao, 'sector_id')).toContain(String(setor.ativo));
    expect(valores(criacao, 'sector_id')).not.toContain(String(setor.inativo));
  });
});

// ------------------------------------------------------------------ checklists de limpeza
describe('Checklist de limpeza: salvar sem mexer mantém o setor inativo (U7)', () => {
  const checklist = async (titulo: string, setorId: number | null) =>
    inserir(
      `INSERT INTO man_cleaning_schedules (hospital_id, sector_id, title, type, frequency, checklist_items, status)
       VALUES (1, ?, ?, 'concurrent', 'daily', ?, 'active')`,
      [setorId, `${P}${titulo}`, JSON.stringify(['Item fictício 1', 'Item fictício 2'])],
    );

  it('o setor inativo continua, e a janela de edição o mostra escolhido e marcado', async () => {
    const id = await checklist('Limpeza concorrente fictícia', setor.inativo);
    const { antes, avisos } = await enviar(LIMPEZA, { action: 'plan_edit', id: String(id) });
    expect(avisos).toContain('Checklist atualizado.');
    expect(idOuNulo(await um('SELECT sector_id FROM man_cleaning_schedules WHERE id = ?', [id]))).toBe(
      setor.inativo,
    );
    expect(escolhida(antes, 'sector_id')).toEqual({
      valor: String(setor.inativo),
      texto: `${P}Setor desativado (inativo)`,
      escolhida: true,
    });
    // os itens voltam iguais (o formulário foi enviado como veio)
    expect(
      JSON.parse(String(await um('SELECT checklist_items FROM man_cleaning_schedules WHERE id = ?', [id]))),
    ).toEqual(['Item fictício 1', 'Item fictício 2']);
  });

  it('escolher "Qualquer" de propósito continua apagando o setor', async () => {
    const id = await checklist('Limpeza terminal fictícia', setor.inativo);
    await enviar(LIMPEZA, { action: 'plan_edit', id: String(id) }, { sector_id: '0' });
    expect(await um('SELECT sector_id FROM man_cleaning_schedules WHERE id = ?', [id])).toBeNull();
  });

  it('o novo checklist continua só com os setores ativos', async () => {
    const criacao = formulario((await cliente.get(LIMPEZA)).corpo, { action: 'plan_add' });
    expect(valores(criacao, 'sector_id')).toContain(String(setor.ativo));
    expect(valores(criacao, 'sector_id')).not.toContain(String(setor.inativo));
  });
});

// ------------------------------------------------------------------ recuperação
describe('Recuperação: script e consulta de produção (U7)', () => {
  /** Ids do cenário: como a edição antiga deixou o banco. */
  const r = {
    planoManut: 0,
    planoAtivo: 0,
    planoQuebrado: 0,
    planoInativo: 0,
    rotinaOk: 0,
    rotinaAtivo: 0,
    rotinaDuas: 0,
    rotinaMexido: 0,
    rotinaCopiada: 0,
    executar: 0,
    ambigua1: 0,
    ambigua2: 0,
    tela: 0,
    qrUma: 0,
    qrDuas: 0,
    semResp: 0,
    localEditado: 0,
    localNunca: 0,
    listaEditada: 0,
    listaNunca: 0,
  };

  function script(...args: string[]): { codigo: number; saida: string } {
    try {
      const saida = execFileSync(
        process.env.PHP_BIN ?? 'php',
        [join(RAIZ, 'scripts/manutencao-vinculos-perdidos.php'), ...args],
        {
          cwd: RAIZ,
          encoding: 'utf8',
          env: { ...process.env, UNIFICAR_DB_NAME: BANCO, UNIFICAR_CONFIG: CONFIG_PHP },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      return { codigo: 0, saida };
    } catch (e) {
      const err = e as { status: number; stdout: string; stderr: string };
      return { codigo: err.status, saida: `${err.stdout}${err.stderr}` };
    }
  }
  /** Os comandos da consulta de produção, um a um (sem os comentários). */
  function comandosSql(): string[] {
    return readFileSync(join(RAIZ, 'sql/consultas/manutencao-vinculos-perdidos-producao.sql'), 'utf8')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((c) => c.trim())
      .filter((c) => c !== '' && !/^SET NAMES/i.test(c));
  }
  async function situacoes(): Promise<
    Map<number, { situacao: string; sugerido: number | null; pista: unknown }>
  > {
    const linhas = await q(comandosSql()[1]!);
    return new Map(
      linhas.map((l) => [
        Number(l.os_id),
        { situacao: String(l.situacao), sugerido: idOuNulo(l.equipamento_sugerido), pista: l.pista },
      ]),
    );
  }
  const numero = async (os: number) =>
    String(await um('SELECT os_number FROM man_service_orders WHERE id = ?', [os]));
  const equipamentoDa = async (os: number) =>
    idOuNulo(await um('SELECT equipment_id FROM man_service_orders WHERE id = ?', [os]));

  beforeAll(async () => {
    const plano = (nome: string, equipamento: number) =>
      inserir(
        `INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, status)
         VALUES (1, ?, ?, 'monthly', '2027-01-10', 'active')`,
        [equipamento, `${P}Plano ${nome}`],
      );
    const rotina = async (
      planoId: number,
      edicoes: string[],
      descricaoDoPlano = 'Descrição fictícia do plano',
    ) => {
      const os = await criarOs({
        criador: null,
        tipo: 'preventive',
        criadaEm: '2026-12-01 06:00:00',
        // como a rotina diária monta: a descrição livre do plano e, no fim, a marca
        descricao: `${descricaoDoPlano}\n${MARCA_ROTINA}${planoId}`,
      });
      for (const quando of edicoes) await historico(os, 'OS editada', quando);
      return os;
    };
    r.planoManut = await plano('manutencao', eq.manutencao);
    r.planoAtivo = await plano('ativo', eq.ativo);
    r.planoQuebrado = await plano('quebrado', eq.quebrado);
    r.planoInativo = await plano('inativo', eq.inativo);

    // rotina, editada uma vez, equipamento em manutenção e sem mudança depois: religável
    r.rotinaOk = await rotina(r.planoManut, ['2026-12-10 10:00:00']);
    // rotina, mas o equipamento está ativo hoje: sugerido
    r.rotinaAtivo = await rotina(r.planoAtivo, ['2026-12-10 10:00:00']);
    // rotina, editada duas vezes: sugerido
    r.rotinaDuas = await rotina(r.planoManut, ['2026-12-10 10:00:00', '2026-12-11 10:00:00']);
    // rotina, mas o equipamento foi editado depois da edição da OS: sugerido
    r.rotinaMexido = await rotina(r.planoQuebrado, ['2026-12-10 10:00:00']);
    await auditoria({
      usuario: u.gestor,
      acao: 'update',
      entidade: 'equipment',
      id: eq.quebrado,
      quando: '2026-12-11 09:00:00',
    });
    // Ajuste da verificação (U7-V1-01): a descrição do plano traz a marca de OUTRO plano (copiada
    // de uma OS antiga). A marca verdadeira é a última; com duas marcas, só sugestão. Antes, a
    // primeira marca religava a OS ao equipamento do plano errado (o "em manutenção").
    r.rotinaCopiada = await rotina(
      r.planoInativo,
      ['2026-12-10 10:00:00'],
      `Mesmo roteiro da OS antiga (${MARCA_ROTINA}${r.planoManut})`,
    );

    // botão Executar: a auditoria do plano um segundo depois da OS, pela mesma pessoa: religável
    r.executar = await criarOs({ criador: u.gestor, tipo: 'preventive', criadaEm: '2026-12-05 14:30:00' });
    await auditoria({
      usuario: u.gestor,
      acao: 'execute',
      entidade: 'maintenance_plans',
      id: r.planoInativo,
      quando: '2026-12-05 14:30:01',
    });
    await historico(r.executar, 'OS editada', '2026-12-12 08:00:00');
    // duas OS da mesma pessoa no mesmo instante e uma auditoria só: ambíguo, sem pista
    r.ambigua1 = await criarOs({ criador: u.tecnico, tipo: 'preventive', criadaEm: '2026-12-06 09:00:00' });
    r.ambigua2 = await criarOs({ criador: u.tecnico, tipo: 'preventive', criadaEm: '2026-12-06 09:00:00' });
    await auditoria({
      usuario: u.tecnico,
      acao: 'execute',
      entidade: 'maintenance_plans',
      id: r.planoInativo,
      quando: '2026-12-06 09:00:00',
    });
    await historico(r.ambigua1, 'OS editada', '2026-12-12 08:00:00');
    await historico(r.ambigua2, 'OS editada', '2026-12-12 08:00:00');

    // aberta na tela e editada: sem pista (equipamento) e candidata a responsável perdido
    r.tela = await criarOs({ criadaEm: '2026-12-02 08:00:00' });
    await historico(r.tela, 'OS criada', '2026-12-02 08:00:00');
    await historico(r.tela, 'OS editada', '2026-12-03 08:00:00');
    // nascida no QR e editada uma vez: nasceu sem equipamento, fica de fora
    r.qrUma = await criarOs({ criador: null });
    await historico(r.qrUma, 'Criacao via QR Code', '2026-12-02 08:00:00');
    await historico(r.qrUma, 'OS editada', '2026-12-03 08:00:00');
    // nascida no QR e editada duas vezes: sem pista
    r.qrDuas = await criarOs({ criador: null });
    await historico(r.qrDuas, 'Solicitacao de limpeza via QR', '2026-12-02 08:00:00');
    await historico(r.qrDuas, 'OS editada', '2026-12-03 08:00:00');
    await historico(r.qrDuas, 'OS editada', '2026-12-04 08:00:00');
    // com equipamento, sem responsável, editada duas vezes: só na lista do responsável
    r.semResp = await criarOs({ equipamento: eq.ativo, criador: null });
    await historico(r.semResp, 'OS editada', '2026-12-03 08:00:00');
    await historico(r.semResp, 'OS editada', '2026-12-04 08:00:00');

    // local QR e checklist sem setor: editados (listados) e nunca editados (fora)
    const local = (nome: string) =>
      inserir(`INSERT INTO man_qr_locations (hospital_id, sector_id, name, token) VALUES (1, NULL, ?, ?)`, [
        `${P}${nome}`,
        `u7vrec${nome}${Date.now()}`.slice(0, 60),
      ]);
    r.localEditado = await local('Sala editada');
    r.localNunca = await local('Sala nunca editada');
    await auditoria({
      usuario: u.gestor,
      acao: 'update',
      entidade: 'qr_locations',
      id: r.localEditado,
      quando: '2026-12-07 10:00:00',
    });
    const checklist = (nome: string) =>
      inserir(
        `INSERT INTO man_cleaning_schedules (hospital_id, sector_id, title, checklist_items) VALUES (1, NULL, ?, '["Item"]')`,
        [`${P}${nome}`],
      );
    r.listaEditada = await checklist('Checklist editado');
    r.listaNunca = await checklist('Checklist nunca editado');
    await auditoria({
      usuario: u.gestor,
      acao: 'update',
      entidade: 'cleaning_schedules',
      id: r.listaEditada,
      quando: '2026-12-07 10:00:00',
    });
    for (const s of [setor.inativo, setor.inativo, null]) {
      await q(
        `INSERT INTO man_cleaning_executions (hospital_id, schedule_id, sector_id, executed_by_name) VALUES (1, ?, ?, 'Equipe fictícia')`,
        [r.listaEditada, s],
      );
    }
  });

  it('sem --aplicar: lista ids e contagens em cada situação, sem nome nem título, e não grava nada', async () => {
    const antes = await q(
      `SELECT id, equipment_id FROM man_service_orders WHERE os_number LIKE 'U7V-%' ORDER BY id`,
    );
    const s = script();
    expect(s.codigo, s.saida).toBe(0);

    expect(s.saida).toContain(
      `os ${r.rotinaOk} (${await numero(r.rotinaOk)}): equipamento ${eq.manutencao} (plano ${r.planoManut}, pista: rotina)`,
    );
    expect(s.saida).toContain(
      `os ${r.executar} (${await numero(r.executar)}): equipamento ${eq.inativo} (plano ${r.planoInativo}, pista: executar)`,
    );
    expect(s.saida).toContain(
      `os ${r.rotinaAtivo} (${await numero(r.rotinaAtivo)}): equipamento sugerido ${eq.ativo} (plano ${r.planoAtivo}) — equipamento ativo hoje`,
    );
    expect(s.saida).toContain(
      `os ${r.rotinaDuas} (${await numero(r.rotinaDuas)}): equipamento sugerido ${eq.manutencao} (plano ${r.planoManut}) — editada 2 vezes`,
    );
    expect(s.saida).toContain(
      `os ${r.rotinaMexido} (${await numero(r.rotinaMexido)}): equipamento sugerido ${eq.quebrado} (plano ${r.planoQuebrado}) — equipamento alterado depois da edição`,
    );
    expect(s.saida).toContain(
      `os ${r.rotinaCopiada} (${await numero(r.rotinaCopiada)}): equipamento sugerido ${eq.inativo} (plano ${r.planoInativo}) — descrição com 2 marcas de plano (vale a última)`,
    );
    expect(s.saida).not.toContain(
      `os ${r.rotinaCopiada} (${await numero(r.rotinaCopiada)}): equipamento ${eq.manutencao}`,
    );
    /** Os itens "id (número)" de uma linha "os: ..." da saída. */
    const lista = (re: RegExp) => (re.exec(s.saida)?.[1] ?? '').split(', ');
    const semPista = lista(/sem pista no banco, para conferir à mão: \d+\n {4}os: (.*)\n/);
    for (const os of [r.tela, r.qrDuas, r.ambigua1, r.ambigua2]) {
      expect(semPista).toContain(`${os} (${await numero(os)})`);
    }
    expect(s.saida).not.toContain(await numero(r.qrUma));
    const semResp = lista(
      /OS sem responsável que podem tê-lo perdido \(conferir à mão\): \d+\n {4}os: (.*)\n/,
    );
    expect(semResp).toContain(`${r.tela} (${await numero(r.tela)})`);
    expect(semResp).toContain(`${r.semResp} (${await numero(r.semResp)})`);
    expect(semResp).not.toContain(`${r.rotinaOk} (${await numero(r.rotinaOk)})`);
    expect(/locais: (.*)\n/.exec(s.saida)?.[1]?.split(', ')).toContain(String(r.localEditado));
    expect(/locais: (.*)\n/.exec(s.saida)?.[1]?.split(', ')).not.toContain(String(r.localNunca));
    expect(s.saida).toContain(`checklist ${r.listaEditada}: setores nas execuções: ${setor.inativo}\n`);
    expect(s.saida).not.toContain(`checklist ${r.listaNunca}:`);
    // LGPD: só ids, números de OS e contagens
    expect(s.saida).not.toContain(P);
    expect(s.saida).not.toContain('Fictícia');
    expect(s.saida).toContain('Nada foi gravado');

    expect(
      await q(`SELECT id, equipment_id FROM man_service_orders WHERE os_number LIKE 'U7V-%' ORDER BY id`),
    ).toEqual(antes);
  });

  it('a consulta de produção dá as mesmas OS nas mesmas situações', async () => {
    const m = await situacoes();
    expect(m.get(r.rotinaOk)).toEqual({ situacao: 'religavel', sugerido: eq.manutencao, pista: 'rotina' });
    expect(m.get(r.executar)).toEqual({ situacao: 'religavel', sugerido: eq.inativo, pista: 'executar' });
    for (const [os, sug] of [
      [r.rotinaAtivo, eq.ativo],
      [r.rotinaDuas, eq.manutencao],
      [r.rotinaMexido, eq.quebrado],
      [r.rotinaCopiada, eq.inativo],
    ] as const) {
      expect(m.get(os)).toEqual({
        situacao: 'conferir: equipamento sugerido',
        sugerido: sug,
        pista: 'rotina',
      });
    }
    for (const os of [r.tela, r.qrDuas, r.ambigua1, r.ambigua2]) {
      expect(m.get(os)?.situacao).toBe('conferir: sem pista');
    }
    expect(m.has(r.qrUma)).toBe(false);
    expect(m.has(r.semResp)).toBe(false);
    // os blocos 1, 3, 4 e 5 rodam e trazem o cenário
    const [resumo] = await q(comandosSql()[0]!);
    expect(Number(resumo!.os_sem_equipamento_editadas)).toBeGreaterThanOrEqual(9);
    const resp = (await q(comandosSql()[2]!)).map((l) => Number(l.os_id));
    expect(resp).toEqual(expect.arrayContaining([r.tela, r.semResp]));
    expect((await q(comandosSql()[3]!)).map((l) => Number(l.local_id))).toContain(r.localEditado);
    const listas = await q(comandosSql()[4]!);
    expect(listas.find((l) => Number(l.checklist_id) === r.listaEditada)?.setores_nas_execucoes).toBe(
      String(setor.inativo),
    );
  });

  it('--aplicar: religa só as inequívocas, com histórico e auditoria só de ids; rodar de novo não muda nada', async () => {
    const desde = Number(await um('SELECT COALESCE(MAX(id), 0) FROM audit_log'));
    const s = script('--aplicar');
    expect(s.codigo, s.saida).toBe(0);
    expect(s.saida).toContain('Religadas: 2 OS');
    expect(s.saida).not.toContain(P);

    expect(await equipamentoDa(r.rotinaOk)).toBe(eq.manutencao);
    expect(await equipamentoDa(r.executar)).toBe(eq.inativo);
    for (const os of [
      r.rotinaAtivo,
      r.rotinaDuas,
      r.rotinaMexido,
      r.rotinaCopiada,
      r.tela,
      r.qrDuas,
      r.qrUma,
      r.ambigua1,
      r.ambigua2,
    ]) {
      expect(await equipamentoDa(os)).toBeNull();
    }

    const aud = await q(
      `SELECT entity_id, details FROM audit_log WHERE id > ? AND action = 'relink_equipment' ORDER BY entity_id + 0`,
      [desde],
    );
    expect(aud.map((l) => Number(l.entity_id)).sort((a, b) => a - b)).toEqual(
      [r.rotinaOk, r.executar].sort((a, b) => a - b),
    );
    for (const l of aud) {
      const d = JSON.parse(String(l.details)) as Record<string, unknown>;
      expect(Object.keys(d).sort()).toEqual(['correcao', 'equipment_id', 'pista', 'plano_id']);
      expect(typeof d.equipment_id).toBe('number');
      expect(typeof d.plano_id).toBe('number');
    }
    expect(
      await q(
        `SELECT details FROM man_os_history WHERE os_id = ? AND action = 'Equipamento religado (correção U7)'`,
        [r.rotinaOk],
      ),
    ).toEqual([{ details: `Equipamento #${eq.manutencao} (plano #${r.planoManut}, pista: rotina)` }]);

    // a consulta já não lista as religadas; o script não acha mais nada para religar
    const m = await situacoes();
    expect(m.has(r.rotinaOk)).toBe(false);
    expect(m.has(r.executar)).toBe(false);
    const de = script('--aplicar');
    expect(de.codigo, de.saida).toBe(0);
    expect(de.saida).toContain('religáveis (evidência inequívoca): 0');
    expect(de.saida).toContain('Nada a religar automaticamente.');
  });

  it('banco errado: diz o motivo e sai com erro, sem gravar', () => {
    const s = (() => {
      try {
        execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/manutencao-vinculos-perdidos.php')], {
          cwd: RAIZ,
          encoding: 'utf8',
          env: {
            ...process.env,
            UNIFICAR_DB_NAME: 'unificar_u7_banco_que_nao_existe',
            UNIFICAR_CONFIG: CONFIG_PHP,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        return { codigo: 0, saida: '' };
      } catch (e) {
        const err = e as { status: number; stdout: string; stderr: string };
        return { codigo: err.status, saida: `${err.stdout}${err.stderr}` };
      }
    })();
    expect(s.codigo).toBe(1);
    expect(s.saida).toContain('Nada foi gravado.');
  });
});
