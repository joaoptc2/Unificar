/**
 * Assistente (core/src/Assistente.php, modules/meu/pages/assistente.php e
 * core/controllers/admin_assistente.php; docs/porte-meu-espaco.md
 * MS111–MS140 e N9).
 *
 * NENHUM identificador de modelo aparece aqui nem em arquivo versionado: a
 * lista de modelos e preços vem da configuração (tela de administração ou
 * IA_MODELOS no ambiente do servidor; DMS6). Os testes usam nomes fictícios.
 */
import { z } from 'zod';
import { arredondarPhp } from '../rh/perguntas';
import {
  CampoAparado,
  CampoMarcadoMeu,
  CampoMeu,
  DataHoraBanco,
  bytesUtf8,
  cortarCaracteres,
  tamanhoEmCaracteresMeu,
} from './comum';
import { ERROS_ASSISTENTE } from './mensagens';

/** Teto do texto enviado (Assistente::TAMANHO_MAX), em caracteres. */
export const TAMANHO_MAX_ASSISTENTE = 24_000;
/** max_tokens das funções do Meu espaço (assistente.php) e do teste da administração. */
export const MAX_TOKENS_FUNCOES = 1500;
export const MAX_TOKENS_TESTE = 100;
/** Faixa do max_tokens (perguntar: max(256, min(8000, x))). */
export const FAIXA_MAX_TOKENS = { minimo: 256, maximo: 8000, padrao: 2000 } as const;
/** Tempo total da chamada (TIMEOUT 60 s); sem novas tentativas automáticas (DMS7). */
export const TEMPO_LIMITE_MS = 60_000;
/** Teto padrão do mês em centavos de dólar (ia.teto_centavos) e a faixa da tela. */
export const TETO_PADRAO_CENTAVOS = 2000;
export const TETO_MAXIMO_CENTAVOS = 1_000_000;
/** Trecho da resposta do teste mostrado na administração. */
export const CARACTERES_TRECHO_TESTE = 160;

export const FUNCOES_ASSISTENTE = ['organizar', 'resumir', 'responder'] as const;
export type FuncaoAssistente = (typeof FUNCOES_ASSISTENTE)[number];

/** As três funções, com a instrução de sistema copiada do PHP (assistente.php:32-58). */
export const DEFINICOES_FUNCOES: Record<
  FuncaoAssistente,
  { rotulo: string; ajuda: string; sistema: string; entrada: 'livre' | 'solicitacoes' }
> = {
  organizar: {
    rotulo: 'Transformar anotação em tarefas',
    ajuda: 'Cole o que você anotou correndo. Devolve uma lista de tarefas, uma por linha.',
    sistema:
      'Você ajuda um profissional de hospital a organizar o próprio trabalho. ' +
      'Receba uma anotação solta e devolva uma lista de tarefas objetivas, uma por linha, ' +
      'começando cada linha com "- ". Não invente prazo, pessoa ou detalhe que não esteja ' +
      'no texto. Se algo estiver ambíguo, mantenha a ambiguidade em vez de escolher por ' +
      'conta própria. Responda em português do Brasil, sem preâmbulo.',
    entrada: 'livre',
  },
  resumir: {
    rotulo: 'Resumir minhas solicitações abertas',
    ajuda: 'Lê as solicitações que VOCÊ recebeu e estão abertas, e devolve o que é urgente.',
    sistema:
      'Você ajuda um profissional de hospital a priorizar. Receba uma lista de ' +
      'solicitações e devolva, em no máximo cinco linhas, o que precisa de atenção ' +
      'primeiro e por quê. Use só o que está na lista. Português do Brasil, sem preâmbulo.',
    entrada: 'solicitacoes',
  },
  responder: {
    rotulo: 'Rascunhar uma resposta',
    ajuda: 'Cole a mensagem recebida e diga em poucas palavras o que responder.',
    sistema:
      'Você redige respostas profissionais curtas para um funcionário de hospital. ' +
      'Receba a mensagem original e a intenção da resposta, e devolva SÓ o texto da ' +
      'resposta — sem assunto, sem saudação genérica de rodapé, sem explicar o que fez. ' +
      'Tom cordial e direto. Português do Brasil.',
    entrada: 'livre',
  },
};

/** Linha de uma solicitação aberta no "resumir" — o nome de quem pediu NÃO vai (assistente.php:78-86). */
export function linhaDeSolicitacao(
  titulo: string,
  prioridade: string,
  prazoBr: string | null,
  situacao: string,
): string {
  return `- ${titulo} (pedido por um colega, prioridade ${prioridade}${prazoBr ? `, prazo ${prazoBr}` : ''}, situação ${situacao})`;
}

/** Texto do "responder" com intenção (assistente.php:99-103). */
export function textoDeResposta(mensagem: string, intencao: string): string {
  return intencao === '' ? mensagem : `MENSAGEM RECEBIDA:\n${mensagem}\n\nO QUE RESPONDER:\n${intencao}`;
}

/**
 * Corte do texto que sai (mb_substr(usuario, 0, 24000)). No app o corte é
 * feito ANTES da prévia, e a prévia diz que cortou (XMS10).
 */
export function cortarParaEnvio(texto: string): { texto: string; cortado: boolean } {
  const cortado = cortarCaracteres(texto, TAMANHO_MAX_ASSISTENTE);
  return { texto: cortado, cortado: cortado.length !== texto.length };
}

/** Motivos da trava (Assistente::marcasSensiveis), na ordem e com o texto do PHP. */
export const MARCAS_SENSIVEIS = {
  cpf: 'algo com formato de CPF',
  cns: 'algo com formato de Cartão Nacional de Saúde',
  contexto: 'palavras de contexto assistencial (prontuário, paciente, leito, CID, diagnóstico)',
} as const;

const RE_CPF_PONTUADO = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;
const RE_ONZE_DIGITOS = /(?<!\d)\d{11}(?!\d)/;
const RE_QUINZE_DIGITOS = /(?<!\d)\d{15}(?!\d)/;
/**
 * O PHP usa /iu: com /u o PCRE do PHP liga o UCP, e \b passa a considerar
 * letras acentuadas como letra. Em JavaScript o \b é só ASCII; a fronteira
 * é refeita com \p{L}\p{N}_ dos dois lados.
 */
const RE_CONTEXTO =
  /(?<![\p{L}\p{N}_])(prontu[áa]rio|paciente|leito|CID[- ]?10|diagn[óo]stico|interna[çc][ãa]o)(?![\p{L}\p{N}_])/iu;

/** Rede, não garantia: reconhece formato (diferencial contra o PHP no porte, §7). */
export function marcasSensiveis(texto: string): string[] {
  const achados: string[] = [];
  if (RE_CPF_PONTUADO.test(texto) || RE_ONZE_DIGITOS.test(texto)) achados.push(MARCAS_SENSIVEIS.cpf);
  if (RE_QUINZE_DIGITOS.test(texto)) achados.push(MARCAS_SENSIVEIS.cns);
  if (RE_CONTEXTO.test(texto)) achados.push(MARCAS_SENSIVEIS.contexto);
  return achados;
}

/** Um modelo configurado: id, rótulo e preço por milhão de tokens em centavos de dólar. */
export const ModeloAssistente = z.object({
  id: z
    .string()
    .min(1)
    .max(60)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/),
  rotulo: z.string().min(1).max(120),
  entrada: z.number().int().nonnegative().max(1_000_000),
  saida: z.number().int().nonnegative().max(1_000_000),
});
export type ModeloAssistente = z.infer<typeof ModeloAssistente>;

/** Lista configurada (ia.modelos ou IA_MODELOS): ids únicos; vazia = Assistente indisponível. */
export const ListaModelos = z
  .array(ModeloAssistente)
  .max(20)
  .refine((l) => new Set(l.map((m) => m.id)).size === l.length, { message: 'ids repetidos' });
export type ListaModelos = z.infer<typeof ListaModelos>;

/** Assistente::modelo: o gravado se estiver na lista; senão o primeiro da lista (XMS12); null sem lista. */
export function modeloEfetivo(gravado: string, lista: ListaModelos): ModeloAssistente | null {
  return lista.find((m) => m.id === gravado) ?? lista[0] ?? null;
}

/** Assistente::custo: milésimos de centavo = round((in·entrada + out·saída) / 1000), meio para longe do zero. */
export function custoMilicentavos(
  modelo: Pick<ModeloAssistente, 'entrada' | 'saida'>,
  entrada: number,
  saida: number,
): number {
  return arredondarPhp((entrada * modelo.entrada + saida * modelo.saida) / 1000);
}

/** Estimativa de uma falha depois de sair: ceil(caracteres / 4) tokens de entrada, 0 de saída. */
export function tokensEstimados(texto: string): number {
  return Math.ceil(tamanhoEmCaracteresMeu(texto) / 4);
}

/** Folga de tokens para o envelope da chamada (papéis e separadores do sistema e da mensagem). */
export const FOLGA_TOKENS_ENVELOPE = 64;

/**
 * Teto dos tokens de entrada de uma chamada, para a RESERVA do teto mensal
 * (revisão 1, carga1-06): um token nunca cobre menos de um byte do texto,
 * então os bytes UTF-8 do sistema e do texto, mais a folga do envelope,
 * ficam acima do que o fornecedor conta. O ceil(caracteres / 4) do PHP
 * (que continua sendo a estimativa da falha depois de sair) subestima texto
 * em CJK, que gasta perto de um token por caractere.
 */
export function tokensDeEntradaNoMaximo(sistema: string, texto: string): number {
  return bytesUtf8(sistema) + bytesUtf8(texto) + FOLGA_TOKENS_ENVELOPE;
}

/** Assistente::saldo em centavos: sem teto (≤ 0) → infinito; senão teto − floor(gasto / 1000), nunca negativo. */
export function saldoCentavos(tetoCentavos: number, gastoMilicentavos: number): number {
  if (tetoCentavos <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(0, tetoCentavos - Math.floor(gastoMilicentavos / 1000));
}

/** explicarErro (Assistente.php:317-328). A mensagem da API só vai para a tela, nunca para ia_uso (XMS11). */
export function explicarErroHttp(http: number, mensagemDaApi: string): string {
  if (http === 401) return ERROS_ASSISTENTE.chaveRecusada;
  if (http === 402) return ERROS_ASSISTENTE.semCredito;
  if (http === 404) return ERROS_ASSISTENTE.modeloInexistente;
  if (http === 413) return ERROS_ASSISTENTE.grandeDemais;
  if (http === 429) return ERROS_ASSISTENTE.muitasChamadas;
  if (http >= 500) return ERROS_ASSISTENTE.indisponivel(http);
  return ERROS_ASSISTENTE.recusou(http, mensagemDaApi);
}

/** Prévia: o texto EXATO que sairá (já cortado), as marcas e uma assinatura do servidor (XMS9). */
export const PreviaEntrada = z.object({
  funcao: z.enum(FUNCOES_ASSISTENTE),
  texto: CampoAparado,
  intencao: CampoAparado,
});
export type PreviaEntrada = z.infer<typeof PreviaEntrada>;

export const PreviaResposta = z.object({
  funcao: z.enum(FUNCOES_ASSISTENTE),
  texto: z.string(),
  cortado: z.boolean(),
  marcas: z.array(z.string()),
  /** HMAC(usuário, função, texto, validade) com a chave do app; vale poucos minutos. */
  assinatura: z.string().max(200),
  saldoCentavos: z.number().nullable(),
});
export type PreviaResposta = z.infer<typeof PreviaResposta>;

export const EnvioEntrada = z.object({
  funcao: z.enum(FUNCOES_ASSISTENTE),
  texto: z.string().max(TAMANHO_MAX_ASSISTENTE * 2),
  assinatura: z.string().max(200),
  confirmo: CampoMarcadoMeu,
});
export type EnvioEntrada = z.infer<typeof EnvioEntrada>;

export const EnvioResposta = z.object({
  resposta: z.string(),
  enviado: z.string(),
  saldoCentavos: z.number().nullable(),
});
export type EnvioResposta = z.infer<typeof EnvioResposta>;

/** Configuração da administração (admin_assistente.php, save). A chave nunca volta na resposta. */
export const ConfiguracaoAssistenteEntrada = z.object({
  ativo: CampoMarcadoMeu,
  /** Em branco mantém a chave guardada. */
  chave: z.string().max(500).optional(),
  remover_chave: CampoMarcadoMeu,
  modelo: CampoMeu,
  teto: CampoMeu,
  /** Lista de modelos e preços (DMS6); ausente = mantém a gravada. */
  modelos: ListaModelos.optional(),
});
export type ConfiguracaoAssistenteEntrada = z.infer<typeof ConfiguracaoAssistenteEntrada>;

export const ResumoDoMes = z.object({
  chamadas: z.number().int().nonnegative(),
  centavos: z.number().int().nonnegative(),
  tokens: z.number().int().nonnegative(),
  falhas: z.number().int().nonnegative(),
});
export type ResumoDoMes = z.infer<typeof ResumoDoMes>;

export const ConfiguracaoAssistenteResposta = z.object({
  ativo: z.boolean(),
  temChave: z.boolean(),
  chaveIlegivel: z.boolean(),
  /** APP_KEY de exemplo: a tela avisa que a chave guardada não está protegida. */
  chaveDoAppDeExemplo: z.boolean(),
  modelo: z.string().nullable(),
  modelos: ListaModelos,
  /** De onde veio a lista: banco (tela), ambiente do servidor ou nenhuma. */
  origemModelos: z.enum(['banco', 'ambiente', 'nenhuma']),
  tetoCentavos: z.number().int().nonnegative(),
  resumo: ResumoDoMes,
  atualizadoEm: DataHoraBanco.nullable(),
});
export type ConfiguracaoAssistenteResposta = z.infer<typeof ConfiguracaoAssistenteResposta>;

/** Tela do Assistente (GET /meu/assistente): as funções, o saldo e o teto do texto (MS111–MS113, MS123). */
export const AssistenteTela = z.object({
  funcoes: z.array(
    z.object({
      id: z.enum(FUNCOES_ASSISTENTE),
      rotulo: z.string(),
      ajuda: z.string(),
      entrada: z.enum(['livre', 'solicitacoes']),
    }),
  ),
  /** null = sem teto (a tela não mostra "Resta US$ X no mês"). */
  saldoCentavos: z.number().nullable(),
  tamanhoMax: z.number().int().positive(),
});
export type AssistenteTela = z.infer<typeof AssistenteTela>;

/** Validade da prévia assinada (XMS9): passado o prazo, a pessoa revê o texto. */
export const VALIDADE_PREVIA_S = 15 * 60;

/** Resposta do "Testar a conexão" da administração (MS135). */
export const TesteAssistenteResposta = z.object({ ok: z.boolean(), mensagem: z.string() });
export type TesteAssistenteResposta = z.infer<typeof TesteAssistenteResposta>;

/** Resposta do salvar da administração (MS134): o aviso de "não foi ligado" e a configuração. */
export const GravacaoAssistenteResposta = z.object({
  mensagem: z.string(),
  aviso: z.string().nullable(),
  configuracao: ConfiguracaoAssistenteResposta,
});
export type GravacaoAssistenteResposta = z.infer<typeof GravacaoAssistenteResposta>;

/** O "Testar a conexão" da administração (admin_assistente.php:58-65): instrução e texto do PHP. */
export const TESTE_DA_ADMINISTRACAO = {
  sistema:
    'Você está sendo testado pela tela de configuração de um portal hospitalar. ' +
    'Responda em português, em uma única frase curta, confirmando que a conexão funciona.',
  texto: 'Responda apenas: a conexão está funcionando.',
} as const;
