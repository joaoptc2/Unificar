/**
 * Lista de IPs/redes isentos do teto de falhas por IP do login
 * (LOGIN_IP_EXEMPT, o security.login_ip_exempt do PHP). Sem dependências além
 * de node:net: a configuração usa para validar na partida.
 */
import { BlockList, isIP } from 'node:net';

/**
 * Lê LOGIN_IP_EXEMPT ("203.0.113.10, 198.51.100.0/24, 2001:db8::/32"): IPs
 * ou redes CIDR, IPv4 ou IPv6. Item inválido lança erro — a configuração
 * recusa subir (o PHP, sem validação na partida, ignora o item).
 */
export function listaDeIpsIsentos(texto: string): BlockList {
  const lista = new BlockList();
  for (const bruto of texto.split(',')) {
    const item = bruto.trim();
    if (item === '') continue;
    const partes = item.split('/');
    const [endereco = '', bits] = partes;
    const versao = partes.length > 2 ? 0 : isIP(endereco);
    if (versao === 0) throw new Error(`IP inválido em LOGIN_IP_EXEMPT: ${item}`);
    const tipo = versao === 4 ? 'ipv4' : 'ipv6';
    if (bits === undefined) {
      lista.addAddress(endereco, tipo);
      continue;
    }
    const n = /^\d{1,3}$/.test(bits) ? Number(bits) : -1;
    if (n < 0 || n > (versao === 4 ? 32 : 128)) throw new Error(`rede inválida em LOGIN_IP_EXEMPT: ${item}`);
    lista.addSubnet(endereco, n, tipo);
  }
  return lista;
}
