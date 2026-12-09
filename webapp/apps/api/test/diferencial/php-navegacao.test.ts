/**
 * Regressões da navegação com Playwright no ambiente de testes (09/12/2026),
 * nas telas que ainda não têm porte (o PHP de verdade, php -S): links que
 * a pessoa vê e que levam a "Acesso negado", e um arquivo do CDN que não
 * existe.
 *
 *  - Documentos, Dashboard: os cartões "Indicadores" e "Ações abertas", o
 *    link dos planos de ação e os nomes dos indicadores fora da meta eram
 *    links para telas que exigem indicators.view / actions.view — quem só
 *    tem o Dashboard (todo funcionário com o acesso padrão) caía em 403;
 *  - RH: a entrada do módulo (o "RH" do menu de cima) dava 403 a quem tem
 *    permissões do RH mas não o Dashboard nem a Minha Área (CCIH com as
 *    vacinas, enfermagem com escalas e agenda) — agora vai para a primeira
 *    tela do menu lateral que a pessoa pode abrir;
 *  - RH, ficha do funcionário: o botão "Usuário na administração central"
 *    aparecia para quem tem employee_access.manage, mas a tela de usuários
 *    é só do administrador global (403);
 *  - RH, Agenda: o <link> para fullcalendar@6.1.11/index.global.min.css —
 *    arquivo que não existe no pacote (a versão 6 põe o CSS pelo JS), um
 *    404 a cada abertura da agenda;
 *  - RH, Departamentos: nome que já existe (a coluna é UNIQUE) dava "Erro
 *    interno" (exceção não tratada) ao criar e ao editar;
 *  - Manutenção, Estoque: excluir peça já usada em OS apagava as
 *    movimentações do estoque e só então falhava na peça (chave estrangeira
 *    das OS), com "Tente novamente" — a peça ficava sem o histórico;
 *  - Meu espaço, Notas: salvar uma nota sem nenhuma cor marcada (cor antiga
 *    fora da paleta) deixava "Undefined array key" no php_errors.log.
 *
 * O PHP roda com a pasta de dados numa pasta temporária, e o último teste
 * confere que nada do que se fez aqui deixou linha no php_errors.log.
 *
 * Dados fictícios (prefixo dnav_, CPFs 000.000.094-90 e 000.000.095-71),
 * apagados no fim.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dnav_';
const SENHA = 'Senha@Forte1';
const CPF = '00000009490';
const CPF_MINHA = '00000009571';
let amb: AmbienteTeste;
let php: ServidorPhp;
let hash: string;
let pastaDados: string;

/** O php_errors.log da pasta de dados temporária deste arquivo. */
function logPhp(): string {
  const f = join(pastaDados, 'logs', 'php_errors.log');
  return existsSync(f) ? readFileSync(f, 'utf8') : '';
}
const textos = (r: { avisos: { tipo: string; texto: string }[] }) =>
  r.avisos.map((a) => `${a.tipo}: ${a.texto}`);
async function idDe(nome: string): Promise<number> {
  const [{ id }] = (await consulta(sql`SELECT id FROM users WHERE username = ${`${P}${nome}`}`)) as [
    { id: number },
  ];
  return id;
}

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}

/**
 * Cria a pessoa com só estas permissões e devolve o cliente já logado no PHP.
 * `funcionario`: vincula a conta a um funcionário fictício com este CPF.
 */
async function pessoa(
  nome: string,
  grants: Record<string, string[]>,
  { admin = false, funcionario }: { admin?: boolean; funcionario?: string } = {},
): Promise<ClientePhp> {
  const id = await criarUsuario(amb.deps.banco.db, { username: `${P}${nome}`, hash, admin });
  for (const [modulo, chaves] of Object.entries(grants))
    await conceder(amb.deps.banco.db, 'user', id, modulo, chaves);
  if (funcionario) await vincular(funcionario, id);
  const c = new ClientePhp(php.url);
  await c.entrar(`${P}${nome}`, SENHA);
  return c;
}

/** Funcionário fictício com este CPF (criado se faltar), vinculado à conta. Devolve o id do funcionário. */
async function vincular(cpf: string, conta: number): Promise<number> {
  await consulta(sql`INSERT IGNORE INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
    VALUES (${`${P}Funcionario ${cpf.slice(-4)}`}, ${cpf}, '1990-05-17', 'O', '2026-12-01', 'ativo')`);
  const [{ id }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${cpf}`)) as [{ id: number }];
  await consulta(sql`INSERT INTO rh_user_profile (user_id, employee_id) VALUES (${conta}, ${id})`);
  return id;
}

/** Os href de uma página (com &amp; desfeito). */
const hrefs = (html: string) =>
  [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!.replace(/&amp;/g, '&'));

async function limparRh(): Promise<void> {
  for (const cpf of [CPF, CPF_MINHA]) {
    await consulta(
      sql`DELETE p FROM rh_user_profile p JOIN rh_employees e ON e.id = p.employee_id WHERE e.cpf = ${cpf}`,
    );
    await consulta(sql`DELETE FROM rh_employees WHERE cpf = ${cpf}`);
  }
  await consulta(sql`DELETE FROM rh_departments WHERE name LIKE ${`${P}%`}`);
  await consulta(
    sql`DELETE op FROM man_os_parts op JOIN man_parts p ON p.id = op.part_id WHERE p.name LIKE ${`${P}%`}`,
  );
  await consulta(sql`DELETE FROM man_service_orders WHERE os_number LIKE ${`${P}%`}`);
  await consulta(sql`DELETE FROM man_parts WHERE name LIKE ${`${P}%`}`);
  await consulta(
    sql`DELETE n FROM meu_notas n JOIN users u ON u.id = n.user_id WHERE u.username LIKE ${`${P}%`}`,
  );
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limparRh();
  [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]) as [string];
  // O config.php dos outros testes, com a pasta de dados (e o php_errors.log) numa pasta temporária.
  pastaDados = mkdtempSync(join(tmpdir(), 'unificar-navegacao-'));
  mkdirSync(join(pastaDados, 'logs'));
  mkdirSync(join(pastaDados, 'cache'));
  writeFileSync(
    join(pastaDados, 'config.php'),
    `<?php
$c = require ${JSON.stringify(join(RAIZ, 'config/config.php'))};
$c['paths']['storage'] = ${JSON.stringify(pastaDados)};
return $c;
`,
  );
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', {
    UNIFICAR_CONFIG: join(pastaDados, 'config.php'),
  });
});

afterAll(async () => {
  await php?.parar();
  if (pastaDados) rmSync(pastaDados, { recursive: true, force: true });
  if (amb) {
    await limparRh();
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('Documentos, Dashboard: só é link o que a pessoa pode abrir', () => {
  it('quem só tem o Dashboard e os documentos não recebe links para indicadores nem planos de ação', async () => {
    const c = await pessoa('colab', {
      documentos: ['dashboard.view', 'documents.view', 'documents.acknowledge'],
    });
    const r = await c.get('index.php?m=documentos&url=dashboard');
    expect(r.status).toBe(200);
    expect(r.corpo).toContain('Indicadores');
    const proibidos = hrefs(r.corpo).filter((h) => /[?&]url=indicators/.test(h));
    expect(proibidos).toEqual([]);
    // e cada link de documentos que sobrou abre
    for (const h of hrefs(r.corpo)
      .filter((x) => /[?&]m=documentos&url=documents/.test(x))
      .slice(0, 3)) {
      const destino = await c.get(h.replace(/^https?:\/\/[^/]+\//, ''));
      expect(destino.status, h).toBe(200);
    }
  });

  it('quem tem indicadores e planos de ação continua com os dois links, e eles abrem', async () => {
    const c = await pessoa('gestor', {
      documentos: ['dashboard.view', 'documents.view', 'indicators.view', 'actions.view'],
    });
    const r = await c.get('index.php?m=documentos&url=dashboard');
    const links = hrefs(r.corpo).filter((h) => /[?&]url=indicators/.test(h));
    expect(links.some((h) => /url=indicators$/.test(h))).toBe(true);
    expect(links.some((h) => /url=indicators(%2F|\/)actions$/.test(h))).toBe(true);
    for (const h of links) expect((await c.get(h.replace(/^https?:\/\/[^/]+\//, ''))).status, h).toBe(200);
  });
});

describe('RH: a entrada do módulo leva à primeira tela que a pessoa pode abrir', () => {
  it('vacinas e funcionários (CCIH) → Funcionários, sem 403', async () => {
    const c = await pessoa('ccih', {
      rh: ['employees.view', 'vaccines.view', 'vaccines.edit', 'certificates.view'],
    });
    const r = await c.get('index.php?m=rh');
    expect(r.status).toBe(200);
    expect(r.destino).toMatch(/[?&]page=employees/);
  });

  it('só vacinas → Vacinas', async () => {
    const c = await pessoa('vacinas', { rh: ['vaccines.view'] });
    const r = await c.get('index.php?m=rh');
    expect(r.status).toBe(200);
    expect(r.destino).toMatch(/[?&]page=vaccines/);
  });

  it('escalas e agenda (enfermagem) → Escalas', async () => {
    const c = await pessoa('escalas', { rh: ['shifts.view', 'schedules.view'] });
    const r = await c.get('index.php?m=rh');
    expect(r.status).toBe(200);
    expect(r.destino).toMatch(/[?&]page=shifts/);
  });

  it('continua como era: Minha Área → my; Dashboard → o próprio Dashboard, sem redirecionar', async () => {
    const meu = await pessoa('minha', { rh: ['my.view', 'vaccines.view'] }, { funcionario: CPF_MINHA });
    const r1 = await meu.get('index.php?m=rh');
    expect(r1.status).toBe(200);
    expect(r1.destino).toMatch(/[?&]page=my/);
    const dash = await pessoa('dash', { rh: ['dashboard.view', 'employees.view'] });
    const r2 = await dash.get('index.php?m=rh');
    expect(r2.status).toBe(200);
    expect(r2.destino).toBeNull();
  });

  it('page=dashboard pedida de propósito sem a permissão continua 403', async () => {
    const c = await pessoa('semdash', { rh: ['vaccines.view'] });
    expect((await c.get('index.php?m=rh&page=dashboard')).status).toBe(403);
  });
});

describe('RH, ficha do funcionário: botão da administração central só para quem abre a tela', () => {
  it('RH sem ser administrador global não vê o link (a tela de usuários daria 403); o administrador vê', async () => {
    const conta = await criarUsuario(amb.deps.banco.db, { username: `${P}conta_func`, hash });
    const emp = await vincular(CPF, conta);

    const rh = await pessoa('rh', {
      rh: ['employees.view', 'employees.edit', 'employee_access.view', 'employee_access.manage'],
    });
    const ficha = await rh.get(`index.php?m=rh&page=employees&action=show&id=${emp}`);
    expect(ficha.status).toBe(200);
    expect(ficha.corpo).toContain('Acesso ao sistema');
    expect(hrefs(ficha.corpo).filter((h) => /a=user_form/.test(h))).toEqual([]);
    expect((await rh.get(`index.php?m=admin&a=user_form&id=${conta}`)).status).toBe(403);

    const admin = await pessoa('admin', {}, { admin: true });
    const fichaAdmin = await admin.get(`index.php?m=rh&page=employees&action=show&id=${emp}`);
    const link = hrefs(fichaAdmin.corpo).find((h) => /a=user_form&id=/.test(h));
    expect(link).toBeDefined();
    expect((await admin.get(link!.replace(/^https?:\/\/[^/]+\//, ''))).status).toBe(200);
  });
});

describe('RH, Agenda: nenhum arquivo do CDN que não existe', () => {
  it('a agenda carrega o FullCalendar 6 só pelo JS (o CSS vem dentro dele)', async () => {
    const c = await pessoa('agenda', { rh: ['schedules.view'] });
    const r = await c.get('index.php?m=rh&page=schedules');
    expect(r.status).toBe(200);
    expect(r.corpo).toContain('fullcalendar@6.1.11/index.global.min.js');
    expect(r.corpo).not.toMatch(/fullcalendar@[^"']*\.css/);
  });
});

describe('RH, Departamentos: nome que já existe', () => {
  it('criar e editar para um nome em uso avisam, sem "Erro interno", e o banco não muda', async () => {
    const admin = await pessoa('admdep', {}, { admin: true });
    await admin.get('index.php?m=admin&a=module&slug=rh&tab=departments');
    const nome = `${P}Departamento Repetido`;
    const criar = (n: string) =>
      admin.postar('index.php?m=rh&page=departments&action=store', {
        name: n,
        description: 'fictício',
        active: '1',
      });
    expect(textos(await criar(nome))).toContain('success: Departamento criado com sucesso.');
    const repetido = await criar(nome);
    expect(repetido.status).toBe(302);
    expect(textos(repetido)).toContain('danger: Já existe um departamento com este nome.');
    // na collation do banco, maiúsculas e minúsculas contam como o mesmo nome (como a chave UNIQUE)
    expect(textos(await criar(nome.toUpperCase()))).toContain(
      'danger: Já existe um departamento com este nome.',
    );
    expect(await consulta(sql`SELECT COUNT(*) AS n FROM rh_departments WHERE name = ${nome}`)).toEqual([
      { n: 1 },
    ]);

    expect(textos(await criar(`${P}Outro Departamento`))).toContain(
      'success: Departamento criado com sucesso.',
    );
    const [{ id }] = (await consulta(
      sql`SELECT id FROM rh_departments WHERE name = ${`${P}Outro Departamento`}`,
    )) as [{ id: number }];
    const editar = await admin.postar('index.php?m=rh&page=departments&action=update', {
      id: String(id),
      name: nome,
      description: '',
      active: '1',
    });
    expect(editar.status).toBe(302);
    expect(textos(editar)).toContain('danger: Já existe um departamento com este nome.');
    expect(await consulta(sql`SELECT name FROM rh_departments WHERE id = ${id}`)).toEqual([
      { name: `${P}Outro Departamento` },
    ]);
    // editar mantendo o próprio nome continua valendo
    const mesmo = await admin.postar('index.php?m=rh&page=departments&action=update', {
      id: String(id),
      name: `${P}Outro Departamento`,
      description: 'nova descrição',
      active: '1',
    });
    expect(textos(mesmo)).toContain('success: Departamento atualizado.');
  });
});

describe('Manutenção, Estoque: excluir peça', () => {
  async function peca(nome: string): Promise<number> {
    await consulta(sql`INSERT INTO man_parts (hospital_id, name, quantity) VALUES (1, ${nome}, 5)`);
    const [{ id }] = (await consulta(sql`SELECT id FROM man_parts WHERE name = ${nome}`)) as [{ id: number }];
    await consulta(
      sql`INSERT INTO man_stock_movements (hospital_id, part_id, type, quantity) VALUES (1, ${id}, 'entry', 5)`,
    );
    return id;
  }
  const movimentos = async (id: number) =>
    Number(
      (
        (await consulta(sql`SELECT COUNT(*) AS n FROM man_stock_movements WHERE part_id = ${id}`)) as [
          { n: number },
        ]
      )[0].n,
    );
  const existe = async (id: number) =>
    ((await consulta(sql`SELECT id FROM man_parts WHERE id = ${id}`)) as unknown[]).length === 1;

  it('peça já usada em OS: recusa com o motivo e não apaga a peça nem as movimentações', async () => {
    const admin = await pessoa('admman', {}, { admin: true });
    const id = await peca(`${P}Peça usada em OS`);
    await consulta(
      sql`INSERT INTO man_service_orders (hospital_id, os_number, title) VALUES (1, ${`${P}OS-1`}, 'OS fictícia')`,
    );
    const [{ id: os }] = (await consulta(
      sql`SELECT id FROM man_service_orders WHERE os_number = ${`${P}OS-1`}`,
    )) as [{ id: number }];
    await consulta(sql`INSERT INTO man_os_parts (os_id, part_id) VALUES (${os}, ${id})`);
    await admin.get('index.php?m=manutencao&page=stock');
    const r = await admin.postar('index.php?m=manutencao&page=stock', { action: 'delete', id: String(id) });
    expect(textos(r)).toEqual([
      'danger: Esta peça já foi usada em ordens de serviço e não pode ser excluída. ' +
        'Para tirá-la de uso, edite a peça e mude a situação para Inativo.',
    ]);
    expect(await existe(id)).toBe(true);
    expect(await movimentos(id)).toBe(1);
  });

  it('peça sem uso: sai do estoque junto com as movimentações', async () => {
    const admin = await pessoa('admman2', {}, { admin: true });
    const id = await peca(`${P}Peça sem uso`);
    await admin.get('index.php?m=manutencao&page=stock');
    const r = await admin.postar('index.php?m=manutencao&page=stock', { action: 'delete', id: String(id) });
    expect(textos(r)).toEqual(['success: Peça removida do estoque.']);
    expect(await existe(id)).toBe(false);
    expect(await movimentos(id)).toBe(0);
  });
});

describe('Meu espaço, Notas: salvar sem nenhuma cor marcada', () => {
  it('nota com cor fora da paleta: salvar sem mexer funciona e não deixa aviso no log', async () => {
    const c = await pessoa('notas', { meu: ['notas.view', 'notas.manage'] });
    const dono = await idDe('notas');
    await consulta(
      sql`INSERT INTO meu_notas (user_id, titulo, conteudo, cor) VALUES (${dono}, 'Nota fictícia', '<p>x</p>', '#fff3cd')`,
    );
    const [{ id }] = (await consulta(sql`SELECT id FROM meu_notas WHERE user_id = ${dono}`)) as [
      { id: number },
    ];
    const tela = await c.get(`index.php?m=meu&page=notas&editar=${id}`);
    expect(tela.status).toBe(200);
    // nenhuma das cores da paleta está marcada: o navegador não manda "cor"
    expect(tela.corpo).not.toMatch(/name="cor"[^>]*checked/);
    const antes = logPhp();
    const r = await c.postar('index.php?m=meu&page=notas', {
      op: 'editar',
      id: String(id),
      titulo: 'Nota fictícia',
      conteudo: '<p>x</p>',
    });
    expect(textos(r)).toContain('success: Nota salva.');
    expect(logPhp().slice(antes.length)).not.toContain('Undefined array key');
  });
});

describe('php_errors.log', () => {
  it('nada do que se abriu e enviou acima deixou linha no log do PHP', () => {
    expect(logPhp()).toBe('');
  });
});
