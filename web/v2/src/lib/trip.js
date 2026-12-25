// 여행 데이터 모델. 서버가 준 원본(raw)을 사용자별 화면용 보기(view)로 만들고,
//  그 보기에서 "지금·다음", 지연 예측, 하루 요약 같은 걸 계산함. 화면 코드는 여기 함수만 부름
import { mySpend } from './mySpend.js';
import { toMin, hhmm, toDateTime, tokyoNow, addDays, fmtHM } from './time.js';
import { cityColor, lineColor } from './colors.js';
import { haversine, bearing, compass, walkMin, fmtDist } from './geo.js';

/** 일정 점의 키 "날짜#순서" (도장·도착·지출 기록이 이 키로 저장됨) */
export const vk = p => p.date + '#' + p.order;

/**
 * 사용자 범위 날짜만 남긴 화면용 보기 + 빠른 조회용 색인
 * @param raw 서버 데이터  @param user 고른 사용자(없으면 전체)  @param pending 아직 서버에 안 간 기록 { visited, arrived, spend }
 */
export function buildView(raw, user, pending) {
  const inR = d => !user || (d >= user.from && d <= user.to);
  const points = raw.points.filter(p => inR(p.date))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
  const keys = new Set(points.map(p => p.placeKey).filter(Boolean));
  // 날짜 넘는 구간(밤버스 등): 서버가 overnight로 주거나, 예전 서버면 segments에 "13→1"처럼 거꾸로 섞여 옴
  const dl = raw.dates.slice().sort();
  const over = (raw.overnight || []).slice();
  const segs = [];
  raw.segments.forEach(s => {
    if (s.toOrder > s.fromOrder) { segs.push(s); return; }
    const toDate = dl[dl.indexOf(s.date) + 1];
    if (toDate && !over.some(o => o.date === s.date && o.fromOrder === s.fromOrder)) over.push(Object.assign({}, s, { toDate }));
  });
  const allPlaces = raw.places || [];
  const pinUser = !!(user && user.hasPin);
  // 여행 출발지 = 사용자 범위와 상관없이 여행 첫 장소 (첫날·마지막 날 집 쪽 먼 이동을 가려낼 때 씀)
  const home = raw.points.filter(p => p.lat != null && p.lng != null)
    .reduce((a, p) => (!a || p.date < a.date || (p.date === a.date && p.order < a.order) ? p : a), null);
  const v = Object.assign({}, raw, {
    user: user || null,
    home: home ? [home.lat, home.lng] : null,
    dates: raw.dates.filter(inR),
    points,
    segments: segs.filter(s => inR(s.date)),
    overnight: over.filter(s => inR(s.date) && inR(s.toDate)),
    places: allPlaces.filter(p => keys.has(p.key)),   // 일정에 나오는 장소만
    allPlaces,                                        // 일정 밖 추천 장소까지
    visited: Object.assign({}, user && raw.visitedBy ? raw.visitedBy[user.id] : null, pending && pending.visited),
    arrived: Object.assign({}, user && raw.arrivedBy ? raw.arrivedBy[user.id] : null, pending && pending.arrived),
    spend: Object.assign({}, mySpend(raw.spend, raw.users, user ? user.id : ''), pending && pending.spend),   // 자기가 쓴 돈만
    // 할 일: 안 보낸 끝냄 체크를 겹침. 예약·비상 연락처는 그대로 (예전 서버면 빈 목록)
    todos: (raw.todos || []).map(t => (pending && pending.todo && t.key in pending.todo ? Object.assign({}, t, { done: pending.todo[t.key] }) : t)),
    // 예약: PIN이 있는 사용자에게만 (Guest는 안 보임). 서버도 PIN이 맞아야 보내 줌
    bookings: pinUser ? raw.bookings || [] : [],
    bookingsLocked: pinUser && !!raw.bookingsLocked,   // 이 폰에 PIN이 없어서 못 받음
    emergency: raw.emergency || [],
  });
  // 대기 중인 "지움"은 null로 들어옴 → 키째 뺌
  ['visited', 'arrived', 'spend'].forEach(k => Object.keys(v[k]).forEach(x => { if (v[k][x] == null || v[k][x] === 0 || v[k][x] === '') delete v[k][x]; }));

  v.placeByKey = new Map(allPlaces.map(p => [p.key, p]));
  v.pointsByDate = new Map();
  points.forEach(p => { if (!v.pointsByDate.has(p.date)) v.pointsByDate.set(p.date, []); v.pointsByDate.get(p.date).push(p); });
  v.segFrom = new Map(v.segments.map(s => [s.date + '#' + s.fromOrder, s]));
  v.segTo = new Map(v.segments.map(s => [s.date + '#' + s.toOrder, s]));
  return v;
}

export function placeOf(v, p) { return p && p.placeKey ? v.placeByKey.get(p.placeKey) || null : null; }
/** 화면에 쓰는 장소 이름 (별칭 있으면 별칭) */
export function pname(v, p) { const pl = placeOf(v, p); return pl && pl.alias ? pl.alias : (p ? p.place : ''); }
export function dayPoints(v, date) { return v.pointsByDate.get(date) || []; }

/** 여행 전체 시작·끝 시각 */
export function tripRange(v) {
  const pts = v.points;
  if (!pts.length) return null;
  const first = pts[0], last = pts[pts.length - 1];
  return {
    start: toDateTime(first.date, first.arrive || first.depart) || new Date(first.date + 'T00:00:00+09:00'),
    end: toDateTime(last.date, last.depart || last.arrive) || new Date(last.date + 'T23:59:00+09:00'),
    first, last,
  };
}

/** 여행 단계: 'before' | 'during' | 'after' | 'empty' */
export function phase(v, now = new Date()) {
  const r = tripRange(v);
  if (!r) return 'empty';
  return now < r.start ? 'before' : now > r.end ? 'after' : 'during';
}

/** 그날 대표 도시 (교통 말고 가장 많이 나오는 도시) */
export function dayCity(v, date) {
  const cnt = {};
  dayPoints(v, date).forEach(p => {
    const pl = placeOf(v, p);
    if (!pl || !pl.city) return;
    cnt[pl.city] = (cnt[pl.city] || 0) + (pl.type === '교통' ? 0.3 : 1);
  });
  const name = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || '';
  return { name, color: cityColor(name) || '' };
}

/** 도시 이름들 → [{ name, color }] (빈 것 빼고 연속 중복 제거) */
function cityRun(names) {
  const out = [];
  names.forEach(c => { if (c && (!out.length || out[out.length - 1].name !== c)) out.push({ name: c, color: cityColor(c) || '' }); });
  return out;
}
const cityOf = (v, p) => { const pl = placeOf(v, p); return pl ? pl.city : ''; };

/**
 * 그날 지나는 도시 순서 → [{ name, color }]
 *  날짜를 넘는 이동(밤버스 등)은 양쪽 날에 다 넣음: 떠나는 날은 끝에 도착 도시, 도착하는 날은 앞에 출발 도시
 *  (12/27 오사카 › 도쿄, 12/28 오사카 › 도쿄 › 요코하마)
 */
export function dayRoute(v, date) {
  const at = (d, order) => cityOf(v, dayPoints(v, d).find(p => p.order === order));
  return cityRun([].concat(
    v.overnight.filter(s => s.toDate === date).map(s => at(s.date, s.fromOrder)),
    dayPoints(v, date).map(p => cityOf(v, p)),
    v.overnight.filter(s => s.date === date).map(s => at(s.toDate, s.toOrder)),
  ));
}

/** 직선거리가 이만큼(150km) 넘는 이동은 "먼 이동"(비행기·밤버스). 오사카↔교토·나라, 도쿄↔요코하마는 안 넘음 */
export const FAR_M = 150000;

/**
 * 그날 주로 다니는 곳의 순서들 (Set). 먼 이동으로 오가는 곳은 뺌
 *  - 직선 FAR_M 안으로 이어지는 장소끼리 한 무리
 *  - 여행 출발지(집) 쪽 무리는 뺌: 첫날 인천, 마지막 날 인천
 *  - 남은 무리 중 장소가 가장 많은 것, 같으면 오래 머문 것
 *  - 좌표 없는 장소는 바로 앞(없으면 뒤) 장소를 따라감
 */
export function mainOrders(v, date) {
  const pts = dayPoints(v, date);
  const has = p => p.lat != null && p.lng != null;
  const geo = pts.filter(has);
  const up = geo.map((_, i) => i);
  const root = i => (up[i] === i ? i : (up[i] = root(up[i])));
  for (let i = 0; i < geo.length; i++) {
    for (let j = i + 1; j < geo.length; j++) {
      if (haversine([geo[i].lat, geo[i].lng], [geo[j].lat, geo[j].lng]) <= FAR_M) up[root(i)] = root(j);
    }
  }
  const byRoot = new Map();
  geo.forEach((p, i) => {
    const r = root(i);
    if (!byRoot.has(r)) byRoot.set(r, { orders: new Set(), n: 0, stay: 0, home: false });
    const g = byRoot.get(r);
    const a = toMin(p.arrive), d = toMin(p.depart);
    g.orders.add(p.order);
    g.n++;
    if (a != null && d != null && d > a) g.stay += d - a;
    if (v.home && haversine(v.home, [p.lat, p.lng]) <= FAR_M) g.home = true;
  });
  const all = Array.from(byRoot.values());
  const away = all.filter(g => !g.home);
  const best = (away.length ? away : all).sort((a, b) => b.n - a.n || b.stay - a.stay)[0];
  if (!best) return new Set(pts.map(p => p.order));
  const out = new Set(best.orders);
  pts.forEach((p, i) => {
    if (has(p)) return;
    const ref = pts.slice(0, i).reverse().find(has) || pts.slice(i + 1).find(has);
    if (ref && best.orders.has(ref.order)) out.add(p.order);
  });
  return out;
}

/** 첫 화면 여정용 도시 순서: 먼 이동으로 오가는 도시(첫날·마지막 날 인천, 밤버스 반대편)는 빼고 그날 주로 다니는 도시만 */
export function dayRouteMain(v, date) {
  const main = mainOrders(v, date);
  return cityRun(dayPoints(v, date).filter(p => main.has(p.order)).map(p => cityOf(v, p)));
}

/* ── 장소 안 걷기 (시장·상점가 관통, 경유점 들르기) ── */

const viaOf = p => (p && Array.isArray(p.via) ? p.via.filter(x => Array.isArray(x) && x[0] != null && x[1] != null) : []);
const hasEndPt = p => p.endLat != null && p.endLng != null;

/**
 * 장소 안에서 걷는 지점들 [[lat, lng], ...] = 시작 → 경유1 → 경유2 → 종착 (빈 곳은 건너뜀)
 *  장소 안 걷기가 없으면(경유 없고 종착점도 없거나 시작점과 같음) null
 */
export function innerPath(p) {
  if (!p || p.lat == null || p.lng == null) return null;
  const via = viaOf(p), end = hasEndPt(p);
  if (!via.length && (!end || (p.endLat === p.lat && p.endLng === p.lng))) return null;
  return [[p.lat, p.lng]].concat(via.map(x => [x[0], x[1]]), end ? [[p.endLat, p.endLng]] : []);
}

/** 다음 장소로 떠나는 곳 [lat, lng] = 걷는 순서의 마지막 지점 (종착 → 마지막 경유 → 시작) */
export function exitPoint(p) {
  const path = innerPath(p);
  return path ? path[path.length - 1] : [p.lat, p.lng];
}

/** 들어간 곳과 다른 곳에서 나오는지 (지도의 "나오는 곳" 네모) */
export function exitsElsewhere(p) {
  if (!innerPath(p)) return false;
  const e = exitPoint(p);
  return e[0] !== p.lat || e[1] !== p.lng;
}

/** 장소 안을 걷는 곳인지 (관통하거나 경유점을 들름) */
export function passThrough(p) {
  return !!innerPath(p);
}

/**
 * 장소 안 걷기 안내 한 줄. 걷는 시간·거리는 서버의 도보 경로(없으면 지점 사이 직선 × 1.3 어림)
 *  관통: "남쪽으로 지나서 나옴 · 6분 · 450m" / 경유 들르고 관통: "… 지나서 나옴 (2곳 들름) · …"
 *  종착점을 시작점과 같게 넣어 돌아오면: "1곳 들렀다 돌아옴 · …"
 */
export function passText(p) {
  const path = innerPath(p);
  if (!path) return '';
  let d = 0;
  for (let i = 1; i < path.length; i++) d += haversine(path[i - 1], path[i]);
  const iw = p.inner, nVia = viaOf(p).length;
  const min = iw && iw.min ? iw.min : walkMin(d);
  const m = iw && iw.m ? iw.m : Math.round(d * 1.3);
  const head = exitsElsewhere(p)
    ? compass(bearing(path[0], path[path.length - 1])) + '쪽으로 지나서 나옴' + (nVia ? ' (' + nVia + '곳 들름)' : '')
    : nVia + '곳 들렀다 돌아옴';
  return head + ' · ' + (!iw || iw.est ? '약 ' : '') + min + '분 · ' + fmtDist(m);
}

/* ── 기록: 도장·실제 도착·종료 ── */

export function isVisited(v, p) { return !!v.visited[vk(p)]; }
/** 원본 도착·종료 기록 ("17:45" 또는 "17:45~18:20") */
export function arrivedRaw(v, p) { return v.arrived[vk(p)] || null; }
/** 실제 도착 시각 ("17:45") */
export function arrivedAt(v, p) {
  const s = v.arrived[vk(p)];
  return s ? String(s).split('~')[0] || null : null;
}
/** 실제 일정 종료(출발) 시각 ("18:20") */
export function departedAt(v, p) {
  const s = v.arrived[vk(p)];
  if (!s || String(s).indexOf('~') === -1) return null;
  return String(s).split('~')[1] || null;
}

/** 시각(분)을 기준 시각 쪽 하루 안으로 맞춤 (차이를 ±12시간 안으로 접음). 자정 넘긴 일정: 기준 24:10(1450)에 고정 "0:30" → 1470 */
function nearMin(m, ref) {
  if (m == null || ref == null) return m;
  let d = m - ref;
  if (d < -720) d += 1440;
  if (d > 720) d -= 1440;
  return Math.max(0, ref + d);
}

/**
 * 기록(실제 도착·종료)이 계획보다 몇 분 차이인지 (늦으면 +). 종료가 있으면 계획 출발 대비. 자정 넘김 보정. 못 재면 null
 *  화면에서 고르는 중인 시각(도착 시각 입력 창)에도 씀
 */
export function recordDiff(p, arr, dep) {
  const useDep = !!(dep && toMin(dep) != null && toMin(p.depart) != null);
  const pm = useDep ? toMin(p.depart) : toMin(p.arrive);
  const am = useDep ? toMin(dep) : toMin(arr);
  if (am == null || pm == null) return null;
  let d = am - pm;
  if (d < -720) d += 1440;
  if (d > 720) d -= 1440;
  return d;
}

/**
 * 그날 마지막으로 도착·종료 기록한 곳 기준 지연(분). 기록 없으면 null
 * @returns { order, delay, at: 기록 시각, dep: 종료 기록 기준인지, p }
 */
export function dayDelay(v, date) {
  let ref = null;
  dayPoints(v, date).forEach(p => {
    const a = arrivedAt(v, p), dep = departedAt(v, p);
    const d = recordDiff(p, a, dep);
    if (d == null) return;
    const useDep = !!(dep && toMin(dep) != null && toMin(p.depart) != null);
    ref = { order: p.order, delay: d, at: useDep ? dep : a, dep: useDep, p };
  });
  return ref;
}

const ceilTo = (m, step) => (step > 1 ? Math.ceil(Math.round(m) / step) * step : Math.round(m));
const fixedMin = p => nearMin(toMin(p.fixed), toMin(p.arrive));
/** 체류(분). 예전 데이터처럼 체류 칸이 없으면 계획 출발 − 머물기 시작 */
function stayOf(p) {
  if (p.stay != null && p.stay !== '' && !isNaN(p.stay)) return Number(p.stay);
  const a = toMin(p.arrive), d = toMin(p.depart), f = fixedMin(p);
  if (a == null || d == null) return 0;
  return Math.max(0, d - Math.max(a, f == null ? a : f));
}

const predMemo = new WeakMap();

/**
 * 그날 마지막 도착·종료 기록부터 남은 장소의 예상 시각. 서버의 "남은 일정 다시 계산"과 같은 규칙 (Live.js)
 *  - 기준 출발 = 종료 기록 있으면 그 시각, 없으면 max(실제 도착, 고정 시각) + 체류 → 올림 (round.min, 기본 5분)
 *  - 다음 도착 = 앞 출발 + 이동. 이동은 계획 그대로 (계획 도착 − 앞 계획 출발, 시트가 수단별로 올린 값)
 *  - 머물기 시작 = max(도착, 고정 시각): 고정 시각이 있으면 일찍 와도 그때 시작 → 어긋남이 거기서 흡수됨
 *  대중교통 시간표가 출발 시각 따라 달라지는 건 못 맞춤 (그건 서버 다시 계산)
 * @returns { ref: dayDelay 결과, times: Map<order, { arr, dep }> } 또는 null (기록 없음)
 */
export function predictDay(v, date) {
  let byDate = predMemo.get(v);
  if (!byDate) { byDate = new Map(); predMemo.set(v, byDate); }
  if (!byDate.has(date)) byDate.set(date, calcPredict(v, date));
  return byDate.get(date);
}

function calcPredict(v, date) {
  const ref = dayDelay(v, date);
  if (!ref) return null;
  const step = v.round && Number(v.round.min) > 0 ? Number(v.round.min) : 5;
  const pts = dayPoints(v, date);
  const a = ref.p;
  const times = new Map();
  let dep;
  if (ref.dep) {
    dep = toMin(a.depart) + ref.delay;
  } else {
    const arr = toMin(a.arrive) + ref.delay;
    const f = fixedMin(a);
    dep = ceilTo(Math.max(arr, f == null ? arr : f) + stayOf(a), step);
  }
  times.set(a.order, { arr: ref.dep ? null : toMin(a.arrive) + ref.delay, dep });
  let prev = a;
  for (let i = pts.indexOf(a) + 1; i < pts.length; i++) {
    const p = pts[i];
    const pa = toMin(p.arrive);
    const pd = toMin(prev.depart) != null ? toMin(prev.depart) : toMin(prev.arrive);
    if (pa == null || pd == null) break;   // 시각 없는 곳부터는 예측 안 함
    const arr = dep + Math.max(0, pa - pd);
    const f = fixedMin(p);
    dep = ceilTo(Math.max(arr, f == null ? arr : f) + stayOf(p), step);
    times.set(p.order, { arr, dep });
    prev = p;
  }
  return { ref, times };
}

/** 기록한 곳 뒤 장소의 예상 도착(분). 고정 시각에서 흡수되면 계획과 같아짐. 예측할 게 없으면 null */
export function predictedMin(v, p) {
  const r = predictDay(v, p.date);
  if (!r || p.order <= r.ref.order) return null;
  const t = r.times.get(p.order);
  return t ? t.arr : null;
}

/** 실제 도착(또는 종료)이 계획보다 몇 분 차이인지 (늦으면 +) */
export function arrivalDiff(v, p) {
  return recordDiff(p, arrivedAt(v, p), departedAt(v, p));
}

/**
 * 이 장소에 도착했을 때 같이 채울 앞 장소들 (그날 안에서 도착 기록이나 도장이 빠진 곳)
 *  시각은 어림: 앞 기록에서 계획 간격만큼 뒤. 실제로 더 빨리 왔으면 앞 기록과 다음 기록 사이로 줄임
 * @param at 이 장소 도착 시각 "HH:MM"
 * @returns [{ p, arrive: "HH:MM" | null(이미 있음), visit: 도장도 찍을지 }]
 */
export function missedBefore(v, p, at) {
  const list = dayPoints(v, p.date).filter(x => x.order <= p.order);
  const real = x => {
    const m = nearMin(toMin(x === p ? at : arrivedAt(v, x)), toMin(x.arrive));
    const d = x === p ? null : nearMin(toMin(departedAt(v, x)), m);
    return m == null ? null : { arr: m, dep: d == null ? m : Math.max(m, d), left: d != null };
  };
  const out = [];
  let from = null;   // 앞 기록 { t: 실제 시각, plan: 그 자리 계획 시각 }
  list.forEach((x, i) => {
    if (x === p) return;
    const r = real(x);
    if (r) {
      from = r.left ? { t: r.dep, plan: toMin(x.depart) } : { t: r.arr, plan: toMin(x.arrive) };
      if (!isVisited(v, x)) out.push({ p: x, arrive: null, visit: true });
      return;
    }
    const next = list.slice(i + 1).find(y => real(y));
    const to = next ? real(next).arr : null, plan = toMin(x.arrive);
    if (to == null || plan == null) return;
    if (!from || from.plan == null) from = { t: Math.min(plan, to), plan };
    const span = toMin(next.arrive) - from.plan;
    const rate = span > 0 ? Math.min(1, Math.max(0, to - from.t) / span) : 0;
    const t = Math.min(to, Math.max(from.t, Math.round(from.t + (plan - from.plan) * rate)));
    out.push({ p: x, arrive: hmOf(t), visit: !isVisited(v, x) });
  });
  return out;
}

const hmOf = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

/** 이만큼(분) 넘게 계획과 어긋나면 "남은 일정 다시 계산"을 권함 */
export const REPLAN_MIN = 10;

/**
 * "남은 일정 다시 계산"을 권할지. 마지막 기록이 계획(실시간 계산 반영)과 REPLAN_MIN분 넘게 어긋나고 뒤에 장소가 남았을 때
 * @returns dayDelay 결과 + { rest: 남은 장소 수 } 또는 null
 */
export function replanCue(v, date) {
  const ref = dayDelay(v, date);
  if (!ref || Math.abs(ref.delay) < REPLAN_MIN) return null;
  const rest = dayPoints(v, date).filter(p => p.order > ref.order).length;
  return rest ? Object.assign({ rest }, ref) : null;
}

/** 서버 다시 계산에 보낼 기준 { order, arrive, depart } (기록 그대로) */
export function replanAnchor(v, p) {
  return { order: p.order, arrive: arrivedAt(v, p) || '', depart: departedAt(v, p) || '' };
}

/**
 * 일정을 고쳐서(체류·추가·이동 등) 실시간 계산이 풀렸을 때 다시 계산할 기준. 필요 없으면 null
 *  마지막 기록 기준. 내 기록이 없으면(일행이 계산한 것) 옛 기준 장소를 이름으로 찾아 그 시각 그대로
 * @param before 고치기 전 보기  @param after 고친 뒤 보기
 */
export function reapplyAnchor(before, after, date) {
  const old = before && before.live ? before.live[date] : null;
  if (!old || !after || (after.live && after.live[date])) return null;
  const pts = dayPoints(after, date);
  const hasRest = p => pts.some(x => x.order > p.order);
  const ref = dayDelay(after, date);
  if (ref) return hasRest(ref.p) ? replanAnchor(after, ref.p) : null;
  const was = dayPoints(before, date).find(p => p.order === old.order);
  const same = was ? pts.filter(p => p.place === was.place) : [];
  if (!same.length) return null;
  const p = same.reduce((x, y) => (Math.abs(y.order - old.order) < Math.abs(x.order - old.order) ? y : x));
  return hasRest(p) ? { order: p.order, arrive: old.arrive, depart: old.depart || '' } : null;
}

/* ── 지금 / 다음 ── */

/** 그날 일정이 끝나는 시각(분). 자정을 넘긴 일정은 24시 넘는 값 ("25:40" → 1540). 일정이 없으면 null */
export function dayEndMin(v, date) {
  let end = null;
  dayPoints(v, date).forEach(p => {
    const m = toMin(p.depart) != null ? toMin(p.depart) : toMin(p.arrive);
    if (m != null && (end == null || m > end)) end = m;
  });
  return end;
}

/**
 * 일정 기준 "지금". 전날 일정이 자정을 넘겨 아직 이어지는 동안은 전날 날짜에 24시를 넘긴 분으로 봄
 *  (12/31 일정이 25:40까지면 1/1 0:30 → { date: '2026-12-31', min: 1470 }). 그 밖엔 받은 그대로
 *  지금·다음, 남은 시간, 환승 단계, 막차, 도착 제안이 모두 이 값을 씀
 * @param nt tokyoNow() 결과
 */
export function tripClock(v, nt) {
  if (!v || !nt) return nt;
  const prev = addDays(nt.date, -1);
  const end = dayEndMin(v, prev);
  return end != null && end >= 1440 && nt.min + 1440 <= end ? { date: prev, min: nt.min + 1440 } : nt;
}

/** 밤새 타고 가는 교통(야간버스 등)을 "교통 장소에 자정 넘겨 3시간 넘게 머묾"으로 적은 곳인지 */
export function nightRide(v, p) {
  const a = toMin(p.arrive), d = toMin(p.depart);
  if (a == null || d == null || d < 1440 || d - a < 180) return false;
  const pl = placeOf(v, p);
  return pl ? pl.type === '교통' : /버스|bus|夜行|야간|페리|フェリー/i.test(p.place || '');
}

/**
 * 지금 머무는 곳(cur), 다음 갈 곳(next), 그다음(after). 오늘 일정이 없으면 다가오는 일정에서 찾음
 * @param nt tokyoNow() 결과
 */
export function nowNext(v, nt = tokyoNow()) {
  const today = dayPoints(v, nt.date);
  const list = today.length ? today : v.points.filter(p => p.date > nt.date).slice(0, 3);
  let cur = null, nextIdx = -1;
  list.forEach((p, i) => {
    const a = toMin(p.arrive), d = toMin(p.depart);
    const done = p.date === nt.date && !!departedAt(v, p);
    const here = p.date === nt.date && !done && ((a != null && d != null && a <= nt.min && nt.min <= d) || (!!arrivedAt(v, p) && (d == null || nt.min <= d)));
    if (here) cur = p;
    if (nextIdx === -1 && !done && !here && (p.date > nt.date || (a != null && a > nt.min) || (cur == null && d != null && nt.min <= d))) nextIdx = i;
  });
  let next = nextIdx >= 0 ? list[nextIdx] : null;
  let after = nextIdx >= 0 ? list[nextIdx + 1] || null : null;
  // 오늘 남은 게 없으면 내일 첫 장소를 다음으로
  if (!next && today.length) next = v.points.find(p => p.date > nt.date) || null;
  return { cur, next, after, today };
}

/** 다음 장소까지 남은 분 (지연 예측 반영). 오늘이 아니면 null */
export function remainMin(v, p, nt) {
  if (!p || p.date !== nt.date) return null;
  const pr = predictedMin(v, p);
  const a = pr != null ? pr : toMin(p.arrive);
  return a == null ? null : a - nt.min;
}

/**
 * 그날 장소마다의 상태: 'now'(머무는 중) | 'next'(다음 갈 곳) | 'past'(지남) | 'future'
 * @returns Map<order, state>
 */
export function stopStates(v, date, nt = tokyoNow()) {
  const out = new Map();
  const pts = dayPoints(v, date);
  if (date < nt.date) { pts.forEach(p => out.set(p.order, 'past')); return out; }
  if (date > nt.date) { pts.forEach(p => out.set(p.order, 'future')); return out; }
  pts.forEach(p => {
    const a = toMin(p.arrive), d = toMin(p.depart);
    if (departedAt(v, p)) out.set(p.order, 'past');
    else if ((a != null && d != null && a <= nt.min && nt.min <= d) || (arrivedAt(v, p) && (d == null || nt.min <= d))) out.set(p.order, 'now');
    else if ((d != null ? d : a) != null && (d != null ? d : a) < nt.min) out.set(p.order, 'past');
    else out.set(p.order, 'future');
  });
  // 머무는 곳이 없으면(이동 중) 처음 다가오는 곳이 '다음'. 머무는 중이어도 그 뒤 첫 곳은 '다음'
  const nx = pts.find(p => out.get(p.order) === 'future');
  if (nx) out.set(nx.order, 'next');
  return out;
}

/* ── 하루 요약 (돈·걷기) ── */

/** 한 장소의 1인당 계획 금액(엔). 예산 시트 1인당(perOrig/per) 우선, 예산 연결 없으면 일정 금액(yen) */
export function planPerYen(p, rate) {
  if (p.perCur === '¥' && p.perOrig != null && !isNaN(p.perOrig)) return Number(p.perOrig);
  if (p.per != null && !isNaN(p.per) && rate) return p.per / rate;
  if (p.yen != null && !isNaN(p.yen)) return Number(p.yen);
  return null;
}

/** 그날 1인당 예산 합계와 결제 여부 (같은 예산 번호는 한 번만). 원화 기준 */
export function daySpend(v, date) {
  const seen = {};
  let total = 0, paid = 0;
  dayPoints(v, date).forEach(p => {
    const per = p.per != null && !isNaN(p.per) ? p.per : (p.yen != null && !isNaN(p.yen) && v.rate ? p.yen * v.rate : 0);
    if (!per) return;
    const key = p.budgetId || vk(p);
    if (seen[key]) return;
    seen[key] = true;
    total += per;
    if (p.paid) paid += per;
  });
  return { total, paid, left: total - paid };
}

/** 장소 없는 지출(편의점 등): 날짜마다 한 칸, 키 "날짜#기타". 그 안의 하나하나는 etc.js */
export const ETC = '기타';
export const ETC_NAME = '편의점·간식';
export const etcKey = date => date + '#' + ETC;
/** 기타 지출 입력 창·저장에 쓰는 가짜 장소 (vk가 etcKey와 같음) */
export const etcPoint = date => ({ date, order: ETC, place: ETC_NAME, placeKey: '' });

/**
 * 그날 예산 (실제 지출 반영). 장소를 예산 번호(없으면 장소 키)로 묶은 단위마다
 *  기록이 있으면 실제, 없으면 계획. 계획 없던 지출·기타 지출은 더함. 기록한 단위는 결제한 것으로 봄
 * @returns {{ planYen, planWon, actualYen, deltaYen, effYen, effWon, paidWon, leftWon, has }}
 */
export function dayBudget(v, date) {
  const rate = v.rate || 0;
  const units = new Map();
  dayPoints(v, date).forEach(p => {
    const id = p.budgetId || vk(p);
    if (!units.has(id)) {
      const won = p.per != null && !isNaN(p.per) ? p.per : (p.yen != null && !isNaN(p.yen) && rate ? p.yen * rate : 0);
      const yen = planPerYen(p, v.rate);
      units.set(id, { won: won || 0, yen: yen != null ? yen : 0, paid: !!p.paid, actual: 0, rec: false });
    }
    const sp = v.spend[vk(p)];
    if (sp) { const u = units.get(id); u.actual += Number(sp.amount) || 0; u.rec = true; }
  });
  const etc = v.spend[etcKey(date)];
  if (etc) units.set(etcKey(date), { won: 0, yen: 0, paid: false, actual: Number(etc.amount) || 0, rec: true });
  let planYen = 0, planWon = 0, actualYen = 0, deltaYen = 0, paid = 0, has = false;
  units.forEach(u => {
    planYen += u.yen;
    planWon += u.won;
    if (u.rec) {
      has = true;
      actualYen += u.actual;
      deltaYen += u.actual - u.yen;
      paid += u.won + (u.actual - u.yen) * rate;
    } else if (u.paid) {
      paid += u.won;
    }
  });
  const effWon = Math.round(planWon + deltaYen * rate);
  const paidWon = Math.round(paid);
  return { planYen, planWon, actualYen, deltaYen, effYen: planYen + deltaYen, effWon, paidWon, leftWon: effWon - paidWon, has };
}

/** 그날 교통비 1인 합계(엔)와 요금 미입력 구간 수 */
export function dayFare(v, date) {
  let sum = 0, missing = 0;
  dayPoints(v, date).forEach(p => {
    const s = v.segFrom.get(vk(p));
    if (!s) return;
    if (p.fare == null || isNaN(p.fare)) { if (s.mode === '대중교통' || s.mode === '수동') missing++; return; }
    sum += p.fare;
  });
  return { sum, missing };
}

/** 그날 실제 지출 합계(엔) vs 1인 계획(엔). 기록이 없으면 has=false */
export function dayActual(v, date) {
  let actual = 0, has = false, plan = 0;
  const seen = {};
  dayPoints(v, date).forEach(p => {
    const sp = v.spend[vk(p)];
    if (sp) { actual += sp.amount; has = true; }
    const y = planPerYen(p, v.rate);
    if (y != null) {
      const k = p.budgetId || vk(p);
      if (!seen[k]) { seen[k] = true; plan += y; }
    }
  });
  return { actual, plan, has };
}

/** 그날 걷는 거리 { km, min, many } 또는 null */
export function dayWalk(v, date) {
  const w = v.walk && v.walk[date];
  if (!w || !w.m) return null;
  const km = w.m / 1000;
  return { km, min: w.min || 0, many: !!(v.walkWarnKm && km >= v.walkWarnKm) };
}

/* ── 이동 구간 ── */

export const MODE_KEY = { '대중교통': 'transit', '도보': 'walk', '차': 'car', '수동': 'manual' };
/** 구간 표시 이름. 택시로 바꿔 둔 구간은 택시, 시트에 직접 적은 구간(수동)은 그냥 '이동' */
export function segModeName(s) { return s.taxi && s.taxi.on ? '택시' : s.mode === '수동' ? '이동' : s.mode; }

/**
 * 구간에서 타는 노선들 [{ line, color, vehicle }] (배지용)
 *  같은 노선을 연달아 타면(급행→보통 갈아타기 등) 배지는 하나만. 갈아타는 건 단계 줄과 "환승 N회"가 보여줌
 */
export function segRides(s) {
  if (!Array.isArray(s.steps)) return [];
  return s.steps.filter(x => x.t === 'transit')
    .filter((x, i, a) => i === 0 || x.line !== a[i - 1].line)
    .map(x => ({
      line: x.line, vehicle: x.vehicle || '', color: x.color || lineColor(x.line + ' ' + (x.full || '')) || '',
    }));
}

/**
 * 막차 안내. 서버가 구간마다 last("23:42" / "0:15 (+1)" / "지남" / "-")를 줌
 * @param nt 일정 기준 지금 (tripClock). 자정 넘어 전날 일정이 이어지는 중이면 min이 24시를 넘김
 * @returns {{level:'over'|'tight'|'info', text:string}|null}
 */
export function lastTrain(s, nt = tokyoNow()) {
  const val = String((s && s.last) || '');
  if (!val || val === '-') return null;
  if (val === '지남') return { level: 'over', text: '이 시각엔 막차 끊김 (대중교통 경로 없음)' };
  let lm = toMin(val);
  if (lm == null) return null;
  if (/\(\+1\)/.test(val)) lm += 1440;
  let dep = toMin(s.dep);
  if (dep != null && (/\(\+1\)/.test(String(s.dep)) || dep < 4 * 60)) dep += 1440;
  const hm = fmtHM(val);   // "0:15 (+1)" → "익일 0:15"
  if (s.date === nt.date) {
    const now = nt.min;
    if (now > lm) return { level: 'over', text: '막차 출발(' + hm + ') 지남' };
    if (lm - now <= 60) return { level: 'tight', text: '막차까지 ' + (lm - now) + '분 (' + hm + '까지 출발)' };
  }
  const margin = dep != null ? lm - dep : null;
  return {
    level: margin != null && margin < 30 ? 'tight' : 'info',
    text: '막차 타려면 ' + hm + '까지 출발' + (margin != null ? ', 여유 ' + margin + '분' : ''),
  };
}

/* ── 날씨 ──
 * 서버(Apps Script Weather.js)가 주는 모양
 *   { code, min, max, pop, city, cities: [{ city, code, min, max, rain, snow }] }
 *   code·min·max·city = 그날 가장 오래 머무는 도시, pop = 도시들 중 가장 높은 비·눈 확률
 *   cities = 다니는 순서 (한국 뺌), rain·snow = 그 도시에 있는 시간대의 비·눈 확률(%)
 * 예전 모양 { code, min, max, pop }도 그대로 읽음 (이름 없는 도시 하나로) */
const WX_WET = 30;   // 이 확률 이상인 도시는 이름을 붙여 따로 보여 줌
const WX_HEAVY = [63, 65, 67, 81, 82, 95, 96, 99, 73, 75, 86];
const isSnowCode = c => (c >= 71 && c <= 77) || c === 85 || c === 86;
const isRainCode = c => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
const wxNum = x => (x != null && x !== '' && !isNaN(x) ? Number(x) : null);

/** 날씨 → 도시 목록 [{ city, code, min, max, rain, snow }] */
export function wxCities(w) {
  if (!w || typeof w !== 'object') return [];
  if (Array.isArray(w.cities) && w.cities.length) {
    return w.cities.map(c => ({ city: c.city || '', code: wxNum(c.code), min: wxNum(c.min), max: wxNum(c.max), rain: wxNum(c.rain), snow: wxNum(c.snow) }));
  }
  return [{ city: w.city || '', code: wxNum(w.code), min: wxNum(w.min), max: wxNum(w.max), rain: wxNum(w.pop), snow: null }];
}

/** 한 도시의 비·눈 확률 글 "비 31%" / "눈 40%" / "비 12% 눈 20%". 눈은 10% 이상일 때만, 비는 눈만 올 때 뺌 */
export function wxPrecip(c) {
  const r = c.rain, sn = c.snow;
  const parts = [];
  if (r != null && (r >= 10 || !(sn >= 10))) parts.push('비 ' + Math.round(r) + '%');
  if (sn != null && sn >= 10) parts.push('눈 ' + Math.round(sn) + '%');
  return parts.join(' ');
}

/**
 * 날씨 한 줄 정리. 기온·아이콘은 가장 오래 머무는 도시.
 * 비·눈은 30% 이상인 도시마다 따로, 그런 도시가 없으면 가장 오래 머무는 도시 것 하나
 * @return null | { code, min, max, city, multi, wet: [{ city, text }] }  multi = 그날 도시가 둘 이상 (그때만 도시 이름을 붙임)
 */
export function wxLine(w) {
  const cs = wxCities(w);
  if (!cs.length) return null;
  const main = cs.find(c => c.city === (w.city || '')) || cs[0];
  const hot = cs.filter(c => Math.max(c.rain == null ? -1 : c.rain, c.snow == null ? -1 : c.snow) >= WX_WET);
  const wet = (hot.length ? hot : [main]).map(c => ({ city: c.city, text: wxPrecip(c) })).filter(x => x.text);
  return { code: main.code, min: main.min, max: main.max, city: main.city, multi: cs.length > 1, wet };
}

/** 기온 글 "2° / 9°" (도시가 둘 이상이면 "교토 2° / 9°". bare면 도시 이름 없이) */
export function wxTempText(l, bare) {
  if (!l || l.min == null || l.max == null) return '';
  return (!bare && l.multi && l.city ? l.city + ' ' : '') + Math.round(l.min) + '° / ' + Math.round(l.max) + '°';
}

/** 비·눈 글 조각 ["오사카 비 31%", "교토 비 27%"] (도시가 하나면 이름 없이 ["비 27%"]) */
export function wxWetParts(l) {
  return l ? l.wet.map(x => (l.multi && x.city ? x.city + ' ' : '') + x.text) : [];
}

/** 비·눈 글 한 줄 "오사카 비 31% · 교토 비 27%" */
export function wxWetText(l) {
  return wxWetParts(l).join(' · ');
}

/** 날씨 → 우산·복장 한 줄 팁 배열. 비 확률 숫자는 옆 날씨 배지가 보여주므로 팁에는 안 넣음
 *  우산: 도시들 중 가장 높은 확률(pop) / 눈: 가장 오래 머무는 도시가 눈 예보거나 눈 30% 이상인 도시가 있음 / 복장: 가장 오래 머무는 도시 기온 */
export function weatherTips(w) {
  if (!w || typeof w !== 'object') return [];
  const tips = [];
  const code = Number(w.code);
  const pop = w.pop != null && !isNaN(w.pop) ? Math.round(Number(w.pop)) : null;
  const min = w.min != null && !isNaN(w.min) ? Number(w.min) : null;
  const max = w.max != null && !isNaN(w.max) ? Number(w.max) : null;

  if (isSnowCode(code) || wxCities(w).some(c => c.snow != null && c.snow >= WX_WET)) {
    tips.push({ kind: 'snow', icon: 'umbrella', text: '눈 예보 · 우산·방수화' });
  } else if (pop != null && pop >= 70) {
    tips.push({ kind: 'rain', icon: 'umbrella', text: '우산 꼭 챙기기' });
  } else if ((pop != null && pop >= 40) || (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) {
    tips.push({ kind: 'rain', icon: 'umbrella', text: '접이식 우산' });
  }

  if (min != null && max != null) {
    if (min <= 0) tips.push({ kind: 'cold', icon: 'cold', text: '방한 외투·목도리·핫팩' });
    else if (min <= 5 || max <= 10) tips.push({ kind: 'cold', icon: 'coat', text: '두꺼운 외투·겹쳐 입기' });
    else if (max - min >= 10) tips.push({ kind: 'gap', icon: 'coat', text: '일교차 ' + Math.round(max - min) + '° · 겉옷 챙기기' });
    else if (max >= 26) tips.push({ kind: 'warm', icon: 'sun', text: '가벼운 옷차림·수분 보충' });
    else if (min <= 11) tips.push({ kind: 'gap', icon: 'coat', text: '가벼운 코트·자켓' });
  }
  return tips;
}

/** 날짜 표지판 날씨 연출: 그날 다니는 도시 중 비·눈 예보가 있으면 { kind: 'rain'|'snow', heavy }, 아니면 null.
 *  도시마다 비·눈 확률이 30% 아래면 연출 안 함 (아이콘·숫자로 충분). 눈이 오는 도시가 하나라도 있으면 눈.
 *  비 예보라도 그 도시에 있는 동안 눈 확률이 더 높으면 눈. 센 비(63·65·67·81·82·뇌우)·많은 눈(73·75·86)은 heavy */
export function weatherFx(w) {
  let kind = null, heavy = false;
  wxCities(w).forEach(c => {
    if (c.code == null) return;
    const p = Math.max(c.rain == null ? -1 : c.rain, c.snow == null ? -1 : c.snow);
    if (p >= 0 && p < WX_WET) return;
    const snow = isSnowCode(c.code) || (isRainCode(c.code) && (c.snow || 0) > (c.rain || 0));
    if (!snow && !isRainCode(c.code)) return;
    kind = snow ? 'snow' : (kind || 'rain');
    if (WX_HEAVY.includes(c.code)) heavy = true;
  });
  return kind ? { kind, heavy } : null;
}

export { hhmm };
