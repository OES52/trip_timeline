// 실시간 GPS 기반 진행률·남은 시간·예상 도착·지연 계산 (API 호출 없이 오프라인에서도 동작)
//  저장된 구간 선(steps[].poly / polyline)과 승·하차역 좌표에 내 위치를 투영해 지금 어느 단계인지와 남은 분을 구함
import { toMin } from './time.js';
import { haversine, walkMin } from './geo.js';
import { vk, dayPoints, arrivedAt, departedAt, exitPoint } from './trip.js';
import { canSplit } from './steps.js';
import { decodePolyline } from './route.js';

const hmMin = v => {
  const m = String(v || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** 구간 시작 기준 단조 증가 시각 변환기 (자정 넘김 보정) */
function makeSeq(depStr) {
  const d = hmMin(depStr);
  let prev = d == null ? null : d + (/\(\+1\)/.test(String(depStr)) ? 1440 : 0);
  return m => {
    if (m == null) return null;
    let x = m;
    if (prev != null) while (x < prev - 720) x += 1440;
    prev = x;
    return x;
  };
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/**
 * 점 pt([lat, lng])를 꺾은선 coords([[lat, lng], ...])에 수선 투영
 * @returns {{ perpM:number, alongM:number, totalM:number, remainM:number, frac:number } | null}
 */
export function projectOnPolyline(pt, coords) {
  if (!pt || !coords || coords.length < 2) return null;
  const R = 6371000, rad = Math.PI / 180;
  let totalM = 0, bestPerp = Infinity, bestAlong = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i], b = coords[i + 1];
    const cos = Math.cos(((a[0] + b[0]) * 0.5) * rad);
    const ax = (a[1] - pt[1]) * rad * R * cos, ay = (a[0] - pt[0]) * rad * R;
    const bx = (b[1] - pt[1]) * rad * R * cos, by = (b[0] - pt[0]) * rad * R;
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const segLen = Math.sqrt(lenSq);
    const t = lenSq > 0 ? clamp(-(ax * dx + ay * dy) / lenSq, 0, 1) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < bestPerp) {
      bestPerp = d;
      bestAlong = totalM + t * segLen;
    }
    totalM += segLen;
  }
  const remainM = Math.max(0, totalM - bestAlong);
  const frac = totalM > 0 ? clamp(bestAlong / totalM, 0, 1) : 0;
  return { perpM: bestPerp, alongM: bestAlong, totalM, remainM, frac };
}

/** 구간 전체 선 좌표 복원 (단계별 poly 우선 → 구간 전체 polyline) */
function fullSegCoords(seg) {
  if (!seg) return [];
  const taxiOn = seg.taxi && seg.taxi.on;
  if (!taxiOn && Array.isArray(seg.steps) && seg.steps.some(x => x.poly)) {
    let out = [];
    seg.steps.forEach(x => {
      if (!x.poly) return;
      const ll = decodePolyline(x.poly);
      if (ll.length) out = out.concat(out.length ? ll.slice(1) : ll);
    });
    if (out.length >= 2) return out;
  }
  return seg.polyline ? decodePolyline(seg.polyline) : [];
}

/** 전체 선에서 두 지점 사이 부분 선 잘라내기 (45KB 제한으로 단계 poly가 비었을 때 대비) */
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

/**
 * 실시간 GPS 기반 다음 장소 진행·도착 예측
 * @param v buildView() 결과
 * @param p 다음 장소 (next)
 * @param me pos.value ({ lat, lng })
 * @param nowMin tripClock().min (일본 시간 기준 분, 자정 넘김 포함)
 */
export function liveEta(v, p, me, nowMin) {
  if (!v || !p || !me || me.lat == null || me.lng == null || p.lat == null || p.lng == null || nowMin == null) return null;
  if (arrivedAt(v, p)) return null;

  const pt = [me.lat, me.lng];
  const destPt = [p.lat, p.lng];
  const dDest = haversine(pt, destPt);
  const planMin = toMin(p.arrive);
  const seg = v.segTo ? v.segTo.get(vk(p)) || null : null;
  const pts = dayPoints(v, p.date);
  const prev = pts.find(x => x.order === (seg ? seg.fromOrder : p.order - 1)) || null;
  const prevOut = prev && prev.lat != null && prev.lng != null ? exitPoint(prev) : null;
  const dPrevOut = prevOut ? haversine(pt, prevOut) : Infinity;
  const dPrevIn = prev && prev.lat != null && prev.lng != null ? haversine(pt, [prev.lat, prev.lng]) : Infinity;
  const dPrev = Math.min(dPrevOut, dPrevIn);

  const finish = obj => {
    const diff = obj.eta != null && planMin != null ? planMin - obj.eta : null;
    return Object.assign({ diff, planMin }, obj);
  };

  // 목적지 바로 앞 (80m 안)
  if (dDest <= 80) {
    return finish({ phase: 'arriving', eta: nowMin, remMin: 0, progress: 100, dist: dDest, gpsStep: null });
  }

  const taxiOn = !!(seg && seg.taxi && seg.taxi.on);
  const isTransit = !!(seg && !taxiOn && canSplit(seg));
  const fullCoords = fullSegCoords(seg);
  const fullProj = fullCoords.length >= 2 ? projectOnPolyline(pt, fullCoords) : null;

  // 대중교통 단계 구조화
  let transit = null;
  if (isTransit) {
    const seq = makeSeq(seg.dep);
    const segDep = seq(hmMin(seg.dep));
    const steps = seg.steps || [];
    const rides = [];
    steps.forEach((st, idx) => {
      if (st.t !== 'transit') return;
      const depMin = seq(hmMin(st.dep));
      const arrMin = seq(hmMin(st.arr));
      let coords = st.poly ? decodePolyline(st.poly) : [];
      if (coords.length < 2) coords = sliceBetween(fullCoords, st.fromLL, st.toLL);
      const proj = coords.length >= 2 ? projectOnPolyline(pt, coords) : null;
      const dFrom = st.fromLL ? haversine(pt, st.fromLL) : Infinity;
      const dTo = st.toLL ? haversine(pt, st.toLL) : Infinity;
      rides.push({ x: st, stepIdx: idx, depMin, arrMin, coords, proj, dFrom, dTo });
    });
    const rawSegArr = seq(hmMin(seg.arr));
    const firstIdx = rides.length ? rides[0].stepIdx : 0;
    const lastIdx = rides.length ? rides[rides.length - 1].stepIdx : steps.length;
    const preSteps = steps.slice(0, firstIdx).filter(x => x.t !== 'transit');
    const postSteps = steps.slice(lastIdx + 1).filter(x => x.t !== 'transit');
    const preWalkMin = preSteps.reduce((s, x) => s + (Number(x.min) || 0), 0);
    const postWalkMin = postSteps.reduce((s, x) => s + (Number(x.min) || 0), 0);
    const joinWalk = list => {
      let c = [];
      list.forEach(x => {
        if (!x.poly) return;
        const ll = decodePolyline(x.poly);
        if (ll.length) c = c.concat(c.length ? ll.slice(1) : ll);
      });
      return c.length >= 2 ? projectOnPolyline(pt, c) : null;
    };
    const lastArr = rides.length ? rides[rides.length - 1].arrMin : null;
    const segArr = rawSegArr != null ? rawSegArr : (lastArr != null ? lastArr + postWalkMin : (segDep != null ? segDep + (seg.minutes || 0) : planMin));
    transit = { segDep, segArr, rides, steps, preWalkMin, postWalkMin, preProj: joinWalk(preSteps), postProj: joinWalk(postSteps) };
  }

  //計画 출발 시각 계산
  let schedDep = null;
  if (transit && transit.segDep != null) schedDep = transit.segDep;
  else if (seg && seg.dep) {
    const m = hmMin(seg.dep);
    if (m != null) schedDep = m + (/\(\+1\)/.test(String(seg.dep)) ? 1440 : 0);
  }
  if (schedDep == null && prev) schedDep = toMin(prev.depart);

  // 1. 아직 이전 장소에 머무는 중인지 (반경 120m 안 & 일정 종료 안 누름)
  if (prev && !departedAt(v, prev) && dPrev <= 120 && dDest > 180 && schedDep != null) {
    const moveMin = seg && seg.minutes > 0 ? seg.minutes : walkMin(dDest);
    if (nowMin <= schedDep) {
      const gpsStep = transit && transit.rides.length ? { kind: 'board', ride: transit.rides[0].x } : null;
      return finish({
        phase: 'before_depart',
        schedDep,
        waitDep: schedDep - nowMin,
        moveMin,
        eta: null,
        remMin: null,
        progress: 0,
        dist: dDest,
        gpsStep,
      });
    }
    // 계획 출발 시각은 지났지만, 승차역이 바로 옆이라 첫 열차를 아직 탈 수 있으면 승차 접근으로 넘김
    let canStillCatchFirst = false;
    if (transit && transit.rides.length) {
      const r0 = transit.rides[0];
      const w0 = r0.dFrom <= 90 ? 0 : (isFinite(r0.dFrom) ? walkMin(r0.dFrom) : transit.preWalkMin);
      if (r0.depMin != null && nowMin + w0 <= r0.depMin) canStillCatchFirst = true;
    }
    if (!canStillCatchFirst) {
      const gpsStep = transit && transit.rides.length ? { kind: 'board', ride: transit.rides[0].x, missed: true } : null;
      return finish({
        phase: 'not_departed',
        schedDep,
        lateDep: nowMin - schedDep,
        remMin: moveMin,
        eta: nowMin + moveMin,
        progress: 0,
        dist: dDest,
        gpsStep,
      });
    }
  }

  // 2. 대중교통 구간 단계별 추적
  if (transit && transit.rides.length) {
    const { rides, steps, segDep, segArr, preWalkMin, postWalkMin, preProj, postProj } = transit;
    const totalDur = Math.max(1, (segArr != null && segDep != null ? segArr - segDep : seg.minutes) || 1);
    const last = rides[rides.length - 1];
    const r0 = rides[0];

    // 경로 주변(corridor) 안에 있는지 확인
    let minCorridor = fullProj ? fullProj.perpM : Infinity;
    let bestMaxAllow = 900;
    rides.forEach(r => {
      const allow = r.coords.length === 2 ? 1600 : 900;
      if (r.proj && r.proj.perpM < minCorridor) minCorridor = r.proj.perpM;
      if (allow > bestMaxAllow && r.proj && r.proj.perpM <= allow) bestMaxAllow = allow;
      minCorridor = Math.min(minCorridor, r.dFrom, r.dTo);
    });
    if (preProj) minCorridor = Math.min(minCorridor, preProj.perpM);
    if (postProj) minCorridor = Math.min(minCorridor, postProj.perpM);

    if (minCorridor <= bestMaxAllow) {
      const geomProg = (lo, hi, fallbackRem) => {
        const raw = fullProj && fullProj.perpM <= bestMaxAllow
          ? Math.round(fullProj.frac * 100)
          : Math.round((1 - fallbackRem / totalDur) * 100);
        return clamp(raw, lo, hi);
      };

      // 2-D. 마지막 하차역 내린 뒤 도보 구간
      const dLastStnToDest = last.x.toLL ? haversine(last.x.toLL, destPt) : 0;
      const atOrPastLast =
        (last.dTo <= 160 && (!last.proj || last.proj.frac >= 0.88)) ||
        (postProj && postProj.perpM <= 200 && postProj.frac > 0.05 && (!last.proj || postProj.perpM <= last.proj.perpM + 30)) ||
        (last.proj && last.proj.remainM <= 120 && dDest <= dLastStnToDest + 100);

      if (atOrPastLast) {
        let remMin, remainWalkM = dDest;
        if (postProj && postProj.perpM <= 220 && postProj.totalM > 0 && postWalkMin > 0) {
          remMin = Math.max(1, Math.round(postWalkMin * (1 - postProj.frac)));
          remainWalkM = postProj.remainM;
        } else {
          remMin = walkMin(dDest);
        }
        const eta = nowMin + remMin;
        return finish({
          phase: 'final_walk',
          eta,
          remMin,
          progress: geomProg(75, 99, remMin),
          dist: remainWalkM,
          ride: last.x,
          gpsStep: { kind: 'walk', ride: last.x, min: remMin },
        });
      }

      // 2-C. 중간 환승역 대기·환승 도보
      for (let k = 1; k < rides.length; k++) {
        const prevR = rides[k - 1], nextR = rides[k];
        const nearXfer = (prevR.dTo <= 220 || nextR.dFrom <= 220) &&
          (!prevR.proj || prevR.proj.frac >= 0.85 || prevR.dTo <= 160) &&
          (!nextR.proj || nextR.proj.alongM <= 180 || nextR.dFrom <= 160);
        if (nearXfer) {
          const wStn = nextR.dFrom <= 90 ? 0 : (isFinite(nextR.dFrom) ? walkMin(nextR.dFrom) : 2);
          const atStn = nowMin + wStn;
          const trainMargin = nextR.depMin != null ? nextR.depMin - atStn : null;
          const afterDep = nextR.depMin != null && segArr != null
            ? Math.max(1, segArr - nextR.depMin)
            : Math.max(1, Number(nextR.x.min) || 10);
          const eta = nextR.depMin != null && trainMargin >= 0
            ? nextR.depMin + afterDep
            : atStn + afterDep;
          const remMin = Math.max(1, eta - nowMin);
          const missed = trainMargin != null && trainMargin < 0;
          return finish({
            phase: 'transfer',
            eta,
            remMin,
            progress: geomProg(15, 90, remMin),
            dist: dDest,
            stnDist: isFinite(nextR.dFrom) ? nextR.dFrom : null,
            walkToStn: wStn,
            trainMargin,
            ride: nextR.x,
            prevRide: prevR.x,
            missed,
            gpsStep: { kind: 'transfer', ride: nextR.x, prev: prevR.x, missed, trainMargin },
          });
        }
      }

      // 2-A. 첫 승차역 접근 도보 또는 승강장 대기
      const beforeFirstRide =
        r0.dFrom <= 160 && (!r0.proj || r0.proj.alongM <= 160) ||
        (!r0.proj || r0.proj.alongM <= 140) && (dPrev <= 1500 || (preProj && preProj.perpM <= 300));

      if (beforeFirstRide) {
        let wStn;
        if (r0.dFrom <= 90) wStn = 0;
        else if (preProj && preProj.perpM <= 240 && preProj.totalM > 0 && preWalkMin > 0) {
          wStn = Math.max(1, Math.round(preWalkMin * (1 - preProj.frac)));
        } else if (isFinite(r0.dFrom)) {
          wStn = walkMin(r0.dFrom);
        } else {
          wStn = preWalkMin;
        }
        const atStn = nowMin + wStn;
        const trainMargin = r0.depMin != null ? r0.depMin - atStn : null;
        const afterDep = r0.depMin != null && segArr != null
          ? Math.max(1, segArr - r0.depMin)
          : Math.max(1, (seg.minutes || 10) - preWalkMin);
        const eta = r0.depMin != null && trainMargin >= 0
          ? r0.depMin + afterDep
          : atStn + afterDep;
        const remMin = Math.max(1, eta - nowMin);
        const missed = trainMargin != null && trainMargin < 0;
        return finish({
          phase: 'board_walk',
          eta,
          remMin,
          progress: geomProg(1, 30, remMin),
          dist: dDest,
          stnDist: isFinite(r0.dFrom) ? r0.dFrom : null,
          walkToStn: wStn,
          trainMargin,
          ride: r0.x,
          missed,
          gpsStep: { kind: 'board', ride: r0.x, walkToStn: wStn, trainMargin, missed },
        });
      }

      // 2-B. 열차·버스 탑승 중 (가장 가까운 탑승 선로 선택)
      let bestK = -1, bestScore = Infinity;
      rides.forEach((r, k) => {
        if (!r.proj) return;
        const allow = r.coords.length === 2 ? 1600 : 900;
        if (r.proj.perpM > allow) return;
        // 같은 선로를 공유하는 환승 구간은 현재 시각에 가까운 단계에 약간의 가중치
        const timePenalty = r.depMin != null && r.arrMin != null && (nowMin < r.depMin - 15 || nowMin > r.arrMin + 30) ? 45 : 0;
        const score = r.proj.perpM + timePenalty;
        if (score < bestScore) { bestScore = score; bestK = k; }
      });

      if (bestK >= 0) {
        const cur = rides[bestK];
        const rideDur = Math.max(1, (cur.arrMin != null && cur.depMin != null ? cur.arrMin - cur.depMin : Number(cur.x.min)) || 1);
        const remRide = Math.max(1, Math.round(rideDur * (1 - cur.proj.frac)));
        const alightEta = nowMin + remRide;
        let eta;
        if (bestK === rides.length - 1) {
          eta = alightEta + postWalkMin;
        } else {
          const nextR = rides[bestK + 1];
          const xferWalk = steps.slice(cur.stepIdx + 1, nextR.stepIdx)
            .filter(x => x.t !== 'transit')
            .reduce((s, x) => s + (Number(x.min) || 0), 0);
          const readyNext = alightEta + xferWalk;
          const afterNextDep = nextR.depMin != null && segArr != null
            ? Math.max(1, segArr - nextR.depMin)
            : Math.max(1, (seg.minutes || 10) - rideDur);
          // 환승 대기 여유가 앞 열차의 소폭 지연을 흡수하면 원래 환승 열차 시각 유지
          eta = nextR.depMin != null && readyNext <= nextR.depMin
            ? nextR.depMin + afterNextDep
            : readyNext + afterNextDep;
        }
        const remMin = Math.max(1, eta - nowMin);
        return finish({
          phase: 'on_ride',
          eta,
          remMin,
          remRide,
          progress: geomProg(5, 98, remMin),
          dist: dDest,
          ride: cur.x,
          nextRide: rides[bestK + 1] ? rides[bestK + 1].x : null,
          gpsStep: { kind: 'ride', ride: cur.x, next: rides[bestK + 1] ? rides[bestK + 1].x : null, remRide },
        });
      }
    }
  }

  // 3. 도보 구간
  const mode = taxiOn ? '차' : (seg ? seg.mode : '');
  if (mode === '도보' || (!seg && dDest <= 3000)) {
    let remMin, dist = dDest, progress = null;
    if (fullProj && fullProj.perpM <= 240 && fullProj.totalM > 0) {
      const baseMin = seg && seg.minutes > 0 ? seg.minutes : Math.max(1, Math.round(fullProj.totalM / 80));
      remMin = Math.max(1, Math.round(baseMin * (1 - fullProj.frac)));
      dist = fullProj.remainM;
      progress = clamp(Math.round(fullProj.frac * 100), 1, 99);
    } else {
      remMin = walkMin(dDest);
      if (prevOut) {
        const tot = haversine(prevOut, destPt);
        if (tot > 120 && dDest <= tot * 1.3) progress = clamp(Math.round((1 - dDest / tot) * 100), 1, 99);
      }
    }
    return finish({ phase: 'walk', eta: nowMin + remMin, remMin, progress, dist, gpsStep: null });
  }

  // 4. 차·택시·수동 구간 (도로·철도 선 투영)
  if (seg && fullProj && fullProj.totalM > 0 && seg.minutes > 0) {
    const allow = mode === '수동' ? 5000 : 1200;
    if (fullProj.perpM <= allow) {
      const remMin = Math.max(1, Math.round(seg.minutes * (1 - fullProj.frac)));
      return finish({
        phase: 'move',
        eta: nowMin + remMin,
        remMin,
        progress: clamp(Math.round(fullProj.frac * 100), 1, 99),
        dist: fullProj.remainM,
        gpsStep: null,
      });
    }
  }

  // 5. 경로 밖 우회·대안 노선 이용 중일 때
  if (dDest <= 2500 && (!seg || seg.minutes <= 45)) {
    const remMin = walkMin(dDest);
    return finish({ phase: 'walk', eta: nowMin + remMin, remMin, progress: null, dist: dDest, gpsStep: null });
  }
  if (prevOut && seg && seg.minutes > 0) {
    const tot = haversine(prevOut, destPt);
    if (tot > 400 && dDest <= tot * 1.4) {
      const frac = clamp(1 - dDest / tot, 0, 0.98);
      const remMin = Math.max(1, Math.round(seg.minutes * (1 - frac)));
      return finish({
        phase: 'approx',
        eta: nowMin + remMin,
        remMin,
        progress: clamp(Math.round(frac * 100), 1, 98),
        dist: dDest,
        approx: true,
        gpsStep: null,
      });
    }
  }

  return finish({ phase: 'far', eta: null, remMin: null, progress: null, dist: dDest, gpsStep: null });
}
