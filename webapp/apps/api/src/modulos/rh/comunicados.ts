/**
 * Comunicados do RH (RH10; docs/porte-rh-parte-c.md RHC26–RHC37, XR210,
 * XR213, XR214, XR223, XR230, DR208): consultas da lista e da leitura, a
 * derivação do texto a partir do HTML do editor, a regra de quem pode ler,
 * a marca de leitura e o despacho (notificações em lote e e-mails pela fila)
 * de M/Announcement.php.
 *
 * Auditoria só com o id (RHC30); nada daqui loga título, corpo ou e-mail.
 */
import { sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '@unificar/db';
import { escaparHtml, sanitizarHtml, semTagsPhp } from '@unificar/documentos';
import { Aparencia, RH, trimPhp } from '@unificar/shared';
import type { Config } from '../../config';
import { lerValoresMarca } from '../../nucleo/aparencia/marca';
import { aplicarCasca, contextoDaCasca } from '../../nucleo/email/casca';
import { decodificarEntidadesPhp } from '../../nucleo/email/mensagem';
import { notificar } from '../../nucleo/notificacoes';
import { raizAntiga } from '../manutencao/comum';
import { afetadas, linhas } from './comum';
import { corpoParaEmail, enfileirarDespacho } from './despachoDeEmails';
import { avisoCortado, publicoAlvo } from './parteC';

const L = RH.LIMITES_RH_PARTE_C;

/** Teto da lista de quem gerencia (XR223): os 500 mais novos. */
export const TETO_LISTA_COMUNICADOS = 500;
/** Teto da lista do portal (Announcement::forPortal, LIMIT 50). */
export const TETO_PORTAL_COMUNICADOS = 50;

/** mb_substr($s, 0, $n): por caracteres (pontos de código), como o PHP. */
export function mbSubstr(s: string, n: number): string {
  const cps = Array.from(s);
  return cps.length <= n ? s : cps.slice(0, n).join('');
}
const mbStrlen = (s: string) => Array.from(s).length;

/** nl2br do PHP: `<br />` antes de cada quebra (mantida). */
export function nl2brPhp(t: string): string {
  return t.replace(/(\r\n|\n\r|\n|\r)/g, '<br />$1');
}

/**
 * formData do AnnouncementController (RHC29): o HTML passa pelo sanitizador
 * dos documentos; o texto é derivado dele (fim de p, div, li, h1–h6 e br
 * vira quebra, tags tiradas, entidades decodificadas, aparado); com o HTML
 * vazio e o texto simples preenchido, vale o texto e o HTML vira o texto
 * escapado com <br />.
 */
export function derivarCorpo(htmlCru: string, textoCru: string): { html: string; texto: string } {
  let html = sanitizarHtml(htmlCru);
  let texto = trimPhp(
    decodificarEntidadesPhp(semTagsPhp(html.replace(/<\/(p|div|li|h[1-6]|br)\s*>/gi, '\n'))),
  );
  const simples = RH.stringRh(textoCru);
  if (texto === '' && simples !== '') {
    texto = simples;
    html = nl2brPhp(escaparHtml(texto));
  }
  return { html, texto };
}

export interface LinhaComunicado {
  id: number;
  title: string;
  summary: string | null;
  body: string;
  body_html: string | null;
  type: string;
  department_id: number | null;
  published_at: string | null;
  expires_at: string | null;
  pinned: number;
  image_path: string | null;
  attachment_path: string | null;
  attachment_name: string | null;
  show_in_portal: number;
  send_email: number;
  emailed_at: string | null;
  notified_at: string | null;
  created_by: number | null;
  created_at: string;
}

const COLUNAS = sql.raw(`a.id, a.title, a.summary, a.body, a.body_html, a.type, a.department_id,
  DATE_FORMAT(a.published_at, '%Y-%m-%d %H:%i:%s') AS published_at,
  DATE_FORMAT(a.expires_at, '%Y-%m-%d') AS expires_at, a.pinned, a.image_path, a.attachment_path,
  a.attachment_name, a.show_in_portal, a.send_email,
  DATE_FORMAT(a.emailed_at, '%Y-%m-%d %H:%i:%s') AS emailed_at,
  DATE_FORMAT(a.notified_at, '%Y-%m-%d %H:%i:%s') AS notified_at, a.created_by,
  DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at`);

/**
 * carga2-03: as colunas da LISTA — sem o `body_html` e com só o começo do
 * `body` (o trecho da lista usa os primeiros 300 caracteres e se há mais).
 * Antes a lista lia os dois corpos inteiros de até 500 comunicados a cada
 * pedido (200 comunicados de 1 MB eram 400 MB por pedido).
 */
const COLUNAS_LISTA = sql.raw(`a.id, a.title, a.summary,
  LEFT(a.body, ${L.caracteresTrechoLista + 1}) AS body, NULL AS body_html, a.type, a.department_id,
  DATE_FORMAT(a.published_at, '%Y-%m-%d %H:%i:%s') AS published_at,
  DATE_FORMAT(a.expires_at, '%Y-%m-%d') AS expires_at, a.pinned, a.image_path, a.attachment_path,
  a.attachment_name, a.show_in_portal, a.send_email,
  DATE_FORMAT(a.emailed_at, '%Y-%m-%d %H:%i:%s') AS emailed_at,
  DATE_FORMAT(a.notified_at, '%Y-%m-%d %H:%i:%s') AS notified_at, a.created_by,
  DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at`);

export async function buscarComunicado(db: Db, id: number): Promise<LinhaComunicado | null> {
  if (!(id > 0)) return null;
  const [l] = linhas<LinhaComunicado>(
    await db.execute(sql`SELECT ${COLUNAS} FROM rh_announcements a WHERE a.id = ${id} LIMIT 1`),
  );
  return l ? normalizar(l) : null;
}

function normalizar<T extends LinhaComunicado>(l: T): T {
  return {
    ...l,
    id: Number(l.id),
    department_id: l.department_id === null ? null : Number(l.department_id),
    pinned: Number(l.pinned),
    show_in_portal: Number(l.show_in_portal),
    send_email: Number(l.send_email),
    created_by: l.created_by === null ? null : Number(l.created_by),
  };
}

/** A data de hoje e o agora no relógio do banco (as comparações do PHP usam o do servidor). */
async function agoraDoBanco(db: Db): Promise<{ agora: string; hoje: string }> {
  const [l] = linhas<{ agora: string; hoje: string }>(
    await db.execute(
      sql`SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s') AS agora, DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoje`,
    ),
  );
  return l!;
}

/** Announcement::visibleTo: publicado (até agora), vigente e do departamento (ou geral). */
export function visivelPara(
  a: Pick<LinhaComunicado, 'published_at' | 'expires_at' | 'department_id'>,
  departamento: number | null,
  relogio: { agora: string; hoje: string },
): boolean {
  if (!a.published_at || a.published_at > relogio.agora) return false;
  if (a.expires_at && a.expires_at < relogio.hoje) return false;
  return !a.department_id || a.department_id === (departamento ?? 0);
}

/** Announcement::readableBy: quem gerencia lê tudo; os demais, o do portal e visível. */
export async function podeLerComunicado(
  db: Db,
  a: LinhaComunicado,
  gerencia: boolean,
  departamento: number | null,
): Promise<boolean> {
  if (gerencia) return true;
  return a.show_in_portal === 1 && visivelPara(a, departamento, await agoraDoBanco(db));
}

/** Announcement::markRead (uma vez por conta). */
export async function marcarLido(db: Db, id: number, usuarioId: number): Promise<void> {
  await db.execute(
    sql`INSERT IGNORE INTO rh_announcement_reads (announcement_id, user_id) VALUES (${id}, ${usuarioId})`,
  );
}

interface LinhaDaLista extends LinhaComunicado {
  author_name: string | null;
  department_name: string | null;
  is_read: number;
  read_count?: number;
}

export type ModoDaLista =
  | { tipo: 'gerencia' }
  | { tipo: 'portal'; departamento: number | null }
  | { tipo: 'restrito'; departamento: number | null };

/**
 * A lista do módulo (RHC27, DR213): quem gerencia vê tudo (rascunhos e
 * expirados, os 500 mais novos, XR223); quem não gerencia e tem `my.view`, a
 * do portal (forPortal); os demais, o publicado, vigente, do portal e do seu
 * departamento ou geral.
 */
export async function listaDeComunicados(
  db: Db,
  usuarioId: number,
  modo: ModoDaLista,
): Promise<RH.ComunicadoDaLista[]> {
  const relogio = await agoraDoBanco(db);
  let filtro = sql``;
  let teto = TETO_LISTA_COMUNICADOS;
  if (modo.tipo !== 'gerencia') {
    filtro = sql`WHERE a.show_in_portal = 1 AND a.published_at IS NOT NULL AND a.published_at <= NOW()
      AND (a.expires_at IS NULL OR a.expires_at >= CURDATE())
      AND (a.department_id IS NULL OR a.department_id = ${modo.departamento ?? 0})`;
    if (modo.tipo === 'portal') teto = TETO_PORTAL_COMUNICADOS;
  }
  const contagem =
    modo.tipo === 'gerencia'
      ? sql`, (SELECT COUNT(*) FROM rh_announcement_reads rr WHERE rr.announcement_id = a.id) AS read_count`
      : sql``;
  const ordem =
    modo.tipo === 'portal'
      ? sql`ORDER BY a.pinned DESC, a.published_at DESC, a.id DESC`
      : sql`ORDER BY a.pinned DESC, COALESCE(a.published_at, a.created_at) DESC, a.id DESC`;
  const rs = linhas<LinhaDaLista>(
    await db.execute(sql`
      SELECT ${COLUNAS_LISTA}, u.name AS author_name, d.name AS department_name,
             (r.user_id IS NOT NULL) AS is_read ${contagem}
        FROM rh_announcements a
        LEFT JOIN users u ON a.created_by = u.id
        LEFT JOIN rh_departments d ON d.id = a.department_id
        LEFT JOIN rh_announcement_reads r ON r.announcement_id = a.id AND r.user_id = ${usuarioId}
        ${filtro}
        ${ordem}
        LIMIT ${teto}`),
  );
  return rs.map((bruta) => {
    const l = normalizar(bruta);
    const corpo = l.body ?? '';
    const trecho =
      l.summary && l.summary !== ''
        ? l.summary
        : mbSubstr(corpo, L.caracteresTrechoLista) + (mbStrlen(corpo) > L.caracteresTrechoLista ? '…' : '');
    const item: RH.ComunicadoDaLista = {
      id: l.id,
      titulo: l.title,
      trecho,
      tipo: tipoValido(l.type),
      publicadoEm: l.published_at,
      criadoEm: l.created_at,
      validade: l.expires_at,
      fixo: l.pinned === 1,
      rascunho: !l.published_at,
      expirado: !!l.expires_at && l.expires_at < relogio.hoje,
      departamento: l.department_name,
      autor: modo.tipo === 'portal' ? null : l.author_name,
      capa: !!l.image_path,
      anexo: !!l.attachment_path,
      lido: Number(bruta.is_read) === 1,
    };
    if (modo.tipo === 'gerencia') {
      item.leituras = Number(bruta.read_count ?? 0);
      item.portal = l.show_in_portal === 1;
      item.email = l.send_email === 1;
      item.emailEnviadoEm = l.emailed_at;
    }
    return item;
  });
}

function tipoValido(t: string): RH.TipoComunicado {
  return (RH.TIPOS_COMUNICADO as readonly string[]).includes(t) ? (t as RH.TipoComunicado) : 'informativo';
}

/** A leitura (RHC34, RHC35): o HTML gravado (já sanitizado) ou o texto. */
export async function comunicadoParaLeitura(
  db: Db,
  a: LinhaComunicado,
  usuarioId: number,
  gerencia: boolean,
): Promise<RH.ComunicadoLeitura> {
  const [extra] = linhas<{
    autor: string | null;
    departamento: string | null;
    lido: number;
    leituras: number;
  }>(
    await db.execute(sql`
      SELECT (SELECT name FROM users WHERE id = ${a.created_by ?? 0}) AS autor,
             (SELECT name FROM rh_departments WHERE id = ${a.department_id ?? 0}) AS departamento,
             EXISTS(SELECT 1 FROM rh_announcement_reads WHERE announcement_id = ${a.id} AND user_id = ${usuarioId}) AS lido,
             (SELECT COUNT(*) FROM rh_announcement_reads WHERE announcement_id = ${a.id}) AS leituras`),
  );
  const relogio = await agoraDoBanco(db);
  const r: RH.ComunicadoLeitura = {
    id: a.id,
    titulo: a.title,
    tipo: tipoValido(a.type),
    publicadoEm: a.published_at,
    criadoEm: a.created_at,
    validade: a.expires_at,
    fixo: a.pinned === 1,
    rascunho: !a.published_at,
    expirado: !!a.expires_at && a.expires_at < relogio.hoje,
    departamento: extra?.departamento ?? null,
    autor: extra?.autor ?? null,
    capa: !!a.image_path,
    anexo: !!a.attachment_path,
    lido: Number(extra?.lido ?? 0) === 1,
    resumo: a.summary,
    corpoHtml: a.body_html && a.body_html !== '' ? a.body_html : null,
    corpoTexto: a.body,
    nomeAnexo: a.attachment_path ? (a.attachment_name ?? null) : null,
  };
  if (gerencia) {
    r.leituras = Number(extra?.leituras ?? 0);
    r.portal = a.show_in_portal === 1;
    r.email = a.send_email === 1;
    r.emailEnviadoEm = a.emailed_at;
  }
  return r;
}

// ---------------------------------------------------------------------------
// Despacho (RHC31, RHC32, RHC37; DR208)
// ---------------------------------------------------------------------------

/** O aviso no lugar do corpo grande demais para o e-mail (carga2-02, XR244). */
export const AVISO_CORPO_NO_PORTAL = 'O texto completo deste comunicado está no portal do funcionário.';

/** O corpo do e-mail (Announcement::emailHtml, sem a capa: XR230), já na casca do portal. */
export async function htmlDoEmail(db: Db, config: Config, a: LinhaComunicado): Promise<string> {
  const { valores } = await lerValoresMarca(db, null);
  const corDoTipo =
    a.type === 'urgente'
      ? Aparencia.cor(valores.danger, '#dc3545')
      : a.type === 'celebracao'
        ? Aparencia.cor(valores.success, '#198754')
        : Aparencia.tokenDaMarca('primary', valores);
  const rotulo =
    (RH.ROTULOS_TIPO_COMUNICADO as Record<string, string>)[a.type] ??
    a.type.charAt(0).toUpperCase() + a.type.slice(1);
  const e = escaparHtml;
  // carga2-02: sem as imagens embutidas e com teto (o PHP leva o corpo inteiro, PDR233).
  const corpo = corpoParaEmail(
    a.body_html && a.body_html !== '' ? a.body_html : nl2brPhp(e(a.body ?? '')),
    AVISO_CORPO_NO_PORTAL,
  ).corpo;
  const resumo =
    a.summary && a.summary !== ''
      ? `<p style="font-size:15px;color:#555;margin:0 0 16px"><em>${e(a.summary)}</em></p>`
      : '';
  const anexo =
    a.attachment_name && a.attachment_name !== ''
      ? `<p style="margin:16px 0 0;font-size:13px;color:#555">📎 Anexo disponível no portal: ${e(a.attachment_name)}</p>`
      : '';
  const html =
    `<p style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:${corDoTipo};margin:0 0 8px">` +
    `${e(rotulo)}</p>` +
    resumo +
    corpo +
    anexo;
  const previaFonte = a.summary && a.summary !== '' ? a.summary : (a.body ?? '');
  const link = `${raizAntiga(config)}/index.php?m=rh&page=my&action=announcement&id=${a.id}`;
  return aplicarCasca(
    a.title,
    html,
    {
      destaque: corDoTipo,
      previa: mbSubstr(trimPhp(semTagsPhp(previaFonte)), L.caracteresPreheader),
      acao: { rotulo: 'Abrir no portal do funcionário', url: link },
    },
    await contextoDaCasca(db, config),
  );
}

/**
 * Announcement::dispatch: (1) no portal e ainda sem `notified_at`, uma
 * notificação para cada pessoa do público com conta ATIVA (XR214), num
 * `notificar` só, e grava `notified_at`; (2) com `send_email` e ainda sem
 * `emailed_at`, os e-mails pela fila e grava `emailed_at` mesmo sem
 * destinatário. carga1-02: a marca das notificações (UPDATE ... WHERE
 * notified_at IS NULL) vai na MESMA transação das notificações (um INSERT por
 * lote de 500: a linha fica presa só por esse instante), então dois pedidos ao
 * mesmo tempo não duplicam e uma falha no meio desfaz a marca junto. A dos
 * e-mails é tomada sozinha e os e-mails vão depois, em lotes, sem prender a
 * linha (revisão 2, carga2-01: `enfileirarDespacho`). O PHP marca depois do
 * laço (Announcement.php:126-160).
 */
export async function despachar(db: Db, config: Config, id: number): Promise<RH.DespachoComunicado> {
  const r: RH.DespachoComunicado = { notificados: 0, emailsEnfileirados: 0 };
  const a = await buscarComunicado(db, id);
  if (!a || !a.published_at) return r;
  const publico = await publicoAlvo(db, a.department_id);

  if (a.show_in_portal === 1 && !a.notified_at) {
    await db.transaction(async (tx) => {
      const tomou = afetadas(
        await tx.execute(
          sql`UPDATE rh_announcements SET notified_at = NOW() WHERE id = ${id} AND notified_at IS NULL`,
        ),
      );
      if (tomou === 0) return;
      const destinatarios = publico.filter((p) => p.usuarioId !== null).map((p) => p.usuarioId!);
      if (destinatarios.length === 0) return;
      const mensagem =
        a.summary && a.summary !== '' ? a.summary : mbSubstr(a.body ?? '', L.caracteresMensagemNotificacao);
      const aviso = avisoCortado(`Comunicado: ${a.title}`, mensagem);
      r.notificados = await notificar(tx, {
        destinatarios,
        modulo: 'rh',
        tipo: a.type === 'urgente' ? 'warning' : 'info',
        titulo: aviso.titulo,
        mensagem: aviso.mensagem,
        link: `index.php?m=rh&page=my&action=announcement&id=${id}`,
      });
    });
  }

  if (a.send_email === 1 && !a.emailed_at) {
    // carga2-01: a marca sozinha e os e-mails depois, em lotes (despachoDeEmails.ts).
    r.emailsEnfileirados = await enfileirarDespacho(db, {
      tabela: 'rh_announcements',
      id,
      refTipo: 'announcement',
      assunto: `[Comunicado] ${a.title}`,
      destinatarios: publico
        .filter((p) => p.emailReal !== null)
        .map((p) => ({ email: p.emailReal!, nome: p.nome })),
      html: () => htmlDoEmail(db, config, a),
    });
  }
  return r;
}

/** O código do log quando o despacho não termina (só o código, nada do comunicado). */
export const CODIGO_DESPACHO = 'DESPACHO_RH';

/**
 * carga1-02: o item já foi gravado; se o despacho falha, a resposta é de
 * sucesso com o aviso de que o envio será refeito (as marcas voltaram com a
 * transação), em vez de 500 com o item publicado.
 */
export async function despachoSemDerrubar(
  log: FastifyBaseLogger,
  fazer: () => Promise<RH.DespachoComunicado>,
): Promise<{ despacho: RH.DespachoComunicado; pendente: boolean }> {
  try {
    return { despacho: await fazer(), pendente: false };
  } catch (e) {
    const erro = e as { code?: string; cause?: { code?: string } };
    log.error(
      { codigo: CODIGO_DESPACHO, erro: erro.code ?? erro.cause?.code ?? '-' },
      'rh: despacho do aviso não terminou',
    );
    return { despacho: { notificados: 0, emailsEnfileirados: 0 }, pendente: true };
  }
}

/** A mensagem de afterSave com as contagens do despacho (e o aviso, se ele não terminou). */
export function mensagemComDespacho(base: string, d: RH.DespachoComunicado, pendente = false): string {
  let m = base;
  if (d.notificados) m += ` ${d.notificados} funcionário(s) notificado(s) no portal.`;
  if (d.emailsEnfileirados) m += ` ${d.emailsEnfileirados} e-mail(s) enfileirado(s).`;
  if (pendente) m += RH.MENSAGENS_RH_PARTE_C.despachoPendente;
  return m;
}

/** published_at gravado e já chegou (o strtotime($published_at) <= time() do afterSave)? */
export async function publicadoAgora(db: Db, publicadoEm: string | null): Promise<boolean> {
  if (!publicadoEm) return false;
  const { agora } = await agoraDoBanco(db);
  return publicadoEm <= agora;
}
