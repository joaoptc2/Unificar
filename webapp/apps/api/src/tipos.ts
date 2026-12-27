/**
 * Tipos compartilhados pelos contextos e a ampliação dos tipos do Fastify.
 */
import type { Redis } from 'ioredis';
import type { Banco } from '@unificar/db';
import type { PermKey, Slug } from '@unificar/shared';
import type { Config } from './config';
import type { LinhaUsuario } from './nucleo/moodle';
import type { ArmazemSessoes, DadosSessao } from './nucleo/sessao';
import type { Permissoes } from './nucleo/permissoes';
import type { RegistroAuditoria } from './nucleo/auditoria';
import type { CargaDeDocumentos } from './nucleo/documentos/carga';
import type { MotorPdf } from './nucleo/documentos/pdf/motor';
import type { DestinoIa } from './nucleo/assistente/cliente'; // Meu espaço e Assistente (etapa 8)

/**
 * Valor de config.perm para rotas que exigem login mas nenhuma permissão de
 * módulo (o próprio usuário: /me, /logout, /senha). Explícito de propósito:
 * "esqueci de declarar" e "qualquer usuário logado" não podem parecer iguais.
 */
export const QUALQUER_USUARIO = '@logado' as const;

/**
 * Valor de config.perm das rotas do núcleo que só o administrador global
 * (users.is_admin) alcança — o Auth::requireGlobalAdmin do PHP (a tela de
 * auditoria, docs/porte-nucleo.md §3.1). Como QUALQUER_USUARIO, é explícito:
 * não existe chave de catálogo para "administrador da plataforma".
 */
export const ADMIN_GLOBAL = '@admin-global' as const;

/**
 * Todas as chaves da lista são exigidas (a exportação das OS da Manutenção
 * exige `export.view` E `service_orders.view`, docs/porte-manutencao.md
 * §3.1). A lista simples (`readonly PermKey[]`) continua valendo "basta uma".
 */
export interface PermTodas {
  readonly todas: readonly PermKey[];
}

export type PermRota =
  PermKey | readonly PermKey[] | PermTodas | typeof QUALQUER_USUARIO | typeof ADMIN_GLOBAL;

/**
 * As chaves de um config.perm e como combiná-las: 'qualquer' (uma basta) ou
 * 'todas'. QUALQUER_USUARIO e ADMIN_GLOBAL não têm chaves (null).
 */
export function chavesDaPerm(
  perm: PermRota | undefined,
): { modo: 'qualquer' | 'todas'; chaves: readonly PermKey[] } | null {
  if (perm === undefined || perm === QUALQUER_USUARIO || perm === ADMIN_GLOBAL) return null;
  if (typeof perm === 'object' && !Array.isArray(perm) && 'todas' in perm) {
    return { modo: 'todas', chaves: perm.todas };
  }
  return { modo: 'qualquer', chaves: Array.isArray(perm) ? (perm as readonly PermKey[]) : [perm as PermKey] };
}

/** Corpo do 404 de toda URL desconhecida sob {BASE_PATH}/api. */
export const NAO_ENCONTRADO_API = { erro: 'nao_encontrado', mensagem: 'Recurso não encontrado.' } as const;

export interface Dependencias {
  config: Config;
  banco: Banco;
  redis: Redis;
  sessoes: ArmazemSessoes;
  // Meu espaço e Assistente (etapa 8): início
  /**
   * Destino da API de IA do Assistente. Ausente em produção: vale o endpoint
   * fixo (nucleo/assistente/cliente.ts, DMS7). Só o código dos testes o
   * preenche, com o servidor falso local — nunca por variável de ambiente.
   */
  ia?: DestinoIa;
  // Meu espaço e Assistente (etapa 8): fim
}

export type Auditar = (
  acao: string,
  entidade?: string | null,
  entidadeId?: string | number | null,
  detalhes?: RegistroAuditoria['detalhes'],
) => Promise<void>;

/** O que o contexto autenticado garante em toda requisição que passou pelos hooks. */
export interface ContextoAutenticado {
  idSessao: string;
  sessao: DadosSessao;
  usuario: LinhaUsuario;
  permissoes: Permissoes;
  auditar: Auditar;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Permissão exigida (contexto autenticado). Lista = basta UMA delas; `{ todas }` = todas. */
    perm?: PermRota;
    /**
     * A recusa do CSRF desta rota grava a auditoria `csrf_rejected`
     * (entidade `request`, detalhes = o caminho e a query pedidos, módulo da
     * rota), como o manRejectInvalidCsrf do PHP da Manutenção
     * (docs/porte-manutencao.md MA11, XM2).
     */
    auditarRecusaDeCsrf?: boolean;
    /** Rota sem login (contextos público, estático e sem rastro). */
    public?: boolean;
    /** Liberada mesmo com troca de senha obrigatória pendente. */
    liberadaNaTrocaDeSenha?: boolean;
    /**
     * Módulo dono da rota (preenchido pelo registro de módulos; vai para
     * audit_log.module). 'admin' = rotas do núcleo da Administração (o
     * cadastro de layouts), que o PHP audita com o módulo 'admin'.
     */
    modulo?: Slug | 'admin';
    /**
     * Rota de módulo do app (preenchido pelo registro de módulos): módulo
     * desativado → 404 ANTES da sessão e da permissão, como o index.php
     * (fid-07). As rotas do núcleo com permissão de módulo (/layouts) não o
     * têm: valem mesmo com o módulo desativado (R89).
     */
    moduloAtivoExigido?: Slug;
    /** Texto da recusa por falta de permissão, quando a regra do PHP tem um próprio. */
    mensagemPermissao?: string;
    /**
     * web-02: rota que o navegador abre direto (o "Baixar" é um link). Sem
     * sessão, a NAVEGAÇÃO (Sec-Fetch-Mode: navigate) recebe 303 para a
     * entrada do app com a volta que esta função der (um caminho do app), em
     * vez do JSON do 401 na aba; o fetch da tela continua recebendo o 401.
     * `consulta` é a query do pedido como veio ("?a=1&b=2", ou ''), para a
     * página que depende dela voltar ao mesmo endereço depois do login, como
     * o intended_url do PHP (fid2-01 da Manutenção).
     */
    voltaSemSessao?: (params: unknown, consulta: string) => string;
    /**
     * A rota lê a sessão sem renovar o prazo de inatividade (XN3 de
     * docs/porte-nucleo.md): o sino e a contagem, que a tela pede sozinha de
     * tempos em tempos, não mantêm viva a sessão de uma aba esquecida.
     */
    naoRenovaSessao?: boolean;
  }

  interface FastifyInstance {
    deps: Dependencias;
    /** Gerador de PDF do processo (Chromium sob demanda, fila limitada). */
    motorPdf: MotorPdf;
    /** Cache de sanitizados, vagas e tetos por pessoa das páginas pesadas de documento. */
    cargaDocumentos: CargaDeDocumentos;
  }

  interface FastifyRequest {
    /** Presente só no contexto autenticado. Use autenticado(req). */
    contextoAutenticado: ContextoAutenticado | null;
    /**
     * Por que a sessão não vale (contexto autenticado): guardado pelo hook
     * que a lê e respondido (401) só depois da conferência do módulo
     * desativado, na ordem do index.php (fid-07).
     */
    falhaDeSessao: { erro: string; mensagem: string } | null;
  }
}
