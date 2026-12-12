/**
 * Gravação atômica do arquivo recebido (o save_upload dos Documentos, D68;
 * docs/porte-nucleo.md §3.3): o temporário, que já está na pasta de destino,
 * vira o nome definitivo por link() — que falha se o nome já existe (e outro
 * é sorteado) — e depois sai. Nunca há um instante com o arquivo pela metade
 * no nome definitivo.
 */
import { constants as fsConstants } from 'node:fs';
import { copyFile, link } from 'node:fs/promises';
import { join } from 'node:path';
import { apagarSemErro } from './fluxo';

/**
 * O temporário vira `<pasta>/<nome sorteado>`; devolve o nome e o caminho.
 * `sortear` gera um nome novo a cada tentativa (até 6).
 */
export async function gravarAtomico(
  pasta: string,
  temporario: string,
  sortear: () => string,
): Promise<{ nome: string; caminho: string }> {
  for (let tentativa = 0; ; tentativa++) {
    const nome = sortear();
    const caminho = join(pasta, nome);
    try {
      await link(temporario, caminho);
    } catch (e) {
      const codigo = (e as NodeJS.ErrnoException).code;
      if (codigo === 'EEXIST' && tentativa < 5) continue;
      if (codigo !== 'EPERM') throw e;
      // carga2-03: o temporário mudou de dono no meio do envio (o
      // unificar-permissoes passou por ele numa publicação) e o
      // fs.protected_hardlinks recusa o link(). O grupo ainda lê: copia, em
      // vez de perder o envio com 500. O temporário que sobrar (o Node não
      // apaga o que não é dele numa pasta com sticky) sai no próximo
      // unificar-permissoes, que apaga os esquecidos há mais de 2 horas.
      try {
        await copyFile(temporario, caminho, fsConstants.COPYFILE_EXCL);
      } catch (e2) {
        if ((e2 as NodeJS.ErrnoException).code === 'EEXIST' && tentativa < 5) continue;
        throw e2;
      }
    }
    await apagarSemErro(temporario);
    return { nome, caminho };
  }
}
