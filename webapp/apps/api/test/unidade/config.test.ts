import { describe, expect, it } from 'vitest';
import { carregarConfig } from '../../src/config';

const base = {
  APP_URL: 'http://localhost:5173',
  DB_USER: 'u',
  DB_NAME: 'unificar',
  SESSION_SECRET: 'x'.repeat(40),
};

describe('carregarConfig', () => {
  it('aplica os padrões do PHP', () => {
    const c = carregarConfig(base);
    expect(c.SESSION_IDLE_SECONDS).toBe(28800);
    expect(c.LOGIN_MAX_ATTEMPTS).toBe(5);
    expect(c.LOGIN_LOCKOUT_MIN).toBe(15);
    // security.login_max_attempts_ip / login_ip_exempt do PHP (L3/L8, etapa 1)
    expect(c.LOGIN_MAX_ATTEMPTS_IP).toBe(100);
    expect(c.LOGIN_IP_EXEMPT).toBe('');
    expect(c.BASE_PATH).toBe('/app');
    expect(c.nomeCookieSessao).toBe('unificar_sessao');
    expect(c.cookieSeguro).toBe(false);
  });

  it('em https usa cookie Secure com prefixo __Host-', () => {
    const c = carregarConfig({ ...base, APP_URL: 'https://portal.exemplo.org' });
    expect(c.cookieSeguro).toBe(true);
    expect(c.nomeCookieSessao).toBe('__Host-unificar_sessao');
    expect(c.origem).toBe('https://portal.exemplo.org');
  });

  it('recusa subir com configuração perigosa', () => {
    expect(() => carregarConfig({ ...base, SESSION_SECRET: 'curto' })).toThrow(/SESSION_SECRET/);
    expect(() => carregarConfig({ ...base, NODE_ENV: 'production' })).toThrow(/https/);
    expect(() => carregarConfig({ ...base, BASE_PATH: 'app/' })).toThrow(/BASE_PATH/);
    expect(() => carregarConfig({ ...base, MOODLE_ENABLED: '1' })).toThrow(/MOODLE_URL/);
    expect(() => carregarConfig({ ...base, LOGIN_IP_EXEMPT: '10.0.0.0/8, lixo' })).toThrow(/LOGIN_IP_EXEMPT/);
    expect(() => carregarConfig({ ...base, LOGIN_MAX_ATTEMPTS_IP: '0' })).toThrow(/LOGIN_MAX_ATTEMPTS_IP/);
    expect(
      carregarConfig({ ...base, LOGIN_IP_EXEMPT: '203.0.113.10, 198.51.100.0/24, 2001:db8::/32' })
        .LOGIN_IP_EXEMPT,
    ).toBe('203.0.113.10, 198.51.100.0/24, 2001:db8::/32');
    expect(() => carregarConfig({ ...base, SESSION_MAX_SECONDS: '60' })).toThrow(/teto/);
    // o sandbox do Chromium do PDF nunca é desligado em produção (docs/piloto-intranet.md, §5.3)
    expect(() =>
      carregarConfig({
        ...base,
        NODE_ENV: 'production',
        APP_URL: 'https://portal.exemplo.org',
        PDF_SEM_SANDBOX: '1',
      }),
    ).toThrow(/sandbox/);
    const { DB_NAME: _, ...semBanco } = base;
    expect(() => carregarConfig(semBanco)).toThrow(/DB_NAME/);
  });
});
