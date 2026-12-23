/**
 * Endereços antigos do chat → telas do app (docs/porte-chat.md §3.5; CH45),
 * lidos como o roteador do PHP os lê (modules/chat/index.php:31-35): `page` e
 * `action` aparados, só [a-zA-Z0-9_-], sem trocar a caixa (a lista de rotas
 * do PHP é exata); ausente = `chat`/`index`. Os ids pelo (int) do PHP
 * (Sanitize::int). Endereço sem tela (a API do chat.js, o JSON dos membros)
 * → null: a tela fica onde está.
 *
 * E o reconhecimento dos pedidos do chat.js antigo (CH46), que a rota
 * pública de /index.php do dia da virada responde com 401: a aba antiga sai
 * da tela velha.
 */
import { trimPhp } from '@unificar/shared';
import {
  inteiroPositivoPhp,
  lerConsultaPhp,
  type ConsultaAntiga,
  type MapaEnderecosAntigos,
} from '../../nucleo/tradutor';

/** Páginas descontinuadas (index.php:43-49): voltam ao chat com aviso. */
const DESCONTINUADAS = new Set(['tasks', 'teams', 'meetings', 'calendar', 'processes', 'polls', 'export']);

/** Abas do painel na Administração central → abas da tela do app. */
const ABAS: Readonly<Record<string, string>> = {
  categories: 'categorias',
  emojis: 'emojis',
  settings: 'mensagens',
};

function parametroDoRoteador(q: ConsultaAntiga, nome: string, padrao: string): string {
  const v = q.texto(nome);
  if (v === undefined) return padrao;
  const limpo = trimPhp(v).replace(/[^a-zA-Z0-9_-]/g, '');
  return limpo === '' ? padrao : limpo;
}

/**
 * O `#msg-N` dos links das notificações do chat (menção e resposta na thread,
 * ApiController.php:144 e :790): a tela do canal destaca a mensagem N
 * (TelaDoChat), como o chat.js fazia. Qualquer outro fragmento fica de fora.
 */
const FRAGMENTO_DA_MENSAGEM = /^msg-[1-9][0-9]{0,9}$/;

export const enderecosAntigosDoChat: MapaEnderecosAntigos = (q, via, fragmento) => {
  if (via === 'admin') {
    // core_admin_url('chat', <aba>): ?m=admin&a=module&slug=chat&tab=<aba>
    const aba = ABAS[trimPhp(q.texto('tab') ?? '')];
    return { caminho: aba ? `/admin/chat/${aba}` : '/admin/chat', exato: true };
  }
  const pagina = parametroDoRoteador(q, 'page', 'chat');
  const acao = parametroDoRoteador(q, 'action', 'index');
  if (DESCONTINUADAS.has(pagina) || pagina === 'login' || pagina === 'auth') {
    return { caminho: '/chat', exato: false };
  }
  switch (pagina) {
    case 'chat': {
      if (acao === 'channel') {
        const id = inteiroPositivoPhp(q.texto('id'));
        if (!id) return { caminho: '/chat', exato: false };
        return fragmento !== undefined && FRAGMENTO_DA_MENSAGEM.test(fragmento)
          ? { caminho: `/chat/canal/${id}`, exato: true, fragmento }
          : { caminho: `/chat/canal/${id}`, exato: true };
      }
      const canal = inteiroPositivoPhp(q.texto('channel_id'));
      if (!canal) return { caminho: '/chat', exato: true };
      return fragmento !== undefined && FRAGMENTO_DA_MENSAGEM.test(fragmento)
        ? { caminho: `/chat/canal/${canal}`, exato: true, fragmento }
        : { caminho: `/chat/canal/${canal}`, exato: true };
    }
    case 'channels': {
      const id = inteiroPositivoPhp(q.texto('id'));
      switch (acao) {
        case 'index':
        case 'browse':
          return { caminho: '/chat/canais', exato: true };
        case 'create':
          return { caminho: '/chat/canais/novo', exato: true };
        case 'edit':
          return id
            ? { caminho: `/chat/canal/${id}/editar`, exato: true }
            : { caminho: '/chat', exato: false };
        case 'settings':
          return id
            ? { caminho: `/chat/canal/${id}/configuracoes`, exato: true }
            : { caminho: '/chat', exato: false };
        case 'direct': {
          const alvo = inteiroPositivoPhp(q.texto('user_id'));
          return alvo ? { caminho: `/chat/direta/${alvo}`, exato: true } : { caminho: '/chat', exato: false };
        }
        default:
          // members (JSON), addMember, removeMember, join, leave, archive, store,
          // update, updateSettings: ações do chat.js ou de formulário, sem tela.
          return null;
      }
    }
    case 'search': {
      if (acao === 'api') return null;
      const termo = trimPhp(q.texto('query') ?? '');
      return { caminho: '/chat/busca', consulta: [['q', termo]], exato: true };
    }
    case 'admin': {
      const aba = ABAS[acao];
      return { caminho: aba ? `/admin/chat/${aba}` : '/admin/chat', exato: true };
    }
    default:
      // api (o chat.js), profile (o perfil do núcleo) e páginas desconhecidas.
      return null;
  }
};

/** Ações do ChannelController que o chat.js chama por fetch (membros e convite). */
const ACOES_JSON_DOS_CANAIS = new Set(['members', 'addMember', 'removeMember']);

/**
 * O pedido é do chat.js antigo (CH46)? `index.php?m=chat&page=api...`, as
 * ações JSON de `page=channels`, `page=search&action=api`, ou qualquer pedido
 * do chat com `X-Requested-With: XMLHttpRequest` (o fetch do chat.js). A rota
 * pública de /index.php do dia da virada responde a eles 401 com o JSON de
 * `respostaAoJsAntigo`: o chat.js, num 401, navega para a entrada.
 */
export function pedidoDoChatJsAntigo(
  query: string,
  cabecalhos: Readonly<Record<string, string | string[] | undefined>>,
): boolean {
  const q = lerConsultaPhp(query);
  const m = (q.texto('m') ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (m !== 'chat') return false;
  const pagina = parametroDoRoteador(q, 'page', 'chat');
  const acao = parametroDoRoteador(q, 'action', 'index');
  if (pagina === 'api') return true;
  if (pagina === 'channels' && ACOES_JSON_DOS_CANAIS.has(acao)) return true;
  if (pagina === 'search' && acao === 'api') return true;
  const xrw = cabecalhos['x-requested-with'];
  return (Array.isArray(xrw) ? xrw[0] : xrw)?.toLowerCase() === 'xmlhttprequest';
}

/** O corpo da resposta 401 ao chat.js antigo (o formato que ele lê: success/error). */
export function respostaAoJsAntigo(mensagem: string): { success: false; error: string } {
  return { success: false, error: mensagem };
}
