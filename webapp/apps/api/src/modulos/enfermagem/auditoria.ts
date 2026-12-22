/**
 * Auditoria da Busca Fonada (docs/porte-enfermagem.md, XE1; PE2): o PHP não
 * auditava nada; o app audita as AÇÕES (gravar, excluir, importar, listas)
 * no formato do Core\Audit::log (audit_log, módulo `enfermagem`, entidade =
 * tabela) só com ids, contagens e NOMES de campos — nunca nome do paciente,
 * celular, e-mail, procedimento, médico, resultado da ligação, resposta,
 * classificação ou data clínica. Abrir a ficha, o painel, a lista ou o
 * relatório não audita (AUDITAR_LEITURA_DA_FICHA = false), como no PHP.
 */
import type { FastifyRequest } from 'fastify';
import { autenticado } from '../../contextos/autenticado';

export const ACOES_ENFERMAGEM = {
  /** Só com AUDITAR_LEITURA_DA_FICHA ligado (PE2); desligado por padrão. */
  cirurgiaVer: 'enf.cirurgia_ver',
  cirurgiaCriar: 'enf.cirurgia_criar',
  cirurgiaEditar: 'enf.cirurgia_editar',
  cirurgiaExcluir: 'enf.cirurgia_excluir',
  tentativaRegistrar: 'enf.tentativa_registrar',
  questionarioSalvar: 'enf.questionario_salvar',
  retornoRegistrar: 'enf.retorno_registrar',
  avaliacaoSalvar: 'enf.avaliacao_salvar',
  importacao: 'enf.importacao',
  procedimentoSalvar: 'enf.procedimento_salvar',
  procedimentoAlternar: 'enf.procedimento_alternar',
  procedimentoRemover: 'enf.procedimento_remover',
  medicoSalvar: 'enf.medico_salvar',
  medicoAlternar: 'enf.medico_alternar',
  medicoRemover: 'enf.medico_remover',
} as const;

export type AcaoEnfermagem = (typeof ACOES_ENFERMAGEM)[keyof typeof ACOES_ENFERMAGEM];

/** Os únicos detalhes que uma linha de auditoria do módulo pode levar. */
export type DetalhesAuditoria = {
  /** Nomes das colunas que mudaram na edição (sem os valores). */
  campos?: string[];
  cirurgia_id?: number;
  fase?: 'd30' | 'd60' | 'd90';
  tentativas?: number;
  inseridos?: number;
  pulados?: number;
};

export type TabelaEnfermagem = 'enf_cirurgias' | 'enf_tentativas' | 'enf_procedimentos' | 'enf_medicos';

export function auditar(
  req: FastifyRequest,
  acao: AcaoEnfermagem,
  entidade: TabelaEnfermagem | null,
  id: number | null,
  detalhes?: DetalhesAuditoria,
): Promise<void> {
  return autenticado(req).auditar(acao, entidade, id, detalhes ?? null);
}
