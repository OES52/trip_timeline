import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mySpend } from './mySpend.js';
import { buildView, dayBudget } from './trip.js';
import { overlayOf } from './ops.js';
import { ownSpendKey } from '../../../../api/spend.mjs';

const users = [{ id: 'A', from: 'd', to: 'd', canEdit: true, canStamp: true }, { id: 'B', from: 'd', to: 'd', canStamp: true }, { id: 'Guest', from: 'd', to: 'd' }];
const spend = { 'd#1': { amount: 500 }, 'd#1@B': { amount: 900 }, 'd#기타@B': { amount: 160 } };

test('mySpend: 자기 것만, 이름을 뗀 키로', () => {
  assert.deepEqual(mySpend(spend, users, 'A'), { 'd#1': { amount: 500 } });
  assert.deepEqual(mySpend(spend, users, 'B'), { 'd#1': { amount: 900 }, 'd#기타': { amount: 160 } });
  assert.deepEqual(mySpend(spend, users, 'Guest'), {});
  assert.deepEqual(mySpend(spend, users, ''), {});
  assert.deepEqual(mySpend(undefined, users, 'A'), {});
});

test('mySpend: 일정을 고치는 사람이 없는 설정이면 예전처럼 모두 같은 것을 봄', () => {
  assert.deepEqual(mySpend({ 'd#1': { amount: 500 } }, [{ id: 'B' }], 'B'), { 'd#1': { amount: 500 } });
});

test('서버가 정한 칸에 저장하면 앱에서 그 사람에게만 그 칸으로 보임', () => {
  for (const u of ['A', 'B']) {
    const saved = { [ownSpendKey(users, u, 'd#7')]: { amount: 1 } };
    for (const w of ['A', 'B']) assert.deepEqual(Object.keys(mySpend(saved, users, w)), w === u ? ['d#7'] : []);
  }
});

test('하루 예산: 같은 장소에 둘이 적어도 각자 자기 돈으로 계산', () => {
  const raw = { dates: ['d'], rate: 10, weather: {}, walk: {}, places: [], overnight: [], segments: [], users, visitedBy: {}, arrivedBy: {}, spend,
    points: [{ date: 'd', order: 1, place: '점심', per: 10000 }] };
  assert.equal(dayBudget(buildView(raw, users[0]), 'd').actualYen, 500);
  assert.equal(dayBudget(buildView(raw, users[1]), 'd').actualYen, 1060);
  const g = dayBudget(buildView(raw, users[2]), 'd');
  assert.equal(g.has, false);
  assert.equal(g.planYen, 1000);   // 계획은 누구에게나 같음
});

test('아직 안 보낸 지출도 적은 사람에게만 겹침', () => {
  const ops = [{ id: '1', kind: 'spend', user: 'B', key: 'd#1', value: { amount: 700, memo: '' } }];
  assert.deepEqual(overlayOf(ops, 'A').spend, {});
  assert.deepEqual(overlayOf(ops, 'B').spend, { 'd#1': { amount: 700, memo: '' } });
});
