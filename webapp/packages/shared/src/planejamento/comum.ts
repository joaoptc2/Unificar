/**
 * Peças comuns dos contratos do Planejamento: os catálogos e rótulos do PHP
 * (modules/planejamento/lib.php:173-237), os pesos do progresso, as colunas
 * padrão dos quadros, todos os cortes e tetos citados nos requisitos
 * (docs/porte-planejamento.md) e as respostas curtas. As datas e ids da
 * Intranet (piloto) valem aqui também.
 */
import { z } from 'zod';
import { DataHoraBanco, IdRegistro, ParamId } from '../intranet/comum';

export { DataHoraBanco, IdRegistro, ParamId };

/** DATE como texto ('AAAA-MM-DD'), como o banco devolve com dateStrings. */
export const DataBanco = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type DataBanco = z.infer<typeof DataBanco>;

/** plan_plan_items.kind — objetivo → meta → ação → tarefa (lib.php:173-176). */
export const TipoItem = z.enum(['objective', 'goal', 'action', 'task']);
export type TipoItem = z.infer<typeof TipoItem>;
export const ROTULOS_TIPO_ITEM: Record<TipoItem, string> = {
  objective: 'Objetivo',
  goal: 'Meta',
  action: 'Ação',
  task: 'Tarefa',
};

/** plan_plan_items.status (lib.php:178-181). */
export const StatusItem = z.enum(['pending', 'in_progress', 'done', 'cancelled']);
export type StatusItem = z.infer<typeof StatusItem>;
export const ROTULOS_STATUS_ITEM: Record<StatusItem, string> = {
  pending: 'Pendente',
  in_progress: 'Em andamento',
  done: 'Concluído',
  cancelled: 'Cancelado',
};

/** plan_plan_items.priority (lib.php:183-186). */
export const PrioridadeItem = z.enum(['low', 'medium', 'high']);
export type PrioridadeItem = z.infer<typeof PrioridadeItem>;
export const ROTULOS_PRIORIDADE_ITEM: Record<PrioridadeItem, string> = {
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
};

/** plan_board_cards.priority (lib.php:188-191). */
export const PrioridadeCartao = z.enum(['low', 'medium', 'high', 'urgent']);
export type PrioridadeCartao = z.infer<typeof PrioridadeCartao>;
export const ROTULOS_PRIORIDADE_CARTAO: Record<PrioridadeCartao, string> = {
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
  urgent: 'Urgente',
};

/** plan_plans.kind (lib.php:193-203). */
export const TipoPlano = z.enum(['work_plan', 'strategic', 'operational', 'project', 'pdca', 'other']);
export type TipoPlano = z.infer<typeof TipoPlano>;
export const ROTULOS_TIPO_PLANO: Record<TipoPlano, string> = {
  work_plan: 'Plano de trabalho',
  strategic: 'Planejamento estratégico',
  operational: 'Plano operacional',
  project: 'Projeto',
  pdca: 'Ciclo PDCA',
  other: 'Outro',
};

/** plan_plans.status (lib.php:205-208). */
export const StatusPlano = z.enum(['draft', 'active', 'completed', 'archived']);
export type StatusPlano = z.infer<typeof StatusPlano>;
export const ROTULOS_STATUS_PLANO: Record<StatusPlano, string> = {
  draft: 'Rascunho',
  active: 'Ativo',
  completed: 'Concluído',
  archived: 'Arquivado',
};

/** Status que o formulário e o "mudar status" aceitam (plans.php:44,124). */
export const StatusPlanoEditavel = z.enum(['draft', 'active', 'completed']);
export type StatusPlanoEditavel = z.infer<typeof StatusPlanoEditavel>;

/** plan_boards.kind (lib.php:210-213). */
export const TipoQuadro = z.enum(['kanban', 'scrum', 'custom']);
export type TipoQuadro = z.infer<typeof TipoQuadro>;
export const ROTULOS_TIPO_QUADRO: Record<TipoQuadro, string> = {
  kanban: 'Kanban',
  scrum: 'Scrum',
  custom: 'Personalizado',
};

/** plan_templates.kind (lib.php:215-218). */
export const TipoModelo = z.enum(['plan', 'board', 'diagram']);
export type TipoModelo = z.infer<typeof TipoModelo>;
export const ROTULOS_TIPO_MODELO: Record<TipoModelo, string> = {
  plan: 'Plano',
  board: 'Quadro',
  diagram: 'Diagrama',
};

/** plan_diagrams.kind (lib/diagram.php:26-37). */
export const TipoDiagrama = z.enum([
  'flowchart',
  'process_map',
  'diagram',
  'org_chart',
  'mind_map',
  'swot',
  'other',
]);
export type TipoDiagrama = z.infer<typeof TipoDiagrama>;
export const ROTULOS_TIPO_DIAGRAMA: Record<TipoDiagrama, string> = {
  flowchart: 'Fluxograma',
  process_map: 'Mapa de processo',
  diagram: 'Diagrama',
  org_chart: 'Organograma',
  mind_map: 'Mapa mental',
  swot: 'SWOT',
  other: 'Outro',
};

/**
 * Cor do selo de status (item e plano) e de prioridade, como o
 * plan_status_badge / plan_priority_badge do PHP (lib.php:221-237): classe
 * `text-bg-<cor>` do Bootstrap; desconhecido → 'secondary' / 'light border'.
 */
export const CORES_SELO_STATUS: Record<StatusItem | StatusPlano, string> = {
  pending: 'secondary',
  in_progress: 'primary',
  done: 'success',
  cancelled: 'dark',
  draft: 'secondary',
  active: 'primary',
  completed: 'success',
  archived: 'dark',
};
export const CORES_SELO_PRIORIDADE: Record<PrioridadeCartao, string> = {
  low: 'light border',
  medium: 'info',
  high: 'warning',
  urgent: 'danger',
};

/** Peso de cada prioridade na média do progresso; outra prioridade pesa 2 (lib.php:497,518). */
export const PESOS_PRIORIDADE: Record<PrioridadeItem, number> = { low: 1, medium: 2, high: 3 };
export const PESO_PADRAO = 2;

/** Tipo sugerido para o filho de cada tipo (api.php:158; plans.js NEXT). */
export const PROXIMO_TIPO: Record<TipoItem, TipoItem> = {
  objective: 'goal',
  goal: 'action',
  action: 'task',
  task: 'task',
};

/** Colunas de um quadro em branco (lib.php:768-774). */
export const COLUNAS_PADRAO_QUADRO = [
  { name: 'A fazer', color: '#0d6efd', wip_limit: 0, is_done: 0 },
  { name: 'Em andamento', color: '#fd7e14', wip_limit: 0, is_done: 0 },
  { name: 'Concluído', color: '#198754', wip_limit: 0, is_done: 1 },
] as const;

/** Colunas iniciais do editor de um modelo de quadro novo (templates.php:236-238). */
export const COLUNAS_PADRAO_MODELO_QUADRO = [
  { name: 'A fazer', color: '#0d6efd', wip_limit: 0, is_done: 0 },
  { name: 'Em andamento', color: '#fd7e14', wip_limit: 3, is_done: 0 },
  { name: 'Concluído', color: '#198754', wip_limit: 0, is_done: 1 },
] as const;

/**
 * Cortes, tetos e tamanhos do PHP (docs/porte-planejamento.md, cada um com o
 * seu PL). Os marcados "novo" são os tetos das divergências (XPL7).
 */
export const LIMITES_PLANEJAMENTO = {
  // Planos e itens (plans.php:59-60; api.php:173,205-213; lib.php:625-631)
  tituloPlano: 200,
  setorPlano: 150,
  tituloItem: 300,
  ondeItem: 200,
  responsavelLivre: 150,
  indicadorItem: 255,
  casasCusto: 2,
  progressoMax: 100,
  progressoReabrirMax: 99,
  idsReordenar: 500,
  // Painel (dashboard.php)
  painelMinhas: 15,
  painelVencimentosPorFonte: 20,
  painelVencimentos: 15,
  painelRecentes: 6,
  painelDiasVencimento: 30,
  painelLarguraOrigem: 40,
  painelLarguraOnde: 36,
  // Listas
  listaPlanos: 300,
  listaQuadros: 300,
  listaDiagramas: 120,
  planosNoSelect: 300,
  acoesVinculaveis: 400,
  buscaDiagramas: 100,
  miniaturasNaHora: 40,
  larguraDescricaoQuadro: 90,
  larguraDescricaoDiagrama: 90,
  larguraDescricaoModeloDiagrama: 110,
  // Gantt (plans.php:416)
  ganttMeses: 36,
  ganttLarguraMinima: 0.6,
  // Quadros (boards.php; lib.php:156-167)
  nomeQuadro: 150,
  etiqueta: 40,
  etiquetas: 30,
  // seg2-01 (XPL34): teto de entrada do texto das etiquetas (30 × 40 com ", " = 1 259)
  etiquetasEntrada: 2000,
  membros: 200,
  sprintDiasMax: 365,
  pontosMax: 999,
  wipMax: 999,
  nomeColuna: 100,
  tituloCartao: 300,
  checklistItens: 50,
  checklistTexto: 200,
  comentario: 4000,
  tituloNotificacao: 200,
  // Colunas do banco que o PHP não confere (novo, XPL7)
  colunaEtiquetasQuadro: 500,
  colunaEtiquetasCartao: 255,
  bytesTexto: 65_535,
  // Diagramas (lib/diagram.php; diagrams.php)
  tituloDiagrama: 200,
  notaVersao: 255,
  descricaoDiagrama: 5000,
  diagramaMaxBytes: 2_097_152,
  miniaturaMaxBytes: 262_144,
  profundidadeJsonDiagrama: 32,
  // Tetos do processo único do Node (novo, XPL31: no PHP cada pedido tem o seu worker)
  diagramaPesadoBytes: 262_144,
  diagramasPesadosPorProcesso: 2,
  orcamentoMiniaturasMs: 250,
  miniaturasLembradas: 10_000,
  // carga2-01 (XPL35): miniaturas dos modelos de diagrama guardadas na memória (bytes somados)
  miniaturasModelosBytes: 8_388_608,
  // Modelos (templates.php:25-28; lib.php:258-343)
  nomeModelo: 150,
  descricaoModelo: 500,
  modeloMaxBytes: 524_288,
  modeloMaxNos: 400,
  modeloMaxArestas: 800,
  profundidadeJsonModelo: 64,
  niveisModeloPlano: 4,
  itensPorListaModelo: 200,
  textoModeloPlano: 2000,
  colunasModeloQuadro: 20,
} as const;

/** Tipo do aviso que a tela mostra (Core\Flash: success, error, warning, info). */
export const TipoAviso = z.enum(['sucesso', 'erro', 'aviso', 'info']);
export type TipoAviso = z.infer<typeof TipoAviso>;

/** Resposta de uma ação que no PHP era formulário: só o aviso da tela seguinte. */
export const AvisoResposta = z.object({
  mensagem: z.string(),
  tipo: TipoAviso.default('sucesso'),
});
export type AvisoResposta = z.infer<typeof AvisoResposta>;

/** Aviso + id do registro criado (criar plano, quadro, diagrama, modelo). */
export const CriadoResposta = AvisoResposta.extend({ id: IdRegistro });
export type CriadoResposta = z.infer<typeof CriadoResposta>;

/**
 * Usuário das listas de escolha (PL8, lib.php:53-63). XPL38: `inativo` marca quem já estava
 * gravado e ficou inativo (a tela mostra "(inativo)").
 */
export const UsuarioAtivo = z.object({
  id: IdRegistro,
  nome: z.string(),
  inativo: z.literal(true).optional(),
});
export type UsuarioAtivo = z.infer<typeof UsuarioAtivo>;

export const UsuariosAtivosResposta = z.object({ usuarios: z.array(UsuarioAtivo) });
export type UsuariosAtivosResposta = z.infer<typeof UsuariosAtivosResposta>;

/**
 * XPL38: `plano` (id) acrescenta à lista os inativos já gravados nesse plano (o responsável
 * geral e os dos itens), marcados — só para quem vê planos.
 */
export const ConsultaUsuarios = z.object({ plano: z.string().max(20).optional() });
export type ConsultaUsuarios = z.infer<typeof ConsultaUsuarios>;

/**
 * Barreira de abuso dos textos das entradas: bem acima das colunas (o corte
 * de cada campo é o do PHP, no servidor, e o teto de TEXT é o de XPL7).
 */
export const CARACTERES_MAX_ENTRADA = 200_000;
export const TextoEntrada = z.string().max(CARACTERES_MAX_ENTRADA);

/** Id opcional vindo de formulário: vazio, 0 ou ausente = nenhum (o `(int) … ?: null` do PHP). */
export const IdOpcional = z.number().int().nonnegative().max(4294967295).nullable().optional();
