/**
 * PE4 (docs/porte-enfermagem.md §4, padrão a confirmar pelo dono): a busca
 * por nome, o procedimento e o médico da lista de Pacientes vivem SÓ na
 * memória da tela. Não vão para a URL (o Nginx e o Node não podem gravar a
 * query string, e o histórico do navegador guardaria o nome; XE3) nem para o
 * localStorage/sessionStorage (computador compartilhado do posto; XE6).
 *
 * Abrir a ficha e voltar mantém a busca; recarregar a página, sair do módulo
 * (AreaDaEnfermagem desmonta), sair da conta ou outra pessoa entrar no mesmo
 * navegador a apagam.
 *
 * Para trocar o padrão (ex.: sessionStorage da aba), mude só este arquivo.
 */
export interface FiltrosDeTexto {
  busca: string;
  procedimento: string;
  medico: string;
}

export const FILTROS_DE_TEXTO_VAZIOS: FiltrosDeTexto = { busca: '', procedimento: '', medico: '' };

let atuais: FiltrosDeTexto = FILTROS_DE_TEXTO_VAZIOS;
/** De quem é a busca guardada: outra pessoa na mesma aba não a herda. */
let dono: number | null = null;

export function lerFiltrosDeTexto(usuario: number): FiltrosDeTexto {
  if (dono !== usuario) {
    atuais = FILTROS_DE_TEXTO_VAZIOS;
    dono = usuario;
  }
  return atuais;
}

export function guardarFiltrosDeTexto(usuario: number, filtros: FiltrosDeTexto): void {
  dono = usuario;
  atuais = filtros;
}

export function esquecerFiltrosDeTexto(): void {
  atuais = FILTROS_DE_TEXTO_VAZIOS;
  dono = null;
}
