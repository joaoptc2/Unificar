import { describe, expect, it } from 'vitest';
import { normalizarLogin, pareceCpf, trimPhp } from '../src/login';

describe('normalizarLogin (espelho de Auth.php:28-37)', () => {
  it('reduz CPF pontuado aos dígitos', () => {
    expect(normalizarLogin('123.456.789-09')).toBe('12345678909');
  });

  it('aceita as pontuações parciais que a regex do PHP aceita', () => {
    expect(normalizarLogin('123456789-09')).toBe('12345678909');
    expect(normalizarLogin('123.456789-09')).toBe('12345678909');
    expect(normalizarLogin('12345678909')).toBe('12345678909');
  });

  it('não mexe no que não tem cara de CPF', () => {
    expect(normalizarLogin('123.456.789/09')).toBe('123.456.789/09');
    expect(normalizarLogin('1234567890')).toBe('1234567890');
    expect(normalizarLogin('123..456.789-09')).toBe('123..456.789-09');
    expect(normalizarLogin('Admin')).toBe('Admin');
    expect(normalizarLogin('maria@hospital.org')).toBe('maria@hospital.org');
  });

  it('apara como o trim() do PHP, antes de testar o CPF', () => {
    expect(normalizarLogin('  123.456.789-09\n')).toBe('12345678909');
    expect(normalizarLogin('\t admin \0')).toBe('admin');
  });

  it('não apara NBSP nem outros espaços Unicode (o trim do PHP também não)', () => {
    expect(trimPhp(' admin ')).toBe(' admin ');
    expect(pareceCpf(' 12345678909')).toBe(false);
  });

  it('só considera dígitos ASCII', () => {
    expect(pareceCpf('１２３４５６７８９０９')).toBe(false);
  });
});
