/**
 * Coleta e validação do cadastro de indicador — porte de
 * _indicators_collect_form e _indicators_validate
 * (M/controllers/indicators.php:628-723; docs/porte-documentos-parte2.md,
 * DI27–DI30), com as divergências XI4 (setor inativo mantido na edição), XI5
 * (periodicidade legada mantida), XI18 (código duplicado sem diferenciar
 * maiúsculas), XI19 (texto acima da coluna) e XI23 (meta, tolerância e
 * referência pela leitura F7 — padrão a confirmar pelo dono).
 * Diferencial: test/diferencial/documentos-indicadores-regras.test.ts.
 */
import type { FastifyRequest } from 'fastify';
import { Documentos, trimPhp } from '@unificar/shared';
import { autenticado } from '../../../contextos/autenticado';
import { acharSetorAtivo, escopoDe, setorPermitido } from '../escopo';
import { usuarioInativo } from './consultas';
import { caracteres } from '../../intranet/regras';
import { inteiroValidado, limparPhp } from '../regras';

const D = Documentos;
const M = D.MENSAGENS_INDICADORES;
const L = D.LIMITES_INDICADOR;

/** As colunas que o INSERT e o UPDATE gravam (os nomes do PHP em `data`). */
export interface DadosDoIndicador {
  nome: string;
  periodicidade: string;
  unidade: string;
  meta: string;
  metaNumerica: number | null;
  direcao: string;
  tolerancia: number;
  formula: string;
  tipoGrafico: string;
  categoria: string;
  casas: number;
  descricao: string;
  variaveisLegado: string;
  referencia: number | null;
  fonteReferencia: string;
  responsavelId: number | null;
  acreditacao: string;
  modelo: string | null;
  setorId: number | null;
}

export interface VariavelColetada {
  codigo: string;
  rotulo: string;
  unidade: string;
}

export interface Coletado {
  dados: DadosDoIndicador;
  variaveis: VariavelColetada[];
  /** XI23: os campos numéricos recusados pelo ponto de milhar, na ordem meta, tolerância, referência. */
  milhar: string[];
}

/** O que a edição precisa do indicador gravado (XI4, XI5). */
export interface Gravado {
  setorId: number | null;
  periodicidade: string;
  responsavelId: number | null;
}

/** input() do PHP: o texto aparado (trim do PHP), ou o padrão quando o campo não veio. */
const aparado = (v: string | undefined, padrao: string) => (v === undefined ? padrao : trimPhp(v));

/**
 * _indicators_collect_form (DI27–DI29). `gravado` (na edição) mantém o
 * setor (XI4) e o responsável (PDI24) inativos que já estavam no indicador.
 */
export async function coletarIndicador(
  req: FastifyRequest,
  c: Documentos.CamposIndicador,
  gravado: Gravado | null,
): Promise<Coletado> {
  const ctx = autenticado(req);
  const casasBrutas = c.casas === undefined ? 2 : inteiroValidado(trimPhp(c.casas));
  const dados: DadosDoIndicador = {
    nome: limparPhp(c.nome),
    periodicidade: aparado(c.periodicidade, ''),
    unidade: limparPhp(c.unidade),
    meta: limparPhp(c.meta),
    metaNumerica: null,
    direcao: aparado(c.direcao, 'higher_better'),
    tolerancia: 0,
    formula: limparPhp(c.formula),
    tipoGrafico: aparado(c.tipoGrafico, 'line'),
    categoria: limparPhp(c.categoria),
    casas: Math.max(0, Math.min(L.casasMax, casasBrutas)),
    descricao: limparPhp(c.descricao),
    variaveisLegado: limparPhp(c.variaveisLegado),
    referencia: null,
    fonteReferencia: limparPhp(c.fonteReferencia),
    responsavelId: inteiroValidado(trimPhp(c.responsavelId ?? '')) || null,
    acreditacao: limparPhp(c.acreditacao),
    modelo: limparPhp(c.modelo) || null,
    setorId: inteiroValidado(trimPhp(c.setorId ?? '')) || null,
  };
  if (dados.modelo === '0') dados.modelo = null;
  // Setor: existe, ativo, da unidade e no escopo; na edição, o setor que já
  // estava gravado continua mesmo inativo (XI4).
  if (dados.setorId) {
    const manter = gravado !== null && gravado.setorId === dados.setorId;
    const s = await acharSetorAtivo(req.server.deps.banco.db, dados.setorId, ctx.sessao.hospitalId, {
      aceitarInativo: manter,
    });
    if (!s || !setorPermitido(await escopoDe(req), dados.setorId)) dados.setorId = null;
  }
  // Responsável: um usuário ativo (o <select> do PHP só lista os ativos); na
  // edição, o que já estava gravado continua mesmo inativo (PDI24, web1-03;
  // decisão do dono de 23/12/2026 sobre vínculos inativos, plano §10, item
  // 5). Um inativo novo fica "Não definido", como o setor acima. Um id que
  // não existe segue o caminho do PHP: vai para a gravação e a chave
  // estrangeira recusa ("Erro ao criar/atualizar indicador"), sem gravar nada.
  if (dados.responsavelId) {
    const manter = gravado !== null && gravado.responsavelId === dados.responsavelId;
    if (!manter && (await usuarioInativo(req.server.deps.banco.db, dados.responsavelId)))
      dados.responsavelId = null;
  }
  const milhar: string[] = [];
  // Meta, tolerância e referência (DI28; XI23 com LEITURA_DA_META).
  const ref = trimPhp(c.referencia ?? '');
  if (ref !== '') {
    const r = D.lerMeta(ref);
    if (r.ambiguo) milhar.push(M.campoNumericoComMilhar('Referência', ref));
    dados.referencia = r.valor;
  }
  const meta = D.lerMeta(dados.meta);
  if (meta.ambiguo) milhar.push(M.campoNumericoComMilhar('Meta', dados.meta));
  dados.metaNumerica = meta.valor;
  const tolTexto = aparado(c.tolerancia, '0');
  const tol = D.lerMeta(tolTexto);
  if (tol.ambiguo) milhar.push(M.campoNumericoComMilhar('Tolerância', tolTexto));
  if (tol.valor !== null) dados.tolerancia = tol.valor;
  // Ordem: meta, tolerância, referência.
  milhar.sort((a, b) => ordemMilhar(a) - ordemMilhar(b));

  const variaveis: VariavelColetada[] = [];
  for (const v of c.variaveis ?? []) {
    const codigo = limparPhp(v.codigo);
    const rotulo = limparPhp(v.rotulo);
    const unidade = limparPhp(v.unidade ?? '');
    if (codigo === '' && rotulo === '') continue;
    variaveis.push({ codigo, rotulo, unidade });
  }
  return { dados, variaveis, milhar };
}

const ordemMilhar = (t: string) => (t.startsWith('Meta') ? 0 : t.startsWith('Tolerância') ? 1 : 2);

/** Periodicidades que a edição mantém sem escolher de novo (XI5). */
const LEGADAS = new Set(['weekly', 'quarterly', 'semester']);

/**
 * _indicators_validate (DI30), na ordem e com os textos do PHP; depois as
 * mensagens do app: ponto de milhar (XI23) e texto acima da coluna (XI19).
 * Na edição, a periodicidade legada já gravada é aceita (XI5).
 */
export function validarIndicador(col: Coletado, gravado: Gravado | null): string[] {
  const { dados: d, variaveis } = col;
  const erros: string[] = [];
  if (d.nome === '') erros.push(M.nomeObrigatorio);
  const periodicidadeOk =
    (D.PERIODICIDADES_ESCOLHIVEIS as readonly string[]).includes(d.periodicidade) ||
    (gravado !== null && LEGADAS.has(d.periodicidade) && d.periodicidade === gravado.periodicidade);
  if (!periodicidadeOk) erros.push(M.periodicidadeInvalida);
  if (!['higher_better', 'lower_better', 'target'].includes(d.direcao)) erros.push(M.direcaoInvalida);
  if (!['line', 'bar', 'area'].includes(d.tipoGrafico)) erros.push(M.tipoGraficoInvalido);
  erros.push(...col.milhar);

  const vistos: string[] = [];
  const vistosMinusculos = new Set<string>();
  variaveis.forEach((v, n) => {
    if (v.codigo === '' || v.rotulo === '') {
      erros.push(M.variavelIncompleta(n + 1));
      return;
    }
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(v.codigo)) erros.push(M.codigoInvalido(v.codigo));
    // XI18: o banco (uk_doc_indvar_code) não diferencia maiúsculas.
    const chave = v.codigo.toLowerCase();
    if (vistosMinusculos.has(chave)) erros.push(M.codigoDuplicado(v.codigo));
    vistosMinusculos.add(chave);
    if (!vistos.includes(v.codigo)) vistos.push(v.codigo);
  });

  if (d.formula !== '') {
    if (variaveis.length === 0) {
      erros.push(M.formulaSemVariaveis);
    } else {
      const e = D.validarFormula(d.formula, vistos);
      if (e) erros.push(M.formulaInvalida(e));
    }
  }

  // XI19: texto acima da coluna (o PHP só falha no banco).
  const longos: [string, string, number][] = [
    ['Nome', d.nome, L.nome],
    ['Unidade', d.unidade, L.unidade],
    ['Meta', d.meta, L.meta],
    ['Fórmula', d.formula, L.formula],
    ['Fonte', d.fonteReferencia, L.fonteReferencia],
    ['Acreditações', d.acreditacao, L.acreditacao],
    ['Categoria', d.categoria, L.categoria],
    ['Variáveis (legado)', d.variaveisLegado, L.variaveisLegado],
    ['Modelo', d.modelo ?? '', L.modelo],
  ];
  for (const [campo, valor, max] of longos) {
    if (caracteres(valor) > max) erros.push(M.campoLongo(campo, max));
  }
  for (const v of variaveis) {
    if (caracteres(v.codigo) > L.codigoVariavel)
      erros.push(M.campoLongo(`Código ${v.codigo.slice(0, 30)}`, L.codigoVariavel));
    if (caracteres(v.rotulo) > L.rotuloVariavel)
      erros.push(M.campoLongo(`Rótulo da variável ${v.codigo}`, L.rotuloVariavel));
    if (caracteres(v.unidade) > L.unidadeVariavel)
      erros.push(M.campoLongo(`Unidade da variável ${v.codigo}`, L.unidadeVariavel));
  }
  return erros;
}
