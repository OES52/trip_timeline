import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { reorderLimits, upTarget, downTarget, moveDays, hasMapUrl, placeChoices, pendingBlocks, renumbers } from './reorder.js';

const A = '2026-12-30', B = '2026-12-31';
const v = buildView({
  dates: [A, B], rate: 8.51, weather: {}, walk: {}, overnight: [], segments: [], users: [], visitedBy: {}, arrivedBy: {}, spend: {},
  places: [
    { key: 'P1', name: '숙소', type: '숙소' }, { key: 'P2', name: '센소지', type: '관광지' },
    { key: 'P3', name: '니시키 시장', alias: '', ja: '錦市場', type: '관광지' }, { key: 'P4', name: '니시키 스시', type: '식당' },
  ],
  points: [1, 2, 3, 4].map(o => ({ date: A, order: o, place: 'x' + o, placeKey: o === 1 ? 'P1' : o === 2 ? 'P2' : o === 3 ? 'P4' : '' }))
    .concat([{ date: B, order: 1, place: 'y1' }]),
}, null);
const P = o => v.points.find(p => p.date === A && p.order === o);

test('reorderLimits: 첫 장소는 못 옮김, 두 번째는 위로 못 감, 마지막은 아래로 못 감, 지난 날은 전부 막음', () => {
  assert.deepEqual(reorderLimits(v, P(1), A), { up: false, down: false, move: false, addAfter: true });
  assert.deepEqual(reorderLimits(v, P(2), A), { up: false, down: true, move: true, addAfter: true });
  assert.deepEqual(reorderLimits(v, P(4), A), { up: true, down: false, move: true, addAfter: true });
  assert.deepEqual(reorderLimits(v, P(3), B), { up: false, down: false, move: false, addAfter: false });
});

test('upTarget·downTarget·moveDays', () => {
  assert.deepEqual(upTarget(v, P(3)), { date: A, after: 1 });
  assert.deepEqual(downTarget(v, P(2)), { date: A, after: 3 });
  assert.deepEqual(moveDays(v, P(2), A), [B]);
});

test('hasMapUrl', () => {
  assert.equal(hasMapUrl('니시키 https://maps.app.goo.gl/x'), true);
  assert.equal(hasMapUrl('https://www.google.com/maps/place/x'), true);
  assert.equal(hasMapUrl('https://example.com'), false);
  assert.equal(hasMapUrl('니시키 시장'), false);
});

test('placeChoices: 일본어 이름도 찾고, 일정에 안 쓴 곳 먼저', () => {
  assert.deepEqual(placeChoices(v, '니시키').map(x => x.key), ['P3', 'P4']);
  assert.deepEqual(placeChoices(v, '錦').map(x => x.key), ['P3']);
  assert.deepEqual(placeChoices(v, ''), []);
});

test('pendingBlocks: 안 보낸 기록 있으면 막음', () => {
  assert.equal(pendingBlocks([]), false);
  assert.equal(pendingBlocks([{ kind: 'spend' }]), true);
});

test('renumbers: 번호가 바뀌는 조정(건너뛰기·되돌리기·추가 되돌리기 포함)은 안 보낸 기록을 먼저 보내야 함', () => {
  ['add', 'move', 'remove', 'skip', 'unskip'].forEach(op => assert.equal(renumbers(op), true, op));
  ['stay', 'taxi'].forEach(op => assert.equal(renumbers(op), false, op));
});
