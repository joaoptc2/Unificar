/**
 * Leituras da Busca Fonada da CCIH (docs/porte-enfermagem.md, §3.4 e XE7):
 * cada tela lê SÓ as colunas que mostra ou que as regras precisam — painel
 * e lista sem observações, e-mail nem avaliação; o relatório sem nome,
 * celular, e-mail, médico, procedimento nem observações, em lotes de 1 000
 * por id; as tentativas em bloco só com cirurgia_id, fase, data, resultado e
 * sucesso. O PHP fazia `SELECT *` de todas as cirurgias e tentativas a cada
 * abertura do painel, da lista e do relatório.
 *
 * Igualdade e LIKE seguem a collation utf8mb4_unicode_ci das tabelas (sem
 * caixa nem acento, EF84), como no PHP: as comparações ficam no banco.
 */
import { and, asc, between, desc, eq, gt, gte, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import { enfCirurgias, enfMedicos, enfProcedimentos, enfTentativas, type Db } from '@unificar/db';
import { Enfermagem } from '@unificar/shared';
import { lerConfiguracoes } from '../../nucleo/settings';
import { lerExigeTodas, lerResultadosQueEncerram, type ConfigRegras, type LeituraEncerram } from './regras';

const E = Enfermagem;

/** Tamanho dos lotes de ids (tentativas em bloco e relatório). */
export const LOTE_IDS = 1000;

// ---------------------------------------------------------------------------
// Configuração (settings)
// ---------------------------------------------------------------------------

export interface ConfigLida extends ConfigRegras {
  leitura: LeituraEncerram;
}

/** enf.resultados_encerram e enf.questionario_exige_todas, lidos a cada pedido (como o PHP). */
export async function lerConfigRegras(db: Db): Promise<ConfigLida> {
  const C = E.CONFIGURACOES_ENFERMAGEM;
  const mapa = await lerConfiguracoes(db, [C.resultadosEncerram.chave, C.questionarioExigeTodas.chave]);
  const leitura = lerResultadosQueEncerram(mapa.get(C.resultadosEncerram.chave));
  return {
    leitura,
    encerram: leitura.validos,
    exigeTodas: lerExigeTodas(mapa.get(C.questionarioExigeTodas.chave)),
  };
}

// ---------------------------------------------------------------------------
// Colunas
// ---------------------------------------------------------------------------

/** O que enf_derivar e enf_contar leem de uma cirurgia (sem dado de identificação). */
const colunasDerivacao = {
  id: enfCirurgias.id,
  dataCirurgia: enfCirurgias.dataCirurgia,
  protese: enfCirurgias.protese,
  prazoDias: enfCirurgias.prazoDias,
  contatoData: enfCirurgias.contatoData,
  febre: enfCirurgias.febre,
  vermelhidao: enfCirurgias.vermelhidao,
  dor: enfCirurgias.dor,
  secrecao: enfCirurgias.secrecao,
  feridaAbriu: enfCirurgias.feridaAbriu,
  antibiotico: enfCirurgias.antibiotico,
  retornoMedico: enfCirurgias.retornoMedico,
  contato60Data: enfCirurgias.contato60Data,
  contato60Resultado: enfCirurgias.contato60Resultado,
  contato60Sinais: enfCirurgias.contato60Sinais,
  contato90Data: enfCirurgias.contato90Data,
  contato90Resultado: enfCirurgias.contato90Resultado,
  contato90Sinais: enfCirurgias.contato90Sinais,
};

/** Painel: a derivação mais o que a fila e os alertas mostram. */
const colunasPainel = {
  ...colunasDerivacao,
  paciente: enfCirurgias.paciente,
  procedimento: enfCirurgias.procedimento,
  celular: enfCirurgias.celular,
};

/** Lista: a derivação mais as colunas da tabela (EF36). */
const colunasLista = {
  ...colunasDerivacao,
  paciente: enfCirurgias.paciente,
  medico: enfCirurgias.medico,
  procedimento: enfCirurgias.procedimento,
};

/** Relatório: a derivação mais a avaliação da CCIH (EF23). */
const colunasRelatorio = {
  ...colunasDerivacao,
  classificacao: enfCirurgias.classificacao,
  notificado: enfCirurgias.notificado,
};

/** Ficha: a linha sem created_by, created_at e updated_at (a tela do PHP não mostra). */
const colunasFicha = {
  ...colunasDerivacao,
  paciente: enfCirurgias.paciente,
  medico: enfCirurgias.medico,
  procedimento: enfCirurgias.procedimento,
  celular: enfCirurgias.celular,
  email: enfCirurgias.email,
  contatoResultado: enfCirurgias.contatoResultado,
  observacoes: enfCirurgias.observacoes,
  classificacao: enfCirurgias.classificacao,
  dataDiagnostico: enfCirurgias.dataDiagnostico,
  notificado: enfCirurgias.notificado,
  responsavelCcih: enfCirurgias.responsavelCcih,
};

export type LinhaDerivacao = NonNullable<Awaited<ReturnType<typeof travarCirurgia>>>;
export type LinhaPainel = Awaited<ReturnType<typeof cirurgiasDoPainel>>[number];
export type LinhaLista = Awaited<ReturnType<typeof listarDoFiltro>>[number];
export type LinhaRelatorio = Awaited<ReturnType<typeof loteDoRelatorio>>[number];
export type LinhaFicha = NonNullable<Awaited<ReturnType<typeof fichaDaCirurgia>>>;

/**
 * A linha da cirurgia com o que as regras leem, travada até o fim da
 * transação: duas gravações na mesma ficha ficam em sequência, e a conferência
 * (status, prótese, data) usa o que está gravado na hora de gravar.
 */
export async function travarCirurgia(tx: Db, id: number) {
  const [c] = await tx
    .select(colunasDerivacao)
    .from(enfCirurgias)
    .where(eq(enfCirurgias.id, id))
    .limit(1)
    .for('update');
  return c ?? null;
}

/** As tentativas de uma cirurgia (para as regras), por data e id. */
export function tentativasParaRegras(db: Db, id: number) {
  return db
    .select({
      fase: enfTentativas.fase,
      data: enfTentativas.data,
      resultado: enfTentativas.resultado,
      sucesso: enfTentativas.sucesso,
    })
    .from(enfTentativas)
    .where(eq(enfTentativas.cirurgiaId, id))
    .orderBy(asc(enfTentativas.data), asc(enfTentativas.id));
}

// ---------------------------------------------------------------------------
// Tentativas em bloco (enf_tentativas_mapa, lib.php:626-642)
// ---------------------------------------------------------------------------

export interface TentativaLeve {
  cirurgiaId: number;
  fase: 'd30' | 'd60' | 'd90';
  data: string;
  resultado: string;
  sucesso: number;
}

/** As tentativas das cirurgias pedidas, por data e id, agrupadas por cirurgia (lotes de 1 000 ids). */
export async function tentativasEmBloco(
  db: Db,
  ids: readonly number[],
): Promise<Map<number, TentativaLeve[]>> {
  const mapa = new Map<number, TentativaLeve[]>();
  for (let i = 0; i < ids.length; i += LOTE_IDS) {
    const lote = ids.slice(i, i + LOTE_IDS);
    const linhas = await db
      .select({
        cirurgiaId: enfTentativas.cirurgiaId,
        fase: enfTentativas.fase,
        data: enfTentativas.data,
        resultado: enfTentativas.resultado,
        sucesso: enfTentativas.sucesso,
      })
      .from(enfTentativas)
      .where(inArray(enfTentativas.cirurgiaId, lote))
      .orderBy(asc(enfTentativas.data), asc(enfTentativas.id));
    for (const t of linhas) {
      const grupo = mapa.get(t.cirurgiaId);
      if (grupo) grupo.push(t);
      else mapa.set(t.cirurgiaId, [t]);
    }
  }
  return mapa;
}

// ---------------------------------------------------------------------------
// Painel (EF25-EF30, XE2)
// ---------------------------------------------------------------------------

/** As cirurgias da janela de vigilância (data ≥ desde), na ordem do banco (id). */
export function cirurgiasDoPainel(db: Db, desde: string) {
  return db
    .select(colunasPainel)
    .from(enfCirurgias)
    .where(gte(enfCirurgias.dataCirurgia, desde))
    .orderBy(asc(enfCirurgias.id));
}

// ---------------------------------------------------------------------------
// Lista (EF31-EF33)
// ---------------------------------------------------------------------------

/** Os filtros que vão ao banco (os "duros" do PHP, pacientes.php:23-43) e a janela (PE1). */
export interface FiltroBanco {
  /** Já aparada; vazia = sem busca. */
  busca: string;
  protese: 0 | 1 | null;
  procedimento: string;
  medico: string;
  periodo: { inicio: string; fim: string } | null;
  /** Primeiro dia da janela de vigilância; null = sem janela. */
  desde: string | null;
}

/** '%termo%' com \, % e _ escapados, como o str_replace de pacientes.php:27. */
export function padraoDeBusca(busca: string): string {
  return `%${busca.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function condicoes(f: FiltroBanco): SQL | undefined {
  const partes: (SQL | undefined)[] = [];
  if (f.busca !== '') {
    const p = padraoDeBusca(f.busca);
    partes.push(
      or(like(enfCirurgias.paciente, p), like(enfCirurgias.medico, p), like(enfCirurgias.celular, p)),
    );
  }
  if (f.protese !== null) partes.push(eq(enfCirurgias.protese, f.protese));
  if (f.procedimento !== '') partes.push(eq(enfCirurgias.procedimento, f.procedimento));
  if (f.medico !== '') partes.push(eq(enfCirurgias.medico, f.medico));
  if (f.periodo) partes.push(between(enfCirurgias.dataCirurgia, f.periodo.inicio, f.periodo.fim));
  if (f.desde) partes.push(gte(enfCirurgias.dataCirurgia, f.desde));
  return partes.length > 0 ? and(...partes) : undefined;
}

export async function contarDoFiltro(db: Db, f: FiltroBanco): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`COUNT(*)` })
    .from(enfCirurgias)
    .where(condicoes(f));
  return Number(r?.n ?? 0);
}

/** As linhas do filtro, por data da cirurgia e id decrescentes; com limite, só a página. */
export function listarDoFiltro(db: Db, f: FiltroBanco, pagina?: { limite: number; deslocamento: number }) {
  const q = db
    .select(colunasLista)
    .from(enfCirurgias)
    .where(condicoes(f))
    .orderBy(desc(enfCirurgias.dataCirurgia), desc(enfCirurgias.id));
  return pagina ? q.limit(pagina.limite).offset(pagina.deslocamento) : q;
}

// ---------------------------------------------------------------------------
// Ficha (EF37-EF40)
// ---------------------------------------------------------------------------

export async function fichaDaCirurgia(db: Db, id: number) {
  const [c] = await db.select(colunasFicha).from(enfCirurgias).where(eq(enfCirurgias.id, id)).limit(1);
  return c ?? null;
}

/** O histórico da ficha (paciente.php:323-336), por data e id. */
export function tentativasDaFicha(db: Db, id: number) {
  return db
    .select({
      id: enfTentativas.id,
      fase: enfTentativas.fase,
      data: enfTentativas.data,
      resultado: enfTentativas.resultado,
      sucesso: enfTentativas.sucesso,
      observacao: enfTentativas.observacao,
    })
    .from(enfTentativas)
    .where(eq(enfTentativas.cirurgiaId, id))
    .orderBy(asc(enfTentativas.data), asc(enfTentativas.id));
}

/** A cirurgia existe? (para a ordem 403 → 404, XE18) */
export async function cirurgiaExiste(db: Db, id: number): Promise<boolean> {
  const [c] = await db
    .select({ id: enfCirurgias.id })
    .from(enfCirurgias)
    .where(eq(enfCirurgias.id, id))
    .limit(1);
  return Boolean(c);
}

// ---------------------------------------------------------------------------
// Opções (EF21, EF22)
// ---------------------------------------------------------------------------

/** enf_procedimentos(): os ativos (ou todos), por ordem e nome. */
export function procedimentos(db: Db, somenteAtivos: boolean) {
  return db
    .select({
      id: enfProcedimentos.id,
      nome: enfProcedimentos.nome,
      protesePadrao: enfProcedimentos.protesePadrao,
      ativo: enfProcedimentos.ativo,
    })
    .from(enfProcedimentos)
    .where(somenteAtivos ? eq(enfProcedimentos.ativo, 1) : undefined)
    .orderBy(asc(enfProcedimentos.ordem), asc(enfProcedimentos.nome));
}

/** Os nomes ativos da lista de médicos (por ordem, nome) e os já usados nas cirurgias (DISTINCT). */
export async function nomesDeMedicos(db: Db): Promise<{ ativos: string[]; usados: string[] }> {
  const ativos = await db
    .select({ nome: enfMedicos.nome })
    .from(enfMedicos)
    .where(eq(enfMedicos.ativo, 1))
    .orderBy(asc(enfMedicos.ordem), asc(enfMedicos.nome));
  const usados = await db
    .selectDistinct({ medico: enfCirurgias.medico })
    .from(enfCirurgias)
    .orderBy(asc(enfCirurgias.medico));
  return { ativos: ativos.map((m) => m.nome), usados: usados.map((u) => u.medico) };
}

/** Todos os médicos da lista (as Listas, config.php:57). */
export function medicos(db: Db) {
  return db
    .select({ id: enfMedicos.id, nome: enfMedicos.nome, ativo: enfMedicos.ativo })
    .from(enfMedicos)
    .orderBy(asc(enfMedicos.ordem), asc(enfMedicos.nome));
}

// ---------------------------------------------------------------------------
// Relatório (EF23, XE7)
// ---------------------------------------------------------------------------

function loteDoRelatorio(db: Db, depoisDe: number) {
  return db
    .select(colunasRelatorio)
    .from(enfCirurgias)
    .where(gt(enfCirurgias.id, depoisDe))
    .orderBy(asc(enfCirurgias.id))
    .limit(LOTE_IDS);
}

/**
 * Percorre TODAS as cirurgias em lotes de 1 000 por id, com as tentativas de
 * cada lote, e entrega cada uma ao visitante (o relatório conta o mês e o
 * acumulado numa passada só).
 */
export async function percorrerParaRelatorio(
  db: Db,
  visitar: (c: LinhaRelatorio, tentativas: readonly TentativaLeve[]) => void,
): Promise<void> {
  let ultimo = 0;
  for (;;) {
    const lote = await loteDoRelatorio(db, ultimo);
    if (lote.length === 0) return;
    const mapa = await tentativasEmBloco(
      db,
      lote.map((c) => c.id),
    );
    for (const c of lote) visitar(c, mapa.get(c.id) ?? []);
    if (lote.length < LOTE_IDS) return;
    ultimo = lote[lote.length - 1]!.id;
  }
}
