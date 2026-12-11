/**
 * Pasta que faz o papel do uploads/ do PHP no e2e (UPLOADS_DIR da API).
 * Uma por porta, para duas execuções em paralelo não se misturarem.
 *
 * O PHP calcula a pasta de uploads a partir da raiz pública (UPLOADS_PATH =
 * <raiz servida>/uploads, core/bootstrap.php), então o e2e serve o PHP de uma
 * raiz pública temporária — a pasta-mãe desta — com cópias dos pontos de
 * entrada (index.php, localizar.php, cron.php) e o código no repositório
 * (UNIFICAR_APP): o PHP e a API gravam e leem a MESMA pasta (os arquivos de
 * Documentos e as imagens dos layouts), como no servidor, e nenhum teste
 * grava em <repositório>/uploads (docs/porte-documentos.md, §7.5).
 */
import { copyFileSync, existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const UPLOADS_E2E = join(tmpdir(), `unificar-e2e-${Number(process.env.E2E_PORT ?? 3100)}`, 'uploads');

/** A raiz pública do PHP no e2e: o uploads/ dela é o UPLOADS_E2E. */
export const RAIZ_PUBLICA_E2E = dirname(UPLOADS_E2E);

/** Monta (ou atualiza) a raiz pública temporária do PHP a partir do repositório. */
export function montarRaizPublica(repositorio: string): void {
  mkdirSync(join(UPLOADS_E2E, 'layouts'), { recursive: true });
  mkdirSync(join(UPLOADS_E2E, 'documentos'), { recursive: true });
  mkdirSync(join(RAIZ_PUBLICA_E2E, 'storage', 'logs'), { recursive: true });
  for (const arquivo of ['index.php', 'localizar.php', 'cron.php']) {
    copyFileSync(join(repositorio, arquivo), join(RAIZ_PUBLICA_E2E, arquivo));
  }
  if (!existsSync(join(RAIZ_PUBLICA_E2E, 'assets'))) {
    symlinkSync(join(repositorio, 'assets'), join(RAIZ_PUBLICA_E2E, 'assets'));
  }
}

/** Variáveis do PHP servido dessa raiz: o código e o config continuam no repositório. */
export function ambienteDoPhp(repositorio: string): Record<string, string> {
  return {
    UNIFICAR_APP: repositorio,
    UNIFICAR_CONFIG: join(repositorio, 'config', 'config.php'),
    UNIFICAR_PUBLIC: RAIZ_PUBLICA_E2E,
  };
}
