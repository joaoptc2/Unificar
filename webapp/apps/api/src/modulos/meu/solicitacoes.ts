/**
 * Solicitações entre pessoas (solicitacoes.php e lib.php;
 * docs/porte-meu-espaco.md MS54–MS70). O pertencimento está no WHERE
 * (meu_solicitacao): só quem é uma das pontas carrega ou age; o resto é 404
 * "Solicitação não encontrada." — também para quem é ponta mas não o papel
 * da ação (o PHP voltava à lista em silêncio; XMS17).
 *
 * Responder e cancelar gravam numa transação com a linha do pedido travada
 * (FOR UPDATE): a tarefa do "aceitar" e o pedido vão juntos, e dois
 * "aceitar" ao mesmo tempo não criam duas tarefas (XMS5).
 */
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db } from '@unificar/db';
import { Meu, RH } from '@unificar/shared';
import {
  RecusaMeu,
  avisar,
  comoDb,
  cortar,
  idInserido,
  invalido,
  linhas,
  linkMeu,
  naoEncontrado,
  type Eu,
} from './comum';
import { cortarEmBytes } from '../manutencao/comum';

const M = Meu.MENSAGENS_MEU;
const N = Meu.NOVAS_MENSAGENS_MEU;
const L = Meu.LIMITES_MEU;

interface LinhaDaLista {
  id: number;
  remetente_id: number;
  destinatario_id: number;
  formulario_id: number | null;
  titulo: string;
  prioridade: Meu.Prioridade;
  prazo: string | null;
  situacao: Meu.SituacaoSolicitacao;
  respondida_em: string | null;
  tarefa_id: number | null;
  created_at: string;
  remetente_nome: string;
  remetente_ativo: number;
  destinatario_nome: string;
  destinatario_ativo: number;
  formulario_titulo: string | null;
}

interface LinhaSolicitacao extends LinhaDaLista {
  mensagem: string | null;
  resposta: string | null;
}

const COLUNAS_LISTA = `s.id, s.remetente_id, s.destinatario_id, s.formulario_id, s.titulo, s.prioridade,
         s.prazo, s.situacao, s.respondida_em, s.tarefa_id, s.created_at,
         r.name AS remetente_nome, r.active AS remetente_ativo,
         d.name AS destinatario_nome, d.active AS destinatario_ativo,
         f.titulo AS formulario_titulo`;
const JUNCOES = `
    FROM meu_solicitacoes s
    JOIN users r ON r.id = s.remetente_id
    JOIN users d ON d.id = s.destinatario_id
    LEFT JOIN meu_formularios f ON f.id = s.formulario_id`;
/** O detalhe leva a mensagem e a resposta (TEXT). */
const SELECAO = sql.raw(`SELECT ${COLUNAS_LISTA}, s.mensagem, s.resposta${JUNCOES}`);
/** A lista não leva os TEXT (revisão 1, carga1-05: 3 500 pedidos de 60 KB davam 400 MB). */
const SELECAO_LISTA = sql.raw(`SELECT ${COLUNAS_LISTA}${JUNCOES}`);

function daLinhaDaLista(l: LinhaDaLista, eu: number): Meu.ItemSolicitacao {
  const enviada = Number(l.remetente_id) === eu;
  const remAtivo = Number(l.remetente_ativo) === 1;
  const destAtivo = Number(l.destinatario_ativo) === 1;
  const remetenteNome = Meu.nomeComSituacao(l.remetente_nome, remAtivo);
  const destinatarioNome = Meu.nomeComSituacao(l.destinatario_nome, destAtivo);
  return {
    id: Number(l.id),
    papel: enviada ? 'enviadas' : 'recebidas',
    remetenteId: Number(l.remetente_id),
    destinatarioId: Number(l.destinatario_id),
    contraparte: enviada ? destinatarioNome : remetenteNome,
    contraparteAtiva: enviada ? destAtivo : remAtivo,
    remetenteNome,
    destinatarioNome,
    formularioId: l.formulario_id === null ? null : Number(l.formulario_id),
    formularioTitulo: l.formulario_titulo,
    titulo: l.titulo,
    prioridade: l.prioridade,
    prazo: l.prazo,
    situacao: l.situacao,
    respondidaEm: l.respondida_em,
    tarefaId: l.tarefa_id === null ? null : Number(l.tarefa_id),
    criadaEm: l.created_at,
  };
}

function daLinha(l: LinhaSolicitacao, eu: number): Meu.SolicitacaoResposta {
  return { ...daLinhaDaLista(l, eu), mensagem: l.mensagem, resposta: l.resposta };
}

/**
 * meu_solicitacoes: recebidas ou enviadas, por padrão só as abertas (MS55,
 * MS56), na ordem do PHP com o id por último para a página ser estável; 200
 * por página, sem os TEXT (revisão 1, carga1-05).
 */
export async function listar(
  db: Db,
  eu: number,
  aba: Meu.AbaSolicitacoes,
  todas: boolean,
  pagina = 1,
): Promise<{ itens: Meu.ItemSolicitacao[]; temMais: boolean }> {
  const campo = sql.raw(aba === 'enviadas' ? 's.remetente_id' : 's.destinatario_id');
  const filtro = sql.raw(todas ? '' : " AND s.situacao IN ('pendente','aceita')");
  const porPagina = L.solicitacoesPorPagina;
  const r = await db.execute(sql`${SELECAO_LISTA}
     WHERE ${campo} = ${eu}${filtro}
     ORDER BY FIELD(s.situacao,'pendente','aceita','concluida','recusada','cancelada'),
              (s.prazo IS NULL), s.prazo, s.created_at DESC, s.id DESC
     LIMIT ${sql.raw(String(porPagina + 1))} OFFSET ${sql.raw(String((pagina - 1) * porPagina))}`);
  const todasAsLinhas = linhas<LinhaDaLista>(r);
  return {
    itens: todasAsLinhas.slice(0, porPagina).map((l) => daLinhaDaLista(l, eu)),
    temMais: todasAsLinhas.length > porPagina,
  };
}

/** meu_solicitacao: só se a pessoa for uma das pontas (MS65), com as respostas do formulário (MS66). */
export async function detalhe(db: Db, eu: number, id: number): Promise<Meu.SolicitacaoResposta> {
  const [l] = linhas<LinhaSolicitacao>(
    await db.execute(
      sql`${SELECAO} WHERE s.id = ${id} AND (s.remetente_id = ${eu} OR s.destinatario_id = ${eu})`,
    ),
  );
  if (!l) throw naoEncontrado(M.solicitacaoNaoEncontrada);
  const s = daLinha(l, eu);
  if (s.formularioId !== null) {
    const r = await db.execute(sql`
      SELECT c.rotulo, c.tipo, r.nota, r.resposta FROM meu_formulario_respostas r
        JOIN meu_formulario_campos c ON c.id = r.campo_id
       WHERE r.solicitacao_id = ${id} ORDER BY c.ordem, c.id`);
    s.respostasDoFormulario = linhas<{
      rotulo: string;
      tipo: string;
      nota: number | null;
      resposta: string | null;
    }>(r).map((x) => ({
      rotulo: x.rotulo,
      tipo: x.tipo,
      nota: x.nota === null ? null : Number(x.nota),
      resposta: x.resposta,
    }));
  }
  return s;
}

/**
 * meu_pessoas (MS58): ativas, sem a própria, por nome, usuário ou setor com
 * os curingas do LIKE escapados, ordem por nome, 20.
 */
export async function pessoas(db: Db, eu: number, q: string): Promise<z.infer<typeof Meu.PessoaResposta>[]> {
  const busca = Meu.CampoAparado.parse(q);
  const lim = sql.raw(String(L.pessoasNaBusca));
  let r: unknown;
  if (busca === '') {
    r = await db.execute(sql`
      SELECT id, name, job_title, sector FROM users WHERE active = 1 AND id <> ${eu} ORDER BY name LIMIT ${lim}`);
  } else {
    const t = `%${busca.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
    r = await db.execute(sql`
      SELECT id, name, job_title, sector FROM users
       WHERE active = 1 AND id <> ${eu} AND (name LIKE ${t} OR username LIKE ${t} OR sector LIKE ${t})
       ORDER BY name LIMIT ${lim}`);
  }
  return linhas<{ id: number; name: string; job_title: string | null; sector: string | null }>(r).map(
    (p) => ({
      id: Number(p.id),
      nome: p.name,
      cargo: p.job_title,
      setor: p.sector,
    }),
  );
}

/** meu_usuario_valido: o id veio do pedido — existe e está ativo? */
export async function usuarioAtivo(db: Db, id: number): Promise<{ id: number; nome: string } | null> {
  if (id <= 0) return null;
  const [u] = linhas<{ id: number; name: string }>(
    await db.execute(sql`SELECT id, name FROM users WHERE id = ${id} AND active = 1`),
  );
  return u ? { id: Number(u.id), nome: u.name } : null;
}

/**
 * Pedir (solicitacoes.php:31-67): pessoa ativa, não você mesmo, título
 * obrigatório — nessa ordem —; aviso ao destinatário (MS16).
 */
export async function enviar(
  db: Db,
  eu: Eu,
  entrada: Meu.SolicitacaoEntrada,
): Promise<{ id: number; mensagem: string }> {
  const para = await usuarioAtivo(db, RH.intCastPhp(Meu.textoDoCampo(entrada.destinatario_id)));
  if (para === null) throw invalido(M.escolhaPessoaAtiva);
  if (para.id === eu.id) throw invalido(M.paraVoceMesmo);
  const r = Meu.normalizarSolicitacao(entrada, eu.id);
  if (!r.ok) throw invalido(r.erro);
  const v = r.valores;
  // Revisão 2 (fid2-02; XMS34, PDMS27): o aceite copia a mensagem para o detalhe da tarefa
  // ("Solicitação de NOME" + mensagem, TEXT); a que não cabe ali é recusada já ao pedir.
  if (Meu.bytesUtf8(M.detalheDaTarefa(eu.nome, v.mensagem)) > L.bytesTexto) {
    throw invalido(N.mensagemLongaDemaisParaTarefa);
  }
  const id = await db.transaction(async (tx) => {
    const t = comoDb(tx);
    const novo = idInserido(
      await t.execute(sql`
        INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, titulo, mensagem, prioridade, prazo)
        VALUES (${eu.id}, ${para.id}, ${v.titulo}, ${v.mensagem}, ${v.prioridade}, ${v.prazo})`),
    );
    await avisar(t, {
      para: para.id,
      tipo: 'solicitacao',
      titulo: M.avisoNovaSolicitacao(eu.nome),
      mensagem: cortar(v.titulo, L.caracteresTituloNoAviso),
      link: linkMeu({ page: 'solicitacoes', ver: novo }),
    });
    return novo;
  });
  return { id, mensagem: M.solicitacaoEnviada(para.nome) };
}

/** A linha do pedido, travada, só para quem é ponta. */
async function travar(t: Db, eu: number, id: number): Promise<LinhaSolicitacao> {
  const [l] = linhas<LinhaSolicitacao>(
    await t.execute(sql`${SELECAO}
       WHERE s.id = ${id} AND (s.remetente_id = ${eu} OR s.destinatario_id = ${eu})
       FOR UPDATE`),
  );
  if (!l) throw naoEncontrado(M.solicitacaoNaoEncontrada);
  return l;
}

/**
 * O detalhe da tarefa que o aceite cria (solicitacoes.php:96), cortado no
 * teto do TEXT de meu_tarefas.detalhe (revisão 2, fid2-02): um pedido
 * gravado pelo PHP (ou antes de o nome de quem pediu crescer) com a mensagem
 * perto de 64 KiB dava erro do banco e nunca podia ser aceito. A mensagem
 * inteira continua no pedido.
 */
function detalheQueCabe(nome: string, mensagem: string | null): string {
  return cortarEmBytes(M.detalheDaTarefa(nome, mensagem), L.bytesTexto);
}

/**
 * Responder (solicitacoes.php:79-116): só o destinatário; aceitar cria UMA
 * tarefa para quem aceitou (se o pedido ainda não tem); transições do
 * XMS5; aviso ao remetente. Devolve o que a auditoria grava (só ids).
 */
export async function responder(
  db: Db,
  eu: Eu,
  id: number,
  entrada: Meu.RespostaEntrada,
  agora: string,
): Promise<{ situacao: Meu.RespostaSolicitacao; remetente: number }> {
  if (Meu.bytesUtf8(entrada.resposta) > L.bytesTexto) throw invalido(N.textoLongoDemais);
  return db.transaction(async (tx) => {
    const t = comoDb(tx);
    const s = await travar(t, eu.id, id);
    if (Number(s.destinatario_id) !== eu.id) throw naoEncontrado(M.solicitacaoNaoEncontrada);
    const nova = entrada.situacao;
    if (!Meu.transicaoPermitida(s.situacao, nova)) throw new RecusaMeu(409, 'transicao', N.transicaoInvalida);
    let tarefaId = s.tarefa_id === null ? null : Number(s.tarefa_id);
    if (nova === 'aceita' && tarefaId === null) {
      tarefaId = idInserido(
        await t.execute(sql`
          INSERT INTO meu_tarefas (user_id, titulo, detalhe, prazo, prioridade, origem, origem_id)
          VALUES (${eu.id}, ${cortar(s.titulo, L.caracteresTitulo)},
                  ${detalheQueCabe(s.remetente_nome, s.mensagem)}, ${s.prazo}, ${s.prioridade},
                  'solicitacao', ${id})`),
      );
    }
    const resposta = Meu.vazioPhp(entrada.resposta) ? null : entrada.resposta;
    await t.execute(sql`
      UPDATE meu_solicitacoes SET situacao = ${nova}, resposta = ${resposta}, respondida_em = ${agora},
             tarefa_id = ${tarefaId}
       WHERE id = ${id} AND destinatario_id = ${eu.id}`);
    await avisar(t, {
      para: Number(s.remetente_id),
      tipo: 'solicitacao',
      titulo: M.avisoResposta(
        Meu.SELOS_SOLICITACAO[nova].rotulo,
        cortar(s.titulo, L.caracteresTituloNaResposta),
      ),
      mensagem: resposta,
      link: linkMeu({ page: 'solicitacoes', aba: 'enviadas', ver: id }),
    });
    return { situacao: nova, remetente: Number(s.remetente_id) };
  });
}

/** Cancelar (solicitacoes.php:118-125): só o remetente, só pendente. */
export async function cancelar(db: Db, eu: number, id: number): Promise<{ destinatario: number }> {
  return db.transaction(async (tx) => {
    const t = comoDb(tx);
    const s = await travar(t, eu, id);
    if (Number(s.remetente_id) !== eu) throw naoEncontrado(M.solicitacaoNaoEncontrada);
    if (s.situacao !== 'pendente') throw new RecusaMeu(409, 'transicao', N.transicaoInvalida);
    await t.execute(
      sql`UPDATE meu_solicitacoes SET situacao = 'cancelada' WHERE id = ${id} AND remetente_id = ${eu}`,
    );
    return { destinatario: Number(s.destinatario_id) };
  });
}
