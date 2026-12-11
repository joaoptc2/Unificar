/**
 * carga2-03: o link() do temporário recusado com EPERM (o unificar-permissoes
 * trocou o dono do .envio-*.part no meio do envio; fs.protected_hardlinks)
 * não perde o envio — gravarArquivo copia o temporário para o nome
 * definitivo. O link() é trocado por um que recusa, como o kernel recusaria.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import type * as fsPromises from 'node:fs/promises';
import { link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gravarArquivo } from '../../src/modulos/documentos/arquivos';

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof fsPromises>();
  return { ...fs, link: vi.fn(fs.link) };
});

const pastas: string[] = [];
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
  vi.mocked(link).mockClear();
});

function temporario(conteudo: string) {
  const pasta = mkdtempSync(join(tmpdir(), 'eperm-'));
  pastas.push(pasta);
  const caminho = join(pasta, '.envio-0123456789abcdef.part');
  writeFileSync(caminho, conteudo);
  return { pasta, caminho };
}

describe('gravarArquivo com o link() recusado (carga2-03)', () => {
  it('EPERM: copia o temporário para o nome definitivo e o envio não falha', async () => {
    const t = temporario('PDF fictício');
    vi.mocked(link).mockRejectedValueOnce(Object.assign(new Error('EPERM'), { code: 'EPERM' }));
    const g = await gravarArquivo(
      t.pasta,
      { nome: 'arquivo.pdf', tipoDoNavegador: 'application/pdf', temporario: t.caminho, bytes: 12 },
      'application/pdf',
    );
    expect(g.nomeSalvo).toMatch(/^doc_.+\.pdf$/);
    expect(readFileSync(g.caminho, 'utf8')).toBe('PDF fictício');
    // aqui o temporário é do próprio processo: sai como sempre
    expect(readdirSync(t.pasta)).toEqual([g.nomeSalvo]);
  });

  it('outro erro do link() continua sendo erro (nada de cópia escondendo falha de disco)', async () => {
    const t = temporario('x');
    vi.mocked(link).mockRejectedValueOnce(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }));
    await expect(
      gravarArquivo(
        t.pasta,
        { nome: 'a.pdf', tipoDoNavegador: 'application/pdf', temporario: t.caminho, bytes: 1 },
        'application/pdf',
      ),
    ).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(readdirSync(t.pasta)).toEqual(['.envio-0123456789abcdef.part']);
  });
});
