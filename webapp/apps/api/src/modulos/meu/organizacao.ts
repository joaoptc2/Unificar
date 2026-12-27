/**
 * Hoje, agenda, notas e tarefas do Meu espaço (docs/porte-meu-espaco.md
 * MS10–MS53): as consultas de lib.php e os POSTs de agenda.php, notas.php e
 * tarefas.php. Toda consulta e toda escrita levam `user_id = ?` no WHERE
 * (MS3): o id vem da sessão, nunca do pedido. Id de outra pessoa ou
 * inexistente → 404 com o mesmo texto (XMS17), sem revelar que existe.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { semTagsPhp, sanitizarHtml } from '@unificar/documentos';
import { Meu, trimPhp } from '@unificar/shared';
import { afetadas, idInserido, invalido, linhas, naoEncontrado, type Eu } from './comum';

const M = Meu.MENSAGENS_MEU;
const N = Meu.NOVAS_MENSAGENS_MEU;
const L = Meu.LIMITES_MEU;

// ---------------------------------------------------------------- linhas

interface LinhaEvento {
  id: number;
  titulo: string;
  descricao: string | null;
  local: string | null;
  inicio: string;
  fim: string;
  dia_inteiro: number;
  cor: string | null;
  lembrete_min: number | null;
  lembrete_em: string | null;
}

interface LinhaNota {
  id: number;
  titulo: string | null;
  conteudo: string | null;
  cor: string | null;
  fixada: number;
  arquivada: number;
  updated_at: string;
}

interface LinhaTarefa {
  id: number;
  titulo: string;
  detalhe: string | null;
  prazo: string | null;
  prioridade: Meu.Prioridade;
  situacao: Meu.SituacaoTarefa;
  concluida_em: string | null;
  origem: string | null;
  origem_id: number | null;
}

export function eventoDaLinha(l: LinhaEvento): Meu.EventoResposta {
  return { ...itemAgendaDaLinha(l), descricao: l.descricao };
}

/** O compromisso das listas: sem a descrição (revisão 1, carga1-05 estendido). */
function itemAgendaDaLinha(l: Omit<LinhaEvento, 'descricao'>): Meu.ItemAgenda {
  return {
    id: Number(l.id),
    titulo: l.titulo,
    local: l.local,
    inicio: l.inicio,
    fim: l.fim,
    diaInteiro: Number(l.dia_inteiro) === 1,
    cor: l.cor,
    lembreteMin: l.lembrete_min === null ? null : Number(l.lembrete_min),
    lembreteEm: l.lembrete_em,
  };
}

function notaDaLinha(l: LinhaNota): Meu.NotaResposta {
  return {
    id: Number(l.id),
    titulo: l.titulo,
    conteudo: l.conteudo,
    cor: l.cor,
    fixada: Number(l.fixada) === 1,
    arquivada: Number(l.arquivada) === 1,
    atualizadaEm: l.updated_at,
  };
}

function tarefaDaLinha(l: LinhaTarefa): Meu.TarefaResposta {
  return {
    id: Number(l.id),
    titulo: l.titulo,
    detalhe: l.detalhe,
    prazo: l.prazo,
    prioridade: l.prioridade,
    situacao: l.situacao,
    concluidaEm: l.concluida_em,
    origem: l.origem,
    origemId: l.origem_id === null ? null : Number(l.origem_id),
  };
}

const COLUNAS_EVENTO = sql.raw(
  'id, titulo, descricao, local, inicio, fim, dia_inteiro, cor, lembrete_min, lembrete_em',
);
/** As listas (agenda e Hoje) não leem a descrição, que não mostram (revisão 1, carga1-05 estendido). */
const COLUNAS_ITEM_AGENDA = sql.raw(
  'id, titulo, local, inicio, fim, dia_inteiro, cor, lembrete_min, lembrete_em',
);
const COLUNAS_TAREFA = sql.raw(
  'id, titulo, detalhe, prazo, prioridade, situacao, concluida_em, origem, origem_id',
);

// ---------------------------------------------------------------- consultas de lib.php

/** O piso de `inicio` da consulta de um período (revisão 2, carga2-02). */
function pisoDoInicio(de: string): string {
  return `${Meu.somarMinutos(de, -L.diasAntesDoPeriodo * 24 * 60).slice(0, 10)} 00:00:00`;
}

/**
 * meu_eventos: os compromissos que TOCAM o intervalo, dia inteiro primeiro
 * (MS23). Revisão 2 (carga2-02; XMS36): no máximo
 * L.compromissosPorResposta (`cortado` diz se havia mais) e com o piso de
 * `inicio` (o compromisso dura no máximo um dia).
 */
export async function eventosDoPeriodo(
  db: Db,
  eu: number,
  de: string,
  ate: string,
): Promise<{ eventos: Meu.ItemAgenda[]; cortado: boolean }> {
  const teto = L.compromissosPorResposta;
  const r = await db.execute(sql`
    SELECT ${COLUNAS_ITEM_AGENDA} FROM meu_eventos
     WHERE user_id = ${eu} AND inicio >= ${pisoDoInicio(de)} AND inicio <= ${ate} AND fim >= ${de}
     ORDER BY dia_inteiro DESC, inicio, id
     LIMIT ${sql.raw(String(teto + 1))}`);
  const todas = linhas<Omit<LinhaEvento, 'descricao'>>(r);
  return { eventos: todas.slice(0, teto).map(itemAgendaDaLinha), cortado: todas.length > teto };
}

/** Quantos compromissos tocam o intervalo (o total do período quando a lista foi cortada). */
async function contarNoPeriodo(db: Db, eu: number, de: string, ate: string): Promise<number> {
  const [c] = linhas<{ c: number }>(
    await db.execute(sql`
      SELECT COUNT(*) AS c FROM meu_eventos
       WHERE user_id = ${eu} AND inicio >= ${pisoDoInicio(de)} AND inicio <= ${ate} AND fim >= ${de}`),
  );
  return Number(c?.c ?? 0);
}

/**
 * Uma página de uma lista por ORÇAMENTO DE BYTES (revisão 1, carga1-05
 * estendido às notas e às tarefas abertas). `tamanhos` é a consulta da lista
 * que devolve só `id` e `bytes` (o tamanho do texto), já na ordem dela: a
 * página leva o primeiro item sempre e os seguintes enquanto o texto somado
 * couber em LIMITES_MEU.bytesPorPaginaDaLista, até `porPagina` itens. Quem
 * chama lê depois só os itens escolhidos, inteiros.
 */
async function paginaPorBytes(
  db: Db,
  tamanhos: SQL,
  inicio: number,
  porPagina: number,
): Promise<{ ids: number[]; temMais: boolean }> {
  const r = await db.execute(
    sql`${tamanhos} LIMIT ${sql.raw(String(porPagina + 1))} OFFSET ${sql.raw(String(inicio))}`,
  );
  const lidas = linhas<{ id: number; bytes: number | string | null }>(r);
  const ids: number[] = [];
  let soma = 0;
  for (const l of lidas.slice(0, porPagina)) {
    const b = Number(l.bytes ?? 0);
    if (ids.length > 0 && soma + b > L.bytesPorPaginaDaLista) break;
    ids.push(Number(l.id));
    soma += b;
  }
  return { ids, temMais: lidas.length > ids.length };
}

const listaDeIds = (ids: number[]) =>
  sql.join(
    ids.map((i) => sql`${i}`),
    sql`, `,
  );

/** meu_tarefas_abertas: sem prazo por último, prazo, prioridade alta/normal/baixa, ordem, id (MS12). */
export async function tarefasAbertas(db: Db, eu: number, limite = 0): Promise<Meu.TarefaResposta[]> {
  const lim = limite > 0 ? sql.raw(` LIMIT ${Math.trunc(limite)}`) : sql.raw('');
  const r = await db.execute(sql`
    SELECT ${COLUNAS_TAREFA} FROM meu_tarefas
     WHERE user_id = ${eu} AND situacao <> 'concluida'
     ORDER BY (prazo IS NULL), prazo, FIELD(prioridade,'alta','normal','baixa'), ordem, id${lim}`);
  return linhas<LinhaTarefa>(r).map(tarefaDaLinha);
}

/** meu_notas: fixadas primeiro, depois as mexidas mais recentemente (MS40). */
export async function notasDaPessoa(
  db: Db,
  eu: number,
  arquivadas: boolean,
  limite = 0,
): Promise<Meu.NotaResposta[]> {
  const lim = limite > 0 ? sql.raw(` LIMIT ${Math.trunc(limite)}`) : sql.raw('');
  const r = await db.execute(sql`
    SELECT id, titulo, conteudo, cor, fixada, arquivada, updated_at FROM meu_notas
     WHERE user_id = ${eu} AND arquivada = ${arquivadas ? 1 : 0}
     ORDER BY fixada DESC, updated_at DESC${lim}`);
  return linhas<LinhaNota>(r).map(notaDaLinha);
}

// ---------------------------------------------------------------- Hoje

export interface PermissoesHoje {
  agenda: boolean;
  tarefas: boolean;
  notas: boolean;
  solicitacoes: boolean;
}

/** hoje.php (MS10–MS13), com "agora" e "vencidas" corrigidos (XMS16). */
export async function hoje(
  db: Db,
  eu: Eu,
  pode: PermissoesHoje,
  agora: { dia: string; hora: number; dataHora: string },
): Promise<Meu.HojeResposta> {
  const de = `${agora.dia} 00:00:00`;
  const ate = `${agora.dia} 23:59:59`;

  let agenda: Meu.HojeResposta['agenda'] = null;
  if (pode.agenda) {
    agenda = (await eventosDoPeriodo(db, eu.id, de, ate)).eventos.map((e) => ({
      ...e,
      agora: !e.diaInteiro && e.inicio <= agora.dataHora && e.fim >= agora.dataHora,
    }));
  }

  let tarefas: Meu.HojeResposta['tarefas'] = null;
  let vencidas: number | null = null;
  if (pode.tarefas) {
    tarefas = (await tarefasAbertas(db, eu.id, L.tarefasNoHoje)).map((t) => ({
      id: t.id,
      titulo: t.titulo,
      prazo: t.prazo,
      prioridade: t.prioridade,
      estadoPrazo: Meu.estadoDoPrazo(t.prazo, agora.dia),
    }));
    const [c] = linhas<{ c: number }>(
      await db.execute(sql`
        SELECT COUNT(*) AS c FROM meu_tarefas
         WHERE user_id = ${eu.id} AND situacao <> 'concluida' AND prazo IS NOT NULL AND prazo < ${agora.dia}`),
    );
    vencidas = Number(c?.c ?? 0);
  }

  let notas: Meu.HojeResposta['notas'] = null;
  if (pode.notas) {
    notas = (await notasDaPessoa(db, eu.id, false, L.notasNoHoje)).map((n) => ({
      id: n.id,
      titulo: n.titulo,
      cor: n.cor,
      trecho: Array.from(trimPhp(semTagsPhp(n.conteudo ?? '')))
        .slice(0, L.caracteresTrechoNota)
        .join(''),
      fixada: n.fixada,
      atualizadaEm: n.atualizadaEm,
    }));
  }

  return {
    saudacao: Meu.saudacao(agora.hora),
    primeiroNome: Meu.primeiroNome(eu.nome),
    data: Meu.primeiraMaiuscula(Meu.dataPorExtenso(agora.dia)),
    dia: agora.dia,
    pendentesRecebidas: pode.solicitacoes ? await pendentesRecebidas(db, eu.id) : null,
    tarefasVencidas: vencidas,
    agenda,
    tarefas,
    notas,
  };
}

/** meu_solicitacoes_pendentes: recebidas esperando resposta (MS57, MS70). */
export async function pendentesRecebidas(db: Db, eu: number): Promise<number> {
  const [c] = linhas<{ c: number }>(
    await db.execute(
      sql`SELECT COUNT(*) AS c FROM meu_solicitacoes WHERE destinatario_id = ${eu} AND situacao = 'pendente'`,
    ),
  );
  return Number(c?.c ?? 0);
}

// ---------------------------------------------------------------- agenda

/** GET da agenda (MS21–MS29): período, rótulo, total, compromissos e a distribuição por dia. */
export async function agenda(
  db: Db,
  eu: number,
  consulta: Meu.ConsultaAgenda,
  hojeIso: string,
): Promise<Meu.AgendaResposta> {
  const p = Meu.periodoDaAgenda(consulta, hojeIso);
  const { eventos, cortado } = await eventosDoPeriodo(db, eu, p.de, p.ate);
  const total = !cortado
    ? Meu.totalDoPeriodo(eventos, p)
    : p.mesDe !== null && p.mesAte !== null
      ? await contarNoPeriodo(db, eu, p.mesDe, p.mesAte)
      : await contarNoPeriodo(db, eu, p.de, p.ate);
  return {
    vista: p.vista,
    base: p.base,
    ref: p.ref,
    de: p.de,
    ate: p.ate,
    anterior: p.anterior,
    proximo: p.proximo,
    rotulo: p.rotulo,
    totalNoPeriodo: total,
    cortado,
    eventos,
    porDia: Meu.distribuirPorDia(eventos, p.de, p.ate),
  };
}

export async function evento(db: Db, eu: number, id: number): Promise<Meu.EventoResposta> {
  const [l] = linhas<LinhaEvento>(
    await db.execute(sql`SELECT ${COLUNAS_EVENTO} FROM meu_eventos WHERE id = ${id} AND user_id = ${eu}`),
  );
  if (!l) throw naoEncontrado(N.compromissoNaoEncontrado);
  return eventoDaLinha(l);
}

function eventoValido(entrada: Meu.EventoEntrada): Meu.EventoNormalizado {
  const r = Meu.normalizarEvento(entrada);
  if (!r.ok) throw invalido(r.erro);
  return r.valores;
}

/** Criar compromisso (agenda.php:23-56), com o teto de compromissos por pessoa (revisão 2, carga2-02). */
export async function criarEvento(db: Db, eu: number, entrada: Meu.EventoEntrada): Promise<number> {
  const v = eventoValido(entrada);
  const [c] = linhas<{ c: number }>(
    await db.execute(sql`SELECT COUNT(*) AS c FROM meu_eventos WHERE user_id = ${eu}`),
  );
  if (Number(c?.c ?? 0) >= L.compromissosPorPessoa) {
    throw invalido(N.compromissosDemais(L.compromissosPorPessoa));
  }
  const r = await db.execute(sql`
    INSERT INTO meu_eventos (user_id, titulo, descricao, local, inicio, fim, dia_inteiro, cor, lembrete_min, lembrete_em)
    VALUES (${eu}, ${v.titulo}, ${v.descricao}, ${v.local}, ${v.inicio}, ${v.fim}, ${v.diaInteiro}, ${v.cor},
            ${v.lembreteMin}, ${v.lembreteEm})`);
  return idInserido(r);
}

/** Editar compromisso (agenda.php:57-66): só o do dono (MS34). */
export async function editarEvento(
  db: Db,
  eu: number,
  id: number,
  entrada: Meu.EventoEntrada,
): Promise<void> {
  await evento(db, eu, id);
  const v = eventoValido(entrada);
  await db.execute(sql`
    UPDATE meu_eventos SET titulo = ${v.titulo}, descricao = ${v.descricao}, local = ${v.local},
           inicio = ${v.inicio}, fim = ${v.fim}, dia_inteiro = ${v.diaInteiro}, cor = ${v.cor},
           lembrete_min = ${v.lembreteMin}, lembrete_em = ${v.lembreteEm}
     WHERE id = ${id} AND user_id = ${eu}`);
}

export async function excluirEvento(db: Db, eu: number, id: number): Promise<void> {
  const r = await db.execute(sql`DELETE FROM meu_eventos WHERE id = ${id} AND user_id = ${eu}`);
  if (afetadas(r) === 0) throw naoEncontrado(N.compromissoNaoEncontrado);
}

// ---------------------------------------------------------------- notas

/**
 * A lista das notas (MS40) em páginas por orçamento de bytes (revisão 1,
 * carga1-05 estendido; XMS32): a nota é MEDIUMTEXT e o PHP trazia todas com
 * o conteúdo inteiro. Ordem do PHP com o id por último (página estável).
 */
export async function listaDeNotas(
  db: Db,
  eu: number,
  arquivadas: boolean,
  inicio = 0,
): Promise<Meu.ListaNotasResposta> {
  const [c] = linhas<{ c: number }>(
    await db.execute(sql`SELECT COUNT(*) AS c FROM meu_notas WHERE user_id = ${eu} AND arquivada = 1`),
  );
  const arq = arquivadas ? 1 : 0;
  const { ids, temMais } = await paginaPorBytes(
    db,
    sql`SELECT id, COALESCE(LENGTH(conteudo), 0) + COALESCE(LENGTH(titulo), 0) AS bytes FROM meu_notas
         WHERE user_id = ${eu} AND arquivada = ${arq}
         ORDER BY fixada DESC, updated_at DESC, id DESC`,
    inicio,
    L.notasPorPagina,
  );
  const notas =
    ids.length === 0
      ? []
      : linhas<LinhaNota>(
          await db.execute(sql`
            SELECT id, titulo, conteudo, cor, fixada, arquivada, updated_at FROM meu_notas
             WHERE user_id = ${eu} AND id IN (${listaDeIds(ids)})
             ORDER BY fixada DESC, updated_at DESC, id DESC`),
        ).map(notaDaLinha);
  return { notas, totalArquivadas: Number(c?.c ?? 0), temMais, proximo: inicio + ids.length };
}

export async function nota(db: Db, eu: number, id: number): Promise<Meu.NotaResposta> {
  const [l] = linhas<LinhaNota>(
    await db.execute(sql`
      SELECT id, titulo, conteudo, cor, fixada, arquivada, updated_at FROM meu_notas
       WHERE id = ${id} AND user_id = ${eu}`),
  );
  if (!l) throw naoEncontrado(N.notaNaoEncontrada);
  return notaDaLinha(l);
}

/**
 * notas.php:23-36: conteúdo cortado em 200 000 ANTES do sanitizador; vazia
 * quando o título aparado é '' e o texto sem tags aparado também (MS38).
 * O título gravado é o cortado em 200 com o `?:` do PHP ("0" → nulo).
 * meu_notas.conteudo é MEDIUMTEXT: o teto é o dele, não o de TEXT (revisão
 * 1, carga1-07 — o app recusava acima de 64 KB o que o PHP grava, e uma nota
 * grande gravada pelo PHP não aceitava nem a troca de cor).
 */
function notaValida(entrada: Meu.NotaEntrada): {
  titulo: string | null;
  conteudo: string;
  cor: string | null;
} {
  const p = Meu.prepararNota(entrada);
  const conteudo = sanitizarHtml(p.conteudoBruto);
  if (entrada.titulo === '' && trimPhp(semTagsPhp(conteudo)) === '') throw invalido(M.notaVazia);
  if (Meu.bytesUtf8(conteudo) > L.bytesMediumText) throw invalido(N.textoLongoDemais);
  return { titulo: p.titulo, conteudo, cor: p.cor };
}

export async function criarNota(db: Db, eu: number, entrada: Meu.NotaEntrada): Promise<number> {
  const v = notaValida(entrada);
  const r = await db.execute(
    sql`INSERT INTO meu_notas (user_id, titulo, conteudo, cor) VALUES (${eu}, ${v.titulo}, ${v.conteudo}, ${v.cor})`,
  );
  return idInserido(r);
}

export async function editarNota(db: Db, eu: number, id: number, entrada: Meu.NotaEntrada): Promise<void> {
  await nota(db, eu, id);
  const v = notaValida(entrada);
  await db.execute(sql`
    UPDATE meu_notas SET titulo = ${v.titulo}, conteudo = ${v.conteudo}, cor = ${v.cor}
     WHERE id = ${id} AND user_id = ${eu}`);
}

/** Fixar/arquivar alternam (`1 - fixada`), sem aviso (MS41). */
export async function alternarNota(
  db: Db,
  eu: number,
  id: number,
  campo: 'fixada' | 'arquivada',
): Promise<void> {
  const coluna = sql.raw(campo);
  const r = await db.execute(
    sql`UPDATE meu_notas SET ${coluna} = 1 - ${coluna} WHERE id = ${id} AND user_id = ${eu}`,
  );
  if (afetadas(r) === 0) throw naoEncontrado(N.notaNaoEncontrada);
}

export async function excluirNota(db: Db, eu: number, id: number): Promise<void> {
  const r = await db.execute(sql`DELETE FROM meu_notas WHERE id = ${id} AND user_id = ${eu}`);
  if (afetadas(r) === 0) throw naoEncontrado(N.notaNaoEncontrada);
}

// ---------------------------------------------------------------- tarefas

/**
 * Abertas na ordem do MS12, em páginas por orçamento de bytes (revisão 1,
 * carga1-05 estendido; XMS32: o PHP trazia todas, com o detalhe); as 20
 * últimas concluídas (MS50) só na primeira página.
 */
export async function listaDeTarefas(db: Db, eu: number, inicio = 0): Promise<Meu.ListaTarefasResposta> {
  const [c] = linhas<{ c: number }>(
    await db.execute(
      sql`SELECT COUNT(*) AS c FROM meu_tarefas WHERE user_id = ${eu} AND situacao <> 'concluida'`,
    ),
  );
  const ordem = sql.raw("(prazo IS NULL), prazo, FIELD(prioridade,'alta','normal','baixa'), ordem, id");
  const { ids, temMais } = await paginaPorBytes(
    db,
    sql`SELECT id, COALESCE(LENGTH(detalhe), 0) + LENGTH(titulo) AS bytes FROM meu_tarefas
         WHERE user_id = ${eu} AND situacao <> 'concluida'
         ORDER BY ${ordem}`,
    inicio,
    L.tarefasPorPagina,
  );
  const abertas =
    ids.length === 0
      ? []
      : linhas<LinhaTarefa>(
          await db.execute(sql`
            SELECT ${COLUNAS_TAREFA} FROM meu_tarefas
             WHERE user_id = ${eu} AND id IN (${listaDeIds(ids)}) AND situacao <> 'concluida'
             ORDER BY ${ordem}`),
        ).map(tarefaDaLinha);
  const concluidas =
    inicio > 0
      ? []
      : linhas<LinhaTarefa>(
          await db.execute(sql`
            SELECT ${COLUNAS_TAREFA} FROM meu_tarefas WHERE user_id = ${eu} AND situacao = 'concluida'
             ORDER BY concluida_em DESC LIMIT ${L.tarefasConcluidas}`),
        ).map(tarefaDaLinha);
  return { abertas, concluidas, totalAbertas: Number(c?.c ?? 0), temMais, proximo: inicio + ids.length };
}

export async function tarefa(db: Db, eu: number, id: number): Promise<Meu.TarefaResposta> {
  const [l] = linhas<LinhaTarefa>(
    await db.execute(sql`SELECT ${COLUNAS_TAREFA} FROM meu_tarefas WHERE id = ${id} AND user_id = ${eu}`),
  );
  if (!l) throw naoEncontrado(N.tarefaNaoEncontrada);
  return tarefaDaLinha(l);
}

function tarefaValida(entrada: Meu.TarefaEntrada): Meu.TarefaNormalizada {
  const r = Meu.normalizarTarefa(entrada);
  if (!r.ok) throw invalido(r.erro);
  return r.valores;
}

export async function criarTarefa(db: Db, eu: number, entrada: Meu.TarefaEntrada): Promise<number> {
  const v = tarefaValida(entrada);
  const r = await db.execute(sql`
    INSERT INTO meu_tarefas (user_id, titulo, detalhe, prazo, prioridade)
    VALUES (${eu}, ${v.titulo}, ${v.detalhe}, ${v.prazo}, ${v.prioridade})`);
  return idInserido(r);
}

export async function editarTarefa(
  db: Db,
  eu: number,
  id: number,
  entrada: Meu.TarefaEntrada,
): Promise<void> {
  await tarefa(db, eu, id);
  const v = tarefaValida(entrada);
  await db.execute(sql`
    UPDATE meu_tarefas SET titulo = ${v.titulo}, detalhe = ${v.detalhe}, prazo = ${v.prazo}, prioridade = ${v.prioridade}
     WHERE id = ${id} AND user_id = ${eu}`);
}

/** Concluir grava concluida_em = agora; reabrir ou "fazendo" limpa (MS49). */
export async function mudarSituacao(
  db: Db,
  eu: number,
  id: number,
  situacao: Meu.SituacaoTarefa,
  agora: string,
): Promise<void> {
  const r = await db.execute(sql`
    UPDATE meu_tarefas SET situacao = ${situacao}, concluida_em = ${situacao === 'concluida' ? agora : null}
     WHERE id = ${id} AND user_id = ${eu}`);
  if (afetadas(r) === 0) {
    // UPDATE sem mudança (mesmo valor) também dá 0 afetadas no mysql2: confere se é da pessoa.
    await tarefa(db, eu, id);
  }
}

export async function excluirTarefa(db: Db, eu: number, id: number): Promise<void> {
  const r = await db.execute(sql`DELETE FROM meu_tarefas WHERE id = ${id} AND user_id = ${eu}`);
  if (afetadas(r) === 0) throw naoEncontrado(N.tarefaNaoEncontrada);
}
