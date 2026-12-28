/**
 * Gabarito dos endereços antigos do PHP (etapa 11; webapp/docs/virada.md V25;
 * migracao-total.md §7.5): a lista de cada padrão
 * `index.php?m=<módulo>&page|url|a|action=` que os roteadores do PHP aceitam,
 * extraída do CÓDIGO do PHP por `extrair-enderecos.php` (tokenizador, sem
 * executar o portal) e guardada em `enderecos-antigos.json`, regerável
 * enquanto o PHP existir. O teste `tradutor-completo.test.ts` roda pelo
 * gabarito (sem PHP); com o PHP 8.4 no PHP_BIN ele também confere que o
 * gabarito está em dia.
 *
 * Gerar de novo (depois de uma mudança no PHP), ou só conferir:
 *   PHP_BIN=/caminho/php8.4 pnpm gerar:gabarito-enderecos [-- --verificar]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
export const ARQUIVO_GABARITO = resolve(AQUI, 'enderecos-antigos.json');
export const EXTRATOR = resolve(AQUI, 'extrair-enderecos.php');
/** A raiz do repositório (onde moram index.php, core/ e modules/). */
export const RAIZ_DO_PHP = resolve(AQUI, '../../../../../..');

export interface GabaritoEnderecos {
  /** PHP_VERSION de quem gerou. */
  php: string;
  /** padrão (`m=rh&page=employees&action=view`) → arquivo do PHP de onde saiu. */
  padroes: Record<string, string>;
}

export function lerGabarito(): GabaritoEnderecos {
  if (!existsSync(ARQUIVO_GABARITO)) throw new Error(`Falta o gabarito ${ARQUIVO_GABARITO}`);
  return JSON.parse(readFileSync(ARQUIVO_GABARITO, 'utf8')) as GabaritoEnderecos;
}

/** Roda o extrator com o PHP do PHP_BIN (ou `php`) sobre o código do repositório. */
export function extrairComPhp(php = process.env.PHP_BIN ?? 'php'): GabaritoEnderecos {
  const saida = execFileSync(php, [EXTRATOR, RAIZ_DO_PHP], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return JSON.parse(saida) as GabaritoEnderecos;
}

/** As diferenças entre dois conjuntos de padrões (o que falta em cada lado). */
export function diferencas(a: GabaritoEnderecos, b: GabaritoEnderecos): { soNoA: string[]; soNoB: string[] } {
  const ka = new Set(Object.keys(a.padroes));
  const kb = new Set(Object.keys(b.padroes));
  return {
    soNoA: [...ka].filter((k) => !kb.has(k)).sort(),
    soNoB: [...kb].filter((k) => !ka.has(k)).sort(),
  };
}

/** Um token de 64 dígitos hexadecimais fictício (o formato do PHP). */
export const TOKEN_FICTICIO = 'ab'.repeat(32);

/**
 * Os valores fictícios de cada padrão: todo padrão leva `id=1`; os que a tela
 * do PHP só abre com outro parâmetro levam também o dele (sem ele, o tradutor
 * cai na entrada do módulo ou fica sem destino, como o PHP).
 */
export const VALORES_DO_PADRAO: Readonly<Record<string, string>> = {
  'm=auth&a=reset': `token=${TOKEN_FICTICIO}`,
  'm=admin&a=module&slug=documentos&tab=sector_users': 'sector=1',
  'm=chat&page=channels&action=direct': 'user_id=1',
  'm=chat&page=chat&action=channel': 'id=1',
  'm=intranet&page=public': `token=${TOKEN_FICTICIO}`,
  'm=manutencao&page=anonymous-os': `token=${TOKEN_FICTICIO}`,
  'm=manutencao&page=calibration&action=execute': 'equipment_id=1',
  'm=manutencao&page=qr-scan': `token=${TOKEN_FICTICIO}`,
  'm=manutencao&page=track-os': 'token=OS-FICTICIA-0001',
  'm=rh&page=public_recruitment&action=apply': 'job_id=1',
};

/** A query completa de um padrão com os valores fictícios. */
export function consultaDoPadrao(padrao: string): string {
  const extra = VALORES_DO_PADRAO[padrao];
  return `${padrao}&id=1${extra && !extra.startsWith('id=') ? `&${extra}` : ''}`;
}
