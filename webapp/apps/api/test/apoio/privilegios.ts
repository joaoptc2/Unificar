/**
 * As listas de privilégios do MariaDB de deploy/vps/mariadb (o mesmo formato
 * que o lib/webapp.sh lê): "tabela privilégios [origem]", com "#" de
 * comentário e "-" para nenhum privilégio.
 */
import { readFileSync } from 'node:fs';

export interface LinhaDePrivilegio {
  tabela: string;
  privilegios: string;
  origem?: string;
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
