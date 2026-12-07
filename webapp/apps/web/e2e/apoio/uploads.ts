/**
 * Pasta que faz o papel do uploads/ do PHP no e2e (UPLOADS_DIR da API).
 * Uma por porta, para duas execuções em paralelo não se misturarem.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const UPLOADS_E2E = join(tmpdir(), `unificar-e2e-${Number(process.env.E2E_PORT ?? 3100)}`, 'uploads');
