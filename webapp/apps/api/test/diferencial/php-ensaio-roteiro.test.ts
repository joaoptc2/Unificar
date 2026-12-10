/**
 * Regressões do ensaio do roteiro de testes (10/12/2026), contra o PHP de
 * verdade (php -S), nas telas que ainda não têm porte. Cada caso falha no
 * código de antes da correção:
 *
 *  - Administração, permissões de um administrador global: a ficha mostrava o
 *    efetivo do papel (tudo marcado). Desmarcar e salvar gravava a negação,
 *    mas a ficha voltava marcada e não havia como desfazer pela tela (a
 *    negação passava a valer se ele deixasse de ser administrador). Agora a
 *    ficha mostra e muda as permissões sem o papel;
 *  - Aparência: a ajuda dizia que {nome} vira o primeiro nome; o sistema (como
 *    na produção) põe o nome completo, e {primeiro_nome} é que põe o primeiro;
 *  - RH, Funcionários: a busca pelo CPF como a tela mostra (000.000.096-52)
 *    não achava ninguém (o CPF é gravado só com dígitos);
 *  - Meu espaço, Notas: o texto digitado perdia as quebras de linha na nota e,
 *    a cada edição, "&" virava "&amp;" no campo (e "&amp;amp;" ao salvar);
 *  - Documentos: capa escolhida com o "Conteúdo da capa" vazio gravava o
 *    '<p><br></p>' do Quill e a capa saía em branco, sem o modelo de capa do
 *    layout; salvar sem mexer num documento assim registrava versão nova;
 *  - Documentos, indicador: fórmula recusada ao salvar devolvia o formulário
 *    em branco (perdia nome, variáveis, fórmula e meta);
 *  - Manutenção, painel: "Técnicos Ativos" contava status = 'active', valor
 *    que não existe (available/busy/off/inactive): dava sempre 0;
 *  - RH, Agenda: a janela do compromisso mostrava o tipo como gravado
 *    ("reuniao") em vez do nome ("Reunião").
 *
 * Dados fictícios (prefixo dens_, CPF 000.000.096-52), apagados no fim.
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

const P = 'dens_';
const SENHA = 'Senha@Forte1';
const CPF = '00000009652';
let amb: AmbienteTeste;
let php: ServidorPhp;
let hash: string;
let pastaDados: string;

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
async function um<T = number>(q: ReturnType<typeof sql>): Promise<T> {
  const [l] = await consulta(q);
  return Object.values(l ?? {})[0] as T;
}
function logPhp(): string {
  const f = join(pastaDados, 'logs', 'php_errors.log');
  return existsSync(f) ? readFileSync(f, 'utf8') : '';
}

async function pessoa(
  nome: string,
  grants: Record<string, string[]>,
  { admin = false, nomeCompleto }: { admin?: boolean; nomeCompleto?: string } = {},
): Promise<{ c: ClientePhp; id: number }> {
  const id = await criarUsuario(amb.deps.banco.db, {
    username: `${P}${nome}`,
    hash,
    admin,
    ...(nomeCompleto ? { nome: nomeCompleto } : {}),
  });
  for (const [modulo, chaves] of Object.entries(grants))
    await conceder(amb.deps.banco.db, 'user', id, modulo, chaves);
  const c = new ClientePhp(php.url);
  await c.entrar(`${P}${nome}`, SENHA);
  return { c, id };
}

/** As caixas da ficha de permissões de um módulo: chave → marcada. */
function caixas(html: string, modulo: string): Record<string, boolean> {
  const r: Record<string, boolean> = {};
  const re = new RegExp(`<input[^>]*name="perms\\[${modulo}\\]\\[\\]"[^>]*>`, 'g');
  for (const m of html.matchAll(re)) {
    const valor = /value="([^"]*)"/.exec(m[0])?.[1] ?? '';
    if (valor === '') continue; // o campo escondido que manda o módulo mesmo com tudo desmarcado
    r[valor] = /\schecked(\s|>|$)/.test(m[0]);
  }
  return r;
}
const mostradas = (cx: Record<string, boolean>) =>
  Object.entries(cx)
    .filter(([, v]) => v)
    .map(([k]) => k);

async function limpar(): Promise<void> {
  await consulta(sql`DELETE FROM rh_employees WHERE cpf = ${CPF}`);
  await consulta(
    sql`DELETE n FROM meu_notas n JOIN users u ON u.id = n.user_id WHERE u.username LIKE ${`${P}%`}`,
  );
  await consulta(
    sql`DELETE FROM doc_document_versions WHERE document_id IN (SELECT id FROM doc_documents WHERE title LIKE ${`${P}%`})`,
  );
  await consulta(sql`DELETE FROM doc_documents WHERE title LIKE ${`${P}%`}`);
  await consulta(sql`DELETE FROM intra_layouts WHERE name LIKE ${`${P}%`}`);
  await consulta(
    sql`DELETE FROM doc_indicator_variables WHERE indicator_id IN (SELECT id FROM doc_indicators WHERE name LIKE ${`${P}%`})`,
  );
  await consulta(sql`DELETE FROM doc_indicators WHERE name LIKE ${`${P}%`}`);
  await consulta(sql`DELETE FROM man_technicians WHERE name LIKE ${`${P}%`}`);
  await consulta(sql`DELETE FROM settings WHERE setting_key = 'brand.home_title'`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limpar();
  [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]) as [string];
  pastaDados = mkdtempSync(join(tmpdir(), 'unificar-ensaio-'));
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
    await limpar();
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('Administração: ficha de permissões de um administrador global', () => {
  it('mostra as permissões sem o papel; o que se desmarca e salva continua desmarcado e dá para desfazer', async () => {
    const { c: admin } = await pessoa('adm', {}, { admin: true });
    const alvo = await criarUsuario(amb.deps.banco.db, { username: `${P}alvo_admin`, hash, admin: true });
    await conceder(amb.deps.banco.db, 'user', alvo, 'chat', ['chat.view', 'chat.create', 'chat.edit']);
    const ficha = async () => (await admin.get(`index.php?m=admin&a=user_perms&id=${alvo}`)).corpo;
    const salvar = (cx: Record<string, boolean>, marcadas: string[]) =>
      admin.postar('index.php?m=admin&a=user_perms_save', {
        id: String(alvo),
        'perms_mostradas[chat]': mostradas(cx).join(','),
        'perms[chat]': marcadas,
      });

    let html = await ficha();
    expect(html).toContain('administrador global');
    let cx = caixas(html, 'chat');
    // as três concedidas aparecem marcadas; o resto do Chat, não (antes: tudo marcado)
    expect(mostradas(cx).sort()).toEqual(['chat.create', 'chat.edit', 'chat.view']);

    // desmarca "Editar próprias mensagens" e salva
    const r = await salvar(cx, ['chat.view', 'chat.create']);
    expect(r.avisos.map((a) => a.texto)).toContain(
      'Permissões individuais gravadas. Enquanto for administrador global, este usuário continua com todas as permissões.',
    );
    html = await ficha();
    cx = caixas(html, 'chat');
    expect(cx['chat.edit']).toBe(false); // antes: voltava marcada
    expect(cx['chat.view']).toBe(true);

    // e dá para desfazer pela tela
    await salvar(cx, ['chat.view', 'chat.create', 'chat.edit']);
    cx = caixas(await ficha(), 'chat');
    expect(cx['chat.edit']).toBe(true);
    expect(
      await consulta(
        sql`SELECT perm_key, allowed FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${alvo} AND module_slug = 'chat' ORDER BY perm_key`,
      ),
    ).toEqual([
      { perm_key: 'chat.create', allowed: 1 },
      { perm_key: 'chat.edit', allowed: 1 },
      { perm_key: 'chat.view', allowed: 1 },
    ]);
    // o administrador continua com tudo enquanto tiver o papel
    const comoAlvo = new ClientePhp(php.url);
    await comoAlvo.entrar(`${P}alvo_admin`, SENHA);
    expect((await comoAlvo.get('index.php?m=admin&a=users')).status).toBe(200);
  });
});

describe('Aparência: {nome} e {primeiro_nome} na saudação', () => {
  it('a ajuda diz o que o sistema faz: {nome} é o nome completo e {primeiro_nome}, o primeiro', async () => {
    const { c } = await pessoa(
      'aparencia',
      {},
      { admin: true, nomeCompleto: `${P}Primeiro Sobrenome Fictício` },
    );
    const tela = await c.get('index.php?m=admin&a=appearance');
    expect(tela.status).toBe(200);
    expect(tela.corpo).toContain('<code>{nome}</code> vira o nome completo de quem entrou');
    expect(tela.corpo).toContain('<code>{primeiro_nome}</code>, só o primeiro nome');
    // e é isso mesmo que a página inicial mostra (comportamento da produção, mantido)
    await consulta(
      sql`INSERT INTO settings (setting_key, setting_value) VALUES ('brand.home_title', 'Bom plantão, {primeiro_nome}! ({nome})')
          ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    );
    const inicio = await c.get('index.php');
    expect(inicio.corpo).toContain(`Bom plantão, ${P}Primeiro! (${P}Primeiro Sobrenome Fictício)`);
  });
});

describe('RH, Funcionários: busca pelo CPF como a tela mostra', () => {
  it('000.000.096-52, 000.000.096 e 00000009652 acham o funcionário', async () => {
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
      VALUES (${`${P}Funcionária Busca`}, ${CPF}, '1990-05-17', 'F', '2026-12-01', 'ativo')`);
    const { c } = await pessoa('rhbusca', { rh: ['employees.view'] });
    for (const termo of ['000.000.096-52', '000.000.096', CPF, `${P}Funcionária`]) {
      const r = await c.get(`index.php?m=rh&page=employees&search=${encodeURIComponent(termo)}`);
      expect(r.status, termo).toBe(200);
      expect(r.corpo, termo).toContain(`${P}Funcionária Busca`);
    }
    const r = await c.get('index.php?m=rh&page=employees&search=000.000.098-14');
    expect(r.corpo).not.toContain(`${P}Funcionária Busca`);
  });
});

describe('RH, Agenda: tipo do compromisso', () => {
  it('a janela do compromisso mostra o nome do tipo ("Reunião"), não o código gravado ("reuniao")', async () => {
    const { c } = await pessoa('agenda', { rh: ['schedules.view'] });
    const r = await c.get('index.php?m=rh&page=schedules');
    expect(r.status).toBe(200);
    // o script da janela traduz o código pelo mesmo nome do formulário (schedules/form.php)
    expect(r.corpo).toMatch(/reuniao: 'Reunião'/);
    expect(r.corpo).toContain("TIPOS_EVENTO[props.type] || props.type || '-'");
  });
});

describe('Meu espaço, Notas: texto simples', () => {
  it('as quebras de linha aparecem na nota e "&" não vira "&amp;" ao editar e salvar', async () => {
    const { c, id: dono } = await pessoa('notas', { meu: ['notas.view', 'notas.manage'] });
    const texto = 'Primeira linha\nSegunda linha & mais\n- item da lista';
    const criada = await c.postar('index.php?m=meu&page=notas', {
      op: 'criar',
      titulo: 'Nota fictícia',
      conteudo: texto,
    });
    expect(criada.avisos.map((a) => a.texto)).toContain('Nota criada.');
    const [{ id }] = (await consulta(sql`SELECT id FROM meu_notas WHERE user_id = ${dono}`)) as [
      { id: number },
    ];
    const lista = await c.get('index.php?m=meu&page=notas');
    const corpo = /<div class="small meu-nota-corpo"([^>]*)>([\s\S]*?)<\/div>/.exec(lista.corpo)!;
    expect(corpo[1]).toContain('white-space: pre-wrap'); // antes: as linhas viravam uma só
    expect(corpo[2]).toContain('Primeira linha\nSegunda linha &amp; mais\n- item da lista');

    // a edição mostra o texto como foi digitado (escapado uma vez só)
    const edicao = await c.get(`index.php?m=meu&page=notas&editar=${id}`);
    const campo = /<textarea[^>]*name="conteudo"[^>]*>([\s\S]*?)<\/textarea>/.exec(edicao.corpo)![1]!;
    expect(campo).toBe('Primeira linha\nSegunda linha &amp; mais\n- item da lista');
    // salvar sem mexer (o navegador manda o texto do campo) não acumula "&amp;"
    const textoDoCampo = campo.replace(/&amp;/g, '&');
    await c.postar('index.php?m=meu&page=notas', {
      op: 'editar',
      id: String(id),
      titulo: 'Nota fictícia',
      conteudo: textoDoCampo,
    });
    expect(await um<string>(sql`SELECT conteudo FROM meu_notas WHERE id = ${id}`)).toBe(
      'Primeira linha\nSegunda linha &amp; mais\n- item da lista',
    );
  });
});

describe('Documentos: capa com o conteúdo vazio do editor', () => {
  async function layoutComCapa(): Promise<number> {
    await consulta(sql`INSERT INTO intra_layouts (name, kind, page_size, orientation, cover_html, is_default, active)
      VALUES (${`${P}Layout com capa`}, 'both', 'A4', 'portrait', '<h1>MODELO-DE-CAPA {{titulo}}</h1>', 0, 1)`);
    return um(sql`SELECT id FROM intra_layouts WHERE name = ${`${P}Layout com capa`}`);
  }

  it('gravar com o "Conteúdo da capa" vazio usa o modelo de capa do layout (antes: capa em branco)', async () => {
    const { c } = await pessoa('docs', {}, { admin: true });
    const lay = await layoutComCapa();
    await c.get('index.php?m=documentos&url=documents%2Fcreate');
    await c.postar('index.php?m=documentos&url=documents%2Fstore', {
      title: `${P}Documento com capa`,
      category: 'POPs',
      expiration_date: '2027-12-31',
      status: 'approved',
      is_controlled: '1',
      source: 'editor',
      content_html: '<p>Conteúdo fictício.</p>',
      layout_id: String(lay),
      cover_layout_id: String(lay),
      cover_html: '<p><br></p>',
    });
    const [doc] = (await consulta(
      sql`SELECT id, cover_html FROM doc_documents WHERE title = ${`${P}Documento com capa`}`,
    )) as [{ id: number; cover_html: string | null }];
    expect(doc).toBeDefined();
    expect(doc.cover_html).toBeNull(); // antes: '<p><br></p>'
    const papel = await c.get(`index.php?m=documentos&url=documents%2Fprint&id=${doc.id}`);
    expect(papel.status).toBe(200);
    expect(papel.corpo).toContain(`MODELO-DE-CAPA ${P}Documento com capa`);
  });

  it('documento gravado antes da correção ("<p><br></p>"): o papel usa o modelo e salvar sem mexer não cria versão', async () => {
    const { c } = await pessoa('docs2', {}, { admin: true });
    const lay = await um(sql`SELECT id FROM intra_layouts WHERE name = ${`${P}Layout com capa`}`);
    const id = await um(sql`SELECT id FROM doc_documents WHERE title = ${`${P}Documento com capa`}`);
    await consulta(sql`UPDATE doc_documents SET cover_html = '<p><br></p>' WHERE id = ${id}`);
    const papel = await c.get(`index.php?m=documentos&url=documents%2Fprint&id=${id}`);
    expect(papel.corpo).toContain(`MODELO-DE-CAPA ${P}Documento com capa`); // antes: capa vazia
    const versoes = await um(sql`SELECT current_version FROM doc_documents WHERE id = ${id}`);
    const sector = await um<number | null>(sql`SELECT sector_id FROM doc_documents WHERE id = ${id}`);
    await c.get(`index.php?m=documentos&url=documents%2Fedit&id=${id}`);
    await c.postar('index.php?m=documentos&url=documents%2Fupdate', {
      id: String(id),
      title: `${P}Documento com capa`,
      category: 'POPs',
      expiration_date: '2027-12-31',
      status: 'approved',
      is_controlled: '1',
      source: 'editor',
      sector_id: sector ? String(sector) : '',
      content_html: '<p>Conteúdo fictício.</p>',
      layout_id: String(lay),
      cover_layout_id: String(lay),
      cover_html: '<p><br></p>',
    });
    expect(await um(sql`SELECT current_version FROM doc_documents WHERE id = ${id}`)).toBe(versoes);
    expect(await um(sql`SELECT cover_html FROM doc_documents WHERE id = ${id}`)).toBeNull();
  });
});

describe('Documentos, indicador: fórmula recusada ao salvar', () => {
  it('o formulário volta com o que a pessoa preencheu (antes: em branco)', async () => {
    const { c } = await pessoa('ind', {}, { admin: true });
    await c.get('index.php?m=documentos&url=indicators%2Fcreate');
    const campos = {
      name: `${P}Densidade fictícia`,
      type: 'monthly',
      unit: 'por mil',
      goal: '3',
      goal_direction: 'lower_better',
      chart_type: 'line',
      decimal_places: '2',
      formula: '(casos / dias) * 1.000',
      var_code: ['casos', 'dias'],
      var_label: ['Casos fictícios', 'Dias fictícios'],
      var_unit: ['', ''],
    };
    const r = await c.postar('index.php?m=documentos&url=indicators%2Fstore', campos);
    expect(r.destino).toMatch(/indicators(%2F|\/)create/);
    expect(r.corpo).toContain('O número &#039;1.000&#039; parece ter separador de milhar');
    expect(r.corpo).toContain(`value="${P}Densidade fictícia"`);
    expect(r.corpo).toContain('value="(casos / dias) * 1.000"');
    expect(r.corpo).toContain('value="casos"');
    expect(r.corpo).toContain('value="Dias fictícios"');
    expect(await um(sql`SELECT COUNT(*) FROM doc_indicators WHERE name = ${`${P}Densidade fictícia`}`)).toBe(
      0,
    );
    // vale uma vez só: abrir o formulário de novo começa em branco
    const deNovo = await c.get('index.php?m=documentos&url=indicators%2Fcreate');
    expect(deNovo.corpo).not.toContain(`value="${P}Densidade fictícia"`);

    // na edição, os campos alterados voltam como a pessoa deixou
    const ok = await c.postar('index.php?m=documentos&url=indicators%2Fstore', {
      ...campos,
      formula: '(casos / dias) * 1000',
    });
    expect(ok.destino).toMatch(/indicators(%2F|\/)view/);
    const id = await um(sql`SELECT id FROM doc_indicators WHERE name = ${`${P}Densidade fictícia`}`);
    const edit = await c.postar('index.php?m=documentos&url=indicators%2Fupdate', {
      ...campos,
      id: String(id),
      name: `${P}Densidade fictícia (editada)`,
      formula: 'casos +',
    });
    expect(edit.destino).toMatch(/indicators(%2F|\/)edit/);
    expect(edit.corpo).toContain(`value="${P}Densidade fictícia (editada)"`);
    expect(edit.corpo).toContain('value="casos +"');
    expect(await um(sql`SELECT name FROM doc_indicators WHERE id = ${id}`)).toBe(`${P}Densidade fictícia`);
  });
});

describe('Manutenção, painel: Técnicos Ativos', () => {
  it('conta disponível, ocupado e de folga; não conta inativo (antes: sempre 0)', async () => {
    const { c } = await pessoa('man', {}, { admin: true });
    const antes = await um(
      sql`SELECT COUNT(*) FROM man_technicians WHERE hospital_id = 1 AND status <> 'inactive'`,
    );
    for (const [n, s] of [
      ['A', 'available'],
      ['B', 'busy'],
      ['C', 'off'],
      ['D', 'inactive'],
    ] as const)
      await consulta(
        sql`INSERT INTO man_technicians (hospital_id, name, status) VALUES (1, ${`${P}Técnico ${n}`}, ${s})`,
      );
    const r = await c.get('index.php?m=manutencao&page=dashboard');
    expect(r.status).toBe(200);
    const m = /<td>Técnicos Ativos<\/td><td class="text-end"><strong>(\d+)<\/strong>/.exec(r.corpo);
    expect(Number(m![1])).toBe(Number(antes) + 3);
  });
});

describe('php_errors.log', () => {
  it('nada do que se abriu e enviou acima deixou linha no log do PHP', () => {
    expect(logPhp()).toBe('');
  });
});
