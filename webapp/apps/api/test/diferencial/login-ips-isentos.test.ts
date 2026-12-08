/**
 * Lista de IPs isentos do teto de falhas por IP do login (L3): o mesmo valor
 * em security.login_ip_exempt (PHP, Core\RateLimit::ipNaRede) e em
 * LOGIN_IP_EXEMPT (app novo, listaDeIpsIsentos) isenta os MESMOS IPs.
 *
 * O app novo valida a lista na partida: item que o PHP ignora (nunca casa)
 * faz a configuração recusar subir — nos dois casos, nenhum IP fica isento
 * por causa dele. O caso que motivou o teste: "::ffff:10.9.9.0/120" era
 * aceito como rede IPv6 só no app novo, e "::ffff:10.9.9.0/24" isentava ali
 * todos os IPv4. O resto do mesmo defeito (revisão de 08/12/2026): "::/0",
 * "::/64", "0::/16" — toda rede "::/N" com N até 80 contém ::ffff:0:0/96, e a
 * BlockList única do Node conferia os IPv4 contra ela pelo endereço mapeado.
 */
import { describe, expect, it } from 'vitest';
import { listaDeIpsIsentos } from '../../src/nucleo/ipsIsentos';
import { consultarPhp } from '../apoio/php';

const REDES = [
  '10.9.9.0/24',
  '10.9.9.7',
  '0.0.0.0/0',
  '::ffff:10.9.9.0/24',
  '::FFFF:10.9.9.0/30',
  '::ffff:10.9.9.7',
  '::ffff:10.9.9.0/120',
  '::ffff:10.9.9.0/33',
  '0:0:0:0:0:ffff:10.9.9.0/120',
  '::ffff:a09:900/120',
  '::ffff:0:10.9.9.0',
  '2001:db8::/32',
  '2001:db8::1',
  '2001:db8::/129',
  '10.9.9.0/abc',
  'nao-e-ip',
  '::/0',
  '::/64',
  '0::/16',
  '::/80',
  '::/81',
  '::/96',
  '::1',
];
const IPS = [
  '10.9.9.3',
  '10.9.9.7',
  '10.9.10.1',
  '200.1.2.3',
  '::ffff:10.9.9.3',
  '::ffff:200.1.2.3',
  '2001:db8::1',
  '2001:db9::1',
  '::1',
  '::a09:903',
  '203.0.113.7',
];

function ts(rede: string, ip: string): boolean | 'recusa' {
  let lista;
  try {
    lista = listaDeIpsIsentos(rede);
  } catch {
    return 'recusa';
  }
  return lista.isento(ip);
}

describe('LOGIN_IP_EXEMPT × security.login_ip_exempt', () => {
  it('cada item isenta os mesmos IPs no PHP e no app novo (o que o app recusa, o PHP ignora)', () => {
    const pares = REDES.flatMap((rede) => IPS.map((ip) => ({ rede, ip })));
    const php = consultarPhp<boolean>(pares.map((p) => ({ tipo: 'ipNaRede', ...p })));
    const divergencias = pares
      .map((p, i) => ({ ...p, php: php[i], ts: ts(p.rede, p.ip) }))
      .filter((r) => (r.ts === 'recusa' ? r.php !== false : r.ts !== r.php));
    expect(divergencias).toEqual([]);
  });

  it('IPv4 mapeado: "::ffff:a.b.c.d/NN" é o IPv4 com prefixo de 0 a 32', () => {
    expect(ts('::ffff:10.9.9.0/24', '10.9.9.3')).toBe(true);
    expect(ts('::ffff:10.9.9.0/24', '200.1.2.3')).toBe(false);
    expect(ts('::ffff:10.9.9.0/120', '10.9.9.3')).toBe('recusa');
    expect(ts('::ffff:a09:900/120', '10.9.9.3')).toBe('recusa');
  });

  it('"::/0", "::/64" e "0::/16" isentam IPv6, nunca IPv4 (como no PHP)', () => {
    for (const rede of ['::/0', '::/64', '0::/16', '::/80']) {
      expect([rede, ts(rede, '203.0.113.7'), ts(rede, '10.9.9.3'), ts(rede, '::ffff:10.9.9.3')]).toEqual([
        rede,
        false,
        false,
        false,
      ]);
    }
    expect(ts('::/0', '2001:db8::1')).toBe(true);
    expect(ts('::/64', '::1')).toBe(true);
  });
});
