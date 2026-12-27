/**
 * Contratos da Minha Área do RH, parte (d) (docs/porte-rh-parte-d.md,
 * RHD7-RHD21): o registro canônico das abas (DR302), a regra da entrada do
 * RH (DR304), o aviso de quem não tem vínculo (DR305), o saldo de pontos
 * (RHD13) e o selo de prazo por dias de calendário (XR312).
 */
import { z } from 'zod';
import { LinhaCatalogo, LinhaResgatePortal } from './brindes';
// parte (c): início
import { ComunicadoDaLista } from './comunicados';
import { TIPOS_PESQUISA } from './parteC';
// parte (c): fim
import { LinhaSolicitacaoPortal } from './solicitacoes';
import { AvaliacaoVacina } from './vacinas';

/** Parte do porte que implementa a aba (as da c entraram na junção, §12.2). */
export type ParteDoRh = 'c' | 'd';

export interface AbaMinhaArea {
  readonly id: string;
  readonly rotulo: string;
  readonly icone: string;
  /** Chave do RH que a aba exige além de `my.view` (V/my/index.php:28-45). */
  readonly perm: string | null;
  readonly parte: ParteDoRh;
}

/** As abas na ordem do PHP (V/my/index.php:28-45). */
export const ABAS_MINHA_AREA = [
  { id: 'inicio', rotulo: 'Início', icone: 'bi-house', perm: null, parte: 'd' },
  { id: 'ferias', rotulo: 'Férias', icone: 'bi-sun', perm: null, parte: 'd' },
  { id: 'solicitacoes', rotulo: 'Solicitações', icone: 'bi-envelope-paper', perm: null, parte: 'd' },
  { id: 'comunicados', rotulo: 'Comunicados', icone: 'bi-megaphone', perm: 'announcements.view', parte: 'c' },
  { id: 'pesquisas', rotulo: 'Pesquisas', icone: 'bi-clipboard-data', perm: 'surveys.view', parte: 'c' },
  { id: 'brindes', rotulo: 'Brindes', icone: 'bi-bag-heart', perm: 'rewards.view', parte: 'd' },
  { id: 'vacinas', rotulo: 'Vacinas', icone: 'bi-shield-plus', perm: null, parte: 'd' },
  {
    id: 'denuncias',
    rotulo: 'Denúncias',
    icone: 'bi-shield-exclamation',
    perm: 'complaints.create',
    parte: 'c',
  },
] as const satisfies readonly AbaMinhaArea[];

export type IdAbaMinhaArea = (typeof ABAS_MINHA_AREA)[number]['id'];
export const IDS_ABAS_MINHA_AREA = ABAS_MINHA_AREA.map((a) => a.id) as readonly IdAbaMinhaArea[];
/** As que a parte (d) registra. */
export const ABAS_MINHA_AREA_PARTE_D = ABAS_MINHA_AREA.filter((a) => a.parte === 'd').map((a) => a.id);

/** `tab` só com [a-z] (C/MyController.php:56) e dentro da lista; senão, Início. */
export function abaInicialValida(tab: string | null | undefined): IdAbaMinhaArea {
  const limpo = String(tab ?? '').replace(/[^a-z]/g, '');
  return (IDS_ABAS_MINHA_AREA as readonly string[]).includes(limpo) ? (limpo as IdAbaMinhaArea) : 'inicio';
}

export interface PermissoesDaEntrada {
  podePainel: boolean;
  podeMinhaArea: boolean;
  /** Caminho do primeiro item do menu do RH (ou null). */
  primeiroItemDoMenu: string | null;
}

/**
 * Destino da entrada `/rh` (DR304, padrão a confirmar pelo dono): painel; senão
 * Minha Área; senão o primeiro item do menu do RH (R/index.php:49); senão a
 * página do núcleo. Nunca devolve `/rh`, então não há laço.
 */
export function destinoDaEntradaRh(p: PermissoesDaEntrada): string {
  if (p.podePainel) return '/rh/painel';
  if (p.podeMinhaArea) return '/rh/minha-area';
  const item = p.primeiroItemDoMenu;
  if (item && item.startsWith('/rh/') && item.length > '/rh/'.length) return item;
  return '/';
}

/** Saldo disponível para troca (C/MyController.php:30-31, :43-45). */
export const saldoDisponivel = (total: number, reservado: number): number => total - reservado;

/** Dias de calendário de `hoje` até `data` (AAAA-MM-DD), sem horas (XR312). */
export function diasAte(hoje: string, data: string): number {
  const ms = (iso: string) => {
    const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
    return Date.UTC(a ?? 0, (m ?? 1) - 1, d ?? 1);
  };
  return Math.round((ms(data) - ms(hoje)) / 86_400_000);
}

/** Selo de prazo (V/my/index.php:130-137; V/dashboard/index.php): vencido, até 7 dias, depois. */
export function seloDePrazo(dias: number): { texto: string; classe: string } {
  if (dias < 0) return { texto: 'Vencido', classe: 'bg-danger' };
  return { texto: `Em ${dias}d`, classe: dias <= 7 ? 'bg-warning text-dark' : 'bg-secondary' };
}

/** Situação do vínculo (DR305): sem vínculo a tela mostra o aviso e para. */
export const VinculoMinhaArea = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({
    ok: z.literal(false),
    motivo: z.enum(['sem_vinculo', 'sem_funcionario']),
    mensagem: z.string(),
    podePainel: z.boolean(),
  }),
]);
export type VinculoMinhaArea = z.infer<typeof VinculoMinhaArea>;

/** Cabeçalho (V/my/_top.php): sem CPF, e-mail nem nascimento. */
export const CabecalhoMinhaArea = z.strictObject({
  nome: z.string(),
  cargo: z.string().nullable(),
  departamento: z.string().nullable(),
  admissao: z.string().nullable(),
  temFoto: z.boolean(),
});
export type CabecalhoMinhaArea = z.infer<typeof CabecalhoMinhaArea>;

export const AbaVisivel = z.strictObject({
  id: z.string(),
  rotulo: z.string(),
  icone: z.string(),
  selo: z.number().int().nonnegative().nullable(),
});
export type AbaVisivelMinhaArea = z.infer<typeof AbaVisivel>;

/** Histórico de pontos (Data, Pontos, Categoria, Motivo). */
export const LinhaPonto = z.strictObject({
  id: z.number().int(),
  data: z.string(),
  pontos: z.number().int(),
  categoria: z.string().nullable(),
  motivo: z.string(),
});

export const LinhaElogio = z.strictObject({
  id: z.number().int(),
  de: z.string().nullable(),
  texto: z.string(),
  data: z.string(),
});

/** Próximas pendências: vencimentos do funcionário de hoje a +60 dias (com o tipo, `str_replace('_', ' ')` na tela). */
export const LinhaPendencia = z.strictObject({
  id: z.number().int(),
  titulo: z.string(),
  tipo: z.string(),
  vencimento: z.string(),
  dias: z.number().int(),
});

export const PontosMinhaArea = z.strictObject({
  total: z.number().int(),
  reservado: z.number().int(),
  disponivel: z.number().int(),
});
export type SaldoPontos = z.infer<typeof PontosMinhaArea>;

/** Minhas férias (Vacation::forEmployee; V/my/index.php:149-180). */
export const LinhaFeriasPortal = z.strictObject({
  id: z.number().int(),
  inicio: z.string().nullable(),
  fim: z.string().nullable(),
  dias: z.number().int(),
  vendidos: z.number().int(),
  aquisitivoInicio: z.string(),
  aquisitivoFim: z.string(),
  status: z.string(),
  /** "por X em dd/mm/aaaa HH:MM" só quando aprovada ou rejeitada (e com quem decidiu). */
  decididoPor: z.string().nullable(),
  decididoEm: z.string().nullable(),
});
export type LinhaFeriasPortal = z.infer<typeof LinhaFeriasPortal>;

/** A situação de uma vacina no portal (V/my/_vacinas.php): a da tela mais o esquema e a sorologia marcada. */
export const AvaliacaoVacinaPortal = AvaliacaoVacina.extend({
  esquema: z.string().nullable(),
  sorologiaPendenteMarcada: z.boolean(),
});
export type AvaliacaoVacinaPortal = z.infer<typeof AvaliacaoVacinaPortal>;

/** O pedido de comprovante do RH (VaccineRequest::forEmployee, só `aberta` e `enviada` na tela). */
export const PedidoVacinaPortal = z.strictObject({
  id: z.number().int(),
  vacinaId: z.number().int(),
  vacina: z.string(),
  tipo: z.string(),
  prazo: z.string().nullable(),
  mensagem: z.string().nullable(),
  status: z.enum(['aberta', 'enviada']),
});
export type PedidoVacinaPortal = z.infer<typeof PedidoVacinaPortal>;

/** Os dados de cada aba registrada (DR302): as da parte (d) e, no bloco abaixo, as da parte (c) (§12.2). */
export const DadosAbaInicio = z.strictObject({
  pontos: PontosMinhaArea,
  historico: z.array(LinhaPonto),
  elogios: z.array(LinhaElogio),
  proximasPendencias: z.array(LinhaPendencia),
  /**
   * O cartão "Pendências" (V/my/index.php:67-73): comunicados não lidos +
   * pesquisas abertas, da parte (c). Sempre presente, como no PHP: sem
   * announcements.view (ou surveys.view) a parcela é 0. Nulo só quando a
   * Minha Área é montada sem os carregadores da parte (c) (testes do registro).
   */
  pendenciasDoPortal: z
    .strictObject({ comunicados: z.number().int(), pesquisas: z.number().int() })
    .nullable(),
});
export const DadosAbaFerias = z.strictObject({
  lista: z.array(LinhaFeriasPortal),
});
export const DadosAbaSolicitacoes = z.strictObject({
  lista: z.array(LinhaSolicitacaoPortal),
  /** requests.create: o formulário "Nova solicitação". */
  podeCriar: z.boolean(),
});
export const DadosAbaBrindes = z.strictObject({
  pontos: PontosMinhaArea,
  resgates: z.array(LinhaResgatePortal),
  catalogo: z.array(LinhaCatalogo),
});
export const DadosAbaVacinas = z.strictObject({
  /** As que a lista mostra (sem as que não se aplicam a todos e não têm registro). */
  situacao: z.array(AvaliacaoVacinaPortal),
  pedidos: z.array(PedidoVacinaPortal),
  /** O select do envio: todas as avaliadas, na ordem do catálogo. */
  opcoes: z.array(z.strictObject({ id: z.number().int(), nome: z.string() })),
  /** A primeira vacina com pedido em aberto (vem marcada no select). */
  selecionada: z.number().int().nullable(),
});

// parte (c): início — as abas Comunicados, Pesquisas e Denúncias (§12.2 de docs/porte-rh-parte-d.md)
/** Comunicados do portal (Announcement::forPortal pela lista da parte c, tipo `portal`). */
export const DadosAbaComunicados = z.strictObject({
  lista: z.array(ComunicadoDaLista),
});
/** Uma pesquisa do portal (Survey::forPortal; V/my/index.php:305-336). */
export const PesquisaDaMinhaArea = z.strictObject({
  id: z.number().int(),
  titulo: z.string(),
  descricao: z.string().nullable(),
  tipo: z.enum(TIPOS_PESQUISA),
  anonima: z.boolean(),
  /** ends_at (AAAA-MM-DD) ou nulo. */
  fim: z.string().nullable(),
  perguntas: z.number().int(),
  respondida: z.boolean(),
  /**
   * Quando respondeu: só o dia (AAAA-MM-DD) na anônima ou quando a hora
   * gravada é 00:00:00 (U4: o PHP grava só o dia da anônima); senão
   * AAAA-MM-DD HH:MM:SS. Nulo se não respondeu.
   */
  respondidaEm: z.string().nullable(),
});
export type PesquisaDaMinhaArea = z.infer<typeof PesquisaDaMinhaArea>;
export const DadosAbaPesquisas = z.strictObject({
  lista: z.array(PesquisaDaMinhaArea),
});
/** Denúncias: só texto e links ao canal (XR201 da parte c); nenhum dado. */
export const DadosAbaDenuncias = z.strictObject({});
// parte (c): fim

export const DadosDasAbas = z.strictObject({
  inicio: DadosAbaInicio.optional(),
  ferias: DadosAbaFerias.optional(),
  solicitacoes: DadosAbaSolicitacoes.optional(),
  brindes: DadosAbaBrindes.optional(),
  vacinas: DadosAbaVacinas.optional(),
  // parte (c): início
  comunicados: DadosAbaComunicados.optional(),
  pesquisas: DadosAbaPesquisas.optional(),
  denuncias: DadosAbaDenuncias.optional(),
  // parte (c): fim
});
export type DadosDasAbas = z.infer<typeof DadosDasAbas>;

/** A resposta de GET /api/rh/minha-area (uma ida ao servidor, como o PHP). */
export const MinhaAreaResposta = z.strictObject({
  vinculo: VinculoMinhaArea,
  cabecalho: CabecalhoMinhaArea.nullable(),
  abas: z.array(AbaVisivel),
  dados: DadosDasAbas,
  /** Hoje em São Paulo (o `min` do início das férias e o `max` da aplicação da vacina). */
  hoje: z.string(),
});
export type MinhaAreaResposta = z.infer<typeof MinhaAreaResposta>;
