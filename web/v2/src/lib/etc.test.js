import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etcItems, addEtc, removeEtc } from './etc.js';

test('addEtc: 하루에 여러 번 더해도 앞 것이 안 지워지고 합계가 맞음', () => {
  let r = addEtc(null, '편의점', '', 650);
  r = addEtc(r, '자판기', '', 160);
  r = addEtc(r, '편의점', '로손 푸딩', 1298);
  assert.deepEqual(r, { amount: 2108, memo: '편의점 ¥650 · 자판기 ¥160 · 편의점 로손 푸딩 ¥1,298' });
  assert.deepEqual(etcItems(r), [
    { label: '편의점', yen: 650 }, { label: '자판기', yen: 160 }, { label: '편의점 로손 푸딩', yen: 1298 },
  ]);
});

test('etcItems: 없으면 빈 목록, 예전처럼 금액과 메모만 있으면 하나로', () => {
  assert.deepEqual(etcItems(null), []);
  assert.deepEqual(etcItems({ amount: 500, memo: '' }), [{ label: '기타', yen: 500 }]);
  assert.deepEqual(etcItems({ amount: 500, memo: '물이랑 빵' }), [{ label: '물이랑 빵', yen: 500 }]);
});

test('etcItems: 시트에서 금액만 고쳐서 합이 안 맞으면 시트 금액을 믿음', () => {
  const list = etcItems({ amount: 900, memo: '편의점 ¥650 · 자판기 ¥160' });
  assert.equal(list.reduce((a, x) => a + x.yen, 0), 900);
  assert.equal(list.length, 1);
});

test('addEtc: 메모에 구분 글자를 넣어도 목록이 안 깨짐', () => {
  const r = addEtc(addEtc(null, '편의점', '물 · 빵 ¥100', 300), '간식', '', 200);
  assert.deepEqual(etcItems(r), [{ label: '편의점 물 빵 100', yen: 300 }, { label: '간식', yen: 200 }]);
});

test('removeEtc: 하나만 빼고, 마지막 하나를 빼면 기록을 지움(null)', () => {
  const r = addEtc(addEtc(null, '편의점', '', 650), '자판기', '', 160);
  assert.deepEqual(removeEtc(r, 0), { amount: 160, memo: '자판기 ¥160' });
  assert.equal(removeEtc(removeEtc(r, 0), 0), null);
});
