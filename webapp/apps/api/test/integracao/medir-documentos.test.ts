/**
 * O script de medição dos Documentos (apps/api/scripts/medir-documentos.mjs)
 * de verdade, contra a API deste processo (porta aleatória) e o banco de
 * teste — docs/porte-documentos.md, §21:
 *  - v3-trava_deploy-01: a limpeza apaga só o que a execução criou (os ids e
 *    a marca dela); documentos de outros com "Medição-porte" no título, e os
 *    arquivos deles, ficam — também quando a execução falha antes de criar;
 *  - v3-trava_deploy-02: Ctrl+C no meio da medição limpa as contas, os
 *    documentos e a pasta temporária; contas medicao.N de antes param o
 *    script ANTES de medir (--remover-sobras as apaga); o hash de senha nunca
 *    aparece na saída;
 *  - v3-trava_deploy-03: com DB_NAME num banco e a API em outro, o script
 *    para antes de medir (o documento de conferência não aparece no banco);
 *  - v3-trava_deploy-04: os pedidos vão sem Origin (a APP_URL da API não é a
 *    origem do --url); --origem manda o que a pessoa disser;
 *  - §21.6, item 5: --remover-sobras sem a marca só LISTA as marcas e as
 *    contas que encontrou (nada apagado); --remover-sobras=<marca> apaga os
 *    documentos dessa marca e as contas do script — um documento de outra
 *    pessoa cujo título imite a marca ("Medição-porte deadbeef ...") fica.
 * Dados fictícios. A pasta de uploads é temporária (nunca <repositório>/uploads).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  criarDocumento,
  criarSetor,
  limparDocumentos,
  raizDeTeste,
  vincular,
  type RaizDeTeste,
} from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';

const P = 'tmedz_';
const SENHA = 'Senha@Forte1';
const SCRIPT = join(import.meta.dirname, '..', '..', 'scripts', 'medir-documentos.mjs');
const CHAVES = [
  'documents.view', 'documents.create', 'documents.edit', 'documents.delete', 'documents.export',
  'documents.approve', 'documents.acknowledge', 'sectors.view', 'categories.view',
]; // prettier-ignore

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let porta = 0;
let temporaria = '';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const BANCO_B = `${BANCO}_medirb`;

type Linha = Record<string, unknown>;
async function consultar<T = Linha>(q: ReturnType<typeof sql>): Promise<T[]> {
  return (await amb.deps.banco.db.execute(q))[0] as unknown as T[];
}

interface Execucao {
  codigo: number | null;
  sinal: NodeJS.Signals | null;
  saida: string;
  erro: string;
}

/**
 * Roda o script em outro processo, SEM bloquear este (a API que ele mede
 * responde daqui). `aoRodar` recebe o processo (para mandar um sinal).
 */
function rodar(
  args: string[],
  env: Record<string, string> = {},
  aoRodar?: (p: ReturnType<typeof spawn>) => void,
): Promise<Execucao> {
  return new Promise((ok, falha) => {
    const p = spawn(
      process.execPath,
      [
        SCRIPT,
        '--aplicar',
        '--url',
        `http://127.0.0.1:${porta}/app`,
        '--login',
        `${P}qualidade`,
        '--pid',
        String(process.pid),
        '--uploads',
        raiz.uploads,
        '--repeticoes',
        '1',
        ...args,
      ],
      {
        env: {
          PATH: process.env.PATH ?? '',
          TMPDIR: temporaria,
          DB_SOCKET: amb.deps.config.DB_SOCKET ?? '/run/mysqld/mysqld.sock',
          DB_USER: amb.deps.config.DB_USER,
          DB_PASSWORD: amb.deps.config.DB_PASSWORD ?? '',
          DB_NAME: BANCO,
          MEDIR_SENHA: SENHA,
          ...env,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let saida = '';
    let erro = '';
    p.stdout.on('data', (d: Buffer) => (saida += d.toString()));
    p.stderr.on('data', (d: Buffer) => (erro += d.toString()));
    p.on('error', falha);
    p.on('close', (codigo, sinal) => ok({ codigo, sinal, saida, erro }));
    aoRodar?.(p);
  });
}

async function controlados(): Promise<number> {
  const [l] = await consultar<{ n: number }>(
    sql`SELECT COUNT(*) AS n FROM doc_documents WHERE deleted_at IS NULL AND is_controlled = 1`,
  );
  return Number(l!.n);
}

/** Documentos com a marca de uma execução do script ("Medição-porte <8 hex> ..."). */
async function daMedicao(): Promise<{ id: number; title: string; deleted_at: unknown }[]> {
  const linhas = await consultar<{ id: number; title: string; deleted_at: unknown }>(
    sql`SELECT id, title, deleted_at FROM doc_documents WHERE title COLLATE utf8mb4_bin LIKE 'Medição-porte %'`,
  );
  return linhas.filter((d) => /^Medição-porte [0-9a-f]{8} /.test(d.title));
}

async function contasDeMedicao(): Promise<string[]> {
  return (
    await consultar<{ username: string }>(sql`SELECT username FROM users WHERE username LIKE 'medicao.%'`)
  )
    .map((u) => u.username)
    .filter((u) => /^medicao\.\d+$/.test(u));
}

const sobrasNaTemporaria = () => readdirSync(temporaria).filter((n) => n.startsWith('medir-documentos-'));

/** Documentos de terceiros com "Medição-porte" no título (sem a marca do script), com arquivo. */
const TERCEIROS = [
  'Medição-porte da UTI — relatório anual 2025',
  'MEDICAO-PORTE ata da comissão',
  'medição-Porte de equipamentos (planilha)',
];
const idsDosTerceiros: number[] = [];
const arquivosDosTerceiros: string[] = [];

async function apagarDaMedicao() {
  const ids = (await daMedicao()).map((d) => d.id);
  if (ids.length) {
    for (const t of ['doc_document_acknowledgments', 'doc_document_history', 'doc_document_versions']) {
      await amb.deps.banco.db.execute(sql`DELETE FROM ${sql.raw(t)} WHERE document_id IN ${ids}`);
    }
    await amb.deps.banco.db.execute(sql`DELETE FROM doc_documents WHERE id IN ${ids}`);
  }
  await amb.deps.banco.db.execute(
    sql`DELETE FROM users WHERE username REGEXP '^medicao[.][0-9]+$' AND email REGEXP '^medicao[.][0-9]+@(teste|exemplo)[.]invalid$'`,
  );
}

beforeAll(async () => {
  raiz = raizDeTeste();
  temporaria = mkdtempSync(join(tmpdir(), 'medir-teste-'));
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  await apagarDaMedicao();
  for (const t of TERCEIROS) {
    await db.execute(sql`DELETE FROM doc_documents WHERE title = ${t}`);
  }
  const hash = await gerarHashSenha(SENHA);
  const setor = await criarSetor(db, `${P}Qualidade`, { codigo: 'QMZ' });
  const eu = await criarUsuario(db, { username: `${P}qualidade`, hash, nome: 'Pessoa da medição' });
  await conceder(db, 'user', eu, 'documentos', CHAVES);
  await vincular(db, eu, setor);
  const pasta = join(raiz.uploads, 'documentos', 'hospital_1');
  mkdirSync(pasta, { recursive: true });
  for (const [i, titulo] of TERCEIROS.entries()) {
    const nome = `${P}terceiro_${i}.pdf`;
    writeFileSync(join(pasta, nome), '%PDF-1.4\n% documento de outra pessoa (fictício)\n%%EOF\n');
    arquivosDosTerceiros.push(join(pasta, nome));
    idsDosTerceiros.push(
      await criarDocumento(db, {
        titulo,
        setor,
        controlado: i !== 1,
        arquivo: {
          nome: 'terceiro.pdf',
          salvo: `documentos/hospital_1/${nome}`,
          tipo: 'pdf',
          mime: 'application/pdf',
          bytes: 60,
        },
      }),
    );
  }
  await amb.app.listen({ port: 0, host: '127.0.0.1' });
  porta = (amb.app.server.address() as AddressInfo).port;
}, 60_000);

beforeEach(async () => {
  await limparTentativas(amb.deps);
});

afterAll(async () => {
  const db = amb.deps.banco.db;
  await apagarDaMedicao();
  if (idsDosTerceiros.length) await db.execute(sql`DELETE FROM doc_documents WHERE id IN ${idsDosTerceiros}`);
  await db.execute(sql`DROP DATABASE IF EXISTS ${sql.raw(BANCO_B)}`);
  await limparDocumentos(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  raiz.apagar();
  rmSync(temporaria, { recursive: true, force: true });
}, 60_000);

/** Os terceiros continuam lá, com os arquivos. */
async function terceirosIntactos() {
  const vivos = await consultar<{ id: number }>(
    sql`SELECT id FROM doc_documents WHERE id IN ${idsDosTerceiros} AND deleted_at IS NULL`,
  );
  expect(vivos.map((d) => Number(d.id)).sort()).toEqual([...idsDosTerceiros].sort());
  for (const f of arquivosDosTerceiros) expect(existsSync(f), f).toBe(true);
}

describe('v3-trava_deploy-01: a limpeza apaga só o que a execução criou', () => {
  it('execução que falha no login (nada criado): nada apagado — os "Medição-porte" de outros e os arquivos ficam', async () => {
    const r = await rodar(['--etapas', 'lista'], { MEDIR_SENHA: 'senha-errada-ficticia' });
    expect(r.codigo, r.erro).toBe(1);
    expect(r.erro).toContain('401');
    await terceirosIntactos();
    expect(sobrasNaTemporaria()).toEqual([]);
  });

  it('medição que termina: apaga o que criou (conferência, POPs fictícios e o arquivo enviado) e só isso; sem Origin (v3-trava_deploy-04)', async () => {
    const antes = await controlados();
    const arquivosAntes = readdirSync(join(raiz.uploads, 'documentos', 'hospital_1')).sort();
    const r = await rodar(['--etapas', 'lista', '--documentos', String(antes + 3)]);
    // antes: o login ia com Origin http://127.0.0.1:<porta>, que não é a APP_URL → 403
    expect(r.codigo, r.erro).toBe(0);
    expect(r.saida).toContain('lista: primeira página');
    expect(r.saida).toContain(`"documentosControlados": ${antes + 3}`);
    await terceirosIntactos();
    expect(await daMedicao()).toEqual([]);
    expect(await controlados()).toBe(antes);
    expect(readdirSync(join(raiz.uploads, 'documentos', 'hospital_1')).sort()).toEqual(arquivosAntes);
    expect(sobrasNaTemporaria()).toEqual([]);
    expect(r.erro).toMatch(
      /Limpeza: 4 documento\(s\) e 0 conta\(s\) desta execução \(marca [0-9a-f]{8}\) apagados\./,
    );
    // a marca sai no começo da execução (é o que --remover-sobras=<marca> pede depois de um kill -9)
    const marca = /Marca desta execução: ([0-9a-f]{8})/.exec(r.saida)?.[1];
    expect(marca, r.saida).toBeDefined();
    expect(r.erro).toContain(`(marca ${marca})`);
  });

  it('--origem manda o Origin pedido: um que não é a APP_URL da API é recusado (e nada fica)', async () => {
    const r = await rodar(['--etapas', 'lista', '--origem', 'http://outro.invalid']);
    expect(r.codigo, r.erro).toBe(1);
    expect(r.erro).toContain('403');
    await terceirosIntactos();
    expect(await daMedicao()).toEqual([]);
  });
});

describe('v3-trava_deploy-02: Ctrl+C limpa; contas de antes param a medição antes de medir', () => {
  it('SIGINT com as dez contas criadas e a medição do CSV em andamento: contas, documentos e pasta temporária apagados', async () => {
    const antes = await controlados();
    let interrompido = false;
    const r = await rodar(
      ['--etapas', 'csv', '--documentos', String(antes + 2), '--repeticoes', '100000'],
      {},
      (p) => {
        const vigia = setInterval(() => {
          void contasDeMedicao().then((c) => {
            if (c.length >= 10 && !interrompido) {
              interrompido = true;
              clearInterval(vigia);
              // dá tempo de a medição do CSV começar
              setTimeout(() => p.kill('SIGINT'), 500);
            }
          });
        }, 100);
        p.on('close', () => clearInterval(vigia));
      },
    );
    expect(interrompido, r.erro).toBe(true);
    // antes: o Node saía na hora (sem tratador), sem passar pela limpeza
    expect(r.codigo, r.erro).toBe(130);
    expect(r.erro).toContain('SIGINT: parando a medição');
    expect(await contasDeMedicao()).toEqual([]);
    expect(await daMedicao()).toEqual([]);
    expect(await controlados()).toBe(antes);
    expect(sobrasNaTemporaria()).toEqual([]);
    await terceirosIntactos();
    expect(r.erro + r.saida).not.toMatch(/\$2[aby]\$/);
  }, 90_000);

  it('conta medicao.N de antes: para ANTES de medir (código 4), sem gravar, e diz como listar e apagar as sobras', async () => {
    const db = amb.deps.banco.db;
    await db.execute(sql`INSERT INTO users (name, username, email, password_hash, is_admin, active, force_password_change)
      VALUES ('Medição 7 (fictício)', 'medicao.7', 'medicao.7@teste.invalid', 'x', 1, 1, 0)`);
    try {
      const antes = await controlados();
      const r = await rodar(['--etapas', 'lista,csv', '--documentos', String(antes + 2)]);
      // antes: media a lista e só então caía na chave duplicada (com o SQL e o hash na saída)
      expect(r.codigo, r.erro).toBe(4);
      expect(r.erro).toContain('medicao.7');
      expect(r.erro).toContain('--remover-sobras=<marca>');
      expect(r.saida).not.toContain('lista:');
      expect(await controlados()).toBe(antes);
      expect(r.erro + r.saida).not.toMatch(/\$2[aby]\$/);
    } finally {
      await apagarDaMedicao();
    }
  }, 60_000);
});

describe('§21.6 item 5: --remover-sobras exige a marca da execução interrompida', () => {
  it('sem a marca, só lista (marcas, contagens e contas); com --remover-sobras=<marca>, apaga essa marca e as contas do script — o documento de terceiro que imita a marca fica', async () => {
    const db = amb.deps.banco.db;
    await apagarDaMedicao();
    await db.execute(sql`INSERT INTO users (name, username, email, password_hash, is_admin, active, force_password_change)
      VALUES ('Medição 7 (fictício)', 'medicao.7', 'medicao.7@teste.invalid', 'x', 1, 1, 0),
             ('Outra pessoa (fictícia)', 'medicao.8', 'medicao.8@exemplo.invalid', 'x', 0, 1, 0)`);
    // dois documentos de uma execução cortada por kill -9 (marca 0a1b2c3d)...
    const sobras = [
      await criarDocumento(db, { titulo: 'Medição-porte 0a1b2c3d conferência' }),
      await criarDocumento(db, { titulo: 'Medição-porte 0a1b2c3d POP fictício 00001' }),
    ];
    // ...e o de outra pessoa cujo título tem o mesmo formato (com arquivo)
    const nome = `${P}imita_marca.pdf`;
    const arquivo = join(raiz.uploads, 'documentos', 'hospital_1', nome);
    writeFileSync(arquivo, '%PDF-1.4\n% documento de outra pessoa (fictício)\n%%EOF\n');
    const imitacao = await criarDocumento(db, {
      titulo: 'Medição-porte deadbeef relatório anual da UTI',
      arquivo: {
        nome: 'relatorio.pdf',
        salvo: `documentos/hospital_1/${nome}`,
        tipo: 'pdf',
        mime: 'application/pdf',
        bytes: 60,
      },
    });
    try {
      const lista = await rodar(['--remover-sobras']);
      // antes: apagava as duas marcas (o documento de terceiro e o arquivo dele) e a conta medicao.7
      expect(lista.codigo, lista.erro).toBe(0);
      expect(lista.saida).toContain('Marca 0a1b2c3d: 2 documento(s).');
      expect(lista.saida).toContain('Marca deadbeef: 1 documento(s).');
      expect(lista.saida).toContain('Contas medicao.N do script: medicao.7.');
      expect(lista.saida).toContain('Nada foi apagado.');
      expect(lista.saida).toContain('--remover-sobras=<marca>');
      // só ids e contagens: nenhum título na saída
      expect(lista.saida).not.toContain('relatório anual');
      expect((await daMedicao()).map((d) => d.id).sort()).toEqual([...sobras, imitacao].sort());
      expect((await contasDeMedicao()).sort()).toEqual(['medicao.7', 'medicao.8']);

      const invalida = await rodar(['--remover-sobras=0A1B']);
      expect(invalida.codigo).toBe(2);
      expect(invalida.erro).toContain('8 letras hexadecimais');
      expect((await daMedicao()).length).toBe(3);

      const s = await rodar(['--remover-sobras=0a1b2c3d']);
      expect(s.codigo, s.erro).toBe(0);
      expect(s.saida).toContain('Sobras removidas (marca 0a1b2c3d): 1 conta(s) medicao.N e 2 documento(s)');
      expect(s.saida).toContain('Não removidas (o e-mail não é o das contas de medição): medicao.8.');
      expect(s.saida).toContain('Ficaram (outras marcas): deadbeef (1).');
      expect((await daMedicao()).map((d) => d.id)).toEqual([imitacao]);
      expect(existsSync(arquivo)).toBe(true);
      expect(await contasDeMedicao()).toEqual(['medicao.8']);
      await terceirosIntactos();
    } finally {
      await db.execute(sql`DELETE FROM doc_documents WHERE id = ${imitacao}`);
      rmSync(arquivo, { force: true });
      await db.execute(
        sql`DELETE FROM users WHERE username = 'medicao.8' AND email = 'medicao.8@exemplo.invalid'`,
      );
      await apagarDaMedicao();
    }
  }, 60_000);
});

describe('v3-trava_deploy-03: a API do --url e o DB_NAME têm de ser o mesmo banco', () => {
  it('DB_NAME num banco e a API em outro: para antes de medir (código 5), nada gravado no banco de DB_NAME, a conferência removida pela API', async () => {
    const db = amb.deps.banco.db;
    await db.execute(sql`DROP DATABASE IF EXISTS ${sql.raw(BANCO_B)}`);
    await db.execute(sql`CREATE DATABASE ${sql.raw(BANCO_B)}`);
    for (const t of [
      'users',
      'doc_sectors',
      'doc_documents',
      'doc_document_versions',
      'doc_document_history',
      'doc_document_acknowledgments',
    ]) {
      await db.execute(sql`CREATE TABLE ${sql.raw(`${BANCO_B}.${t}`)} LIKE ${sql.raw(`${BANCO}.${t}`)}`);
    }
    const r = await rodar(['--etapas', 'lista', '--documentos', '3'], { DB_NAME: BANCO_B });
    // antes: inseria os POPs no banco B, media a API (ligada ao outro banco) e saía com 0
    expect(r.codigo, r.erro).toBe(5);
    expect(r.erro).toContain('não grava no banco de DB_NAME');
    expect(r.saida).not.toContain('lista:');
    const [contagem] = await consultar<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM ${sql.raw(`${BANCO_B}.doc_documents`)}`,
    );
    expect(Number(contagem!.n)).toBe(0);
    // no banco da API, a conferência ficou removida (pela própria API)
    const conferencias = (await daMedicao()).filter((d) => d.title.endsWith(' conferência'));
    expect(conferencias).toHaveLength(1);
    expect(conferencias[0]!.deleted_at).not.toBeNull();
    expect(sobrasNaTemporaria()).toEqual([]);
    await apagarDaMedicao();
  }, 60_000);
});
