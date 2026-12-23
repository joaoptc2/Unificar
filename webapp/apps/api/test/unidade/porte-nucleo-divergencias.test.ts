/**
 * A especificação do núcleo promete (docs/porte-nucleo.md §15.6, §16.3,
 * §17.3, §18.3) que cada divergência deliberada da §5 (XN1, XN2, ...) tem um
 * comentário no código que a cita — é por ele que quem mexe no código acha o
 * porquê, e por ele que a revisão confere que a divergência ainda existe. A
 * conferência final da etapa 1 achou três sem citação nenhuma (XN20, XN29 e
 * XN30) e uma citada só no deploy, longe do código que a faz (XN28): este
 * teste amarra a promessa. Divergência nova na tabela sem comentário no
 * código, ou citação de um XN que a tabela não tem, falha aqui.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const ESPEC = join(RAIZ, 'webapp/docs/porte-nucleo.md');

/** Onde o código do núcleo mora: a API, a web, os pacotes e a publicação. */
const PASTAS = [
  'webapp/apps/api/src',
  'webapp/apps/web/src',
  'webapp/packages/shared/src',
  'webapp/packages/db/src',
  'deploy/vps',
];
const EXTENSOES = /\.(ts|tsx|sh|sql|txt|service|timer|conf|modelo)$/;

function arquivos(pasta: string): string[] {
  const r: string[] = [];
  for (const nome of readdirSync(pasta)) {
    if (nome === 'node_modules' || nome === 'dist') continue;
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) r.push(...arquivos(caminho));
    else if (EXTENSOES.test(nome)) r.push(caminho);
  }
  return r;
}

/** Os XN da tabela da §5 (as linhas que começam por "| XN<n> |"). */
function divergenciasDaEspecificacao(): string[] {
  const texto = readFileSync(ESPEC, 'utf8');
  const inicio = texto.indexOf('\n## 5. Divergências deliberadas');
  const fim = texto.indexOf('\n## 6. ', inicio);
  expect(inicio, 'a §5 da especificação sumiu').toBeGreaterThan(0);
  return [...texto.slice(inicio, fim).matchAll(/^\| (XN\d+) +\|/gm)].map((m) => m[1]!);
}

/** Cada XN citado no código, com um arquivo onde aparece. */
function citacoesNoCodigo(): Map<string, string> {
  const citados = new Map<string, string>();
  for (const pasta of PASTAS) {
    for (const arquivo of arquivos(join(RAIZ, pasta))) {
      for (const m of readFileSync(arquivo, 'utf8').matchAll(/\bXN(\d+)\b/g)) {
        const id = `XN${m[1]}`;
        if (!citados.has(id)) citados.set(id, arquivo.slice(RAIZ.length + 1));
      }
    }
  }
  return citados;
}

describe('divergências deliberadas do núcleo (porte-nucleo.md §5)', () => {
  const tabela = divergenciasDaEspecificacao();
  const citados = citacoesNoCodigo();

  it('a tabela vai de XN1 ao último sem buraco nem repetição', () => {
    expect(tabela.length).toBeGreaterThanOrEqual(30);
    expect(tabela).toEqual(tabela.map((_, i) => `XN${i + 1}`));
  });

  it('cada XN da tabela tem um comentário no código que o cita', () => {
    expect(tabela.filter((id) => !citados.has(id))).toEqual([]);
  });

  it('nenhum comentário cita um XN que a tabela não tem', () => {
    const naTabela = new Set(tabela);
    expect([...citados.entries()].filter(([id]) => !naTabela.has(id))).toEqual([]);
  });
});
