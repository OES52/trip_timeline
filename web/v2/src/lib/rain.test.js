import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rainBands, rainEvents, rainWord, tempAt, tempShown } from './rain.js';

/** { 시: [mm, 확률, cm, 눈] } → 24칸 */
const day = (set, n = 24) => Array.from({ length: n }, (_, h) => set[h] || [0, 0, 0, 0]);
const brief = es => es.map(e => [e.m, e.title, e.detail, e.strip]);

test('rainWord: 1시간 강수량으로 다섯 단계', () => {
  assert.deepEqual([0.1, 0.9, 1, 2.9, 3, 14.9, 15, 29.9, 30].map(mm => rainWord('rain', mm)),
    ['보슬비', '보슬비', '약한 비', '약한 비', '보통 비', '보통 비', '강한 비', '강한 비', '매우 강한 비']);
  assert.deepEqual([0.1, 0.9, 1, 2.9, 3].map(cm => rainWord('snow', cm)), ['약한 눈', '약한 눈', '보통 눈', '보통 눈', '강한 눈']);
});

test('rainBands: 확률 30% 아래는 뺌, 확률을 모르면 양으로', () => {
  assert.deepEqual(rainBands(day({ 10: [2, 29, 0, 0] })), []);
  assert.deepEqual(rainBands(day({ 10: [2, 30, 0, 0] })), [{ from: 600, to: 660, kind: 'rain', level: 2, amount: 2, pop: 30 }]);
  assert.equal(rainBands(day({ 10: [2, null, 0, 0] })).length, 1);
  assert.deepEqual(rainBands(day({ 10: [0, null, 0, 0] })), []);
  assert.deepEqual(rainBands(null), []);
});

test('rainBands: 같은 세기로 이어지면 한 구간, 양과 확률은 가장 큰 값', () => {
  assert.deepEqual(rainBands(day({ 14: [1.2, 70, 0, 0], 15: [2.4, 80, 0, 0], 16: [4, 95, 0, 0] })), [
    { from: 840, to: 960, kind: 'rain', level: 2, amount: 2.4, pop: 80 },
    { from: 960, to: 1020, kind: 'rain', level: 3, amount: 4, pop: 95 },
  ]);
});

test('rainBands: 양쪽보다 약한 한 시간은 앞뒤에 붙임 (선이 너무 많아지지 않게)', () => {
  const b = rainBands(day({ 14: [1.2, 70, 0, 0], 15: [0.4, 60, 0, 0], 16: [1.5, 80, 0, 0] }));
  assert.deepEqual(b, [{ from: 840, to: 1020, kind: 'rain', level: 2, amount: 1.5, pop: 80 }]);
  // 두 시간 이상 약해지면 따로
  assert.equal(rainBands(day({ 14: [1.2, 70, 0, 0], 15: [0.4, 60, 0, 0], 16: [0.4, 60, 0, 0], 17: [1.5, 80, 0, 0] })).length, 3);
  // 안 오는 한 시간은 그대로 끊음
  assert.equal(rainBands(day({ 14: [1.2, 70, 0, 0], 16: [1.5, 80, 0, 0] })).length, 2);
});

test('rainEvents: 시작, 굵어짐, 약해짐, 그침', () => {
  const es = rainEvents(day({ 14: [1.2, 80, 0, 0], 16: [4, 95, 0, 0], 15: [1, 75, 0, 0], 17: [0.5, 50, 0, 0] }), 240);
  assert.deepEqual(brief(es), [
    [840, '비 시작', '약한 비 · 1시간 최대 1.2mm · 확률 80%', 2],
    [960, '비 굵어짐', '보통 비 · 1시간 최대 4mm · 확률 95%', 3],
    [1020, '비 약해짐', '보슬비 · 1시간 최대 0.5mm · 확률 50%', 1],
    [1080, '비 그침', '', 0],
  ]);
  assert.deepEqual(es.map(e => e.icon), ['rain', 'rain', 'rain', 'cloud']);
});

test('rainEvents: 일정 시작 전부터 오면 "비 오는 중", 이미 끝난 비는 뺌', () => {
  assert.deepEqual(brief(rainEvents(day({ 2: [1, 80, 0, 0], 3: [1, 80, 0, 0], 4: [1, 80, 0, 0] }), 240)), [
    [240, '비 오는 중', '약한 비 · 1시간 최대 1mm · 확률 80%', 2],
    [300, '비 그침', '', 0],
  ]);
  assert.deepEqual(rainEvents(day({ 2: [1, 80, 0, 0] }), 240), []);
  // 구간이 바뀐 뒤 시각부터 보면 바뀐 구간만
  assert.deepEqual(rainEvents(day({ 9: [1, 80, 0, 0], 10: [5, 90, 0, 0] }), 615).map(e => [e.m, e.title]), [[615, '비 오는 중'], [660, '비 그침']]);
});

test('rainEvents: 양이 거의 없으면 "올 수도 있음"', () => {
  assert.deepEqual(brief(rainEvents(day({ 9: [0, 45, 0, 0], 10: [0, 40, 0, 0] }), 0)), [
    [540, '비 올 수도 있음', '확률 45%', 1],
    [660, '비 예보 끝', '', 0],
  ]);
  assert.deepEqual(rainEvents(day({ 9: [0, 45, 0, 0], 10: [1, 80, 0, 0], 11: [0, 35, 0, 0] }), 0).map(e => e.title),
    ['비 올 수도 있음', '비 시작', '비 그칠 수도 있음', '비 그침']);
  assert.equal(rainEvents(day({ 9: [0, 45, 0, 0] }), 550)[0].title, '비 올 수도 있음');
});

test('rainEvents: 눈으로 바뀌고, 눈은 쌓이는 양으로', () => {
  const es = rainEvents(day({ 9: [1.4, 80, 0, 0], 10: [1.4, 80, 1, 1], 11: [5, 90, 3.5, 1] }), 0);
  assert.deepEqual(brief(es), [
    [540, '비 시작', '약한 비 · 1시간 최대 1.4mm · 확률 80%', 2],
    [600, '눈으로 바뀜', '보통 눈 · 1시간 최대 1cm · 확률 80%', 3],
    [660, '눈 많아짐', '강한 눈 · 1시간 최대 3.5cm · 확률 90%', 4],
    [720, '눈 그침', '', 0],
  ]);
  assert.equal(es[1].icon, 'snow');
});

test('rainEvents: 자정 넘어까지 오는 비, 확률을 모르는 시간', () => {
  assert.deepEqual(rainEvents(day({ 23: [1, 80, 0, 0], 24: [1, 80, 0, 0] }, 26), 0).map(e => e.m), [1380, 1500]);
  assert.equal(rainEvents(day({ 9: [1, null, 0, 0] }), 0)[0].detail, '약한 비 · 1시간 최대 1mm');
});

test('rainEvents: 예보가 없으면 빈 목록', () => {
  assert.deepEqual(rainEvents(undefined, 0), []);
  assert.deepEqual(rainEvents([null, null], 0), []);
});

test('rainEvents: 이미 지난 시간의 양은 "최대"에 안 넣고, 정각에 봐도 "오는 중"', () => {
  const h = day({ 8: [2.5, 100, 0, 0], 9: [2.4, 90, 0, 0], 10: [1.2, 80, 0, 0], 11: [1.1, 70, 0, 0] });
  assert.deepEqual(brief(rainEvents(h, 630)).slice(0, 1), [[630, '비 오는 중', '약한 비 · 1시간 최대 1.2mm · 확률 80%', 2]]);
  assert.deepEqual(brief(rainEvents(h, 600)).slice(0, 1), [[600, '비 오는 중', '약한 비 · 1시간 최대 1.2mm · 확률 80%', 2]]);
  assert.equal(rainEvents(h, 480)[0].title, '비 시작');
  assert.equal(rainEvents(day({ 8: [2, 90, 0, 0], 9: [0, 40, 0, 0] }), 540)[0].title, '비 그칠 수도 있음');
});

test('tempAt: 도착 시각에 가까운 정각의 기온·체감', () => {
  const h = Array.from({ length: 24 }, (_, i) => [0, 0, 0, 0, i, i - 5]);
  assert.deepEqual(tempAt(h, 13 * 60 + 20), { t: 13, feels: 8 });
  assert.deepEqual(tempAt(h, 15 * 60 + 45), { t: 16, feels: 11 });
  assert.deepEqual(tempAt(h, 23 * 60 + 50), { t: 23, feels: 18 });   // 24시 칸이 없으면 23시 값
  assert.deepEqual(tempAt([[0, 0, 0, 0, 8, null]], 0), { t: 8, feels: null });
  assert.equal(tempAt([[0, 0, 0, 0]], 0), null);   // 기온이 없던 때 저장한 값
  assert.equal(tempAt([null], 0), null);
  assert.equal(tempAt(undefined, 600), null);
  assert.equal(tempAt(h, null), null);
});

test('tempShown: 하루 첫 장소와, 마지막으로 보여준 체감에서 3도 이상 바뀐 장소만', () => {
  const t = (...feels) => tempShown(feels.map(f => (f == null ? null : { t: 9, feels: f })));
  assert.deepEqual(t(-4, -4, 5, 5, 7, 7, 6, 4), [true, false, true, false, false, false, false, false]);
  assert.deepEqual(t(5, 4, 3, 2, 1), [true, false, false, true, false]);   // 조금씩 식어도 쌓이면 보여 줌
  assert.deepEqual(t(null, 5, null, 9), [false, true, false, true]);        // 예보가 없는 곳은 건너뜀
  assert.deepEqual(tempShown([{ t: 8, feels: null }, { t: 5, feels: null }]), [true, true]);   // 체감이 없으면 기온으로
  assert.deepEqual(tempShown([]), []);
});
