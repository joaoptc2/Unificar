/**
 * Contratos do setor em foco (dashboard_switch_sector, api_sectors e o
 * seletor de M/includes/helpers.php) e da configuração do módulo na
 * Administração: setores, usuários do setor e categorias
 * (M/controllers/admin.php, M/views/admin/*).
 */
import { z } from 'zod';
import { SetorOferecido } from './formulario';
import { IdRegistro, TipoAviso } from './comum';

// ---------------------------------------------------------------------------
// Setor em foco (GET/PUT /setor-em-foco)
// ---------------------------------------------------------------------------

export const SetorEmFocoResposta = z.object({
  /** 0 = "Todos os setores" / "Todos os meus setores". */
  setorId: z.number().int().nonnegative(),
  setorNome: z.string(),
  /** Admin global ou sectors.view_all: "Todos os setores" e "Sem filtro de setor" (D16). */
  escopoTotal: z.boolean(),
  /** Os setores do escopo, para o seletor (D14). */
  setores: z.array(SetorOferecido),
});
export type SetorEmFocoResposta = z.infer<typeof SetorEmFocoResposta>;

/** O PHP lê com sanitize_int: 0 ou negativo = todos. */
export const TrocaSetorEntrada = z.object({
  setorId: z.number().int().min(-2147483648).max(4294967295),
});
export type TrocaSetorEntrada = z.infer<typeof TrocaSetorEntrada>;

export const TrocaSetorResposta = SetorEmFocoResposta.extend({
  /** "Setor não encontrado ou inativo." (tipo erro) quando o setor pedido não vale; null senão. */
  aviso: z.string().nullable(),
  tipoAviso: TipoAviso.nullable(),
});
export type TrocaSetorResposta = z.infer<typeof TrocaSetorResposta>;

// ---------------------------------------------------------------------------
// Configuração: setores
// ---------------------------------------------------------------------------

export const SetorDaConfiguracao = z.object({
  id: IdRegistro,
  nome: z.string(),
  codigo: z.string().nullable(),
  descricao: z.string().nullable(),
  ativo: z.boolean(),
  /** Documentos não excluídos com o setor. */
  documentos: z.number().int().nonnegative(),
  /** Indicadores não excluídos com o setor (doc_indicators, parte 2). */
  indicadores: z.number().int().nonnegative(),
  /** Vínculos em doc_user_sectors (inclusive de usuários inativos, como o PHP conta). */
  usuarios: z.number().int().nonnegative(),
});
export type SetorDaConfiguracao = z.infer<typeof SetorDaConfiguracao>;

export const ListaSetoresConfigResposta = z.object({
  /** Todos os não excluídos da unidade, inclusive inativos, por nome (D104). */
  setores: z.array(SetorDaConfiguracao),
});
export type ListaSetoresConfigResposta = z.infer<typeof ListaSetoresConfigResposta>;

/**
 * Criar e editar setor. Nome, sigla e descrição passam por clean() no
 * servidor; sigla vazia → NULL, descrição vazia fica ''. `ativo` só vale na
 * edição (a criação grava ativo).
 */
export const SalvarSetorEntrada = z.object({
  nome: z.string().max(100_000),
  codigo: z.string().max(100_000).default(''),
  descricao: z.string().max(100_000).default(''),
  ativo: z.boolean().default(true),
});
export type SalvarSetorEntrada = z.input<typeof SalvarSetorEntrada>;

export const CriacaoConfigResposta = z.object({
  id: IdRegistro,
  mensagem: z.string(),
});
export type CriacaoConfigResposta = z.infer<typeof CriacaoConfigResposta>;

// ---------------------------------------------------------------------------
// Configuração: usuários do setor
// ---------------------------------------------------------------------------

export const UsuarioCandidato = z.object({
  id: IdRegistro,
  nome: z.string(),
  usuario: z.string().nullable(),
  email: z.string().nullable(),
});
export type UsuarioCandidato = z.infer<typeof UsuarioCandidato>;

export const UsuariosDoSetorResposta = z.object({
  setor: z.object({ id: IdRegistro, nome: z.string() }),
  /** Todos os usuários ativos, por nome (D109). */
  usuarios: z.array(UsuarioCandidato),
  /** Ids vinculados ao setor, inclusive de inativos (o contador do PHP os conta: PD12). */
  vinculados: z.array(IdRegistro),
});
export type UsuariosDoSetorResposta = z.infer<typeof UsuariosDoSetorResposta>;

/**
 * Teto de ids numa gravação dos usuários do setor (carga2-04): um número
 * plausível de contas de um hospital, quatro vezes o que o PHP de produção
 * recebe (max_input_vars = 5000 no php-fpm do VPS corta o resto em silêncio).
 * O de antes (100 000) era maior do que a gravação comportava.
 */
export const MAX_USUARIOS_DO_SETOR = 20_000;

/** A lista COMPLETA de usuários do setor: os que faltam entram, os que saíram saem (D110). */
export const SalvarUsuariosDoSetorEntrada = z.object({
  usuarioIds: z.array(z.number().int()).max(MAX_USUARIOS_DO_SETOR),
});
export type SalvarUsuariosDoSetorEntrada = z.infer<typeof SalvarUsuariosDoSetorEntrada>;

export const SalvarUsuariosDoSetorResposta = z.object({
  incluidos: z.number().int().nonnegative(),
  removidos: z.number().int().nonnegative(),
  mensagem: z.string(),
});
export type SalvarUsuariosDoSetorResposta = z.infer<typeof SalvarUsuariosDoSetorResposta>;

// ---------------------------------------------------------------------------
// Configuração: categorias
// ---------------------------------------------------------------------------

export const CategoriaDaConfiguracao = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  /** Classe do Bootstrap Icons (a tela usa bi-folder quando vazio). */
  icone: z.string().nullable(),
  ordem: z.number().int(),
  ativa: z.boolean(),
});
export type CategoriaDaConfiguracao = z.infer<typeof CategoriaDaConfiguracao>;

export const ListaCategoriasConfigResposta = z.object({
  /** Todas, por ordem e nome (D111). */
  categorias: z.array(CategoriaDaConfiguracao),
});
export type ListaCategoriasConfigResposta = z.infer<typeof ListaCategoriasConfigResposta>;

/**
 * Nome, descrição e ícone por clean() (descrição e ícone vazios → NULL); `ativa` só na edição.
 * `ordem` vai como a pessoa digitou: o servidor aplica o sanitize_int() do PHP
 * (FILTER_VALIDATE_INT: "05", "1e1" e texto viram 0 — fid-03); um número também vale.
 */
export const SalvarCategoriaEntrada = z.object({
  nome: z.string().max(100_000),
  descricao: z.string().max(100_000).default(''),
  icone: z.string().max(100_000).default(''),
  ordem: z.union([z.number().int().min(-2147483648).max(2147483647), z.string().max(64)]).default(0),
  ativa: z.boolean().default(true),
});
export type SalvarCategoriaEntrada = z.input<typeof SalvarCategoriaEntrada>;
