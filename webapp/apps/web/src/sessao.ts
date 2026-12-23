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
interface Registro {
  sujo: Sujo;
  aviso: string;
}
const registrados = new Set<Registro>();
/** A pessoa já respondeu "sair mesmo assim" (no Sair do menu ou na faixa de sessão). */
let saidaConfirmada = false;

/**
 * O editor (ou qualquer formulário longo) registra como saber se há algo não
 * salvo e, se quiser, a pergunta que a saída faz (o padrão fala do documento,
 * o texto do editor; as telas que não são de documento passam a sua — web2-01
 * da Enfermagem).
 */
export function registrarAlteracoes(sujo: Sujo, aviso: string = AVISO_ALTERACOES): () => void {
  const registro: Registro = { sujo, aviso };
  registrados.add(registro);
  saidaConfirmada = false; // um editor novo: a confirmação anterior não vale para ele
  return () => {
    registrados.delete(registro);
  };
}

export function haAlteracoesNaoSalvas(): boolean {
  return avisoDeSaida() !== null;
}

/**
 * A pergunta da saída da tela que tem algo por salvar (a do primeiro registro
 * sujo), ou null quando não há nada por salvar (ou a saída já foi confirmada).
 */
export function avisoDeSaida(): string | null {
  if (saidaConfirmada) return null;
  for (const r of registrados) if (r.sujo()) return r.aviso;
  return null;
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
