/**
 * Ficha de permissões do usuário e grupos (AD36–AD47; XA12, XA13) —
 * docs/porte-administracao.md. As regras puras reproduzem
 * C/admin.php:815-894 e N/Perms.php:342-414; o efetivo, a herança e a
 * normalização (norm) são os de nucleo/permissoes.ts, já conferidos pelo
 * diferencial de permissões.
 */
import { z } from 'zod';
import { CampoTexto, IdRegistro } from './comum';

const Slug = z.string().regex(/^[a-z0-9_-]{1,50}$/);
const Chave = z.string().min(1).max(100);

/** Chaves por módulo, como o formulário do PHP mandava em perms[<slug>][]. */
export const ChavesPorModulo = z.record(Slug, z.array(Chave).max(1000));
export type ChavesPorModulo = z.infer<typeof ChavesPorModulo>;

/** Um módulo da ficha (AD36–AD38). */
export const ModuloDaFicha = z.object({
  slug: z.string(),
  /** Efetivo sem o papel de administrador (Perms::effectiveIgnoringAdmin). */
  marcadas: z.array(z.string()),
  /** Herdadas de grupo (inheritedFor), com o ícone "Herdada de grupo". */
  herdadas: z.array(z.string()),
});
export type ModuloDaFicha = z.infer<typeof ModuloDaFicha>;

export const FichaPermissoes = z.object({
  usuario: z.object({ id: IdRegistro, nome: z.string(), admin: z.boolean() }),
  grupos: z.array(z.string()),
  modulos: z.array(ModuloDaFicha),
});
export type FichaPermissoes = z.infer<typeof FichaPermissoes>;

/**
 * A gravação manda as marcadas e, por módulo, o que a ficha mostrou
 * (perms_mostradas). Módulo sem `mostradas` segue a regra antiga (as
 * marcadas são o desejado), como o PHP faz com o formulário antigo.
 */
export const GravacaoFicha = z.object({
  marcadas: ChavesPorModulo,
  mostradas: ChavesPorModulo.default({}),
});
export type GravacaoFicha = z.input<typeof GravacaoFicha>;

export const AvisoDaGravacao = z.object({
  tipo: z.enum(['success', 'info', 'warning']),
  texto: z.string(),
});
export type AvisoDaGravacao = z.infer<typeof AvisoDaGravacao>;

export const ResultadoFicha = z.object({
  concedidas: z.record(z.string(), z.array(z.string())),
  revogadas: z.record(z.string(), z.array(z.string())),
  avisos: z.array(AvisoDaGravacao),
});
export type ResultadoFicha = z.infer<typeof ResultadoFicha>;

/** array_diff do PHP: o que está em `a` e não em `b`, na ordem de `a`. */
function diferenca(a: readonly string[], b: readonly string[]): string[] {
  const fora = new Set(b);
  return a.filter((x) => !fora.has(x));
}

/**
 * O desejado de um módulo (C/admin.php:829-840): com `mostradas`, aplica só
 * o que mudou na tela sobre o efetivo de agora — (antes ∪ marcou) −
 * desmarcou —; nada mudou → null (o módulo não é regravado). Sem
 * `mostradas`, o desejado são as marcadas.
 */
export function desejadoDaFicha(
  antes: readonly string[],
  marcadas: readonly string[],
  mostradas: readonly string[] | undefined,
): string[] | null {
  const chaves = marcadas.filter((k) => k !== '');
  if (mostradas === undefined) return [...chaves];
  const vistas = mostradas.filter((k) => k !== '');
  const marcou = diferenca(chaves, vistas);
  const desmarcou = diferenca(vistas, chaves);
  if (marcou.length === 0 && desmarcou.length === 0) return null;
  return diferenca([...new Set([...antes, ...marcou])], desmarcou);
}

/**
 * Registros individuais que Perms::setUserGrants grava (N/Perms.php:370-414):
 * para cada chave do catálogo, desejada e não herdada → permitido; não
 * desejada e herdada → negado; igual ao herdado → nada. `herdadas` já inclui
 * tudo quando o módulo é 'todos'.
 */
export function registrosDoUsuario(
  catalogo: readonly string[],
  desejadas: readonly string[],
  herdadas: readonly string[],
): { chave: string; permitido: boolean }[] {
  const quer = new Set(desejadas);
  const herda = new Set(herdadas);
  const saida: { chave: string; permitido: boolean }[] = [];
  for (const chave of catalogo) {
    const q = quer.has(chave);
    if (q !== herda.has(chave)) saida.push({ chave, permitido: q });
  }
  return saida;
}

/** O que mudou num módulo, para a auditoria e os avisos (C/admin.php:844-850). */
export function mudancasDoModulo(
  catalogo: readonly string[],
  antes: readonly string[],
  depois: readonly string[],
): { concedidas: string[]; revogadas: string[] } {
  const a = catalogo.filter((k) => antes.includes(k));
  const d = catalogo.filter((k) => depois.includes(k));
  return { concedidas: diferenca(d, a), revogadas: diferenca(a, d) };
}

// ── Grupos ──────────────────────────────────────────────────────────────

export const LinhaGrupo = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  membros: z.number().int().nonnegative(),
  permissoes: z.number().int().nonnegative(),
});
export type LinhaGrupo = z.infer<typeof LinhaGrupo>;

export const ListaGrupos = z.object({ grupos: z.array(LinhaGrupo) });
export type ListaGrupos = z.infer<typeof ListaGrupos>;

export const MembroMarcavel = z.object({
  id: IdRegistro,
  nome: z.string(),
  email: z.string(),
  marcado: z.boolean(),
  /**
   * Membro atual com a conta desativada (XA36, decisão do dono de
   * 23/12/2026): aparece marcado, com "(inativo)", e gravar sem desmarcar o
   * mantém no grupo. Ausente nas contas ativas.
   */
  inativo: z.literal(true).optional(),
});
export type MembroMarcavel = z.infer<typeof MembroMarcavel>;

export const FormularioGrupo = z.object({
  grupo: z.object({ id: IdRegistro, nome: z.string(), descricao: z.string().nullable() }).nullable(),
  /** Usuários ativos e os membros atuais inativos (XA36), por nome (AD45). */
  membros: z.array(MembroMarcavel),
  /** Concessões do grupo lidas com norm() (PM5), por módulo. */
  concessoes: ChavesPorModulo,
});
export type FormularioGrupo = z.infer<typeof FormularioGrupo>;

export const GravacaoGrupo = z.object({
  nome: CampoTexto,
  descricao: CampoTexto.default(''),
  membros: z.array(IdRegistro).max(100_000).default([]),
  /** Os membros que o formulário mostrou marcados (XA12). */
  membrosMostrados: z.array(IdRegistro).max(100_000).default([]),
  marcadas: ChavesPorModulo.default({}),
  mostradas: ChavesPorModulo.default({}),
});
export type GravacaoGrupo = z.input<typeof GravacaoGrupo>;

export const ResultadoGrupo = z.object({
  id: IdRegistro,
  mensagem: z.string(),
});
export type ResultadoGrupo = z.infer<typeof ResultadoGrupo>;

/**
 * Membros que entram e saem (XA12): só o que mudou em relação ao que o
 * formulário mostrou, aplicado sobre os membros de agora.
 */
export function diferencaDeMembros(
  atuais: readonly number[],
  marcados: readonly number[],
  mostrados: readonly number[],
): { entrar: number[]; sair: number[] } {
  const atual = new Set(atuais);
  const marc = new Set(marcados);
  const most = new Set(mostrados);
  const entrar = [...marc].filter((id) => !most.has(id) && !atual.has(id));
  const sair = [...most].filter((id) => !marc.has(id) && atual.has(id));
  return { entrar: entrar.sort((a, b) => a - b), sair: sair.sort((a, b) => a - b) };
}
