import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { buildReplay, frameAt, trailUntil } from './replay.js';

const raw = () => ({
  dates: ['2026-12-25'], places: [],
  points: [
    { date: '2026-12-25', order: 1, place: 'A', arrive: '9:00', depart: '10:00', lat: 34.60, lng: 135.50 },
    { date: '2026-12-25', order: 2, place: 'B', arrive: '10:16', depart: '11:00', lat: 34.70, lng: 135.50, activity: '관광' },
    { date: '2026-12-25', order: 3, place: 'C', arrive: '', depart: '', lat: null, lng: null },
  ],
  segments: [{ date: '2026-12-25', fromOrder: 1, toOrder: 2, mode: '도보', minutes: 16 }],
  overnight: [], users: [], visitedBy: {}, arrivedBy: {}, spend: {},
});

test('buildReplay: 머묾·이동·머묾, 좌표 없는 곳 빠짐, 길이 배분', () => {
  const v = buildView(raw(), null);
  const R = buildReplay(v, '2026-12-25');
  assert.deepEqual(R.ev.map(e => e.type), ['stay', 'move', 'stay']);
  assert.equal(R.ev[0].len, 15);                // 60분 × 1/4
  assert.equal(R.ev[1].len, 6 * Math.sqrt(16));  // 24
  assert.equal(R.ev[2].len, 11);
  assert.equal(R.total, 50);
});

test('frameAt: 시각은 실제 일정 시각, 이동 중엔 선 위', () => {
  const v = buildView(raw(), null);
  const R = buildReplay(v, '2026-12-25');
  let f = frameAt(v, R, 0);
  assert.equal(f.clock, 540);
  assert.deepEqual(f.pos, [34.60, 135.50]);
  f = frameAt(v, R, 15 + 12);   // 이동 한가운데
  assert.equal(f.clock, 608);
  assert.ok(f.pos[0] > 34.62 && f.pos[0] < 34.68);
  assert.match(f.label, /도보 → B/);
  f = frameAt(v, R, R.total);
  assert.equal(f.label, 'B · 관광');
  assert.equal(f.clock, 660);
});

test('trailUntil: 지나온 점만', () => {
  const v = buildView(raw(), null);
  const R = buildReplay(v, '2026-12-25');
  assert.equal(trailUntil(v, R, 1).length, 2);
  assert.ok(trailUntil(v, R, 30).length > 3);
});

test('frameAt: 경유점 있는 곳에서 머무는 동안 경유점까지 갔다가 (종착점 = 시작점이면) 돌아옴', () => {
  const r = raw();
  Object.assign(r.points[1], { via: [[34.72, 135.50]], endLat: 34.70, endLng: 135.50 });   // B에서 북쪽 경유점을 찍고 돌아옴
  const v = buildView(r, null);
  const R = buildReplay(v, '2026-12-25');
  const st = R.ev[2];
  assert.equal(st.type, 'stay');
  const at = f => frameAt(v, R, st.u0 + st.len * f).pos;
  assert.deepEqual(at(0), [34.70, 135.50]);
  assert.ok(Math.abs(at(0.5)[0] - 34.72) < 1e-9);   // 한가운데 = 경유점
  assert.ok(at(0.25)[0] > 34.70 && at(0.25)[0] < 34.72);
  assert.ok(trailUntil(v, R, st.u0 + st.len * 0.5).some(p => Math.abs(p[0] - 34.72) < 1e-9));
});

test('frameAt: 종착점 없이 경유만 있으면 머무는 끝에 마지막 경유점, 다음 이동도 거기서 출발', () => {
  const r = raw();
  r.points[0].via = [[34.61, 135.50], [34.62, 135.50]];   // A 안에서 북쪽으로 경유1 → 경유2
  const v = buildView(r, null);
  const R = buildReplay(v, '2026-12-25');
  const st = R.ev[0];
  const end = frameAt(v, R, st.u0 + st.len - 1e-9).pos;
  assert.ok(Math.abs(end[0] - 34.62) < 1e-6);
  assert.ok(Math.abs(R.ev[1].coords[0][0] - 34.62) < 1e-6);   // 이동 선은 경유2에서 시작 (구간 선이 없을 때)
});

function encodeCoords(pts) {
  let out = '', plat = 0, plng = 0;
  const enc = n => {
    let v = n < 0 ? ~(n << 1) : (n << 1), s = '';
    while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
    return s + String.fromCharCode(v + 63);
  };
  pts.forEach(([lat, lng]) => {
    const la = Math.round(lat * 1e5), ln = Math.round(lng * 1e5);
    out += enc(la - plat) + enc(ln - plng);
    plat = la; plng = ln;
  });
  return out;
}

test('frameAt: 구간·단계별 탈것 아이콘(도보·신칸센·전철·비행기) 및 방문 도장 표시', () => {
  const walkPoly = encodeCoords([[34.60, 135.50], [34.605, 135.50]]);
  const shinkPoly = encodeCoords([[34.605, 135.50], [34.66, 135.50]]);
  const r = {
    dates: ['2026-12-25'],
    places: [
      { key: 'PA', name: '간사이 공항', type: '교통' },
      { key: 'PB', name: '기요미즈데라', type: '관광지' },
      { key: 'PC', name: '김포 공항', type: '교통' },
    ],
    points: [
      { placeKey: 'PA', date: '2026-12-25', order: 1, place: '간사이 공항', arrive: '9:00', depart: '9:20', lat: 34.60, lng: 135.50 },
      { placeKey: 'PB', date: '2026-12-25', order: 2, place: '기요미즈데라', arrive: '10:00', depart: '11:00', lat: 34.66, lng: 135.50 },
      { placeKey: 'PC', date: '2026-12-25', order: 3, place: '김포 공항', arrive: '12:00', depart: '12:10', lat: 37.55, lng: 126.80 },
    ],
    segments: [
      {
        date: '2026-12-25', fromOrder: 1, toOrder: 2, mode: '대중교통', minutes: 40,
        steps: [
          { t: 'walk', min: 5, poly: walkPoly },
          { t: 'transit', min: 35, vehicle: '신칸센', line: '도카이도 신칸센 노조미', poly: shinkPoly },
        ],
      },
      { date: '2026-12-25', fromOrder: 2, toOrder: 3, mode: '수동', minutes: 60, summary: '비행기' },
    ],
    overnight: [], users: [{ id: 'U1', from: '2026-12-25', to: '2026-12-25' }],
    visitedBy: { U1: { '2026-12-25#2': 1 } }, arrivedBy: {}, spend: {},
  };
  const v = buildView(r, r.users[0]);
  const R = buildReplay(v, '2026-12-25');
  assert.equal(frameAt(v, R, 0).icon, 'plane');
  const mv1 = R.ev[1];
  assert.equal(frameAt(v, R, mv1.u0 + mv1.len * 0.02).icon, 'walk');
  assert.equal(frameAt(v, R, mv1.u0 + mv1.len * 0.5).icon, 'shinkansen');
  assert.equal(R.ev[2].visited, true);
  assert.equal(frameAt(v, R, R.ev[2].u0).icon, 'camera');
  const mv2 = R.ev[3];
  assert.equal(frameAt(v, R, mv2.u0 + mv2.len * 0.5).icon, 'plane');
});

test('frameAt: 3D 추적 카메라용 진행 방향(bearing) 계산 (북향 ~0도, 정지 머묾 null)', () => {
  const v = buildView(raw(), null);
  const R = buildReplay(v, '2026-12-25');
  assert.equal(frameAt(v, R, 0).bearing, null);
  const mv = R.ev[1];
  const b = frameAt(v, R, mv.u0 + mv.len * 0.5).bearing;
  assert.equal(typeof b, 'number');
  // A(34.60, 135.50) -> B(34.70, 135.50) 곡선 중간은 거의 북향(0/360도 근처)
  assert.ok(b < 20 || b > 340, 'expected northbound bearing, got ' + b);
});
