/**
 * Contratos da Manutenção, parte (b) (docs/porte-manutencao.md §18.9): o
 * JSON dos itens igual ao do PHP (json_encode com JSON_UNESCAPED_UNICODE,
 * conferido no PHP de verdade), as linhas do texto como o preg_split do
 * PHP, os dois formatos do checked_items (DM107), a conformidade (XM109) e
 * o que cada contrato aceita, recusa e completa. Os diferenciais em lote
 * (golden do calcNextDate, rotina inteira) ficam na etapa API (§18.7).
 */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { Manutencao } from '../src';

const M = Manutencao;

/** Roda um trecho no PHP de verdade com a entrada em JSON e devolve a saída. */
function php(codigo: string, entrada: unknown): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    ['-r', `$e = json_decode(stream_get_contents(STDIN), true); ${codigo}`],
    { input: JSON.stringify(entrada), encoding: 'utf8' },
  );
}

describe('JSON e linhas como o PHP (itens do checklist, locais da rota)', () => {
  const casos: string[][] = [
    ['Piso', 'Maçanetas e corrimãos'],
    ['a/b', 'c\\d', 'aspas "duplas"', "aspas 'simples'"],
    ['tab\tno meio', 'separador\u2028de linha', 'parágrafo\u2029', 'emoji 😀', '<script>&amp;'],
    [],
  ];
  for (const itens of casos) {
    it(`json_encode(${JSON.stringify(itens).slice(0, 40)}) igual`, () => {
      expect(M.jsonComoPhp(itens)).toBe(php('echo json_encode($e, JSON_UNESCAPED_UNICODE);', itens));
    });
  }

  it('as marcações gravadas pelo PHP (lista de 0/1) e o formato do app', () => {
    expect(M.jsonComoPhp([1, 0, 1])).toBe(
      php('echo json_encode(array_values(array_map("intval", $e)));', ['1', '0', '1']),
    );
  });

  const textos = ['  Piso \r\n\r\n Paredes\n\tTeto\t\n', 'só um', '', '\r\n', 'a\rb\nc'];
  for (const t of textos) {
    it(`linhas de ${JSON.stringify(t)} como o preg_split + trim do PHP`, () => {
      const esperado = JSON.parse(
        php(
          '$o = []; foreach (preg_split("/\\r?\\n/", trim($e)) as $l) { $l = trim($l); if ($l !== "") $o[] = $l; } echo json_encode($o);',
          t,
        ),
      ) as string[];
      expect(M.linhasDoTexto(t)).toEqual(esperado);
    });
  }
});

describe('checked_items e conformidade da limpeza (DM107, XM109)', () => {
  it('lê o formato do PHP (marcações por posição, sem a cópia dos itens)', () => {
    expect(M.lerMarcacoesLimpeza('[1,0,1]')).toEqual({ itens: null, marcados: [1, 0, 1] });
    expect(M.lerMarcacoesLimpeza(null)).toEqual({ itens: null, marcados: [] });
    expect(M.lerMarcacoesLimpeza('lixo')).toEqual({ itens: null, marcados: [] });
  });

  it('grava e relê o formato do app, com a cópia dos itens e um 0/1 por item', () => {
    const texto = M.gravarMarcacoesLimpeza(['Piso', 'Pia/ralo'], [1, 7]);
    expect(texto).toBe('{"versao":2,"itens":["Piso","Pia\\/ralo"],"marcados":[0,1]}');
    expect(M.lerMarcacoesLimpeza(texto)).toEqual({ itens: ['Piso', 'Pia/ralo'], marcados: [0, 1] });
  });

  it('conformidade igual ao round do PHP no gesto legítimo e nunca acima de 100', () => {
    for (const [total, marcados] of [
      [3, [0]],
      [3, [0, 1]],
      [8, [0, 1, 2]],
      [200, [0]],
      [7, [0, 1, 2, 3, 4, 5, 6]],
    ] as [number, number[]][]) {
      const esperado = Number(php('echo (int) round($e[1] * 100 / $e[0]);', [total, marcados.length]));
      expect(M.conformidadeLimpeza(total, marcados)).toBe(esperado);
    }
    expect(M.conformidadeLimpeza(2, [0, 1, 2, 3])).toBe(100);
    expect(M.conformidadeLimpeza(0, [0])).toBeNull();
  });

  it('assinatura: só dataURL PNG até 150 000 caracteres', () => {
    const ok = `data:image/png;base64,${'A'.repeat(100)}`;
    expect(M.assinaturaAceita(ok)).toBe(ok);
    expect(M.assinaturaAceita('data:image/jpeg;base64,AAA')).toBeNull();
    expect(M.assinaturaAceita(`data:image/png;base64,${'A'.repeat(150_000)}`)).toBeNull();
    expect(M.assinaturaAceita(undefined)).toBeNull();
  });
});

describe('resultados da inspeção', () => {
  it('lê results e troca status desconhecido por na', () => {
    expect(
      M.lerResultadosInspecao(
        '[{"location":"Bloco A","status":"fail","observation":"vazamento"},{"location":"B","status":"x"}]',
      ),
    ).toEqual([
      { local: 'Bloco A', status: 'fail', observacao: 'vazamento' },
      { local: 'B', status: 'na', observacao: '' },
    ]);
    expect(M.lerResultadosInspecao('{}')).toEqual([]);
  });

  it('ponto: status fora dos três vira na, como o PHP', () => {
    expect(M.PontoInspecaoEntrada.parse({ posicao: 0, status: 'ok' }).status).toBe('na');
    expect(M.PontoInspecaoEntrada.parse({ posicao: 1, status: 'pass' }).status).toBe('pass');
  });
});

describe('contratos da parte (b)', () => {
  it('plano: frequência e status no ENUM (XM104), equipamento pelo (int)', () => {
    expect(M.PlanoEntrada.safeParse({ titulo: 'x', frequencia: 'xyz' }).success).toBe(false);
    const p = M.PlanoEntrada.parse({
      titulo: '  Lubrificar ',
      equipamentoId: '0',
      proximaData: ' 2027-01-31 ',
    });
    expect(p).toMatchObject({
      titulo: 'Lubrificar',
      equipamentoId: null,
      frequencia: 'monthly',
      proximaData: '2027-01-31',
    });
    expect(M.PlanoEdicaoEntrada.safeParse({ titulo: 'x', status: 'pausado' }).success).toBe(false);
  });

  it('calibração: status fora dos quatro vale all; custo com vírgula; resultado fora vira conforme', () => {
    expect(M.FiltroCalibracoes.parse({ status: 'qualquer' }).status).toBe('all');
    expect(M.FiltroCalibracoes.parse({ status: 'overdue', equipamento: '12abc' })).toEqual({
      status: 'overdue',
      equipamento: 12,
    });
    const c = M.CalibracaoEntrada.parse({ custo: '1.234,50', resultado: 'otimo' });
    expect(c.resultado).toBe('conforme');
    expect(c.custo).toBe(Number(php('echo (float) str_replace(",", ".", $e);', '1.234,50')));
  });

  it('calendário: só AAAA-MM de 2000 a 2100', () => {
    expect(M.ConsultaCalendario.parse({ mes: '2026-12' }).mes).toBe('2026-12');
    for (const v of ['2026-13', '1999-12', '2101-01', '2026-1', 'x', undefined]) {
      expect(M.ConsultaCalendario.parse({ mes: v }).mes).toBeNull();
    }
  });

  it('mapa de calor: 30, 90 ou 365; outro vale 30', () => {
    expect(M.ConsultaMapaDeCalor.parse({ periodo: '90' }).periodo).toBe(90);
    expect(M.ConsultaMapaDeCalor.parse({ periodo: '365' }).periodo).toBe(365);
    expect(M.ConsultaMapaDeCalor.parse({ periodo: '7' }).periodo).toBe(30);
  });

  it('estoque: max(0) na peça, max(1) na movimentação, unidade padrão un', () => {
    const p = M.PecaEntrada.parse({ nome: 'Filtro', quantidade: '-3', minimo: '', custoUnitario: '-1' });
    expect(p).toMatchObject({ quantidade: 0, minimo: 0, custoUnitario: 0, unidade: 'un' });
    expect(M.PecaEntrada.parse({ nome: 'Filtro' }).minimo).toBe(5);
    expect(M.MovimentacaoEntrada.parse({ quantidade: '0' }).quantidade).toBe(1);
    expect(M.FiltroEstoque.parse({ saldo: 'qualquer' }).saldo).toBeNull();
  });

  it('técnico: status no ENUM (XM104)', () => {
    expect(M.TecnicoEdicaoEntrada.safeParse({ nome: 'x', status: 'ferias' }).success).toBe(false);
    expect(M.TecnicoEdicaoEntrada.parse({ nome: 'x', status: 'off' }).status).toBe('off');
  });

  it('limpeza: tipo e frequência no ENUM; marcações sem repetição e sem negativos', () => {
    expect(M.ChecklistEntrada.safeParse({ titulo: 'x', tipo: 'outro' }).success).toBe(false);
    const c = M.ChecklistEntrada.parse({ titulo: 'x', itens: ' a \n\n b ' });
    expect(c.itens).toEqual(['a', 'b']);
    const e = M.ExecucaoLimpezaEntrada.parse({ responsavel: ' Ana ', marcados: ['1', 1, -2, '3x'] });
    expect(e.marcados).toEqual([1, 3]);
    expect(M.FiltroExecucoesLimpeza.parse({ de: '2027-02-30', ate: '2027-01-31' })).toMatchObject({
      de: null,
      ate: '2027-01-31',
    });
  });

  it('contagens da rotina: só os nomes fixos (MA223)', () => {
    const ok = {
      atrasos: 0,
      os: 1,
      calibracoes: 2,
      estoque: 3,
      notificacoesApagadas: 4,
      codigos: 5,
      restam: 0,
    };
    expect(M.ContagensRotinaManutencao.parse(ok)).toEqual(ok);
    expect(M.ContagensRotinaManutencao.safeParse({ ...ok, titulo: 1 }).success).toBe(false);
  });
});

describe('textos gravados pela rotina (exatos, M/cron/run.php e notifications.php)', () => {
  const T = M.TEXTOS_ROTINA_MANUTENCAO;
  it('passo 0, aviso de atraso (o texto do GET antigo)', () => {
    expect(T.atraso.mensagem('Troca de filtro', null)).toBe(
      'Manutenção "Troca de filtro" do equipamento "" está atrasada.',
    );
    expect(T.atraso.link(7)).toBe('index.php?m=manutencao&page=maintenance&id=7');
  });
  it('passo 1, preventiva', () => {
    expect(T.preventiva.tituloOs('Lubrificar')).toBe('[Preventiva] Lubrificar');
    expect(T.preventiva.descricaoOs(null, 9)).toBe('\nGerado automaticamente pelo plano de manutenção #9');
    expect(T.preventiva.mensagem('OS-20270131-ABCD', null)).toBe(
      'OS OS-20270131-ABCD criada automaticamente para o equipamento "—".',
    );
    expect(T.preventiva.link(3)).toBe('index.php?m=manutencao&page=service-orders&action=edit&id=3');
  });
  it('passo 2, calibração', () => {
    expect(T.calibracao.vencida.mensagem('Monitor', -3)).toBe(
      'O equipamento "Monitor" está com calibração vencida há 3 dia(s).',
    );
    expect(T.calibracao.urgente.mensagem(0)).toBe('Vence em 0 dia(s). Programe a calibração imediatamente.');
    expect(T.calibracao.linkComEquipamento(T.calibracao.aVencer.link, 5)).toBe(
      'index.php?m=manutencao&page=calibration&status=due_soon&equipment_id=5',
    );
  });
  it('passo 3 e auditoria', () => {
    expect(T.estoque.mensagem(2, 5)).toBe('Quantidade atual: 2 / mínimo: 5.');
    expect(T.auditoria(1, 2, 3, 4)).toBe('os=1 calib=2 stock=3 codes=4');
  });
});
