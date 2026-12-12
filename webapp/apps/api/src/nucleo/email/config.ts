/**
 * Configuração efetiva do e-mail (NC17, NC18; N/MailConfig.php:30-205):
 * settings (`mail.<campo>`) por cima da camada "arquivo" — no PHP, o bloco
 * mail do config.php; no Node, as variáveis MAIL_* do webapp.env — por cima
 * dos padrões de fábrica. Três estados por chave em settings: ausente (ou
 * nula) herda; vazio é vazio deliberado; valor sobrescreve. MAIL_LOCK=1
 * ignora settings, como o mail.lock do arquivo.
 *
 * O nome do remetente cai, sem configuração, no nome da marca do PORTAL
 * (XN9: a fila não pertence a uma unidade). `fallback_mail` é lido e
 * ignorado: o Node não tem a função mail() (XN7).
 */
import { hostname } from 'node:os';
import type { Db } from '@unificar/db';
import { Nucleo, inteiroPhp } from '@unificar/shared';
import type { Config } from '../../config';
import { nomeDaMarca } from '../marca';
import { lerConfiguracoes } from '../settings';
import { limpar } from './enderecos';
import { revelarSegredo, segredoIlegivel } from './segredo';

const E = Nucleo.EMAIL_DERIVADOS;
type Campo = Nucleo.CampoConfigEmail;

/** A camada "arquivo" (MAIL_*); vazio = ausente. */
export function camadaDoArquivo(config: Config): {
  campos: Partial<Record<Campo, string>>;
  senha: string | undefined;
} {
  const v = (x: string | undefined) => (x === undefined || x === '' ? undefined : x);
  const ligado = v(config.MAIL_ENABLED);
  const campos: Partial<Record<Campo, string>> = {
    enabled: ligado === undefined ? undefined : ['1', 'true', 'sim'].includes(ligado) ? '1' : '0',
    host: v(config.MAIL_HOST),
    port: v(config.MAIL_PORT),
    encryption:
      config.MAIL_ENCRYPTION === undefined || config.MAIL_ENCRYPTION === ''
        ? undefined
        : config.MAIL_ENCRYPTION === 'nenhuma'
          ? ''
          : config.MAIL_ENCRYPTION,
    user: v(config.MAIL_USER),
    from: v(config.MAIL_FROM),
    from_name: v(config.MAIL_FROM_NAME),
    reply_to: v(config.MAIL_REPLY_TO),
    ehlo: v(config.MAIL_EHLO),
    timeout: v(config.MAIL_TIMEOUT),
  };
  for (const k of Object.keys(campos) as Campo[]) if (campos[k] === undefined) delete campos[k];
  return { campos, senha: v(config.MAIL_PASS) };
}

export interface ConfigEmail {
  /** O valor efetivo de cada campo (MailConfig::all()). */
  campos: Record<Campo, string>;
  /** MailConfig::password(): a senha já decifrada ('' sem senha ou ilegível). */
  senha: string;
  /** A senha guardada em settings não abre com o APP_KEY (a tela pede para digitá-la de novo). */
  senhaIlegivel: boolean;
  /** MailConfig::from(): o configurado, senão o do arquivo, senão nao-responda@localhost. */
  remetente: string;
  /** MailConfig::fromName(): o configurado, senão o nome da marca do portal. */
  nomeRemetente: string;
  travada: boolean;
}

/** Lê a configuração efetiva (uma consulta em settings e uma na marca, se precisar). */
export async function configDoEmail(db: Db, config: Config): Promise<ConfigEmail> {
  const travada = config.MAIL_LOCK;
  const arquivo = camadaDoArquivo(config);
  const chaves = [...Nucleo.CAMPOS_CONFIG_EMAIL.map((c) => `mail.${c}`), 'mail.pass'];
  const salvos = travada ? new Map<string, string>() : await lerConfiguracoes(db, chaves);

  const campos = {} as Record<Campo, string>;
  for (const c of Nucleo.CAMPOS_CONFIG_EMAIL) {
    campos[c] = salvos.get(`mail.${c}`) ?? arquivo.campos[c] ?? Nucleo.PADROES_CONFIG_EMAIL[c];
  }
  const senhaGuardada = salvos.get('mail.pass');
  const senha =
    senhaGuardada !== undefined
      ? senhaGuardada === ''
        ? ''
        : revelarSegredo(senhaGuardada, config.APP_KEY)
      : (arquivo.senha ?? '');
  const remetente = campos.from !== '' ? campos.from : (arquivo.campos.from ?? E.remetentePadrao);
  const nomeRemetente =
    campos.from_name !== '' ? campos.from_name : await nomeDaMarca(db, config.APP_NAME, null);
  return {
    campos,
    senha,
    senhaIlegivel: senhaGuardada !== undefined && segredoIlegivel(senhaGuardada, config.APP_KEY),
    remetente,
    nomeRemetente,
    travada,
  };
}

/** MailConfig::port(): fora de 1..65535 vale 587. */
export function portaDoEmail(campos: Record<Campo, string>): number {
  const p = inteiroPhp(campos.port);
  return p > 0 && p < 65536 ? p : E.portaPadrao;
}

/** MailConfig::timeout(): preso em 3..60 (0 ou texto = 15). */
export function tempoLimiteDoEmail(cru: string | number): number {
  const t = typeof cru === 'number' ? Math.trunc(cru) : inteiroPhp(cru);
  return Math.max(E.tempoLimiteMin, Math.min(E.tempoLimiteMax, t || E.tempoLimitePadrao));
}

/** MailConfig::ehlo(): o configurado, senão o nome da máquina se tiver ponto, senão localhost.localdomain. */
export function ehloDoEmail(campos: Record<Campo, string>): string {
  if (campos.ehlo !== '') return campos.ehlo;
  const h = hostname();
  return h !== '' && h.includes('.') ? h : E.ehloPadrao;
}

/**
 * A configuração do envio (Mailer::effectiveConfig): a efetiva, com as
 * trocas que a tela de teste manda (valores ainda não gravados, limpos), e o
 * remetente e o nome derivados quando vazios.
 */
export function configDoEnvio(
  efetiva: ConfigEmail,
  trocas: Partial<Record<Campo, string>> = {},
): Record<Campo, string> {
  const cfg = { ...efetiva.campos };
  for (const [k, v] of Object.entries(trocas)) {
    if ((Nucleo.CAMPOS_CONFIG_EMAIL as string[]).includes(k)) cfg[k as Campo] = limpar(String(v));
  }
  if (cfg.from === '') cfg.from = efetiva.remetente;
  if (cfg.from_name === '') cfg.from_name = efetiva.nomeRemetente;
  return cfg;
}
