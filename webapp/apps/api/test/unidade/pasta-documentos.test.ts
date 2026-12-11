/**
 * A pasta da unidade dos Documentos nasce gravável pelo GRUPO, qualquer que
 * seja a umask do processo (deploy/vps: o Node e o PHP-FPM dividem
 * uploads/documentos por um grupo comum, com setgid e sticky — README do
 * VPS, "App novo"). Com o mkdir(0o770) de antes e a UMask 0022 da unit, a
 * pasta nova ficava 2750 e o PHP não gravava nela até o próximo
 * unificar-permissoes.
 */
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../../src/config';
import { conferirPastasDosDocumentos, criarPastaDaUnidade } from '../../src/modulos/documentos/arquivos';

const raiz = mkdtempSync(join(tmpdir(), 'pasta-documentos-'));
const modo = (p: string) => statSync(p).mode & 0o7777;
let umaskAnterior = 0;

beforeEach(() => {
  umaskAnterior = process.umask(0o022);
});
afterEach(() => {
  process.umask(umaskAnterior);
});
afterAll(() => {
  rmSync(raiz, { recursive: true, force: true });
});

describe('criarPastaDaUnidade', () => {
  it('fora do VPS (mãe sem bits especiais): documentos/ e hospital_N com 0770, apesar da umask 0022', async () => {
    const uploads = join(raiz, 'a', 'uploads');
    mkdirSync(uploads, { recursive: true, mode: 0o755 });
    const pasta = join(uploads, 'documentos', 'hospital_1');
    await criarPastaDaUnidade(pasta);
    expect(modo(join(uploads, 'documentos'))).toBe(0o770);
    expect(modo(pasta)).toBe(0o770);
  });

  it('no VPS (documentos/ 3770): a pasta nova herda o setgid e o sticky, com o grupo gravando', async () => {
    const documentos = join(raiz, 'b', 'documentos');
    mkdirSync(documentos, { recursive: true });
    chmodSync(documentos, 0o3770);
    const pasta = join(documentos, 'hospital_2');
    await criarPastaDaUnidade(pasta);
    expect(modo(pasta)).toBe(0o3770);
    expect(statSync(pasta).gid).toBe(statSync(documentos).gid);
  });

  it('pasta que já existe fica como está (quem acerta o modo dela é o unificar-permissoes)', async () => {
    const pasta = join(raiz, 'c', 'hospital_3');
    mkdirSync(pasta, { recursive: true });
    chmodSync(pasta, 0o750);
    await criarPastaDaUnidade(pasta);
    expect(modo(pasta)).toBe(0o750);
  });
});

describe('conferirPastasDosDocumentos (/app/api/healthz/documentos)', () => {
  const comUploads = (dir: string | undefined) => ({ UPLOADS_DIR: dir }) as Config;

  it('sem UPLOADS_DIR, ou sem a pasta documentos/: sem_pasta', async () => {
    expect(await conferirPastasDosDocumentos(comUploads(undefined))).toEqual({
      ok: false,
      erro: 'sem_pasta',
    });
    expect(await conferirPastasDosDocumentos(comUploads(join(raiz, 'nao-existe')))).toEqual({
      ok: false,
      erro: 'sem_pasta',
    });
  });

  it('grava e apaga um temporário em documentos/ e em cada hospital_N (e não deixa nada para trás)', async () => {
    const uploads = join(raiz, 'd', 'uploads');
    mkdirSync(join(uploads, 'documentos', 'hospital_1'), { recursive: true });
    mkdirSync(join(uploads, 'documentos', 'hospital_12'), { recursive: true });
    writeFileSync(join(uploads, 'documentos', 'hospital_3'), 'não é pasta');
    writeFileSync(join(uploads, 'documentos', 'hospital_1', 'doc_x.pdf'), '%PDF-');
    expect(await conferirPastasDosDocumentos(comUploads(uploads))).toEqual({ ok: true, pastas: 3 });
    expect(readdirSync(join(uploads, 'documentos')).sort()).toEqual([
      'hospital_1',
      'hospital_12',
      'hospital_3',
    ]);
    expect(readdirSync(join(uploads, 'documentos', 'hospital_1'))).toEqual(['doc_x.pdf']);
    expect(readdirSync(join(uploads, 'documentos', 'hospital_12'))).toEqual([]);
  });
});
