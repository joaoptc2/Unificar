/**
 * Auditoria no MESMO formato de Core\Audit::log: tabela audit_log, mesmas
 * colunas e convenções (ação com ponto, entidade = nome da tabela, id como
 * texto, detalhes em JSON do json_encode com JSON_UNESCAPED_UNICODE, IP
 * truncado em 45). Os relatórios e telas de auditoria do PHP leem estas
 * linhas sem saber de onde vieram.
 *
 * Como no PHP, uma falha ao gravar a auditoria é registrada no log e NÃO
 * derruba a ação do usuário.
 *
 * Esta função só existe no contexto AUTENTICADO (request.auditar). O
 * contexto SEM RASTRO (canal de denúncias) não a recebe — por construção,
 * não por disciplina.
 */
import { sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '@unificar/db';

export interface RegistroAuditoria {
  acao: string;
  entidade?: string | null;
  entidadeId?: string | number | null;
  detalhes?: string | Record<string, unknown> | unknown[] | null;
  usuarioId: number | null;
  modulo?: string | null;
  ip: string;
}

// Escritos por código de ponto: o caractere literal dentro de um regex é um
// fim de linha para o JavaScript.
const SEPARADOR_LINHA = new RegExp(String.fromCharCode(0x2028), 'g');
const SEPARADOR_PARAGRAFO = new RegExp(String.fromCharCode(0x2029), 'g');

/**
 * json_encode($valor, JSON_UNESCAPED_UNICODE) do PHP. Difere do
 * JSON.stringify em dois pontos que aparecem em texto de usuário: o PHP
 * escapa a barra ("\/") e os separadores de linha U+2028/U+2029.
 */
export function jsonComoPhp(valor: unknown): string {
  return JSON.stringify(valor)
    .replace(/\//g, '\\/')
    .replace(SEPARADOR_LINHA, '\\u2028')
    .replace(SEPARADOR_PARAGRAFO, '\\u2029');
}

export async function registrarAuditoria(
  db: Db,
  r: RegistroAuditoria,
  log: FastifyBaseLogger,
): Promise<void> {
  const entidadeId = r.entidadeId === undefined || r.entidadeId === null ? null : String(r.entidadeId);
  const detalhes =
    r.detalhes === undefined || r.detalhes === null
      ? null
      : typeof r.detalhes === 'string'
        ? r.detalhes
        : jsonComoPhp(r.detalhes);
  try {
    // Só as colunas que o Core\Audit::log grava: id e created_at ficam com o
    // banco (AUTO_INCREMENT e o DEFAULT), e o usuário do banco do Node em
    // produção só tem INSERT nessas colunas (seg1-06,
    // deploy/vps/mariadb/webapp-privilegios.txt) — o INSERT do Drizzle cita
    // todas as colunas da tabela e seria recusado.
    await db.execute(
      sql`INSERT INTO audit_log (user_id, module, action, entity, entity_id, details, ip_address)
          VALUES (${r.usuarioId}, ${r.modulo ?? null}, ${r.acao}, ${r.entidade ?? null}, ${entidadeId}, ${detalhes}, ${r.ip.slice(0, 45)})`,
    );
  } catch (erro) {
    log.error({ err: erro, acao: r.acao }, 'audit_log falhou');
  }
}

/**
 * IP do cliente como o Audit::ip() do PHP o grava. O Fastify já resolveu o
 * X-Forwarded-For (trustProxy só para o loopback, o Nginx da própria
 * máquina); aqui só se desfaz o IPv4 mapeado em IPv6 ("::ffff:10.0.0.5"),
 * que o PHP-FPM atrás do mesmo Nginx recebe como "10.0.0.5". Sem isso, o
 * mesmo cliente teria duas chaves diferentes em login_attempts.
 */
export function ipDoCliente(ip: string | undefined): string {
  // v3-telas_fidelidade-01: com o socket já fechado, o Fastify não tem mais
  // o endereço (req.ip undefined) — a auditoria gravada depois de um commit
  // não pode lançar por isso.
  const v = (ip ?? '').trim();
  return v.startsWith('::ffff:') && v.includes('.') ? v.slice(7) : v;
}
