/**
 * Gráfico das telas de indicadores e do Dashboard (docs/porte-documentos-
 * parte2.md, §3.2 e XI3). O PHP desenha com o Chart.js do CDN; aqui é o
 * mesmo Chart.js 4.4.1, empacotado no build e lido só quando uma tela com
 * gráfico abre (graficoChart.ts).
 *
 * - Cores pelos estados do tema (as variáveis --portal-* que a marca aplica):
 *   o mesmo PortalTheme do assets/core/app.js do PHP — na meta é o verde de
 *   "sucesso", fora da meta o vermelho de "perigo". Quando o tema muda (a
 *   marca reaplica as variáveis, ou a troca claro/escuro avisa com
 *   "portal:tema"), o gráfico é redesenhado com as cores novas.
 * - Leitor de tela: o <canvas> é uma imagem com nome, e ao lado vai a
 *   **tabela equivalente** com os mesmos números (visualmente oculta; o
 *   botão "Ver como tabela" a mostra a quem preferir ler). Rótulos e valores
 *   entram como dado do Chart.js, nunca como HTML montado com texto do
 *   usuário.
 * - Sem animação para quem pede menos movimento no sistema.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { Chart as ChartJs, ChartConfiguration } from 'chart.js';
import type * as ModuloDoGrafico from './graficoChart';

export interface Tema {
  primary: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  muted: string;
  texto: string;
  grade: string;
  fonte: string;
  /** Paleta categórica para séries sem significado de estado (as variáveis de um indicador). */
  paleta: string[];
}

function variavel(nome: string, padrao: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
  return v || padrao;
}

/** PortalTheme.get() do assets/core/app.js: as cores concretas do tema agora. */
export function lerTema(): Tema {
  const t = {
    primary: variavel('--portal-primary', '#0d5c8f'),
    accent: variavel('--portal-accent', '#0f9d8f'),
    success: variavel('--portal-success', '#198754'),
    warning: variavel('--portal-warning', '#ffc107'),
    danger: variavel('--portal-danger', '#dc3545'),
    info: variavel('--portal-info', '#0dcaf0'),
    muted: variavel('--portal-muted', '#6c757d'),
    texto: variavel('--portal-text', '#212529'),
    grade: variavel('--portal-border', 'rgba(0,0,0,.09)'),
    fonte: getComputedStyle(document.body).fontFamily,
  };
  return {
    ...t,
    paleta: [
      t.primary,
      t.accent,
      t.success,
      t.warning,
      t.danger,
      t.info,
      variavel('--portal-primary-light', '#6295b6'),
      t.muted,
    ],
  };
}

/** comAlfa() do view.php: a mesma cor, translúcida (faixas de tolerância, preenchimentos). */
export function comAlfa(cor: string, alfa: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(cor.trim());
  if (!m) return cor;
  let h = m[1]!;
  if (h.length === 3) h = h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]!;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${alfa})`;
}

export interface TabelaEquivalente {
  /** Legenda (caption) da tabela. */
  legenda: string;
  cabecalho: string[];
  linhas: string[][];
}

type Montar = (tema: Tema) => ChartConfiguration;

let carregamento: Promise<typeof ModuloDoGrafico> | null = null;
function carregarChart() {
  carregamento ??= import('./graficoChart').catch((e: unknown) => {
    carregamento = null; // uma falha de rede não fica guardada: a próxima tela tenta de novo
    throw e;
  });
  return carregamento;
}

/** Versão do tema: muda quando as cores calculadas mudam (não a cada reaplicação igual). */
function useVersaoDoTema(): number {
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let atual = JSON.stringify(lerTema());
    const conferir = () => {
      const novo = JSON.stringify(lerTema());
      if (novo !== atual) {
        atual = novo;
        setVersao((v) => v + 1);
      }
    };
    const observador = new MutationObserver(conferir);
    observador.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-bs-theme'],
    });
    // A troca claro/escuro do PHP avisa assim; o app usa o mesmo nome.
    const aoTema = () => setTimeout(conferir, 0);
    window.addEventListener('portal:tema', aoTema);
    return () => {
      observador.disconnect();
      window.removeEventListener('portal:tema', aoTema);
    };
  }, []);
  return versao;
}

export function Grafico({
  rotulo,
  altura,
  montar,
  tabela,
  versao = '',
}: {
  /** Nome acessível do gráfico (o canvas é uma imagem). */
  rotulo: string;
  altura: 'alto' | 'medio' | 'baixo';
  montar: Montar;
  tabela: TabelaEquivalente;
  /** Muda quando o gráfico muda sem a tabela mudar (ex.: o tipo de série). */
  versao?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const grafico = useRef<ChartJs | null>(null);
  const montarAtual = useRef(montar);
  const [falhou, setFalhou] = useState(false);
  const [verTabela, setVerTabela] = useState(false);
  const idTabela = useId();
  const versaoDoTema = useVersaoDoTema();
  const chave = `${versao}|${JSON.stringify(tabela)}`;

  useEffect(() => {
    montarAtual.current = montar;
  });

  useEffect(() => {
    let vivo = true;
    void carregarChart()
      .then(({ Chart }) => {
        if (!vivo || !canvas.current) return;
        const tema = lerTema();
        // applyChartDefaults do PortalTheme: rótulos, grade e fonte do tema.
        Chart.defaults.color = tema.muted;
        Chart.defaults.borderColor = tema.grade;
        Chart.defaults.font.family = tema.fonte;
        const config = montarAtual.current(tema);
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          config.options = { ...config.options, animation: false };
        }
        // Dois gráficos no mesmo <canvas> quebram o Chart.js: o anterior sai antes.
        grafico.current?.destroy();
        grafico.current = new Chart(canvas.current, config);
        setFalhou(false);
      })
      .catch(() => {
        if (vivo) setFalhou(true);
      });
    return () => {
      vivo = false;
    };
  }, [chave, versaoDoTema]);

  useEffect(
    () => () => {
      grafico.current?.destroy();
      grafico.current = null;
    },
    [],
  );

  const tabelaVisivel = verTabela || falhou;
  return (
    <div className="doc-grafico-caixa">
      {falhou ? (
        <p className="text-muted small mb-2" role="status">
          Não foi possível carregar o gráfico. Os números estão na tabela abaixo.
        </p>
      ) : (
        <div className={`doc-grafico doc-grafico-${altura}`}>
          <canvas ref={canvas} role="img" aria-label={rotulo} aria-describedby={idTabela} />
        </div>
      )}
      {!falhou && (
        <button
          type="button"
          className="btn btn-link btn-sm p-0 mt-1 doc-grafico-alternar"
          aria-expanded={verTabela}
          aria-controls={idTabela}
          onClick={() => setVerTabela((v) => !v)}
        >
          {verTabela ? 'Ocultar tabela' : 'Ver como tabela'}
        </button>
      )}
      <div id={idTabela} className={tabelaVisivel ? 'table-responsive mt-2' : 'visually-hidden'}>
        <table className="table table-sm mb-0 doc-grafico-tabela">
          <caption className={tabelaVisivel ? 'caption-top small' : undefined}>{tabela.legenda}</caption>
          <thead>
            <tr>
              {tabela.cabecalho.map((c, i) => (
                <th key={i} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tabela.linhas.map((l, i) => (
              <tr key={i}>
                {l.map((c, j) =>
                  j === 0 ? (
                    <th key={j} scope="row" className="fw-normal">
                      {c}
                    </th>
                  ) : (
                    <td key={j}>{c}</td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
