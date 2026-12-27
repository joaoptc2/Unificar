/**
 * Junção da etapa 8: a aprovação do dono de 27/12/2026 (resposta "Aprovo" às
 * três escolhas do Meu espaço) está registrada nos documentos, e só ela.
 *
 *  - porte-meu-espaco.md §4: DMS1 (lembrete no sino), DMS2 (interruptores do
 *    Assistente e da caixa de e-mail) e DMS6 (modelos e preços só pela
 *    configuração) aprovadas; DMS3, DMS4, DMS8 e DMS11 continuam "padrão a
 *    confirmar pelo dono", e nenhuma outra linha diz isso de DMS1, DMS2 ou DMS6;
 *  - migracao-total.md §10: itens 5 e 21 aprovados; o item 12 (saída de rede
 *    do e-mail = DMS3) continua à espera; o item 28 lista as DMS à espera, cada
 *    uma com o padrão aplicado; o bloco da etapa 8, a linha da etapa 8 na
 *    tabela do §5 e os passos do dia D (lista de modelos copiada para a
 *    configuração, saída de rede do VPS) acompanham.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DOCS = new URL('../../../../docs/', import.meta.url);
const doc = (nome: string) => readFileSync(new URL(nome, DOCS), 'utf8');
const APROVADO = 'aprovado pelo dono em 27/12/2026';
const A_CONFIRMAR = 'padrão a confirmar pelo dono';

describe('porte-meu-espaco.md: DMS aprovadas e à espera', () => {
  const porte = doc('porte-meu-espaco.md');
  const titulo = (n: number) => new RegExp(`^- \\*\\*DMS${n} — [^\\n]*`, 'm').exec(porte)?.[0] ?? '';

  it('DMS1, DMS2 e DMS6 aprovadas; DMS3, DMS4, DMS8 e DMS11 a confirmar', () => {
    for (const n of [1, 2, 6]) {
      expect(titulo(n), `DMS${n}`).toContain(`(${APROVADO})`);
      expect(titulo(n), `DMS${n}`).not.toContain(A_CONFIRMAR);
    }
    for (const n of [3, 4, 8, 11]) {
      expect(titulo(n), `DMS${n}`).toContain(`(${A_CONFIRMAR})`);
      expect(titulo(n), `DMS${n}`).not.toContain('aprovado');
    }
  });

  it('toda linha com "padrão a confirmar pelo dono" é de DMS3, DMS4, DMS8 ou DMS11', () => {
    const linhas = porte.split('\n').filter((l) => l.includes(A_CONFIRMAR));
    expect(linhas.length).toBeGreaterThan(0);
    for (const l of linhas) {
      expect(l, l).toMatch(/DMS(3|4|8|11)\b/);
      expect(l, l).not.toMatch(/DMS(1|2|6)\b/);
    }
  });
});

describe('migracao-total.md: §10 e os passos do dia D', () => {
  const mae = doc('migracao-total.md');
  const s10 = /## 10\. Decisões do dono\n([^]*?)\n> \*\*Etapa 1 /.exec(mae)![1]!;
  const itens = new Map(
    s10
      .split(/\n(?=\d+\. \*\*)/)
      .map((t) => [Number(/^(\d+)\. /.exec(t)?.[1] ?? 0), t.replace(/\s+/g, ' ')] as const),
  );
  const item = (n: number) => itens.get(n) ?? '';

  it('itens 5 e 21 aprovados em 27/12/2026, com o que foi aprovado', () => {
    expect(item(5)).toContain('aprovado pelo dono em 27/12/2026');
    expect(item(5)).toMatch(/interruptor[^]*só desligar/);
    expect(item(5)).toMatch(/modelos e preços do Assistente vêm só da configuração[^]*nunca escritos/);
    expect(item(21)).toContain('aprovado pelo dono em 27/12/2026');
    expect(item(21)).toContain('meu-lembretes');
  });

  it('item 12 continua à espera; item 28 lista DMS3, DMS4, DMS8 e DMS11 com o padrão aplicado', () => {
    expect(item(12)).not.toMatch(/aprovad/);
    expect(item(12)).toContain('à espera do dono');
    expect(item(28)).toContain(
      'DMS1, DMS2 e DMS6 não estão à espera: foram aprovadas pelo dono em 27/12/2026',
    );
    const espera = item(28).split('DMS1, DMS2 e DMS6 não estão à espera')[0]!;
    expect(espera).toContain('à espera do dono');
    expect(espera).toContain('Padrão aplicado');
    for (const n of [3, 4, 8, 11]) expect(espera, `DMS${n}`).toMatch(new RegExp(`\\*\\*DMS${n}\\*\\* [(—]`));
    expect(espera).not.toMatch(/DMS(1|2|6)\b/);
    // o item 27 da parte (d) continua como estava, antes do 28
    expect(item(27)).toContain('DR301 a DR323');
  });

  it('o bloco da etapa 8, a tabela do §5 e os passos do dia D acompanham', () => {
    const bloco = /\n> \*\*Etapa 8 \(27\/12\/2026\)\.\*\* As decisões[^]*?(?=\n\n)/
      .exec(mae)![0]
      .replace(/\n> ?/g, ' ')
      .replace(/\s+/g, ' ');
    expect(bloco).toContain('**aprovado pelo dono em 27/12/2026**');
    expect(bloco).toContain('Continuam como padrão aplicado, à espera do dono');
    const linha8 = /^\| 8 +\| Meu espaço e Assistente[^\n]*$/m.exec(mae)![0];
    expect(linha8).toContain('decidido em 27/12/2026');
    expect(linha8).not.toContain('dependem de decisão do dono');
    const diaD = /\*\*Etapa 11: Meu espaço e Assistente[^]*?(?=\n\*\*Etapa 11:)/
      .exec(mae)![0]
      .replace(/\s+/g, ' ');
    expect(diaD).toMatch(
      /copiar a lista de modelos e preços de `core\/src\/Assistente\.php`, função `modelos\(\)`/,
    );
    expect(diaD).toContain('sem escrever os nomes em arquivo versionado');
    expect(diaD).toMatch(/`MEU_EMAIL_SAIDA=1` no `webapp\.env`/);
    expect(diaD).toContain('unificar-saida-webapp');
  });
});
