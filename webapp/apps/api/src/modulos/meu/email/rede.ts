/**
 * Saída de rede da caixa de e-mail pessoal (docs/porte-meu-espaco.md MS87,
 * MS89, MS92; DMS3; XMS8). Qualquer host público, com a trava de SSRF:
 * todos os IPs que o nome resolve têm de ser públicos — ao salvar E ao
 * conectar —, e a conexão vai ao IP conferido (com o nome no SNI e na
 * conferência do certificado), sem uma segunda resolução que o DNS possa
 * trocar no meio. Sem a exceção `EMAIL_REDES_PERMITIDAS` do e-mail do
 * hospital: o host aqui vem da pessoa. Só as portas da lista configurada.
 *
 * Os testes trocam o resolvedor e o endereço de conexão (um servidor falso
 * em 127.0.0.1) — nunca a conferência.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Config } from '../../../config';
import { ipPermitido } from '../../../nucleo/email/redeSegura';

export interface RedeEmailPessoal {
  /** Os IPs do nome (todos: A e AAAA). */
  resolver(host: string): Promise<string[]>;
  /** Para onde conectar de fato, dado o IP conferido (produção: o próprio IP). */
  enderecoDeConexao(ip: string): string;
  /** Só nos testes: a autoridade do certificado do servidor falso. */
  ca?: string | Buffer;
  portasImap: readonly number[];
  portasSmtp: readonly number[];
}

export class HostRecusado extends Error {
  constructor() {
    super('host recusado');
    this.name = 'HostRecusado';
  }
}

const NOME_PLAUSIVEL = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;

function portas(lista: string): number[] {
  return lista
    .split(',')
    .map((p) => Number(p.trim()))
    .filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535);
}

export function redePadrao(
  config: Pick<Config, 'MEU_EMAIL_PORTAS_IMAP' | 'MEU_EMAIL_PORTAS_SMTP'>,
): RedeEmailPessoal {
  return {
    resolver: async (host) => (await lookup(host, { all: true, verbatim: true })).map((r) => r.address),
    enderecoDeConexao: (ip) => ip,
    portasImap: portas(config.MEU_EMAIL_PORTAS_IMAP),
    portasSmtp: portas(config.MEU_EMAIL_PORTAS_SMTP),
  };
}

/**
 * meu_email_host_publico (lib.php:419-460), sem exceção de rede interna:
 * vazio ou acima de 253 → recusa; IP literal confere o próprio IP; nome fora
 * do formato plausível → recusa; não resolveu → recusa; um único IP não
 * público → recusa. Devolve o IP onde conectar (o primeiro IPv4, senão o
 * primeiro), já conferido.
 */
export async function conferirHostPessoal(rede: RedeEmailPessoal, hostCru: string): Promise<string> {
  const host = hostCru.trim();
  if (host === '' || host.length > 253) throw new HostRecusado();
  if (isIP(host) !== 0) {
    if (!ipPermitido(host, null)) throw new HostRecusado();
    return host;
  }
  if (!NOME_PLAUSIVEL.test(host)) throw new HostRecusado();
  let ips: string[];
  try {
    ips = await rede.resolver(host);
  } catch {
    throw new HostRecusado();
  }
  if (ips.length === 0) throw new HostRecusado();
  for (const ip of ips) if (!ipPermitido(ip, null)) throw new HostRecusado();
  return ips.find((ip) => isIP(ip) === 4) ?? ips[0]!;
}
