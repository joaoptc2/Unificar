/**
 * Diferencial da seleção de layouts e das regras da Intranet que dependem do
 * banco: DocLayout::find/findOrDefault/active, intra_collect_layout_fields,
 * intra_cover_for e intra_layouts_editor_json, contra o PHP rodando sobre o
 * MESMO banco, montado pelo teste.
 *
 * Os layouts que já existem no banco são desativados durante o teste (e
 * restaurados no fim): findOrDefault depende do estado da tabela inteira.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray, like } from 'drizzle-orm';
import { intraLayouts } from '@unificar/db';
import { configDoEditor } from '@unificar/documentos';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { consultarPhp } from '../apoio/php';
import { acharLayout, layoutOuPadrao, layoutsAtivos } from '../../src/nucleo/documentos/layouts';
import { capaDo, coletarCamposLayout } from '../../src/modulos/intranet/regras';

const PREFIXO = 'dif-sel-';
let ambiente: AmbienteTeste;
let originais: { id: number; isDefault: boolean; active: boolean }[] = [];
const ids: Record<string, number> = {};

async function criar(nome: string, extra: Partial<typeof intraLayouts.$inferInsert> = {}) {
  const { db } = ambiente.deps.banco;
  const [r] = await db.insert(intraLayouts).values({ name: `${PREFIXO}${nome}`, ...extra });
  ids[nome] = r.insertId;
}

beforeAll(async () => {
  ambiente = await montarAmbiente();
  const { db } = ambiente.deps.banco;
  await db.delete(intraLayouts).where(like(intraLayouts.name, `${PREFIXO}%`));
  originais = await db
    .select({ id: intraLayouts.id, isDefault: intraLayouts.isDefault, active: intraLayouts.active })
    .from(intraLayouts);
  await db.update(intraLayouts).set({ isDefault: false, active: false });
});

afterAll(async () => {
  const { db } = ambiente.deps.banco;
  await db.delete(intraLayouts).where(like(intraLayouts.name, `${PREFIXO}%`));
  for (const o of originais) {
    await db
      .update(intraLayouts)
      .set({ isDefault: o.isDefault, active: o.active })
      .where(eq(intraLayouts.id, o.id));
  }
  await ambiente.encerrar();
});

/** Compara a escolha do porte com a do PHP para os ids pedidos. */
async function conferirSelecao(pedidos: (number | null)[]) {
  const { db } = ambiente.deps.banco;
  const php = consultarPhp<number | null>([
    ...pedidos.map((id) => ({ tipo: 'docFind', id })),
    ...pedidos.map((id) => ({ tipo: 'docFindOrDefault', id })),
  ]);
  const ts = [
    ...(await Promise.all(pedidos.map(async (id) => (await acharLayout(db, id))?.id ?? null))),
    ...(await Promise.all(pedidos.map(async (id) => (await layoutOuPadrao(db, id))?.id ?? null))),
  ];
  expect(ts).toEqual(php);
}

async function conferirAtivos() {
  const { db } = ambiente.deps.banco;
  const php = consultarPhp<number[]>([
    { tipo: 'docActive', kind: null },
    { tipo: 'docActive', kind: 'page' },
    { tipo: 'docActive', kind: 'cover' },
  ]);
  const ts = await Promise.all(
    [null, 'page', 'cover'].map(async (k) =>
      (await layoutsAtivos(db, k as 'page' | 'cover' | null)).map((l) => l.id),
    ),
  );
  expect(ts).toEqual(php);
}

describe('find, findOrDefault e active × PHP', () => {
  it('nenhum ativo: nada como padrão; o pedido volta mesmo inativo', async () => {
    await criar('inativo', { active: false, isDefault: true });
    await conferirSelecao([null, 0, ids.inativo!, 999999]);
    await conferirAtivos();
  });

  it('sem padrão: o primeiro ativo por id', async () => {
    await criar('Zeta', { kind: 'page' });
    await criar('alfa', { kind: 'cover' });
    await criar('Beta', { kind: 'both' });
    await conferirSelecao([null, ids.inativo!, 999999]);
    await conferirAtivos();
  });

  it('com padrão, e com dois padrões (consulta sem ORDER BY)', async () => {
    const { db } = ambiente.deps.banco;
    await db.update(intraLayouts).set({ isDefault: true }).where(eq(intraLayouts.id, ids.Beta!));
    await conferirSelecao([null, 999999]);
    await conferirAtivos();
    await db
      .update(intraLayouts)
      .set({ isDefault: true })
      .where(inArray(intraLayouts.id, [ids.alfa!, ids.Zeta!]));
    await conferirSelecao([null]);
    await conferirAtivos();
    await db
      .update(intraLayouts)
      .set({ isDefault: false })
      .where(inArray(intraLayouts.id, [ids.alfa!, ids.Zeta!]));
  });
});

describe('intra_collect_layout_fields × coletarCamposLayout', () => {
  it('layout, capa, fonte, tamanho e conteúdo da capa', async () => {
    await criar('restrito', {
      kind: 'page',
      fonts: '["Arial","Times New Roman"]',
      fontSizes: '["10pt","12pt"]',
    });
    const { db } = ambiente.deps.banco;
    const [dom] = consultarPhp<string>([{ tipo: 'htmlDom' }]);
    const casos: Record<string, string>[] = [
      {},
      { layout_id: '0' },
      { layout_id: String(ids.inativo) },
      { layout_id: '999999' },
      { layout_id: String(ids.alfa) }, // só capa, ativo: aceito (o kind não é conferido)
      { layout_id: String(ids.restrito), font_family: 'Arial', font_size: '12pt' },
      { layout_id: String(ids.restrito), font_family: 'Verdana', font_size: '14pt' },
      { layout_id: String(ids.restrito), font_family: ' Arial ', font_size: ' 10pt ' },
      { cover_layout_id: String(ids.Zeta), cover_html: '<p>x</p>' }, // capa de uso page → nenhuma
      { cover_layout_id: String(ids.inativo), cover_html: '<p>x</p>' },
      { cover_layout_id: String(ids.alfa), cover_html: '' },
      { cover_layout_id: String(ids.alfa), cover_html: '   ' },
      { cover_layout_id: String(ids.alfa), cover_html: '<p><br></p>' },
      {
        cover_layout_id: String(ids.alfa),
        cover_html: '<p><img src="data:image/png;base64,iVBORw0KGgo="></p>',
      },
      { cover_layout_id: String(ids.alfa), cover_html: '<p>&nbsp;</p>' },
      { cover_layout_id: String(ids.alfa), cover_html: '<h1>{{titulo}}</h1><script>x</script>' },
      { cover_layout_id: String(ids.Beta), cover_html: '<p>0</p>' },
    ];
    const php = consultarPhp<Record<string, unknown>>(casos.map((post) => ({ tipo: 'intraCollect', post })));
    const ts = await Promise.all(
      casos.map(async (p) => {
        const c = await coletarCamposLayout(db, {
          layoutId: Number.parseInt(p.layout_id ?? '0', 10) || null,
          capaLayoutId: Number.parseInt(p.cover_layout_id ?? '0', 10) || null,
          fonte: p.font_family,
          tamanho: p.font_size,
          capaHtml: p.cover_html,
        });
        return {
          layout_id: c.layoutId,
          cover_layout_id: c.capaLayoutId,
          font_family: c.fonte,
          font_size: c.tamanho,
          cover_html: c.capaHtml,
        };
      }),
    );
    // O libxml do PHP 8.3 serializa o NBSP como o caractere, o HTML5 como &nbsp;.
    const nbsp = (v: unknown): unknown =>
      dom === 'libxml' ? (JSON.parse(JSON.stringify(v).replace(/&nbsp;/g, ' ')) as unknown) : v;
    expect(nbsp(ts)).toEqual(php);
  });
});

describe('intra_cover_for × capaDo', () => {
  it('com e sem layout de capa, layout excluído, HTML em branco', async () => {
    const { db } = ambiente.deps.banco;
    const linhas: { cover_layout_id: number | null; cover_html: string | null }[] = [
      { cover_layout_id: null, cover_html: null },
      { cover_layout_id: null, cover_html: '  ' },
      { cover_layout_id: null, cover_html: ' <p>x</p> ' },
      { cover_layout_id: ids.alfa!, cover_html: null },
      { cover_layout_id: 999999, cover_html: '' },
      { cover_layout_id: 999999, cover_html: '<p>y</p>' },
      { cover_layout_id: 0, cover_html: '' },
    ];
    const php = consultarPhp<unknown>(linhas.map((row) => ({ tipo: 'intraCoverFor', row })));
    const ts = await Promise.all(
      linhas.map(async (r) => {
        const c = await capaDo(db, { coverLayoutId: r.cover_layout_id, coverHtml: r.cover_html });
        return c === null ? null : { layout: c.layout?.id ?? null, html: c.html };
      }),
    );
    expect(ts).toEqual(php);
  });
});

describe('intra_layouts_editor_json × montagem de LayoutNoEditor', () => {
  it.each([null, 'page', 'cover'])('active(%s)', async (kind) => {
    const { db } = ambiente.deps.banco;
    const [php] = consultarPhp<Record<string, unknown>>([{ tipo: 'intraEditorJson', kind }]);
    const ts: Record<string, unknown> = {};
    for (const l of await layoutsAtivos(db, kind as 'page' | 'cover' | null)) {
      const c = configDoEditor(l);
      ts[String(l.id)] = {
        fonts: c.fontes,
        sizes: c.tamanhos,
        defaultFont: c.fontePadrao,
        defaultSize: c.tamanhoPadrao,
        sheetWidth: c.larguraFolhaMm,
        marginLeft: c.margemEsquerdaMm,
        marginRight: c.margemDireitaMm,
        name: l.name,
        kind: l.kind,
      };
    }
    expect(ts).toEqual(php ?? {});
  });
});
