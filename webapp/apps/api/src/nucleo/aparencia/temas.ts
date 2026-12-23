/**
 * Temas salvos (docs/porte-aparencia.md AP48–AP54; core/src/Themes.php): o
 * conjunto INTEIRO dos valores da aparência numa linha de `brand_themes`,
 * no mesmo formato do PHP (values_json do json_encode com
 * JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES, is_snapshot 0/1, datas no
 * fuso -03:00), com o retorno automático antes de aplicar e a poda dos
 * retornos além dos 5 mais recentes.
 *
 * Diferenças (§5): os valores guardados são os do PORTAL (XA9); aplicar,
 * salvar o retorno e podar rodam numa transação só, com a trava da marca —
 * duas aplicações ao mesmo tempo deixam no máximo 5 retornos e um theme_id
 * coerente; o nome repetido que o banco ainda recusa (corrida entre dois
 * "Salvar") vira "Não foi possível salvar o tema." em vez de erro 500.
 */
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { brandThemes, type Db } from '@unificar/db';
import { Aparencia, inteiroPhp, trimPhp } from '@unificar/shared';
import type { Config } from '../../config';
import { agoraSaoPaulo } from '../datas';
import { tabelaAusente } from '../errosBanco';
import { gravarChave, jsonSemBarras, salvarValores, textoDoEscalarPhp } from './gravacao';
import { NumeroJson, jsonDecodePhp } from './jsonPhp';
import { lerMarca, valoresDoPortal, type Conexao, type Tx, type ValoresMarca } from './marca';

const A = Aparencia;
const L = A.LIMITES;

/** ER_DUP_ENTRY (1062): a chave única do nome recusou. */
function nomeRepetidoNoBanco(erro: unknown): boolean {
  let atual: unknown = erro;
  for (let i = 0; i < 4 && typeof atual === 'object' && atual !== null; i++) {
    const e = atual as { errno?: unknown; code?: unknown; cause?: unknown };
    if (e.errno === 1062 || e.code === 'ER_DUP_ENTRY') return true;
    atual = e.cause;
  }
  return false;
}

/** Themes::disponivel: a tabela existe? (sem ela a lista some e salvar falha, AP48) */
export async function temasDisponiveis(db: Conexao): Promise<boolean> {
  try {
    await db.select({ id: brandThemes.id }).from(brandThemes).limit(1);
    return true;
  } catch (erro) {
    if (tabelaAusente(erro)) return false;
    throw erro;
  }
}

/** Themes::values: o JSON do tema filtrado pelas chaves conhecidas (lista ou texto inválido → vazio). */
export function valoresDoTema(valuesJson: string): Partial<Record<Aparencia.ChaveMarca, unknown>> {
  const v = jsonDecodePhp(valuesJson);
  if (typeof v !== 'object' || v === null || Array.isArray(v) || v instanceof NumeroJson) return {};
  const out: Partial<Record<Aparencia.ChaveMarca, unknown>> = {};
  for (const k of A.CHAVES_MARCA) if (Object.hasOwn(v, k)) out[k] = (v as Record<string, unknown>)[k];
  return out;
}

/** (string) do PHP sobre o valor de um tema (lista vira "Array"). */
function textoDoValor(v: unknown, padrao: string): string {
  if (v === null || v === undefined) return padrao;
  if (typeof v === 'object' && !(v instanceof NumeroJson)) return 'Array';
  return textoDoEscalarPhp(v, padrao);
}

/** As três bolinhas da lista (Tokens::color, reserva #cccccc). */
export function bolinhasDoTema(valuesJson: string): [string, string, string] {
  const v = valoresDoTema(valuesJson);
  const c = (k: Aparencia.ChaveMarca) => A.cor(textoDoValor(v[k], ''), '#cccccc');
  return [c('primary'), c('accent'), c('body_bg')];
}

/**
 * As mesmas três bolinhas a partir só dos trechos do JSON que interessam
 * (JSON_EXTRACT no banco, revisão 1 carga1-05): a lista não traz mais o
 * values_json inteiro (até 64 KB de CSS e mural por tema) para desenhar três
 * cores. Cada trecho é o texto JSON do valor (ou null, chave ausente ou JSON
 * inválido; em texto, pelo CAST — o mysql2 transformaria o tipo JSON em valor
 * do JS) e passa pelo mesmo json_decode + (string) do PHP. O values_json
 * só é escrito pelo json_encode (app e PHP): chave repetida — em que o
 * MariaDB pegaria a primeira e o PHP a última — não acontece.
 */
export function bolinhasDosTrechos(trechos: readonly (string | null)[]): [string, string, string] {
  const c = (t: string | null | undefined) => {
    const v = t === null || t === undefined ? undefined : jsonDecodePhp(t);
    return A.cor(textoDoValor(v, ''), '#cccccc');
  };
  return [c(trechos[0]), c(trechos[1]), c(trechos[2])];
}

/** O trecho JSON de uma chave do values_json (NULL com JSON inválido, como o json_decode do PHP). */
const trechoDe = (chave: 'primary' | 'accent' | 'body_bg') =>
  sql<
    string | null
  >`CASE WHEN JSON_VALID(${brandThemes.valuesJson}) THEN CAST(JSON_EXTRACT(${brandThemes.valuesJson}, ${`$.${chave}`}) AS CHAR CHARACTER SET utf8mb4) END`;

/**
 * Themes::seedPresets (AP49): com a tabela vazia, os 7 temas prontos (o nome
 * é o rótulo, `values_json` = padrões + valores do tema). INSERT IGNORE: duas
 * telas abertas ao mesmo tempo não duplicam (o nome é único).
 */
export async function semearTemasProntos(db: Db): Promise<number> {
  const [linhas] = (await db.execute(sql`SELECT COUNT(*) AS n FROM brand_themes`)) as unknown as [
    { n: unknown }[],
  ];
  if (Number(linhas[0]?.n ?? 0) > 0) return 0;
  let n = 0;
  for (const [chave, pronto] of Object.entries(A.TEMAS_PRONTOS)) {
    const valores = { ...A.PADROES_MARCA, ...pronto.valores };
    await db.execute(sql`
      INSERT IGNORE INTO brand_themes (name, description, values_json, is_snapshot)
      VALUES (${pronto.rotulo}, ${A.MENSAGENS_APARENCIA.temaProntoDescricao(chave)}, ${jsonSemBarras(valores)}, 0)`);
    n++;
  }
  return n;
}

/** A lista (AP50): os próprios por id decrescente e os retornos, cada grupo até o teto (§3.1). */
export async function listarTemas(db: Db, temaEmUso: number): Promise<Aparencia.ListaTemas> {
  const colunas = {
    id: brandThemes.id,
    nome: brandThemes.name,
    descricao: brandThemes.description,
    primaria: trechoDe('primary'),
    destaque: trechoDe('accent'),
    fundo: trechoDe('body_bg'),
    retorno: brandThemes.isSnapshot,
  };
  const grupo = (retorno: boolean) =>
    db
      .select(colunas)
      .from(brandThemes)
      .where(eq(brandThemes.isSnapshot, retorno))
      .orderBy(desc(brandThemes.id))
      .limit(L.temasListados);
  const [proprios, retornos] = await Promise.all([grupo(false), grupo(true)]);
  const paraTela = (t: (typeof proprios)[number]): Aparencia.TemaNaLista => ({
    id: t.id,
    nome: t.nome,
    descricao: t.descricao,
    retorno: t.retorno,
    bolinhas: bolinhasDosTrechos([t.primaria, t.destaque, t.fundo]),
    emUso: t.id === temaEmUso,
  });
  return { disponivel: true, proprios: proprios.map(paraTela), retornos: retornos.map(paraTela) };
}

/** brand.theme_id como o PHP lê ((int) de Settings::get, padrão "0"). */
export function temaEmUsoDe(gravadas: ReadonlyMap<string, string>): number {
  return inteiroPhp(gravadas.get(A.SETTINGS_MARCA.temaEmUso) ?? '0');
}

async function nomeExiste(db: Conexao, nome: string): Promise<boolean> {
  const [r] = await db
    .select({ id: brandThemes.id })
    .from(brandThemes)
    .where(eq(brandThemes.name, nome))
    .limit(1);
  return r !== undefined;
}

/**
 * Themes::save (AP51): o nome aparado até 80 (vazio → "Tema dd/mm/aaaa
 * hh:mm"); repetido → "<nome até 74> (n)" a partir de 2, até a 51ª
 * tentativa (o mesmo laço do PHP); descrição aparada até 255 ou NULL (o `?:`
 * do PHP: "" e "0" viram NULL); os valores do PORTAL (XA9). Com `retorno`,
 * poda os retornos além dos 5 mais recentes. Devolve o id, ou 0.
 */
export async function salvarTema(
  db: Conexao,
  opcoes: {
    nome: string;
    descricao: string;
    retorno: boolean;
    autor: number | null;
    valores: ValoresMarca;
    agora?: Date;
  },
): Promise<{ id: number; nome: string }> {
  const aparado = trimPhp(opcoes.nome);
  const base =
    aparado !== ''
      ? A.cortarPontos(aparado, L.nomeTema)
      : `Tema ${dataHora(opcoes.agora ?? new Date(), true)}`;
  let nome = base;
  for (let i = 2; await nomeExiste(db, nome); i++) {
    nome = `${A.cortarPontos(base, L.baseNomeRepetido)} (${i})`;
    if (i > L.tentativasNomeRepetido) break;
  }
  const descricao = A.cortarPontos(trimPhp(opcoes.descricao), L.descricaoTema);
  let id: number;
  try {
    // Só as colunas que o PHP grava (Themes::save), num INSERT explícito
    // (revisão 1, carga1-03): o db.insert do Drizzle cita TODAS as colunas
    // (id, created_at e applied_at com DEFAULT), e o GRANT por coluna
    // planejado (§3.8) recusava com 1143 — salvar e aplicar tema davam 500.
    const [r] = (await db.execute(sql`
      INSERT INTO brand_themes (name, description, values_json, is_snapshot, created_by)
      VALUES (${nome}, ${descricao === '' || descricao === '0' ? null : descricao},
              ${jsonSemBarras(opcoes.valores)}, ${opcoes.retorno ? 1 : 0}, ${opcoes.autor})`)) as unknown as [
      { insertId: number },
    ];
    id = r.insertId;
  } catch (erro) {
    if (nomeRepetidoNoBanco(erro)) return { id: 0, nome };
    throw erro;
  }
  if (opcoes.retorno) await podarRetornos(db);
  return { id, nome };
}

/** Themes::podaSnapshots: só os 5 retornos mais recentes ficam. */
async function podarRetornos(db: Conexao): Promise<void> {
  const velhos = await db
    .select({ id: brandThemes.id })
    .from(brandThemes)
    .where(eq(brandThemes.isSnapshot, true))
    .orderBy(desc(brandThemes.id))
    .limit(50)
    .offset(L.retornosGuardados);
  for (const v of velhos) {
    await db.delete(brandThemes).where(and(eq(brandThemes.id, v.id), eq(brandThemes.isSnapshot, true)));
  }
}

/** date('d/m/Y H:i') (com ano) ou date('d/m H:i') no fuso de São Paulo. */
function dataHora(agora: Date, comAno: boolean): string {
  const t = agoraSaoPaulo(agora); // AAAA-MM-DD hh:mm:ss
  const d = `${t.slice(8, 10)}/${t.slice(5, 7)}`;
  return `${comAno ? `${d}/${t.slice(0, 4)}` : d} ${t.slice(11, 16)}`;
}

export type ResultadoAplicar =
  | { ok: true; retornoId: number; nome: string; valoresAntes: ValoresMarca; valoresDepois: ValoresMarca }
  | { ok: false; erro: 'nao_encontrado' | 'vazio' };

/**
 * Themes::apply (AP52), dentro da transação com a trava da marca: o retorno
 * ("Antes de \"<nome até 40>\" — dd/mm hh:mm", ou "Antes de o tema anterior
 * — …" quando o aplicado já é um retorno), a poda, o conjunto COMPLETO pela
 * validação (chave ausente = o padrão; imagens não mudam), applied_at e
 * brand.theme_id.
 */
export async function aplicarTema(
  tx: Tx,
  config: Pick<Config, 'DB_CONFIGURACOES_PELA_VISAO'>,
  id: number,
  autor: number | null,
  agora = new Date(),
): Promise<ResultadoAplicar> {
  const [tema] = await tx
    .select({ nome: brandThemes.name, valuesJson: brandThemes.valuesJson })
    .from(brandThemes)
    .where(eq(brandThemes.id, id))
    .limit(1);
  if (!tema) return { ok: false, erro: 'nao_encontrado' };
  const valores = valoresDoTema(tema.valuesJson);
  if (Object.keys(valores).length === 0) return { ok: false, erro: 'vazio' };

  const atuais = valoresDoPortal((await lerMarca(tx, null)).gravadas);
  const alvo = tema.nome.startsWith('Antes de ')
    ? 'o tema anterior'
    : `"${A.cortarPontos(tema.nome, L.nomeNoRetorno)}"`;
  const retorno = await salvarTema(tx, {
    nome: `Antes de ${alvo} — ${dataHora(agora, false)}`,
    descricao: A.MENSAGENS_APARENCIA.temaRetornoDescricao,
    retorno: true,
    autor,
    valores: atuais,
    agora,
  });

  const completo: Record<string, string> = {};
  for (const k of A.CHAVES_MARCA) completo[k] = textoDoValor(valores[k], A.PADROES_MARCA[k]);
  const { antes, depois } = await salvarValores(tx, config, completo);

  await tx
    .update(brandThemes)
    .set({ appliedAt: sql`NOW()` })
    .where(eq(brandThemes.id, id));
  await gravarChave(tx, config, A.SETTINGS_MARCA.temaEmUso, String(id));
  return { ok: true, retornoId: retorno.id, nome: tema.nome, valoresAntes: antes, valoresDepois: depois };
}

/** Themes::delete (AP53): apaga (inclusive um retorno); devolve se apagou. */
export async function excluirTema(db: Db, id: number): Promise<boolean> {
  const [r] = await db.delete(brandThemes).where(eq(brandThemes.id, id));
  return r.affectedRows > 0;
}

/** Os valores de um tema para a amostra (AP54, XA11): normalizeAll, auto → claro; null = não existe. */
/**
 * A amostra de um tema (core_admin_appearance_theme_preview): os valores
 * do tema pela normalização da pré-visualização (Branding::normalizeAll), com
 * as imagens gravadas; o modo automático vira o claro (a amostra não segue o
 * aparelho).
 */
export function amostraDoTema(
  valuesJson: string,
  imagens: Pick<ValoresMarca, 'logo' | 'logo_light' | 'favicon' | 'login_bg'>,
  filtros: Aparencia.FiltrosDaMarca,
): ValoresMarca {
  const entrada: Record<string, string> = {};
  for (const [k, v] of Object.entries(valoresDoTema(valuesJson))) entrada[k] = textoDoValor(v, '');
  const valores = A.normalizarTudo(entrada, imagens, filtros);
  if (valores.theme_mode === 'auto') valores.theme_mode = 'claro';
  return valores;
}

export async function valoresParaAmostra(
  db: Db,
  id: number,
  imagens: Pick<ValoresMarca, 'logo' | 'logo_light' | 'favicon' | 'login_bg'>,
  filtros: Aparencia.FiltrosDaMarca,
): Promise<{ nome: string; valores: ValoresMarca } | null> {
  const [tema] = await db
    .select({ nome: brandThemes.name, valuesJson: brandThemes.valuesJson })
    .from(brandThemes)
    .where(and(eq(brandThemes.id, id), gt(brandThemes.id, 0)))
    .limit(1);
  if (!tema) return null;
  return { nome: tema.nome, valores: amostraDoTema(tema.valuesJson, imagens, filtros) };
}
