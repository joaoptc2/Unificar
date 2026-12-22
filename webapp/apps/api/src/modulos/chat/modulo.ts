/**
 * Módulo COMUNICAÇÃO (chat), etapa 10 da migração total
 * (docs/porte-chat.md): canais públicos, privados e diretos, mensagens,
 * threads, menções, reações, fixados, favoritos, presença, "digitando",
 * busca, anexos e a configuração na Administração central.
 *
 * Menu igual ao 'menu' de modules/chat/module.php (CH2) — mesmos critérios,
 * ordem, rótulos, ícones e chaves —, com as rotas das telas do app (§3.2).
 * Enquanto as telas não existem (semTelas), o menu fica pronto, mas fora do
 * /me (núcleo: docs/migracao-total.md, §6, item 2).
 *
 * "Configurações do módulo" é o link que o núcleo do PHP acrescenta no fim do
 * menu a quem alcança alguma aba do painel (core/src/Layout.php:57-72):
 * categorias, emojis ou mensagens (o admin global tem todas as chaves).
 */
import type { ChavesDe, ItemMenu, SecaoMenu } from '@unificar/shared';
import { defineModule } from '../../nucleo/modulos';
import { enderecosAntigosDoChat } from './enderecosAntigos';
import { tarefaRetencao } from './retencao';
import { rotasDoChat } from './rotas';

export function menuDoChat(pode: (chave: ChavesDe<'chat'>) => boolean): SecaoMenu[] {
  const principal: ItemMenu[] = [];
  if (pode('chat.view'))
    principal.push({ rotulo: 'Chat', rota: '/chat', icone: 'bi-chat-dots', chave: 'chat' });
  if (pode('channels.view')) {
    principal.push({ rotulo: 'Canais', rota: '/chat/canais', icone: 'bi-hash', chave: 'channels' });
  }
  if (pode('search.view')) {
    principal.push({ rotulo: 'Buscar mensagens', rota: '/chat/busca', icone: 'bi-search', chave: 'search' });
  }
  const secoes: SecaoMenu[] = [];
  if (principal.length > 0) secoes.push({ titulo: 'Comunicação', itens: principal });
  if (pode('categories.view') || pode('emojis.view') || pode('settings.view')) {
    secoes.push({
      titulo: 'Configuração',
      itens: [
        {
          rotulo: 'Configurações do módulo',
          rota: '/admin/chat',
          icone: 'bi-gear',
          chave: 'module-settings',
        },
      ],
    });
  }
  return secoes;
}

export const chat = defineModule({
  slug: 'chat',
  menu: menuDoChat,
  rotas: rotasDoChat,
  jobs: [tarefaRetencao],
  enderecosAntigos: enderecosAntigosDoChat,
  // As telas são a etapa seguinte: até lá, nada de "Comunicação" no topo, no
  // menu e no Início, nem link do sino para uma tela que não existe.
  semTelas: true,
});
