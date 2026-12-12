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

export type PermRota = PermKey | readonly PermKey[] | typeof QUALQUER_USUARIO | typeof ADMIN_GLOBAL;

/** Corpo do 404 de toda URL desconhecida sob {BASE_PATH}/api. */
export const NAO_ENCONTRADO_API = { erro: 'nao_encontrado', mensagem: 'Recurso não encontrado.' } as const;

export interface Dependencias {
  config: Config;
  banco: Banco;
  redis: Redis;
  sessoes: ArmazemSessoes;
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
    /** Permissão exigida (contexto autenticado). Lista = basta UMA delas. */
    perm?: PermRota;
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
     */
    voltaSemSessao?: (params: unknown) => string;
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
