// 장소 없는 지출(편의점·자판기 등). 서버에는 하루에 한 줄("날짜#기타")이라 금액 칸에 합계, 메모 칸에 "편의점 ¥650 · 자판기 ¥160"으로 모아 적음
import { YEN } from './money.js';

const SEP = ' · ';
/** 고르는 종류. 첫 번째가 처음 골라져 있음 */
export const ETC_KINDS = ['편의점', '자판기', '간식', '카페', '선물', '기타'];
export const ETC_NOTE_MAX = 30;

const clean = s => String(s || '').replace(/[·¥]/g, ' ').replace(/\s+/g, ' ').trim();
const sum = list => list.reduce((a, x) => a + x.yen, 0);
const record = list => (list.length ? { amount: sum(list), memo: list.map(x => x.label + ' ' + YEN(x.yen)).join(SEP) } : null);

/**
 * 기록 → 하나하나 [{ label, yen }]
 *  예전 기록(금액과 메모만)이나 시트에서 금액을 고쳐 합이 안 맞는 기록은 하나로 봄: 금액 칸이 맞는 값
 */
export function etcItems(rec) {
  if (!rec) return [];
  const amount = Number(rec.amount) || 0;
  const list = String(rec.memo || '').split(SEP).map(t => {
    const m = t.match(/^(.+) ¥([\d,]+)$/);
    return m ? { label: m[1], yen: Number(m[2].replace(/,/g, '')) } : null;
  });
  if (list.every(Boolean) && sum(list) === amount) return list;
  return [{ label: clean(rec.memo) || '기타', yen: amount }];
}

/** 하나 더한 새 기록 */
export function addEtc(rec, kind, note, yen) {
  return record(etcItems(rec).concat({ label: clean(kind + ' ' + clean(note).slice(0, ETC_NOTE_MAX)), yen: Number(yen) }));
}

/** 하나 뺀 새 기록. 남은 게 없으면 null (기록 지움) */
export function removeEtc(rec, index) {
  return record(etcItems(rec).filter((x, i) => i !== index));
}
