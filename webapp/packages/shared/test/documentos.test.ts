/**
 * Contratos de Documentos (parte 1): o que aceitam, recusam e completam. As
 * regras de negócio (título vazio, validade, escopo de setor) são do
 * servidor — aqui só a forma e os padrões, que repetem o formulário vazio do
 * PHP. A comparação com o PHP de verdade está em
 * apps/api/test/diferencial/documentos-contratos.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { Documentos } from '../src';

describe('CamposDocumento (multipart do cadastro e da edição)', () => {
  it('tudo é texto com o padrão do PHP: controlado, aviso 30, revisão 12, interno, aprovado, arquivo', () => {
    expect(Documentos.CamposDocumento.parse({})).toEqual({
      controlado: '1',
      titulo: '',
      categoria: '',
      setorId: '',
      responsavel: '',
      validade: '',
      avisoDias: '30',
      revisaoMeses: '12',
      observacoes: '',
      codigo: '',
      orgaoEmissor: '',
      baseLegal: '',
      confidencialidade: 'internal',
      status: 'approved',
      origem: 'upload',
      layoutId: '',
      capaLayoutId: '',
      fonte: '',
      tamanho: '',
      conteudoHtml: '',
      capaHtml: '',
      notasVersao: '',
    });
  });

  it('valores fora da lista passam (o servidor corrige como o PHP: xx → internal, archived → approved)', () => {
    const c = Documentos.CamposDocumento.parse({
      confidencialidade: 'xx',
      status: 'archived',
      avisoDias: 'abc',
    });
    expect([c.confidencialidade, c.status, c.avisoDias]).toEqual(['xx', 'archived', 'abc']);
  });

  it('recusa o abuso (campo numérico com 65 caracteres, texto curto acima de 100 mil)', () => {
    expect(Documentos.CamposDocumento.safeParse({ avisoDias: '9'.repeat(65) }).success).toBe(false);
    expect(Documentos.CamposDocumento.safeParse({ titulo: 'x'.repeat(100_001) }).success).toBe(false);
  });

  it('a parte do arquivo se chama "arquivo"', () => {
    expect(Documentos.CAMPO_ARQUIVO_DOCUMENTO).toBe('arquivo');
  });
});

describe('filtros das listas e do CSV', () => {
  it('controlados: todos, sem busca, página 1', () => {
    expect(Documentos.FiltroDocumentosControlados.parse({})).toEqual({
      filtro: 'all',
      busca: '',
      categoria: '',
      status: '',
      pagina: '1',
    });
  });

  it('filtro desconhecido não é erro (não filtra, como no PHP)', () => {
    expect(Documentos.FiltroDocumentosControlados.parse({ filtro: 'lixo' }).filtro).toBe('lixo');
  });

  it('o CSV aceita o status do link mas não tem página', () => {
    const csv = Documentos.FiltroCsvControlados.parse({ status: 'draft', pagina: '3' });
    expect(csv).toEqual({ filtro: 'all', busca: '', categoria: '', status: 'draft' });
    expect(Documentos.FiltroCsvNaoControlados.parse({})).toEqual({ busca: '', categoria: '' });
  });
});

describe('parâmetros de caminho', () => {
  it('download de versão: dois ids positivos', () => {
    expect(Documentos.ParamVersaoArquivo.parse({ id: '7', versaoId: '12' })).toEqual({ id: 7, versaoId: 12 });
    expect(Documentos.ParamVersaoArquivo.safeParse({ id: '0', versaoId: '1' }).success).toBe(false);
    expect(Documentos.ParamVersaoArquivo.safeParse({ id: '1', versaoId: '../x' }).success).toBe(false);
  });

  it('notificação: BIGINT até o inteiro seguro', () => {
    expect(Documentos.ParamIdNotificacao.parse({ id: '9007199254740991' }).id).toBe(Number.MAX_SAFE_INTEGER);
    expect(Documentos.ParamIdNotificacao.safeParse({ id: '9007199254740992' }).success).toBe(false);
  });
});

describe('setor em foco e configuração', () => {
  it('troca de setor: inteiro (0 limpa o foco; o servidor confere o resto)', () => {
    expect(Documentos.TrocaSetorEntrada.parse({ setorId: 0 })).toEqual({ setorId: 0 });
    expect(Documentos.TrocaSetorEntrada.safeParse({ setorId: '3' }).success).toBe(false);
  });

  it('setor e categoria: padrões do formulário do PHP', () => {
    expect(Documentos.SalvarSetorEntrada.parse({ nome: 'Qualidade' })).toEqual({
      nome: 'Qualidade',
      codigo: '',
      descricao: '',
      ativo: true,
    });
    expect(Documentos.SalvarCategoriaEntrada.parse({ nome: 'POP' })).toEqual({
      nome: 'POP',
      descricao: '',
      icone: '',
      ordem: 0,
      ativa: true,
    });
  });
});

describe('catálogo', () => {
  it('situação da validade: sem validade, vencido, vence hoje, próximo, válido', () => {
    expect(Documentos.situacaoDaValidade(null)).toEqual({ classe: 'sem_validade', rotulo: 'Sem validade' });
    expect(Documentos.situacaoDaValidade(-1)).toEqual({ classe: 'vencido', rotulo: 'Vencido há 1 dias' });
    expect(Documentos.situacaoDaValidade(0)).toEqual({ classe: 'proximo', rotulo: 'Vence hoje' });
    expect(Documentos.situacaoDaValidade(30)).toEqual({ classe: 'proximo', rotulo: 'Vence em 30 dias' });
    expect(Documentos.situacaoDaValidade(31)).toEqual({ classe: 'valido', rotulo: 'Válido (31 dias)' });
  });

  it('o formulário oferece só três status; o banco conhece cinco', () => {
    expect([...Documentos.STATUS_DO_FORMULARIO]).toEqual(['draft', 'pending_review', 'approved']);
    expect(Documentos.StatusDocumento.options).toHaveLength(5);
  });

  it('limites do envio: 50 MB por arquivo, 55 MB por pedido, 7 MiB examinados', () => {
    expect(Documentos.UPLOAD_DOCUMENTOS.bytesMaxArquivo).toBe(50 * 1024 * 1024);
    expect(Documentos.UPLOAD_DOCUMENTOS.bytesMaxPedido).toBe(55 * 1024 * 1024);
    expect(Documentos.UPLOAD_DOCUMENTOS.bytesExaminados).toBe(7 * 1024 * 1024);
  });

  it('os avisos por código só apontam para textos fixos (nada vindo da URL)', () => {
    for (const texto of Object.values(Documentos.AVISOS_POR_CODIGO)) expect(typeof texto).toBe('string');
  });
});
