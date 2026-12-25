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

/* ── 입력 검사 (순수) ── */

const EDIT_MODES_ = ['대중교통', '도보', '차'];

// 앱이 보낸 추가 값 → { stay, mode, amount, activity }. 틀리면 사용자에게 보일 글로 throw
function cleanEditValue_(value) {
  const v = value || {};
  const blank = x => x === undefined || x === null || x === '';
  const stay = blank(v.stay) ? 60 : Number(v.stay);
  if (!Number.isInteger(stay) || stay < 0 || stay > 600) throw new Error('체류는 0~600분');
  const mode = blank(v.mode) ? '대중교통' : String(v.mode);
  if (EDIT_MODES_.indexOf(mode) === -1) throw new Error('이동수단은 대중교통·도보·차 중 하나');
  let amount = null;
  if (!blank(v.amount)) {
    amount = Number(v.amount);
    if (!isFinite(amount) || amount < 1 || amount > 1000000) throw new Error('금액은 1~1,000,000엔');
    amount = Math.round(amount);
  }
  return { stay: stay, mode: mode, amount: amount, activity: String(v.activity || '').trim().slice(0, 100) };
}

// 바꿀 수 없는 날짜면 이유, 되면 ''
function dateProblem_(date, tripDates, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || tripDates.indexOf(date) === -1) {
    return date < today && /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? '지난 날짜는 바꿀 수 없음' : '여행 날짜가 아님';
  }
  return date < today ? '지난 날짜는 바꿀 수 없음' : '';
}

// 건너뛴 장소를 되돌릴 때 끼울 자리: 원래 번호보다 작은 번호 중 가장 큰 것, 없으면 그날 첫 장소. 그날 장소가 없으면 null
function unskipAfter_(list, order) {
  if (!list.length) return null;
  const lower = list.filter(x => x.order < order);
  return lower.length ? lower[lower.length - 1].order : list[0].order;
}

/* ── 시트 쓰기 (Records.js editPlan의 스크립트 잠금 안에서만 부름) ── */

function tripToday_() {
  return Utilities.formatDate(new Date(), CONFIG.TRIP_TZ, 'yyyy-MM-dd');
}

function checkEditDate_(date, tripDates) {
  const why = dateProblem_(date, tripDates, tripToday_());
  if (why) throw new Error(why);
}

function recordPropNames_() {
  const names = [];
  readSettings_().users.forEach(u => { names.push('visited:' + u.id, 'arrived:' + u.id); });
  return names;
}

// 기록(지출 시트 키·일자·순서, 사용자별 도장·도착)을 새 키로 옮김. 되돌리기용 스냅샷을 돌려줌
//  새 키가 null이면 그 기록을 지움. 표에 없는 키(기타 지출 '날짜#기타', 건너뜀 키 등)는 그대로
function migrateRecordKeys_(remap) {
  const props = PropertiesService.getScriptProperties();
  const sh = spendSheet_();
  const last = sh.getLastRow();
  const width = Math.min(SPEND_HEADERS.length, sh.getMaxColumns());
  const snap = { spend: last >= 2 ? sh.getRange(2, 1, last - 1, width).getValues() : [], width: width, props: {} };
  const names = recordPropNames_();
  names.forEach(n => { snap.props[n] = props.getProperty(n); });
  const has = k => Object.prototype.hasOwnProperty.call(remap, k);
  if (!Object.keys(remap).length) return snap;
  try {
    writeRecordKeys_(sh, props, names, snap, remap, has);
    const book = SpreadsheetApp.getActive().getSheetByName(CONFIG.BOOK_SHEET);
    if (book) snap.bookings = moveBookings_(book, readBookings_(), remap);
  } catch (e) {
    restoreRecords_(snap);   // 반쯤 옮긴 채로 남지 않게
    throw e;
  }
  return snap;
}

function writeRecordKeys_(sh, props, names, snap, remap, has) {
  if (snap.spend.length) {
    const del = [];
    const cols = snap.spend.map((v, i) => {
      // 키 뒤 "@이름"은 그 사람 지출 (api/spend.mjs). 떼고 찾아서 옮긴 뒤 다시 붙임
      const full = String(v[X.KEY - 1]).trim();
      const at = full.indexOf('@');
      const k = at < 0 ? full : full.slice(0, at);
      const who = at < 0 ? '' : full.slice(at);
      if (!has(k)) return [v[X.KEY - 1], v[X.DATE - 1], v[X.ORDER - 1]];
      if (remap[k] === null) { del.push(i + 2); return [v[X.KEY - 1], v[X.DATE - 1], v[X.ORDER - 1]]; }
      const nk = parseKey_(remap[k]);
      return [remap[k] + who, nk.date, nk.order || ''];
    });
    sh.getRange(2, X.KEY, cols.length, 3).setValues(cols);
    del.sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
  }

  names.forEach(n => {
    const raw = snap.props[n];
    if (!raw) return;
    let map;
    try { map = JSON.parse(raw); } catch (e) { return; }
    if (!Object.keys(map).some(has)) return;
    props.setProperty(n, JSON.stringify(remapObject_(map, remap)));
  });
}

function restoreRecords_(snap) {
  if (!snap) return;
  if (snap.bookings && snap.bookings.length) restoreBookings_(SpreadsheetApp.getActive().getSheetByName(CONFIG.BOOK_SHEET), snap.bookings);
  const sh = spendSheet_();
  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, snap.width).clearContent();
  if (snap.spend.length) {
    if (sh.getMaxRows() < snap.spend.length + 1) sh.insertRowsAfter(sh.getMaxRows(), snap.spend.length + 1 - sh.getMaxRows());
    sh.getRange(2, 1, snap.spend.length, snap.width).setValues(snap.spend);
  }
  const props = PropertiesService.getScriptProperties();
  Object.keys(snap.props).forEach(n => {
    if (snap.props[n] === null) props.deleteProperty(n);
    else props.setProperty(n, snap.props[n]);
  });
}

// 예약 시트의 날짜·순서를 새 번호로. list = readBookings_() 결과. 되돌리기용 [{ row, date, order }]를 돌려줌
//  지운 장소(null)나 기간 예약은 그대로 둠
function moveBookings_(sh, list, remap) {
  const undo = [];
  list.forEach(b => {
    if (!b.order || b.dates.length !== 1) return;
    const to = remap[b.dates[0] + '#' + b.order];
    if (!to) return;
    const row = Number(b.key.slice(1)), nk = parseKey_(to);
    const date = sh.getRange(row, K.DATE), order = sh.getRange(row, K.ORDER);
    undo.push({ row: row, date: date.getValue(), order: order.getValue() });
    if (nk.date !== b.dates[0]) date.setValue(nk.date);
    order.setValue(nk.order);
  });
  return undo;
}

function restoreBookings_(sh, undo) {
  (undo || []).forEach(u => {
    sh.getRange(u.row, K.DATE).setValue(u.date);
    sh.getRange(u.row, K.ORDER).setValue(u.order);
  });
}

// 순서가 바뀐 날은 실시간 다시 계산(지금 위치 기준 시각)을 버림. 원래 계획 기준으로 다시 보임
function clearLiveDays_(dates) {
  dates.filter((d, i, a) => d && a.indexOf(d) === i).forEach(d => {
    clearLive_(d);
    replaceLiveRows_(d, []);
  });
}

function placeCols_(sh) {
  const width = sh.getMaxColumns();
  const headN = sh.getRange(1, 1, 1, width).getDisplayValues()[0].map(hn_);
  return { width: width, at: k => headN.indexOf(hn_(PLACE_HEADERS[G[k] - 1])) };
}

// 장소 시트 맨 아래에 새 장소. 장소 키를 돌려줌
function appendPlace_(sh, place) {
  const c = placeCols_(sh);
  const key = 'P' + String(maxPlaceNum_(readPlaces_(sh)) + 1).padStart(3, '0');
  const row = new Array(c.width).fill('');
  const put = (k, v) => { const i = c.at(k); if (i >= 0) row[i] = v; };
  const hasCoord = place.lat != null && place.lng != null;
  put('KEY', key);
  put('NAME', place.name);
  put('TYPE', guessPlaceType_([place.name, place.activity || '']));
  put('CITY', hasCoord ? cityFor_(place.lat, place.lng) : '');
  put('LINK', place.link || '');
  put('COORD', hasCoord ? place.lat.toFixed(6) + ',' + place.lng.toFixed(6) : '');
  const r = lastPlaceRow_(sh) + 1;
  if (r > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 20);
  sh.getRange(r, 1, 1, c.width).setValues([row]);
  return key;
}

function reverseName_(lat, lng) {
  try {
    const res = Maps.newGeocoder().setLanguage(CONFIG.GEOCODE_LANG).reverseGeocode(lat, lng);
    if (res.status === 'OK' && res.results.length) return String(res.results[0].formatted_address || '').slice(0, 40);
  } catch (e) {
    // 역검색 실패
  }
  return '';
}

// 새 장소 → { name, link, lat, lng, key, found }. spec = { key: 'P038' } (장소 목록) | { text: '...' } (이름·지도 링크)
function resolveNewPlace_(spec, places) {
  const s = spec || {};
  if (s.key) {
    const p = places.find(x => x.key === String(s.key));
    if (!p) throw new Error('장소 목록에서 못 찾음 (' + s.key + ')');
    return { name: p.name, link: p.link, lat: p.lat, lng: p.lng, key: p.key, found: '장소 목록' };
  }
  const t = parsePlaceInput_(String(s.text || '').slice(0, 1000));
  if (!t.url && !t.name) throw new Error('장소 이름이나 지도 링크를 넣어 줘');
  let c, found;
  if (t.url) {
    c = coordFromLink_(t.url);
    if (!c) throw new Error('지도 링크에서 위치를 못 찾음');
    found = '지도 링크';
  } else {
    c = resolveCoord_({ place: t.name, link: '' });
    if (!c) throw new Error('위치를 못 찾음. 지도 링크로 다시');
    found = String(c.source || '').replace(/^장소명 검색:\s*/, '') || '장소명 검색';
  }
  let name = t.name || reverseName_(c.lat, c.lng) || '새 장소';
  const hit = places.find(p => samePlace_(p, { name: name, link: t.url, lat: c.lat, lng: c.lng }));
  if (hit) name = hit.name || name;
  return { name: name, link: t.url, lat: c.lat, lng: c.lng, key: hit ? hit.key : '', found: found };
}

function snapshotPlanOrder_(plan) {
  const last = Math.max(2, lastDataRow_(plan));
  return {
    n: last - 1,
    date: plan.getRange(2, P.DATE, last - 1, 1).getValues(),
    order: plan.getRange(2, P.ORDER, last - 1, 1).getValues(),
    memo: plan.getRange(2, P.MEMO, last - 1, 1).getValues(),
  };
}

function restorePlanOrder_(plan, snap) {
  plan.getRange(2, P.DATE, snap.n, 1).setValues(snap.date);
  plan.getRange(2, P.ORDER, snap.n, 1).setValues(snap.order);
  plan.getRange(2, P.MEMO, snap.n, 1).setValues(snap.memo);
}

// 다시 매긴 목록(id = 시트 행)대로 일자·순서 칸을 씀. 바뀐 칸만
function writeLayout_(plan, list, date, beforeById) {
  list.forEach(x => {
    if (typeof x.id !== 'number') return;
    const b = beforeById[x.id];
    if (!b || b.date !== date) plan.getRange(x.id, P.DATE).setValue(date);
    if (!b || b.order !== x.order) plan.getRange(x.id, P.ORDER).setValue(x.order);
  });
}

const tagDate_ = (list, date) => list.map(x => ({ id: x.id, order: x.order, date: date }));

// add · move · remove · unskip. 성공하면 경로까지 다시 계산하고 앱에 줄 edit(또는 null)을 돌려줌
function reorderEdit_(plan, ss, op, key, value) {
  const tz = ss.getSpreadsheetTimeZone();
  const rows = readPlanRows_(plan, tz);
  const tripDates = rows.map(r => r.date).filter((d, i, a) => a.indexOf(d) === i);
  const dayList = d => rows.filter(r => r.date === d).sort((a, b) => a.order - b.order).map(r => ({ id: r.sheetRow, order: r.order }));
  const beforeById = {};
  rows.forEach(r => { beforeById[r.sheetRow] = { date: r.date, order: r.order }; });

  if (op === 'add') return addStopEdit_(plan, ss, key, value, rows, tripDates, dayList, beforeById);
  if (op === 'move') return moveStopEdit_(plan, ss, key, value, rows, tripDates, dayList, beforeById, tz);
  if (op === 'remove') return removeStopEdit_(plan, ss, key, rows, tripDates, dayList, beforeById);
  if (op === 'unskip') return unskipEdit_(plan, key, dayList, beforeById);
  throw new Error('알 수 없는 수정: ' + op);
}

function addStopEdit_(plan, ss, key, value, rows, tripDates, dayList, beforeById) {
  const at = parseKey_(key);
  checkEditDate_(at.date, tripDates);
  const v = cleanEditValue_(value);
  const placeSh = ss.getSheetByName(CONFIG.PLACE_SHEET);
  const places = placeSh ? readPlaces_(placeSh) : [];
  const place = resolveNewPlace_(value && value.place, places);

  const before = dayList(at.date);
  const after = layoutInsert_(before, at.order, { id: 'new' });
  const newOrder = after.find(x => x.id === 'new').order;
  const newKey = at.date + '#' + newOrder;

  const snapPlan = snapshotPlanOrder_(plan);
  const newRow = lastDataRow_(plan) + 1;
  let snapRec = null, budgetId = '';
  const budget = ss.getSheetByName(CONFIG.BUDGET_SHEET);
  try {
    if (newRow > plan.getMaxRows()) plan.insertRowsAfter(plan.getMaxRows(), 20);
    plan.getRange(newRow, P.DATE, 1, P.MEMO).setValues([[
      at.date, newOrder, v.activity || place.name, place.name, v.stay, '', v.mode, '', '', v.amount == null ? '' : v.amount, '',
    ]]);
    plan.getRange(newRow, P.LINK, 1, 2).setValues([[
      place.link || '', place.lat != null && place.lng != null ? place.lat.toFixed(6) + ',' + place.lng.toFixed(6) : '',
    ]]);
    writeLayout_(plan, after, at.date, beforeById);
    if (!place.key && placeSh) appendPlace_(placeSh, { name: place.name, link: place.link, lat: place.lat, lng: place.lng, activity: v.activity });
    if (v.amount != null && budget) {
      const vals = plan.getRange(newRow, 1, 1, PLAN_HEADERS.length).getValues()[0];
      budgetId = createBudgetRow_(budget, budgetFromPlan_(vals, newRow, v.amount, getRate_(ss)));
      plan.getRange(newRow, P.BUDGET_ID).setValue(budgetId);
    }
    snapRec = migrateRecordKeys_(keyRemap_(tagDate_(before, at.date), tagDate_(after, at.date)));
  } catch (e) {
    restoreRecords_(snapRec);
    restorePlanOrder_(plan, snapPlan);
    plan.getRange(newRow, P.DATE, 1, P.MEMO).clearContent();
    plan.getRange(newRow, P.LINK, 1, 2).clearContent();
    plan.getRange(newRow, P.BUDGET_ID).clearContent();
    if (budgetId && budget) { const b = findBudget_(budget, budgetId); if (b) budget.deleteRow(b.row); }
    throw e;
  }
  clearLiveDays_([at.date]);
  runCalc_(false, { quick: true });
  return { key: newKey, found: place.found, undo: { key: newKey, op: 'remove', value: 0 } };
}

function moveStopEdit_(plan, ss, key, value, rows, tripDates, dayList, beforeById, tz) {
  const from = parseKey_(key);
  const v = value || {};
  const to = String(v.date || '');
  checkEditDate_(from.date, tripDates);
  checkEditDate_(to, tripDates);
  const src = dayList(from.date);
  const i = src.findIndex(x => x.order === from.order);
  if (i === -1) throw new Error('일정에서 이 장소를 못 찾음 (' + key + ')');
  const me = src[i];
  const same = to === from.date;
  const dst = same ? src : dayList(to);
  const after = v.after === null || v.after === undefined || v.after === '' ? null : Number(v.after);
  const r = layoutMove_(src, dst, me.id, after);
  const prevId = src[i - 1].id;   // layoutMove_가 첫 장소는 막음
  const newOrder = r.to.find(x => x.id === me.id).order;
  const newKey = to + '#' + newOrder;
  const undoAfter = r.from.find(x => x.id === prevId).order;

  const beforeTagged = tagDate_(src, from.date).concat(same ? [] : tagDate_(dst, to));
  const afterTagged = same ? tagDate_(r.to, to) : tagDate_(r.from, from.date).concat(tagDate_(r.to, to));

  const snapPlan = snapshotPlanOrder_(plan);
  const budget = ss.getSheetByName(CONFIG.BUDGET_SHEET);
  let snapRec = null, budgetDate = null;
  try {
    if (!same) writeLayout_(plan, r.from, from.date, beforeById);
    writeLayout_(plan, r.to, to, beforeById);
    const mine = rows.find(x => x.sheetRow === me.id);
    // 다른 날로 갔으면 그 장소만 쓰는 예산 줄의 날짜도 새 날짜로 (예산 줄 날짜가 원래 날짜일 때만)
    if (!same && mine && mine.budgetId && budget && !rows.some(x => x !== mine && x.budgetId === mine.budgetId && x.date === from.date)) {
      const b = findBudget_(budget, mine.budgetId);
      if (b) {
        const cell = budget.getRange(b.row, B.DATE);
        if (parseDateStr_(cell.getValue(), cell.getDisplayValue(), tz) === from.date) {
          budgetDate = { cell: cell, old: cell.getValue() };
          cell.setValue(to);
        }
      }
    }
    snapRec = migrateRecordKeys_(keyRemap_(beforeTagged, afterTagged));
  } catch (e) {
    restoreRecords_(snapRec);
    restorePlanOrder_(plan, snapPlan);
    if (budgetDate) budgetDate.cell.setValue(budgetDate.old);
    throw e;
  }
  clearLiveDays_([from.date, to]);
  runCalc_(false, { quick: true });
  return { key: newKey, undo: { key: newKey, op: 'move', value: { date: from.date, after: undoAfter } } };
}

// 추가 되돌리기: 그 행을 지우고 번호·기록을 다시 맞춤. 장소 시트 새 행은 남김
//  예산 줄은 이 행만 쓰고 결제 안 한 것이면 같이 지움 (방금 추가하며 만든 줄이 예산에 남지 않게)
function removeStopEdit_(plan, ss, key, rows, tripDates, dayList, beforeById) {
  const at = parseKey_(key);
  checkEditDate_(at.date, tripDates);
  const list = dayList(at.date);
  const i = list.findIndex(x => x.order === at.order);
  if (i === -1) throw new Error('일정에서 이 장소를 못 찾음 (' + key + ')');
  if (i === 0) throw new Error('그날 첫 장소는 못 지움');
  const me = list[i];
  const after = layoutRemove_(list, me.id);
  const mine = rows.find(x => x.sheetRow === me.id);

  const snapPlan = snapshotPlanOrder_(plan);
  let snapRec = null;
  try {
    writeLayout_(plan, after, at.date, beforeById);
    snapRec = migrateRecordKeys_(keyRemap_(tagDate_(list, at.date), tagDate_(after, at.date)));
  } catch (e) {
    restoreRecords_(snapRec);
    restorePlanOrder_(plan, snapPlan);
    throw e;
  }
  const budget = ss.getSheetByName(CONFIG.BUDGET_SHEET);
  if (mine && mine.budgetId && budget && !rows.some(x => x !== mine && x.budgetId === mine.budgetId)) {
    const b = findBudget_(budget, mine.budgetId);
    if (b && !b.paid) budget.deleteRow(b.row);
  }
  plan.deleteRow(me.id);
  clearLiveDays_([at.date]);
  runCalc_(false, { quick: true });
  return null;
}

// 건너뛴 장소 되돌리기: 표시된 자리에 끼워 넣듯 번호를 다시 매기고, 옮겨 둔 기록(건너뜀 키)을 새 키로
function unskipEdit_(plan, key, dayList, beforeById) {
  const tag = '[건너뜀 ' + key + ']';
  const last = lastDataRow_(plan);
  const memos = plan.getRange(2, P.MEMO, Math.max(1, last - 1), 1).getValues();
  const idx = memos.findIndex(v => String(v[0]).indexOf(tag) === 0);
  if (idx === -1) throw new Error('되돌릴 장소를 못 찾음');
  const row = idx + 2;
  const at = parseKey_(key);
  const list = dayList(at.date);
  const afterOrder = unskipAfter_(list, at.order);
  const after = afterOrder === null ? [{ id: row, order: 1 }] : layoutInsert_(list, afterOrder, { id: row });
  const newKey = at.date + '#' + after.find(x => x.id === row).order;
  const remap = keyRemap_(tagDate_(list, at.date), tagDate_(after, at.date));
  remap[parkKey_(key)] = newKey;

  const snapPlan = snapshotPlanOrder_(plan);
  let snapRec = null;
  try {
    writeLayout_(plan, after, at.date, beforeById);
    plan.getRange(row, P.MEMO).setValue(String(memos[idx][0]).slice(tag.length).trim());
    snapRec = migrateRecordKeys_(remap);
  } catch (e) {
    restoreRecords_(snapRec);
    restorePlanOrder_(plan, snapPlan);
    throw e;
  }
  clearLiveDays_([at.date]);
  runCalc_(false, { quick: true });
  return null;
}
