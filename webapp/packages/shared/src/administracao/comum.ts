/**
 * Peças comuns dos contratos da Administração (docs/porte-administracao.md):
 * parâmetros de caminho, a página genérica, os tetos das colunas de conta e
 * o item de verificação que o checkup e o diagnóstico do e-mail mostram.
 */
import { z } from 'zod';
import { DataHoraBanco, IdRegistro, ParamId } from '../intranet/comum';

export { DataHoraBanco, IdRegistro };

/** :id de usuário (users.id, INT UNSIGNED). */
export const ParamIdUsuario = ParamId;
export type ParamIdUsuario = z.infer<typeof ParamIdUsuario>;

/** :id de grupo (user_groups.id, INT UNSIGNED). */
export const ParamIdGrupo = ParamId;
export type ParamIdGrupo = z.infer<typeof ParamIdGrupo>;

/** Página de uma lista paginada (XA9): os itens, o total e onde se está. */
export function Pagina<T extends z.ZodType>(item: T) {
  return z.object({
    itens: z.array(item),
    total: z.number().int().nonnegative(),
    pagina: z.number().int().positive(),
    porPagina: z.number().int().positive(),
  });
}

/**
 * Tetos das colunas de conta (sql/schema.sql: users.name VARCHAR(150),
 * username VARCHAR(100), email VARCHAR(190), phone VARCHAR(40)), em
 * caracteres, como o MariaDB conta num VARCHAR utf8mb4. O PHP não confere
 * (PDA4, PDA11); o app confere com mensagem (XA5, XA10).
 */
export const LIMITES_CONTA = {
  nome: 150,
  usuario: 100,
  email: 190,
  telefone: 40,
} as const;

/**
 * Barreira de abuso dos textos curtos de formulário: o Zod recusa antes de
 * chegar à regra, que confere o teto de verdade com a mensagem do PHP ou a
 * da divergência.
 */
export const CARACTERES_MAX_CAMPO = 10_000;
export const CampoTexto = z.string().max(CARACTERES_MAX_CAMPO);

/** Nível de um item do checkup ou do diagnóstico (N/HealthCheck.php:15-17, N/MailDiagnostics.php). */
export const NIVEIS_VERIFICACAO = ['ok', 'aviso', 'erro', 'info'] as const;
export const NivelVerificacao = z.enum(NIVEIS_VERIFICACAO);
export type NivelVerificacao = z.infer<typeof NivelVerificacao>;

/** Rótulo do selo de cada nível (admin_mail.php e a tela do checkup). */
export const ROTULOS_NIVEL: Record<NivelVerificacao, string> = {
  ok: 'ok',
  aviso: 'atenção',
  erro: 'problema',
  info: 'info',
};

/** Um item: nível, título, detalhe e, quando não está ok, o que fazer. */
export const ItemVerificacao = z.object({
  nivel: NivelVerificacao,
  titulo: z.string(),
  detalhe: z.string(),
  acao: z.string().optional(),
});
export type ItemVerificacao = z.infer<typeof ItemVerificacao>;

/** Resposta sem corpo útil (as gravações que só devolvem o aviso). */
export const RespostaComAviso = z.object({
  ok: z.literal(true),
  mensagem: z.string(),
});
export type RespostaComAviso = z.infer<typeof RespostaComAviso>;

/** Origem da conta (users.auth_source). */
export const OrigemConta = z.enum(['local', 'moodle']);
export type OrigemConta = z.infer<typeof OrigemConta>;

/**
 * rawurlencode() do PHP: o encodeURIComponent deixa ! ' ( ) * sem codificar,
 * o rawurlencode codifica (RFC 3986); os dois deixam o ~.
 */
export function rawurlencodePhp(valor: string): string {
  return encodeURIComponent(valor).replace(
    /[!'()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
  );
}

/** mb_substr($v, 0, n) do PHP: corta em pontos de código, não em unidades UTF-16. */
export function cortarCaracteres(valor: string, n: number): string {
  const pontos = Array.from(valor);
  return pontos.length <= n ? valor : pontos.slice(0, n).join('');
}

/** Tamanho em caracteres como o MariaDB e o mb_strlen contam (pontos de código). */
export function tamanhoEmCaracteres(valor: string): number {
  return Array.from(valor).length;
}
