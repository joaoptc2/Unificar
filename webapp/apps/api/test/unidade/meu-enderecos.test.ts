/**
 * Endereços antigos do Meu espaço no tradutor do núcleo
 * (docs/porte-meu-espaco.md §3.4, MS14, DMS13): com as telas (etapa Web, o
 * módulo registrado sem `semTelas`), cada endereço do roteador do PHP vai à
 * tela certa — e nenhum, nem os sorteados com barras, esquemas e caracteres
 * de controle, sai do domínio ou do BASE_PATH. A Administração › Assistente
 * (m=admin&a=assistente) segue a mesma regra. A marca `semTelas` do núcleo
 * continua valendo (a cópia marcada não tem destino nenhum).
 */
import { describe, expect, it } from 'vitest';
import { MODULOS } from '../../src/modulos';
import { destinoDoLink, traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { escolher, sorteador } from '../apoio/nucleo';

const SEM_TELAS = {
  basePath: '/app',
  modulos: MODULOS.map((m) => (m.slug === 'meu' ? { ...m, semTelas: true } : m)),
};
const COM_TELAS = { basePath: '/app', modulos: MODULOS };
const traduzir = (q: string) => traduzirEnderecoAntigo(q, COM_TELAS);

describe('Meu espaço: o módulo tem telas no app (núcleo: semTelas desligado)', () => {
  it('registrado sem semTelas', () => {
    expect(MODULOS.find((m) => m.slug === 'meu')?.semTelas).toBeFalsy();
  });

  it('a cópia marcada semTelas: nenhum endereço do Meu espaço nem a Administração › Assistente tem destino', () => {
    for (const q of ['m=meu', 'm=meu&page=agenda', 'm=meu&page=email', 'm=admin&a=assistente']) {
      expect(traduzirEnderecoAntigo(q, SEM_TELAS), q).toBeNull();
    }
    expect(
      destinoDoLink('index.php?m=meu&page=solicitacoes&ver=3', {
        ...SEM_TELAS,
        appUrl: 'https://portal.example.com',
      }),
    ).toBeNull();
  });
});

describe('Meu espaço com telas: endereços antigos → telas do app', () => {
  const CASOS: [string, string | null][] = [
    ['m=meu', '/app/meu'],
    ['m=meu&page=hoje', '/app/meu'],
    ['m=meu&page=HOJE', '/app/meu'],
    ['m=meu&page=agenda', '/app/meu/agenda'],
    ['m=meu&page=agenda&vista=semana&ref=2026-12-16', '/app/meu/agenda?vista=semana&ref=2026-12-16'],
    ['m=meu&page=agenda&vista=decada&ref=amanha&editar=7', '/app/meu/agenda?editar=7'],
    ['m=meu&page=agenda&semana=2026-12-14', '/app/meu/agenda?semana=2026-12-14'],
    // O "+" do dia na vista do mês (agenda.php:363-364): o formulário abre no dia pedido.
    [
      'm=meu&page=agenda&vista=mes&ref=2026-12-01&dia=2026-12-15',
      '/app/meu/agenda?vista=mes&ref=2026-12-01&dia=2026-12-15',
    ],
    ['m=meu&page=agenda&dia=amanha', '/app/meu/agenda'],
    ['m=meu&page=tarefas&editar=12abc', '/app/meu/tarefas?editar=12'],
    ['m=meu&page=notas&arquivadas=1&editar=0', '/app/meu/notas?arquivadas=1'],
    ['m=meu&page=notas&arquivadas=0', '/app/meu/notas'],
    [
      'm=meu&page=solicitacoes&aba=enviadas&todas=1&ver=5',
      '/app/meu/solicitacoes?aba=enviadas&todas=1&ver=5',
    ],
    ['m=meu&page=solicitacoes&nova&q=ana%20paula', '/app/meu/solicitacoes?nova=1&q=ana%20paula'],
    ['m=meu&page=solicitacoes&aba=outra', '/app/meu/solicitacoes'],
    ['m=meu&page=formularios&novo', '/app/meu/formularios?novo=1'],
    ['m=meu&page=formularios&editar=4', '/app/meu/formularios?editar=4'],
    ['m=meu&page=formulario&id=9', '/app/meu/formularios/9/responder'],
    ['m=meu&page=formulario', null],
    ['m=meu&page=email&config', '/app/meu/email?config=1'],
    ['m=meu&page=email&ver=33', '/app/meu/email?ver=33'],
    ['m=meu&page=assistente&funcao=resumir', '/app/meu/assistente?funcao=resumir'],
    ['m=meu&page=assistente&funcao=hackear', '/app/meu/assistente'],
    ['m=meu&page=outra', null],
    ['m=meu&page[]=agenda', null],
    ['m=admin&a=module&slug=meu', null],
    ['m=admin&a=assistente', '/app/admin/assistente'],
    ['m=admin&a=ASSISTENTE', '/app/admin/assistente'],
  ];
  for (const [q, esperado] of CASOS) {
    it(q, () => {
      const d = traduzir(q);
      expect(d?.caminho ?? null).toBe(esperado);
    });
  }

  it('o "K" do Kelvin e o "İ" não viram letras ASCII na página (strtolower do PHP)', () => {
    expect(traduzir('m=meu&page=a%E2%84%AAenda')).toBeNull();
  });

  it('nenhum destino sorteado sai do domínio ou do BASE_PATH', () => {
    const r = sorteador(8_2026);
    const pedacos = [
      'agenda',
      'notas',
      'formulario',
      '//',
      '/',
      '\\',
      'http:',
      'javascript:',
      '%0d%0a',
      '%00',
      '..',
      '?',
      '#',
      '&id=',
      '&ref=',
      '&q=',
      'x',
      '9',
      '2026-12-16',
      '@evil.example',
    ];
    for (let i = 0; i < 2000; i++) {
      const q = `m=meu&page=${escolher(r, pedacos)}${Array.from({ length: 4 }, () => escolher(r, pedacos)).join('')}`;
      const d = traduzir(q);
      if (d === null) continue;
      expect(d.caminho.startsWith('/app/meu'), q).toBe(true);
      expect(d.caminho, q).not.toMatch(/^\/\/|[\s\\]|:\/\//);
    }
  });
});
