/**
 * Checkup do sistema, reescrito para o VPS (AD103, AD104; XA25) —
 * docs/porte-administracao.md.
 */
import { z } from 'zod';
import { ItemVerificacao, type NivelVerificacao } from './comum';

/** Os grupos, na ordem da tela; "Node e serviços" toma o lugar de "PHP e extensões". */
export const GRUPOS_CHECKUP = {
  banco: { rotulo: 'Banco de dados', icone: 'bi-database' },
  node: { rotulo: 'Node e serviços', icone: 'bi-hdd-network' },
  arquivos: { rotulo: 'Pastas e arquivos', icone: 'bi-folder' },
  seguranca: { rotulo: 'Segurança', icone: 'bi-shield-lock' },
  rotinas: { rotulo: 'Rotinas e e-mail', icone: 'bi-clock-history' },
  backup: { rotulo: 'Backup', icone: 'bi-hdd-stack' },
} as const;
export type GrupoCheckup = keyof typeof GRUPOS_CHECKUP;
export const NOMES_GRUPOS_CHECKUP = Object.keys(GRUPOS_CHECKUP) as GrupoCheckup[];

export const Checkup = z.object({
  grupos: z.array(
    z.object({
      chave: z.enum(NOMES_GRUPOS_CHECKUP as [GrupoCheckup, ...GrupoCheckup[]]),
      itens: z.array(ItemVerificacao),
    }),
  ),
  verificadoEm: z.string(),
});
export type Checkup = z.infer<typeof Checkup>;

/** Limites do checkup no app (AD103). */
export const LIMITES_CHECKUP = {
  adminsAviso: 5,
  discoAvisoPct: 10,
  discoErroPct: 5,
  backupOkHoras: 26,
  backupAvisoHoras: 50,
  filaParadaHoras: 24,
} as const;

/** Contagem por nível e o título do resumo (C/admin.php:1597-1614). */
export function resumoDoCheckup(itens: readonly { nivel: NivelVerificacao }[]): {
  contagem: Record<NivelVerificacao, number>;
  titulo: string;
  nivel: 'erro' | 'aviso' | 'ok';
} {
  const contagem: Record<NivelVerificacao, number> = { ok: 0, aviso: 0, erro: 0, info: 0 };
  for (const i of itens) contagem[i.nivel]++;
  if (contagem.erro > 0)
    return { contagem, titulo: `${contagem.erro} item(ns) precisam de atenção`, nivel: 'erro' };
  if (contagem.aviso > 0) {
    return {
      contagem,
      titulo: `Nada impede o funcionamento, mas há ${contagem.aviso} recomendação(ões)`,
      nivel: 'aviso',
    };
  }
  return { contagem, titulo: 'Tudo certo', nivel: 'ok' };
}
