import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView, pname, tripRange, phase, dayCity, dayRoute, dayRouteMain, mainOrders, arrivedAt, departedAt, dayDelay, predictedMin, predictDay, recordDiff, replanCue, replanAnchor, reapplyAnchor, missedBefore, REPLAN_MIN, nowNext, remainMin, stopStates, daySpend, dayFare, dayActual, planPerYen, lastTrain, weatherTips, weatherFx, wxCities, wxPrecip, wxLine, wxTempText, wxWetText, tripClock, dayEndMin, nightRide, passThrough, passText, innerPath, exitsElsewhere, exitPoint } from './trip.js';

// 이틀짜리 작은 여행
const raw = () => ({
  dates: ['2026-12-25', '2026-12-26'],
  rate: 10, walk: { '2026-12-25': { m: 5000, min: 70 } }, walkWarnKm: 12, weather: {}, today: '2026-11-12',
  places: [
    { key: 'P1', name: '운서역', alias: '', type: '교통', city: '인천' },
    { key: 'P2', name: '오사카 성 천수각', alias: '오사카 성', type: '관광지', city: '오사카' },
    { key: 'P3', name: '중화소바', alias: '', type: '식당', city: '오사카' },
    { key: 'P4', name: '도다이지', alias: '', type: '관광지', city: '나라' },
    { key: 'P9', name: '안 가는 곳', alias: '', type: '카페', city: '교토' },
  ],
  points: [
    { placeKey: 'P3', date: '2026-12-25', order: 3, place: '중화소바', arrive: '15:30', depart: '16:20', per: 10000, paid: false, fare: null },
    { placeKey: 'P1', date: '2026-12-25', order: 1, place: '운서역', arrive: '4:00', depart: '4:00', per: null, fare: 500 },
    { placeKey: 'P2', date: '2026-12-25', order: 2, place: '오사카 성 천수각', arrive: '14:05', depart: '15:05', per: 6000, paid: true, fare: 240 },
    { placeKey: 'P4', date: '2026-12-26', order: 1, place: '도다이지', arrive: '10:00', depart: '11:30', per: 6000, paid: false, budgetId: 'B1', fare: null },
  ],
  segments: [
    { date: '2026-12-25', fromOrder: 1, toOrder: 2, mode: '수동', minutes: 600 },
    { date: '2026-12-25', fromOrder: 2, toOrder: 3, mode: '대중교통', minutes: 25, dep: '15:05', last: '23:40' },
  ],
  overnight: [],
  users: [{ id: 'A', from: '2026-12-25', to: '2026-12-26' }, { id: 'B', from: '2026-12-26', to: '2026-12-26' }],
  visitedBy: { A: { '2026-12-25#1': 1 }, B: {} },
  arrivedBy: { A: {}, B: {} },
  spend: {},
});

test('buildView: 날짜·순서로 정렬, 사용자 범위만, 일정에 나오는 장소만', () => {
  const v = buildView(raw(), null);
  assert.deepEqual(v.points.map(p => p.date + '#' + p.order), ['2026-12-25#1', '2026-12-25#2', '2026-12-25#3', '2026-12-26#1']);
  assert.deepEqual(v.places.map(p => p.key), ['P1', 'P2', 'P3', 'P4']);
  assert.equal(v.allPlaces.length, 5);
  const b = buildView(raw(), raw().users[1]);
  assert.deepEqual(b.dates, ['2026-12-26']);
  assert.equal(b.points.length, 1);
  assert.equal(b.segments.length, 0);
});

test('buildView: 아직 안 보낸 기록을 덮어씀 (지움은 null)', () => {
  const r = raw();
  const v = buildView(r, r.users[0], { visited: { '2026-12-25#2': 1, '2026-12-25#1': null }, arrived: { '2026-12-25#2': '14:20' } });
  assert.deepEqual(Object.keys(v.visited), ['2026-12-25#2']);
  assert.equal(v.arrived['2026-12-25#2'], '14:20');
});

test('pname·tripRange·phase', () => {
  const v = buildView(raw(), null);
  assert.equal(pname(v, v.points[1]), '오사카 성');
  const r = tripRange(v);
  assert.equal(r.start.toISOString(), '2026-12-24T19:00:00.000Z');   // 12/25 04:00 일본
  assert.equal(r.end.toISOString(), '2026-12-26T02:30:00.000Z');     // 12/26 11:30 일본
  assert.equal(phase(v, new Date('2026-11-12T00:00:00Z')), 'before');
  assert.equal(phase(v, new Date('2026-12-25T05:00:00Z')), 'during');
  assert.equal(phase(v, new Date('2026-12-27T00:00:00Z')), 'after');
});

test('dayCity·dayRoute: 교통은 가중치 낮게, 연속 중복 제거', () => {
  const v = buildView(raw(), null);
  assert.equal(dayCity(v, '2026-12-25').name, '오사카');
  assert.deepEqual(dayRoute(v, '2026-12-25').map(c => c.name), ['인천', '오사카']);
});

// 먼 이동: 첫날 인천 → (비행기) → 오사카·교토, 12/27 밤버스 → 12/28 도쿄·요코하마, 마지막 날 도쿄 → (비행기) → 인천·서울
const farRaw = () => ({
  dates: ['2026-12-25', '2026-12-27', '2026-12-28', '2027-01-03'],
  places: [
    { key: 'U', name: '운서역', type: '교통', city: '인천' },
    { key: 'I', name: '인천공항', type: '교통', city: '인천' },
    { key: 'K', name: '간사이 공항', type: '교통', city: '오사카' },
    { key: 'N', name: '난바역', type: '교통', city: '오사카' },
    { key: 'Q', name: '기요미즈데라', type: '관광지', city: '교토' },
    { key: 'H', name: '호텔', type: '숙소', city: '오사카' },
    { key: 'B', name: '윌러 버스터미널', type: '교통', city: '오사카' },
    { key: 'S', name: '신주쿠 터미널', type: '교통', city: '도쿄' },
    { key: 'Y', name: '요코하마역', type: '교통', city: '요코하마' },
    { key: 'T', name: '숙소', type: '숙소', city: '도쿄' },
    { key: 'R', name: '나리타 공항', type: '교통', city: '도쿄' },
    { key: 'G', name: '집', type: '숙소', city: '서울' },
  ],
  points: [
    { placeKey: 'U', date: '2026-12-25', order: 1, arrive: '4:00', depart: '4:00', lat: 37.493, lng: 126.493 },
    { placeKey: 'I', date: '2026-12-25', order: 2, arrive: '4:20', depart: '6:35', lat: 37.449, lng: 126.451 },
    { placeKey: 'K', date: '2026-12-25', order: 3, arrive: '9:05', depart: '10:05', lat: 34.432, lng: 135.230 },
    { placeKey: 'N', date: '2026-12-25', order: 4, arrive: '11:00', depart: '11:05', lat: 34.666, lng: 135.500 },
    { placeKey: 'Q', date: '2026-12-25', order: 5, arrive: '15:10', depart: '16:00', lat: 34.995, lng: 135.785 },
    { placeKey: 'H', date: '2026-12-25', order: 6, arrive: '20:35', depart: '20:50', lat: 34.671, lng: 135.499 },
    { placeKey: 'H', date: '2026-12-27', order: 1, arrive: '7:45', depart: '7:50', lat: 34.671, lng: 135.499 },
    { placeKey: 'B', date: '2026-12-27', order: 2, arrive: '20:50', depart: '31:00', lat: 34.705, lng: 135.491 },
    { placeKey: 'S', date: '2026-12-28', order: 1, arrive: '7:40', depart: '7:50', lat: 35.689, lng: 139.701 },
    { placeKey: 'Y', date: '2026-12-28', order: 2, arrive: '8:40', depart: '13:50', lat: 35.466, lng: 139.622 },
    { placeKey: 'T', date: '2026-12-28', order: 3, arrive: '15:00', depart: '15:20', lat: 35.728, lng: 139.793 },
    // 마지막 날: 일본 쪽 2곳, 한국 쪽 3곳
    { placeKey: 'T', date: '2027-01-03', order: 1, arrive: '6:00', depart: '6:30', lat: 35.728, lng: 139.793 },
    { placeKey: 'R', date: '2027-01-03', order: 2, arrive: '8:00', depart: '10:00', lat: 35.772, lng: 140.393 },
    { placeKey: 'I', date: '2027-01-03', order: 3, arrive: '12:30', depart: '13:10', lat: 37.449, lng: 126.451 },
    { placeKey: 'U', date: '2027-01-03', order: 4, arrive: '13:30', depart: '13:35', lat: 37.493, lng: 126.493 },
    { placeKey: 'G', date: '2027-01-03', order: 5, arrive: '15:00', depart: '15:00', lat: 37.55, lng: 126.95 },
  ],
  segments: [],
  overnight: [{ date: '2026-12-27', toDate: '2026-12-28', fromOrder: 2, toOrder: 1, mode: '수동', minutes: 0 }],
  users: [], visitedBy: {}, arrivedBy: {}, spend: {},
});

test('dayRoute: 밤버스는 떠나는 날 끝·도착하는 날 앞에 반대편 도시', () => {
  const v = buildView(farRaw(), null);
  assert.deepEqual(dayRoute(v, '2026-12-25').map(c => c.name), ['인천', '오사카', '교토', '오사카']);
  assert.deepEqual(dayRoute(v, '2026-12-27').map(c => c.name), ['오사카', '도쿄']);
  assert.deepEqual(dayRoute(v, '2026-12-28').map(c => c.name), ['오사카', '도쿄', '요코하마', '도쿄']);
  assert.deepEqual(dayRoute(v, '2027-01-03').map(c => c.name), ['도쿄', '인천', '서울']);
});

test('dayRouteMain·mainOrders: 첫 화면은 먼 이동으로 오가는 도시를 뺌', () => {
  const v = buildView(farRaw(), null);
  assert.deepEqual(v.home, [37.493, 126.493]);
  assert.deepEqual(Array.from(mainOrders(v, '2026-12-25')), [3, 4, 5, 6]);
  assert.deepEqual(dayRouteMain(v, '2026-12-25').map(c => c.name), ['오사카', '교토', '오사카']);
  assert.deepEqual(dayRouteMain(v, '2026-12-27').map(c => c.name), ['오사카']);
  assert.deepEqual(dayRouteMain(v, '2026-12-28').map(c => c.name), ['도쿄', '요코하마', '도쿄']);
  assert.deepEqual(dayRouteMain(v, '2027-01-03').map(c => c.name), ['도쿄']);   // 한국 쪽이 더 많아도 출발지 쪽이라 뺌
  // 도쿄부터 함께하는 사용자도 출발지는 여행 첫 장소(인천)
  const u = buildView(farRaw(), { id: 'X', from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(dayRouteMain(u, '2027-01-03').map(c => c.name), ['도쿄']);
  assert.deepEqual(dayRoute(u, '2026-12-28').map(c => c.name), ['도쿄', '요코하마', '도쿄']);   // 밤버스는 범위 밖
});

test('passThrough·passText: 들어간 곳과 나오는 곳이 다른 장소', () => {
  const p = { lat: 34.6665, lng: 135.5065, endLat: 34.6625, endLng: 135.5065 };   // 북쪽에서 들어가 남쪽으로 나옴
  assert.equal(passThrough(p), true);
  assert.equal(passThrough({ lat: 1, lng: 2, endLat: 1, endLng: 2 }), false);
  assert.equal(passThrough({ lat: 1, lng: 2, endLat: null, endLng: null }), false);
  assert.equal(passText(Object.assign({ inner: { min: 6, m: 450, est: false } }, p)), '남쪽으로 지나서 나옴 · 6분 · 450m');
  assert.equal(passText(p), '남쪽으로 지나서 나옴 · 약 7분 · 578m');   // 도보 경로 없으면 직선 × 1.3 어림
  assert.equal(passText({ lat: 34.67, lng: 135.5 }), '');
});

test('nowNext: 머무는 중 / 이동 중 / 오늘 끝', () => {
  const v = buildView(raw(), null);
  let r = nowNext(v, { date: '2026-12-25', min: 14 * 60 + 30 });
  assert.equal(r.cur.order, 2); assert.equal(r.next.order, 3); assert.equal(r.after, null);
  r = nowNext(v, { date: '2026-12-25', min: 15 * 60 + 10 });
  assert.equal(r.cur, null); assert.equal(r.next.order, 3);
  r = nowNext(v, { date: '2026-12-25', min: 20 * 60 });
  assert.equal(r.cur, null); assert.equal(r.next.date, '2026-12-26');   // 내일 첫 장소
});

test('dayDelay·predictedMin·remainMin: 도착 기록 뒤 장소는 체류·이동을 다시 굴려서 밀림', () => {
  const r = raw();
  r.arrivedBy.A['2026-12-25#2'] = '14:17';   // 12분 늦게 도착
  const v = buildView(r, r.users[0]);
  assert.equal(dayDelay(v, '2026-12-25').delay, 12);
  // 체류 60분(계획 14:05~15:05) → 15:17 → 5분 올림 15:20 출발, 이동 25분 → 15:45
  assert.equal(predictedMin(v, v.points[2]), 15 * 60 + 45);
  assert.equal(predictedMin(v, v.points[1]), null);   // 기록한 곳 자신은 예측 없음
  assert.equal(remainMin(v, v.points[2], { date: '2026-12-25', min: 15 * 60 }), 45);
  assert.equal(remainMin(v, v.points[3], { date: '2026-12-25', min: 15 * 60 }), null);   // 다른 날
});

test('stopStates: 지금·다음·지남', () => {
  const v = buildView(raw(), null);
  const s = stopStates(v, '2026-12-25', { date: '2026-12-25', min: 14 * 60 + 30 });
  assert.deepEqual([s.get(1), s.get(2), s.get(3)], ['past', 'now', 'next']);
  const t = stopStates(v, '2026-12-25', { date: '2026-12-25', min: 15 * 60 + 10 });
  assert.deepEqual([t.get(2), t.get(3)], ['past', 'next']);
  assert.equal(stopStates(v, '2026-12-25', { date: '2026-12-26', min: 0 }).get(3), 'past');
  assert.equal(stopStates(v, '2026-12-26', { date: '2026-12-25', min: 0 }).get(1), 'future');
});

test('일정 종료(도착~종료): 바로 지남 처리, 다음 장소로 전환, 지연 예측은 종료 시각 기준', () => {
  const r = raw();
  r.arrivedBy.A['2026-12-25#2'] = '14:05~14:35';   // 계획 출발 15:05보다 30분 일찍 종료
  const v = buildView(r, r.users[0]);
  assert.equal(arrivedAt(v, v.points[1]), '14:05');
  assert.equal(departedAt(v, v.points[1]), '14:35');
  assert.equal(dayDelay(v, '2026-12-25').delay, -30);
  assert.equal(predictedMin(v, v.points[2]), 15 * 60);   // 15:30 - 30분 = 15:00
  const now = { date: '2026-12-25', min: 14 * 60 + 40 };
  const nn = nowNext(v, now);
  assert.equal(nn.cur, null);
  assert.equal(nn.next.order, 3);
  const st = stopStates(v, '2026-12-25', now);
  assert.deepEqual([st.get(1), st.get(2), st.get(3)], ['past', 'past', 'next']);
});

// 1/1처럼: 숙소 6:00 → 이시하마(도보) → 하시바(대중교통) → 점심 12:00 고정 → 카페
const day = () => ({
  dates: ['2027-01-01'], places: [], weather: {}, walk: {}, overnight: [],
  points: [
    { date: '2027-01-01', order: 1, place: '숙소', stay: 0, fixed: '06:00', arrive: '6:00', depart: '6:00' },
    { date: '2027-01-01', order: 2, place: '이시하마', stay: 20, fixed: '', arrive: '6:25', depart: '6:45' },
    { date: '2027-01-01', order: 3, place: '하시바', stay: 20, fixed: '', arrive: '6:55', depart: '7:15' },
    { date: '2027-01-01', order: 4, place: '점심', stay: 60, fixed: '12:00', arrive: '11:30', depart: '13:00', slack: 30 },
    { date: '2027-01-01', order: 5, place: '카페', stay: 30, fixed: '', arrive: '13:10', depart: '13:40' },
  ],
  segments: [],
  users: [{ id: 'A', from: '2027-01-01', to: '2027-01-01', canEdit: true }],
  visitedBy: { A: {} }, arrivedBy: { A: {} }, spend: {},
});

test('predictDay: 고정 시각에서 어긋남이 흡수됨, 그 뒤는 원래 계획 그대로', () => {
  const r = day();
  r.arrivedBy.A['2027-01-01#2'] = '6:40';   // 15분 늦음
  const v = buildView(r, r.users[0]);
  const t = predictDay(v, '2027-01-01').times;
  assert.deepEqual(t.get(2), { arr: 400, dep: 420 });          // 6:40~7:00
  assert.deepEqual(t.get(3), { arr: 430, dep: 450 });          // 7:10~7:30
  assert.equal(predictedMin(v, v.points[3]), 11 * 60 + 45);    // 7:30 + 이동 255 → 11:45 (그래도 12:00 전)
  assert.equal(t.get(4).dep, 13 * 60);                         // 12:00 고정에 시작 → 13:00 출발 그대로
  assert.equal(predictedMin(v, v.points[4]), 13 * 60 + 10);    // 카페는 계획과 같음 → 화면에 "예상" 안 나옴
});

test('predictDay: 고정 시각을 넘기면 그 뒤도 밀림, 일찍 끝나면 당겨짐', () => {
  const r = day();
  r.arrivedBy.A['2027-01-01#3'] = '7:05~7:50';   // 하시바 35분 늦게 종료
  let v = buildView(r, r.users[0]);
  assert.equal(predictedMin(v, v.points[3]), 12 * 60 + 5);     // 7:50 + 255 = 12:05 (고정 12:00 넘김)
  assert.equal(predictedMin(v, v.points[4]), 13 * 60 + 15);    // 12:05+60 → 13:05, 이동 10 → 13:15
  r.arrivedBy.A['2027-01-01#3'] = '6:50~7:00';   // 15분 일찍 종료
  v = buildView(r, r.users[0]);
  assert.equal(predictedMin(v, v.points[3]), 11 * 60 + 15);
  assert.equal(predictedMin(v, v.points[4]), 13 * 60 + 10);    // 점심 12:00 고정이라 그대로
});

test('predictDay: 서버 올림 단위(round.min) 따름', () => {
  const r = day();
  r.round = { min: 1 };
  r.arrivedBy.A['2027-01-01#2'] = '6:27';
  const v = buildView(r, r.users[0]);
  assert.deepEqual(predictDay(v, '2027-01-01').times.get(2), { arr: 387, dep: 407 });   // 올림 없이 6:47
});

test('recordDiff: 자정 넘긴 기록', () => {
  assert.equal(recordDiff({ arrive: '23:50', depart: '24:30' }, '0:10', null), 20);
  assert.equal(recordDiff({ arrive: '25:10', depart: '25:40' }, '1:05', null), -5);
  assert.equal(recordDiff({ arrive: '23:50', depart: '24:30' }, '23:50', '0:20'), -10);
  assert.equal(recordDiff({ arrive: '', depart: '' }, '10:00', null), null);
});

test('replanCue·replanAnchor: 10분 넘게 어긋나고 뒤에 장소가 남았을 때만', () => {
  const r = day();
  r.arrivedBy.A['2027-01-01#2'] = '6:31';
  let v = buildView(r, r.users[0]);
  assert.equal(replanCue(v, '2027-01-01'), null);   // 6분
  r.arrivedBy.A['2027-01-01#2'] = '6:25~6:' + (45 - REPLAN_MIN);
  v = buildView(r, r.users[0]);
  const c = replanCue(v, '2027-01-01');
  assert.equal(c.order, 2); assert.equal(c.delay, -10); assert.equal(c.dep, true); assert.equal(c.rest, 3);
  assert.deepEqual(replanAnchor(v, c.p), { order: 2, arrive: '6:25', depart: '6:35' });
  r.arrivedBy.A = { '2027-01-01#5': '14:00' };     // 마지막 장소는 뒤가 없음
  assert.equal(replanCue(buildView(r, r.users[0]), '2027-01-01'), null);
});

test('missedBefore: 뒤 장소에 도착하면 앞에서 안 누른 장소도 도착·도장을 채움', () => {
  const D = '2027-01-01';
  const run = (arrived, visited, order, at) => {
    const r = day();
    r.arrivedBy.A = arrived; r.visitedBy.A = visited;
    const v = buildView(r, r.users[0]);
    return missedBefore(v, v.points[order - 1], at).map(x => [x.p.order, x.arrive, x.visit]);
  };
  // 아무것도 안 누르고 4번 도착: 1~3번을 계획 시각으로
  assert.deepEqual(run({}, {}, 4, '12:05'), [[1, '06:00', true], [2, '06:25', true], [3, '06:55', true]]);
  // 앞 기록이 늦었으면 그만큼 밀린 시각으로
  assert.deepEqual(run({ [D + '#2']: '6:40~7:00' }, { [D + '#1']: 1, [D + '#2']: 1 }, 4, '12:05'), [[1, '06:00', false], [3, '07:10', true]]);
  // 계획보다 훨씬 일찍 왔으면 마지막 기록과 지금 사이로 (지금보다 늦은 시각은 안 적음)
  assert.deepEqual(run({ [D + '#1']: '6:00' }, { [D + '#1']: 1 }, 4, '06:33'), [[2, '06:03', true], [3, '06:06', true]]);
  // 도착은 있고 도장만 없으면 도장만, 다 있거나 첫 장소면 할 것 없음
  assert.deepEqual(run({ [D + '#1']: '6:00' }, {}, 2, '06:25'), [[1, null, true]]);
  assert.deepEqual(run({ [D + '#1']: '6:00' }, { [D + '#1']: 1 }, 2, '06:25'), []);
  assert.deepEqual(run({}, {}, 1, '06:00'), []);
});

test('missedBefore: 자정 넘긴 날도 앞뒤 시각이 안 뒤집힘', () => {
  const r = day();
  r.points = [
    { date: '2027-01-01', order: 1, place: '식당', stay: 60, arrive: '22:30', depart: '23:30' },
    { date: '2027-01-01', order: 2, place: '신사', stay: 30, arrive: '23:50', depart: '24:20' },
    { date: '2027-01-01', order: 3, place: '숙소', stay: 0, arrive: '24:40', depart: '24:40' },
  ];
  r.arrivedBy.A = { '2027-01-01#1': '22:50~23:50' }; r.visitedBy.A = { '2027-01-01#1': 1 };
  const v = buildView(r, r.users[0]);
  assert.deepEqual(missedBefore(v, v.points[2], '01:05').map(x => [x.p.order, x.arrive]), [[2, '00:10']]);
});

test('reapplyAnchor: 체류를 바꿔 실시간 계산이 풀리면 마지막 기록 기준으로 다시 맞춤', () => {
  const D = '2027-01-01', live = { [D]: { by: 'A', order: 2, arrive: '6:40', depart: '' } };
  const v = (mut) => { const r = day(); mut(r); return buildView(r, r.users[0]); };
  const before = v(r => { r.live = live; r.arrivedBy.A = { [D + '#2']: '6:40' }; });
  // 그 뒤 3번에 도착해 기록 → 옛 기준(2번)이 아니라 마지막 기록(3번) 기준
  const after = v(r => { r.live = {}; r.arrivedBy.A = { [D + '#2']: '6:40', [D + '#3']: '7:20' }; });
  assert.deepEqual(reapplyAnchor(before, after, D), { order: 3, arrive: '7:20', depart: '' });
  // 실시간이 아니었거나, 아직 살아 있거나, 남은 장소가 없으면 안 함
  assert.equal(reapplyAnchor(v(r => { r.live = {}; }), after, D), null);
  assert.equal(reapplyAnchor(before, before, D), null);
  assert.equal(reapplyAnchor(before, v(r => { r.live = {}; r.arrivedBy.A = { [D + '#5']: '14:00' }; }), D), null);
  // 내 기록이 없으면(친구가 계산한 것) 옛 기준 장소를 이름으로 찾음
  const p2 = before.points.find(p => p.order === 2).place;
  const moved = v(r => { r.live = {}; r.arrivedBy.A = {}; r.points = r.points.map(p => (p.order >= 2 ? Object.assign({}, p, { order: p.order + 1 }) : p)); });
  assert.equal(moved.points.find(p => p.order === 3).place, p2);
  assert.deepEqual(reapplyAnchor(before, moved, D), { order: 3, arrive: '6:40', depart: '' });
});

test('실시간 계산이 적용된 날: 기록이 새 시각과 같으면 예측·권함 없음', () => {
  const r = day();
  r.live = { '2027-01-01': { by: 'A', at: '2027-01-01 06:42', order: 2, arrive: '6:40', depart: '' } };
  r.points[1] = Object.assign({}, r.points[1], { arrive: '6:40', depart: '7:00', plan: { arrive: '6:25', depart: '6:45' } });
  r.points[2] = Object.assign({}, r.points[2], { arrive: '7:10', depart: '7:30', plan: { arrive: '6:55', depart: '7:15' } });
  r.arrivedBy.A['2027-01-01#2'] = '6:40';
  const v = buildView(r, r.users[0]);
  assert.equal(dayDelay(v, '2027-01-01').delay, 0);
  assert.equal(replanCue(v, '2027-01-01'), null);
  assert.equal(predictedMin(v, v.points[2]), 7 * 60 + 10);
  assert.equal(v.live['2027-01-01'].order, 2);
});

test('daySpend·dayFare·dayActual·planPerYen', () => {
  const v = buildView(raw(), null);
  assert.deepEqual(daySpend(v, '2026-12-25'), { total: 16000, paid: 6000, left: 10000 });
  assert.deepEqual(dayFare(v, '2026-12-25'), { sum: 740, missing: 0 });
  assert.equal(planPerYen({ yen: 1000, per: 4255, perCur: '¥', perOrig: 500 }, 8.51), 500);
  assert.equal(planPerYen({ yen: 1000, per: 8510, perCur: '₩', perOrig: 8510 }, 8.51), 1000);
  assert.equal(planPerYen({ yen: 1200 }, 8.51), 1200);
  const r = raw();
  r.rate = 8.51;
  r.points = [{ placeKey: 'P1', date: '2026-12-25', order: 1, place: '호빵맨 박물관', yen: 1000, per: 4255, perCur: '¥', perOrig: 500, budgetId: 'B40' }];
  r.spend = { '2026-12-25#1': { amount: 400 } };
  assert.deepEqual(dayActual(buildView(r, null), '2026-12-25'), { actual: 400, plan: 500, has: true });
});

test('lastTrain: 여유 30분 미만이면 빠듯, 오늘이면 남은 시간', () => {
  const seg = { date: '2026-12-25', dep: '23:20', last: '23:40' };
  assert.equal(lastTrain(seg, { date: '2026-12-24', min: 0 }).level, 'tight');
  assert.match(lastTrain(seg, { date: '2026-12-25', min: 23 * 60 }).text, /막차까지 40분/);
  assert.equal(lastTrain(seg, { date: '2026-12-25', min: 23 * 60 + 50 }).level, 'over');
  assert.equal(lastTrain({ date: '2026-12-25', dep: '20:00', last: '-' }), null);
  assert.equal(lastTrain({ date: '2026-12-25', dep: '20:00', last: '0:15 (+1)' }, { date: '2026-12-24', min: 0 }).level, 'info');
});

// 12/31 밤 새해 참배 → 숙소 (자정 넘김), 12/27 야간버스 (교통 장소에 밤새 머묾으로 적음)
const lateRaw = () => ({
  dates: ['2026-12-27', '2026-12-28', '2026-12-31', '2027-01-01'],
  places: [
    { key: 'B', name: '윌러 버스터미널', type: '교통', city: '오사카' },
    { key: 'S', name: '신주쿠 터미널', type: '교통', city: '도쿄' },
    { key: 'J', name: '메이지 신궁', type: '관광지', city: '도쿄' },
    { key: 'H', name: '숙소', type: '숙소', city: '도쿄' },
  ],
  points: [
    { placeKey: 'B', date: '2026-12-27', order: 1, place: '윌러 버스터미널', arrive: '20:50', depart: '31:00', stay: 570 },
    { placeKey: 'S', date: '2026-12-28', order: 1, place: '신주쿠 터미널', arrive: '7:40', depart: '7:50' },
    { placeKey: 'H', date: '2026-12-31', order: 1, place: '숙소', arrive: '21:00', depart: '23:20' },
    { placeKey: 'J', date: '2026-12-31', order: 2, place: '메이지 신궁', arrive: '24:00', depart: '25:00' },
    { placeKey: 'H', date: '2026-12-31', order: 3, place: '숙소', arrive: '25:40', depart: '25:40' },
    { placeKey: 'H', date: '2027-01-01', order: 1, place: '숙소', arrive: '10:00', depart: '10:30' },
  ],
  segments: [], overnight: [], users: [], visitedBy: {}, arrivedBy: {}, spend: {},
});

test('tripClock: 전날 일정이 자정을 넘겨 이어지는 동안은 전날 + 24시 넘긴 분', () => {
  const v = buildView(lateRaw(), null);
  assert.equal(dayEndMin(v, '2026-12-31'), 1540);
  assert.deepEqual(tripClock(v, { date: '2027-01-01', min: 30 }), { date: '2026-12-31', min: 1470 });
  assert.deepEqual(tripClock(v, { date: '2027-01-01', min: 100 }), { date: '2026-12-31', min: 1540 });   // 1:40 숙소 도착까지
  assert.deepEqual(tripClock(v, { date: '2027-01-01', min: 101 }), { date: '2027-01-01', min: 101 });
  assert.deepEqual(tripClock(v, { date: '2026-12-31', min: 600 }), { date: '2026-12-31', min: 600 });
  // 1/1 0:30: 지금은 참배 중, 다음은 숙소, 12/31 줄은 아직 안 지남
  const t = tripClock(v, { date: '2027-01-01', min: 30 });
  const nn = nowNext(v, t);
  assert.equal(nn.cur.place, '메이지 신궁');
  assert.equal(nn.next.place, '숙소');
  assert.equal(nn.next.order, 3);
  const st = stopStates(v, '2026-12-31', t);
  assert.deepEqual([st.get(1), st.get(2), st.get(3)], ['past', 'now', 'next']);
  assert.equal(remainMin(v, nn.next, t), 70);
});

test('야간버스: 12/28 1:00은 전날(12/27) 버스 타는 중', () => {
  const v = buildView(lateRaw(), null);
  const t = tripClock(v, { date: '2026-12-28', min: 60 });
  assert.deepEqual(t, { date: '2026-12-27', min: 1500 });
  const nn = nowNext(v, t);
  assert.equal(nn.cur.place, '윌러 버스터미널');
  assert.equal(nn.next.place, '신주쿠 터미널');
  assert.equal(nightRide(v, nn.cur), true);
  assert.equal(nightRide(v, v.points.find(p => p.placeKey === 'J')), false);
  // 7:01부터는 그날(12/28)
  assert.deepEqual(tripClock(v, { date: '2026-12-28', min: 421 }), { date: '2026-12-28', min: 421 });
});

test('lastTrain: 자정 넘어 전날 일정이 이어지는 중이면 막차 경고도 이어짐', () => {
  const seg = { date: '2026-12-31', dep: '23:30', last: '0:15 (+1)' };
  assert.match(lastTrain(seg, { date: '2026-12-31', min: 1445 }).text, /막차까지 10분 \(익일 0:15까지 출발\)/);
  assert.equal(lastTrain(seg, { date: '2026-12-31', min: 1460 }).level, 'over');
  assert.match(lastTrain(seg, { date: '2026-12-30', min: 0 }).text, /막차 타려면 익일 0:15까지 출발, 여유 45분/);
});

test('innerPath·exitPoint·passText: 시작 → 경유1 → 경유2 → 종착 (빈 곳은 건너뜀)', () => {
  const s = { lat: 34.6837, lng: 135.8318 };
  // 종착점 없이 경유만 → 마지막 경유점에서 나옴
  const v1 = Object.assign({ via: [[34.685047, 135.843012]] }, s);
  assert.deepEqual(innerPath(v1), [[34.6837, 135.8318], [34.685047, 135.843012]]);
  assert.deepEqual(exitPoint(v1), [34.685047, 135.843012]);
  assert.equal(passThrough(v1), true);
  assert.equal(exitsElsewhere(v1), true);
  assert.match(passText(v1), /^동쪽으로 지나서 나옴 \(1곳 들름\) · 약 \d+분 · /);
  // 종착점을 시작점과 같게 → 들렀다 돌아옴, 나오는 곳 네모 없음
  const back = Object.assign({ endLat: s.lat, endLng: s.lng }, v1);
  assert.deepEqual(innerPath(back), [[34.6837, 135.8318], [34.685047, 135.843012], [34.6837, 135.8318]]);
  assert.equal(exitsElsewhere(back), false);
  assert.deepEqual(exitPoint(back), [34.6837, 135.8318]);
  assert.equal(passText(Object.assign({ inner: { min: 25, m: 1900, est: false } }, back)), '1곳 들렀다 돌아옴 · 25분 · 1.9km');
  // 경유 둘 + 종착점
  const thru = { lat: 34.6665, lng: 135.5065, endLat: 34.6625, endLng: 135.5065, via: [[34.6645, 135.5070], [34.6635, 135.5060]] };
  assert.equal(innerPath(thru).length, 4);
  assert.deepEqual(exitPoint(thru), [34.6625, 135.5065]);
  assert.equal(passText(Object.assign({ inner: { min: 8, m: 600, est: false } }, thru)), '남쪽으로 지나서 나옴 (2곳 들름) · 8분 · 600m');
  // 경유·종착 없음 / 이상한 경유 값 → 장소 안 걷기 없음, 시작점에서 나옴
  assert.equal(innerPath(Object.assign({ via: [[null, 1], 'x'] }, s)), null);
  assert.equal(innerPath(Object.assign({ via: [] }, s)), null);
  assert.deepEqual(exitPoint(s), [34.6837, 135.8318]);
  assert.equal(passThrough(s), false);
});

test('weatherTips: 강수확률·눈·영하·일교차 기준 우산/복장 팁 생성', () => {
  assert.deepEqual(weatherTips(null), []);
  const modRain = weatherTips({ code: 3, min: 7, max: 14, pop: 47 });
  assert.equal(modRain[0].icon, 'umbrella');
  assert.equal(modRain[0].text, '접이식 우산');   // 비 확률은 배지에만 (같은 숫자 두 번 안 보이게)
  assert.match(modRain[1].text, /가벼운 코트/);

  const heavyCold = weatherTips({ code: 63, min: -1, max: 6, pop: 80 });
  assert.equal(heavyCold[0].text, '우산 꼭 챙기기');
  assert.ok(heavyCold.every(t => !/%/.test(t.text)));
  assert.equal(heavyCold[1].icon, 'cold');
  assert.match(heavyCold[1].text, /방한 외투/);

  const snowGap = weatherTips({ code: 73, min: 6, max: 17, pop: 60 });
  assert.equal(snowGap[0].kind, 'snow');
  assert.match(snowGap[0].text, /눈 예보/);
  assert.match(snowGap[1].text, /일교차 11°/);
});

test('weatherFx: 비·눈 예보만 연출, 비 확률 30% 아래는 안 함, 센 비·많은 눈은 heavy', () => {
  assert.equal(weatherFx(null), null);
  assert.equal(weatherFx({ code: 0, pop: 0 }), null);          // 맑음
  assert.equal(weatherFx({ code: 3, pop: 50 }), null);         // 흐림 (확률이 높아도 코드가 비가 아니면 안 함)
  assert.equal(weatherFx({ code: 61, pop: 20 }), null);        // 약한 비지만 확률 낮음
  assert.deepEqual(weatherFx({ code: 61, pop: 30 }), { kind: 'rain', heavy: false });
  assert.deepEqual(weatherFx({ code: 53 }), { kind: 'rain', heavy: false });   // 이슬비, 확률 모름
  assert.deepEqual(weatherFx({ code: 65, pop: 90 }), { kind: 'rain', heavy: true });
  assert.deepEqual(weatherFx({ code: 81, pop: 60 }), { kind: 'rain', heavy: true });
  assert.deepEqual(weatherFx({ code: 95, pop: 70 }), { kind: 'rain', heavy: true });  // 뇌우
  assert.deepEqual(weatherFx({ code: 71, pop: 40 }), { kind: 'snow', heavy: false });
  assert.deepEqual(weatherFx({ code: 75, pop: 80 }), { kind: 'snow', heavy: true });
  assert.deepEqual(weatherFx({ code: 85, pop: 50 }), { kind: 'snow', heavy: false });
});

// 서버가 주는 도시별 날씨 (12/25: 오사카 지나서 교토에 오래 머묾)
const wx = (osaka, kyoto, extra) => Object.assign({
  code: 3, min: 2, max: 9.8, pop: Math.max(osaka.rain, osaka.snow, kyoto.rain, kyoto.snow), city: '교토',
  cities: [Object.assign({ city: '오사카', code: 3, min: 4.7, max: 9.4 }, osaka), Object.assign({ city: '교토', code: 3, min: 2, max: 9.8 }, kyoto)],
}, extra || {});

test('wxLine: 기온은 가장 오래 머무는 도시, 비·눈은 30% 넘는 도시마다', () => {
  // 둘 다 30% 넘음 → 둘 다, 다니는 순서로
  let l = wxLine(wx({ rain: 31, snow: 0 }, { rain: 40, snow: 0 }));
  assert.equal(wxTempText(l), '교토 2° / 10°');
  assert.equal(wxTempText(l, true), '2° / 10°');
  assert.equal(wxWetText(l), '오사카 비 31% · 교토 비 40%');
  // 한 곳만 → 그곳만 (오래 머무는 곳이 아니어도)
  l = wxLine(wx({ rain: 45, snow: 0 }, { rain: 20, snow: 0 }));
  assert.equal(wxWetText(l), '오사카 비 45%');
  // 아무 데도 30% 안 됨 → 오래 머무는 도시 것 하나
  l = wxLine(wx({ rain: 29, snow: 0 }, { rain: 20, snow: 0 }));
  assert.equal(wxWetText(l), '교토 비 20%');
  // 눈
  l = wxLine(wx({ rain: 0, snow: 0 }, { rain: 5, snow: 40 }));
  assert.equal(wxWetText(l), '교토 눈 40%');
  l = wxLine(wx({ rain: 0, snow: 0 }, { rain: 35, snow: 20 }));
  assert.equal(wxWetText(l), '교토 비 35% 눈 20%');
});

test('wxLine: 도시 하나인 날은 이름 없이, 예전 모양({ code, min, max, pop })도 읽음', () => {
  const one = { code: 61, min: 3, max: 9, pop: 40, city: '도쿄', cities: [{ city: '도쿄', code: 61, min: 3, max: 9, rain: 40, snow: 0 }] };
  let l = wxLine(one);
  assert.equal(l.multi, false);
  assert.equal(wxTempText(l), '3° / 9°');
  assert.equal(wxWetText(l), '비 40%');
  l = wxLine({ code: 3, min: 1.6, max: 8.4, pop: 39 });
  assert.equal(wxTempText(l), '2° / 8°');
  assert.equal(wxWetText(l), '비 39%');
  assert.equal(wxLine(null), null);
  assert.deepEqual(wxCities({ code: 3, min: 1, max: 5 }), [{ city: '', code: 3, min: 1, max: 5, rain: null, snow: null }]);
  assert.equal(wxPrecip({ rain: null, snow: null }), '');
  assert.equal(wxPrecip({ rain: 3, snow: 2 }), '비 3%');
});

test('weatherFx·weatherTips: 도시 중 한 곳이라도 비·눈이면', () => {
  // 교토는 흐림, 오사카에 비 예보 31% → 비
  assert.deepEqual(weatherFx(wx({ code: 61, rain: 31, snow: 0 }, { rain: 20, snow: 0 })), { kind: 'rain', heavy: false });
  // 오사카 비 예보지만 29% → 없음
  assert.equal(weatherFx(wx({ code: 61, rain: 29, snow: 0 }, { rain: 20, snow: 0 })), null);
  // 한 곳 비, 한 곳 많은 눈 → 눈, heavy
  assert.deepEqual(weatherFx(wx({ code: 63, rain: 60, snow: 0 }, { code: 75, rain: 0, snow: 70 })), { kind: 'snow', heavy: true });
  // 비 예보 코드인데 머무는 동안은 눈 확률이 더 높음 → 눈
  assert.deepEqual(weatherFx(wx({ rain: 0, snow: 0 }, { code: 61, rain: 10, snow: 45 })), { kind: 'snow', heavy: false });
  // 눈 30% 넘는 도시가 있으면 눈 팁
  assert.equal(weatherTips(wx({ rain: 0, snow: 0 }, { rain: 5, snow: 40 }))[0].kind, 'snow');
  assert.equal(weatherTips(wx({ rain: 10, snow: 0 }, { rain: 5, snow: 0 })).some(t => t.kind === 'snow' || t.kind === 'rain'), false);
});
