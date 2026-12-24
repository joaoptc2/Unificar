/**
 * Atualizações de banco (AD93–AD102; XA24) — docs/porte-administracao.md.
 * A tela só lê; quem aplica é o comando do servidor (dist/migracoes.js).
 */
import { z } from 'zod';
import { DataHoraBanco, cortarCaracteres } from './comum';

/**
 * Códigos de erro tolerados (N/Migrations.php:25-34): o comando já foi
 * aplicado antes (tabela, coluna, índice ou chave já existe ou já foi
 * removida). O 1005 só com "121" na mensagem (chave estrangeira repetida).
 */
export const CODIGOS_TOLERADOS = [1050, 1060, 1061, 1062, 1068, 1091, 1826, 1022] as const;

export function erroToleradoNaMigracao(codigo: number, mensagem: string): boolean {
  if ((CODIGOS_TOLERADOS as readonly number[]).includes(codigo)) return true;
  return codigo === 1005 && mensagem.includes('121');
}

/** Nota gravada em schema_migrations (N/Migrations.php:166-170). */
export function notaDaMigracao(comandos: number, pulados: number): string {
  return `${comandos} statements; ${pulados} pulados`;
}

/** Nota das marcadas sem aplicar (N/Migrations.php:192-203; instalação). */
export const NOTA_INSTALACAO = 'instalação';

/**
 * Trecho do comando nas mensagens (N/Migrations.php:156): o \s do PCRE sem
 * /u (só espaço, \t, \n, \v, \f e \r) juntado num espaço e mb_substr de 90.
 */
export function trechoDoComando(comando: string): string {
  return cortarCaracteres(comando.replace(/[ \t\n\v\f\r]+/g, ' '), 90);
}

/** Validade do aviso de pendência no topo (N/Migrations.php:106-123): 5 minutos. */
export const CACHE_PENDENCIA_S = 300;

/** O comando que a tela mostra para aplicar (XA24). */
export const COMANDO_APLICAR = 'sudo unificar-migrar --aplicar';

export const ArquivoMigracao = z.object({
  arquivo: z.string(),
  aplicada: z.boolean(),
  aplicadaEm: DataHoraBanco.nullable(),
  notas: z.string().nullable(),
});
export type ArquivoMigracao = z.infer<typeof ArquivoMigracao>;

export const EstadoMigracoes = z.object({
  /** Sem a pasta, nada pode ser afirmado (AD94; N/HealthCheck.php:86-98). */
  pastaEncontrada: z.boolean(),
  arquivos: z.array(ArquivoMigracao),
  pendentes: z.number().int().nonnegative(),
  comando: z.string(),
});
export type EstadoMigracoes = z.infer<typeof EstadoMigracoes>;

const ehDigito = (c: number) => c >= 0x30 && c <= 0x39;
// isspace() do C: espaço, \t, \n, \v, \f e \r.
const ehEspaco = (c: number) => c === 0x20 || (c >= 0x09 && c <= 0x0d);

/**
 * strnatcmp_ex do PHP (ext/standard/strnatcmp.c), sensível a maiúsculas, o
 * comparador do natsort (N/Migrations.php:76-79): byte a byte sobre o UTF-8
 * (maiúscula antes de minúscula, '-' antes de '.' antes de '_'), dígitos
 * comparados como número, zeros à esquerda ignorados só no começo do texto e
 * espaços seguidos pulados. O localeCompare do ICU, usado antes, ordenava
 * maiúsculas e pontuação de outro jeito (fid1-01 da revisão da etapa 3).
 */
export function ordemNatural(a: string, b: string): number {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  const xl = x.length;
  const yl = y.length;
  if (xl === 0 || yl === 0) return xl === yl ? 0 : xl > yl ? 1 : -1;
  const em = (v: Uint8Array, i: number) => (i < v.length ? v[i]! : 0);
  let ai = 0;
  let bi = 0;
  // compare_left (números com zero na frente: o primeiro dígito diferente decide)
  // e compare_right (o maior número de dígitos vence; empate, o primeiro diferente).
  const comparar = (esquerda: boolean): number => {
    let vies = 0;
    for (; ; ai++, bi++) {
      const fimA = ai >= xl || !ehDigito(x[ai]!);
      const fimB = bi >= yl || !ehDigito(y[bi]!);
      if (fimA && fimB) return vies;
      if (fimA) return -1;
      if (fimB) return 1;
      if (x[ai]! !== y[bi]!) {
        const d = x[ai]! < y[bi]! ? -1 : 1;
        if (esquerda) return d;
        if (vies === 0) vies = d;
      }
    }
  };
  let inicio = true;
  for (;;) {
    let ca = em(x, ai);
    let cb = em(y, bi);
    while (inicio && ca === 0x30 && ai + 1 < xl && ehDigito(x[ai + 1]!)) ca = em(x, ++ai);
    while (inicio && cb === 0x30 && bi + 1 < yl && ehDigito(y[bi + 1]!)) cb = em(y, ++bi);
    inicio = false;
    while (ehEspaco(ca)) ca = em(x, ++ai);
    while (ehEspaco(cb)) cb = em(y, ++bi);
    if (ehDigito(ca) && ehDigito(cb)) {
      const r = comparar(ca === 0x30 || cb === 0x30);
      if (r !== 0) return r;
      if (ai >= xl && bi >= yl) return 0;
      if (ai >= xl) return -1;
      if (bi >= yl) return 1;
      ca = em(x, ai);
      cb = em(y, bi);
    }
    if (ca < cb) return -1;
    if (ca > cb) return 1;
    ai++;
    bi++;
    if (ai >= xl && bi >= yl) return 0;
    if (ai >= xl) return -1;
    if (bi >= yl) return 1;
  }
}

/** Ordem de bytes do UTF-8 (a do glob() do PHP com LC_COLLATE=C). */
function ordemDeBytes(a: string, b: string): number {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
  return x.length - y.length;
}

/**
 * glob('*.sql') + natsort do PHP (N/Migrations.php:66-79): sem os nomes que
 * começam com ponto (o glob não os pega), na ordem de bytes do glob e depois
 * na ordem natural, estável (o zend_sort do PHP 8 é estável; os empates do
 * strnatcmp, como "01" e "1", ficam na ordem do glob).
 */
export function ordenarComoNatsort(nomes: readonly string[]): string[] {
  return nomes
    .filter((n) => !n.startsWith('.'))
    .sort(ordemDeBytes)
    .sort(ordemNatural);
}
