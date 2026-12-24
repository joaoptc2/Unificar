/**
 * Avisos do módulo Manutenção sobre os serviços do núcleo
 * (docs/porte-manutencao.md MA18, MA19, MA87, MA105; DM1, DM2):
 *
 *  - gestoresDoAviso / notificarGestores: manModuleManagers +
 *    manNotifyManagers — quem tem a micropermissão do assunto
 *    (Permissoes.usuariosCom, admins globais inclusos, negações
 *    respeitadas), ativo, por nome; UMA notificação do núcleo por pessoa,
 *    gravada pelo `notificar` (todos ou nenhum);
 *  - emailDoAviso / notificarComEmail: o e-mail do módulo (assunto e corpo
 *    exatos do PHP) pela FILA do núcleo, no lugar do mail() nativo — um
 *    e-mail por usuário por alerta (DM2, DM106, padrão a confirmar pelo
 *    dono). Nenhuma tela envia e-mail: só a rotina (passos 0 a 3, rotina.ts);
 *  - destaquesDoModulo: o que o GET da tela de notificações GRAVAVA no PHP
 *    ("Manutenção Atrasada", "Estoque Baixo") vira só um destaque na tela,
 *    sem gravar nada (DM1). O de plano atrasado passou para a rotina (passo
 *    0, DM101, padrão a confirmar pelo dono).
 *
 * Nada aqui loga destinatário, título, mensagem ou e-mail (LGPD).
 */
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { manEquipment, manMaintenancePlans, manParts, users, type Db } from '@unificar/db';
import { Manutencao, Nucleo } from '@unificar/shared';
import { enfileirar } from '../../nucleo/email/fila';
import { notificar } from '../../nucleo/notificacoes';
import { Permissoes } from '../../nucleo/permissoes';
import { SLUG } from './comum';

const { MENSAGENS_MANUTENCAO: M, TEXTOS_GRAVADOS_MANUTENCAO: T, LIMITES_MANUTENCAO: L } = Manutencao;

export interface Gestor {
  id: number;
  nome: string;
  email: string | null;
}

/**
 * manModuleManagers($permKey): os usuários com a micropermissão, ativos,
 * ordenados por nome. O e-mail só é lido quando pedido (a rotina da parte
 * b); a notificação não precisa dele.
 */
export async function gestoresDoAviso(
  db: Db,
  chave: string,
  opcoes: { comEmail?: boolean } = {},
): Promise<Gestor[]> {
  const ids = await new Permissoes(db).usuariosCom(SLUG, chave);
  if (ids.length === 0) return [];
  const linhas = await db
    .select({
      id: users.id,
      nome: users.name,
      ...(opcoes.comEmail ? { email: users.email } : {}),
    })
    .from(users)
    .where(and(eq(users.active, true), inArray(users.id, ids)))
    .orderBy(asc(users.name));
  return linhas.map((l) => ({
    id: l.id,
    nome: l.nome,
    email: 'email' in l ? ((l as { email: string | null }).email ?? null) : null,
  }));
}

export interface AvisoDoModulo {
  tipo: string;
  titulo: string;
  mensagem: string;
  /** Link no formato antigo (DM7), que o tradutor atende. */
  link: string | null;
}

const LN = Nucleo.LIMITES_NOTIFICACAO;
const pontosDeCodigo = (t: string) => Array.from(t);

/**
 * Notifications::caber do PHP (U6, correções urgentes de 23/12/2026): desde
 * então o cron da Manutenção corta o título "prefixo + nome" (o nome vai até
 * 200 caracteres) antes da conferência de repetição e do INSERT, e o e-mail
 * leva o título cortado. O `notificar` do núcleo recusa título longo (XN17):
 * o aviso passa por aqui antes, com os cortes do PHP — título em 189
 * caracteres (pontos de código, como o mb_substr) mais "…"; mensagem nos
 * primeiros 65 532 bytes sem partir caractere (mb_strcut) mais "…"; link
 * longo não é gravado (cortado, levaria a outro registro); tipo cortado. O
 * que cabe passa igual. O contrato do `notificar` conta caracteres do mesmo
 * jeito (o `.max()` do zod 4.6 mede em pontos de código, como a coluna
 * utf8mb4): o que sai daqui, emoji incluso, ele aceita (rv7a-01).
 */
export function caberNoAviso(aviso: AvisoDoModulo): AvisoDoModulo {
  const titulo = pontosDeCodigo(aviso.titulo);
  const tipo = pontosDeCodigo(aviso.tipo);
  let mensagem = aviso.mensagem;
  const bytes = new TextEncoder().encode(mensagem);
  if (bytes.length > LN.mensagemBytes) {
    let fim = LN.mensagemBytes - 3;
    while (fim > 0 && (bytes[fim]! & 0xc0) === 0x80) fim--;
    mensagem = `${new TextDecoder().decode(bytes.subarray(0, fim))}…`;
  }
  return {
    tipo: tipo.length > LN.tipo ? tipo.slice(0, LN.tipo).join('') : aviso.tipo,
    titulo: titulo.length > LN.titulo ? `${titulo.slice(0, LN.titulo - 1).join('')}…` : aviso.titulo,
    mensagem,
    link: aviso.link !== null && pontosDeCodigo(aviso.link).length > LN.link ? null : aviso.link,
  };
}

/**
 * manNotifyManagers(): uma notificação do núcleo para cada gestor da
 * chave (padrão service_orders.edit), com os cortes do PHP (caberNoAviso).
 * Devolve os ids notificados.
 */
export async function notificarGestores(
  db: Db,
  avisoInteiro: AvisoDoModulo,
  chave = 'service_orders.edit',
): Promise<number[]> {
  const gestores = await gestoresDoAviso(db, chave);
  if (gestores.length === 0) return [];
  const aviso = caberNoAviso(avisoInteiro);
  await notificar(db, {
    destinatarios: gestores.map((g) => g.id),
    modulo: SLUG,
    tipo: aviso.tipo,
    titulo: aviso.titulo,
    mensagem: aviso.mensagem,
    link: aviso.link,
  } satisfies Nucleo.NotificacaoNova);
  return gestores.map((g) => g.id);
}

const escapar = (t: string) =>
  t
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

/** nl2br() do PHP: <br /> antes de cada quebra (\r\n, \n\r, \n, \r), mantendo a quebra. */
const nl2br = (t: string) => t.replace(/(\r\n|\n\r|\n|\r)/g, '<br />$1');

/**
 * O e-mail do aviso (M/cron/run.php:95-100, MA19): assunto
 * "[Manutenção] <título>" e o corpo HTML do PHP. A casca visual do núcleo
 * é aplicada no envio (NC27).
 */
export function emailDoAviso(titulo: string, mensagem: string): { assunto: string; html: string } {
  return {
    assunto: T.assuntoEmail(titulo),
    html:
      `<h3 style="margin:0 0 8px;color:#0f172a">${escapar(titulo)}</h3>` +
      `<p style="color:#334155;line-height:1.5">${nl2br(escapar(mensagem))}</p>` +
      '<p style="color:#94a3b8;font-size:12px;margin-top:16px">Enviado automaticamente pelo cron do módulo Manutenção.</p>',
  };
}

/**
 * Notificação + e-mail (o man_cron_push_notification da parte b, sem a
 * deduplicação, que é da rotina e compara o título já cortado, como o PHP;
 * com os cortes do PHP, caberNoAviso): uma notificação por gestor e um
 * e-mail pela fila para cada um com e-mail (ref_type = o tipo, ref_id = o id
 * da notificação criada). Devolve quantas notificações e quantos e-mails.
 */
export async function notificarComEmail(
  db: Db,
  avisoInteiro: AvisoDoModulo,
  chave: string,
): Promise<{ notificacoes: number; emails: number }> {
  const gestores = await gestoresDoAviso(db, chave, { comEmail: true });
  // Os cortes do PHP antes de tudo: o e-mail também leva o título cortado.
  const aviso = caberNoAviso(avisoInteiro);
  let notificacoes = 0;
  let emails = 0;
  for (const g of gestores) {
    const r = await notificarUmComEmail(db, aviso, g);
    notificacoes++;
    if (r.email) emails++;
  }
  return { notificacoes, emails };
}

/**
 * Uma notificação para UM gestor e, se ele tem e-mail, um e-mail pela fila
 * (o corpo do laço do man_cron_push_notification, MA222). O aviso já vem
 * cortado (caberNoAviso). A rotina da parte (b) confere a repetição antes
 * (usuário × módulo × tipo × link × título × dia) e chama esta para cada
 * gestor que ainda não tem o aviso do dia.
 */
export async function notificarUmComEmail(
  db: Db,
  aviso: AvisoDoModulo,
  g: Gestor,
  opcoes: { email?: boolean } = {},
): Promise<{ idNotificacao: number | null; email: boolean }> {
  // Um INSERT por pessoa (como o PHP), pelo notificar do núcleo, na mesma
  // conexão da leitura do id (a transação): o id vai no ref_id do e-mail.
  const idNotificacao = await db.transaction(async (tx) => {
    await notificar(tx, {
      destinatarios: [g.id],
      modulo: SLUG,
      tipo: aviso.tipo,
      titulo: aviso.titulo,
      mensagem: aviso.mensagem,
      link: aviso.link,
    });
    const [linhas] = await tx.execute(sql`SELECT LAST_INSERT_ID() AS id`);
    return Number((linhas as unknown as { id: number }[])[0]?.id ?? 0) || null;
  });
  // MA222/DM106: com o e-mail desligado na Administração (mail.enabled), a rotina
  // não enfileira (o PHP mandava pelo mail() assim mesmo, PDM22); a notificação fica.
  if (opcoes.email === false || !g.email || g.email.trim() === '') return { idNotificacao, email: false };
  const { assunto, html } = emailDoAviso(aviso.titulo, aviso.mensagem);
  const id = await enfileirar(db, {
    para: g.email,
    assunto,
    html,
    modulo: SLUG,
    refTipo: aviso.tipo,
    refId: idNotificacao,
  });
  return { idNotificacao, email: id > 0 };
}

// ---------------------------------------------------------------------------
// DM1: o que o GET da tela de notificações gravava vira só destaque
// ---------------------------------------------------------------------------

export interface Destaques {
  planosAtrasados: Manutencao.Destaque[];
  planosAtrasadosAlem: number;
  pecasBaixas: Manutencao.Destaque[];
  pecasBaixasAlem: number;
}

/**
 * As mesmas frases que o PHP gravava (M/pages/notifications.php:61-101),
 * para a unidade da sessão, no máximo 50 de cada (com "e mais N"); nada é
 * gravado. Destinos da parte (b) (MA268): as Preventivas com o plano e a
 * tela da peça.
 */
export async function destaquesDoModulo(db: Db, unidade: number): Promise<Destaques> {
  const max = L.destaquesMax;
  const planos = await db
    .select({ id: manMaintenancePlans.id, titulo: manMaintenancePlans.title, equipamento: manEquipment.name })
    .from(manMaintenancePlans)
    .leftJoin(manEquipment, eq(manEquipment.id, manMaintenancePlans.equipmentId))
    .where(
      and(
        eq(manMaintenancePlans.hospitalId, unidade),
        eq(manMaintenancePlans.status, 'active'),
        sql`${manMaintenancePlans.nextDate} < CURDATE()`,
      ),
    )
    .orderBy(asc(manMaintenancePlans.id))
    .limit(max + 1);
  const [cp] =
    planos.length > max
      ? await db
          .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
          .from(manMaintenancePlans)
          .where(
            and(
              eq(manMaintenancePlans.hospitalId, unidade),
              eq(manMaintenancePlans.status, 'active'),
              sql`${manMaintenancePlans.nextDate} < CURDATE()`,
            ),
          )
      : [{ n: planos.length }];
  const pecas = await db
    .select({
      id: manParts.id,
      nome: manParts.name,
      quantidade: manParts.quantity,
      minimo: manParts.minQuantity,
    })
    .from(manParts)
    .where(
      and(
        eq(manParts.hospitalId, unidade),
        eq(manParts.status, 'active'),
        lte(manParts.quantity, manParts.minQuantity),
      ),
    )
    .orderBy(asc(manParts.id))
    .limit(max + 1);
  const [cpc] =
    pecas.length > max
      ? await db
          .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
          .from(manParts)
          .where(
            and(
              eq(manParts.hospitalId, unidade),
              eq(manParts.status, 'active'),
              lte(manParts.quantity, manParts.minQuantity),
            ),
          )
      : [{ n: pecas.length }];
  return {
    planosAtrasados: planos.slice(0, max).map((p) => ({
      titulo: M.tituloManutencaoAtrasada,
      // {$m['equip_name']} de um plano sem equipamento é "" no PHP.
      mensagem: M.manutencaoAtrasada(p.titulo, p.equipamento ?? ''),
      // MA268: o destaque leva às Preventivas, com o plano.
      destino: `/manutencao/preventivas?plano=${p.id}`,
    })),
    planosAtrasadosAlem: Math.max(0, (cp?.n ?? 0) - max),
    pecasBaixas: pecas.slice(0, max).map((p) => ({
      titulo: M.tituloEstoqueBaixo,
      mensagem: M.estoqueBaixo(p.nome, p.quantidade, p.minimo),
      destino: `/manutencao/estoque/${p.id}`,
    })),
    pecasBaixasAlem: Math.max(0, (cpc?.n ?? 0) - max),
  };
}
