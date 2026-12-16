// JAPAN 2026 Wrapped 여행 결산 데이터 집계 (순수 로직)
//  여행 전(도장·지출 기록 0건)이면 예정 데이터 기반 PREVIEW 모드로 계산
import { dayPoints, dayCity, dayRouteMain, dayWalk, dayFare, pname, placeOf, segModeName, segRides, planPerYen, vk } from './trip.js';
import { passport, moneySummary, spendByCategory } from './passport.js';
import { cityMeta, cityColor, lineColor } from './colors.js';
import { md, dayLabel } from './time.js';

const CAT_META = {
  '교통': { label: '교통', color: '#2B62D9' },
  '식당': { label: '식비', color: '#E2731B' },
  '카페': { label: '카페', color: '#8C6244' },
  '쇼핑': { label: '쇼핑', color: '#C93072' },
  '관광지': { label: '관광', color: '#13945F' },
  '숙소': { label: '숙소', color: '#6E4AC8' },
  '기타': { label: '기타', color: '#687487' },
};

const DNA_MAP = {
  '식당': { title: '미식 탐험가', sub: '맛집이 곧 여행의 목적지' },
  '카페': { title: '감성 카페 호퍼', sub: '골목마다 커피 향 따라 걷기' },
  '쇼핑': { title: '현지 쇼핑 러버', sub: '캐리어 공간이 모자란 수집가' },
  '교통': { title: '철도 마스터', sub: '신칸센과 로컬선을 누비는 패스 러너' },
  '관광지': { title: '명소 정복자', sub: '랜드마크는 하나도 놓치지 않는 타입' },
  '숙소': { title: '여유로운 휴식파', sub: '머무는 공간까지 완벽하게' },
};

function walkCompareText(km) {
  if (!(km > 0)) return '걷기 거리 집계 준비 중';
  if (km >= 42.195) return '마라톤 풀코스 ' + (km / 42.195).toFixed(1) + '회 완주 거리';
  if (km >= 15) return '남산 둘레길(7.5km) 약 ' + (km / 7.5).toFixed(1) + '바퀴';
  if (km >= 5) return '여의도 한 바퀴(8.4km) 약 ' + (km / 8.4).toFixed(1) + '바퀴';
  return '도쿄역 → 시부야 약 ' + Math.max(0.1, km / 6.5).toFixed(1) + '배';
}

function plannedCategories(v) {
  const sums = {};
  const add = (k, amt) => {
    const n = Number(amt) || 0;
    if (n <= 0) return;
    const key = CAT_META[k] ? k : '기타';
    sums[key] = (sums[key] || 0) + n;
  };
  v.dates.forEach(d => {
    add('교통', dayFare(v, d).sum);
    const seen = {};
    dayPoints(v, d).forEach(p => {
      const y = planPerYen(p, v.rate);
      if (!(y > 0)) return;
      const bk = p.budgetId || vk(p);
      if (seen[bk]) return;
      seen[bk] = 1;
      const pl = placeOf(v, p);
      add((pl && pl.type) || '기타', y);
    });
  });
  const total = Object.values(sums).reduce((a, b) => a + b, 0);
  const items = Object.keys(sums)
    .map(key => Object.assign({ key, amount: Math.round(sums[key]), pct: total ? Math.round((sums[key] / total) * 100) : 0 }, CAT_META[key]))
    .sort((a, b) => b.amount - a.amount);
  return { total: Math.round(total), items };
}

/**
 * 여행 전체 데이터를 5장 Wrapped 결산 스토리용 통계 객체로 집계
 * @param v buildView() 결과
 */
export function buildWrapped(v) {
  const ps = passport(v);
  const m = moneySummary(v);
  const preview = ps.got === 0 && m.spent === 0;
  const userId = (v.user && v.user.id) || 'TRAVELER';
  const days = v.dates.length;
  const nights = Math.max(0, days - 1);
  const dateRange = days ? md(v.dates[0]) + ' – ' + md(v.dates[days - 1]) : '';

  // 지나는 대표 도시 목록 (순서 유지, 중복 제거)
  const seenCity = new Set();
  const citiesAll = [];
  v.dates.forEach(d => {
    dayRouteMain(v, d).forEach(c => {
      if (!c.name || seenCity.has(c.name)) return;
      seenCity.add(c.name);
      const meta = cityMeta(c.name);
      citiesAll.push({
        name: c.name,
        color: c.color || cityColor(c.name) || '#2B62D9',
        code: meta.code,
        en: meta.en,
      });
    });
  });
  const jpCities = citiesAll.filter(c => c.code !== 'SEL');
  const cities = jpCities.length ? jpCities : citiesAll;

  // 걷기 거리 & 최다 보행일
  let walkKmRaw = 0;
  let walkMin = 0;
  let maxWalkDay = null;
  v.dates.forEach(d => {
    const w = dayWalk(v, d);
    if (!w) return;
    walkKmRaw += w.km;
    walkMin += w.min || 0;
    if (!maxWalkDay || w.km > maxWalkDay.km) {
      maxWalkDay = { date: d, label: dayLabel(d), km: Number(w.km.toFixed(1)), min: w.min || 0, city: dayCity(v, d).name };
    }
  });
  const walkKm = Number(walkKmRaw.toFixed(1));

  // 대중교통·이동 노선 통계
  const lineMap = new Map();
  let transitMin = 0;
  let totalRides = 0;
  let totalTransfers = 0;
  let longestLeg = null;
  const allSegs = (v.segments || []).concat(v.overnight || []);

  allSegs.forEach(s => {
    const mins = Number(s.minutes) || 0;
    if (mins > 0) transitMin += mins;

    const fromPt = dayPoints(v, s.date).find(p => p.order === s.fromOrder);
    const toDate = s.toDate || s.date;
    const toPt = dayPoints(v, toDate).find(p => p.order === s.toOrder);
    if (mins > 0 && (!longestLeg || mins > longestLeg.min)) {
      longestLeg = {
        from: fromPt ? pname(v, fromPt) : '',
        to: toPt ? pname(v, toPt) : '',
        min: mins,
        mode: segModeName(s),
      };
    }

    if (s.taxi && s.taxi.on) return;
    const steps = Array.isArray(s.steps) ? s.steps.filter(x => x.t === 'transit' && x.line) : [];
    if (steps.length) {
      totalRides += steps.length;
      if (steps.length > 1) totalTransfers += steps.length - 1;
      steps.forEach(st => {
        const key = st.line;
        const cur = lineMap.get(key) || {
          line: st.line,
          color: st.color || lineColor(st.line + ' ' + (st.full || '')) || '#2B62D9',
          count: 0,
          min: 0,
          stops: 0,
        };
        cur.count += 1;
        cur.min += Number(st.min) || 0;
        cur.stops += Number(st.stops) || 0;
        lineMap.set(key, cur);
      });
    } else {
      const rides = segRides(s);
      if (rides.length) {
        totalRides += rides.length;
        if (rides.length > 1) totalTransfers += rides.length - 1;
        rides.forEach(r => {
          const cur = lineMap.get(r.line) || {
            line: r.line,
            color: r.color || lineColor(r.line) || '#2B62D9',
            count: 0,
            min: 0,
            stops: 0,
          };
          cur.count += 1;
          cur.min += Math.round(mins / rides.length);
          lineMap.set(r.line, cur);
        });
      }
    }
  });

  const topLines = Array.from(lineMap.values())
    .sort((a, b) => b.count - a.count || b.min - a.min)
    .slice(0, 3);

  // 지출 & 소비 DNA
  const isPlanAmount = preview && m.plan > 0;
  const totalYen = Math.round(isPlanAmount ? (m.plan + m.fare) : (m.spent + m.fare));
  const rate = Number(v.rate) > 0 ? Number(v.rate) : 0;
  const totalWon = rate ? Math.round(totalYen * rate) : 0;
  const categories = isPlanAmount ? plannedCategories(v) : spendByCategory(v);

  let topSpendDay = null;
  m.days.forEach(d => {
    const sum = Math.round(isPlanAmount ? (d.plan + d.fare) : (d.spent + d.fare));
    if (sum > 0 && (!topSpendDay || sum > topSpendDay.sum)) {
      topSpendDay = { date: d.date, label: dayLabel(d.date), sum, city: dayCity(v, d.date).name };
    }
  });

  const topCatKey = categories.items[0] ? categories.items[0].key : '';
  const dna = DNA_MAP[topCatKey] || { title: '자유 영혼 여행자', sub: '발길 닿는 곳이 곧 코스' };

  // 여권 도장 쇼케이스 (금박 우선 → 찍은 도장 → 프리뷰면 예정 장소)
  const stampsGot = ps.got;
  const stampsTotal = ps.slots.length;
  const stampPct = stampsTotal ? Math.round((stampsGot / stampsTotal) * 100) : 0;
  const goldCount = ps.gold;

  const gotSlots = ps.slots
    .filter(s => s.visits.length)
    .slice()
    .sort((a, b) => (b.rare ? 1 : 0) - (a.rare ? 1 : 0));
  const showcase = (gotSlots.length ? gotSlots : ps.slots)
    .slice(0, 6)
    .map(s => Object.assign({}, s, { city: s.city || dayCity(v, s.date).name }));

  const rank = stampPct >= 90 ? '그랜드 마스터'
    : stampPct >= 65 ? '특급 패스 홀더'
      : stampPct >= 35 ? '로컬 탐험가'
        : preview ? '출발 대기 중' : '여권 개시';

  return {
    preview,
    userId,
    dates: v.dates,
    days,
    nights,
    dateRange,
    cities,
    totalStops: v.points.length,
    walkKm,
    walkMin,
    walkCompare: walkCompareText(walkKm),
    maxWalkDay,
    transitMin,
    longestLeg,
    topLines,
    totalRides,
    totalTransfers,
    totalYen,
    totalWon,
    rate,
    isPlanAmount,
    fareYen: Math.round(m.fare),
    spentYen: Math.round(m.spent),
    spendCount: m.n,
    categories,
    topSpendDay,
    dna,
    stampsGot,
    stampsTotal,
    stampPct,
    goldCount,
    showcase,
    rank,
  };
}
