/**
 * Contratos do cadastro, da lista, da exportação e da ficha do funcionário
 * (RHA23-RHA66 de docs/porte-rh.md). A ficha devolve só as colunas que a
 * tela mostra; o CID, o médico, o CRM e o arquivo do atestado vêm só para
 * quem tem certificates.view (XR4) e o salário só para salary_history.*.
 */
import { z } from 'zod';
import { CONSELHOS, CONTRATOS, GENEROS, LIMITES_RH, STATUS_FUNCIONARIO, TIPOS_REGISTRO } from './catalogo';
import {
  CampoCpf,
  CampoData,
  CampoEmail,
  CampoInteiro,
  CampoTelefone,
  CARACTERES_MAX_TEXTO,
  DataBanco,
  DataHoraBanco,
  IdRegistro,
  OpcaoRh,
  Paginacao,
  PaginaPedida,
  textoRh,
} from './comum';

// ── Lista e exportação ─────────────────────────────────────────────────────

/**
 * Filtros da lista e do CSV (RHA24, RHA25, RHA27; o CSV do app respeita os
 * dois filtros, XR11). Situação e contrato vão crus para o `=` como no PHP
 * (Sanitize::get, fid1-04 da revisão 1): um valor fora da lista não acha
 * ninguém e 'DESLIGADO' acha os desligados (a collation não distingue caixa);
 * antes o valor desconhecido virava '' e a lista vinha inteira.
 */
export const FiltroFuncionarios = z.object({
  busca: textoRh(LIMITES_RH.caracteresBusca),
  status: textoRh(LIMITES_RH.caracteresFiltro),
  departamento: CampoInteiro,
  contrato: textoRh(LIMITES_RH.caracteresFiltro),
  p: PaginaPedida,
});
export type FiltroFuncionarios = z.infer<typeof FiltroFuncionarios>;

/** Linha da lista (views/employees/index.php). O CPF sai mascarado (XR7). */
export const ItemListaFuncionario = z.object({
  id: IdRegistro,
  nome: z.string(),
  /** O e-mail embaixo do nome, como na lista do PHP (views/employees/index.php). */
  email: z.string().nullable(),
  cpfMascarado: z.string(),
  cargo: z.string().nullable(),
  departamento: z.string().nullable(),
  contrato: z.enum(CONTRATOS),
  status: z.enum(STATUS_FUNCIONARIO),
  admissao: DataBanco.nullable(),
  temFoto: z.boolean(),
});
export type ItemListaFuncionario = z.infer<typeof ItemListaFuncionario>;

export const ListaFuncionariosResposta = z.object({
  itens: z.array(ItemListaFuncionario),
  paginacao: Paginacao,
  /** Só os departamentos ativos (RHA25). */
  departamentos: z.array(OpcaoRh),
  podeCriar: z.boolean(),
  podeExportar: z.boolean(),
});
export type ListaFuncionariosResposta = z.infer<typeof ListaFuncionariosResposta>;

// ── Cadastro e edição ─────────────────────────────────────────────────────

/**
 * Campos do formulário (getFormData, EmployeeController.php:742-773),
 * normalizados como o PHP. A foto vem no multipart à parte. As mensagens de
 * validação, na ordem do PHP, são do servidor (RHA41); os ENUMs vêm como
 * texto e o servidor recusa o valor fora da lista com 422 (XR14).
 */
export const FuncionarioEntrada = z.object({
  full_name: textoRh(),
  cpf: CampoCpf,
  birth_date: CampoData,
  /** Texto: vazio = "Sexo é obrigatório."; fora da lista = 422 (XR14). */
  gender: textoRh(),
  phone: CampoTelefone,
  email: CampoEmail,
  address_street: textoRh(),
  address_number: textoRh(),
  address_complement: textoRh(),
  address_neighborhood: textoRh(),
  address_city: textoRh(),
  address_state: textoRh(),
  address_zip: textoRh(),
  job_position_id: CampoInteiro,
  department_id: CampoInteiro,
  admission_date: CampoData,
  /** Texto: fora da lista (inclusive vazio) = 422 (XR14; o PHP dava 500). */
  contract_type: textoRh(),
  status: textoRh(),
  termination_date: CampoData,
  leave_date: CampoData,
  return_date: CampoData,
  /** `Sanitize::post('regional_council') ?: 'N/A'`; valor fora da lista fica como veio e falha na validação. */
  regional_council: textoRh().transform((v) => (v === '' || v === '0' ? 'N/A' : v)),
  council_number: textoRh(),
  council_expiry: CampoData,
  aso_admissional_date: CampoData,
  aso_next_date: CampoData,
  notes: textoRh(CARACTERES_MAX_TEXTO),
});
export type FuncionarioEntrada = z.infer<typeof FuncionarioEntrada>;

/** Opções do formulário: os ativos e, na edição, o valor inativo já gravado marcado (XR1). */
export const OpcoesFormularioFuncionario = z.object({
  departamentos: z.array(OpcaoRh),
  cargos: z.array(OpcaoRh),
  conselhos: z.array(z.enum(CONSELHOS)),
});
export type OpcoesFormularioFuncionario = z.infer<typeof OpcoesFormularioFuncionario>;

/** Resposta da gravação: id e o resultado do acesso ao portal (sem senha na tela, XR6). */
export const GravacaoFuncionarioResposta = z.object({
  id: IdRegistro,
  mensagem: z.string(),
  acesso: z
    .object({
      status: z.enum(['created', 'exists', 'linked', 'error']),
      mensagem: z.string(),
    })
    .nullable(),
  avisos: z.array(z.string()).default([]),
});
export type GravacaoFuncionarioResposta = z.infer<typeof GravacaoFuncionarioResposta>;

// ── Ficha ─────────────────────────────────────────────────────────────────

const ValorLigado = z.object({ id: IdRegistro, nome: z.string(), inativo: z.boolean() }).nullable();

export const DocumentoDaFicha = z.object({
  id: IdRegistro,
  tipo: z.string(),
  titulo: z.string(),
  enviadoEm: DataHoraBanco,
  temArquivo: z.boolean(),
});

export const VencimentoDaFicha = z.object({
  id: IdRegistro,
  tipo: z.string(),
  titulo: z.string(),
  /** A emissão (a impressão da ficha mostra). */
  emissao: DataBanco.nullable(),
  vence: DataBanco,
  /** Calculado pela regra da parte (b) (DR6), não pelo DateTime com hora do PHP (PDR15). */
  situacao: z.enum(['valido', 'proximo', 'vencido']),
});

export const AtestadoDaFicha = z.object({
  id: IdRegistro,
  emissao: DataBanco,
  dias: z.number().int(),
  retorno: DataBanco.nullable(),
  /** Só com certificates.view (XR4); ausente para quem tem só employees.view. */
  cid: z.string().nullable().optional(),
  medico: z.string().nullable().optional(),
  crm: z.string().nullable().optional(),
  temArquivo: z.boolean().optional(),
});

export const RegistroDoHistorico = z.object({
  id: IdRegistro,
  tipo: z.enum(TIPOS_REGISTRO),
  descricao: z.string(),
  data: DataBanco,
  autor: z.string().nullable(),
});

/** Um lançamento de pontos na ficha. */
export const PontoDaFicha = z.object({
  id: IdRegistro,
  pontos: z.number().int(),
  categoria: z.string().nullable(),
  /** Cortado em LIMITES_RH.caracteresTextoFicha, com "…" (XR39). */
  motivo: z.string(),
  /** "Lançado por" (o nome de quem lançou). */
  autor: z.string().nullable(),
  data: DataHoraBanco,
});

/** Um elogio na ficha. */
export const ElogioDaFicha = z.object({
  id: IdRegistro,
  /** Cortado em LIMITES_RH.caracteresTextoFicha, com "…" (XR39). */
  mensagem: z.string(),
  /** "De (opcional)" do formulário (compliment_from). */
  de: z.string().nullable(),
  /** Quem registrou. */
  autor: z.string().nullable(),
  data: DataHoraBanco,
});

/** Um lançamento do histórico salarial. */
export const SalarioDaFicha = z.object({
  id: IdRegistro,
  valor: z.string(),
  vigencia: DataBanco,
  motivo: z.string().nullable(),
  /** "Registrado por". */
  autor: z.string().nullable(),
});

/** As abas da ficha que vêm em páginas (XR39, carga2-01 da revisão 2). */
export const ABAS_DA_FICHA = [
  'documentos',
  'treinamentos',
  'epis',
  'vencimentos',
  'atestados',
  'pontos',
  'elogios',
  'historico',
  'salario',
] as const;
export type AbaDaFicha = (typeof ABAS_DA_FICHA)[number];

/** Quantos registros cada aba tem no banco (a ficha traz só os primeiros, XR39). */
export const TotaisDaFicha = z.object({
  documentos: z.number().int().nonnegative(),
  treinamentos: z.number().int().nonnegative(),
  epis: z.number().int().nonnegative(),
  vencimentos: z.number().int().nonnegative(),
  atestados: z.number().int().nonnegative(),
  pontos: z.number().int().nonnegative(),
  elogios: z.number().int().nonnegative(),
  historico: z.number().int().nonnegative(),
  /** 0 para quem não vê o salário. */
  salario: z.number().int().nonnegative(),
});
export type TotaisDaFicha = z.infer<typeof TotaisDaFicha>;

/** "Mostrar mais" de uma aba: a página seguinte, no mesmo formato da ficha. */
export const MaisDaFicha = z.object({
  itens: z.array(z.unknown()),
  total: z.number().int().nonnegative(),
  deslocamento: z.number().int().nonnegative(),
});
export type MaisDaFicha = z.infer<typeof MaisDaFicha>;

export const FichaResposta = z.object({
  funcionario: z.object({
    id: IdRegistro,
    nome: z.string(),
    /** A ficha mostra o CPF inteiro, formatado (RHA58). */
    cpf: z.string(),
    nascimento: DataBanco.nullable(),
    sexo: z.enum(GENEROS).nullable(),
    telefone: z.string().nullable(),
    email: z.string().nullable(),
    endereco: z.record(z.string(), z.string().nullable()),
    departamento: ValorLigado,
    cargo: ValorLigado,
    admissao: DataBanco.nullable(),
    contrato: z.enum(CONTRATOS),
    status: z.enum(STATUS_FUNCIONARIO),
    desligamento: DataBanco.nullable(),
    afastamento: DataBanco.nullable(),
    retorno: DataBanco.nullable(),
    conselho: z.object({ sigla: z.string(), numero: z.string().nullable(), validade: DataBanco.nullable() }),
    aso: z.object({ ultimo: DataBanco.nullable(), proximo: DataBanco.nullable() }),
    observacoes: z.string().nullable(),
    temFoto: z.boolean(),
    anonimizado: z.boolean(),
    /** "Registro anonimizado em …" (show.php). */
    anonimizadoEm: DataHoraBanco.nullable(),
  }),
  documentos: z.array(DocumentoDaFicha),
  treinamentos: z.array(DocumentoDaFicha),
  epis: z.array(DocumentoDaFicha),
  vencimentos: z.array(VencimentoDaFicha),
  atestados: z.array(AtestadoDaFicha),
  pontos: z.object({
    /** A soma de TODOS os lançamentos (não só os da página). */
    total: z.number().int(),
    itens: z.array(PontoDaFicha),
  }),
  elogios: z.array(ElogioDaFicha),
  historico: z.array(RegistroDoHistorico),
  /** Só com salary_history.view|create|delete (RHA64). */
  salario: z
    .object({
      /** O de vigência mais recente até hoje, entre TODOS os lançamentos. */
      atual: z.string().nullable(),
      itens: z.array(SalarioDaFicha),
    })
    .nullable(),
  /** XR39: quantos registros cada aba tem (as listas acima trazem só os primeiros). */
  totais: TotaisDaFicha,
  /** Painel do acesso ao portal (RHA72), sem a senha (XR6). */
  acesso: z
    .object({
      /** A conta (o link "Usuário na administração central" é só do admin global). */
      id: IdRegistro,
      login: z.string(),
      nome: z.string(),
      /** null quando é o e-mail substituto (`<cpf>@sem-email.local`): a tela mostra "— (sem e-mail)". */
      email: z.string().nullable(),
      ativo: z.boolean(),
      ultimoAcesso: DataHoraBanco.nullable(),
      trocaObrigatoria: z.boolean(),
      /** "Administrador global" no perfil (vínculo antigo; o RH do app não vincula admin, XR10). */
      admin: z.boolean(),
    })
    .nullable(),
});
export type FichaResposta = z.infer<typeof FichaResposta>;
