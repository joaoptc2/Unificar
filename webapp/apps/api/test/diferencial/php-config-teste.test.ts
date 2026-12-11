/**
 * O config do PHP nos testes — F1 da conferência final
 * (docs/porte-documentos.md, §21.5).
 *
 * O config/config.php fica fora do git. Numa cópia limpa (um clone, um
 * worktree), só havia o config.example.php, que fixa o banco
 * 'portal_unificado': os apoios apontavam o PHP para <repositório>/config/
 * config.php, o bootstrap caía no exemplo e os diferenciais e os de
 * interoperação quebravam com "Unknown database 'portal_unificado'", sem
 * dizer por quê. Agora o PHP de todo teste lê o config versionado
 * (test/apoio/config-teste.php), que pega o banco de UNIFICAR_DB_NAME, e o
 * ServidorPhp recusa subir, com a causa, quando o config não lê o banco do
 * teste.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const aqui = dirname(fileURLToPath(import.meta.url));
const CONFIG_VERSIONADO = resolve(aqui, '../apoio/config-teste.php');
const BANCO_SONDA = 'unificar_sonda_config_f1';
const pasta = mkdtempSync(join(tmpdir(), 'unificar-config-f1-'));

afterAll(() => rmSync(pasta, { recursive: true, force: true }));

/** Sobe o ServidorPhp; se ele subir (o que não deveria), para antes de devolver. */
async function subirEParar(ambiente: Record<string, string>): Promise<void> {
  const servidor = await ServidorPhp.iniciar(BANCO_SONDA, ambiente);
  await servidor.parar();
}

/** Os .ts de uma pasta, recursivamente (sem node_modules). */
function arquivosTs(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (nome === 'node_modules') return [];
    if (statSync(caminho).isDirectory()) return arquivosTs(caminho);
    return nome.endsWith('.ts') ? [caminho] : [];
  });
}

describe('config do PHP nos testes (F1 da conferência final)', () => {
  it('um subprocesso PHP do vitest carrega o config versionado e lê o banco de UNIFICAR_DB_NAME', () => {
    const saida = execFileSync(
      process.env.PHP_BIN ?? 'php',
      [
        '-r',
        `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
         echo json_encode(['arquivo' => CONFIG_FILE, 'banco' => Core\\Config::get('db.name')]);`,
      ],
      { cwd: RAIZ, encoding: 'utf8', env: { ...process.env, UNIFICAR_DB_NAME: BANCO_SONDA } },
    );
    expect(JSON.parse(saida)).toEqual({ arquivo: CONFIG_VERSIONADO, banco: BANCO_SONDA });
  });

  it('nenhum apoio nem teste (vitest e e2e) aponta o PHP para o config/config.php da máquina', () => {
    const pastas = [resolve(aqui, '..'), resolve(RAIZ, 'webapp/apps/web/e2e')];
    const config =
      /join\([^)]*['"]config\/config\.php['"]\)|join\([^)]*['"]config['"],\s*['"]config\.php['"]\)/;
    const achados = pastas
      .flatMap(arquivosTs)
      .filter((arquivo) => config.test(readFileSync(arquivo, 'utf8')))
      .map((arquivo) => arquivo.slice(RAIZ.length + 1));
    expect(achados).toEqual([]);
  });

  it('o ServidorPhp recusa subir, com a causa, quando o config não lê o banco do teste', async () => {
    const fixo = join(pasta, 'config-fixo.php');
    writeFileSync(
      fixo,
      `<?php
$c = require ${JSON.stringify(CONFIG_VERSIONADO)};
$c['db']['name'] = 'portal_unificado';
return $c;
`,
    );
    const t0 = Date.now();
    await expect(subirEParar({ UNIFICAR_CONFIG: fixo })).rejects.toThrow(
      /lê o banco "portal_unificado", não "unificar_sonda_config_f1"[\s\S]*UNIFICAR_DB_NAME/,
    );
    // Cedo: antes de subir o php -S e esperar o login responder.
    expect(Date.now() - t0).toBeLessThan(5_000);
  });

  it('… e quando o config apontado não existe', async () => {
    const inexistente = join(pasta, 'nao-existe', 'config.php');
    await expect(subirEParar({ UNIFICAR_CONFIG: inexistente })).rejects.toThrow(/não existe/);
  });
});
