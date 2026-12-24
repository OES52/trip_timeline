import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RAIN, rainPlan, rainUrl, rainDays, fetchRain, createRain } from './rain.mjs';

const KIX = { lat: 34.44, lng: 135.24 }, NAMBA = { lat: 34.66, lng: 135.5 }, KYOTO = { lat: 35.01, lng: 135.78 }, NARA = { lat: 34.68, lng: 135.83 };
const NOW = Date.parse('2026-12-25T03:00:00+09:00');
const P = (date, order, arrive, depart, at) => Object.assign({ date, order, arrive, depart }, at);
const DATA = {
  tzOffsetMin: 540,
  points: [
    P('2026-12-24', 1, '10:00', '11:00', NAMBA),
    P('2026-12-25', 2, '11:20', '11:40', NAMBA),
    P('2026-12-25', 1, '9:05', '10:35', KIX),
    P('2026-12-25', 3, '13:00', '22:30', KYOTO),
    P('2026-12-26', 1, '6:00', '8:30', KYOTO),
    P('2026-12-26', 2, '9:40', '25:20', NARA),
  ],
};
const spotAt = (plan, date, h) => { const s = plan.spots[plan.days[date][h]]; return [s.lat, s.lng]; };

/** Open-Meteo 응답 흉내: from 날짜 0시부터 n시간. set = { "2026-12-25T15:00": [mm, 확률, 적설, 기온, 체감] } */
function omReply(from, n, set = {}) {
  const t0 = Date.parse(from + 'T00:00:00Z');
  const time = Array.from({ length: n }, (_, i) => new Date(t0 + i * 3600000).toISOString().slice(0, 16));
  const col = (k, d) => time.map(t => (set[t] ? set[t][k] : d));
  return { hourly: { time, precipitation: col(0, 0), precipitation_probability: col(1, 0), snowfall: col(2, 0), temperature_2m: col(3, 8), apparent_temperature: time.map(t => (set[t] && set[t][4] != null ? set[t][4] : 5)) } };
}

test('rainPlan: 시간마다 그때 있을 곳, 이동 중이면 가까운 쪽', () => {
  const plan = rainPlan(DATA, NOW);
  assert.deepEqual(Object.keys(plan.days), ['2026-12-25', '2026-12-26']);   // 지난 날은 뺌
  assert.deepEqual(spotAt(plan, '2026-12-25', 0), [KIX.lat, KIX.lng]);       // 첫 일정 전 = 첫 장소
  assert.deepEqual(spotAt(plan, '2026-12-25', 9), [KIX.lat, KIX.lng]);
  assert.deepEqual(spotAt(plan, '2026-12-25', 11), [NAMBA.lat, NAMBA.lng]);
  assert.deepEqual(spotAt(plan, '2026-12-25', 12), [KYOTO.lat, KYOTO.lng]);  // 12:30은 난바 11:40보다 교토 13:00에 가까움
  assert.deepEqual(spotAt(plan, '2026-12-25', 23), [KYOTO.lat, KYOTO.lng]);  // 마지막 일정 뒤 = 마지막 장소
});

test('rainPlan: 자정 넘기는 날은 24시 뒤 칸도, 가까운 장소끼리는 한 번만 물음', () => {
  const plan = rainPlan(DATA, NOW);
  assert.equal(plan.days['2026-12-25'].length, 24);
  assert.equal(plan.days['2026-12-26'].length, 26);   // 25:20까지
  assert.deepEqual(spotAt(plan, '2026-12-26', 25), [NARA.lat, NARA.lng]);
  const near = rainPlan({ tzOffsetMin: 540, points: [P('2026-12-25', 1, '9:00', '10:00', KYOTO), P('2026-12-25', 2, '11:00', '12:00', { lat: 35.004, lng: 135.783 })] }, NOW);
  assert.equal(near.spots.length, 1);
});

test('rainPlan: 예보가 안 나오는 15일 뒤와 좌표·시각 없는 줄은 뺌', () => {
  const far = rainPlan({ tzOffsetMin: 540, points: [P('2027-01-09', 1, '9:00', '10:00', KYOTO), P('2027-01-10', 1, '9:00', '10:00', KYOTO)] }, NOW);
  assert.deepEqual(Object.keys(far.days), ['2027-01-09']);
  const bad = rainPlan({ tzOffsetMin: 540, points: [P('2026-12-25', 1, '9:00', '10:00', { lat: '', lng: '' }), P('2026-12-25', 2, '', '', KYOTO)] }, NOW);
  assert.deepEqual(bad, { spots: [], days: {} });
  assert.deepEqual(rainPlan({}, NOW), { spots: [], days: {} });
});

test('rainUrl: 여러 곳을 한 번에, 자정 값 때문에 하루 더 (예보 끝을 안 넘김)', () => {
  const u = new URL(rainUrl(rainPlan(DATA, NOW), NOW, 540));
  assert.equal(u.host, 'api.open-meteo.com');
  assert.equal(u.searchParams.get('latitude').split(',').length, rainPlan(DATA, NOW).spots.length);
  assert.equal(u.searchParams.get('start_date'), '2026-12-25');
  assert.equal(u.searchParams.get('end_date'), '2026-12-27');
  assert.equal(u.searchParams.get('timezone'), 'Asia/Tokyo');
  assert.ok(u.searchParams.get('hourly').split(',').includes('apparent_temperature'));
  const last = rainPlan({ tzOffsetMin: 540, points: [P('2027-01-09', 1, '9:00', '10:00', KYOTO)] }, NOW);
  assert.equal(new URL(rainUrl(last, NOW, 540)).searchParams.get('end_date'), '2027-01-09');
});

test('rainDays: 15:00 값은 14시 칸 (Open-Meteo는 앞선 한 시간 합)', () => {
  const plan = rainPlan({ tzOffsetMin: 540, points: [P('2026-12-25', 1, '9:00', '20:00', KYOTO)] }, NOW);
  const days = rainDays(plan, omReply('2026-12-25', 48, { '2026-12-25T15:00': [1.23, 80, 0, 7], '2026-12-26T00:00': [0.4, 55, 0, 6] }));
  const d = days['2026-12-25'];
  assert.deepEqual(d[13], [0, 0, 0, 0, 8, 5]);
  assert.deepEqual(d[14], [1.2, 80, 0, 0, 8, 5]);
  assert.deepEqual(d[23], [0.4, 55, 0, 0, 8, 5]);   // 다음 날 0시 값
});

test('rainDays: 기온·체감은 그 시각 값이라 15:00 값은 15시 칸, 정수로', () => {
  const plan = rainPlan({ tzOffsetMin: 540, points: [P('2026-12-25', 1, '9:00', '20:00', KYOTO)] }, NOW);
  const d = rainDays(plan, omReply('2026-12-25', 48, { '2026-12-25T15:00': [0, 0, 0, 1.6, -2.6] }))['2026-12-25'];
  assert.deepEqual(d[14].slice(4), [8, 5]);
  assert.deepEqual(d[15].slice(4), [2, -3]);
  const none = omReply('2026-12-25', 48);
  delete none.hourly.apparent_temperature;
  assert.deepEqual(rainDays(plan, none)['2026-12-25'][15].slice(4), [8, null]);
});

test('rainDays: 시간마다 그때 있을 곳의 값', () => {
  const plan = rainPlan(DATA, NOW);
  const list = plan.spots.map((s, i) => omReply('2026-12-25', 72, { '2026-12-25T10:00': [i + 1, 90, 0, 9], '2026-12-25T15:00': [i + 1, 90, 0, 9] }));
  const d = rainDays(plan, list)['2026-12-25'];
  assert.equal(d[9][0], plan.days['2026-12-25'][9] + 1);
  assert.equal(d[14][0], plan.days['2026-12-25'][14] + 1);
  assert.notEqual(d[9][0], d[14][0]);
});

test('rainDays: 내리는 양의 절반 이상이 눈이면 눈, 양이 없으면 기온 1도 이하일 때 눈', () => {
  const plan = rainPlan({ tzOffsetMin: 540, points: [P('2026-12-25', 1, '9:00', '20:00', KYOTO)] }, NOW);
  const d = rainDays(plan, omReply('2026-12-25', 48, {
    '2026-12-25T10:00': [2, 80, 1.4, 0],    // 1.4cm = 물 2mm → 전부 눈
    '2026-12-25T11:00': [2, 80, 0.14, 2],   // 물 0.2mm만 눈 → 비
    '2026-12-25T12:00': [0, 40, 0, 1],
    '2026-12-25T13:00': [0, 40, 0, 1.5],
  }))['2026-12-25'];
  assert.deepEqual([d[9][3], d[10][3], d[11][3], d[12][3]], [1, 0, 1, 0]);
});

test('rainDays: 값이 빠진 시간은 null, 하루가 통째로 없으면 그날을 뺌', () => {
  const plan = rainPlan(DATA, NOW);
  const days = rainDays(plan, plan.spots.map(() => omReply('2026-12-25', 24)));
  assert.equal(days['2026-12-25'][23], null);
  assert.equal('2026-12-26' in days, false);
  assert.deepEqual(rainDays(plan, [{}]), {});
});

test('fetchRain: 오류 응답이면 던짐', async () => {
  const plan = rainPlan(DATA, NOW);
  await assert.rejects(fetchRain(plan, NOW, 540, async () => ({ ok: false, status: 429 })), /429/);
});

/* ── 주기 작업 ── */
function setup(over = {}) {
  const box = { t: NOW, data: DATA, calls: 0, changed: 0, saved: null, fail: false, mm: 1 };
  const rain = createRain(Object.assign({
    getData: () => box.data,
    onChange: () => { box.changed++; },
    save: s => { box.saved = s; },
    log: () => {},
    now: () => box.t,
    fetchImpl: async url => {
      box.calls++;
      if (box.fail) return { ok: false, status: 500 };
      const u = new URL(url);
      const n = u.searchParams.get('latitude').split(',').length;
      const list = Array.from({ length: n }, () => omReply(u.searchParams.get('start_date'), 72, { '2026-12-25T15:00': [box.mm, 80, 0, 7] }));
      return { ok: true, status: 200, json: async () => (n === 1 ? list[0] : list) };
    },
  }, over));
  return { box, rain };
}

test('createRain: 처음 받고, 1시간 안에는 안 받고, 지나면 다시', async () => {
  const { box, rain } = setup();
  assert.deepEqual(rain.days(), {});
  await rain.tick();
  assert.equal(rain.days()['2026-12-25'][14][0], 1);
  assert.deepEqual([box.calls, box.changed], [1, 1]);
  assert.deepEqual(box.saved.days, rain.days());
  box.t += RAIN.EVERY_MS - 1000;
  await rain.tick();
  assert.equal(box.calls, 1);
  box.t += 1000; box.mm = 4;
  await rain.tick();
  assert.equal(box.calls, 2);
  assert.equal(rain.days()['2026-12-25'][14][0], 4);
});

test('createRain: 값이 그대로면 바뀜을 안 알림', async () => {
  const { box, rain } = setup();
  await rain.tick();
  box.t += RAIN.EVERY_MS;
  await rain.tick();
  assert.deepEqual([box.calls, box.changed], [2, 1]);
});

test('createRain: 일정이 바뀌면 1시간 안이어도 다시', async () => {
  const { box, rain } = setup();
  await rain.tick();
  box.data = Object.assign({}, DATA, { points: DATA.points.slice(0, 3) });
  box.t += 60000;
  await rain.tick();
  assert.equal(box.calls, 2);
});

test('createRain: 못 받으면 마지막 값을 두고, 10분 뒤에 다시', async () => {
  const { box, rain } = setup();
  await rain.tick();
  const before = rain.days();
  box.t += RAIN.EVERY_MS; box.fail = true;
  await rain.tick();
  assert.equal(box.calls, 2);
  assert.deepEqual(rain.days(), before);
  box.t += 60000;
  await rain.tick();
  assert.equal(box.calls, 2);
  box.t += RAIN.RETRY_MS; box.fail = false;
  await rain.tick();
  assert.equal(box.calls, 3);
});

test('createRain: 저장해 둔 값으로 시작하고, 지난 날 값은 남김', async () => {
  const old = { at: 0, sig: '', days: { '2026-12-24': [[2, 90, 0, 0]] } };
  const { rain } = setup({ load: () => old });
  assert.equal(rain.days()['2026-12-24'][0][0], 2);
  await rain.tick();
  assert.equal(rain.days()['2026-12-24'][0][0], 2);
  assert.equal(rain.days()['2026-12-25'][14][0], 1);
});

test('createRain: 데이터가 없거나 저장 파일이 깨져도 안 죽음', async () => {
  const { box, rain } = setup({ load: () => { throw new Error('깨짐'); } });
  box.data = null;
  await rain.tick();
  assert.equal(box.calls, 0);
  const b = setup({ load: () => ({ days: null }) });
  assert.deepEqual(b.rain.days(), {});
});

test('createRain: 관리용 상태 (받은 시각, 마지막 오류)', async () => {
  const { box, rain } = setup();
  assert.deepEqual(rain.info(), { at: 0, error: '', days: {} });
  await rain.tick();
  assert.equal(rain.info().at, NOW);
  box.t += RAIN.EVERY_MS; box.fail = true;
  await rain.tick();
  assert.equal(rain.info().at, NOW);
  assert.match(rain.info().error, /500/);
});

test('createRain: 받는 항목이 바뀐 새 버전이면 저장해 둔 값이 1시간이 안 됐어도 다시 받음', async () => {
  const old = { at: NOW - 60000, sig: JSON.stringify(rainPlan(DATA, NOW)), days: { '2026-12-25': [[0, 0, 0, 0]] } };   // 기온이 없던 때 저장한 값
  const { box, rain } = setup({ load: () => old });
  await rain.tick();
  assert.equal(box.calls, 1);
  assert.equal(rain.days()['2026-12-25'][15].length, 6);
  const again = setup({ load: () => box.saved });
  await again.rain.tick();
  assert.equal(again.box.calls, 0);
});
