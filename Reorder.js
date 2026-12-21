/* ───────────────────────── 일정 순서 바꾸기 ───────────────────────── */
/* Reorder.gs
 * 앱에서 장소 추가·위로·아래로·다른 날로 할 때 쓰는 계산.
 * 목록 원소는 { id, order } (id = 시트 행 번호 같은 고유 값). 결과는 늘 1..n으로 다시 매긴 새 목록.
 * 기록 키는 '날짜#순서'. 기록 옮기기는 keyRemap_(전, 후) → remapObject_(기록, 표).
 */

function parseKey_(key) {
  const parts = String(key).split('#');
  return { date: parts[0], order: Number(parts[1]) };
}

// 건너뛴 장소의 기록을 잠시 옮겨 두는 키 (끼워 넣은 새 장소가 옛 번호를 받아도 기록이 안 붙게)
function parkKey_(key) {
  return key + '#건너뜀';
}

function renumber_(list) {
  return list.map((x, i) => Object.assign({}, x, { order: i + 1 }));
}

// afterOrder 번호 장소 바로 뒤에 item을 넣음
function layoutInsert_(list, afterOrder, item) {
  const i = list.findIndex(x => x.order === afterOrder);
  if (i === -1) throw new Error('끼워 넣을 자리를 못 찾음');
  const out = list.slice();
  out.splice(i + 1, 0, item);
  return renumber_(out);
}

// id 장소를 toList의 afterOrder 번호 뒤로 (null = 맨 끝). 같은 날이면 toList에 fromList를 그대로 넘김
function layoutMove_(fromList, toList, id, afterOrder) {
  const i = fromList.findIndex(x => x.id === id);
  if (i === -1) throw new Error('옮길 장소를 못 찾음');
  if (i === 0) throw new Error('그날 첫 장소는 못 옮김');
  const item = fromList[i];
  const rest = fromList.filter(x => x.id !== id);
  const same = fromList === toList;
  const target = same ? rest : toList.slice();
  let at;
  if (afterOrder === null || afterOrder === undefined) at = target.length;
  else {
    const j = target.findIndex(x => x.order === afterOrder);
    if (j === -1) throw new Error('끼워 넣을 자리를 못 찾음');
    at = j + 1;
  }
  const placed = target.slice();
  placed.splice(at, 0, item);
  const to = renumber_(placed);
  return { from: same ? to : renumber_(rest), to: to };
}

function layoutRemove_(list, id) {
  return renumber_(list.filter(x => x.id !== id));
}

// 원소 { id, date, order }. 키가 바뀐 것만 { 옛키: 새키 }, 사라진 것은 null
function keyRemap_(before, after) {
  const byId = {};
  after.forEach(x => { byId[x.id] = x; });
  const out = {};
  before.forEach(x => {
    const oldKey = x.date + '#' + x.order;
    const a = byId[x.id];
    if (!a) { out[oldKey] = null; return; }
    const newKey = a.date + '#' + a.order;
    if (newKey !== oldKey) out[oldKey] = newKey;
  });
  return out;
}

// 옛 키를 먼저 다 빼고 새 키에 넣음 (서로 자리를 바꿔도 안 잃음). 표에 없는 키는 그대로
function remapObject_(obj, remap) {
  const out = {};
  const moved = [];
  Object.keys(obj || {}).forEach(k => {
    if (Object.prototype.hasOwnProperty.call(remap, k)) moved.push(k);
    else out[k] = obj[k];
  });
  moved.forEach(k => { if (remap[k] !== null) out[remap[k]] = obj[k]; });
  return out;
}

// 구글 지도 "공유 → 복사" 글이나 장소 이름 → { url, name }
const MAP_URL_RE_ = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl|g\.co|(?:www\.|maps\.)?google\.[a-z.]+\/maps)\S*/i;

function parsePlaceInput_(text) {
  const s = String(text || '');
  const m = s.match(MAP_URL_RE_);
  const url = m ? m[0] : '';
  const rest = url ? s.replace(url, '\n') : s;
  const line = rest.split(/\r?\n/).map(l => l.trim().replace(/[\s·]+$/, '').trim()).find(l => l) || '';
  return { url: url, name: line };
}
