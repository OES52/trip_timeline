// 기록 화면 로직 (순수): 여권 도장, 금박, 하루 영수증, 여행 전체 돈 요약
import { vk, isVisited, arrivedAt, pname, placeOf, dayPoints, dayRoute, dayFare, dayWalk, planPerYen } from './trip.js';

/** 장소 종류별 도장 잉크 (여권 종이 위에서 4.5:1 이상) */
export const INK = { '숙소': '#5B3FA8', '식당': '#B23A0E', '카페': '#6E4E3C', '관광지': '#1D4ED8', '쇼핑': '#B0185A', '교통': '#3F4B5E', '기타': '#5A606B' };

/** 문자열 → 0 이상 정수 (도장 기울기·번짐 모양을 장소마다 고정) */
export function hashNum(str) { let h = 0; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }

const glyphW = ch => (ch.codePointAt(0) <= 0x024f ? 0.53 : 1);
export const stampLineWidth = s => Array.from(String(s || '')).reduce((a, c) => a + glyphW(c), 0);

/**
 * 도장 SVG 안에 넣을 이름 줄바꿈 (시각 폭 기준 한 줄 7.2칸, 최대 2줄)
 *  영문 알파벳은 한글보다 폭이 좁아 단어 단위로 자연스럽게 줄바꿈함
 */
export function wrapStampName(name) {
  const MAX = 7.2, lines = [];
  let cur = '', curW = 0;
  String(name || '').trim().split(/\s+/).filter(Boolean).forEach(w => {
    let word = Array.from(w);
    while (word.length) {
      const ww = word.reduce((a, c) => a + glyphW(c), 0);
      const sep = cur ? 0.45 : 0;
      if (curW + sep + ww <= MAX) {
        cur += (cur ? ' ' : '') + word.join('');
        curW += sep + ww;
        word = [];
      } else if (!cur) {
        let part = '', pw = 0;
        while (word.length && (pw + glyphW(word[0]) <= MAX || !part)) {
          const ch = word.shift();
          part += ch;
          pw += glyphW(ch);
        }
        lines.push(part);
      } else {
        lines.push(cur);
        cur = '';
        curW = 0;
      }
    }
  });
  if (cur) lines.push(cur);
  if (lines.length > 2) {
    lines.length = 2;
    let out = '', ow = 0;
    for (const ch of Array.from(lines[1])) {
      if (ow + glyphW(ch) > MAX - 0.8) break;
      out += ch;
      ow += glyphW(ch);
    }
    lines[1] = out + '…';
  }
  return lines;
}

/** 여권 칸 열쇠: 장소 키, 없으면 이름 */
export const slotKey = p => p.placeKey || 'n:' + p.place;

/** 도장 칸이 없는 종류: 역·공항·터미널과 숙소는 지나가거나 자는 곳이라 여권에 안 올림 */
export const NO_STAMP = new Set(['교통', '숙소']);
/** 이 일정 점이 도장을 찍는 곳인지 */
export function stampable(v, p) {
  const pl = placeOf(v, p);
  return !NO_STAMP.has((pl && pl.type) || '기타');
}

/** 사용자 한 명이 찍은 도장 수 (visited = raw.visitedBy[사용자]). 같은 장소는 한 번 */
export function stampCount(v, visited) {
  if (!visited) return 0;
  const got = new Set();
  v.points.forEach(p => { if (visited[vk(p)] && stampable(v, p)) got.add(slotKey(p)); });
  return got.size;
}

/**
 * 여권에 올라갈 장소: 일정 순서대로, 같은 장소는 처음 나오는 날 한 칸 (교통·숙소 빼고)
 * @returns {{ key, date, point, place, name, type, visits }[]}
 */
export function passSlots(v) {
  const seen = new Map(), out = [];
  v.points.forEach(p => {
    if (!stampable(v, p)) return;
    const k = slotKey(p);
    if (!seen.has(k)) {
      const pl = placeOf(v, p);
      const s = { key: k, date: p.date, point: p, place: pl, name: pname(v, p), type: (pl && pl.type) || '기타', points: [], visits: [] };
      seen.set(k, s);
      out.push(s);
    }
    const s = seen.get(k);
    s.points.push(p);
    if (isVisited(v, p)) s.visits.push(p);
  });
  return out;
}

/**
 * 금박 도장 이유 (없으면 ''). 숙소·교통 빼고: 재방문 > 2시간 넘게 머묾 > 저녁 6시 넘어 들른 관광지·쇼핑
 */
export function rareOf(v, slot) {
  const vs = slot.visits;
  if (!vs.length || slot.type === '숙소' || slot.type === '교통') return '';
  if (vs.length >= 2) return '재방문';
  if (vs.some(p => (p.stay || 0) >= 120)) return '오래 머묾';
  if ((slot.type === '관광지' || slot.type === '쇼핑') && vs.some(p => { const m = /^(\d+):/.exec(arrivedAt(v, p) || p.arrive || ''); return m && Number(m[1]) >= 18; })) return '밤 풍경';
  return '';
}

/** 여권 전체: 날짜별 칸, 찍은 수, 금박 수 */
export function passport(v) {
  const slots = passSlots(v).map(s => Object.assign(s, { rare: rareOf(v, s) }));
  const days = v.dates.map(d => ({ date: d, slots: slots.filter(s => s.date === d) })).filter(d => d.slots.length);
  return { slots, days, got: slots.filter(s => s.visits.length).length, gold: slots.filter(s => s.rare).length };
}

/**
 * 하루 영수증
 * @param nt tokyoNow() 결과 (앞으로 올 날이면 "예정")
 */
export function receipt(v, date, nt, userId) {
  const pts = dayPoints(v, date);
  const items = pts.map(p => {
    const sp = v.spend[vk(p)];
    return { key: vk(p), time: arrivedAt(v, p) || p.arrive || '', name: pname(v, p), done: isVisited(v, p), stamp: stampable(v, p), amount: sp ? Number(sp.amount) || 0 : null, memo: sp && sp.memo ? sp.memo : '' };
  });
  const stampItems = items.filter(x => x.stamp);
  const fare = dayFare(v, date).sum;
  const spent = items.reduce((a, x) => a + (x.amount || 0), 0);
  const w = dayWalk(v, date);
  const no = v.dates.indexOf(date) + 1;
  return {
    date, no, user: userId || '-', route: dayRoute(v, date).map(x => x.name).join(' → '),
    items, stamps: stampItems.filter(x => x.done).length, total: stampItems.length,
    walkKm: w ? w.km : null, walkMin: w ? w.min : null,
    fare, spent, sum: spent + fare,
    planned: date > nt.date || (date === nt.date && !items.some(x => x.done || x.amount != null)),
  };
}

/**
 * 여행 전체 돈: 쓴 돈(기록), 교통비, 1인 예산(엔), 날짜별 합
 * @returns {{ spent, fare, plan, days: { date, spent, fare, plan, n }[], n }}
 */
export function moneySummary(v) {
  const days = v.dates.map(d => {
    let spent = 0, n = 0, plan = 0;
    const seen = {};
    dayPoints(v, d).forEach(p => {
      const sp = v.spend[vk(p)];
      if (sp) { spent += Number(sp.amount) || 0; n++; }
      const y = planPerYen(p, v.rate);
      if (y != null) { const k = p.budgetId || vk(p); if (!seen[k]) { seen[k] = 1; plan += y; } }
    });
    return { date: d, spent, fare: dayFare(v, d).sum, plan, n };
  });
  const sum = k => days.reduce((a, d) => a + d[k], 0);
  return { days, spent: sum('spent'), fare: sum('fare'), plan: sum('plan'), n: sum('n') };
}
