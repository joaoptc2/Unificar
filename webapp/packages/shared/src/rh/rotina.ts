/**
 * Contrato da rotina do RH (`rh-rotina`, RHA102-RHA107 de docs/porte-rh.md).
 * A parte (a) traz só o passo da limpeza (cron/cleanup.php); as partes (b) e
 * (c) acrescentam os passos ANTES dele, na ordem do cron do PHP
 * (check_birthdays → check_expirations → check_vaccines → cleanup). O
 * registro de cada passo leva só contagens (LGPD).
 */
import { z } from 'zod';

/** Ordem dos passos do cron do PHP (module.php:418-428); a parte (a) roda só 'limpeza'. */
export const PASSOS_ROTINA_RH = ['aniversarios', 'vencimentos', 'vacinas', 'limpeza'] as const;
export type PassoRotinaRh = (typeof PASSOS_ROTINA_RH)[number];

/**
 * Resultado do passo de limpeza: só números e o motivo da suspensão dos
 * órfãos (sem nome de arquivo). Pasta que não EXISTE é pulada como no glob do
 * PHP (nada apagado nela); só a falha ao ler as referências suspende.
 *
 * Etapa 6a (Deploy): pasta que existe mas não se lê (EACCES: ainda é do
 * usuário do PHP, antes do modo "sem PHP" do permissoes.sh) e arquivo que
 * não sai (EACCES, EPERM, EROFS: sem o complemento da unit) deixam de ser
 * silêncio — o PHP calava (`glob` vazio, `@unlink`), e a rotina diria "0
 * removidos" sem ter limpado nada. Contados aqui; a tarefa sai com erro.
 */
export const RelatorioLimpezaRh = z.object({
  notificacoesApagadas: z.number().int().nonnegative(),
  marcasDeVencimentoZeradas: z.number().int().nonnegative(),
  envioPublicoApagados: z.number().int().nonnegative(),
  orfaosRemovidos: z.number().int().nonnegative(),
  orfaosNaDuvida: z.number().int().nonnegative(),
  orfaosSuspensa: z.enum(['leitura_do_banco']).nullable(),
  /** Pastas de órfãos que existem mas não se leram (dono ou permissão). */
  orfaosPastasSemAcesso: z.number().int().nonnegative(),
  /** Órfãos que deviam sair e não saíram (dono da pasta ou disco somente leitura). */
  orfaosNaoApagados: z.number().int().nonnegative(),
  cacheExpiradoApagado: z.number().int().nonnegative(),
});
export type RelatorioLimpezaRh = z.infer<typeof RelatorioLimpezaRh>;

/** Nome do arquivo que a limpeza de órfãos considera (U3): 32 hex, _, dígitos, extensão. */
export const NOME_DE_ENVIO_RH = /^[0-9a-f]{32}_\d+\.[a-z0-9]+$/;

/** Arquivos com menos de 24 h não são apagados (cron/cleanup.php:79). */
export const SEGUNDOS_PROTECAO_ORFAO = 86_400;

/** Pastas varridas pela limpeza de órfãos, nas duas raízes (privada primeiro). */
export const PASTAS_DE_ORFAOS = ['documents', 'certificates', 'resumes'] as const;

/** Envios do formulário público guardados por 30 dias (cron/cleanup.php:134). */
export const DIAS_ENVIO_PUBLICO = 30;

/**
 * As 11 colunas de arquivo do RH (Upload::COLUNAS_DE_ARQUIVO, H/Upload.php:
 * 50-62): a limpeza de órfãos considera referenciado o nome final de TODAS
 * (U3) — a mesma pasta documents/ guarda documentos, anexos de vencimento,
 * certificados de treinamento e anexos de advertência.
 */
export const COLUNAS_DE_ARQUIVO_RH = [
  ['rh_employee_documents', 'file_path'],
  ['rh_expirations', 'file_path'],
  ['rh_training_records', 'certificate_path'],
  ['rh_warnings', 'file_path'],
  ['rh_medical_certificates', 'file_path'],
  ['rh_candidates', 'resume_path'],
  ['rh_employee_vaccines', 'file_path'],
  ['rh_announcements', 'attachment_path'],
  ['rh_announcements', 'image_path'],
  ['rh_rewards', 'image_path'],
  ['rh_employees', 'photo'],
] as const;
