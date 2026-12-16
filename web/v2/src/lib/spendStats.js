// 소비 분석 차트용 시계열·도시별 집계 (순수 로직)
import { moneySummary } from './passport.js';
import { dayCity } from './trip.js';
import { dayLabel } from './time.js';

/**
 * 일별 지출·예산, 누적 추이, 도시별 지출 집계
 * @param v buildView() 결과
 */
export function buildSpendSeries(v) {
  const m = moneySummary(v);
  const labels = [];
  const fullLabels = [];
  const dayActual = [];
  const dayBudget = [];
  const cumActual = [];
  const cumBudget = [];
  const cityMap = new Map();

  let accA = 0;
  let accB = 0;

  m.days.forEach((d, idx) => {
    const c = dayCity(v, d.date);
    const actual = Math.round(d.spent + d.fare);
    const budget = Math.round(d.plan + d.fare);
    accA += actual;
    accB += budget;

    labels.push((idx + 1) + '일차');
    fullLabels.push((idx + 1) + '일차 · ' + dayLabel(d.date) + (c.name ? ' (' + c.name + ')' : ''));
    dayActual.push(actual);
    dayBudget.push(budget);
    cumActual.push(accA);
    cumBudget.push(accB);

    const cname = c.name || '기타';
    const entry = cityMap.get(cname) || { city: cname, color: c.color || '#5D6B7D', actual: 0, budget: 0, days: 0 };
    entry.actual += actual;
    entry.budget += budget;
    entry.days += 1;
    cityMap.set(cname, entry);
  });

  return {
    labels,
    fullLabels,
    dayActual,
    dayBudget,
    cumActual,
    cumBudget,
    byCity: Array.from(cityMap.values()),
    hasSpend: m.spent > 0,
    totalActual: accA,
    totalBudget: accB,
    rate: Number(v.rate) || 0,
  };
}
