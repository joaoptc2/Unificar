import { describe, expect, it } from 'vitest';
import { ipDoCliente, jsonComoPhp } from '../../src/nucleo/auditoria';

describe('jsonComoPhp (json_encode com JSON_UNESCAPED_UNICODE)', () => {
  it('escapa a barra e os separadores de linha como o PHP, e mantém acentos', () => {
    expect(jsonComoPhp({ title: 'Ação/2026', v: 3 })).toBe('{"title":"Ação\\/2026","v":3}');
    expect(jsonComoPhp(['a' + String.fromCharCode(0x2028) + 'b'])).toBe('["a\\u2028b"]');
  });
});

describe('ipDoCliente', () => {
  it('desfaz IPv4 mapeado em IPv6, como o PHP-FPM o recebe do Nginx', () => {
    expect(ipDoCliente('::ffff:10.0.0.5')).toBe('10.0.0.5');
    expect(ipDoCliente('2804:14c::1')).toBe('2804:14c::1');
    expect(ipDoCliente('127.0.0.1')).toBe('127.0.0.1');
  });
});
