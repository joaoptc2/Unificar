/**
 * Perguntas de questionário (os 8 tipos), reutilizáveis fora do RH — o Meu
 * espaço (etapa 8) usa as mesmas (RHC52). Porte de
 * SurveyController::questionsFromPost (RHC41), ::validateAnswer (RHC49) e do
 * formato de Survey::stats (RHC48). Nada do RH nos nomes.
 */
import { z } from 'zod';
import { cortarCaracteres } from '../administracao/comum';
import { trimPhp } from '../login';
import { dataRh, floatPhp, intCastPhp, intRh, stringRh } from './comum';

/** Tipos de pergunta, na ordem do ENUM (rh_survey_questions.type). */
export const TIPOS_PERGUNTA = [
  'rating',
  'text',
  'choice',
  'multiple',
  'yes_no',
  'scale',
  'number',
  'date',
] as const;
export type TipoPergunta = (typeof TIPOS_PERGUNTA)[number];

/** Rótulos do construtor, na ordem da tela (Survey.php:24-35). */
export const ROTULOS_TIPO_PERGUNTA: Record<TipoPergunta, string> = {
  rating: 'Avaliação (1–5 estrelas)',
  scale: 'Escala numérica',
  yes_no: 'Sim / Não',
  choice: 'Escolha única',
  multiple: 'Múltipla escolha',
  text: 'Texto livre',
  number: 'Número',
  date: 'Data',
};

export const LIMITES_PERGUNTAS = {
  caracteresPergunta: 1000,
  caracteresOpcao: 200,
  caracteresRotulo: 60,
  caracteresApoio: 255,
  caracteresTexto: 4000,
  opcoesMinimas: 2,
  amplitudeMaxima: 100,
  /** Teto do app para o construtor (o PHP não tinha; pedido acima disso → 422). */
  perguntasMaximas: 200,
} as const;

/** `options` gravado: {"options":[...]} na escolha; {"min","max","min_label","max_label"} na escala; null nos demais. */
export const OpcoesPergunta = z.union([
  z.object({ options: z.array(z.string()) }),
  z.object({ min: z.number().int(), max: z.number().int(), min_label: z.string(), max_label: z.string() }),
]);
export type OpcoesPergunta = z.infer<typeof OpcoesPergunta>;

/** Pergunta normalizada (o que vai ao banco). */
export interface PerguntaNormalizada {
  /** Id da pergunta existente da mesma pesquisa; 0 = nova. */
  id: number;
  pergunta: string;
  tipo: TipoPergunta;
  opcoes: OpcoesPergunta | null;
  obrigatoria: boolean;
  apoio: string | null;
}

/** Pergunta do construtor como chega (questions[i][...]). */
export const PerguntaDoConstrutor = z
  .object({
    id: z.union([z.string().max(20), z.number()]).optional(),
    question: z.string().max(20_000).optional(),
    type: z.string().max(20).optional(),
    options: z.string().max(100_000).optional(),
    min: z.union([z.string().max(20), z.number()]).optional(),
    max: z.union([z.string().max(20), z.number()]).optional(),
    min_label: z.string().max(1000).optional(),
    max_label: z.string().max(1000).optional(),
    required: z.union([z.string().max(10), z.number(), z.boolean()]).optional(),
    help_text: z.string().max(5000).optional(),
  })
  .loose();
export type PerguntaDoConstrutor = z.infer<typeof PerguntaDoConstrutor>;

function marcado(v: unknown): boolean {
  return !(v === undefined || v === null || v === false || v === '' || v === '0' || v === 0);
}

/**
 * questionsFromPost (RHC41): pergunta sem texto é ignorada; tipo fora da
 * lista → rating; escolha: opções aparadas, sem repetidas (a linha inteira
 * comparada com as já cortadas, como no PHP), cortadas em 200 e com menos de 2 a pergunta sai;
 * escala: máximo ≤ mínimo vira 0..10 e amplitude acima de 100 vira mínimo +
 * 100; rótulos em 60; apoio em 255 (vazio → null).
 */
export function normalizarPerguntas(entrada: readonly unknown[]): PerguntaNormalizada[] {
  const saida: PerguntaNormalizada[] = [];
  for (const bruta of entrada) {
    if (typeof bruta !== 'object' || bruta === null || Array.isArray(bruta)) continue;
    const lido = PerguntaDoConstrutor.safeParse(bruta);
    if (!lido.success) continue;
    const q = lido.data;
    const texto = cortarCaracteres(stringRh(q.question ?? ''), LIMITES_PERGUNTAS.caracteresPergunta);
    if (texto === '') continue;
    const tipoLido = String(q.type ?? 'rating');
    const tipo: TipoPergunta = (TIPOS_PERGUNTA as readonly string[]).includes(tipoLido)
      ? (tipoLido as TipoPergunta)
      : 'rating';
    let opcoes: OpcoesPergunta | null = null;
    if (tipo === 'choice' || tipo === 'multiple') {
      const lista: string[] = [];
      for (const linha of String(q.options ?? '').split(/\r\n|\r|\n/)) {
        const l = trimPhp(linha);
        // Como o PHP: compara a linha inteira com as opções já cortadas.
        if (l !== '' && !lista.includes(l))
          lista.push(cortarCaracteres(l, LIMITES_PERGUNTAS.caracteresOpcao));
      }
      if (lista.length < LIMITES_PERGUNTAS.opcoesMinimas) continue;
      opcoes = { options: lista };
    } else if (tipo === 'scale') {
      let min = intRh(q.min ?? 0);
      let max = intRh(q.max ?? 10);
      if (max <= min) {
        min = 0;
        max = 10;
      }
      if (max - min > LIMITES_PERGUNTAS.amplitudeMaxima) max = min + LIMITES_PERGUNTAS.amplitudeMaxima;
      opcoes = {
        min,
        max,
        min_label: cortarCaracteres(stringRh(q.min_label ?? ''), LIMITES_PERGUNTAS.caracteresRotulo),
        max_label: cortarCaracteres(stringRh(q.max_label ?? ''), LIMITES_PERGUNTAS.caracteresRotulo),
      };
    }
    const apoio = cortarCaracteres(stringRh(q.help_text ?? ''), LIMITES_PERGUNTAS.caracteresApoio);
    saida.push({
      id: intRh(q.id ?? 0),
      pergunta: texto,
      tipo,
      opcoes,
      obrigatoria: marcado(q.required),
      // `mb_substr(...) ?: null` do PHP: o "0" também é falso (revisão 2, fid2-03).
      apoio: apoio === '' || apoio === '0' ? null : apoio,
    });
  }
  return saida;
}

/** is_numeric do PHP 8 sobre texto (espaços nas pontas, sinal, fração, expoente). */
export function numericoPhp(valor: string): boolean {
  return /^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(valor);
}

/** round() do PHP: meio para longe do zero. */
export function arredondarPhp(n: number): number {
  return Math.sign(n) * Math.round(Math.abs(n)) + 0;
}

/** json_encode($lista, JSON_UNESCAPED_UNICODE) de uma lista de textos: "/" e U+2028/U+2029 escapados. */
export function jsonListaPhp(lista: readonly string[]): string {
  return JSON.stringify(lista)
    .replaceAll('/', '\\/')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

/** Pergunta como a conferência a vê (a linha gravada com as opções lidas). */
export interface PerguntaParaResponder {
  tipo: TipoPergunta;
  obrigatoria: boolean;
  opcoes: OpcoesPergunta | null;
}

/** O que se grava da resposta (rh_survey_responses.rating e .answer). */
export interface RespostaConferida {
  rating: number | null;
  answer: string | null;
}

const INT32_MAX = 2_147_483_647;

/**
 * validateAnswer (RHC49): `false` = inválida (ou obrigatória em branco);
 * `null` = opcional em branco (nada gravado); senão o que gravar. `bruta` é
 * o valor do formulário (texto, número ou lista na múltipla escolha).
 */
export function conferirResposta(p: PerguntaParaResponder, bruta: unknown): RespostaConferida | null | false {
  const branco = (): null | false => (p.obrigatoria ? false : null);
  const texto = typeof bruta === 'string' ? bruta : typeof bruta === 'number' ? String(bruta) : null;
  const opcoesDaEscolha = p.opcoes && 'options' in p.opcoes ? p.opcoes.options.map(String) : [];
  switch (p.tipo) {
    case 'rating': {
      if (bruta === undefined || bruta === null || bruta === '') return branco();
      if (texto === null) return false;
      const n = intCastPhp(texto);
      return n < 1 || n > 5 ? false : { rating: n, answer: null };
    }
    case 'scale': {
      if (bruta === undefined || bruta === null || bruta === '') return branco();
      const escala = p.opcoes && 'min' in p.opcoes ? p.opcoes : { min: 0, max: 10 };
      if (texto === null || !numericoPhp(texto)) return false;
      const n = intCastPhp(texto);
      return n < escala.min || n > escala.max ? false : { rating: n, answer: null };
    }
    case 'yes_no': {
      if (bruta === undefined || bruta === null || bruta === '') return branco();
      if (bruta !== 'sim' && bruta !== 'nao') return false;
      return { rating: bruta === 'sim' ? 1 : 0, answer: bruta };
    }
    case 'choice': {
      if (bruta === undefined || bruta === null || bruta === '') return branco();
      if (texto === null || !opcoesDaEscolha.includes(texto)) return false;
      return { rating: null, answer: texto };
    }
    case 'multiple': {
      const lista = Array.isArray(bruta) ? bruta : bruta === undefined || bruta === null ? [] : [bruta];
      const unicas: string[] = [];
      for (const v of lista) {
        const s = typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null;
        if (s !== null && !unicas.includes(s)) unicas.push(s);
      }
      const validas = unicas.filter((s) => opcoesDaEscolha.includes(s));
      if (validas.length === 0) return branco();
      return { rating: null, answer: jsonListaPhp(validas) };
    }
    case 'number': {
      if (texto === null || trimPhp(texto) === '') return branco();
      const s = trimPhp(texto).replaceAll(',', '.');
      if (!numericoPhp(s)) return false;
      const r = arredondarPhp(floatPhp(s));
      // O banco recusaria fora do INT; o app recusa antes (422 em vez de erro do banco).
      if (!Number.isFinite(r) || Math.abs(r) > INT32_MAX) return false;
      return { rating: r, answer: s };
    }
    case 'date': {
      if (bruta === undefined || bruta === null || bruta === '') return branco();
      const d = texto === null ? null : dataRh(texto);
      return d === null ? false : { rating: null, answer: d };
    }
    default: {
      const t = cortarCaracteres(
        stringRh(typeof bruta === 'string' ? bruta : ''),
        LIMITES_PERGUNTAS.caracteresTexto,
      );
      return t === '' ? branco() : { rating: null, answer: t };
    }
  }
}

/** Estatística de uma pergunta (Survey::stats; RHC48). */
export const EstatisticaDaPergunta = z.object({
  perguntaId: z.number().int().positive(),
  tipo: z.enum(TIPOS_PERGUNTA),
  respostas: z.number().int().nonnegative(),
  /** Avaliação, escala e número: média com 2 casas (null sem respostas). */
  media: z.number().nullable(),
  minimo: z.number().nullable(),
  maximo: z.number().nullable(),
  /** Avaliação e escala: contagem por valor; sim/não, escolha e múltipla: por opção (as que sumiram no fim). */
  distribuicao: z.array(
    z.object({ rotulo: z.string(), total: z.number().int().nonnegative(), percentual: z.number() }),
  ),
  /** Data (dd/mm/aaaa) e texto (na anônima, em ordem aleatória). */
  lista: z.array(z.string()),
});
export type EstatisticaDaPergunta = z.infer<typeof EstatisticaDaPergunta>;
