/**
 * Os limpadores da parte (d) na anonimização do funcionário (RHD47, DR316),
 * na mesma transação da parte (a): os resgates de brinde ligados ao
 * funcionário perdem a observação e a resposta (texto livre sobre a pessoa;
 * ficam o brinde, os pontos, a situação e as datas — a estatística). As
 * solicitações ao RH (assunto, texto e resposta) já têm o limpador da parte
 * (a), e o motivo dos pontos (inclusive "Resgate: {brinde}") também.
 *
 * DR322: os avisos que esta parte (e o PHP, com os mesmos textos) grava com
 * o nome da pessoa — "{nome} abriu uma solicitação." e "{nome} solicitou o
 * brinde …", aos responsáveis — e os da conta vinculada que repetem o
 * assunto e a resposta (os links da Minha Área: solicitações, brindes e
 * férias) saem, como os avisos de aniversário da parte (c). O usuário do
 * Node só apaga notificações (não as reescreve), então saem inteiros.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import type { Limpador } from './anonimizacao';
import { linhas } from './comum';
import { usuarioDoFuncionario } from './parteB';

const L = RH.LINKS_AVISOS_RH_D;
/** O link do aviso da decisão das férias (parte b), que leva a resposta do RH. */
const LINK_MINHAS_FERIAS = 'index.php?m=rh&page=my#ferias';

/** A tabela existe? (num banco montado sem as tabelas desta parte, o limpador não faz nada) */
async function existeTabela(t: Db, tabela: string): Promise<boolean> {
  const [l] = linhas<{ n: number }>(
    await t.execute(
      sql`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ${tabela}`,
    ),
  );
  return Number(l?.n ?? 0) > 0;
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
  // Os avisos com o nome (aos responsáveis) e os da conta vinculada com o assunto e a resposta (DR322).
  async (t, f) => {
    const nome = f.nome.trim();
    if (nome !== '') {
      const brinde = `${nome} solicitou o brinde "`;
      await t.execute(sql`
        DELETE FROM notifications
         WHERE module = 'rh'
           AND (message = ${RH.mensagemNovaSolicitacao(nome)}
                OR LEFT(message, ${[...brinde].length}) = ${brinde})`);
    }
    const conta = await usuarioDoFuncionario(t, f.id);
    if (conta) {
      await t.execute(sql`
        DELETE FROM notifications
         WHERE user_id = ${conta} AND module = 'rh'
           AND link IN (${L.minhasSolicitacoes}, ${L.meusBrindes}, ${LINK_MINHAS_FERIAS})`);
    }
    return [];
  },
];
