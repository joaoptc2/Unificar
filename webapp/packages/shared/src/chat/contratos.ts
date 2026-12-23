/**
 * Contratos das rotas do chat — {BASE_PATH}/api/chat/... — (docs/porte-chat.md
 * §3.1 e §8). As respostas vêm em camelCase, com as datas no formato do banco
 * (-03:00) e o texto das mensagens como foi gravado: a tela nunca o injeta
 * como HTML (CH27, D3).
 *
 * Os tetos dos contratos só barram abuso; os limites do PHP (10 000
 * caracteres do conteúdo, 200 do nome, 500 do tópico) são aplicados no
 * servidor, cortando como o PHP corta.
 */
import { z } from 'zod';
import { DataHoraBanco, IdRegistro } from '../intranet/comum';

/** Barreira de abuso dos textos: bem acima de qualquer coluna (o servidor corta como o PHP). */
const TEXTO = z.string().max(200_000);
const LISTA_DE_IDS = z.array(IdRegistro).max(5000);

export const TIPOS_DE_CANAL = ['public', 'private', 'direct'] as const;
export const TipoCanal = z.enum(TIPOS_DE_CANAL);
export type TipoCanal = z.infer<typeof TipoCanal>;

export const PAPEIS_NO_CANAL = ['owner', 'admin', 'member'] as const;
export const PapelNoCanal = z.enum(PAPEIS_NO_CANAL);

export const PRESENCAS = ['online', 'away', 'dnd', 'offline'] as const;
export const Presenca = z.enum(PRESENCAS);
export type Presenca = z.infer<typeof Presenca>;

export const TIPOS_DE_MENSAGEM = ['text', 'system', 'task_ref', 'meeting_ref', 'file'] as const;
export const TipoMensagem = z.enum(TIPOS_DE_MENSAGEM);

/** Intervalos do cliente (CH34), em milissegundos — os do config/app.php e do chat.js. */
export const INTERVALOS_CHAT = {
  pollingVisivel: 2000,
  pollingEmSegundoPlano: 8000,
  pulso: 30_000,
  /** XC8: a tela renova o "digitando" enquanto há texto. */
  renovarDigitando: 3000,
} as const;

/** Mensagens por página (config/app.php: pagination.messages). */
export const MENSAGENS_POR_PAGINA = 50;
/** Respostas por página da thread (carga1-06, XC37): o PHP devolvia todas de uma vez. */
export const RESPOSTAS_POR_PAGINA = 100;
/**
 * Teto da contagem de não lidas de um canal (carga1-03, XC36): a contagem
 * para aqui, e a tela mostra "999+".
 */
export const TETO_NAO_LIDAS = 1000;
/**
 * Teto dos membros iniciais de um canal novo (seg2-02): o PHP aceitava
 * quantos coubessem no max_input_vars (5 000), com duas consultas por id; o
 * resto entra depois, pelos membros do canal.
 */
export const MEMBROS_INICIAIS_MAX = 500;
/** Canais criados por pessoa por minuto (seg2-02): acima disso, 429. */
export const CANAIS_POR_MINUTO = 20;

// ---------------------------------------------------------------------------
// Peças
// ---------------------------------------------------------------------------

/** Uma pessoa como as telas do chat a mostram (D7: sem e-mail). */
export const PessoaChat = z.object({
  id: IdRegistro,
  nome: z.string(),
  avatar: z.string().nullable(),
  cargo: z.string().nullable(),
  setor: z.string().nullable(),
  presenca: Presenca,
});
export type PessoaChat = z.infer<typeof PessoaChat>;

export const MembroCanal = PessoaChat.extend({
  papel: PapelNoCanal,
  entrouEm: DataHoraBanco,
});
export type MembroCanal = z.infer<typeof MembroCanal>;

export const Reacao = z.object({
  emoji: z.string(),
  quantos: z.number().int().positive(),
  /** Nomes de quem reagiu, por nome (o título do botão). */
  nomes: z.array(z.string()),
  usuarios: z.array(IdRegistro),
});
export type Reacao = z.infer<typeof Reacao>;

export const AnexoMensagem = z.object({
  id: IdRegistro,
  nome: z.string(),
  tipo: z.string(),
  bytes: z.number().int().nonnegative(),
  imagem: z.boolean(),
});
export type AnexoMensagem = z.infer<typeof AnexoMensagem>;

export const MensagemChat = z.object({
  id: IdRegistro,
  canalId: IdRegistro,
  autorId: IdRegistro.nullable(),
  autorNome: z.string().nullable(),
  autorAvatar: z.string().nullable(),
  autorPresenca: Presenca,
  paiId: IdRegistro.nullable(),
  conteudo: z.string(),
  tipo: TipoMensagem,
  editada: z.boolean(),
  editadaEm: DataHoraBanco.nullable(),
  fixada: z.boolean(),
  respostas: z.number().int().nonnegative(),
  criadaEm: DataHoraBanco,
  anexos: z.array(AnexoMensagem),
  reacoes: z.array(Reacao),
});
export type MensagemChat = z.infer<typeof MensagemChat>;

/** O interlocutor de uma conversa direta. */
export const Interlocutor = z.object({
  id: IdRegistro,
  nome: z.string(),
  avatar: z.string().nullable(),
  cargo: z.string().nullable(),
  presenca: Presenca,
});

export const CanalDaLista = z.object({
  id: IdRegistro,
  nome: z.string().nullable(),
  descricao: z.string().nullable(),
  tipo: TipoCanal,
  topico: z.string().nullable(),
  criadoPor: IdRegistro.nullable(),
  geral: z.boolean(),
  somenteLeitura: z.boolean(),
  threads: z.boolean(),
  categoriaId: IdRegistro.nullable(),
  categoria: z.string().nullable(),
  papel: PapelNoCanal,
  naoLidas: z.number().int().nonnegative(),
  ultimaMensagemEm: DataHoraBanco.nullable(),
  favorito: z.boolean(),
  interlocutor: Interlocutor.nullable(),
});
export type CanalDaLista = z.infer<typeof CanalDaLista>;

// ---------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------

export const MensagemResposta = z.object({ mensagem: z.string() });

export const ListaCanaisResposta = z.object({ canais: z.array(CanalDaLista) });

export const CanalExplorado = z.object({
  id: IdRegistro,
  nome: z.string().nullable(),
  descricao: z.string().nullable(),
  geral: z.boolean(),
  categoria: z.string().nullable(),
  membros: z.number().int().nonnegative(),
  participa: z.boolean(),
});
export const ExplorarResposta = z.object({ canais: z.array(CanalExplorado) });
export type ExplorarResposta = z.infer<typeof ExplorarResposta>;

export const CriarCanalResposta = z.object({ id: IdRegistro, mensagem: z.string() });

/** As categorias do formulário do canal (ChannelController::categories: ordem e nome). */
export const CategoriaDoFormulario = z.object({ id: IdRegistro, nome: z.string() });

/**
 * O que o formulário "Novo canal" precisa (ChannelController::create): as
 * pessoas ativas por nome (User::active; D7, sem e-mail) e as categorias.
 */
export const FormularioCanalResposta = z.object({
  pessoas: z.array(z.object({ id: IdRegistro, nome: z.string(), cargo: z.string().nullable() })),
  categorias: z.array(CategoriaDoFormulario),
});
export type FormularioCanalResposta = z.infer<typeof FormularioCanalResposta>;

/** O formulário "Editar canal" (ChannelController::edit): o canal e as categorias. */
export const EdicaoCanalResposta = z.object({
  canal: z.object({
    id: IdRegistro,
    nome: z.string().nullable(),
    descricao: z.string().nullable(),
    topico: z.string().nullable(),
    tipo: TipoCanal,
    categoriaId: IdRegistro.nullable(),
  }),
  categorias: z.array(CategoriaDoFormulario),
});
export type EdicaoCanalResposta = z.infer<typeof EdicaoCanalResposta>;

export const AbrirCanalResposta = z.object({
  canal: CanalDaLista,
  mensagens: z.array(MensagemChat),
  temMais: z.boolean(),
  /**
   * carga2-04: só a contagem dos membros ativos (o "Membros (n)" da tela); a
   * lista vem de /canais/:id/membros, quando o painel abre.
   */
  quantosMembros: z.number().int().nonnegative(),
  fixadas: z.number().int().nonnegative(),
  podeGerir: z.boolean(),
  /** Cursor da sincronização do primeiro polling (XC6). */
  sincronizadoEm: DataHoraBanco,
  /**
   * A janela de exclusão (settings, CH21) — as metatags chat-delete-window e
   * chat-delete-mod-bypass do PHP: a tela só a usa para não desenhar um botão
   * de excluir que o servidor recusaria; quem decide é a rota.
   */
  exclusao: z.object({
    janelaSegundos: z.number().int().min(0).max(86_400),
    excecaoModerador: z.boolean(),
  }),
});
export type AbrirCanalResposta = z.infer<typeof AbrirCanalResposta>;

/** 403 do canal público de que a pessoa não participa: a tela pode chamar a entrada (CH12). */
export const NaoMembroResposta = z.object({
  erro: z.literal('nao_membro'),
  mensagem: z.string(),
  podeEntrar: z.boolean(),
});

export const ConfiguracoesCanalResposta = z.object({
  id: IdRegistro,
  nome: z.string().nullable(),
  somenteLeitura: z.boolean(),
  retencaoDias: z.number().int().positive().nullable(),
  modoLentoSegundos: z.number().int().nonnegative(),
  maxFixadas: z.number().int().nonnegative(),
  threads: z.boolean(),
  podeArquivar: z.boolean(),
});

export const MembrosResposta = z.object({
  membros: z.array(MembroCanal),
  quantos: z.number().int().nonnegative(),
  podeGerir: z.boolean(),
});

export const DiretaResposta = z.object({ canalId: IdRegistro });

export const FavoritoResposta = z.object({ canalId: IdRegistro, favorito: z.boolean() });

export const LidoResposta = z.object({ canalId: IdRegistro, ultimaLida: z.number().int().nonnegative() });

export const Alteracao = z.object({
  id: IdRegistro,
  conteudo: z.string(),
  editada: z.boolean(),
  respostas: z.number().int().nonnegative(),
  fixada: z.boolean(),
  excluida: z.boolean(),
});

export const Digitando = z.object({ usuarioId: IdRegistro, nome: z.string() });

export const PollingResposta = z.object({
  novas: z.array(MensagemChat),
  alteradas: z.array(Alteracao),
  /** Reações das alteradas, por id da mensagem. */
  reacoes: z.record(z.string(), z.array(Reacao)),
  digitando: z.array(Digitando),
  sincronizadoEm: DataHoraBanco,
  /** XC6: cursor velho demais ou alterações demais — recarregar o canal. */
  recarregar: z.boolean(),
});
export type PollingResposta = z.infer<typeof PollingResposta>;

export const AnterioresResposta = z.object({
  mensagens: z.array(MensagemChat),
  temMais: z.boolean(),
});

export const EnviarResposta = z.object({ mensagem: MensagemChat });

export const EditarMensagemResposta = z.object({ id: IdRegistro, conteudo: z.string() });

export const ExcluirMensagemResposta = z.object({ id: IdRegistro, paiId: IdRegistro.nullable() });

export const ReacaoResposta = z.object({
  acao: z.enum(['added', 'removed']),
  reacoes: z.array(Reacao),
});

export const FixarResposta = z.object({
  fixada: z.boolean(),
  id: IdRegistro,
  fixadas: z.number().int().nonnegative(),
});

export const MensagemFixada = MensagemChat.omit({ anexos: true, reacoes: true, autorPresenca: true }).extend({
  fixadaEm: DataHoraBanco.nullable(),
  fixadaPorNome: z.string().nullable(),
});
export const FixadasResposta = z.object({ mensagens: z.array(MensagemFixada) });
export type FixadasResposta = z.infer<typeof FixadasResposta>;

export const ThreadResposta = z.object({
  pai: MensagemChat,
  respostas: z.array(MensagemChat),
  /** Há respostas mais antigas que a primeira desta página (carga1-06). */
  temMais: z.boolean(),
});
export type ThreadResposta = z.infer<typeof ThreadResposta>;

/** Página anterior da thread: as respostas antes desta (carga1-06). */
export const ThreadConsulta = z.object({
  antes: z.coerce.number().int().positive().max(4294967295).optional(),
});

export const PulsoResposta = z.object({
  naoLidas: z.record(z.string(), z.number().int().nonnegative()),
  presenca: z.record(z.string(), Presenca),
});

export const StatusResposta = z.object({ status: Presenca });

export const ResultadoMensagem = z.object({
  id: IdRegistro,
  canalId: IdRegistro,
  canal: z.string().nullable(),
  tipoCanal: TipoCanal,
  autorNome: z.string().nullable(),
  conteudo: z.string(),
  paiId: IdRegistro.nullable(),
  criadaEm: DataHoraBanco,
});
export const ResultadoCanal = z.object({
  id: IdRegistro,
  nome: z.string().nullable(),
  descricao: z.string().nullable(),
});
export const BuscaResposta = z.object({
  mensagens: z.array(ResultadoMensagem),
  pessoas: z.array(PessoaChat),
  canais: z.array(ResultadoCanal),
});
export type BuscaResposta = z.infer<typeof BuscaResposta>;

export const UsuariosResposta = z.object({ pessoas: z.array(PessoaChat) });

export const EmojiPersonalizado = z.object({
  nome: z.string(),
  /** Endereço público da imagem a partir da raiz do domínio (/uploads/chat/...), ou null se o caminho gravado não é do chat. */
  url: z.string().nullable(),
});
export const EmojisResposta = z.object({ emojis: z.array(EmojiPersonalizado) });

// Configuração (CH38–CH40)
export const CategoriaConfig = z.object({
  id: IdRegistro,
  nome: z.string(),
  ordem: z.number().int().nonnegative(),
});
export const CanalParaCategoria = z.object({
  id: IdRegistro,
  nome: z.string().nullable(),
  tipo: TipoCanal,
  categoriaId: IdRegistro.nullable(),
});
export const CategoriasResposta = z.object({
  categorias: z.array(CategoriaConfig),
  canais: z.array(CanalParaCategoria),
});
export const CategoriaSalvaResposta = z.object({ id: IdRegistro, mensagem: z.string() });

export const EmojiConfig = z.object({
  id: IdRegistro,
  nome: z.string(),
  url: z.string().nullable(),
  criadoPor: z.string().nullable(),
  criadoEm: DataHoraBanco,
});
export const EmojisConfigResposta = z.object({ emojis: z.array(EmojiConfig), bytesMaximos: z.number() });

export const MensagensConfigResposta = z.object({
  janelaSegundos: z.number().int().min(0).max(86_400),
  excecaoModerador: z.boolean(),
});

// ---------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------

export const ParamCanal = z.object({ id: z.coerce.number().int().positive().max(4294967295) });
export const ParamMembro = ParamCanal.extend({
  usuarioId: z.coerce.number().int().positive().max(4294967295),
});

export const CriarCanalEntrada = z.object({
  nome: TEXTO,
  descricao: TEXTO.default(''),
  /** Outro valor vira 'public' (store do PHP). */
  tipo: z.string().max(40).default('public'),
  categoriaId: IdRegistro.nullable().default(null),
  /** Barreira de abuso; o teto da regra (MEMBROS_INICIAIS_MAX, 422 com o texto) é do servidor. */
  membros: LISTA_DE_IDS.default([]),
});

export const EditarCanalEntrada = z.object({
  nome: TEXTO,
  descricao: TEXTO.default(''),
  topico: TEXTO.default(''),
  categoriaId: IdRegistro.nullable().default(null),
});

export const ConfiguracoesCanalEntrada = z.object({
  somenteLeitura: z.boolean(),
  /** null ou 0 = sem retenção (o '' do PHP). */
  retencaoDias: z.number().int().min(0).max(4294967295).nullable(),
  modoLentoSegundos: z.number().int(),
  maxFixadas: z.number().int(),
  threads: z.boolean(),
});

export const MembroEntrada = z.object({ usuarioId: z.number().int().max(4294967295) });

export const DiretaEntrada = z.object({ usuarioId: z.number().int().max(4294967295) });

export const EnviarEntrada = z.object({
  conteudo: TEXTO.default(''),
  respostaA: IdRegistro.nullable().default(null),
  /** XC1: ids escolhidos no autocompletar das menções. */
  mencoes: LISTA_DE_IDS.default([]),
});
export type EnviarEntrada = z.input<typeof EnviarEntrada>;

export const EditarMensagemEntrada = z.object({ conteudo: TEXTO });

export const ReacaoEntrada = z.object({ emoji: z.string().max(1000) });

export const StatusEntrada = z.object({ status: z.string().max(40) });

export const DigitandoEntrada = z.object({ digitando: z.boolean() });

export const PollingConsulta = z.object({
  depois: z.coerce.number().int().min(0).max(4294967295).default(0),
  /** Cursor devolvido no polling anterior (XC6). */
  desde: DataHoraBanco.optional(),
  /**
   * A menor mensagem exibida na tela (XC6): as alterações são procuradas só
   * de `aPartirDe` a `depois`, pela chave primária, em vez de no canal todo.
   */
  aPartirDe: z.coerce.number().int().positive().max(4294967295).optional(),
});

export const AnterioresConsulta = z.object({
  antes: z.coerce.number().int().positive().max(4294967295),
});

export const BuscaConsulta = z.object({
  q: z.string().max(10_000).default(''),
  /** Busca rápida (o action=api do PHP): 10 mensagens, mínimo de 2 caracteres. */
  rapida: z.enum(['0', '1']).default('0'),
});

export const UsuariosConsulta = z.object({ q: z.string().max(10_000).default('') });

export const CategoriaEntrada = z.object({
  nome: TEXTO,
  ordem: z.number().int(),
  canais: LISTA_DE_IDS.default([]),
});

export const MensagensConfigEntrada = z.object({
  janelaSegundos: z.number().int(),
  excecaoModerador: z.boolean(),
});
