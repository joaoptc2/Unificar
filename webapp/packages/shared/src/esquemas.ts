/**
 * Contratos da API (Zod), usados pelo servidor para validar e serializar e
 * pelo web para tipar as respostas. Um contrato só, nos dois lados: mudar um
 * campo aqui quebra a compilação de quem o usa.
 */
import { z } from 'zod';
import { EntradaDaMarca, InicioDaMarca, MarcaDaTela } from './aparencia/contratos';
import { PainelDaPessoa } from './administracao/visaoGeral';

/** Corpo de toda resposta de erro da API. */
export const ErroApi = z.object({
  erro: z.string(),
  mensagem: z.string(),
});
export type ErroApi = z.infer<typeof ErroApi>;

// Os limites de tamanho não existem no PHP (lá manda o post_max_size). Aqui
// eles só barram abuso: o bcrypt usa no máximo 72 bytes da senha, e nenhum
// e-mail, usuário ou CPF passa de 190 caracteres (users.email é VARCHAR(190)).
export const LoginEntrada = z.object({
  login: z.string().max(190),
  senha: z.string().max(4096),
});
export type LoginEntrada = z.infer<typeof LoginEntrada>;

export const LoginResposta = z.discriminatedUnion('etapa', [
  // Senha certa, falta o segundo fator: nenhuma sessão foi aberta ainda.
  z.object({ etapa: z.literal('2fa') }),
  z.object({ etapa: z.literal('ok'), trocarSenha: z.boolean(), csrf: z.string() }),
]);
export type LoginResposta = z.infer<typeof LoginResposta>;

export const DoisFatoresEntrada = z.object({
  codigo: z.string().max(32),
});

export const DoisFatoresResposta = z.object({
  etapa: z.literal('ok'),
  trocarSenha: z.boolean(),
  csrf: z.string(),
});

export const TrocaSenhaEntrada = z.object({
  // Ausente quando a troca é obrigatória (primeiro acesso): o PHP também
  // dispensa a senha atual nesse caso.
  senhaAtual: z.string().max(4096).default(''),
  novaSenha: z.string().max(4096),
  confirmacao: z.string().max(4096),
});
export type TrocaSenhaEntrada = z.input<typeof TrocaSenhaEntrada>;

export const OkResposta = z.object({ ok: z.literal(true) });

export const ItemMenu = z.object({
  rotulo: z.string(),
  /**
   * Caminho dentro do app novo (relativo ao BASE_PATH), ex.:
   * "/intranet/documentos". Todo item aponta para uma tela do app: o que
   * ainda não foi portado não entra no menu (docs/migracao-total.md, §6,
   * item 2).
   */
  rota: z.string(),
  icone: z.string(),
  chave: z.string(),
});
export type ItemMenu = z.infer<typeof ItemMenu>;

export const SecaoMenu = z.object({
  titulo: z.string(),
  itens: z.array(ItemMenu),
});
export type SecaoMenu = z.infer<typeof SecaoMenu>;

export const ModuloNoMenu = z.object({
  slug: z.string(),
  nome: z.string(),
  // Meu espaço e Assistente (etapa 8): início
  /**
   * O nome do módulo quando `nome` é o nome por pessoa (o primeiro nome no
   * Meu espaço, MS1): o menu lateral mostra este, como o `$manifest['name']`
   * do core/views/layout.php:171-178. Ausente nos outros módulos.
   */
  nomeNoMenu: z.string().optional(),
  // Meu espaço e Assistente (etapa 8): fim
  icone: z.string(),
  descricao: z.string(),
  /** Aparece na barra superior (modules.show_in_topbar). */
  noTopo: z.boolean(),
  /**
   * Menu lateral. Só vêm módulos definidos no app (defineModule), e a tela
   * de cada um fica em /<slug>: módulo ainda não portado não aparece no
   * topo, no menu nem no Início (docs/migracao-total.md, §6, item 2).
   */
  menu: z.array(SecaoMenu),
});
export type ModuloNoMenu = z.infer<typeof ModuloNoMenu>;

export const Marca = z.object({
  nome: z.string(),
  nomeCurto: z.string(),
  corPrimaria: z.string(),
  /** Cor sólida do topo (theme-color do PWA). */
  corTema: z.string(),
  topoEscuro: z.boolean(),
  // As variáveis --portal-* / --bs-* não viajam mais no JSON: vêm das folhas
  // {BASE}/marca.css e marca-sessao.css (docs/porte-aparencia.md, XA5).
});
export type Marca = z.infer<typeof Marca>;

export const UsuarioLogado = z.object({
  id: z.number().int(),
  nome: z.string(),
  email: z.string(),
  usuario: z.string(),
  avatar: z.string().nullable(),
  admin: z.boolean(),
  trocarSenha: z.boolean(),
});
export type UsuarioLogado = z.infer<typeof UsuarioLogado>;

export const MeResposta = z.object({
  usuario: UsuarioLogado,
  csrf: z.string(),
  modulos: z.array(ModuloNoMenu),
  /**
   * Slugs desativados em Administração > Módulos (modules.active = 0): a
   * porta de cada módulo na tela responde "desativado" (404) antes de "sem
   * acesso" (403), como o index.php (fid-07). Não é segredo: o PHP diz o
   * mesmo a qualquer um.
   */
  modulosDesativados: z.array(z.string()).default([]),
  /**
   * Permissões efetivas por módulo. Servem SÓ para esconder o que a pessoa
   * não pode usar; quem decide é o servidor, rota a rota.
   */
  permissoes: z.record(z.string(), z.array(z.string())),
  marca: Marca,
  /**
   * A marca da tela com a unidade da sessão (docs/porte-aparencia.md §8): logo
   * do topo, modo do tema e do menu e a versão de {BASE}/marca-sessao.css.
   */
  tela: MarcaDaTela,
  /** A página inicial com as opções da marca (AP26–AP30). */
  inicio: InicioDaMarca,
  /** Link do Moodle no topo (moodle.enabled + moodle.link_label do PHP). */
  moodle: z.object({ url: z.string(), rotulo: z.string() }).nullable(),
  /**
   * Painéis de configuração dos módulos que a pessoa alcança, só com as abas
   * alcançáveis (AdminPanel::modulesFor; porte-administracao.md AD54, AD55):
   * o menu da Administração e os cartões da Visão geral.
   */
  paineis: z.array(PainelDaPessoa).default([]),
  /**
   * Atualizações de banco pendentes (AD100): só para o admin global; null
   * para os demais e quando não dá para saber (pasta ausente, erro).
   */
  migracoesPendentes: z.number().int().nonnegative().nullable().default(null),
});
export type MeResposta = z.infer<typeof MeResposta>;

export const MarcaPublica = z.object({
  marca: Marca,
  /** A marca da tela do PORTAL (sem unidade) e a versão de {BASE}/marca.css. */
  tela: MarcaDaTela,
  /** A entrada com a marca (AP25): logo, mensagem, rodapé, layout e fundo. */
  entrada: EntradaDaMarca,
  /** Mostrar o aviso "Você pode entrar com suas credenciais do Moodle". */
  moodle: z.boolean(),
});
export type MarcaPublica = z.infer<typeof MarcaPublica>;

export const SaudeResposta = z.object({
  ok: z.boolean(),
  banco: z.boolean(),
  redis: z.boolean(),
});
