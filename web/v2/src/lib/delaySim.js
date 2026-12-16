// "+N분 밀리면?" 일정 지연 시뮬레이터 (순수 로직)
//  그날 일정 전체를 +shiftMin만큼 밀었을 때 새로 걸리는 영업 마감·예약 지각·막차 끊김을 실시간 계산
import { toMin, hhmm, fmtHM } from './time.js';
import { dayPoints, placeOf, pname, vk } from './trip.js';
import { warnings } from './hours.js';

/** 분(24시 넘김 포함) → "HH:MM" (예: 1470 → "24:30") */
export function minToHm24(min) {
  if (min == null || !Number.isFinite(min)) return '';
  const m = Math.max(0, Math.round(min));
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}

/** 시각 문자열을 shift분 만큼 뒤로 밈 */
export function shiftTime(str, shift) {
  const m = toMin(str);
  if (m == null) return str || '';
  return minToHm24(m + shift);
}

/**
 * 하루 일정에 +shiftMin 지연을 적용해 충돌(영업 종료·예약 지각·막차)을 시뮬레이션
 * @param v buildView() 결과  @param date yyyy-mm-dd  @param shiftMin 미룰 분(0 이상)
 */
export function simulateDayDelay(v, date, shiftMin) {
  const shift = Math.max(0, Math.round(Number(shiftMin) || 0));
  const stopMap = new Map();
  const segMap = new Map();
  const risks = [];
  if (!v || !date || shift <= 0) return { shift: 0, stopMap, segMap, risks };

  const pts = dayPoints(v, date);
  pts.forEach(p => {
    const key = vk(p);
    const pl = placeOf(v, p);
    const simArrive = p.arrive ? shiftTime(p.arrive, shift) : '';
    const simDepart = p.depart ? shiftTime(p.depart, shift) : '';
    const baseWarns = warnings(p, pl, v.closeSoonMin);

    // 고정/예약 시각은 밀리지 않으므로, 밀린 도착이 고정 시각을 넘으면 지각 경고
    const sp = Object.assign({}, p, { arrive: simArrive, depart: simDepart });
    const simWarns = warnings(sp, pl, v.closeSoonMin);
    const newWarns = simWarns.filter(w => !baseWarns.includes(w));

    const fx = toMin(p.fixed);
    const sa = toMin(simArrive);
    const origA = toMin(p.arrive);
    if (fx != null && sa != null && sa > fx && (origA == null || origA <= fx)) {
      newWarns.unshift('고정·예약 시각(' + p.fixed + ') ' + (sa - fx) + '분 지각');
    }

    const high = newWarns.some(w => /종료|넘김|지각|끝난/.test(w));
    const entry = {
      key,
      arrive: simArrive,
      depart: simDepart,
      newWarns,
      severity: newWarns.length ? (high ? 'over' : 'warn') : 'ok',
    };
    stopMap.set(key, entry);

    newWarns.forEach(text => {
      risks.push({
        kind: 'stop',
        key,
        name: pname(v, p),
        level: high ? 'over' : 'warn',
        text,
      });
    });
  });

  // 막차 충돌 점검
  const segs = (v.segments || []).filter(s => s.date === date)
    .concat((v.overnight || []).filter(s => s.date === date));

  segs.forEach(s => {
    const val = String((s && s.last) || '');
    if (!val || val === '-' || val === '지남') return;
    let lm = toMin(val);
    let dep = toMin(s.dep);
    if (lm == null || dep == null) return;
    if (/\(\+1\)/.test(val)) lm += 1440;
    if (/\(\+1\)/.test(String(s.dep)) || dep < 4 * 60) dep += 1440;

    const baseMargin = lm - dep;
    const simDep = dep + shift;
    const simMargin = lm - simDep;
    const sk = s.date + '#' + s.fromOrder;
    const fromPt = pts.find(p => p.order === s.fromOrder);
    const toPt = (s.toDate ? dayPoints(v, s.toDate) : pts).find(p => p.order === s.toOrder);
    const legName = (fromPt ? pname(v, fromPt) : '') + ' → ' + (toPt ? pname(v, toPt) : '다음');

    if (simMargin < 0 && baseMargin >= 0) {
      const text = '밀린 출발(' + hhmm(simDep) + ')이 막차(' + fmtHM(val) + ')보다 ' + (-simMargin) + '분 늦어 막차 끊김';
      segMap.set(sk, { level: 'over', text, simDep: minToHm24(simDep) });
      risks.push({ kind: 'train', key: sk, stopKey: fromPt ? vk(fromPt) : '', name: legName, level: 'over', text });
    } else if (simMargin >= 0 && simMargin < 30 && baseMargin >= 30) {
      const text = '막차(' + fmtHM(val) + ')까지 여유 ' + simMargin + '분으로 빠듯해짐';
      segMap.set(sk, { level: 'tight', text, simDep: minToHm24(simDep) });
      risks.push({ kind: 'train', key: sk, stopKey: fromPt ? vk(fromPt) : '', name: legName, level: 'warn', text });
    }
  });

  return { shift, stopMap, segMap, risks };
}
