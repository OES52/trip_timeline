// 메모에 적은 마감 시각("13시 50분 넘기면 못들어감") 읽기와 여유 계산 (순수 로직)
import { fmtDur, toMin } from './time.js';

// 시각 셋: "13시 50분", "15:40", 앞에 나온 시에 이어 쓰는 "20분까지"
const TIME = /(\d{1,2})\s*시(?!\s*간)\s*(?:(\d{1,2})\s*분)?|(\d{1,2}):(\d{2})|(\d{1,2})\s*분(?=\s*까지)/g;
// 시각 바로 뒤에 이 말이 와야 마감 ("08시에 루쿠아 예약"은 그때 할 일이라 아님)
const AFTER = [
  /^\s*(?:이?전\s*)?까지/,
  /^\s*이?전에?\s*(?:마감|도착|입장|가야|들어|주문|탑승|접수)/,
  /^\s*[을를]?\s*(?:넘기면|넘으면|지나면)/,
  /^\s*마감/,
];
const BOOKED = /^\s*예약(?!\s*(?:시작|오픈|하기|가능|불가|취소))/;
const RACE = /^\s*발주/;
const FINAL = /최종\s*(입장|탑승|주문|접수)?\s*$/;
const LAST_ORDER = /(?:L\.?\s*O\.?|라스트\s*오더)\s*$/i;
const WORDS = [[/입장|들어/, '입장 마감'], [/주문|오더/, '주문 마감'], [/탑승/, '탑승 마감'], [/접수/, '접수 마감'], [/도착|가야/, '도착 마감']];

const wordIn = s => { const w = WORDS.find(([re]) => re.test(s)); return w ? w[1] : null; };

/** 시각 앞뒤 글로 무슨 마감인지. 마감이 아니면 null */
function wordOf(before, after) {
  const fin = FINAL.exec(before);
  if (fin) return fin[1] ? fin[1] + ' 마감' : '마감';
  if (LAST_ORDER.test(before)) return '주문 마감';
  if (BOOKED.test(after)) return '예약';
  if (RACE.test(after)) return '발주';
  if (!AFTER.some(re => re.test(after))) return null;
  const near = /^[^.,()→\n]*/.exec(after)[0], front = /[^.,()→\n]*$/.exec(before)[0];
  return wordIn(near) || wordIn(front) || '마감';
}

/** 메모 → [{ m: 분, word: "입장 마감", note: 그 말이 든 부분 }] 시각 순 */
export function deadlines(memo) {
  const out = [];
  let hour = null, from = '';   // 앞에 나온 시각의 시, 그 시각이 든 부분
  for (const part of String(memo || '').replace(/\[[^\]]*\]/g, '').split(/\s+\/\s+|\n/)) {
    const note = part.trim();
    for (const t of part.matchAll(TIME)) {
      const bare = t[5] != null;
      const h = bare ? hour : Number(t[1] ?? t[3]);
      const mm = Number(bare ? t[5] : t[2] ?? t[4] ?? 0);
      if (h == null || h > 29 || mm > 59) continue;
      const word = wordOf(part.slice(0, t.index), part.slice(t.index + t[0].length));
      const m = h * 60 + mm;
      if (word && !out.some(d => d.m === m)) out.push({ m, word, note: bare && from !== note ? from + ' / ' + note : note });
      if (!bare) { hour = h; from = note; }
    }
  }
  return out.sort((a, b) => a.m - b.m);
}

/** 도착 시각에 맞춘 마감 목록. 밤에 가는 곳의 "1시까지"는 다음 날 새벽 */
function fit(memo, arr) {
  return deadlines(memo).map(d => (arr - d.m > 720 ? Object.assign({}, d, { m: d.m + 1440 }) : d));
}

/** 이 시각(분)에 도착하면 넘기는 첫 마감. 없으면 null */
export function missedDeadline(memo, arr) {
  const d = fit(memo, arr)[0];
  return d && arr > d.m ? d : null;
}

/**
 * 타임라인 마감 선
 * @param o.arr 도착 시각(분): 실제 기록 > 예상 > 계획  @param o.done 도착 기록이 있음  @param o.past 기록 없이 지나간 곳
 * @param o.now 오늘이면 지금(분): 아직 기록이 없으면 도착은 아무리 빨라도 지금
 */
export function deadlineLines(p, { arr, done, past, now }) {
  if (arr == null) return [];
  return fit(p.memo, arr).map(d => {
    const unknown = !done && (past || (now != null && now > d.m && arr <= d.m));   // 마감이 지났는데 왔는지 모름
    const left = d.m - (done || now == null ? arr : Math.max(arr, now));
    if (unknown) return Object.assign({ text: '', late: false, left }, d);
    const text = done
      ? (left > 0 ? fmtDur(left) + ' 전에 도착함' : left === 0 ? '딱 맞춰 도착함' : fmtDur(-left) + ' 늦게 도착함')
      : (left > 0 ? fmtDur(left) + ' 여유' : left === 0 ? '여유 없음' : fmtDur(-left) + ' 늦음');
    return Object.assign({ text, late: left < 0, left }, d);
  });
}

const URGENT = 60;   // 여유가 이만큼(분) 이하면 보여 줌

/** 지금 신경 쓸 마감인지: 여유가 1시간 이하이거나 늦음. 떠난 곳과, 지났는데 왔는지 모르는 곳은 아님 */
export const isUrgent = (d, past) => !past && !!d.text && d.left <= URGENT;

/**
 * 오늘 화면 카드에 띄울 마감 하나. 없으면 null (isUrgent인 것만)
 *  가는 곳: 도착 예상(eta) 기준 여유 / 지금 있는 곳(here): 마감까지 남은 시간. 도착했으면 입장·도착 마감은 끝난 일
 */
export function deadlineCue(p, { eta, here, now, arrived }) {
  if (!here) return deadlineLines(p, { arr: eta, now }).find(x => isUrgent(x)) || null;
  const d = fit(p.memo, toMin(p.arrive) ?? now).find(x => x.m > now && x.m - now <= URGENT && !(arrived && /^(입장|도착) 마감$/.test(x.word)));
  return d ? Object.assign({ text: fmtDur(d.m - now) + ' 남음', late: false }, d) : null;
}
