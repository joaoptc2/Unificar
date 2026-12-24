/**
 * Contratos do módulo Manutenção, parte (a): base do módulo, equipamentos
 * com o código de 12 dígitos e as etiquetas, ordens de serviço, locais com
 * QR, páginas públicas, notificações do módulo, busca e configuração; e a
 * parte (b): preventivas, calibração, calendário, estoque, técnicos,
 * limpeza, inspeções, painéis e a rotina (§18).
 * Especificação: docs/porte-manutencao.md.
 *
 * Exportados pelo @unificar/shared como o namespace `Manutencao`
 * (Manutencao.ListaOsResposta...): vários nomes (ParamId, Paginacao,
 * MensagemResposta, StatusAtivo) coincidem com os de outros módulos.
 */
export * from './catalogo';
export * from './codigo';
export * from './comum';
export * from './mensagens';
export * from './equipamentos';
export * from './os';
export * from './locais';
export * from './publico';
export * from './notificacoes';
export * from './busca';
export * from './configuracao';
export * from './codigos';
export * from './numeros';
export * from './datas';
export * from './paginacao';
export * from './gestao';
export * from './largura';
export * from './preventivas';
export * from './calibracao';
export * from './calendario';
export * from './estoque';
export * from './tecnicos';
export * from './limpeza';
export * from './inspecoes';
export * from './paineis';
export * from './rotina';
export * from './mensagensGestao';
