/**
 * Endereços antigos do RH, parte (d) → telas do app (docs/porte-rh-parte-d.md
 * §3.3, RHD6, RHD50). Lidos como o roteador do PHP os lê: `page` e `action`
 * pelo Sanitize::get (só aparados), ids pelo Sanitize::int.
 *
 *  - `page=my` → a Minha Área; a aba pelo `tab` (só [a-z], C/MyController.php:56)
 *    ou pelo fragmento do link gravado (`#solicitacoes`, `#brindes`,
 *    `#ferias`, `#denuncias`…), que segue como fragmento (a tela lê o hash);
 *    `action=announcement|survey&id=N` são da parte (c) (as leituras do
 *    portal, enderecosAntigosParteC.ts, chamado antes); sem id válido, a aba
 *    para onde o PHP mandava com "indisponível" (`#comunicados`,
 *    `#pesquisas`; C/MyController.php:68-70, 85-87), não exato;
 *  - `page=requests[&status=&type=]` → /rh/solicitacoes?status=&tipo= (só os
 *    valores da lista seguem);
 *  - `page=rewards[&status=]`, `action=create`, `action=edit&id=` → a gestão
 *    dos brindes e o formulário;
 *  - `page=dashboard` → o painel;
 *  - `page=search` (qualquer ação) → a entrada do RH, sem o termo `q` (ele
 *    não vai para a URL do app nem para o log, XE3/XR309);
 *  - `page=notifications` (qualquer ação) → a tela geral de notificações do
 *    núcleo, sem marcar nada (um GET do tradutor não muda estado, XR314).
 *
 * Nenhum destino sai do domínio: o tradutor do núcleo monta e confere o caminho.
 */
import { RH } from '@unificar/shared';
import type { ConsultaAntiga, DestinoNoModulo } from '../../nucleo/tradutor';

/** Sanitize::get: só aparado (e sem NUL); ausente = padrão. */
const get = (q: ConsultaAntiga, nome: string, padrao = ''): string => RH.stringRh(q.texto(nome) ?? padrao);
const idPositivo = (q: ConsultaAntiga, nome: string): number | null => {
  const n = RH.intRh(q.texto(nome) ?? 0);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const daLista = (valor: string, lista: readonly string[]) => (lista.includes(valor) ? valor : '');

/** As páginas da parte (d) que o tradutor atende (o mapa do RH chama `destinoDaParteD` para elas). */
export const PAGINAS_PARTE_D = ['my', 'requests', 'rewards', 'dashboard', 'search', 'notifications'] as const;

function minhaArea(q: ConsultaAntiga, acao: string, fragmento?: string): DestinoNoModulo {
  // Com id válido, a parte (c) já respondeu (a tela de leitura). Sem id, a aba
  // para onde o PHP mandava com o aviso "indisponível".
  if (acao === 'announcement') return { caminho: '/rh/minha-area', fragmento: 'comunicados', exato: false };
  if (acao === 'survey') return { caminho: '/rh/minha-area', fragmento: 'pesquisas', exato: false };
  const tab = get(q, 'tab').replace(/[^a-z]/g, '');
  const ids = RH.IDS_ABAS_MINHA_AREA as readonly string[];
  const aba = ids.includes(tab) ? tab : fragmento && ids.includes(fragmento) ? fragmento : '';
  return aba
    ? { caminho: '/rh/minha-area', fragmento: aba, exato: acao === 'index' }
    : { caminho: '/rh/minha-area', exato: acao === 'index' };
}

function solicitacoes(q: ConsultaAntiga, acao: string): DestinoNoModulo {
  const status = get(q, 'status');
  const tipo = get(q, 'type');
  const okStatus = daLista(status, RH.STATUS_SOLICITACAO);
  const okTipo = daLista(tipo, RH.TIPOS_SOLICITACAO);
  return {
    caminho: '/rh/solicitacoes',
    consulta: [
      ['status', okStatus],
      ['tipo', okTipo],
    ],
    // Valor fora da lista não segue (a lista do app abriria filtrada por nada).
    exato: acao === 'index' && okStatus === status && okTipo === tipo,
  };
}

function brindes(q: ConsultaAntiga, acao: string): DestinoNoModulo {
  if (acao === 'create') return { caminho: '/rh/brindes/novo', exato: true };
  if (acao === 'edit') {
    const id = idPositivo(q, 'id');
    return id
      ? { caminho: `/rh/brindes/${id}/editar`, exato: true }
      : { caminho: '/rh/brindes', exato: false };
  }
  const status = get(q, 'status');
  const ok = daLista(status, RH.STATUS_RESGATE);
  return { caminho: '/rh/brindes', consulta: [['status', ok]], exato: acao === 'index' && ok === status };
}

/** O destino de uma página da parte (d), ou undefined se a página não é desta parte. */
export function destinoDaParteD(
  pagina: string,
  acao: string,
  q: ConsultaAntiga,
  fragmento?: string,
): DestinoNoModulo | undefined {
  switch (pagina) {
    case 'my':
      return minhaArea(q, acao, fragmento);
    case 'requests':
      return solicitacoes(q, acao);
    case 'rewards':
      return brindes(q, acao);
    case 'dashboard':
      return { caminho: '/rh/painel', exato: acao === 'index' };
    case 'search':
      // O termo `q` fica para trás: nada de nome ou CPF na URL do app.
      return { caminho: '/rh', exato: false };
    case 'notifications':
      return { caminho: '/notificacoes', exato: false };
    default:
      return undefined;
  }
}
