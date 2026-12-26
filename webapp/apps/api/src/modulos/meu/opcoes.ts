/**
 * O que os testes podem trocar no módulo (o relógio; a rede da caixa de
 * e-mail). Em produção vale o padrão de cada um: o relógio real e o DNS do
 * sistema. O destino da API do Assistente não é opção do módulo: os testes o
 * trocam em Dependencias.ia, que vale também para a administração.
 */
import type { Relogio } from './comum';
import type { RedeEmailPessoal } from './email/rede';

export interface OpcoesMeu {
  relogio?: Relogio;
  /** A rede da caixa de e-mail pessoal (testes: resolvedor e endereço falsos). */
  rede?: RedeEmailPessoal;
}
