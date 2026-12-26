/**
 * Funções puras dos contratos do Meu espaço e do Assistente
 * (docs/porte-meu-espaco.md §9). Os diferenciais contra o PHP (mesmas
 * entradas no php -r) ficam na API (§7); aqui, os casos de borda que o
 * porte fixa. Dados fictícios; modelos com nomes fictícios.
 */
import { describe, expect, it } from 'vitest';
import { Meu } from '../src';

describe('comum', () => {
  it('estado do prazo: vencida, hoje, próxima (até +3 dias), futura e sem', () => {
    const hoje = '2026-02-27';
    expect(Meu.estadoDoPrazo(null, hoje)).toBe('sem');
    expect(Meu.estadoDoPrazo('2026-02-26', hoje)).toBe('vencida');
    expect(Meu.estadoDoPrazo('2026-02-27', hoje)).toBe('hoje');
    expect(Meu.estadoDoPrazo('2026-03-02', hoje)).toBe('proxima');
    expect(Meu.estadoDoPrazo('2026-03-03', hoje)).toBe('futura');
  });

  it('data por extenso, saudação e primeiro nome como o PHP', () => {
    expect(Meu.dataPorExtenso('2026-09-16')).toBe('quarta-feira, 16 de setembro de 2026');
    expect(Meu.primeiraMaiuscula(Meu.dataPorExtenso('2024-02-29'))).toBe(
      'Quinta-feira, 29 de fevereiro de 2024',
    );
    expect([Meu.saudacao(11), Meu.saudacao(12), Meu.saudacao(17), Meu.saudacao(18)]).toEqual([
      'Bom dia',
      'Boa tarde',
      'Boa tarde',
      'Boa noite',
    ]);
    expect(Meu.primeiroNome('  Fulana   de Teste ')).toBe('Fulana');
    expect(Meu.nomeComSituacao('Fulano Teste', false)).toBe('Fulano Teste (inativo)');
  });

  it('o menu segue a ordem do module.php', () => {
    expect(Meu.ITENS_MENU_MEU.map((i) => i.chave)).toEqual([
      'hoje',
      'agenda',
      'tarefas',
      'notas',
      'solicitacoes',
      'formularios',
      'email',
      'assistente',
    ]);
  });
});

describe('agenda', () => {
  const base = { titulo: 'Plantão', dia: '2026-01-31' };
  it('horas padrão 08:00–09:00, cor curta expandida e lembrete', () => {
    const r = Meu.normalizarEvento(
      Meu.EventoEntrada.parse({ ...base, cor: ' #ABC ', lembrete_min: '30', local: '0' }),
    );
    expect(r).toEqual({
      ok: true,
      valores: {
        titulo: 'Plantão',
        descricao: null,
        local: null,
        inicio: '2026-01-31 08:00:00',
        fim: '2026-01-31 09:00:00',
        diaInteiro: 0,
        cor: '#aabbcc',
        lembreteMin: 30,
        lembreteEm: '2026-01-31 07:30:00',
      },
    });
  });
  it('fim antes do início vira o dia seguinte (último dia do mês)', () => {
    const r = Meu.normalizarEvento(
      Meu.EventoEntrada.parse({ ...base, hora_inicio: '19:00', hora_fim: '07:00' }),
    );
    expect(r.ok && r.valores.fim).toBe('2026-02-01 07:00:00');
  });
  it('dia inteiro ignora as horas; lembrete fora da lista vira nenhum', () => {
    const r = Meu.normalizarEvento(
      Meu.EventoEntrada.parse({ ...base, dia_inteiro: '1', hora_inicio: 'xx', lembrete_min: '15' }),
    );
    expect(r.ok && [r.valores.inicio, r.valores.fim, r.valores.lembreteMin]).toEqual([
      '2026-01-31 00:00:00',
      '2026-01-31 23:59:59',
      null,
    ]);
  });
  it('recusa sem título, dia inexistente e hora fora de HH:MM', () => {
    expect(Meu.normalizarEvento(Meu.EventoEntrada.parse({ titulo: '', dia: '2026-01-31' }))).toEqual({
      ok: false,
      erro: 'Informe ao menos o título e o dia.',
    });
    expect(Meu.normalizarEvento(Meu.EventoEntrada.parse({ titulo: 'x', dia: '2026-02-30' })).ok).toBe(false);
    expect(Meu.normalizarEvento(Meu.EventoEntrada.parse({ ...base, hora_inicio: '25:00' }))).toEqual({
      ok: false,
      erro: Meu.NOVAS_MENSAGENS_MEU.horaInvalida,
    });
  });
});

describe('notas, tarefas e solicitações', () => {
  it('nota: cor fora da paleta some; título "0" vira nulo como no PHP', () => {
    expect(Meu.prepararNota({ titulo: '0', conteudo: 'a', cor: '#123456' })).toEqual({
      titulo: null,
      conteudoBruto: 'a',
      cor: null,
    });
  });
  it('tarefa: prioridade fora da lista vira normal e prazo inválido some', () => {
    const r = Meu.normalizarTarefa(
      Meu.TarefaEntrada.parse({ titulo: 'T', prazo: 'amanhã', prioridade: 'urgente' }),
    );
    expect(r).toEqual({
      ok: true,
      valores: { titulo: 'T', detalhe: null, prazo: null, prioridade: 'normal' },
    });
  });
  it('tarefa: detalhe "0" continua "0" (o PHP compara com \'\', não usa o ?:)', () => {
    const r = Meu.normalizarTarefa(Meu.TarefaEntrada.parse({ titulo: 'T', detalhe: '0' }));
    expect(r.ok && r.valores.detalhe).toBe('0');
  });
  it('solicitação: ordem das mensagens do PHP (pessoa, você mesmo, título)', () => {
    const p = (o: object) => Meu.normalizarSolicitacao(Meu.SolicitacaoEntrada.parse(o), 7);
    expect(p({ destinatario_id: '0', titulo: '' })).toEqual({
      ok: false,
      erro: Meu.MENSAGENS_MEU.escolhaPessoaAtiva,
    });
    expect(p({ destinatario_id: '7', titulo: '' })).toEqual({
      ok: false,
      erro: Meu.MENSAGENS_MEU.paraVoceMesmo,
    });
    expect(p({ destinatario_id: '8', titulo: ' ' })).toEqual({
      ok: false,
      erro: Meu.MENSAGENS_MEU.descrevaOPedido,
    });
  });
  it('transições: pendente responde; aceita só conclui; encerrada não volta (XMS5)', () => {
    expect(Meu.transicaoPermitida('pendente', 'recusada')).toBe(true);
    expect(Meu.transicaoPermitida('aceita', 'concluida')).toBe(true);
    expect(Meu.transicaoPermitida('aceita', 'recusada')).toBe(false);
    expect(Meu.transicaoPermitida('recusada', 'aceita')).toBe(false);
    expect(Meu.transicaoPermitida('cancelada', 'concluida')).toBe(false);
  });
});

describe('formulários (meu_campos_do_post e meu_valida_resposta)', () => {
  it('normaliza o construtor como o PHP', () => {
    const campos = Meu.normalizarCampos([
      { rotulo: '  ', tipo: 'text' },
      { rotulo: 'Setor', tipo: 'qualquer' },
      { rotulo: 'Turno', tipo: 'choice', opcoes: 'Manhã\r\n\r\nTarde/Noite\nManhã' },
      { rotulo: 'Vazia', tipo: 'multiple', opcoes: ' \n ' },
      { rotulo: 'Dica', tipo: 'rating', ajuda: '0', obrigatorio: '1' },
    ]);
    expect(campos).toEqual([
      { rotulo: 'Setor', tipo: 'text', opcoes: null, obrigatorio: 0, ajuda: null, ordem: 0 },
      {
        rotulo: 'Turno',
        tipo: 'choice',
        opcoes: '["Manhã","Tarde\\/Noite","Manhã"]',
        obrigatorio: 0,
        ajuda: null,
        ordem: 1,
      },
      { rotulo: 'Vazia', tipo: 'text', opcoes: null, obrigatorio: 0, ajuda: null, ordem: 2 },
      { rotulo: 'Dica', tipo: 'rating', opcoes: null, obrigatorio: 1, ajuda: null, ordem: 3 },
    ]);
  });
  it('confere respostas como o PHP', () => {
    const c = (tipo: string, opcoes: string[] | null = null) => ({
      tipo,
      opcoes: opcoes ? JSON.stringify(opcoes) : null,
    });
    expect(Meu.conferirRespostaMeu(c('rating'), '9')).toEqual([5, '5']);
    expect(Meu.conferirRespostaMeu(c('rating'), 'abc')).toEqual([1, '1']);
    expect(Meu.conferirRespostaMeu(c('number'), ' 12abc ')).toEqual([12, '12']);
    expect(Meu.conferirRespostaMeu(c('number'), '99999999999')).toBeNull();
    expect(Meu.conferirRespostaMeu(c('multiple', ['A', 'B']), ['B', 'X', 'A', 'B'])).toEqual([
      null,
      'B · A · B',
    ]);
    expect(Meu.conferirRespostaMeu(c('choice', ['A']), 'a')).toBeNull();
    expect(Meu.conferirRespostaMeu(c('yes_no'), 'nao')).toEqual([0, 'Não']);
    expect(Meu.conferirRespostaMeu(c('date'), '2026-02-30')).toBeNull();
    expect(Meu.conferirRespostaMeu(c('textarea'), `  ${'x'.repeat(6000)} `)?.[1]).toHaveLength(5000);
    expect(Meu.conferirRespostaMeu(c('text'), ['lista'])).toBeNull();
  });
  it('lista até cinco faltantes e conta o resto', () => {
    expect(Meu.mensagemFaltouResponder(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe(
      'Faltou responder: a; b; c; d; e e mais 2.',
    );
    expect(Meu.mensagemFaltouResponder(['a'])).toBe('Faltou responder: a.');
  });
});

describe('e-mail', () => {
  it('normaliza a conta como o PHP (padrões do Zoho, portas, caixa)', () => {
    const r = Meu.normalizarConta(
      Meu.ContaEntrada.parse({
        usuario: 'pessoa@example.com',
        seguranca: 'starttls',
        porta: '',
        smtp_porta: '',
      }),
    );
    expect(r).toEqual({
      ok: true,
      valores: {
        host: 'imap.zoho.com',
        porta: 143,
        seguranca: 'starttls',
        usuario: 'pessoa@example.com',
        caixa: 'INBOX',
        smtpHost: 'smtp.zoho.com',
        smtpPorta: 1,
        smtpSeg: 'ssl',
      },
    });
    expect(
      Meu.normalizarConta(Meu.ContaEntrada.parse({ usuario: 'sem-arroba', seguranca: 'nenhuma' })),
    ).toEqual({
      ok: false,
      erro: 'Informe o endereço de e-mail completo.',
    });
  });
  it('assunto da resposta e citação', () => {
    expect(Meu.assuntoDeResposta('RES:  Escala')).toBe('Re: Escala');
    expect(Meu.assuntoDeResposta('Re: Re: Escala')).toBe('Re: Re: Escala');
    expect(Meu.assuntoDeResposta('Fw: x')).toBe('Re: x');
    const texto = Array.from({ length: 41 }, (_, i) => `linha ${i + 1}`).join('\r\n');
    const citado = Meu.citarMensagem('01/02/2026 às 10:00', 'Fulana', texto);
    expect(citado.startsWith('\n\nEm 01/02/2026 às 10:00, Fulana escreveu:\n> linha 1\n> linha 2')).toBe(
      true,
    );
    expect(citado.endsWith('> linha 40\n> [...]')).toBe(true);
  });
});

describe('assistente', () => {
  it('marcas sensíveis com o filtro do PHP', () => {
    expect(Meu.marcasSensiveis('chamado 000.000.001-91')).toEqual([Meu.MARCAS_SENSIVEIS.cpf]);
    expect(Meu.marcasSensiveis('n 00000000191 e 000000000000001')).toEqual([
      Meu.MARCAS_SENSIVEIS.cpf,
      Meu.MARCAS_SENSIVEIS.cns,
    ]);
    expect(Meu.marcasSensiveis('000000000001')).toEqual([]);
    expect(Meu.marcasSensiveis('PRONTUÁRIO do setor')).toEqual([Meu.MARCAS_SENSIVEIS.contexto]);
    expect(Meu.marcasSensiveis('internação; CID-10')).toEqual([Meu.MARCAS_SENSIVEIS.contexto]);
    expect(Meu.marcasSensiveis('impaciente épaciente pacientes')).toEqual([]);
  });
  it('custo, estimativa e saldo como o PHP', () => {
    const modelo = { entrada: 300, saida: 1500 };
    expect(Meu.custoMilicentavos(modelo, 1000, 500)).toBe(1050);
    expect(Meu.custoMilicentavos({ entrada: 1, saida: 0 }, 1500, 0)).toBe(2);
    expect(Meu.tokensEstimados('ação')).toBe(1);
    expect(Meu.saldoCentavos(0, 10_000_000)).toBe(Number.POSITIVE_INFINITY);
    expect(Meu.saldoCentavos(2000, 1_999_999)).toBe(1);
    expect(Meu.saldoCentavos(2000, 5_000_000)).toBe(0);
  });
  it('modelo efetivo vem da lista configurada (nomes fictícios)', () => {
    const lista = Meu.ListaModelos.parse([
      { id: 'modelo-teste-a', rotulo: 'Teste A', entrada: 100, saida: 500 },
      { id: 'modelo-teste-b', rotulo: 'Teste B', entrada: 200, saida: 1000 },
    ]);
    expect(Meu.modeloEfetivo('modelo-teste-b', lista)?.id).toBe('modelo-teste-b');
    expect(Meu.modeloEfetivo('outro', lista)?.id).toBe('modelo-teste-a');
    expect(Meu.modeloEfetivo('x', [])).toBeNull();
    expect(Meu.ListaModelos.safeParse([lista[0], lista[0]]).success).toBe(false);
  });
  it('erros da API com os textos do PHP; corte de 24 000 caracteres', () => {
    expect(Meu.explicarErroHttp(529, '')).toBe(
      'A API está indisponível no momento (HTTP 529). Tente mais tarde.',
    );
    expect(Meu.explicarErroHttp(400, 'x')).toBe('A API recusou a chamada (HTTP 400): x');
    expect(Meu.explicarErroHttp(400, '')).toBe('A API recusou a chamada (HTTP 400).');
    const { texto, cortado } = Meu.cortarParaEnvio('é'.repeat(24_001));
    expect([Array.from(texto).length, cortado]).toEqual([24_000, true]);
    expect(Meu.textoDeResposta('Oi', '')).toBe('Oi');
    expect(Meu.linhaDeSolicitacao('Escala', 'alta', '01/03/2026', 'pendente')).toBe(
      '- Escala (pedido por um colega, prioridade alta, prazo 01/03/2026, situação pendente)',
    );
  });
});
