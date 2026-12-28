/**
 * As listas de privilégios do MariaDB de deploy/vps/mariadb (o mesmo formato
 * que o lib/webapp.sh lê): "tabela privilégios [origem]", com "#" de
 * comentário e "-" para nenhum privilégio.
 *
 * Origens da webapp-privilegios.txt: "drizzle", "sql-opcional", "visao" e
 * "migracao-do-d" (etapa 11, webapp/docs/virada.md V6): uma linha a mais da
 * tabela, só com o que nasce nas migrações do D (sql/migrations/node/). Os
 * GRANT do MariaDB somam; juntarPorTabela devolve o que a tabela recebe com
 * todas as linhas dela.
 */
import { readFileSync } from 'node:fs';

export const ORIGENS = ['drizzle', 'sql-opcional', 'visao', 'migracao-do-d'] as const;
export type OrigemDoPrivilegio = (typeof ORIGENS)[number];

export interface LinhaDePrivilegio {
  tabela: string;
  privilegios: string;
  origem?: string;
}

/**
 * As operações de cada tabela somando as linhas dela (a "drizzle" e a
 * "migracao-do-d" de rh_schedules, por exemplo): colunas unidas, e a
 * operação na tabela inteira prevalece sobre a por coluna.
 */
export function juntarPorTabela(
  lista: readonly LinhaDePrivilegio[],
): Map<string, Record<string, string[] | 'tabela'>> {
  const mapa = new Map<string, Record<string, string[] | 'tabela'>>();
  for (const l of lista) {
    if (l.privilegios === '-') {
      if (!mapa.has(l.tabela)) mapa.set(l.tabela, {});
      continue;
    }
    const atual = mapa.get(l.tabela) ?? {};
    for (const [op, cols] of Object.entries(privilegiosPorOperacao(l.privilegios))) {
      const antes = atual[op];
      atual[op] =
        antes === 'tabela' || cols === 'tabela'
          ? 'tabela'
          : [...(antes ?? []), ...cols.filter((c) => !antes?.includes(c))];
    }
    mapa.set(l.tabela, atual);
  }
  return mapa;
}

/** As colunas citadas numa linha ("SELECT(a,b),INSERT(c)" → a, b, c). */
export function colunasCitadas(texto: string): string[] {
  const r = new Set<string>();
  for (const cols of Object.values(privilegiosPorOperacao(texto)))
    if (cols !== 'tabela') for (const c of cols) r.add(c);
  return [...r];
}

export function lerListaDePrivilegios(arquivo: URL): LinhaDePrivilegio[] {
  return readFileSync(arquivo, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
    .map((l) => {
      const [tabela, privilegios, origem] = l.split(/\s+/);
      return { tabela: tabela!, privilegios: privilegios!, ...(origem ? { origem } : {}) };
    });
}

/** O mesmo que privilegios_sql do lib/webapp.sh (só SELECT/INSERT/UPDATE/DELETE). */
export function privilegiosEmSql(texto: string): string {
  const partes: string[] = [];
  const re = /([A-Z]+)(?:\(([a-z0-9_,]+)\))?(?:,|$)/y;
  let m: RegExpExecArray | null;
  while (re.lastIndex < texto.length && (m = re.exec(texto))) {
    if (!/^(SELECT|INSERT|UPDATE|DELETE)$/.test(m[1]!)) throw new Error(`privilégio não permitido: ${m[1]}`);
    partes.push(
      m[2]
        ? `${m[1]} (${m[2]
            .split(',')
            .map((c) => `\`${c}\``)
            .join(', ')})`
        : m[1]!,
    );
  }
  if (re.lastIndex !== texto.length) throw new Error(`privilégios ilegíveis: ${texto}`);
  return partes.join(', ');
}

/** "SELECT(a,b),INSERT,DELETE" → { SELECT: ['a','b'], INSERT: 'tabela', DELETE: 'tabela' }. */
export function privilegiosPorOperacao(texto: string): Record<string, string[] | 'tabela'> {
  const r: Record<string, string[] | 'tabela'> = {};
  for (const m of texto.matchAll(/([A-Z]+)(?:\(([a-z0-9_,]+)\))?(?:,|$)/g)) {
    r[m[1]!] = m[2] ? m[2].split(',') : 'tabela';
  }
  return r;
}
