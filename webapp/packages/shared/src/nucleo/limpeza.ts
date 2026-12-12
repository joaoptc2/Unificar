/**
 * Alvos, prazos e resultado da limpeza (NC39–NC45 de docs/porte-nucleo.md,
 * N/Cleanup.php). A tarefa `limpeza` e a tela de Configurações (etapa 3)
 * leem daqui; os textos são cópia exata do PHP.
 */
import { z } from 'zod';
import { inteiroPhp } from '../intranet/comum';
import { DataHoraBanco } from './comum';

export interface AlvoLimpeza {
  rotulo: string;
  /** Prazo padrão em dias (0 = nunca). */
  padrao: number;
  /** Piso: um prazo menor que este vira este. */
  piso: number;
  /** Texto de ajuda da tela. */
  detalhe: string;
}

/** Na ordem em que rodam (N/Cleanup.php:32-87). */
export const ALVOS_LIMPEZA = {
  audit: {
    rotulo: 'Registros de auditoria',
    padrao: 365,
    piso: 90,
    detalhe: 'Quem fez o quê no portal. A acreditação costuma pedir pelo menos um ano.',
  },
  notifications: {
    rotulo: 'Notificações já lidas',
    padrao: 90,
    piso: 7,
    detalhe: 'As NÃO lidas nunca são apagadas, por mais antigas que sejam.',
  },
  mail_queue: {
    rotulo: 'Fila de e-mail (enviados e descartados)',
    padrao: 60,
    piso: 7,
    detalhe: 'Mensagens pendentes ou retidas ficam até serem resolvidas.',
  },
  mail_tests: {
    rotulo: 'Histórico de testes de e-mail',
    padrao: 30,
    piso: 1,
    detalhe: 'Inclui a conversa com o servidor, que ocupa espaço.',
  },
  login_attempts: {
    rotulo: 'Tentativas de login',
    padrao: 30,
    piso: 7,
    detalhe: 'Usadas para bloquear força bruta; passado o prazo não têm mais uso.',
  },
  password_resets: {
    rotulo: 'Pedidos de redefinição de senha',
    padrao: 7,
    piso: 1,
    detalhe: 'Os links valem por 30 minutos; o registro só serve para conferência.',
  },
  doc_history: {
    rotulo: 'Histórico de modificações de documentos',
    padrao: 0,
    piso: 365,
    detalhe: 'Padrão: nunca apagar. É a prova de quem alterou o documento e quando.',
  },
  logs: {
    rotulo: 'Arquivos de log',
    padrao: 60,
    piso: 7,
    detalhe: 'Arquivos .log antigos da pasta logs/.',
  },
  backup_tmp: {
    rotulo: 'Arquivos temporários de backup',
    padrao: 2,
    piso: 1,
    detalhe: 'Restos de backups interrompidos. Só pacotes incompletos.',
  },
} as const satisfies Record<string, AlvoLimpeza>;

export type NomeAlvoLimpeza = keyof typeof ALVOS_LIMPEZA;
export const NOMES_ALVOS_LIMPEZA = Object.keys(ALVOS_LIMPEZA) as NomeAlvoLimpeza[];
export const NomeAlvoLimpeza = z.enum(NOMES_ALVOS_LIMPEZA as [NomeAlvoLimpeza, ...NomeAlvoLimpeza[]]);

/** Regras de execução (NC40, NC43). */
export const LIMPEZA = {
  /** Linhas por DELETE ... LIMIT. */
  lote: 2000,
  /** Teto de linhas apagadas por alvo e rodada. */
  tetoPorAlvo: 500_000,
  /** Maior prazo que a tela grava. */
  prazoMax: 3650,
} as const;

/** Chave de settings do prazo de um alvo. */
export const chavePrazo = (alvo: NomeAlvoLimpeza): string => `cleanup.${alvo}_days`;

/**
 * Prazo efetivo de um alvo (Cleanup::dias, N/Cleanup.php:92-104), a partir
 * do valor cru de settings (undefined = ausente ou nulo → padrão): (int) do
 * PHP; 0 ou menos = não limpar; senão no mínimo o piso.
 */
export function prazoDoAlvo(alvo: NomeAlvoLimpeza, cru: string | undefined): number {
  const def = ALVOS_LIMPEZA[alvo];
  const v = inteiroPhp(cru ?? String(def.padrao));
  return v <= 0 ? 0 : Math.max(def.piso, v);
}

/** O valor que a tela grava (Cleanup::save): 0, ou entre o piso e 3 650. */
export function prazoParaGravar(alvo: NomeAlvoLimpeza, cru: string): number {
  const v = inteiroPhp(cru);
  return v <= 0 ? 0 : Math.max(ALVOS_LIMPEZA[alvo].piso, Math.min(LIMPEZA.prazoMax, v));
}

/** cleanup.enabled: padrão "1"; só "1" liga (NC41). */
export function limpezaLigada(cru: string | undefined): boolean {
  return (cru ?? '1') === '1';
}

/**
 * Um alvo no resultado (NC42). `erro` é a mensagem para a tela de quem
 * executou; o registro de execução e o journal levam só o nome do alvo
 * (§3.5).
 */
export const ItemLimpeza = z.object({
  rotulo: z.string(),
  dias: z.number().int().nonnegative(),
  qtd: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  erro: z.string(),
  pulado: z.boolean(),
});
export type ItemLimpeza = z.infer<typeof ItemLimpeza>;

export const ResultadoLimpeza = z.object({
  total: z.number().int().nonnegative(),
  itens: z.partialRecord(NomeAlvoLimpeza, ItemLimpeza),
  simulado: z.boolean(),
  ms: z.number().nonnegative(),
});
export type ResultadoLimpeza = z.infer<typeof ResultadoLimpeza>;

/**
 * Comprovante do backup do dia (§4.2): o arquivo que o backup escreve ao
 * terminar bem. Só a hora de término e o id curto do snapshot.
 */
export const ComprovanteBackup = z.object({
  fim: DataHoraBanco,
  snapshot: z.string().regex(/^[0-9a-f]{8,64}$/),
});
export type ComprovanteBackup = z.infer<typeof ComprovanteBackup>;

/**
 * O comprovante vale para a limpeza de agora? Término no mesmo dia (texto do
 * banco, -03:00), não no futuro e há menos de 24 h. `agora` no mesmo formato.
 */
export function comprovanteValeHoje(fim: DataHoraBanco, agora: DataHoraBanco): boolean {
  if (fim.slice(0, 10) !== agora.slice(0, 10)) return false;
  return fim <= agora;
}
