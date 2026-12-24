/**
 * Rotina `manutencao-rotina`, passos 0 a 4 e a auditoria cron_run
 * (docs/porte-manutencao.md MA218-MA225; M/cron/run.php:62-344;
 * DM101, DM102, DM106, XM121).
 *
 * Ordem de uma rodada: 0 (aviso de atraso, DM101), 1 (preventivas), 2
 * (calibrações), 3 (estoque), 4 (notificações lidas antigas), 5 (códigos,
 * tarefas.ts), auditoria. Cada passo isolado: o erro de um não impede os
 * seguintes, e a linha do journal leva só o nome do passo (nunca a mensagem
 * com valores; §3.5 do núcleo).
 *
 * O envio de cada aviso (MA222) é o man_cron_push_notification do PHP:
 * cortes da U6 (caberNoAviso: título 189 + "…"), os gestores da chave,
 * a deduplicação por usuário × módulo × tipo × link (<=>) × título × dia e,
 * para cada notificação NOVA, um e-mail pela fila do núcleo (DM106) — só
 * com o e-mail ligado na Administração (mail.enabled; desligado, nada entra
 * na fila e as notificações continuam, a correção do PDM22).
 *
 * Nada aqui escreve título, nome de plano, de equipamento, de peça ou de
 * gestor no journal ou no registro: só contagens (MA270).
 */
import { sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '@unificar/db';
import { Manutencao, Nucleo, trimPhp } from '@unificar/shared';
import type { Config } from '../../config';
import { registrarAuditoria } from '../../nucleo/auditoria';
import { configDoEmail } from '../../nucleo/email/config';
import { diasAte, hojeSaoPaulo } from '../../nucleo/datas';
import { lerConfiguracao } from '../../nucleo/settings';
import { caberNoAviso, gestoresDoAviso, notificarUmComEmail, type AvisoDoModulo } from './avisos';
import { chaveDuplicada, numeroDeOs, SLUG } from './comum';
import { BASE_DA_PROXIMA_DATA, proximaDataDoPlano } from './proximaData';

const TX = Manutencao.TEXTOS_ROTINA_MANUTENCAO;
const LN = Nucleo.LIMITES_NOTIFICACAO;

/** DM101 (padrão a confirmar pelo dono): o aviso de plano atrasado passa para a rotina. Trocar para false o desliga. */
export const AVISO_DE_ATRASO_NA_ROTINA = true;

/** Lote do DELETE das notificações lidas antigas (o PHP apaga tudo num comando). */
export const LOTE_LIMPEZA_NOTIFICACOES = 5000;

const linhas = <T>(r: unknown): T[] => (r as [T[]])[0];

/**
 * man_cron_push_notification (MA222): grava, para cada gestor que ainda não
 * tem o mesmo aviso hoje, a notificação e o e-mail. Devolve se criou alguma.
 *
 * `mesmoTextoBasta` (só o passo 0): o aviso de hoje com o mesmo tipo, título
 * e MENSAGEM também conta como já dado, qualquer que seja o link — é a
 * conferência do GET de notifications.php do PHP, que gravava o mesmo aviso
 * com o link das Preventivas sem o plano. Sem isso, no dia da troca, quem
 * abriu a página no PHP receberia o atraso de novo (§18.16.2, DM101).
 */
export async function enviarAvisoDaRotina(
  db: Db,
  avisoInteiro: AvisoDoModulo,
  chave: string,
  comEmail = true,
  mesmoTextoBasta = false,
): Promise<boolean> {
  const aviso = caberNoAviso(avisoInteiro);
  const mesmoLink = sql`(link <=> ${aviso.link})`;
  const jaDado = mesmoTextoBasta ? sql`(${mesmoLink} OR message = ${aviso.mensagem})` : mesmoLink;
  let criou = false;
  for (const g of await gestoresDoAviso(db, chave, { comEmail: true })) {
    try {
      const ja = linhas(
        await db.execute(sql`
          SELECT 1 AS x FROM notifications
          WHERE user_id = ${g.id} AND module = ${SLUG} AND type = ${aviso.tipo}
            AND ${jaDado} AND title = ${aviso.titulo}
            AND DATE(created_at) = CURDATE()
          LIMIT 1`),
      );
      if (ja.length > 0) continue;
      await notificarUmComEmail(db, aviso, g, { email: comEmail });
      criou = true;
    } catch {
      // Como o PHP: o erro de um gestor não impede os outros (sem valores no log).
    }
  }
  return criou;
}

export interface ContagensDosPassos {
  atrasos: number;
  os: number;
  calibracoes: number;
  estoque: number;
  notificacoesApagadas: number;
}

type Linha = (texto: string) => void;

/** Passo 0 (MA225, DM101): um aviso por plano ativo com next_date < hoje, para maintenance.edit. */
async function passoAtrasos(db: Db, comEmail: boolean, c: ContagensDosPassos): Promise<void> {
  if (!AVISO_DE_ATRASO_NA_ROTINA) return;
  const planos = linhas<{ id: number; titulo: string; equipamento: string | null }>(
    await db.execute(sql`
      SELECT mp.id, mp.title AS titulo, e.name AS equipamento
      FROM man_maintenance_plans mp LEFT JOIN man_equipment e ON e.id = mp.equipment_id
      WHERE mp.status = 'active' AND mp.next_date IS NOT NULL AND mp.next_date < CURDATE()
      ORDER BY mp.id`),
  );
  for (const p of planos) {
    const criou = await enviarAvisoDaRotina(
      db,
      {
        tipo: TX.atraso.tipo,
        titulo: TX.atraso.titulo,
        mensagem: TX.atraso.mensagem(p.titulo, p.equipamento),
        link: TX.atraso.link(p.id),
      },
      TX.atraso.permissao,
      comEmail,
      true,
    );
    if (criou) c.atrasos++;
  }
}

/**
 * Passo 1 (MA218, DM102, XM121): os planos ativos vencidos de todas as
 * unidades viram OS; a reivindicação (UPDATE com a next_date lida) e a OS
 * vão na MESMA transação — se a OS falhar, o plano volta e a próxima rodada
 * tenta de novo. Duas rodadas ao mesmo tempo não criam duas OS.
 */
async function passoPreventivas(db: Db, comEmail: boolean, c: ContagensDosPassos): Promise<void> {
  const planos = linhas<{
    id: number;
    hid: number;
    equipamentoId: number | null;
    titulo: string;
    descricao: string | null;
    frequencia: string;
    proxima: string;
    equipamento: string | null;
  }>(
    await db.execute(sql`
      SELECT mp.id, mp.hospital_id AS hid, mp.equipment_id AS equipamentoId, mp.title AS titulo,
             mp.description AS descricao, mp.frequency AS frequencia, mp.next_date AS proxima,
             e.name AS equipamento
      FROM man_maintenance_plans mp LEFT JOIN man_equipment e ON e.id = mp.equipment_id
      WHERE mp.status = 'active' AND mp.next_date IS NOT NULL AND mp.next_date <= CURDATE()
      ORDER BY mp.id`),
  );
  const hoje = hojeSaoPaulo();
  for (const p of planos) {
    let proxima: string;
    try {
      proxima = proximaDataDoPlano(BASE_DA_PROXIMA_DATA.rotina === 'hoje' ? hoje : p.proxima, p.frequencia);
    } catch {
      continue;
    }
    const os = await db.transaction(async (tx) => {
      const [r] = await tx.execute(sql`
        UPDATE man_maintenance_plans SET next_date = ${proxima}, last_executed = NOW()
        WHERE id = ${p.id} AND next_date = ${p.proxima} AND status = 'active'`);
      if ((r as unknown as { affectedRows: number }).affectedRows === 0) return null;
      for (let tentativa = 0; ; tentativa++) {
        const numero = numeroDeOs();
        try {
          const [ins] = await tx.execute(sql`
            INSERT INTO man_service_orders
              (hospital_id, equipment_id, os_number, type, priority, status, title, description, scheduled_date, created_at)
            VALUES (${p.hid}, ${p.equipamentoId}, ${numero}, 'preventive', 'medium', 'open',
                    ${TX.preventiva.tituloOs(p.titulo)}, ${trimPhp(TX.preventiva.descricaoOs(p.descricao, p.id))},
                    ${p.proxima}, NOW())`);
          return { id: (ins as unknown as { insertId: number }).insertId, numero };
        } catch (e) {
          if (tentativa < 4 && chaveDuplicada(e, 'uk_man_os_number')) continue;
          throw e;
        }
      }
    });
    if (!os) continue;
    await enviarAvisoDaRotina(
      db,
      {
        tipo: TX.preventiva.tipo,
        titulo: TX.preventiva.titulo(p.titulo),
        mensagem: TX.preventiva.mensagem(os.numero, p.equipamento),
        link: TX.preventiva.link(os.id),
      },
      TX.preventiva.permissao,
      comEmail,
    );
    // Como o $osCreated do PHP: conta à medida que anda (o erro de um plano no meio deixa a contagem parcial).
    c.os++;
  }
}

/** Passo 2 (MA219): a calibração de maior next_date de cada equipamento, na janela de 30 dias. */
async function passoCalibracoes(db: Db, comEmail: boolean, c: ContagensDosPassos): Promise<void> {
  const rows = linhas<{ equipamentoId: number; proxima: string; nome: string }>(
    await db.execute(sql`
      SELECT c.equipment_id AS equipamentoId, c.next_date AS proxima, e.name AS nome
      FROM (SELECT equipment_id, MAX(next_date) AS max_next FROM man_equipment_calibrations GROUP BY equipment_id) ult
      JOIN man_equipment_calibrations c ON c.equipment_id = ult.equipment_id AND c.next_date = ult.max_next
      JOIN man_equipment e ON e.id = c.equipment_id
      WHERE c.next_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)
      ORDER BY c.id`),
  );
  const hoje = hojeSaoPaulo();
  const T2 = TX.calibracao;
  // U6, rodada 2: o título que não cabe leva o equipamento no link (M/cron/run.php:211-221).
  const link = (titulo: string, base: string, eq: number) =>
    [...titulo].length > LN.titulo ? T2.linkComEquipamento(base, eq) : base;
  for (const r of rows) {
    const dias = diasAte(r.proxima, hoje);
    if (dias === null) continue;
    let aviso: AvisoDoModulo;
    if (dias < 0) {
      const titulo = T2.vencida.titulo(r.nome);
      aviso = {
        tipo: T2.vencida.tipo,
        titulo,
        mensagem: T2.vencida.mensagem(r.nome, dias),
        link: link(titulo, T2.vencida.link, r.equipamentoId),
      };
    } else if (dias <= Manutencao.LIMITES_GESTAO_MANUTENCAO.urgenteCalibracaoDias) {
      const titulo = T2.urgente.titulo(r.nome);
      aviso = {
        tipo: T2.urgente.tipo,
        titulo,
        mensagem: T2.urgente.mensagem(dias),
        link: link(titulo, T2.urgente.link, r.equipamentoId),
      };
    } else {
      const titulo = T2.aVencer.titulo(r.nome);
      aviso = {
        tipo: T2.aVencer.tipo,
        titulo,
        mensagem: T2.aVencer.mensagem(dias),
        link: link(titulo, T2.aVencer.link, r.equipamentoId),
      };
    }
    if (await enviarAvisoDaRotina(db, aviso, T2.permissao, comEmail)) c.calibracoes++;
  }
}

/** Passo 3 (MA220): peças ativas no mínimo ou abaixo, de todas as unidades. */
async function passoEstoque(db: Db, comEmail: boolean, c: ContagensDosPassos): Promise<void> {
  const pecas = linhas<{ id: number; nome: string; q: number; m: number }>(
    await db.execute(sql`
      SELECT id, name AS nome, quantity AS q, min_quantity AS m FROM man_parts
      WHERE status = 'active' AND quantity <= min_quantity ORDER BY id`),
  );
  for (const p of pecas) {
    const criou = await enviarAvisoDaRotina(
      db,
      {
        tipo: TX.estoque.tipo,
        titulo: TX.estoque.titulo(p.nome),
        mensagem: TX.estoque.mensagem(p.q, p.m),
        link: TX.estoque.link(p.id),
      },
      TX.estoque.permissao,
      comEmail,
    );
    if (criou) c.estoque++;
  }
}

/** O prazo do passo 4 (Cleanup::habilitado e Cleanup::dias('notifications')); 0 = não apagar. */
async function prazoDasNotificacoes(db: Db): Promise<number> {
  if (!Nucleo.limpezaLigada(await lerConfiguracao(db, 'cleanup.enabled'))) return 0;
  return Nucleo.prazoDoAlvo('notifications', await lerConfiguracao(db, 'cleanup.notifications_days'));
}

/** Passo 4 (MA221): as notificações LIDAS do módulo mais antigas que o prazo, em lotes. */
async function passoNotificacoesLidas(db: Db, dias: number, parar: AbortSignal): Promise<number> {
  let total = 0;
  for (;;) {
    const [r] = await db.execute(sql`
      DELETE FROM notifications
      WHERE module = ${SLUG} AND read_at IS NOT NULL AND created_at < DATE_SUB(NOW(), INTERVAL ${dias} DAY)
      LIMIT ${LOTE_LIMPEZA_NOTIFICACOES}`);
    const n = (r as unknown as { affectedRows: number }).affectedRows;
    total += n;
    if (n < LOTE_LIMPEZA_NOTIFICACOES || parar.aborted) return total;
  }
}

/**
 * O e-mail está ligado na Administração (mail.enabled efetivo, MA222/DM106)?
 * Desligado, a rotina grava as notificações e não enfileira nada; na dúvida
 * (configuração ilegível), não enfileira.
 */
async function emailLigado(db: Db, config: Config): Promise<boolean> {
  try {
    return (await configDoEmail(db, config)).campos.enabled === '1';
  } catch {
    return false;
  }
}

/** Os passos 0 a 4 de uma rodada de verdade. */
export async function executarPassos(
  db: Db,
  config: Config,
  linha: Linha,
  parar: AbortSignal,
): Promise<ContagensDosPassos> {
  const c: ContagensDosPassos = { atrasos: 0, os: 0, calibracoes: 0, estoque: 0, notificacoesApagadas: 0 };
  const comEmail = await emailLigado(db, config);
  const passo = async (nome: string, f: () => Promise<void>) => {
    if (parar.aborted) return;
    try {
      await f();
    } catch {
      linha(`manutencao-rotina: ERRO no passo ${nome}.`);
    }
  };
  await passo('atrasos', async () => {
    await passoAtrasos(db, comEmail, c);
    linha(`Atrasos: ${c.atrasos} plano(s) com aviso novo.`);
  });
  await passo('preventivas', async () => {
    await passoPreventivas(db, comEmail, c);
    linha(`Preventivas: ${c.os} OS criadas.`);
  });
  await passo('calibracao', async () => {
    await passoCalibracoes(db, comEmail, c);
    linha(`Calibração: ${c.calibracoes} notificações geradas.`);
  });
  await passo('estoque', async () => {
    await passoEstoque(db, comEmail, c);
    linha(`Estoque: ${c.estoque} notificações geradas.`);
  });
  await passo('notificacoes', async () => {
    const dias = await prazoDasNotificacoes(db);
    if (dias > 0) {
      c.notificacoesApagadas = await passoNotificacoesLidas(db, dias, parar);
      linha(`Notificações antigas removidas: ${c.notificacoesApagadas}.`);
    } else {
      linha('Notificações antigas: limpeza desligada na Administração, nada removido.');
    }
  });
  return c;
}

/** `--simular`: as mesmas contagens sem gravar nada. */
export async function simularPassos(db: Db): Promise<ContagensDosPassos> {
  const um = async (q: ReturnType<typeof sql>) =>
    Number(linhas<{ n: number }>(await db.execute(q))[0]?.n ?? 0);
  const dias = await prazoDasNotificacoes(db);
  return {
    atrasos: AVISO_DE_ATRASO_NA_ROTINA
      ? await um(
          sql`SELECT COUNT(*) AS n FROM man_maintenance_plans WHERE status = 'active' AND next_date < CURDATE()`,
        )
      : 0,
    os: await um(
      sql`SELECT COUNT(*) AS n FROM man_maintenance_plans WHERE status = 'active' AND next_date IS NOT NULL AND next_date <= CURDATE()`,
    ),
    calibracoes: await um(sql`
      SELECT COUNT(*) AS n FROM (SELECT equipment_id, MAX(next_date) AS m FROM man_equipment_calibrations GROUP BY equipment_id) t
      WHERE t.m <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)`),
    estoque: await um(
      sql`SELECT COUNT(*) AS n FROM man_parts WHERE status = 'active' AND quantity <= min_quantity`,
    ),
    notificacoesApagadas:
      dias > 0
        ? await um(
            sql`SELECT COUNT(*) AS n FROM notifications WHERE module = ${SLUG} AND read_at IS NOT NULL AND created_at < DATE_SUB(NOW(), INTERVAL ${dias} DAY)`,
          )
        : 0,
  };
}

/** A auditoria da rodada (MA223): cron_run, system, sem usuário nem id, só números. */
export async function auditarRodada(
  db: Db,
  c: ContagensDosPassos,
  codigos: number,
  linha: Linha,
): Promise<void> {
  const log = {
    error: () => linha('manutencao-rotina: a auditoria cron_run falhou.'),
  } as unknown as FastifyBaseLogger;
  await registrarAuditoria(
    db,
    {
      usuarioId: null,
      modulo: SLUG,
      acao: 'cron_run',
      entidade: 'system',
      entidadeId: null,
      detalhes: TX.auditoria(c.os, c.calibracoes, c.estoque, codigos),
      ip: '',
    },
    log,
  );
}
