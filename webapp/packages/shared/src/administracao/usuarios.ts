/**
 * Usuários: lista paginada, formulário, gravação e desativação (AD28–AD35;
 * XA9–XA11) — docs/porte-administracao.md.
 */
import { z } from 'zod';
import { problemaNaNovaSenha } from '../senha';
import { CampoTexto, IdRegistro, LIMITES_CONTA, OrigemConta, Pagina, tamanhoEmCaracteres } from './comum';
import { MENSAGENS_ADMINISTRACAO } from './mensagens';

/** 50 por página (XA9); o PHP mostrava até 500 numa só. */
export const USUARIOS_POR_PAGINA = 50;

export const FiltroUsuarios = z.object({
  busca: z.string().max(190).default(''),
  pagina: z.coerce.number().int().positive().max(100_000).default(1),
});
export type FiltroUsuarios = z.input<typeof FiltroUsuarios>;

/** Coluna de módulo da lista (AD28): ícone e nome, na ordem da tabela modules. */
export const ColunaModulo = z.object({
  slug: z.string(),
  nome: z.string(),
  icone: z.string(),
});
export type ColunaModulo = z.infer<typeof ColunaModulo>;

export const LinhaUsuario = z.object({
  id: IdRegistro,
  nome: z.string(),
  usuario: z.string(),
  email: z.string(),
  admin: z.boolean(),
  ativo: z.boolean(),
  origem: OrigemConta,
  grupos: z.array(z.string()),
  /** Permissões efetivas por módulo (admin global = total do catálogo); 0 aparece como "—". */
  permissoesPorModulo: z.record(z.string(), z.number().int().nonnegative()),
});
export type LinhaUsuario = z.infer<typeof LinhaUsuario>;

export const PaginaUsuarios = Pagina(LinhaUsuario).extend({
  modulos: z.array(ColunaModulo),
});
export type PaginaUsuarios = z.infer<typeof PaginaUsuarios>;

/** Grupo no formulário do usuário (AD29). */
export const GrupoMarcavel = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  marcado: z.boolean(),
});
export type GrupoMarcavel = z.infer<typeof GrupoMarcavel>;

export const FormularioUsuario = z.object({
  usuario: z
    .object({
      id: IdRegistro,
      nome: z.string(),
      usuario: z.string(),
      email: z.string(),
      admin: z.boolean(),
      ativo: z.boolean(),
      trocaObrigatoria: z.boolean(),
      origem: OrigemConta,
      propriaConta: z.boolean(),
    })
    .nullable(),
  grupos: z.array(GrupoMarcavel),
  /** Em produção: conta de administrador (ou a promoção) só pelo comando do servidor (DA2, AD115). */
  gravacaoDeAdminBloqueada: z.boolean(),
});
export type FormularioUsuario = z.infer<typeof FormularioUsuario>;

const DadosUsuario = z.object({
  nome: CampoTexto,
  usuario: CampoTexto,
  email: CampoTexto,
  /** Em branco na edição = não alterar (AD29). */
  senha: z.string().max(1024).default(''),
  admin: z.boolean().default(false),
  ativo: z.boolean().default(true),
  trocaObrigatoria: z.boolean().default(false),
  grupos: z.array(IdRegistro).max(1000).default([]),
});

export const NovoUsuario = DadosUsuario;
export type NovoUsuario = z.input<typeof NovoUsuario>;

export const EdicaoUsuario = DadosUsuario.extend({
  /** Os grupos que o formulário mostrou marcados, para a auditoria dizer quem entrou e saiu (XA11). */
  gruposMostrados: z.array(IdRegistro).max(1000).default([]),
});
export type EdicaoUsuario = z.input<typeof EdicaoUsuario>;

export const UsuarioGravado = z.object({
  id: IdRegistro,
  mensagem: z.string(),
  /** A criação leva à ficha de permissões da conta nova (AD32). */
  destino: z.enum(['lista', 'permissoes']),
});
export type UsuarioGravado = z.infer<typeof UsuarioGravado>;

/** Valores já aparados (trim) do formulário, como o PHP lê (C/admin.php:668-670). */
export interface CamposUsuario {
  nome: string;
  usuario: string;
  email: string;
}

/**
 * As recusas do PHP antes da procura de duplicidade, na mesma ordem
 * (C/admin.php:676-694): campo vazio, ":" no usuário, ":" no e-mail.
 */
export function problemaAntesDaDuplicidade(c: CamposUsuario): string | null {
  if (c.nome === '' || c.usuario === '' || c.email === '') return MENSAGENS_ADMINISTRACAO.preenchaUsuario;
  if (c.usuario.includes(':')) return MENSAGENS_ADMINISTRACAO.usuarioComDoisPontos;
  if (c.email.includes(':')) return MENSAGENS_ADMINISTRACAO.emailComDoisPontos;
  return null;
}

/**
 * As recusas depois da duplicidade: a senha inicial obrigatória do PHP
 * (C/admin.php:725) e as novas (XA10) — tetos, e-mail válido, regra da
 * senha e a própria conta. `ehEmail` é o MailConfig::isEmail do servidor.
 */
export function problemaDepoisDaDuplicidade(
  c: CamposUsuario & { senha: string; ativo: boolean; admin: boolean },
  contexto: { novo: boolean; propriaConta: boolean; eraAdmin: boolean; ehEmail: (v: string) => boolean },
): string | null {
  if (contexto.novo && c.senha === '') return MENSAGENS_ADMINISTRACAO.definaSenhaInicial;
  if (tamanhoEmCaracteres(c.nome) > LIMITES_CONTA.nome) return MENSAGENS_ADMINISTRACAO.nomeLongo;
  if (tamanhoEmCaracteres(c.usuario) > LIMITES_CONTA.usuario) return MENSAGENS_ADMINISTRACAO.usuarioLongo;
  if (tamanhoEmCaracteres(c.email) > LIMITES_CONTA.email || !contexto.ehEmail(c.email)) {
    return MENSAGENS_ADMINISTRACAO.emailInvalido;
  }
  if (c.senha !== '') {
    const problema = problemaNaNovaSenha(c.senha, c.senha);
    if (problema) return problema;
  }
  if (contexto.propriaConta && !c.ativo) return MENSAGENS_ADMINISTRACAO.naoDesativarPropria;
  if (contexto.propriaConta && contexto.eraAdmin && !c.admin)
    return MENSAGENS_ADMINISTRACAO.naoRebaixarPropria;
  return null;
}

/**
 * Detalhes de `user.update` (XA11): só nomes de campo e ids, nunca valores.
 * `antes` e `depois` com os mesmos campos; a senha entra como marca.
 */
export function detalhesDaEdicao(
  antes: Record<
    'name' | 'username' | 'email' | 'is_admin' | 'active' | 'force_password_change',
    string | number
  >,
  depois: Record<
    'name' | 'username' | 'email' | 'is_admin' | 'active' | 'force_password_change',
    string | number
  >,
  senhaRedefinida: boolean,
  grupos: { entrou: number[]; saiu: number[] },
): Record<string, unknown> {
  const campos = (Object.keys(antes) as (keyof typeof antes)[]).filter(
    (k) => String(antes[k]) !== String(depois[k]),
  );
  const saida: Record<string, unknown> = { campos };
  if (senhaRedefinida) saida.senha_redefinida = true;
  if (String(antes.is_admin) !== String(depois.is_admin)) {
    saida.admin = { de: Number(antes.is_admin), para: Number(depois.is_admin) };
  }
  if (grupos.entrou.length || grupos.saiu.length) saida.grupos = grupos;
  return saida;
}
