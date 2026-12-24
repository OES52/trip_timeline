// 지출은 사람마다 따로. 일정을 고칠 수 있는 사람(예산 시트의 주인)은 원래 키 "날짜#순서", 나머지는 "날짜#순서@이름"
//  키는 화면이 아니라 여기서 정함: 예전 화면이 떠 있는 폰도 남의 기록을 못 덮어씀
//  예산 시트 계산(SpendSummary.js)은 원래 키만 셈. 화면 쪽 짝은 web/v2/src/lib/mySpend.js

export function ownSpendKey(users, user, key) {
  const base = String(key).split('@')[0];
  const owner = (users || []).find(u => u.canEdit);
  return !owner || owner.id === user ? base : base + '@' + user;
}
