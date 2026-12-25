/**
 * Contratos da parte (c) do RH (docs/porte-rh-parte-c.md, §9): catálogos,
 * canal de denúncias, perguntas (normalização e conferência como o PHP),
 * pesquisas, recrutamento e cartaz de aniversariantes. Dados fictícios.
 */
import { describe, expect, it } from 'vitest';
import { RH } from '../src';

describe('RH parte (c): catálogos', () => {
  it('as páginas, os downloads e os passos desta parte estão nos catálogos comuns da parte (a)', () => {
    for (const p of RH.PAGINAS_PARTE_C) expect(p in RH.ROTAS_RH).toBe(true);
    for (const t of RH.TIPOS_DOWNLOAD_PARTE_C) expect(RH.TIPOS_DOWNLOAD).toContain(t);
    expect(RH.PASSOS_ROTINA_RH).toContain('aniversarios');
    expect(RH.PASSOS_ROTINA_PARTE_C).toEqual(['canal', 'aniversarios']);
    expect(RH.PAGINAS_PARTE_C.filter((p) => (RH.PAGINAS_PARTE_A as readonly string[]).includes(p))).toEqual(
      [],
    );
  });

  it('categorias e situações da denúncia na ordem do PHP', () => {
    expect(RH.CATEGORIAS_DENUNCIA).toEqual([
      'assedio_moral',
      'assedio_sexual',
      'discriminacao',
      'fraude',
      'seguranca',
      'conduta',
      'outro',
    ]);
    expect(RH.SITUACOES_DENUNCIA).toEqual(['nova', 'em_apuracao', 'concluida', 'arquivada']);
    expect(RH.ETAPAS_PADRAO_VAGA).toHaveLength(5);
    expect(RH.LIMITES_RH_PARTE_C.contadorMinimoRespostas).toBe(2 * RH.LIMITES_RH_PARTE_C.idAnonimoMaximo);
  });

  it('o menu desta parte tem os sete itens com as permissões do manifesto', () => {
    expect(RH.MENU_PARTE_C.map((m) => m.perm)).toEqual([
      'birthdays.view',
      'recruitment.view',
      'talent_pool.view',
      'announcements.view',
      'surveys.view',
      'onboarding.view',
      'complaints.view',
    ]);
  });
});

describe('RH parte (c): canal de denúncias', () => {
  it('protocolo e chave como o PHP os lê (aparados; caixa só em ASCII)', () => {
    expect(RH.normalizarProtocolo('  den-2026-ab3cd9 ')).toBe('DEN-2026-AB3CD9');
    expect(RH.normalizarProtocolo('DEN-2026-ABCıEF')).toBeNull();
    expect(RH.normalizarProtocolo(['DEN-2026-AB3CD9'])).toBeNull();
    expect(RH.normalizarChave(' 0123456789ABCDEF0123456789abcdef ')).toBe('0123456789abcdef0123456789abcdef');
    expect(RH.normalizarChave('0123456789abcdef0123456789abcdeg')).toBeNull();
    expect(RH.ALFABETO_PROTOCOLO).not.toMatch(/[01IO]/);
  });

  it('hora cheia trunca minutos e segundos', () => {
    expect(RH.horaCheia('2026-12-25 14:37:59')).toBe('2026-12-25 14:00:00');
  });

  it('abertura: categoria fora da lista vira outro, campo em lista vira vazio, cortes em caracteres', () => {
    const a = RH.AberturaDenuncia.parse({
      bilhete: 'x',
      categoria: 'inexistente',
      assunto: ['lista'],
      relato: `  ${'é'.repeat(20_005)}  `,
      consentimento: '1',
      envolvidos: 'x'.repeat(400),
      ocorridoEm: '31/02/2026',
    });
    expect(a.categoria).toBe('outro');
    expect(a.assunto).toBe('');
    expect(Array.from(a.relato)).toHaveLength(20_000);
    expect(a.envolvidos).toHaveLength(300);
    expect(a.ocorridoEm).toBeNull();
    expect(a.consentimento).toBe(true);
    expect(RH.relatoSuficiente({ assunto: 'Assunto fictício', relato: 'curto demais' })).toBe(false);
    expect(RH.relatoSuficiente({ assunto: 'Assunto fictício', relato: 'ç'.repeat(20) })).toBe(true);
  });

  it('apuração: situação fora da lista mantém a atual (null)', () => {
    expect(RH.ApuracaoDenuncia.parse({ situacao: 'xyz', notasInternas: ' a ', conclusao: '' })).toEqual({
      situacao: null,
      notasInternas: 'a',
      conclusao: '',
    });
  });
});

describe('RH parte (c): perguntas (questionsFromPost e validateAnswer)', () => {
  it('normaliza como o PHP: sem texto sai, tipo inválido vira rating, escolha com menos de 2 opções sai', () => {
    const ps = RH.normalizarPerguntas([
      { question: '   ' },
      { question: 'Como foi?', type: 'xyz' },
      { question: 'Uma só', type: 'choice', options: 'A\nA\n ' },
      { question: 'Escolha', type: 'multiple', options: ' A \r\nB\rA', required: '1', help_text: '' },
      { question: 'Nota', type: 'scale', min: '5', max: '5' },
      { question: 'Larga', type: 'scale', min: '-10', max: '500', min_label: 'x'.repeat(80) },
      'não é objeto',
    ]);
    expect(ps.map((p) => p.tipo)).toEqual(['rating', 'multiple', 'scale', 'scale']);
    expect(ps[1]).toMatchObject({ opcoes: { options: ['A', 'B'] }, obrigatoria: true, apoio: null });
    expect(ps[2]?.opcoes).toEqual({ min: 0, max: 10, min_label: '', max_label: '' });
    expect(ps[3]?.opcoes).toMatchObject({ min: -10, max: 90 });
    expect((ps[3]?.opcoes as { min_label: string }).min_label).toHaveLength(60);
  });

  it('opções longas iguais: a linha inteira é comparada com as já cortadas (repete, como o PHP)', () => {
    const longa = 'z'.repeat(250);
    const [p] = RH.normalizarPerguntas([{ question: 'Q', type: 'choice', options: `${longa}\n${longa}` }]);
    expect(p?.opcoes).toEqual({ options: ['z'.repeat(200), 'z'.repeat(200)] });
  });

  const P = (
    tipo: RH.TipoPergunta,
    extra: Partial<RH.PerguntaParaResponder> = {},
  ): RH.PerguntaParaResponder => ({
    tipo,
    obrigatoria: false,
    opcoes: null,
    ...extra,
  });

  it('avaliação, escala, sim/não e escolha', () => {
    expect(RH.conferirResposta(P('rating'), '3abc')).toEqual({ rating: 3, answer: null });
    expect(RH.conferirResposta(P('rating'), '6')).toBe(false);
    expect(RH.conferirResposta(P('rating'), '')).toBeNull();
    expect(RH.conferirResposta(P('rating', { obrigatoria: true }), '')).toBe(false);
    const escala = P('scale', { opcoes: { min: 0, max: 10, min_label: '', max_label: '' } });
    expect(RH.conferirResposta(escala, ' 7 ')).toEqual({ rating: 7, answer: null });
    expect(RH.conferirResposta(escala, '7a')).toBe(false);
    expect(RH.conferirResposta(escala, '11')).toBe(false);
    expect(RH.conferirResposta(P('yes_no'), 'sim')).toEqual({ rating: 1, answer: 'sim' });
    expect(RH.conferirResposta(P('yes_no'), 'Sim')).toBe(false);
    const escolha = P('choice', { opcoes: { options: ['Ótimo', 'Ruim'] } });
    expect(RH.conferirResposta(escolha, 'Ótimo')).toEqual({ rating: null, answer: 'Ótimo' });
    expect(RH.conferirResposta(escolha, 'ótimo')).toBe(false);
  });

  it('múltipla em JSON como o json_encode do PHP (sem escapar Unicode; "/" escapada), sem repetir', () => {
    const m = P('multiple', { opcoes: { options: ['Manhã/Tarde', 'Noite', 'Ü'] } });
    expect(RH.conferirResposta(m, ['Noite', 'Manhã/Tarde', 'Noite', 'Outra', 'Ü'])).toEqual({
      rating: null,
      answer: '["Noite","Manhã\\/Tarde","Ü"]',
    });
    expect(RH.conferirResposta(m, ['Outra'])).toBeNull();
  });

  it('número com vírgula, arredondamento do PHP, data e texto', () => {
    expect(RH.conferirResposta(P('number'), ' 2,5 ')).toEqual({ rating: 3, answer: '2.5' });
    expect(RH.conferirResposta(P('number'), '-2.5')).toEqual({ rating: -3, answer: '-2.5' });
    expect(RH.conferirResposta(P('number'), '1,2,3')).toBe(false);
    expect(RH.conferirResposta(P('date'), '1/2/2026')).toEqual({ rating: null, answer: '2026-02-01' });
    expect(RH.conferirResposta(P('date'), '1899-12-31')).toBe(false);
    expect(RH.conferirResposta(P('text'), ` ${'a'.repeat(4005)} `)).toEqual({
      rating: null,
      answer: 'a'.repeat(4000),
    });
    expect(RH.conferirResposta(P('text'), ['x'])).toBeNull();
  });

  it('is_numeric e round do PHP', () => {
    expect(RH.numericoPhp(' 1e3 ')).toBe(true);
    expect(RH.numericoPhp('.5')).toBe(true);
    expect(RH.numericoPhp('0x1A')).toBe(false);
    expect(RH.numericoPhp('')).toBe(false);
    expect(RH.arredondarPhp(0.5)).toBe(1);
    expect(RH.arredondarPhp(-0.5)).toBe(-1);
    expect(Object.is(RH.arredondarPhp(-0.4), -0)).toBe(false);
  });
});

describe('RH parte (c): pesquisas, recrutamento e cartaz', () => {
  it('formulário da pesquisa: valores fora da lista caem no padrão do PHP', () => {
    const f = RH.FormularioPesquisa.parse({
      titulo: ' T ',
      descricao: '0',
      tipo: 'x',
      situacao: 'y',
      departamentoId: '0',
    });
    expect(f).toMatchObject({
      titulo: 'T',
      descricao: null,
      tipo: 'clima',
      situacao: 'rascunho',
      departamentoId: null,
    });
  });

  it('pesquisa aberta: ativa e hoje no período (vazios não limitam)', () => {
    expect(RH.pesquisaAberta({ situacao: 'ativa', inicio: null, fim: null }, '2026-12-25')).toBe(true);
    expect(RH.pesquisaAberta({ situacao: 'ativa', inicio: '2026-12-26', fim: null }, '2026-12-25')).toBe(
      false,
    );
    expect(RH.pesquisaAberta({ situacao: 'ativa', inicio: null, fim: '2026-12-25' }, '2026-12-25')).toBe(
      true,
    );
    expect(RH.pesquisaAberta({ situacao: 'rascunho', inicio: null, fim: null }, '2026-12-25')).toBe(false);
  });

  it('busca literal no banco de talentos e token da candidatura', () => {
    expect(RH.likeLiteral('50%_a\\b')).toBe('50\\%\\_a\\\\b');
    expect(RH.TOKEN_CANDIDATURA.test('a'.repeat(64))).toBe(true);
    expect(RH.TOKEN_CANDIDATURA.test('a'.repeat(12))).toBe(false);
    const c = RH.CandidaturaPublica.parse({
      vagaId: '3',
      nome: ' Pessoa Fictícia ',
      email: 'PESSOA@EXAMPLE.COM',
      cpf: '000.000.001-91',
    });
    expect(c).toMatchObject({
      vagaId: 3,
      nome: 'Pessoa Fictícia',
      email: 'pessoa@example.com',
      cpf: '00000000191',
    });
  });

  it('cartaz: faixas, cores e listas como BirthdayPoster::save', () => {
    const v = RH.normalizarVisualCartaz({
      model: 'inexistente',
      columns: '9',
      accent: 'vermelho',
      card_bg: '#ABC',
      title_size: '2',
      font_size: '99',
      photo_shape: 'quadrado',
      photo_size: '',
      border: '1',
      show_age: '0',
    });
    expect(v).toMatchObject({
      model: 'cartoes',
      columns: 4,
      accent: '',
      card_bg: '#aabbcc',
      title_size: 8,
      font_size: 24,
      photo_shape: 'quadrado',
      photo_size: 8,
      border: true,
      show_age: false,
      show_day: false,
    });
    expect(RH.CHAVES_SETTINGS_CARTAZ).toHaveLength(24);
  });
});
