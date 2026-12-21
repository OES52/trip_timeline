// 일정 조정(장소 추가·위로·아래로·다른 날로) 규칙. 서버(Apps Script Reorder.js)와 같은 규칙
//  그날 첫 장소는 못 옮기고 그 위로 못 넣음. 오늘(일본 시각)보다 앞 날짜는 못 바꿈
import { dayPoints } from './trip.js';
import { matchesQuery, visitsOf } from './places.js';

const indexIn = (v, p) => dayPoints(v, p.date).findIndex(x => x.order === p.order);

/** 이 장소에서 할 수 있는 일정 조정 */
export function reorderLimits(v, p, today) {
  if (!p || p.date < today) return { up: false, down: false, move: false, addAfter: false };
  const day = dayPoints(v, p.date);
  const i = indexIn(v, p);
  return { up: i >= 2, down: i >= 1 && i < day.length - 1, move: i >= 1, addAfter: true };
}

/** 위로: 두 칸 위 장소 뒤로 */
export function upTarget(v, p) {
  const day = dayPoints(v, p.date);
  return { date: p.date, after: day[indexIn(v, p) - 2].order };
}

/** 아래로: 바로 아래 장소 뒤로 */
export function downTarget(v, p) {
  const day = dayPoints(v, p.date);
  return { date: p.date, after: day[indexIn(v, p) + 1].order };
}

/** 다른 날로 옮길 수 있는 날짜 (오늘부터, 지금 날짜 빼고) */
export function moveDays(v, p, today) {
  return v.dates.filter(d => d >= today && d !== p.date);
}

const MAP_URL_RE = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl|g\.co|(?:www\.|maps\.)?google\.[a-z.]+\/maps)\S*/i;

/** 구글 지도 주소가 들어 있나 (서버 parsePlaceInput_와 같은 모양) */
export const hasMapUrl = text => MAP_URL_RE.test(String(text || ''));

/** 장소 목록에서 고르기: 이름·별칭·일본어 이름 검색. 일정에 안 쓴 곳 먼저, 그다음 이름순 */
export function placeChoices(v, q, limit = 6) {
  if (!String(q || '').trim()) return [];
  const hits = (v.allPlaces || []).filter(pl => [pl.name, pl.alias, pl.ja].some(t => t && matchesQuery(t, q)));
  const used = pl => (visitsOf(v, pl.key).length ? 1 : 0);
  return hits
    .map(pl => ({ pl, u: used(pl) }))
    .sort((a, b) => a.u - b.u || String(a.pl.name).localeCompare(String(b.pl.name), 'ko'))
    .slice(0, limit)
    .map(x => x.pl);
}

/** 안 보낸 기록이 있으면 일정 조정을 막음 (옛 번호로 나중에 도착해 엉뚱한 장소에 붙지 않게) */
export const pendingBlocks = opsList => opsList.length > 0;

/** 서버가 그날 번호를 다시 매기는 조정 (건너뛰기·되돌리기 포함). 이때는 안 보낸 기록을 먼저 보내야 함 */
const RENUMBER_OPS = ['add', 'move', 'remove', 'skip', 'unskip'];
export const renumbers = op => RENUMBER_OPS.includes(op);
