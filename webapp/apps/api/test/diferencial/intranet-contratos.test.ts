/**
 * Diferenciais dos contratos da Intranet (@unificar/shared/intranet): os
 * catálogos copiados de Core\DocLayout e a leitura de campos de formulário
 * com a semântica do PHP ((int) e !empty()), conferidos contra o PHP de
 * verdade. O porte do motor (sanitização, renderização) tem os seus
 * diferenciais próprios — plano em docs/piloto-intranet.md, §6.
 */
import { describe, expect, it } from 'vitest';
import {
  FONTES_PADRAO,
  TAMANHOS_FONTE_PADRAO,
  TAMANHOS_PAGINA,
  TamanhoPagina,
  VersaoPedida,
  inteiroPhp,
  marcadoPhp,
} from '@unificar/shared';
import { consultarPhp } from '../apoio/php';

interface CatalogosPhp {
  pageSizes: Record<string, { label: string; w: number; h: number }>;
  defaultFonts: string[];
  defaultSizes: string[];
}

describe('catálogos do DocLayout × Core\\DocLayout', () => {
  const [php] = consultarPhp<CatalogosPhp>([{ tipo: 'docCatalogos' }]);

  it('tamanhos de página: mesmas chaves, na mesma ordem, rótulos e medidas', () => {
    const ts = Object.fromEntries(
      Object.entries(TAMANHOS_PAGINA).map(([k, t]) => [k, { label: t.rotulo, w: t.largura, h: t.altura }]),
    );
    expect(ts).toEqual(php!.pageSizes);
    expect(Object.keys(TAMANHOS_PAGINA)).toEqual(Object.keys(php!.pageSizes));
    expect(TamanhoPagina.options).toEqual(Object.keys(php!.pageSizes));
  });

  it('fontes e tamanhos padrão', () => {
    expect([...FONTES_PADRAO]).toEqual(php!.defaultFonts);
    expect([...TAMANHOS_FONTE_PADRAO]).toEqual(php!.defaultSizes);
  });
});

describe('campos de formulário com a semântica do PHP', () => {
  const valores = [
    '',
    '0',
    '00',
    '1',
    '20',
    ' 15',
    '\t7',
    '12abc',
    'abc',
    '-5',
    '+8',
    '1e2',
    '1.9',
    '-1.9',
    '.5',
    '0x1A',
    '1 2',
    '  ',
    '60',
    '61',
    '99999',
    'false',
    'on',
    '١٢',
  ];

  it('inteiroPhp() = (int) do PHP', () => {
    const [php] = consultarPhp<number[]>([{ tipo: 'intPhp', valores }]);
    expect(valores.map((v) => inteiroPhp(v))).toEqual(php);
    expect(inteiroPhp(undefined)).toBe(0);
  });

  it("VersaoPedida (o v da visualização) = (int) $_GET['v'] do PHP (fid-06)", () => {
    const vs = ['1', '1.5', '1abc', '0x1', ' 1', '1e0', 'lixo', '', '-2', '2'];
    const [php] = consultarPhp<number[]>([{ tipo: 'intPhp', valores: vs }]);
    expect(vs.map((v) => VersaoPedida.parse(v))).toEqual(php);
    expect(php).toEqual([1, 1, 1, 0, 1, 1, 0, 0, -2, 2]);
    expect(VersaoPedida.parse(undefined)).toBe(0);
    expect(VersaoPedida.parse(['1', '2'])).toBe(2); // repetido: o último, como no $_GET
  });

  it('marcadoPhp() = !empty() do PHP', () => {
    const [php] = consultarPhp<boolean[]>([{ tipo: 'emptyPhp', valores }]);
    expect(valores.map((v) => marcadoPhp(v))).toEqual(php);
    expect(marcadoPhp(undefined)).toBe(false);
  });
});
