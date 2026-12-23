/**
 * Diagramas: o JSON v1, a lista, criar, salvar o desenho, propriedades,
 * versões, exportar e salvar como modelo (lib/diagram.php,
 * pages/diagrams.php; docs/porte-planejamento.md, PL108 a PL141).
 *
 * O JSON que chega para salvar é `unknown`: a validação é a do PHP
 * (plan_diagram_validate, portada no pacote de diagramas), que nunca recusa —
 * normaliza. Os tipos abaixo descrevem o que SAI da validação.
 */
import { z } from 'zod';
import { DataHoraBanco, IdOpcional, IdRegistro, TextoEntrada, TipoDiagrama } from './comum';

/** Os 13 tipos de nó (lib/diagram.php:43-60), na ordem da paleta do editor. */
export const TipoNo = z.enum([
  'start',
  'end',
  'process',
  'decision',
  'io',
  'document',
  'database',
  'subprocess',
  'note',
  'text',
  'lane',
  'circle',
  'actor',
]);
export type TipoNo = z.infer<typeof TipoNo>;

/** Rótulo, tamanho e cores padrão de cada tipo de nó (lib/diagram.php:43-60). */
export const TIPOS_NO: Record<
  TipoNo,
  { rotulo: string; w: number; h: number; fill: string; stroke: string }
> = {
  start: { rotulo: 'Início', w: 160, h: 56, fill: '#e8f5e9', stroke: '#2e7d32' },
  end: { rotulo: 'Fim', w: 160, h: 56, fill: '#ffebee', stroke: '#c62828' },
  process: { rotulo: 'Processo', w: 200, h: 70, fill: '#ffffff', stroke: '#1565c0' },
  decision: { rotulo: 'Decisão', w: 180, h: 110, fill: '#fff8e1', stroke: '#ef6c00' },
  io: { rotulo: 'Entrada / saída', w: 200, h: 70, fill: '#ede7f6', stroke: '#5e35b1' },
  document: { rotulo: 'Documento', w: 200, h: 80, fill: '#ffffff', stroke: '#546e7a' },
  database: { rotulo: 'Banco de dados', w: 160, h: 90, fill: '#e0f2f1', stroke: '#00695c' },
  subprocess: { rotulo: 'Subprocesso', w: 220, h: 70, fill: '#e3f2fd', stroke: '#1565c0' },
  note: { rotulo: 'Nota', w: 200, h: 90, fill: '#fff9c4', stroke: '#f9a825' },
  text: { rotulo: 'Texto', w: 200, h: 40, fill: 'none', stroke: 'none' },
  lane: { rotulo: 'Raia', w: 800, h: 220, fill: '#f8f9fa', stroke: '#adb5bd' },
  circle: { rotulo: 'Conector', w: 60, h: 60, fill: '#ffffff', stroke: '#1565c0' },
  actor: { rotulo: 'Ator', w: 100, h: 120, fill: '#ffffff', stroke: '#37474f' },
};

/** Ícone do modelo criado a partir de um diagrama, pelo tipo (diagrams.php:380-381). */
export const ICONES_MODELO_POR_TIPO: Partial<Record<TipoDiagrama, string>> = {
  flowchart: 'bi-diagram-3',
  process_map: 'bi-layout-three-columns',
  org_chart: 'bi-diagram-2',
  mind_map: 'bi-share',
  swot: 'bi-grid-1x2',
};
export const ICONE_MODELO_PADRAO = 'bi-diagram-3';

export const LadoAresta = z.enum(['top', 'right', 'bottom', 'left']);
export type LadoAresta = z.infer<typeof LadoAresta>;

/** Cor aceita depois da validação: #rgb, #rrggbb, #rrggbbaa (minúsculas) ou 'none'. */
export const CorDiagrama = z.string().regex(/^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|none)$/);

/** Tela (lib/diagram.php:176-182): inteiros. */
export const TelaDiagrama = z.object({
  w: z.number().int().min(200).max(20000),
  h: z.number().int().min(200).max(20000),
  grid: z.number().int().min(0).max(200),
  bg: CorDiagrama,
});
export type TelaDiagrama = z.infer<typeof TelaDiagrama>;

/**
 * Id de nó ou aresta (plan_diagram_id): o `$` do PCRE sem o modificador D também casa antes
 * de um "\n" final, que fica no id (fid2-02).
 */
export const IdElementoDiagrama = z.string().regex(/^[A-Za-z0-9_-]{1,40}\n?$/);

/** Nó normalizado (lib/diagram.php:212-243), na ordem de chaves do texto canônico. */
export const NoDiagrama = z.object({
  id: IdElementoDiagrama,
  type: TipoNo,
  x: z.number().min(-100000).max(100000),
  y: z.number().min(-100000).max(100000),
  w: z.number().min(10).max(20000),
  h: z.number().min(10).max(20000),
  text: z.string(),
  fill: CorDiagrama.optional(),
  stroke: CorDiagrama.optional(),
  color: CorDiagrama.optional(),
  fontSize: z.number().int().min(6).max(120).optional(),
  bold: z.literal(true).optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  strokeWidth: z.number().min(0).max(20).optional(),
  link: z.string().max(500).optional(),
});
export type NoDiagrama = z.infer<typeof NoDiagrama>;

export const PontoAresta = z.object({ x: z.number(), y: z.number() });

/** Aresta normalizada (lib/diagram.php:267-306). */
export const ArestaDiagrama = z.object({
  id: IdElementoDiagrama,
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
  fromSide: LadoAresta.optional(),
  toSide: LadoAresta.optional(),
  style: z.literal('dashed').optional(),
  arrow: z.enum(['end', 'both', 'none']).optional(),
  route: z.literal('straight').optional(),
  color: CorDiagrama.optional(),
  width: z.number().min(0.5).max(12).optional(),
  points: z.array(PontoAresta).max(50).optional(),
});
export type ArestaDiagrama = z.infer<typeof ArestaDiagrama>;

/** O documento v1 normalizado (lib/diagram.php:11-16). */
export const DiagramaV1 = z.object({
  v: z.literal(1),
  canvas: TelaDiagrama,
  nodes: z.array(NoDiagrama).max(2000),
  edges: z.array(ArestaDiagrama).max(4000),
});
export type DiagramaV1 = z.infer<typeof DiagramaV1>;

/** Diagrama em branco (lib/diagram.php:63-71). */
export const DIAGRAMA_EM_BRANCO: DiagramaV1 = {
  v: 1,
  canvas: { w: 1600, h: 1000, grid: 20, bg: '#ffffff' },
  nodes: [],
  edges: [],
};

// ---------------------------------------------------------------- lista e criação

/** Filtros (diagrams.php:890-917), como texto, como o PHP os lê. */
export const ConsultaListaDiagramas = z.object({
  tipo: z.string().max(32).optional(),
  busca: z.string().max(1000).optional(),
  escopo: z.string().max(32).optional(),
  plano: z.string().max(32).optional(),
});
export type ConsultaListaDiagramas = z.infer<typeof ConsultaListaDiagramas>;

export const ItemListaDiagramas = z.object({
  id: IdRegistro,
  titulo: z.string(),
  descricao: z.string().nullable(),
  tipo: TipoDiagrama,
  publico: z.boolean(),
  versao: z.number().int().positive(),
  planoId: IdRegistro.nullable(),
  planoTitulo: z.string().nullable(),
  autor: z.string().nullable(),
  atualizadoEm: DataHoraBanco,
  /** SVG da miniatura (gravado ou feito na hora, até 40 por página); a tela mostra como imagem (XPL11). */
  miniatura: z.string().nullable(),
});
export type ItemListaDiagramas = z.infer<typeof ItemListaDiagramas>;

export const ListaDiagramasResposta = z.object({
  diagramas: z.array(ItemListaDiagramas),
  pode: z.object({ criar: z.boolean(), editar: z.boolean(), excluir: z.boolean() }),
});
export type ListaDiagramasResposta = z.infer<typeof ListaDiagramasResposta>;

/** Modelo de diagrama ativo oferecido no "Novo diagrama" (diagrams.php:118-121,477-489). */
export const ModeloDiagramaParaUso = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  icone: z.string().nullable(),
  /** SVG da miniatura; null acima de 256 KB ou fora do orçamento do pedido (carga2-01, XPL35): a tela mostra o ícone. */
  miniatura: z.string().nullable(),
  /** O tipo que o mapa de nomes do PHP sugere (diagrams.php:423; PDP6), ou null. */
  tipoSugerido: TipoDiagrama.nullable(),
});
export type ModeloDiagramaParaUso = z.infer<typeof ModeloDiagramaParaUso>;

export const ModelosDiagramaResposta = z.object({
  modelos: z.array(ModeloDiagramaParaUso),
  planos: z.array(z.object({ id: IdRegistro, titulo: z.string() })),
});
export type ModelosDiagramaResposta = z.infer<typeof ModelosDiagramaResposta>;

/** Criar (diagrams.php:256-292). */
export const NovoDiagramaEntrada = z.object({
  titulo: TextoEntrada.default(''),
  tipo: z.string().max(32).default('flowchart'),
  descricao: TextoEntrada.default(''),
  modeloId: IdOpcional,
  planoId: IdOpcional,
  publico: z.boolean().default(true),
});
export type NovoDiagramaEntrada = z.input<typeof NovoDiagramaEntrada>;

// ---------------------------------------------------------------- detalhe e desenho

export const DetalheDiagramaResposta = z.object({
  diagrama: z.object({
    id: IdRegistro,
    titulo: z.string(),
    descricao: z.string().nullable(),
    tipo: TipoDiagrama,
    publico: z.boolean(),
    versao: z.number().int().positive(),
    planoId: IdRegistro.nullable(),
    planoTitulo: z.string().nullable(),
    autor: z.string().nullable(),
    atualizadoPor: z.string().nullable(),
    criadoEm: DataHoraBanco,
    atualizadoEm: DataHoraBanco,
  }),
  dados: DiagramaV1,
  pode: z.object({
    editar: z.boolean(),
    exportar: z.boolean(),
    excluir: z.boolean(),
    criarModelo: z.boolean(),
    atualizarModelo: z.boolean(),
  }),
  /**
   * Os modelos de diagrama que "Salvar como modelo" pode atualizar (todos,
   * ativos ou não, por ordem e nome — diagrams.php:524); vazio sem templates.edit.
   */
  modelosDiagrama: z.array(z.object({ id: IdRegistro, nome: z.string() })),
  /** Planos rascunho/ativos das Propriedades (pdg_plans_for_select), só com diagrams.edit. */
  planos: z.array(z.object({ id: IdRegistro, titulo: z.string() })),
  /**
   * XPL12: link relativo de nó → o endereço no app (ou null: sem tela
   * equivalente, a tela leva ao Início). Links absolutos não entram.
   */
  links: z.record(z.string(), z.string().nullable()),
});
export type DetalheDiagramaResposta = z.infer<typeof DetalheDiagramaResposta>;

/**
 * Salvar o desenho (diagrams.php:190-246). `versaoBase` é a versão que o
 * editor abriu (XPL5). Corpo até 2 097 152 bytes (413 com a mensagem do PHP).
 */
export const DesenhoEntrada = z.object({
  titulo: z.string().max(1_000_000).optional(),
  nota: z.string().max(1_000_000).optional(),
  dados: z.unknown(),
  versaoBase: z.number().int().positive().optional(),
});
export type DesenhoEntrada = z.infer<typeof DesenhoEntrada>;

export const DesenhoResposta = z.object({
  versao: z.number().int().positive(),
  mudou: z.boolean(),
  titulo: z.string(),
  gravadoEm: DataHoraBanco,
});
export type DesenhoResposta = z.infer<typeof DesenhoResposta>;

/** Propriedades (diagrams.php:339-358). */
export const PropriedadesDiagramaEntrada = z.object({
  titulo: TextoEntrada.optional(),
  tipo: z.string().max(32).optional(),
  descricao: TextoEntrada.default(''),
  planoId: IdOpcional,
  publico: z.boolean().default(false),
});
export type PropriedadesDiagramaEntrada = z.input<typeof PropriedadesDiagramaEntrada>;

// ---------------------------------------------------------------- versões

export const VersaoDiagrama = z.object({
  versao: z.number().int().positive(),
  titulo: z.string(),
  nota: z.string().nullable(),
  autor: z.string().nullable(),
  criadoEm: DataHoraBanco,
  /** LENGTH(data): a tela mostra "N,N KB". */
  bytes: z.number().int().nonnegative(),
});
export type VersaoDiagrama = z.infer<typeof VersaoDiagrama>;

export const ListaVersoesResposta = z.object({
  versaoAtual: z.number().int().positive(),
  titulo: z.string(),
  versoes: z.array(VersaoDiagrama),
  pode: z.object({ restaurar: z.boolean(), exportar: z.boolean() }),
});
export type ListaVersoesResposta = z.infer<typeof ListaVersoesResposta>;

export const ParamVersaoDiagrama = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
  versao: z.coerce.number().int().positive().max(4294967295),
});
export type ParamVersaoDiagrama = z.infer<typeof ParamVersaoDiagrama>;

export const VersaoDiagramaResposta = z.object({
  versao: VersaoDiagrama,
  dados: DiagramaV1,
});
export type VersaoDiagramaResposta = z.infer<typeof VersaoDiagramaResposta>;

export const RestaurarEntrada = z.object({ versao: z.number().int().positive() });
export type RestaurarEntrada = z.infer<typeof RestaurarEntrada>;

// ---------------------------------------------------------------- exportar, imprimir, modelo

/** Exportar (diagrams.php:862-885): formato 'json' ou SVG (padrão); ?v inexistente → a atual. */
export const ConsultaExportarDiagrama = z.object({
  formato: z.string().max(32).optional(),
  v: z.string().max(32).optional(),
});
export type ConsultaExportarDiagrama = z.infer<typeof ConsultaExportarDiagrama>;

/** Imprimir (diagrams.php:807-857): tamanho a4/a3 (padrão A4), ?auto=0 desliga a impressão automática. */
export const TamanhoImpressao = z.enum(['A4', 'A3']);
export type TamanhoImpressao = z.infer<typeof TamanhoImpressao>;

/** Salvar como modelo (diagrams.php:361-406); `dados` = o desenho atual do editor. */
export const SalvarModeloDiagramaEntrada = z.object({
  nome: TextoEntrada.default(''),
  descricao: TextoEntrada.default(''),
  modeloId: IdOpcional,
  dados: z.unknown().optional(),
});
export type SalvarModeloDiagramaEntrada = z.input<typeof SalvarModeloDiagramaEntrada>;
