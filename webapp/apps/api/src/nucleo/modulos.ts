/**
 * Registro de módulos do código novo — o equivalente ao module.php.
 *
 * defineModule() junta duas metades:
 *  - o que é DADO (nome, ícone, descrição, catálogo de permissões, presets,
 *    'todos') vem do catálogo GERADO a partir do próprio module.php
 *    (@unificar/shared, scripts/gerar-permkeys.mjs). Enquanto o PHP estiver
 *    no ar, o module.php continua sendo a fonte; aqui não se repete nada.
 *  - o que é CÓDIGO (menu, rotas autenticadas, rotas públicas, rotas sem
 *    rastro, jobs) é escrito em TypeScript, com as chaves de permissão
 *    tipadas: um menu que consulte uma chave inexistente não compila.
 *
 * Um módulo definido aqui é "migrado": o menu e o topo do app novo apontam
 * para as rotas dele no app novo. Os demais continuam apontando para o PHP.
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

/** Job periódico que o worker (F1, BullMQ) vai agendar — o 'cron' do module.php. */
export interface DeclaracaoJob {
  nome: string;
  /** Expressão cron (fuso America/Sao_Paulo). */
  agenda: string;
}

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
  jobs?: readonly DeclaracaoJob[];
}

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
 * Hook das rotas de um módulo migrado: modules.active = 0 (Administração >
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

/**
 * Itens `externo` de um módulo migrado em parte (os Indicadores e o
 * Dashboard dos Documentos continuam no PHP): o módulo dá o caminho do
 * index.php e aqui ele vira a URL absoluta do legado (LEGACY_URL).
 */
function comLegado(secoes: SecaoMenu[], base: string): SecaoMenu[] {
  return secoes.map((s) => ({
    ...s,
    itens: s.itens.map((i) => (i.externo ? { ...i, rota: `${base}${i.rota.replace(/^\/+/, '')}` } : i)),
  }));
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
  migrados: readonly ModuloDefinido[];
  legadoUrl: string;
}

/**
 * Modules::all() + Modules::forUser() + o menu de cada módulo migrado.
 *
 * Ordem, ativação, rótulo e ícone vêm da tabela modules (Administração >
 * Módulos do PHP), com os mesmos padrões: sort_order 999, ativo, no topo. Um
 * módulo só aparece para quem tem ao menos uma permissão nele.
 */
export async function modulosDoUsuario(ctx: ContextoMenu): Promise<{
  modulos: ModuloNoMenu[];
  permissoes: Record<string, string[]>;
  desativados: string[];
}> {
  let metas: MetaModulo[] = [];
  try {
    metas = await ctx.db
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
  const migrados = new Map(ctx.migrados.map((m) => [m.slug as string, m]));

  const todos = SLUGS.map((slug) => {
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
    };
  });
  // Array.prototype.sort é estável, como o uasort do PHP 8.
  todos.sort((a, b) => a.ordem - b.ordem);

  const modulos: ModuloNoMenu[] = [];
  const permissoes: Record<string, string[]> = {};
  const base = ctx.legadoUrl.endsWith('/') ? ctx.legadoUrl : `${ctx.legadoUrl}/`;

  for (const m of todos) {
    const efetivas = await ctx.permissoes.efetivas(ctx.usuario.id, m.slug);
    if (efetivas.size > 0) permissoes[m.slug] = [...efetivas];
    if (!m.ativo || efetivas.size === 0) continue;

    let nome = m.nome;
    const porPessoa = NOME_POR_PESSOA[m.slug];
    if (porPessoa && !m.rotuloProprio) {
      const n = trimPhp(porPessoa(ctx.usuario.nome));
      if (n !== '') nome = n;
    }

    const def = migrados.get(m.slug);
    modulos.push({
      slug: m.slug,
      nome,
      icone: m.icone,
      descricao: m.descricao,
      noTopo: m.noTopo,
      migrado: def !== undefined,
      url: def ? `/${m.slug}` : `${base}index.php?m=${encodeURIComponent(m.slug)}`,
      menu: def
        ? comLegado(
            def.menu((chave: string) => efetivas.has(chave)),
            base,
          )
        : [],
    });
  }
  // fid-07: a tela confere "desativado" antes de "sem acesso", como o index.php
  const desativados = todos.filter((m) => !m.ativo).map((m) => m.slug as string);
  return { modulos, permissoes, desativados };
}
