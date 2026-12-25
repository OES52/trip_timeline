import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { myTodos, ddayText, bookingDates, bookingDateText, bookingPoint, bookingsFor, dayBookings, myBookings, phoneOf, lodgings, canShow, badgeCount } from './extras.js';

const raw = () => ({
  dates: ['2026-12-25', '2026-12-26'],
  places: [
    { key: 'H', name: '헨나호텔 오사카 난바', type: '숙소', ja: '変なホテル大阪 なんば', addr: '大阪府大阪市中央区' },
    { key: 'K', name: '간사이 공항', type: '교통' },
    { key: 'N', name: '난바역', type: '교통' },
  ],
  points: [
    { placeKey: 'K', date: '2026-12-25', order: 1, place: '간사이 공항', arrive: '9:30', depart: '10:00' },
    { placeKey: 'N', date: '2026-12-25', order: 2, place: '난바역', arrive: '11:15', depart: '11:20' },
    { placeKey: 'H', date: '2026-12-25', order: 3, place: '헨나호텔 오사카 난바', arrive: '11:30', depart: '12:00' },
    { placeKey: 'H', date: '2026-12-26', order: 1, place: '헨나호텔 오사카 난바', arrive: '7:00', depart: '7:00' },
  ],
  segments: [], overnight: [],
  todos: [
    { key: 'T1', date: '2026-11-25', time: '', text: '라피트 예약', who: [], done: false },
    { key: 'T2', date: '2026-12-05', time: '10:50', text: '코미케 티켓', who: ['OES'], done: false },
    { key: 'T3', date: '2026-12-20', time: '', text: '환전', who: ['KanoC'], done: true },
  ],
  bookings: [
    { key: 'R2', date: '2026-12-25', order: 1, place: '', title: '라피트 β', no: 'AB12', images: [], who: [] },
    { key: 'R3', date: '2026-12-25', order: null, place: '헨나', title: '호텔', no: '9', images: [], who: [] },
    { key: 'R4', date: '', order: null, place: '', title: '여행자 보험', no: 'X', images: [], who: ['OES'] },
    { key: 'R5', date: '2027-01-02', order: null, place: '', title: '범위 밖', no: 'Y', images: [], who: [] },
  ],
});

test('할 일: 누구가 비었거나 그 사람만, D-day 글', () => {
  const v = buildView(raw(), null);
  assert.deepEqual(myTodos(v, 'OES').map(t => t.key), ['T1', 'T2']);
  assert.deepEqual(myTodos(v, 'KanoC').map(t => t.key), ['T1', 'T3']);
  assert.equal(ddayText('2026-11-25', '2026-11-15'), 'D-10');
  assert.equal(ddayText('2026-11-25', '2026-11-25'), '오늘');
  assert.equal(ddayText('2026-11-25', '2026-11-27'), '2일 지남');
  assert.equal(ddayText('', '2026-11-27'), '');
});

test('예약: 장소 추가로 번호가 밀려도 장소 이름을 따라감 (같은 이름이 여럿이면 적힌 순서에 가까운 곳)', () => {
  const d = raw();
  const add = (order, place) => ({ placeKey: 'X', date: '2026-12-25', order, place, arrive: '12:00', depart: '12:10' });
  d.points = [add(1, '숙소'), add(2, '카페'), add(3, '식당'), add(4, '세븐일레븐'), add(5, '신사'), add(6, '세븐일레븐')];
  d.bookings = [
    { key: 'R2', date: '2026-12-25', order: 2, place: '식당', title: '식당 예약', images: [], who: [] },      // 카페가 끼어들어 2 → 3
    { key: 'R3', date: '2026-12-25', order: 5, place: '세븐일레븐', title: '특급 표', images: [], who: [] },  // 원래 두 번째(5번) → 6번
    { key: 'R4', date: '2026-12-25', order: 5, place: '없는 이름', title: '그 밖', images: [], who: [] },     // 이름을 못 찾으면 순서대로
  ];
  const v = buildView(d, { id: 'OES', from: '2026-12-25', to: '2027-01-01', hasPin: true });
  const at = k => bookingPoint(v, v.bookings.find(b => b.key === k), '2026-12-25').order;
  assert.equal(at('R2'), 3);
  assert.equal(at('R3'), 6);
  assert.equal(at('R4'), 5);
  assert.deepEqual(bookingsFor(v, v.points[1], 'OES'), []);   // 끼어든 카페에는 안 붙음
});

test('예약: 순서로, 순서가 없으면 장소 이름으로 그날 일정에 붙음', () => {
  const v = buildView(raw(), { id: 'OES', from: '2026-12-25', to: '2027-01-01', hasPin: true });
  const r = id => v.bookings.find(b => b.key === id);
  assert.equal(bookingPoint(v, r('R2')).order, 1);
  assert.equal(bookingPoint(v, r('R3')).order, 3);   // 같은 날 첫 "헨나"
  assert.equal(bookingPoint(v, r('R4')), null);
  assert.deepEqual(bookingsFor(v, v.points[2], 'OES').map(b => b.key), ['R3']);
  // 목록: 날짜 순, 날짜 없는 건 뒤, 볼 수 있는 날짜 밖(1/2)은 뺌, 다른 사람 것도 뺌
  assert.deepEqual(myBookings(v, 'OES').map(x => x.b.key), ['R2', 'R3', 'R4']);
  assert.deepEqual(myBookings(v, 'KanoC').map(x => x.b.key), ['R2', 'R3']);
  assert.deepEqual(myBookings(v, 'OES', '2026-12-26').map(x => x.b.key), ['R4']);
});

test('비상 연락처 줄에서 전화번호, 숙소 목록, 보여주기 가능', () => {
  assert.deepEqual(phoneOf('여행자 보험 OO화재 24시간 +82-2-1234-5678'), { text: '여행자 보험 OO화재 24시간 +82-2-1234-5678', tel: '+82212345678' });
  assert.equal(phoneOf('호텔 체크인 15시').tel, '');
  const v = buildView(raw(), null);
  assert.deepEqual(lodgings(v).map(p => p.key), ['H']);
  assert.equal(canShow(v.placeByKey.get('H')), true);
  assert.equal(canShow(v.placeByKey.get('K')), false);
  // 출발지(한국) 역·공항은 일본어 칸이 채워져 있어도 카드 없음
  assert.equal(canShow({ key: 'U', name: '운서역', ja: 'Unseo station', addr: '大韓民国 仁川広域市' }), false);
});

test('여러 날 패스·종일 티켓: 기간 내 매일 상단 고정, 마지막 날까지 목록 유지', () => {
  const data = raw();
  data.dates = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'];
  data.bookings.push(
    { key: 'R6', date: '2026-12-26', dates: ['2026-12-26', '2026-12-27'], order: null, place: '', title: '오사카 주유패스 2일권', no: '', link: 'https://pass.example', images: [], memo: '', who: [] },
    { key: 'R7', date: '2026-12-26', dates: ['2026-12-26', '2026-12-28'], order: null, place: '', title: '떨어진 날 티켓', no: '', link: 'https://t.example', images: [], memo: '', who: ['OES'] },
  );
  const v = buildView(data, { id: 'OES', from: '2026-12-25', to: '2027-01-01', hasPin: true });
  const r = id => v.bookings.find(b => b.key === id);

  assert.deepEqual(bookingDates(r('R2')), ['2026-12-25']);
  assert.deepEqual(bookingDates(r('R6')), ['2026-12-26', '2026-12-27']);
  assert.equal(bookingDateText(r('R2')), '12/25 (금)');
  assert.equal(bookingDateText(r('R6')), '12/26 (토) ~ 12/27 (일)');
  assert.equal(bookingDateText(r('R7')), '12/26 (토), 12/28 (월)');
  assert.equal(bookingDateText(r('R4')), '');

  // 12/25: R2·R3는 특정 일정에 붙으므로 상단 고정 없음
  assert.deepEqual(dayBookings(v, '2026-12-25', 'OES').map(b => b.key), []);
  // 12/26: R6·R7 모두 상단 고정 (KanoC는 R6만)
  assert.deepEqual(dayBookings(v, '2026-12-26', 'OES').map(b => b.key), ['R6', 'R7']);
  assert.deepEqual(dayBookings(v, '2026-12-26', 'KanoC').map(b => b.key), ['R6']);
  // 12/27: R6만 계속 상단 고정
  assert.deepEqual(dayBookings(v, '2026-12-27', 'OES').map(b => b.key), ['R6']);
  assert.deepEqual(dayBookings(v, '2026-12-28', 'OES').map(b => b.key), ['R7']);

  // 목록: 12/27에도 R6(26~27)은 아직 살아 있고, 12/28에는 사라짐
  assert.deepEqual(myBookings(v, 'OES', '2026-12-27').map(x => x.b.key), ['R6', 'R7', 'R4']);
  assert.deepEqual(myBookings(v, 'OES', '2026-12-28').map(x => x.b.key), ['R7', 'R4']);
  assert.deepEqual(myBookings(v, 'OES', '2026-12-29').map(x => x.b.key), ['R4']);

  // 사용자 범위 밖 날짜에는 상단 고정 안 뜸 (Keiz: 12/28~)
  const vk = buildView(data, { id: 'Keiz', from: '2026-12-28', to: '2027-01-03', hasPin: true });
  assert.deepEqual(dayBookings(vk, '2026-12-26', 'Keiz'), []);
});

test('badgeCount: 안 보낸 기록 + 못 보낸 기록 + 오늘까지인 안 끝낸 할 일', () => {
  const todos = [
    { date: '2026-12-24', done: false },   // 지난 것: 셈
    { date: '2026-12-25', done: false },   // 오늘: 셈
    { date: '2026-12-25', done: true },    // 끝냄: 뺌
    { date: '2026-12-26', done: false },   // 내일: 뺌
    { date: '', done: false },             // 날짜 없음: 뺌
  ];
  assert.equal(badgeCount({ pending: 2, failed: 1, todos, today: '2026-12-25' }), 5);
  assert.equal(badgeCount({ todos: [], today: '2026-12-25' }), 0);
});

test('예약: PIN이 없는 사용자(Guest)와 아직 안 고른 사람에게는 어디에도 안 보임', () => {
  const guest = { id: 'Guest', from: '2026-12-25', to: '2027-01-03', hasPin: false };
  for (const u of [guest, null]) {
    const v = buildView(Object.assign(raw(), { bookingsLocked: true }), u);
    assert.deepEqual(v.bookings, []);
    assert.equal(v.bookingsLocked, false);   // "PIN을 넣으면 보임" 안내도 안 함
    assert.deepEqual(bookingsFor(v, v.points[0], 'Guest'), []);
    assert.deepEqual(dayBookings(v, '2026-12-25', 'Guest'), []);
    assert.deepEqual(myBookings(v, 'Guest'), []);
  }
});

test('예약: PIN이 있는 사용자인데 서버가 예약을 빼고 보냈으면 PIN을 물어볼 수 있게 알림', () => {
  const u = { id: 'OES', from: '2026-12-25', to: '2027-01-03', hasPin: true };
  assert.equal(buildView(Object.assign(raw(), { bookings: [], bookingsLocked: true }), u).bookingsLocked, true);
  assert.equal(buildView(raw(), u).bookingsLocked, false);
});
