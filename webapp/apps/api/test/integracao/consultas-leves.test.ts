/**
 * Lista de documentos, histórico e layouts do editor com o heap curto: as
 * consultas trazem só as colunas que a tela mostra (modulos/intranet/consultas.ts,
 * layoutsAtivosDoEditor). O PHP faz SELECT d.* / v.* / l.*: traz o conteúdo
 * e a capa de cada linha (até 16 MB cada) para montar uma tabela que não os
 * mostra. Lá, o excesso derruba só aquele pedido (memory_limit); no Node, o
 * heap (512 MB na unit) é do processo inteiro, e uma lista de documentos
 * grandes, um histórico com muitas versões grandes ou alguns layouts com
 * imagem embutida no modelo de capa derrubavam a API com todos os pedidos
 * em andamento.
 *
 * Escala: 10 linhas de 8 MB contra um processo filho com 64 MB de heap (a
 * mesma proporção de ~80 versões de 8 MB contra os 512 MB da produção). Cada
 * caso tem um controle — a mesma leitura com todas as colunas — que TEM de
 * estourar o heap: sem isso, o teste não provaria nada.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  layoutsAtivos,
  layoutsAtivosDoEditor,
  listaDeLayouts,
  temModeloDeCapa,
} from '../../src/nucleo/documentos/layouts';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';

const FILHO = fileURLToPath(new URL('../apoio/consultas-filho.ts', import.meta.url));
const P = 'tleve_';
const MB8 = 8 * 1024 * 1024;
const LINHAS = 10;
let amb: AmbienteTeste;
let docHistorico = 0;

function noFilho(qual: string, arg: string) {
  return spawnSync(process.execPath, ['--max-old-space-size=64', '--import', 'tsx', FILHO, qual, arg], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
}

async function limpar() {
  const db = amb.deps.banco.db;
  await db.execute(sql`DELETE FROM intra_documents WHERE title LIKE ${`${P}%`}`);
  await db.execute(sql`DELETE FROM intra_layouts WHERE name LIKE ${`${P}%`}`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  const db = amb.deps.banco.db;
  // O texto grande é gerado no próprio banco (REPEAT): nada de 240 MB pelo protocolo.
  await db.execute(sql`
    INSERT INTO intra_documents (title, content_html, cover_html, public_token, current_version)
    SELECT CONCAT(${`${P}lista_`}, seq), REPEAT('a', ${MB8}), NULL, CONCAT('cc', LPAD(LOWER(HEX(seq)), 30, '0')), 1
    FROM seq_1_to_10`);
  await db.execute(sql`
    INSERT INTO intra_documents (title, content_html, public_token, current_version)
    VALUES (${`${P}historico`}, '<p>atual</p>', REPEAT('f', 32), ${LINHAS})`);
  const [[linha]] = (await db.execute(
    sql`SELECT id FROM intra_documents WHERE title = ${`${P}historico`}`,
  )) as unknown as [[{ id: number }]];
  docHistorico = linha.id;
  await db.execute(sql`
    INSERT INTO intra_document_versions (document_id, version, title, content_html, cover_html)
    SELECT ${docHistorico}, seq, ${`${P}historico`}, REPEAT('a', ${MB8}), NULL FROM seq_1_to_10`);
  await db.execute(sql`
    INSERT INTO intra_layouts (name, kind, active, cover_html)
    SELECT CONCAT(${`${P}layout_`}, seq), 'page', 1, REPEAT('a', ${MB8}) FROM seq_1_to_10`);
}, 120_000);

afterAll(async () => {
  await limpar();
  await amb.encerrar();
});

describe('consultas só com as colunas da tela, com o heap curto', () => {
  it('lista de documentos: 10 documentos de 8 MB com 64 MB de heap', () => {
    const r = noFilho('lista', `${P}lista_`);
    expect(r.stderr).not.toMatch(/heap/i);
    expect(r.stdout.trim()).toBe(`ok ${LINHAS}`);
    const controle = noFilho('controle-lista', `${P}lista_`);
    expect(controle.status).not.toBe(0);
    expect(controle.stderr).toMatch(/heap/i);
  }, 130_000);

  it('histórico: 10 versões de 8 MB com 64 MB de heap', () => {
    const r = noFilho('historico', String(docHistorico));
    expect(r.stderr).not.toMatch(/heap/i);
    expect(r.stdout.trim()).toBe(`ok ${LINHAS}`);
    const controle = noFilho('controle-historico', String(docHistorico));
    expect(controle.status).not.toBe(0);
    expect(controle.stderr).toMatch(/heap/i);
  }, 130_000);

  it('layouts do editor: 10 layouts ativos com modelo de capa de 8 MB com 64 MB de heap', () => {
    const r = noFilho('layouts', `${P}layout_`);
    expect(r.stderr).not.toMatch(/heap/i);
    expect(r.stdout.trim()).toBe(`ok ${LINHAS}`);
    const controle = noFilho('controle-layouts', `${P}layout_`);
    expect(controle.status).not.toBe(0);
    expect(controle.stderr).toMatch(/heap/i);
  }, 130_000);

  it('lista da Administração: os mesmos 10 layouts de 8 MB com 64 MB de heap', () => {
    const r = noFilho('layouts-admin', `${P}layout_`);
    expect(r.stderr).not.toMatch(/heap/i);
    expect(r.stdout.trim()).toBe(`ok ${LINHAS}`);
  }, 130_000);

  it('"Possui modelo de capa" é o !empty() do PHP: NULL, "" e "0" não; " ", "00" e "0 " sim', async () => {
    const db = amb.deps.banco.db;
    const casos: [string | null, boolean][] = [
      [null, false],
      ['', false],
      ['0', false],
      [' ', true],
      ['00', true],
      ['0 ', true],
      ['<p>capa</p>', true],
    ];
    for (const [i, [capa]] of casos.entries()) {
      await db.execute(
        sql`INSERT INTO intra_layouts (name, cover_html) VALUES (${`${P}capa_${i}`}, ${capa})`,
      );
    }
    const linhas = (await listaDeLayouts(db)).filter((l) => l.name.startsWith(`${P}capa_`));
    for (const [i, [capa, esperado]] of casos.entries()) {
      const l = linhas.find((x) => x.name === `${P}capa_${i}`)!;
      expect(temModeloDeCapa(l), JSON.stringify(capa)).toBe(esperado);
    }
  });

  it('layoutsAtivosDoEditor devolve os mesmos layouts, na mesma ordem, que o DocLayout::active portado', async () => {
    const db = amb.deps.banco.db;
    for (const uso of ['page', 'cover', null] as const) {
      const completos = await layoutsAtivos(db, uso);
      const leves = await layoutsAtivosDoEditor(db, uso);
      expect(leves.map((l) => l.id)).toEqual(completos.map((l) => l.id));
      for (const [i, l] of leves.entries()) {
        const c = completos[i]!;
        expect(l).toEqual({
          id: c.id,
          name: c.name,
          kind: c.kind,
          pageSize: c.pageSize,
          orientation: c.orientation,
          marginTop: c.marginTop,
          marginRight: c.marginRight,
          marginBottom: c.marginBottom,
          marginLeft: c.marginLeft,
          fonts: c.fonts,
          fontSizes: c.fontSizes,
          defaultFont: c.defaultFont,
          defaultFontSize: c.defaultFontSize,
          isDefault: c.isDefault,
          active: c.active,
        });
      }
    }
  });
});
