// 자동 도착 기록: Dawarich 위치(폰 OwnTracks)로 일정 장소에 멈췄는지 판정 (순수 로직 + 반복 작업)
//  - 걸어서 지나가기만 한 곳이 찍히지 않게 "멈춤"(50m 안에 모인 점들)과 "일정 순서"로 판정
//  - 설계: docs/superpowers/specs/2026-12-21-dawarich-auto-arrival-design.md

import { toMin, dayStart, dayDelay } from './trip.mjs';

export const RULE = {
  ACC_M: 60,           // 이보다 정확도 나쁜 점은 버림
  STAY_R_M: 50,        // 멈춤 묶음 반경
  NEAR_M: 80,          // 멈춘 곳이 장소에서 이 안이면 그 장소
  NEXT_MS: 180000,     // 다음 차례 장소: 3분 멈추면 찍음
  SKIP_MS: 600000,     // 그 밖 장소(차례 건너뜀): 10분
  MIN_POINTS: 3,       // 점이 이보다 적으면 멈춤 아님
  BEFORE_MIN: 120,     // 계획 도착 2시간 전부터
  AFTER_MIN: 90,       // 1시간 반 뒤까지
  LOOKBACK_MS: 900000, // 15분 되돌아봄 (재시작·Dawarich 잠깐 장애 뒤 따라잡기)
};

/** 두 좌표 사이 거리(m) */
export function haversine(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180, R = 6371000;
  const dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

const center = pts => ({
  lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length,
  lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length,
});
const near = (p, c) => haversine(p.lat, p.lng, c.lat, c.lng) <= RULE.STAY_R_M;

/**
 * 멈춘 구간 찾기
 * @param pts { lat, lng, t(ms), acc(m) } 시각 오름차순
 * @returns { lat, lng, start, end, n }[] lat·lng는 묶음 중심, start·end는 묶음 첫·마지막 점 시각
 */
export function findStays(pts) {
  const good = pts.filter(p => p.acc != null && p.acc <= RULE.ACC_M && isFinite(p.lat) && isFinite(p.lng) && isFinite(p.t));
  const out = [];
  const close = run => {
    // 걸어 들어오던 점·튄 점이 섞여 중심이 끌려가지 않게, 중심 다시 잡고 반경 밖 점은 뺌 (두 번)
    let keep = run;
    for (let k = 0; k < 2 && keep.length; k++) { const c = center(keep); keep = keep.filter(p => near(p, c)); }
    if (keep.length < RULE.MIN_POINTS) return;
    const c = center(keep);
    out.push({ lat: c.lat, lng: c.lng, start: keep[0].t, end: keep[keep.length - 1].t, n: keep.length });
  };
  let run = [], miss = [];
  for (let i = 0; i < good.length; i++) {
    const p = good[i];
    if (!run.length) { run = [p]; continue; }
    if (near(p, center(run))) { run.push(p); miss = []; continue; }   // 다시 돌아오면 그 사이 점은 튄 것으로 버림
    miss.push(p);
    if (miss.length < 3) continue;
    // 연달아 3번 밖이면 움직인 것: 지금 묶음을 닫고 밖에 나간 첫 점부터 다시
    close(run);
    i -= miss.length;
    run = []; miss = [];
  }
  if (run.length) close(run);
  return out;
}

const ymd = ms => new Date(ms).toISOString().slice(0, 10);

/**
 * 멈춘 곳을 일정 장소에 맞춤
 * @param data /api/data 결과 (users, dates, points, arrivedBy, tzOffsetMin)
 * @param stays findStays 결과
 * @returns { key:'날짜#순서', date, order, hhmm, point, dist, stayMs }[] 멈춘 시각 순
 */
export function pickArrivals(data, user, stays) {
  const u = data && (data.users || []).find(x => x.id === user);
  if (!u) return [];
  const tz = data.tzOffsetMin != null ? data.tzOffsetMin : 540;
  const arrived = Object.assign({}, data.arrivedBy && data.arrivedBy[user]);   // 앞 멈춤으로 찍은 것을 뒤 멈춤 판정에 반영
  const tripDay = d => (data.dates || []).includes(d) && (!u.from || d >= u.from) && (!u.to || d <= u.to);
  const out = [];
  for (const s of stays.slice().sort((a, b) => a.start - b.start)) {
    const today = ymd(s.start + tz * 60000);
    const yesterday = ymd(Date.parse(today + 'T00:00:00Z') - 86400000);
    let best = null;
    for (const d of [today, yesterday]) {
      if (!tripDay(d)) continue;
      const m = (s.start - dayStart(d, tz)) / 60000;   // 그 여행 날짜 0시부터 몇 분 (전날이면 1440 넘음)
      // 그날 첫 장소는 "일정 시작"(전날 숙소 등): 이미 거기 있는 거라 도착으로 안 찍음 (찍으면 그날 지연 예측이 몇 시간 당겨짐)
      const all = (data.points || []).filter(p => p.date === d);
      const startOrder = all.reduce((mn, p) => Math.min(mn, p.order), Infinity);
      const day = all.filter(p => p.order !== startOrder && p.lat != null && p.lng != null).sort((a, b) => a.order - b.order);
      const done = p => !!arrived[d + '#' + p.order];
      const lastDone = day.reduce((mx, p) => (done(p) ? Math.max(mx, p.order) : mx), -Infinity);
      const next = day.find(p => !done(p) && p.order > lastDone);
      const ref = dayDelay(data.points || [], arrived, d);
      for (const p of day) {
        if (done(p)) continue;
        const base = toMin(p.arrive);
        if (d === yesterday && base == null) continue;   // 전날 것은 자정 넘긴 계획 시각이 있는 곳만
        const plan = base == null ? null : base + (ref && p.order > ref.order ? ref.delay : 0);
        if (plan != null && (m < plan - RULE.BEFORE_MIN || m > plan + RULE.AFTER_MIN)) continue;
        const dist = haversine(s.lat, s.lng, p.lat, p.lng);
        if (dist > RULE.NEAR_M) continue;
        const isNext = p === next;
        if (s.end - s.start < (isNext ? RULE.NEXT_MS : RULE.SKIP_MS)) continue;
        const score = (isNext ? 0 : 1e6) + (plan == null ? 0 : Math.abs(plan - m)) + dist / 10;
        if (!best || score < best.score) best = { score, d, p, dist };
      }
    }
    if (!best) continue;
    const key = best.d + '#' + best.p.order, hhmm = new Date(s.start + tz * 60000).toISOString().slice(11, 16);
    arrived[key] = hhmm;   // 뒤 멈춤의 지연 계산에도 씀
    out.push({ key, date: best.d, order: best.p.order, hhmm, point: best.p, dist: best.dist, stayMs: s.end - s.start });
  }
  return out;
}

/**
 * Dawarich에서 since(ms) 뒤 위치를 받음 (내부 주소는 https로 돌려보내서 X-Forwarded-Proto 필요)
 * @returns { lat, lng, t(ms), acc }[] 시각 오름차순
 */
const num = v => (v == null || v === '' ? NaN : Number(v));   // Number(null)은 0이라 따로

export async function fetchPoints({ url, key, since, fetchImpl = fetch, timeoutMs = 5000 }) {
  const q = new URLSearchParams({ start_at: new Date(since).toISOString(), order: 'asc', per_page: '1000' });
  const res = await fetchImpl(url.replace(/\/+$/, '') + '/api/v1/points?' + q.toString(), {
    headers: { Authorization: 'Bearer ' + key, 'X-Forwarded-Proto': 'https', Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error('Dawarich ' + res.status);
  const list = await res.json();
  return (Array.isArray(list) ? list : [])
    .map(p => ({ lat: num(p.latitude), lng: num(p.longitude), t: num(p.timestamp) * 1000, acc: p.accuracy == null ? null : num(p.accuracy) }))
    .filter(p => isFinite(p.lat) && isFinite(p.lng) && isFinite(p.t) && p.t > 0);
}

/**
 * 30초마다 부르는 자동 도착 작업
 * @param onSince () => 켠 시각(ms, 기본 켜짐은 0) 또는 null(꺼짐)
 * @param write 도착·도장 기록 (실패하면 throw. 메시지에 PIN이 있으면 멈춤)
 */
export function createAutoArrive({ user, getData, onSince, fetchPoints, write, notify, log, now = Date.now }) {
  const done = new Set();   // 이 서버가 처리한 "날짜#순서" (되돌린 기록을 다시 찍지 않게)
  let stop = false, busy = false;
  const isTripDay = (data, d) => {
    const u = (data.users || []).find(x => x.id === user);
    return !!u && (data.dates || []).includes(d) && (!u.from || d >= u.from) && (!u.to || d <= u.to);
  };
  async function tick() {
    const on = onSince();
    if (stop || busy || on == null) return;
    const data = getData();
    if (!data) return;
    const t = now(), tz = data.tzOffsetMin != null ? data.tzOffsetMin : 540;
    const today = new Date(t + tz * 60000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
    if (!isTripDay(data, today) && !isTripDay(data, yesterday)) return;   // 자정 넘긴 마지막 날 일정도 보게 전날까지
    busy = true;
    try {
      const since = Math.max(t - RULE.LOOKBACK_MS, on);
      let pts;
      try { pts = await fetchPoints(since); }
      catch (e) { log('자동 도착: 위치 못 받음', e.message); return; }
      const list = pickArrivals(data, user, findStays(pts.filter(p => p.t >= since))).filter(a => !done.has(a.key));
      for (const a of list) {
        done.add(a.key);
        try {
          await write(a);
          notify(a);
        } catch (e) {
          if (/PIN/.test(e.message)) { stop = true; log('자동 도착 멈춤: PIN이 안 맞음. AUTO_ARRIVE_PIN 확인 후 재시작'); return; }
          done.delete(a.key);
          log('자동 도착 기록 실패', a.key, e.message);
        }
      }
    } finally {
      busy = false;
    }
  }
  // 일정 순서가 바뀐 날: 옛 번호로 처리한 기억을 지움 (새 번호의 장소를 다시 찍을 수 있게)
  function forget(dates) {
    for (const k of [...done]) if (dates.some(d => k.startsWith(d + '#'))) done.delete(k);
  }
  return { tick, forget, stopped: () => stop };
}

/** 켜고 끄기 상태 (DATA_DIR/auto-arrive.json). Secret을 넣으면 기본 켜짐 */
export const DEFAULT_STATE = { on: true, since: 0, last: null };

/** 켜면 켠 시각부터 위치를 봄 (끈 동안의 멈춤을 나중에 찍지 않게). 같은 값이면 그대로 */
export function toggleState(state, on, now) {
  if (!!state.on === !!on) return state;
  return on ? Object.assign({}, state, { on: true, since: now }) : Object.assign({}, state, { on: false });
}
