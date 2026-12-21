import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './harness.mjs';
import { buildView, dayBudget } from '../../web/v2/src/lib/trip.js';

test('같은 예시면 앱 dayBudget과 시트 spendBreakdown_의 실제·델타(엔)가 같음', () => {
  const g = loadGas(['SpendSummary.js']);
  const D = '2026-12-30', rate = 8.51;
  const spend = { [D + '#2']: { amount: 300 }, [D + '#4']: { amount: 900 }, [D + '#기타']: { amount: 120 } };
  // 시트 쪽 행·예산과 앱 쪽 점(per·perCur·perOrig·yen)을 같은 값으로 만듦: 엔 예산, 원 예산, 금액만, 계획 없음
  const sheetRows = [
    { date: D, order: 1, budgetId: '', amount: null },
    { date: D, order: 2, budgetId: 'B1', amount: 500 },
    { date: D, order: 3, budgetId: 'B2', amount: 1000 },
    { date: D, order: 4, budgetId: '', amount: 700 },
  ];
  const budget = { B1: { per: 500, cur: '¥' }, B2: { per: 8510, cur: '₩' } };
  const points = [
    { date: D, order: 1, place: 'a' },
    { date: D, order: 2, place: 'b', budgetId: 'B1', yen: 500, per: 500 * rate, perCur: '¥', perOrig: 500 },
    { date: D, order: 3, place: 'c', budgetId: 'B2', yen: 1000, per: 8510, perCur: '₩', perOrig: 8510 },
    { date: D, order: 4, place: 'd', yen: 700 },
  ];
  const v = buildView({ dates: [D], rate, weather: {}, walk: {}, places: [], overnight: [], segments: [], users: [], visitedBy: {}, arrivedBy: {}, points, spend }, null);
  const app = dayBudget(v, D);
  const sheet = g.spendBreakdown_(sheetRows, budget, spend, rate).byDate[D];
  assert.equal(sheet.actual, app.actualYen);
  assert.equal(sheet.delta, app.deltaYen);
});
