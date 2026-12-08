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
 * module_slug em maiúsculas; usuário num grupo sem concessão; grupo com
 * concessões e nenhum membro.
 *
 * Correções de 07/12/2026 nos dois lados (PM1, PM4, PM5, PM6 de
 * docs/analise-comportamentos-legado.md): chave fora do catálogo não conta;
 * slug e chave são lidos como o banco os compara (maiúsculas e espaço final
 * não importam, espaço no começo importa) — inclusive numa NEGAÇÃO, que
 * antes não negava; e o módulo 'todos' independe da ordem das consultas.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SLUGS, chavesDoModulo, expandir, presetsDoModulo } from '@unificar/shared';
import { Permissoes, norm } from '../../src/nucleo/permissoes';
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
  // Chave fora do catálogo e módulo inexistente: não contam (PM4).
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

  // ---- correções de 07/12/2026 (PM4–PM6) ---------------------------------
  // Negação com o módulo em maiúsculas sobre a concessão do grupo (PM5).
  const negaMaiusc = await u('intranet_nega_maiusc');
  await adicionarAoGrupo(db, g.editorIntranet, negaMaiusc);
  await registro('user', negaMaiusc, 'INTRANET', 'documents.edit', 0);
  // Negação com a CHAVE em maiúsculas, no módulo 'todos' e fora dele (PM6/PM5).
  await registro('user', await u('meu_nega_chave_maiusc'), 'meu', 'Agenda.View', 0);
  const negaChaveMaiusc = await u('intranet_nega_chave_maiusc');
  await adicionarAoGrupo(db, g.editorIntranet, negaChaveMaiusc);
  await registro('user', negaChaveMaiusc, 'intranet', 'History.Restore', 0);
  // Espaço no fim conta como o banco conta; espaço no começo não (o índice
  // único deixa ' x' e 'x' coexistirem, então não podem virar a mesma chave).
  await registro('user', await u('intranet_espaco_fim'), 'intranet ', 'history.view ', 1);
  await registro('user', await u('intranet_espaco_inicio'), 'intranet', ' documents.view', 1);
  // Concessão de grupo com a chave em maiúsculas (vale) e curinga cru (não).
  const grupoMaiusc = await criarGrupo(db, `${P}grupo_maiusc`);
  await registro('group', grupoMaiusc, 'Intranet', 'Documents.Export', 1);
  await registro('group', grupoMaiusc, 'intranet', '*', 1);
  await adicionarAoGrupo(db, grupoMaiusc, await u('membro_grupo_maiusc'));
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
    expect(await ef('fantasma', 'intranet')).toEqual(['documents.view']);
    expect(await ef('fantasma', 'inexistente')).toEqual([]);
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
    expect(await ef('intranet_maiusc', 'intranet')).toEqual(['documents.view']);
    expect(await ef('grupo_sem_concessao', 'intranet')).toEqual([]);
    // correções de 07/12/2026
    expect(await ef('intranet_nega_maiusc', 'intranet')).not.toContain('documents.edit');
    expect(await ef('intranet_nega_maiusc', 'intranet')).toContain('documents.view');
    expect(await ef('meu_nega_chave_maiusc', 'meu')).not.toContain('agenda.view');
    expect(await ef('intranet_nega_chave_maiusc', 'intranet')).not.toContain('history.restore');
    expect(await ef('intranet_espaco_fim', 'intranet')).toEqual(['history.view']);
    expect(await ef('intranet_espaco_inicio', 'intranet')).toEqual([]);
    expect(await ef('membro_grupo_maiusc', 'intranet')).toEqual(['documents.export']);
    const herdadas = async (nome: string, m: string) =>
      [...(await new Permissoes(amb.deps.banco.db).herdadasDe(usuarios[nome]!, m))].sort();
    expect(await herdadas('fantasma', 'intranet')).toEqual(['documents.view']);
    expect(await herdadas('membro_grupo_maiusc', 'intranet')).toEqual(['documents.export']);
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
    ['intranet', 'history.view'],
    ['intranet', 'documents.export'],
    ['INTRANET', 'documents.view'],
    ['intranet', '*'],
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

describe("ordem das consultas no módulo 'todos' (PM1, corrigido no PHP em 07/12/2026)", () => {
  it("um módulo 'todos' resolvido DEPOIS de outro dá o mesmo que sozinho, nos dois lados", async () => {
    const sequencias: { nome: string; modules: string[] }[] = [
      { nome: 'meu_grupo', modules: ['intranet', 'meu'] },
      { nome: 'meu_grupo', modules: ['meu', 'documentos', 'meu'] },
      { nome: 'meu_nega_e_grupo', modules: ['rh', 'meu'] },
      { nome: 'meu_nega_chave_maiusc', modules: ['intranet', 'meu'] },
    ];
    const php = consultarPhp<Record<string, string[]>>(
      sequencias.map((s) => ({ tipo: 'effectiveSequencia', user: usuarios[s.nome], modules: s.modules })),
    );
    for (const [i, s] of sequencias.entries()) {
      // Antes da correção, o PHP devolvia só as concessões gravadas
      // (['agenda.view']) para 'meu' depois da Intranet.
      const perms = new Permissoes(amb.deps.banco.db);
      const ts: Record<string, string[]> = {};
      for (const m of s.modules) ts[m] = [...(await perms.efetivas(usuarios[s.nome]!, m))].sort();
      expect(ts, `${s.nome} ${s.modules.join('→')}`).toEqual(php[i]);
    }
    expect(php[0]!.meu).toEqual([...chavesDoModulo('meu')].sort());
  });
});

describe('Perms::norm × norm', () => {
  it('normaliza slug e chave igual ao PHP (strtolower ASCII + espaços do fim)', () => {
    const textos = [
      'RH',
      'Agenda.View',
      'meu ',
      'meu  ',
      ' meu',
      'meu\t',
      'MEU\n',
      'ÇÃO.View',
      'ǅ',
      'İx',
      '\u212Aey',
      'a b ',
      '',
    ];
    const php = consultarPhp<string>(textos.map((t) => ({ tipo: 'permsNorm', texto: t })));
    expect(textos.map(norm)).toEqual(php);
  });
});
