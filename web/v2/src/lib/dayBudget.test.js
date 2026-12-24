import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView, dayBudget, etcKey, etcPoint, vk } from './trip.js';
import { moneySummary, receipt, spendByCategory } from './passport.js';

const D = '2026-12-30';
const raw = spend => ({
  dates: [D], rate: 10, weather: {}, walk: {}, places: [], overnight: [], segments: [],
  users: [], visitedBy: {}, arrivedBy: {},
  points: [
    { date: D, order: 1, place: '숙소', per: null, fare: null },
    { date: D, order: 2, place: '센소지', per: 6000, paid: true, fare: null },
    { date: D, order: 3, place: '점심', per: 10000, paid: false, fare: null },
  ],
  spend,
});

test('dayBudget: 기록 없으면 계획 그대로', () => {
  const b = dayBudget(buildView(raw({}), null), D);
  assert.deepEqual(b, { planYen: 1600, planWon: 16000, actualYen: 0, deltaYen: 0, effYen: 1600, effWon: 16000, paidWon: 6000, leftWon: 10000, has: false });
});

test('dayBudget: 덜 쓴 실제가 계획을 대신하고, 기타 지출은 더하고, 기록한 곳은 결제함', () => {
  const b = dayBudget(buildView(raw({ [D + '#3']: { amount: 300 }, [etcKey(D)]: { amount: 50 } }), null), D);
  assert.deepEqual(b, { planYen: 1600, planWon: 16000, actualYen: 350, deltaYen: -650, effYen: 950, effWon: 9500, paidWon: 9500, leftWon: 0, has: true });
});

test('dayBudget: 계획 없던 장소의 지출은 그대로 더함', () => {
  const b = dayBudget(buildView(raw({ [D + '#1']: { amount: 200 } }), null), D);
  assert.equal(b.deltaYen, 200);
  assert.equal(b.effWon, 18000);
});

test('dayBudget: 같은 예산 번호는 계획 한 번, 기록 하나면 그 계획을 실제 합으로 바꿈', () => {
  const r = raw({ [D + '#2']: { amount: 100 } });
  r.points[1].budgetId = 'B1'; r.points[2].budgetId = 'B1'; r.points[2].per = 6000;
  const b = dayBudget(buildView(r, null), D);
  assert.equal(b.planYen, 600);
  assert.equal(b.deltaYen, -500);
});

test('etcPoint: 키가 etcKey와 같음', () => {
  assert.equal(vk(etcPoint(D)), etcKey(D));
});

test('moneySummary: eff와 기타 지출 포함', () => {
  const m = moneySummary(buildView(raw({ [D + '#3']: { amount: 300 }, [etcKey(D)]: { amount: 50 } }), null));
  assert.equal(m.days[0].eff, 950);
  assert.equal(m.eff, 950);
  assert.equal(m.spent, 350);
  assert.equal(m.n, 2);
});

test('영수증과 종류별 합계에도 장소 없는 지출이 들어감 (하루 합계와 같은 돈)', () => {
  const v = buildView(raw({ [D + '#3']: { amount: 300 }, [etcKey(D)]: { amount: 810, memo: '편의점 ¥650 · 자판기 ¥160' } }), null);
  const r = receipt(v, D, { date: D, min: 800 }, 'A');
  assert.equal(r.spent, dayBudget(v, D).actualYen);
  const row = r.items[r.items.length - 1];
  assert.equal(row.key, etcKey(D));
  assert.equal(row.amount, 810);
  assert.equal(row.stamp, false);
  assert.equal(spendByCategory(v).total, 1110);
});

test('영수증: 장소 없는 지출이 없으면 줄을 안 넣음', () => {
  assert.equal(receipt(buildView(raw({}), null), D, { date: D, min: 800 }, 'A').items.length, 3);
});
