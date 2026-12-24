/**
 * O Chart.js do app (docs/porte-documentos-parte2.md, XI3): empacotado no
 * build — o PHP o carrega do CDN, que a CSP do app barra — e com só os
 * controladores que as telas usam (linha, barra, rosca), para o pedaço que
 * o navegador baixa ser pequeno. Lido sob demanda pelo componente Grafico.
 */
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
);

export { Chart };
