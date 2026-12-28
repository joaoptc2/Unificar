/**
 * Administração > Configurações (docs/porte-administracao.md AD57–AD64;
 * XA15, XA16): o cartão Geral, a limpeza automática e os cartões de status do
 * e-mail (pela configuração efetiva, PDA14) e do Moodle (o token nunca sai).
 * HTTPS e HSTS saem da tela: quem manda é o Nginx; as chaves security.* ficam
 * intocadas em settings (CHAVES_HTTPS_INTOCADAS): não atrapalham e o R2 até
 * D+1 restaura o retrato de qualquer forma; podem sair por migração
 * versionada depois de D+1 (virada.md DV36).
 */
import type { Db } from '@unificar/db';
import { Administracao, Nucleo } from '@unificar/shared';
import type { Config } from '../config';
import { configDoEmail, portaDoEmail } from '../nucleo/email/config';
import { intervalosDoSino } from '../nucleo/notificacoes';
import { gravarConfiguracao, lerConfiguracoes } from '../nucleo/settings';

const A = Administracao;

export async function lerConfiguracoesDaTela(db: Db, config: Config): Promise<Administracao.Configuracoes> {
  const chaves = [
    'org_name',
    'default_hospital_id',
    'cleanup.enabled',
    'cleanup.last_run_at',
    'cleanup.last_run_count',
    ...Nucleo.NOMES_ALVOS_LIMPEZA.map((a) => Nucleo.chavePrazo(a)),
  ];
  const s = await lerConfiguracoes(db, chaves);
  const sino = await intervalosDoSino(db);
  const email = await configDoEmail(db, config);
  const prazos: Record<string, number> = {};
  for (const alvo of Nucleo.NOMES_ALVOS_LIMPEZA) {
    prazos[alvo] = Nucleo.prazoDoAlvo(alvo, s.get(Nucleo.chavePrazo(alvo)));
  }
  const ultima = s.get('cleanup.last_run_at');
  const contagem = s.get('cleanup.last_run_count');
  const unidade = Number.parseInt(s.get('default_hospital_id') ?? '1', 10);
  return {
    geral: {
      // Settings::get('org_name', app.name): ausente cai no APP_NAME; vazio é vazio.
      nomeOrganizacao: s.get('org_name') ?? config.APP_NAME,
      unidadePadrao: Number.isFinite(unidade) && unidade > 0 ? unidade : 1,
      sinoAtivo: sino.ativo,
      sinoOculto: sino.oculto,
    },
    limpeza: {
      ligada: Nucleo.limpezaLigada(s.get('cleanup.enabled')),
      ultimaExecucao: ultima && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(ultima) ? ultima : null,
      ultimaContagem: contagem !== undefined && /^\d+$/.test(contagem) ? Number(contagem) : null,
      prazos,
    },
    email: {
      ligado: email.campos.enabled === '1',
      host: email.campos.host,
      porta: portaDoEmail(email.campos),
      remetente: email.remetente,
    },
    moodle: {
      ligado: config.MOODLE_ENABLED,
      url: config.MOODLE_URL,
      servico: config.MOODLE_SERVICE,
      tokenConfigurado: config.MOODLE_ADMIN_TOKEN !== '',
    },
  };
}

/**
 * Grava um conjunto de chaves e devolve as que mudaram de verdade (para a
 * auditoria só com nomes de chave, XA15).
 */
export async function gravarChaves(
  db: Db,
  tabela: string,
  valores: Record<string, string>,
): Promise<string[]> {
  const antes = await lerConfiguracoes(db, Object.keys(valores));
  const mudaram: string[] = [];
  for (const [k, v] of Object.entries(valores)) {
    if (antes.get(k) !== v) mudaram.push(k);
    await gravarConfiguracao(db, k, v, tabela);
  }
  return mudaram;
}

/** "Salvar" do Geral (C/admin.php:1161-1192, sem HTTPS/HSTS). */
export function chavesDoGeral(entrada: Administracao.GravacaoGeral): Record<string, string> {
  return A.normalizarGeral(A.GravacaoGeral.parse(entrada));
}

/** "Salvar prazos" (C/admin.php:1496-1503, Cleanup::save). */
export function chavesDaLimpeza(entrada: Administracao.GravacaoLimpeza): Record<string, string> {
  return A.normalizarLimpeza(A.GravacaoLimpeza.parse(entrada));
}
