/**
 * Respostas da API da parte (c) do RH como as telas as leem
 * (docs/porte-rh-parte-c.md §3 e §15). Os serviços do servidor montam esses
 * objetos (rotasCanal.ts, rotasComunicados.ts, rotasPesquisas.ts,
 * rotasRecrutamento.ts, rotasPublicasRh.ts, rotasOnboarding.ts,
 * rotasAniversariantes.ts); aqui, o formato conferido pela web.
 *
 * Arquivo próprio da parte (c): nada do canal de denúncias leva usuário,
 * IP ou horário além do que a tela mostra (a mensagem do denunciante só com
 * a data; a da comissão com a hora cheia, XR206).
 */
import { z } from 'zod';
import { DataBanco, DataHoraBanco, IdRegistro, OpcaoRh, Paginacao } from './comum';
import {
  CATEGORIAS_DENUNCIA,
  SITUACOES_CANDIDATO,
  SITUACOES_DENUNCIA,
  SITUACOES_PESQUISA,
  SITUACOES_VAGA,
  TIPOS_ONBOARDING,
  TIPOS_PESQUISA,
  type CategoriaDenuncia,
} from './parteC';
import { DenunciaConsultada, DenunciaDaLista, MensagemDenuncia } from './canal';
import { ComunicadoDaLista, ComunicadoLeitura, DespachoComunicado, OpcoesComunicado } from './comunicados';
import { OpcoesPesquisa, PerguntaDaPesquisa, PesquisaDaLista, ResultadoPesquisa } from './pesquisas';
import { CandidaturaAcompanhada, ColunaDoProcesso, VagaDaLista } from './recrutamento';
import { Aniversariante, ConfiguracaoCartaz } from './aniversariantes';
import { ItemDoProgresso } from './onboarding';

/** Gravação com aviso (o "Session::flash" do PHP), com o id e as contagens do despacho quando há. */
export const GravacaoParteC = z.object({
  mensagem: z.string(),
  tipo: z.literal('sucesso'),
  id: IdRegistro.optional(),
  despacho: DespachoComunicado.optional(),
});
export type GravacaoParteC = z.infer<typeof GravacaoParteC>;

// ── Canal de denúncias ─────────────────────────────────────────────────────

export const ListaDenuncias = z.object({ denuncias: z.array(DenunciaDaLista) });

/** A apuração (RHC18): só as colunas que a tela mostra. */
export const DenunciaDaComissao = z.object({
  id: IdRegistro,
  protocolo: z.string(),
  situacao: z.enum(SITUACOES_DENUNCIA),
  categoria: z.string(),
  assunto: z.string(),
  relato: z.string(),
  abertaEm: DataBanco,
  ocorridoEm: DataBanco.nullable(),
  local: z.string().nullable(),
  envolvidos: z.string().nullable(),
  contato: z.string().nullable(),
  comAnexo: z.boolean(),
  responsavel: z.string().nullable(),
  notasInternas: z.string().nullable(),
  conclusao: z.string().nullable(),
  encerradaEm: DataHoraBanco.nullable(),
  mensagens: z.array(MensagemDenuncia),
  podeApurar: z.boolean(),
  aceitaMensagem: z.boolean(),
});
export type DenunciaDaComissao = z.infer<typeof DenunciaDaComissao>;

/** Consulta e resposta do denunciante (RHC21, RHC23), no contexto sem rastro. */
export const RespostaConsultaDenuncia = z.object({
  denuncia: DenunciaConsultada,
  mensagem: z.string().optional(),
});
export type RespostaConsultaDenuncia = z.infer<typeof RespostaConsultaDenuncia>;

/** Rótulo da categoria (a que não está na lista aparece como gravada). */
export function rotuloCategoriaDenuncia(c: string): string {
  return (CATEGORIAS_DENUNCIA as string[]).includes(c)
    ? {
        assedio_moral: 'Assédio moral',
        assedio_sexual: 'Assédio sexual',
        discriminacao: 'Discriminação',
        fraude: 'Fraude / desvio / corrupção',
        seguranca: 'Segurança do paciente / do trabalho',
        conduta: 'Conduta antiética / conflito de interesses',
        outro: 'Outro',
      }[c as CategoriaDenuncia]
    : c;
}

// ── Comunicados ────────────────────────────────────────────────────────────

export const ListaComunicados = z.object({ itens: z.array(ComunicadoDaLista), gerencia: z.boolean() });

export const ComunicadoEdicao = ComunicadoLeitura.extend({
  departamentoId: IdRegistro.nullable(),
  portalMarcado: z.boolean(),
  enviarEmail: z.boolean(),
  enviadoEm: DataHoraBanco.nullable(),
});
export type ComunicadoEdicao = z.infer<typeof ComunicadoEdicao>;

export const EdicaoComunicado = z.object({ comunicado: ComunicadoEdicao, opcoes: OpcoesComunicado });

// ── Pesquisas ──────────────────────────────────────────────────────────────

export const PesquisaDoPortal = z.object({
  id: IdRegistro,
  titulo: z.string(),
  descricao: z.string().nullable(),
  tipo: z.enum(TIPOS_PESQUISA),
  anonima: z.boolean(),
  inicio: DataBanco.nullable(),
  fim: DataBanco.nullable(),
  respondida: z.boolean(),
  perguntas: z.number().int().nonnegative(),
});
export type PesquisaDoPortal = z.infer<typeof PesquisaDoPortal>;

/** A lista (RHC39, DR213): quem gerencia recebe `itens`; quem tem my.view, as do portal. */
export const ListaPesquisas = z.object({
  itens: z.array(PesquisaDaLista).optional(),
  portal: z.array(PesquisaDoPortal).optional(),
  gerencia: z.boolean(),
});

export const PesquisaEdicao = z.object({
  id: IdRegistro,
  titulo: z.string(),
  descricao: z.string().nullable(),
  tipo: z.enum(TIPOS_PESQUISA),
  situacao: z.enum(SITUACOES_PESQUISA),
  anonima: z.boolean(),
  departamentoId: IdRegistro.nullable(),
  portal: z.boolean(),
  enviarEmail: z.boolean(),
  emailEnviadoEm: DataHoraBanco.nullable(),
  inicio: DataBanco.nullable(),
  fim: DataBanco.nullable(),
});
export type PesquisaEdicao = z.infer<typeof PesquisaEdicao>;

export const EdicaoPesquisa = z.object({
  pesquisa: PesquisaEdicao,
  perguntas: z.array(PerguntaDaPesquisa),
  congeladas: z.boolean(),
  opcoes: OpcoesPesquisa,
});

export const ResultadosPesquisa = ResultadoPesquisa.extend({
  respondida: z.boolean(),
  doPublico: z.boolean(),
  podeResponderForaDoPublico: z.boolean(),
});
export type ResultadosPesquisa = z.infer<typeof ResultadosPesquisa>;

export const PesquisaNoPortal = z.object({
  pesquisa: z.object({
    id: IdRegistro,
    titulo: z.string(),
    descricao: z.string().nullable(),
    tipo: z.string(),
    anonima: z.boolean(),
    fim: DataBanco.nullable(),
  }),
  respondida: z.boolean(),
  aberta: z.boolean(),
  perguntas: z.array(PerguntaDaPesquisa),
});
export type PesquisaNoPortal = z.infer<typeof PesquisaNoPortal>;

// ── Recrutamento ───────────────────────────────────────────────────────────

export const ListaVagas = z.object({ itens: z.array(VagaDaLista) });

export const ProcessoSeletivo = z.object({
  vaga: z.object({
    id: IdRegistro,
    titulo: z.string(),
    descricao: z.string().nullable(),
    requisitos: z.string().nullable(),
    departamentoId: IdRegistro.nullable(),
    departamento: z.string().nullable(),
    situacao: z.enum(SITUACOES_VAGA),
    criadaEm: DataHoraBanco,
  }),
  linkPublico: z.string().nullable(),
  colunas: z.array(ColunaDoProcesso),
});
export type ProcessoSeletivo = z.infer<typeof ProcessoSeletivo>;

export const MovimentoNoKanban = z.object({ ok: z.literal(true), mensagem: z.string() });

export const CandidatoDoBanco = z.object({
  id: IdRegistro,
  nome: z.string(),
  email: z.string(),
  telefone: z.string().nullable(),
  area: z.string().nullable(),
  vaga: z.string().nullable(),
  curriculo: z.boolean(),
});
export const BancoDeTalentos = z.object({
  itens: z.array(CandidatoDoBanco),
  areas: z.array(z.string()),
  paginacao: Paginacao,
});

export const FichaDoBanco = z.object({
  id: IdRegistro,
  nome: z.string(),
  email: z.string(),
  telefone: z.string().nullable(),
  cpf: z.string().nullable(),
  area: z.string().nullable(),
  experiencia: z.string().nullable(),
  vaga: z.string().nullable(),
  situacao: z.enum(SITUACOES_CANDIDATO),
  inscritoEm: DataHoraBanco,
  notas: z.string().nullable(),
  curriculo: z.boolean(),
});
export type FichaDoBanco = z.infer<typeof FichaDoBanco>;

export const VagaPublica = z.object({
  id: IdRegistro,
  titulo: z.string(),
  departamento: z.string().nullable(),
  descricao: z.string().nullable(),
  requisitos: z.string().nullable(),
});
export type VagaPublica = z.infer<typeof VagaPublica>;
export const VagasPublicas = z.object({ instituicao: z.string(), itens: z.array(VagaPublica) });
export const VagaPublicaResposta = z.object({ instituicao: z.string(), vaga: VagaPublica });

/** O envio da candidatura (XR216): o token inteiro, uma vez; a isca recebe só o aviso. */
export const RespostaCandidatura = z.object({
  mensagem: z.string(),
  tipo: z.literal('sucesso'),
  token: z.string().optional(),
  aviso: z.string().optional(),
});
export const RespostaAcompanhamento = CandidaturaAcompanhada;

export const PoliticaDePrivacidade = z.object({
  instituicao: z.string(),
  atualizadaEm: z.string(),
  contato: z.string().nullable(),
  contatoReserva: z.string(),
});
export type PoliticaDePrivacidade = z.infer<typeof PoliticaDePrivacidade>;

// ── Onboarding ─────────────────────────────────────────────────────────────

export const ModeloDaLista = z.object({
  id: IdRegistro,
  nome: z.string(),
  tipo: z.enum(TIPOS_ONBOARDING),
  ativo: z.boolean(),
  departamentoId: IdRegistro.nullable(),
});
export const PainelOnboarding = z.object({
  checklists: z.array(
    z.object({
      funcionarioId: IdRegistro,
      nome: z.string(),
      situacaoFuncionario: z.string(),
      tipo: z.enum(TIPOS_ONBOARDING),
      total: z.number().int().nonnegative(),
      feitos: z.number().int().nonnegative(),
      ultimaBaixa: DataHoraBanco.nullable(),
    }),
  ),
  modelos: z.array(ModeloDaLista),
  gerencia: z.boolean(),
});
export const OpcoesOnboarding = z.object({
  funcionarios: z.array(z.object({ id: IdRegistro, rotulo: z.string() })),
  modelos: z.array(ModeloDaLista),
  departamentos: z.array(OpcaoRh),
});
export const ModeloOnboarding = z.object({
  modelo: z.object({
    id: IdRegistro,
    nome: z.string(),
    tipo: z.enum(TIPOS_ONBOARDING),
    ativo: z.boolean(),
    departamento: z.string().nullable(),
  }),
  itens: z.array(
    z.object({
      id: IdRegistro,
      titulo: z.string(),
      descricao: z.string().nullable(),
      responsavel: z.string().nullable(),
    }),
  ),
  atribuidos: z.number().int().nonnegative(),
});
export const ProgressoOnboarding = z.object({
  funcionario: z.object({ id: IdRegistro, nome: z.string() }),
  itens: z.array(
    ItemDoProgresso.extend({
      progressoId: IdRegistro,
      modelo: z.string(),
      tipo: z.enum(TIPOS_ONBOARDING),
    }),
  ),
  total: z.number().int().nonnegative(),
  feitos: z.number().int().nonnegative(),
  percentual: z.number().int().nonnegative(),
});
export type ProgressoOnboarding = z.infer<typeof ProgressoOnboarding>;
export const AlternarItem = z.object({
  mensagem: z.string(),
  tipo: z.literal('sucesso'),
  funcionarioId: z.number().int().nonnegative(),
  feito: z.boolean(),
});
export const AtribuicaoFeita = z.object({
  mensagem: z.string(),
  tipo: z.literal('sucesso'),
  funcionarioId: IdRegistro,
});

// ── Aniversariantes ────────────────────────────────────────────────────────

export const ListaAniversariantes = z.object({
  mes: z.number().int().min(1).max(12),
  ano: z.number().int(),
  departamento: z.number().int().nonnegative(),
  nomeDoMes: z.string(),
  hoje: z.object({ dia: z.number().int(), mes: z.number().int() }),
  departamentos: z.array(OpcaoRh),
  itens: z.array(Aniversariante),
});
export type ListaAniversariantes = z.infer<typeof ListaAniversariantes>;

export const TelaConfigCartaz = z.object({
  config: ConfiguracaoCartaz,
  padroes: z.record(z.string(), z.unknown()),
  gerado: z.object({ itemHtml: z.string(), css: z.string() }),
  exemplo: z.object({ itemHtml: z.string(), css: z.string() }),
  layouts: z.array(z.object({ id: IdRegistro, rotulo: z.string() })),
});
export type TelaConfigCartaz = z.infer<typeof TelaConfigCartaz>;

/** A prévia do cartaz (POST sem gravar) devolve um código de uso curto; o papel abre por GET com ele. */
export const PreviaCartaz = z.object({ previa: z.string().regex(/^[A-Za-z0-9_-]{22,64}$/) });
export type PreviaCartaz = z.infer<typeof PreviaCartaz>;

/** Acompanhamento da candidatura (consulta pública) e a recusa: os selos (RHC64). */
export function seloSituacaoCandidato(s: string): string {
  return (
    {
      inscrito: 'bg-info',
      em_andamento: 'bg-primary',
      aprovado: 'bg-success',
      reprovado: 'bg-danger',
    }[s] ?? 'bg-secondary'
  );
}

/** "em_andamento" → "Em andamento" (ucfirst(str_replace('_', ' ', ...)), RHC64/RHC69). */
export function rotuloSituacaoCandidato(s: string): string {
  const t = s.replaceAll('_', ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
