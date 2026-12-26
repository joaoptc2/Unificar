/**
 * Contratos da busca global do RH, parte (d) (docs/porte-rh-parte-d.md,
 * RHD44, RHD45, DR309): termo no corpo de um POST, tetos e itens estritos
 * (nunca CPF, e-mail, telefone ou nascimento no JSON — XR309).
 */
import { z } from 'zod';
import type { ParteDoRh } from './minhaArea';

export const LIMITES_BUSCA_RH = { minimo: 2, maximo: 100, porGrupo: 5 } as const;

export interface GrupoBuscaRh {
  readonly id: string;
  readonly rotulo: string;
  readonly icone: string;
  /** Qualquer uma destas chaves do RH libera o grupo. */
  readonly perms: readonly string[];
  readonly parte: ParteDoRh;
}

/** Grupos na ordem de C/SearchController.php:35-125. */
export const GRUPOS_BUSCA_RH = [
  { id: 'funcionarios', rotulo: 'Funcionários', icone: 'bi-people', perms: ['employees.view'], parte: 'd' },
  {
    id: 'vencimentos',
    rotulo: 'Vencimentos',
    icone: 'bi-clock-history',
    perms: ['expirations.view'],
    parte: 'd',
  },
  { id: 'agenda', rotulo: 'Agenda', icone: 'bi-calendar3', perms: ['schedules.view'], parte: 'd' },
  {
    id: 'candidatos',
    rotulo: 'Candidatos',
    icone: 'bi-person-badge',
    perms: ['recruitment.view', 'talent_pool.view'],
    parte: 'c',
  },
] as const satisfies readonly GrupoBuscaRh[];

export const BuscaEntrada = z.strictObject({
  termo: z
    .string()
    .trim()
    .refine(
      (s) => {
        const n = [...s].length;
        return n >= LIMITES_BUSCA_RH.minimo && n <= LIMITES_BUSCA_RH.maximo;
      },
      { error: 'Informe um termo de 2 a 100 caracteres.' },
    ),
});
export type BuscaEntrada = z.infer<typeof BuscaEntrada>;

/** Item estrito: só título, subtítulo e destino. */
export const ItemBusca = z.strictObject({
  titulo: z.string(),
  subtitulo: z.string(),
  url: z.string(),
});
export type ItemBusca = z.infer<typeof ItemBusca>;

export const GrupoBusca = z.strictObject({
  id: z.string(),
  rotulo: z.string(),
  icone: z.string(),
  itens: z.array(ItemBusca).max(LIMITES_BUSCA_RH.porGrupo),
});

export const BuscaResposta = z.strictObject({
  grupos: z.array(GrupoBusca),
  termo: z.string(),
});
export type BuscaResposta = z.infer<typeof BuscaResposta>;
