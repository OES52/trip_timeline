import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { buildWrapped } from './wrapped.js';

function makeRaw({ visited = {}, spend = {} } = {}) {
  return {
    rate: 9.2,
    dates: ['2026-12-26', '2026-12-27'],
    places: [
      { key: 'P1', name: '난바역', city: '오사카', type: '교통' },
      { key: 'P2', name: '도톤보리', city: '오사카', type: '관광지' },
      { key: 'P3', name: '이치란 라멘', city: '오사카', type: '식당' },
      { key: 'P4', name: '기요미즈데라', city: '교토', type: '관광지' },
      { key: 'P5', name: '아라비카 커피', city: '교토', type: '카페' },
    ],
    points: [
      { date: '2026-12-26', order: 1, placeKey: 'P1', place: '난바역', arrive: '10:00', depart: '10:15', lat: 34.66, lng: 135.50, fare: 240 },
      { date: '2026-12-26', order: 2, placeKey: 'P2', place: '도톤보리', arrive: '10:30', depart: '13:00', stay: 150, lat: 34.67, lng: 135.50, yen: 1000 },
      { date: '2026-12-26', order: 3, placeKey: 'P3', place: '이치란 라멘', arrive: '13:15', depart: '14:15', stay: 60, lat: 34.67, lng: 135.50, yen: 1500 },
      { date: '2026-12-27', order: 1, placeKey: 'P4', place: '기요미즈데라', arrive: '19:00', depart: '20:30', stay: 90, lat: 34.99, lng: 135.78, fare: 580, yen: 500 },
      { date: '2026-12-27', order: 2, placeKey: 'P5', place: '아라비카 커피', arrive: '20:45', depart: '21:30', stay: 45, lat: 35.00, lng: 135.78, yen: 700 },
    ],
    segments: [
      {
        date: '2026-12-26', fromOrder: 1, toOrder: 2, mode: '대중교통', minutes: 15,
        steps: [
          { t: 'transit', line: '미도스지선', color: '#E5171F', min: 10, stops: 3 },
        ],
      },
      {
        date: '2026-12-27', fromOrder: 1, toOrder: 2, mode: '대중교통', minutes: 45,
        steps: [
          { t: 'transit', line: '미도스지선', color: '#E5171F', min: 15, stops: 4 },
          { t: 'transit', line: '게이한 본선', color: '#0D5B9A', min: 25, stops: 6 },
        ],
      },
    ],
    overnight: [],
    walk: {
      '2026-12-26': { m: 9200, min: 120 },
      '2026-12-27': { m: 12400, min: 165 },
    },
    users: [{ id: 'OES', from: '2026-12-26', to: '2026-12-27', canStamp: true }],
    visitedBy: { OES: visited },
    arrivedBy: {},
    spend,
  };
}

test('buildWrapped: 실제 방문·지출·노선·걷기·금박 도장 쇼케이스 집계', () => {
  const raw = makeRaw({
    visited: { '2026-12-26#2': 1, '2026-12-26#3': 1, '2026-12-27#1': 1 },
    spend: {
      '2026-12-26#3': { amount: 2200, memo: '라멘+차슈' },
      '2026-12-27#1': { amount: 500, memo: '입장료' },
    },
  });
  const v = buildView(raw, raw.users[0]);
  const w = buildWrapped(v);

  assert.equal(w.preview, false);
  assert.equal(w.userId, 'OES');
  assert.equal(w.days, 2);
  assert.equal(w.nights, 1);
  assert.deepEqual(w.cities.map(c => c.code), ['OSK', 'KYO']);

  // 걷기: 9.2 + 12.4 = 21.6 km
  assert.equal(w.walkKm, 21.6);
  assert.equal(w.walkMin, 285);
  assert.equal(w.maxWalkDay.date, '2026-12-27');
  assert.match(w.walkCompare, /남산 둘레길/);

  // 최애 노선 TOP 3: 미도스지선 2회, 게이한 본선 1회, 환승 1회
  assert.equal(w.topLines[0].line, '미도스지선');
  assert.equal(w.topLines[0].count, 2);
  assert.equal(w.topLines[1].line, '게이한 본선');
  assert.equal(w.totalRides, 3);
  assert.equal(w.totalTransfers, 1);

  // 지출: 기록 2700 + 교통비 820 = 3520
  assert.equal(w.totalYen, 3520);
  assert.equal(w.totalWon, Math.round(3520 * 9.2));
  assert.equal(w.isPlanAmount, false);
  assert.equal(w.dna.title, '미식 탐험가');

  // 도장: 4칸 중 3개(도톤보리 오래 머묾 금박, 기요미즈데라 밤 풍경 금박)
  assert.equal(w.stampsGot, 3);
  assert.equal(w.stampsTotal, 4);
  assert.equal(w.stampPct, 75);
  assert.equal(w.goldCount, 2);
  assert.ok(w.showcase[0].rare);
  assert.ok(w.showcase[1].rare);
});

test('buildWrapped: 기록 없는 여행 전에는 PREVIEW 모드로 예정 예산과 장소 집계', () => {
  const raw = makeRaw();
  const v = buildView(raw, raw.users[0]);
  const w = buildWrapped(v);

  assert.equal(w.preview, true);
  assert.equal(w.isPlanAmount, true);
  // 예정 1000+1500+500+700 = 3700 + 교통비 820 = 4520
  assert.equal(w.totalYen, 4520);
  assert.ok(w.categories.items.length > 0);
  assert.equal(w.stampsGot, 0);
  assert.equal(w.showcase.length, 4);
  assert.equal(w.rank, '출발 대기 중');
});
