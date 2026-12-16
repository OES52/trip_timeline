import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { dayRouteLegs, defaultLegId, buildLegDetail } from './routeView.js';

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

test('buildLegDetail: 대중교통 환승 역 핀 분리·poly 없을 때 슬라이스 복원', () => {
  const v = buildView(raw(), raw().users[0]);
  const legs = dayRouteLegs(v, '2026-12-25', { date: '2026-12-25', min: 11 * 60 });
  const d = buildLegDetail(v, legs[0]);
  // 출발지(난카이 난바) → 280m 떨어짐(출발 핀 생성), 요도야바시 170m 환승(핀 2개), 기온시조→숙소 250m(도착 핀 생성)
  const badges = d.markers.map(m => m.badge);
  assert.deepEqual(badges, ['출발', '승차', '환승하차', '환승', '하차', '도착']);
  assert.ok(d.features.length >= 2);
  const rideRow = d.rows.find(r => r.type === 'ride');
  assert.equal(rideRow.jfrom, 'なんば駅');
  assert.equal(rideRow.head, '센리추오');
});

test('buildLegDetail: 출발지/도착지가 역 70m 안이면 중복 출발 핀 생략, 85m 안 환승은 핀 1개로 합침', () => {
  const r = raw();
  r.points[0].lat = 34.6665; r.points[0].lng = 135.5006; // 승차역과 동일 좌표
  r.segments[0].steps[3].fromLL = [34.6925, 135.5013];   // 하차역과 15m 거리
  const v = buildView(r, r.users[0]);
  const legs = dayRouteLegs(v, '2026-12-25', { date: '2026-12-25', min: 11 * 60 });
  const d = buildLegDetail(v, legs[0]);
  assert.deepEqual(d.markers.map(m => m.badge), ['승차', '환승', '하차', '도착']);
});
