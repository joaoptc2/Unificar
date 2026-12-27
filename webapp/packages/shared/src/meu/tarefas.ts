/**
 * Tarefas pessoais (modules/meu/pages/tarefas.php; docs/porte-meu-espaco.md
 * MS46–MS53).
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
} from './comum';
import { MENSAGENS_MEU, NOVAS_MENSAGENS_MEU } from './mensagens';

export const SITUACOES_TAREFA = ['aberta', 'fazendo', 'concluida'] as const;
export type SituacaoTarefa = (typeof SITUACOES_TAREFA)[number];
export const ROTULOS_SITUACAO_TAREFA: Record<SituacaoTarefa, string> = {
  aberta: 'Aberta',
  fazendo: 'Fazendo',
  concluida: 'Concluída',
};

export const TarefaEntrada = z.object({
  titulo: CampoAparado,
  detalhe: CampoAparado,
  prazo: CampoAparado,
  prioridade: CampoMeu,
});
export type TarefaEntrada = z.infer<typeof TarefaEntrada>;

export interface TarefaNormalizada {
  titulo: string;
  detalhe: string | null;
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
 * POST criar/editar (tarefas.php): título obrigatório; prazo inválido →
 * sem prazo (XMS3: só AAAA-MM-DD real; o strtotime aceitava mais formas);
 * prioridade fora da lista → normal; detalhe vazio → null (só a cadeia
 * vazia: o PHP compara com '' e o detalhe "0" continua "0").
 */
export function normalizarTarefa(
  t: TarefaEntrada,
): { ok: true; valores: TarefaNormalizada } | { ok: false; erro: string } {
  if (t.titulo === '') return { ok: false, erro: MENSAGENS_MEU.tarefaSemTitulo };
  if (bytesUtf8(t.detalhe) > LIMITES_MEU.bytesTexto)
    return { ok: false, erro: NOVAS_MENSAGENS_MEU.textoLongoDemais };
  const p = textoDoCampo(t.prioridade);
  return {
    ok: true,
    valores: {
      titulo: cortarCaracteres(t.titulo, LIMITES_MEU.caracteresTitulo),
      // tarefas.php: `$det !== '' ? $det : null` — "0" fica "0" (não é o `?:`).
      detalhe: t.detalhe === '' ? null : t.detalhe,
      prazo: dataValida(t.prazo) ? t.prazo : null,
      prioridade: (PRIORIDADES as readonly string[]).includes(p) ? (p as Prioridade) : 'normal',
    },
  };
}

/** Troca de situação; concluída grava concluida_em = agora, as outras limpam. */
export const SituacaoTarefaEntrada = z.object({ situacao: z.enum(SITUACOES_TAREFA) });

export const TarefaResposta = z.object({
  id: IdRegistro,
  titulo: z.string(),
  detalhe: z.string().nullable(),
  prazo: DataBanco.nullable(),
  prioridade: z.enum(PRIORIDADES),
  situacao: z.enum(SITUACOES_TAREFA),
  concluidaEm: DataHoraBanco.nullable(),
  /** 'solicitacao' quando nasceu de um pedido aceito (MS60). */
  origem: z.string().nullable(),
  origemId: z.number().int().nullable(),
});
export type TarefaResposta = z.infer<typeof TarefaResposta>;

/** Lista de tarefas: onde começa a página das abertas (revisão 1; `inicioDaLista`). */
export const ConsultaTarefas = z.object({
  inicio: z.string().max(20).optional(),
});

export const ListaTarefasResposta = z.object({
  /** Uma página das abertas (revisão 1, carga1-05 estendido: por orçamento de bytes). */
  abertas: z.array(TarefaResposta),
  /** As 20 últimas concluídas; só na primeira página (nas seguintes, vazia). */
  concluidas: z.array(TarefaResposta),
  /** Quantas abertas há no todo (o "N em aberto" do topo). */
  totalAbertas: z.number().int().nonnegative(),
  temMais: z.boolean(),
  proximo: z.number().int().nonnegative(),
});
export type ListaTarefasResposta = z.infer<typeof ListaTarefasResposta>;
