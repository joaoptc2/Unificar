/**
 * Textos exatos do PHP da parte (b) do RH — vencimentos, agenda, férias,
 * escalas e vacinação: avisos de tela, confirmações, mensagens de erro, os
 * títulos e as mensagens das notificações e os assuntos e corpos dos
 * e-mails das rotinas. A origem de cada um está no requisito citado
 * (RHB* de docs/porte-rh.md). Os textos sem acento ("obrigatorios",
 * "ferias") são assim no PHP e ficam iguais. Os marcados "app" não existem
 * no PHP (divergências XR101-XR199) e ficam listados em
 * `CHAVES_SO_DO_APP_PARTE_B`; o teste confere que todos os outros estão no
 * fonte do PHP.
 *
 * A falha do anexo do vencimento (XR113) usa `MENSAGENS_RH.falhaNoEnvio` da
 * parte (a), como os outros envios do RH (XR5).
 *
 * Nada aqui carrega CID, motivo de dispensa ou resultado de sorologia
 * (DR120): o nome da vacina ou do vencimento e as datas bastam para agir.
 */

const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Rótulo do registro "esquema anterior completo" (Vaccine::PRIOR_SCHEME_LABEL, M/Vaccine.php:50). */
export const ROTULO_ESQUEMA_PREVIO = 'Esquema anterior completo (sem datas)';

export const MENSAGENS_RH_B = {
  // ── Vencimentos (RHB7-RHB19) ──────────────────────────────────────────
  vencimentoObrigatorios: 'Preencha todos os campos obrigatórios.',
  vencimentoCadastrado: 'Vencimento cadastrado com sucesso.',
  vencimentoNaoEncontrado: 'Vencimento não encontrado.',
  vencimentoAtualizado: 'Vencimento atualizado com sucesso.',
  vencimentoExcluido: 'Vencimento excluído.',
  vencimentoConfirmarExcluir: 'Excluir este vencimento?',
  vencimentoNenhum: 'Nenhum vencimento encontrado.',
  vencimentoContagem: (n: number) => `${n} vencimento(s)`,
  /** `rh_expiration_history.notes` da renovação (C/ExpirationController.php:232). */
  vencimentoNotaRenovacao: 'Renovação',

  // ── Rotina de vencimentos (RHB20-RHB27) ───────────────────────────────
  avisoVencimentoProximoTitulo: (titulo: string) => `Vencimento próximo: ${titulo}`,
  avisoVencimentoProximoMensagem: (funcionario: string, titulo: string, dias: number, venceIso: string) =>
    `${funcionario} — ${titulo} vence em ${dias} dia(s) (${venceIso}).`,
  avisoVencidoTitulo: (titulo: string) => `VENCIDO: ${titulo}`,
  avisoVencidoMensagem: (funcionario: string, titulo: string, venceIso: string) =>
    `${funcionario} — ${titulo} VENCEU em ${dataBr(venceIso)}.`,
  avisoConselhoTitulo: 'Conselho Regional próximo do vencimento',
  avisoConselhoMensagem: (funcionario: string, conselho: string, numero: string, dias: number) =>
    `${funcionario} — ${conselho} ${numero} vence em ${dias} dia(s).`,
  /** H/Mailer.php:28: o assunto não é cortado (só o título da notificação, U6). */
  emailVencimentoAssunto: (item: string) => `Alerta de Vencimento — ${item}`,
  emailVencimentoTitulo: 'Alerta de Vencimento',
  emailVencimentoIntro: 'O seguinte item está próximo do vencimento ou já venceu:',
  /** Item do e-mail do vencido (cron/check_expirations.php:115). */
  emailVencimentoItemVencido: (titulo: string) => `${titulo} (VENCIDO)`,
  emailRodapeRh: (app: string) => `Este é um e-mail automático do módulo RH — ${app}.`,

  // ── Agenda (RHB28-RHB33) ──────────────────────────────────────────────
  agendaObrigatorios: 'Preencha os campos obrigatórios.',
  compromissoCadastrado: 'Compromisso cadastrado com sucesso.',
  compromissoNaoEncontrado: 'Compromisso não encontrado.',
  compromissoAtualizado: 'Compromisso atualizado.',
  compromissoExcluido: 'Compromisso excluído.',
  agendaSemFuncionario: 'Geral (sem funcionário)',
  /** app (XR116, DR126): o PHP não tem o botão. */
  compromissoConfirmarExcluir: 'Excluir este compromisso?',

  // ── Férias (RHB34-RHB43) ──────────────────────────────────────────────
  feriasObrigatorios: 'Preencha funcionário, data de início e fim.',
  feriasSobrepostas: 'Já existem férias no período para este funcionário.',
  feriasCadastradas: 'Férias cadastradas.',
  feriasNaoEncontradas: 'Férias não encontradas.',
  feriasAtualizadas: 'Férias atualizadas.',
  feriasDecididas: (status: 'aprovada' | 'rejeitada') => `Férias ${status}.`,
  feriasExcluidas: 'Férias excluídas.',
  feriasConfirmarRejeitar: 'Rejeitar estas ferias?',
  feriasNenhumRegistro: 'Nenhum registro.',
  /** app (XR119, DR134): o PHP não tem o botão. */
  feriasConfirmarExcluir: 'Excluir estas férias?',
  avisoFeriasDecididasTitulo: (status: 'aprovada' | 'rejeitada') => `Férias ${status}`,
  avisoFeriasDecididasMensagem: (
    inicioIso: string,
    fimIso: string,
    status: 'aprovada' | 'rejeitada',
    resposta: string,
  ) =>
    `Sua solicitação de férias (${dataBr(inicioIso)} a ${dataBr(fimIso)}) foi ${status}.` +
    (resposta !== '' ? ` ${resposta}` : ''),
  /** Pedido do funcionário (serviço da parte b, tela da parte c; RHB42). */
  feriasSemVinculo: 'Seu usuário não está vinculado a um funcionário.',
  feriasPedidoDatas: 'Informe as datas de início e fim das férias.',
  feriasFimAntesDoInicio: 'A data final deve ser posterior à inicial.',
  feriasPedidoPassado: 'As férias não podem começar em data passada.',
  feriasPedidoMaisDe30: 'O período não pode exceder 30 dias.',
  feriasPedidoVendidos: 'Dias de gozo + dias vendidos não podem exceder 30.',
  feriasPedidoSobreposto: 'Você já possui férias (solicitadas ou aprovadas) nesse período.',
  feriasPedidoFalhou: 'Não foi possível registrar a solicitação. Tente novamente.',
  feriasPedidoEnviado: 'Solicitação de férias enviada para aprovação do RH.',
  /** `rh_requests.subject` do pedido (C/VacationController.php:160), cortado em 200. */
  feriasPedidoAssunto: (inicioIso: string, fimIso: string, dias: number) =>
    `Férias: ${dataBr(inicioIso)} a ${dataBr(fimIso)} (${dias} dias)`,

  // ── Escalas (RHB44-RHB52) ─────────────────────────────────────────────
  escalaObrigatorios: 'Preencha todos os campos obrigatorios.',
  escalaConflito: 'Conflito: funcionario ja tem escala neste horario.',
  escalaCadastrada: 'Escala cadastrada.',
  escalaRemovida: 'Escala removida.',
  escalaConfirmarRemover: 'Remover?',
  escalaNaoEncontrada: 'Escala nao encontrada.',
  escalaTrocaPedida: 'Solicitacao de troca enviada para aprovacao.',
  escalaTrocaInvalida: 'Troca invalida.',
  escalaTrocaAprovada: 'Troca aprovada.',
  escalaNenhumaNaSemana: 'Nenhuma escala na semana selecionada.',
  escalaSelecioneDepartamento: 'Selecione um departamento acima para ver as escalas.',
  escalaMensalVazia: (mesPorExtenso: string) => `Nenhum funcionário ativo neste setor para ${mesPorExtenso}.`,
  /** app (XR111): a escala tem de ser de quem pede (ou quem pede tem shifts.edit). */
  escalaTrocaSoDaPropria: 'Só é possível pedir a troca de uma escala sua.',
  /** app (XR111): colega ativo, outro funcionário. */
  escalaTrocaColegaInvalido: 'Escolha um colega ativo para a troca.',
  /** app (XR111): a escala precisa estar agendada ou confirmada. */
  escalaTrocaSituacao: 'Esta escala não pode mais ser trocada.',
  /** app (XR111): o colega já tem escala no horário. */
  escalaTrocaConflito: 'Conflito: o colega já tem escala neste horário.',
  /**
   * app (XR112): horários no formato HH:MM. Início igual ao fim é o plantão
   * de 24 horas, como o PHP grava (revisão 1, fid1-02).
   */
  escalaHorarioInvalido: 'Informe início e fim válidos (HH:MM).',
  /** app (DR115): o funcionário tem de ser ativo e do setor da semana. */
  escalaFuncionarioForaDoSetor: 'Escolha um funcionário ativo deste setor.',

  // ── Vacinação: registros (RHB56-RHB58) ────────────────────────────────
  vacinaOuFuncionarioInvalido: 'Vacina ou funcionário inválido.',
  vacinaInformeData: 'Informe a data.',
  vacinaInformeResultado: 'Informe o resultado da sorologia.',
  vacinaSorologiaSemAssociacao:
    'Esta vacina não tem sorologia associada no catálogo: a sorologia não muda a situação dela. ' +
    'Registre como dose, ou peça a quem cuida do catálogo para preencher "Sorologia associada".',
  vacinaEsquemaPrevioRepetido: `Esta vacina já tem o registro "${ROTULO_ESQUEMA_PREVIO}". Para trocar, exclua o registro antigo.`,
  vacinaComprovanteRecusado: (erro: string) => `Comprovante recusado: ${erro}`,
  vacinaRegistroSalvo: 'Registro de vacina salvo.',
  vacinaRegistroNaoEncontrado: 'Registro não encontrado.',
  vacinaComprovanteDevolvido: 'Comprovante recusado; a solicitação voltou a aguardar o funcionário.',
  vacinaComprovanteValidado: 'Comprovante validado.',
  vacinaRegistroExcluido: 'Registro excluído.',
  /** `reason` padrão da dispensa (C/VaccineController.php:150). */
  vacinaMotivoDispensaPadrao: 'Dispensa',

  // ── Vacinação: solicitações (RHB59-RHB62) ─────────────────────────────
  vacinaSolicitacaoEnviada: 'Solicitação enviada ao funcionário.',
  vacinaSolicitacoesEnviadas: (n: number) => `${n} solicitação(ões) enviada(s).`,
  vacinaSolicitacaoCancelada: 'Solicitação cancelada.',
  vacinaConfirmarSolicitarTodos:
    'Enviar solicitação de renovação a TODOS os funcionários com vacinas vencidas ou vencendo?',
  vacinaConfirmarCancelar: 'Cancelar esta solicitação?',
  vacinaNenhumFuncionario: 'Nenhum funcionário com esses filtros.',
  vacinaNenhumaSolicitacao: 'Nenhuma solicitação.',
  avisoPedidoVacinaTitulo: (tipo: 'renovacao' | 'pendente', vacina: string) =>
    (tipo === 'pendente' ? 'Vacina pendente: ' : 'Renovação de vacina: ') + vacina,
  avisoPedidoVacinaMensagem: (prazoIso: string | null, mensagem: string | null) =>
    'O RH solicita o comprovante de vacinação' +
    (prazoIso ? ` até ${dataBr(prazoIso)}` : '') +
    '.' +
    (mensagem ? ` ${mensagem}` : ''),
  emailPedidoVacinaAssunto: (titulo: string) => `[RH] ${titulo}`,
  emailPedidoVacinaSaudacao: (funcionario: string) => `Olá, ${funcionario}.`,
  emailPedidoVacinaFecho: 'Envie o comprovante pela Minha Área (aba Vacinas) do portal.',
  /** Envio pelo funcionário (serviço da parte b, tela da parte c; RHB62). */
  vacinaEnvioDataInvalida: 'Informe a vacina e a data de aplicação (não pode ser futura).',
  vacinaEnvioSemArquivo: 'Anexe o comprovante (foto do cartão/carteira ou PDF).',
  vacinaEnvioFeito: 'Comprovante enviado. O RH vai validar o registro.',
  avisoComprovanteParaValidarTitulo: (vacina: string) => `Comprovante de vacina para validar: ${vacina}`,
  avisoComprovanteParaValidarMensagem: (funcionario: string) => `${funcionario} enviou o comprovante.`,

  // ── Rotina de vacinas (RHB65) ─────────────────────────────────────────
  avisoRotinaVacinaTitulo: (situacao: 'vencendo' | 'vencida', vacina: string) =>
    (situacao === 'vencida' ? 'Vacina vencida: ' : 'Vacina vencendo: ') + vacina,
  /** Ao RH: com validade, "vence/venceu em dd/mm/aaaa."; sem, a nota do motor (D6). */
  avisoRotinaVacinaMensagemRh: (
    funcionario: string,
    vacina: string,
    situacao: 'vencendo' | 'vencida',
    validadeIso: string | null,
    nota: string | null,
  ) =>
    `${funcionario} — ${vacina}` +
    (validadeIso === null
      ? `: ${nota ?? 'confira o registro da última dose.'}`
      : `${situacao === 'vencida' ? ' venceu em ' : ' vence em '}${dataBr(validadeIso)}.`),
  avisoRotinaVacinaMensagemFuncionario: (
    vacina: string,
    situacao: 'vencendo' | 'vencida',
    validadeIso: string | null,
  ) =>
    `Sua vacina ${vacina}` +
    (validadeIso === null
      ? ' precisa ser conferida pelo RH'
      : `${situacao === 'vencida' ? ' venceu em ' : ' vence em '}${dataBr(validadeIso)}`) +
    '. Envie o comprovante da renovação pela Minha Área.',
  vacinaRenovacaoAutomatica: 'Renovação automática por vencimento.',

  // ── Catálogo de vacinas (RHB63) ───────────────────────────────────────
  catalogoInformeNome: 'Informe o nome da vacina.',
  catalogoListaInvalida: (rotulo: string) =>
    `${rotulo}: use dias separados por vírgula, um por dose (ex.: 0,30,180).`,
  catalogoAtualizada: 'Vacina atualizada.',
  catalogoAdicionada: 'Vacina adicionada ao catálogo.',
  catalogoFalhaAoAdicionar: 'Não foi possível adicionar a vacina (nome já existente?).',
  catalogoEmUso: 'Esta vacina tem registros ou solicitações de funcionários — inative em vez de excluir.',
  catalogoRemovida: 'Vacina removida do catálogo.',
  /** app (XR118): o PHP dizia "Vacina atualizada." sem gravar. */
  catalogoNaoEncontrada: 'Vacina não encontrada.',

  // ── Só do app: falhas e recusas sem texto no PHP ──────────────────────
  /** app: a gravação falhou no banco (o PHP mostrava a página de erro). */
  falhaGravacao: 'Não foi possível gravar. Tente novamente.',
  /** app (DR115): o setor da escala não existe. */
  escalaSetorInvalido: 'Escolha um setor válido.',
  /** app (XR114): hora fora do formato HH:MM. */
  agendaHoraInvalida: 'Informe a hora no formato HH:MM.',
  /** Cancelar solicitação de vacina inexistente: o 404 do app, com o texto que o PHP já usa nas solicitações do portal. */
  vacinaSolicitacaoNaoEncontrada: 'Solicitação não encontrada.',
  /** app (XR122): recusar só o comprovante ainda não validado (o PHP apagava qualquer registro, PDR123). */
  vacinaRecusaSoPendente: 'Só comprovante pendente pode ser recusado.',
  /** app (XR124): "Pedir a todos" já em andamento (uma execução por vez). */
  vacinaLoteEmAndamento: 'Já há um pedido a todos em andamento. Aguarde e confira as solicitações.',
  /** app (XR126): painel de vacinas ou escala mensal sem setor com todas as vagas ocupadas. */
  leiturasLotadas: 'Muitas consultas pesadas ao mesmo tempo. Tente de novo em instantes.',
  /** app (XR127): emissão depois do vencimento. */
  vencimentoEmissaoDepois: 'A data de emissão não pode ser depois do vencimento.',
  /**
   * app (XR127, XR133): fim igual ou antes do início sem a confirmação de que
   * o compromisso termina no dia seguinte.
   */
  agendaFimAntesDoInicio:
    'O horário de fim não é depois do início. Se o compromisso termina no dia seguinte, marque "Termina no dia seguinte"; senão, corrija o horário.',
  /** app (XR133): a caixa do formulário do compromisso. */
  agendaTerminaNoDiaSeguinte: 'Termina no dia seguinte',
  /** app (XR133): o fim do compromisso que passa da meia-noite, na agenda ("23:00 – 00:30 (dia seguinte)"). */
  agendaSufixoDiaSeguinte: '(dia seguinte)',
} as const;

/** Chaves cujos textos não existem no PHP (divergências XR da parte b). */
export const CHAVES_SO_DO_APP_PARTE_B = [
  'compromissoConfirmarExcluir',
  'feriasConfirmarExcluir',
  'escalaTrocaSoDaPropria',
  'escalaTrocaColegaInvalido',
  'escalaTrocaSituacao',
  'escalaTrocaConflito',
  'escalaHorarioInvalido',
  'escalaFuncionarioForaDoSetor',
  'catalogoNaoEncontrada',
  'falhaGravacao',
  'escalaSetorInvalido',
  'agendaHoraInvalida',
  'vacinaRecusaSoPendente',
  'vacinaLoteEmAndamento',
  'leiturasLotadas',
  'vencimentoEmissaoDepois',
  'agendaFimAntesDoInicio',
  'agendaTerminaNoDiaSeguinte',
  'agendaSufixoDiaSeguinte',
] as const satisfies readonly (keyof typeof MENSAGENS_RH_B)[];

/** Rótulos das listas de dias do catálogo (C/VaccineController.php:189-190), usados na mensagem acima. */
export const ROTULOS_LISTAS_DE_DIAS = {
  dose_schedule_days: 'Dia de cada dose',
  dose_min_gap_days: 'Intervalo mínimo desde a anterior',
  dose_min_from_first_days: 'Intervalo mínimo desde a 1ª',
} as const;
