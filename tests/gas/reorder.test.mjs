import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './harness.mjs';

const g = loadGas(['Reorder.js']);
const J = x => JSON.parse(JSON.stringify(x));
const L = (...orders) => orders.map(o => ({ id: 'r' + o, order: o }));

test('layoutInsert_: 뒤 번호만 하나씩 밀림', () => {
  assert.deepEqual(J(g.layoutInsert_(L(1, 2, 3), 1, { id: 'new' })).map(x => x.id + ':' + x.order), ['r1:1', 'new:2', 'r2:3', 'r3:4']);
});

test('layoutInsert_: 건너뛴 빈칸(1,2,4)이 있어도 앞쪽 번호는 그대로', () => {
  assert.deepEqual(J(g.layoutInsert_(L(1, 2, 4), 2, { id: 'new' })).map(x => x.id + ':' + x.order), ['r1:1', 'r2:2', 'new:3', 'r4:4']);
});

test('layoutInsert_: 없는 자리면 오류', () => {
  assert.throws(() => g.layoutInsert_(L(1, 2), 9, { id: 'new' }), /끼워 넣을 자리를 못 찾음/);
});

test('layoutMove_: 같은 날 아래로, 첫 장소는 못 옮김', () => {
  const day = L(1, 2, 3, 4);
  const r = J(g.layoutMove_(day, day, 'r2', 3));
  assert.deepEqual(r.to.map(x => x.id + ':' + x.order), ['r1:1', 'r3:2', 'r2:3', 'r4:4']);
  assert.throws(() => g.layoutMove_(day, day, 'r1', 3), /그날 첫 장소는 못 옮김/);
});

test('layoutMove_ + keyRemap_ + remapObject_: 지출 있는 장소를 다른 날로 옮기면 기록이 따라감', () => {
  const d1 = L(1, 2, 3), d2 = [{ id: 'b1', order: 1 }, { id: 'b2', order: 2 }];
  const r = g.layoutMove_(d1, d2, 'r2', 1);
  const tag = (list, date) => J(list).map(x => ({ ...x, date }));
  const remap = J(g.keyRemap_(tag(d1, 'A').concat(tag(d2, 'B')), tag(r.from, 'A').concat(tag(r.to, 'B'))));
  assert.deepEqual(remap, { 'A#2': 'B#2', 'A#3': 'A#2', 'B#2': 'B#3' });
  assert.deepEqual(J(g.remapObject_({ 'A#2': 'x', 'A#3': 'y', 'B#2': 'z', 'A#기타': 'e', 'B#1': 'k' }, remap)),
    { 'B#2': 'x', 'A#2': 'y', 'B#3': 'z', 'A#기타': 'e', 'B#1': 'k' });
});

test('remapObject_: null이면 지우고, 서로 바꿔도 안 잃음', () => {
  assert.deepEqual(J(g.remapObject_({ 'A#2': 1, 'A#3': 2 }, { 'A#2': 'A#3', 'A#3': 'A#2' })), { 'A#3': 1, 'A#2': 2 });
  assert.deepEqual(J(g.remapObject_({ 'A#2': 1 }, { 'A#2': null })), {});
});

test('layoutRemove_ · parseKey_ · parkKey_', () => {
  assert.deepEqual(J(g.layoutRemove_(L(1, 2, 3), 'r2')).map(x => x.id + ':' + x.order), ['r1:1', 'r3:2']);
  assert.deepEqual(J(g.parseKey_('2026-12-30#3')), { date: '2026-12-30', order: 3 });
  assert.equal(g.parkKey_('2026-12-30#3'), '2026-12-30#3#건너뜀');
});

test('parsePlaceInput_: 구글 지도 공유 글 여러 모양', () => {
  const u = 'https://maps.app.goo.gl/AbC123';
  assert.deepEqual(J(g.parsePlaceInput_('니시키 시장\n' + u)), { url: u, name: '니시키 시장' });
  assert.deepEqual(J(g.parsePlaceInput_(u)), { url: u, name: '' });
  assert.deepEqual(J(g.parsePlaceInput_('Ichiran Shibuya\n〒150-0041 Tokyo, Shibuya City\n' + u)), { url: u, name: 'Ichiran Shibuya' });
  assert.deepEqual(J(g.parsePlaceInput_('Ichiran ' + u)), { url: u, name: 'Ichiran' });
  assert.deepEqual(J(g.parsePlaceInput_('  라멘 쿠루무  ')), { url: '', name: '라멘 쿠루무' });
  assert.deepEqual(J(g.parsePlaceInput_('   ')), { url: '', name: '' });
});
