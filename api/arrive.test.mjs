import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULE, haversine, findStays } from './arrive.mjs';

/* ── 테스트 도우미: 도톤보리 근처 기준점에서 동쪽 x m, 북쪽 y m ── */
const BASE = { lat: 34.6687, lng: 135.5013 };
const at = (x, y) => ({ lat: BASE.lat + y / 111320, lng: BASE.lng + x / (111320 * Math.cos(BASE.lat * Math.PI / 180)) });
const T0 = Date.parse('2026-12-26T01:00:00Z');
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pt = (x, y, t, acc = 10) => Object.assign(at(x, y), { t, acc });
/** t부터 sec초 동안 5초마다, (x0,y0)에서 동쪽으로 v m/s */
const walk = (t, x0, y0, v, sec) => Array.from({ length: sec / 5 }, (_, i) => pt(x0 + v * i * 5, y0, t + i * 5000));
/** t부터 sec초 동안 5초마다, (x,y) 둘레 ±j m 안에서 떨림 */
const stand = (t, x, y, sec, j = 10) => Array.from({ length: sec / 5 }, (_, i) => pt(x + (rnd() * 2 - 1) * j, y + (rnd() * 2 - 1) * j, t + i * 5000));
const long = (stays, ms = RULE.NEXT_MS) => stays.filter(s => s.end - s.start >= ms);

test('걸어서 지나가면 3분 멈춤 없음', () => {
  const pts = walk(T0, 0, 0, 1.3, 300);
  assert.deepEqual(long(findStays(pts)), []);
});

test('4분 서 있으면 멈춤 하나, 시작은 서기 시작할 무렵', () => {
  const standT = T0 + 120000;
  const pts = walk(T0, -156, 0, 1.3, 120).concat(stand(standT, 0, 0, 240));
  const st = long(findStays(pts));
  assert.equal(st.length, 1);
  // 반경 안으로 걸어 들어온 점부터 도착으로 봄: 서기 45초 전 ~ 선 순간
  assert.ok(st[0].start >= standT - 45000 && st[0].start <= standT, '시작 ' + (st[0].start - standT) / 1000 + '초');
  assert.ok(haversine(st[0].lat, st[0].lng, at(0, 0).lat, at(0, 0).lng) < 15);
});

test('튀는 점 연달아 2개까지는 멈춤이 안 끊김', () => {
  const pts = stand(T0, 0, 0, 240);
  pts[20] = pt(120, 0, pts[20].t);
  pts[21] = pt(125, 0, pts[21].t);
  const st = long(findStays(pts));
  assert.equal(st.length, 1);
  assert.ok(st[0].end - st[0].start >= 230000);
});

test('정확도 60m 넘거나 없는 점은 버림', () => {
  const pts = stand(T0, 0, 0, 240).map((p, i) => Object.assign(p, { acc: i % 2 ? 100 : null }));
  assert.deepEqual(findStays(pts), []);
});

test('점 2개뿐이면 멈춤 아님', () => {
  assert.deepEqual(findStays([pt(0, 0, T0), pt(1, 1, T0 + 240000)]), []);
});
