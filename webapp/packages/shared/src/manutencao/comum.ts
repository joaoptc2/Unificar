/**
 * Peças comuns dos contratos da Manutenção: a coleta dos campos com a
 * semântica do PHP (trim, `?: null`, `(int)`, `(float)`, ENUM com padrão), as
 * datas digitadas (D9/D11), parâmetros de caminho, token público e as
 * respostas curtas. Reaproveita o que Documentos e a Intranet já têm.
 *
 * Os contratos de entrada NORMALIZAM como o PHP e põem só uma barreira de
 * abuso no tamanho; as regras com mensagem (obrigatório, data, tetos das
 * colunas) ficam no servidor, na ordem do PHP, porque a primeira que falha
 * é a que a tela mostra (MA35, MA62).
 */
import { z } from 'zod';
import { ErroApi } from '../esquemas';
import { trimPhp } from '../login';
import { DataBanco, MensagemResposta, Paginacao, PaginaPedida, TipoAviso } from '../documentos/comum';
import { DataHoraBanco, IdRegistro, ParamId, inteiroPhp } from '../intranet/comum';
import { LIMITES_MANUTENCAO } from './catalogo';

export {
  DataBanco,
  DataHoraBanco,
  IdRegistro,
  MensagemResposta,
  Paginacao,
  PaginaPedida,
  ParamId,
  TipoAviso,
};

/** Barreira de abuso dos textos curtos (as colunas vão até 255; o teto com mensagem é do servidor). */
export const CARACTERES_MAX_CURTO = 10_000;
/** Barreira de abuso dos textos que vão a uma coluna TEXT (65 535 bytes: o teto com mensagem é do servidor). */
export const CARACTERES_MAX_TEXTO = 2 * 65_536;
/** Barreira de abuso da assinatura (o PHP aceita até 150 000 caracteres). */
export const CARACTERES_MAX_ASSINATURA = 200_000;

/** Um campo de formulário: texto, número ou ausente (JSON ou multipart). */
const Campo = z.union([z.string().max(CARACTERES_MAX_TEXTO), z.number(), z.null()]).optional();

function comoTexto(v: string | number | null | undefined): string {
  if (v === undefined || v === null) return '';
  return typeof v === 'number' ? String(v) : v;
}

/**
 * `trim($_POST[x] ?? '')`: o texto aparado com o trim do PHP (só espaço,
 * \t, \n, \r, \0 e \x0B). Usado nos obrigatórios (nome, título), que o
 * servidor confere com `=== ''`.
 */
export function textoAparado(max = CARACTERES_MAX_CURTO) {
  return z
    .union([z.string().max(max), z.number(), z.null()])
    .optional()
    .transform((v) => trimPhp(comoTexto(v)));
}

/**
 * `trim($_POST[x] ?? '') ?: null`: aparado, e o que o PHP considera falso
 * vira nulo — o vazio **e o "0"** (um campo com só "0" é gravado nulo, como
 * no PHP).
 */
export function textoOuNulo(max = CARACTERES_MAX_CURTO) {
  return z
    .union([z.string().max(max), z.number(), z.null()])
    .optional()
    .transform((v) => {
      const t = trimPhp(comoTexto(v));
      return t === '' || t === '0' ? null : t;
    });
}

/** `((int)($_POST[x] ?? 0)) ?: null`: o (int) do PHP 8; zero vira nulo. */
export const IdOuNulo = Campo.transform((v) => {
  const n = typeof v === 'number' ? (Number.isFinite(v) ? Math.trunc(v) : 0) : inteiroPhp(comoTexto(v));
  return n === 0 ? null : n;
});

/** `(int)($_POST[x] ?? padrão)`: o (int) do PHP 8, sem trocar zero por nulo. */
export function inteiroComoPhp(padrao = 0) {
  return Campo.transform((v) => {
    if (v === undefined || v === null) return padrao;
    return typeof v === 'number' ? (Number.isFinite(v) ? Math.trunc(v) : 0) : inteiroPhp(v);
  });
}

/**
 * (float) do PHP 8 sobre um texto: espaços iniciais, sinal, dígitos com
 * ponto e expoente opcionais ("1.5h" → 1.5, "abc" → 0, ",5" → 0).
 */
export function floatPhp(valor: string): number {
  const m = /^[ \t\n\r\v\f]*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(valor);
  if (!m?.[1]) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : 0;
}

/**
 * `trim($_POST[x] ?? '') !== '' ? (float)$_POST[x] : null` (horas e custo
 * por hora da OS, MA65). A faixa com mensagem é do servidor.
 */
export const DecimalOuNulo = Campo.transform((v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const t = comoTexto(v);
  return trimPhp(t) === '' ? null : floatPhp(t);
});

/** `in_array($v, lista, true) ? $v : padrão` (criticidade e status do equipamento, MA35). */
export function enumComPadrao<T extends string>(valores: readonly T[], padrao: T) {
  return Campo.transform((v): T =>
    typeof v === 'string' && (valores as readonly string[]).includes(v) ? (v as T) : padrao,
  );
}

/**
 * Data digitada (MA14; manDataValida, M/config.php:291-297): só 'AAAA-MM-DD'
 * de calendário real, ano de 1900 a 2100, sem nada depois (o \z do PHP).
 */
export function dataDigitadaValida(texto: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return false;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (ano < LIMITES_MANUTENCAO.anoMinimo || ano > LIMITES_MANUTENCAO.anoMaximo) return false;
  if (mes < 1 || mes > 12 || dia < 1) return false;
  const bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
  const dias = [31, bissexto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1] as number;
  return dia <= dias;
}

/** Uma data digitada já conferida (filtros e campos onde a ordem das mensagens não importa). */
export const DataDigitada = z.string().refine(dataDigitadaValida, { message: 'Data inválida.' });

/** Parâmetros de caminho da peça de uma OS (DELETE /os/:id/pecas/:osPecaId). */
export const ParamPecaDaOs = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
  osPecaId: z.coerce.number().int().positive().max(4294967295),
});
export type ParamPecaDaOs = z.infer<typeof ParamPecaDaOs>;

/**
 * Token das páginas públicas e dos links (o que o PHP grava: 32 hex de
 * generateToken(16); aceita até 64, o tamanho das colunas). O servidor
 * confere com isto DEPOIS de aparar e responde igual ao token inexistente
 * (MA84): por isso as consultas públicas recebem texto livre.
 */
export const Token = z.string().regex(/^[a-f0-9]{1,64}$/);
export type Token = z.infer<typeof Token>;

/**
 * 422 de uma gravação: a primeira mensagem que falhou, na ordem do PHP, e o
 * campo (para a tela pôr o foco).
 */
export const ErroValidacaoManutencao = ErroApi.extend({
  campo: z.string().optional(),
});
export type ErroValidacaoManutencao = z.infer<typeof ErroValidacaoManutencao>;

/** Item de um select (setor, categoria, equipamento, responsável, peça). */
export const OpcaoSelect = z.object({
  id: IdRegistro,
  rotulo: z.string(),
});
export type OpcaoSelect = z.infer<typeof OpcaoSelect>;
