/**
 * Testes do motor de documentos sem o PHP: propriedades que valem por
 * construção (idempotência, nonce, segurança do CSS do layout, strtr) e os
 * casos de borda que a especificação fixa. A comparação com o PHP rodando de
 * verdade fica em apps/api/test/diferencial (documentos-*.test.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  configDoEditor,
  cssDoLayoutSeraFiltrado,
  dimensoes,
  escaparHtml,
  fontesDo,
  renderizarPapel,
  sanitizarCssDoLayout,
  sanitizarHtml,
  slugFonte,
  slugTamanho,
  strtrPhp,
  substituirVariaveis,
  tamanhosDo,
  type AmbientePapel,
  type LayoutDocumento,
} from '../src';

const LAYOUT: LayoutDocumento = {
  pageSize: 'A4',
  orientation: 'portrait',
  marginTop: 20,
  marginRight: 15,
  marginBottom: 20,
  marginLeft: 15,
  headerHtml: '<p>{{titulo}}</p>',
  headerHeight: 15,
  footerHtml: '<p>v{{versao}}</p>',
  footerHeight: 0,
};

const AMB: AmbientePapel = {
  org: 'Hospital de Teste',
  hoje: '07/12/2026',
  urlDe: (c) => `/${c}`,
  paleta: { primary: '#0d5c8f', on_primary: '#ffffff', text: '#212529', font: 'Arial, sans-serif' },
};

describe('sanitizador de HTML', () => {
  it('remove script, manipuladores e javascript:, mantém o HTML do editor', () => {
    expect(sanitizarHtml('<p onclick="x">a<script>b</script></p><a href="javascript:x">c</a>')).toBe(
      '<p>a</p><a href="#">c</a>', // o filtro rápido troca javascript: por # (R81)
    );
    const quill =
      '<ol><li data-list="ordered" class="ql-indent-1"><span class="ql-ui" contenteditable="false"></span>um</li></ol>';
    // contenteditable não está na lista: sai; o resto fica
    expect(sanitizarHtml(quill)).toBe(
      '<ol><li data-list="ordered" class="ql-indent-1"><span class="ql-ui"></span>um</li></ol>',
    );
  });

  it('é idempotente no HTML bem formado', () => {
    for (const h of [
      '<p>a <strong>b</strong></p>',
      '<table><tbody><tr><td colspan="2" style="color: red">x</td></tr></tbody></table>',
      '<p><img src="data:image/png;base64,iVBOR"></p>',
      '<a href="https://x/" target="_top">l</a>',
    ]) {
      const y = sanitizarHtml(h);
      expect(sanitizarHtml(y)).toBe(y);
    }
  });

  it('vazio ou só espaços → ""', () => {
    expect(sanitizarHtml('')).toBe('');
    expect(sanitizarHtml(' \n\t ')).toBe('');
  });
});

describe('CSS adicional do layout (D3)', () => {
  it('nunca deixa sair </style>, @import, expression( nem url() externa', () => {
    for (const css of [
      '</style><script>alert(1)</script>',
      '@import url(http://x/a.css);',
      'p { width: expression(alert(1)) }',
      'body { background: url(http://x/y.png) }',
      'body { background: url("//x/y.png") }',
      'p{} @\\69mport "x";',
    ]) {
      const y = sanitizarCssDoLayout(css).toLowerCase();
      expect(y).not.toContain('</style');
      expect(y).not.toContain('@import');
      expect(y).not.toContain('expression(');
      expect(y).not.toMatch(/url\(\s*['"]?(https?:)?\/\//);
      expect(cssDoLayoutSeraFiltrado(css)).toBe(true);
    }
  });

  it('CSS legítimo passa como está, inclusive o combinador ">"', () => {
    const css = '.doc-content > p + p { margin-top: 2mm; } @media print { h1 { color: #000; } }';
    expect(sanitizarCssDoLayout(css)).toBe(css);
    expect(cssDoLayoutSeraFiltrado(css)).toBe(false);
  });
});

describe('papel', () => {
  it('nonce em todo <style> e <script>; sem nonce, nenhum atributo', () => {
    const o = { titulo: 'T', layout: LAYOUT, conteudoHtml: '<p>x</p>' };
    const sem = renderizarPapel(o, AMB);
    const com = renderizarPapel(o, { ...AMB, nonce: 'abc123' });
    expect(sem).not.toContain('nonce=');
    expect(com.match(/<(style|script)\b/g)!.length).toBe(
      com.match(/<(style|script) nonce="abc123">/g)!.length,
    );
    expect(com.replace(/ nonce="abc123"/g, '')).toBe(sem);
  });

  it('o título vai escapado e a CSP do PDF entra logo após o charset', () => {
    const html = renderizarPapel(
      { titulo: '<b>"x"</b>', layout: LAYOUT, conteudoHtml: '' },
      { ...AMB, cspMeta: "default-src 'none'" },
    );
    expect(html).toContain('<title>&lt;b&gt;&quot;x&quot;&lt;/b&gt;</title>');
    expect(html).toMatch(
      /<meta charset="UTF-8">\s*<meta http-equiv="Content-Security-Policy" content="default-src &#039;none&#039;">/,
    );
  });

  it('variável num atributo do layout não vira href "javascript:" nem style fora da regra (seg-06, D24)', () => {
    const layout = {
      ...LAYOUT,
      headerHtml: '<p><a href="{{titulo}}">abrir</a> <span style="{{autor}}">{{org}}</span></p>',
      footerHtml:
        '<p><img src="{{autor}}" alt="{{titulo}}"> <a class="{{titulo}}" href="/x">v{{versao}}</a></p>',
      coverHtml: '<h1><a href="{{titulo}}">{{titulo}}</a></h1>',
    };
    const ataque = renderizarPapel(
      {
        titulo: 'T',
        layout,
        conteudoHtml: '',
        capa: { layout, html: '' },
        meta: { title: 'javascript:alert(document.domain)//', author: 'background:url(//terceiro/x)' },
      },
      AMB,
    );
    expect(ataque).not.toMatch(/href="javascript:/i);
    expect(ataque).not.toMatch(/src="background/);
    expect(ataque).not.toContain('url(//terceiro');
    // o texto do título continua no papel (só o atributo sai)
    expect(ataque).toContain('>javascript:alert(document.domain)//</a>');

    // capa do documento (escrita por quem cria o documento) com a variável no href
    const capaDoc = renderizarPapel(
      {
        titulo: 'T',
        layout: LAYOUT,
        conteudoHtml: '',
        capa: { layout: null, html: '<p><a href="{{titulo}}">x</a></p>' },
        meta: { title: ' JaVaScRiPt:alert(1)' },
      },
      AMB,
    );
    expect(capaDoc).not.toMatch(/href="\s*javascript:/i);

    // valores comuns: a saída é a de sempre (a mesma do PHP), byte a byte
    const meta = { title: "Relatório d'água & cia", author: 'Ana Souza' };
    const comum = renderizarPapel(
      { titulo: 'T', layout, conteudoHtml: '', capa: { layout, html: '' }, meta },
      AMB,
    );
    const esperado = substituirVariaveis(sanitizarHtml(layout.headerHtml), layout, meta, AMB);
    expect(esperado).toContain('href="Relatório d&#039;água &amp; cia"');
    expect(comum).toContain(esperado);
    expect(comum).toContain(
      '<h1><a href="Relatório d&#039;água &amp; cia">Relatório d&#039;água &amp; cia</a></h1>',
    );
  });

  it('nome de fonte malicioso não fecha o <style> (D4)', () => {
    const html = renderizarPapel(
      {
        titulo: 'T',
        layout: { ...LAYOUT, fonts: '["a\'}</style><script>alert(1)</script>"]' },
        conteudoHtml: '',
      },
      AMB,
    );
    expect(html).not.toContain('</style><script>alert(1)');
  });
});

describe('catálogos e contas', () => {
  it('dimensões, paisagem e tamanho desconhecido', () => {
    expect(dimensoes('A4', 'portrait')).toEqual([210, 297]);
    expect(dimensoes('Oficio', 'landscape')).toEqual([330, 216]);
    expect(dimensoes('B5', 'portrait')).toEqual([210, 297]);
  });

  it('tamanho com nome do protótipo cai no A4, como o DocLayout::dims() (fid-01)', () => {
    for (const t of ['toString', 'valueOf', '__proto__', 'isPrototypeOf', 'constructor', 'hasOwnProperty']) {
      expect(dimensoes(t, 'portrait')).toEqual([210, 297]);
      expect(dimensoes(t, 'landscape')).toEqual([297, 210]);
    }
    const html = renderizarPapel(
      { titulo: 'T', layout: { ...LAYOUT, pageSize: 'toString' }, conteudoHtml: '' },
      AMB,
    );
    expect(html).toContain('@page { size: 210mm 297mm; margin: 0; }');
    expect(html).not.toContain('undefined');
    expect(configDoEditor({ ...LAYOUT, pageSize: '__proto__' }).larguraFolhaMm).toBe(210);
  });

  it('fontes e tamanhos: JSON, CSV e padrões', () => {
    expect(fontesDo({ ...LAYOUT, fonts: '["Arial"," ","Times New Roman"]' })).toEqual([
      'Arial',
      'Times New Roman',
    ]);
    expect(fontesDo({ ...LAYOUT, fonts: 'Arial, Verdana' })).toEqual(['Arial', 'Verdana']);
    expect(fontesDo(null)).toContain('Calibri');
    expect(tamanhosDo({ ...LAYOUT, fontSizes: '[]' })).toContain('12pt');
  });

  it('slugs e configuração do editor', () => {
    expect(slugFonte('Times New Roman')).toBe('times-new-roman');
    expect(slugTamanho('10.5pt')).toBe('10-5pt');
    expect(configDoEditor(null)).toMatchObject({
      larguraFolhaMm: 210,
      margemEsquerdaMm: 15,
      margemDireitaMm: 15,
    });
  });

  it('escaparHtml e strtr do PHP (substituição única, chave mais longa primeiro)', () => {
    expect(escaparHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#039;');
    expect(strtrPhp('{{a}}{{ab}}', { '{{a}}': '{{ab}}', '{{ab}}': 'X' })).toBe('{{ab}}X');
    expect(
      substituirVariaveis(
        '{{titulo}} {{autor}} {{nada}}',
        {},
        { title: '{{autor}}', author: 'Ana <b>' },
        AMB,
      ),
    ).toBe('{{autor}} Ana &lt;b&gt; {{nada}}');
  });
});
