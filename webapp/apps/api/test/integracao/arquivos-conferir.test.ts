/**
 * A conferência dos arquivos referenciados (etapa 11, webapp/docs/virada.md
 * V12; dist/arquivos-conferir.js): num banco só do teste e em pastas
 * temporárias, um arquivo faltando e um órfão por raiz aparecem nas
 * contagens; a saída não tem nome de arquivo nem caminho; nada é gravado
 * (nem no disco, nem no banco).
 *
 * Dados fictícios (nomes de arquivo inventados; nenhuma pessoa).
 */
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TABELAS_DO_SCHEMA } from '@unificar/db';
import {
  COLUNAS_DE_ARQUIVO,
  conferirArquivos,
  linhasDaConferencia,
  principal,
} from '../../src/arquivosConferir';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { BANCO_TESTE, bancoDaCopia, nomeDaCopia } from '../apoio/nucleo';

const SOQUETE = process.env.DB_SOCKET ?? '/run/mysqld/mysqld.sock';
const BANCO = nomeDaCopia(`arq_${randomBytes(3).toString('hex')}`);
const hex = () => randomBytes(16).toString('hex');

let amb: AmbienteTeste;
let raiz = '';
let uploads = '';
let storage = '';
const nomes: string[] = [];

/** Lista (caminho relativo, tamanho, mtime) de tudo sob a raiz: o "antes" e o "depois". */
function retrato(dir: string): string[] {
  const r: string[] = [];
  const andar = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const c = join(d, e.name);
      if (e.isDirectory()) andar(c);
      else {
        const s = statSync(c);
        r.push(`${c.slice(dir.length)}|${s.size}|${s.mtimeMs}`);
      }
    }
  };
  andar(dir);
  return r.sort();
}

function arquivo(caminho: string): void {
  mkdirSync(join(caminho, '..'), { recursive: true });
  writeFileSync(caminho, 'conteúdo fictício');
}

beforeAll(async () => {
  amb = await montarAmbiente();
  const db = amb.deps.banco.pool;
  await db.query(`DROP DATABASE IF EXISTS \`${BANCO}\``);
  await db.query(`CREATE DATABASE \`${BANCO}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  for (const t of new Set([...COLUNAS_DE_ARQUIVO.map((c) => c.tabela), 'doc_documents']))
    await db.query(`CREATE TABLE \`${BANCO}\`.\`${t}\` LIKE \`${BANCO_TESTE}\`.\`${t}\``);
  raiz = mkdtempSync(join(tmpdir(), 'arq-conferir-'));
  uploads = join(raiz, 'uploads');
  storage = join(raiz, 'storage');

  // Documentos: um existe, um falta (unidade 3); um órfão.
  const docOk = `doc_${hex()}.pdf`;
  const docFalta = `doc_${hex()}.pdf`;
  const docOrfao = `doc_${hex()}.pdf`;
  arquivo(join(uploads, 'documentos', 'hospital_3', docOk));
  arquivo(join(uploads, 'documentos', 'hospital_3', docOrfao));
  // Chat: um anexo existe, um falta; um órfão em uploads/chat/attachments.
  const chatOk = `${hex()}.png`;
  const chatOrfao = `${hex()}.png`;
  arquivo(join(uploads, 'chat', 'attachments', chatOk));
  arquivo(join(uploads, 'chat', 'attachments', chatOrfao));
  // RH: um documento na raiz privada existe, uma foto pública falta; um órfão na privada.
  const rhOk = `${hex()}_1.pdf`;
  const rhOrfao = `${hex()}_2.pdf`;
  arquivo(join(storage, 'uploads', 'rh', 'documents', rhOk));
  arquivo(join(storage, 'uploads', 'rh', 'documents', rhOrfao));
  // Manutenção: a foto da OS na privada existe; um órfão na pública.
  const manOk = `${hex()}.jpg`;
  arquivo(join(storage, 'uploads', 'manutencao', 'os_photos', manOk));
  arquivo(join(uploads, 'manutencao', 'os_photos', `${hex()}.jpg`));
  // Layout: o logotipo existe, o fundo falta; um órfão em uploads/layouts.
  const logo = `${hex()}.png`;
  arquivo(join(uploads, 'layouts', logo));
  arquivo(join(uploads, 'layouts', `${hex()}.png`));
  nomes.push(docOk, docFalta, docOrfao, chatOk, chatOrfao, rhOk, rhOrfao, manOk, logo);

  const b = bancoDaCopia(BANCO);
  // Sem o modo estrito: as linhas fictícias só preenchem a coluna do arquivo.
  const p = await b.pool.getConnection();
  try {
    await p.query("SET SESSION sql_mode = ''");
    await p.query('INSERT INTO doc_documents (id, hospital_id, file_path) VALUES (1, 3, ?), (2, 3, ?)', [
      docOk,
      docFalta,
    ]);
    await p.query('INSERT INTO chat_message_attachments (message_id, file_path) VALUES (1, ?), (2, ?)', [
      `uploads/chat/attachments/${chatOk}`,
      `uploads/chat/attachments/${hex()}.png`,
    ]);
    await p.query('INSERT INTO rh_employees (id, photo) VALUES (1, ?)', [`uploads/photos/${hex()}_3.jpg`]);
    await p.query('INSERT INTO rh_employee_documents (employee_id, file_path) VALUES (1, ?)', [
      `storage/uploads/documents/${rhOk}`,
    ]);
    await p.query('INSERT INTO man_service_orders (photo_path) VALUES (?)', [`os_photos/${manOk}`]);
    await p.query('INSERT INTO intra_layouts (logo_path, background_path) VALUES (?, ?)', [
      `uploads/layouts/${logo}`,
      `uploads/layouts/${hex()}.png`,
    ]);
    // Token fora do formato: contado à parte, nunca seguido.
    await p.query(`INSERT INTO chat_custom_emojis (image_path) VALUES ('../../etc/passwd')`);
  } finally {
    p.release();
    await b.encerrar();
  }
}, 120_000);

afterAll(async () => {
  if (raiz) {
    chmodSync(raiz, 0o755);
    rmSync(raiz, { recursive: true, force: true });
  }
  await amb?.deps.banco.pool.query(`DROP DATABASE IF EXISTS \`${BANCO}\``);
  await amb?.encerrar();
});

describe('arquivos-conferir (V12)', () => {
  it('toda coluna do catálogo existe no schema Drizzle (menos as chaves brand.* de settings)', () => {
    const colunas = new Map(
      TABELAS_DO_SCHEMA.map((t) => [
        getTableConfig(t).name,
        new Set(getTableConfig(t).columns.map((c) => c.name)),
      ]),
    );
    for (const c of COLUNAS_DE_ARQUIVO) {
      if (c.tabela === 'settings') continue;
      expect(colunas.get(c.tabela)?.has(c.coluna), `${c.tabela}.${c.coluna}`).toBe(true);
    }
  });

  it('o faltando e o órfão de cada raiz aparecem; a saída só tem tabela, coluna, pasta e contagens; nada é gravado', async () => {
    const antes = retrato(raiz);
    // Pastas só leitura (para quem não é root) e banco em transação só leitura no comando.
    chmodSync(raiz, 0o555);
    const saida: string[] = [];
    const codigo = await principal([], (l) => saida.push(l), {
      DB_SOCKET: SOQUETE,
      DB_NAME: BANCO,
      MIGRACOES_DB_USER: process.env.DB_USER ?? 'root',
      MIGRACOES_DB_PASSWORD: process.env.DB_PASSWORD ?? '',
      UPLOADS_DIR: uploads,
      STORAGE_DIR: storage,
    });
    chmodSync(raiz, 0o755);
    expect(codigo).toBe(0);
    expect(retrato(raiz)).toEqual(antes);
    const texto = saida.join('\n');
    expect(texto).toContain('  doc_documents.file_path: 1 / 1');
    expect(texto).toContain('  chat_message_attachments.file_path: 1 / 1');
    expect(texto).toContain('  chat_custom_emojis.image_path: 0 / 0 (1 fora do formato)');
    expect(texto).toContain('  rh_employee_documents.file_path: 1 / 0');
    expect(texto).toContain('  rh_employees.photo: 0 / 1');
    expect(texto).toContain('  man_service_orders.photo_path: 1 / 0');
    expect(texto).toContain('  intra_layouts.logo_path: 1 / 0');
    expect(texto).toContain('  intra_layouts.background_path: 0 / 1');
    expect(texto).toContain('  uploads/documentos: 2 / 1');
    expect(texto).toContain('  uploads/chat/attachments: 2 / 1');
    expect(texto).toContain('  storage/uploads/rh: 2 / 1');
    expect(texto).toContain('  uploads/manutencao: 1 / 1');
    expect(texto).toContain('  storage/uploads/manutencao: 1 / 0');
    expect(texto).toContain('  uploads/layouts: 2 / 1');
    // nunca um nome de arquivo nem um caminho
    for (const n of nomes) expect(texto).not.toContain(n);
    expect(texto).not.toContain(raiz);
    expect(texto).not.toContain('passwd');
    // o banco não mudou: as mesmas linhas
    const b = bancoDaCopia(BANCO);
    try {
      const [[l]] = (await b.pool.query('SELECT COUNT(*) AS n FROM doc_documents')) as unknown as [
        [{ n: number }],
      ];
      expect(Number(l.n)).toBe(2);
    } finally {
      await b.encerrar();
    }
  });

  it('tabela que não existe no banco sai como "não existe", sem derrubar a conferência', async () => {
    const b = bancoDaCopia(BANCO);
    try {
      await b.pool.query('DROP TABLE man_inspection_executions');
      const c = await conferirArquivos(b.pool, { uploads, storage });
      expect(c.colunas.find((x) => x.tabela === 'man_inspection_executions')?.ausente).toBe(true);
      expect(linhasDaConferencia(c)).toContain(
        '  man_inspection_executions.photo_path: (não existe neste banco)',
      );
    } finally {
      await b.encerrar();
    }
  });
});
