/**
 * Peças comuns da parte (b) do RH (docs/porte-rh.md §20–§23): o leitor do
 * formulário (multipart ou JSON) com o teto do pedido, os selects de
 * funcionário com o valor inativo (decisão do dono de 23/12/2026, item 1;
 * DR114, DR130, XR107), a conferência do funcionário que recebe um registro
 * novo (existe, não anonimizado, ativo — ou o já gravado), o e-mail ligado na
 * Administração e o nome e a cor da marca para a casca do e-mail do RH.
 *
 * Nada aqui loga texto de usuário: só ids e contagens.
 */
import { sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import type { Config } from '../../config';
import { PedidoRecusado, apagarSemErro, pedidoGrandeDemais } from '../../nucleo/arquivos';
import { lerValoresMarca, nomeDaMarca } from '../../nucleo/marca';
import { configDoEmail } from '../../nucleo/email/config';
import { MENSAGENS_ENVIO_RH, TETO_PEDIDO_RH, lerFormularioRh } from './arquivos';
import { bytesUtf8, caracteres, linhas, recusar } from './comum';

const M = RH.MENSAGENS_RH;

/** Teto de texto (mb_strlen) com o rótulo; null = passou. */
export function teto(rotulo: string, valor: string, max: number): string | null {
  return caracteres(valor) > max ? M.textoLongo(rotulo, max) : null;
}
/** Teto de uma coluna TEXT (65 535 bytes). */
export function tetoTexto(rotulo: string, valor: string): string | null {
  return bytesUtf8(valor) > 65_535 ? M.textoLongo(rotulo, 65_535) : null;
}
export const erros = (...l: (string | null)[]): string[] => l.filter((x): x is string => x !== null);

export const ParamId = z.object({ id: z.coerce.number().int().positive().max(4294967295) });
export const ConsultaOpcoes = z.object({
  id: z.coerce.number().int().min(0).max(4294967295).optional().default(0),
});

/** Lê o formulário (multipart ou JSON) e coleta pelo contrato; recusa vira a resposta. */
export function leitorDeFormulario(config: Config) {
  return async function ler<S extends z.ZodTypeAny>(
    req: FastifyRequest,
    reply: FastifyReply,
    esquema: S,
    campoArquivo: string,
    sub: string,
  ): Promise<
    | { resposta: FastifyReply }
    | { dados: z.output<S>; bruto: Record<string, string>; form: Awaited<ReturnType<typeof lerFormularioRh>> }
  > {
    if (pedidoGrandeDemais(req, TETO_PEDIDO_RH)) {
      reply.header('connection', 'close');
      return {
        resposta: reply.code(413).send({ erro: 'grande', mensagem: MENSAGENS_ENVIO_RH.pedidoGrande }),
      };
    }
    const aceitos = new Set(Object.keys((esquema as unknown as z.ZodObject<z.ZodRawShape>).shape));
    let form;
    try {
      form = await lerFormularioRh(req, config, aceitos, campoArquivo, sub);
    } catch (e) {
      if (e instanceof PedidoRecusado)
        return { resposta: reply.code(e.status).send({ erro: e.codigo, mensagem: e.message }) };
      throw e;
    }
    const lido = esquema.safeParse(form.campos);
    if (!lido.success || form.cortados.size > 0) {
      await apagarSemErro(form.arquivo?.temporario);
      return { resposta: recusar(reply, M.dadosInvalidos) };
    }
    return { dados: lido.data, bruto: form.campos, form };
  };
}

const corposBrutos = new WeakMap<object, unknown>();

/**
 * preValidation da rota: guarda o corpo como chegou (antes do Zod, que troca
 * um ENUM fora da lista por '') para `corpoBruto` separar "vazio" de "fora da
 * lista".
 */
export function guardarCorpoBruto(req: FastifyRequest, _reply: FastifyReply, pronto: () => void): void {
  corposBrutos.set(req, req.body);
  pronto();
}

export function corpoBruto(req: FastifyRequest): unknown {
  return corposBrutos.get(req);
}

/** O campo veio preenchido no formulário (para separar "vazio" de "fora da lista" num ENUM). */
export function veioPreenchido(corpo: unknown, campo: string): boolean {
  const v = (corpo as Record<string, unknown> | null | undefined)?.[campo];
  if (typeof v === 'number') return true;
  return typeof v === 'string' && RH.stringRh(v) !== '';
}

// ---------------------------------------------------------------------------
// Funcionários: selects com o valor inativo e a conferência da gravação
// ---------------------------------------------------------------------------

export interface FuncionarioLido {
  id: number;
  nome: string;
  status: string;
  anonimizado: boolean;
  departamentoId: number | null;
}

/** A linha do funcionário que a parte (b) confere (só as colunas usadas). */
export async function lerFuncionario(db: Db, id: number, travar = false): Promise<FuncionarioLido | null> {
  if (!(id > 0)) return null;
  const [l] = linhas<{
    id: number;
    full_name: string;
    status: string;
    anon: number;
    department_id: number | null;
  }>(
    await db.execute(
      sql`SELECT id, full_name, status, anonymized_at IS NOT NULL AS anon, department_id
            FROM rh_employees WHERE id = ${id} LIMIT 1${travar ? sql` FOR UPDATE` : sql``}`,
    ),
  );
  if (!l) return null;
  return {
    id: Number(l.id),
    nome: l.full_name,
    status: l.status,
    anonimizado: Number(l.anon) !== 0,
    departamentoId: l.department_id === null ? null : Number(l.department_id),
  };
}

/**
 * Os funcionários do select (DR114, DR130): os `ativo` em ordem de nome e,
 * se o registro já grava outro (afastado, desligado), ele marcado "(inativo)".
 * O anonimizado nunca aparece pelo nome.
 */
export async function opcoesDeFuncionarios(db: Db, atual: number | null = null): Promise<RH.OpcaoRh[]> {
  const l = linhas<{ id: number; full_name: string; status: string }>(
    await db.execute(sql`
      SELECT id, full_name, status FROM rh_employees
       WHERE status = 'ativo'${atual ? sql` OR (id = ${atual} AND anonymized_at IS NULL)` : sql``}
       ORDER BY full_name, id`),
  );
  return l.map((f) => ({ id: Number(f.id), rotulo: f.full_name, inativo: f.status !== 'ativo' }));
}

/**
 * Pode gravar um registro novo para este funcionário? (decisão de 23/12/2026,
 * item 1): o já gravado continua aceito (`atual`), mesmo afastado ou
 * desligado; um novo tem de ser `ativo`. Anonimizado nunca recebe dado novo
 * (XR31 da parte a). Devolve a recusa (status e texto) ou null.
 */
export async function conferirFuncionario(
  db: Db,
  id: number,
  atual: number | null,
): Promise<{ status: number; mensagem: string } | null> {
  const f = await lerFuncionario(db, id);
  if (!f) return { status: 422, mensagem: M.valorInvalido('Funcionário') };
  if (f.anonimizado) return { status: 409, mensagem: M.anonimizadoNaoEdita };
  if (f.status !== 'ativo' && id !== atual) return { status: 422, mensagem: M.valorInvalido('Funcionário') };
  return null;
}

/** O usuário do portal vinculado a um funcionário (rh_user_profile), ou null. */
export async function usuarioDoFuncionario(db: Db, funcionarioId: number): Promise<number | null> {
  const [l] = linhas<{ user_id: number | null }>(
    await db.execute(sql`SELECT user_id FROM rh_user_profile WHERE employee_id = ${funcionarioId} LIMIT 1`),
  );
  return l?.user_id ? Number(l.user_id) : null;
}

/** EmployeeAccess::employeeIdOf: o funcionário vinculado ao usuário, ou null. */
export async function funcionarioDoUsuario(db: Db, usuarioId: number): Promise<number | null> {
  const [l] = linhas<{ employee_id: number | null }>(
    await db.execute(
      sql`SELECT employee_id FROM rh_user_profile WHERE user_id = ${usuarioId} AND employee_id IS NOT NULL LIMIT 1`,
    ),
  );
  return l?.employee_id ? Number(l.employee_id) : null;
}

// ---------------------------------------------------------------------------
// E-mail e marca
// ---------------------------------------------------------------------------

/**
 * O e-mail está ligado na Administração (mail.enabled efetivo)? Desligado, as
 * rotinas gravam os avisos e não enfileiram nada (DR106); na dúvida
 * (configuração ilegível), não enfileiram.
 */
export async function emailLigado(db: Db, config: Config): Promise<boolean> {
  try {
    return (await configDoEmail(db, config)).campos.enabled === '1';
  } catch {
    return false;
  }
}

/** Branding::name() e Branding::get('primary') para a casca do e-mail do RH (H/Mailer.php:42-52). */
export async function marcaDoEmailRh(db: Db, config: Config): Promise<{ nome: string; primaria: string }> {
  // Branding::name() e Branding::get('primary') do portal (o cron não tem unidade).
  const [nome, marca] = await Promise.all([
    nomeDaMarca(db, config.APP_NAME, null),
    lerValoresMarca(db, null),
  ]);
  return { nome, primaria: marca.valores.primary };
}

/** htmlspecialchars() do PHP 8 (ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML401). */
export function escaparHtml(t: string): string {
  return t
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Mailer::wrapTemplate do RH: a casca do módulo (o envio ainda aplica a do núcleo). */
export function cascaDoEmailRh(
  marca: { nome: string; primaria: string },
  titulo: string,
  miolo: string,
): string {
  return (
    '<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;color:#333;margin:0;padding:16px">' +
    '<div style="max-width:600px;margin:0 auto;border:1px solid #eee;border-radius:8px;padding:20px">' +
    `<h2 style="color:${escaparHtml(marca.primaria)};margin-top:0">${escaparHtml(titulo)}</h2>` +
    miolo +
    `<p style="margin-top:24px;color:#888;font-size:11px">${escaparHtml(RH.MENSAGENS_RH_B.emailRodapeRh(marca.nome))}</p>` +
    '</div></body></html>'
  );
}

/** Mailer::sendExpiryAlert: assunto e corpo do alerta de vencimento (RHB23, RHB24). */
export function emailDeVencimento(
  marca: { nome: string; primaria: string },
  funcionario: string,
  item: string,
  venceBr: string,
): { assunto: string; html: string } {
  const B = RH.MENSAGENS_RH_B;
  const celula = 'padding:8px;border:1px solid #ddd';
  const linha = (rotulo: string, valor: string) =>
    `<tr><td style="${celula}"><strong>${rotulo}</strong></td><td style="${celula}">${escaparHtml(valor)}</td></tr>`;
  return {
    assunto: B.emailVencimentoAssunto(item),
    html: cascaDoEmailRh(
      marca,
      B.emailVencimentoTitulo,
      `<p>${B.emailVencimentoIntro}</p>` +
        '<table style="border-collapse:collapse;width:100%;margin-top:8px">' +
        linha('Funcionário', funcionario) +
        linha('Item', item) +
        linha('Vencimento', venceBr) +
        '</table>',
    ),
  };
}

/** A data 'AAAA-MM-DD' como dd/mm/aaaa. */
export const dataBrB = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
