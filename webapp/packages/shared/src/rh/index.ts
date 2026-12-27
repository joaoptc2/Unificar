/**
 * Contratos do módulo RH, parte (a): o módulo e o roteador, departamentos,
 * cargos, o cadastro e a ficha do funcionário, o acesso ao portal e o
 * reenvio da senha padrão, as gravações da ficha, os arquivos e a rotina de
 * limpeza. Parte (b): vencimentos, agenda, férias, escalas e vacinação, com
 * os textos do PHP dessas telas e rotinas. Especificação: docs/porte-rh.md
 * (§19-§28 para a parte b). Parte (c): canal de denúncias, comunicados,
 * pesquisas, recrutamento, onboarding e aniversariantes, no bloco delimitado
 * abaixo (docs/porte-rh-parte-c.md §9).
 *
 * Exportados pelo @unificar/shared como o namespace `RH` (RH.FichaResposta...):
 * vários nomes (ParamId, Paginacao, MensagemResposta) coincidem com os de
 * outros módulos.
 */
export * from './catalogo';
export * from './comum';
export * from './mensagens';
export * from './funcionarios';
export * from './acessos';
export * from './configuracao';
export * from './ficha';
export * from './rotina';
export * from './vencimentos';
export * from './agenda';
export * from './ferias';
export * from './escalas';
export * from './vacinas';
export * from './mensagensParteB';
// parte (c): início (docs/porte-rh-parte-c.md, §9)
export * from './parteC';
export * from './mensagensParteC';
export * from './canal';
export * from './comunicados';
export * from './perguntas';
export * from './pesquisas';
export * from './recrutamento';
export * from './onboarding';
export * from './aniversariantes';
export * from './respostasParteC';
// parte (c): fim
// parte (d): início
export * from './entrada';
export * from './minhaArea';
export * from './solicitacoes';
export * from './brindes';
export * from './painel';
export * from './busca';
export * from './mensagensParteD';
// parte (d): fim
