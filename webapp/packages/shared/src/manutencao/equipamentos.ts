/**
 * Contratos de equipamentos: lista e filtros (MA30-MA32), cadastro e edição
 * (MA34-MA37), desativação (MA38), códigos (MA42-MA44), busca por código
 * (MA47), histórico (MA48-MA53) e a consulta da página de etiquetas (MA54,
 * MA55). As respostas levam só as colunas que a tela mostra (§8).
 */
import { z } from 'zod';
import { Criticidade, StatusEquipamento } from './catalogo';
import {
  CARACTERES_MAX_CURTO,
  CARACTERES_MAX_TEXTO,
  DataBanco,
  DataHoraBanco,
  IdOuNulo,
  IdRegistro,
  MensagemResposta,
  OpcaoSelect,
  PaginaPedida,
  Paginacao,
  enumComPadrao,
  inteiroComoPhp,
  textoAparado,
  textoOuNulo,
} from './comum';

const TextoDeFiltro = z.string().max(255).default('');

/**
 * Filtros da lista (`filter`, `filter_status`, `filter_criticality`,
 * `filter_sector`, `filter_category`, `pg` no PHP). Status e criticidade vão
 * como vieram (valor desconhecido → nenhuma linha); setor e categoria pelo
 * (int) do PHP, 0 = todos.
 */
export const FiltroEquipamentos = z.object({
  busca: TextoDeFiltro,
  status: z.string().max(32).default(''),
  criticidade: z.string().max(32).default(''),
  setor: inteiroComoPhp(0),
  categoria: inteiroComoPhp(0),
  pagina: PaginaPedida,
});
export type FiltroEquipamentos = z.infer<typeof FiltroEquipamentos>;

/** Uma linha da lista (MA30). `codigo` = os 12 dígitos crus (a tela formata). */
export const LinhaEquipamento = z.object({
  id: IdRegistro,
  codigo: z.string().nullable(),
  codigoPatrimonial: z.string().nullable(),
  nome: z.string(),
  fabricante: z.string().nullable(),
  modelo: z.string().nullable(),
  setor: z.string().nullable(),
  categoria: z.string().nullable(),
  criticidade: z.string(),
  status: z.string(),
});
export type LinhaEquipamento = z.infer<typeof LinhaEquipamento>;

/** Lista com a paginação e quantos ainda não têm código (MA32: o GET não grava). */
export const ListaEquipamentosResposta = z.object({
  itens: z.array(LinhaEquipamento),
  paginacao: Paginacao,
  semCodigo: z.number().int().nonnegative(),
});
export type ListaEquipamentosResposta = z.infer<typeof ListaEquipamentosResposta>;

/** Selects da lista e dos formulários: setores e categorias da unidade, de todos os status (MA34). */
export const OpcoesEquipamento = z.object({
  setores: z.array(OpcaoSelect),
  categorias: z.array(OpcaoSelect),
});
export type OpcoesEquipamento = z.infer<typeof OpcoesEquipamento>;

/**
 * Cadastro e edição (MA35, MA37), coletados como o PHP: textos aparados,
 * vazio ou "0" → nulo; setor, categoria e vida útil pelo (int), 0 → nulo;
 * criticidade fora da lista → 'medium'; status fora → 'active'; o código
 * informado só com os dígitos (a validação, na ordem do PHP, é do servidor).
 */
export const EquipamentoEntrada = z.object({
  nome: textoAparado(),
  codigo: z
    .union([z.string().max(CARACTERES_MAX_CURTO), z.number(), z.null()])
    .optional()
    .transform((v) => (v === undefined || v === null ? '' : String(v).replace(/\D+/g, ''))),
  codigoPatrimonial: textoOuNulo(),
  fabricante: textoOuNulo(),
  modelo: textoOuNulo(),
  numeroSerie: textoOuNulo(),
  dataAquisicao: textoOuNulo(64),
  dataInstalacao: textoOuNulo(64),
  setorId: IdOuNulo,
  categoriaId: IdOuNulo,
  criticidade: enumComPadrao(Criticidade.options, 'medium'),
  status: enumComPadrao(StatusEquipamento.options, 'active'),
  vidaUtilAnos: IdOuNulo,
  descricao: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type EquipamentoEntrada = z.input<typeof EquipamentoEntrada>;
export type EquipamentoColetado = z.output<typeof EquipamentoEntrada>;

/** Os dados de um equipamento como o formulário de edição e o histórico mostram (MA36, MA49). */
export const DadosEquipamento = z.object({
  id: IdRegistro,
  codigo: z.string().nullable(),
  codigoPatrimonial: z.string().nullable(),
  nome: z.string(),
  fabricante: z.string().nullable(),
  modelo: z.string().nullable(),
  numeroSerie: z.string().nullable(),
  dataAquisicao: DataBanco.nullable(),
  dataInstalacao: DataBanco.nullable(),
  setorId: IdRegistro.nullable(),
  categoriaId: IdRegistro.nullable(),
  criticidade: z.string(),
  status: z.string(),
  vidaUtilAnos: z.number().int().nullable(),
  descricao: z.string().nullable(),
});
export type DadosEquipamento = z.infer<typeof DadosEquipamento>;

/** GET /equipamentos/:id/formulario. */
export const EquipamentoEmEdicao = z.object({
  equipamento: DadosEquipamento,
  opcoes: OpcoesEquipamento,
});
export type EquipamentoEmEdicao = z.infer<typeof EquipamentoEmEdicao>;

/** Resposta do cadastro e da edição: o id, o código gravado e o aviso; a tela vai ao histórico. */
export const GravacaoEquipamentoResposta = MensagemResposta.extend({
  id: IdRegistro,
  codigo: z.string(),
});
export type GravacaoEquipamentoResposta = z.infer<typeof GravacaoEquipamentoResposta>;

/** Desativação (MA38): o motivo aparado, vazio → nulo. */
export const DesativacaoEntrada = z.object({
  motivo: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type DesativacaoEntrada = z.input<typeof DesativacaoEntrada>;

/** GET /equipamentos/buscar?codigo= (MA47): o texto como veio (o servidor apara). */
export const BuscaPorCodigo = z.object({
  codigo: z.string().max(255).default(''),
});
export type BuscaPorCodigo = z.infer<typeof BuscaPorCodigo>;

/**
 * Achou → `id` (a tela vai direto ao histórico); senão o aviso (o do DV ou
 * o "Nenhum equipamento encontrado"); código vazio → nenhum dos dois.
 */
export const BuscaPorCodigoResposta = z.object({
  id: IdRegistro.nullable(),
  aviso: z.string().nullable(),
});
export type BuscaPorCodigoResposta = z.infer<typeof BuscaPorCodigoResposta>;

/** POST /equipamentos/:id/codigo (DM6): o código do equipamento, gerado agora ou já existente. */
export const CodigoGarantidoResposta = z.object({
  codigo: z.string(),
});
export type CodigoGarantidoResposta = z.infer<typeof CodigoGarantidoResposta>;

/** POST /equipamentos/codigos (MA44): até 200 por pedido. */
export const LoteDeCodigosResposta = z.object({
  atribuidos: z.number().int().nonnegative(),
  restam: z.number().int().nonnegative(),
});
export type LoteDeCodigosResposta = z.infer<typeof LoteDeCodigosResposta>;

// ── Histórico (MA48-MA53) ─────────────────────────────────────────────────

/** Totais do cartão de indicadores (MA51), em números; a tela formata como o PHP. */
export const TotaisHistorico = z.object({
  custoOs: z.number(),
  custoPecas: z.number(),
  custoCalibracao: z.number(),
  custoAcumulado: z.number(),
  segundosParado: z.number().nonnegative(),
  /** Nulo quando o período de operação não é positivo ("—"). */
  disponibilidade: z.number().nullable(),
  /** Nulo sem falha corretiva ("—"). */
  mtbfDias: z.number().nullable(),
  falhas: z.number().int().nonnegative(),
  /** Início do período: a instalação, a aquisição ou o cadastro. */
  inicioPeriodo: z.string(),
  totalOs: z.number().int().nonnegative(),
  abertas: z.number().int().nonnegative(),
  concluidas: z.number().int().nonnegative(),
  calibracoes: z.number().int().nonnegative(),
});
export type TotaisHistorico = z.infer<typeof TotaisHistorico>;

/** Grupo do filtro da linha do tempo (Tudo, Equipamento, OS, Peças, Status, Calibração, Preventiva). */
export const GrupoEvento = z.enum(['equipamento', 'os', 'peca', 'status', 'calibracao', 'preventiva']);
export type GrupoEvento = z.infer<typeof GrupoEvento>;

/** Um evento da linha do tempo, já com os textos do PHP (MA52), em ordem decrescente do texto da data. */
export const EventoHistorico = z.object({
  grupo: GrupoEvento,
  icone: z.string(),
  cor: z.string(),
  titulo: z.string(),
  detalhe: z.string(),
  em: z.string(),
  /** A OS do evento (link com service_orders.view) e o status dela (selo). */
  osId: IdRegistro.nullable(),
  statusOs: z.string().nullable(),
});
export type EventoHistorico = z.infer<typeof EventoHistorico>;

/** Linha da tabela "Ordens de Serviço" do histórico (MA53). */
export const OsDoHistorico = z.object({
  id: IdRegistro,
  numero: z.string(),
  titulo: z.string(),
  tipo: z.string(),
  prioridade: z.string(),
  status: z.string(),
  tecnico: z.string().nullable(),
  criadaEm: DataHoraBanco,
  concluidaEm: DataHoraBanco.nullable(),
  custo: z.number(),
});
export type OsDoHistorico = z.infer<typeof OsDoHistorico>;

/** Linha da tabela "Calibrações" do histórico (MA53). */
export const CalibracaoDoHistorico = z.object({
  data: DataBanco,
  proxima: DataBanco.nullable(),
  resultado: z.string(),
  orgao: z.string().nullable(),
  responsavel: z.string().nullable(),
  custo: z.number(),
});
export type CalibracaoDoHistorico = z.infer<typeof CalibracaoDoHistorico>;

/** Linha da tabela "Planos de manutenção preventiva" do histórico (MA53). */
export const PlanoDoHistorico = z.object({
  id: IdRegistro,
  titulo: z.string(),
  frequencia: z.string(),
  proxima: DataBanco.nullable(),
  ultimaExecucao: DataHoraBanco.nullable(),
  status: z.string(),
});
export type PlanoDoHistorico = z.infer<typeof PlanoDoHistorico>;

/** GET /equipamentos/:id/historico. */
export const HistoricoEquipamento = z.object({
  equipamento: DadosEquipamento.extend({
    setor: z.string().nullable(),
    categoria: z.string().nullable(),
    unidade: z.string(),
    desativadoEm: DataHoraBanco.nullable(),
    motivoDesativacao: z.string().nullable(),
  }),
  /** A URL do QR da etiqueta, no formato antigo (MA43, DM7). Nula sem código. */
  urlEtiqueta: z.string().nullable(),
  totais: TotaisHistorico,
  eventos: z.array(EventoHistorico),
  os: z.array(OsDoHistorico),
  calibracoes: z.array(CalibracaoDoHistorico),
  planos: z.array(PlanoDoHistorico),
  /**
   * Quantos ficaram de fora de cada lista pelo teto do histórico
   * (LIMITES_MANUTENCAO.historicoItensMax; carga2-01, XM30): as listas trazem
   * os mais recentes e os totais contam tudo.
   */
  omitidos: z.object({
    eventos: z.number().int().nonnegative(),
    os: z.number().int().nonnegative(),
    calibracoes: z.number().int().nonnegative(),
    planos: z.number().int().nonnegative(),
  }),
});
export type HistoricoEquipamento = z.infer<typeof HistoricoEquipamento>;

// ── Etiquetas (MA54-MA56) ─────────────────────────────────────────────────

/**
 * GET /equipamentos/etiquetas: `ids` (lista por vírgula) ou `id`; tamanho,
 * elementos ocultos e tinta. Os nomes do PHP (`size`, `hide`) valem também:
 * é o que o tradutor manda e o que os favoritos guardaram. O servidor aplica
 * o (int) de cada id, o teto de 500 e os padrões (MA54, MA55).
 */
export const ConsultaEtiquetas = z
  .object({
    ids: z.string().max(20_000).default(''),
    id: z.string().max(32).default(''),
    tamanho: z.string().max(16).optional(),
    size: z.string().max(16).optional(),
    ocultar: z.string().max(200).optional(),
    hide: z.string().max(200).optional(),
    tinta: z.string().max(16).default(''),
  })
  .transform(({ ids, id, tamanho, size, ocultar, hide, tinta }) => ({
    ids,
    id,
    tamanho: tamanho ?? size ?? '',
    ocultar: ocultar ?? hide ?? '',
    tinta,
  }));
export type ConsultaEtiquetas = z.output<typeof ConsultaEtiquetas>;
