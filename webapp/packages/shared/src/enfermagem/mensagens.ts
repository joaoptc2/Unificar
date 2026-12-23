/**
 * Textos que a API devolve e a tela mostra (os avisos "flash" e as páginas de
 * erro do PHP da Busca Fonada). Os que vêm do PHP são cópia exata — o arquivo
 * e a linha estão nos requisitos de docs/porte-enfermagem.md; os marcados
 * "novo" existem só no app (divergências XE de lá). As datas entram já em
 * dd/mm/aaaa (dataBr) e os anos são os de ANO_MINIMO e anoMaximo().
 */
import {
  ANO_MINIMO,
  CONFIRMACAO_EXCLUSAO,
  JANELA_VIGILANCIA_DIAS,
  TETO_CIRURGIAS_POR_CONSULTA,
  TETO_LINHAS_IMPORTACAO,
} from './catalogo';

/** Rótulos das datas na mensagem de EF48 (paciente.php:93, 113, 196, 232). */
export const ROTULOS_DATA = {
  tentativa: 'da tentativa',
  contato: 'do contato',
  retorno: 'do retorno',
  diagnostico: 'do diagnóstico',
} as const;
export type RotuloData = keyof typeof ROTULOS_DATA;

export const MENSAGENS_ENFERMAGEM = {
  // Acesso (index.php da raiz, E/index.php, Core\Perms)
  moduloDesativado: 'Módulo não encontrado ou desativado.',
  semAcessoAoModulo: 'Você não tem acesso a este módulo. Solicite ao administrador.',
  semPermissao: 'Você não tem permissão para esta ação. Solicite ao administrador.',
  paginaNaoEncontrada: 'Página não encontrada na Enfermagem.',
  cirurgiaNaoEncontrada: 'Cirurgia não encontrada.',

  // Datas do formulário da ficha (paciente.php:45-68)
  cirurgiaFutura: (dataCirurgiaBr: string) =>
    `A cirurgia está marcada para ${dataCirurgiaBr}: ainda não há ligação a registrar. Se a data da cirurgia estiver errada, corrija em Editar.`,
  dataInvalida: (rotulo: RotuloData, digitado: string, anoMax: number) =>
    `Data ${ROTULOS_DATA[rotulo]} inválida (${digitado}). Confira o dia, o mês e o ano com 4 dígitos (de ${ANO_MINIMO} a ${anoMax}).`,
  dataForaDoPeriodo: (rotulo: RotuloData, digitado: string, dataCirurgiaBr: string) =>
    `Data ${ROTULOS_DATA[rotulo]} fora do período (${digitado}): precisa estar entre a data da cirurgia (${dataCirurgiaBr}) e hoje. Se a data da cirurgia estiver errada, corrija em Editar.`,

  // Tentativa (paciente.php:72-108)
  escolhaResultado: 'Escolha o resultado da tentativa.',
  falouNoContato30: 'Conseguiu falar com o paciente? Preencha o questionário de 30 dias ao lado.',
  falouNoRetorno: (dias: 60 | 90) =>
    `Conseguiu falar com o paciente? Registre pelo formulário do retorno de ${dias} dias.`,
  avisoObito: (faleceuEncerra: boolean) =>
    'Tentativa registrada: PACIENTE FALECEU. AVISAR CCIH no mesmo dia.' +
    (faleceuEncerra ? ' A vigilância deste paciente foi encerrada.' : ''),
  tentativaEncerrou: (rotuloResultado: string) =>
    `Tentativa registrada. A vigilância deste paciente foi encerrada (${rotuloResultado}): não é preciso ligar de novo.`,
  tentativaRegistrada: 'Tentativa registrada.',

  // Questionário (paciente.php:110-181)
  responda7:
    'Responda as 7 perguntas do questionário antes de salvar. Se a ligação caiu, registre uma tentativa (PACIENTE DESLIGOU).',
  contatoJaRealizado: (feitoEmBr: string, marcoBr: string) =>
    'O contato de 30 dias já foi realizado' +
    (feitoEmBr !== '' ? ` em ${feitoEmBr}` : '') +
    `. Um questionário com data antes do 30º dia (${marcoBr}) não substitui esse contato; para corrigir as respostas, use a data do contato realizado.`,
  questionarioAntecipado: (marcoBr: string) =>
    `Questionário registrado ANTES do 30º dia: o alerta já vale, mas a vigilância de 30 dias continua — ligue de novo a partir de ${marcoBr}.`,
  questionarioRegistrado: 'Questionário de 30 dias registrado. Confira o alerta.',

  // Retornos de 60/90 dias (paciente.php:183-224)
  semProtese: (dias: 60 | 90) =>
    `Cirurgia sem prótese: não há retorno de ${dias} dias (a vigilância é de 30 dias). Se a cirurgia tem prótese, corrija em Editar.`,
  retornoPendente: (dias: 60 | 90) => `Tentativa registrada; o retorno de ${dias} dias continua pendente.`,
  retornoAntecipado: (dias: 60 | 90, marcoBr: string) =>
    `Retorno de ${dias} dias registrado ANTES do ${dias}º dia: continua pendente — ligue de novo a partir de ${marcoBr}.`,
  retornoRegistrado: (dias: 60 | 90) => `Retorno de ${dias} dias registrado.`,

  // Avaliação e exclusão (paciente.php:226-247)
  avaliacaoSalva: 'Avaliação da CCIH salva.',
  cirurgiaExcluida: 'Cirurgia excluída.',
  confirmacaoExcluir: 'Excluir esta cirurgia e todo o histórico de ligações? Não dá para desfazer.',
  /** novo (XE4, PE3) */
  digiteParaExcluir: `Para excluir, digite ${CONFIRMACAO_EXCLUSAO}.`,
  /** novo (XE4, PE3) */
  confirmacaoExclusaoAusente: `Exclusão não confirmada: digite ${CONFIRMACAO_EXCLUSAO} para excluir a cirurgia e as ligações.`,

  // Cadastro e edição (editar.php:39-72)
  informeData: 'Informe a data da cirurgia.',
  dataCirurgiaInvalida: (digitado: string, anoMax: number) =>
    `Data da cirurgia inválida (${digitado}): confira o dia, o mês e o ano com 4 dígitos (de ${ANO_MINIMO} a ${anoMax}).`,
  informePaciente: 'Informe o nome do paciente.',
  informeMedico: 'Informe o médico.',
  escolhaProcedimento: 'Escolha o procedimento.',
  emailInvalido: 'E-mail inválido.',
  cirurgiaAtualizada: 'Cirurgia atualizada.',
  cirurgiaCadastrada: 'Cirurgia cadastrada. Registre as ligações quando chegar o prazo.',
  /** novo (PE8): a data da cirurgia gravada não é de calendário (só por SQL manual). */
  dataCirurgiaIlegivel: 'Data da cirurgia inválida — corrija em Editar.',

  // Importação (importar.php:55-153)
  selecioneCsv: 'Selecione um arquivo CSV válido.',
  arquivoGrande: 'Arquivo inválido ou grande demais (máx. 5 MB).',
  linhaDataInvalida: (linha: number, digitado: string, anoMax: number) =>
    `Linha ${linha}: data da cirurgia inválida (${digitado}) — use dd/mm/aaaa, com ano de ${ANO_MINIMO} a ${anoMax}.`,
  linhaIncompleta: (linha: number) =>
    `Linha ${linha}: faltam dados obrigatórios (data/paciente/médico/procedimento).`,
  importacaoConcluida: (inseridos: number, pulados: number) =>
    `Importação concluída: ${inseridos} cadastrada(s), ${pulados} pulada(s).`,
  /** novo (XE8, PE6) */
  linhasDemais: `O arquivo tem mais de ${TETO_LINHAS_IMPORTACAO.toLocaleString('pt-BR')} linhas de dados. Divida a planilha e importe em partes; nada foi gravado.`,
  /** novo (XE8) */
  importacaoEmAndamento:
    'Já há uma importação em andamento. Espere terminar e envie de novo; nada foi gravado.',
  /** novo (XE8): falha de banco no meio, tudo desfeito. */
  importacaoDesfeita: 'A importação não terminou e foi desfeita; nada foi gravado. Tente de novo.',

  // Listas (config.php:19-51)
  procedimentoSalvo: 'Procedimento salvo.',
  procedimentoRemovido: 'Procedimento removido.',
  medicoSalvo: 'Médico salvo.',
  medicoRemovido: 'Médico removido.',
  confirmarRemover: (nome: string) => `Remover "${nome}"?`,

  // Lista e painel (pacientes.php, painel.php)
  listaVazia: 'Nenhuma cirurgia encontrada com esses filtros.',
  filaVazia: 'Nenhuma ligação pendente. Tudo em dia.',
  semVermelhos: 'Nenhum alerta vermelho.',
  semRetornosVencidos: 'Nenhum retorno de prótese vencido.',
  semTentativas: 'Nenhuma ligação registrada ainda.',
  /** novo (XE2, PE1) */
  notaJanela: (desdeBr: string) =>
    `Mostrando as cirurgias a partir de ${desdeBr} (janela de vigilância de ${JANELA_VIGILANCIA_DIAS} dias). As mais antigas estão em Pacientes, com "Todas as datas".`,
  /** novo (XE2, PE1): a mesma janela na lista padrão, com o atalho "Todas as datas" ao lado. */
  notaJanelaLista: (desdeBr: string) =>
    `Mostrando as cirurgias a partir de ${desdeBr} (janela de vigilância de ${JANELA_VIGILANCIA_DIAS} dias).`,
  /** novo (XE13): os filtros que só os cartões do painel põem na lista. */
  filtroFila: 'Ligar ou em andamento',
  filtroRetornoVencido: 'Retorno de 60/90 dias vencido',
  /** novo (web2-05): gravou, mas a releitura da ficha falhou (aviso fixo com "Recarregar"). */
  fichaDesatualizada: 'Gravado, mas não foi possível atualizar a ficha.',
  fichaDesatualizadaDetalhe:
    'O que aparece abaixo pode não mostrar o que acabou de ser gravado; clique em “Recarregar” antes de registrar outra coisa.',
  fichaAindaDesatualizada: 'Ainda não foi possível atualizar; tente de novo em alguns segundos.',
  /** novo (XE20): a fila dos cálculos (painel, lista com filtro calculado, relatório) está cheia ou demorou demais. */
  calculosOcupados: 'Há muitas consultas da Busca Fonada em andamento. Tente de novo em alguns segundos.',
  /** novo (XE7, PE7) */
  consultaGrande: `A consulta abrange mais de ${TETO_CIRURGIAS_POR_CONSULTA.toLocaleString('pt-BR')} cirurgias. Escolha o mês da cirurgia ou volte à janela de vigilância.`,
  /** novo (XE4, PE3): o diálogo diz quantas ligações saem junto. */
  ligacoesQueSaem: (n: number) =>
    n === 0
      ? 'A cirurgia não tem ligações registradas.'
      : n === 1
        ? 'Sai junto 1 ligação registrada.'
        : `Saem juntas ${n} ligações registradas.`,
  /** novo (carga1-02): a ficha mostra só as ligações mais recentes. */
  tentativasMostradas: (mostradas: number, total: number) =>
    `Mostrando as ${mostradas.toLocaleString('pt-BR')} ligações mais recentes de ${total.toLocaleString('pt-BR')}.`,
  /** novo (web1-02): o arquivo já chegou ao servidor; daqui em diante a importação não se cancela. */
  importacaoGravando: 'Gravando a importação… não feche a página.',
  /** novo (web1-05): o texto bate sem considerar maiúsculas, mas a confirmação pede EXCLUIR em maiúsculas. */
  confirmacaoEmMaiusculas: 'Digite EXCLUIR em letras maiúsculas.',

  // Relatório (relatorio.php:111-117)
  ignorados: (itens: readonly string[]) =>
    `A configuração enf.resultados_encerram tem itens que não valem e foram ignorados: ${itens.join(', ')}. Valem só as chaves do sistema de resultados sem sucesso (nao_atendeu, caixa, incorreto, desligou, recusou, duplicado, faleceu).`,
} as const;
