/**
 * Apoio dos e2e do Meu espaço e do Assistente (docs/porte-meu-espaco.md §7):
 * as contas "e2e_meu_*" (apoio/contas.ts) começam sem nada no módulo, e o
 * Assistente e a caixa de e-mail voltam à configuração de fábrica (desligado;
 * e-mail como no PHP, a chave ausente = ligado). Tudo é pessoal: só apaga o
 * que é das contas do e2e.
 */
import type { abrirBanco } from './banco';

type Pool = ReturnType<typeof abrirBanco>['pool'];

/** As chaves de configuração do Assistente e do interruptor da caixa de e-mail. */
export const CHAVES_DE_FABRICA = [
  'ia.ativo',
  'ia.chave',
  'ia.modelo',
  'ia.teto_centavos',
  'ia.modelos',
  'meu.email.ativo',
];

/** Os ids das contas do e2e do Meu espaço. */
async function idsDoE2e(pool: Pool): Promise<number[]> {
  const [linhas] = (await pool.query(
    "SELECT id FROM users WHERE username LIKE 'e2e\\_meu\\_%'",
  )) as unknown as [{ id: number }[]];
  return linhas.map((l) => Number(l.id));
}

export async function limparMeu(pool: Pool): Promise<void> {
  const ids = await idsDoE2e(pool);
  if (ids.length > 0) {
    await pool.query(
      `DELETE r FROM meu_formulario_respostas r JOIN meu_solicitacoes s ON s.id = r.solicitacao_id
        WHERE s.remetente_id IN (?) OR s.destinatario_id IN (?)`,
      [ids, ids],
    );
    await pool.query('DELETE FROM meu_solicitacoes WHERE remetente_id IN (?) OR destinatario_id IN (?)', [
      ids,
      ids,
    ]);
    await pool.query(
      'DELETE c FROM meu_formulario_campos c JOIN meu_formularios f ON f.id = c.formulario_id WHERE f.user_id IN (?)',
      [ids],
    );
    for (const tabela of [
      'meu_formularios',
      'meu_eventos',
      'meu_notas',
      'meu_tarefas',
      'meu_email_contas',
      'ia_uso',
    ])
      await pool.query(`DELETE FROM ${tabela} WHERE user_id IN (?)`, [ids]);
    await pool.query("DELETE FROM notifications WHERE module = 'meu' AND user_id IN (?)", [ids]);
    await pool.query("DELETE FROM audit_log WHERE module = 'meu' AND user_id IN (?)", [ids]);
    await pool.query('UPDATE users SET active = 1 WHERE id IN (?)', [ids]);
  }
  await pool.query('DELETE FROM settings WHERE setting_key IN (?)', [CHAVES_DE_FABRICA]);
}

/** O id de uma conta pelo usuário. */
export async function idDe(pool: Pool, usuario: string): Promise<number> {
  const [linhas] = (await pool.query('SELECT id FROM users WHERE username = ?', [usuario])) as unknown as [
    { id: number }[],
  ];
  return Number(linhas[0]!.id);
}
