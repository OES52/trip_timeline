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
      const day = (data.points || []).filter(p => p.date === d && p.lat != null && p.lng != null).sort((a, b) => a.order - b.order);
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
