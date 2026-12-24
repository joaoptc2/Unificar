/**
 * Contratos dos serviços do núcleo (docs/porte-nucleo.md §8): padrões,
 * limites e recusas, e as regras puras com os valores que o PHP dá. As
 * tabelas de intervalo do sino e de prazo da limpeza foram conferidas
 * chamando Notifications::pollSeconds, Cleanup::dias e Cleanup::habilitado
 * com os mesmos valores gravados em settings (null = linha com valor nulo,
 * que o PHP trata como ausente).
 */
import { describe, expect, it } from 'vitest';
import { Nucleo } from '../src';

// [valor cru, ativo, oculto, audit, notifications, doc_history, mail_tests, ligada]
const TABELA_PHP: [string | undefined, number, number, number, number, number, number, boolean][] = [
  [undefined, 5, 20, 365, 90, 0, 30, true],
  ['', 2, 20, 0, 0, 0, 0, false],
  ['0', 2, 20, 0, 0, 0, 0, false],
  ['1', 2, 10, 90, 7, 365, 1, true],
  ['5', 5, 10, 90, 7, 365, 5, false],
  ['7.9', 7, 10, 90, 7, 365, 7, false],
  [' 15x', 15, 15, 90, 15, 365, 15, false],
  ['abc', 2, 20, 0, 0, 0, 0, false],
  ['-3', 2, 10, 0, 0, 0, 0, false],
  ['30', 30, 30, 90, 30, 365, 30, false],
  ['500', 120, 500, 500, 500, 500, 500, false],
  ['9999', 120, 600, 9999, 9999, 9999, 9999, false],
  ['1e2', 100, 100, 100, 100, 365, 100, false],
];

describe('regras com os valores do PHP', () => {
  it.each(TABELA_PHP)(
    'settings = %j',
    (cru, ativo, oculto, audit, notifications, docHistory, mailTests, ligada) => {
      expect(Nucleo.intervalosDoSino(cru, cru)).toEqual({ ativo, oculto });
      expect(Nucleo.prazoDoAlvo('audit', cru)).toBe(audit);
      expect(Nucleo.prazoDoAlvo('notifications', cru)).toBe(notifications);
      expect(Nucleo.prazoDoAlvo('doc_history', cru)).toBe(docHistory);
      expect(Nucleo.prazoDoAlvo('mail_tests', cru)).toBe(mailTests);
      expect(Nucleo.limpezaLigada(cru)).toBe(ligada);
    },
  );

  it('prazo gravado pela tela: 0, ou entre o piso e 3 650', () => {
    expect(Nucleo.prazoParaGravar('audit', '0')).toBe(0);
    expect(Nucleo.prazoParaGravar('audit', '-1')).toBe(0);
    expect(Nucleo.prazoParaGravar('audit', '10')).toBe(90);
    expect(Nucleo.prazoParaGravar('audit', '5000')).toBe(3650);
    expect(Nucleo.prazoParaGravar('password_resets', '3')).toBe(3);
  });

  it('alvos na ordem do PHP, com o piso e o padrão de N/Cleanup.php', () => {
    expect(Nucleo.NOMES_ALVOS_LIMPEZA).toEqual([
      'audit',
      'notifications',
      'mail_queue',
      'mail_tests',
      'login_attempts',
      'password_resets',
      'doc_history',
      'logs',
      'backup_tmp',
    ]);
    expect(Nucleo.ALVOS_LIMPEZA.doc_history).toMatchObject({ padrao: 0, piso: 365 });
    expect(Nucleo.chavePrazo('mail_queue')).toBe('cleanup.mail_queue_days');
    expect(Nucleo.LIMPEZA).toEqual({ lote: 2000, tetoPorAlvo: 500_000, prazoMax: 3650 });
  });

  it('recuo do poller: dobra a cada falha, até 2 min', () => {
    expect(Nucleo.esperaDoPoller(5000, 0)).toBe(5000);
    expect(Nucleo.esperaDoPoller(5000, 1)).toBe(10_000);
    expect(Nucleo.esperaDoPoller(5000, 4)).toBe(80_000);
    expect(Nucleo.esperaDoPoller(5000, 5)).toBe(120_000);
    expect(Nucleo.esperaDoPoller(20_000, 3)).toBe(120_000);
  });
});

describe('canal de denúncias (§4.7)', () => {
  it('é do canal: módulo rh e link da tela das denúncias, no formato do PHP', () => {
    const link = 'index.php?m=rh&page=complaints&action=show&id=7';
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'rh', link })).toBe(true);
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'rh', link: 'index.php?m=rh&page=complaints' })).toBe(true);
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'rh', link: 'index.php?m=rh&page=vaccines' })).toBe(false);
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'documentos', link })).toBe(false);
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'rh', link: null })).toBe(false);
  });

  it('vc-seg-02: sem diferenciar maiúsculas (o roteador do PHP e a collation _ci), módulo aparado à direita', () => {
    const link = 'index.php?m=rh&page=complaints&action=show&id=7';
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'RH', link })).toBe(true);
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'rh  ', link })).toBe(true);
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'rh', link: 'index.php?m=RH&page=Complaints&id=1' })).toBe(
      true,
    );
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: 'rh', link: 'INDEX.PHP?M=RH&PAGE=COMPLAINTS' })).toBe(true);
    expect(Nucleo.ehNotificacaoDoCanal({ modulo: ' rh', link })).toBe(false);
    // a entrada recusa a variante (o banco, com a mesma régua do DO_CANAL, recusa as outras)
    expect(() =>
      Nucleo.NotificacaoNova.parse({
        destinatarios: [1],
        modulo: 'rh',
        titulo: 'Fictícia',
        link: 'index.php?m=rh&page=Complaints&id=1',
      }),
    ).toThrow(/canal de denúncias/);
  });

  it('aparece só a partir da hora cheia seguinte à gravada', () => {
    expect(Nucleo.entregaDoCanal('2026-12-12 14:00:00')).toBe('2026-12-12 15:00:00');
    expect(Nucleo.entregaDoCanal('2026-12-12 14:37:12')).toBe('2026-12-12 15:00:00');
    expect(Nucleo.entregaDoCanal('2026-12-31 23:00:00')).toBe('2027-01-01 00:00:00');
    expect(Nucleo.entregaDoCanal('2028-02-28 23:59:59')).toBe('2028-02-29 00:00:00');
    expect(() => Nucleo.entregaDoCanal('12/12/2026 14:00')).toThrow();
  });
});

describe('NotificacaoNova (entrada do notificar)', () => {
  const base = { destinatarios: [3], modulo: 'documentos', titulo: 'Documento vencendo' };

  it('completa com os nulos', () => {
    expect(Nucleo.NotificacaoNova.parse(base)).toEqual({
      ...base,
      tipo: null,
      mensagem: null,
      link: null,
    });
  });

  it('seg2-01: recusa a do canal de denúncias (pelo link ou pelo antigo canalDeDenuncias)', () => {
    const canal = { ...base, modulo: 'rh', link: 'index.php?m=rh&page=complaints&action=show&id=1' };
    expect(Nucleo.NotificacaoNova.safeParse(canal).success).toBe(false);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, canalDeDenuncias: true }).success).toBe(false);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, canalDeDenuncias: false }).success).toBe(false);
    // Outro link do RH, ou o link do canal noutro módulo, não é do canal.
    expect(
      Nucleo.NotificacaoNova.safeParse({ ...canal, link: 'index.php?m=rh&page=vacations' }).success,
    ).toBe(true);
    expect(Nucleo.NotificacaoNova.safeParse({ ...canal, modulo: 'documentos' }).success).toBe(true);
  });

  it('seg2-01: a gravação da hora cheia só aceita hora cheia e link do canal', () => {
    const d = {
      destinatarios: [3],
      titulo: 'Nova denúncia',
      link: 'index.php?m=rh&page=complaints&action=show&id=1',
    };
    const ok = Nucleo.NotificacoesDoCanalDaHora.safeParse({ hora: '2026-12-22 16:00:00', notificacoes: [d] });
    expect(ok.success).toBe(true);
    for (const hora of ['2026-12-22 16:00:01', '2026-12-22 16:30:00', '22/12/2026 16:00']) {
      expect(Nucleo.NotificacoesDoCanalDaHora.safeParse({ hora, notificacoes: [d] }).success).toBe(false);
    }
    expect(
      Nucleo.NotificacoesDoCanalDaHora.safeParse({
        hora: '2026-12-22 16:00:00',
        notificacoes: [{ ...d, link: 'index.php?m=rh&page=vacations' }],
      }).success,
    ).toBe(false);
    expect(
      Nucleo.NotificacoesDoCanalDaHora.safeParse({ hora: '2026-12-22 16:00:00', notificacoes: [] }).success,
    ).toBe(false);
  });

  it('título até 190, sem quebra; tipo até 60; módulo até 40', () => {
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, titulo: 'x'.repeat(190) }).success).toBe(true);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, titulo: 'x'.repeat(191) }).success).toBe(false);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, titulo: '' }).success).toBe(false);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, titulo: 'a\nb' }).success).toBe(false);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, tipo: 'x'.repeat(61) }).success).toBe(false);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, modulo: 'x'.repeat(41) }).success).toBe(false);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, destinatarios: [] }).success).toBe(false);
  });

  it('rv7a-01: título, tipo e link contam caracteres (pontos de código), como a coluna utf8mb4 e o PHP', () => {
    // 190 emojis cabem na coluna (varchar(190) utf8mb4) e o PHP grava; no .length do JS são 380.
    // O .max() do zod 4.6 já mede em pontos de código; este teste prende a conta numa troca do zod.
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, titulo: '😀'.repeat(190) }).success).toBe(true);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, titulo: '😀'.repeat(191) }).success).toBe(false);
    // O corte do PHP (Notifications::caber): 189 caracteres + "…".
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, titulo: `${'😀'.repeat(189)}…` }).success).toBe(true);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, titulo: `Peça ${'😀'.repeat(185)}` }).success).toBe(
      true,
    );
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, tipo: '😀'.repeat(60) }).success).toBe(true);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, tipo: '😀'.repeat(61) }).success).toBe(false);
    const prefixo = 'index.php?q='; // 12
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, link: prefixo + '😀'.repeat(255 - 12) }).success).toBe(
      true,
    );
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, link: prefixo + '😀'.repeat(256 - 12) }).success).toBe(
      false,
    );
  });

  it('mensagem até 65 535 bytes em UTF-8 (TEXT)', () => {
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, mensagem: 'é'.repeat(32_767) }).success).toBe(true);
    expect(Nucleo.NotificacaoNova.safeParse({ ...base, mensagem: 'é'.repeat(32_768) }).success).toBe(false);
  });

  it('link só no formato antigo, relativo, até 255', () => {
    const ok = [
      'index.php?m=documentos&url=documents%2Fview&id=5',
      'index.php?m=rh&page=employees&action=view&id=2#tabVacinas',
      'index.php',
    ];
    for (const link of ok) {
      expect(Nucleo.NotificacaoNova.safeParse({ ...base, link }).success, link).toBe(true);
    }
    const ruins = [
      'https://portal.exemplo.test/index.php?m=meu',
      '/app/documentos/5',
      '//outro.exemplo.test/index.php',
      'index.php?m=rh&page=x y',
      `index.php?m=rh&q=${'x'.repeat(250)}`,
      'javascript:alert(1)',
    ];
    for (const link of ruins) {
      expect(Nucleo.NotificacaoNova.safeParse({ ...base, link }).success, link).toBe(false);
    }
  });
});

describe('feed, lista e abertura', () => {
  const item = {
    id: 10,
    titulo: 'Título fictício',
    mensagem: '',
    modulo: 'documentos',
    tipo: '',
    lida: false,
    em: '2026-12-12T10:00:00-03:00',
    destino: '/app/documentos/5',
  };

  it('a data vai com o fuso; sem ele, recusa', () => {
    expect(Nucleo.ItemNotificacao.safeParse(item).success).toBe(true);
    expect(Nucleo.ItemNotificacao.safeParse({ ...item, em: '2026-12-12 10:00:00' }).success).toBe(false);
    expect(Nucleo.ItemNotificacao.safeParse({ ...item, destino: null }).success).toBe(true);
  });

  it('o feed traz no máximo 10 e os intervalos nas faixas do PHP', () => {
    const feed = {
      naoLidas: 3,
      ultimoId: 10,
      itens: [item],
      novas: [],
      semAviso: [],
      intervalos: { ativo: 5, oculto: 20 },
    };
    expect(Nucleo.FeedNotificacoes.safeParse(feed).success).toBe(true);
    expect(Nucleo.FeedNotificacoes.safeParse({ ...feed, itens: Array(11).fill(item) }).success).toBe(false);
    expect(Nucleo.FeedNotificacoes.safeParse({ ...feed, semAviso: Array(11).fill(1) }).success).toBe(false);
    expect(Nucleo.FeedNotificacoes.safeParse({ ...feed, semAviso: undefined }).success).toBe(false);
    expect(Nucleo.FeedNotificacoes.safeParse({ ...feed, intervalos: { ativo: 1, oculto: 20 } }).success).toBe(
      false,
    );
  });

  it('?desde= é texto, lido com (int) no servidor', () => {
    expect(Nucleo.ConsultaFeed.parse({})).toEqual({ desde: '0' });
    expect(Nucleo.ConsultaFeed.safeParse({ desde: 'x'.repeat(33) }).success).toBe(false);
  });

  it(':id positivo e inteiro', () => {
    expect(Nucleo.ParamIdNotificacao.parse({ id: '42' })).toEqual({ id: 42 });
    expect(Nucleo.ParamIdNotificacao.safeParse({ id: '0' }).success).toBe(false);
    expect(Nucleo.ParamIdNotificacao.safeParse({ id: '1.5' }).success).toBe(false);
  });
});

describe('DestinoTraduzido', () => {
  it('só caminho do próprio domínio', () => {
    expect(Nucleo.DestinoTraduzido.safeParse({ caminho: '/app/documentos/5', exato: true }).success).toBe(
      true,
    );
    for (const caminho of ['//outro.exemplo.test/x', 'https://x.test/', 'app/x', '/app\\x', '/app/a b', '']) {
      expect(Nucleo.DestinoTraduzido.safeParse({ caminho, exato: true }).success, caminho).toBe(false);
    }
  });
});

describe('auditoria', () => {
  it('IP mascarado na lista; nunca o valor cru', () => {
    expect(Nucleo.mascararIp('10.0.0.15')).toBe('10.0.0.x');
    expect(Nucleo.mascararIp('::ffff:192.168.0.9')).toBe('192.168.0.x');
    expect(Nucleo.mascararIp('2001:db8:85a3::8a2e:370:7334')).toBe('2001:db8:85a3:0::x');
    expect(Nucleo.mascararIp('2001:0DB8:0000:0000:0000:0000:0000:0001')).toBe('2001:db8:0:0::x');
    expect(Nucleo.mascararIp('::1')).toBe('0:0:0:0::x');
    expect(Nucleo.mascararIp('')).toBeNull();
    expect(Nucleo.mascararIp(null)).toBeNull();
    expect(Nucleo.mascararIp('999.1.1.1')).toBe('x');
    expect(Nucleo.mascararIp('1::2::3')).toBe('x');
    expect(Nucleo.mascararIp('não é ip')).toBe('x');
  });

  it('filtro: módulo aparado, cursor como texto', () => {
    expect(Nucleo.FiltroAuditoria.parse({})).toEqual({ modulo: '', antes: '' });
    expect(Nucleo.FiltroAuditoria.parse({ modulo: ' rh ', antes: '120' })).toEqual({
      modulo: 'rh',
      antes: '120',
    });
  });

  it('página com no máximo 50 linhas e sem details', () => {
    const linha = {
      id: 1,
      em: '2026-12-12 10:00:00',
      usuario: null,
      modulo: null,
      acao: 'login',
      entidade: '',
      ipMascarado: '10.0.0.x',
    };
    const pagina = { itens: [linha], proximoAntes: null, modulos: ['core', 'admin'] };
    expect(Nucleo.PaginaAuditoria.safeParse(pagina).success).toBe(true);
    expect(Nucleo.PaginaAuditoria.safeParse({ ...pagina, itens: Array(51).fill(linha) }).success).toBe(false);
    expect(Nucleo.LinhaAuditoria.parse({ ...linha, details: '{"x":1}' })).not.toHaveProperty('details');
    expect(Nucleo.MODULOS_FIXOS_AUDITORIA).toEqual(['core', 'admin']);
  });
});

describe('e-mail', () => {
  it('códigos do Mailer e os que retêm sem gastar tentativa', () => {
    // 17 do Mailer, INTERROMPIDO (carga2-01 do núcleo) e REDEFINICAO_VENCIDA
    // (seg1-02 da etapa 3): cada ramo tinha 18; juntos, 19.
    expect(Nucleo.CODIGOS_ERRO_EMAIL).toHaveLength(19);
    expect(Nucleo.CODIGOS_ERRO_EMAIL).toContain('INTERROMPIDO');
    for (const c of Nucleo.CODIGOS_RETIDA) expect(Nucleo.CODIGOS_ERRO_EMAIL).toContain(c);
    expect(Nucleo.CODIGOS_RETIDA).not.toContain('DESTINATARIO_RECUSADO');
    expect(Nucleo.CODIGOS_RETIDA).not.toContain('TEMPO_ESGOTADO');
    // Revisão 1 da Administração (seg1-02): o link de redefinição que venceu ou
    // foi usado antes do envio falha de vez, sem ficar retido.
    expect(Nucleo.CODIGOS_ERRO_EMAIL).toContain('REDEFINICAO_VENCIDA');
    expect(Nucleo.CODIGOS_RETIDA).not.toContain('REDEFINICAO_VENCIDA');
  });

  it('padrões de fábrica e da casca', () => {
    expect(Nucleo.PADROES_CONFIG_EMAIL).toMatchObject({
      enabled: '0',
      port: '587',
      encryption: 'tls',
      timeout: '15',
    });
    expect(Object.keys(Nucleo.PADROES_CASCA)).toHaveLength(15);
    expect(Object.keys(Nucleo.FONTES_CASCA)).toHaveLength(8);
    expect(Nucleo.FONTES_CASCA).toHaveProperty([Nucleo.PADROES_CASCA.font]);
    expect(Nucleo.FILA_EMAIL).toMatchObject({ maxTentativas: 3, reservaMinutos: 10, assuntoMax: 250 });
  });

  it('XN31 (decisão do dono, 23/12/2026): 60 min entre as tentativas da fila, nunca menos que a reserva', () => {
    expect(Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos).toBe(60);
    expect(Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos).toBeGreaterThanOrEqual(
      Nucleo.FILA_EMAIL.reservaMinutos,
    );
  });

  it('XN31 (ver1-carga-02): a estatística da fila diz quantas esperam a próxima tentativa e quando a primeira volta', () => {
    const base = { pendentes: 5, enviados: 0, falhas: 0, retidos: 0 };
    // os dois campos são obrigatórios: a tela e a tarefa sempre os têm
    expect(Nucleo.EstatisticaFila.safeParse(base).success).toBe(false);
    expect(
      Nucleo.EstatisticaFila.safeParse({ ...base, esperando: 5, proximaTentativa: '2026-12-23 14:05:09' })
        .success,
    ).toBe(true);
    expect(Nucleo.EstatisticaFila.safeParse({ ...base, esperando: 0, proximaTentativa: null }).success).toBe(
      true,
    );
    // a hora vem como o banco a grava, não formatada
    expect(
      Nucleo.EstatisticaFila.safeParse({ ...base, esperando: 1, proximaTentativa: '23/12/2026 14:05' })
        .success,
    ).toBe(false);
    expect(Nucleo.MENSAGENS_NUCLEO.filaEsperando(5, 60, '2026-12-23 14:05:09')).toBe(
      'fila-email: 5 esperando a próxima tentativa (60 min entre as tentativas); a primeira volta à fila em 23/12/2026 14:05 (horário do banco) e sai na rodada seguinte',
    );
    expect(Nucleo.MENSAGENS_NUCLEO.filaEsperando(2, 60, null)).toBe(
      'fila-email: 2 esperando a próxima tentativa (60 min entre as tentativas)',
    );
  });

  it('status da fila só com os valores do ENUM do banco', () => {
    expect(Nucleo.StatusFila.options).toEqual(['pending', 'sent', 'failed']);
    expect(Nucleo.StatusFila.safeParse('cancelled').success).toBe(false);
  });

  it('textos do Mailer', () => {
    const M = Nucleo.MENSAGENS_NUCLEO;
    expect(M.conexaoFalhou('smtp.exemplo.test', 587, '')).toBe(
      'Conexão com smtp.exemplo.test:587 falhou: sem detalhe.',
    );
    expect(M.tlsFalhou('')).toBe('A negociação TLS falhou.');
    expect(M.etapaRecusada('DATA', '554 recusado')).toBe('O servidor recusou na etapa "DATA": 554 recusado');
  });
});

describe('tarefas e registro de execução', () => {
  it('nome da tarefa', () => {
    for (const n of ['fila-email', 'limpeza', 'documentos-vencimentos']) {
      expect(Nucleo.NomeTarefa.safeParse(n).success, n).toBe(true);
    }
    for (const n of ['Fila', '1abc', '-x', 'a'.repeat(41), 'fila email', 'fila_email']) {
      expect(Nucleo.NomeTarefa.safeParse(n).success, n).toBe(false);
    }
    expect(Nucleo.chaveExecucao('limpeza')).toBe('tarefas.limpeza.ultima_execucao');
    expect(Nucleo.travaDaTarefa('fila-email')).toBe('unificar:tarefa:fila-email');
    expect(Object.keys(Nucleo.TAREFAS_DO_NUCLEO)).toEqual(['fila-email', 'limpeza']);
  });

  const registro = {
    tarefa: 'fila-email',
    inicio: '2026-12-12 04:20:01',
    fim: '2026-12-12 04:20:03',
    duracaoMs: 1834,
    situacao: 'ok',
    motivo: null,
    contagens: { enviados: 3, falhas: 0, reagendados: 1, retidos: 0 },
    versao: '8c3c5f3',
  };

  it('aceita o exemplo de §3.5 e o da limpeza', () => {
    expect(Nucleo.RegistroExecucao.parse(registro)).toEqual(registro);
    const limpeza = {
      ...registro,
      tarefa: 'limpeza',
      situacao: 'recusada',
      motivo: 'sem_backup_do_dia',
      contagens: { total: 12, porAlvo: { audit: 10, logs: 2 }, pulados: ['doc_history'], comErro: [] },
    };
    expect(Nucleo.RegistroExecucao.safeParse(limpeza).success).toBe(true);
  });

  it('recusa texto livre: chave a mais, contagem em texto, mensagem de erro', () => {
    expect(Nucleo.RegistroExecucao.safeParse({ ...registro, erro: 'falhou' }).success).toBe(false);
    expect(
      Nucleo.RegistroExecucao.safeParse({ ...registro, contagens: { para: 'pessoa@example.com' } }).success,
    ).toBe(false);
    expect(
      Nucleo.RegistroExecucao.safeParse({
        ...registro,
        contagens: { comErro: ['Permission denied: /var/log/x'] },
      }).success,
    ).toBe(false);
    expect(Nucleo.RegistroExecucao.safeParse({ ...registro, versao: 'v 1' }).success).toBe(false);
  });

  it('comprovante do backup: mesmo dia e não no futuro', () => {
    expect(Nucleo.comprovanteValeHoje('2026-12-12 02:58:00', '2026-12-12 04:20:00')).toBe(true);
    expect(Nucleo.comprovanteValeHoje('2026-12-11 23:59:00', '2026-12-12 04:20:00')).toBe(false);
    expect(Nucleo.comprovanteValeHoje('2026-12-12 05:00:00', '2026-12-12 04:20:00')).toBe(false);
    expect(
      Nucleo.ComprovanteBackup.safeParse({ fim: '2026-12-12 02:58:00', snapshot: 'a1b2c3d4' }).success,
    ).toBe(true);
    expect(Nucleo.ComprovanteBackup.safeParse({ fim: '2026-12-12 02:58:00', snapshot: 'x' }).success).toBe(
      false,
    );
  });

  it('códigos de saída', () => {
    expect(Nucleo.SAIDA_TAREFA).toEqual({ ok: 0, falha: 1, usoInvalido: 2, recusada: 3 });
  });
});
