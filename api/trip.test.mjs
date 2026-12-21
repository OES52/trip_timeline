import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toMin, dayStart, dayDelay, editDates } from './trip.mjs';

test('toMin: 자정 넘김 포함', () => {
  assert.equal(toMin('25:10'), 1510);
  assert.equal(toMin(''), null);
});

test('dayStart: 여행 시간대 0시', () => {
  assert.equal(dayStart('2026-12-25', 540), Date.parse('2026-12-24T15:00:00Z'));
});

test('dayDelay: 마지막 기록 기준', () => {
  const pts = [{ date: 'd', order: 1, arrive: '10:00', depart: '10:30' }, { date: 'd', order: 2, arrive: '11:00' }];
  assert.deepEqual(dayDelay(pts, { 'd#1': '10:00~10:45' }, 'd'), { order: 1, delay: 15 });
  assert.deepEqual(dayDelay(pts, { 'd#1': '10:05' }, 'd'), { order: 1, delay: 5 });
  assert.equal(dayDelay(pts, {}, 'd'), null);
});

test('editDates: 순서 바꾸는 op만 날짜를 돌려줌', () => {
  assert.deepEqual(editDates(['2026-12-30#3', 'move', { date: '2026-12-31', after: 2 }, 'OES', '']), ['2026-12-30', '2026-12-31']);
  assert.deepEqual(editDates(['2026-12-30#3', 'add', { place: { key: 'P1' } }, 'OES', '']), ['2026-12-30']);
  assert.deepEqual(editDates(['2026-12-30#3', 'stay', 15, 'OES', '']), []);
});
