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
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const UPLOADS_E2E = join(tmpdir(), `unificar-e2e-${Number(process.env.E2E_PORT ?? 3100)}`, 'uploads');

/** A raiz pública do PHP no e2e: o uploads/ dela é o UPLOADS_E2E. */
export const RAIZ_PUBLICA_E2E = dirname(UPLOADS_E2E);

/**
 * O config do PHP no e2e: o mesmo versionado dos testes da API, com o banco de
 * UNIFICAR_DB_NAME — não o config/config.php da máquina, que falta num clone
 * novo (docs/porte-documentos.md, §21.5, F1).
 */
export const CONFIG_PHP = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../api/test/apoio/config-teste.php',
);

/** Monta (ou atualiza) a raiz pública temporária do PHP a partir do repositório. */
export function montarRaizPublica(repositorio: string): void {
  mkdirSync(join(UPLOADS_E2E, 'layouts'), { recursive: true });
  mkdirSync(join(UPLOADS_E2E, 'documentos'), { recursive: true });
  mkdirSync(join(RAIZ_PUBLICA_E2E, 'storage', 'logs'), { recursive: true });
  for (const arquivo of ['index.php', 'localizar.php', 'cron.php']) {
    copyFileSync(join(repositorio, arquivo), join(RAIZ_PUBLICA_E2E, arquivo));
  }
  // lstatSync vê o próprio atalho; o existsSync segue o atalho e dá false
  // num atalho quebrado (o de uma rodada anterior que apontava para uma cópia
  // já apagada), e o symlinkSync falhava com EEXIST.
  const atalho = join(RAIZ_PUBLICA_E2E, 'assets');
  const existente = lstatSync(atalho, { throwIfNoEntry: false });
  if (existente?.isSymbolicLink() && !existsSync(atalho)) unlinkSync(atalho);
  if (!lstatSync(atalho, { throwIfNoEntry: false })) {
    symlinkSync(join(repositorio, 'assets'), atalho);
  }
}

/** Variáveis do PHP servido dessa raiz: o código no repositório; o config, o CONFIG_PHP. */
export function ambienteDoPhp(repositorio: string): Record<string, string> {
  return {
    UNIFICAR_APP: repositorio,
    UNIFICAR_CONFIG: CONFIG_PHP,
    UNIFICAR_PUBLIC: RAIZ_PUBLICA_E2E,
  };
}

/**
 * Falha cedo, com a causa, se o PHP do e2e não leria o banco `banco` — sem
 * isto, um config que fixa outro banco só aparecia adiante, como "Unknown
 * database" no php_errors.log e testes de interoperação quebrados.
 */
export function conferirConfigPhp(banco: string): void {
  if (!existsSync(CONFIG_PHP)) throw new Error(`O config do PHP do e2e não existe: ${CONFIG_PHP}.`);
  const lido = execFileSync(
    process.env.PHP_BIN ?? 'php',
    ['-r', 'echo json_encode((require $argv[1])["db"]["name"] ?? null);', '--', CONFIG_PHP],
    { encoding: 'utf8', env: { ...process.env, UNIFICAR_DB_NAME: banco } },
  );
  const nome = JSON.parse(lido) as unknown;
  if (nome !== banco) {
    throw new Error(
      `O config do PHP do e2e (${CONFIG_PHP}) lê o banco ${JSON.stringify(nome)}, não "${banco}": ` +
        'ele tem de ler o nome do banco de UNIFICAR_DB_NAME (webapp/README.md, "Banco e Redis dos testes").',
    );
  }
}
