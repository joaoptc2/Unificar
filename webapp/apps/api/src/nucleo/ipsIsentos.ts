/**
 * Lista de IPs/redes isentos do teto de falhas por IP do login
 * (LOGIN_IP_EXEMPT, o security.login_ip_exempt do PHP). Sem dependências além
 * de node:net: a configuração usa para validar na partida.
 */
import { BlockList, isIP } from 'node:net';

/** O intervalo dos IPv4 mapeados em IPv6 (::ffff:0:0/96). */
const MAPEADOS = new BlockList();
MAPEADOS.addSubnet('::ffff:0:0', 96, 'ipv6');

/** "::ffff:a.b.c.d" vira "a.b.c.d", como RateLimit::ipBinario do PHP. */
function semPrefixoMapeado(endereco: string): string {
  return /^::ffff:/i.test(endereco) && endereco.includes('.') ? endereco.slice(7) : endereco;
}

/**
 * IPs e redes isentos, separados por família, como o PHP compara: um IPv4 só
 * casa com item IPv4, um IPv6 só com item IPv6 (RateLimit::ipNaRede compara
 * os endereços binários só quando têm o mesmo tamanho).
 *
 * Uma BlockList só, com as duas famílias, não serve: o Node confere um IPv4
 * também contra as regras IPv6, pelo endereço mapeado (::ffff:a.b.c.d). Com
 * isso "::/0", "::/64", "0::/16" — qualquer "::/N" com N até 80, que contém
 * ::ffff:0:0/96 inteiro — isentavam TODOS os IPv4 no app novo e nenhum no
 * PHP (achado da revisão de 08/12/2026, resto do L3).
 */
export class IpsIsentos {
  private readonly v4 = new BlockList();
  private readonly v6 = new BlockList();

  adicionar(endereco: string, versao: 4 | 6, bits?: number): void {
    const lista = versao === 4 ? this.v4 : this.v6;
    const tipo = versao === 4 ? 'ipv4' : 'ipv6';
    if (bits === undefined) lista.addAddress(endereco, tipo);
    else lista.addSubnet(endereco, bits, tipo);
  }

  /** O IP do cliente está isento? "::ffff:a.b.c.d" é o IPv4 a.b.c.d. */
  isento(ip: string): boolean {
    const endereco = semPrefixoMapeado(ip.trim());
    const versao = isIP(endereco);
    if (versao === 4) return this.v4.check(endereco, 'ipv4');
    if (versao === 6) return this.v6.check(endereco, 'ipv6');
    return false;
  }
}

/**
 * Lê LOGIN_IP_EXEMPT ("203.0.113.10, 198.51.100.0/24, 2001:db8::/32"): IPs
 * ou redes CIDR, IPv4 ou IPv6. Item inválido lança erro — a configuração
 * recusa subir (o PHP, sem validação na partida, ignora o item).
 *
 * IPv4 mapeado em IPv6, como o PHP (RateLimit::ipBinario): a forma
 * "::ffff:a.b.c.d[/NN]" é lida como o IPv4 a.b.c.d, com o prefixo de 0 a 32
 * ("::ffff:10.9.9.0/24" = 10.9.9.0/24; "/120" é recusado). Lida como rede
 * IPv6, "::ffff:10.9.9.0/24" cobriria TODOS os IPv4 (os 24 primeiros bits do
 * endereço mapeado são zero). Outra grafia do intervalo ::ffff:0:0/96
 * ("0:0:0:0:0:ffff:…", "::ffff:a09:900") é recusada: no PHP ela nunca casa.
 */
export function listaDeIpsIsentos(texto: string): IpsIsentos {
  const lista = new IpsIsentos();
  for (const bruto of texto.split(',')) {
    const item = bruto.trim();
    if (item === '') continue;
    const partes = item.split('/');
    const endereco = semPrefixoMapeado(partes[0] ?? '');
    const bits = partes[1];
    let versao = partes.length > 2 ? 0 : isIP(endereco);
    if (versao === 6 && MAPEADOS.check(endereco, 'ipv6')) versao = 0;
    if (versao !== 4 && versao !== 6) throw new Error(`IP inválido em LOGIN_IP_EXEMPT: ${item}`);
    if (bits === undefined) {
      lista.adicionar(endereco, versao);
      continue;
    }
    const n = /^\d{1,3}$/.test(bits) ? Number(bits) : -1;
    if (n < 0 || n > (versao === 4 ? 32 : 128)) throw new Error(`rede inválida em LOGIN_IP_EXEMPT: ${item}`);
    lista.adicionar(endereco, versao, n);
  }
  return lista;
}
