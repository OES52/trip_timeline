// 일정 목록 안에서 어느 줄로 갈 때 목록을 얼마나 내릴지
//  scrollIntoView는 목록뿐 아니라 바깥 칸(.plan-split)까지 밀어 올려서, 지도 보기에서 내려가 있던 목록이 화면을 덮고 안 내려감.
//  그래서 목록만 직접 스크롤함
const MIN_VISIBLE = 180;

/**
 * @param o { scrollTop, listTop, listH, elTop, elH, snapY, align }
 *  listTop·elTop = 화면에서의 위치, snapY = 목록이 아래로 밀려 안 보이는 높이
 *  align 'center' 보이는 칸 한가운데 / 'top' 보이는 칸 위쪽
 */
export function listTopFor({ scrollTop, listTop, listH, elTop, elH, snapY, align }) {
  const visH = Math.max(MIN_VISIBLE, listH - snapY);
  const above = align === 'center' ? Math.max(0, (visH - elH) / 2) : Math.max(40, visH * 0.18);
  return Math.max(0, scrollTop + (elTop - listTop) - above);
}

/** 줄(el)이 보이게 목록(.plan-list)만 스크롤 */
export function scrollListTo(el, align, behavior) {
  const list = el.closest('.plan-list');
  if (!list) return;
  const sheet = list.closest('.plan-sheet');
  const snapY = sheet ? parseFloat(getComputedStyle(sheet).getPropertyValue('--snap-y')) || 0 : 0;
  const l = list.getBoundingClientRect(), e = el.getBoundingClientRect();
  const top = listTopFor({ scrollTop: list.scrollTop, listTop: l.top, listH: list.clientHeight, elTop: e.top, elH: e.height, snapY, align });
  list.scrollTo({ top, behavior });
}
