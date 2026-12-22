/**
 * A rotina chat-retencao pelo comando das tarefas (docs/porte-chat.md §3.6,
 * §7.2): registrada pelo `jobs` do defineModule, só com cron.executor =
 * node, presa à trava do MariaDB, registro e journal só com contagens; o
 * --simular só conta.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '@unificar/db';
import { Nucleo } from '@unificar/shared';
import { MODULOS } from '../../src/modulos';
import { executarTarefa, listarTarefas, pegarTrava, soltarTrava } from '../../src/nucleo/tarefas/executor';
import { configDeTeste } from '../apoio/ambiente';
import { CHAVES_MEMBRO, criarCanal, criarMensagem, limparChat, pessoaDoChat } from '../apoio/chat';
import { limparFixtures } from '../apoio/fixtures';
import { definirSettings, rodarComandoDasTarefas } from '../apoio/nucleo';

const P = 'chat10t_';
const MARCA = 'TEXTO-SIGILOSO-RETENCAO';
let banco: Banco;
let uploads: string;
let autor = 0;

beforeAll(async () => {
  banco = criarBanco({
    ...(process.env.DB_HOST
      ? { host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 3306) }
      : { socketPath: process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock' }),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'unificar_webapp_test',
  });
  uploads = mkdtempSync(join(tmpdir(), 'chat10-retencao-'));
  await limparChat(banco.db, P);
  await limparFixtures(banco.db, P);
  autor = await pessoaDoChat(banco.db, P, 'autor', CHAVES_MEMBRO, {
    nomeCompleto: 'Autor Retencao Ficticio',
  });
});

afterAll(async () => {
  await limparChat(banco.db, P);
  await limparFixtures(banco.db, P);
  await banco.db.execute(
    sql`DELETE FROM settings WHERE setting_key IN ('cron.executor', ${Nucleo.chaveExecucao('chat-retencao')})`,
  );
  await banco.encerrar();
  rmSync(uploads, { recursive: true, force: true });
});

async function anexo(mensagem: number, nome: string): Promise<string> {
  const token = `uploads/chat/attachments/${nome}`;
  mkdirSync(join(uploads, 'chat', 'attachments'), { recursive: true });
  writeFileSync(join(uploads, token.slice('uploads/'.length)), 'x');
  await banco.db
    .execute(sql`INSERT INTO chat_message_attachments (message_id, user_id, original_name, file_path, file_type, file_size)
    VALUES (${mensagem}, ${autor}, 'a.txt', ${token}, 'text/plain', 1)`);
  return join(uploads, token.slice('uploads/'.length));
}

describe('chat-retencao pelo comando', () => {
  it('está no registro das tarefas, com a agenda proposta', () => {
    expect(listarTarefas(MODULOS)).toContainEqual(
      expect.objectContaining({ nome: 'chat-retencao', agenda: '*-*-* 03:40' }),
    );
  });

  it('executor php: nada a fazer; trava ocupada: nada a fazer', async () => {
    await definirSettings(banco.db, { 'cron.executor': 'php' });
    const php = await rodarComandoDasTarefas(
      ['chat-retencao'],
      process.env.DB_NAME ?? 'unificar_webapp_test',
    );
    expect(php.codigo).toBe(0);
    expect(php.saida).toContain('executor é o PHP (cron.executor); nada a fazer');
    await definirSettings(banco.db, { 'cron.executor': 'node' });
    const trava = await pegarTrava(banco, 'chat-retencao');
    try {
      const linhas: string[] = [];
      const codigo = await executarTarefa('chat-retencao', {
        banco,
        config: configDeTeste({ UPLOADS_DIR: uploads }),
        modulos: MODULOS,
        simular: false,
        saida: (l) => linhas.push(l),
      });
      expect(codigo).toBe(0);
      expect(linhas.join('\n')).toMatch(/já há uma execução de chat-retencao em andamento/);
    } finally {
      await soltarTrava(trava!, 'chat-retencao');
    }
  });

  it('simular só conta; executar apaga o que passou do prazo e os anexos; registro só com números', async () => {
    await definirSettings(banco.db, { 'cron.executor': 'node' });
    const canal = await criarCanal(banco.db, {
      nome: `${P}retido`,
      retencao: 7,
      membros: [[autor, 'member']],
    });
    const sem = await criarCanal(banco.db, { nome: `${P}eterno`, membros: [[autor, 'member']] });
    const velha = await criarMensagem(banco.db, {
      canal,
      autor,
      conteudo: `${MARCA} velha`,
      idadeSegundos: 10 * 86400,
    });
    const nova = await criarMensagem(banco.db, { canal, autor, conteudo: 'nova', idadeSegundos: 3600 });
    const eterna = await criarMensagem(banco.db, {
      canal: sem,
      autor,
      conteudo: 'eterna',
      idadeSegundos: 400 * 86400,
    });
    const excluida = await criarMensagem(banco.db, { canal: sem, autor, conteudo: `${MARCA} excluída` });
    await banco.db.execute(sql`UPDATE chat_messages SET deleted_at = NOW() WHERE id = ${excluida}`);
    const arqVelha = await anexo(velha, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.txt');
    const arqExcluida = await anexo(excluida, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.txt');

    const extra = { UPLOADS_DIR: uploads };
    const simulado = await rodarComandoDasTarefas(
      ['chat-retencao', '--simular'],
      process.env.DB_NAME ?? 'unificar_webapp_test',
      extra,
    );
    expect(simulado.codigo).toBe(0);
    expect(existsSync(arqVelha)).toBe(true);
    const r = await rodarComandoDasTarefas(
      ['chat-retencao'],
      process.env.DB_NAME ?? 'unificar_webapp_test',
      extra,
    );
    expect(r.codigo).toBe(0);
    const ids = (
      (await banco.db.execute(
        sql`SELECT id FROM chat_messages WHERE channel_id IN (${canal}, ${sem}) ORDER BY id`,
      )) as unknown as [{ id: number }[]]
    )[0].map((l) => Number(l.id));
    expect(ids).toEqual([nova, eterna, excluida]);
    expect(existsSync(arqVelha)).toBe(false);
    expect(existsSync(arqExcluida)).toBe(false);
    const [[limpa]] = (await banco.db.execute(
      sql`SELECT content FROM chat_messages WHERE id = ${excluida}`,
    )) as unknown as [{ content: string }[]];
    expect(limpa!.content).toBe('');
    const [[reg]] = (await banco.db.execute(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${Nucleo.chaveExecucao('chat-retencao')}`,
    )) as unknown as [{ v: string }[]];
    const registro = JSON.parse(reg!.v) as Nucleo.RegistroExecucao;
    expect(registro.situacao).toBe('ok');
    expect(registro.contagens).toMatchObject({ raizes: 1, anexos: 2 });
    for (const texto of [r.saida, simulado.saida, reg!.v]) {
      expect(texto).not.toContain(MARCA);
      expect(texto).not.toContain('Ficticio');
      expect(texto).not.toContain(P);
    }
  });
});
