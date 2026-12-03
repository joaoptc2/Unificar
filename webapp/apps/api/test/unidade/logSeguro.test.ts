import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import { caminhoSemQuery, serializadoresDeLog, serializarErro } from '../../src/nucleo/logSeguro';

describe('serializarErro (log sem os dados da consulta)', () => {
  it('DrizzleQueryError: some a linha "params", ficam o SQL com marcadores e o código da causa', () => {
    const causa = Object.assign(new Error("Duplicate entry '12345678900' for key 'uq_users_username'"), {
      code: 'ER_DUP_ENTRY',
      errno: 1062,
      sqlState: '23000',
      sqlMessage: "Duplicate entry '12345678900' for key 'uq_users_username'",
      sql: "INSERT INTO users (username) VALUES ('12345678900')",
    });
    const erro = new DrizzleQueryError(
      'insert into `users` (`username`, `email`) values (?, ?)',
      ['12345678900', 'maria@hospital.org'],
      causa,
    );
    const s = serializarErro(erro);
    const texto = JSON.stringify(s);
    expect(texto).not.toContain('12345678900');
    expect(texto).not.toContain('maria@hospital.org');
    expect(texto).not.toContain('params');
    expect(s.type).toBe('DrizzleQueryError');
    expect(s.query).toBe('insert into `users` (`username`, `email`) values (?, ?)');
    expect(s.cause).toMatchObject({ code: 'ER_DUP_ENTRY', errno: 1062, sqlState: '23000' });
    expect(s.cause!.message).toBe("Duplicate entry '?' for key '?'");
  });

  it('erro comum mantém a mensagem e o stack', () => {
    const s = serializarErro(new TypeError('x is not a function'));
    expect(s).toMatchObject({ type: 'TypeError', message: 'x is not a function' });
    expect(s.stack).toContain('x is not a function');
  });

  it('valor lançado que não é Error não vai para o log', () => {
    expect(serializarErro('senha=123')).toEqual({
      type: 'string',
      message: '(valor lançado que não é Error)',
      stack: '',
    });
  });
});

describe('req no log', () => {
  it('só o caminho, sem a query string', () => {
    expect(caminhoSemQuery('/app/api/x?busca=Jo%C3%A3o')).toBe('/app/api/x');
    expect(serializadoresDeLog.req({ method: 'GET', url: '/a?cpf=1', ip: '10.0.0.1' })).toEqual({
      method: 'GET',
      url: '/a',
      remoteAddress: '10.0.0.1',
    });
  });
});
