/**
 * Formulários do Meu espaço (modules/meu/pages/formularios.php,
 * formulario.php e lib.php; docs/porte-meu-espaco.md MS71–MS84).
 *
 * A TELA reutiliza o componente de perguntas do RH (RHC52), generalizado
 * para receber o conjunto de tipos (DMS9). A REGRA é a do Meu espaço, que
 * difere da das pesquisas do RH: tipos próprios (textarea, sem escala),
 * opções sem eliminar repetidas, escolha sem opção vira texto, nota de 1 a 5
 * presa à faixa em vez de recusada, múltipla escolha gravada com " · ". Por
 * isso normalizarCampos e conferirRespostaMeu portam meu_campos_do_post e
 * meu_valida_resposta, e não o normalizarPerguntas/conferirResposta do RH.
 */
import { z } from 'zod';
import { trimPhp } from '../login';
import { intCastPhp } from '../rh/comum';
import { jsonListaPhp } from '../rh/perguntas';
import {
  CampoAparado,
  CampoMarcadoMeu,
  CampoMeu,
  IdRegistro,
  LIMITES_MEU,
  cortarCaracteres,
  textoDoCampo,
  vazioPhp,
} from './comum';
import { MENSAGENS_MEU } from './mensagens';

/** Tipos (meu_tipos_campo), na ordem da tela; o banco tem a mesma lista no ENUM. */
export const TIPOS_CAMPO_MEU = [
  'text',
  'textarea',
  'choice',
  'multiple',
  'yes_no',
  'number',
  'date',
  'rating',
] as const;
export type TipoCampoMeu = (typeof TIPOS_CAMPO_MEU)[number];

export const ROTULOS_TIPO_CAMPO_MEU: Record<TipoCampoMeu, string> = {
  text: 'Texto curto',
  textarea: 'Texto longo',
  choice: 'Escolha única',
  multiple: 'Múltipla escolha',
  yes_no: 'Sim / Não',
  number: 'Número',
  date: 'Data',
  rating: 'Nota de 1 a 5',
};

/** Uma linha do construtor como chega (campos[i][...] do PHP). */
export const CampoDoConstrutor = z
  .object({
    rotulo: CampoMeu,
    tipo: CampoMeu,
    opcoes: CampoMeu,
    obrigatorio: CampoMeu,
    ajuda: CampoMeu,
  })
  .loose();
export type CampoDoConstrutor = z.infer<typeof CampoDoConstrutor>;

/** O que vai a meu_formulario_campos. */
export interface CampoNormalizado {
  rotulo: string;
  tipo: TipoCampoMeu;
  /** json_encode da lista com JSON_UNESCAPED_UNICODE ("/" escapado), ou null. */
  opcoes: string | null;
  obrigatorio: 0 | 1;
  ajuda: string | null;
  ordem: number;
}

/**
 * meu_campos_do_post (lib.php): linha sem rótulo é ignorada; tipo fora da
 * lista → text; escolha: opções por linha, aparadas, vazias fora, cortadas
 * em 200 (repetidas ficam); escolha sem opção vira text; rótulo em 500;
 * ajuda aparada em 255 (vazio ou "0" → null); ordem sequencial a partir de 0.
 */
export function normalizarCampos(entrada: readonly unknown[]): CampoNormalizado[] {
  const saida: CampoNormalizado[] = [];
  let ordem = 0;
  for (const bruta of entrada) {
    if (typeof bruta !== 'object' || bruta === null || Array.isArray(bruta)) continue;
    const lido = CampoDoConstrutor.safeParse(bruta);
    if (!lido.success) continue;
    const c = lido.data;
    const rotulo = trimPhp(textoDoCampo(c.rotulo));
    if (rotulo === '') continue;
    const tipoLido = typeof c.tipo === 'string' ? c.tipo : '';
    let tipo: TipoCampoMeu = (TIPOS_CAMPO_MEU as readonly string[]).includes(tipoLido)
      ? (tipoLido as TipoCampoMeu)
      : 'text';
    const ops: string[] = [];
    if (tipo === 'choice' || tipo === 'multiple') {
      for (const linha of textoDoCampo(c.opcoes).split('\n')) {
        const o = trimPhp(linha);
        if (o !== '') ops.push(cortarCaracteres(o, LIMITES_MEU.caracteresOpcao));
      }
      if (ops.length === 0) tipo = 'text';
    }
    const ajuda = cortarCaracteres(trimPhp(textoDoCampo(c.ajuda)), LIMITES_MEU.caracteresAjuda);
    saida.push({
      rotulo: cortarCaracteres(rotulo, LIMITES_MEU.caracteresRotulo),
      tipo,
      opcoes: ops.length > 0 ? jsonListaPhp(ops) : null,
      obrigatorio: vazioPhp(textoDoCampo(c.obrigatorio)) ? 0 : 1,
      ajuda: vazioPhp(ajuda) ? null : ajuda,
      ordem: ordem++,
    });
  }
  return saida;
}

/** Campo gravado como a conferência o vê. */
export interface CampoParaResponder {
  tipo: string;
  /** Texto JSON gravado em meu_formulario_campos.opcoes. */
  opcoes: string | null;
}

/** [nota, texto] gravados em meu_formulario_respostas. */
export type RespostaConferidaMeu = [number | null, string];

function opcoesGravadas(json: string | null): string[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : String(x))) : [];
  } catch {
    return [];
  }
}

/** is_scalar + (string) do PHP (true → "1", false → ""; lista/objeto → ""). */
function escalar(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? '1' : '';
  return '';
}

function dataReal(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mes >= 1 && mes <= 12 && d >= 1 && d <= new Date(Date.UTC(a, mes, 0)).getUTCDate();
}

const INT32_MAX = 2_147_483_647;

/**
 * meu_valida_resposta (lib.php): null = vazio/inválido (o chamador decide
 * se falta resposta obrigatória). Nota e número: (int) do PHP; a nota fica
 * presa em 1..5 (até "abc" vira 1). Múltipla: as marcadas que existem nas
 * opções, na ordem e com repetição como vieram, unidas por " · ". Escolha:
 * igualdade exata. Sim/Não: 'sim'/'nao' → [1,'Sim'] / [0,'Não']. Data: só
 * AAAA-MM-DD real (XMS3). Texto: aparado e cortado em 5 000.
 *
 * Número fora do INT do banco → null (XMS4; o PHP dava erro do banco).
 */
export function conferirRespostaMeu(campo: CampoParaResponder, bruto: unknown): RespostaConferidaMeu | null {
  const ops = opcoesGravadas(campo.opcoes);
  switch (campo.tipo) {
    case 'rating':
    case 'number': {
      const v = trimPhp(escalar(bruto));
      if (v === '') return null;
      let n = intCastPhp(v);
      if (campo.tipo === 'rating') n = Math.max(1, Math.min(5, n));
      if (Math.abs(n) > INT32_MAX) return null;
      return [n, String(n)];
    }
    case 'multiple': {
      const lista = Array.isArray(bruto) ? bruto : [];
      const sel = lista.map(escalar).filter((s) => ops.includes(s));
      return sel.length === 0 ? null : [null, sel.join(' · ')];
    }
    case 'choice': {
      const v = escalar(bruto);
      return v === '' || !ops.includes(v) ? null : [null, v];
    }
    case 'yes_no': {
      const v = escalar(bruto);
      if (v !== 'sim' && v !== 'nao') return null;
      return v === 'sim' ? [1, 'Sim'] : [0, 'Não'];
    }
    case 'date': {
      const v = trimPhp(escalar(bruto));
      return v === '' || !dataReal(v) ? null : [null, v];
    }
    default: {
      const v = trimPhp(escalar(bruto));
      return v === '' ? null : [null, cortarCaracteres(v, LIMITES_MEU.caracteresRespostaTexto)];
    }
  }
}

/** "Faltou responder: a; b; c; d; e e mais N." (formulario.php). */
export function mensagemFaltouResponder(rotulos: readonly string[]): string {
  const n = LIMITES_MEU.faltantesListados;
  return (
    'Faltou responder: ' +
    rotulos.slice(0, n).join('; ') +
    (rotulos.length > n ? ` e mais ${rotulos.length - n}` : '') +
    '.'
  );
}

export const FormularioEntrada = z.object({
  titulo: CampoAparado,
  descricao: CampoAparado,
  ativo: CampoMarcadoMeu,
  campos: z.array(z.unknown()).max(LIMITES_MEU.perguntasPorFormulario).optional(),
});
export type FormularioEntrada = z.infer<typeof FormularioEntrada>;

/** Título obrigatório ("O formulário precisa de um título."). */
export function conferirFormulario(f: FormularioEntrada): string | null {
  return f.titulo === '' ? MENSAGENS_MEU.formularioSemTitulo : null;
}

/** Envio do formulário de outra pessoa: respostas por id do campo. */
export const EnvioFormularioEntrada = z.object({
  titulo: CampoAparado,
  mensagem: CampoAparado,
  campo: z.record(z.string().regex(/^\d{1,20}$/), z.unknown()).optional(),
});
export type EnvioFormularioEntrada = z.infer<typeof EnvioFormularioEntrada>;

export const CampoResposta = z.object({
  id: IdRegistro,
  rotulo: z.string(),
  tipo: z.enum(TIPOS_CAMPO_MEU),
  opcoes: z.array(z.string()),
  obrigatorio: z.boolean(),
  ajuda: z.string().nullable(),
  ordem: z.number().int(),
});
export type CampoResposta = z.infer<typeof CampoResposta>;

export const FormularioResposta = z.object({
  id: IdRegistro,
  titulo: z.string(),
  descricao: z.string().nullable(),
  ativo: z.boolean(),
  donoNome: z.string(),
  /** Solicitações nascidas dele; > 0 trava as perguntas (meu_formulario_congelado). */
  usos: z.number().int().nonnegative(),
  campos: z.array(CampoResposta),
});
export type FormularioResposta = z.infer<typeof FormularioResposta>;

export const ListaFormulariosResposta = z.object({
  meus: z.array(FormularioResposta.omit({ campos: true })),
  deOutros: z.array(FormularioResposta.omit({ campos: true, usos: true })),
});
export type ListaFormulariosResposta = z.infer<typeof ListaFormulariosResposta>;
