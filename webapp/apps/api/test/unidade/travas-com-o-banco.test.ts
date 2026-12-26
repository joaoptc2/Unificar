/**
 * Guarda estática das travas do MariaDB (GET_LOCK): o GET_LOCK vale para o
 * servidor inteiro, então todo nome de trava do app leva o banco — pela
 * expressão do núcleo (Nucleo.SQL_NOME_DA_TRAVA, `CONCAT(?, ':',
 * LEFT(MD5(DATABASE()), 7))`) ou por um nome montado com `MD5(DATABASE())`
 * (as travas do RH, iguais às do PHP). Um GET_LOCK com o nome em literal
 * (`GET_LOCK('unificar:…')`) ou só com o parâmetro (`GET_LOCK(?, …)`) trava
 * todos os bancos do servidor — o achado da rodada limpa da etapa 6b
 * (porte-rh.md §32.9). O comportamento (mesmo banco exclusivo, outro banco
 * livre) está em test/integracao/travas-com-o-banco.test.ts.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';

const SRC = join(import.meta.dirname, '..', '..', 'src');

function arquivos(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho);
    return caminho.endsWith('.ts') ? [caminho] : [];
  });
}

/** As linhas de código (sem os comentários de linha e de bloco) que chamam uma função de trava. */
function chamadas(texto: string): string[] {
  const semComentarios = texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return semComentarios
    .split('\n')
    .filter((l) => /\b(GET_LOCK|RELEASE_LOCK|IS_FREE_LOCK|IS_USED_LOCK)\(/.test(l));
}

describe('travas do MariaDB com o banco no nome', () => {
  it('a expressão do núcleo leva o banco', () => {
    expect(Nucleo.SQL_NOME_DA_TRAVA).toBe("CONCAT(?, ':', LEFT(MD5(DATABASE()), 7))");
  });

  it('nenhum GET_LOCK/RELEASE_LOCK do src usa o nome em literal ou só o parâmetro', () => {
    const achados: string[] = [];
    let total = 0;
    for (const arquivo of arquivos(SRC)) {
      const texto = readFileSync(arquivo, 'utf8');
      for (const linha of chamadas(texto)) {
        total++;
        const nome = relative(SRC, arquivo);
        // O argumento tem de ser uma expressão interpolada (`${…}`)…
        if (!/_LOCK\(\$\{/.test(linha)) achados.push(`${nome}: ${linha.trim()}`);
        // …e o arquivo tem de montá-la com o banco.
        else if (!/SQL_NOME_DA_TRAVA|MD5\(DATABASE\(\)\)/.test(texto))
          achados.push(`${nome}: sem o banco no nome`);
      }
    }
    expect(achados).toEqual([]);
    // As travas conhecidas: tarefas, migrações, e-mail, Aparência, Enfermagem,
    // chat e as três do RH (pegar e soltar) — se cair muito, a busca quebrou.
    expect(total).toBeGreaterThanOrEqual(18);
  });
});
