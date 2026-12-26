/**
 * Contratos dos aniversariantes (RH13; docs/porte-rh-parte-c.md,
 * RHC78–RHC82): a lista do mês, a configuração do cartaz (chaves
 * `rh.birthdays.*` de settings, BirthdayPoster::settings/save) e o relatório
 * do passo da rotina (só contagens).
 */
import { z } from 'zod';
import { cor } from '../aparencia/tokens';
import { trimPhp } from '../login';
import { IdRegistro, intCastPhp } from './comum';

/** Modelos prontos do modo visual (BirthdayPoster::MODELS). */
export const MODELOS_CARTAZ = {
  cartoes: 'Cartões (grade)',
  lista: 'Lista com foto',
  tabela: 'Tabela',
  faixas: 'Faixas destacadas',
} as const;
export type ModeloCartaz = keyof typeof MODELOS_CARTAZ;

/** Formas da foto (BirthdayPoster::PHOTO_SHAPES). */
export const FORMAS_FOTO = {
  circulo: 'Redonda',
  arredondado: 'Cantos arredondados',
  quadrado: 'Quadrada',
} as const;
export type FormaFoto = keyof typeof FORMAS_FOTO;

/** Padrões do modo visual (BirthdayPoster::visualDefaults; também o "Restaurar padrão"). */
export const PADROES_VISUAIS_CARTAZ = {
  model: 'cartoes' as ModeloCartaz,
  columns: 3,
  accent: '',
  card_bg: '#fbfcfe',
  text_color: '#212529',
  border: true,
  title_size: 22,
  font_size: 11,
  photo_shape: 'circulo' as FormaFoto,
  photo_size: 26,
  show_day: true,
  show_date: false,
  show_position: true,
  show_department: true,
  show_age: false,
  show_emoji: true,
};

/** Chaves gravadas em settings, sem o prefixo `rh.birthdays.` (BirthdayPoster::save). */
export const CHAVES_SETTINGS_CARTAZ = [
  'mode',
  'layout_id',
  'title',
  'intro_html',
  'item_html',
  'css',
  'show_photo',
  'order',
  'model',
  'columns',
  'accent',
  'card_bg',
  'text_color',
  'border',
  'title_size',
  'font_size',
  'photo_shape',
  'photo_size',
  'show_day',
  'show_date',
  'show_position',
  'show_department',
  'show_age',
  'show_emoji',
] as const;
export type ChaveSettingsCartaz = (typeof CHAVES_SETTINGS_CARTAZ)[number];
export const PREFIXO_SETTINGS_CARTAZ = 'rh.birthdays.';

function faixa(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * A parte visual da configuração, normalizada como BirthdayPoster::save:
 * modelo e forma fora da lista → o padrão; colunas 1..4; título 8..48;
 * fonte 6..24; foto 8..60; cores pelo Tokens::color (a de destaque vazia =
 * cor da marca). O HTML e o CSS do modo avançado passam pelos sanitizadores
 * de Documentos no servidor.
 */
export function normalizarVisualCartaz(s: Record<string, unknown>) {
  const v = PADROES_VISUAIS_CARTAZ;
  const txt = (k: string) => (typeof s[k] === 'string' ? s[k] : typeof s[k] === 'number' ? String(s[k]) : '');
  const num = (k: string, padrao: number) =>
    s[k] === undefined || s[k] === null ? padrao : intCastPhp(txt(k));
  const flag = (k: string) =>
    !(s[k] === undefined || s[k] === null || s[k] === false || s[k] === '' || s[k] === '0' || s[k] === 0);
  const modelo = txt('model');
  const forma = txt('photo_shape');
  return {
    model: (modelo in MODELOS_CARTAZ ? modelo : v.model) as ModeloCartaz,
    columns: faixa(num('columns', v.columns), 1, 4),
    accent: cor(txt('accent'), ''),
    card_bg: cor(txt('card_bg'), v.card_bg),
    text_color: cor(txt('text_color'), v.text_color),
    border: flag('border'),
    title_size: faixa(num('title_size', v.title_size), 8, 48),
    font_size: faixa(num('font_size', v.font_size), 6, 24),
    photo_shape: (forma in FORMAS_FOTO ? forma : v.photo_shape) as FormaFoto,
    photo_size: faixa(num('photo_size', v.photo_size), 8, 60),
    show_day: flag('show_day'),
    show_date: flag('show_date'),
    show_position: flag('show_position'),
    show_department: flag('show_department'),
    show_age: flag('show_age'),
    show_emoji: flag('show_emoji'),
  };
}
export type VisualCartaz = ReturnType<typeof normalizarVisualCartaz>;

/** Configuração completa do cartaz como a tela a edita (RHC80). */
export const ConfiguracaoCartaz = z.object({
  modo: z.enum(['visual', 'avancado']),
  layoutId: z.number().int().nonnegative(),
  titulo: z.string().max(500),
  introHtml: z.string().max(200_000),
  itemHtml: z.string().max(200_000),
  css: z.string().max(200_000),
  mostrarFoto: z.boolean(),
  ordem: z.enum(['day', 'name']),
  /**
   * As chaves do modo visual (normalizarVisualCartaz lê só as conhecidas):
   * até 64 chaves de até 64 caracteres e 16 KB no total (carga1-06).
   */
  visual: z
    .record(z.string().max(64), z.unknown())
    .refine((v) => Object.keys(v).length <= 64 && JSON.stringify(v).length <= 16_384, {
      message: 'Opções do modo visual além do limite.',
    }),
});
export type ConfiguracaoCartaz = z.infer<typeof ConfiguracaoCartaz>;

/** Título gravado como o PHP (trim(strip_tags)): aqui só o trim; as tags saem no servidor. */
export function tituloDoCartaz(valor: string): string {
  return trimPhp(valor);
}

/** Filtros da lista (RHC78): mês 1..12, ano, departamento (0 = todos). */
export const FiltroAniversariantes = z.object({
  mes: z.coerce.number().int().min(1).max(12),
  ano: z.coerce.number().int().min(1900).max(9999),
  departamento: z.coerce.number().int().nonnegative().max(4294967295).optional().default(0),
});
export type FiltroAniversariantes = z.infer<typeof FiltroAniversariantes>;

export const Aniversariante = z.object({
  id: IdRegistro,
  nome: z.string(),
  dia: z.number().int().min(1).max(31),
  /** O ano pedido menos o do nascimento, como o PHP (negativo num ano anterior; fid2-05). */
  idade: z.number().int(),
  cargo: z.string().nullable(),
  departamento: z.string().nullable(),
  foto: z.boolean(),
});
export type Aniversariante = z.infer<typeof Aniversariante>;

/** Relatório do passo `aniversarios` da rotina (decisão do dono de 23/12/2026, item 2): só contagens. */
export const RelatorioAniversariosRh = z.object({
  aniversariantes: z.number().int().nonnegative(),
  avisosAniversario: z.number().int().nonnegative(),
});
export type RelatorioAniversariosRh = z.infer<typeof RelatorioAniversariosRh>;
