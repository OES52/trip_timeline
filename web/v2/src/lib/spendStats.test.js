import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { buildSpendSeries } from './spendStats.js';

test('buildSpendSeries: 일별·누적 추이 및 도시별 지출/예산 집계', () => {
  const raw = {
    rate: 9.0,
    dates: ['2026-12-26', '2026-12-27', '2026-12-28'],
    places: [
      { key: 'P1', name: '난바', city: '오사카', type: '식당' },
      { key: 'P2', name: '도톤보리', city: '오사카', type: '관광지' },
      { key: 'P3', name: '기요미즈데라', city: '교토', type: '관광지' },
    ],
    points: [
      { date: '2026-12-26', order: 1, placeKey: 'P1', place: '난바', yen: 2000, fare: 300 },
      { date: '2026-12-27', order: 1, placeKey: 'P2', place: '도톤보리', yen: 3000, fare: 400 },
      { date: '2026-12-28', order: 1, placeKey: 'P3', place: '기요미즈데라', yen: 1500, fare: 500 },
    ],
    segments: [
      { date: '2026-12-26', fromOrder: 1, toOrder: 2, mode: '대중교통', minutes: 10 },
      { date: '2026-12-27', fromOrder: 1, toOrder: 2, mode: '대중교통', minutes: 10 },
      { date: '2026-12-28', fromOrder: 1, toOrder: 2, mode: '대중교통', minutes: 10 },
    ],
    overnight: [],
    users: [{ id: 'U1', from: '2026-12-26', to: '2026-12-28' }],
    visitedBy: {},
    arrivedBy: {},
    spend: {
      '2026-12-26#1': { amount: 2500 },
      '2026-12-28#1': { amount: 1200 },
    },
  };
  const v = buildView(raw, raw.users[0]);
  const s = buildSpendSeries(v);

  assert.equal(s.hasSpend, true);
  assert.deepEqual(s.labels, ['1일차', '2일차', '3일차']);
  assert.deepEqual(s.dayActual, [2800, 400, 1700]);
  assert.deepEqual(s.cumActual, [2800, 3200, 4900]);
  assert.deepEqual(s.dayBudget, [2300, 3400, 2000]);
  assert.deepEqual(s.cumBudget, [2300, 5700, 7700]);
  assert.equal(s.byCity.length, 2);
  assert.equal(s.byCity[0].city, '오사카');
  assert.equal(s.byCity[0].actual, 3200);
  assert.equal(s.byCity[0].budget, 5700);
  assert.equal(s.byCity[1].city, '교토');
  assert.equal(s.byCity[1].actual, 1700);
});
