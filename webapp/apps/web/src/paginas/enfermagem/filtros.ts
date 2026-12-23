/**
 * PE4 (docs/porte-enfermagem.md §4, padrão a confirmar pelo dono): a busca
 * por nome, o procedimento e o médico da lista de Pacientes vivem SÓ na
 * memória da tela. Não vão para a URL (o Nginx e o Node não podem gravar a
 * query string, e o histórico do navegador guardaria o nome; XE3) nem para o
 * localStorage/sessionStorage (computador compartilhado do posto; XE6).
 *
 * Abrir a ficha e voltar mantém a busca; recarregar a página, sair do módulo
 * (AreaDaEnfermagem desmonta), sair da conta ou outra pessoa entrar no mesmo
 * navegador a apagam. Os cartões do painel e o "Ver todas" abrem a lista SEM
 * a busca guardada (o estado SEM_BUSCA na navegação): o número do cartão é o
 * da lista que ele abre (XE13), como o link do PHP, que não leva `q`.
 *
 * Para trocar o padrão (ex.: sessionStorage da aba), mude só este arquivo.
 */
export interface FiltrosDeTexto {
  busca: string;
  procedimento: string;
  medico: string;
}

export const FILTROS_DE_TEXTO_VAZIOS: FiltrosDeTexto = { busca: '', procedimento: '', medico: '' };

/** Estado da navegação de quem abre a lista com um filtro próprio (os cartões do painel). */
export const SEM_BUSCA = { semBusca: true } as const;

/** A navegação pede a lista sem a busca guardada? */
export function pedeSemBusca(estado: unknown): boolean {
  return (
    typeof estado === 'object' && estado !== null && (estado as { semBusca?: unknown }).semBusca === true
  );
}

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

/**
 * Esquece a busca guardada. Também chamada quando outra pessoa entra neste
 * navegador com a lista aberta (main.tsx, web2-02): a lista remonta vazia e a
 * consulta com o texto da pessoa anterior não sai (filtrosValemPara).
 */
export function esquecerFiltrosDeTexto(): void {
  atuais = FILTROS_DE_TEXTO_VAZIOS;
  dono = null;
}

/** A busca lida para `usuario` ainda é dele (não foi esquecida por uma troca de pessoa)? */
export function filtrosValemPara(usuario: number): boolean {
  return dono === usuario;
}
