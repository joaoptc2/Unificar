/**
 * Peças comuns dos contratos do Meu espaço (docs/porte-meu-espaco.md, §9):
 * o menu na ordem do module.php, os limites, as prioridades, o estado do
 * prazo, a data por extenso, a saudação e a coleta de campos com a semântica
 * do PHP (trim do PHP, "0" falso no `?:`).
 *
 * Tudo aqui é PESSOAL: os contratos de leitura nunca levam o id de outra
 * pessoa como filtro; o servidor filtra por quem está logado (MS3).
 */
import { z } from 'zod';
import { cortarCaracteres } from '../administracao/comum';
import { DataBanco, MensagemResposta, TipoAviso } from '../documentos/comum';
import { DataHoraBanco, IdRegistro, ParamId } from '../intranet/comum';
import { trimPhp } from '../login';

export { cortarCaracteres, DataBanco, DataHoraBanco, IdRegistro, MensagemResposta, ParamId, TipoAviso };

/** Slug do módulo (catálogo de permissões e endereços antigos `m=meu`). */
export const SLUG_MEU = 'meu';

/** Fuso de toda conta de "hoje", "agora" e "mês corrente" do módulo (MS4). */
export const FUSO_MEU = 'America/Sao_Paulo';

/** Itens do menu, na ordem do module.php (MS5). `permissao` null = sempre. */
export const ITENS_MENU_MEU = [
  { chave: 'hoje', rotulo: 'Hoje', icone: 'bi-sun', permissao: null, rota: '/meu' },
  { chave: 'agenda', rotulo: 'Agenda', icone: 'bi-calendar3', permissao: 'agenda.view', rota: '/meu/agenda' },
  {
    chave: 'tarefas',
    rotulo: 'Tarefas',
    icone: 'bi-check2-square',
    permissao: 'tarefas.view',
    rota: '/meu/tarefas',
  },
  { chave: 'notas', rotulo: 'Notas', icone: 'bi-journal-text', permissao: 'notas.view', rota: '/meu/notas' },
  {
    chave: 'solicitacoes',
    rotulo: 'Solicitações',
    icone: 'bi-inbox',
    permissao: 'solicitacoes.view',
    rota: '/meu/solicitacoes',
  },
  {
    chave: 'formularios',
    rotulo: 'Formulários',
    icone: 'bi-ui-checks',
    permissao: 'formularios.view',
    rota: '/meu/formularios',
  },
  { chave: 'email', rotulo: 'E-mail', icone: 'bi-envelope', permissao: 'email.view', rota: '/meu/email' },
  /** Só com o Assistente ligado (MS112): o menu consulta a configuração. */
  {
    chave: 'assistente',
    rotulo: 'Assistente',
    icone: 'bi-stars',
    permissao: 'assistente.usar',
    rota: '/meu/assistente',
  },
] as const;
export type ChaveMenuMeu = (typeof ITENS_MENU_MEU)[number]['chave'];

/** Páginas do roteador antigo (`index.php?m=meu&page=...`; MS6). */
export const PAGINAS_ANTIGAS_MEU = [
  'hoje',
  'agenda',
  'tarefas',
  'notas',
  'solicitacoes',
  'formularios',
  'formulario',
  'email',
  'assistente',
] as const;

/** Tetos do módulo. Os do PHP vêm com o arquivo:linha no porte (§2). */
export const LIMITES_MEU = {
  /** VARCHAR(200) de títulos (mb_substr do PHP). */
  caracteresTitulo: 200,
  caracteresLocal: 200,
  /** TEXT (65 535 bytes): o PHP não cortava e o banco recusava acima (PDMS14); o app recusa com 422 (XMS4). */
  bytesTexto: 65_535,
  /** Teto de uma coluna MEDIUMTEXT (meu_notas.conteudo; revisão 1, carga1-07): as notas não usam o de TEXT. */
  bytesMediumText: 16_777_215,
  /** Conteúdo da nota antes do sanitizador (notas.php:24). */
  caracteresNota: 200_000,
  /** Hoje: tarefas abertas e notas recentes (hoje.php). */
  tarefasNoHoje: 8,
  notasNoHoje: 4,
  /** Trecho da nota no Hoje (strip_tags, 90 caracteres). */
  caracteresTrechoNota: 90,
  /** Tarefas concluídas listadas (tarefas.php). */
  tarefasConcluidas: 20,
  /**
   * Pedidos por página da lista de solicitações (revisão 1, carga1-05): o
   * meu_solicitacoes do PHP trazia todos, com a mensagem e a resposta (TEXT);
   * o app pagina de 200 em 200 ("Ver mais") e a lista não leva os TEXT.
   */
  solicitacoesPorPagina: 200,
  /**
   * Listas de notas e de tarefas abertas em páginas por ORÇAMENTO DE BYTES
   * (revisão 1, carga1-05 estendido): o PHP trazia todas com o texto inteiro
   * (a nota é MEDIUMTEXT, até 200 000 caracteres; o detalhe da tarefa, TEXT)
   * e o memory_limit derrubava só aquele pedido; aqui o processo é de todos.
   * Uma página leva até N itens e para quando o texto somado passa do
   * orçamento (o primeiro item vai sempre); "Ver mais" pede a seguinte.
   */
  notasPorPagina: 100,
  tarefasPorPagina: 200,
  bytesPorPaginaDaLista: 4 * 1024 * 1024,
  /**
   * Agenda e Hoje (revisão 2, carga2-02; XMS36): o meu_eventos do PHP traz
   * todos os compromissos do período sem LIMIT (a vista ano de quem tem 100 mil
   * compromissos dava 57 MB por resposta, e 12 simultâneas estouravam o heap de
   * 512 MB do processo de todos). Teto por resposta (com o aviso de período
   * cheio e o total contado à parte) e teto de compromissos por pessoa ao criar.
   */
  compromissosPorResposta: 2_000,
  compromissosPorPessoa: 20_000,
  /**
   * Piso da consulta: o compromisso dura no máximo um dia (normalizarEvento,
   * como o agenda.php: o fim passa ao dia seguinte só no plantão), então quem
   * toca o período começou no máximo um dia antes; dois dias de folga. Sem o
   * piso, o Hoje percorria todo o histórico da pessoa no índice (user_id, inicio).
   */
  diasAntesDoPeriodo: 2,
  /** Busca de pessoas para pedir (meu_pessoas). */
  pessoasNaBusca: 20,
  caracteresBuscaPessoa: 100,
  /** Formulários de outras pessoas (formularios.php). */
  formulariosDeOutros: 50,
  /** Teto do app para o construtor (o PHP não tinha; acima disso → 422). */
  perguntasPorFormulario: 200,
  opcoesPorPergunta: 100,
  caracteresRotulo: 500,
  caracteresOpcao: 200,
  caracteresAjuda: 255,
  caracteresRespostaTexto: 5000,
  /** "Faltou responder: a; b; c; d; e e mais N." (formulario.php). */
  faltantesListados: 5,
  /** Avisos do sino: título do pedido cortado em 160 / 120 antes do caber do núcleo (U6). */
  caracteresTituloNoAviso: 160,
  caracteresTituloNaResposta: 120,
} as const;

/** Prioridade de tarefa e de solicitação (ENUM do banco). */
export const PRIORIDADES = ['baixa', 'normal', 'alta'] as const;
export type Prioridade = (typeof PRIORIDADES)[number];
export const ROTULOS_PRIORIDADE: Record<Prioridade, string> = {
  baixa: 'Baixa',
  normal: 'Normal',
  alta: 'Alta',
};

/** "Vazio" do `?:` do PHP depois do trim: '' e '0' (MS7). */
export function vazioPhp(valor: string): boolean {
  return valor === '' || valor === '0';
}

/** Um campo de formulário como chega (texto, número, booleano ou ausente). */
export const CampoMeu = z.union([z.string().max(400_000), z.number(), z.boolean(), z.null()]).optional();

/** `(string)` do PHP sobre o campo (true → "1", false/null/ausente → ""). */
export function textoDoCampo(v: string | number | boolean | null | undefined): string {
  if (v === undefined || v === null || v === false) return '';
  if (v === true) return '1';
  return typeof v === 'number' ? String(v) : v;
}

/** `trim((string) $_POST[x] ?? '')`. */
export const CampoAparado = CampoMeu.transform((v) => trimPhp(textoDoCampo(v)));

/** `!empty($_POST[x])` de uma caixa de marcar. */
export const CampoMarcadoMeu = CampoMeu.transform((v) => !vazioPhp(textoDoCampo(v)));

/** Tamanho em bytes UTF-8 (o TEXT do MariaDB conta bytes). */
export function bytesUtf8(valor: string): number {
  return new TextEncoder().encode(valor).length;
}

/** Estado do prazo de uma tarefa (meu_prazo_estado; MS48). */
export const ESTADOS_PRAZO = ['sem', 'vencida', 'hoje', 'proxima', 'futura'] as const;
export type EstadoPrazo = (typeof ESTADOS_PRAZO)[number];

function somarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(a, m - 1, d + dias));
  return t.toISOString().slice(0, 10);
}

/**
 * meu_prazo_estado: sem prazo → 'sem'; antes de hoje → 'vencida'; hoje →
 * 'hoje'; até hoje + 3 dias → 'proxima'; depois → 'futura'. `hoje` é o dia
 * de São Paulo (AAAA-MM-DD), dado pelo servidor.
 */
export function estadoDoPrazo(prazo: string | null, hoje: string): EstadoPrazo {
  if (!prazo || prazo === '0') return 'sem';
  if (prazo < hoje) return 'vencida';
  if (prazo === hoje) return 'hoje';
  if (prazo <= somarDias(hoje, 3)) return 'proxima';
  return 'futura';
}

const DIAS_SEMANA = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;
const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

/** meu_data_extenso: "segunda-feira, 16 de setembro de 2026" (MS10). */
export function dataPorExtenso(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number) as [number, number, number];
  const semana = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return `${DIAS_SEMANA[semana]}, ${d} de ${MESES[m - 1]} de ${String(a).padStart(4, '0')}`;
}

/** ucfirst() do PHP (só a primeira letra ASCII sobe; "segunda" → "Segunda"). */
export function primeiraMaiuscula(texto: string): string {
  const c = texto.charAt(0);
  return c >= 'a' && c <= 'z' ? c.toUpperCase() + texto.slice(1) : texto;
}

/** Saudação do Hoje pela hora de São Paulo (hoje.php; MS10). */
export function saudacao(hora: number): 'Bom dia' | 'Boa tarde' | 'Boa noite' {
  if (hora < 12) return 'Bom dia';
  if (hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Primeiro nome como o PHP o tira (trim(explode(' ', trim(name))[0]); hoje.php:16, module.php:38). */
export function primeiroNome(nome: string): string {
  return trimPhp(trimPhp(nome).split(' ')[0] ?? '');
}

/** Contraparte inativa: o nome gravado aparece com " (inativo)" (decisão de 23/12; XMS1). */
export function nomeComSituacao(nome: string, ativo: boolean): string {
  return ativo ? nome : `${nome} (inativo)`;
}

/** Corta e devolve null quando sobra o vazio do `?:` (`mb_substr(x, 0, n) ?: null`). */
export function cortarOuNulo(valor: string, n: number): string | null {
  const c = cortarCaracteres(valor, n);
  return vazioPhp(c) ? null : c;
}

/** Resposta de gravação: o aviso do PHP e o id do que foi gravado, quando há. */
export const GravacaoMeuResposta = MensagemResposta.extend({
  id: IdRegistro.optional(),
});
export type GravacaoMeuResposta = z.infer<typeof GravacaoMeuResposta>;

/** mb_strlen: tamanho em pontos de código. */
export function tamanhoEmCaracteresMeu(valor: string): number {
  return Array.from(valor).length;
}

/**
 * Onde começa a página pedida de uma lista paginada por orçamento de bytes
 * (notas e tarefas abertas; revisão 1): só dígitos, até 1 000 000; o resto
 * vale 0 (o começo).
 */
export function inicioDaLista(valor: string | undefined): number {
  if (valor === undefined || !/^\d{1,7}$/.test(valor)) return 0;
  const n = Number(valor);
  return n <= 1_000_000 ? n : 0;
}
