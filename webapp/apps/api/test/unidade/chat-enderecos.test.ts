/**
 * Endereços antigos do chat no tradutor do núcleo (docs/porte-chat.md §3.5;
 * CH45, CH46): cada endereço do roteador do PHP vai à tela certa do app, e
 * nenhum — nem os sorteados, com barras, esquemas e caracteres de controle —
 * sai do domínio ou do BASE_PATH. E o reconhecimento dos pedidos do chat.js
 * antigo, que a rota do dia da virada responde com 401.
 */
import { describe, expect, it } from 'vitest';
import { MODULOS } from '../../src/modulos';
import { pedidoDoChatJsAntigo } from '../../src/modulos/chat/enderecosAntigos';
import { destinoDoLink, traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';

/**
 * O mapa como ficará quando as telas existirem: o módulo registrado vem com
 * `semTelas` (núcleo, docs/migracao-total.md §6, item 2) e o tradutor não o
 * consulta — o último teste confere isso.
 */
const COM_TELAS = MODULOS.map((m) => (m.slug === 'chat' ? { ...m, semTelas: false } : m));
const OPCOES = { basePath: '/app', modulos: COM_TELAS };
const traduzir = (q: string) => traduzirEnderecoAntigo(q, OPCOES);

describe('chat: módulo sem telas no app ainda (semTelas, núcleo)', () => {
  it('o tradutor não leva os endereços do chat a tela nenhuma enquanto as telas não existem', () => {
    expect(MODULOS.find((m) => m.slug === 'chat')?.semTelas).toBe(true);
    const registrados = { basePath: '/app', modulos: MODULOS };
    for (const q of ['m=chat', 'm=chat&page=chat&channel_id=12', 'm=admin&a=module&slug=chat&tab=categories'])
      expect(traduzirEnderecoAntigo(q, registrados)).toBeNull();
    expect(
      destinoDoLink('index.php?m=chat&page=chat&channel_id=9#msg-120', {
        ...registrados,
        appUrl: 'https://portal.example.com',
      }),
    ).toBeNull();
    // os outros módulos seguem traduzidos
    expect(traduzirEnderecoAntigo('m=intranet', registrados)).not.toBeNull();
  });
});

describe('chat: endereços antigos → telas do app', () => {
  const CASOS: [string, string | null, boolean?][] = [
    ['m=chat', '/app/chat'],
    ['m=chat&page=chat', '/app/chat'],
    ['m=chat&page=chat&channel_id=12', '/app/chat/canal/12'],
    ['m=chat&page=chat&channel_id=12abc', '/app/chat/canal/12'],
    ['m=chat&page=chat&channel_id=0', '/app/chat'],
    ['m=chat&page=chat&action=channel&id=7', '/app/chat/canal/7'],
    ['m=chat&page=chat&action=channel&id=7&ajax=1', '/app/chat/canal/7'],
    ['m=chat&page=channels', '/app/chat/canais'],
    ['m=chat&page=channels&action=browse', '/app/chat/canais'],
    ['m=chat&page=channels&action=create', '/app/chat/canais/novo'],
    ['m=chat&page=channels&action=edit&id=3', '/app/chat/canal/3/editar'],
    ['m=chat&page=channels&action=settings&id=3', '/app/chat/canal/3/configuracoes'],
    ['m=chat&page=channels&action=direct&user_id=44', '/app/chat/direta/44'],
    ['m=chat&page=channels&action=members&id=3', null],
    ['m=chat&page=channels&action=addMember', null],
    ['m=chat&page=search&query=plant%C3%A3o', '/app/chat/busca?q=plant%C3%A3o'],
    ['m=chat&page=search', '/app/chat/busca'],
    ['m=chat&page=search&action=api&query=x', null],
    ['m=chat&page=api&action=getMessages&channel_id=1', null],
    ['m=chat&page=admin', '/app/admin/chat'],
    ['m=chat&page=admin&action=emojis', '/app/admin/chat/emojis'],
    ['m=chat&page=admin&action=settings', '/app/admin/chat/mensagens'],
    ['m=admin&a=module&slug=chat&tab=categories', '/app/admin/chat/categorias'],
    ['m=admin&a=module&slug=chat', '/app/admin/chat'],
    ['m=chat&page=tasks', '/app/chat', false],
    ['m=chat&page=login', '/app/chat', false],
    ['m=chat&page=profile', null],
    ['m=chat&page=Chat', null],
    ['m=chat&page=canal&id=1', null],
    ['m=chat&page[]=chat', '/app/chat'],
  ];
  for (const [q, destino, exato] of CASOS) {
    it(`${q} → ${destino ?? 'nenhum'}`, () => {
      const d = traduzir(q);
      expect(d?.caminho ?? null).toBe(destino);
      if (d && exato !== undefined) expect(d.exato).toBe(exato);
    });
  }

  it('links gravados nas notificações do chat (com o fragmento #msg-N) abrem o canal', () => {
    const d = destinoDoLink('index.php?m=chat&page=chat&channel_id=9#msg-120', {
      ...OPCOES,
      appUrl: 'https://portal.example.com',
    });
    expect(d?.caminho).toBe('/app/chat/canal/9');
  });

  it('nenhum endereço sorteado sai do domínio nem do BASE_PATH', () => {
    let semente = 42;
    const r = () => {
      semente = (semente * 1103515245 + 12345) % 2 ** 31;
      return semente / 2 ** 31;
    };
    const pedacos = [
      '//',
      '\\',
      'http:',
      'https://x.example',
      '%2F%2F',
      '%5C',
      ' ',
      '\t',
      '%00',
      '..',
      'javascript:',
      '#',
      '?',
      '&',
      '=',
      'chat',
      'channels',
      'search',
      'admin',
      'api',
      '1',
      '-1',
      'é',
    ];
    const nomes = ['page', 'action', 'id', 'channel_id', 'user_id', 'query', 'tab'];
    for (let i = 0; i < 3000; i++) {
      const partes = ['m=chat'];
      for (let j = 0; j < 4; j++) {
        const nome = nomes[Math.floor(r() * nomes.length)]!;
        let valor = '';
        for (let k = 0; k < 3; k++) valor += pedacos[Math.floor(r() * pedacos.length)];
        partes.push(`${nome}=${valor}`);
      }
      const d = traduzir(partes.join('&'));
      if (d) {
        expect(d.caminho.startsWith('/app/')).toBe(true);
        expect(d.caminho).not.toMatch(/^\/\/|\\|\s|^[a-z]+:/i);
      }
    }
  });
});

describe('chat: pedidos do chat.js antigo (CH46)', () => {
  it('reconhece a API, as ações JSON dos canais, a busca rápida e o fetch do chat', () => {
    expect(pedidoDoChatJsAntigo('m=chat&page=api&action=getMessages&channel_id=1&after_id=5', {})).toBe(true);
    expect(pedidoDoChatJsAntigo('m=chat&page=api&action=heartbeat', {})).toBe(true);
    expect(pedidoDoChatJsAntigo('m=chat&page=channels&action=members&id=2', {})).toBe(true);
    expect(pedidoDoChatJsAntigo('m=chat&page=channels&action=addMember', {})).toBe(true);
    expect(pedidoDoChatJsAntigo('m=chat&page=search&action=api&query=x', {})).toBe(true);
    expect(
      pedidoDoChatJsAntigo('m=chat&page=chat&channel_id=3', { 'x-requested-with': 'XMLHttpRequest' }),
    ).toBe(true);
  });

  it('não confunde a navegação comum nem outro módulo', () => {
    expect(pedidoDoChatJsAntigo('m=chat&page=chat&channel_id=3', {})).toBe(false);
    expect(pedidoDoChatJsAntigo('m=chat&page=channels&action=browse', {})).toBe(false);
    expect(pedidoDoChatJsAntigo('m=documentos&page=api', { 'x-requested-with': 'XMLHttpRequest' })).toBe(
      false,
    );
  });
});
