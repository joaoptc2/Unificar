/**
 * Rotina `manutencao-rotina`, passos 0 a 4 e a auditoria (M/cron/run.php;
 * M/pages/notifications.php:61-84; docs/porte-manutencao.md MA218-MA225).
 * Os textos são gravados no banco: exatos, como o PHP grava.
 */
import { z } from 'zod';

const Contagem = z.number().int().nonnegative();

/** Contagens do registro da tarefa (MA223): só números, nomes fixos. */
export const ContagensRotinaManutencao = z
  .object({
    atrasos: Contagem,
    os: Contagem,
    calibracoes: Contagem,
    estoque: Contagem,
    notificacoesApagadas: Contagem,
    codigos: Contagem,
    restam: Contagem,
    /**
     * seg2-01/carga2-04: os passos que deram erro nesta rodada (só os nomes
     * fixos); com algum, a rodada sai como falha (código 1) para o OnFailure.
     */
    comErro: z
      .array(
        z.enum(['atrasos', 'preventivas', 'calibracao', 'estoque', 'notificacoes', 'codigos', 'auditoria']),
      )
      .optional(),
  })
  .strict();
export type ContagensRotinaManutencao = z.infer<typeof ContagensRotinaManutencao>;

const LINK = 'index.php?m=manutencao';

/** Títulos, mensagens e links que a rotina grava (exatos; o corte da U6 vem depois, no `caberNoAviso`). */
export const TEXTOS_ROTINA_MANUTENCAO = {
  /** Passo 0 (DM101; o texto do GET de M/pages/notifications.php:70-71). */
  atraso: {
    tipo: 'warning',
    titulo: 'Manutenção Atrasada',
    mensagem: (plano: string, equipamento: string | null) =>
      `Manutenção "${plano}" do equipamento "${equipamento ?? ''}" está atrasada.`,
    link: (planoId: number) => `${LINK}&page=maintenance&id=${planoId}`,
    permissao: 'maintenance.edit',
  },
  /** Passo 1 (M/cron/run.php:162-181). */
  preventiva: {
    tipo: 'maintenance_due',
    tituloOs: (plano: string) => `[Preventiva] ${plano}`,
    descricaoOs: (descricao: string | null, planoId: number) =>
      `${descricao ?? ''}\nGerado automaticamente pelo plano de manutenção #${planoId}`,
    titulo: (plano: string) => `Preventiva gerada: ${plano}`,
    mensagem: (numero: string, equipamento: string | null) =>
      `OS ${numero} criada automaticamente para o equipamento "${equipamento ?? '—'}".`,
    link: (osId: number) => `${LINK}&page=service-orders&action=edit&id=${osId}`,
    permissao: 'service_orders.edit',
  },
  /** Passo 2 (M/cron/run.php:223-258). */
  calibracao: {
    vencida: {
      tipo: 'calibration_overdue',
      titulo: (equipamento: string) => `Calibração VENCIDA: ${equipamento}`,
      mensagem: (equipamento: string, dias: number) =>
        `O equipamento "${equipamento}" está com calibração vencida há ${Math.abs(dias)} dia(s).`,
      link: `${LINK}&page=calibration&status=overdue`,
    },
    urgente: {
      tipo: 'calibration_urgent',
      titulo: (equipamento: string) => `Calibração urgente: ${equipamento}`,
      mensagem: (dias: number) => `Vence em ${dias} dia(s). Programe a calibração imediatamente.`,
      link: `${LINK}&page=calibration&status=due_soon`,
    },
    aVencer: {
      tipo: 'calibration_due_soon',
      titulo: (equipamento: string) => `Calibração a vencer: ${equipamento}`,
      mensagem: (dias: number) => `Vence em ${dias} dia(s).`,
      link: `${LINK}&page=calibration&status=due_soon`,
    },
    /** Título acima de 190 caracteres (antes do corte): o link ganha o equipamento (U6, M/cron/run.php:217-221). */
    linkComEquipamento: (link: string, equipamentoId: number) => `${link}&equipment_id=${equipamentoId}`,
    permissao: 'calibration.edit',
  },
  /** Passo 3 (M/cron/run.php:276-285). */
  estoque: {
    tipo: 'stock_low',
    titulo: (peca: string) => `Estoque baixo: ${peca}`,
    mensagem: (quantidade: number, minimo: number) => `Quantidade atual: ${quantidade} / mínimo: ${minimo}.`,
    link: (pecaId: number) => `${LINK}&page=stock&action=edit&id=${pecaId}`,
    permissao: 'stock.edit',
  },
  /** Auditoria da rodada (M/cron/run.php:341). */
  auditoria: (os: number, calib: number, estoque: number, codigos: number) =>
    `os=${os} calib=${calib} stock=${estoque} codes=${codigos}`,
} as const;

/** O maior id de plano (INT): o sufixo da descrição da OS nunca passa disto. */
const MAIOR_ID_DE_PLANO = 4_294_967_295;

/**
 * seg2-01: bytes UTF-8 do maior sufixo que a rotina acrescenta à descrição
 * do plano na OS ("\nGerado automaticamente pelo plano de manutenção #<id>").
 */
export const BYTES_SUFIXO_DESCRICAO_OS = new TextEncoder().encode(
  TEXTOS_ROTINA_MANUTENCAO.preventiva.descricaoOs('', MAIOR_ID_DE_PLANO),
).length;

/**
 * seg2-01 (XM127): a descrição do plano cabe na OS que a rotina gera — a
 * coluna TEXT de 65 535 bytes menos o maior sufixo. Acima disso, o INSERT da
 * OS falhava com "Data too long" em toda rodada.
 */
export const DESCRICAO_PLANO_BYTES_MAX = 65_535 - BYTES_SUFIXO_DESCRICAO_OS;
