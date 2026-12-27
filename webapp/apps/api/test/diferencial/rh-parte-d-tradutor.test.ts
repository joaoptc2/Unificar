/**
 * Endereços antigos do RH, parte (d) (docs/porte-rh-parte-d.md §3.3, RHD6,
 * RHD50): cada padrão do index.php?m=rh desta parte vai para a tela
 * equivalente; os links que os avisos gravam (os do PHP e os do app, que são
 * os mesmos) abrem a tela certa pelo sino; o termo da busca não vai para a
 * URL; e o tradutor NUNCA leva para fora do domínio, nem com entradas
 * sorteadas.
 */
import { describe, expect, it } from 'vitest';
import { RH } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { destinoDoLink, traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { escolher, sorteador } from '../apoio/nucleo';

const OPCOES = { basePath: '/app', modulos: MODULOS };
const DO_LINK = { ...OPCOES, appUrl: 'https://portal.exemplo.test' };
const t = (q: string) => traduzirEnderecoAntigo(q, OPCOES);

describe('endereços antigos do RH (parte d)', () => {
  const casos: [string, string, boolean][] = [
    ['m=rh&page=my', '/app/rh/minha-area', true],
    ['m=rh&page=my&tab=brindes', '/app/rh/minha-area#brindes', true],
    ['m=rh&page=my&tab=solicitacoes', '/app/rh/minha-area#solicitacoes', true],
    // C/MyController.php:56: preg_replace('/[^a-z]/', '', tab) — maiúsculas somem.
    ['m=rh&page=my&tab=BRINDES', '/app/rh/minha-area', true],
    ['m=rh&page=my&tab=bri-ndes', '/app/rh/minha-area#brindes', true],
    ['m=rh&page=my&tab=xyz', '/app/rh/minha-area', true],
    // As abas da parte (c), desde a junção da etapa 6d (§12.2).
    ['m=rh&page=my&tab=comunicados', '/app/rh/minha-area#comunicados', true],
    ['m=rh&page=my&tab=pesquisas', '/app/rh/minha-area#pesquisas', true],
    ['m=rh&page=my&tab=denuncias', '/app/rh/minha-area#denuncias', true],
    // As leituras do portal são da parte (c) (chamada antes): a tela de leitura.
    ['m=rh&page=my&action=announcement&id=3', '/app/rh/comunicados/3/ler', true],
    ['m=rh&page=my&action=survey&id=3', '/app/rh/pesquisas/3/responder', true],
    // Sem id válido: a aba para onde o PHP mandava com "indisponível"
    // (C/MyController.php:68-70, 85-87).
    ['m=rh&page=my&action=announcement', '/app/rh/minha-area#comunicados', false],
    ['m=rh&page=my&action=announcement&id=0', '/app/rh/minha-area#comunicados', false],
    ['m=rh&page=my&action=survey&id=abc', '/app/rh/minha-area#pesquisas', false],
    ['m=rh&page=requests', '/app/rh/solicitacoes', true],
    ['m=rh&page=requests&status=pendente', '/app/rh/solicitacoes?status=pendente', true],
    [
      'm=rh&page=requests&status=pendente&type=ferias',
      '/app/rh/solicitacoes?status=pendente&tipo=ferias',
      true,
    ],
    ['m=rh&page=requests&status=xyz&type=declaracao', '/app/rh/solicitacoes?tipo=declaracao', false],
    ['m=rh&page=requests&action=respond', '/app/rh/solicitacoes', false],
    ['m=rh&page=rewards', '/app/rh/brindes', true],
    ['m=rh&page=rewards&status=pendente', '/app/rh/brindes?status=pendente', true],
    ['m=rh&page=rewards&status=lixo', '/app/rh/brindes', false],
    ['m=rh&page=rewards&action=create', '/app/rh/brindes/novo', true],
    ['m=rh&page=rewards&action=edit&id=4', '/app/rh/brindes/4/editar', true],
    ['m=rh&page=rewards&action=edit&id=R%24+4', '/app/rh/brindes/4/editar', true],
    ['m=rh&page=rewards&action=edit', '/app/rh/brindes', false],
    ['m=rh&page=rewards&action=redeem', '/app/rh/brindes', false],
    ['m=rh&page=dashboard', '/app/rh/painel', true],
    ['m=rh&page=search', '/app/rh', false],
    ['m=rh&page=notifications', '/app/notificacoes', false],
    ['m=rh&page=notifications&action=read&id=9', '/app/notificacoes', false],
  ];
  for (const [q, caminho, exato] of casos) {
    it(q, () => {
      expect(t(q)).toEqual({ caminho, exato });
    });
  }

  it('o termo da busca não vai para a URL do app (XR309)', () => {
    const d = t('m=rh&page=search&action=q&q=Fulano+000.000.001-91');
    expect(d).toEqual({ caminho: '/app/rh', exato: false });
  });

  it('os links gravados nos avisos (PHP e app) abrem a tela certa pelo sino', () => {
    const L = RH.LINKS_AVISOS_RH_D;
    const esperado: Record<string, string> = {
      [L.solicitacoesPendentes]: '/app/rh/solicitacoes?status=pendente',
      [L.minhasSolicitacoes]: '/app/rh/minha-area#solicitacoes',
      [L.resgatesPendentes]: '/app/rh/brindes?status=pendente',
      [L.meusBrindes]: '/app/rh/minha-area#brindes',
      'index.php?m=rh&page=my#ferias': '/app/rh/minha-area#ferias',
      'index.php?m=rh&page=my#comunicados': '/app/rh/minha-area#comunicados',
      'index.php?m=rh&page=my#pesquisas': '/app/rh/minha-area#pesquisas',
      'index.php?m=rh&page=my#denuncias': '/app/rh/minha-area#denuncias',
      'index.php?m=rh&page=my&action=announcement&id=7': '/app/rh/comunicados/7/ler',
      'index.php?m=rh&page=my&action=survey&id=7': '/app/rh/pesquisas/7/responder',
    };
    for (const [link, caminho] of Object.entries(esperado)) {
      expect(destinoDoLink(link, DO_LINK)?.caminho, link).toBe(caminho);
    }
  });

  it('nunca devolve endereço para fora do domínio, nem com entradas sorteadas', () => {
    const r = sorteador(6404);
    const pedacos = [
      'm=rh&',
      'page=my&',
      'page=requests&',
      'page=rewards&',
      'page=dashboard&',
      'page=search&',
      'page=notifications&',
      'tab=',
      'action=edit&',
      'action=create&',
      'action=announcement&',
      'action=survey&',
      'tab=denuncias&',
      'status=',
      'type=',
      'id=',
      'q=',
      '//',
      '%2F%2F',
      '\\',
      '%5C',
      'http://x/',
      'javascript:',
      '\r\n',
      '%0D%0A',
      ' ',
      '..',
      '@',
      '#',
      '#//x',
      '?',
      '9',
      'brindes',
      'pendente',
    ];
    for (let i = 0; i < 4000; i++) {
      const e = Array.from({ length: 2 + Math.floor(r() * 8) }, () => escolher(r, pedacos)).join('');
      for (const d of [t(e), destinoDoLink(`index.php?${e}`, DO_LINK)]) {
        if (d === null) continue;
        expect(d.caminho.startsWith('/app/'), e).toBe(true);
        expect(d.caminho, e).not.toMatch(/^\/\/|\\|\s|^[a-z]+:|\/\//i);
        expect(new URL(d.caminho, 'https://portal.exemplo.test').origin).toBe('https://portal.exemplo.test');
      }
    }
  });
});
