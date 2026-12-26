/**
 * Contratos da Minha Área do RH, parte (d) (docs/porte-rh-parte-d.md,
 * RHD7-RHD21): o registro canônico das abas (DR302), a regra da entrada do
 * RH (DR304), o aviso de quem não tem vínculo (DR305), o saldo de pontos
 * (RHD13) e o selo de prazo por dias de calendário (XR312).
 */
import { z } from 'zod';

/** Parte do porte que implementa a aba (as da c entram na junção, §12). */
export type ParteDoRh = 'c' | 'd';

export interface AbaMinhaArea {
  readonly id: string;
  readonly rotulo: string;
  readonly icone: string;
  /** Chave do RH que a aba exige além de `my.view` (V/my/index.php:28-45). */
  readonly perm: string | null;
  readonly parte: ParteDoRh;
}

/** As abas na ordem do PHP (V/my/index.php:28-45). */
export const ABAS_MINHA_AREA = [
  { id: 'inicio', rotulo: 'Início', icone: 'bi-house', perm: null, parte: 'd' },
  { id: 'ferias', rotulo: 'Férias', icone: 'bi-sun', perm: null, parte: 'd' },
  { id: 'solicitacoes', rotulo: 'Solicitações', icone: 'bi-envelope-paper', perm: null, parte: 'd' },
  { id: 'comunicados', rotulo: 'Comunicados', icone: 'bi-megaphone', perm: 'announcements.view', parte: 'c' },
  { id: 'pesquisas', rotulo: 'Pesquisas', icone: 'bi-clipboard-data', perm: 'surveys.view', parte: 'c' },
  { id: 'brindes', rotulo: 'Brindes', icone: 'bi-bag-heart', perm: 'rewards.view', parte: 'd' },
  { id: 'vacinas', rotulo: 'Vacinas', icone: 'bi-shield-plus', perm: null, parte: 'd' },
  {
    id: 'denuncias',
    rotulo: 'Denúncias',
    icone: 'bi-shield-exclamation',
    perm: 'complaints.create',
    parte: 'c',
  },
] as const satisfies readonly AbaMinhaArea[];

export type IdAbaMinhaArea = (typeof ABAS_MINHA_AREA)[number]['id'];
export const IDS_ABAS_MINHA_AREA = ABAS_MINHA_AREA.map((a) => a.id) as readonly IdAbaMinhaArea[];
/** As que a parte (d) registra. */
export const ABAS_MINHA_AREA_PARTE_D = ABAS_MINHA_AREA.filter((a) => a.parte === 'd').map((a) => a.id);

/** `tab` só com [a-z] (C/MyController.php:56) e dentro da lista; senão, Início. */
export function abaInicialValida(tab: string | null | undefined): IdAbaMinhaArea {
  const limpo = String(tab ?? '').replace(/[^a-z]/g, '');
  return (IDS_ABAS_MINHA_AREA as readonly string[]).includes(limpo) ? (limpo as IdAbaMinhaArea) : 'inicio';
}

export interface PermissoesDaEntrada {
  podePainel: boolean;
  podeMinhaArea: boolean;
  /** Caminho do primeiro item do menu do RH (ou null). */
  primeiroItemDoMenu: string | null;
}

/**
 * Destino da entrada `/rh` (DR304, padrão a confirmar pelo dono): painel; senão
 * Minha Área; senão o primeiro item do menu do RH (R/index.php:49); senão a
 * página do núcleo. Nunca devolve `/rh`, então não há laço.
 */
export function destinoDaEntradaRh(p: PermissoesDaEntrada): string {
  if (p.podePainel) return '/rh/painel';
  if (p.podeMinhaArea) return '/rh/minha-area';
  const item = p.primeiroItemDoMenu;
  if (item && item.startsWith('/rh/') && item.length > '/rh/'.length) return item;
  return '/';
}

/** Saldo disponível para troca (C/MyController.php:30-31, :43-45). */
export const saldoDisponivel = (total: number, reservado: number): number => total - reservado;

/** Dias de calendário de `hoje` até `data` (AAAA-MM-DD), sem horas (XR312). */
export function diasAte(hoje: string, data: string): number {
  const ms = (iso: string) => {
    const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
    return Date.UTC(a ?? 0, (m ?? 1) - 1, d ?? 1);
  };
  return Math.round((ms(data) - ms(hoje)) / 86_400_000);
}

/** Selo de prazo (V/my/index.php:130-137; V/dashboard/index.php): vencido, até 7 dias, depois. */
export function seloDePrazo(dias: number): { texto: string; classe: string } {
  if (dias < 0) return { texto: 'Vencido', classe: 'bg-danger' };
  return { texto: `Em ${dias}d`, classe: dias <= 7 ? 'bg-warning text-dark' : 'bg-secondary' };
}

/** Situação do vínculo (DR305): sem vínculo a tela mostra o aviso e para. */
export const VinculoMinhaArea = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({
    ok: z.literal(false),
    motivo: z.enum(['sem_vinculo', 'sem_funcionario']),
    mensagem: z.string(),
    podePainel: z.boolean(),
  }),
]);
export type VinculoMinhaArea = z.infer<typeof VinculoMinhaArea>;

/** Cabeçalho (V/my/_top.php): sem CPF, e-mail nem nascimento. */
export const CabecalhoMinhaArea = z.strictObject({
  nome: z.string(),
  cargo: z.string().nullable(),
  departamento: z.string().nullable(),
  admissao: z.string().nullable(),
  temFoto: z.boolean(),
});
export type CabecalhoMinhaArea = z.infer<typeof CabecalhoMinhaArea>;

export const AbaVisivel = z.strictObject({
  id: z.string(),
  rotulo: z.string(),
  icone: z.string(),
  selo: z.number().int().nonnegative().nullable(),
});

/** Histórico de pontos (Data, Pontos, Categoria, Motivo). */
export const LinhaPonto = z.strictObject({
  id: z.number().int(),
  data: z.string(),
  pontos: z.number().int(),
  categoria: z.string().nullable(),
  motivo: z.string(),
});

export const LinhaElogio = z.strictObject({
  id: z.number().int(),
  de: z.string().nullable(),
  texto: z.string(),
  data: z.string(),
});

/** Próximas pendências: vencimentos do funcionário de hoje a +60 dias. */
export const LinhaPendencia = z.strictObject({
  id: z.number().int(),
  titulo: z.string(),
  vencimento: z.string(),
  dias: z.number().int(),
});

export const PontosMinhaArea = z.strictObject({
  total: z.number().int(),
  reservado: z.number().int(),
  disponivel: z.number().int(),
});
