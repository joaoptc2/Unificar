/**
 * Histórico do equipamento (docs/porte-manutencao.md MA51–MA53;
 * M/pages/equipment_history.php:76-167): os totais (custo, tempo parado,
 * MTBF, disponibilidade) e a linha do tempo com os textos exatos do PHP.
 * Funções puras sobre as linhas já lidas e o relógio (`agora`, em segundos),
 * para o diferencial comparar com o PHP com o relógio fixo.
 *
 * As contas de data são as do strtotime do PHP no fuso de São Paulo: as
 * datas do banco são texto em -03:00 (-02:00 no horário de verão antigo) e a
 * data sem hora vale meia-noite local.
 */
import { Manutencao } from '@unificar/shared';
import { isoSaoPaulo } from '../../nucleo/datas';
import { formatarDataPhp, numeroBr } from './comum';

const {
  ROTULOS_CRITICIDADE,
  ROTULOS_FREQUENCIA,
  ROTULOS_RESULTADO_CALIBRACAO,
  ROTULOS_STATUS_OS,
  ROTULOS_TIPO_OS,
  formatarCodigo,
  rotuloOuCru,
} = Manutencao;

/**
 * A data "zero" do MySQL (mês ou dia 00: '0000-00-00', '2015-00-00',
 * '2015-01-00'), que o banco aceita (o sql_mode não tem NO_ZERO_DATE) e a
 * migração do legado copia sem NULLIF.
 */
const DATA_ZERO = /^\d{4}-(?:00-\d{2}|\d{2}-00)(?: |$)/;

/**
 * strtotime($texto) do PHP para 'Y-m-d' e 'Y-m-d H:i:s' (São Paulo); vazio,
 * fora do formato ou data zero → null. A data zero conta como AUSENTE (XM29,
 * fid2-02 — divergência deliberada): o strtotime do PHP a lê como
 * 30/11/-0001 e o histórico mostrava MTBF de 737 mil dias, tempo parado de
 * 2 mil anos e "desde 30/11/-0001" (PDM24). Aqui o total sai como o PHP o
 * daria com a coluna NULL — a mesma conta do diferencial dos totais.
 */
export function segundosSaoPaulo(texto: string | null | undefined): number | null {
  if (!texto || DATA_ZERO.test(texto)) return null;
  const t = /^\d{4}-\d{2}-\d{2}$/.test(texto) ? `${texto} 00:00:00` : texto;
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t)) return null;
  const ms = Date.parse(isoSaoPaulo(t));
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/** "Vazio" do PHP (empty): null, '' e '0'. */
const vazio = (v: string | null | undefined) => v === null || v === undefined || v === '' || v === '0';

/** (float) de uma coluna DECIMAL (texto do banco) ou null → 0. */
const real = (v: string | number | null | undefined): number => {
  if (v === null || v === undefined) return 0;
  const n = typeof v === 'number' ? v : Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

export interface EquipamentoDoHistorico {
  codigo: string | null;
  createdAt: string;
  installationDate: string | null;
  acquisitionDate: string | null;
  deactivationDate: string | null;
  deactivationReason: string | null;
}

export interface OsDoHistoricoLinha {
  id: number;
  osNumber: string;
  title: string;
  type: string;
  status: string;
  priority: string;
  createdAt: string;
  completedAt: string | null;
  downtimeStart: string | null;
  downtimeEnd: string | null;
  cost: string | null;
  laborHours: string | null;
  laborCostPerHour: string | null;
  techName: string | null;
}

export interface PecaDoHistorico {
  /** O id da linha de man_os_parts (desempate da ordem; 0 quando não importa). */
  id?: number;
  osId: number;
  quantity: number;
  unitCost: string | null;
  createdAt: string;
  partName: string;
  partCode: string | null;
}

export interface StatusDoHistorico {
  /** O id da linha de man_os_history (desempate da ordem). */
  id?: number;
  osId: number;
  action: string;
  details: string | null;
  userName: string | null;
  createdAt: string;
}

export interface CalibracaoDoHistoricoLinha {
  /** O id da calibração (desempate da ordem). */
  id?: number;
  calibrationDate: string;
  nextDate: string | null;
  result: string;
  responsibleBody: string | null;
  responsiblePerson: string | null;
  cost: string | null;
}

export interface PlanoDoHistoricoLinha {
  id: number;
  title: string;
  frequency: string;
  nextDate: string | null;
  lastExecuted: string | null;
  status: string;
  createdAt: string;
}

const ABERTAS = new Set(['open', 'in_progress', 'waiting_part']);

/** O que a conta dos totais lê de cada OS (as colunas da consulta leve do histórico). */
export type OsParaTotais = Pick<
  OsDoHistoricoLinha,
  'id' | 'type' | 'status' | 'downtimeStart' | 'downtimeEnd' | 'cost' | 'laborHours' | 'laborCostPerHour'
>;
/** O que a conta do custo lê de cada peça. */
export type PecaParaCusto = Pick<PecaDoHistorico, 'quantity' | 'unitCost'>;

/** $osCostOf: max(Σ peças + horas × custo/hora, cost). */
export function custoDaOs(
  o: Pick<OsParaTotais, 'cost' | 'laborHours' | 'laborCostPerHour'>,
  pecas: readonly PecaParaCusto[],
): number {
  let p = 0;
  for (const x of pecas) p += real(x.unitCost) * Math.trunc(x.quantity);
  const maoDeObra = real(o.laborHours) * real(o.laborCostPerHour);
  return Math.max(p + maoDeObra, real(o.cost));
}

/**
 * Os totais de MA51 somados OS a OS, na ordem do PHP (created_at DESC), com
 * as contas em float na mesma ordem: o histórico lê as OS em páginas e só
 * guarda o que soma (carga2-01), sem trazer todas as linhas de uma vez.
 */
export class SomaDoHistorico {
  private custoOs = 0;
  private custoPecas = 0;
  private parado = 0;
  private falhas = 0;
  private abertas = 0;
  private concluidas = 0;
  private quantas = 0;

  constructor(private readonly agora: number) {}

  /** Soma uma OS e as peças dela; devolve o custo da OS ($osCostOf). */
  somar(o: OsParaTotais, pecas: readonly PecaParaCusto[]): number {
    const custo = custoDaOs(o, pecas);
    this.quantas++;
    this.custoOs += custo;
    for (const p of pecas) this.custoPecas += real(p.unitCost) * Math.trunc(p.quantity);
    if (o.type === 'corrective' && o.status !== 'cancelled') this.falhas++;
    if (ABERTAS.has(o.status)) this.abertas++;
    if (o.status === 'completed') this.concluidas++;
    if (!vazio(o.downtimeStart)) {
      const inicio = segundosSaoPaulo(o.downtimeStart);
      const fim = !vazio(o.downtimeEnd)
        ? segundosSaoPaulo(o.downtimeEnd)
        : ABERTAS.has(o.status)
          ? this.agora
          : inicio;
      // `$start && $end > $start` (false > int é falso no PHP 8).
      if (inicio && fim !== null && fim > inicio) this.parado += fim - inicio;
    }
    return custo;
  }

  /** Os totais, com os custos das calibrações na ordem do PHP (calibration_date DESC). */
  totais(
    eq: EquipamentoDoHistorico,
    custosDasCalibracoes: readonly (string | null)[],
  ): Manutencao.TotaisHistorico {
    let custoCalibracao = 0;
    for (const c of custosDasCalibracoes) custoCalibracao += real(c);
    const parado = this.parado;
    const inicio =
      segundosSaoPaulo(eq.installationDate) ??
      segundosSaoPaulo(eq.acquisitionDate) ??
      segundosSaoPaulo(eq.createdAt) ??
      0;
    const fim = !vazio(eq.deactivationDate)
      ? (segundosSaoPaulo(eq.deactivationDate) ?? this.agora)
      : this.agora;
    const operando = Math.max(0, fim - inicio - parado);
    const inicioTexto =
      eq.installationDate && segundosSaoPaulo(eq.installationDate) !== null
        ? eq.installationDate
        : eq.acquisitionDate && segundosSaoPaulo(eq.acquisitionDate) !== null
          ? eq.acquisitionDate
          : eq.createdAt;
    return {
      custoOs: this.custoOs,
      custoPecas: this.custoPecas,
      custoCalibracao,
      custoAcumulado: this.custoOs + custoCalibracao,
      segundosParado: parado,
      disponibilidade: fim - inicio > 0 ? Math.max(0, 100 - (parado * 100) / (fim - inicio)) : null,
      mtbfDias: this.falhas > 0 ? operando / 86400 / this.falhas : null,
      falhas: this.falhas,
      inicioPeriodo: inicioTexto,
      totalOs: this.quantas,
      abertas: this.abertas,
      concluidas: this.concluidas,
      calibracoes: custosDasCalibracoes.length,
    };
  }
}

/** Os totais de MA51, como o PHP calcula, sobre todas as linhas já lidas. */
export function totaisDoHistorico(
  eq: EquipamentoDoHistorico,
  os: readonly OsDoHistoricoLinha[],
  pecasPorOs: ReadonlyMap<number, readonly PecaDoHistorico[]>,
  calibracoes: readonly CalibracaoDoHistoricoLinha[],
  agora: number,
): Manutencao.TotaisHistorico {
  const soma = new SomaDoHistorico(agora);
  for (const o of os) soma.somar(o, pecasPorOs.get(o.id) ?? []);
  return soma.totais(
    eq,
    calibracoes.map((c) => c.cost),
  );
}

/** $fmtDuration: "0 h", "D d H h" ou "H h MM min" (para o diferencial e a tela). */
export function duracaoComoPhp(segundos: number): string {
  if (segundos <= 0) return '0 h';
  let h = Math.trunc(segundos / 3600);
  const d = Math.trunc(h / 24);
  h %= 24;
  const m = Math.trunc((segundos % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  return `${h} h ${String(m).padStart(2, '0')} min`;
}

/** Um campo da ordem de desempate: o valor e se a ordem dele é decrescente. */
type CampoDaOrdem = readonly [string | number, boolean];

interface EventoBruto extends Manutencao.EventoHistorico {
  /** A data como o PHP a ordena (texto). */
  at: string;
  /**
   * O desempate entre eventos de mesma data: a posição em que o PHP os põe
   * no vetor antes do usort estável (equipamento, OS seguida das peças dela,
   * status, calibrações, planos), escrita como chave — assim a linha do tempo
   * sai igual também quando se juntam só os mais recentes de cada fonte
   * (carga2-01).
   */
  ordem: readonly CampoDaOrdem[];
}

function compararCampos(a: readonly CampoDaOrdem[], b: readonly CampoDaOrdem[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const [va, desc] = a[i]!;
    const vb = b[i]![0];
    const d =
      typeof va === 'number' && typeof vb === 'number'
        ? va - vb
        : Buffer.compare(Buffer.from(String(va)), Buffer.from(String(vb)));
    if (d !== 0) return desc ? -d : d;
  }
  return a.length - b.length;
}

/** strcmp($b['at'], $a['at']) e, no empate, a ordem em que o PHP inseriu. */
function compararEventos(a: EventoBruto, b: EventoBruto): number {
  const x = Buffer.compare(Buffer.from(b.at), Buffer.from(a.at));
  return x !== 0 ? x : compararCampos(a.ordem, b.ordem);
}

/** Uma OS da linha do tempo, com o custo já calculado ($osCostOf com todas as peças dela). */
export interface OsDaLinhaDoTempo extends OsDoHistoricoLinha {
  custo: number;
}

/** Uma peça da linha do tempo, com a OS dela (número e a chave da ordem). */
export interface PecaDaLinhaDoTempo extends PecaDoHistorico {
  osNumber: string;
  osCreatedAt: string;
}

/** Uma mudança de status, com o número da OS. */
export interface StatusDaLinhaDoTempo extends StatusDoHistorico {
  osNumber: string | null;
}

/**
 * As fontes da linha do tempo. Para o teto (carga2-01) basta mandar, de cada
 * fonte, os N primeiros na ordem decrescente da data (com o desempate da
 * chave): a junção ordenada e cortada em N é igual aos N primeiros da linha
 * do tempo inteira.
 */
export interface FontesDaLinhaDoTempo {
  os: readonly OsDaLinhaDoTempo[];
  pecas: readonly PecaDaLinhaDoTempo[];
  status: readonly StatusDaLinhaDoTempo[];
  calibracoes: readonly CalibracaoDoHistoricoLinha[];
  planosCriados: readonly PlanoDoHistoricoLinha[];
  planosExecutados: readonly PlanoDoHistoricoLinha[];
}

/**
 * A linha do tempo (MA52), em ordem DECRESCENTE do texto da data, com o
 * desempate do usort estável do PHP 8; no máximo `maximo` eventos.
 */
export function montarLinhaDoTempo(
  eq: EquipamentoDoHistorico,
  f: FontesDaLinhaDoTempo,
  maximo = Number.POSITIVE_INFINITY,
): Manutencao.EventoHistorico[] {
  const eventos: EventoBruto[] = [];
  const ev = (e: Omit<EventoBruto, 'em' | 'osId' | 'statusOs'> & Partial<EventoBruto>): void => {
    eventos.push({ osId: null, statusOs: null, ...e, em: e.at });
  };
  ev({
    at: eq.createdAt,
    ordem: [[0, false]],
    grupo: 'equipamento',
    icone: 'bi-plus-circle',
    cor: 'secondary',
    titulo: 'Equipamento cadastrado',
    detalhe: `Código de identificação ${formatarCodigo(eq.codigo ?? '')}`,
  });
  if (!vazio(eq.deactivationDate)) {
    ev({
      at: eq.deactivationDate,
      ordem: [[1, false]],
      grupo: 'equipamento',
      icone: 'bi-x-circle',
      cor: 'danger',
      titulo: 'Equipamento desativado',
      detalhe: eq.deactivationReason ?? '',
    });
  }
  for (const o of f.os) {
    ev({
      at: o.createdAt,
      ordem: [
        [2, false],
        [o.createdAt, true],
        [o.id, true],
        [0, false],
      ],
      grupo: 'os',
      icone: 'bi-clipboard-check',
      cor: o.type === 'corrective' ? 'danger' : o.type === 'preventive' ? 'primary' : 'info',
      titulo: `OS ${o.osNumber} — ${rotuloOuCru(ROTULOS_TIPO_OS, o.type)}: ${o.title}`,
      detalhe:
        `Status: ${rotuloOuCru(ROTULOS_STATUS_OS, o.status)} · Prioridade: ${rotuloOuCru(ROTULOS_CRITICIDADE, o.priority)}` +
        ` · Técnico: ${o.techName ?? '—'}` +
        (o.custo > 0 ? ` · Custo: R$ ${numeroBr(o.custo)}` : '') +
        (!vazio(o.completedAt) ? ` · Concluída em ${formatarDataPhp(o.completedAt, 'd/m/Y H:i')}` : ''),
      osId: o.id,
      statusOs: o.status,
    });
  }
  for (const p of f.pecas) {
    const unit = real(p.unitCost);
    const qtd = Math.trunc(p.quantity);
    ev({
      at: p.createdAt,
      ordem: [
        [2, false],
        [p.osCreatedAt, true],
        [p.osId, true],
        [1, false],
        [p.createdAt, false],
        [p.id ?? 0, false],
      ],
      grupo: 'peca',
      icone: 'bi-box-seam',
      cor: 'warning',
      titulo: `Peça utilizada na OS ${p.osNumber}: ${p.partName}${!vazio(p.partCode) ? ` (${p.partCode})` : ''}`,
      detalhe: `${qtd} un × R$ ${numeroBr(unit)} = R$ ${numeroBr(unit * qtd)}`,
    });
  }
  for (const s of f.status) {
    ev({
      at: s.createdAt,
      ordem: [
        [3, false],
        [s.createdAt, false],
        [s.id ?? 0, false],
      ],
      grupo: 'status',
      icone: 'bi-arrow-repeat',
      cor: 'secondary',
      titulo: `OS ${s.osNumber ?? `#${s.osId}`}: ${s.action}`,
      detalhe: `${(s.details ?? '').replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '')}${!vazio(s.userName) ? ` · por ${s.userName}` : ''}`,
    });
  }
  for (const c of f.calibracoes) {
    ev({
      at: `${c.calibrationDate} 00:00:00`,
      ordem: [
        [4, false],
        [c.calibrationDate, true],
        [c.id ?? 0, true],
      ],
      grupo: 'calibracao',
      icone: 'bi-rulers',
      cor: c.result === 'conforme' ? 'success' : c.result === 'nao_conforme' ? 'danger' : 'warning',
      titulo: `Calibração — ${rotuloOuCru(ROTULOS_RESULTADO_CALIBRACAO, c.result)}`,
      detalhe:
        `Órgão: ${c.responsibleBody ?? '—'}` +
        (!vazio(c.responsiblePerson) ? ` · Resp.: ${c.responsiblePerson}` : '') +
        ` · Próxima: ${formatarDataPhp(c.nextDate)}` +
        (real(c.cost) > 0 ? ` · Custo: R$ ${numeroBr(real(c.cost))}` : ''),
    });
  }
  const ordemDoPlano = (p: PlanoDoHistoricoLinha, sub: number): CampoDaOrdem[] => [
    [5, false],
    [p.nextDate ?? '', false],
    [p.id, false],
    [sub, false],
  ];
  for (const p of f.planosCriados) {
    ev({
      at: p.createdAt,
      ordem: ordemDoPlano(p, 0),
      grupo: 'preventiva',
      icone: 'bi-tools',
      cor: 'primary',
      titulo: `Plano preventivo criado: ${p.title}`,
      detalhe: `Frequência: ${rotuloOuCru(ROTULOS_FREQUENCIA, p.frequency)} · Próxima: ${formatarDataPhp(p.nextDate)} · ${p.status === 'active' ? 'Ativo' : 'Inativo'}`,
    });
  }
  for (const p of f.planosExecutados) {
    if (vazio(p.lastExecuted)) continue;
    ev({
      at: p.lastExecuted,
      ordem: ordemDoPlano(p, 1),
      grupo: 'preventiva',
      icone: 'bi-check2-circle',
      cor: 'primary',
      titulo: `Preventiva executada: ${p.title}`,
      detalhe: `Plano #${p.id}`,
    });
  }
  eventos.sort(compararEventos);
  return eventos.slice(0, Math.min(eventos.length, maximo)).map((e) => ({
    grupo: e.grupo,
    icone: e.icone,
    cor: e.cor,
    titulo: e.titulo,
    detalhe: e.detalhe,
    em: e.at,
    osId: e.osId,
    statusOs: e.statusOs,
  }));
}

/**
 * A linha do tempo inteira (MA52) a partir de todas as linhas já lidas: a
 * referência do teto (o histórico do servidor monta só os N mais recentes).
 */
export function linhaDoTempo(
  eq: EquipamentoDoHistorico,
  os: readonly OsDoHistoricoLinha[],
  pecasPorOs: ReadonlyMap<number, readonly PecaDoHistorico[]>,
  status: readonly StatusDoHistorico[],
  calibracoes: readonly CalibracaoDoHistoricoLinha[],
  planos: readonly PlanoDoHistoricoLinha[],
): Manutencao.EventoHistorico[] {
  const porId = new Map(os.map((o) => [o.id, o]));
  return montarLinhaDoTempo(eq, {
    os: os.map((o) => ({ ...o, custo: custoDaOs(o, pecasPorOs.get(o.id) ?? []) })),
    pecas: os.flatMap((o) =>
      (pecasPorOs.get(o.id) ?? []).map((p) => ({ ...p, osNumber: o.osNumber, osCreatedAt: o.createdAt })),
    ),
    status: status.map((s) => ({ ...s, osNumber: porId.get(s.osId)?.osNumber ?? null })),
    calibracoes,
    planosCriados: planos,
    planosExecutados: planos,
  });
}
