import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULE, haversine, findStays, pickArrivals, fetchPoints, createAutoArrive, toggleState, DEFAULT_STATE } from './arrive.mjs';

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

/* ── 도착 장소 고르기 ── */
// 순서 숙소(일정 시작) → A → B → C. C는 A·B 사이 길가 (걸어가다 지나침)
const H = at(-800, 0), A = at(0, 0), B = at(300, 0), C = at(150, 0), D = at(600, 0);
const jst = (date, hm) => Date.parse(date + 'T' + hm + ':00+09:00');
const dayData = (arrived, extra = {}) => Object.assign({
  tzOffsetMin: 540,
  dates: ['2026-12-25', '2026-12-26', '2026-12-27'],
  users: [{ id: 'OES', from: '2026-12-26', to: '2026-12-31' }],
  points: [
    Object.assign({ date: '2026-12-25', order: 1, arrive: '10:20', place: '전날 B' }, B),
    Object.assign({ date: '2026-12-26', order: 1, arrive: '9:00', depart: '9:00', place: '일정 시작 (숙소)' }, H),
    Object.assign({ date: '2026-12-26', order: 2, arrive: '10:00', depart: '10:10', place: 'A' }, A),
    Object.assign({ date: '2026-12-26', order: 3, arrive: '10:20', place: 'B' }, B),
    Object.assign({ date: '2026-12-26', order: 4, arrive: '11:00', place: 'C' }, C),
    Object.assign({ date: '2026-12-26', order: 5, arrive: '25:10', place: 'D 심야' }, D),
  ],
  arrivedBy: { OES: arrived },
}, extra);
const stay = (pos, date, hm, min) => ({ lat: pos.lat, lng: pos.lng, start: jst(date, hm), end: jst(date, hm) + min * 60000, n: min * 12 });
const keys = list => list.map(a => [a.key, a.hhmm]);

test('다음 차례에 3분 멈추면 찍음, 시각은 멈춘 시작', () => {
  const out = pickArrivals(dayData({ '2026-12-26#2': '10:00' }), 'OES', [stay(B, '2026-12-26', '10:18', 3)]);
  assert.deepEqual(keys(out), [['2026-12-26#3', '10:18']]);
  assert.equal(out[0].point.place, 'B');
  assert.ok(out[0].dist < 1);
  assert.equal(out[0].stayMs, 180000);
});

test('차례 아닌 곳은 3분이면 안 찍고 10분이면 찍음', () => {
  const d = dayData({ '2026-12-26#2': '10:00' });
  assert.deepEqual(pickArrivals(d, 'OES', [stay(C, '2026-12-26', '10:15', 3)]), []);
  assert.deepEqual(keys(pickArrivals(d, 'OES', [stay(C, '2026-12-26', '10:15', 10)])), [['2026-12-26#4', '10:15']]);
});

test('이미 도착 기록 있으면 안 찍음', () => {
  const d = dayData({ '2026-12-26#2': '10:00', '2026-12-26#3': '10:25' });
  assert.deepEqual(pickArrivals(d, 'OES', [stay(B, '2026-12-26', '10:18', 30)]), []);
});

test('계획 시각 창 밖이면 안 찍음', () => {
  const d = dayData({ '2026-12-26#2': '10:00' });
  assert.deepEqual(pickArrivals(d, 'OES', [stay(B, '2026-12-26', '12:30', 30)]), []);
  assert.deepEqual(pickArrivals(d, 'OES', [stay(B, '2026-12-26', '08:00', 30)]), []);
});

test('80m 밖이면 안 찍음', () => {
  const d = dayData({ '2026-12-26#2': '10:00' });
  assert.deepEqual(pickArrivals(d, 'OES', [stay(at(400, 0), '2026-12-26', '10:18', 30)]), []);
});

test('그날 첫 장소(일정 시작·숙소)는 안 찍음: 아침에 숙소에 있는 건 도착이 아님', () => {
  assert.deepEqual(pickArrivals(dayData({}), 'OES', [stay(H, '2026-12-26', '07:00', 120)]), []);
});

test('그날 기록 없으면 일정 시작 다음 장소가 다음 차례', () => {
  assert.deepEqual(keys(pickArrivals(dayData({}), 'OES', [stay(A, '2026-12-26', '09:58', 3)])), [['2026-12-26#2', '09:58']]);
});

test('멈춤 여럿이면 시간순으로 차례가 넘어감', () => {
  const out = pickArrivals(dayData({}), 'OES', [stay(B, '2026-12-26', '10:18', 4), stay(A, '2026-12-26', '09:58', 4)]);
  assert.deepEqual(out.map(a => a.key), ['2026-12-26#2', '2026-12-26#3']);
});

test('여행 기간 밖 날짜는 없음', () => {
  assert.deepEqual(pickArrivals(dayData({}), 'OES', [stay(B, '2026-12-25', '10:18', 30)]), []);
});

test('없는 사용자는 없음', () => {
  assert.deepEqual(pickArrivals(dayData({}), 'Guest', [stay(A, '2026-12-26', '09:58', 30)]), []);
});

test('자정 넘긴 일정(25:10)은 그 여행 날짜로, 시각은 실제 시계로', () => {
  const d = dayData({ '2026-12-26#2': '10:00', '2026-12-26#3': '10:20', '2026-12-26#4': '11:00' });
  assert.deepEqual(keys(pickArrivals(d, 'OES', [stay(D, '2026-12-27', '01:08', 3)])), [['2026-12-26#5', '01:08']]);
});

/* ── Dawarich 조회 ── */
test('fetchPoints: 주소·헤더·변환', async () => {
  let seenUrl = '', seenOpts = null;
  const fetchImpl = async (u, o) => {
    seenUrl = String(u); seenOpts = o;
    return { ok: true, status: 200, json: async () => [{ latitude: '34.6', longitude: 135.5, timestamp: 1798000000, accuracy: 12 }, { latitude: null, longitude: 1, timestamp: 1 }] };
  };
  const out = await fetchPoints({ url: 'http://d:3000', key: 'k', since: Date.parse('2026-12-26T01:00:00Z'), fetchImpl });
  assert.equal(seenUrl, 'http://d:3000/api/v1/points?start_at=2026-12-26T01%3A00%3A00.000Z&order=asc&per_page=1000');
  assert.equal(seenOpts.headers.Authorization, 'Bearer k');
  assert.equal(seenOpts.headers['X-Forwarded-Proto'], 'https');
  assert.ok(seenOpts.signal);
  assert.deepEqual(out, [{ lat: 34.6, lng: 135.5, t: 1798000000000, acc: 12 }]);
});

test('fetchPoints: 200 아니면 에러', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({}) });
  await assert.rejects(() => fetchPoints({ url: 'http://d:3000', key: 'k', since: 0, fetchImpl }), /401/);
});

/* ── 반복 작업 ── */
// B에 10:18부터 4분 서 있음, A는 10:00 도착 기록 있음 → B가 다음 차례
const standAtB = () => stand(jst('2026-12-26', '10:18'), 300, 0, 240, 5);
function rig(over = {}) {
  const r = { calls: [], writes: [], notes: [], logs: [], pts: standAtB(), nowMs: jst('2026-12-26', '10:23'), onAt: 0, data: dayData({ '2026-12-26#2': '10:00' }) };
  Object.assign(r, over);
  r.a = createAutoArrive({
    user: 'OES',
    getData: () => r.data,
    onSince: () => r.onAt,
    fetchPoints: async since => { r.calls.push(since); if (r.fetchFail) { const e = r.fetchFail; r.fetchFail = null; throw e; } return r.pts; },
    write: async a => { if (r.writeFail) { const e = r.writeFail; r.writeFail = null; throw e; } r.writes.push(a); },
    notify: a => r.notes.push(a),
    log: (...m) => r.logs.push(m.join(' ')),
    now: () => r.nowMs,
  });
  return r;
}

test('여행 날짜가 아니면 Dawarich 안 부름', async () => {
  const r = rig({ nowMs: jst('2026-12-20', '10:23') });
  await r.a.tick();
  assert.equal(r.calls.length, 0);
});

test('찍은 장소는 같은 서버에서 다시 안 찍음', async () => {
  const r = rig();
  await r.a.tick();
  await r.a.tick();
  assert.equal(r.calls.length, 2);
  assert.equal(r.writes.length, 1);
  assert.equal(r.writes[0].key, '2026-12-26#3');
  assert.equal(r.writes[0].hhmm, '10:18');
  assert.equal(r.notes.length, 1);
  assert.equal(r.calls[0], r.nowMs - RULE.LOOKBACK_MS);
});

test('Dawarich 실패해도 다음에 다시', async () => {
  const r = rig({ fetchFail: new Error('Dawarich 502') });
  await r.a.tick();
  assert.equal(r.writes.length, 0);
  assert.equal(r.logs.length, 1);
  await r.a.tick();
  assert.equal(r.writes.length, 1);
});

test('꺼져 있으면 Dawarich 안 부름', async () => {
  const r = rig({ onAt: null });
  await r.a.tick();
  assert.equal(r.calls.length, 0);
});

test('켠 시각 이전 위치는 안 봄', async () => {
  const onAt = jst('2026-12-26', '10:20');
  const r = rig({ onAt });
  await r.a.tick();
  assert.equal(r.calls[0], onAt);
  assert.equal(r.writes.length, 0);   // 10:20 뒤로는 2분 남짓이라 아직 안 찍음
});

test('PIN 틀리면 멈추고 다시 안 부름', async () => {
  const r = rig({ writeFail: new Error('PIN이 틀림') });
  await r.a.tick();
  assert.equal(r.a.stopped(), true);
  await r.a.tick();
  assert.equal(r.calls.length, 1);
  assert.equal(r.writes.length, 0);
});

test('다른 이유로 쓰기 실패하면 다음에 다시 찍음', async () => {
  const r = rig({ writeFail: new Error('Apps Script 오류') });
  await r.a.tick();
  assert.equal(r.writes.length, 0);
  await r.a.tick();
  assert.deepEqual(r.writes.map(a => a.key), ['2026-12-26#3']);
});

test('앞 차례가 끝나기 전엔 겹쳐 돌지 않음', async () => {
  const r = rig();
  await Promise.all([r.a.tick(), r.a.tick()]);
  assert.equal(r.calls.length, 1);
});

test('마지막 날 자정 넘어서도 전날 일정은 봄', async () => {
  const r = rig({ nowMs: jst('2026-12-28', '00:30'), pts: [] });   // 12-27이 마지막 여행 날짜, 12-28은 아님
  await r.a.tick();
  assert.equal(r.calls.length, 1);
});

/* ── 켜고 끄기 ── */
test('toggleState: 켜면 켠 시각 기록, 끄면 꺼짐, 같은 값이면 그대로', () => {
  const off = toggleState(DEFAULT_STATE, false, 5);
  assert.deepEqual(off, { on: false, since: 0, last: null });
  assert.deepEqual(toggleState(off, true, 9), { on: true, since: 9, last: null });
  assert.equal(toggleState(DEFAULT_STATE, true, 9), DEFAULT_STATE);
});

test('forget 하면 그날 처리 목록만 지워서 다시 찍을 수 있음', async () => {
  const r = rig();
  await r.a.tick();
  r.a.forget(['2026-12-25']);
  await r.a.tick();
  assert.equal(r.writes.length, 1);
  r.a.forget(['2026-12-26']);
  await r.a.tick();
  assert.equal(r.writes.length, 2);
});
