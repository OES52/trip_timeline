// 철도 운행정보 (지연·운행 중지) 화면 규칙. 서버 /api/trains 결과 + 구간 → 보여줄 알림 (순수 로직)
//  서버가 구간마다 탈 노선 id를 맞춰 줌: seg["날짜>출발순서"] = [{ i: 단계 번호(수동 구간 -1), ids }]

/** 이보다 오래된 정보는 안 보여줌 (오프라인이거나 서버가 못 받는 중) */
export const TRAIN_STALE_MS = 20 * 60000;
const RANK = { stop: 3, delay: 2, info: 1, ok: 0 };

/**
 * 정보가 언제 것인지 (기기 시계 기준 ms). got = 받은 기기 시각, age = 받을 때 서버에서 이미 지난 ms
 *  서버 시각(at)을 바로 안 쓰는 건 기기 시계가 틀리거나 시간 미리보기(?now=) 중이어도 맞게 보려고
 */
export const freshAt = info => (info.got != null ? info.got - (info.age || 0) : info.at || 0);

/**
 * 구간에서 탈 노선 중 이상 있는 것 (심한 순서: 운행 중지 > 지연 > 안내)
 * @returns [{ id, name(Yahoo 일본어 이름), line·color(그 단계 한국어 노선 이름·색, 수동 구간은 일본어 이름), level, ko, status, text, posted, url }]
 */
export function segTrains(info, seg, nowMs) {
  if (!info || !info.seg || !info.lines || !seg) return [];
  if (nowMs != null && nowMs - freshAt(info) > TRAIN_STALE_MS) return [];
  const out = new Map();
  for (const e of info.seg[seg.date + '>' + seg.fromOrder] || []) {
    const st = e.i >= 0 && Array.isArray(seg.steps) ? seg.steps[e.i] : null;
    for (const id of e.ids || []) {
      const l = info.lines[id];
      if (!l || l.level === 'ok' || !RANK[l.level] || out.has(id)) continue;
      out.set(id, Object.assign({}, l, { line: (st && st.line) || l.name, color: (st && st.color) || '' }));
    }
  }
  return [...out.values()].sort((a, b) => RANK[b.level] - RANK[a.level]);
}

/** 그날 구간 중 운행정보를 볼 게 있는지 (대중교통·수동 구간, 택시로 바꾼 곳 빼고) */
export function wantsTrains(v, date) {
  return !!(v && date && v.segments.some(s => s.date === date && !(s.taxi && s.taxi.on) && (s.mode === '대중교통' || s.mode === '수동')));
}

/** 일본어 원문을 구글 번역(일→한)으로 여는 주소 */
export const translateUrl = t => 'https://translate.google.com/?sl=ja&tl=ko&op=translate&text=' + encodeURIComponent(String(t || ''));
