/**
 * Inspeções (M/pages/inspections.php; docs/porte-manutencao.md
 * MA253-MA257, DM108, DM109).
 */
import { z } from 'zod';
import { LIMITES_GESTAO_MANUTENCAO, ResultadoPonto, StatusAtivo } from './catalogo';
import {
  CARACTERES_MAX_TEXTO,
  DataHoraBanco,
  IdOuNulo,
  IdRegistro,
  textoAparado,
  textoOuNulo,
} from './comum';
import { TextoDeLinhas } from './gestao';

export const RotaInspecao = z.object({
  id: IdRegistro,
  titulo: z.string(),
  descricao: z.string().nullable(),
  locais: z.array(z.string()),
  status: z.string(),
  /** Inspeções registradas na rota (a confirmação da exclusão, DM108). */
  execucoes: z.number().int().nonnegative(),
});
export type RotaInspecao = z.infer<typeof RotaInspecao>;

export const ListaRotasResposta = z.object({
  itens: z.array(RotaInspecao),
  /** Rotas da unidade (as mostradas são as primeiras, até os tetos de LIMITES_GESTAO_MANUTENCAO). */
  total: z.number().int().nonnegative(),
  cortada: z.boolean(),
});
export type ListaRotasResposta = z.infer<typeof ListaRotasResposta>;

/** Criar (MA254): título aparado; locais uma linha cada (a mensagem é do servidor). */
export const RotaEntrada = z.object({
  titulo: textoAparado(),
  descricao: textoOuNulo(CARACTERES_MAX_TEXTO),
  locais: TextoDeLinhas,
});
export type RotaEntrada = z.input<typeof RotaEntrada>;
export type RotaColetada = z.output<typeof RotaEntrada>;

/** Editar (MA254): com o status no ENUM (XM104). */
export const RotaEdicaoEntrada = RotaEntrada.extend({ status: StatusAtivo.default('active') });
export type RotaEdicaoEntrada = z.input<typeof RotaEdicaoEntrada>;

/** Excluir (DM108): quantas inspeções a tela mostrou na confirmação; se mudou, 409. */
export const ExclusaoRotaEntrada = z.object({
  execucoesConfirmadas: z.number().int().nonnegative(),
});
export type ExclusaoRotaEntrada = z.infer<typeof ExclusaoRotaEntrada>;

export const LinhaInspecao = z.object({
  id: IdRegistro,
  em: DataHoraBanco,
  rota: z.string().nullable(),
  executor: z.string().nullable(),
  pontos: z.number().int().nonnegative(),
  ok: z.number().int().nonnegative(),
  observacao: z.string().nullable(),
  temFoto: z.boolean(),
});
export type LinhaInspecao = z.infer<typeof LinhaInspecao>;

export const ListaInspecoesResposta = z.object({
  itens: z.array(LinhaInspecao),
  inspecoes30Dias: z.number().int().nonnegative(),
  cortada: z.boolean(),
});
export type ListaInspecoesResposta = z.infer<typeof ListaInspecoesResposta>;

/**
 * Um ponto (MA256, XM110): a posição do local na rota (o texto do local vem
 * da rota, não do formulário); status fora dos três vira `na`, como o PHP.
 */
export const PontoInspecaoEntrada = z.object({
  posicao: z.number().int().nonnegative(),
  status: z
    .unknown()
    .optional()
    .transform((v) => {
      const r = ResultadoPonto.safeParse(v);
      return r.success ? r.data : 'na';
    }),
  observacao: textoAparado(CARACTERES_MAX_TEXTO),
});
export type PontoInspecaoEntrada = z.input<typeof PontoInspecaoEntrada>;

/** Registrar inspeção (MA256), em multipart (foto no campo `foto`). */
export const ExecucaoInspecaoEntrada = z.object({
  rotaId: IdOuNulo,
  executor: textoAparado(),
  pontos: z.array(PontoInspecaoEntrada).max(LIMITES_GESTAO_MANUTENCAO.itensMax).default([]),
  observacao: textoOuNulo(CARACTERES_MAX_TEXTO),
  /**
   * web1-01/XM110: os locais que a pessoa viu ao preencher, na ordem. Se a rota
   * mudou no meio (outra pessoa editou), o servidor recusa com 409 em vez de
   * gravar o resultado do ponto N no local que hoje está na posição N. A tela
   * do app sempre manda; sem o campo (cliente antigo), vale a rota atual.
   */
  locais: z.array(z.string().max(CARACTERES_MAX_TEXTO)).max(LIMITES_GESTAO_MANUTENCAO.itensMax).optional(),
});
export type ExecucaoInspecaoEntrada = z.input<typeof ExecucaoInspecaoEntrada>;
export type ExecucaoInspecaoColetada = z.output<typeof ExecucaoInspecaoEntrada>;

/** O que está gravado em `results` (`[{location, status, observation}]`). */
export interface PontoInspecao {
  local: string;
  status: ResultadoPonto;
  observacao: string;
}

/** Lê `results`; o que não se entende vira lista vazia (o `?: []` do PHP); status desconhecido vira `na`. */
export function lerResultadosInspecao(texto: string | null): PontoInspecao[] {
  if (texto === null || texto === '') return [];
  let v: unknown;
  try {
    v = JSON.parse(texto);
  } catch {
    return [];
  }
  if (!Array.isArray(v)) return [];
  return v.map((p: unknown) => {
    const o = (p !== null && typeof p === 'object' ? p : {}) as Record<string, unknown>;
    const st = ResultadoPonto.safeParse(o.status);
    return {
      local: typeof o.location === 'string' ? o.location : '',
      status: st.success ? st.data : 'na',
      observacao: typeof o.observation === 'string' ? o.observation : '',
    };
  });
}

/** Detalhe (DM109): cada ponto com o resultado e a observação. */
export const DetalheInspecao = z.object({
  inspecao: LinhaInspecao,
  pontos: z.array(z.object({ local: z.string(), status: ResultadoPonto, observacao: z.string() })),
});
export type DetalheInspecao = z.infer<typeof DetalheInspecao>;
