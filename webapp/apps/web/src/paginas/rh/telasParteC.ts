/**
 * As telas da parte (c) do RH que carregam num pedaço próprio do build
 * (rotasParteC.tsx): tudo menos as duas telas de quem denuncia, que ficam no
 * pacote principal (XR208: nenhum pedaço só do canal entrega, pelo nome do
 * arquivo baixado, quem abriu o canal). O formulário do comunicado (com o
 * editor) continua num pedaço à parte, como o editor da Intranet.
 */
export { AbaAniversariantes } from '../admin/rh/Aniversariantes';
export {
  AcompanharCandidatura,
  CandidaturaPublica,
  PoliticaDePrivacidade,
  VagasPublicas,
} from '../publico/rh/Recrutamento';
export { Aniversariantes, CartazDeAniversariantes } from './aniversariantes/Aniversariantes';
export { ApuracaoDenuncia, ListaDenuncias } from './canal/Comissao';
export { Comunicados, LerComunicado, LerComunicadoNoPortal } from './comunicados/Comunicados';
export {
  AtribuirChecklist,
  ModeloOnboarding,
  NovoModeloOnboarding,
  PainelOnboarding,
  ProgressoOnboarding,
} from './onboarding/Onboarding';
export { FormularioPesquisa } from './pesquisas/FormularioPesquisa';
export { Pesquisas, ResponderPesquisa, ResultadosDaPesquisa } from './pesquisas/Pesquisas';
export { BancoDeTalentos, FichaDoBanco } from './recrutamento/BancoDeTalentos';
export { FormularioVaga, ProcessoSeletivo, Vagas } from './recrutamento/Recrutamento';
