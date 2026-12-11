import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import {
  caminhoSemQuery,
  serializadoresDeLog,
  serializarErro,
  TETO_MENSAGEM_NO_LOG,
  TETO_STACK_NO_LOG,
} from '../../src/nucleo/logSeguro';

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

  // seg2-01: o Array.toString dos params não tem aspas, e um valor com quebra
  // de linha espalhava o resto (observações, HTML do editor, CPF) pelas
  // linhas seguintes da mensagem e do stack — só a 1ª linha sumia.
  it('DrizzleQueryError com parâmetro de várias linhas e HTML do editor: nada dos valores na mensagem, no stack nem na causa', () => {
    const causa = Object.assign(new Error('Lock wait timeout exceeded; try restarting transaction'), {
      code: 'ER_LOCK_WAIT_TIMEOUT',
      errno: 1205,
      sqlState: 'HY000',
      sqlMessage: 'Lock wait timeout exceeded; try restarting transaction',
    });
    const erro = new DrizzleQueryError(
      'update `doc_documents` set `observations` = ?, `content_html` = ? where `id` = ?',
      [
        'Linha 1\nPaciente Ficticio 05, CPF 000.000.005-15\nfim',
        '<p>Paciente Ficticio 05 caiu</p>\n<p>leito 3</p>',
        9,
      ],
      causa,
    );
    const s = serializarErro(erro);
    const texto = JSON.stringify(s);
    for (const vazado of ['Paciente', '000.000.005-15', 'fim', '<p>', 'leito', 'Linha 1', 'params']) {
      expect(texto, vazado).not.toContain(vazado);
    }
    expect(s.message).toBe(
      'Failed query: update `doc_documents` set `observations` = ?, `content_html` = ? where `id` = ?',
    );
    // O stack: cabeçalho refeito com a mensagem limpa e só as linhas de pilha.
    const [cabecalho, ...frames] = s.stack.split('\n');
    expect(cabecalho).toBe(`DrizzleQueryError: ${s.message}`);
    expect(frames.length).toBeGreaterThan(0);
    for (const f of frames) expect(f).toMatch(/^\s+at /);
    expect(s.cause).toMatchObject({ code: 'ER_LOCK_WAIT_TIMEOUT', errno: 1205 });
    expect(s.cause!.message).toBe('Lock wait timeout exceeded; try restarting transaction');
  });

  it('erro do banco (mysql2) com mensagem de várias linhas: só a 1ª linha, sem literais, e o stack só com a pilha', () => {
    const erro = Object.assign(
      new Error("Duplicate entry 'a' for key 'x'\nPaciente Ficticio 07, CPF 000.000.007-07"),
      {
        code: 'ER_DUP_ENTRY',
        errno: 1062,
        sqlState: '23000',
      },
    );
    const s = serializarErro(erro);
    expect(s.message).toBe("Duplicate entry '?' for key '?'");
    expect(JSON.stringify(s)).not.toContain('Paciente');
    expect(JSON.stringify(s)).not.toContain('000.000.007-07');
    expect(s.stack.split('\n')[0]).toBe("Error: Duplicate entry '?' for key '?'");
  });

  it('mensagem e stack enormes são cortados num tamanho fixo', () => {
    const s = serializarErro(new Error('x'.repeat(50_000)));
    expect(s.message.length).toBeLessThanOrEqual(TETO_MENSAGEM_NO_LOG + 20);
    expect(s.stack.length).toBeLessThanOrEqual(TETO_STACK_NO_LOG + 20);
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
