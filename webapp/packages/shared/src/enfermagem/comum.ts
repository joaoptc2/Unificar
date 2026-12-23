/**
 * Peças comuns dos contratos da Busca Fonada da CCIH: datas como o banco as
 * guarda, ids, parâmetros de caminho, os enums dos vocabulários e as
 * respostas curtas. Dado de saúde: nenhum contrato põe nome, celular,
 * procedimento ou médico em parâmetro de URL (docs/porte-enfermagem.md, XE3).
 */
import { z } from 'zod';
import { ErroApi } from '../esquemas';
import {
  CHAVES_ALERTA,
  CHAVES_ESTADO_RETORNO,
  CHAVES_RESULTADO,
  CHAVES_STATUS,
  CLASSIFICACOES_ISC,
} from './catalogo';

/**
 * DATE como texto ('AAAA-MM-DD'), como o banco devolve com dateStrings.
 * Aceita '0000-00-00' (só por SQL manual; a tela mostra vazio, EF24).
 */
export const DataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type DataIso = z.infer<typeof DataIso>;

/** enf_cirurgias.id e enf_tentativas.id são BIGINT UNSIGNED (o PHP lê com (int)). */
export const IdCirurgia = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** enf_procedimentos.id e enf_medicos.id são INT UNSIGNED. */
export const IdLista = z.number().int().positive().max(4294967295);

/** :id da cirurgia (o id não é dado de saúde; o nome nunca vai na URL). */
export const ParamIdCirurgia = z.object({
  id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export type ParamIdCirurgia = z.infer<typeof ParamIdCirurgia>;

/** :id de um procedimento ou de um médico das Listas. */
export const ParamIdLista = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
});
export type ParamIdLista = z.infer<typeof ParamIdLista>;

/** :id e :dias do retorno (só 60 e 90, os op c60 e c90 do PHP). */
export const ParamRetorno = ParamIdCirurgia.extend({
  dias: z.enum(['60', '90']),
});
export type ParamRetorno = z.infer<typeof ParamRetorno>;

export const ResultadoContato = z.enum(CHAVES_RESULTADO);
export type ResultadoContato = z.infer<typeof ResultadoContato>;

export const FaseTentativa = z.enum(['d30', 'd60', 'd90']);
export type FaseTentativa = z.infer<typeof FaseTentativa>;

export const Secrecao = z.enum(['nao', 'clara', 'pus']);
export const RetornoMedico = z.enum(['nao', 'rotina', 'extra', 'reinternacao', 'reoperacao']);
export const Classificacao = z.enum(['sem_infeccao', 'em_investigacao', ...CLASSIFICACOES_ISC, 'outra']);
export const Notificado = z.enum(['sim', 'nao', 'na']);

export const StatusVigilancia = z.enum(CHAVES_STATUS);
export type StatusVigilancia = z.infer<typeof StatusVigilancia>;

export const Alerta = z.enum(CHAVES_ALERTA);
export type Alerta = z.infer<typeof Alerta>;

export const EstadoRetorno = z.enum(CHAVES_ESTADO_RETORNO);
export type EstadoRetorno = z.infer<typeof EstadoRetorno>;

/**
 * TINYINT(1) como o banco guarda (0, 1, NULL; outro número só por SQL
 * manual). As regras comparam com `=== 1`, como o `(int) … === 1` do PHP.
 */
export const FlagBanco = z.number().int().nullable();

/** Tipo do aviso que a tela mostra (o Flash do PHP: success, error, warning). */
export const TipoAviso = z.enum(['sucesso', 'erro', 'aviso']);
export type TipoAviso = z.infer<typeof TipoAviso>;

/** Resposta de uma gravação: o aviso que o PHP mostraria na tela seguinte. */
export const MensagemResposta = z.object({
  mensagem: z.string(),
  tipo: TipoAviso,
});
export type MensagemResposta = z.infer<typeof MensagemResposta>;

/**
 * 422 das gravações: as mensagens na ordem do PHP; `mensagem` traz as mesmas
 * juntadas como o PHP as junta (um espaço no cadastro, EF58). Nunca vai para
 * o log (XE16).
 */
export const ErroValidacaoEnfermagem = ErroApi.extend({
  erros: z.array(z.string()),
});
export type ErroValidacaoEnfermagem = z.infer<typeof ErroValidacaoEnfermagem>;

/** Janela de vigilância em vigor (PE1): a tela diz qual é. */
export const JanelaVigilancia = z.object({
  dias: z.number().int().positive(),
  /** Primeiro dia da janela (data da cirurgia ≥ este dia). */
  desde: DataIso,
});
export type JanelaVigilancia = z.infer<typeof JanelaVigilancia>;

/**
 * Data 'AAAA-MM-DD' → 'dd/mm/aaaa'; vazia para nula e '0000-00-00'
 * (enf_data_br, lib.php:651-658).
 */
export function dataBr(data: string | null | undefined): string {
  if (!data || data === '0000-00-00') return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/**
 * enf_pct (lib.php:645-648): percentual (0 a 1) com 1 casa, vírgula decimal,
 * ponto de milhar e "%" — o number_format($v * 100, 1, ',', '.') do PHP 8.3,
 * que arredonda o meio para longe do zero depois de um pré-arredondamento em
 * 15 algarismos significativos: dá o decimal certo nas metades exatas (23 de
 * 80 = 28,75% → "28,8%"). O PHP 8.4 da produção não pré-arredonda e perde a
 * metade (28,749999… → "28,7%"): o app fica com o valor certo, como os
 * painéis (docs/correcoes-php84.md §3); divergência XE21, defeito PDE16
 * (docs/porte-enfermagem.md).
 */
export function percentualBr(v: number): string {
  const x = Number((v * 1000).toPrecision(15));
  const arredondado = (x < 0 ? -Math.round(-x) : Math.round(x)) / 10;
  const [inteira, fracao] = Math.abs(arredondado).toFixed(1).split('.') as [string, string];
  const sinal = arredondado < 0 ? '-' : '';
  return `${sinal}${inteira.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fracao}%`;
}
