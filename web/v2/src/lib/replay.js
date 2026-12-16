// 하루 리플레이 (순수 로직): 그날 머묾·이동을 시간 순 사건으로 만들고, 재생 위치(u)마다 점 위치·시각·탈것 아이콘을 계산
//  재생 길이 배분: 이동은 제곱근으로 눌러서 짧은 이동도 보이고 긴 이동은 덜 길게, 머묾은 1/4로 압축(최대 30)
//  시계는 실제 일정 시각 그대로
import { toMin } from './time.js';
import { haversine, bearing } from './geo.js';
import { dayPoints, pname, placeOf, isVisited, segModeName, segRides, MODE_KEY, innerPath, exitPoint } from './trip.js';
import { decodePolyline, arcPoints, MODE_HEX } from './route.js';
import { lineColor } from './colors.js';
import { stampable } from './passport.js';

const outLL = p => exitPoint(p);   // 다음 장소로 떠나는 곳 (종착 → 마지막 경유 → 시작)

const SHINKANSEN_RE = /신칸센|新幹線|Shinkansen|노조미|히카리|고다마|미즈호|사쿠라|하야부사|츠바메/i;
const AIRPORT_RE = /공항|空港|Airport/i;
const STAY_ICONS = { '숙소': 'bed', '식당': 'food', '카페': 'coffee', '관광지': 'camera', '쇼핑': 'bag', '교통': 'train' };

function transitIcon(text) {
  if (SHINKANSEN_RE.test(text)) return 'shinkansen';
  if (/버스|バス|Bus/i.test(text)) return 'bus';
  if (/지하철|地下鉄|Subway|Metro/i.test(text)) return 'subway';
  if (/트램|노면|路面|Tram/i.test(text)) return 'tram';
  if (/페리|배|フェリー|Ferry/i.test(text)) return 'boat';
  if (/케이블|ケーブル|로프웨이|ロープウェイ|Cable|Gondola/i.test(text)) return 'cable';
  return 'train';
}

function stepVis(st) {
  if (!st || st.t !== 'transit') return { icon: 'walk', color: MODE_HEX.walk };
  const text = [st.vehicle, st.line, st.full].filter(Boolean).join(' ');
  const icon = transitIcon(text);
  const color = st.color || lineColor(text) || (icon === 'shinkansen' ? '#005BAC' : MODE_HEX.transit);
  return { icon, color };
}

function segVis(v, s, from, to) {
  if (s && s.taxi && s.taxi.on) return { icon: 'taxi', color: MODE_HEX.car };
  const fn = from ? pname(v, from) : '';
  const tn = to ? pname(v, to) : '';
  const sum = s && s.summary ? String(s.summary) : '';
  if ((AIRPORT_RE.test(fn) && AIRPORT_RE.test(tn)) || /비행기|항공|Flight/i.test(sum)) {
    return { icon: 'plane', color: MODE_HEX.plane };
  }
  if (!s) return { icon: 'walk', color: MODE_HEX.walk };
  const k = MODE_KEY[s.mode] || 'manual';
  if (k === 'walk') return { icon: 'walk', color: MODE_HEX.walk };
  if (k === 'car') return { icon: 'car', color: MODE_HEX.car };
  const rides = segRides(s);
  if (rides.length) {
    const r = rides[0];
    const text = [r.vehicle, r.line, sum].filter(Boolean).join(' ');
    const icon = transitIcon(text);
    return { icon, color: r.color || lineColor(text) || (icon === 'shinkansen' ? '#005BAC' : MODE_HEX.transit) };
  }
  if (/버스|バス|Bus/i.test(fn + ' ' + tn + ' ' + sum)) return { icon: 'bus', color: MODE_HEX.transit };
  if (SHINKANSEN_RE.test(sum)) return { icon: 'shinkansen', color: '#005BAC' };
  return k === 'transit' ? { icon: 'train', color: MODE_HEX.transit } : { icon: 'walk', color: MODE_HEX.walk };
}

function stayVis(v, p, f) {
  if (innerPath(p) && f > 0.08 && f < 0.92) return { icon: 'walk', color: MODE_HEX.walk };
  const pl = placeOf(v, p);
  const name = pname(v, p);
  const visited = isVisited(v, p);
  const icon = AIRPORT_RE.test(name) ? 'plane' : (STAY_ICONS[pl && pl.type] || (visited ? 'stamp' : 'pin'));
  return { icon, color: visited ? '#C8372D' : '#1B2536' };
}

/** 머무는 동안 위치: 장소 안 길(시작→경유1→경유2→종착, 도보 모양 있으면 그 길)을 f(0~1)만큼 걸어간 곳. 장소 안 걷기가 없으면 시작점 */
function stayPos(p, f) {
  let ll = p.inner && p.inner.poly ? decodePolyline(p.inner.poly) : [];
  if (ll.length < 2) ll = innerPath(p) || [];
  if (ll.length < 2) return [p.lat, p.lng];
  const cum = [0];
  for (let k = 1; k < ll.length; k++) cum.push(cum[k - 1] + haversine(ll[k - 1], ll[k]));
  const total = cum[cum.length - 1];
  if (!(total > 0)) return ll[0];
  const want = f * total;
  let k = 1;
  while (k < ll.length - 1 && cum[k] < want) k++;
  const seg = cum[k] - cum[k - 1], t = seg > 0 ? (want - cum[k - 1]) / seg : 0;
  return [ll[k - 1][0] + (ll[k][0] - ll[k - 1][0]) * t, ll[k - 1][1] + (ll[k][1] - ll[k - 1][1]) * t];
}

/** 이동 구간 좌표와 단계별 거리 구간: 단계 모양들 → 구간 선 → 휜 선 */
function segPath(s, from, to) {
  let ll = [];
  const stepIdx = [];
  if (s && Array.isArray(s.steps) && s.steps.some(x => x.poly) && !(s.taxi && s.taxi.on)) {
    s.steps.forEach(x => {
      if (!x.poly) return;
      const decoded = decodePolyline(x.poly);
      if (!decoded.length) return;
      const start = ll.length ? ll.length - 1 : 0;
      ll = ll.concat(ll.length ? decoded.slice(1) : decoded);
      const end = ll.length - 1;
      if (end > start) stepIdx.push({ start, end, vis: stepVis(x) });
    });
  }
  if (ll.length < 2 && s && s.polyline) ll = decodePolyline(s.polyline);
  if (ll.length < 2) ll = arcPoints(outLL(from), [to.lat, to.lng]);
  const cum = [0];
  for (let k = 1; k < ll.length; k++) cum.push(cum[k - 1] + haversine(ll[k - 1], ll[k]));
  const spans = stepIdx.map(x => ({ d0: cum[x.start], d1: cum[x.end], icon: x.vis.icon, color: x.vis.color }));
  return { coords: ll, cum, total: cum[cum.length - 1] || 1, spans };
}

/** @returns {{ ev: object[], total: number }} 좌표·시각이 없으면 ev가 빔 */
export function buildReplay(v, date) {
  const pts = dayPoints(v, date).filter(p => p.lat != null && p.lng != null);
  const ev = [];
  pts.forEach((p, i) => {
    const a = toMin(p.arrive), d = toMin(p.depart);
    if (a != null) ev.push({ type: 'stay', p, a, d: d != null && d >= a ? d : a, visited: isVisited(v, p), stamp: stampable(v, p) });
    const nx = pts[i + 1];
    if (!nx) return;
    const dep = toMin(p.depart), arr = toMin(nx.arrive);
    if (dep == null || arr == null) return;
    const s = v.segments.find(x => x.date === date && x.fromOrder === p.order && x.toOrder === nx.order) || null;
    const path = segPath(s, p, nx);
    ev.push({
      type: 'move', s, from: p, to: nx, a: dep, d: Math.max(dep, arr),
      coords: path.coords, cum: path.cum, total: path.total, spans: path.spans, vis: segVis(v, s, p, nx),
    });
  });
  let u = 0;
  ev.forEach(e => {
    const m = Math.max(1, e.d - e.a);
    e.u0 = u;
    e.len = e.type === 'move' ? 6 * Math.sqrt(m) : Math.max(0.5, Math.min(30, m * 0.25));
    u += e.len;
  });
  return { ev, total: u };
}

function along(e, f) {
  const dist = f * e.total;
  let k = 1;
  while (k < e.cum.length - 1 && e.cum[k] < dist) k++;
  const s0 = e.cum[k - 1], s1 = e.cum[k] || s0 + 1;
  const t = Math.max(0, Math.min(1, (dist - s0) / (s1 - s0)));
  const a = e.coords[k - 1], b = e.coords[k] || a;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function spanVis(e, f) {
  if (e.spans && e.spans.length) {
    const dist = f * e.total;
    const hit = e.spans.find(x => dist >= x.d0 && dist <= x.d1) || (f >= 1 ? e.spans[e.spans.length - 1] : e.spans[0]);
    if (hit) return { icon: hit.icon, color: hit.color };
  }
  return e.vis || { icon: 'train', color: MODE_HEX.transit };
}

function headingAt(e, f) {
  if (!e || e.type !== 'move' || !e.coords || e.coords.length < 2) return null;
  const a = along(e, Math.max(0, f - 0.015));
  const b = along(e, Math.min(1, f + 0.015));
  if (Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7) return null;
  return bearing(a, b);
}

function stayHeadingAt(p, f) {
  if (!innerPath(p)) return null;
  const a = stayPos(p, Math.max(0, f - 0.02));
  const b = stayPos(p, Math.min(1, f + 0.02));
  if (Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7) return null;
  return bearing(a, b);
}

/**
 * 재생 위치 u에서의 모습
 * @returns {{ pos:[lat,lng], clock:number(분), label:string, ev, i:number, icon:string, color:string, bearing:number|null }}
 */
export function frameAt(v, R, u) {
  let i = R.ev.findIndex(x => u >= x.u0 && u < x.u0 + x.len);
  if (i < 0) i = R.ev.length - 1;
  const e = R.ev[i];
  const f = Math.max(0, Math.min(1, (u - e.u0) / e.len));
  const clock = e.a + f * (e.d - e.a);
  if (e.type === 'stay') {
    const p = e.p;
    const pos = stayPos(p, f);
    const vis = stayVis(v, p, f);
    return { pos, clock, label: pname(v, p) + (p.activity ? ' · ' + p.activity : ''), ev: e, i, icon: vis.icon, color: vis.color, bearing: stayHeadingAt(p, f) };
  }
  const vis = spanVis(e, f);
  return { pos: along(e, f), clock, label: (e.s ? segModeName(e.s) : '이동') + ' → ' + pname(v, e.to), ev: e, i, icon: vis.icon, color: vis.color, bearing: headingAt(e, f) };
}

/** u까지 지나온 길 (다시 그리기용) [lat,lng][] */
export function trailUntil(v, R, u) {
  const out = [];
  R.ev.forEach(x => {
    if (x.u0 > u) return;
    const f = Math.min(1, (u - x.u0) / x.len);
    if (x.type === 'move') x.coords.forEach((c, k) => { if (x.cum[k] <= f * x.total) out.push(c); });
    else if (innerPath(x.p)) { for (let k = 0; k <= 12; k++) out.push(stayPos(x.p, f * k / 12)); }   // 장소 안 길을 걸은 만큼
    else out.push([x.p.lat, x.p.lng]);
  });
  out.push(frameAt(v, R, Math.min(u, R.total - 1e-6)).pos);
  return out;
}
