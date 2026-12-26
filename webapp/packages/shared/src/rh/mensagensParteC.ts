/**
 * Textos exatos da parte (c) que o servidor devolve (docs/porte-rh-parte-c.md,
 * §2). Os do PHP ficam iguais, inclusive os sem acento; os do app estão
 * marcados com "app".
 */
export const MENSAGENS_RH_PARTE_C = {
  // Canal de denúncias (RHC11–RHC23)
  relatoCurto: 'Descreva o ocorrido (assunto e um relato com pelo menos 20 caracteres).',
  semConsentimento: 'Confirme que leu como o canal funciona antes de enviar.',
  anexoRecusado: 'Anexo recusado: ',
  denunciaNaoEncontrada: 'Denúncia não encontrada.',
  denunciaAtualizada: 'Denúncia atualizada: ',
  escrevaAMensagem: 'Escreva a mensagem.',
  denunciaEncerradaComissao:
    'Denúncia encerrada: reabra (status "em apuração") para conversar com o denunciante.',
  mensagemComissaoEnviada: 'Mensagem enviada. O denunciante a verá ao consultar o protocolo.',
  credenciaisNaoConferem: 'Protocolo ou chave não conferem.',
  muitasTentativas: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
  mensagemDenuncianteEnviada: 'Mensagem enviada à comissão.',
  denunciaEncerradaDenunciante: 'Esta denúncia já foi encerrada; não aceita novas mensagens.',
  /** app (DR201): bilhete ausente, vencido ou já usado. */
  bilheteInvalido: 'Não foi possível confirmar o envio. Volte à página do canal e tente de novo.',
  /** app (DR201): teto global de bilhetes vivos na hora. */
  canalOcupado: 'O canal está recebendo muitos envios agora. Tente de novo em alguns minutos.',
  // Comunicados (RHC28–RHC36)
  comunicadoObrigatorios: 'Título e corpo do comunicado são obrigatórios.',
  comunicadoNaoEncontrado: 'Comunicado não encontrado.',
  comunicadoIndisponivel: 'Comunicado indisponível.',
  comunicadoPublicado: 'Comunicado publicado.',
  comunicadoRascunho: 'Comunicado salvo como rascunho.',
  comunicadoAtualizado: 'Comunicado atualizado.',
  comunicadoExcluido: 'Comunicado excluído.',
  /** carga1-02 (texto do app): o despacho falhou depois de gravar; as marcas voltaram e ele é refeito. */
  despachoPendente: ' O envio dos avisos não terminou e será refeito ao salvar de novo.',
  // Pesquisas (RHC41–RHC51)
  tituloObrigatorio: 'Título obrigatório.',
  semPerguntaValida: 'Adicione ao menos uma pergunta.',
  pesquisaNaoEncontrada: 'Pesquisa não encontrada.',
  pesquisaAtualizada: 'Pesquisa atualizada.',
  perguntasCongeladas: ' As perguntas não foram alteradas porque já existem respostas.',
  pesquisaEncerrada: 'Pesquisa encerrada.',
  pesquisaExcluida: 'Pesquisa excluída.',
  pesquisaIndisponivel: 'Pesquisa indisponível.',
  foraDoDepartamento: 'Esta pesquisa não é destinada ao seu departamento.',
  jaRespondeu: 'Você já respondeu esta pesquisa.',
  responderCorretamente: 'Responda corretamente: ',
  erroAoRegistrar: 'Não foi possível registrar a resposta. Tente novamente.',
  respostaRegistrada: 'Resposta registrada. Obrigado por participar!',
  // Recrutamento (RHC54–RHC65)
  tituloDaVaga: 'Título é obrigatório.',
  vagaCriada: 'Vaga criada com sucesso.',
  vagaNaoEncontrada: 'Vaga não encontrada.',
  vagaAtualizada: 'Vaga atualizada.',
  movimentoInvalido: 'Vaga, candidato ou etapa inválidos.',
  candidatoMovido: 'Candidato movido com sucesso.',
  candidatoAvaliado: 'Candidato avaliado com sucesso.',
  cpfInvalido: 'CPF inválido.',
  /** A vaga fechada ou inexistente na candidatura pública (C/PublicRecruitmentController.php:38). */
  vagaEncerrada: 'Vaga não encontrada ou já encerrada.',
  // Onboarding (RHC72) — sem acento, como no PHP
  modeloNaoEncontrado: 'Template nao encontrado.',
  /**
   * Revisão 2 (web2-04, texto do app): quem toca em "Cancelar envio". O
   * cancelamento corta a subida; se ela já tinha terminado, o servidor pode
   * ter gravado — por isso o lembrete de conferir antes de repetir.
   */
  envioCancelado:
    'Envio cancelado. Se a barra já tinha chegado ao fim, confira a lista antes de enviar de novo.',
} as const;
