/**
 * Apoio dos e2e da Aparência (docs/porte-aparencia.md §7.4): os testes mudam
 * a marca de verdade — as linhas `brand.*` e `org_name` de settings, os temas
 * de brand_themes, uma segunda unidade em doc_hospitals e as imagens em
 * <uploads>/branding — e devolvem tudo como estava no fim.
 *
 * Antes da primeira mudança, as linhas da marca vão para um arquivo na raiz
 * temporária do e2e (`guardarAparencia`); o fim do spec as devolve e apaga o
 * arquivo (`devolverAparencia`). Se a execução for cortada no meio, o arquivo
 * fica, e o preparar.ts da próxima devolve a marca antes de tudo — nenhum
 * outro spec encontra o portal com a cor, o formato do Início ou o modo do
 * menu que estes testes deixaram.
 *
 * Os dois specs da Aparência mudam a mesma marca que todas as telas mostram:
 * rodam no fim da suíte, um de cada vez (projeto `exclusivos` do
 * playwright.config.ts), também com `--workers=2`.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { abrirBanco } from './banco';
import { RAIZ_PUBLICA_E2E, UPLOADS_E2E } from './uploads';

type Pool = ReturnType<typeof abrirBanco>['pool'];

const ARQUIVO = join(RAIZ_PUBLICA_E2E, 'aparencia-guardada.json');

/** Início do nome das unidades criadas pelos testes. */
export const PREFIXO_UNIDADE = 'E2E Unidade';

interface Guardado {
  linhas: { chave: string; valor: string | null }[];
  /** O maior id de brand_themes antes dos testes: os de depois são deles. */
  ultimoTema: number;
}

const DA_MARCA = "setting_key LIKE 'brand.%' OR setting_key = 'org_name'";

/** Guarda as linhas da marca (devolvendo antes o que uma execução cortada deixou). */
export async function guardarAparencia(pool: Pool): Promise<void> {
  await devolverAparencia(pool);
  const [linhas] = (await pool.query(
    `SELECT setting_key AS chave, setting_value AS valor FROM settings WHERE ${DA_MARCA}`,
  )) as unknown as [{ chave: string; valor: string | null }[]];
  const [temas] = (await pool.query('SELECT COALESCE(MAX(id), 0) AS n FROM brand_themes')) as unknown as [
    { n: number }[],
  ];
  const guardado: Guardado = { linhas, ultimoTema: Number(temas[0]?.n ?? 0) };
  // Contra um servidor externo (E2E_URL) a raiz temporária não é montada.
  mkdirSync(RAIZ_PUBLICA_E2E, { recursive: true });
  writeFileSync(ARQUIVO, JSON.stringify(guardado));
}

/** Devolve a marca guardada (nada a fazer sem o arquivo) e apaga o que os testes criaram. */
export async function devolverAparencia(pool: Pool): Promise<void> {
  if (!existsSync(ARQUIVO)) return;
  const guardado = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as Guardado;
  await pool.query(`DELETE FROM settings WHERE ${DA_MARCA}`);
  for (const l of guardado.linhas) {
    await pool.query('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)', [l.chave, l.valor]);
  }
  await pool.query('DELETE FROM brand_themes WHERE id > ?', [guardado.ultimoTema]);
  await pool.query('DELETE FROM doc_hospitals WHERE name LIKE ?', [`${PREFIXO_UNIDADE}%`]);
  rmSync(join(UPLOADS_E2E, 'branding'), { recursive: true, force: true });
  rmSync(ARQUIVO, { force: true });
}

/** Grava uma chave da marca direto no banco (o que a tela grava, sem passar por ela). */
export async function gravarChaveDaMarca(pool: Pool, chave: string, valor: string | null): Promise<void> {
  await pool.query(
    `INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [`brand.${chave}`, valor],
  );
}

/** Volta a marca ao padrão (sem linhas brand.*), como no banco recém-criado. */
export async function marcaPadrao(pool: Pool): Promise<void> {
  await pool.query("DELETE FROM settings WHERE setting_key LIKE 'brand.%'");
}
