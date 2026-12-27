/**
 * As telas do Meu espaço num pedaço próprio do build, baixado quando alguém
 * abre uma delas (DMS12: o pacote principal está perto do teto de 2 MiB do
 * precache do service worker). A folha de estilos do módulo vem junto.
 */
import '../../estilos/meu.css';

export { Hoje } from './Hoje';
export { Agenda } from './Agenda';
export { Notas } from './Notas';
export { Tarefas } from './Tarefas';
export { Solicitacoes } from './Solicitacoes';
export { Formularios, ResponderFormulario } from './Formularios';
export { Email } from './Email';
export { Assistente } from './Assistente';
export { AreaDoMeu, PaginaDesconhecidaDoMeu } from './comum';
