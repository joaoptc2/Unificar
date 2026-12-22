/**
 * Contratos do Planejamento (docs/porte-planejamento.md §10): catálogos na
 * ordem do PHP, mensagens montadas como o PHP monta, o JSON v1 normalizado
 * e as entradas com os padrões do PHP. A conferência contra o PHP de verdade
 * fica em apps/api/test/diferencial/planejamento-contratos.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { Planejamento as P } from '../src';

describe('catálogos', () => {
  it('na ordem do PHP (lib.php:173-218)', () => {
    expect(P.TipoItem.options).toEqual(['objective', 'goal', 'action', 'task']);
    expect(Object.values(P.ROTULOS_TIPO_ITEM)).toEqual(['Objetivo', 'Meta', 'Ação', 'Tarefa']);
    expect(Object.keys(P.ROTULOS_STATUS_ITEM)).toEqual(P.StatusItem.options);
    expect(Object.keys(P.ROTULOS_TIPO_PLANO)).toEqual(P.TipoPlano.options);
    expect(Object.keys(P.ROTULOS_STATUS_PLANO)).toEqual(P.StatusPlano.options);
    expect(Object.keys(P.ROTULOS_TIPO_QUADRO)).toEqual(P.TipoQuadro.options);
    expect(Object.keys(P.ROTULOS_TIPO_DIAGRAMA)).toEqual(P.TipoDiagrama.options);
    expect(Object.keys(P.TIPOS_NO)).toEqual(P.TipoNo.options);
  });

  it('o próximo tipo e os pesos do progresso', () => {
    expect(P.PROXIMO_TIPO).toEqual({ objective: 'goal', goal: 'action', action: 'task', task: 'task' });
    expect(P.PESOS_PRIORIDADE).toEqual({ low: 1, medium: 2, high: 3 });
    expect(P.PESO_PADRAO).toBe(2);
  });
});

describe('mensagens montadas como o PHP', () => {
  const M = P.MENSAGENS_PLANEJAMENTO;

  it('status, WIP, coluna, item e versão', () => {
    expect(M.statusAlterado('active')).toBe('Status alterado para "Ativo".');
    expect(M.limiteWip('Em andamento', 4, 3)).toBe('Limite WIP da coluna "Em andamento" excedido (4/3).');
    expect(M.colunaComCartoes(2)).toBe(
      'A coluna tem 2 cartão(ões). Escolha a coluna de destino para movê-los.',
    );
    expect(M.confirmarExcluirItem('Meta A', 3)).toBe('Excluir "Meta A" e seus 3 subitem(ns)?');
    expect(M.confirmarExcluirItem('Tarefa', 0)).toBe('Excluir "Tarefa"?');
    expect(M.versaoRestaurada(2, 5)).toBe('Versão 2 restaurada como versão 5.');
    expect(M.nenhumQuadro(true)).toBe('Nenhum quadro arquivado.');
  });

  it('modelos: limites no texto', () => {
    expect(M.modeloGrande).toBe('O conteúdo do modelo é grande demais (máximo de 512 KB).');
    expect(M.modeloDiagramaNosDemais(401)).toBe('O diagrama tem 401 elementos — o máximo por modelo é 400.');
    expect(M.modeloDiagramaArestasDemais).toBe('O diagrama tem conexões demais — o máximo por modelo é 800.');
  });
});

describe('JSON v1', () => {
  it('o diagrama em branco é um DiagramaV1', () => {
    expect(P.DiagramaV1.parse(P.DIAGRAMA_EM_BRANCO)).toEqual(P.DIAGRAMA_EM_BRANCO);
  });

  it('aceita o que a validação do PHP produz e recusa o que ela nunca produz', () => {
    const doc = {
      v: 1,
      canvas: { w: 1400, h: 900, grid: 20, bg: 'none' },
      nodes: [
        { id: 'n1', type: 'start', x: 560, y: 60, w: 180, h: 56, text: 'Início', fontSize: 14, bold: true },
        {
          id: 'n2',
          type: 'process',
          x: -0.5,
          y: 180.25,
          w: 220,
          h: 70,
          text: 'Etapa',
          link: 'index.php?m=x',
        },
      ],
      edges: [{ id: 'e1', from: 'n1', to: 'n2', style: 'dashed', points: [{ x: 1, y: 2 }] }],
    };
    expect(P.DiagramaV1.safeParse(doc).success).toBe(true);
    expect(P.DiagramaV1.safeParse({ ...doc, canvas: { ...doc.canvas, w: 1400.5 } }).success).toBe(false);
    expect(P.NoDiagrama.safeParse({ ...doc.nodes[0], bold: false }).success).toBe(false);
    expect(P.NoDiagrama.safeParse({ ...doc.nodes[0], fill: 'transparent' }).success).toBe(false);
    expect(P.NoDiagrama.safeParse({ ...doc.nodes[0], id: 'id com espaço' }).success).toBe(false);
  });
});

describe('entradas com os padrões do PHP', () => {
  it('plano: tipo padrão plano de trabalho, textos vazios', () => {
    expect(P.PlanoEntrada.parse({ titulo: 'Plano' })).toEqual({
      titulo: 'Plano',
      descricao: '',
      tipo: 'work_plan',
      setor: '',
      inicio: '',
      fim: '',
    });
  });

  it('cartão: prioridade média, checklist vazia', () => {
    const c = P.CartaoEntrada.parse({ titulo: 'Cartão' });
    expect(c.prioridade).toBe('medium');
    expect(c.checklist).toEqual([]);
  });

  it('concluir item é o padrão (done = 1); mover desce por padrão', () => {
    expect(P.ConcluirItemEntrada.parse({})).toEqual({ concluido: true });
    expect(P.MoverItemEntrada.parse({})).toEqual({ direcao: 'down' });
  });

  it('modelo de plano normalizado aceita a árvore de 4 níveis', () => {
    const conteudo = {
      kind: 'pdca',
      items: [
        {
          kind: 'objective',
          title: 'O',
          children: [{ kind: 'goal', title: 'M', children: [{ kind: 'action', title: 'A', cost: 10.5 }] }],
        },
      ],
    };
    expect(P.ConteudoModeloPlano.parse(conteudo)).toEqual(conteudo);
  });

  it('diagrama novo é público por padrão (diagrams.php:459)', () => {
    expect(P.NovoDiagramaEntrada.parse({}).publico).toBe(true);
  });
});
