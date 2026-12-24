/**
 * Peças comuns dos contratos do RH: a coleta dos campos com a semântica do
 * PHP do RH (Sanitize::string, ::cpf, ::date, ::email, ::phone, ::int), a
 * validação do CPF, a máscara do CPF na lista (XR7) e as respostas curtas.
 *
 * Como nos outros módulos, os contratos de entrada NORMALIZAM como o PHP e
 * põem só uma barreira de abuso no tamanho; as mensagens de validação, na
 * ordem do PHP e juntas (o PHP as une com <br>), são do servidor (RHA41).
 */
import { z } from 'zod';
import { ErroApi } from '../esquemas';
import { emailValidoPhp } from '../emailPhp';
import { trimPhp } from '../login';
import { DataBanco, MensagemResposta, Paginacao, PaginaPedida, TipoAviso } from '../documentos/comum';
import { DataHoraBanco, IdRegistro, ParamId } from '../intranet/comum';
import { CARACTERES_MAX_CURTO, CARACTERES_MAX_TEXTO } from '../manutencao/comum';
import { LIMITES_RH } from './catalogo';

export {
  CARACTERES_MAX_CURTO,
  CARACTERES_MAX_TEXTO,
  DataBanco,
  DataHoraBanco,
  IdRegistro,
  MensagemResposta,
  Paginacao,
  PaginaPedida,
  ParamId,
  TipoAviso,
};

/** Um campo de formulário: texto, número ou ausente (JSON ou multipart). */
const Campo = z.union([z.string().max(CARACTERES_MAX_TEXTO), z.number(), z.null()]).optional();

function comoTexto(v: string | number | null | undefined): string {
  if (v === undefined || v === null) return '';
  return typeof v === 'number' ? String(v) : v;
}

/** Sanitize::string (Sanitize.php): tira NUL, \r\n e \r viram \n, trim do PHP. */
export function stringRh(valor: string): string {
  return trimPhp(valor.replaceAll('\0', '').replace(/\r\n|\r/g, '\n'));
}

/** `Sanitize::post(x)`: o texto limpo como o PHP (vazio quando ausente). */
export function textoRh(max = CARACTERES_MAX_CURTO) {
  return z
    .union([z.string().max(max), z.number(), z.null()])
    .optional()
    .transform((v) => stringRh(comoTexto(v)));
}

/** Sanitize::cpf: só os dígitos. */
export function cpfDigitos(valor: string): string {
  return valor.replace(/[^0-9]/g, '');
}

/** Sanitize::isValidCpf: 11 dígitos, não todos iguais, os dois verificadores certos. */
export function cpfValido(valor: string): boolean {
  const cpf = cpfDigitos(valor);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  for (let t = 9; t < 11; t++) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(cpf[i]) * (t + 1 - i);
    const digito = ((10 * soma) % 11) % 10;
    if (Number(cpf[t]) !== digito) return false;
  }
  return true;
}

/** Sanitize::formatCpf: 000.000.000-00 quando tem 11 dígitos; senão os dígitos como estão. */
export function formatarCpf(valor: string): string {
  const cpf = cpfDigitos(valor);
  if (cpf.length !== 11) return cpf;
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9, 11)}`;
}

/**
 * app (XR7, DR8): o CPF na lista sai mascarado — só os três primeiros e os
 * dois últimos dígitos (000.***.***-00). O marcador da anonimização (XR9) e
 * valores que não têm 11 dígitos saem como "—".
 */
export function mascararCpf(valor: string): string {
  const cpf = cpfDigitos(valor);
  if (cpf.length !== 11) return '—';
  return `${cpf.slice(0, 3)}.***.***-${cpf.slice(9, 11)}`;
}

/** `Sanitize::cpf($_POST[x] ?? '')` como campo. */
export const CampoCpf = Campo.transform((v) => cpfDigitos(comoTexto(v)));

function diasDoMes(ano: number, mes: number): number {
  const bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
  return [31, bissexto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1] ?? 0;
}

/**
 * Sanitize::date: aceita 'AAAA-MM-DD' ou 'D/M/AAAA' (1 ou 2 dígitos no dia e
 * no mês), ano ≥ 1900 e data de calendário real; devolve 'AAAA-MM-DD' ou
 * null. O vazio e o "0" (o empty() do PHP) viram null.
 */
export function dataRh(valor: string | null | undefined): string | null {
  if (!valor || valor === '0') return null;
  let ano: number;
  let mes: number;
  let dia: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  const br = iso ? null : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(valor);
  if (iso) {
    ano = Number(iso[1]);
    mes = Number(iso[2]);
    dia = Number(iso[3]);
  } else if (br) {
    ano = Number(br[3]);
    mes = Number(br[2]);
    dia = Number(br[1]);
  } else {
    return null;
  }
  if (ano < LIMITES_RH.anoMinimo || mes < 1 || mes > 12 || dia < 1 || dia > diasDoMes(ano, mes)) {
    return null;
  }
  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** `Sanitize::date($_POST[x] ?? '')` como campo. */
export const CampoData = Campo.transform((v) => dataRh(comoTexto(v)));

/**
 * Sanitize::email: aparado, minúsculo e aceito pelo FILTER_VALIDATE_EMAIL do
 * PHP (emailValidoPhp, o mesmo porte que o e-mail do núcleo usa); inválido
 * vira ''. Antes era o z.email(), que recusava endereços que o PHP aceita
 * (a&b@, x=y@, pessoa@[127.0.0.1]...) e apagava o e-mail na edição de quem o
 * PHP cadastrou (fid1-01 da revisão 1).
 */
export const CampoEmail = Campo.transform((v) => {
  const t = trimPhp(comoTexto(v)).toLowerCase();
  if (t === '') return '';
  return emailValidoPhp(t) ? t : '';
});

/** Sanitize::phone: só dígitos, parênteses, hífen, espaços e +. */
export const CampoTelefone = Campo.transform((v) => comoTexto(v).replace(/[^0-9()\-\s+]/g, ''));

/** Sanitize::int: inteiro tirado dos dígitos e do sinal ("R$ 1.234" → 1234). */
export function intRh(valor: string | number | null | undefined): number {
  if (typeof valor === 'number') return Number.isFinite(valor) ? Math.trunc(valor) : 0;
  const limpo = comoTexto(valor).replace(/[^\d-]/g, '');
  const m = /^-?\d+/.exec(limpo);
  // + 0: o inteiro do PHP não tem -0 ("-0" → 0).
  return m ? Number(m[0]) + 0 : 0;
}

/**
 * O prefixo numérico de um texto como o PHP 8 o lê ((float)/(int) de string:
 * espaços do começo, sinal, dígitos, fração e expoente); sem número, 0.
 */
function prefixoNumericoPhp(valor: string): number {
  const m = /^[ \t\n\r\v\f]*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(valor);
  const n = m?.[1] ? Number(m[1]) : 0;
  return Number.isFinite(n) ? n : 0;
}

/** `(float)$v` do PHP sobre um texto (vírgula não é decimal: "1,5" → 1). */
export function floatPhp(valor: string | number | null | undefined): number {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  return prefixoNumericoPhp(comoTexto(valor));
}

/** `(int)$v` do PHP sobre um texto ("12abc" → 12, "1e3" → 1000, "1.9" → 1). */
export function intCastPhp(valor: string | number | null | undefined): number {
  return Math.trunc(floatPhp(valor)) + 0;
}

/** `$_POST[x] ? (float)$_POST[x] : null` (vazio e "0" viram null). */
export const CampoDecimalOuNulo = Campo.transform((v) => {
  const t = comoTexto(v);
  return t === '' || t === '0' ? null : floatPhp(t);
});

/** `!empty($_POST[x])` de uma caixa de marcar. */
export const CampoMarcado = z
  .union([z.string().max(100), z.number(), z.boolean(), z.null()])
  .optional()
  .transform((v) => (typeof v === 'boolean' ? v : !['', '0'].includes(comoTexto(v))));

/** `Sanitize::int($_POST[x] ?? 0)` como campo. */
export const CampoInteiro = Campo.transform((v) => intRh(v));

/** ENUM com valor fora da lista: o servidor recusa com 422 (XR14), não grava (o PHP dava 500). */
export function enumOuVazio<T extends string>(valores: readonly T[]) {
  return Campo.transform((v): T | '' => {
    const t = stringRh(comoTexto(v));
    return (valores as readonly string[]).includes(t) ? (t as T) : '';
  });
}

/**
 * 422 de uma gravação: TODAS as mensagens que falharam, na ordem do PHP (o
 * PHP as junta com <br> num aviso só; o app as manda em lista e a tela põe
 * uma por linha). `mensagem` traz as mesmas unidas por quebra de linha.
 */
export const ErroValidacaoRh = ErroApi.extend({
  erros: z.array(z.string()),
  campos: z.array(z.string()).optional(),
});
export type ErroValidacaoRh = z.infer<typeof ErroValidacaoRh>;

/**
 * Item de um select (departamento, cargo, usuário). `inativo` marca o valor
 * inativo que já está gravado no registro e continua aceito (decisão do dono
 * de 23/12/2026, XR1): a tela mostra "(inativo)" depois do nome.
 */
export const OpcaoRh = z.object({
  id: IdRegistro,
  rotulo: z.string(),
  inativo: z.boolean().default(false),
});
export type OpcaoRh = z.infer<typeof OpcaoRh>;

/** Parâmetro de caminho do funcionário (/funcionarios/:id/...). */
export const ParamFuncionario = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
});
export type ParamFuncionario = z.infer<typeof ParamFuncionario>;

/** Parâmetro de caminho de um item da ficha (/funcionarios/:id/<coleção>/:itemId). */
export const ParamItemDaFicha = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
  itemId: z.coerce.number().int().positive().max(4294967295),
});
export type ParamItemDaFicha = z.infer<typeof ParamItemDaFicha>;
