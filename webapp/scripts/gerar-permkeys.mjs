#!/usr/bin/env node
/**
 * Gera packages/shared/src/permissoes/catalogo.gerado.ts a partir dos
 * manifestos PHP (modules/<slug>/module.php) e, para os módulos cuja fonte
 * já passou ao TypeScript (FONTE_TS abaixo), das permissões e presets do
 * catálogo TS do módulo.
 *
 * Por que gerar e não escrever à mão: enquanto o PHP estiver no ar, o
 * module.php é a fonte do catálogo de permissões — é dele que a tela
 * Administração > Permissões lê e grava. Uma cópia à mão no TypeScript
 * deixaria o servidor novo aceitar (ou recusar) chaves que o PHP não conhece.
 * O tipo PermKey sai daqui como uma união literal: uma rota que declare uma
 * permissão inexistente não compila.
 *
 * Uso:
 *   node scripts/gerar-permkeys.mjs              grava o arquivo
 *   node scripts/gerar-permkeys.mjs --verificar  sai com código 1 se o
 *                                               arquivo versionado estiver
 *                                               desatualizado (CI e testes)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raizWebapp = resolve(aqui, '..');
const destino = resolve(raizWebapp, 'packages/shared/src/permissoes/catalogo.gerado.ts');
const verificar = process.argv.includes('--verificar');

const php = process.env.PHP_BIN || 'php';
const json = execFileSync(php, [resolve(aqui, 'exportar-manifestos.php')], { encoding: 'utf8' });
const { modulos } = JSON.parse(json);

/**
 * Módulos cuja FONTE do catálogo (permissões e presets) deixou de ser o
 * module.php e passou a ser um arquivo TypeScript (migração total, §6,
 * item 20): a Manutenção desde a etapa 7 (docs/porte-manutencao.md MA2).
 * Nome, ícone, descrição e as marcas continuam vindo do manifesto. Enquanto
 * o PHP existir, o TS é conferido contra o module.php aqui (o gerador
 * recusa gerar se divergirem) e no teste packages/shared/test/manutencao.test.ts.
 * O Node lê o .ts direto (remoção de tipos do Node 22).
 */
const FONTE_TS = {
  manutencao: {
    arquivo: resolve(raizWebapp, 'packages/shared/src/manutencao/catalogo.ts'),
    permissoes: 'PERMISSOES_MANUTENCAO',
    presets: 'PRESETS_MANUTENCAO',
  },
};
for (const m of modulos) {
  const fonte = FONTE_TS[m.slug];
  if (!fonte) continue;
  const ts = await import(fonte.arquivo);
  const permissoes = ts[fonte.permissoes];
  const presets = ts[fonte.presets];
  if (
    JSON.stringify(permissoes) !== JSON.stringify(m.permissoes) ||
    JSON.stringify(presets) !== JSON.stringify(m.presets)
  ) {
    console.error(
      `O catálogo TS de ${m.slug} (${fonte.arquivo}) diverge do module.php: altere os dois juntos enquanto o PHP existir.`,
    );
    process.exit(1);
  }
  m.permissoes = permissoes;
  m.presets = presets;
  m.fonteTs = true;
}

/** Literal de string TS (aspas simples, com escape). */
const lit = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
/** Chave de objeto: identificador simples quando possível. */
const chave = (s) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s) ? s : lit(s));

const linhas = [];
linhas.push('// ARQUIVO GERADO por webapp/scripts/gerar-permkeys.mjs a partir de modules/*/module.php');
linhas.push('// (permissões e presets da manutenção: packages/shared/src/manutencao/catalogo.ts).');
linhas.push('// NÃO EDITE À MÃO: altere a fonte e rode `pnpm gerar:permkeys`.');
linhas.push('// O teste `verificar:permkeys` falha quando este arquivo fica para trás.');
linhas.push('');
linhas.push('export const CATALOGO = {');
const permKeys = [];
for (const m of modulos) {
  linhas.push(`  ${chave(m.slug)}: {`);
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
      permKeys.push(`${m.slug}:${recurso}.${acao}`);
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
linhas.push(`export const SLUGS = [${modulos.map((m) => lit(m.slug)).join(', ')}] as const;`);
linhas.push('');
linhas.push('/** Toda permissão existente, no formato "<módulo>:<recurso>.<ação>". */');
linhas.push('export type PermKey =');
for (const [i, pk] of permKeys.entries()) {
  linhas.push(`  | ${lit(pk)}${i === permKeys.length - 1 ? ';' : ''}`);
}
linhas.push('');
linhas.push('export const PERM_KEYS: readonly PermKey[] = [');
for (const pk of permKeys) linhas.push(`  ${lit(pk)},`);
linhas.push('];');
linhas.push('');

const conteudo = linhas.join('\n');

if (verificar) {
  let atual = '';
  try {
    atual = readFileSync(destino, 'utf8');
  } catch {
    // ausente conta como desatualizado
  }
  if (atual !== conteudo) {
    console.error(
      'catalogo.gerado.ts está desatualizado em relação a modules/*/module.php. Rode: pnpm gerar:permkeys',
    );
    process.exit(1);
  }
  console.log(`catalogo.gerado.ts em dia (${modulos.length} módulos, ${permKeys.length} permissões).`);
} else {
  writeFileSync(destino, conteudo);
  console.log(`Gerado ${destino} (${modulos.length} módulos, ${permKeys.length} permissões).`);
}
