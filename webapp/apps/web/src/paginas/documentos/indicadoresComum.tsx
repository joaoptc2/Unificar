/**
 * Peças comuns das telas da parte 2 do módulo Documentos
 * (docs/porte-documentos-parte2.md): o cartão de número (stat-card do
 * Dashboard e dos indicadores), os selos da situação da meta, a linha de
 * evolução (sparkline), os formatos do PHP (format_number, os rótulos) e a
 * chave das consultas. As classes e os textos são os das views do PHP
 * (M/views/indicators/*, M/views/dashboard/index.php).
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Documentos } from '@unificar/shared';
import { CHAVE } from './chaves';
import { useSetorEmFoco } from './SeletorDeSetor';

export const MI = Documentos.MENSAGENS_INDICADORES;

/** Tudo o que depende dos indicadores e dos planos (invalidar recarrega lista, painel e telas). */
export const CHAVE_IND = [...CHAVE, 'indicadores'] as const;

/** format_number() do módulo: number_format((float) $n, $casas, ',', '.'). */
export function num(valor: string | number | null | undefined, casas = 2): string {
  return Documentos.formatarNumeroPhp(valor, casas);
}

/** number_format(abs($pct), 1, ',', '.'): a variação e o percentual das telas. */
export function pct1(valor: number): string {
  return Documentos.numberFormatPhp(valor, 1, ',', '.');
}

/** $type_labels[$tipo] ?? $tipo. */
export function rotuloPeriodicidade(p: string): string {
  return Documentos.ROTULOS_PERIODICIDADE[p] ?? p;
}

/** Faixas de cor do "% na meta" e da Conformidade: 80 / 50. */
export function corPorFaixa(pct: number): 'success' | 'warning' | 'danger' {
  return pct >= 80 ? 'success' : pct >= 50 ? 'warning' : 'danger';
}

/** O setor do topo como as telas do PHP o escrevem ("Todos os setores" sem foco). */
export function useRotuloDoSetor(): string {
  const { data } = useSetorEmFoco();
  return data && data.setorId > 0 ? (data.setorNome ?? '') : 'Todos os setores';
}

/**
 * O stat-card do style.css do módulo: ícone num quadrado translúcido da cor
 * do estado, o número e o rótulo em caixa alta. Com `para`, o cartão inteiro
 * é um link (kpi-link); sem, o mesmo cartão sem link (DP-30).
 */
export function CartaoNumero({
  icone,
  cor,
  valor,
  rotulo,
  para,
  ativo = false,
  corDoValor = true,
  extra,
  nomeDoLink,
}: {
  icone: string;
  cor: 'primary' | 'secondary' | 'success' | 'warning' | 'danger' | 'info';
  valor: ReactNode;
  rotulo: ReactNode;
  para?: string | null;
  ativo?: boolean;
  /** O número na cor do estado (text-<cor>). */
  corDoValor?: boolean;
  extra?: ReactNode;
  /** Nome acessível do link, quando o rótulo sozinho não diz para onde vai. */
  nomeDoLink?: string;
}) {
  const cartao = (
    <div className={`card stat-card shadow-sm h-100${ativo ? ' active' : ''}`}>
      <div className="card-body d-flex align-items-center">
        <div className={`stat-icon bg-${cor}-bg-opacity-10 text-${cor} me-3`}>
          <i className={`bi ${icone}`} aria-hidden="true" />
        </div>
        <div className="doc-cartao-texto">
          <div className={`stat-value${corDoValor ? ` text-${cor}` : ''}`}>{valor}</div>
          <div className="stat-label">{rotulo}</div>
          {extra}
        </div>
      </div>
    </div>
  );
  if (para)
    return (
      <Link
        className="kpi-link h-100"
        to={para}
        aria-current={ativo ? 'true' : undefined}
        aria-label={nomeDoLink}
      >
        {cartao}
      </Link>
    );
  return <div className="kpi-link h-100">{cartao}</div>;
}

const CLASSES_SITUACAO: Record<Documentos.SituacaoMeta, string> = {
  met: 'badge-valido',
  tolerance: 'badge-proximo',
  missed: 'badge-vencido',
};

/** $status_badge da visualização e da prévia do lançamento. */
export const SELO_SITUACAO: Record<Documentos.SituacaoMeta, string> = {
  met: '✓ Meta atingida',
  tolerance: '~ Na tolerância',
  missed: '✗ Fora da meta',
};

/** O símbolo da situação ("✓", "~", "✗"). */
export function simboloSituacao(s: Documentos.SituacaoMeta): string {
  return s === 'met' ? '✓' : s === 'tolerance' ? '~' : '✗';
}

/** Selo da situação da meta (badge-valido/proximo/vencido), com texto longo ou só o símbolo. */
export function SeloMeta({
  situacao,
  curto = false,
}: {
  situacao: Documentos.SituacaoMeta;
  curto?: boolean;
}) {
  return (
    <span
      className={`badge ${CLASSES_SITUACAO[situacao]} doc-selo-pequeno`}
      title={Documentos.ROTULOS_SITUACAO_META[situacao]}
    >
      {curto ? (
        <>
          <span aria-hidden="true">{simboloSituacao(situacao)}</span>
          <span className="visually-hidden">{Documentos.ROTULOS_SITUACAO_META[situacao]}</span>
        </>
      ) : (
        SELO_SITUACAO[situacao]
      )}
    </span>
  );
}

/** O ponto redondo da coluna "Status" da lista (badge bg-<estado> ind-status-dot). */
export function PontoSituacao({ situacao }: { situacao: Documentos.SituacaoMeta | null }) {
  if (!situacao)
    return (
      <span className="text-muted" title="Sem dados ou sem meta numérica">
        —<span className="visually-hidden"> Sem dados ou sem meta numérica</span>
      </span>
    );
  const cor = { met: 'success', tolerance: 'warning', missed: 'danger' }[situacao];
  const rotulo = Documentos.ROTULOS_SITUACAO_META[situacao];
  return (
    <span className={`badge bg-${cor} ind-status-dot`} title={rotulo}>
      <span aria-hidden="true">{simboloSituacao(situacao)}</span>
      <span className="visually-hidden">{rotulo}</span>
    </span>
  );
}

/**
 * A linha de evolução dos 12 últimos valores (.dash-spark da lista): no PHP
 * um Chart.js por linha; aqui um traço em SVG, com a mesma cor por estado
 * (verde na meta, vermelho fora, azul nos demais) — 500 linhas não criam 500
 * gráficos. Para o leitor de tela, os valores em texto.
 */
export function Sparkline({
  valores,
  situacao,
  casas,
}: {
  valores: number[];
  situacao: Documentos.SituacaoMeta | null;
  casas: number;
}) {
  if (valores.length === 0) return null;
  const largura = 100;
  const altura = 25;
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  const faixa = max - min || 1;
  const passo = valores.length > 1 ? largura / (valores.length - 1) : 0;
  const pontos = valores
    .map((v, i) => {
      const x = valores.length > 1 ? i * passo : largura / 2;
      const y = max === min ? altura / 2 : altura - 2 - ((v - min) / faixa) * (altura - 4);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
  const cor = situacao === 'met' ? 'text-success' : situacao === 'missed' ? 'text-danger' : 'text-primary';
  return (
    <>
      <svg
        className={`doc-sparkline ${cor}`}
        viewBox={`0 0 ${largura} ${altura}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        {valores.length === 1 ? (
          <circle cx={largura / 2} cy={altura / 2} r="1.5" fill="currentColor" />
        ) : (
          <polyline
            points={pontos}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        )}
      </svg>
      <span className="visually-hidden">Últimos valores: {valores.map((v) => num(v, casas)).join('; ')}</span>
    </>
  );
}

/** Seta da tendência da lista: verde para cima, vermelha para baixo, traço cinza (DI19). */
export function SetaTendencia({
  tendencia,
  recorte = null,
}: {
  tendencia: Documentos.Tendencia | null;
  /**
   * carga1-03: a lista cortou a série deste indicador nos `recorte`
   * lançamentos mais recentes (limiteDasSeries); a seta ganha um "*", que o
   * aviso acima da lista explica.
   */
  recorte?: number | null;
}) {
  if (!tendencia) return <>—</>;
  const icone = { up: 'bi-arrow-up-short', down: 'bi-arrow-down-short', stable: 'bi-dash' }[
    tendencia.direcao
  ];
  const cor = { up: 'success', down: 'danger', stable: 'secondary' }[tendencia.direcao];
  const rotulo = { up: 'Subindo', down: 'Descendo', stable: 'Estável' }[tendencia.direcao];
  const dica = `${pct1(Math.abs(tendencia.variacaoPct))}%`;
  const doRecorte = recorte !== null ? Documentos.MENSAGENS_INDICADORES.tendenciaRecortada(recorte) : null;
  return (
    <span title={doRecorte ? `${dica} (${doRecorte})` : dica}>
      <i className={`bi ${icone} text-${cor} doc-seta-tendencia`} aria-hidden="true" />
      {doRecorte && (
        <span aria-hidden="true" className="doc-tendencia-recortada">
          *
        </span>
      )}
      <span className="visually-hidden">
        {rotulo}, {dica}
        {doRecorte ? `, ${doRecorte}` : ''}
      </span>
    </span>
  );
}

/** Corta em caracteres, como o PHP faz em bytes (XI10: sem quebrar acento). */
export function cortar(texto: string, max: number): string {
  return Array.from(texto).slice(0, max).join('');
}
