import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './harness.mjs';

const g = loadGas(['Reorder.js', 'Extras.js']);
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

test('cleanEditValue_: 기본값과 범위 검사', () => {
  assert.deepEqual(J(g.cleanEditValue_({})), { stay: 60, mode: '대중교통', amount: null, activity: '' });
  assert.deepEqual(J(g.cleanEditValue_({ stay: 0, mode: '도보', amount: '3000', activity: '  간식 ' })), { stay: 0, mode: '도보', amount: 3000, activity: '간식' });
  assert.throws(() => g.cleanEditValue_({ stay: 601 }), /체류는 0~600분/);
  assert.throws(() => g.cleanEditValue_({ stay: 1.5 }), /체류는 0~600분/);
  assert.throws(() => g.cleanEditValue_({ mode: '비행기' }), /이동수단/);
  assert.throws(() => g.cleanEditValue_({ amount: 0 }), /금액은 1~1,000,000엔/);
  assert.throws(() => g.cleanEditValue_({ amount: 1000001 }), /금액은 1~1,000,000엔/);
});

test('dateProblem_: 지난 날짜·여행 아닌 날짜', () => {
  const days = ['2026-12-25', '2026-12-26', '2026-12-27'];
  assert.equal(g.dateProblem_('2026-12-26', days, '2026-12-26'), '');
  assert.equal(g.dateProblem_('2026-12-25', days, '2026-12-26'), '지난 날짜는 바꿀 수 없음');
  assert.equal(g.dateProblem_('2026-12-28', days, '2026-12-26'), '여행 날짜가 아님');
  assert.equal(g.dateProblem_('엉뚱', days, '2026-12-26'), '여행 날짜가 아님');
});

test('unskipAfter_: 되돌릴 자리 = 원래 번호보다 작은 것 중 가장 큰 번호, 없으면 첫 장소', () => {
  assert.equal(g.unskipAfter_(L(1, 2, 4), 3), 2);
  assert.equal(g.unskipAfter_(L(2, 4), 1), 2);
  assert.equal(g.unskipAfter_([], 3), null);
});

test('writeRecordKeys_: 장소 순서를 바꾸면 친구 지출(키 뒤에 @이름)도 같이 따라가고, 지운 장소 것은 지움', () => {
  const rows = [
    ['d#2', 'd', 2, '라멘', 500, '', ''],
    ['d#2@B', 'd', '', '라멘', 900, '', ''],
    ['d#3@B', 'd', '', '카페', 400, '', ''],
    ['d#기타@B', 'd', '', '편의점·간식', 160, '', ''],
  ];
  let wrote = null; const deleted = [];
  const sh = { getRange: () => ({ setValues: v => { wrote = v; } }), deleteRow: r => deleted.push(r) };
  const remap = { 'd#2': 'e#5', 'd#3': null };
  g.writeRecordKeys_(sh, null, [], { spend: rows, props: {} }, remap, k => Object.prototype.hasOwnProperty.call(remap, k));
  assert.deepEqual(wrote.map(r => r[0]), ['e#5', 'e#5@B', 'd#3@B', 'd#기타@B']);
  assert.deepEqual(wrote.map(r => r[1]), ['e', 'e', 'd', 'd']);
  assert.deepEqual(wrote.map(r => r[2]), [5, 5, '', '']);
  assert.deepEqual(deleted, [4]);
});

test('moveBookings_: 장소 번호가 밀리면 예약 시트 날짜·순서도 따라가고, 되돌릴 수 있음', () => {
  const cells = { '11,1': '2026-12-25', '11,2': 6, '12,1': '2026-12-26', '12,2': 6, '13,1': '2026-12-26~12-27', '13,2': '' };
  const sh = { getRange: (r, c) => ({ getValue: () => cells[r + ',' + c], setValue: v => { cells[r + ',' + c] = v; } }) };
  const list = [
    { key: 'R11', dates: ['2026-12-25'], order: 6 },
    { key: 'R12', dates: ['2026-12-26'], order: 6 },                 // 다른 날 같은 번호
    { key: 'R13', dates: ['2026-12-26', '2026-12-27'], order: null }, // 종일 패스
  ];
  const undo = g.moveBookings_(sh, list, { '2026-12-25#6': '2026-12-25#7', '2026-12-25#7': '2026-12-25#8' });
  assert.deepEqual([cells['11,1'], cells['11,2'], cells['12,2'], cells['13,2']], ['2026-12-25', 7, 6, '']);
  g.moveBookings_(sh, [{ key: 'R12', dates: ['2026-12-26'], order: 6 }], { '2026-12-26#6': '2026-12-27#3' });   // 다른 날로
  assert.deepEqual([cells['12,1'], cells['12,2']], ['2026-12-27', 3]);
  g.moveBookings_(sh, [{ key: 'R11', dates: ['2026-12-25'], order: 7 }], { '2026-12-25#7': null });              // 지운 장소는 그대로
  assert.equal(cells['11,2'], 7);
  g.restoreBookings_(sh, undo);
  assert.deepEqual([cells['11,1'], cells['11,2']], ['2026-12-25', 6]);
});
