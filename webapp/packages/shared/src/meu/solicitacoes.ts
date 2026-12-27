/**
 * Solicitações entre colegas (modules/meu/pages/solicitacoes.php e
 * lib.php; docs/porte-meu-espaco.md MS54–MS70). Escopo: só quem é uma das
 * pontas (remetente ou destinatário) vê ou age; nem o admin vê as dos outros.
 */
import { z } from 'zod';
import {
  CampoAparado,
  CampoMeu,
  DataBanco,
  DataHoraBanco,
  IdRegistro,
  LIMITES_MEU,
  PRIORIDADES,
  type Prioridade,
  bytesUtf8,
  cortarCaracteres,
  textoDoCampo,
  vazioPhp,
} from './comum';
import { MENSAGENS_MEU, NOVAS_MENSAGENS_MEU } from './mensagens';
import { intCastPhp } from '../rh/comum';

export const SITUACOES_SOLICITACAO = ['pendente', 'aceita', 'recusada', 'concluida', 'cancelada'] as const;
export type SituacaoSolicitacao = (typeof SITUACOES_SOLICITACAO)[number];

/** meu_situacoes: rótulo e classe do selo. */
export const SELOS_SOLICITACAO: Record<SituacaoSolicitacao, { rotulo: string; classe: string }> = {
  pendente: { rotulo: 'Pendente', classe: 'text-bg-warning' },
  aceita: { rotulo: 'Aceita', classe: 'text-bg-info' },
  recusada: { rotulo: 'Recusada', classe: 'text-bg-secondary' },
  concluida: { rotulo: 'Concluída', classe: 'text-bg-success' },
  cancelada: { rotulo: 'Cancelada', classe: 'text-bg-light border' },
};

/** Ordem da lista: FIELD(situacao, ...) de meu_solicitacoes. */
export const ORDEM_SITUACOES: readonly SituacaoSolicitacao[] = [
  'pendente',
  'aceita',
  'concluida',
  'recusada',
  'cancelada',
];

/** Abertas = pendente ou aceita (o filtro padrão da lista e do contador). */
export const SITUACOES_ABERTAS: readonly SituacaoSolicitacao[] = ['pendente', 'aceita'];

export const ABAS_SOLICITACOES = ['recebidas', 'enviadas'] as const;
export type AbaSolicitacoes = (typeof ABAS_SOLICITACOES)[number];

export const ConsultaSolicitacoes = z.object({
  aba: z.string().max(20).optional(),
  todas: z.string().max(5).optional(),
  ver: z.string().max(20).optional(),
  /** Página da lista (1, 2, …; revisão 1, carga1-05). Fora do padrão vale 1. */
  pagina: z.string().max(20).optional(),
});

/** Página pedida na lista: só dígitos, de 1 a 100 000; o resto vale 1. */
export function paginaDaLista(valor: string | undefined): number {
  if (valor === undefined || !/^\d{1,6}$/.test(valor)) return 1;
  const n = Number(valor);
  return n >= 1 && n <= 100_000 ? n : 1;
}

/** Respostas do destinatário. */
export const RESPOSTAS_SOLICITACAO = ['aceita', 'recusada', 'concluida'] as const;
export type RespostaSolicitacao = (typeof RESPOSTAS_SOLICITACAO)[number];

/**
 * Transições aceitas no app (XMS5): de pendente para aceita, recusada ou
 * concluída; de aceita só para concluída. O PHP aceitava qualquer situação
 * vinda do POST, inclusive reabrir uma recusada ou cancelada (PDMS4).
 */
export function transicaoPermitida(atual: SituacaoSolicitacao, nova: RespostaSolicitacao): boolean {
  if (atual === 'pendente') return true;
  return atual === 'aceita' && nova === 'concluida';
}

export const SolicitacaoEntrada = z.object({
  /** Id do colega (a lista vem da busca de pessoas ativas). */
  destinatario_id: CampoMeu,
  titulo: CampoAparado,
  mensagem: CampoAparado,
  prazo: CampoAparado,
  prioridade: CampoMeu,
});
export type SolicitacaoEntrada = z.infer<typeof SolicitacaoEntrada>;

export interface SolicitacaoNormalizada {
  destinatarioId: number;
  titulo: string;
  mensagem: string | null;
  prazo: string | null;
  prioridade: Prioridade;
}

function dataValida(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return a >= 1000 && mes >= 1 && mes <= 12 && d >= 1 && d <= new Date(Date.UTC(a, mes, 0)).getUTCDate();
}

/**
 * Normalização do pedido (solicitacoes.php, op enviar). Quem confere se o
 * destinatário existe e está ativo é o servidor (meu_usuario_valido); aqui
 * só o formato. Ordem das mensagens do PHP: pessoa, você mesmo, título.
 */
export function normalizarSolicitacao(
  s: SolicitacaoEntrada,
  euId: number,
): { ok: true; valores: SolicitacaoNormalizada } | { ok: false; erro: string } {
  const id = intCastPhp(textoDoCampo(s.destinatario_id));
  if (id <= 0) return { ok: false, erro: MENSAGENS_MEU.escolhaPessoaAtiva };
  if (id === euId) return { ok: false, erro: MENSAGENS_MEU.paraVoceMesmo };
  if (s.titulo === '') return { ok: false, erro: MENSAGENS_MEU.descrevaOPedido };
  if (bytesUtf8(s.mensagem) > LIMITES_MEU.bytesTexto)
    return { ok: false, erro: NOVAS_MENSAGENS_MEU.textoLongoDemais };
  const p = textoDoCampo(s.prioridade);
  return {
    ok: true,
    valores: {
      destinatarioId: id,
      titulo: cortarCaracteres(s.titulo, LIMITES_MEU.caracteresTitulo),
      mensagem: vazioPhp(s.mensagem) ? null : s.mensagem,
      prazo: dataValida(s.prazo) ? s.prazo : null,
      prioridade: (PRIORIDADES as readonly string[]).includes(p) ? (p as Prioridade) : 'normal',
    },
  };
}

export const RespostaEntrada = z.object({
  situacao: z.enum(RESPOSTAS_SOLICITACAO),
  resposta: CampoAparado,
});
export type RespostaEntrada = z.infer<typeof RespostaEntrada>;

/** Busca de pessoas para pedir (meu_pessoas: ativas, sem você, por nome/usuário/setor, 20). */
export const ConsultaPessoas = z.object({ q: z.string().max(LIMITES_MEU.caracteresBuscaPessoa).optional() });
export const PessoaResposta = z.object({
  id: IdRegistro,
  nome: z.string(),
  /** users.job_title e users.sector, como o meu_pessoas seleciona (o usuário de login não sai). */
  cargo: z.string().nullable(),
  setor: z.string().nullable(),
});

/** Uma resposta de formulário anexada ao pedido (meu_formulario_respostas + rótulo do campo). */
export const RespostaDeCampo = z.object({
  rotulo: z.string(),
  tipo: z.string(),
  nota: z.number().int().nullable(),
  resposta: z.string().nullable(),
});

export const SolicitacaoResposta = z.object({
  id: IdRegistro,
  papel: z.enum(ABAS_SOLICITACOES),
  remetenteId: IdRegistro,
  destinatarioId: IdRegistro,
  /** Nome da outra ponta; inativa leva " (inativo)" (decisão de 23/12; XMS1). */
  contraparte: z.string(),
  contraparteAtiva: z.boolean(),
  /** Os dois nomes do detalhe ("De … para …"), com " (inativo)" quando é o caso. */
  remetenteNome: z.string(),
  destinatarioNome: z.string(),
  formularioId: z.number().int().nullable(),
  formularioTitulo: z.string().nullable(),
  titulo: z.string(),
  mensagem: z.string().nullable(),
  prioridade: z.enum(PRIORIDADES),
  prazo: DataBanco.nullable(),
  situacao: z.enum(SITUACOES_SOLICITACAO),
  resposta: z.string().nullable(),
  respondidaEm: DataHoraBanco.nullable(),
  tarefaId: z.number().int().nullable(),
  criadaEm: DataHoraBanco,
  respostasDoFormulario: z.array(RespostaDeCampo).optional(),
});
export type SolicitacaoResposta = z.infer<typeof SolicitacaoResposta>;

/**
 * Um pedido na lista: sem a mensagem e a resposta (TEXT, até 64 KB cada), que
 * só o detalhe traz (revisão 1, carga1-05; a lista nunca as mostrou).
 */
export const ItemSolicitacao = SolicitacaoResposta.omit({
  mensagem: true,
  resposta: true,
  respostasDoFormulario: true,
});
export type ItemSolicitacao = z.infer<typeof ItemSolicitacao>;

export const ListaSolicitacoesResposta = z.object({
  aba: z.enum(ABAS_SOLICITACOES),
  todas: z.boolean(),
  pendentesRecebidas: z.number().int().nonnegative(),
  /** Página devolvida e se há mais depois dela (200 por página). */
  pagina: z.number().int().positive(),
  temMais: z.boolean(),
  itens: z.array(ItemSolicitacao),
});
export type ListaSolicitacoesResposta = z.infer<typeof ListaSolicitacoesResposta>;
