// 타임라인 비 표시: 시간별 예보 → 비 오는 구간 → 타임라인에 넣을 선. 장소별 기온도 같은 예보에서
//  v.rain[날짜] = [[강수량 mm, 확률 %, 적설 cm, 눈인지 0|1, 기온 °C, 체감 °C], ...]  칸 번호 = 시 (14번 칸 = 14:00~15:00, 기온은 14:00 값). trip-api가 넣음 (api/rain.mjs)

const POP = 30;     // 이 확률부터 보여 줌 (날씨 줄의 도시 이름 기준과 같음)
const TRACE = 0.1;  // 이보다 적으면 양은 없는 것으로 보고 "올 수도 있음"
const RAIN = [[1, '보슬비'], [3, '약한 비'], [15, '보통 비'], [30, '강한 비'], [Infinity, '매우 강한 비']];   // 1시간 mm 미만
const SNOW = [[1, '약한 눈'], [3, '보통 눈'], [Infinity, '강한 눈']];                                          // 1시간 cm 미만

const scale = kind => (kind === 'snow' ? SNOW : RAIN);
const levelOf = (kind, x) => (x < TRACE ? 0 : scale(kind).findIndex(([max]) => x < max) + 1);

/** 1시간에 오는 양 → "약한 비". 비는 mm, 눈은 cm */
export const rainWord = (kind, x) => scale(kind)[Math.max(1, levelOf(kind, x)) - 1][1];

/** 하루치 시간별 예보 → 구간 [{ from, to, kind: 'rain'|'snow', level, amount, pop }] (분). level 0 = 확률만 있고 양은 없음 */
export function rainBands(hours) {
  const wet = (hours || []).map(x => {
    if (!x) return null;
    const [mm, pop, cm, snow] = x;
    if (pop == null ? mm < TRACE : pop < POP) return null;
    const kind = snow ? 'snow' : 'rain';
    const amount = snow ? cm : mm;
    return { kind, amount, pop, level: levelOf(kind, amount) };
  });
  const out = [];
  wet.forEach((w, h) => {
    if (!w) return;
    const a = wet[h - 1], b = wet[h + 1];
    const dip = a && b && a.kind === w.kind && b.kind === w.kind && w.level < a.level && w.level < b.level;   // 양쪽보다 약한 한 시간
    const level = dip ? Math.min(a.level, b.level) : w.level;
    const last = out[out.length - 1];
    if (last && last.to === h * 60 && last.kind === w.kind && last.level === level) {
      last.to += 60;
      last.amount = Math.max(last.amount, w.amount);
      if (w.pop != null) last.pop = Math.max(last.pop == null ? 0 : last.pop, w.pop);
    } else {
      out.push({ from: h * 60, to: h * 60 + 60, kind: w.kind, level, amount: w.amount, pop: w.pop });
    }
  });
  return out;
}

const detailOf = b => [
  b.level && rainWord(b.kind, b.amount),
  b.level && '1시간 최대 ' + b.amount + (b.kind === 'snow' ? 'cm' : 'mm'),
  b.pop != null && '확률 ' + b.pop + '%',
].filter(Boolean).join(' · ');

function titleOf(b, prev, ongoing) {
  const n = b.kind === 'snow' ? '눈' : '비';
  if (!b.level) return n + (prev && prev.level ? ' 그칠 수도 있음' : ' 올 수도 있음');
  if (ongoing) return n + ' 오는 중';
  if (!prev || !prev.level) return n + ' 시작';
  if (prev.kind !== b.kind) return n + (b.kind === 'snow' ? '으로 바뀜' : '로 바뀜');
  return n + (b.level < prev.level ? ' 약해짐' : b.kind === 'snow' ? ' 많아짐' : ' 굵어짐');
}

/**
 * 타임라인에 넣을 선 [{ m, title, detail, icon, strip }]
 *  strip = 이 선부터 아래 줄들 왼쪽 띠의 진하기 (1~5, 0이면 띠 끝). 눈은 같은 단계보다 한 칸 진하게
 * @param from 이 시각(분)부터만. 이미 오고 있으면 그 시각에 "비 오는 중"
 */
export function rainEvents(hours, from) {
  const bands = rainBands((hours || []).map((x, h) => ((h + 1) * 60 > from ? x : null)));   // 지난 시간의 양은 "최대"에 안 섞이게
  const before = rainBands(hours).find(b => b.from < from && b.to >= from && b.level) || null;   // from 바로 앞까지 오던 비
  const out = [];
  let rained = false;   // 이번에 이어진 비에서 실제로 내린 적이 있는지
  bands.forEach((b, i) => {
    const ongoing = !i && b.from <= from && !!before;
    const prev = i && bands[i - 1].to === b.from ? bands[i - 1] : ongoing ? before : null;
    const next = bands[i + 1];
    rained = (prev ? rained || ongoing : false) || b.level > 0;
    out.push({
      m: Math.max(b.from, from), title: titleOf(b, prev, ongoing), detail: detailOf(b), icon: b.kind,
      strip: b.kind === 'snow' ? b.level + 1 : Math.max(1, b.level),
    });
    if (!next || next.from !== b.to) {
      out.push({ m: b.to, title: (b.kind === 'snow' ? '눈' : '비') + (rained ? ' 그침' : ' 예보 끝'), detail: '', icon: 'cloud', strip: 0 });
    }
  });
  return out;
}

/** 이 시각(분)에 가까운 정각의 { t: 기온, feels: 체감 } (°C). 예보가 없으면 null */
export function tempAt(hours, min) {
  if (!hours || min == null) return null;
  const x = [Math.round(min / 60), Math.floor(min / 60)].map(h => hours[h]).find(r => r && r[4] != null);
  return x ? { t: x[4], feels: x[5] == null ? null : x[5] } : null;
}

const TEMP_STEP = 3;   // 체감이 이만큼(°C) 바뀌면 다시 보여 줌

/** 하루 장소들의 기온(tempAt 값, 없으면 null) → 줄에 바로 보일지. 첫 장소와, 마지막으로 보여준 체감에서 많이 바뀐 곳만 */
export function tempShown(temps) {
  let last = null;
  return temps.map(x => {
    if (!x) return false;
    const f = x.feels ?? x.t;
    if (last != null && Math.abs(f - last) < TEMP_STEP) return false;
    last = f;
    return true;
  });
}
