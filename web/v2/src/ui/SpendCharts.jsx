// 소비 분석 인터랙티브 차트 (Chart.js 지연 로드 + tree-shaken): 누적 예산 추이 & 도시별 지출 비교
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { buildSpendSeries } from '../lib/spendStats.js';
import { YEN, WON } from '../lib/money.js';
import { theme } from '../lib/theme.js';
import { haptic } from '../lib/fx.js';
import { Icon } from './Icon.jsx';

let chartCtorPromise = null;
function loadChart() {
  if (!chartCtorPromise) {
    chartCtorPromise = import('chart.js').then(m => {
      m.Chart.register(
        m.LineController, m.BarController, m.CategoryScale, m.LinearScale,
        m.PointElement, m.LineElement, m.BarElement, m.Filler, m.Tooltip, m.Legend,
      );
      return m.Chart;
    });
  }
  return chartCtorPromise;
}

function fmtAxisYen(v) {
  const n = Number(v) || 0;
  if (n >= 10000) return '¥' + (n / 10000).toFixed(n % 10000 === 0 ? 0 : 1) + '만';
  if (n >= 1000) return '¥' + Math.round(n / 1000) + '천';
  return '¥' + n;
}

export function SpendCharts({ v }) {
  const [tab, setTab] = useState('pace'); // 'pace' | 'city'
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const th = theme.value;

  const series = useMemo(() => buildSpendSeries(v), [v]);
  const hasAny = series.totalActual > 0 || series.totalBudget > 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !hasAny) return undefined;
    const cs = getComputedStyle(document.documentElement);
    const ink = cs.getPropertyValue('--ink').trim() || '#1B2536';
    const ink2 = cs.getPropertyValue('--ink-2').trim() || '#5D6B7D';
    const hair = cs.getPropertyValue('--hair').trim() || 'rgba(27,37,54,0.12)';
    const car = cs.getPropertyValue('--mode-car').trim() || '#E2731B';
    const info = cs.getPropertyValue('--info').trim() || '#2B62D9';
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    const tipFmt = (label, val) => {
      const won = series.rate > 0 && val > 0 ? ' (' + WON(Math.round(val * series.rate)) + ')' : '';
      return label + ': ' + YEN(val) + won;
    };

    const config = tab === 'pace'
      ? {
          type: 'line',
          data: {
            labels: series.labels,
            datasets: [
              {
                label: '누적 지출 (교통 포함)',
                data: series.cumActual,
                borderColor: info,
                backgroundColor: info + '24',
                borderWidth: 2.5,
                pointRadius: 3.5,
                pointHoverRadius: 5,
                tension: 0.28,
                fill: true,
              },
              ...(series.totalBudget > 0 ? [{
                label: '누적 예산',
                data: series.cumBudget,
                borderColor: car,
                backgroundColor: 'transparent',
                borderWidth: 2,
                borderDash: [6, 4],
                pointRadius: 2.5,
                tension: 0.2,
                fill: false,
              }] : []),
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: reduced ? false : { duration: 360 },
            interaction: { mode: 'index', intersect: false },
            plugins: {
              legend: {
                position: 'bottom',
                labels: { color: ink2, boxWidth: 12, boxHeight: 8, padding: 12, font: { size: 12, weight: '600' } },
              },
              tooltip: {
                callbacks: {
                  title: items => (items[0] ? series.fullLabels[items[0].dataIndex] : ''),
                  label: ctx => tipFmt(ctx.dataset.label, ctx.parsed.y),
                },
              },
            },
            scales: {
              x: { grid: { display: false }, ticks: { color: ink2, font: { size: 12 } } },
              y: {
                beginAtZero: true,
                grid: { color: hair },
                ticks: { color: ink2, font: { size: 12 }, maxTicksLimit: 5, callback: fmtAxisYen },
              },
            },
          },
        }
      : {
          type: 'bar',
          data: {
            labels: series.byCity.map(c => c.city),
            datasets: [
              {
                label: '실제 지출',
                data: series.byCity.map(c => c.actual),
                backgroundColor: series.byCity.map(c => c.color),
                borderRadius: 6,
                maxBarThickness: 34,
              },
              ...(series.totalBudget > 0 ? [{
                label: '예산',
                data: series.byCity.map(c => c.budget),
                backgroundColor: ink + '26',
                borderColor: ink2,
                borderWidth: 1,
                borderRadius: 6,
                maxBarThickness: 34,
              }] : []),
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: reduced ? false : { duration: 360 },
            interaction: { mode: 'index', intersect: false },
            plugins: {
              legend: {
                position: 'bottom',
                labels: { color: ink2, boxWidth: 12, boxHeight: 8, padding: 12, font: { size: 12, weight: '600' } },
              },
              tooltip: {
                callbacks: {
                  label: ctx => tipFmt(ctx.dataset.label, ctx.parsed.y),
                },
              },
            },
            scales: {
              x: { grid: { display: false }, ticks: { color: ink, font: { size: 12, weight: '700' } } },
              y: {
                beginAtZero: true,
                grid: { color: hair },
                ticks: { color: ink2, font: { size: 12 }, maxTicksLimit: 5, callback: fmtAxisYen },
              },
            },
          },
        };

    let dead = false;
    loadChart().then(Chart => {
      if (dead || !canvasRef.current) return;
      const inst = new Chart(canvasRef.current, config);
      chartRef.current = inst;
    });
    return () => {
      dead = true;
      if (chartRef.current) { chartRef.current.destroy(); chartRef.current = null; }
    };
  }, [series, tab, th, hasAny]);

  if (!hasAny) return null;

  return (
    <section class="mchart" aria-label="소비 분석 그래프">
      <div class="mchart-head">
        <h2><Icon name="chart" />소비 그래프</h2>
        <div class="mchart-tabs" role="group" aria-label="그래프 종류">
          <button type="button" aria-pressed={tab === 'pace'} onClick={() => { haptic('tap'); setTab('pace'); }}>누적 추이</button>
          <button type="button" aria-pressed={tab === 'city'} onClick={() => { haptic('tap'); setTab('city'); }}>도시별</button>
        </div>
      </div>
      <div class="mchart-box">
        <canvas ref={canvasRef} />
      </div>
    </section>
  );
}
