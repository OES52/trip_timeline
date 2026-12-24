import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownSpendKey, patchSpend } from './spend.mjs';

const users = [{ id: 'A', canEdit: true }, { id: 'B', canEdit: false }, { id: 'C', canEdit: false }];

test('ownSpendKey: 일정을 고치는 사람은 원래 칸, 나머지는 이름을 붙인 자기 칸', () => {
  assert.equal(ownSpendKey(users, 'A', 'd#3'), 'd#3');
  assert.equal(ownSpendKey(users, 'B', 'd#3'), 'd#3@B');
  assert.equal(ownSpendKey(users, 'B', 'd#기타'), 'd#기타@B');
});

test('ownSpendKey: 남의 칸을 적어 보내도 자기 칸으로만', () => {
  assert.equal(ownSpendKey(users, 'B', 'd#3@C'), 'd#3@B');
  assert.equal(ownSpendKey(users, 'A', 'd#3@B'), 'd#3');
});

test('ownSpendKey: 일정을 고치는 사람이 없는 설정이면 예전처럼 한 칸을 같이 씀', () => {
  assert.equal(ownSpendKey([{ id: 'B', canEdit: false }], 'B', 'd#3'), 'd#3');
});

test('patchSpend: 방금 쓴 줄만 바꿈 (둘이 동시에 적어서 답이 뒤바뀌어 와도 남의 기록이 안 사라짐)', () => {
  const now = { 'd#1': { amount: 500 }, 'd#기타@B': { amount: 160 } };
  assert.deepEqual(patchSpend(now, 'd#1', { 'd#1': { amount: 700 } }), { 'd#1': { amount: 700 }, 'd#기타@B': { amount: 160 } });
  assert.deepEqual(patchSpend(now, 'd#1', {}), { 'd#기타@B': { amount: 160 } });   // 지움
  assert.deepEqual(patchSpend(undefined, 'd#1', { 'd#1': { amount: 1 } }), { 'd#1': { amount: 1 } });
});
