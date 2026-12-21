// 글 속 주소(https://…) 나누기 (순수 로직). 화면은 ui/Extras.jsx Linkify

const PUNCT = /[.,;:!?'"」』、。]/;
const count = (s, ch) => s.split(ch).length - 1;

/** 주소 끝에 붙은 문장부호 떼기. 닫는 괄호는 주소 안 여는 괄호보다 많을 때만 (위키백과 …_(京都) 같은 주소는 그대로) */
function trimUrl(s) {
  let url = s, tail = '';
  for (;;) {
    const ch = url.slice(-1);
    const extra = (ch === ')' && count(url, '(') < count(url, ')')) || (ch === ']' && count(url, '[') < count(url, ']'));
    if (!PUNCT.test(ch) && !extra) break;
    tail = ch + tail;
    url = url.slice(0, -1);
  }
  return { url, tail };
}

/** 사이트 이름: 적힌 그대로 (new URL은 일본어 도메인을 xn--…로 바꿈). 계정·포트·www. 빼고 소문자 */
function hostOf(url) {
  return url.replace(/^https?:\/\//i, '').split(/[/?#]/)[0]
    .replace(/^.*@/, '').replace(/:\d+$/, '').replace(/^www\./i, '').toLowerCase();
}

/** 주소 끝 조각 (마지막 경로 이름, %인코딩 풀고 16자까지). 없으면 '' */
function lastPart(url) {
  const seg = url.replace(/^https?:\/\/[^/?#]*/i, '').split(/[?#]/)[0].split('/').filter(Boolean).pop() || '';
  let s = seg;
  try { s = decodeURIComponent(seg); } catch (e) { /* 깨진 %인코딩은 그대로 */ }
  return s.length > 16 ? s.slice(0, 15) + '…' : s;
}

/**
 * 글을 글 조각과 주소 조각으로 나눔
 * @returns [{ text } | { url, label, tail }]  label = 사이트 이름. 같은 사이트가 여럿이면 "사이트 · 끝 조각",
 *  끝 조각도 같거나 없으면 번호를 붙여 구분. tail = 주소 뒤에 붙어 있던 문장부호 (글로 보여줌)
 */
export function splitLinks(text) {
  const out = [];
  String(text || '').split(/(https?:\/\/[^\s]+)/g).forEach((s, i) => {
    if (!(i % 2)) { if (s) out.push({ text: s }); return; }
    const { url, tail } = trimUrl(s);
    out.push({ url, label: hostOf(url) || url.slice(0, 40), tail });
  });
  const ls = out.filter(p => p.url);
  const group = (arr, key) => arr.reduce((m, p) => m.set(key(p), [...(m.get(key(p)) || []), p]), new Map());
  for (const [host, same] of group(ls, p => p.label)) {
    if (same.length < 2) continue;
    same.forEach(p => { p.part = lastPart(p.url); });
    for (const [part, dup] of group(same, p => p.part)) {
      dup.forEach((p, k) => {
        const n = dup.length > 1 ? String(k + 1) : '';
        p.label = host + ' · ' + [part, n].filter(Boolean).join(' ');
      });
    }
    same.forEach(p => { delete p.part; });
  }
  return out;
}
