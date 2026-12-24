/**
 * Visão geral do administrador global (docs/porte-administracao.md AD52,
 * AD53): os quatro números (C/admin.php:251-309) e a fila de e-mail
 * (pendentes inclui as retidas; NC32).
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import type { Administracao } from '@unificar/shared';
import { estatisticaDaFila } from '../nucleo/email/fila';

export async function visaoGeral(db: Db): Promise<Administracao.VisaoGeral> {
  const [l] = (
    (await db.execute(sql`
      SELECT (SELECT COUNT(*) FROM users) AS usuarios,
             (SELECT COUNT(*) FROM users WHERE active = 1) AS ativos,
             (SELECT COUNT(*) FROM user_groups) AS grupos,
             (SELECT COUNT(*) FROM users WHERE auth_source = 'moodle') AS moodle`)) as unknown as [
      { usuarios: number; ativos: number; grupos: number; moodle: number }[],
    ]
  )[0];
  const fila = await estatisticaDaFila(db);
  return {
    usuarios: Number(l?.usuarios ?? 0),
    ativos: Number(l?.ativos ?? 0),
    grupos: Number(l?.grupos ?? 0),
    contasMoodle: Number(l?.moodle ?? 0),
    fila: { pendentes: fila.pendentes, falhas: fila.falhas },
  };
}
