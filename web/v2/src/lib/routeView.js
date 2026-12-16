// 경로 중심 화면 로직 (순수): 하루 이동 구간 목록, 역·노선·도보 상세 분해, 지도용 선·역 핀 생성
import { dayPoints, stopStates, pname, segModeName, segRides, MODE_KEY, exitPoint } from './trip.js';
import { decodePolyline, arcPoints, MODE_HEX } from './route.js';
import { canSplit, stepRows } from './steps.js';
import { lineColor } from './colors.js';
import { haversine } from './geo.js';
import { fmtHM } from './time.js';

function sliceBetween(full, fromLL, toLL) {
  if (!full || full.length < 2 || !fromLL || !toLL) return fromLL && toLL ? [fromLL, toLL] : [];
  let i0 = 0, i1 = full.length - 1, d0 = Infinity, d1 = Infinity;
  for (let i = 0; i < full.length; i++) {
    const da = haversine(fromLL, full[i]);
    if (da < d0) { d0 = da; i0 = i; }
  }
  for (let i = i0; i < full.length; i++) {
    const db = haversine(toLL, full[i]);
    if (db < d1) { d1 = db; i1 = i; }
  }
  return i1 > i0 ? full.slice(i0, i1 + 1) : [fromLL, toLL];
}

function legStatus(date, seg, tail, now, states) {
  if (!now || !now.date) return 'future';
  if (date < now.date) return 'past';
  if (date > now.date) return 'future';
  const fromState = states.get(seg.fromOrder);
  const toState = tail ? 'future' : states.get(seg.toOrder);
  if (!tail && (toState === 'past' || toState === 'now')) return 'past';
  if (fromState === 'past' && (toState === 'next' || tail)) return 'now';
  if (fromState === 'now') return 'next';
  return 'future';
}

/**
 * 그날의 이동 구간 목록 (시간·순서 순, 자정 넘는 야간 구간 포함)
 * @param v buildView() 결과  @param date yyyy-mm-dd  @param now tn.value
 */
export function dayRouteLegs(v, date, now) {
  if (!v || !date) return [];
  const states = stopStates(v, date, now || { date: '', min: 0 });
  const dayPts = dayPoints(v, date);
  const list = v.segments
    .filter(s => s.date === date)
    .slice()
    .sort((a, b) => a.fromOrder - b.fromOrder)
    .map(seg => ({ seg, tail: false, id: String(seg.fromOrder) }));
  v.overnight
    .filter(s => s.date === date)
    .forEach(seg => list.push({ seg, tail: true, id: 'over' }));

  return list.map(({ seg, tail, id }) => {
    const fromPt = dayPts.find(p => p.order === seg.fromOrder) || null;
    const toPts = tail ? dayPoints(v, seg.toDate) : dayPts;
    const toPt = toPts.find(p => p.order === seg.toOrder) || null;
    const fromName = fromPt ? pname(v, fromPt) : '출발지';
    const toName = toPt ? pname(v, toPt) : '도착지';
    const taxiOn = !!(seg.taxi && seg.taxi.on);
    const modeKey = taxiOn ? 'taxi' : (MODE_KEY[seg.mode] || 'manual');
    const modeLabel = taxiOn ? '택시' : segModeName(seg);
    const isTransit = !taxiOn && canSplit(seg);
    const rides = taxiOn ? [] : segRides(seg);
    const status = legStatus(date, seg, tail, now, states);
    return {
      id,
      date,
      seg,
      tail,
      fromOrder: seg.fromOrder,
      toOrder: seg.toOrder,
      fromPt,
      toPt,
      fromName,
      toName,
      taxiOn,
      modeKey,
      modeLabel,
      isTransit,
      rides,
      status,
    };
  });
}

/**
 * 처음 열어 둘 구간 id 고르기:
 *  명시한 id -> 지금 이동 중(now) -> 다음 이동(next) -> 첫 대중교통 -> 첫 구간
 */
export function defaultLegId(legs, requestedId) {
  if (!legs || !legs.length) return null;
  if (requestedId != null && legs.some(l => l.id === String(requestedId))) return String(requestedId);
  const hit =
    legs.find(l => l.status === 'now') ||
    legs.find(l => l.status === 'next') ||
    legs.find(l => l.isTransit) ||
    legs[0];
  return hit.id;
}

const toLineFeature = (coords, props) => ({
  type: 'Feature',
  properties: props,
  geometry: { type: 'LineString', coordinates: coords.map(c => [c[1], c[0]]) },
});

/**
 * 구간 하나의 지도 선·역 핀·단계 목록 만들기
 * @returns {{ features: object[], markers: object[], rows: object[], allCoords: number[][], planeLL: number[]|null }}
 */
export function buildLegDetail(v, leg) {
  if (!leg || !leg.seg) return { features: [], markers: [], rows: [], allCoords: [], planeLL: null };
  const { seg, fromPt, toPt, fromName, toName, taxiOn, isTransit, modeKey, modeLabel } = leg;
  const originLL = fromPt && fromPt.lat != null && fromPt.lng != null ? exitPoint(fromPt) : null;
  const destLL = toPt && toPt.lat != null && toPt.lng != null ? [toPt.lat, toPt.lng] : null;

  let fullCoords = [];
  if (!taxiOn && Array.isArray(seg.steps) && seg.steps.some(x => x.poly)) {
    seg.steps.forEach(x => {
      if (!x.poly) return;
      const ll = decodePolyline(x.poly);
      if (ll.length) fullCoords = fullCoords.concat(fullCoords.length ? ll.slice(1) : ll);
    });
  }
  if (fullCoords.length < 2 && seg.polyline) fullCoords = decodePolyline(seg.polyline);
  if (fullCoords.length < 2 && originLL && destLL) fullCoords = arcPoints(originLL, destLL);

  if (isTransit) {
    const steps = seg.steps || [];
    const stepMeta = steps.map(st => {
      const coords = st.poly ? decodePolyline(st.poly) : [];
      if (st.t === 'transit') {
        const boardLL = st.fromLL || coords[0] || null;
        const alightLL = st.toLL || coords[coords.length - 1] || null;
        const finalCoords = coords.length >= 2 ? coords : sliceBetween(fullCoords, boardLL, alightLL);
        return { coords: finalCoords, boardLL, alightLL };
      }
      return { coords, boardLL: null, alightLL: null };
    });

    // 45KB 제한으로 도보 poly가 빠진 경우 앞뒤 역/장소 좌표 사이로 구간 선 복원
    steps.forEach((st, i) => {
      if (st.t === 'transit' || stepMeta[i].coords.length >= 2) return;
      let prevAlight = null, nextBoard = null;
      for (let k = i - 1; k >= 0; k--) {
        if (steps[k].t === 'transit') { prevAlight = stepMeta[k].alightLL; break; }
      }
      for (let k = i + 1; k < steps.length; k++) {
        if (steps[k].t === 'transit') { nextBoard = stepMeta[k].boardLL; break; }
      }
      const wStart = prevAlight || originLL;
      const wEnd = nextBoard || destLL;
      if (wStart && wEnd) stepMeta[i].coords = sliceBetween(fullCoords, wStart, wEnd);
    });

    const features = [];
    steps.forEach((st, i) => {
      const coords = stepMeta[i].coords;
      if (coords.length < 2) return;
      const ride = st.t === 'transit';
      const color = ride ? (st.color || lineColor(st.line + ' ' + (st.full || '')) || MODE_HEX.transit) : MODE_HEX.walk;
      features.push(toLineFeature(coords, { stepId: 'step-' + i, color, dash: ride ? 0 : 1 }));
    });

    const rawRows = stepRows(seg, fromName, toName);
    const rows = rawRows.map((r, idx) => {
      const focusId = 'r-' + idx;
      if (r.type === 'ride') {
        const st = steps[r.i] || {};
        return Object.assign({}, r, {
          focusId,
          stepId: 'step-' + r.i,
          focusCoords: stepMeta[r.i] ? stepMeta[r.i].coords : [],
          from: st.from || '',
          jfrom: st.jfrom && st.jfrom !== st.from ? st.jfrom : '',
          to: st.to || '',
          jto: st.jto && st.jto !== st.to ? st.jto : '',
          dep: st.dep || '',
          arr: st.arr || '',
        });
      }
      if (r.type === 'walk') {
        return Object.assign({}, r, {
          focusId,
          stepId: 'step-' + r.i,
          focusCoords: stepMeta[r.i] ? stepMeta[r.i].coords : [],
        });
      }
      return Object.assign({}, r, { focusId });
    });

    // 역 줄과 탑승 역 좌표·노선 1:1 매칭
    rows.forEach((r, idx) => {
      if (r.type !== 'station') return;
      const prevRide = rows[idx - 1] && rows[idx - 1].type === 'ride' ? rows[idx - 1] : null;
      const nextRide = rows[idx + 1] && rows[idx + 1].type === 'ride' ? rows[idx + 1] : null;
      const prevMeta = prevRide && stepMeta[prevRide.i] ? stepMeta[prevRide.i] : null;
      const nextMeta = nextRide && stepMeta[nextRide.i] ? stepMeta[nextRide.i] : null;
      let ll = null;
      if (r.kind === '하차' || r.kind === '하차 후 환승') ll = (prevMeta && prevMeta.alightLL) || (nextMeta && nextMeta.boardLL) || null;
      else ll = (nextMeta && nextMeta.boardLL) || (prevMeta && prevMeta.alightLL) || null;
      r.focusLL = ll;
      r.line = (nextRide && nextRide.line) || (prevRide && prevRide.line) || '';
      r.lineColor = r.kind === '하차' || r.kind === '하차 후 환승' ? r.c1 : r.c2;
    });

    const markers = [];
    const stRowsWithLL = rows.filter(r => r.type === 'station' && r.focusLL);
    const firstStLL = stRowsWithLL[0] ? stRowsWithLL[0].focusLL : null;
    const lastStLL = stRowsWithLL.length ? stRowsWithLL[stRowsWithLL.length - 1].focusLL : null;
    const normStation = s => String(s || '').trim().replace(/\s+/g, '').replace(/(역|駅|station)$/i, '').toLowerCase();

    if (originLL && (!firstStLL || haversine(originLL, firstStLL) > 70)) {
      markers.push({
        id: 'mk-origin',
        kind: 'origin',
        badge: '출발',
        name: fromName,
        ja: '',
        time: fmtHM(seg.dep),
        line: '',
        color: '#56627A',
        ll: originLL,
        focusId: null,
        focusIds: [],
      });
    }

    let mergedFocusId = null;
    stRowsWithLL.forEach((r, idx) => {
      // 같은 역 안 환승(이름이 같거나 220m 이내 도보 환승)은 환승하차·환승 핀을 하나로 합쳐 겹침 방지
      if (r.kind === '하차 후 환승') {
        const nextSt = stRowsWithLL[idx + 1];
        if (nextSt && nextSt.kind === '환승') {
          const sameName = normStation(r.name) !== '' && normStation(r.name) === normStation(nextSt.name);
          const closeWalk = haversine(r.focusLL, nextSt.focusLL) <= 220;
          if (sameName || closeWalk) {
            mergedFocusId = r.focusId;
            return;
          }
        }
      }
      const focusIds = mergedFocusId ? [mergedFocusId, r.focusId] : [r.focusId];
      mergedFocusId = null;
      const kind = r.kind === '승차' ? 'board' : r.kind === '하차' ? 'alight' : 'transfer';
      const badge = r.kind === '하차 후 환승' ? '환승하차' : r.kind;
      markers.push({
        id: 'mk-' + r.focusId,
        kind,
        badge,
        name: r.name,
        ja: r.ja || '',
        time: r.time2 ? r.time + '→' + r.time2 : r.time,
        line: r.line || '',
        color: r.lineColor || MODE_HEX.transit,
        ll: r.focusLL,
        focusId: r.focusId,
        focusIds,
      });
    });

    if (destLL && (!lastStLL || haversine(destLL, lastStLL) > 70)) {
      markers.push({
        id: 'mk-dest',
        kind: 'dest',
        badge: '도착',
        name: toName,
        ja: '',
        time: fmtHM(seg.arr),
        line: '',
        color: '#1B2536',
        ll: destLL,
        focusId: null,
        focusIds: [],
      });
    }

    const allCoords = fullCoords.concat(markers.map(m => m.ll));
    return { features, markers, rows, allCoords, planeLL: null };
  }

  // 비대중교통 구간 (도보, 택시, 차, 수동/비행기)
  const color = MODE_HEX[modeKey === 'taxi' ? 'car' : modeKey] || MODE_HEX.manual;
  const dash = modeKey === 'walk' || modeKey === 'manual' ? 1 : 0;
  const features = fullCoords.length >= 2 ? [toLineFeature(fullCoords, { stepId: 'step-0', color, dash })] : [];
  const planeLL = originLL && destLL && haversine(originLL, destLL) > 300000 && fullCoords.length
    ? fullCoords[Math.floor(fullCoords.length / 2)]
    : null;
  const markers = [];
  if (originLL) {
    markers.push({ id: 'mk-origin', kind: 'origin', badge: '출발', name: fromName, ja: '', time: fmtHM(seg.dep), line: '', color: '#56627A', ll: originLL, focusId: 'r-0', focusIds: ['r-0'] });
  }
  if (destLL) {
    markers.push({ id: 'mk-dest', kind: 'dest', badge: '도착', name: toName, ja: '', time: fmtHM(seg.arr), line: '', color: '#1B2536', ll: destLL, focusId: 'r-2', focusIds: ['r-2'] });
  }
  const rows = [
    { type: 'station', focusId: 'r-0', name: fromName, ja: '', time: fmtHM(seg.dep), time2: '', nd: false, nd2: false, kind: '출발', c1: color, c2: color, focusLL: originLL, line: '', lineColor: color },
    { type: 'move', focusId: 'r-1', stepId: 'step-0', modeKey, label: modeLabel, min: seg.minutes, summary: String(seg.summary || '').replace('[같은 요일 시간표 기준]', '').trim(), c: color, focusCoords: fullCoords },
    { type: 'station', focusId: 'r-2', name: toName, ja: '', time: fmtHM(seg.arr), time2: '', nd: false, nd2: false, kind: '도착', c1: color, c2: color, focusLL: destLL, line: '', lineColor: color },
  ];
  const allCoords = fullCoords.concat(markers.map(m => m.ll));
  return { features, markers, rows, allCoords, planeLL };
}

function rectInterArea(a, b) {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * 화면 픽셀 좌표 기준으로 겹치지 않는 역 이름표 배치 오프셋 계산
 * @param items {{ id:string, x:number, y:number, w:number, h:number, priority:number }[]}
 * @param vp {{ width:number, height:number, padTop?:number, padRight?:number, padBottom?:number, padLeft?:number }}
 * @returns {Record<string, { dx:number, dy:number }>}
 */
export function layoutPinOffsets(items, vp) {
  const out = {};
  if (!items || !items.length) return out;
  const width = Math.max(200, (vp && vp.width) || 390);
  const height = Math.max(160, (vp && vp.height) || 320);
  const padL = (vp && vp.padLeft) || 12;
  const padR = (vp && vp.padRight) || 60;
  const padT = (vp && vp.padTop) || 12;
  const padB = (vp && vp.padBottom) || 12;
  const maxX = Math.max(padL + 80, width - padR);
  const maxY = Math.max(padT + 60, height - padB);

  const sorted = items.slice().sort((a, b) => (a.priority - b.priority) || (a.y - b.y) || (a.x - b.x));
  const placed = [];
  const GAP = 11;
  const PAD = 4;

  sorted.forEach(item => {
    const w = Math.max(48, item.w || 120);
    const h = Math.max(22, item.h || 26);
    const w2 = w / 2, h2 = h / 2;
    const tier1 = h2 + GAP;
    const tier2 = h * 1.55 + GAP + 6;
    const sx1 = Math.round(w * 0.3);
    const sx2 = Math.round(w * 0.34);
    const slots = [
      [0, -tier1],
      [0, tier1],
      [-sx1, -tier1],
      [sx1, -tier1],
      [-sx1, tier1],
      [sx1, tier1],
      [w2 + GAP + 2, 0],
      [-(w2 + GAP + 2), 0],
      [0, -tier2],
      [0, tier2],
      [sx2, -tier2],
      [-sx2, -tier2],
      [sx2, tier2],
      [-sx2, tier2],
    ];

    let bestDx = 0, bestDy = -tier1, bestScore = Infinity;

    slots.forEach(([rawDx, dy], idx) => {
      let dx = rawDx;
      const left = item.x + dx - w2;
      const right = item.x + dx + w2;
      const maxNudge = w * 0.35;
      if (left < padL) dx += Math.min(maxNudge, padL - left);
      else if (right > maxX) dx -= Math.min(maxNudge, right - maxX);

      const box = [item.x + dx - w2, item.y + dy - h2, item.x + dx + w2, item.y + dy + h2];
      const padded = [box[0] - PAD, box[1] - PAD, box[2] + PAD, box[3] + PAD];

      let score = idx * 4 + Math.hypot(dx, dy) * 0.15;
      for (const p of placed) {
        const area = rectInterArea(padded, p);
        if (area > 0) score += area * 1000;
      }
      for (const o of items) {
        const dot = [o.x - 7, o.y - 7, o.x + 7, o.y + 7];
        if (rectInterArea(box, dot) > 0) score += 50000;
      }

      const inW = Math.max(0, Math.min(box[2], maxX) - Math.max(box[0], padL));
      const inH = Math.max(0, Math.min(box[3], maxY) - Math.max(box[1], padT));
      const clipArea = Math.max(0, w * h - inW * inH);
      score += clipArea * 15;

      if (score < bestScore) {
        bestScore = score;
        bestDx = dx;
        bestDy = dy;
      }
    });

    placed.push([item.x + bestDx - w2 - PAD, item.y + bestDy - h2 - PAD, item.x + bestDx + w2 + PAD, item.y + bestDy + h2 + PAD]);
    out[item.id] = { dx: Math.round(bestDx), dy: Math.round(bestDy) };
  });

  return out;
}
