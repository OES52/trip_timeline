import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { projectOnPolyline, liveEta } from './liveEta.js';

// 간단한 구글 polyline 인코더 (테스트용)
function encodePoly(pts) {
  const enc = v => {
    let n = v < 0 ? ~(v << 1) : (v << 1), s = '';
    while (n >= 0x20) { s += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>>= 5; }
    return s + String.fromCharCode(n + 63);
  };
  let out = '', pLat = 0, pLng = 0;
  pts.forEach(([lat, lng]) => {
    const la = Math.round(lat * 1e5), ln = Math.round(lng * 1e5);
    out += enc(la - pLat) + enc(ln - pLng);
    pLat = la; pLng = ln;
  });
  return out;
}

function makeFixture() {
  // #1 숙소 (35.000, 135.000) 09:00 출발
  //  → 도보 6분 → 역A (35.005, 135.000) 09:08 승차
  //  → 열차1 12분 → 환승역B (35.050, 135.000) 09:20 하차 / 09:26 환승 승차
  //  → 열차2 10분 → 역C (35.050, 135.060) 09:36 하차
  //  → 도보 4분 → #2 목적지 (35.053, 135.060), 시트 계획 도착 09:40
  // #2 → #3 도보 구간 (35.053, 135.060 → 35.053, 135.080), 10:30 출발 → 10:50 도착 (20분)
  const w1 = [[35.000, 135.000], [35.005, 135.000]];
  const r1 = [[35.005, 135.000], [35.0275, 135.000], [35.050, 135.000]];
  const r2 = [[35.050, 135.000], [35.050, 135.030], [35.050, 135.060]];
  const w2 = [[35.050, 135.060], [35.053, 135.060]];
  const w3 = [[35.053, 135.060], [35.053, 135.070], [35.053, 135.080]];

  const raw = {
    dates: ['2026-12-26'],
    rate: 9.2,
    places: [],
    points: [
      { date: '2026-12-26', order: 1, place: '숙소', lat: 35.000, lng: 135.000, arrive: '08:30', depart: '09:00' },
      { date: '2026-12-26', order: 2, place: '나라공원', lat: 35.053, lng: 135.060, arrive: '09:40', depart: '10:30' },
      { date: '2026-12-26', order: 3, place: '도다이지', lat: 35.053, lng: 135.080, arrive: '10:50', depart: '11:50' },
    ],
    segments: [
      {
        date: '2026-12-26', fromOrder: 1, toOrder: 2, mode: '대중교통',
        dep: '09:00', arr: '09:40', minutes: 40, polyline: '',
        steps: [
          { t: 'walk', min: 6, m: 550, poly: encodePoly(w1) },
          {
            t: 'transit', line: '긴테쓰 교토선', color: '#d86b1a', head: '나라',
            from: '단바바시역', fromLL: [35.005, 135.000], dep: '09:08',
            to: '야마토사이다이지역', toLL: [35.050, 135.000], arr: '09:20',
            stops: 4, min: 12, poly: encodePoly(r1),
          },
          {
            t: 'transit', line: '긴테쓰 나라선', color: '#c8252b', head: '긴테쓰나라',
            from: '야마토사이다이지역', fromLL: [35.050, 135.000], dep: '09:26',
            to: '긴테쓰나라역', toLL: [35.050, 135.060], arr: '09:36',
            stops: 2, min: 10, poly: encodePoly(r2),
          },
          { t: 'walk', min: 4, m: 330, poly: encodePoly(w2) },
        ],
      },
      {
        date: '2026-12-26', fromOrder: 2, toOrder: 3, mode: '도보',
        dep: '10:30', arr: '10:50', minutes: 20, polyline: encodePoly(w3), steps: [],
      },
    ],
    overnight: [],
    visitedBy: {},
    arrivedBy: {},
    spend: {},
  };
  return buildView(raw, null, null);
}

describe('projectOnPolyline', () => {
  it('꺾은선 중간 점의 진행 비율과 수직 거리를 정확히 계산함', () => {
    const coords = [[35.000, 135.000], [35.010, 135.000]];
    const proj = projectOnPolyline([35.005, 135.000], coords);
    assert.ok(proj.perpM < 1);
    assert.ok(Math.abs(proj.frac - 0.5) < 0.01);
    assert.ok(Math.abs(proj.alongM - proj.remainM) < 5);
  });
});

describe('liveEta', () => {
  it('출발 시각 전 이전 장소에 있으면 출발 대기 안내를 돌려줌', () => {
    const v = makeFixture();
    const p2 = v.points[1];
    const r = liveEta(v, p2, { lat: 35.0001, lng: 135.0001 }, 8 * 60 + 50); // 08:50
    assert.equal(r.phase, 'before_depart');
    assert.equal(r.waitDep, 10);
    assert.equal(r.eta, null);
  });

  it('계획 출발이 지났는데 아직 이전 장소(120m 안)에 있으면 출발 지연을 감지함', () => {
    const v = makeFixture();
    const p2 = v.points[1];
    // 09:10 (09:08 첫 열차도 놓치는 시각) 아직 숙소에 있음
    const r = liveEta(v, p2, { lat: 35.0002, lng: 135.0001 }, 9 * 60 + 10);
    assert.equal(r.phase, 'not_departed');
    assert.equal(r.lateDep, 10);
    assert.equal(r.eta, 9 * 60 + 50); // 09:10 + 40m = 09:50
    assert.equal(r.diff, -10);       // 계획 09:40 대비 10분 늦음
    assert.equal(r.gpsStep.missed, true);
  });

  it('첫 승차역으로 걸어가는 중이면 계획 열차 탑승 가능 여유를 계산함', () => {
    const v = makeFixture();
    const p2 = v.points[1];
    // 09:02, 숙소와 역A 한가운데 (도보 3분 남음 → 09:05 역 도착 → 09:08 열차 3분 여유)
    const r = liveEta(v, p2, { lat: 35.0025, lng: 135.000 }, 9 * 60 + 2);
    assert.equal(r.phase, 'board_walk');
    assert.equal(r.walkToStn, 3);
    assert.equal(r.trainMargin, 3);
    assert.equal(r.missed, false);
    assert.equal(r.eta, 9 * 60 + 40);
    assert.equal(r.diff, 0);
  });

  it('열차 탑승 중 소폭 지연은 환승 대기 여유가 흡수하고, 큰 지연은 최종 지연으로 반영함', () => {
    const v = makeFixture();
    const p2 = v.points[1];
    // 열차1 절반 지점(남은 탑승 6분):
    //  1) 09:17에 절반 지점 → 09:23 환승역 도착 → 09:26 환승 열차 탑승 가능 → 09:40 정시 도착!
    const ok = liveEta(v, p2, { lat: 35.0275, lng: 135.000 }, 9 * 60 + 17);
    assert.equal(ok.phase, 'on_ride');
    assert.equal(ok.remRide, 6);
    assert.equal(ok.eta, 9 * 60 + 40);
    assert.equal(ok.diff, 0);

    //  2) 09:25에 아직 열차1 절반 지점 → 09:31 환승역 도착 (09:26 환승 놓침) → 09:45 도착 (-5분 늦음)
    const late = liveEta(v, p2, { lat: 35.0275, lng: 135.000 }, 9 * 60 + 25);
    assert.equal(late.phase, 'on_ride');
    assert.equal(late.eta, 9 * 60 + 45);
    assert.equal(late.diff, -5);
    assert.equal(late.gpsStep.kind, 'ride');
    assert.equal(late.gpsStep.ride.line, '긴테쓰 교토선');
  });

  it('환승역과 마지막 하차 후 도보 단계를 GPS 위치로 정확히 구분함', () => {
    const v = makeFixture();
    const p2 = v.points[1];
    // 환승역B (35.050, 135.000)에서 09:22 대기 중
    const xfer = liveEta(v, p2, { lat: 35.0501, lng: 135.0001 }, 9 * 60 + 22);
    assert.equal(xfer.phase, 'transfer');
    assert.equal(xfer.trainMargin, 4);
    assert.equal(xfer.eta, 9 * 60 + 40);

    // 역C 하차 후 목적지까지 절반 지점 (35.0515, 135.060) 09:38 → 도보 2분 남음
    const fw = liveEta(v, p2, { lat: 35.0515, lng: 135.060 }, 9 * 60 + 38);
    assert.equal(fw.phase, 'final_walk');
    assert.equal(fw.remMin, 2);
    assert.equal(fw.eta, 9 * 60 + 40);
    assert.equal(fw.gpsStep.kind, 'walk');
  });

  it('도보 구간에서 선 위 절반 지점이면 진행률 50%와 남은 분을 계산함', () => {
    const v = makeFixture();
    const p3 = v.points[2]; // 계획 10:50 도착, 20분 도보
    const r = liveEta(v, p3, { lat: 35.053, lng: 135.070 }, 10 * 60 + 43); // 10:43에 절반 지점 (남은 10분 → 10:53 도착)
    assert.equal(r.phase, 'walk');
    assert.equal(r.progress, 50);
    assert.equal(r.remMin, 10);
    assert.equal(r.diff, -3); // 3분 늦음
  });

  it('한국 등 여행지 밖 아주 먼 위치에서는 어색한 예측 대신 직선거리만 돌려줌', () => {
    const v = makeFixture();
    const p2 = v.points[1];
    const r = liveEta(v, p2, { lat: 37.5665, lng: 126.9780 }, 9 * 60 + 15);
    assert.equal(r.phase, 'far');
    assert.equal(r.eta, null);
    assert.ok(r.dist > 500000);
  });
});
