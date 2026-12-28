/**
 * Contingência R2 e o canal de denúncias (webapp/docs/virada.md V36;
 * migracao-total.md §8.12, passo 7, e §2, item 1): o "unificar-contingencia
 * canal" reinsere no banco do retrato, como vieram, as denúncias e as
 * mensagens do canal criadas depois do D — o mesmo protocolo, o mesmo resumo
 * da chave (key_hash) e o mesmo caminho do anexo. Isso só vale se nenhuma
 * migração do D mexer nessas tabelas, no resumo da chave ou no caminho dos
 * anexos; a que mexer precisa de uma conversão de volta declarada no
 * contingencia.sh (CONVERSOES_DE_VOLTA e a função volta_<nome>).
 *
 * Este teste reprova a migração do D (sql/migrations/node/*.sql) que tocar no
 * canal sem a conversão; e confere que a reinserção falha inteira (sem
 * metade) se as colunas mudarem: cópia com --complete-insert e uma transação
 * só.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = fileURLToPath(new URL('../../../../../', import.meta.url));
const PASTA_DO_D = join(RAIZ, 'sql/migrations/node');
const CONTINGENCIA = readFileSync(join(RAIZ, 'deploy/vps/contingencia.sh'), 'utf8');

/** O que é do canal: as duas tabelas, o resumo da chave e o caminho do anexo (e a pasta). */
const DO_CANAL = [
  /\brh_complaints\b/i,
  /\brh_complaint_messages\b/i,
  /\bkey_hash\b/i,
  /\battachment_(path|name)\b/i,
  /\bcomplaints\//i,
];

/** O SQL sem os comentários (-- até o fim da linha, # e /* ... *\/). */
function semComentarios(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/^\s*#[^\n]*/gm, ' ');
}

function tocaNoCanal(sql: string): boolean {
  const limpo = semComentarios(sql);
  return DO_CANAL.some((r) => r.test(limpo));
}

/** As conversões de volta declaradas no contingencia.sh: CONVERSOES_DE_VOLTA=(node/... ...). */
function conversoesDeclaradas(): string[] {
  const m = /^CONVERSOES_DE_VOLTA=\(([^)]*)\)/m.exec(CONTINGENCIA);
  expect(m, 'CONVERSOES_DE_VOLTA no contingencia.sh').not.toBeNull();
  return (m![1] ?? '').split(/\s+/).filter(Boolean);
}

describe('as migrações do D e o canal de denúncias (a reinserção do R2)', () => {
  const arquivos = readdirSync(PASTA_DO_D)
    .filter((f) => f.endsWith('.sql') && !f.startsWith('.'))
    .sort();

  it('há migrações do D para conferir', () => {
    expect(arquivos.length).toBeGreaterThanOrEqual(4);
  });

  it('nenhuma migração do D toca no canal sem uma conversão de volta declarada', () => {
    const declaradas = new Set(conversoesDeclaradas());
    const semConversao = arquivos.filter(
      (f) => tocaNoCanal(readFileSync(join(PASTA_DO_D, f), 'utf8')) && !declaradas.has(`node/${f}`),
    );
    expect(semConversao).toEqual([]);
  });

  it('cada conversão declarada tem a sua função volta_<nome> e é chamada antes da reinserção', () => {
    for (const nome of conversoesDeclaradas()) {
      const funcao = `volta_${nome.replace(/[^A-Za-z0-9]/g, '_')}`;
      expect(CONTINGENCIA, funcao).toMatch(new RegExp(`^${funcao}\\(\\) \\{`, 'm'));
    }
    expect(CONTINGENCIA).toMatch(/for v in "\$\{CONVERSOES_DE_VOLTA\[@\]\}"; do\s+"volta_/);
  });

  it('o detector pega uma migração que mexe no canal (e ignora comentários)', () => {
    expect(tocaNoCanal('ALTER TABLE rh_complaints ADD COLUMN x INT;')).toBe(true);
    expect(tocaNoCanal('UPDATE rh_complaint_messages SET body = body;')).toBe(true);
    expect(tocaNoCanal('ALTER TABLE outra MODIFY key_hash CHAR(128);')).toBe(true);
    expect(tocaNoCanal("UPDATE x SET attachment_path = REPLACE(attachment_path, 'a', 'b');")).toBe(true);
    expect(tocaNoCanal('-- nada com rh_complaints aqui\nCREATE INDEX i ON notifications (user_id);')).toBe(
      false,
    );
    expect(tocaNoCanal('/* rh_complaints */ SELECT 1;')).toBe(false);
  });

  it('a cópia do canal vai com as colunas nomeadas e a reinserção numa transação só', () => {
    const guardar = /^guardar\(\) \{[\s\S]*?^\}/m.exec(CONTINGENCIA)?.[0] ?? '';
    expect(guardar).toMatch(/mariadb-dump [^\n]*--no-create-info --complete-insert/);
    expect(guardar).toContain('--where="$onde"');
    const canal = /^canal\(\) \{[\s\S]*?^\}/m.exec(CONTINGENCIA)?.[0] ?? '';
    expect(canal).toMatch(/SET autocommit = 0;/);
    expect(canal).toMatch(/COMMIT;/);
    // O erro do MariaDB (que pode citar o protocolo) nunca vai para a saída.
    expect(canal).not.toMatch(/printf '%s\\n' "\$resultado"/);
    // A cópia do passo 3 (b) é destruída no fim.
    expect(canal).toMatch(/rm -rf -- "\$CANAL"/);
  });
});
