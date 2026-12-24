/**
 * Limpeza (M/pages/cleaning.php, M/export.php:187-227;
 * docs/porte-manutencao.md MA246-MA252, MA264, DM107, DM109).
 */
import { z } from 'zod';
import { inteiroPhp } from '../intranet/comum';
import { FrequenciaLimpeza, LIMITES_GESTAO_MANUTENCAO, TipoLimpeza } from './catalogo';
import {
  CARACTERES_MAX_ASSINATURA,
  CARACTERES_MAX_TEXTO,
  DataDigitada,
  DataHoraBanco,
  IdOuNulo,
  IdRegistro,
  OpcaoSelect,
  textoAparado,
  textoOuNulo,
} from './comum';
import { TextoDeLinhas, jsonComoPhp } from './gestao';

export const ChecklistLimpeza = z.object({
  id: IdRegistro,
  titulo: z.string(),
  setorId: IdRegistro.nullable(),
  setor: z.string().nullable(),
  tipo: z.string(),
  frequencia: z.string(),
  itens: z.array(z.string()),
  instrucoes: z.string().nullable(),
  status: z.string(),
});
export type ChecklistLimpeza = z.infer<typeof ChecklistLimpeza>;

/**
 * Lista e opções (MA246, MA252): setores ativos da unidade e, por checklist,
 * o setor atual inativo (marcado "(inativo)" na edição, U7).
 */
export const ListaChecklistsResposta = z.object({
  itens: z.array(ChecklistLimpeza),
  /** Checklists da unidade (os mostrados são os primeiros, até os tetos de LIMITES_GESTAO_MANUTENCAO). */
  total: z.number().int().nonnegative(),
  cortada: z.boolean(),
  setores: z.array(OpcaoSelect),
  setoresInativos: z.array(OpcaoSelect),
});
export type ListaChecklistsResposta = z.infer<typeof ListaChecklistsResposta>;

/**
 * Criar ou editar (MA247): título aparado; setor 0 → nulo ("Qualquer");
 * tipo e frequência no ENUM (XM104); itens uma linha cada (a mensagem
 * "ao menos um item" é do servidor); instruções vazias → nulas.
 */
export const ChecklistEntrada = z.object({
  titulo: textoAparado(),
  setorId: IdOuNulo,
  tipo: TipoLimpeza.default('concurrent'),
  frequencia: FrequenciaLimpeza.default('daily'),
  itens: TextoDeLinhas,
  instrucoes: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type ChecklistEntrada = z.input<typeof ChecklistEntrada>;
export type ChecklistColetado = z.output<typeof ChecklistEntrada>;

/** Filtro da lista (MA251): datas inválidas valem como em branco; tipo fora dos três não filtra. */
export const FiltroExecucoesLimpeza = z.object({
  setor: IdOuNulo,
  tipo: z
    .unknown()
    .optional()
    .transform((v) => {
      const r = TipoLimpeza.safeParse(v);
      return r.success ? r.data : null;
    }),
  de: z
    .unknown()
    .optional()
    .transform((v) => (DataDigitada.safeParse(v).success ? (v as string) : null)),
  ate: z
    .unknown()
    .optional()
    .transform((v) => (DataDigitada.safeParse(v).success ? (v as string) : null)),
});
export type FiltroExecucoesLimpeza = z.input<typeof FiltroExecucoesLimpeza>;

/** Uma linha (MA251). Sem a assinatura (XM118): só a marca de que existe. */
export const LinhaExecucaoLimpeza = z.object({
  id: IdRegistro,
  executadaEm: DataHoraBanco,
  setor: z.string().nullable(),
  tipo: z.string(),
  checklist: z.string().nullable(),
  responsavel: z.string(),
  conformidade: z.number().int().nullable(),
  temFoto: z.boolean(),
  temAssinatura: z.boolean(),
});
export type LinhaExecucaoLimpeza = z.infer<typeof LinhaExecucaoLimpeza>;

/** Cartões dos últimos 30 dias (MA251). */
export const CartoesLimpeza = z.object({
  execucoes: z.number().int().nonnegative(),
  conformidadeMedia: z.number().int().nullable(),
  totalmenteConformes: z.number().int().nonnegative(),
});
export type CartoesLimpeza = z.infer<typeof CartoesLimpeza>;

export const ListaExecucoesLimpezaResposta = z.object({
  itens: z.array(LinhaExecucaoLimpeza),
  cartoes: CartoesLimpeza,
  /** Havia mais que 200 (DM110). */
  cortada: z.boolean(),
  setores: z.array(OpcaoSelect),
});
export type ListaExecucoesLimpezaResposta = z.infer<typeof ListaExecucoesLimpezaResposta>;

/** Assinatura aceita (MA250): dataURL PNG até 150 000 caracteres; o resto vira nulo (com o aviso de XM119). */
export function assinaturaAceita(v: unknown): string | null {
  const { prefixoAssinatura, assinaturaMaxCaracteres } = LIMITES_GESTAO_MANUTENCAO;
  return typeof v === 'string' && v.startsWith(prefixoAssinatura) && v.length <= assinaturaMaxCaracteres
    ? v
    : null;
}

/**
 * Registrar execução (MA250), em multipart (foto no campo `foto`): checklist
 * pelo (int); setor 0 → nulo (herda o do checklist no servidor); tipo no
 * ENUM (o do checklist manda quando há checklist); responsável aparado
 * (obrigatório no servidor); `marcados` = as posições marcadas (o servidor
 * só conta as que existem no checklist, XM109); assinatura conferida
 * depois (`assinaturaAceita`), para o aviso de XM119.
 */
export const ExecucaoLimpezaEntrada = z.object({
  checklistId: IdOuNulo,
  setorId: IdOuNulo,
  tipo: TipoLimpeza.default('concurrent'),
  responsavel: textoAparado(),
  marcados: z
    .array(z.union([z.number(), z.string().max(12)]))
    .max(LIMITES_GESTAO_MANUTENCAO.itensMax)
    .default([])
    .transform((l) =>
      [...new Set(l.map((x) => (typeof x === 'number' ? Math.trunc(x) : inteiroPhp(x))))].filter(
        (n) => n >= 0,
      ),
    ),
  assinatura: z.string().max(CARACTERES_MAX_ASSINATURA).nullable().default(null),
  observacao: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type ExecucaoLimpezaEntrada = z.input<typeof ExecucaoLimpezaEntrada>;
export type ExecucaoLimpezaColetada = z.output<typeof ExecucaoLimpezaEntrada>;

/** Nome do campo da foto no multipart (limpeza e inspeção). */
export const CAMPO_FOTO_GESTAO = 'foto';

/**
 * `checked_items` (DM107). O PHP grava a lista de 0/1 por posição
 * (`json_encode(array_values(array_map('intval', $checked)))`); o app grava
 * `{"versao":2,"itens":[...],"marcados":[...]}` com a cópia dos itens.
 * `itens` nulo = gravado pelo PHP (os itens são os do checklist de hoje).
 */
export interface MarcacoesLimpeza {
  itens: string[] | null;
  marcados: number[];
}

/** Lê os dois formatos; o que não se entende vira "sem marcações". */
export function lerMarcacoesLimpeza(texto: string | null): MarcacoesLimpeza {
  if (texto === null || texto === '') return { itens: null, marcados: [] };
  let v: unknown;
  try {
    v = JSON.parse(texto);
  } catch {
    return { itens: null, marcados: [] };
  }
  const numeros = (l: unknown): number[] =>
    Array.isArray(l) ? l.map((x) => (typeof x === 'number' && Number.isFinite(x) ? Math.trunc(x) : 0)) : [];
  if (Array.isArray(v)) return { itens: null, marcados: numeros(v) };
  if (v !== null && typeof v === 'object' && (v as { versao?: unknown }).versao === 2) {
    const o = v as { itens?: unknown; marcados?: unknown };
    const itens = Array.isArray(o.itens) ? o.itens.map((x) => (typeof x === 'string' ? x : String(x))) : [];
    return { itens, marcados: numeros(o.marcados) };
  }
  return { itens: null, marcados: [] };
}

/**
 * Grava o formato do app: a cópia dos itens e um 0/1 por item (as posições
 * fora da lista não entram, XM109). seg2-03 (XM129): se a cópia passar de
 * `tetoBytes` (a coluna TEXT), grava só as marcações, no formato do PHP
 * (`[1,0,…]`) — a execução é registrada como no PHP, e o detalhe mostra os
 * itens do checklist de hoje (DM109). Só um checklist legado chega aqui: a
 * API não aceita gravar um cuja cópia não caiba (`bytesDaCopiaDoChecklist`).
 */
export function gravarMarcacoesLimpeza(
  itens: readonly string[],
  posicoesMarcadas: readonly number[],
  tetoBytes = 65_535,
): string {
  const marcadas = new Set(posicoesMarcadas);
  const marcados = itens.map((_, i) => (marcadas.has(i) ? 1 : 0));
  const comCopia = jsonComoPhp({ versao: 2, itens, marcados });
  return new TextEncoder().encode(comCopia).length <= tetoBytes ? comCopia : jsonComoPhp(marcados);
}

/**
 * seg2-03: os bytes do `checked_items` que cada execução do checklist vai
 * gravar (a cópia dos itens e um 0/1 por item; o tamanho não depende do que
 * a pessoa marca).
 */
export function bytesDaCopiaDoChecklist(itens: readonly string[]): number {
  return new TextEncoder().encode(gravarMarcacoesLimpeza(itens, [], Number.POSITIVE_INFINITY)).length;
}

/**
 * Conformidade (MA250, XM109): `round(marcados * 100 / itens)` com o round
 * do PHP (meio para longe do zero; positivos aqui), só as posições que
 * existem; nula sem itens.
 */
export function conformidadeLimpeza(totalItens: number, posicoesMarcadas: readonly number[]): number | null {
  if (totalItens <= 0) return null;
  const feitos = new Set(posicoesMarcadas.filter((p) => Number.isInteger(p) && p >= 0 && p < totalItens))
    .size;
  return Math.floor((feitos * 100) / totalItens + 0.5);
}

/** Detalhe (DM109): itens com a marca; `itensDeHoje` quando a execução é do PHP (sem cópia). */
export const DetalheExecucaoLimpeza = z.object({
  execucao: LinhaExecucaoLimpeza.extend({ observacao: z.string().nullable() }),
  itens: z.array(z.object({ texto: z.string(), marcado: z.boolean() })),
  itensDeHoje: z.boolean(),
});
export type DetalheExecucaoLimpeza = z.infer<typeof DetalheExecucaoLimpeza>;

/** Assinatura servida sob demanda (MA271): o dataURL PNG. */
export const AssinaturaPng = z.object({
  assinatura: z.string().startsWith(LIMITES_GESTAO_MANUTENCAO.prefixoAssinatura),
  responsavel: z.string(),
  em: DataHoraBanco,
});
export type AssinaturaPng = z.infer<typeof AssinaturaPng>;
