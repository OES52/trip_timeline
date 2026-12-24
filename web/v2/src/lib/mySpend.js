/**
 * 전체 지출에서 이 사람 것만, 이름을 뗀 키로 (키를 정하는 쪽은 api/spend.mjs)
 *  "날짜#순서" = 일정을 고칠 수 있는 사람 것, "날짜#순서@이름" = 그 사람 것
 *  일정을 고칠 수 있는 사람이 없는 설정이면 예전처럼 한 칸을 모두 같이 봄
 */
export function mySpend(spend, users, userId) {
  const owner = (users || []).find(u => u.canEdit);
  if (!owner) return Object.assign({}, spend);
  const out = {};
  Object.keys(spend || {}).forEach(k => {
    const at = k.indexOf('@');
    const who = at < 0 ? owner.id : k.slice(at + 1);
    if (who === userId) out[at < 0 ? k : k.slice(0, at)] = spend[k];
  });
  return out;
}
