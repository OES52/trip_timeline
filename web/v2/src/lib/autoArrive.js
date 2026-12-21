// 자동 도착 기록 설정 칸 (순수 로직). 서버가 Dawarich 위치로 찍음 (api/arrive.mjs)

/** 서버에 설정돼 있고 지금 사용자가 그 사람일 때만 설정 칸을 보임 */
export function autoVisible(state, u) {
  return !!(state && state.ready && u && u.id === state.user);
}

/** "마지막 자동 기록: 12/26 도톤보리 10:32" (없으면 빈 글) */
export function lastText(last) {
  if (!last) return '';
  const m = String(last.key || '').match(/^\d{4}-(\d{2})-(\d{2})#/);
  return '마지막 자동 기록: ' + (m ? Number(m[1]) + '/' + Number(m[2]) + ' ' : '') + last.name + ' ' + last.hhmm;
}

/** 서버가 PIN이 안 맞아 자동 기록을 멈췄으면 안내 (스위치는 켜져 있어도 안 찍힘) */
export function stopText(state) {
  return state && state.stopped ? 'PIN이 안 맞아 멈춤. 서버의 AUTO_ARRIVE_PIN을 고치고 trip-api를 다시 시작해야 함' : '';
}
