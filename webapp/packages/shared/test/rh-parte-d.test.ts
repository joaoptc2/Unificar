/**
 * Contratos do RH, parte (d) — Minha Área, solicitações, brindes, painel e
 * busca (docs/porte-rh-parte-d.md): rótulos e ENUM iguais aos do PHP e do
 * sql/modules/rh.sql, os textos do PHP presentes no fonte, as funções puras
 * (entrada sem laço, transições do resgate, selo de prazo, mês do gráfico) e
 * os itens estritos da busca (sem CPF nem e-mail). Só dados fictícios.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RH } from '../src';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '../../../..');

function arquivosPhp(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return arquivosPhp(p);
    return p.endsWith('.php') ? [p] : [];
  });
}
const ler = (rel: string) => readFileSync(resolve(raiz, rel), 'utf8');
const fonteRh = arquivosPhp(resolve(raiz, 'modules/rh'))
  .map((p) => readFileSync(p, 'utf8'))
  .join('\n')
  .replaceAll('\\"', '"')
  .replaceAll("\\'", "'");
const sqlRh = ler('sql/modules/rh.sql');
const enumDaColuna = (tabela: string, coluna: string): string[] => {
  const bloco = sqlRh.slice(sqlRh.indexOf(`CREATE TABLE IF NOT EXISTS \`${tabela}\``));
  const m = new RegExp('`' + coluna + '`\\s+ENUM\\(([^)]*)\\)', 'i').exec(bloco);
  return m ? [...m[1]!.matchAll(/'([^']*)'/g)].map((x) => x[1]!) : [];
};

describe('rótulos e ENUM iguais aos do PHP', () => {
  it('tipos e status da solicitação (M/EmployeeRequest.php e rh.sql)', () => {
    const m = ler('modules/rh/app/models/EmployeeRequest.php');
    for (const [k, v] of Object.entries(RH.ROTULOS_TIPO_SOLICITACAO)) {
      expect(m).toMatch(new RegExp(`'${k}'\\s*=>\\s*'${v}'`));
    }
    for (const [k, v] of Object.entries(RH.ROTULOS_STATUS_SOLICITACAO)) {
      expect(m).toMatch(new RegExp(`'${k}'\\s*=>\\s*'${v}'`));
    }
    expect(enumDaColuna('rh_requests', 'type')).toEqual([...RH.TIPOS_SOLICITACAO]);
    expect(enumDaColuna('rh_requests', 'status')).toEqual([...RH.STATUS_SOLICITACAO]);
    expect(RH.TIPOS_SOLICITACAO_DO_FORMULARIO).not.toContain('ferias');
  });

  it('status, rótulos e selos do resgate (M/RewardRedemption.php e rh.sql)', () => {
    const m = ler('modules/rh/app/models/RewardRedemption.php');
    for (const s of RH.STATUS_RESGATE) {
      const r = RH.ROTULOS_STATUS_RESGATE[s];
      const c = RH.SELOS_STATUS_RESGATE[s];
      expect(m).toMatch(new RegExp(`'${s}'\\s*=>\\s*\\['${r}',\\s*'${c}'\\]`));
    }
    expect(enumDaColuna('rh_reward_redemptions', 'status')).toEqual([...RH.STATUS_RESGATE]);
  });

  it('abas da Minha Área na ordem e com os ícones do PHP (V/my/index.php)', () => {
    const v = ler('modules/rh/app/views/my/index.php');
    let ultimo = -1;
    for (const a of RH.ABAS_MINHA_AREA) {
      const pos = v.indexOf(`${a.icone}"></i> ${a.rotulo}`);
      expect(pos, a.id).toBeGreaterThan(ultimo);
      ultimo = pos;
      if (a.perm) expect(v).toContain(`'${a.perm}'`);
    }
    expect(RH.ABAS_MINHA_AREA_PARTE_D).toEqual(['inicio', 'ferias', 'solicitacoes', 'brindes', 'vacinas']);
  });

  it('grupos da busca com os rótulos, ícones e permissões do PHP (C/SearchController.php)', () => {
    const c = ler('modules/rh/app/controllers/SearchController.php');
    for (const g of RH.GRUPOS_BUSCA_RH) {
      expect(c).toContain(`'label' => '${g.rotulo}'`);
      expect(c).toContain(`'icon'  => '${g.icone}'`);
      for (const p of g.perms) expect(c).toContain(`core_can('${p}')`);
    }
  });
});

describe('textos do PHP presentes no fonte', () => {
  it('mensagens fixas', () => {
    // Sem as tags: "Férias são solicitadas na aba <a …>Férias</a>." (V/my/index.php:257).
    const semTags = fonteRh.replace(/<[^>]+>/g, '');
    for (const [k, t] of Object.entries(RH.MENSAGENS_RH_D)) {
      expect(fonteRh.includes(t) || semTags.includes(t), k).toBe(true);
    }
  });
  it('textos da busca (A/global-search.js e o modal)', () => {
    const js = ler('assets/rh/global-search.js') + fonteRh;
    for (const [k, t] of Object.entries(RH.MENSAGENS_BUSCA_RH)) expect(js, k).toContain(t);
  });
  it('mensagens com valores e links dos avisos', () => {
    expect(fonteRh).toContain(RH.resgateSolicitado('{$cost}'));
    expect(fonteRh).toContain(RH.saldoInsuficiente('{$available}', '{$cost}'));
    for (const [k, l] of Object.entries(RH.LINKS_AVISOS_RH_D)) expect(fonteRh, k).toContain(`'${l}'`);
    expect(RH.tituloSolicitacaoRespondida('em_analise', 'Assunto fictício')).toBe(
      'Solicitação em análise: Assunto fictício',
    );
    expect(RH.solicitacaoRespondida('aprovada')).toBe('Solicitação aprovada.');
    expect(RH.tituloBrindeRespondido('rejeitada', 'Caneca')).toBe('Brinde recusado: Caneca');
    expect(RH.mensagemBrindeRespondido('cancelada')).toBe('Seu resgate foi cancelado.');
  });
  it('rótulo do mês do gráfico igual ao strftime_safe', () => {
    expect(RH.rotuloMesCurto('2026-01')).toBe('Jan/26');
    expect(RH.rotuloMesCurto('2027-12')).toBe('Dez/27');
    expect(ler('modules/rh/app/controllers/DashboardController.php')).toContain("12=>'Dez'");
  });
});

describe('funções puras', () => {
  it('entrada do RH sem laço (DR304)', () => {
    const casos: [boolean, boolean, string | null, string][] = [
      [true, true, '/rh/funcionarios', '/rh/painel'],
      [true, false, null, '/rh/painel'],
      [false, true, '/rh/funcionarios', '/rh/minha-area'],
      [false, true, null, '/rh/minha-area'],
      [false, false, '/rh/funcionarios', '/rh/funcionarios'],
      [false, false, '/rh', '/'],
      [false, false, '/rh/', '/'],
      [false, false, null, '/'],
    ];
    for (const [podePainel, podeMinhaArea, primeiroItemDoMenu, esperado] of casos) {
      const destino = RH.destinoDaEntradaRh({ podePainel, podeMinhaArea, primeiroItemDoMenu });
      expect(destino).toBe(esperado);
      expect(destino).not.toBe('/rh');
    }
  });

  it('aba inicial (C/MyController.php:56)', () => {
    expect(RH.abaInicialValida('brindes')).toBe('brindes');
    expect(RH.abaInicialValida('Brin-des')).toBe('inicio');
    expect(RH.abaInicialValida('bri"ndes')).toBe('brindes');
    expect(RH.abaInicialValida('xyz')).toBe('inicio');
    expect(RH.abaInicialValida(undefined)).toBe('inicio');
  });

  it('transições do resgate (C/RewardController.php:166-173)', () => {
    const esperado: Record<string, Record<string, string | null>> = {
      pendente: { aprovar: 'aprovada', rejeitar: 'rejeitada', cancelar: 'cancelada', entregar: null },
      aprovada: { aprovar: null, rejeitar: 'rejeitada', cancelar: 'cancelada', entregar: 'entregue' },
      entregue: { aprovar: null, rejeitar: null, cancelar: null, entregar: null },
      rejeitada: { aprovar: null, rejeitar: null, cancelar: null, entregar: null },
      cancelada: { aprovar: null, rejeitar: null, cancelar: null, entregar: null },
    };
    for (const s of RH.STATUS_RESGATE) {
      for (const a of RH.ACOES_RESGATE)
        expect(RH.proximoStatusDoResgate(s, a), `${s}/${a}`).toBe(esperado[s]![a]);
    }
    expect(RH.proximoStatusDoResgate('pendente', 'toString')).toBeNull();
  });

  it('saldo e selo de prazo por dias de calendário (XR312)', () => {
    expect(RH.saldoDisponivel(100, 30)).toBe(70);
    expect(RH.saldoDisponivel(10, 30)).toBe(-20);
    expect(RH.diasAte('2026-12-26', '2026-12-27')).toBe(1);
    expect(RH.diasAte('2026-12-31', '2027-01-01')).toBe(1);
    expect(RH.diasAte('2026-03-01', '2026-02-28')).toBe(-1);
    expect(RH.seloDePrazo(-1)).toEqual({ texto: 'Vencido', classe: 'bg-danger' });
    expect(RH.seloDePrazo(0)).toEqual({ texto: 'Em 0d', classe: 'bg-warning text-dark' });
    expect(RH.seloDePrazo(7).classe).toBe('bg-warning text-dark');
    expect(RH.seloDePrazo(8)).toEqual({ texto: 'Em 8d', classe: 'bg-secondary' });
  });

  it('blocos do painel: ordem, cache e parte (DR303, DR308)', () => {
    const ids = RH.BLOCOS_PAINEL_RH.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    const daC = RH.BLOCOS_PAINEL_RH.filter((b) => b.parte === 'c').map((b) => b.id);
    expect(daC).toEqual(['vagas_abertas', 'denuncias_abertas', 'aniversariantes', 'candidatos_por_status']);
    for (const b of RH.BLOCOS_PAINEL_RH) {
      if (b.cache === 'proprio') expect(b.perm, b.id).not.toBeNull();
    }
    expect(RH.BLOCOS_PAINEL_RH.find((b) => b.id === 'notificacoes_nao_lidas')?.cache).toBe('usuario');
  });
});

describe('entradas', () => {
  it('nova solicitação: tipo fechado e tetos em caracteres (XR305, XR306)', () => {
    const ok = RH.NovaSolicitacaoEntrada.safeParse({
      tipo: 'declaracao',
      assunto: '  Declaração de vínculo  ',
    });
    expect(ok.success && ok.data.assunto).toBe('Declaração de vínculo');
    expect(RH.NovaSolicitacaoEntrada.safeParse({ tipo: 'ferias', assunto: 'x' }).success).toBe(false);
    expect(RH.NovaSolicitacaoEntrada.safeParse({ tipo: 'outro', assunto: '   ' }).success).toBe(false);
    expect(RH.NovaSolicitacaoEntrada.safeParse({ tipo: 'outro', assunto: '😀'.repeat(200) }).success).toBe(
      true,
    );
    expect(RH.NovaSolicitacaoEntrada.safeParse({ tipo: 'outro', assunto: 'a'.repeat(201) }).success).toBe(
      false,
    );
    expect(
      RH.NovaSolicitacaoEntrada.safeParse({ tipo: 'outro', assunto: 'a', corpo: 'b'.repeat(4001) }).success,
    ).toBe(false);
    expect(
      RH.NovaSolicitacaoEntrada.safeParse({ tipo: 'outro', assunto: 'a', requested_by: 1 }).success,
    ).toBe(false);
  });

  it('resposta da solicitação e do resgate', () => {
    expect(RH.RespostaSolicitacaoEntrada.safeParse({ status: 'pendente' }).success).toBe(false);
    expect(
      RH.RespostaSolicitacaoEntrada.safeParse({ status: 'aprovada', resposta: 'x'.repeat(2000) }).success,
    ).toBe(true);
    expect(
      RH.RespostaSolicitacaoEntrada.safeParse({ status: 'aprovada', resposta: 'x'.repeat(2001) }).success,
    ).toBe(false);
    expect(
      RH.RespostaResgateEntrada.safeParse({ acao: 'entregar', resposta: 'x'.repeat(1000) }).success,
    ).toBe(true);
    expect(RH.RespostaResgateEntrada.safeParse({ acao: 'apagar' }).success).toBe(false);
    expect(RH.ResgateEntrada.safeParse({ notes: 'x' }).success).toBe(false);
  });

  it('formulário do brinde (C/RewardController.php:95-116)', () => {
    const b = RH.BrindeEntrada.parse({ nome: ' Caneca ', custo: '50', estoque: '', ativo: 'on' });
    expect(b).toEqual({
      nome: 'Caneca',
      custo: 50,
      descricao: '',
      estoque: null,
      ativo: true,
      removerImagem: false,
    });
    expect(RH.BrindeEntrada.parse({ nome: 'Caneca', custo: '5', estoque: '-3' }).estoque).toBe(0);
    expect(RH.BrindeEntrada.safeParse({ nome: 'Caneca', custo: '0' }).success).toBe(false);
    expect(RH.BrindeEntrada.safeParse({ nome: '', custo: '10' }).success).toBe(false);
    expect(RH.BrindeEntrada.safeParse({ nome: 'n'.repeat(151), custo: '10' }).success).toBe(false);
  });

  it('busca: termo de 2 a 100 e itens sem dado pessoal (XR309, XR310)', () => {
    expect(RH.BuscaEntrada.safeParse({ termo: ' a ' }).success).toBe(false);
    expect(RH.BuscaEntrada.safeParse({ termo: 'ab' }).success).toBe(true);
    expect(RH.BuscaEntrada.safeParse({ termo: 'a'.repeat(101) }).success).toBe(false);
    const item = { titulo: 'Pessoa Fictícia', subtitulo: 'Cargo · Setor', url: '/rh/funcionarios/1' };
    expect(RH.ItemBusca.safeParse(item).success).toBe(true);
    for (const extra of [
      { cpf: '000.000.001-91' },
      { email: 'pessoa@example.com' },
      { telefone: '0' },
      { nascimento: '2000-01-01' },
    ]) {
      expect(RH.ItemBusca.safeParse({ ...item, ...extra }).success).toBe(false);
    }
  });
});
