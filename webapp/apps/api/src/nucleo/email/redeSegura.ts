/**
 * Trava contra apontar o SMTP ou o IMAP para um endereço interno
 * (docs/porte-administracao.md AD87, XA17): a regra do Meu espaço do PHP
 * (modules/meu/lib.php:409-461) — o servidor tem de resolver SÓ para
 * endereços públicos; um único IP interno reprova; nome que não resolve
 * reprova. Vale ao gravar a configuração e a cada conexão, conectando no IP
 * conferido (sem uma segunda resolução que um DNS malicioso trocaria).
 *
 * Exceção declarada no servidor: EMAIL_REDES_PERMITIDAS (o relay interno do
 * hospital por IP, comum; N/MailDiagnostics.php:57-60). Loopback,
 * link-local (inclusive 169.254.169.254), multicast e reservados nunca,
 * mesmo listados.
 *
 * A trava está ligada sempre em produção; fora dela segue
 * EMAIL_TRAVA_REDE (os testes usam o SMTP de teste em 127.0.0.1).
 */
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { Administracao } from '@unificar/shared';
import type { Config } from '../../config';
import { listaDeIpsIsentos, type IpsIsentos } from '../ipsIsentos';

/** Nunca aceitos, nem pela exceção (loopback, link-local, não roteáveis, multicast, documentação). */
const NUNCA = new BlockList();
for (const [rede, bits] of [
  ['0.0.0.0', 8],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  NUNCA.addSubnet(rede, bits, 'ipv4');
}
for (const [rede, bits] of [
  ['::', 128],
  ['::1', 128],
  ['fe80::', 10],
  ['ff00::', 8],
  ['2001:db8::', 32],
  ['64:ff9b::', 96],
] as const) {
  NUNCA.addSubnet(rede, bits, 'ipv6');
}

/** Internos (privados e CGNAT): só com a exceção do servidor. */
const INTERNOS = new BlockList();
for (const [rede, bits] of [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['100.64.0.0', 10],
] as const) {
  INTERNOS.addSubnet(rede, bits, 'ipv4');
}
INTERNOS.addSubnet('fc00::', 7, 'ipv6');

function tipo(ip: string): 'ipv4' | 'ipv6' {
  return isIP(ip) === 6 ? 'ipv6' : 'ipv4';
}

/** "::ffff:a.b.c.d" é o IPv4 a.b.c.d. */
function semMapeado(ip: string): string {
  return /^::ffff:/i.test(ip) && ip.includes('.') ? ip.slice(7) : ip;
}

/** O IP pode ser destino? Público sempre; interno só dentro da exceção; os de NUNCA, nunca. */
export function ipPermitido(ipCru: string, excecao: IpsIsentos | null): boolean {
  const ip = semMapeado(ipCru);
  if (isIP(ip) === 0) return false;
  if (NUNCA.check(ip, tipo(ip))) return false;
  if (INTERNOS.check(ip, tipo(ip))) return excecao !== null && excecao.isento(ip);
  return true;
}

export class DestinoRecusado extends Error {
  constructor(readonly motivo: 'interno' | 'dns') {
    super(Administracao.MENSAGENS_ADMINISTRACAO.enderecoInterno);
    this.name = 'DestinoRecusado';
  }
}

export type ConferirDestino = (host: string) => Promise<string>;

/**
 * O conferidor da configuração: devolve o IP em que conectar, ou lança
 * DestinoRecusado. Com a trava desligada (só fora de produção), null: a
 * conexão resolve o nome como sempre.
 */
export function conferidorDeDestino(
  config: Pick<Config, 'NODE_ENV' | 'EMAIL_REDES_PERMITIDAS' | 'EMAIL_TRAVA_REDE'>,
): ConferirDestino | null {
  const ligada = config.NODE_ENV === 'production' || config.EMAIL_TRAVA_REDE;
  if (!ligada) return null;
  const excecao =
    config.EMAIL_REDES_PERMITIDAS.trim() === '' ? null : listaDeIpsIsentos(config.EMAIL_REDES_PERMITIDAS);
  return async (hostCru: string) => {
    const host = hostCru.replace(/^\[(.*)\]$/, '$1');
    let ips: string[];
    if (isIP(host) !== 0) {
      ips = [host];
    } else {
      try {
        ips = (await lookup(host, { all: true, verbatim: true })).map((r) => r.address);
      } catch {
        throw new DestinoRecusado('dns');
      }
    }
    if (ips.length === 0) throw new DestinoRecusado('dns');
    // Um único IP interno reprova o nome inteiro (modules/meu/lib.php:440-455).
    for (const ip of ips) if (!ipPermitido(ip, excecao)) throw new DestinoRecusado('interno');
    // O primeiro IPv4, como o gethostbyname do PHP; senão o primeiro.
    return ips.find((ip) => isIP(semMapeado(ip)) === 4) ?? ips[0]!;
  };
}
