/**
 * Contratos da parte 2 dos Documentos (docs/porte-documentos-parte2.md, §9):
 * os padrões do PHP nos campos de entrada, os limites das colunas e os textos
 * exatos que vão à tela.
 */
import { describe, expect, it } from 'vitest';
import { Documentos } from '../src';

describe('Documentos parte 2 — contratos', () => {
  it('CamposIndicador aplica os padrões do formulário do PHP (DI27)', () => {
    const c = Documentos.CamposIndicador.parse({ nome: 'Taxa fictícia' });
    expect(c.direcao).toBe('higher_better');
    expect(c.tipoGrafico).toBe('line');
    expect(c.tolerancia).toBe('0');
    expect(c.casas).toBeUndefined(); // ausente = 2 no servidor
    expect(c.variaveis).toEqual([]);
    expect(c.confirmarRemocaoDeVariaveis).toBe(false);
  });

  it('CamposIndicador recusa texto enorme e listas de variáveis sem fim', () => {
    expect(Documentos.CamposIndicador.safeParse({ nome: 'x'.repeat(10_001) }).success).toBe(false);
    const muitas = Array.from({ length: 201 }, (_, i) => ({ codigo: `v${i}`, rotulo: 'r' }));
    expect(Documentos.CamposIndicador.safeParse({ variaveis: muitas }).success).toBe(false);
  });

  it('periodicidades legadas existem no ENUM, mas só três são escolhíveis (XI5)', () => {
    expect(Documentos.Periodicidade.options).toEqual([
      'daily',
      'weekly',
      'monthly',
      'quarterly',
      'semester',
      'yearly',
    ]);
    expect(Documentos.PERIODICIDADES_ESCOLHIVEIS).toEqual(['daily', 'monthly', 'yearly']);
    expect(Documentos.ROTULOS_PERIODICIDADE.weekly).toBe('Semanal');
  });

  it('DecimalBanco aceita o texto do mysql2 e recusa número com vírgula', () => {
    expect(Documentos.DecimalBanco.safeParse('95.0000').success).toBe(true);
    expect(Documentos.DecimalBanco.safeParse('-0.3333').success).toBe(true);
    expect(Documentos.DecimalBanco.safeParse('95,0').success).toBe(false);
  });

  it('textos exatos do PHP (DI30, DI62, DI73, DI85)', () => {
    const m = Documentos.MENSAGENS_INDICADORES;
    expect(m.variavelIncompleta(2)).toBe('Variável #2: código e rótulo são obrigatórios.');
    expect(m.codigoDuplicado('a')).toBe("Código de variável duplicado: 'a'.");
    expect(m.formulaInvalida('Divisão por zero.')).toBe('Fórmula inválida: Divisão por zero.');
    expect(m.variavelComMilhar('CVC-dia', '12.500')).toBe(
      'Valor com ponto de milhar para: CVC-dia (12.500). Escreva sem o ponto de milhar (ex.: 1250) ou, se for decimal, com vírgula (ex.: 1,25); 1.250,5 também vale.',
    );
    expect(m.linhaVariavelComMilhar(3, 'cvc_dia', '12.500')).toBe(
      "Linha 3: valor com ponto de milhar para 'cvc_dia' (12.500). Escreva sem o ponto de milhar (ex.: 1250) ou, se for decimal, com vírgula (ex.: 1,25); 1.250,5 também vale.",
    );
    expect(m.vinculado('<b>x</b>')).toBe('Plano de ação vinculado a "<b>x</b>".'); // texto, nunca HTML (U5)
    expect(m.csvSemData).toBe('Coluna "data" não encontrada no cabeçalho.');
  });

  it('limites das colunas e tetos das telas', () => {
    expect(Documentos.LIMITES_INDICADOR.nome).toBe(200);
    expect(Documentos.LIMITES_INDICADOR.codigoVariavel).toBe(30);
    expect(Documentos.TETOS_INDICADORES.indicadoresNaLista).toBe(500);
    expect(Documentos.TETOS_INDICADORES.lancamentosNaTela).toBe(200);
    expect(Documentos.TETOS_INDICADORES.lancamentosNaExportacao).toBe(10_000);
  });

  it('lançamento: valores das variáveis por código, data e valor como texto cru (DI62)', () => {
    const l = Documentos.CamposLancamento.parse({ data: '2027-01-01', valoresVariaveis: { a: '1.250,5' } });
    expect(l.valor).toBe('');
    expect(l.valoresVariaveis.a).toBe('1.250,5');
    expect(Documentos.ParamLancamento.parse({ id: '7', lancamentoId: '9' })).toEqual({
      id: 7,
      lancamentoId: 9,
    });
  });

  it('nova ação e troca de situação com os padrões do PHP (DI83, DI84)', () => {
    expect(Documentos.NovaAcaoEntrada.parse({}).tipo).toBe('corrective');
    expect(Documentos.TrocaSituacaoAcaoEntrada.parse({ situacao: 'done' }).verificacao).toBe('');
    expect(Documentos.SituacaoAcao.options).toEqual(['pending', 'in_progress', 'done', 'cancelled']);
  });

  it('contagens da rotina só com números (LGPD)', () => {
    expect(
      Documentos.ContagensVencimentos.safeParse({
        vencendo: 1,
        vencidos: 0,
        notificacoes: 2,
        emails: 2,
        falhas: 0,
      }).success,
    ).toBe(true);
    expect(Documentos.ContagensVencimentos.safeParse({ vencendo: 'x' }).success).toBe(false);
  });
});
