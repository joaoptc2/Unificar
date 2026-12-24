/**
 * Diferenciais das regras dos Documentos (parte 1) — docs/porte-documentos.md,
 * §7: o código do módulo PHP de verdade (test/diferencial/php/documentos.php)
 * contra o porte, sobre o mesmo banco e as mesmas pessoas:
 *
 *  - clean(), sanitize_int() (direto e pelo input()), extensão e basename;
 *  - validade (X5): no domínio aceito pelo porte ('AAAA-M-D' de calendário
 *    real), o mesmo dia do PHP; fora dele o porte recusa (as divergências
 *    ficam listadas num teste próprio);
 *  - Core\Datas::somarMeses e days_until;
 *  - coleta + validação do formulário, sorteadas com semente fixa (pessoas
 *    com e sem documents.approve, setores dentro e fora do escopo, inativo,
 *    excluído, de outra unidade, layouts ativo/inativo/capa) — no cadastro e
 *    na edição, com o "houve versão nova?" e o diff do histórico;
 *  - listas (filtros, busca, categoria, status, foco, paginação), escopo,
 *    setores oferecidos e categorias das listas;
 *  - CSV byte a byte (fputcsv);
 *  - validate_upload e o MIME real sobre um corpus gerado na hora (inclusive
 *    arquivos acima dos 7 MiB que o detector examina);
 *  - o menu lateral com o link "Configurações do módulo".
 * Dados fictícios; os arquivos do corpus ficam numa pasta temporária.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { eq, inArray, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { docDocuments, docHospitals, docSectors, intraLayouts } from '@unificar/db';
import { Documentos } from '@unificar/shared';
import { dataBr } from '../../src/nucleo/documentos/pagina';
import { menuDosDocumentos } from '../../src/modulos/documentos/modulo';
import { basenamePhp, extensaoComoOPhp, validarArquivo } from '../../src/modulos/documentos/arquivos';
import {
  categoriasDaLista,
  contarDocumentos,
  listarDocumentos,
  type FiltroLista,
} from '../../src/modulos/documentos/consultas';
import { arquivoCsv } from '../../src/modulos/documentos/csv';
import { escopoDe, setorPermitido, setoresOferecidos } from '../../src/modulos/documentos/escopo';
import {
  ajustarParaEdicao,
  coletarFormulario,
  inteiroValidado,
  limparPhp,
  validadeNormalizada,
  validarFormulario,
  type DadosColetados,
} from '../../src/modulos/documentos/regras';
import {
  antesDaEdicao,
  capaGravadaVisivel,
  diferencas,
  houveMudanca,
} from '../../src/modulos/documentos/versoes';
import { diaValido, diasAte, hojeSaoPaulo, somarMeses } from '../../src/nucleo/datas';
import { Permissoes } from '../../src/nucleo/permissoes';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  camposDoPhp,
  consultarDocumentosPhp,
  criarDocumento,
  criarSetor,
  limparDocumentos,
  requisicaoDe,
  vincular,
} from '../apoio/documentos';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { Sorteio } from './corpus/gerador';

const M = Documentos.MENSAGENS_DOCUMENTOS;
const P = 'dreg_';

let amb: AmbienteTeste;
const u: Record<string, number> = {};
const s: Record<string, number> = {};
const l: Record<string, number> = {};
const docs: Record<string, number> = {};
let hospital2 = 0;
let pasta = '';

const db = () => amb.deps.banco.db;

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparTudo();
  pasta = mkdtempSync(join(tmpdir(), 'unificar-doc-mime-'));

  const [h] = await db()
    .insert(docHospitals)
    .values({ name: `${P}Unidade 2` });
  hospital2 = h.insertId;
  s.a = await criarSetor(db(), `${P}Setor A`, { codigo: 'SA' });
  s.b = await criarSetor(db(), `${P}Setor B`);
  s.inativo = await criarSetor(db(), `${P}Setor Inativo`, { ativo: false });
  s.excluido = await criarSetor(db(), `${P}Setor Excluido`);
  await db()
    .update(docSectors)
    .set({ deletedAt: '2026-01-01 00:00:00' })
    .where(eq(docSectors.id, s.excluido));
  s.outra = await criarSetor(db(), `${P}Setor Outra Unidade`, { hospital: hospital2 });

  const pessoa = async (nome: string, chaves: string[], setores: number[] = [], admin = false) => {
    const id = await criarUsuario(db(), { username: `${P}${nome}`, admin });
    await conceder(db(), 'user', id, 'documentos', chaves);
    for (const st of setores) await vincular(db(), id, st);
    u[nome] = id;
  };
  await pessoa(
    'aprova',
    ['documents.view', 'documents.create', 'documents.edit', 'documents.approve'],
    [s.a, s.inativo, s.excluido, s.outra],
  );
  await pessoa('semAprovar', ['documents.view', 'documents.create', 'documents.edit'], [s.a, s.b]);
  await pessoa('global', ['documents.view', 'documents.create', 'documents.approve', 'sectors.view_all']);
  await pessoa('admin', [], [], true);
  await pessoa('semSetor', ['documents.view', 'documents.create']);
  await pessoa('negado', [], [s.b]);
  const g = await criarGrupo(db(), `${P}grupo`);
  await conceder(db(), 'group', g, 'documentos', [
    'documents.view',
    'documents.create',
    'documents.approve',
    'sectors.view_all',
    'sectors.view',
  ]);
  await adicionarAoGrupo(db(), g, u.negado!);
  await conceder(db(), 'user', u.negado!, 'documentos', ['documents.approve', 'sectors.view_all'], false);
  // Só para o menu.
  await pessoa('config', ['sectors.view']);
  await pessoa('categorias', ['categories.view', 'documents.view']);
  await pessoa('parte2', ['dashboard.view', 'indicators.view', 'actions.view', 'layouts.view']);
  await pessoa('nada', []);

  const layout = async (nome: string, v: Partial<typeof intraLayouts.$inferInsert>) => {
    const [r] = await db()
      .insert(intraLayouts)
      .values({ name: `${P}${nome}`, ...v });
    l[nome] = r.insertId;
  };
  await layout('pagina', {
    kind: 'page',
    fonts: '["Arial","Georgia"]',
    fontSizes: '["11pt","12pt"]',
    defaultFont: 'Georgia',
    defaultFontSize: '12pt',
  });
  await layout('paginaInativa', { kind: 'page', active: false });
  await layout('capa', { kind: 'cover', coverHtml: '<h1>{{titulo}}</h1>' });
  await layout('capaInativa', { kind: 'cover', active: false });
  await layout('ambos', { kind: 'both', defaultFont: 'Arial' });

  // Documentos das listas: setores, tipos, situações e datas variados, títulos distintos.
  const dia = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const setores = [s.a, s.b, s.inativo, null, s.excluido];
  const situacoes = ['approved', 'draft', 'pending_review', 'expired', 'archived'] as const;
  for (let i = 0; i < 30; i += 1) {
    const controlado = i % 3 !== 0;
    docs[`lista${i}`] = await criarDocumento(db(), {
      titulo: `${P}Doc ${String(i).padStart(2, '0')} ${['Ação', 'Higiene', 'Coleta'][i % 3]}`,
      categoria: ['POPs', `${P}Cat`, 'Protocolos'][i % 3],
      setor: setores[i % 5],
      controlado,
      status: situacoes[i % 5],
      validade: controlado ? [dia(-100), dia(10), dia(100), dia(30)][i % 4] : null,
      proximaRevisao: [dia(-5), dia(50), null][i % 3],
      responsavel: i % 4 === 0 ? `${P}Responsável` : null,
      codigo: i % 6 === 0 ? `${P}COD-${i}` : null,
    });
  }
  await db()
    .update(docDocuments)
    .set({ deletedAt: '2026-01-01 00:00:00' })
    .where(eq(docDocuments.id, docs.lista7!));

  // Documentos das edições.
  docs.ctlArquivo = await criarDocumento(db(), {
    titulo: `${P}Edição controlado`,
    setor: s.a,
    validade: '2027-08-31',
    proximaRevisao: '2028-08-31',
    responsavel: `${P}Responsável`,
    codigo: 'POP-001',
    arquivo: {
      nome: 'procedimento.pdf',
      salvo: 'doc_x.pdf',
      tipo: 'pdf',
      mime: 'application/pdf',
      bytes: 10,
    },
  });
  docs.ncArquivo = await criarDocumento(db(), {
    titulo: `${P}Edição não controlado`,
    controlado: false,
    validade: null,
    setor: null,
  });
  docs.ctlEditor = await criarDocumento(db(), {
    titulo: `${P}Edição editor`,
    setor: s.a,
    origem: 'editor',
    conteudo: '<p>Texto do procedimento.</p>',
    capa: '<p><br></p>',
    layoutId: l.pagina,
    validade: '2027-02-28',
  });
  docs.ncEditor = await criarDocumento(db(), {
    titulo: `${P}Edição editor NC`,
    controlado: false,
    validade: null,
    origem: 'editor',
    conteudo: '<p>Aviso <strong>geral</strong></p>',
    capa: '<h1>Capa</h1>',
    layoutId: l.ambos,
  });
  await db()
    .update(docDocuments)
    .set({ coverLayoutId: l.capa, fontFamily: 'Arial', fontSize: '11pt' })
    .where(inArray(docDocuments.id, [docs.ctlEditor, docs.ncEditor]));
  docs.noInativo = await criarDocumento(db(), {
    titulo: `${P}Edição setor inativo`,
    setor: s.inativo,
    validade: '2027-05-31',
  });
}, 60_000);

afterAll(async () => {
  await limparTudo();
  rmSync(pasta, { recursive: true, force: true });
  await amb.encerrar();
});

async function limparTudo() {
  await limparDocumentos(db(), P);
  await limparFixtures(db(), P);
  const nossos = await db()
    .select({ id: docHospitals.id })
    .from(docHospitals)
    .where(like(docHospitals.name, `${P}%`));
  if (nossos.length > 0) {
    const ids = nossos.map((h) => h.id);
    await db().delete(docDocuments).where(inArray(docDocuments.hospitalId, ids));
    await db().delete(docSectors).where(inArray(docSectors.hospitalId, ids));
    await db().delete(docHospitals).where(inArray(docHospitals.id, ids));
  }
}

// ---------------------------------------------------------------------------
// Funções do PHP
// ---------------------------------------------------------------------------

describe('funções do PHP', () => {
  const TEXTOS = [
    '', ' ', 'abc', '  aparar  ', '\t tab \n', 'a\u0000b', '\u0000x\u0000', 'con\u0001trole\u007f', 'a\u000bb\u000cc',
    'quebra\r\nlinha', 'ção ÁÉÍ', ' não ', 'emoji 😀', '<b>tag</b> & "aspas"', '\u001f\u001ex', '0',
    '\u000b \u000b', 'x'.repeat(500),
  ]; // prettier-ignore

  it('clean()', () => {
    const [php] = consultarDocumentosPhp<string[]>([{ tipo: 'limpar', valores: TEXTOS }]);
    expect(TEXTOS.map((t) => limparPhp(t))).toEqual(php);
  });

  it('sanitize_int(), direto e pelo input() do POST', () => {
    const VALORES = [
      '', '0', '1', '12', ' 12 ', '012', '+5', '-0', '-3', '1e3', '1.5', '9223372036854775807',
      '9223372036854775808', '-9223372036854775808', '-9223372036854775809', '\u000b7', '7\u000c', '\t\n8\r',
      '0x1A', 'abc', '12abc', ' ', '+', '-', '00', '٣', '１２',
    ]; // prettier-ignore
    const [direto, post] = consultarDocumentosPhp<number[]>([
      { tipo: 'inteiro', valores: VALORES },
      { tipo: 'inteiroDoPost', valores: VALORES },
    ]);
    expect(VALORES.map((v) => inteiroValidado(v))).toEqual(direto);
    // O input() apara antes (trim do PHP, que também tira \0 e \v).
    expect(VALORES.map((v) => inteiroValidado(v.replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '')))).toEqual(
      post,
    );
  });

  it('extensão (strtolower + pathinfo) e basename()', () => {
    const NOMES = [
      'a.pdf', 'a.PDF', 'a.Pdf', 'a.tar.gz', 'arquivo', '.pdf', 'a.', 'a.pdf ', 'a..pdf', 'pasta/a.docx',
      'pasta/', 'a/b/c.TXT', '/', '', '.', '..', 'a.pdf.exe', 'Relatório.XLSX', 'çÇ.ÇÃO', 'a b.jpeg', 'x/.y',
      'a\\b.pdf', '//a.png//',
    ]; // prettier-ignore
    const [ext, base] = consultarDocumentosPhp<string[]>([
      { tipo: 'extensao', valores: NOMES },
      { tipo: 'basename', valores: NOMES },
    ]);
    expect(NOMES.map((n) => extensaoComoOPhp(n))).toEqual(ext);
    expect(NOMES.map((n) => basenamePhp(n))).toEqual(base);
  });
});

// ---------------------------------------------------------------------------
// Datas
// ---------------------------------------------------------------------------

describe('format_date e format_datetime (fid-09)', () => {
  it('dia e mês zero (o 0000-00-00 do legado e o que o PHP de HEAD ainda grava) saem como o strtotime do PHP', () => {
    const valores = [
      '2027-08-00', '2027-00-10', '0000-00-00', '2027-00-00', '0001-01-01', '0099-05-07', '1899-12-31',
      '2027-12-31', '2024-02-29', '2027-01-05 07:08:09', '0000-00-00 00:00:00', '2027-08-00 10:20:30', '',
    ]; // prettier-ignore
    const php = consultarDocumentosPhp<[string, string][]>([{ tipo: 'formatarData', valores }])[0] ?? [];
    expect(php).toHaveLength(valores.length);
    for (const [i, v] of valores.entries()) {
      expect([Documentos.dataComoPhp(v), Documentos.dataHoraComoPhp(v)], v).toEqual(php[i]);
    }
    expect(php[0]![0]).toBe('31/07/2027');
    expect(php[2]![0]).toBe('30/11/-0001');
  });

  // v3-telas_fidelidade-04: o {{data}} do papel (impressão, versão, PDF e o
  // papel da Intranet) é o mesmo date('d/m/Y', strtotime()) do PHP — antes o
  // texto era recortado (00/08/2027, 10/00/2027, 00/00/0000).
  it('o {{data}} do papel (dataBr) sai como o date("d/m/Y", strtotime()) do PHP, também com dia e mês zero', () => {
    const valores = [
      '2027-08-15 10:00:00', '2027-08-00 10:00:00', '2027-00-10 10:00:00', '0000-00-00 00:00:00',
      '2027-00-00 23:59:59', '2024-02-29 00:00:00',
    ]; // prettier-ignore
    const php = consultarDocumentosPhp<[string, string][]>([{ tipo: 'formatarData', valores }])[0] ?? [];
    expect(php).toHaveLength(valores.length);
    for (const [i, v] of valores.entries()) expect(dataBr(v), v).toBe(php[i]![0]);
    expect(valores.map(dataBr).slice(0, 4)).toEqual([
      '15/08/2027',
      '31/07/2027',
      '10/12/2026',
      '30/11/-0001',
    ]);
  });
});

describe('validade (X5), somarMeses e days_until', () => {
  it('no domínio do porte, o mesmo dia; o porte nunca aceita o que o PHP recusa', () => {
    const r = new Sorteio(20261211);
    const valores: string[] = [];
    for (let i = 0; i < 600; i += 1) {
      const ano = r.um(['0001', '0027', '1899', '1900', '2000', '2024', '2025', '2027', '2100', '9999']);
      const mes = r.int(0, 13);
      const dia = r.int(0, 32);
      const fmt = (n: number) => (r.chance(0.5) ? String(n) : String(n).padStart(2, '0'));
      valores.push(`${ano}-${fmt(mes)}-${fmt(dia)}`);
    }
    valores.push('', '0', 'abc', '0000-00-00', '2027-13-01', '28/02/2027', '2024-02-29', '2023-02-29');
    const php = consultarDocumentosPhp<(string | null)[]>([{ tipo: 'validade', valores }])[0] ?? [];
    let iguais = 0;
    for (const [i, v] of valores.entries()) {
      const ts = validadeNormalizada(v);
      const doDominio = /^\d{4}-\d{1,2}-\d{1,2}$/.test(v) && ts !== null;
      if (ts !== null) {
        expect(ts, v).toBe(php[i]);
        iguais += 1;
      }
      if (php[i] === null) expect(ts, v).toBeNull();
      // Data de calendário real no formato do domínio: o porte aceita.
      const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
      if (
        m &&
        diaValido(`${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`) &&
        Number(m[1]) >= 1
      ) {
        expect(doDominio, v).toBe(true);
      }
    }
    expect(iguais).toBeGreaterThan(200);
  });

  it('fora do domínio: o PHP aceita (strtotime + MariaDB, PD8) e o porte recusa — as divergências de X5', () => {
    const casos = [
      '2027-02-30', '2023-02-29', '2027-00-10', '2027-01-00', '2027-002-28', '20270228', '2027/02/28',
      '2027-02-28 10:00', '2027-02-28T10:00', 'tomorrow', '+1 week', '10000-01-01', '+2027-01-01', '2027-1-1 ',
    ]; // prettier-ignore
    const php = consultarDocumentosPhp<(string | null)[]>([{ tipo: 'validade', valores: casos }])[0] ?? [];
    for (const [i, v] of casos.entries()) {
      expect(php[i], `o PHP aceita ${JSON.stringify(v)}`).not.toBeNull();
      expect(validadeNormalizada(v), v).toBeNull();
    }
  });

  it('Core\\Datas::somarMeses: dias 28–31, 29/02, anos 0001/0027/1899/9999, intervalos 1–1200 e enormes', () => {
    const r = new Sorteio(31);
    const pares: [string, number][] = [];
    for (const ano of ['0001', '0027', '1899', '1900', '2023', '2024', '2027', '9998', '9999']) {
      for (let mes = 1; mes <= 12; mes += 1) {
        for (const dia of [1, 28, 29, 30, 31]) {
          const data = `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
          if (!diaValido(data)) continue;
          pares.push([data, r.int(1, 1200)]);
          pares.push([data, r.um([1, 6, 12, 24, 13, 11, 1199])]);
        }
      }
    }
    pares.push(
      ['2027-05-31', 4294967295],
      ['2027-01-31', 9999999999],
      ['2024-02-29', 48],
      ['2024-02-29', 12],
    );
    const [php] = consultarDocumentosPhp<(string | null)[]>([{ tipo: 'somarMeses', pares }]);
    expect(pares.map(([d, m]) => somarMeses(d, m))).toEqual(php);
  });

  it('days_until (hoje no fuso de São Paulo)', () => {
    const hoje = hojeSaoPaulo();
    const base = new Date(`${hoje}T12:00:00Z`).getTime();
    const valores = [-800, -366, -31, -1, 0, 1, 2, 29, 30, 31, 365, 3000].map((n) =>
      new Date(base + n * 86_400_000).toISOString().slice(0, 10),
    );
    valores.push('2024-02-29', '0027-08-31');
    const [php] = consultarDocumentosPhp<number[]>([{ tipo: 'diasAte', valores }]);
    // Perto da meia-noite os dois lados podem ler dias diferentes: a mesma leitura de "hoje" é exigida.
    expect(hojeSaoPaulo()).toBe(hoje);
    expect(valores.map((v) => diasAte(v, hoje))).toEqual(php);
  });
});

// ---------------------------------------------------------------------------
// Coleta e validação do formulário (D47–D50) e a edição (D56, D58, D62)
// ---------------------------------------------------------------------------

type Post = Record<string, string | undefined>;

const postDoPhp = (p: Post) => camposDoPhp(p);

/** O $data do PHP no formato do DadosColetados (sem a validade normalizada, que o PHP não guarda). */
function dadosDoPhp(d: Record<string, unknown>) {
  return {
    controlado: Number(d.is_controlled) === 1,
    origem: d.source,
    titulo: d.title,
    categoria: d.category,
    responsavel: d.responsible,
    validadeTexto: d.expiration_date,
    avisoDias: d.notify_days,
    observacoes: d.observations,
    ...('status' in d ? { status: d.status } : {}),
    codigo: d.document_code,
    orgaoEmissor: d.issuing_body,
    baseLegal: d.legal_basis,
    confidencialidade: d.confidentiality,
    revisaoMeses: d.review_interval_months,
    setorId: d.sector_id,
    proximaRevisao: d.next_review_date,
    layoutId: d.layout_id,
    capaLayoutId: d.cover_layout_id,
    conteudoHtml: d.content_html,
    capaHtml: d.cover_html,
    fonte: d.font_family,
    tamanho: d.font_size,
  };
}

function dadosDoPorte(d: DadosColetados, comStatus = true) {
  const { validade: _v, status, ...resto } = d;
  return { ...resto, ...(comStatus ? { status } : {}) };
}

function sortearPost(r: Sorteio): Post {
  const talvez = <T>(p: number, v: () => T): T | undefined => (r.chance(p) ? v() : undefined);
  const texto = () =>
    r.um([
      '', '0', ' ', `${P}POP de higienização`, `  ${P}com espaços  `, `${P}con\u0001trole\u007f`,
      `${P}tab\tquebra\nlinha`, `${P}ção ÁÉÍ`, `${P}"aspas" <tag> & amp`, '\u0000', `${P}${'x'.repeat(300)}`,
      `${P}Enfermagem`, `${P}Responsável Fictício`,
    ]); // prettier-ignore
  const numero = () =>
    r.um([
      '', '0', '1', '12', '30', ' 24 ', '+6', '-3', '007', '1e2', 'abc', '365', '366', '1200', '4294967295',
      '4294967296', '9999999999', '9223372036854775808', '\u000b5', '5\u000c',
    ]); // prettier-ignore
  const validade = () => {
    if (r.chance(0.25))
      return r.um(['', '0', 'abc', '2027-13-01', '0000-00-00', '28/02/2027', ' 2027-03-15 ']);
    const ano = r.um(['0001', '0027', '1899', '2024', '2027', '2030', '9999']);
    const mes = r.int(1, 12);
    const max = new Date(Date.UTC(2000, mes, 0)).getUTCDate();
    const dia = r.int(1, ano === '2024' || mes !== 2 ? max : 28);
    const fmt = (n: number) => (r.chance(0.7) ? String(n).padStart(2, '0') : String(n));
    return `${ano}-${fmt(mes)}-${fmt(dia)}`;
  };
  const conteudo = () =>
    r.um([
      '', '<p><br></p>', '<p>Texto do procedimento.</p>', '<p>Olá <strong>mundo</strong></p><script>alert(1)</script>',
      '<p><img src="data:image/png;base64,iVBORw0KGgo="></p>', '  <p> </p> ', '<h1>Título</h1><ul><li>um</li></ul>',
      '<p onclick="x">a</p>', '<p><span style="color: rgb(230, 0, 0);">vermelho</span></p>',
    ]); // prettier-ignore
  return {
    controlado: talvez(0.9, () => r.um(['1', '1', '1', '0', '0', '', ' 1 ', 'abc', '2', '01'])),
    origem: talvez(0.9, () => r.um(['upload', 'upload', 'editor', 'editor', 'Editor', ' editor ', ''])),
    setorId: talvez(0.85, () =>
      r.um([
        '', '0', String(s.a), String(s.a), String(s.b), String(s.inativo), String(s.excluido), String(s.outra),
        '999999999', ` ${s.a} `, `${s.a}abc`, '-1',
      ]),
    ), // prettier-ignore
    titulo: talvez(0.95, texto),
    categoria: talvez(0.95, () => r.um(['POPs', 'Protocolos', '', '0', ' POPs ', `${P}Cat`])),
    responsavel: talvez(0.7, texto),
    validade: talvez(0.9, validade),
    avisoDias: talvez(0.7, numero),
    observacoes: talvez(0.6, texto),
    status: talvez(0.8, () =>
      r.um(['draft', 'pending_review', 'approved', 'approved', '', 'expired', 'APPROVED', ' draft ']),
    ),
    codigo: talvez(0.6, () => r.um(['', '0', 'POP-001', ' POP-002 ', `${P}\u0002COD`])),
    orgaoEmissor: talvez(0.4, texto),
    baseLegal: talvez(0.4, texto),
    confidencialidade: talvez(0.7, () =>
      r.um(['public', 'internal', 'restricted', 'confidential', 'secreto', '', ' public ']),
    ),
    revisaoMeses: talvez(0.7, numero),
    layoutId: talvez(0.7, () =>
      r.um(['', String(l.pagina), String(l.pagina), String(l.paginaInativa), String(l.capa), String(l.ambos), '999999']),
    ), // prettier-ignore
    capaLayoutId: talvez(0.6, () =>
      r.um(['', String(l.capa), String(l.ambos), String(l.pagina), String(l.capaInativa), '999999']),
    ),
    fonte: talvez(0.6, () => r.um(['', 'Arial', 'Georgia', 'Times New Roman', 'Comic Sans MS', ' Arial '])),
    tamanho: talvez(0.6, () => r.um(['', '12pt', '11pt', '13pt', '72pt'])),
    conteudoHtml: talvez(0.7, conteudo),
    capaHtml: talvez(0.6, () => r.um(['', '<p><br></p>', '<p>Capa</p>', '<h1>Capa {{titulo}}</h1>'])),
  };
}

describe('coleta e validação do formulário — PHP × porte', () => {
  const PESSOAS = ['aprova', 'semAprovar', 'global', 'admin', 'semSetor', 'negado'];

  it('cadastro: 400 formulários sorteados, mesmos dados e mesmos erros na mesma ordem', async () => {
    const r = new Sorteio(4747);
    const casos = Array.from({ length: 400 }, () => ({ quem: r.um(PESSOAS), post: sortearPost(r) }));
    const php = consultarDocumentosPhp<{ dados: Record<string, unknown>; erros: string[] }>(
      casos.map((c) => ({ tipo: 'coletar', user: u[c.quem], post: postDoPhp(c.post) })),
    );
    const contagem = { aceitos: 0, editor: 0, setor: 0, rebaixado: 0 };
    for (const [i, c] of casos.entries()) {
      const req = await requisicaoDe(db(), u[c.quem]!);
      const d = await coletarFormulario(req, c.post);
      const erros = validarFormulario(d);
      const ctx = `caso ${i} (${c.quem}): ${JSON.stringify(c.post)}`;
      expect(dadosDoPorte(d), ctx).toEqual(dadosDoPhp(php[i]!.dados));
      expect(erros, ctx).toEqual(php[i]!.erros);
      if (erros.length === 0) contagem.aceitos += 1;
      if (d.origem === 'editor') contagem.editor += 1;
      if (d.setorId) contagem.setor += 1;
      if (c.post.status?.trim() === 'approved' && d.status === 'pending_review') contagem.rebaixado += 1;
    }
    // O sorteio cobre os ramos que importam.
    expect(contagem.aceitos).toBeGreaterThan(40);
    expect(contagem.editor).toBeGreaterThan(80);
    expect(contagem.setor).toBeGreaterThan(40);
    expect(contagem.rebaixado).toBeGreaterThan(5);
  });

  it('edição: 200 formulários sorteados sobre documentos gravados — dados, erros, versão nova e diff do histórico', async () => {
    const r = new Sorteio(9191);
    const alvos = [docs.ctlArquivo!, docs.ncArquivo!, docs.ctlEditor!, docs.ncEditor!];
    const casos = Array.from({ length: 200 }, () => ({
      quem: r.um(['aprova', 'global', 'admin', 'semAprovar']),
      id: r.um(alvos),
      trocou: r.chance(0.2),
      post: sortearPost(r),
    }));
    // Metade repete o que está gravado (o caso "salvar sem mudar nada").
    for (const [i, c] of casos.entries()) {
      if (i % 2 === 1) continue;
      const [g] = await db().select().from(docDocuments).where(eq(docDocuments.id, c.id));
      Object.assign(c.post, {
        titulo: g!.title,
        categoria: g!.category,
        responsavel: g!.responsible ?? '',
        validade: g!.expirationDate ?? '',
        origem: g!.source,
        setorId: String(g!.sectorId ?? ''),
        conteudoHtml: g!.contentHtml ?? '',
        capaHtml: g!.coverHtml ?? '',
        layoutId: String(g!.layoutId ?? ''),
        capaLayoutId: String(g!.coverLayoutId ?? ''),
        fonte: g!.fontFamily ?? '',
        tamanho: g!.fontSize ?? '',
      });
      c.trocou = false;
    }
    const php = consultarDocumentosPhp<{
      dados: Record<string, unknown>;
      erros: string[];
      versaoNova: boolean;
      diff: Record<string, { de: string; para: string }>;
    }>(
      casos.map((c) => ({
        tipo: 'coletarEdicao',
        user: u[c.quem],
        id: c.id,
        trocou: c.trocou,
        post: postDoPhp(c.post),
      })),
    );
    let semMudanca = 0;
    for (const [i, c] of casos.entries()) {
      const req = await requisicaoDe(db(), u[c.quem]!);
      const antes = (await antesDaEdicao(db(), c.id, 1))!;
      const d = await coletarFormulario(req, c.post, { setorAtual: antes.sectorId });
      ajustarParaEdicao(d, antes.isControlled === 1);
      const ctx = `caso ${i} (${c.quem}, doc ${c.id}): ${JSON.stringify(c.post)}`;
      expect(dadosDoPorte(d, !d.controlado), ctx).toEqual(dadosDoPhp(php[i]!.dados));
      expect(validarFormulario(d), ctx).toEqual(php[i]!.erros);
      const nova = await houveMudanca(antes, d, c.trocou, () => capaGravadaVisivel(db(), c.id));
      expect(nova, ctx).toBe(php[i]!.versaoNova);
      expect(diferencas(antes, d, c.trocou), ctx).toEqual(php[i]!.diff);
      if (!nova) semMudanca += 1;
    }
    expect(semMudanca).toBeGreaterThan(30);
  });

  it('X4: na edição, o setor inativo do próprio documento continua no porte (o PHP o apagava, PD3)', async () => {
    // Só quem tem o escopo total (admin, sectors.view_all) alcança documento de setor inativo:
    // o escopo dos demais só tem setores ativos (D11), no PHP e no porte.
    const post: Post = {
      titulo: `${P}Edição setor inativo`,
      categoria: 'POPs',
      validade: '2027-05-31',
      setorId: String(s.inativo),
    };
    const [php] = consultarDocumentosPhp<{ dados: Record<string, unknown> }>([
      { tipo: 'coletarEdicao', user: u.global, id: docs.noInativo, trocou: false, post: postDoPhp(post) },
    ]);
    expect(php!.dados.sector_id).toBeNull();
    const d = await coletarFormulario(await requisicaoDe(db(), u.global!), post, { setorAtual: s.inativo! });
    expect(d.setorId).toBe(s.inativo);
    // Outro setor inativo, ou o cadastro (sem setor atual): recusado nos dois.
    const outro = await coletarFormulario(await requisicaoDe(db(), u.global!), post, { setorAtual: s.a! });
    expect(outro.setorId).toBeNull();
    const novo = await coletarFormulario(await requisicaoDe(db(), u.global!), post);
    expect(novo.setorId).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Listas, escopo, setores oferecidos e categorias (D11–D14, D19–D24)
// ---------------------------------------------------------------------------

describe('listas e escopo — PHP × porte', () => {
  it('escopo, setores permitidos e oferecidos de cada pessoa (hospital 1 e 2)', async () => {
    const pessoas = ['aprova', 'semAprovar', 'global', 'admin', 'semSetor', 'negado'];
    const setores = [0, -1, s.a!, s.b!, s.inativo!, s.excluido!, s.outra!, 999999999];
    const casos = pessoas.flatMap((p) => [1, hospital2].map((h) => ({ p, h })));
    const php = consultarDocumentosPhp<{
      total: boolean;
      ids: number[];
      permitidos: boolean[];
      oferecidos: number[];
    }>(casos.map((c) => ({ tipo: 'escopo', user: u[c.p], hospital: c.h, setores })));
    for (const [i, c] of casos.entries()) {
      const req = await requisicaoDe(db(), u[c.p]!, { hospital: c.h });
      const e = await escopoDe(req);
      const ts = {
        total: e.total,
        ids: e.ids,
        permitidos: setores.map((st) => setorPermitido(e, st)),
        oferecidos: (await setoresOferecidos(req)).filter((x) => x.nome.startsWith(P)).map((x) => x.id),
      };
      const esperado = {
        ...php[i]!,
        oferecidos: php[i]!.oferecidos.filter((id) => Object.values(s).includes(id)),
      };
      expect(ts, `${c.p} no hospital ${c.h}`).toEqual(esperado);
    }
  });

  it('200 listas sorteadas: total e ids na ordem (filtro, busca, categoria, status, foco, tipo, página)', async () => {
    const r = new Sorteio(1234);
    const casos = Array.from({ length: 200 }, () => ({
      quem: r.um(['aprova', 'semAprovar', 'global', 'admin', 'semSetor', 'negado']),
      // Cada filtro entra com probabilidade baixa: combinados, quase tudo daria lista vazia.
      f: {
        controlados: r.chance(0.6),
        filtro: r.chance(0.35) ? r.um(['valid', 'expiring', 'expired', 'review_pending', 'x']) : 'all',
        busca: r.chance(0.5)
          ? P
          : r.um([
              `${P}Doc 1`,
              `${P}%`,
              `${P}Doc _3`,
              `${P}ação`,
              `${P}doc 0`,
              `${P}Responsável`,
              `${P}COD`,
              `${P}Cat`,
            ]),
        categoria: r.chance(0.25) ? r.um(['POPs', 'pops', `${P}Cat`, 'Protocolos', 'Nenhuma']) : '',
        status: r.chance(0.25)
          ? r.um(['approved', 'draft', 'pending_review', 'expired', 'archived', 'x'])
          : '',
        foco: r.chance(0.3) ? r.um([s.a!, s.b!, s.inativo!, s.excluido!, 999999999]) : 0,
      } satisfies FiltroLista,
      limite: r.um([20, 5, 3]),
      deslocamento: r.um([0, 0, 0, 3, 5, 20]),
    }));
    const php = consultarDocumentosPhp<{ total: number; ids: number[] }>(
      casos.map((c) => ({
        tipo: 'lista',
        user: u[c.quem],
        foco: c.f.foco,
        controlados: c.f.controlados ? 1 : 0,
        filtro: c.f.filtro,
        busca: c.f.busca,
        categoria: c.f.categoria,
        status: c.f.status,
        limite: c.limite,
        deslocamento: c.deslocamento,
      })),
    );
    let comResultado = 0;
    let comTotal = 0;
    for (const [i, c] of casos.entries()) {
      const req = await requisicaoDe(db(), u[c.quem]!, { foco: c.f.foco });
      const total = await contarDocumentos(req, c.f);
      const ids = (await listarDocumentos(req, c.f, c.limite, c.deslocamento)).map((x) => x.id);
      expect({ total, ids }, `caso ${i}: ${c.quem} ${JSON.stringify(c)}`).toEqual(php[i]);
      if (ids.length > 0) comResultado += 1;
      if (total > 0) comTotal += 1;
    }
    console.info(`listas: ${comTotal} com total > 0, ${comResultado} com linhas na página`);
    expect(comTotal).toBeGreaterThan(50);
    expect(comResultado).toBeGreaterThan(30);
  });

  it('categorias das listas: distintas, do tipo, sem o escopo (PD14)', async () => {
    const php = consultarDocumentosPhp<string[]>([
      { tipo: 'categoriasDaLista', controlados: 1 },
      { tipo: 'categoriasDaLista', controlados: 0 },
    ]);
    const req = await requisicaoDe(db(), u.semSetor!);
    expect(await categoriasDaLista(req, true)).toEqual(php[0]);
    expect(await categoriasDaLista(req, false)).toEqual(php[1]);
    expect(php[0]).toContain(`${P}Cat`);
  });
});

// ---------------------------------------------------------------------------
// CSV (D31)
// ---------------------------------------------------------------------------

describe('CSV — fputcsv byte a byte', () => {
  it('200 arquivos sorteados (aspas, barra invertida, ;, quebras, espaços, acentos) e o vazio', () => {
    const r = new Sorteio(777);
    const PEDACOS = [
      'a',
      'b',
      ' ',
      ';',
      '"',
      '\\',
      '\n',
      '\r',
      '\t',
      'ç',
      'Ã',
      '😀',
      '=1+1',
      '@x',
      '-',
      ',',
      "'",
      '\\"',
      '"\\',
      '0',
    ];
    const cabecalho = ['ID', 'Título', 'Categoria', 'Setor', 'Responsável', 'Validade'];
    const arquivos = Array.from({ length: 200 }, () =>
      Array.from({ length: r.int(1, 5) }, () =>
        Object.fromEntries(cabecalho.map((k) => [k, r.varios(r.int(0, 6), () => r.um(PEDACOS))])),
      ),
    );
    arquivos.push([]);
    const php = consultarDocumentosPhp<string>(
      arquivos.map((linhas) => ({
        tipo: 'csv',
        cabecalho: linhas[0] ? Object.keys(linhas[0]) : [],
        linhas: linhas.map((x) => Object.values(x)),
      })),
    );
    // seg2-01 (revisão 2 da parte 2): a aspa depois de '\' é dobrada no app (RFC
    // 4180) e não no PHP. Os arquivos sem "\"" em nenhum campo continuam byte a
    // byte iguais ao PHP; TODOS, lidos como as planilhas leem (fgetcsv sem
    // escape, do próprio PHP), devolvem exatamente os campos gravados.
    const comBarraAspa = (linhas: Record<string, string>[]) =>
      linhas.some((l) => [...Object.keys(l), ...Object.values(l)].some((c) => c.includes('\\"')));
    let iguais = 0;
    let divergentes = 0;
    for (const [i, linhas] of arquivos.entries()) {
      const app = Buffer.from(arquivoCsv(linhas), 'utf8').toString('base64');
      if (comBarraAspa(linhas)) {
        divergentes++;
        continue;
      }
      expect(app, `arquivo ${i}`).toBe(php[i]);
      iguais++;
    }
    // (o sorteio é fixo: 34 arquivos sem \" e 167 com)
    expect(iguais).toBeGreaterThanOrEqual(30);
    expect(divergentes).toBeGreaterThanOrEqual(100);
    const lidos = consultarDocumentosPhp<(string | null)[][]>(
      arquivos.map((linhas) => ({
        tipo: 'lerCsvRfc4180',
        base64: Buffer.from(arquivoCsv(linhas), 'utf8').toString('base64'),
      })),
    );
    for (const [i, linhas] of arquivos.entries()) {
      const esperado = linhas[0]
        ? [Object.keys(linhas[0]), ...linhas.map((l) => Object.values(l))]
        : [[null]];
      expect(lidos[i], `arquivo ${i} lido pelo RFC 4180`).toEqual(esperado);
    }
  });

  it('seg2-01: \\" no campo não abre célula nova com fórmula (o PHP abre)', () => {
    const campo = 'x\\";=1+1;y';
    const linha = { Data: '01/01/2026', Obs: campo };
    const [php, lidoApp] = consultarDocumentosPhp<unknown>([
      { tipo: 'csv', cabecalho: ['Data', 'Obs'], linhas: [Object.values(linha)] },
      { tipo: 'lerCsvRfc4180', base64: Buffer.from(arquivoCsv([linha]), 'utf8').toString('base64') },
    ]);
    // o PHP (fputcsv com escape '\') grava a aspa sem dobrar
    expect(Buffer.from(php as string, 'base64').toString('utf8')).toBe(
      '\ufeffData;Obs\n01/01/2026;"x\\";=1+1;y"\n',
    );
    // o app dobra; lido pelo RFC 4180, o campo volta inteiro, numa célula só
    expect(arquivoCsv([linha])).toBe('\ufeffData;Obs\n01/01/2026;"x\\"";=1+1;y"\n');
    expect(lidoApp).toEqual([
      ['Data', 'Obs'],
      ['01/01/2026', campo],
    ]);
  });
});

// ---------------------------------------------------------------------------
// validate_upload e MIME real (D66)
// ---------------------------------------------------------------------------

/** ZIP sem compressão (entradas "stored"), suficiente para o detector ver um DOCX/XLSX. */
function zip(entradas: [string, string][]): Buffer {
  const locais: Buffer[] = [];
  const centrais: Buffer[] = [];
  let pos = 0;
  for (const [nome, conteudo] of entradas) {
    const n = Buffer.from(nome);
    const c = Buffer.from(conteudo);
    const crc = crc32(c);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(c.length, 18);
    local.writeUInt32LE(c.length, 22);
    local.writeUInt16LE(n.length, 26);
    locais.push(local, n, c);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(c.length, 20);
    central.writeUInt32LE(c.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(pos, 42);
    centrais.push(central, n);
    pos += 30 + n.length + c.length;
  }
  const dir = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(dir.length, 12);
  fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...locais, dir, fim]);
}

describe('validate_upload e MIME real — finfo × detector do porte', () => {
  it('corpus gerado na hora: tipos aceitos e recusados, nomes trocados, vazio e arquivos acima de 7 MiB', async () => {
    const PDF = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
    );
    const PNG = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const JPG = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
      Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1'),
      Buffer.alloc(64, 0),
      Buffer.from([0xff, 0xd9]),
    ]);
    const tipos = (corpo: string) =>
      `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${corpo}</Types>`;
    const DOCX = zip([
      ['[Content_Types].xml', tipos('<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>')],
      ['_rels/.rels', '<?xml version="1.0"?><Relationships/>'],
      ['word/document.xml', '<?xml version="1.0"?><w:document/>'],
    ]); // prettier-ignore
    const XLSX = zip([
      ['[Content_Types].xml', tipos('<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>')],
      ['_rels/.rels', '<?xml version="1.0"?><Relationships/>'],
      ['xl/workbook.xml', '<?xml version="1.0"?><workbook/>'],
    ]); // prettier-ignore
    const OLE = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.alloc(1024, 0),
    ]);
    const SETE = 7 * 1024 * 1024;
    const arquivos: [string, Buffer, string[]][] = [
      ['pdf', PDF, ['a.pdf', 'A.PDF', 'a.docx', 'a.pdf.exe', 'a', '.pdf', 'a.', 'a.pdf ', 'relatório.Pdf']],
      ['txt', Buffer.from('Texto de exemplo\nsegunda linha\n'), ['a.txt', 'a.pdf', 'a.png']],
      ['html', Buffer.from('<!DOCTYPE html><html><body><script>x</script></body></html>'), ['a.txt', 'a.pdf']],
      ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>'), ['a.png']],
      ['png', PNG, ['a.png', 'a.jpg']],
      ['jpg', JPG, ['a.jpg', 'a.jpeg', 'a.png']],
      ['exe', Buffer.concat([Buffer.from('MZ\x90\0', 'latin1'), Buffer.alloc(200, 0)]), ['a.exe', 'a.pdf']],
      ['vazio', Buffer.alloc(0), ['a.pdf', 'a.txt']],
      ['docx', DOCX, ['a.docx', 'a.doc']],
      ['xlsx', XLSX, ['a.xlsx']],
      ['zip', zip([['a.txt', 'conteúdo']]), ['a.docx', 'a.zip']],
      ['ole', OLE, ['a.doc', 'a.xls']],
      ['csv', Buffer.from('a;b\n1;2\n3;4\n'), ['a.xls', 'a.txt']],
      ['php', Buffer.from('<?php echo 1; ?>\n'), ['a.txt', 'a.pdf']],
      ['zeros8', Buffer.alloc(SETE + 1024 * 1024, 0), ['a.pdf']],
      ['pdf8', Buffer.concat([PDF, Buffer.alloc(SETE + 1024 * 1024, 0x41)]), ['a.pdf']],
      // Texto até depois dos 7 MiB e só então bytes binários: o que o detector examina decide.
      ['texto8', Buffer.concat([linhasDeTexto(SETE + 512 * 1024), Buffer.from([0, 1, 2, 3, 0xff, 0xfe, 0])]), ['a.txt']],
    ]; // prettier-ignore
    const casos: { caminho: string; nome: string; bytes: number; rotulo: string }[] = [];
    for (const [rotulo, conteudo, nomes] of arquivos) {
      const caminho = join(pasta, rotulo);
      writeFileSync(caminho, conteudo);
      for (const nome of nomes) casos.push({ caminho, nome, bytes: conteudo.length, rotulo });
    }
    const [php, mimes] = consultarDocumentosPhp<unknown[]>([
      { tipo: 'upload', arquivos: casos.map((c) => ({ caminho: c.caminho, nome: c.nome })) },
      { tipo: 'mime', caminhos: arquivos.map(([r]) => join(pasta, r)) },
    ]);
    // e() do PHP escapa o texto da mensagem (o flash é HTML); no porte a tela escapa.
    const semEscape = (t: string) =>
      t
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&amp;/g, '&');
    const tsMimes: string[] = [];
    for (const [rotulo] of arquivos) {
      const v = await validarArquivo({
        nome: 'x.pdf',
        tipoDoNavegador: '',
        temporario: join(pasta, rotulo),
        bytes: 0,
      });
      tsMimes.push(v.mime);
    }
    expect(Object.fromEntries(arquivos.map(([r], i) => [r, tsMimes[i]]))).toEqual(
      Object.fromEntries(arquivos.map(([r], i) => [r, mimes![i]])),
    );
    for (const [i, c] of casos.entries()) {
      const v = await validarArquivo({
        nome: c.nome,
        tipoDoNavegador: 'application/octet-stream',
        temporario: c.caminho,
        bytes: c.bytes,
      });
      expect(v.erros, `${c.rotulo} como ${JSON.stringify(c.nome)}`).toEqual(
        (php![i] as string[]).map(semEscape),
      );
    }
    expect(casos.filter((_, i) => (php![i] as string[]).length === 0).length).toBeGreaterThan(8);
  }, 60_000);

  it('X15, o caso exótico conhecido: 7,5 MiB de um caractere só e bytes binários no fim', async () => {
    // O libmagic 5.45 do PHP 8.4 (o da produção) lê esse arquivo como fita SIMH (examina o fim
    // do arquivo); o 5.43 do PHP 8.3 e o 5.48 do porte, como texto. Com texto de verdade
    // (o caso "texto8" acima) os três concordam.
    const caminho = join(pasta, 'simh8');
    writeFileSync(
      caminho,
      Buffer.concat([Buffer.alloc(7.5 * 1024 * 1024, 0x61), Buffer.from([0, 1, 2, 3, 0xff, 0xfe, 0])]),
    );
    const [mimes] = consultarDocumentosPhp<string[]>([{ tipo: 'mime', caminhos: [caminho] }]);
    expect(['text/plain', 'application/SIMH-tape-data']).toContain(mimes![0]);
    const v = await validarArquivo({
      nome: 'a.txt',
      tipoDoNavegador: 'text/plain',
      temporario: caminho,
      bytes: 0,
    });
    expect(v).toEqual({ erros: [], mime: 'text/plain' });
  });
});

/** Linhas de texto fictício até `bytes` (o conteúdo de um .txt de verdade, não um caractere só). */
function linhasDeTexto(bytes: number): Buffer {
  const linha = Buffer.from('Linha de texto fictício do procedimento 0001 - revisar com a equipe.\n');
  return Buffer.alloc(bytes, linha);
}

// ---------------------------------------------------------------------------
// Menu lateral (D4)
// ---------------------------------------------------------------------------

/** Os itens da parte 2 (Dashboard, Indicadores, Planos de Ação), de volta ao menu do app (DI2). */
const CHAVES_DA_PARTE_2 = ['dashboard', 'indicators', 'indicators-actions'];

interface SecaoComparada {
  titulo: string;
  itens: { rotulo: string; icone: string; chave: string }[];
}

describe('menu lateral — module.php + Layout::render × menuDosDocumentos', () => {
  it('mesmas seções, itens, rótulos, ícones e chaves para cada pessoa (com a parte 2, sem exclusões), com o link do painel', async () => {
    const pessoas = [
      'aprova',
      'semAprovar',
      'global',
      'admin',
      'semSetor',
      'negado',
      'config',
      'categorias',
      'parte2',
      'nada',
    ];
    const php = consultarDocumentosPhp<SecaoComparada[]>(pessoas.map((p) => ({ tipo: 'menu', user: u[p] })));
    for (const [i, p] of pessoas.entries()) {
      const permissoes = new Permissoes(db(), { userId: u[p]!, admin: p === 'admin' });
      const efetivas = await permissoes.efetivas(u[p]!, 'documentos');
      const menu = menuDosDocumentos((k) => efetivas.has(k));
      const ts = menu.map((sec) => ({
        titulo: sec.titulo,
        itens: sec.itens.map((it) => ({ rotulo: it.rotulo, icone: it.icone, chave: it.chave })),
      }));
      expect(ts, p).toEqual(php[i]);
      // Todo item é uma rota do app: nenhum endereço do PHP.
      for (const it of menu.flatMap((sec) => sec.itens)) expect(it.rota, p).toMatch(/^\/[a-z]/);
    }
    // Quem tem a parte 2 vê os três itens nas posições do PHP.
    const doAdmin = php[pessoas.indexOf('admin')]!.flatMap((sec) => sec.itens.map((it) => it.chave));
    expect(doAdmin.filter((c) => CHAVES_DA_PARTE_2.includes(c))).toEqual(CHAVES_DA_PARTE_2);
    expect(php[pessoas.indexOf('parte2')]!.length).toBeGreaterThan(0);
    expect(php[pessoas.indexOf('config')]).toEqual([
      {
        titulo: 'Configuração',
        itens: [{ rotulo: 'Configurações do módulo', icone: 'bi-gear', chave: 'module-settings' }],
      },
    ]);
  });

  it('a validade obrigatória e a inválida têm o texto do PHP (sanidade das mensagens)', () => {
    expect(M.validadeObrigatoria).toBe('Data de validade é obrigatória para documentos controlados.');
    expect(M.validadeInvalida).toBe('Data de validade inválida.');
  });
});
