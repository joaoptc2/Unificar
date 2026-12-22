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

/** strtotime($texto) do PHP para 'Y-m-d' e 'Y-m-d H:i:s' (São Paulo); vazio ou fora do formato → null. */
export function segundosSaoPaulo(texto: string | null | undefined): number | null {
  if (!texto) return null;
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
  osId: number;
  quantity: number;
  unitCost: string | null;
  createdAt: string;
  partName: string;
  partCode: string | null;
}

export interface StatusDoHistorico {
  osId: number;
  action: string;
  details: string | null;
  userName: string | null;
  createdAt: string;
}

export interface CalibracaoDoHistoricoLinha {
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

/** $osCostOf: max(Σ peças + horas × custo/hora, cost). */
export function custoDaOs(o: OsDoHistoricoLinha, pecas: readonly PecaDoHistorico[]): number {
  let p = 0;
  for (const x of pecas) p += real(x.unitCost) * Math.trunc(x.quantity);
  const maoDeObra = real(o.laborHours) * real(o.laborCostPerHour);
  return Math.max(p + maoDeObra, real(o.cost));
}

/** Os totais de MA51, como o PHP calcula. */
export function totaisDoHistorico(
  eq: EquipamentoDoHistorico,
  os: readonly OsDoHistoricoLinha[],
  pecasPorOs: ReadonlyMap<number, readonly PecaDoHistorico[]>,
  calibracoes: readonly CalibracaoDoHistoricoLinha[],
  agora: number,
): Manutencao.TotaisHistorico {
  let custoOs = 0;
  let custoPecas = 0;
  let parado = 0;
  let falhas = 0;
  let abertas = 0;
  let concluidas = 0;
  for (const o of os) {
    const pecas = pecasPorOs.get(o.id) ?? [];
    custoOs += custoDaOs(o, pecas);
    for (const p of pecas) custoPecas += real(p.unitCost) * Math.trunc(p.quantity);
    if (o.type === 'corrective' && o.status !== 'cancelled') falhas++;
    if (ABERTAS.has(o.status)) abertas++;
    if (o.status === 'completed') concluidas++;
    if (!vazio(o.downtimeStart)) {
      const inicio = segundosSaoPaulo(o.downtimeStart);
      const fim = !vazio(o.downtimeEnd)
        ? segundosSaoPaulo(o.downtimeEnd)
        : ABERTAS.has(o.status)
          ? agora
          : inicio;
      // `$start && $end > $start` (false > int é falso no PHP 8).
      if (inicio && fim !== null && fim > inicio) parado += fim - inicio;
    }
  }
  let custoCalibracao = 0;
  for (const c of calibracoes) custoCalibracao += real(c.cost);

  const inicio =
    segundosSaoPaulo(eq.installationDate) ??
    segundosSaoPaulo(eq.acquisitionDate) ??
    segundosSaoPaulo(eq.createdAt) ??
    0;
  const fim = !vazio(eq.deactivationDate) ? (segundosSaoPaulo(eq.deactivationDate) ?? agora) : agora;
  const operando = Math.max(0, fim - inicio - parado);
  const inicioTexto =
    eq.installationDate && segundosSaoPaulo(eq.installationDate) !== null
      ? eq.installationDate
      : eq.acquisitionDate && segundosSaoPaulo(eq.acquisitionDate) !== null
        ? eq.acquisitionDate
        : eq.createdAt;
  return {
    custoOs,
    custoPecas,
    custoCalibracao,
    custoAcumulado: custoOs + custoCalibracao,
    segundosParado: parado,
    disponibilidade: fim - inicio > 0 ? Math.max(0, 100 - (parado * 100) / (fim - inicio)) : null,
    mtbfDias: falhas > 0 ? operando / 86400 / falhas : null,
    falhas,
    inicioPeriodo: inicioTexto,
    totalOs: os.length,
    abertas,
    concluidas,
    calibracoes: calibracoes.length,
  };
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

interface EventoBruto extends Manutencao.EventoHistorico {
  /** A data como o PHP a ordena (texto). */
  at: string;
}

/**
 * A linha do tempo (MA52), em ordem DECRESCENTE do texto da data, estável
 * (usort do PHP 8): empate mantém a ordem de inserção.
 */
export function linhaDoTempo(
  eq: EquipamentoDoHistorico,
  os: readonly OsDoHistoricoLinha[],
  pecasPorOs: ReadonlyMap<number, readonly PecaDoHistorico[]>,
  status: readonly StatusDoHistorico[],
  calibracoes: readonly CalibracaoDoHistoricoLinha[],
  planos: readonly PlanoDoHistoricoLinha[],
): Manutencao.EventoHistorico[] {
  const eventos: EventoBruto[] = [];
  const ev = (e: Omit<EventoBruto, 'em' | 'osId' | 'statusOs'> & Partial<EventoBruto>): void => {
    eventos.push({ osId: null, statusOs: null, ...e, em: e.at });
  };
  ev({
    at: eq.createdAt,
    grupo: 'equipamento',
    icone: 'bi-plus-circle',
    cor: 'secondary',
    titulo: 'Equipamento cadastrado',
    detalhe: `Código de identificação ${formatarCodigo(eq.codigo ?? '')}`,
  });
  if (!vazio(eq.deactivationDate)) {
    ev({
      at: eq.deactivationDate,
      grupo: 'equipamento',
      icone: 'bi-x-circle',
      cor: 'danger',
      titulo: 'Equipamento desativado',
      detalhe: eq.deactivationReason ?? '',
    });
  }
  const porId = new Map(os.map((o) => [o.id, o]));
  for (const o of os) {
    const pecas = pecasPorOs.get(o.id) ?? [];
    const custo = custoDaOs(o, pecas);
    ev({
      at: o.createdAt,
      grupo: 'os',
      icone: 'bi-clipboard-check',
      cor: o.type === 'corrective' ? 'danger' : o.type === 'preventive' ? 'primary' : 'info',
      titulo: `OS ${o.osNumber} — ${rotuloOuCru(ROTULOS_TIPO_OS, o.type)}: ${o.title}`,
      detalhe:
        `Status: ${rotuloOuCru(ROTULOS_STATUS_OS, o.status)} · Prioridade: ${rotuloOuCru(ROTULOS_CRITICIDADE, o.priority)}` +
        ` · Técnico: ${o.techName ?? '—'}` +
        (custo > 0 ? ` · Custo: R$ ${numeroBr(custo)}` : '') +
        (!vazio(o.completedAt) ? ` · Concluída em ${formatarDataPhp(o.completedAt, 'd/m/Y H:i')}` : ''),
      osId: o.id,
      statusOs: o.status,
    });
    for (const p of pecas) {
      const unit = real(p.unitCost);
      const qtd = Math.trunc(p.quantity);
      ev({
        at: p.createdAt,
        grupo: 'peca',
        icone: 'bi-box-seam',
        cor: 'warning',
        titulo: `Peça utilizada na OS ${o.osNumber}: ${p.partName}${!vazio(p.partCode) ? ` (${p.partCode})` : ''}`,
        detalhe: `${qtd} un × R$ ${numeroBr(unit)} = R$ ${numeroBr(unit * qtd)}`,
      });
    }
  }
  for (const s of status) {
    const o = porId.get(s.osId);
    ev({
      at: s.createdAt,
      grupo: 'status',
      icone: 'bi-arrow-repeat',
      cor: 'secondary',
      titulo: `OS ${o ? o.osNumber : `#${s.osId}`}: ${s.action}`,
      detalhe: `${(s.details ?? '').replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '')}${!vazio(s.userName) ? ` · por ${s.userName}` : ''}`,
    });
  }
  for (const c of calibracoes) {
    ev({
      at: `${c.calibrationDate} 00:00:00`,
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
  for (const p of planos) {
    ev({
      at: p.createdAt,
      grupo: 'preventiva',
      icone: 'bi-tools',
      cor: 'primary',
      titulo: `Plano preventivo criado: ${p.title}`,
      detalhe: `Frequência: ${rotuloOuCru(ROTULOS_FREQUENCIA, p.frequency)} · Próxima: ${formatarDataPhp(p.nextDate)} · ${p.status === 'active' ? 'Ativo' : 'Inativo'}`,
    });
    if (!vazio(p.lastExecuted)) {
      ev({
        at: p.lastExecuted,
        grupo: 'preventiva',
        icone: 'bi-check2-circle',
        cor: 'primary',
        titulo: `Preventiva executada: ${p.title}`,
        detalhe: `Plano #${p.id}`,
      });
    }
  }
  // strcmp($b['at'], $a['at']): ordem decrescente por bytes; sort estável.
  const ordenados = eventos
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const x = Buffer.compare(Buffer.from(b.e.at), Buffer.from(a.e.at));
      return x !== 0 ? x : a.i - b.i;
    });
  return ordenados.map(({ e }) => ({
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
