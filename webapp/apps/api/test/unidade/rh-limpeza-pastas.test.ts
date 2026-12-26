/**
 * Etapa 6a (Deploy): a limpeza de órfãos do RH não cala a falha de pasta.
 *
 * Na caixa da unit, antes do modo "sem PHP" do permissoes.sh (etapa 11), as
 * pastas do RH são do usuário do PHP: o readdir dá EACCES. Sem o complemento
 * da unit (rh.conf), o disco é somente leitura: o unlink dá EROFS. O PHP
 * calava as duas (`glob` vazio, `@unlink`) e a rotina diria "0 removidos"
 * sem ter limpado nada. Aqui: pasta que não EXISTE continua pulada; pasta que
 * existe e não se lê e arquivo que não sai são contados, e a tarefa sai com
 * erro (FalhaDaLimpezaRh). Como roda como root nos testes, o readdir e o
 * unlink são trocados por versões que recusam, como o kernel recusaria.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import type * as fsPromises from 'node:fs/promises';
import { readdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { limparOrfaosRh, limpezaRh } from '../../src/modulos/rh/limpeza';
import { FalhaDaLimpezaRh, tarefaRhRotina } from '../../src/modulos/rh/tarefas';
import type { ContextoTarefa } from '../../src/nucleo/tarefas/tipos';
import type * as ModSettings from '../../src/nucleo/settings';
import type * as ModLimpeza from '../../src/modulos/rh/limpeza';

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof fsPromises>();
  return { ...fs, readdir: vi.fn(fs.readdir), unlink: vi.fn(fs.unlink) };
});
// A limpeza das notificações lê a Administração (settings): aqui, desligada.
vi.mock('../../src/nucleo/settings', async (original) => {
  const m = await original<typeof ModSettings>();
  return { ...m, lerConfiguracao: vi.fn(async () => undefined) };
});
vi.mock('../../src/modulos/rh/limpeza', async (original) => {
  const m = await original<typeof ModLimpeza>();
  return { ...m, limpezaRh: vi.fn(m.limpezaRh) };
});
// Os passos da parte (c) (canal, aniversários) têm os testes deles: aqui, sem nada a fazer.
vi.mock('../../src/modulos/rh/tarefasParteC', () => ({
  passosDaParteC: vi.fn(async () => ({ contagens: {}, comErro: [] })),
}));

/** Um banco sem nenhuma referência de arquivo (as 11 colunas vazias). */
const bancoVazio = { execute: async () => [[]] } as unknown as Db;
const erro = (code: string) => Object.assign(new Error(code), { code });
/** Um nome que o Upload do RH gera (32 hex, _, dígitos, extensão). */
const NOME = `${'ab'.repeat(16)}_1700000000.pdf`;

const pastas: string[] = [];
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
  vi.mocked(readdir).mockClear();
  vi.mocked(unlink).mockClear();
  vi.mocked(limpezaRh).mockClear();
});

/** As duas raízes, com um órfão velho em storage/uploads/rh/documents. */
function raizes() {
  const base = mkdtempSync(join(tmpdir(), 'rh-limpeza-pastas-'));
  pastas.push(base);
  const storage = join(base, 'storage');
  const uploads = join(base, 'uploads');
  const documentos = join(storage, 'uploads', 'rh', 'documents');
  mkdirSync(documentos, { recursive: true });
  mkdirSync(join(uploads, 'rh'), { recursive: true });
  const orfao = join(documentos, NOME);
  writeFileSync(orfao, 'arquivo fictício');
  const velho = Date.now() / 1000 - 3 * 86_400;
  utimesSync(orfao, velho, velho);
  return { config: { STORAGE_DIR: storage, UPLOADS_DIR: uploads }, documentos, orfao };
}

describe('limparOrfaosRh: a falha de pasta não é silêncio', () => {
  it('sem falha: apaga o órfão velho, e as pastas que não existem são puladas sem contar', async () => {
    const r = raizes();
    const o = await limparOrfaosRh(bancoVazio, r.config, false);
    expect(o).toMatchObject({ removidos: 1, semAcesso: 0, naoApagados: 0, suspensa: null });
    expect(existsSync(r.orfao)).toBe(false);
    // as 6 pastas (3 de cada raiz) foram tentadas; só uma existia
    expect(vi.mocked(readdir)).toHaveBeenCalledTimes(RH.PASTAS_DE_ORFAOS.length * 2);
  });

  it('pasta que existe e não se lê (EACCES, a pasta ainda é do PHP): conta, não apaga nada nela', async () => {
    const r = raizes();
    vi.mocked(readdir).mockImplementation((async (p: unknown, ...resto: unknown[]) => {
      if (p === r.documentos) throw erro('EACCES');
      const fs = await vi.importActual<typeof fsPromises>('node:fs/promises');
      return (fs.readdir as (...a: unknown[]) => Promise<unknown>)(p, ...resto);
    }) as typeof readdir);
    try {
      const o = await limparOrfaosRh(bancoVazio, r.config, false);
      expect(o).toMatchObject({ removidos: 0, semAcesso: 1, naoApagados: 0 });
      expect(existsSync(r.orfao)).toBe(true);
    } finally {
      vi.mocked(readdir).mockReset();
    }
  });

  it('órfão que não sai (EROFS sem o complemento, EPERM): conta e segue; o que sumiu antes (ENOENT) não conta', async () => {
    const r = raizes();
    vi.mocked(unlink).mockRejectedValueOnce(erro('EROFS'));
    expect(await limparOrfaosRh(bancoVazio, r.config, false)).toMatchObject({ removidos: 0, naoApagados: 1 });
    expect(existsSync(r.orfao)).toBe(true);
    vi.mocked(unlink).mockRejectedValueOnce(erro('ENOENT'));
    expect(await limparOrfaosRh(bancoVazio, r.config, false)).toMatchObject({ removidos: 0, naoApagados: 0 });
  });

  it('--simular não apaga nem tenta apagar', async () => {
    const r = raizes();
    expect(await limparOrfaosRh(bancoVazio, r.config, true)).toMatchObject({ removidos: 1, naoApagados: 0 });
    expect(vi.mocked(unlink)).not.toHaveBeenCalled();
    expect(existsSync(r.orfao)).toBe(true);
  });
});

describe('tarefa rh-rotina: sai com erro quando a limpeza de órfãos não pôde agir', () => {
  const linhas: string[] = [];
  const ctx = {
    banco: { db: bancoVazio },
    config: { STORAGE_DIR: '', UPLOADS_DIR: '' },
    simular: false,
    linha: (t: string) => linhas.push(t),
    parar: new AbortController().signal,
  } as unknown as ContextoTarefa;
  const relatorio = (extra: Partial<RH.RelatorioLimpezaRh>): RH.RelatorioLimpezaRh => ({
    notificacoesApagadas: 1,
    marcasDeVencimentoZeradas: 0,
    envioPublicoApagados: 2,
    orfaosRemovidos: 0,
    orfaosNaDuvida: 0,
    orfaosSuspensa: null,
    orfaosPastasSemAcesso: 0,
    orfaosNaoApagados: 0,
    cacheExpiradoApagado: 0,
    ...extra,
  });

  it('pasta sem acesso: FalhaDaLimpezaRh PASTA_SEM_ACESSO (só o código, nenhum caminho)', async () => {
    vi.mocked(limpezaRh).mockResolvedValueOnce({
      relatorio: relatorio({ orfaosPastasSemAcesso: 2 }),
      erro: null,
    });
    const e = await tarefaRhRotina.executar(ctx).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(FalhaDaLimpezaRh);
    expect(e).toMatchObject({ name: 'LimpezaRh', code: 'PASTA_SEM_ACESSO' });
    expect(String((e as Error).message)).not.toMatch(/\//);
  });

  it('órfão que não saiu: ORFAOS_NAO_APAGADOS', async () => {
    vi.mocked(limpezaRh).mockResolvedValueOnce({
      relatorio: relatorio({ orfaosNaoApagados: 1 }),
      erro: null,
    });
    await expect(tarefaRhRotina.executar(ctx)).rejects.toMatchObject({ code: 'ORFAOS_NAO_APAGADOS' });
  });

  it('sem falha de pasta: as contagens de sempre, sem campo novo no registro', async () => {
    vi.mocked(limpezaRh).mockResolvedValueOnce({ relatorio: relatorio({}), erro: null });
    const r = await tarefaRhRotina.executar(ctx);
    expect(r.situacao).toBe('ok');
    // As da limpeza e, desde a parte (b), as dos passos de vencimentos e
    // vacinas (prefixos próprios; só números) — nenhum campo de pasta.
    expect(Object.keys(r.contagens).sort()).toEqual(
      [
        'cacheExpiradoApagado',
        'envioPublicoApagados',
        'marcasDeVencimentoZeradas',
        'notificacoesApagadas',
        'orfaosNaDuvida',
        'orfaosRemovidos',
        'vacinasAvaliados',
        'vacinasAvisos',
        'vacinasComErro',
        'vacinasEmails',
        'vacinasJaMarcadas',
        'vacinasMs',
        'vacinasRenovacoesAbertas',
        'vencimentosComErro',
        'vencimentosConselhos',
        'vencimentosEmails',
        'vencimentosJaMarcados',
        'vencimentosNotificacoes',
        'vencimentosProximos',
        'vencimentosVencidos',
      ].sort(),
    );
    for (const v of Object.values(r.contagens)) expect(typeof v).toBe('number');
  });

  it('a linha da saída leva só as contagens (limpezaRh de verdade, pasta recusada)', async () => {
    const r = raizes();
    vi.mocked(readdir).mockImplementation((async (p: unknown, ...resto: unknown[]) => {
      if (p === r.documentos) throw erro('EACCES');
      const fs = await vi.importActual<typeof fsPromises>('node:fs/promises');
      return (fs.readdir as (...a: unknown[]) => Promise<unknown>)(p, ...resto);
    }) as typeof readdir);
    const saida: string[] = [];
    // um banco que aceita as três etapas de linhas (0 afetadas) e não tem referência
    const db = { execute: async () => [Object.assign([], { affectedRows: 0 })] } as unknown as Db;
    try {
      const { relatorio: rel } = await vi
        .importActual<typeof ModLimpeza>('../../src/modulos/rh/limpeza')
        .then((m) => m.limpezaRh({ db, config: r.config, simular: false, linha: (t) => saida.push(t) }));
      expect(rel.orfaosPastasSemAcesso).toBe(1);
      const linha = saida.find((l) => l.includes('sem acesso'));
      expect(linha).toMatch(/1 pasta\(s\) sem acesso e 0 arquivo\(s\) que não saíram/);
      for (const l of saida) {
        expect(l).not.toContain(r.documentos);
        expect(l).not.toContain(NOME);
      }
    } finally {
      vi.mocked(readdir).mockReset();
    }
  });
});
