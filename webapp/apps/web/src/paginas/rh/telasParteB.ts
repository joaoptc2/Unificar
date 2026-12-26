/**
 * As telas da parte (b) do RH que vão num pedaço próprio do build (junção da
 * etapa 6c): com as da parte (c) o pacote principal passou de novo dos 2 MiB
 * que o service worker aceita guardar, e o build falhava. Vencimentos,
 * Agenda, Férias e Escalas são baixadas quando alguém abre uma delas
 * (parteBSobDemanda.tsx). As Vacinas ficam no pacote principal: a aba Vacinas
 * da ficha e o catálogo da Administração usam o mesmo módulo.
 */
export { Agenda, FormularioCompromisso } from './Agenda';
export { EscalaMensal, Escalas, ImpressaoEscalaMensal } from './Escalas';
export { Ferias, FormularioFerias } from './Ferias';
export { FormularioVencimento, Vencimentos } from './Vencimentos';
