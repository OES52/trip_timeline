import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './harness.mjs';

const g = loadGas(['SpendSummary.js']);
const D = '2026-12-30';
const plain = x => JSON.parse(JSON.stringify(x));
const rows = [
  { date: D, order: 1, budgetId: '', amount: null },
  { date: D, order: 2, budgetId: 'B2', amount: 600 },
  { date: D, order: 3, budgetId: 'B3', amount: 1000 },
];
const budget = { B2: { per: 6000, cur: '₩' }, B3: { per: 1000, cur: '¥' } };

test('planYenOf_: 엔 예산, 원 예산, 금액만, 없음', () => {
  assert.equal(g.planYenOf_(rows[2], budget, 10), 1000);
  assert.equal(g.planYenOf_(rows[1], budget, 10), 600);
  assert.equal(g.planYenOf_({ budgetId: '', amount: 700 }, budget, 10), 700);
  assert.equal(g.planYenOf_(rows[0], budget, 10), null);
});

test('spendBreakdown_: 덜 쓴 실제·기타·계획 없던 지출', () => {
  const r = g.spendBreakdown_(rows, budget, { [D + '#3']: { amount: 300 }, [D + '#기타']: { amount: 50 }, [D + '#1']: { amount: 200 } }, 10);
  assert.deepEqual(JSON.parse(JSON.stringify(r.byDate)), { [D]: { actual: 550, delta: -450 } });
  assert.equal(r.planByKey[D + '#3'], 1000);
  assert.equal(r.planByKey[D + '#기타'], 0);
  assert.equal(r.planByKey[D + '#1'], null);
});

test('spendBreakdown_: 같은 예산 번호 기록 둘이면 앞 키에만 계획', () => {
  const rs = [{ date: D, order: 2, budgetId: 'B1', amount: 600 }, { date: D, order: 3, budgetId: 'B1', amount: 600 }];
  const r = g.spendBreakdown_(rs, { B1: { per: 600, cur: '¥' } }, { [D + '#2']: { amount: 100 }, [D + '#3']: { amount: 200 } }, 10);
  assert.equal(r.planByKey[D + '#2'], 600);
  assert.equal(r.planByKey[D + '#3'], 0);
  assert.equal(r.byDate[D].delta, -300);
});

test('summaryLabelDate_', () => {
  const dates = ['2026-12-25', '2026-12-31', '2027-01-01'];
  assert.equal(g.summaryLabelDate_('12/25 (금)', dates), '2026-12-25');
  assert.equal(g.summaryLabelDate_('1/1 (금)', dates), '2027-01-01');
  assert.equal(g.summaryLabelDate_('여행 전', dates), null);
  assert.equal(g.summaryLabelDate_('합계', dates), null);
});

test('summaryRows_: 머리글·날짜·여행 전·합계·빈칸', () => {
  const out = g.summaryRows_(['날짜', '여행 전', '12/30 (수)', '합계', ''], { [D]: { actual: 550, delta: -450 } }, [D], 10);
  assert.deepEqual(JSON.parse(JSON.stringify(out)), [
    ['실제 지출 (엔)', '실제 반영 합계 (원화 환산)', '계획 대비 (원화 환산)'],
    [0, '=M2+R2', 0],
    [550, '=M3+R3', -4500],
    [550, '=M4+R4', -4500],
    ['', '', ''],
  ]);
});

test('spendBreakdown_: 친구 지출(키 뒤에 @이름)은 예산 계산에 안 들어감', () => {
  const rows = [{ date: 'd', order: 1, budgetId: '', amount: 1000 }];
  const mine = { 'd#1': { amount: 600 }, 'd#기타': { amount: 50 } };
  const all = Object.assign({ 'd#1@B': { amount: 9000 }, 'd#기타@B': { amount: 700 }, 'd#2@C': { amount: 80 } }, mine);
  assert.deepEqual(plain(g.spendBreakdown_(rows, {}, all, 8.4).byDate), plain(g.spendBreakdown_(rows, {}, mine, 8.4).byDate));
});
