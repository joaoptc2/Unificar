/**
 * Estado de sessão da tela que não cabe numa consulta: as alterações não
 * salvas (o editor registra o seu "sujo") e o destino de volta depois de
 * entrar.
 *
 * Por que existe (achados web-01, web-03 e web-07 da verificação do piloto):
 * sair, a sessão acabar em outra aba ou um link aberto sem sessão não podem
 * apagar o que a pessoa digitou nem perder para onde ela ia. No PHP, o
 * beforeunload do doc-editor.js pergunta antes de qualquer saída da página e
 * o Auth guarda o intended_url; aqui a tela não recarrega, então a pergunta e
 * o destino são guardados aqui.
 */

type Sujo = () => boolean;
/** Cada formulário registrado e a pergunta que ele faz ao sair (a do documento, a da aparência). */
const registrados = new Map<Sujo, string>();
/** A pessoa já respondeu "sair mesmo assim" (no Sair do menu ou na faixa de sessão). */
let saidaConfirmada = false;

/** O editor (ou qualquer formulário longo) registra como saber se há algo não salvo. */
export function registrarAlteracoes(sujo: Sujo, aviso: string = AVISO_ALTERACOES): () => void {
  registrados.set(sujo, aviso);
  saidaConfirmada = false; // um editor novo: a confirmação anterior não vale para ele
  return () => {
    registrados.delete(sujo);
  };
}

export function haAlteracoesNaoSalvas(): boolean {
  if (saidaConfirmada) return false;
  for (const f of registrados.keys()) if (f()) return true;
  return false;
}

/** A pergunta do primeiro formulário com algo não salvo (o Sair do menu e a faixa de sessão a usam). */
export function avisoDeAlteracoes(): string {
  for (const [f, aviso] of registrados) if (f()) return aviso;
  return AVISO_ALTERACOES;
}

/**
 * Registra que a pessoa confirmou a saída: o bloqueio de navegação do editor
 * não pergunta de novo a mesma coisa logo em seguida (Sair → entrada).
 */
export function confirmarSaida(): void {
  saidaConfirmada = true;
}

export const AVISO_ALTERACOES = 'Há alterações não salvas no documento. Sair mesmo assim?';
/** A mesma pergunta para as telas que não são de documento (formulários, fichas). */
export const AVISO_ALTERACOES_DA_TELA = 'Há alterações não salvas nesta tela. Sair mesmo assim?';

/**
 * Destino de volta aceito: um caminho DO APP (relativo ao /app), que começa
 * com "/" e não com "//" (outro domínio), nem "/api/", nem a própria entrada.
 * Qualquer outra coisa vira "/" (o Início), como o PHP faz com um
 * intended_url de fora.
 */
export function voltaValida(volta: string | null | undefined): string {
  if (!volta || !volta.startsWith('/') || volta.startsWith('//') || volta.startsWith('/\\')) return '/';
  if (/^\/(api|entrar|trocar-senha)(\/|\?|$)/.test(volta)) return '/';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(volta)) return '/';
  return volta;
}

/** "<rota>?volta=<caminho atual>" — para a entrada e para a troca obrigatória de senha. */
export function comVolta(
  rota: '/entrar' | '/trocar-senha',
  local: { pathname: string; search: string },
): string {
  const volta = voltaValida(`${local.pathname}${local.search}`);
  return volta === '/' ? rota : `${rota}?volta=${encodeURIComponent(volta)}`;
}

/** "/entrar?volta=<caminho atual>" para o redirecionamento de quem está sem sessão. */
export function entradaComVolta(local: { pathname: string; search: string }): string {
  return comVolta('/entrar', local);
}

/**
 * O texto de um campo do formulário lido no envio. Os campos de senha e de
 * código não são controlados pelo React (revisão 1 da Aparência, seg1-01: o
 * atributo value de um campo controlado acompanha a digitação, e um seletor
 * de atributo no CSS do administrador lia a senha); o valor sai daqui.
 */
export function textoDoCampo(dados: FormData, nome: string): string {
  const valor = dados.get(nome);
  return typeof valor === 'string' ? valor : '';
}
