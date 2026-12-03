/**
 * Teste DIFERENCIAL de permissões: o porte em TypeScript (nucleo/permissoes.ts)
 * contra o Core\Perms do PHP, rodando de verdade (subprocesso php com o
 * núcleo carregado e UNIFICAR_DB_NAME=unificar_webapp_test).
 *
 * As fixtures cobrem as regras uma a uma: admin global (ativo, inativo, com
 * negação individual), grupos, concessão individual, negação individual que
 * sobrepõe grupo, negação de grupo (ignorada), módulo 'todos' com e sem
 * negação, chave e módulo fora do catálogo, usuário inativo, presets com
 * curingas. Para CADA usuário × CADA módulo do catálogo (e um inexistente),
 * effective() tem de ser igual nos dois lados; usersWith() e expand() também.
 *
 * Casos acrescentados na revisão adversarial (gravados com SQL cru, porque
 * são valores que a tela do PHP não grava mas uma importação ou edição
 * manual pode deixar no banco): is_admin = 2; negação no módulo 'todos' com
 * module_slug em maiúsculas ou com espaço no fim (a collation casa, o texto
 * exato não); allowed = 2 em registro de usuário (no módulo 'todos' não
 * nega, nos demais nega) e em registro de grupo (ignorado); concessão com
 * module_slug em maiúsculas (o PHP não casa); usuário num grupo sem
 * concessão; grupo com concessões e nenhum membro.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SLUGS, chavesDoModulo, expandir, presetsDoModulo } from '@unificar/shared';
import { Permissoes } from '../../src/nucleo/permissoes';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';

const P = 'dif_';
let amb: AmbienteTeste;
const usuarios: Record<string, number> = {};
const MODULOS = [...SLUGS, 'inexistente'];

function preset(modulo: string, nome: string): string[] {
  const p = presetsDoModulo(modulo)[nome];
  if (!p) throw new Error(`preset ${modulo}/${nome} não existe`);
  return expandir(modulo, p.chaves);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);

  const g = {
    editorIntranet: await criarGrupo(db, `${P}editor_intranet`),
    leitorIntranet: await criarGrupo(db, `${P}leitor_intranet`),
    operadorDocs: await criarGrupo(db, `${P}operador_docs`),
    funcionarioRh: await criarGrupo(db, `${P}funcionario_rh`),
    comissaoRh: await criarGrupo(db, `${P}comissao_rh`),
    meuParcial: await criarGrupo(db, `${P}meu_parcial`),
    fantasma: await criarGrupo(db, `${P}fantasma`),
    nega: await criarGrupo(db, `${P}nega`),
    tudo: await criarGrupo(db, `${P}tudo`),
  };
  await conceder(db, 'group', g.editorIntranet, 'intranet', preset('intranet', 'editor'));
  await conceder(db, 'group', g.leitorIntranet, 'intranet', preset('intranet', 'leitor'));
  await conceder(db, 'group', g.operadorDocs, 'documentos', preset('documentos', 'operador'));
  await conceder(db, 'group', g.funcionarioRh, 'rh', preset('rh', 'funcionario'));
  await conceder(db, 'group', g.comissaoRh, 'rh', preset('rh', 'comissao'));
  await conceder(db, 'group', g.meuParcial, 'meu', ['agenda.view']);
  // Chave fora do catálogo e módulo inexistente: o PHP não filtra.
  await conceder(db, 'group', g.fantasma, 'intranet', ['documents.voar', 'documents.view']);
  await conceder(db, 'group', g.fantasma, 'inexistente', ['x.y']);
  // Registro de GRUPO com allowed = 0: effective() o ignora.
  await conceder(db, 'group', g.nega, 'intranet', ['documents.view'], false);
  for (const slug of SLUGS)
    await conceder(db, 'group', g.tudo, slug, preset(slug, Object.keys(presetsDoModulo(slug))[0]!));

  const u = async (nome: string, extra: Partial<Parameters<typeof criarUsuario>[1]> = {}) => {
    usuarios[nome] = await criarUsuario(db, { username: `${P}${nome}`, hash: null, ...extra });
    return usuarios[nome];
  };

  await u('admin', { admin: true });
  await u('admin_inativo', { admin: true, ativo: false });
  const adminNegado = await u('admin_negado', { admin: true });
  await conceder(db, 'user', adminNegado, 'intranet', ['documents.view'], false);
  await u('vazio');
  await adicionarAoGrupo(db, g.editorIntranet, await u('editor'));
  const editorNegado = await u('editor_negado');
  await adicionarAoGrupo(db, g.editorIntranet, editorNegado);
  await conceder(db, 'user', editorNegado, 'intranet', ['documents.edit', 'history.restore'], false);
  const multi = await u('multi');
  for (const grupo of [g.editorIntranet, g.operadorDocs, g.funcionarioRh])
    await adicionarAoGrupo(db, grupo, multi);
  const direto = await u('direto');
  await conceder(db, 'user', direto, 'intranet', ['documents.view']);
  await conceder(db, 'user', direto, 'rh', ['my.view']);
  await conceder(db, 'user', await u('meu_nega'), 'meu', ['agenda.view', 'notas.manage'], false);
  await adicionarAoGrupo(db, g.meuParcial, await u('meu_grupo'));
  const meuNegaEGrupo = await u('meu_nega_e_grupo');
  await adicionarAoGrupo(db, g.meuParcial, meuNegaEGrupo);
  await conceder(db, 'user', meuNegaEGrupo, 'meu', ['agenda.view'], false);
  await adicionarAoGrupo(db, g.editorIntranet, await u('inativo', { ativo: false }));
  await adicionarAoGrupo(db, g.fantasma, await u('fantasma'));
  const grupoNega = await u('grupo_nega');
  await adicionarAoGrupo(db, g.nega, grupoNega);
  await adicionarAoGrupo(db, g.editorIntranet, grupoNega);
  await adicionarAoGrupo(db, g.tudo, await u('tudo'));
  await conceder(db, 'user', await u('nega_sem_grupo'), 'intranet', ['documents.view'], false);
  const allowEGrupo = await u('allow_e_grupo');
  await adicionarAoGrupo(db, g.leitorIntranet, allowEGrupo);
  await conceder(db, 'user', allowEGrupo, 'intranet', ['documents.delete']);
  const comissao = await u('comissao');
  await adicionarAoGrupo(db, g.comissaoRh, comissao);
  await adicionarAoGrupo(db, g.funcionarioRh, comissao);
  await conceder(db, 'user', comissao, 'rh', ['complaints.respond'], false);

  // ---- revisão adversarial -------------------------------------------
  const registro = (tipo: 'user' | 'group', id: number, modulo: string, chave: string, allowed: number) =>
    db.execute(sql`INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
                   VALUES (${tipo}, ${id}, ${modulo}, ${chave}, ${allowed})`);
  const adminDois = await u('admin_dois');
  await db.execute(sql`UPDATE users SET is_admin = 2 WHERE id = ${adminDois}`);
  await registro('user', await u('meu_nega_maiusc'), 'MEU', 'agenda.view', 0);
  await registro('user', await u('meu_nega_espaco'), 'meu ', 'notas.manage', 0);
  await registro('user', await u('meu_allowed2'), 'meu', 'agenda.view', 2);
  const intranetAllowed2 = await u('intranet_allowed2');
  await adicionarAoGrupo(db, g.editorIntranet, intranetAllowed2);
  await registro('user', intranetAllowed2, 'intranet', 'documents.edit', 2);
  const grupoAllowed2 = await criarGrupo(db, `${P}grupo_allowed2`);
  await registro('group', grupoAllowed2, 'intranet', 'documents.view', 2);
  await adicionarAoGrupo(db, grupoAllowed2, await u('membro_allowed2'));
  await registro('user', await u('intranet_maiusc'), 'INTRANET', 'documents.view', 1);
  await adicionarAoGrupo(db, await criarGrupo(db, `${P}sem_concessao`), await u('grupo_sem_concessao'));
  const semMembros = await criarGrupo(db, `${P}sem_membros`);
  await conceder(db, 'group', semMembros, 'intranet', ['documents.view', 'history.restore']);
  await conceder(db, 'group', semMembros, 'meu', ['agenda.view']);
});

afterAll(async () => {
  await limparFixtures(amb.deps.banco.db, P);
  await amb.encerrar();
});

describe('Perms::effective × Permissoes.efetivas', () => {
  it('é igual para todo usuário em todo módulo', async () => {
    const pares = Object.entries(usuarios).flatMap(([nome, id]) => MODULOS.map((m) => ({ nome, id, m })));
    const php = consultarPhp<string[]>(pares.map((p) => ({ tipo: 'effective', user: p.id, module: p.m })));
    const divergencias: string[] = [];
    for (const [i, p] of pares.entries()) {
      // Instância nova por par: o "cache limpo" do lado PHP (Perms::flush()).
      const ts = [...(await new Permissoes(amb.deps.banco.db).efetivas(p.id, p.m))].sort();
      if (JSON.stringify(ts) !== JSON.stringify(php[i])) {
        divergencias.push(`${p.nome} × ${p.m}: ts=${JSON.stringify(ts)} php=${JSON.stringify(php[i])}`);
      }
    }
    expect(divergencias).toEqual([]);
    // Sanidade: as fixtures exercitam os ramos que dizem exercitar.
    expect(pares.length).toBe(Object.keys(usuarios).length * MODULOS.length);
  });

  it('uma instância por requisição dá o mesmo resultado que instâncias isoladas', async () => {
    const perms = new Permissoes(amb.deps.banco.db);
    for (const [nome, id] of Object.entries(usuarios)) {
      for (const m of MODULOS) {
        const junto = [...(await perms.efetivas(id, m))].sort();
        const isolado = [...(await new Permissoes(amb.deps.banco.db).efetivas(id, m))].sort();
        expect(junto, `${nome} × ${m}`).toEqual(isolado);
      }
    }
  });

  it('cobre as regras esperadas (amostra legível)', async () => {
    const ef = async (nome: string, m: string) =>
      [...(await new Permissoes(amb.deps.banco.db).efetivas(usuarios[nome]!, m))].sort();
    expect(await ef('admin_negado', 'intranet')).toEqual([...chavesDoModulo('intranet')].sort());
    expect(await ef('editor_negado', 'intranet')).not.toContain('documents.edit');
    expect(await ef('grupo_nega', 'intranet')).toContain('documents.view');
    expect(await ef('fantasma', 'intranet')).toContain('documents.voar');
    expect(await ef('fantasma', 'inexistente')).toEqual(['x.y']);
    expect(await ef('meu_grupo', 'meu')).toEqual([...chavesDoModulo('meu')].sort());
    expect(await ef('meu_nega_e_grupo', 'meu')).not.toContain('agenda.view');
    expect(await ef('vazio', 'meu')).toEqual([...chavesDoModulo('meu')].sort());
    expect(await ef('admin', 'inexistente')).toEqual([]);
    // revisão adversarial
    expect(await ef('admin_dois', 'rh')).toEqual([...chavesDoModulo('rh')].sort());
    expect(await ef('meu_nega_maiusc', 'meu')).not.toContain('agenda.view');
    expect(await ef('meu_nega_espaco', 'meu')).not.toContain('notas.manage');
    expect(await ef('meu_allowed2', 'meu')).toContain('agenda.view');
    expect(await ef('intranet_allowed2', 'intranet')).not.toContain('documents.edit');
    expect(await ef('membro_allowed2', 'intranet')).toEqual([]);
    expect(await ef('intranet_maiusc', 'intranet')).toEqual([]);
    expect(await ef('grupo_sem_concessao', 'intranet')).toEqual([]);
  });
});

describe('Perms::usersWith × Permissoes.usuariosCom', () => {
  const consultas: [string, string][] = [
    ['intranet', 'documents.view'],
    ['intranet', 'documents.edit'],
    ['intranet', 'history.restore'],
    ['intranet', 'documents.voar'],
    ['meu', 'agenda.view'],
    ['rh', 'complaints.create'],
    ['rh', 'complaints.respond'],
    ['documentos', 'documents.view'],
    ['inexistente', 'x.y'],
    ['meu', 'notas.manage'],
    ['rh', 'my.view'],
  ];
  it('devolve os mesmos usuários, na mesma ordem', async () => {
    const php = consultarPhp<number[]>(
      consultas.map(([module, key]) => ({ tipo: 'usersWith', module, key })),
    );
    for (const [i, [m, k]] of consultas.entries()) {
      const ts = await new Permissoes(amb.deps.banco.db).usuariosCom(m, k);
      expect(ts, `${m}/${k}`).toEqual(php[i]);
    }
    // inativos nunca aparecem; admin ativo sempre
    const docsView = await new Permissoes(amb.deps.banco.db).usuariosCom('intranet', 'documents.view');
    expect(docsView).toContain(usuarios.admin);
    expect(docsView).not.toContain(usuarios.inativo);
    expect(docsView).not.toContain(usuarios.admin_inativo);
    expect(docsView).not.toContain(usuarios.nega_sem_grupo);
  });
});

describe('Perms::expand × expandir', () => {
  it('expande todos os presets de todos os módulos igual ao PHP', () => {
    const casos: { module: string; patterns: string[] }[] = [];
    for (const slug of SLUGS) {
      for (const p of Object.values(presetsDoModulo(slug)))
        casos.push({ module: slug, patterns: [...p.chaves] });
    }
    casos.push(
      { module: 'intranet', patterns: ['history.*', 'nao.existe', 'documents.view', 'history.view'] },
      { module: 'intranet', patterns: ['documents.view', '*', 'nao.existe'] },
      { module: 'inexistente', patterns: ['*'] },
      { module: 'rh', patterns: ['employees.', 'employees.*x', '.*'] },
    );
    const php = consultarPhp<string[]>(casos.map((c) => ({ tipo: 'expand', ...c })));
    for (const [i, c] of casos.entries()) {
      expect(expandir(c.module, c.patterns), `${c.module} ${JSON.stringify(c.patterns)}`).toEqual(php[i]);
    }
  });
});

describe('peculiaridade documentada do cache do PHP', () => {
  it("no PHP, um módulo 'todos' resolvido DEPOIS de outro devolve só as concessões gravadas", async () => {
    const [seq] = consultarPhp<Record<string, string[]>>([
      { tipo: 'effectiveSequencia', user: usuarios.meu_grupo, modules: ['intranet', 'meu'] },
    ]);
    // PHP: loadAllFor() da Intranet encheu o cache de 'meu' com o grupo.
    expect(seq!.meu).toEqual(['agenda.view']);
    // TS: a regra declarada ('todos' → tudo menos negações), em qualquer ordem.
    const perms = new Permissoes(amb.deps.banco.db);
    await perms.efetivas(usuarios.meu_grupo!, 'intranet');
    expect([...(await perms.efetivas(usuarios.meu_grupo!, 'meu'))].sort()).toEqual(
      [...chavesDoModulo('meu')].sort(),
    );
  });
});
