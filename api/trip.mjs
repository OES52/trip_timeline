// 일정 시각 계산 (server.mjs·arrive.mjs가 같이 씀)
// 일정 시각(HH:MM, 25:10 같은 자정 넘김 포함) → 분
export const toMin = s => { const m = String(s || '').match(/^(\d+):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
// 그 날짜 0시(여행 시간대)의 실제 시각(ms)
export const dayStart = (date, tzMin) => Date.parse(date + 'T00:00:00Z') - tzMin * 60000;
// 화면 dayDelay와 같은 규칙: 그날 마지막 도착·종료 기록 기준 지연(분). 종료(~HH:MM)가 있으면 계획 출발 대비
// 일정 수정 인자 [key, op, value, user, pin] → 번호가 바뀌는 날짜들 (자동 도착·출발 알림 기억을 지울 날)
const REORDER_OPS = ['add', 'move', 'remove', 'skip', 'unskip'];
export function editDates(args) {
  const [key, op, value] = Array.isArray(args) ? args : [];
  if (REORDER_OPS.indexOf(op) === -1) return [];
  const out = [String(key || '').split('#')[0], value && typeof value === 'object' ? String(value.date || '') : ''];
  return out.filter((d, i) => d && out.indexOf(d) === i);
}

export function dayDelay(points, arrived, date) {
  let ref = null;
  points.filter(p => p.date === date).sort((a, b) => a.order - b.order).forEach(p => {
    const raw = String(arrived[p.date + '#' + p.order] || '');
    if (!raw) return;
    const parts = raw.split('~');
    const useDep = !!(parts[1] && toMin(parts[1]) != null && toMin(p.depart) != null);
    const pm = useDep ? toMin(p.depart) : toMin(p.arrive);
    const am = useDep ? toMin(parts[1]) : toMin(parts[0]);
    if (am == null || pm == null) return;
    let d = am - pm;
    if (d < -720) d += 1440;
    if (d > 720) d -= 1440;
    ref = { order: p.order, delay: d };
  });
  return ref;
}
