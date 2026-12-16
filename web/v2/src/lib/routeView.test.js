import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { dayRouteLegs, defaultLegId, buildLegDetail, layoutPinOffsets } from './routeView.js';

const raw = () => ({
  dates: ['2026-12-25', '2026-12-26'],
  places: [
    { key: 'P1', name: '난카이 난바역', type: '교통', city: '오사카' },
    { key: 'P2', name: '교토 숙소', type: '숙소', city: '교토' },
    { key: 'P3', name: '니넨자카', type: '관광지', city: '교토' },
  ],
  points: [
    { placeKey: 'P1', date: '2026-12-25', order: 1, place: '난카이 난바역', lat: 34.664, lng: 135.502, arrive: '11:30', depart: '11:35' },
    { placeKey: 'P2', date: '2026-12-25', order: 2, place: '교토 숙소', lat: 35.004, lng: 135.775, arrive: '13:00', depart: '13:15' },
    { placeKey: 'P3', date: '2026-12-25', order: 3, place: '니넨자카', lat: 34.997, lng: 135.781, arrive: '13:30', depart: '14:30' },
  ],
  segments: [
    {
      date: '2026-12-25',
      fromOrder: 1,
      toOrder: 2,
      mode: '대중교통',
      dep: '11:35',
      arr: '13:00',
      minutes: 85,
      transfers: '1',
      steps: [
        { t: 'walk', min: 4, m: 250 },
        {
          t: 'transit', line: '미도스지선', full: 'Osaka Metro 미도스지선', color: '#E5171F',
          from: '난바역', jfrom: 'なんば駅', fromLL: [34.6665, 135.5006], dep: '11:40',
          to: '요도야바시역', jto: '淀屋橋駅', toLL: [34.6924, 135.5012], arr: '11:47',
          head: '센리추오', jhead: '千里中央', stops: 3, min: 7,
        },
        { t: 'walk', min: 3, m: 180 },
        {
          t: 'transit', line: '게이한 본선', full: '게이한 본선 특급', color: '#008055',
          from: '요도야바시역', jfrom: '淀屋橋駅', fromLL: [34.6929, 135.5030], dep: '11:52',
          to: '기온시조역', jto: '祇園四条駅', toLL: [35.0036, 135.7722], arr: '12:46',
          head: '데마치야나기', jhead: '出町柳', stops: 10, min: 54,
        },
        { t: 'walk', min: 5, m: 320 },
      ],
      polyline: '_~qrE}guxXn@?qD?s@o}B',
    },
    {
      date: '2026-12-25',
      fromOrder: 2,
      toOrder: 3,
      mode: '도보',
      dep: '13:15',
      arr: '13:30',
      minutes: 15,
      summary: '도보 1.0km',
    },
  ],
  overnight: [],
  users: [{ id: 'A', from: '2026-12-25', to: '2026-12-26' }],
  visitedBy: {},
  arrivedBy: {},
  spend: {},
});

test('dayRouteLegs · defaultLegId: 이동 중·다음 구간 우선 선택', () => {
  const v = buildView(raw(), raw().users[0]);
  const legs = dayRouteLegs(v, '2026-12-25', { date: '2026-12-25', min: 12 * 60 });
  assert.equal(legs.length, 2);
  assert.equal(legs[0].isTransit, true);
  assert.equal(legs[0].status, 'now');
  assert.equal(legs[1].isTransit, false);
  assert.equal(defaultLegId(legs, null), '1');
  assert.equal(defaultLegId(legs, '2'), '2');
});

test('buildLegDetail: 같은 역(요도야바시역 ~180m) 환승은 핀 1개로 합치고, 다른 역 환승은 2개로 분리', () => {
  const v = buildView(raw(), raw().users[0]);
  const legs = dayRouteLegs(v, '2026-12-25', { date: '2026-12-25', min: 11 * 60 });
  const d = buildLegDetail(v, legs[0]);
  // 출발지(난카이 난바) → 280m 떨어짐(출발 핀), 요도야바시역 이름 같음(환승 핀 1개로 통합), 기온시조→숙소 250m(도착 핀)
  const badges = d.markers.map(m => m.badge);
  assert.deepEqual(badges, ['출발', '승차', '환승', '하차', '도착']);
  const xfer = d.markers.find(m => m.badge === '환승');
  assert.equal(xfer.focusIds.length, 2);
  assert.ok(d.features.length >= 2);
  const rideRow = d.rows.find(r => r.type === 'ride');
  assert.equal(rideRow.jfrom, 'なんば駅');
  assert.equal(rideRow.head, '센리추오');

  // 다른 이름의 역 환승(오사카역 → 히가시우메다역 360m)은 핀 2개 유지
  const r2 = raw();
  r2.segments[0].steps[1].to = '오사카역';
  r2.segments[0].steps[3].from = '히가시우메다역';
  r2.segments[0].steps[3].fromLL = [34.6998, 135.5005];
  const d2 = buildLegDetail(buildView(r2, r2.users[0]), dayRouteLegs(buildView(r2, r2.users[0]), '2026-12-25', { date: '2026-12-25', min: 11 * 60 })[0]);
  assert.deepEqual(d2.markers.map(m => m.badge), ['출발', '승차', '환승하차', '환승', '하차', '도착']);
});

test('buildLegDetail: 출발지/도착지가 역 70m 안이면 중복 출발 핀 생략', () => {
  const r = raw();
  r.points[0].lat = 34.6665; r.points[0].lng = 135.5006; // 승차역과 동일 좌표
  const v = buildView(r, r.users[0]);
  const legs = dayRouteLegs(v, '2026-12-25', { date: '2026-12-25', min: 11 * 60 });
  const d = buildLegDetail(v, legs[0]);
  assert.deepEqual(d.markers.map(m => m.badge), ['승차', '환승', '하차', '도착']);
});

test('layoutPinOffsets: 인접 핀이 있을 때 이름표 박스가 서로 겹치거나 이웃 점을 가리지 않음', () => {
  const items = [
    { id: 'board', x: 180, y: 200, w: 140, h: 26, priority: 2 },
    { id: 'origin', x: 182, y: 212, w: 120, h: 26, priority: 4 },
    { id: 'near', x: 205, y: 198, w: 110, h: 26, priority: 3 },
  ];
  const off = layoutPinOffsets(items, { width: 390, height: 420, padTop: 12, padRight: 60, padBottom: 24, padLeft: 12 });
  const rects = items.map(it => {
    const o = off[it.id];
    const cx = it.x + o.dx, cy = it.y + o.dy;
    return [cx - it.w / 2, cy - it.h / 2, cx + it.w / 2, cy + it.h / 2];
  });
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      const ow = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
      const oh = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
      assert.ok(ow <= 0 || oh <= 0, `pins ${i} and ${j} overlap: ow=${ow}, oh=${oh}`);
    }
    for (const dot of items) {
      const a = rects[i];
      const inside = dot.x >= a[0] && dot.x <= a[2] && dot.y >= a[1] && dot.y <= a[3];
      assert.equal(inside, false, `pin ${i} covers dot ${dot.id}`);
    }
  }
});
