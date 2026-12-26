/**
 * Contratos do RH, parte (b) — vencimentos, agenda, férias, escalas e
 * vacinação (docs/porte-rh.md §19 a §28): rótulos e ENUM iguais aos do PHP e
 * do sql/modules/rh.sql, os textos do PHP presentes no fonte, as funções
 * puras com as bordas que as divergências pedem (XR101, XR109, XR112) e a
 * lista de dias do catálogo comparada com o PHP de verdade. Só dados
 * fictícios.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RH } from '../src';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');
const php = process.env.PHP_BIN ?? 'php';

function arquivosPhp(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return arquivosPhp(p);
    return p.endsWith('.php') ? [p] : [];
  });
}

/**
 * O fonte do módulo RH inteiro e uma cópia "juntada": sem os escapes de
 * aspas e com os literais vizinhos concatenados ('a. ' . 'b' → 'a. b'), para
 * achar os textos que o PHP quebra em várias linhas.
 */
const fonteRh = arquivosPhp(resolve(raiz, 'modules/rh'))
  .map((p) => readFileSync(p, 'utf8'))
  .join('\n');
const fonteRhJunta = fonteRh
  .replaceAll('\\"', '"')
  .replaceAll("\\'", "'")
  .replace(/'\s*\.\s*'/g, '')
  .replace(/"\s*\.\s*"/g, '');
const noFonte = (t: string) => fonteRh.includes(t) || fonteRhJunta.includes(t);

/** Pares chave => rótulo de uma constante `const NOME = [...]` de um arquivo do RH. */
function constanteDoPhp(arquivo: string, nome: string): Record<string, string> {
  const fonte = readFileSync(resolve(raiz, 'modules/rh/app', arquivo), 'utf8');
  const ini = fonte.indexOf(`const ${nome} = [`);
  expect(ini, `${arquivo}: ${nome}`).toBeGreaterThan(-1);
  const bloco = fonte.slice(ini, fonte.indexOf('];', ini));
  return Object.fromEntries(
    [...bloco.matchAll(/'([a-z_]+)'\s*=>\s*'([^']*)'/g)].map((m): [string, string] => [m[1]!, m[2]!]),
  );
}

/** Valores de um ENUM da tabela em sql/modules/rh.sql, na ordem da coluna. */
function enumDoSql(tabela: string, coluna: string): string[] {
  const sql = readFileSync(resolve(raiz, 'sql/modules/rh.sql'), 'utf8');
  const ini = sql.search(new RegExp(`CREATE TABLE IF NOT EXISTS \`?${tabela}\`? \\(`));
  expect(ini, tabela).toBeGreaterThan(-1);
  const bloco = sql.slice(ini, sql.indexOf(') ENGINE', ini));
  const m = new RegExp(`\`?${coluna}\`?\\s+ENUM\\(([^)]*)\\)`, 'i').exec(bloco);
  expect(m, `${tabela}.${coluna}`).not.toBeNull();
  return [...m![1]!.matchAll(/'([^']*)'/g)].map((x) => x[1]!);
}

describe('rótulos e ENUM iguais ao PHP e ao SQL', () => {
  it('vacinas: categorias, situações e status das solicitações', () => {
    expect(RH.ROTULOS_CATEGORIA_VACINA).toEqual(constanteDoPhp('models/Vaccine.php', 'CATEGORIES'));
    expect(Object.keys(constanteDoPhp('models/Vaccine.php', 'STATUS_LABELS'))).toEqual([
      ...RH.SITUACOES_VACINA,
    ]);
    expect(RH.ROTULOS_SITUACAO_VACINA).toEqual(constanteDoPhp('models/Vaccine.php', 'STATUS_LABELS'));
    expect(RH.ROTULOS_STATUS_SOLICITACAO_VACINA).toEqual(
      constanteDoPhp('models/VaccineRequest.php', 'STATUS_LABELS'),
    );
    expect(RH.ROTULO_ESQUEMA_PREVIO).toBe(
      /PRIOR_SCHEME_LABEL = '([^']*)'/.exec(
        readFileSync(resolve(raiz, 'modules/rh/app/models/Vaccine.php'), 'utf8'),
      )![1],
    );
  });

  it('férias: rótulos dos status', () => {
    expect(RH.ROTULOS_STATUS_FERIAS).toEqual(constanteDoPhp('models/Vacation.php', 'STATUS_LABELS'));
  });

  it('ENUM das colunas na ordem do sql/modules/rh.sql', () => {
    expect([...RH.STATUS_FERIAS]).toEqual(enumDoSql('rh_vacations', 'status'));
    expect([...RH.TIPOS_ESCALA]).toEqual(enumDoSql('rh_shifts', 'type'));
    expect([...RH.SITUACOES_ESCALA]).toEqual(enumDoSql('rh_shifts', 'status'));
    expect([...RH.CATEGORIAS_VACINA]).toEqual(enumDoSql('rh_vaccines', 'category'));
    expect([...RH.TIPOS_REGISTRO_VACINA]).toEqual(enumDoSql('rh_employee_vaccines', 'kind'));
    expect([...RH.TIPOS_SOLICITACAO_VACINA]).toEqual(enumDoSql('rh_vaccine_requests', 'kind'));
    expect([...RH.STATUS_SOLICITACAO_VACINA]).toEqual(enumDoSql('rh_vaccine_requests', 'status'));
    expect([...RH.TIPOS_VENCIMENTO]).toEqual(enumDoSql('rh_expirations', 'type'));
    expect([...RH.TIPOS_EVENTO_AGENDA]).toEqual(enumDoSql('rh_schedules', 'event_type'));
  });
});

describe('textos da parte (b)', () => {
  const X = '\u2063';
  const N = 987654;
  const ISO = '9999-08-07';
  const BR = '07/08/9999';
  const qualquer = X as never;

  /** Pedaços fixos de um texto montado (sem os valores de teste), com 4+ caracteres. */
  function pedacos(texto: string): string[] {
    return texto
      .split(new RegExp(`${X}|${N}|${ISO}|${BR.replaceAll('/', '\\/')}`))
      .filter((p) => p.trim().length >= 4);
  }

  /**
   * Textos que o PHP monta com partes condicionais (`cond ? ' a ' : ''`):
   * conferidos pelos pedaços literais do PHP, que a montagem do app usa.
   */
  const PEDACOS_DO_PHP: Record<string, string[]> = {
    avisoFeriasDecididasMensagem: ['Sua solicitação de férias (', ') foi '],
    avisoPedidoVacinaMensagem: ['O RH solicita o comprovante de vacinação', ' até '],
    avisoRotinaVacinaMensagemRh: ['confira o registro da última dose.', ' venceu em ', ' vence em '],
    avisoRotinaVacinaMensagemFuncionario: [
      'Sua vacina ',
      ' precisa ser conferida pelo RH',
      ' venceu em ',
      ' vence em ',
      '. Envie o comprovante da renovação pela Minha Área.',
    ],
  };

  /** Uma chamada de exemplo para cada texto montado (valores de teste no lugar dos dados). */
  function exemplos(chave: string, f: (...a: never[]) => string): string[] {
    switch (chave) {
      case 'avisoFeriasDecididasMensagem':
        return [f(ISO as never, ISO as never, X as never, X as never)];
      case 'avisoPedidoVacinaTitulo':
        return [f('renovacao' as never, qualquer), f('pendente' as never, qualquer)];
      case 'avisoPedidoVacinaMensagem':
        return [f(ISO as never, X as never), f(null as never, null as never)];
      case 'avisoRotinaVacinaTitulo':
        return [f('vencendo' as never, qualquer), f('vencida' as never, qualquer)];
      case 'avisoRotinaVacinaMensagemRh':
        return [
          f(qualquer, qualquer, 'vencendo' as never, ISO as never, null as never),
          f(qualquer, qualquer, 'vencida' as never, ISO as never, null as never),
          f(qualquer, qualquer, 'vencida' as never, null as never, null as never),
        ];
      case 'avisoRotinaVacinaMensagemFuncionario':
        return [
          f(qualquer, 'vencendo' as never, ISO as never),
          f(qualquer, 'vencida' as never, ISO as never),
          f(qualquer, 'vencida' as never, null as never),
        ];
      default: {
        // parâmetros que viram data (…Iso) recebem a data de teste; números, o número de teste
        const nomes = /^\(([^)]*)\)/.exec(f.toString())?.[1] ?? '';
        const args = nomes
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean)
          .map((n) => (/Iso\b/.test(n) ? ISO : /^(n|dias)\b/.test(n) ? N : X));
        return [f(...(args as never[]))];
      }
    }
  }

  it('todo texto que não é só do app está no fonte do PHP', () => {
    const soDoApp = new Set<string>(RH.CHAVES_SO_DO_APP_PARTE_B);
    const faltando: string[] = [];
    for (const [chave, valor] of Object.entries(RH.MENSAGENS_RH_B)) {
      if (soDoApp.has(chave)) continue;
      const textos =
        PEDACOS_DO_PHP[chave] ??
        (typeof valor === 'string'
          ? // o rótulo do esquema anterior entra no PHP pela constante (conferida acima)
            valor.split(RH.ROTULO_ESQUEMA_PREVIO).filter((p) => p.trim().length >= 4)
          : exemplos(chave, valor as never).flatMap(pedacos));
      for (const t of textos) if (!noFonte(t)) faltando.push(`${chave}: ${t}`);
    }
    expect(faltando).toEqual([]);
  });

  it('os pedaços conferidos no PHP são os que a montagem do app usa', () => {
    const amostras: Record<string, string[]> = {
      avisoFeriasDecididasMensagem: [
        RH.MENSAGENS_RH_B.avisoFeriasDecididasMensagem('2026-07-01', '2026-07-10', 'aprovada', ''),
      ],
      avisoPedidoVacinaMensagem: [RH.MENSAGENS_RH_B.avisoPedidoVacinaMensagem('2026-07-01', null)],
      avisoRotinaVacinaMensagemRh: [
        RH.MENSAGENS_RH_B.avisoRotinaVacinaMensagemRh('F', 'V', 'vencendo', '2026-07-01', null),
        RH.MENSAGENS_RH_B.avisoRotinaVacinaMensagemRh('F', 'V', 'vencida', '2026-07-01', null),
        RH.MENSAGENS_RH_B.avisoRotinaVacinaMensagemRh('F', 'V', 'vencida', null, null),
      ],
      avisoRotinaVacinaMensagemFuncionario: [
        RH.MENSAGENS_RH_B.avisoRotinaVacinaMensagemFuncionario('V', 'vencendo', '2026-07-01'),
        RH.MENSAGENS_RH_B.avisoRotinaVacinaMensagemFuncionario('V', 'vencida', '2026-07-01'),
        RH.MENSAGENS_RH_B.avisoRotinaVacinaMensagemFuncionario('V', 'vencida', null),
      ],
    };
    for (const [chave, pedacosPhp] of Object.entries(PEDACOS_DO_PHP)) {
      const juntos = amostras[chave]!.join('|');
      for (const p of pedacosPhp) expect(juntos, `${chave}: ${p}`).toContain(p);
    }
    expect(RH.MENSAGENS_RH_B.avisoPedidoVacinaMensagem('2026-07-01', 'Traga o cartão.')).toBe(
      'O RH solicita o comprovante de vacinação até 01/07/2026. Traga o cartão.',
    );
    expect(RH.MENSAGENS_RH_B.avisoPedidoVacinaMensagem(null, null)).toBe(
      'O RH solicita o comprovante de vacinação.',
    );
  });

  it('os textos só do app não estão no PHP (senão não seriam divergência)', () => {
    for (const chave of RH.CHAVES_SO_DO_APP_PARTE_B) {
      expect(noFonte(RH.MENSAGENS_RH_B[chave]), chave).toBe(false);
    }
  });

  it('os rótulos das listas de dias são os da mensagem do catálogo no PHP', () => {
    for (const rotulo of Object.values(RH.ROTULOS_LISTAS_DE_DIAS)) expect(noFonte(rotulo), rotulo).toBe(true);
  });

  it('nenhum texto de aviso ou e-mail leva CID, dispensa ou sorologia (DR120)', () => {
    const avisos = Object.entries(RH.MENSAGENS_RH_B).filter(([c]) => /^(aviso|email)/.test(c));
    for (const [chave, valor] of avisos) {
      const textos = typeof valor === 'string' ? [valor] : exemplos(chave, valor);
      for (const t of textos) expect(t, chave).not.toMatch(/\bCID\b|dispensa|sorolog|reagente/i);
    }
  });
});

describe('vencimentos', () => {
  it('situação pela data sem hora (DR101, XR101): bordas de ontem, hoje, amanhã e do alerta', () => {
    const hoje = '2026-03-10';
    const s = (vence: string, alerta = 30) => RH.situacaoDoVencimento(vence, alerta, hoje);
    expect(s('2026-03-09')).toEqual({ situacao: 'vencido', dias: -1 });
    expect(s('2026-03-10')).toEqual({ situacao: 'proximo', dias: 0 });
    expect(s('2026-03-11')).toEqual({ situacao: 'proximo', dias: 1 });
    expect(s('2026-04-09')).toEqual({ situacao: 'proximo', dias: 30 });
    expect(s('2026-04-10')).toEqual({ situacao: 'valido', dias: 31 });
    expect(RH.seloDoVencimento(s('2026-03-10'))).toBe('Vence em 0d');
    expect(RH.seloDoVencimento(s('2026-03-11'))).toBe('Vence em 1d');
    expect(RH.seloDoVencimento(s('2026-03-09'))).toBe('Vencido');
    expect(RH.seloDoVencimento(s('2026-12-31'))).toBe('Válido');
    // virada do horário de verão de outros fusos não muda a conta (UTC puro)
    expect(RH.diasEntre('2026-02-28', '2026-03-01')).toBe(1);
    expect(RH.diasEntre('2028-02-28', '2028-03-01')).toBe(2);
  });

  it('tipo na lista e no CSV como o PHP', () => {
    expect(RH.tipoNaLista('aso_periodico')).toBe('Aso periodico');
    expect(RH.tipoNoCsv('conselho_regional')).toBe('conselho regional');
  });

  it('dias de alerta: ausente vale 30, vazio vale 1 (max(1, 0)), teto do app', () => {
    const base = { employee_id: '1', type: 'outro', title: 'Teste', expiry_date: '2026-01-01' };
    expect(RH.VencimentoEntrada.parse(base).alert_days).toBe(30);
    expect(RH.VencimentoEntrada.parse({ ...base, alert_days: '' }).alert_days).toBe(1);
    expect(RH.VencimentoEntrada.parse({ ...base, alert_days: '-5' }).alert_days).toBe(1);
    expect(RH.VencimentoEntrada.parse({ ...base, alert_days: '45' }).alert_days).toBe(45);
    expect(RH.VencimentoEntrada.parse({ ...base, alert_days: '999999' }).alert_days).toBe(
      RH.LIMITES_PARTE_B.diasAlertaMaximo,
    );
  });
});

describe('férias', () => {
  it('bloco na agenda: título do PHP, leitura do título antigo e LIKE só do próprio bloco (DR109, XR109)', () => {
    expect(RH.tituloDoBlocoDeFerias('Pessoa Teste', 21)).toBe('Ferias: Pessoa Teste [vac:21]');
    expect(RH.tituloDoBlocoDeFerias('', 3)).toBe('Ferias: Funcionario [vac:3]');
    expect(RH.idDasFeriasNoTitulo('Ferias: Pessoa Teste [vac:21]')).toBe(21);
    expect(RH.idDasFeriasNoTitulo('Ferias: Nome com [colchetes] [vac:7]')).toBe(7);
    expect(RH.idDasFeriasNoTitulo('Ferias: Pessoa [vac:21] extra')).toBeNull();
    expect(RH.idDasFeriasNoTitulo('Férias: Pessoa [vac:21]')).toBeNull();
    expect(RH.idDasFeriasNoTitulo('Ferias: Pessoa [vac:0]')).toBeNull();
    expect(RH.likeDoBlocoDeFerias(1)).toBe('Ferias: % [vac:1]');
    // o LIKE do app não pega o bloco das férias 10 nem 21 (o do PHP, 'Ferias:%1%', pegava)
    const like = (padrao: string, t: string) =>
      new RegExp(`^${padrao.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('%', '.*')}$`, 's').test(t);
    for (const t of ['Ferias: A [vac:10]', 'Ferias: B [vac:21]', 'Ferias: C1 [vac:2]'])
      expect(like(RH.likeDoBlocoDeFerias(1), t), t).toBe(false);
    expect(like(RH.likeDoBlocoDeFerias(1), 'Ferias: D [vac:1]')).toBe(true);
  });

  it('dias de gozo como o DateTime::diff do PHP (+1, mínimo 1, em módulo)', () => {
    expect(RH.diasDeGozo('2026-07-01', '2026-07-30')).toBe(30);
    expect(RH.diasDeGozo('2026-07-01', '2026-07-01')).toBe(1);
    expect(RH.diasDeGozo('2026-07-30', '2026-07-01')).toBe(30);
    expect(RH.diasDeGozo('2026-02-20', '2026-03-05')).toBe(14);
  });

  it('formulário: parcela presa em 1..3, status vazio é planejada; decisão e pedido', () => {
    const f = RH.FeriasEntrada.parse({
      employee_id: '2',
      start_date: '2026-07-01',
      end_date: '2026-07-10',
      installment: '9',
    });
    expect(f.installment).toBe(3);
    expect(f.status).toBe('planejada');
    expect(RH.FeriasEntrada.parse({ installment: '0' }).installment).toBe(1);
    expect(RH.coletaDasFerias(f)).toEqual({
      dias: 10,
      periodoInicio: '2026-07-01',
      periodoFim: '2026-07-10',
    });
    expect(RH.DecisaoFeriasEntrada.parse({ decision: 'aprovar' }).decision).toBe('aprovada');
    expect(RH.DecisaoFeriasEntrada.parse({ decision: 'qualquer' }).decision).toBe('rejeitada');
    expect(RH.DecisaoFeriasEntrada.parse({}).decision).toBe('rejeitada');
    expect(RH.PedidoFeriasEntrada.parse({ sold_days: '15' }).sold_days).toBe(10);
    expect(RH.PedidoFeriasEntrada.parse({ sold_days: '-3' }).sold_days).toBe(0);
    expect([...RH.PedidoFeriasEntrada.parse({ notes: 'é'.repeat(1200) }).notes]).toHaveLength(1000);
  });
});

describe('escalas', () => {
  it('conflito considera o plantão que vira o dia (XR112) e mantém o resultado do PHP no mesmo dia', () => {
    const e = (data: string, inicio: string, fim: string) => ({ data, inicio, fim });
    // mesmo dia, sem virada: o mesmo que `start < fim AND end > início`
    expect(RH.escalasConflitam(e('2026-05-01', '07:00', '19:00'), e('2026-05-01', '18:00', '20:00'))).toBe(
      true,
    );
    expect(RH.escalasConflitam(e('2026-05-01', '07:00', '13:00'), e('2026-05-01', '13:00', '19:00'))).toBe(
      false,
    );
    // 19:00–07:00 cruza com 06:00–12:00 do dia seguinte (o PHP não via)
    expect(RH.escalasConflitam(e('2026-05-01', '19:00', '07:00'), e('2026-05-02', '06:00', '12:00'))).toBe(
      true,
    );
    expect(RH.escalasConflitam(e('2026-05-01', '19:00', '07:00'), e('2026-05-02', '07:00', '19:00'))).toBe(
      false,
    );
    // dois noturnos no mesmo dia
    expect(RH.escalasConflitam(e('2026-05-01', '19:00', '07:00'), e('2026-05-01', '22:00', '06:00'))).toBe(
      true,
    );
    expect(
      RH.intervaloDaEscala('2026-05-01', '19:00', '07:00')[1] -
        RH.intervaloDaEscala('2026-05-01', '19:00', '07:00')[0],
    ).toBe(720);
  });

  it('mês da escala mensal (D11) e mês por extenso', () => {
    expect(RH.mesDaEscala('2026-09', '2026-01')).toBe('2026-09');
    expect(RH.mesDaEscala('2026-13', '2026-01')).toBe('2026-01');
    expect(RH.mesDaEscala('1899-12', '2026-01')).toBe('2026-01');
    expect(RH.mesDaEscala('2026-09\n', '2026-01')).toBe('2026-01');
    expect(RH.mesDaEscala(['2026-09'], '2026-01')).toBe('2026-01');
    expect(RH.mesPorExtenso('2026-03')).toBe('março de 2026');
  });

  it('horário de escala HH:MM ou HH:MM:SS de 24 horas', () => {
    for (const h of ['00:00', '07:00', '23:59', '19:00:00']) expect(RH.horaDeEscalaValida(h), h).toBe(true);
    for (const h of ['24:00', '7:00', '19:60', '19h', '']) expect(RH.horaDeEscalaValida(h), h).toBe(false);
  });
});

describe('vacinação', () => {
  it('lista de dias do catálogo igual ao Vaccine::normalizeDayList do PHP', () => {
    const casos = [
      '',
      '   ',
      '0,30,180',
      ' 0 , 30 ,180 ',
      '0,\t30\n,180',
      '00,030,0180',
      '1,2,3,4,5,6,7,8,9,10',
      '1,2,3,4,5,6,7,8,9,10,11',
      '12345',
      '0,30,',
      ',0',
      '0;30',
      '-1,30',
      '1.5',
      '١٢',
      '0,\u00a030',
    ];
    const codigo =
      'abstract class Model {} require $argv[1]; $c = json_decode(stream_get_contents(STDIN), true);' +
      'echo json_encode(array_map(fn ($s) => Vaccine::normalizeDayList($s), $c));';
    const saida = execFileSync(php, ['-r', codigo, resolve(raiz, 'modules/rh/app/models/Vaccine.php')], {
      input: JSON.stringify(casos),
      encoding: 'utf8',
    });
    expect(casos.map((c) => RH.normalizarListaDeDias(c))).toEqual(JSON.parse(saida));
  });

  it('nome curto da coluna do painel (mb_strimwidth 14) e símbolo da célula', () => {
    expect(RH.nomeCurtoDaVacina('Hepatite B')).toBe('Hepatite B');
    expect(RH.nomeCurtoDaVacina('Dupla adulto (dT)')).toBe('Dupla adulto …');
    expect(RH.nomeCurtoDaVacina('Influenza sazo')).toBe('Influenza sazo');
    expect(RH.simboloDaSituacaoVacina('incompleta', 1, 3)).toBe('1/3');
    expect(RH.simboloDaSituacaoVacina('vencida', 3, 3)).toBe('✗');
  });

  it('registro: tipo fora da lista vira dose, dose presa em 0..20', () => {
    const r = RH.RegistroVacinaEntrada.parse({
      employee_id: '1',
      vaccine_id: '2',
      kind: 'outra',
      dose_number: '99',
    });
    expect(r.kind).toBe('dose');
    expect(r.dose_number).toBe(20);
    expect(RH.RegistroVacinaEntrada.parse({ kind: 'esquema_previo', dose_number: '-1' })).toMatchObject({
      kind: 'esquema_previo',
      dose_number: 0,
    });
  });
});
