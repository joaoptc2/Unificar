/**
 * Preventivas (M/pages/maintenance.php; docs/porte-manutencao.md MA210-MA217).
 */
import { z } from 'zod';
import { FrequenciaPlano, StatusAtivo, StatusOs } from './catalogo';
import {
  CARACTERES_MAX_TEXTO,
  DataBanco,
  DataHoraBanco,
  IdOuNulo,
  IdRegistro,
  MensagemResposta,
  OpcaoSelect,
  textoAparado,
  textoOuNulo,
} from './comum';

/** Uma linha da lista (MA210). `atrasada`: `next_date < hoje` (São Paulo). */
export const LinhaPlano = z.object({
  id: IdRegistro,
  titulo: z.string(),
  equipamentoId: IdRegistro.nullable(),
  equipamento: z.string().nullable(),
  equipamentoCodigo: z.string().nullable(),
  frequencia: z.string(),
  proximaData: DataBanco.nullable(),
  ultimaExecucao: DataHoraBanco.nullable(),
  status: z.string(),
  atrasada: z.boolean(),
});
export type LinhaPlano = z.infer<typeof LinhaPlano>;

/** O plano aberto na edição (seg1-02): a descrição (até 64 KB) saiu da lista e é lida só aqui. */
export const PlanoEmEdicao = LinhaPlano.extend({ descricao: z.string().nullable() });
export type PlanoEmEdicao = z.infer<typeof PlanoEmEdicao>;
export const DetalhePlanoResposta = z.object({ plano: PlanoEmEdicao });
export type DetalhePlanoResposta = z.infer<typeof DetalhePlanoResposta>;

export const ListaPlanosResposta = z.object({
  itens: z.array(LinhaPlano),
  /** Planos da unidade (os mostrados são os primeiros, até os tetos de LIMITES_GESTAO_MANUTENCAO). */
  total: z.number().int().nonnegative(),
  cortada: z.boolean(),
});
export type ListaPlanosResposta = z.infer<typeof ListaPlanosResposta>;

/** Equipamentos **ativos** da unidade, "código - nome" (M/pages/maintenance.php:142). */
export const OpcoesPlano = z.object({ equipamentos: z.array(OpcaoSelect) });
export type OpcoesPlano = z.infer<typeof OpcoesPlano>;

/**
 * Novo plano (MA211): título aparado; equipamento pelo (int) (0 → nulo, a
 * mensagem "obrigatórios" é do servidor); frequência no ENUM (XM104: o PHP
 * aceitava qualquer valor); próxima data aparada (a validade, na ordem, no
 * servidor); descrição vazia → nula.
 */
export const PlanoEntrada = z.object({
  titulo: textoAparado(),
  equipamentoId: IdOuNulo,
  frequencia: FrequenciaPlano.default('monthly'),
  proximaData: textoAparado(64),
  descricao: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type PlanoEntrada = z.input<typeof PlanoEntrada>;
export type PlanoColetado = z.output<typeof PlanoEntrada>;

/** Edição (MA212): sem o equipamento; com o status no ENUM (XM104). */
export const PlanoEdicaoEntrada = PlanoEntrada.omit({ equipamentoId: true }).extend({
  status: StatusAtivo.default('active'),
});
export type PlanoEdicaoEntrada = z.input<typeof PlanoEdicaoEntrada>;

export const GravacaoPlanoResposta = MensagemResposta.extend({ id: IdRegistro });
export type GravacaoPlanoResposta = z.infer<typeof GravacaoPlanoResposta>;

/**
 * "Gerar OS" (MA213, XM103): a próxima data que a tela mostrou. Se a do
 * banco mudou desde então (outra aba, outra pessoa, a rotina), 409 com a
 * mensagem do PHP. Nula quando a tela mostrou o plano sem data (o servidor
 * responde a mensagem do D9).
 */
export const ExecucaoPlanoEntrada = z.object({
  dataMostrada: z.string().max(10).nullable(),
});
export type ExecucaoPlanoEntrada = z.infer<typeof ExecucaoPlanoEntrada>;

/** "OS <número> criada! Próxima manutenção: <AAAA-MM-DD>" (a data crua, como o PHP). */
export const ExecucaoPlanoResposta = MensagemResposta.extend({
  osId: IdRegistro,
  numero: z.string(),
  proximaData: DataBanco,
});
export type ExecucaoPlanoResposta = z.infer<typeof ExecucaoPlanoResposta>;

/** Histórico (MA216): as 20 OS preventivas mais recentes do equipamento do plano. */
export const LinhaHistoricoPlano = z.object({
  numero: z.string(),
  titulo: z.string(),
  status: StatusOs.or(z.string()),
  criadaEm: DataHoraBanco,
  concluidaEm: DataHoraBanco.nullable(),
});
export type LinhaHistoricoPlano = z.infer<typeof LinhaHistoricoPlano>;

export const HistoricoPlanoResposta = z.object({ itens: z.array(LinhaHistoricoPlano) });
export type HistoricoPlanoResposta = z.infer<typeof HistoricoPlanoResposta>;
