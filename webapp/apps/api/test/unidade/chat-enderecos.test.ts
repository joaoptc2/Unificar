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

/** O chat com as telas (docs/porte-chat.md §13): o módulo registrado, sem `semTelas`. */
const OPCOES = { basePath: '/app', modulos: MODULOS };
const traduzir = (q: string) => traduzirEnderecoAntigo(q, OPCOES);

describe('chat: o módulo tem telas no app (núcleo: semTelas desligado)', () => {
  it('o tradutor leva os endereços do chat às telas, e os links gravados também', () => {
    expect(MODULOS.find((m) => m.slug === 'chat')?.semTelas).toBeFalsy();
    expect(traduzirEnderecoAntigo('m=chat', OPCOES)).not.toBeNull();
    expect(
      destinoDoLink('index.php?m=chat&page=chat&channel_id=9#msg-120', {
        ...OPCOES,
        appUrl: 'https://portal.example.com',
      }),
    ).not.toBeNull();
    // os outros módulos seguem traduzidos
    expect(traduzirEnderecoAntigo('m=intranet', OPCOES)).not.toBeNull();
  });
});

describe('chat: endereços antigos → telas do app', () => {
  const CASOS: [string, string | null, boolean?][] = [
    ['m=chat', '/app/chat'],
    ['m=chat&page=chat', '/app/chat'],
    // fid1-02 (XC35): o formato da lista não entra no canal público (entrar=0)
    ['m=chat&page=chat&channel_id=12', '/app/chat/canal/12?entrar=0'],
    ['m=chat&page=chat&channel_id=12abc', '/app/chat/canal/12?entrar=0'],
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
    // o perfil é do núcleo (index.php:39-41 → m=auth&a=profile): a tela de perfil da etapa 3
    ['m=chat&page=profile', '/app/perfil', true],
    ['m=chat&page=Chat', null],
    ['m=chat&page=canal&id=1', null],
    ['m=chat&page[]=chat', '/app/chat'],
    // fid1-03: a ação é o nome do método do controller — sem diferença de caixa
    ['m=chat&page=chat&action=CHANNEL&id=7', '/app/chat/canal/7'],
    ['m=chat&page=chat&action=Channel&id=7', '/app/chat/canal/7'],
    ['m=chat&page=channels&action=Browse', '/app/chat/canais'],
    ['m=chat&page=channels&action=CREATE', '/app/chat/canais/novo'],
    ['m=chat&page=channels&action=EDIT&id=3', '/app/chat/canal/3/editar'],
    ['m=chat&page=channels&action=Settings&id=3', '/app/chat/canal/3/configuracoes'],
    ['m=chat&page=channels&action=Direct&user_id=44', '/app/chat/direta/44'],
    ['m=chat&page=channels&action=MEMBERS&id=3', null],
    ['m=chat&page=search&action=API&query=x', null],
    // ... e a ação que o controller não tem vira index()
    ['m=chat&page=channels&action=naoExiste', '/app/chat/canais'],
    ['m=chat&page=channels&action=__construct', '/app/chat/canais'],
    ['m=chat&page=chat&action=naoExiste&channel_id=5', '/app/chat/canal/5?entrar=0'],
    ['m=chat&page=chat&action=naoExiste&id=5', '/app/chat'],
    ['m=chat&page=search&action=xyz&query=a', '/app/chat/busca?q=a'],
    // o page continua com a caixa exata (a lista de rotas do PHP é um array)
    ['m=chat&page=CHANNELS', null],
    // a aba do admin do chat também (in_array estrito)
    ['m=chat&page=admin&action=Emojis', '/app/admin/chat'],
  ];
  for (const [q, destino, exato] of CASOS) {
    it(`${q} → ${destino ?? 'nenhum'}`, () => {
      const d = traduzir(q);
      expect(d?.caminho ?? null).toBe(destino);
      if (d && exato !== undefined) expect(d.exato).toBe(exato);
    });
  }

  it('links gravados nas notificações do chat abrem o canal na mensagem (#msg-N, núcleo: P1)', () => {
    const DO_LINK = { ...OPCOES, appUrl: 'https://portal.example.com' };
    const casos: [string, string | null][] = [
      // menção e resposta na thread (ApiController.php:144 e :790): a tela destaca a mensagem
      ['index.php?m=chat&page=chat&channel_id=9#msg-120', '/app/chat/canal/9?entrar=0#msg-120'],
      [
        'https://portal.example.com/index.php?m=chat&page=chat&channel_id=9#msg-7',
        '/app/chat/canal/9?entrar=0#msg-7',
      ],
      ['index.php?m=chat&page=chat&action=channel&id=4#msg-3', '/app/chat/canal/4#msg-3'],
      // conversa direta e "adicionou você ao canal": sem fragmento
      ['index.php?m=chat&page=chat&channel_id=9', '/app/chat/canal/9?entrar=0'],
      // fragmento que a tela não entende, vazio ou fora do formato: fica de fora
      ['index.php?m=chat&page=chat&channel_id=9#', '/app/chat/canal/9?entrar=0'],
      ['index.php?m=chat&page=chat&channel_id=9#msg-0', '/app/chat/canal/9?entrar=0'],
      ['index.php?m=chat&page=chat&channel_id=9#msg-12345678901', '/app/chat/canal/9?entrar=0'],
      ['index.php?m=chat&page=chat&channel_id=9#topo', '/app/chat/canal/9?entrar=0'],
      ['index.php?m=chat&page=chat&channel_id=9#msg-1%22%3E', '/app/chat/canal/9?entrar=0'],
      ['index.php?m=chat&page=chat&channel_id=9#msg-1#msg-2', '/app/chat/canal/9?entrar=0'],
      ['index.php?m=chat&page=chat&channel_id=9#//atacante.test', '/app/chat/canal/9?entrar=0'],
      // sem canal: a lista do chat, sem fragmento
      ['index.php?m=chat&page=chat#msg-5', '/app/chat'],
      // espaço ou barra invertida no link inteiro: nenhum destino (regra do núcleo)
      ['index.php?m=chat&page=chat&channel_id=9#msg 5', null],
      ['index.php?m=chat&page=chat&channel_id=9#\\msg-5', null],
      // o fragmento dos outros módulos continua descartado
      ['index.php?m=intranet#msg-5', '/app/intranet/documentos'],
    ];
    for (const [link, caminho] of casos) {
      expect(destinoDoLink(link, DO_LINK)?.caminho ?? null, link).toBe(caminho);
    }
  });

  it('núcleo: um mapa de módulo que devolva fragmento fora do formato seguro não o leva ao caminho', () => {
    const errado = {
      slug: 'chat',
      enderecosAntigos: () => ({ caminho: '/chat', exato: true, fragmento: 'x"><img src=y>' }),
    } as unknown as (typeof MODULOS)[number];
    expect(
      traduzirEnderecoAntigo('m=chat', { basePath: '/app', modulos: [errado] }, 'qualquer')?.caminho,
    ).toBe('/app/chat');
    const longo = {
      slug: 'chat',
      enderecosAntigos: () => ({ caminho: '/chat', exato: true, fragmento: 'a'.repeat(65) }),
    } as unknown as (typeof MODULOS)[number];
    expect(traduzirEnderecoAntigo('m=chat', { basePath: '/app', modulos: [longo] })?.caminho).toBe(
      '/app/chat',
    );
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
