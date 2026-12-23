/**
 * Contratos das ordens de serviço: lista e filtros (MA59, MA60), criação e
 * edição (MA61-MA66), status (MA63), tela da OS (MA64, MA69, MA72, MA73,
 * MA75), peças (MA70, MA71), assinatura (MA73) e link anônimo (MA74).
 * A criação e a edição chegam em multipart (a foto vai junto): os campos são
 * texto e a coleta segue o PHP.
 */
import { z } from 'zod';
import { PrioridadeOs, TipoOs } from './catalogo';
import {
  CARACTERES_MAX_ASSINATURA,
  CARACTERES_MAX_TEXTO,
  DataBanco,
  DataHoraBanco,
  DecimalOuNulo,
  IdOuNulo,
  IdRegistro,
  MensagemResposta,
  PaginaPedida,
  Paginacao,
  inteiroComoPhp,
  textoAparado,
  textoOuNulo,
} from './comum';

/** Nome do campo do arquivo no multipart da OS e do chamado público. */
export const CAMPO_FOTO_OS = 'foto';

/** Filtros da lista (`filter`, `filter_status`, `filter_type`, `pg`): valores como vieram (MA60). */
export const FiltroOs = z.object({
  busca: z.string().max(255).default(''),
  status: z.string().max(32).default(''),
  tipo: z.string().max(32).default(''),
  pagina: PaginaPedida,
});
export type FiltroOs = z.infer<typeof FiltroOs>;

/** Uma linha da lista de OS (MA59). */
export const LinhaOs = z.object({
  id: IdRegistro,
  numero: z.string(),
  titulo: z.string(),
  tipo: z.string(),
  prioridade: z.string(),
  status: z.string(),
  responsavel: z.string().nullable(),
  criadaEm: DataHoraBanco,
});
export type LinhaOs = z.infer<typeof LinhaOs>;

export const ListaOsResposta = z.object({
  itens: z.array(LinhaOs),
  paginacao: Paginacao,
});
export type ListaOsResposta = z.infer<typeof ListaOsResposta>;

/**
 * GET /os/opcoes: com `os`, os valores atuais daquela OS entram nas listas
 * mesmo que não estejam mais nelas (equipamento não ativo, responsável sem
 * permissão), marcados — o PHP os perdia ao salvar até a U7, de 23/12/2026
 * (PDM1, XM10).
 */
export const ConsultaOpcoesOs = z.object({
  os: z.coerce.number().int().positive().max(4294967295).optional(),
});
export type ConsultaOpcoesOs = z.infer<typeof ConsultaOpcoesOs>;

/** Equipamento do select: "<cód. patrimonial> - <nome>" ou só o nome; `ativo` falso = o valor atual mantido. */
export const OpcaoEquipamentoOs = z.object({
  id: IdRegistro,
  rotulo: z.string(),
  ativo: z.boolean(),
});

/** Responsável do select; `atribuivel` falso = o valor atual, sem service_orders.edit ou inativo. */
export const OpcaoResponsavelOs = z.object({
  id: IdRegistro,
  nome: z.string(),
  atribuivel: z.boolean(),
});

/** Peça com saldo, de qualquer status: "<código> - <nome> (est: <qtd>)" (MA69). */
export const OpcaoPecaOs = z.object({
  id: IdRegistro,
  rotulo: z.string(),
  saldo: z.number().int(),
});

export const OpcoesOs = z.object({
  equipamentos: z.array(OpcaoEquipamentoOs),
  responsaveis: z.array(OpcaoResponsavelOs),
  pecas: z.array(OpcaoPecaOs),
});
export type OpcoesOs = z.infer<typeof OpcoesOs>;

/**
 * Nova OS (MA62): título aparado (obrigatório, conferido no servidor); tipo e
 * prioridade conferidos no ENUM (XM9: o PHP aceitava qualquer valor e o
 * banco recusava); equipamento e responsável pelo (int), 0 → nulo; data
 * prevista aparada, vazia ou "0" → nula (a validade, na ordem, no servidor).
 */
export const OsEntrada = z.object({
  titulo: textoAparado(),
  tipo: TipoOs.default('corrective'),
  prioridade: PrioridadeOs.default('medium'),
  equipamentoId: IdOuNulo,
  responsavelId: IdOuNulo,
  dataPrevista: textoOuNulo(64),
  descricao: textoOuNulo(CARACTERES_MAX_TEXTO),
  observacao: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type OsEntrada = z.input<typeof OsEntrada>;
export type OsColetada = z.output<typeof OsEntrada>;

/** Edição (MA65): os campos da criação, a solução e as horas e o custo por hora (vazio → nulo, senão o float do PHP). */
export const OsEdicaoEntrada = OsEntrada.extend({
  solucao: textoOuNulo(CARACTERES_MAX_TEXTO),
  horasTrabalho: DecimalOuNulo,
  custoHora: DecimalOuNulo,
});
export type OsEdicaoEntrada = z.input<typeof OsEdicaoEntrada>;
export type OsEdicaoColetada = z.output<typeof OsEdicaoEntrada>;

/** Resposta da criação e da edição: o aviso e, quando a foto foi recusada, o aviso extra (XM14). */
export const GravacaoOsResposta = MensagemResposta.extend({
  id: IdRegistro,
  numero: z.string(),
  fotoRecusada: z.boolean(),
});
export type GravacaoOsResposta = z.infer<typeof GravacaoOsResposta>;

/** Uma peça usada na OS (MA69). */
export const PecaDaOs = z.object({
  id: IdRegistro,
  pecaId: IdRegistro,
  nome: z.string(),
  codigo: z.string().nullable(),
  quantidade: z.number().int(),
  custoUnitario: z.number(),
});
export type PecaDaOs = z.infer<typeof PecaDaOs>;

/** Uma linha do histórico da OS (MA75): o nome de quem fez aparece só na tela interna. */
export const HistoricoDaOs = z.object({
  acao: z.string(),
  detalhes: z.string().nullable(),
  usuario: z.string().nullable(),
  em: DataHoraBanco,
});
export type HistoricoDaOs = z.infer<typeof HistoricoDaOs>;

/** GET /os/:id: a tela da OS (edição ou leitura, XM22). */
export const DetalheOs = z.object({
  os: z.object({
    id: IdRegistro,
    numero: z.string(),
    titulo: z.string(),
    tipo: z.string(),
    prioridade: z.string(),
    status: z.string(),
    equipamentoId: IdRegistro.nullable(),
    responsavelId: IdRegistro.nullable(),
    dataPrevista: DataBanco.nullable(),
    descricao: z.string().nullable(),
    observacao: z.string().nullable(),
    solucao: z.string().nullable(),
    horasTrabalho: z.number().nullable(),
    custoHora: z.number().nullable(),
    inicioParada: DataHoraBanco.nullable(),
    fimParada: DataHoraBanco.nullable(),
    temFoto: z.boolean(),
    /** A imagem da assinatura (data:image/png;base64,...) ou nula (MA73). */
    assinatura: z.string().nullable(),
  }),
  pecas: z.array(PecaDaOs),
  /** O link anônimo no formato antigo (MA74, DM7), ou nulo sem token. */
  linkAnonimo: z.string().nullable(),
  historico: z.array(HistoricoDaOs),
  opcoes: OpcoesOs,
});
export type DetalheOs = z.infer<typeof DetalheOs>;

/**
 * Troca de status (MA63): o status como veio e a assinatura opcional (vale
 * só com o prefixo e o tamanho). Fora dos 5 status, a rota responde 422
 * "Dados inválidos." sem gravar (XM28); o PHP só redireciona, sem aviso e
 * sem gravar.
 */
export const MudancaStatusEntrada = z.object({
  status: z.string().max(32).default(''),
  assinatura: z.string().max(CARACTERES_MAX_ASSINATURA).default(''),
});
export type MudancaStatusEntrada = z.input<typeof MudancaStatusEntrada>;

/** Adicionar peça (MA70): a peça pelo (int) e a quantidade pelo (int), menor que 1 vira 1. */
export const PecaNaOsEntrada = z.object({
  pecaId: inteiroComoPhp(0),
  quantidade: inteiroComoPhp(1).transform((q) => (q < 1 ? 1 : q)),
});
export type PecaNaOsEntrada = z.input<typeof PecaNaOsEntrada>;

/** Assinatura (MA73): o servidor confere o prefixo e o tamanho (até 150 000). */
export const AssinaturaEntrada = z.object({
  assinatura: z.string().max(CARACTERES_MAX_ASSINATURA).default(''),
});
export type AssinaturaEntrada = z.input<typeof AssinaturaEntrada>;

/** Link anônimo (MA74, XM19): o token (o existente, se já havia) e o link no formato antigo. */
export const LinkAnonimoResposta = MensagemResposta.extend({
  token: z.string(),
  link: z.string(),
});
export type LinkAnonimoResposta = z.infer<typeof LinkAnonimoResposta>;
