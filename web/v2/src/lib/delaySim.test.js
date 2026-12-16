import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { simulateDayDelay, shiftTime } from './delaySim.js';

test('shiftTime: 자정 넘김 포함 시간 이동', () => {
  assert.equal(shiftTime('18:30', 45), '19:15');
  assert.equal(shiftTime('23:40', 35), '24:15');
});

test('simulateDayDelay: +60분 지연 시 영업 종료·예약 지각·막차 끊김 감지', () => {
  const raw = {
    dates: ['2026-12-26'],
    closeSoonMin: 30,
    places: [
      { key: 'P1', name: '라멘집', type: '식당', hours: '11:00~20:00' },
      { key: 'P2', name: '전망대', type: '관광지', hours: '10:00~22:00' },
      { key: 'P3', name: '숙소', type: '숙소' },
    ],
    points: [
      { date: '2026-12-26', order: 1, placeKey: 'P1', place: '라멘집', arrive: '18:50', depart: '19:40' },
      { date: '2026-12-26', order: 2, placeKey: 'P2', place: '전망대', arrive: '20:00', depart: '21:00', fixed: '20:15' },
      { date: '2026-12-26', order: 3, placeKey: 'P3', place: '숙소', arrive: '23:15', depart: '23:30' },
    ],
    segments: [
      { date: '2026-12-26', fromOrder: 2, toOrder: 3, mode: '대중교통', minutes: 20, dep: '23:00', arr: '23:20', last: '23:40' },
    ],
    overnight: [],
    users: [{ id: 'U1', from: '2026-12-26', to: '2026-12-26' }],
    visitedBy: {},
    arrivedBy: {},
    spend: {},
  };
  const v = buildView(raw, raw.users[0]);

  // 0분이면 경고 없음
  const zero = simulateDayDelay(v, '2026-12-26', 0);
  assert.equal(zero.risks.length, 0);

  // +60분이면 라멘집 마감 직전/초과, 전망대 예약 지각, 막차 끊김(24:00 > 23:40) 모두 잡힘
  const sim = simulateDayDelay(v, '2026-12-26', 60);
  assert.equal(sim.stopMap.get('2026-12-26#1').arrive, '19:50');
  assert.ok(sim.stopMap.get('2026-12-26#1').newWarns.length > 0);
  assert.ok(sim.stopMap.get('2026-12-26#2').newWarns.some(w => /고정·예약/.test(w)));
  assert.equal(sim.segMap.get('2026-12-26#2').level, 'over');
  assert.ok(sim.risks.some(r => r.kind === 'train' && r.level === 'over'));
});
