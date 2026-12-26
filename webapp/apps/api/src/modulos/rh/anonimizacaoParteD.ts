/**
 * Os limpadores da parte (d) na anonimização do funcionário (RHD47, DR316),
 * na mesma transação da parte (a): os resgates de brinde ligados ao
 * funcionário perdem a observação e a resposta (texto livre sobre a pessoa;
 * ficam o brinde, os pontos, a situação e as datas — a estatística). As
 * solicitações ao RH (assunto, texto e resposta) já têm o limpador da parte
 * (a), e o motivo dos pontos (inclusive "Resgate: {brinde}") também.
 *
 * DR322 (revisto na revisão 1, seg1-02 a seg1-04, e na correção das
 * correções): os avisos que levam o nome, o assunto ou a vacina da pessoa
 * saem (o usuário do Node só apaga notificações, não as reescreve). Eles são
 * achados por dado que não muda, nunca só pelo nome atual — que mudou desde
 * o aviso (casamento) ou é igual ao de outra pessoa (homônimo) — e todo
 * critério dos avisos aos responsáveis fica preso à pessoa: o texto gravado
 * pelo PHP e pelo app começa pelo nome do funcionário, então ele é exigido
 * junto (um dos nomes que a pessoa teve, comparado byte a byte), e o assunto
 * ou o brinde de outra pessoa nunca bastam sozinhos:
 *
 *  - "Nova solicitação: {assunto}" aos responsáveis: o título com o assunto
 *    de cada solicitação DESTE funcionário, a mensagem "{nome} abriu uma
 *    solicitação." com um dos nomes dele, o link da lista de pendentes e a
 *    hora do aviso junto da hora da solicitação (o PHP e o app gravam o aviso
 *    logo depois da linha). Por isso este limpador roda ANTES dos da parte
 *    (a), que trocam o assunto por "[anonimizado]";
 *  - "{nome} solicitou o brinde …" aos responsáveis: o link dos resgates
 *    pendentes, a hora junto da de cada resgate DESTE funcionário, os pontos
 *    do resgate e o começo com um dos nomes que a pessoa teve (o atual e os
 *    do histórico, "Nome: A → B"). O nome do brinde não entra: ele pode ter
 *    mudado desde o aviso, e sozinho acharia o resgate de outra pessoa;
 *  - os avisos com o link da ficha deste funcionário (`action=show&id=N`, com
 *    ou sem âncora: o comprovante de vacina enviado pela Minha Área e a
 *    rotina de vacinas, "{nome} enviou o comprovante.") e os com o link de um
 *    vencimento dele (a rotina de vencimentos e a do conselho, com o nome);
 *  - os da conta vinculada com os links da Minha Área (solicitações, brindes,
 *    férias, vacinas), que repetem o assunto, a resposta e a vacina.
 *
 * O que fica de fora (registrado no DR322): o homônimo exato (mesmos bytes no
 * nome) que abriu uma solicitação com o mesmo assunto, ou resgatou pelos
 * mesmos pontos, na mesma janela de 11 minutos — o texto dos dois avisos é
 * idêntico e nada no aviso diz de quem é.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import type { Limpador } from './anonimizacao';
import { linhas } from './comum';
import { caberNoAviso } from '../manutencao/avisos';
import { usuarioDoFuncionario } from './parteB';

const L = RH.LINKS_AVISOS_RH_D;
/** O começo dos links da Minha Área (o PHP e o app: `page=my#aba` e `page=my&tab=vacinas`). */
const LINK_MINHA_AREA = 'index.php?m=rh&page=my';

/** A tabela existe? (num banco montado sem as tabelas desta parte, o limpador não faz nada) */
async function existeTabela(t: Db, tabela: string): Promise<boolean> {
  const [l] = linhas<{ n: number }>(
    await t.execute(
      sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ${tabela}`,
    ),
  );
  return Number(l?.n ?? 0) > 0;
}

/** O título como foi gravado (com o corte da U6, o mesmo do `avisar`). */
const tituloGravado = (titulo: string) =>
  caberNoAviso({ tipo: 'info', titulo, mensagem: '', link: null }).titulo;

/** A mensagem como foi gravada (o corte de bytes do `avisar`). */
const mensagemGravada = (mensagem: string) =>
  caberNoAviso({ tipo: 'info', titulo: '', mensagem, link: null }).mensagem;

/**
 * A janela da hora do aviso em volta da hora da linha (solicitação ou
 * resgate): o aviso é gravado logo depois dela, na mesma requisição.
 */
const naJanela = (criadaEm: unknown) =>
  sql`created_at BETWEEN ${criadaEm} - INTERVAL 1 MINUTE AND ${criadaEm} + INTERVAL 10 MINUTE`;

/**
 * Os nomes que a pessoa teve: o atual e os que o histórico registrou ("Nome:
 * antigo → novo"), cada um como está e sem os espaços das pontas (o aviso
 * leva o nome como o banco guardava; a comparação é byte a byte).
 */
async function nomesDaPessoa(t: Db, funcionarioId: number, atual: string): Promise<string[]> {
  const l = linhas<{ description: string | null }>(
    await t.execute(sql`
      SELECT description FROM rh_employee_records
       WHERE employee_id = ${funcionarioId} AND record_type = 'alteracao' AND description LIKE '%Nome: %'`),
  );
  const nomes = new Set<string>();
  const juntar = (n: string) => {
    nomes.add(n);
    nomes.add(n.trim());
  };
  juntar(atual);
  for (const r of l) {
    for (const trecho of (r.description ?? '').split('; ')) {
      if (!trecho.startsWith('Nome: ')) continue;
      for (const n of trecho.slice('Nome: '.length).split(' → ')) juntar(n);
    }
  }
  return [...nomes].filter((n) => n.trim() !== '');
}

/**
 * Os avisos aos responsáveis pelas solicitações deste funcionário ("Nova
 * solicitação: {assunto}" / "{nome} abriu uma solicitação."): o assunto, a
 * hora e um dos nomes dele, juntos.
 */
async function avisosDasSolicitacoes(t: Db, funcionarioId: number, nomes: readonly string[]): Promise<void> {
  if (nomes.length === 0 || !(await existeTabela(t, 'rh_requests'))) return;
  const mensagens = sql.join(
    nomes.map((n) => sql`${mensagemGravada(RH.mensagemNovaSolicitacao(n))}`),
    sql`, `,
  );
  const sols = linhas<{ subject: string; created_at: unknown }>(
    await t.execute(sql`SELECT subject, created_at FROM rh_requests WHERE employee_id = ${funcionarioId}`),
  );
  for (const s of sols) {
    await t.execute(sql`
      DELETE FROM notifications
       WHERE module = 'rh' AND link = ${L.solicitacoesPendentes}
         AND title = ${tituloGravado(RH.tituloNovaSolicitacao(s.subject))}
         AND BINARY message IN (${mensagens})
         AND ${naJanela(s.created_at)}`);
  }
}

/**
 * Os avisos aos responsáveis pelos resgates deste funcionário ("{nome}
 * solicitou o brinde "{brinde}" por N pontos."): a hora, os pontos e o começo
 * com um dos nomes dele, juntos (o brinde pode ter mudado de nome).
 */
async function avisosDosResgates(t: Db, funcionarioId: number, nomes: readonly string[]): Promise<void> {
  if (nomes.length === 0 || !(await existeTabela(t, 'rh_reward_redemptions'))) return;
  const res = linhas<{ points_spent: number; created_at: unknown }>(
    await t.execute(sql`
      SELECT points_spent, created_at FROM rh_reward_redemptions WHERE employee_id = ${funcionarioId}`),
  );
  const comNome = sql.join(
    nomes.map((n) => {
      const inicio = `${n} solicitou o brinde "`;
      return sql`BINARY LEFT(message, ${[...inicio].length}) = ${inicio}`;
    }),
    sql` OR `,
  );
  for (const r of res) {
    const fim = `" por ${Number(r.points_spent)} pontos.`;
    await t.execute(sql`
      DELETE FROM notifications
       WHERE module = 'rh' AND link = ${L.resgatesPendentes} AND ${naJanela(r.created_at)}
         AND BINARY RIGHT(message, ${[...fim].length}) = ${fim}
         AND (${comNome})`);
  }
}

/** Os avisos com o link da ficha do funcionário (com ou sem âncora) ou de um vencimento dele. */
async function avisosDaFicha(t: Db, funcionarioId: number): Promise<void> {
  const ficha = `index.php?m=rh&page=employees&action=show&id=${funcionarioId}`;
  await t.execute(sql`
    DELETE FROM notifications WHERE module = 'rh' AND (link = ${ficha} OR link LIKE ${`${ficha}#%`})`);
  await t.execute(sql`
    DELETE FROM notifications
     WHERE module = 'rh'
       AND link IN (SELECT CONCAT('index.php?m=rh&page=expirations&action=edit&id=', id)
                      FROM rh_expirations WHERE employee_id = ${funcionarioId})`);
}

export const LIMPADORES_PARTE_D: Limpador[] = [
  // Resgates de brinde: a observação e a resposta saem.
  async (t, f) => {
    if (!(await existeTabela(t, 'rh_reward_redemptions'))) return [];
    await t.execute(
      sql`UPDATE rh_reward_redemptions SET notes = NULL, response = NULL WHERE employee_id = ${f.id}`,
    );
    return [];
  },
  // Os avisos com o nome, o assunto ou a vacina da pessoa (DR322; seg1-02 a seg1-04 da revisão 1 e da
  // correção das correções: todo critério preso à pessoa).
  async (t, f) => {
    const nomes = await nomesDaPessoa(t, f.id, f.nome);
    await avisosDasSolicitacoes(t, f.id, nomes);
    await avisosDosResgates(t, f.id, nomes);
    await avisosDaFicha(t, f.id);
    const conta = await usuarioDoFuncionario(t, f.id);
    if (conta) {
      await t.execute(sql`
        DELETE FROM notifications
         WHERE user_id = ${conta} AND module = 'rh'
           AND (link = ${LINK_MINHA_AREA} OR link LIKE ${`${LINK_MINHA_AREA}#%`} OR link LIKE ${`${LINK_MINHA_AREA}&%`})`);
    }
    return [];
  },
];
