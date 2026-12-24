#!/usr/bin/env node
/**
 * Conferidor do catálogo de permissões (AD119 de docs/porte-administracao.md).
 *
 * Desde o fechamento da etapa 3, a FONTE do catálogo do app é o TypeScript,
 * escrito à mão: packages/shared/src/permissoes/catalogo.ts (módulos,
 * recursos, ações, rótulos, presets, 'todos', SLUGS, PermKey, PERM_KEYS) e
 * packages/shared/src/administracao/paineis.ts (as abas dos painéis da
 * Administração). Enquanto o PHP existir, o mesmo catálogo também vive em
 * modules/<slug>/module.php — é dele que o PHP lê e grava. Este script
 * confere que as duas fontes dizem a mesma coisa, na mesma ordem (a ordem
 * importa: é a de Perms::allKeys, da ficha e das colunas da lista de
 * usuários), e falha mostrando cada diferença. Quem acrescenta ou muda uma
 * permissão edita os dois arquivos; na etapa 11 este conferidor é congelado
 * num gabarito (docs/migracao-total.md §7.4).
 *
 * A união PermKey do catalogo.ts é conferida pelo typecheck
 * (PermKeyConfereComOCatalogo, em permissoes/index.ts); aqui se confere a
 * lista PERM_KEYS, em tempo de execução.
 *
 * Uso:
 *   node scripts/conferir-catalogo.mjs            confere (saída 1 se divergir)
 *   node scripts/conferir-catalogo.mjs --mostrar  imprime o catalogo.ts que os
 *                                                module.php implicam, no mesmo
 *                                                formato do arquivo (ajuda a
 *                                                acertar o TypeScript depois
 *                                                de mudar um module.php, ou a
 *                                                resolver um merge)
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raizWebapp = resolve(aqui, '..');
const arquivoCatalogo = resolve(raizWebapp, 'packages/shared/src/permissoes/catalogo.ts');
const arquivoPaineis = resolve(raizWebapp, 'packages/shared/src/administracao/paineis.ts');

const php = process.env.PHP_BIN || 'php';
// MODULOS_PHP: outra pasta de módulos (só os testes do próprio conferidor usam).
const argsPhp = [resolve(aqui, 'exportar-manifestos.php')];
if (process.env.MODULOS_PHP) argsPhp.push(process.env.MODULOS_PHP);
const json = execFileSync(php, argsPhp, { encoding: 'utf8' });
const { modulos } = JSON.parse(json);

/** O catálogo como os module.php o declaram, no formato do CATALOGO do TypeScript. */
function catalogoDoPhp() {
  const cat = {};
  for (const m of modulos) {
    const permissoes = {};
    for (const [recurso, def] of Object.entries(m.permissoes)) {
      permissoes[recurso] = { rotulo: def.rotulo, acoes: { ...def.acoes } };
    }
    const presets = {};
    for (const [p, def] of Object.entries(m.presets)) {
      presets[p] = { rotulo: def.rotulo, chaves: [...def.chaves] };
    }
    cat[m.slug] = {
      nome: m.nome,
      icone: m.icone,
      descricao: m.descricao,
      todos: Boolean(m.todos),
      temRotaPublica: Boolean(m.temRotaPublica),
      temCron: Boolean(m.temCron),
      nomePorPessoa: Boolean(m.nomePorPessoa),
      permissoes,
      presets,
    };
  }
  return cat;
}

/** "<módulo>:<recurso>.<ação>" na ordem do catálogo. */
function chavesDe(cat) {
  const lista = [];
  for (const [slug, m] of Object.entries(cat)) {
    for (const [recurso, def] of Object.entries(m.permissoes)) {
      for (const acao of Object.keys(def.acoes)) lista.push(`${slug}:${recurso}.${acao}`);
    }
  }
  return lista;
}

/** Literal de string TS (aspas simples, com escape). */
const lit = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
/** Chave de objeto: identificador simples quando possível. */
const chave = (s) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s) ? s : lit(s));

/** O texto do catalogo.ts que os module.php implicam (o formato do arquivo versionado). */
function textoDoCatalogo(cat) {
  const linhas = [];
  linhas.push('// Catálogo de permissões: a FONTE é este arquivo, escrito à mão (AD119).');
  linhas.push('// Enquanto o PHP existir, o mesmo catálogo vive em modules/*/module.php: quem');
  linhas.push('// muda um muda o outro, e `pnpm conferir:catalogo` falha se divergirem.');
  linhas.push('');
  linhas.push('export const CATALOGO = {');
  for (const [slug, m] of Object.entries(cat)) {
    linhas.push(`  ${chave(slug)}: {`);
    linhas.push(`    nome: ${lit(m.nome)},`);
    linhas.push(`    icone: ${lit(m.icone)},`);
    linhas.push(`    descricao: ${lit(m.descricao)},`);
    linhas.push(`    todos: ${m.todos ? 'true' : 'false'},`);
    linhas.push(`    temRotaPublica: ${m.temRotaPublica ? 'true' : 'false'},`);
    linhas.push(`    temCron: ${m.temCron ? 'true' : 'false'},`);
    linhas.push(`    nomePorPessoa: ${m.nomePorPessoa ? 'true' : 'false'},`);
    linhas.push('    permissoes: {');
    for (const [recurso, def] of Object.entries(m.permissoes)) {
      linhas.push(`      ${chave(recurso)}: {`);
      linhas.push(`        rotulo: ${lit(def.rotulo)},`);
      linhas.push('        acoes: {');
      for (const [acao, rotulo] of Object.entries(def.acoes)) {
        linhas.push(`          ${chave(acao)}: ${lit(rotulo)},`);
      }
      linhas.push('        },');
      linhas.push('      },');
    }
    linhas.push('    },');
    linhas.push('    presets: {');
    for (const [p, def] of Object.entries(m.presets)) {
      linhas.push(
        `      ${chave(p)}: { rotulo: ${lit(def.rotulo)}, chaves: [${def.chaves.map(lit).join(', ')}] },`,
      );
    }
    linhas.push('    },');
    linhas.push('  },');
  }
  linhas.push('} as const;');
  linhas.push('');
  linhas.push('/** Slugs dos módulos, na ordem do glob() do PHP (ordem inicial de Core\\Modules::all). */');
  linhas.push(`export const SLUGS = [${Object.keys(cat).map(lit).join(', ')}] as const;`);
  linhas.push('');
  linhas.push('/** Toda permissão existente, no formato "<módulo>:<recurso>.<ação>". */');
  linhas.push('export type PermKey =');
  const pks = chavesDe(cat);
  for (const [i, pk] of pks.entries()) {
    linhas.push(`  | ${lit(pk)}${i === pks.length - 1 ? ';' : ''}`);
  }
  linhas.push('');
  linhas.push('export const PERM_KEYS: readonly PermKey[] = [');
  for (const pk of pks) linhas.push(`  ${lit(pk)},`);
  linhas.push('];');
  linhas.push('');
  return linhas.join('\n');
}

const esperado = catalogoDoPhp();

if (process.argv.includes('--mostrar')) {
  process.stdout.write(textoDoCatalogo(esperado));
  process.exit(0);
}

const ts = await import(pathToFileURL(arquivoCatalogo).href);
const { PAINEIS_DOS_MODULOS } = await import(pathToFileURL(arquivoPaineis).href);

const diferencas = [];
const fmt = (v) => JSON.stringify(v);

/** Compara dois objetos de dados, inclusive a ORDEM das chaves, e anota cada diferença. */
function comparar(caminho, a, b) {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    if (fmt(a) !== fmt(b)) diferencas.push(`${caminho}: TypeScript ${fmt(a)}, module.php ${fmt(b)}`);
    return;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    diferencas.push(`${caminho}: TypeScript ${fmt(a)}, module.php ${fmt(b)}`);
    return;
  }
  if (Array.isArray(a)) {
    if (fmt(a) !== fmt(b)) diferencas.push(`${caminho}: TypeScript ${fmt(a)}, module.php ${fmt(b)}`);
    return;
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  for (const k of ka) if (!kb.includes(k)) diferencas.push(`${caminho}.${k}: só no TypeScript`);
  for (const k of kb) if (!ka.includes(k)) diferencas.push(`${caminho}.${k}: falta no TypeScript`);
  const comuns = ka.filter((k) => kb.includes(k));
  const ordemB = kb.filter((k) => ka.includes(k));
  if (fmt(comuns) !== fmt(ordemB)) {
    diferencas.push(`${caminho}: ordem diferente — TypeScript ${fmt(comuns)}, module.php ${fmt(ordemB)}`);
  }
  for (const k of comuns) comparar(`${caminho}.${k}`, a[k], b[k]);
}

comparar('CATALOGO', ts.CATALOGO, esperado);
comparar('SLUGS', [...ts.SLUGS], Object.keys(esperado));
comparar('PERM_KEYS', [...ts.PERM_KEYS], chavesDe(esperado));
if (fmt([...ts.PERM_KEYS]) !== fmt(chavesDe(ts.CATALOGO))) {
  diferencas.push('PERM_KEYS: não é a lista do próprio CATALOGO (na ordem do catálogo)');
}

// Painéis da Administração: a chave 'admin' de cada module.php.
const paineisPhp = {};
for (const m of modulos) if (m.painel) paineisPhp[m.slug] = m.painel;
const paineisTs = {};
for (const [slug, p] of Object.entries(PAINEIS_DOS_MODULOS)) {
  paineisTs[slug] = {
    rotulo: p.rotulo,
    icone: p.icone,
    abas: p.abas.map((a) => ({
      chave: a.chave,
      rotulo: a.rotulo,
      icone: a.icone,
      perm: a.perm ?? null,
      escondida: Boolean(a.escondida),
    })),
  };
}
const ordenado = (o) =>
  Object.fromEntries(
    Object.keys(o)
      .sort()
      .map((k) => [k, o[k]]),
  );
comparar('PAINEIS_DOS_MODULOS', ordenado(paineisTs), ordenado(paineisPhp));

if (diferencas.length > 0) {
  console.error('O catálogo do TypeScript diverge de modules/*/module.php:');
  for (const d of diferencas) console.error(`  - ${d}`);
  console.error(
    'Acerte o TypeScript (catalogo.ts, paineis.ts) ou o module.php. `node scripts/conferir-catalogo.mjs --mostrar` imprime o catalogo.ts que os module.php implicam.',
  );
  process.exit(1);
}
console.log(
  `catálogo do TypeScript igual ao dos module.php (${modulos.length} módulos, ${ts.PERM_KEYS.length} permissões, ${Object.keys(paineisPhp).length} painéis).`,
);
