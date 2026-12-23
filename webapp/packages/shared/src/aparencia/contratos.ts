/**
 * Contratos da Aparência, da marca na tela e do portal inicial
 * (docs/porte-aparencia.md §3.1, §8). A validação campo a campo
 * (Branding::normalizeField, AP40) fica no módulo único e na API: aqui os
 * contratos só recusam o que nunca chega a ser normalizado (tipo errado,
 * texto acima do teto do app, chave desconhecida) e dão a forma das
 * respostas.
 */
import { z } from 'zod';
import {
  CAMPOS_IMAGEM,
  CHAVES_MARCA,
  COLUNAS_INICIO,
  ESTADOS,
  FORMATOS_INICIO,
  LAYOUTS_ENTRADA,
  LIMITES,
  MODOS_MENU,
  MODOS_TEMA,
  TONS_MURAL,
  type ChaveMarca,
} from './catalogos';

const chavesDe = <T extends Record<string, unknown>>(o: T) =>
  Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

/** Cor como o PHP aceita (Tokens::isColor): #abc ou #aabbcc, com espaços em volta. */
export const Cor = z
  .string()
  .max(32)
  .refine((v) => /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v.trim()), 'cor inválida');
export type Cor = z.infer<typeof Cor>;

/** Cor normalizada (Tokens::color): #rrggbb minúsculo. */
export const CorNormalizada = z.string().regex(/^#[0-9a-f]{6}$/);

/** Cor ou vazio ("herda", "usa o padrão"). */
export const CorOuVazio = z.union([z.literal(''), Cor]);

/** Identificador positivo vindo da rota (:id). */
const IdPositivo = z.coerce.number().int().positive().max(4_294_967_295);
export const ParamIdTema = z.object({ id: IdPositivo });
export const ParamIdUnidade = z.object({ id: IdPositivo });

/** Valores de todas as chaves `brand.*` (texto, como o banco guarda). */
export const ValoresMarca = z.object(
  Object.fromEntries(CHAVES_MARCA.map((k) => [k, z.string()])) as Record<ChaveMarca, z.ZodString>,
);
export type ValoresMarca = z.infer<typeof ValoresMarca>;

/** As chaves que o formulário manda: todas menos as imagens (que vêm só do envio, AP40). */
const CHAVES_DO_FORMULARIO = CHAVES_MARCA.filter(
  (k) => !(CAMPOS_IMAGEM as readonly string[]).includes(k),
) as Exclude<ChaveMarca, (typeof CAMPOS_IMAGEM)[number]>[];

/** Teto por campo antes da normalização (o corte do PHP é feito depois, AP40/AP41). */
function tetoDoCampo(chave: ChaveMarca): number {
  // CSS e mural: o teto é o do corpo (o PHP corta e grava, fid1-01).
  if (chave === 'custom_css') return LIMITES.corpoGravacaoBytes;
  if (chave === 'home_message') return LIMITES.corpoGravacaoBytes;
  return 2000;
}

/**
 * PUT /aparencia (AP39, AP40): chaves conhecidas, todas opcionais (como o
 * POST do PHP: chave ausente não é gravada); cada valor é texto e passa pela
 * normalização do PHP no servidor. Chave desconhecida recusa o pedido.
 */
export const GravarAparencia = z
  .object(
    Object.fromEntries(
      CHAVES_DO_FORMULARIO.map((k) => [k, z.string().max(tetoDoCampo(k)).optional()]),
    ) as Record<(typeof CHAVES_DO_FORMULARIO)[number], z.ZodOptional<z.ZodString>>,
  )
  .strict();
export type GravarAparencia = z.infer<typeof GravarAparencia>;

/** POST /aparencia/restaurar (AP57). */
export const RestaurarAparencia = z.object({ manterImagens: z.boolean().default(true) }).strict();
export type RestaurarAparencia = z.input<typeof RestaurarAparencia>;

/** Um aviso de contraste do servidor (core_appearance_contrast_warnings, AP36). */
export const AvisoDeContraste = z.object({
  par: z.enum(['menu', 'primaria']),
  razao: z.number().nonnegative(),
  texto: z.string(),
});
export type AvisoDeContraste = z.infer<typeof AvisoDeContraste>;

/** Uma imagem gravada (caminho relativo como o banco guarda e a URL para a tela). */
export const ImagemGravada = z.object({
  caminho: z.string().max(255),
  url: z.string().max(512),
});

export const CampoImagem = z.enum(CAMPOS_IMAGEM);
export type CampoImagem = z.infer<typeof CampoImagem>;

/** GET /aparencia (AP32–AP37, AP47): os valores do PORTAL, sem a unidade da sessão (XA9). */
export const TelaAparencia = z.object({
  valores: ValoresMarca,
  /** O nome resolvido (AP2), para o campo quando `name` está vazio (AP34). */
  nomeResolvido: z.string(),
  imagens: z.object(
    Object.fromEntries(CAMPOS_IMAGEM.map((k) => [k, ImagemGravada.nullable()])) as Record<
      (typeof CAMPOS_IMAGEM)[number],
      z.ZodNullable<typeof ImagemGravada>
    >,
  ),
  /** "X,X MB": o menor entre 2 MB e os tetos de envio do servidor (AP35). */
  limiteDeEnvio: z.string(),
  avisosDeContraste: z.array(AvisoDeContraste).max(2),
  /** O CSS gravado seria alterado pelo filtro atual (AP47). */
  cssFiltradoAoServir: z.boolean(),
  /** Há mais de uma unidade ativa (o cartão da unidade aparece, AP60). */
  multiUnidade: z.boolean(),
  /**
   * Onde o navegador busca os uploads (UPLOADS_URL, XA4), sem barra no fim: a
   * amostra reescreve o `url('uploads/…')` do CSS livre como o css-livre.css.
   */
  baseUploads: z.string().max(512),
});
export type TelaAparencia = z.infer<typeof TelaAparencia>;

/** Resposta do PUT: os avisos de AP39 (vazio = "Aparência salva."). */
export const ResultadoGravacao = z.object({
  avisos: z.array(z.string()),
  mensagem: z.string(),
});
export type ResultadoGravacao = z.infer<typeof ResultadoGravacao>;

/** Envio ou remoção de imagem (AP43, AP44). */
export const ResultadoImagem = z.object({
  campo: CampoImagem,
  imagem: ImagemGravada.nullable(),
});
export type ResultadoImagem = z.infer<typeof ResultadoImagem>;

/** Um tema na lista (AP50). Sem o autor: a tela não mostra (AP66). */
export const TemaNaLista = z.object({
  id: z.number().int().positive(),
  nome: z.string().max(LIMITES.nomeTema),
  descricao: z.string().max(LIMITES.descricaoTema).nullable(),
  retorno: z.boolean(),
  /** As três bolinhas: primary, accent, body_bg do tema (Tokens::color, reserva #cccccc). */
  bolinhas: z.tuple([CorNormalizada, CorNormalizada, CorNormalizada]),
  emUso: z.boolean(),
});
export type TemaNaLista = z.infer<typeof TemaNaLista>;

/** GET /aparencia/temas: próprios por id decrescente, depois os retornos (AP50). */
export const ListaTemas = z.object({
  disponivel: z.boolean(),
  proprios: z.array(TemaNaLista).max(LIMITES.temasListados),
  retornos: z.array(TemaNaLista).max(LIMITES.temasListados),
});
export type ListaTemas = z.infer<typeof ListaTemas>;

/** POST /aparencia/temas (AP51): o servidor apara, corta e resolve nome repetido. */
export const NovoTema = z
  .object({
    nome: z.string().max(1000),
    descricao: z.string().max(4000).default(''),
  })
  .strict();
export type NovoTema = z.input<typeof NovoTema>;

export const TemaCriado = z.object({ id: z.number().int().positive(), nome: z.string() });
export type TemaCriado = z.infer<typeof TemaCriado>;

/** POST /aparencia/temas/:id/aplicar (AP52). */
export const TemaAplicado = z.object({ retornoId: z.number().int().nonnegative() });
export type TemaAplicado = z.infer<typeof TemaAplicado>;

/** GET /aparencia/temas/:id/valores: os valores normalizados para a amostra (AP54, XA11). */
export const ValoresTema = z.object({ nome: z.string(), valores: ValoresMarca });
export type ValoresTema = z.infer<typeof ValoresTema>;

/** Uma unidade no cartão (AP60): só as 3 chaves que o cartão grava, cruas. */
export const UnidadeNaLista = z.object({
  id: z.number().int().positive(),
  nome: z.string(),
  personalizacoes: z.number().int().nonnegative(),
  name: z.string(),
  primary: z.string(),
  accent: z.string(),
});
export type UnidadeNaLista = z.infer<typeof UnidadeNaLista>;

export const ListaUnidades = z.object({
  unidades: z.array(UnidadeNaLista),
  /** Os valores do portal, para os placeholders. */
  portal: z.object({ name: z.string(), primary: z.string(), accent: z.string() }),
});
export type ListaUnidades = z.infer<typeof ListaUnidades>;

/** PUT /aparencia/unidades/:id (AP61): vazio = herda do portal. */
export const GravarUnidade = z
  .object({
    name: z.string().max(1000).optional(),
    primary: z.string().max(32).optional(),
    accent: z.string().max(32).optional(),
  })
  .strict();
export type GravarUnidade = z.infer<typeof GravarUnidade>;

/** Relatório de contraste (Tokens::contrastReport, AP9). */
export const RelatorioContraste = z.object({
  ratio: z.number(),
  texto: z.string().regex(/^\d+,\d:1$/),
  aa: z.boolean(),
  aa_large: z.boolean(),
  aaa: z.boolean(),
  nivel: z.enum(['ok', 'aviso', 'erro']),
  resumo: z.enum(['AAA', 'AA', 'AA só em texto grande', 'não legível']),
});
export type RelatorioContraste = z.infer<typeof RelatorioContraste>;

/** Uma cor da galeria (AP62). */
export const CorNaGaleria = z.object({
  chave: z.enum(['primary', 'accent', 'success', 'warning', 'danger', 'info']),
  rotulo: z.string(),
  cor: CorNormalizada,
  textoSobre: CorNormalizada,
  sobreEla: RelatorioContraste,
  noFundo: RelatorioContraste,
});
export const Galeria = z.object({ cores: z.array(CorNaGaleria).length(6) });
export type Galeria = z.infer<typeof Galeria>;

/** O arquivo exportado (AP58): o formato, a data e as 40 chaves sem as imagens. */
export const TemaExportado = z.object({ _formato: z.string(), _gerado_em: z.string() }).catchall(z.unknown());
export type TemaExportado = z.infer<typeof TemaExportado>;

/** A entrada com a marca (AP25), em GET /publico/marca. */
export const EntradaDaMarca = z.object({
  logo: z.string().nullable(),
  mensagem: z.string(),
  rodape: z.string(),
  layout: z.enum(chavesDe(LAYOUTS_ENTRADA)),
  /** URL do fundo; o lado a lado só vale com ela (AP25). */
  fundo: z.string().nullable(),
});
export type EntradaDaMarca = z.infer<typeof EntradaDaMarca>;

/** A página inicial com as opções da marca (AP26–AP30), no /me. */
export const InicioDaMarca = z.object({
  saudacao: z.boolean(),
  /** O título já resolvido: home_title com {nome}/{primeiro_nome} trocados, ou "Olá, <primeiro> 👋". */
  titulo: z.string(),
  /** home_subtitle, ou "Escolha um módulo para começar.". */
  subtitulo: z.string(),
  formato: z.enum(chavesDe(FORMATOS_INICIO)),
  colunas: z.enum(chavesDe(COLUNAS_INICIO)),
  descricao: z.boolean(),
  icones: z.boolean(),
  /** O mural já filtrado de novo ao ler (XA13); vazio = sem mural. */
  mural: z.string(),
  tom: z.enum(chavesDe(TONS_MURAL)),
});
export type InicioDaMarca = z.infer<typeof InicioDaMarca>;

/**
 * A marca que a tela usa (substitui as variáveis no JSON, XA5): o resto
 * vem das folhas `{BASE}/marca.css` e `marca-sessao.css`; `versao` muda
 * quando a marca muda, para o <link> trocar.
 */
export const MarcaDaTela = z.object({
  nome: z.string(),
  nomeCurto: z.string(),
  corTema: CorNormalizada,
  topoEscuro: z.boolean(),
  /** Logo do topo já escolhido pelo estilo do topo (AP22). */
  logoTopo: z.string().nullable(),
  favicon: z.string().nullable(),
  modoTema: z.enum(chavesDe(MODOS_TEMA)),
  alternador: z.boolean(),
  modoMenu: z.enum(chavesDe(MODOS_MENU)),
  versao: z.string().regex(/^[0-9a-f]{1,64}$/),
  versaoCssLivre: z.string().regex(/^[0-9a-f]{0,10}$/),
});
export type MarcaDaTela = z.infer<typeof MarcaDaTela>;

/** Os estados que a galeria e as cores de estado usam. */
export const ChaveEstado = z.enum(chavesDe(ESTADOS));
