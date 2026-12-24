// 시간별 비·눈·기온 예보 (Open-Meteo, 키 필요 없음). 화면 타임라인의 비 표시와 장소별 기온에 씀
//  날짜마다 0시부터 한 시간 칸: 그 시간에 있을 곳(일정 좌표)의 [강수량 mm, 확률 %, 적설 cm, 눈인지 0|1, 기온 °C, 체감 °C]. 값이 없으면 null
//  Open-Meteo의 강수량·확률·적설은 "앞선 한 시간" 값이라 14시 칸(14:00~15:00)에는 15:00 값을 넣음. 기온·체감은 그 시각 값이라 14:00 값
import { toMin } from './trip.mjs';

export const RAIN = {
  EVERY_MS: 3600000,   // 새로 받는 간격
  RETRY_MS: 600000,    // 못 받았을 때 다시 해 보는 간격
  DAYS: 15,            // 예보가 나오는 마지막 날 (오늘 + 15)
};
const FIELDS = 'precipitation,precipitation_probability,snowfall,temperature_2m,apparent_temperature';
const DAY = 86400000;
const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const today = (now, tz) => new Date(now + tz * 60000).toISOString().slice(0, 10);
const num = x => (x == null || x === '' || isNaN(x) ? null : Number(x));
const r1 = x => Math.round(x * 10) / 10;

/**
 * 날짜·시간마다 있을 곳. 이동 중이거나 일정 앞뒤면 시각이 가장 가까운 장소
 * @return { spots: [{ lat, lng }], days: { 날짜: [칸마다 spots 번호] } }  칸은 24개, 자정을 넘기는 날은 더 많음
 */
export function rainPlan(data, now) {
  const tz = data && data.tzOffsetMin != null ? data.tzOffsetMin : 540;
  const from = today(now, tz), to = addDays(from, RAIN.DAYS);
  const byDate = {};
  ((data && data.points) || []).forEach(p => {
    const lat = num(p.lat), lng = num(p.lng);
    let a = toMin(p.arrive), b = toMin(p.depart);
    if (lat == null || lng == null || (a == null && b == null) || p.date < from || p.date > to) return;
    if (a == null) a = b;
    if (b == null) b = a;
    if (b < a) b += 1440;
    (byDate[p.date] = byDate[p.date] || []).push({ lat, lng, a, b });
  });
  const spots = [], index = new Map(), days = {};
  const spotOf = p => {
    const k = p.lat.toFixed(1) + ',' + p.lng.toFixed(1);   // 약 10km 칸. 예보 격자보다 촘촘히 물을 필요 없음
    if (!index.has(k)) { index.set(k, spots.length); spots.push({ lat: p.lat, lng: p.lng }); }
    return index.get(k);
  };
  Object.keys(byDate).sort().forEach(date => {
    const pts = byDate[date].sort((x, y) => x.a - y.a);
    const n = Math.max(24, Math.ceil(Math.max(...pts.map(p => p.b)) / 60));
    days[date] = Array.from({ length: n }, (_, h) => {
      const t = h * 60 + 30;
      const gap = p => (t < p.a ? p.a - t : t > p.b ? t - p.b : 0);
      return spotOf(pts.reduce((best, p) => (gap(p) < gap(best) ? p : best)));
    });
  });
  return { spots, days };
}

export function rainUrl(plan, now, tz) {
  const dates = Object.keys(plan.days).sort();
  const max = addDays(today(now, tz), RAIN.DAYS);
  const next = addDays(dates[dates.length - 1], 1);   // 23시 칸은 다음 날 0:00 값
  return 'https://api.open-meteo.com/v1/forecast' +
    '?latitude=' + plan.spots.map(s => s.lat.toFixed(4)).join(',') +
    '&longitude=' + plan.spots.map(s => s.lng.toFixed(4)).join(',') +
    '&hourly=' + FIELDS +
    '&timezone=Asia%2FTokyo&start_date=' + dates[0] + '&end_date=' + (next > max ? max : next);
}

/** 적설 7cm = 물 10mm. 내리는 양의 절반 이상이 눈이면 눈. 양이 없으면(확률만) 기온 1°C 이하일 때 눈 */
const isSnow = (mm, cm, temp) => (mm > 0 ? cm / 0.7 >= mm / 2 : temp != null && temp <= 1);

/** 응답(한 곳이면 객체, 여러 곳이면 배열) → { 날짜: [[mm, 확률, cm, 눈, 기온, 체감], ...] }. 하루가 통째로 없으면 그 날짜는 뺌 */
export function rainDays(plan, reply) {
  const list = (Array.isArray(reply) ? reply : [reply]).map(x => {
    const h = (x && x.hourly) || {};
    return { h, at: new Map((h.time || []).map((t, i) => [t, i])) };
  });
  const out = {};
  Object.keys(plan.days).forEach(date => {
    const row = plan.days[date].map((s, hour) => {
      const src = list[s];
      const at = h => src && src.at.get(addDays(date, Math.floor(h / 24)) + 'T' + String(h % 24).padStart(2, '0') + ':00');
      const i = at(hour + 1), i0 = at(hour);
      if (i == null) return null;
      const v = k => num(src.h[k] && src.h[k][i]);
      const deg = k => { const x = num(src.h[k] && src.h[k][i0]); return x == null ? null : Math.round(x) + 0; };   // + 0: -0을 0으로
      const mm = v('precipitation'), pop = v('precipitation_probability'), cm = v('snowfall') || 0;
      if (mm == null && pop == null) return null;
      return [r1(mm || 0), pop == null ? null : Math.round(pop), r1(cm), isSnow(mm || 0, cm, v('temperature_2m')) ? 1 : 0, deg('temperature_2m'), deg('apparent_temperature')];
    });
    if (row.some(Boolean)) out[date] = row;
  });
  return out;
}

export async function fetchRain(plan, now, tz, fetchImpl = fetch) {
  const res = await fetchImpl(rainUrl(plan, now, tz), { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'trip-api/1 (personal travel timeline)' } });
  if (!res.ok) throw new Error('Open-Meteo ' + res.status);
  return rainDays(plan, await res.json());
}

/**
 * tick()을 자주 불러도 1시간에 한 번(일정이 바뀌면 바로) 받음. 못 받으면 마지막 값을 그대로 둠
 * @param getData 일정 데이터  @param onChange 값이 바뀌었을 때  @param load·save 마지막으로 받은 값 보관
 */
export function createRain({ getData, onChange, load, save, log, now = Date.now, fetchImpl }) {
  let state = { at: 0, sig: '', days: {} };
  try {
    const s = load && load();
    if (s && s.days && typeof s.days === 'object') state = { at: Number(s.at) || 0, sig: String(s.sig || ''), days: s.days };
  } catch (e) { /* 처음이거나 파일이 깨짐 */ }
  let failed = { sig: '', at: 0 }, error = '', busy = false;
  return {
    days: () => state.days,
    info: () => ({ at: state.at, error, days: state.days }),
    async tick() {
      const data = getData();
      if (busy || !data) return;
      const t = now();
      const plan = rainPlan(data, t);
      if (!plan.spots.length) return;
      const sig = FIELDS + JSON.stringify(plan);   // 받는 항목이 바뀐 새 버전이면 바로 다시 받음
      if (sig === state.sig && t - state.at < RAIN.EVERY_MS) return;
      if (sig === failed.sig && t - failed.at < RAIN.RETRY_MS) return;
      busy = true;
      try {
        const got = await fetchRain(plan, t, data.tzOffsetMin != null ? data.tzOffsetMin : 540, fetchImpl);
        const days = Object.assign({}, state.days, got);   // 지난 날은 마지막으로 받은 값이 남음
        const changed = JSON.stringify(days) !== JSON.stringify(state.days);
        state = { at: t, sig, days };
        failed = { sig: '', at: 0 };
        error = '';
        if (save) save(state);
        if (changed) onChange();
      } catch (e) {
        failed = { sig, at: t };
        error = e.message;
        log('비 예보 실패', e.message);
      } finally {
        busy = false;
      }
    },
  };
}
