/**
 * Regras do formulário de documento que não são rotas: as leituras do POST
 * com a semântica do PHP (clean, sanitize_int, empty, o "?:"), a validade
 * (X5), a coleta (_documents_collect_form, D47 e D48), a validação na ordem
 * do PHP (_documents_validate, D50) e os limites de coluna (X6).
 * Origem: modules/documentos/controllers/documents.php:640-766 e
 * includes/security.php. Diferencial: test/diferencial/documentos-regras.test.ts.
 */
import type { FastifyRequest } from 'fastify';
import { fontesDo, sanitizarHtml, semTagsPhp, tamanhosDo, trimPhp } from '@unificar/documentos';
import { BYTES_MAX_MEDIUMTEXT, Documentos } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { diaValido, formatarDia, somarMeses } from '../../nucleo/datas';
import { acharLayout, layoutOuPadrao } from '../../nucleo/documentos/layouts';
import { bytesUtf8, caracteres } from '../intranet/regras';
import { acharSetorAtivo, escopoDe, setorPermitido } from './escopo';

const { MENSAGENS_DOCUMENTOS: M, LIMITES_COLUNAS_DOCUMENTOS: L } = Documentos;

// ---------------------------------------------------------------------------
// Funções do PHP
// ---------------------------------------------------------------------------

/** Par substituto solto: texto que não é UTF-8 válido (vem de um \uD800 num JSON). */
const SUBSTITUTO_SOLTO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * clean() do módulo (includes/security.php:56): tira os caracteres de
 * controle menos tabulação e quebras (\t, \n, \r) e apara com o trim() do
 * PHP. Texto que não é UTF-8 válido (um par substituto solto vindo de um
 * JSON) vira '' como o preg_replace com /u, que devolve null.
 */
export function limparPhp(valor: string | null | undefined): string {
  if (valor === null || valor === undefined) return '';
  if (SUBSTITUTO_SOLTO.test(valor)) return '';
  // eslint-disable-next-line no-control-regex
  return trimPhp(valor.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ''));
}

/**
 * sanitize_int() (includes/security.php:71): FILTER_VALIDATE_INT — apara
 * espaço, \t, \r, \v e \n; sinal opcional; "0" ou um número sem zero à
 * esquerda; dentro do inteiro de 64 bits. Qualquer outra coisa é 0.
 * Inteiro (o padrão do input() do PHP) passa direto.
 */
export function inteiroValidado(valor: string | number | null | undefined): number {
  if (typeof valor === 'number') return valor;
  if (valor === null || valor === undefined) return 0;
  const t = valor.replace(/^[ \t\r\v\n]+|[ \t\r\v\n]+$/g, '');
  const m = /^([+-]?)(0|[1-9]\d*)$/.exec(t);
  if (!m) return 0;
  const n = BigInt(`${m[1] === '-' ? '-' : ''}${m[2]}`);
  if (n > 9223372036854775807n || n < -9223372036854775808n) return 0;
  return Number(n);
}

/** O "falso" do PHP para um texto: '' e '0' (o "?:" e o empty() dos formulários). */
export function falsoPhp(valor: string | null | undefined): boolean {
  return valor === null || valor === undefined || valor === '' || valor === '0';
}

/** `$v ?: null` do PHP sobre um texto. */
export function ouNulo(valor: string): string | null {
  return falsoPhp(valor) ? null : valor;
}

/** input() do módulo (includes/helpers.php:233): o valor aparado, ou o padrão se o campo não veio. */
function entrada(campos: Readonly<Record<string, string | undefined>>, chave: string): string | undefined {
  const v = campos[chave];
  return v === undefined ? undefined : trimPhp(v);
}

// ---------------------------------------------------------------------------
// Validade (X5)
// ---------------------------------------------------------------------------

/**
 * A validade aceita, como 'AAAA-MM-DD', ou null. O PHP passa o texto pelo
 * strtotime e pela conversão de texto do MariaDB (PD8); aqui só
 * 'AAAA-M-D' (mês e dia com 1 ou 2 dígitos, ano com 4, inclusive 0001–1899
 * — DP-24) de calendário real e ano ≥ 1 (X5). O navegador só envia
 * 'AAAA-MM-DD': nenhum gesto da tela muda.
 */
export function validadeNormalizada(texto: string): string | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(texto);
  if (!m) return null;
  const formatada = formatarDia({ ano: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]) });
  return diaValido(formatada) ? formatada : null;
}

// ---------------------------------------------------------------------------
// Coleta (D47, D48)
// ---------------------------------------------------------------------------

export type StatusDoFormulario = 'draft' | 'pending_review' | 'approved';

export interface DadosColetados {
  controlado: boolean;
  origem: 'upload' | 'editor';
  titulo: string;
  categoria: string;
  responsavel: string;
  /** O texto da validade como veio (aparado): é o que o PHP compara e grava no histórico. */
  validadeTexto: string;
  /** A mesma validade como o banco a guarda ('AAAA-MM-DD'), ou null. */
  validade: string | null;
  avisoDias: number;
  observacoes: string;
  status: StatusDoFormulario;
  codigo: string | null;
  orgaoEmissor: string | null;
  baseLegal: string | null;
  confidencialidade: Documentos.Confidencialidade;
  revisaoMeses: number;
  setorId: number | null;
  proximaRevisao: string | null;
  layoutId: number | null;
  capaLayoutId: number | null;
  conteudoHtml: string | null;
  capaHtml: string | null;
  fonte: string | null;
  tamanho: string | null;
}

const CONFIDENCIALIDADES = ['public', 'internal', 'restricted', 'confidential'] as const;

/**
 * doc_cover_html_or_empty (includes/html_sanitizer.php:20): a capa, ou ''
 * quando não tem nada visível — o '<p><br></p>' do Quill vazio vale vazio
 * (correção DOC-16).
 */
export function capaOuVazio(html: string): string {
  return trimPhp(semTagsPhp(html)) !== '' || html.includes('<img') ? html : '';
}

/**
 * _documents_collect_form (documents.php:644-729). `campos` são os campos de
 * texto do multipart como vieram (ausente = undefined: vale o padrão do
 * input() do PHP). Na edição, `setorAtual` é o setor gravado no documento
 * (X4: mantido mesmo inativo).
 */
export async function coletarFormulario(
  req: FastifyRequest,
  campos: Readonly<Record<string, string | undefined>>,
  opcoes: { setorAtual?: number | null } = {},
): Promise<DadosColetados> {
  const ctx = autenticado(req);
  const { db } = req.server.deps.banco;
  const hospital = ctx.sessao.hospitalId;

  const controladoBruto = entrada(campos, 'controlado');
  const controlado = (controladoBruto === undefined ? 1 : inteiroValidado(controladoBruto)) === 1;
  const origem = (entrada(campos, 'origem') ?? 'upload') === 'editor' ? 'editor' : 'upload';

  // O setor precisa existir, estar ativo, ser da unidade E estar no escopo
  // (ninguém arquiva documento em setor que não enxerga). X4: na edição, o
  // próprio setor do documento continua, mesmo inativo — no PHP a edição o
  // apagava e o documento ficava visível a todos (PD3).
  let setorId: number | null = inteiroValidado(entrada(campos, 'setorId') ?? '') || null;
  if (setorId) {
    const mesmo =
      opcoes.setorAtual !== undefined && opcoes.setorAtual !== null && setorId === opcoes.setorAtual;
    const ativo = await acharSetorAtivo(db, setorId, hospital, { aceitarInativo: mesmo });
    if (!ativo || !setorPermitido(await escopoDe(req), setorId)) setorId = null;
  }

  const numero = (chave: string, padrao: number) => {
    const v = entrada(campos, chave);
    return v === undefined ? padrao : inteiroValidado(v);
  };
  const validadeTexto = controlado ? (entrada(campos, 'validade') ?? '') : '';
  const statusBruto = controlado ? (entrada(campos, 'status') ?? 'approved') : 'approved';
  const confidencialidadeBruta = entrada(campos, 'confidencialidade') ?? 'internal';

  let status: StatusDoFormulario = (Documentos.STATUS_DO_FORMULARIO as readonly string[]).includes(
    statusBruto,
  )
    ? (statusBruto as StatusDoFormulario)
    : 'approved';
  // Publicar direto como 'approved' exige documents.approve.
  if (
    controlado &&
    status === 'approved' &&
    !(await ctx.permissoes.pode(ctx.usuario.id, 'documentos', 'documents.approve'))
  ) {
    status = 'pending_review';
  }
  const revisaoMeses = Math.max(1, numero('revisaoMeses', 12) || 12);

  const d: DadosColetados = {
    controlado,
    origem,
    titulo: limparPhp(entrada(campos, 'titulo')),
    categoria: limparPhp(entrada(campos, 'categoria')),
    responsavel: limparPhp(entrada(campos, 'responsavel')),
    validadeTexto,
    validade: validadeTexto !== '' ? validadeNormalizada(validadeTexto) : null,
    avisoDias: Math.max(1, Math.min(365, numero('avisoDias', 30) || 30)),
    observacoes: limparPhp(entrada(campos, 'observacoes')),
    status,
    codigo: ouNulo(limparPhp(entrada(campos, 'codigo'))),
    orgaoEmissor: ouNulo(limparPhp(entrada(campos, 'orgaoEmissor'))),
    baseLegal: ouNulo(limparPhp(entrada(campos, 'baseLegal'))),
    confidencialidade: (CONFIDENCIALIDADES as readonly string[]).includes(confidencialidadeBruta)
      ? (confidencialidadeBruta as Documentos.Confidencialidade)
      : 'internal',
    revisaoMeses,
    setorId,
    proximaRevisao: null,
    layoutId: null,
    capaLayoutId: null,
    conteudoHtml: null,
    capaHtml: null,
    fonte: null,
    tamanho: null,
  };

  // Próxima revisão = validade + N meses de CALENDÁRIO (datas D1), a partir
  // da validade normalizada; a que ela recusa não chega a ser gravada.
  if (controlado && !falsoPhp(validadeTexto) && d.validade !== null) {
    d.proximaRevisao = somarMeses(d.validade, revisaoMeses);
  }

  if (origem === 'editor') {
    let layoutId: number | null = inteiroValidado(entrada(campos, 'layoutId') ?? '') || null;
    let layout = layoutId ? await acharLayout(db, layoutId) : null;
    if (!layout || !layout.active) {
      layout = await layoutOuPadrao(db, null);
      layoutId = layout ? layout.id : null;
    }
    let capaLayoutId: number | null = inteiroValidado(entrada(campos, 'capaLayoutId') ?? '') || null;
    const capa = capaLayoutId ? await acharLayout(db, capaLayoutId) : null;
    if (!capa || !capa.active || !['cover', 'both'].includes(capa.kind ?? 'both')) capaLayoutId = null;

    // Fonte e tamanho restritos à lista do layout de página.
    let fonte = limparPhp(entrada(campos, 'fonte'));
    let tamanho = limparPhp(entrada(campos, 'tamanho'));
    if (fonte !== '' && !fontesDo(layout).includes(fonte)) fonte = '';
    if (tamanho !== '' && !tamanhosDo(layout).includes(tamanho)) tamanho = '';

    d.layoutId = layoutId;
    d.capaLayoutId = capaLayoutId;
    d.conteudoHtml = sanitizarHtml(entrada(campos, 'conteudoHtml') ?? '');
    d.capaHtml = capaLayoutId ? ouNulo(capaOuVazio(sanitizarHtml(entrada(campos, 'capaHtml') ?? ''))) : null;
    d.fonte = fonte !== '' ? fonte : (layout?.defaultFont ?? null);
    d.tamanho = tamanho !== '' ? tamanho : (layout?.defaultFontSize ?? null);
  }
  return d;
}

/**
 * A edição (documents.php:216-225): o tipo gravado não muda (D56); no não
 * controlado, status aprovado e sem validade nem próxima revisão; no
 * controlado o status é do fluxo (o da coleta não é gravado).
 */
export function ajustarParaEdicao(d: DadosColetados, controladoGravado: boolean): void {
  d.controlado = controladoGravado;
  if (!d.controlado) {
    d.status = 'approved';
    d.validadeTexto = '';
    d.validade = null;
    d.proximaRevisao = null;
  }
}

// ---------------------------------------------------------------------------
// Validação (D50) e limites de coluna (X6)
// ---------------------------------------------------------------------------

/** _documents_validate (documents.php:749-766): as mensagens, na ordem do PHP. */
export function validarFormulario(d: DadosColetados): string[] {
  const erros: string[] = [];
  if (falsoPhp(d.titulo)) erros.push(M.tituloObrigatorio);
  if (falsoPhp(d.categoria)) erros.push(M.categoriaObrigatoria);
  if (d.controlado) {
    if (falsoPhp(d.validadeTexto)) erros.push(M.validadeObrigatoria);
    else if (d.validade === null) erros.push(M.validadeInvalida);
  }
  if (d.origem === 'editor') {
    const html = d.conteudoHtml ?? '';
    if (trimPhp(semTagsPhp(html)) === '' && !html.includes('<img')) erros.push(M.escrevaConteudo);
    if (!d.layoutId) erros.push(M.semLayoutAtivo);
  }
  return erros;
}

/**
 * X6: o que não cabe na coluna. No PHP o modo estrito do banco recusa o
 * INSERT/UPDATE ("Erro ao salvar documento.") e o arquivo enviado fica órfão
 * (PD4); aqui a recusa vem antes, com o motivo. Conferido só quando a
 * validação do PHP passou (onde o PHP chegaria ao banco).
 */
export function limitesDeColuna(
  d: DadosColetados,
  extra: { nomeArquivo?: string | null; notas?: string } = {},
): string[] {
  const erros: string[] = [];
  const texto = (rotulo: string, valor: string | null, max: number) => {
    if (valor !== null && caracteres(valor) > max) erros.push(M.campoLongo(rotulo, max));
  };
  const bytes = (rotulo: string, valor: string | null, max: number) => {
    if (valor !== null && bytesUtf8(valor) > max) erros.push(M.campoGrande(rotulo));
  };
  texto('Título', d.titulo, L.titulo);
  texto('Código', d.codigo, L.codigo);
  texto('Categoria', d.categoria, L.categoria);
  texto('Responsável', d.responsavel, L.responsavel);
  texto('Órgão emissor', d.orgaoEmissor, L.orgaoEmissor);
  texto('Base legal', d.baseLegal, L.baseLegal);
  bytes('Observações', d.observacoes, L.observacoesBytes);
  bytes('Texto do documento', d.conteudoHtml, BYTES_MAX_MEDIUMTEXT);
  bytes('Conteúdo da capa', d.capaHtml, BYTES_MAX_MEDIUMTEXT);
  texto('Fonte do texto', d.fonte, 80);
  texto('Tamanho', d.tamanho, 10);
  texto('Arquivo', extra.nomeArquivo ?? null, L.nomeArquivo);
  bytes('Notas da alteração', extra.notas ?? null, L.notasBytes);
  return erros;
}

/**
 * O que o banco recusaria por estar fora do tipo da coluna — o PHP chega ao
 * banco e mostra "Erro ao salvar documento." (paridade, PD18): o intervalo
 * de revisão acima do INT UNSIGNED e a próxima revisão depois do ano 9999.
 */
export function foraDoBanco(d: DadosColetados): boolean {
  if (d.revisaoMeses > 4294967295) return true;
  if (d.controlado && d.validade !== null && (d.proximaRevisao === null || !diaValido(d.proximaRevisao))) {
    return true;
  }
  return false;
}
