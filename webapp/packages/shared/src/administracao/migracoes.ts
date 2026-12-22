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

/** Ordem natural dos arquivos (natsort do PHP, N/Migrations.php:76-79). */
export function ordemNatural(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}
