/**
 * Rotina `manutencao-rotina`, passos 0 a 4 e a auditoria cron_run
 * (docs/porte-manutencao.md MA218-MA225; M/cron/run.php:62-344;
 * DM101, DM102, DM106, XM121).
 *
 * Ordem de uma rodada: 0 (aviso de atraso, DM101), 1 (preventivas), 2
 * (calibrações), 3 (estoque), 4 (notificações lidas antigas), 5 (códigos,
 * tarefas.ts), auditoria. Cada passo isolado: o erro de um não impede os
 * seguintes, e a linha do journal leva só o nome do passo (nunca a mensagem
 * com valores; §3.5 do núcleo). No passo 1, também cada plano é isolado
 * (seg2-01): o erro de um plano não impede os outros. Os passos com erro vão
 * em `comErro` e a rodada sai como falha (carga2-04, XM128).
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
import { bytesUtf8, chaveDuplicada, cortarEmBytes, numeroDeOs, SLUG } from './comum';
import { BASE_DA_PROXIMA_DATA, proximaDataDoPlano } from './proximaData';

const TX = Manutencao.TEXTOS_ROTINA_MANUTENCAO;
const LN = Nucleo.LIMITES_NOTIFICACAO;

/** DM101 (padrão a confirmar pelo dono): o aviso de plano atrasado passa para a rotina. Trocar para false o desliga. */
export const AVISO_DE_ATRASO_NA_ROTINA = true;

/** Lote do DELETE das notificações lidas antigas (o PHP apaga tudo num comando). */
export const LOTE_LIMPEZA_NOTIFICACOES = 5000;

/**
 * carga1-04: teto de notificações apagadas pelo passo 4 numa rodada — o
 * mesmo `tetoPorAlvo` da limpeza do núcleo (MA221, NC43). O que passar fica
 * para a rodada seguinte ("restam N para a próxima rodada").
 */
export const TETO_LIMPEZA_NOTIFICACOES: number = Nucleo.LIMPEZA.tetoPorAlvo;

/**
 * seg1-03: os passos 0 a 3 leem os planos, calibrações e peças em páginas
 * pela chave (`id > último ... LIMIT`), só com as colunas do aviso; a
 * descrição do plano (até 64 KB) é lida uma por vez, dentro da transação que
 * reivindica o plano. Antes uma consulta trazia todos os planos vencidos com
 * a descrição inteira: 4 mil planos de 64 KB passavam do heap de 256 MB da
 * unit e a rodada morria sem chegar aos passos seguintes.
 */
export const LOTE_DA_ROTINA = 500;

const linhas = <T>(r: unknown): T[] => (r as [T[]])[0];

/** Os passos (nomes fixos do registro, `comErro`). */
export type PassoDaRotina = NonNullable<Manutencao.ContagensRotinaManutencao['comErro']>[number];

/**
 * Falhas de uma rodada (carga2-04): os erros que a rotina engole para seguir
 * — o de um gestor num aviso, o de um plano no passo 1 — contam aqui, e o
 * passo em que aconteceram entra em `comErro`.
 */
export interface Falhas {
  n: number;
}

/**
 * seg2-01 (XM127): a descrição da OS que o passo 1 grava — a do plano mais o
 * sufixo, com o trim() do PHP — cortada por bytes (sem partir um caractere)
 * para caber na coluna TEXT. A API não deixa gravar descrição de plano maior
 * que DESCRICAO_PLANO_BYTES_MAX; o corte vale para o plano legado (gravado
 * pelo PHP, que aceitava até 65 535 bytes e então nunca gerava a OS).
 */
export function descricaoDaOs(descricao: string | null, planoId: number): string {
  const inteira = trimPhp(TX.preventiva.descricaoOs(descricao, planoId));
  if (bytesUtf8(inteira) <= TEXTO_BYTES) return inteira;
  const sufixo = TX.preventiva.descricaoOs('', planoId);
  return trimPhp(cortarEmBytes(descricao ?? '', TEXTO_BYTES - bytesUtf8(sufixo)) + sufixo);
}
const TEXTO_BYTES = Manutencao.LIMITES_GESTAO_MANUTENCAO.colunas.textoBytes;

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
/**
 * A conferência "este gestor já tem o mesmo aviso hoje?" (MA222). carga1-02:
 * o dia vai como faixa de `created_at` (`>= CURDATE() AND < CURDATE() + 1
 * dia`, o mesmo resultado de `DATE(created_at) = CURDATE()`), para o índice
 * `idx_notif_dedup` (user_id, module, title, created_at; migração do D 004,
 * etapa 11) ler só as linhas de hoje;
 * com o DATE() o índice parava no tipo e lia todo o histórico do gestor
 * daquele tipo, a cada aviso de cada rodada.
 */
export function consultaDoAvisoDeHoje(
  usuarioId: number,
  aviso: Pick<AvisoDoModulo, 'tipo' | 'titulo' | 'mensagem' | 'link'>,
  mesmoTextoBasta = false,
) {
  const mesmoLink = sql`(link <=> ${aviso.link})`;
  const jaDado = mesmoTextoBasta ? sql`(${mesmoLink} OR message = ${aviso.mensagem})` : mesmoLink;
  return sql`
    SELECT 1 AS x FROM notifications
    WHERE user_id = ${usuarioId} AND module = ${SLUG} AND type = ${aviso.tipo}
      AND ${jaDado} AND title = ${aviso.titulo}
      AND created_at >= CURDATE() AND created_at < CURDATE() + INTERVAL 1 DAY
    LIMIT 1`;
}

export async function enviarAvisoDaRotina(
  db: Db,
  avisoInteiro: AvisoDoModulo,
  chave: string,
  comEmail = true,
  mesmoTextoBasta = false,
  falhas?: Falhas,
): Promise<boolean> {
  const aviso = caberNoAviso(avisoInteiro);
  let criou = false;
  for (const g of await gestoresDoAviso(db, chave, { comEmail: true })) {
    try {
      const ja = linhas(await db.execute(consultaDoAvisoDeHoje(g.id, aviso, mesmoTextoBasta)));
      if (ja.length > 0) continue;
      await notificarUmComEmail(db, aviso, g, { email: comEmail });
      criou = true;
    } catch {
      // Como o PHP: o erro de um gestor não impede os outros (sem valores no log);
      // carga2-04: conta, e o passo sai em `comErro`.
      if (falhas) falhas.n++;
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

/**
 * As linhas de uma consulta em páginas pela chave (seg1-03): `pagina(último)`
 * traz até LOTE_DA_ROTINA. Com o SIGTERM (carga1-03), para entre uma linha e
 * a seguinte: o plano em andamento termina (a OS e a reivindicação são da
 * mesma transação) e o resto fica para a próxima rodada.
 */
async function* emPaginas<T extends { id: number }>(
  pagina: (ultimo: number) => Promise<T[]>,
  parar?: AbortSignal,
): AsyncGenerator<T> {
  let ultimo = 0;
  for (;;) {
    if (parar?.aborted) return;
    const lote = await pagina(ultimo);
    for (const l of lote) {
      if (parar?.aborted) return;
      yield l;
    }
    if (lote.length < LOTE_DA_ROTINA) return;
    ultimo = lote[lote.length - 1]!.id;
  }
}

/** Passo 0 (MA225, DM101): um aviso por plano ativo com next_date < hoje, para maintenance.edit. */
async function passoAtrasos(
  db: Db,
  comEmail: boolean,
  c: ContagensDosPassos,
  falhas: Falhas,
  parar?: AbortSignal,
): Promise<void> {
  if (!AVISO_DE_ATRASO_NA_ROTINA) return;
  const planos = emPaginas(
    async (ultimo) =>
      linhas<{ id: number; titulo: string; equipamento: string | null }>(
        await db.execute(sql`
          SELECT mp.id, mp.title AS titulo, e.name AS equipamento
          FROM man_maintenance_plans mp LEFT JOIN man_equipment e ON e.id = mp.equipment_id
          WHERE mp.status = 'active' AND mp.next_date IS NOT NULL AND mp.next_date < CURDATE()
            AND mp.id > ${ultimo}
          ORDER BY mp.id LIMIT ${LOTE_DA_ROTINA}`),
      ),
    parar,
  );
  for await (const p of planos) {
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
      falhas,
    );
    if (criou) c.atrasos++;
  }
}

/**
 * Passo 1 (MA218, DM102, XM121): os planos ativos vencidos de todas as
 * unidades viram OS; a reivindicação (UPDATE com a next_date lida) e a OS
 * vão na MESMA transação — se a OS falhar, o plano volta e a próxima rodada
 * tenta de novo. Duas rodadas ao mesmo tempo não criam duas OS.
 *
 * seg2-01: cada plano é isolado — o erro de um (a transação dele desfeita)
 * vira uma linha no journal só com o id do plano e conta em `falhas`, e os
 * planos seguintes, de todas as unidades, seguem. Antes o erro saía do laço:
 * um plano com descrição longa demais para a OS travava, em toda rodada, a
 * geração das OS de todos os planos de id maior.
 */
async function passoPreventivas(
  db: Db,
  comEmail: boolean,
  c: ContagensDosPassos,
  falhas: Falhas,
  linha: Linha,
  parar?: AbortSignal,
): Promise<void> {
  // seg1-03: sem a descrição aqui (ela vem dentro da transação de cada plano).
  const planos = emPaginas(
    async (ultimo) =>
      linhas<{
        id: number;
        hid: number;
        equipamentoId: number | null;
        titulo: string;
        frequencia: string;
        proxima: string;
        equipamento: string | null;
      }>(
        await db.execute(sql`
          SELECT mp.id, mp.hospital_id AS hid, mp.equipment_id AS equipamentoId, mp.title AS titulo,
                 mp.frequency AS frequencia, mp.next_date AS proxima, e.name AS equipamento
          FROM man_maintenance_plans mp LEFT JOIN man_equipment e ON e.id = mp.equipment_id
          WHERE mp.status = 'active' AND mp.next_date IS NOT NULL AND mp.next_date <= CURDATE()
            AND mp.id > ${ultimo}
          ORDER BY mp.id LIMIT ${LOTE_DA_ROTINA}`),
      ),
    parar,
  );
  const hoje = hojeSaoPaulo();
  for await (const p of planos) {
    let proxima: string;
    try {
      proxima = proximaDataDoPlano(BASE_DA_PROXIMA_DATA.rotina === 'hoje' ? hoje : p.proxima, p.frequencia);
    } catch {
      continue;
    }
    try {
      const os = await db.transaction(async (tx) => {
        const [r] = await tx.execute(sql`
          UPDATE man_maintenance_plans SET next_date = ${proxima}, last_executed = NOW()
          WHERE id = ${p.id} AND next_date = ${p.proxima} AND status = 'active'`);
        if ((r as unknown as { affectedRows: number }).affectedRows === 0) return null;
        // seg1-03: a descrição de UM plano por vez, já reivindicado.
        const [d] = linhas<{ descricao: string | null }>(
          await tx.execute(
            sql`SELECT description AS descricao FROM man_maintenance_plans WHERE id = ${p.id}`,
          ),
        );
        const descricao = descricaoDaOs(d?.descricao ?? null, p.id);
        for (let tentativa = 0; ; tentativa++) {
          const numero = numeroDeOs();
          try {
            const [ins] = await tx.execute(sql`
              INSERT INTO man_service_orders
                (hospital_id, equipment_id, os_number, type, priority, status, title, description, scheduled_date, created_at)
              VALUES (${p.hid}, ${p.equipamentoId}, ${numero}, 'preventive', 'medium', 'open',
                      ${TX.preventiva.tituloOs(p.titulo)}, ${descricao}, ${p.proxima}, NOW())`);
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
        false,
        falhas,
      );
      // Como o $osCreated do PHP: conta à medida que anda.
      c.os++;
    } catch {
      // Só o id do plano (nunca o título nem a mensagem do erro, que pode ter valores).
      falhas.n++;
      linha(`manutencao-rotina: ERRO no plano #${p.id} (passo preventivas).`);
    }
  }
}

/** Passo 2 (MA219): a calibração de maior next_date de cada equipamento, na janela de 30 dias. */
async function passoCalibracoes(
  db: Db,
  comEmail: boolean,
  c: ContagensDosPassos,
  falhas: Falhas,
  parar?: AbortSignal,
): Promise<void> {
  const rows = emPaginas(
    async (ultimo) =>
      linhas<{ id: number; equipamentoId: number; proxima: string; nome: string }>(
        await db.execute(sql`
          SELECT c.id, c.equipment_id AS equipamentoId, c.next_date AS proxima, e.name AS nome
          FROM (SELECT equipment_id, MAX(next_date) AS max_next FROM man_equipment_calibrations GROUP BY equipment_id) ult
          JOIN man_equipment_calibrations c ON c.equipment_id = ult.equipment_id AND c.next_date = ult.max_next
          JOIN man_equipment e ON e.id = c.equipment_id
          WHERE c.next_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY) AND c.id > ${ultimo}
          ORDER BY c.id LIMIT ${LOTE_DA_ROTINA}`),
      ),
    parar,
  );
  const hoje = hojeSaoPaulo();
  const T2 = TX.calibracao;
  // U6, rodada 2: o título que não cabe leva o equipamento no link (M/cron/run.php:211-221).
  const link = (titulo: string, base: string, eq: number) =>
    [...titulo].length > LN.titulo ? T2.linkComEquipamento(base, eq) : base;
  for await (const r of rows) {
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
    if (await enviarAvisoDaRotina(db, aviso, T2.permissao, comEmail, false, falhas)) c.calibracoes++;
  }
}

/** Passo 3 (MA220): peças ativas no mínimo ou abaixo, de todas as unidades. */
async function passoEstoque(
  db: Db,
  comEmail: boolean,
  c: ContagensDosPassos,
  falhas: Falhas,
  parar?: AbortSignal,
): Promise<void> {
  const pecas = emPaginas(
    async (ultimo) =>
      linhas<{ id: number; nome: string; q: number; m: number }>(
        await db.execute(sql`
          SELECT id, name AS nome, quantity AS q, min_quantity AS m FROM man_parts
          WHERE status = 'active' AND quantity <= min_quantity AND id > ${ultimo}
          ORDER BY id LIMIT ${LOTE_DA_ROTINA}`),
      ),
    parar,
  );
  for await (const p of pecas) {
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
      false,
      falhas,
    );
    if (criou) c.estoque++;
  }
}

/** O prazo do passo 4 (Cleanup::habilitado e Cleanup::dias('notifications')); 0 = não apagar. */
async function prazoDasNotificacoes(db: Db): Promise<number> {
  if (!Nucleo.limpezaLigada(await lerConfiguracao(db, 'cleanup.enabled'))) return 0;
  return Nucleo.prazoDoAlvo('notifications', await lerConfiguracao(db, 'cleanup.notifications_days'));
}

const onde4 = (dias: number) =>
  sql`module = ${SLUG} AND read_at IS NOT NULL AND created_at < DATE_SUB(NOW(), INTERVAL ${dias} DAY)`;

/**
 * Passo 4 (MA221): as notificações LIDAS do módulo mais antigas que o prazo,
 * em lotes, até o teto da rodada (carga1-04). Devolve quantas apagou e se
 * parou no teto (o resto fica para a próxima rodada).
 */
async function passoNotificacoesLidas(
  db: Db,
  dias: number,
  parar: AbortSignal,
  teto = TETO_LIMPEZA_NOTIFICACOES,
): Promise<{ apagadas: number; noTeto: boolean }> {
  let total = 0;
  for (;;) {
    const lote = Math.min(LOTE_LIMPEZA_NOTIFICACOES, teto - total);
    if (lote <= 0) return { apagadas: total, noTeto: true };
    const [r] = await db.execute(sql`DELETE FROM notifications WHERE ${onde4(dias)} LIMIT ${lote}`);
    const n = (r as unknown as { affectedRows: number }).affectedRows;
    total += n;
    if (n < lote || parar.aborted) return { apagadas: total, noTeto: false };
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

/** O resultado dos passos 0 a 4: as contagens e os passos com erro (carga2-04). */
export interface ResultadoDosPassos extends ContagensDosPassos {
  comErro: PassoDaRotina[];
}

/** Os passos 0 a 4 de uma rodada de verdade. `tetoNotificacoes` só muda nos testes. */
export async function executarPassos(
  db: Db,
  config: Config,
  linha: Linha,
  parar: AbortSignal,
  tetoNotificacoes = TETO_LIMPEZA_NOTIFICACOES,
): Promise<ResultadoDosPassos> {
  const c: ContagensDosPassos = { atrasos: 0, os: 0, calibracoes: 0, estoque: 0, notificacoesApagadas: 0 };
  const comErro: PassoDaRotina[] = [];
  const comEmail = await emailLigado(db, config);
  /**
   * Um passo isolado: o erro que sai dele vira a linha "ERRO no passo X." e
   * os seguintes rodam (como o PHP). carga2-04: o passo com erro — inclusive
   * o engolido no meio (um gestor, um plano) — entra em `comErro`.
   */
  const passo = async (nome: PassoDaRotina, f: (falhas: Falhas) => Promise<void>) => {
    if (parar.aborted) return;
    const falhas: Falhas = { n: 0 };
    try {
      await f(falhas);
    } catch {
      linha(`manutencao-rotina: ERRO no passo ${nome}.`);
      falhas.n++;
    }
    if (falhas.n > 0) comErro.push(nome);
  };
  await passo('atrasos', async (falhas) => {
    await passoAtrasos(db, comEmail, c, falhas, parar);
    linha(`Atrasos: ${c.atrasos} plano(s) com aviso novo.`);
  });
  await passo('preventivas', async (falhas) => {
    await passoPreventivas(db, comEmail, c, falhas, linha, parar);
    linha(`Preventivas: ${c.os} OS criadas.`);
  });
  await passo('calibracao', async (falhas) => {
    await passoCalibracoes(db, comEmail, c, falhas, parar);
    linha(`Calibração: ${c.calibracoes} notificações geradas.`);
  });
  await passo('estoque', async (falhas) => {
    await passoEstoque(db, comEmail, c, falhas, parar);
    linha(`Estoque: ${c.estoque} notificações geradas.`);
  });
  await passo('notificacoes', async () => {
    const dias = await prazoDasNotificacoes(db);
    if (dias > 0) {
      const r = await passoNotificacoesLidas(db, dias, parar, tetoNotificacoes);
      c.notificacoesApagadas = r.apagadas;
      let resto = '';
      if (r.noTeto) {
        const [q] = linhas<{ n: number }>(
          await db.execute(sql`SELECT COUNT(*) AS n FROM notifications WHERE ${onde4(dias)}`),
        );
        const restam = Number(q?.n ?? 0);
        if (restam > 0)
          resto = ` Restam ${restam} para a próxima rodada (teto de ${tetoNotificacoes} por rodada).`;
      }
      linha(`Notificações antigas removidas: ${c.notificacoesApagadas}.${resto}`);
    } else {
      linha('Notificações antigas: limpeza desligada na Administração, nada removido.');
    }
  });
  return { ...c, comErro };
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

/** A auditoria da rodada (MA223): cron_run, system, sem usuário nem id, só números. Devolve se gravou. */
export async function auditarRodada(
  db: Db,
  c: ContagensDosPassos,
  codigos: number,
  linha: Linha,
): Promise<boolean> {
  let gravou = true;
  const log = {
    error: () => {
      gravou = false;
      linha('manutencao-rotina: a auditoria cron_run falhou.');
    },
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
  return gravou;
}
