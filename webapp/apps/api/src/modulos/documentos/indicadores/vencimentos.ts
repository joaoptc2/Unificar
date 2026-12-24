/**
 * Tarefa `documentos-vencimentos` — o cron/check_expiring.php do módulo
 * (docs/porte-documentos-parte2.md §3.4; DI96–DI104, XI11, XI12, XI14):
 * documentos CONTROLADOS vencendo (todo dia, de hora em hora) e vencidos
 * (às segundas) → notificação pelo `notificar` do núcleo e e-mail pela fila
 * (`enfileirar`), um par documento × gestor por transação curta.
 *
 * Saída e registro só com contagens: nenhum título, nome, e-mail ou
 * mensagem de erro com valores.
 */
import { sql } from 'drizzle-orm';
import type { Banco, Db } from '@unificar/db';
import { escaparHtml } from '@unificar/documentos';
import type { Config } from '../../../config';
import { hojeSaoPaulo } from '../../../nucleo/datas';
import { configDoEmail } from '../../../nucleo/email/config';
import { emailValidoPhp } from '../../../nucleo/email/enderecos';
import { enfileirar } from '../../../nucleo/email/fila';
import { notificar } from '../../../nucleo/notificacoes';
import type { DeclaracaoTarefa, ResultadoTarefa } from '../../../nucleo/tarefas/tipos';
import {
  AVISO_A_GESTORES,
  destinatariosDoAviso,
  gestoresDosDocumentos,
  setoresDosGestores,
  type Gestor,
} from './destinatarios';

export const NOME_DA_TAREFA = 'documentos-vencimentos';
/** De hora em hora, aos 5 minutos (DI96; plano §10, item 11 — padrão a confirmar pelo dono). */
export const AGENDA_DOS_VENCIMENTOS = '*-*-* *:05:00';

/** APP_NAME do módulo (M/includes/config.php). */
const NOME_DO_SISTEMA = 'Gestão Documental';
/** VARCHAR(190) de notifications.title (XI11). */
const TITULO_MAX = 190;

export interface DocumentoVencendo {
  id: number;
  titulo: string;
  categoria: string | null;
  validade: string;
  setorId: number | null;
}

type Contagens = {
  vencendo: number;
  vencidos: number;
  notificacoes: number;
  emails: number;
  falhas: number;
};

export interface OpcoesVencimentos {
  simular: boolean;
  linha: (texto: string) => void;
  /** O relógio do processo (o `date()`/`strtotime('today')` do PHP); os testes o fixam. */
  agora?: Date;
}

// ---------------------------------------------------------------------------
// Datas como o PHP (fuso America/Sao_Paulo do processo)
// ---------------------------------------------------------------------------

const formatoDoDeslocamento = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  timeZoneName: 'longOffset',
});

function deslocamentoMin(instanteMs: number): number {
  const nome = formatoDoDeslocamento
    .formatToParts(new Date(instanteMs))
    .find((p) => p.type === 'timeZoneName')?.value;
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(nome ?? '');
  if (!m) return 0;
  const minutos = Number(m[2]) * 60 + Number(m[3] ?? 0);
  return m[1] === '-' ? -minutos : minutos;
}

/** strtotime('AAAA-MM-DD') do PHP: a meia-noite local (ou a primeira hora que existe nela), em segundos. */
export function strtotimeDia(data: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(data);
  if (!m) throw new Error('data fora do formato');
  const parede = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  let desloc = deslocamentoMin(parede + 3 * 3600_000);
  const confirmado = deslocamentoMin(parede - desloc * 60_000);
  if (confirmado !== desloc) desloc = confirmado;
  return Math.floor((parede - desloc * 60_000) / 1000);
}

/** (int) ((strtotime(a) - strtotime(b)) / 86400) do PHP. */
export function diasEntre(a: string, b: string): number {
  return Math.trunc((strtotimeDia(a) - strtotimeDia(b)) / 86400);
}

/** date('N') do PHP em São Paulo: 1 = segunda … 7 = domingo. */
export function diaDaSemanaSaoPaulo(agora: Date): number {
  const nome = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).format(
    agora,
  );
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(nome) + 1;
}

/** date('Y') do PHP em São Paulo. */
function anoSaoPaulo(agora: Date): string {
  return hojeSaoPaulo(agora).slice(0, 4);
}

/** date('d/m/Y', strtotime('AAAA-MM-DD')). */
function diaMesAno(data: string): string {
  return `${data.slice(8, 10)}/${data.slice(5, 7)}/${data.slice(0, 4)}`;
}

// ---------------------------------------------------------------------------
// Textos (DI100–DI102)
// ---------------------------------------------------------------------------

/** O link gravado na notificação: relativo, no formato antigo (DI100; traduzido na hora de mostrar). */
export function linkDoDocumento(id: number): string {
  return `index.php?m=documentos&url=documents%2Fview&id=${id}`;
}

/** O link do e-mail: sempre absoluto, com a origem do APP_URL (XI12). */
export function linkDoEmail(origem: string, id: number): string {
  return `${origem}/${linkDoDocumento(id)}`;
}

/**
 * O título da notificação: `prefixo + título do documento`. Quando passa dos
 * 190 caracteres da coluna (o PHP para a rotina inteira, PDI4), o título do
 * documento é cortado com "…" (XI11). Quebras de linha viram espaço (a
 * coluna é de uma linha só, XN17). Igual ao do PHP sempre que cabe.
 */
export function tituloDaNotificacao(prefixo: string, titulo: string): string {
  const inteiro = `${prefixo}${titulo.replace(/[\r\n\0]/g, ' ')}`;
  if (inteiro.length <= TITULO_MAX) return inteiro;
  const sobra = TITULO_MAX - prefixo.length - 1;
  let cortado = '';
  for (const c of Array.from(titulo.replace(/[\r\n\0]/g, ' '))) {
    if (cortado.length + c.length > sobra) break;
    cortado += c;
  }
  return `${prefixo}${cortado}…`;
}

export function tituloVencendo(dias: number, titulo: string): string {
  return tituloDaNotificacao(
    dias === 0 ? 'Documento vence HOJE: ' : `Documento vence em ${dias} dias: `,
    titulo,
  );
}

export function tituloVencido(titulo: string): string {
  return tituloDaNotificacao('VENCIDO: ', titulo);
}

export function mensagemVencendo(d: DocumentoVencendo): string {
  return `O documento "${d.titulo}" (categoria: ${d.categoria ?? ''}) vence em ${diaMesAno(d.validade)}. [doc_id=${d.id}]`;
}

export function mensagemVencido(d: DocumentoVencendo, dias: number): string {
  return `O documento "${d.titulo}" está vencido há ${dias} dias (venceu em ${diaMesAno(d.validade)}). [doc_id=${d.id}]`;
}

/** mail_template() do módulo (M/includes/mailer.php:43-71), byte a byte. */
export function modeloDeEmail(
  titulo: string,
  corpo: string,
  url: string,
  textoDoBotao: string,
  ano: string,
): string {
  const e = escaparHtml;
  const botao =
    '<p style="margin:24px 0;text-align:center">' +
    `<a href="${e(url)}" style="display:inline-block;padding:12px 24px;` +
    'background:#4f46e5;color:#fff;text-decoration:none;border-radius:6px;font-weight:600">' +
    `${e(textoDoBotao)}</a></p>`;
  return (
    `<!DOCTYPE html><html><body style="margin:0;font-family:Arial,sans-serif;background:#f1f5f9">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:20px 0">
<tr><td align="center">
  <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.08)">
    <tr><td style="background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:24px;color:#fff">
      <h2 style="margin:0;font-size:18px">${e(NOME_DO_SISTEMA)}</h2>
    </td></tr>
    <tr><td style="padding:28px 24px;color:#1e293b;font-size:14px;line-height:1.6">
      <h3 style="margin:0 0 16px;color:#0f172a">${e(titulo)}</h3>` +
    corpo +
    botao +
    `</td></tr>
    <tr><td style="background:#f8fafc;padding:16px 24px;font-size:12px;color:#64748b;text-align:center">
      Este é um e-mail automático. Por favor, não responda.<br>
      &copy; ${ano} ${e(NOME_DO_SISTEMA)}
    </td></tr>
  </table>
</td></tr>
</table></body></html>`
  );
}

export function emailVencendo(
  d: DocumentoVencendo,
  dias: number,
  nome: string,
  origem: string,
  ano: string,
): string {
  const e = escaparHtml;
  const corpo =
    `<p>Olá ${e(nome)},</p>` +
    `<p>O documento <strong>${e(d.titulo)}</strong> ` +
    (dias === 0 ? 'vence <strong>HOJE</strong>.' : `vencerá em <strong>${dias} dia(s)</strong>.`) +
    '</p>' +
    `<p><strong>Data de validade:</strong> ${diaMesAno(d.validade)}<br>` +
    `<strong>Categoria:</strong> ${e(d.categoria ?? '')}</p>`;
  return modeloDeEmail('Documento vencendo', corpo, linkDoEmail(origem, d.id), 'Ver documento', ano);
}

export function emailVencido(
  d: DocumentoVencendo,
  dias: number,
  nome: string,
  origem: string,
  ano: string,
): string {
  const e = escaparHtml;
  const corpo =
    `<p>Olá ${e(nome)},</p>` +
    `<p>O documento <strong>${e(d.titulo)}</strong> ` +
    `está vencido há <strong>${dias} dia(s)</strong>.</p>`;
  return modeloDeEmail('Documento vencido', corpo, linkDoEmail(origem, d.id), 'Ver documento', ano);
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

function linhas<T>(r: unknown): T[] {
  return (r as [T[], unknown])[0];
}

interface LinhaDocumento {
  id: number;
  titulo: string;
  categoria: string | null;
  validade: string;
  setor: number | null;
}

function paraDocumento(l: LinhaDocumento): DocumentoVencendo {
  return {
    id: Number(l.id),
    titulo: l.titulo,
    categoria: l.categoria,
    validade: l.validade,
    setorId: l.setor === null ? null : Number(l.setor),
  };
}

/**
 * DI97: controlados, não removidos, de todas as unidades, entre hoje e hoje +
 * notify_days_before (CURDATE da conexão). Sem ORDER BY, como o PHP: a ordem
 * é a do plano do banco (o índice da validade, quando ele o usa), a mesma
 * para o mesmo SELECT — e assim as notificações e os e-mails saem na mesma
 * ordem e com os mesmos ids que o cron do PHP gravaria.
 */
export async function documentosVencendo(db: Db): Promise<DocumentoVencendo[]> {
  const r = await db.execute(sql`
    SELECT d.id, d.title AS titulo, d.category AS categoria,
           DATE_FORMAT(d.expiration_date, '%Y-%m-%d') AS validade, d.sector_id AS setor
      FROM doc_documents d
     WHERE d.deleted_at IS NULL AND d.is_controlled = 1
       AND d.expiration_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL d.notify_days_before DAY)`);
  return linhas<LinhaDocumento>(r).map(paraDocumento);
}

/** DI102: controlados, não removidos, com validade antes de hoje (sem ORDER BY, como o PHP). */
export async function documentosVencidos(db: Db): Promise<DocumentoVencendo[]> {
  const r = await db.execute(sql`
    SELECT id, title AS titulo, category AS categoria,
           DATE_FORMAT(expiration_date, '%Y-%m-%d') AS validade, sector_id AS setor
      FROM doc_documents
     WHERE deleted_at IS NULL AND is_controlled = 1
       AND expiration_date IS NOT NULL AND expiration_date < CURDATE()`);
  return linhas<LinhaDocumento>(r).map(paraDocumento);
}

/** Linhas por passo da busca do começo da janela (corteDaJanela). */
export const PASSO_DA_JANELA = 1000;

/**
 * O menor id de notificação criada dentro da janela (carga2-04), achado pela
 * chave primária, sem índice em created_at (e sem mexer na tabela, que é
 * legada): de trás para a frente, de PASSO_DA_JANELA em PASSO_DA_JANELA
 * linhas (só o id e se a linha está na janela), até um passo inteiro fora
 * dela. Vale porque o created_at é a hora da gravação (o PHP e o Node gravam
 * NOW()), e a ordem do id é a da gravação; um passo inteiro fora da janela
 * cobre as transações que gravam fora de ordem. Sem notificação na janela,
 * devolve o id seguinte ao último.
 */
export async function corteDaJanela(db: Db, dias: 1 | 7): Promise<number> {
  let antes: number | null = null;
  let menor: number | null = null;
  let ultimo = 0;
  for (;;) {
    const passo: { id: number | string; dentro: number | string }[] = linhas<{
      id: number | string;
      dentro: number | string;
    }>(
      await db.execute(sql`
        SELECT id, created_at > DATE_SUB(NOW(), INTERVAL ${dias} DAY) AS dentro FROM notifications
         ${antes === null ? sql`` : sql`WHERE id < ${antes}`}
         ORDER BY id DESC LIMIT ${PASSO_DA_JANELA}`),
    );
    if (passo.length === 0) break;
    if (antes === null) ultimo = Number(passo[0]!.id);
    let algum = false;
    for (const l of passo) {
      if (Number(l.dentro) === 1) {
        algum = true;
        menor = Number(l.id);
      }
    }
    antes = Number(passo[passo.length - 1]!.id);
    if (!algum || passo.length < PASSO_DA_JANELA) break;
  }
  return menor ?? ultimo + 1;
}

/**
 * Os pares (pessoa, documento) já avisados na janela, lidos UMA vez por
 * execução e por tipo (carga1-05): as notificações das pessoas que vão ser
 * avisadas, do módulo e do tipo, criadas dentro da janela, cuja mensagem
 * TERMINA no marcador `[doc_id=N]` (XI14; as do PHP terminam assim e
 * contam). Antes era um LIKE por par documento × gestor (carga1-05). Revisão
 * 2 (carga2-04): a consulta também começa no primeiro id da janela
 * (corteDaJanela) — sem isso, o filtro de created_at, sem índice, ainda
 * percorria todo o histórico (lido ou não) dos gestores a cada rodada. Só o
 * fim da mensagem é lido (RIGHT), não o texto (o título do documento). A
 * janela é a do começo da execução.
 *
 * Equivale a jaAvisado() para as mensagens que a rotina grava (o marcador no
 * fim, com o id em dígitos ASCII); a chave é `pessoa:documento`.
 */
export async function avisadosNaJanela(
  db: Db,
  usuarios: readonly number[],
  tipo: 'document_expiring' | 'document_expired',
  dias: 1 | 7,
): Promise<Set<string>> {
  const r = new Set<string>();
  if (usuarios.length === 0) return r;
  const desde = await corteDaJanela(db, dias);
  for (let k = 0; k < usuarios.length; k += 500) {
    const parte = usuarios.slice(k, k + 500);
    if (parte.length === 0) continue;
    const linhasLidas = linhas<{ u: number | string; fim: string | null }>(
      await db.execute(sql`
        SELECT user_id AS u, RIGHT(message, 40) AS fim FROM notifications
         WHERE id >= ${desde} AND user_id IN (${sql.join(
           parte.map((u) => sql`${u}`),
           sql`, `,
         )}) AND module = 'documentos' AND type = ${tipo}
           AND message LIKE '%[doc!_id=%]' ESCAPE '!'
           AND created_at > DATE_SUB(NOW(), INTERVAL ${dias} DAY)`),
    );
    for (const l of linhasLidas) {
      const m = /\[doc_id=(\d+)\]$/i.exec(l.fim ?? '');
      if (m) r.add(`${Number(l.u)}:${m[1]}`);
    }
  }
  return r;
}

/**
 * Já avisado? Notificação da pessoa, do módulo e do tipo, criada dentro da
 * janela, com a mensagem TERMINANDO no marcador do documento — o `_` do
 * marcador escapado (XI14). As do PHP terminam assim e contam. A rotina usa
 * avisadosNaJanela (uma consulta por execução); esta fica como a definição,
 * conferida contra ela no teste.
 */
export async function jaAvisado(
  db: Db,
  usuarioId: number,
  tipo: 'document_expiring' | 'document_expired',
  documentoId: number,
  dias: 1 | 7,
): Promise<boolean> {
  const padrao = `%[doc!_id=${documentoId}]`;
  const r = await db.execute(sql`
    SELECT id FROM notifications
     WHERE user_id = ${usuarioId} AND module = 'documentos' AND type = ${tipo}
       AND message LIKE ${padrao} ESCAPE '!'
       AND created_at > DATE_SUB(NOW(), INTERVAL ${dias} DAY)
     LIMIT 1`);
  return linhas(r).length > 0;
}

// ---------------------------------------------------------------------------
// A rotina
// ---------------------------------------------------------------------------

interface Aviso {
  tipo: 'document_expiring' | 'document_expired';
  refTipo: 'documento_vencendo' | 'documento_vencido';
  titulo: string;
  mensagem: string;
  html: (nome: string) => string;
}

/** Um par documento × gestor: a notificação e o e-mail juntos, ou nada (DI99, XI11). */
async function avisar(
  db: Db,
  doc: DocumentoVencendo,
  g: Gestor,
  a: Aviso,
  simular: boolean,
  envioLigado: boolean,
  c: Contagens,
): Promise<void> {
  const comEmail = envioLigado && g.email !== null && g.email !== '' && emailValidoPhp(g.email);
  if (simular) {
    c.notificacoes++;
    if (comEmail) c.emails++;
    return;
  }
  const enfileirado = await db.transaction(async (tx) => {
    await notificar(tx, {
      destinatarios: [g.id],
      modulo: 'documentos',
      tipo: a.tipo,
      titulo: a.titulo,
      mensagem: a.mensagem,
      link: linkDoDocumento(doc.id),
    });
    if (!comEmail) return false;
    const id = await enfileirar(tx, {
      para: g.email!,
      assunto: `[${NOME_DO_SISTEMA}] ${a.titulo}`,
      html: a.html(g.nome),
      modulo: 'documentos',
      refTipo: a.refTipo,
      refId: doc.id,
    });
    return id > 0;
  });
  c.notificacoes++;
  if (enfileirado) c.emails++;
}

function codigoDoErro(e: unknown): string {
  const codigo = (e as { code?: unknown } | null)?.code;
  if (typeof codigo === 'string' && /^[A-Z0-9_]{1,64}$/.test(codigo)) return codigo;
  return e instanceof Error ? e.constructor.name : 'desconhecido';
}

/**
 * O envio está ligado? O `mail.enabled` efetivo (settings por cima de
 * MAIL_ENABLED, como o Mailer). Desligado, o `send_mail` do PHP recusa na
 * hora e não guarda nada: o aviso sai, o e-mail não sai nem depois. O app
 * faz o mesmo e não enfileira — a fila guardaria a mensagem como "retida" e
 * a mandaria, com o prazo já velho, no dia em que o envio fosse ligado.
 */
export async function envioDeEmailLigado(db: Db, config: Config): Promise<boolean> {
  return (await configDoEmail(db, config)).campos.enabled === '1';
}

export async function executarVencimentos(
  banco: Banco,
  config: Config,
  o: OpcoesVencimentos,
): Promise<ResultadoTarefa & { contagens: Contagens }> {
  const db = banco.db;
  const agora = o.agora ?? new Date();
  const hoje = hojeSaoPaulo(agora);
  const ano = anoSaoPaulo(agora);
  const c: Contagens = { vencendo: 0, vencidos: 0, notificacoes: 0, emails: 0, falhas: 0 };
  const envioLigado = await envioDeEmailLigado(db, config);

  const gestores = await gestoresDosDocumentos(db);
  const setores = AVISO_A_GESTORES === 'escopo' ? await setoresDosGestores(db, gestores) : undefined;

  const percorrer = async (
    docs: DocumentoVencendo[],
    tipo: Aviso['tipo'],
    dias: 1 | 7,
    montar: (d: DocumentoVencendo) => Aviso,
  ) => {
    if (docs.length === 0) return;
    // carga1-05: os já avisados, uma consulta para a execução inteira.
    const avisados = await avisadosNaJanela(
      db,
      gestores.map((g) => g.id),
      tipo,
      dias,
    );
    for (const doc of docs) {
      const aviso = montar(doc);
      for (const g of destinatariosDoAviso(doc, gestores, AVISO_A_GESTORES, setores)) {
        try {
          if (avisados.has(`${g.id}:${doc.id}`)) continue;
          await avisar(db, doc, g, aviso, o.simular, envioLigado, c);
          avisados.add(`${g.id}:${doc.id}`);
        } catch (e) {
          c.falhas++;
          o.linha(`${NOME_DA_TAREFA}: falha num aviso (${codigoDoErro(e)})`);
        }
      }
    }
  };

  // 1. Vencendo (DI97–DI101).
  const vencendo = await documentosVencendo(db);
  c.vencendo = vencendo.length;
  o.linha(`Documentos vencendo: ${c.vencendo}`);
  await percorrer(vencendo, 'document_expiring', 1, (d) => {
    const dias = diasEntre(d.validade, hoje);
    return {
      tipo: 'document_expiring',
      refTipo: 'documento_vencendo',
      titulo: tituloVencendo(dias, d.titulo),
      mensagem: mensagemVencendo(d),
      html: (nome) => emailVencendo(d, dias, nome, config.origem, ano),
    };
  });

  // 2. Vencidos, só às segundas (DI102).
  if (diaDaSemanaSaoPaulo(agora) === 1) {
    const vencidos = await documentosVencidos(db);
    c.vencidos = vencidos.length;
    o.linha(`Documentos vencidos: ${c.vencidos}`);
    await percorrer(vencidos, 'document_expired', 7, (d) => {
      const dias = diasEntre(hoje, d.validade);
      return {
        tipo: 'document_expired',
        refTipo: 'documento_vencido',
        titulo: tituloVencido(d.titulo),
        mensagem: mensagemVencido(d, dias),
        html: (nome) => emailVencido(d, dias, nome, config.origem, ano),
      };
    });
  }

  o.linha(`Notificações criadas: ${c.notificacoes}`);
  o.linha(`E-mails enfileirados: ${c.emails}`);
  if (c.falhas > 0) o.linha(`Falhas: ${c.falhas}`);
  return { situacao: 'ok', motivo: null, contagens: c };
}

export const tarefaVencimentos: DeclaracaoTarefa = {
  nome: NOME_DA_TAREFA,
  agenda: AGENDA_DOS_VENCIMENTOS,
  executar: (ctx) => executarVencimentos(ctx.banco, ctx.config, { simular: ctx.simular, linha: ctx.linha }),
};
