/**
 * As telas da parte (d) do RH que carregam num pedaço próprio do build
 * (rotasParteD.tsx): Minha Área, Solicitações, Brindes, o formulário do
 * brinde e o Dashboard. A janela da busca global carrega à parte, quando
 * alguém a abre (busca/AtalhoDaBusca.tsx).
 */
import '../../estilos/rh-parte-d.css';

export { MinhaArea } from './minhaArea/MinhaArea';
export { Solicitacoes } from './solicitacoes/Solicitacoes';
export { Brindes, FormularioBrinde } from './brindes/Brindes';
export { Painel } from './painel/Painel';
