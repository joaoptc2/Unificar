/**
 * Registro de módulos do código novo — o equivalente ao module.php.
 *
 * defineModule() junta duas metades:
 *  - o que é DADO (nome, ícone, descrição, catálogo de permissões, presets,
 *    'todos') vem do catálogo do @unificar/shared (permissoes/catalogo.ts),
 *    escrito à mão desde o fechamento da etapa 3 (AD119); enquanto o PHP
 *    existir, `pnpm conferir:catalogo` confere que é igual ao module.php. As
 *    permissões e os presets da Manutenção também vivem em
 *    packages/shared/src/manutencao/catalogo.ts, conferido contra o
 *    module.php e contra o catálogo (packages/shared/test/manutencao.test.ts).
 *    Aqui não se repete nada.
 *  - o que é CÓDIGO (menu, rotas autenticadas, rotas públicas, rotas sem
 *    rastro, jobs) é escrito em TypeScript, com as chaves de permissão
 *    tipadas: um menu que consulte uma chave inexistente não compila.
 *
 * Só um módulo definido aqui aparece no topo, no menu e no Início do app:
 * módulo do catálogo ainda não portado não aparece, e nenhum item aponta
 * para o PHP (docs/migracao-total.md, §6, item 2).
 */
import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  CATALOGO,
  SLUGS,
  trimPhp,
  type ChavesDe,
  type ModuloNoMenu,
  type SecaoMenu,
  type Slug,
} from '@unificar/shared';
import { modules as tabelaModulos, type Db } from '@unificar/db';
import type { Permissoes } from './permissoes';
import type { DeclaracaoTarefa } from './tarefas/tipos';
import type { MapaEnderecosAntigos } from './tradutor';
import type { Config } from '../config'; // Meu espaço e Assistente (etapa 8)

/**
 * Tarefa agendada de um módulo — o 'cron' do module.php. Roda pelo comando
 * `node dist/tarefas.js <nome>` (um timer do systemd por tarefa), com a trava
 * do MariaDB, o executor único e o registro de execução do núcleo
 * (nucleo/tarefas/, docs/porte-nucleo.md §3.4). O nome começa pelo slug do
 * módulo (`documentos-vencimentos`).
 */
export type DeclaracaoJob = DeclaracaoTarefa;

export interface DefinicaoModulo<S extends Slug> {
  slug: S;
  /** Menu lateral — mesmo formato e mesmos critérios do 'menu' do module.php. */
  menu: (pode: (chave: ChavesDe<S>) => boolean) => SecaoMenu[];
  /** Rotas autenticadas, sob {BASE_PATH}/api/<slug>. Toda rota declara config.perm. */
  rotas?: FastifyPluginAsyncZod;
  /** Rotas sem login (o 'is_public' do module.php), sob {BASE_PATH}/api/publico/<slug>. */
  rotasPublicas?: FastifyPluginAsyncZod;
  /**
   * Rotas do contexto SEM RASTRO (sem sessão, sem auditoria, sem log), sob
   * {BASE_PATH}/api/sem-rastro/<slug>. Reservado ao canal de denúncias do RH.
   */
  rotasSemRastro?: FastifyPluginAsyncZod;
  /** Tarefas agendadas do módulo (o 'cron' do module.php). */
  jobs?: readonly DeclaracaoTarefa[];
  /**
   * Mapa dos endereços antigos do módulo (`index.php?m=<slug>&...` e
   * `index.php?m=admin&a=module&slug=<slug>&...`) para as telas do app: o
   * tradutor único do núcleo (nucleo/tradutor.ts) o usa no sino e, no dia da
   * virada, na rota pública /index.php (docs/porte-nucleo.md NC60–NC64).
   */
  enderecosAntigos?: MapaEnderecosAntigos;
  /**
   * As telas do módulo ainda não existem no app (a etapa da API pronta, a das
   * telas por vir): as rotas da API, as tarefas e os privilégios valem, mas o
   * módulo fica FORA do topo, do menu e do Início, e o tradutor não leva os
   * endereços antigos dele a uma tela que daria "Página não encontrada"
   * (docs/migracao-total.md, §6, item 2). A etapa das telas tira a marca.
   */
  semTelas?: boolean;
  // Meu espaço e Assistente (etapa 8): início
  /**
   * Itens do menu que dependem da CONFIGURAÇÃO, além da permissão (o
   * Assistente só ligado, a caixa de e-mail só com o interruptor;
   * docs/porte-meu-espaco.md MS5, MS112): devolve quem fica pela `chave` do
   * item. Ausente = todos os itens que a permissão deixou.
   */
  filtroDoMenu?: (ctx: ContextoDoFiltroDoMenu) => Promise<(chave: string) => boolean>;
  // Meu espaço e Assistente (etapa 8): fim
}

// Meu espaço e Assistente (etapa 8): início
export interface ContextoDoFiltroDoMenu {
  db: Db;
  config: Pick<Config, 'APP_KEY' | 'IA_MODELOS'>;
}

/** Aplica o filtro de configuração do módulo às seções do menu (seção vazia sai). */
export async function filtrarMenu(
  def: Pick<DefinicaoModulo<Slug>, 'filtroDoMenu'>,
  menu: SecaoMenu[],
  ctx: ContextoDoFiltroDoMenu | null,
): Promise<SecaoMenu[]> {
  if (!def.filtroDoMenu || !ctx) return menu;
  const fica = await def.filtroDoMenu(ctx);
  return menu
    .map((s) => ({ ...s, itens: s.itens.filter((i) => fica(i.chave)) }))
    .filter((s) => s.itens.length > 0);
}
// Meu espaço e Assistente (etapa 8): fim

/**
 * O módulo já registrado. As chaves do menu deixam de ser tipadas por
 * módulo aqui (a checagem aconteceu em defineModule): é o que permite
 * guardar módulos diferentes na mesma lista.
 */
export interface ModuloDefinido extends Omit<DefinicaoModulo<Slug>, 'menu'> {
  // Sintaxe de método de propósito: parâmetros de método são bivariantes, o
  // que deixa o menu tipado do módulo entrar aqui sem conversão forçada.
  menu(pode: (chave: string) => boolean): SecaoMenu[];
  nome: string;
  icone: string;
  descricao: string;
  todos: boolean;
}

export function defineModule<S extends Slug>(def: DefinicaoModulo<S>): ModuloDefinido {
  const c = CATALOGO[def.slug];
  return {
    ...def,
    menu: def.menu,
    nome: c.nome,
    icone: c.icone,
    descricao: c.descricao,
    todos: c.todos,
  };
}

/**
 * Nome exibido por pessoa ('display_name' do module.php). É código PHP, que o
 * gerador do catálogo não exporta; cada closure existente tem o seu
 * equivalente aqui (o teste confere que nenhum ficou de fora).
 */
export const NOME_POR_PESSOA: Partial<Record<Slug, (nomeDoUsuario: string) => string>> = {
  // modules/meu/module.php: o primeiro nome de quem está logado.
  meu: (nome) => {
    const primeiro = trimPhp(trimPhp(nome).split(' ')[0] ?? '');
    return primeiro !== '' ? primeiro : 'Meu espaço';
  },
};

export const MENSAGEM_MODULO_DESATIVADO = 'Módulo não encontrado ou desativado.';

/**
 * Hook das rotas de um módulo do app: modules.active = 0 (Administração >
 * Módulos do PHP) → 404, como o index.php:51-55. Sem linha na tabela, o
 * módulo vale ativo (o padrão do PHP). Lido a cada pedido: desativar no PHP
 * vale na hora para os dois lados.
 */
export function exigirModuloAtivo(slug: string) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> => {
    let ativo = true;
    try {
      const [m] = await req.server.deps.banco.db
        .select({ active: tabelaModulos.active })
        .from(tabelaModulos)
        .where(eq(tabelaModulos.slug, slug))
        .limit(1);
      if (m) ativo = Boolean(m.active);
    } catch {
      // tabela ausente: ativo, como o PHP
    }
    if (!ativo) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: MENSAGEM_MODULO_DESATIVADO });
  };
}

interface MetaModulo {
  slug: string;
  label: string | null;
  customIcon: string | null;
  sortOrder: number;
  active: boolean;
  showInTopbar: boolean;
}

export interface ContextoMenu {
  db: Db;
  permissoes: Permissoes;
  usuario: { id: number; nome: string };
  /** Os módulos definidos no app (modulos/index.ts). */
  definidos: readonly ModuloDefinido[];
  // Meu espaço e Assistente (etapa 8): início
  /** A configuração que o filtroDoMenu de um módulo consulta (sem ela, o filtro não roda). */
  config?: Pick<Config, 'APP_KEY' | 'IA_MODELOS'>;
  // Meu espaço e Assistente (etapa 8): fim
}

/** Um módulo do catálogo como Modules::all() o enxerga (manifesto + tabela modules). */
export interface MetadadosModulo {
  slug: Slug;
  /** O rótulo do hospital (modules.label), senão o nome do catálogo. */
  nome: string;
  rotuloProprio: boolean;
  /** O ícone do hospital (modules.custom_icon), senão o do catálogo. */
  icone: string;
  descricao: string;
  ordem: number;
  ativo: boolean;
  noTopo: boolean;
  /** O módulo ainda não tem linha em modules (vale ativo, no topo, ordem 999). */
  semLinha: boolean;
  /** modules.label e modules.custom_icon crus (Administração > Módulos). */
  label: string | null;
  customIcon: string | null;
}

/**
 * Modules::all() (N/Modules.php): os módulos do catálogo com a ordem, a
 * ativação, o rótulo e o ícone da tabela modules, com os mesmos padrões
 * (ordem 999, ativo, no topo) e a mesma ordenação estável por sort_order.
 */
export async function metadadosDosModulos(db: Db): Promise<MetadadosModulo[]> {
  let metas: MetaModulo[] = [];
  try {
    metas = await db
      .select({
        slug: tabelaModulos.slug,
        label: tabelaModulos.label,
        customIcon: tabelaModulos.customIcon,
        sortOrder: tabelaModulos.sortOrder,
        active: tabelaModulos.active,
        showInTopbar: tabelaModulos.showInTopbar,
      })
      .from(tabelaModulos);
  } catch {
    // tabela ausente: segue com os padrões, como o PHP
  }
  const porSlug = new Map(metas.map((m) => [m.slug, m]));
  const todos = SLUGS.map((slug): MetadadosModulo => {
    const c = CATALOGO[slug];
    const meta = porSlug.get(slug);
    return {
      slug,
      nome: meta?.label ? meta.label : c.nome,
      rotuloProprio: Boolean(meta?.label),
      icone: meta?.customIcon ? meta.customIcon : c.icone,
      descricao: c.descricao,
      ordem: meta ? Number(meta.sortOrder) : 999,
      ativo: meta ? Boolean(meta.active) : true,
      noTopo: meta ? Boolean(meta.showInTopbar) : true,
      semLinha: !meta,
      label: meta?.label ?? null,
      customIcon: meta?.customIcon ?? null,
    };
  });
  // Array.prototype.sort é estável, como o uasort do PHP 8.
  todos.sort((a, b) => a.ordem - b.ordem);
  return todos;
}

/**
 * Modules::all() + Modules::forUser() + o menu de cada módulo do app.
 *
 * Ordem, ativação, rótulo e ícone vêm da tabela modules (Administração >
 * Módulos do PHP), com os mesmos padrões: sort_order 999, ativo, no topo. Um
 * módulo só aparece para quem tem ao menos uma permissão nele, e só se está
 * definido no app. As permissões e os desativados continuam valendo para o
 * catálogo inteiro: servem às regras que olham outros módulos (os layouts
 * de qualquer módulo que declare o recurso, a porta do módulo).
 */
export async function modulosDoUsuario(ctx: ContextoMenu): Promise<{
  modulos: ModuloNoMenu[];
  permissoes: Record<string, string[]>;
  desativados: string[];
}> {
  const todos = await metadadosDosModulos(ctx.db);
  const definidos = new Map(ctx.definidos.map((m) => [m.slug as string, m]));

  const modulos: ModuloNoMenu[] = [];
  const permissoes: Record<string, string[]> = {};

  for (const m of todos) {
    const efetivas = await ctx.permissoes.efetivas(ctx.usuario.id, m.slug);
    if (efetivas.size > 0) permissoes[m.slug] = [...efetivas];
    const def = definidos.get(m.slug);
    if (!def || def.semTelas || !m.ativo || efetivas.size === 0) continue;

    let nome = m.nome;
    // Meu espaço e Assistente (etapa 8): o menu lateral fica com o nome do módulo.
    let nomeNoMenu: string | undefined;
    const porPessoa = NOME_POR_PESSOA[m.slug];
    if (porPessoa && !m.rotuloProprio) {
      const n = trimPhp(porPessoa(ctx.usuario.nome));
      if (n !== '') {
        nomeNoMenu = m.nome;
        nome = n;
      }
    }

    modulos.push({
      slug: m.slug,
      nome,
      ...(nomeNoMenu === undefined ? {} : { nomeNoMenu }),
      icone: m.icone,
      descricao: m.descricao,
      noTopo: m.noTopo,
      // Meu espaço e Assistente (etapa 8): o filtro de configuração do módulo.
      menu: await filtrarMenu(
        def,
        def.menu((chave: string) => efetivas.has(chave)),
        ctx.config ? { db: ctx.db, config: ctx.config } : null,
      ),
    });
  }
  // fid-07: a tela confere "desativado" antes de "sem acesso", como o index.php
  const desativados = todos.filter((m) => !m.ativo).map((m) => m.slug as string);
  return { modulos, permissoes, desativados };
}
