/**
 * Contratos da Enfermagem (Busca Fonada da CCIH): o que aceitam, recusam e
 * completam, e o catálogo amarrado ao golden da caracterização. As regras
 * (datas, status, alerta, indicadores) são do servidor e entram com o golden
 * inteiro na etapa API (docs/porte-enfermagem.md, §7.1).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Enfermagem } from '../src';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

interface CasoGolden {
  id: string;
  saida: { retorno?: Record<string, unknown> };
}

function casoDoGolden(id: string): CasoGolden {
  const golden = JSON.parse(
    readFileSync(join(RAIZ, 'tests/caracterizacao/golden/enfermagem.json'), 'utf8'),
  ) as { casos: CasoGolden[] };
  const caso = golden.casos.find((c) => c.id === id);
  if (!caso) throw new Error(`caso ${id} ausente do golden`);
  return caso;
}

describe('catálogo da Busca Fonada', () => {
  it('nove resultados de contato, na ordem do PHP, e só atendeu/whatsapp contam como falar', () => {
    expect(Enfermagem.CHAVES_RESULTADO).toHaveLength(9);
    const sucesso = Enfermagem.CHAVES_RESULTADO.filter((k) => Enfermagem.RESULTADOS_CONTATO[k].sucesso);
    expect(sucesso).toEqual(['atendeu', 'whatsapp']);
  });

  it('as chaves da contagem são as do enf_contar do golden, mais "encerrado" (C11, excecoes.json)', () => {
    const retorno = casoDoGolden('enf_contar/nenhuma').saida.retorno ?? {};
    const doGolden = Object.keys(retorno).sort();
    const doCatalogo = [...Enfermagem.CHAVES_CONTAGEM, ...Enfermagem.CHAVES_PERCENTUAL]
      .filter((k) => k !== 'encerrado')
      .sort();
    expect(doCatalogo).toEqual(doGolden);
    expect(Enfermagem.CHAVES_CONTAGEM).toContain('encerrado');
  });

  it('toda linha do relatório aponta para uma chave da contagem', () => {
    const chaves = new Set<string>([...Enfermagem.CHAVES_CONTAGEM, ...Enfermagem.CHAVES_PERCENTUAL]);
    for (const l of Enfermagem.LINHAS_RELATORIO) {
      if ('chave' in l) expect(chaves.has(l.chave)).toBe(true);
    }
  });

  it('o modelo CSV tem o cabeçalho do PHP e nenhum e-mail fora do domínio reservado (XE15)', () => {
    expect(Enfermagem.MODELO_CSV.linhas[0]).toEqual([
      'DATA DA CIRURGIA',
      'MEDICO',
      'PACIENTE',
      'CELULAR',
      'E-MAIL',
      'PROCEDIMENTO',
      'COLOCOU PROTESE',
    ]);
    const emails = Enfermagem.MODELO_CSV.linhas.flat().filter((v) => v.includes('@'));
    expect(emails.every((e) => e.endsWith('@example.com'))).toBe(true);
  });

  it('ano máximo é o ano que vem, a partir do hoje de São Paulo', () => {
    expect(Enfermagem.anoMaximo('2027-12-31')).toBe(2028);
  });

  it('dataBr: dd/mm/aaaa, vazia para nula e 0000-00-00 (EF24)', () => {
    expect(Enfermagem.dataBr('2027-01-31')).toBe('31/01/2027');
    expect(Enfermagem.dataBr(null)).toBe('');
    expect(Enfermagem.dataBr('0000-00-00')).toBe('');
  });
});

describe('contratos das gravações', () => {
  it('cadastro vazio vira texto vazio, como o $_POST (o servidor dá as mensagens do PHP)', () => {
    expect(Enfermagem.CirurgiaEntrada.parse({})).toEqual({
      dataCirurgia: '',
      paciente: '',
      medico: '',
      celular: '',
      email: '',
      procedimento: '',
      protese: false,
    });
  });

  it('valores fora da lista passam (o servidor corrige como o PHP: fase → d30, resposta → NULL)', () => {
    const t = Enfermagem.TentativaEntrada.parse({ fase: 'd45', resultado: 'xyz' });
    expect([t.fase, t.resultado]).toEqual(['d45', 'xyz']);
    const q = Enfermagem.QuestionarioEntrada.parse({ febre: '2', secrecao: 'PUS' });
    expect([q.febre, q.secrecao, q.vermelhidao]).toEqual(['2', 'PUS', '']);
  });

  it('recusa o abuso (data com 65 caracteres, nome acima da barreira)', () => {
    expect(Enfermagem.CirurgiaEntrada.safeParse({ dataCirurgia: '9'.repeat(65) }).success).toBe(false);
    expect(
      Enfermagem.CirurgiaEntrada.safeParse({ paciente: 'x'.repeat(Enfermagem.TEXTO_CURTO_MAX_CONTRATO + 1) })
        .success,
    ).toBe(false);
  });

  it('retorno só de 60 ou 90 dias; id da cirurgia positivo', () => {
    expect(Enfermagem.ParamRetorno.safeParse({ id: '5', dias: '60' }).success).toBe(true);
    expect(Enfermagem.ParamRetorno.safeParse({ id: '5', dias: '30' }).success).toBe(false);
    expect(Enfermagem.ParamIdCirurgia.safeParse({ id: '0' }).success).toBe(false);
  });

  it('exclusão sem confirmação chega vazia (o servidor recusa sem EXCLUIR, PE3)', () => {
    expect(Enfermagem.ExclusaoEntrada.parse({})).toEqual({ confirmacao: '' });
    expect(Enfermagem.CONFIRMACAO_EXCLUSAO).toBe('EXCLUIR');
  });
});

describe('filtro da lista (POST, XE3)', () => {
  it('padrões: sem busca, janela de vigilância, página 1', () => {
    expect(Enfermagem.FiltroCirurgias.parse({})).toEqual({
      busca: '',
      status: '',
      alerta: '',
      protese: '',
      retorno: '',
      procedimento: '',
      medico: '',
      mes: '',
      ano: '',
      todasAsDatas: false,
      pagina: '1',
    });
  });

  it('status desconhecido passa (o servidor devolve lista vazia, como o PHP, EF32)', () => {
    expect(Enfermagem.FiltroCirurgias.parse({ status: 'xyz' }).status).toBe('xyz');
  });
});
