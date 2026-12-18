/* ───────────────────────── 실시간 일정 (도착 기록 기준으로 남은 일정 다시 계산) ───────────────────────── */
/* Live.gs  */
// 웹앱에서 일정 수정 권한이 있는 사용자가 "남은 일정 다시 계산"을 누르면, 기준 장소의 실제 도착(·종료) 시각부터
//  그날 남은 장소의 도착·출발 시각과 대중교통 경로(그 시각 시간표)를 다시 계산
//  일정·경로 시트는 건드리지 않음 (원래 계획 보존, 일행 공용 시트가 매번 덮어써지지 않게)
//   - 구간: "실시간 경로" 시트 (경로 시트와 같은 열, 그날 행만 바꿈)
//   - 시각: 스크립트 속성 live:날짜 = { by, at, sig, anchor, pts: { 순서: [도착, 출발, 여유] }, errors }
//  웹앱 데이터(buildMapBase_)가 읽을 때 기준 장소부터 시각·구간을 덮어씀 (원래 시각은 점마다 plan에)
//  그날 일정 행을 고치면(체류·순서·수단·메모 등, 서명이 달라짐) 예전 계산은 무시 → 원래 계획으로 보임
//  되돌리기 = 그날 실시간 계산(시각)을 지움 → 원래 계획

const LIVE_PROP_ = 'live:';

// 웹앱에서 호출 (일정 수정 권한)
//  anchor = { order: 기준 장소 순서, arrive: 'H:MM' 실제 도착, depart: 'H:MM' 실제 종료 또는 '' (머무는 중) }
//  anchor가 null이면 그날 실시간 계산을 지우고 원래 계획으로
function replanDay(date, anchor, user, pin) {
  const u = authUser_(user, pin, 'edit');
  date = String(date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('날짜 형식이 아님: ' + date);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (anchor) writeLive_(date, computeLive_(date, anchor), u.id);
    else clearLive_(date);
    SpreadsheetApp.flush();
    invalidateCache_();
  } finally {
    lock.releaseLock();
  }
  return getMapData();
}

// 기준 장소부터 그날 남은 일정 계산. 대중교통은 바뀐 출발 시각으로 다시 조회 (배차 점검·막차 조회는 생략)
function computeLive_(date, anchor) {
  const ss = SpreadsheetApp.getActive();
  const plan = ss.getSheetByName(CONFIG.PLAN_SHEET);
  const routeSh = ss.getSheetByName(CONFIG.ROUTE_SHEET);
  if (!plan || !routeSh) throw new Error('일정·경로 시트가 없음');
  const list = readPlanRows_(plan, ss.getSpreadsheetTimeZone())
    .filter(r => r.date === date)
    .sort((a, b) => a.order - b.order);
  const idx = list.findIndex(r => r.order === Number(anchor.order));
  if (idx === -1) throw new Error('그날 일정에서 기준 장소를 못 찾음 (' + date + '#' + anchor.order + ')');
  const a = list[idx];
  const arrive = nearMin_(hmToMin_(anchor.arrive), hmToMin_(a.arrive));
  if (arrive == null) throw new Error('도착 시각 형식이 아님: ' + anchor.arrive);
  let depart = null;
  if (anchor.depart) {
    depart = nearMin_(hmToMin_(anchor.depart), arrive);
    if (depart == null) throw new Error('종료 시각 형식이 아님: ' + anchor.depart);
    depart = Math.max(depart, arrive);
  }

  const po = passByDate_(readSettings_())[date] || null;
  const pref = po ? { re: po.re } : null;
  // 경로 시트 + 예전 실시간 계산을 캐시로 (같은 출발 시각이면 다시 조회 안 함)
  const cache = Object.assign({}, loadRouteCache_(routeSh), loadRouteCache_(liveSheet_()));
  const loose = looseRouteIndex_(cache);
  const errors = [];
  const now = Utilities.formatDate(new Date(), CONFIG.TRIP_TZ, 'yyyy-MM-dd HH:mm');
  const rows = [];

  const times = liveTimes_(list, idx, arrive, depart, (r, next, dep) => {
    const from = departFrom_(r);
    // 도보·차는 출발 시각만 다른 예전 결과를 그대로 씀 (API 호출 아낌)
    if (r.mode === '도보' || r.mode === '차') {
      const key = [from.lat, from.lng, next.lat, next.lng, r.mode, date, dep].join('|');
      if (!cache[key]) {
        const h = nearestLoose_(loose, key, dep);
        if (h) cache[key] = h;
      }
    }
    let seg = computeSegment_(date, dep, from, next, cache, errors, true, pref);
    const near = seg.key ? nearestLoose_(loose, seg.key, dep) : null;
    if (LIVE_FAIL_RE_.test(String(seg.summary || ''))) {
      if (near) {
        // 이 시각에 경로를 못 찾음 → 가장 가까운 출발 시각 결과로 대신
        seg = Object.assign({}, near, { key: seg.key, link: seg.link, cached: true, warn: '이 시각 경로를 못 찾아 가까운 시각 결과로 대신함' });
      } else {
        // 그것도 없으면 원래 계획의 이동 시간
        const gap = (hmToMin_(next.arrive) || 0) - (hmToMin_(r.depart) || 0);
        seg.minutes = Math.max(0, gap);
      }
    } else if (near && r.mode === '대중교통') {
      // 도보(분)·택시·막차는 출발 시각이 조금 달라도 같음 → 예전 확인 결과를 이어 씀
      if ((seg.walk === '' || seg.walk == null) && near.walk !== '' && near.walk != null) seg.walk = near.walk;
      if (!seg.taxi && near.taxi) seg.taxi = near.taxi;
      if (!seg.last && /^\d/.test(String(near.last || ''))) seg.last = near.last;
    }
    let pass = '';
    if (r.mode === '대중교통' && po && seg.steps) {
      const cov = passCoverage_(seg.steps, po.re);
      if (cov === 'all') pass = po.name;
      else if (cov === 'some') pass = po.name + ' 일부 (요금 직접 확인)';
    }
    rows.push([
      date, r.order + '→' + next.order, r.place + (r.endLat != null ? ' (종착점)' : ''), next.place, r.mode || '(미지정)',
      fmtMin_(dep), fmtMin_(dep + seg.minutes), seg.minutes,
      seg.summary, seg.transfers, seg.polyline, seg.link,
      seg.cached ? seg.calcAt : now, seg.key, seg.fare, seg.warn || '', seg.steps || '', pass,
      seg.walk == null ? '' : seg.walk, seg.taxi == null ? '' : seg.taxi, seg.last == null ? '' : seg.last,
    ]);
    return seg.minutes;
  });

  const pts = {};
  Object.keys(times).forEach(o => {
    const t = times[o];
    pts[o] = [fmtLive_(t[0]), fmtLive_(t[1]), t[2]];
  });
  return {
    anchor: { order: a.order, arrive: fmtLive_(arrive), depart: depart != null ? fmtLive_(depart) : '' },
    sig: daySig_(list),
    pts: pts,
    rows: rows,
    errors: errors,
  };
}

// 경로를 못 구한 구간 (computeSegment_ 요약)
const LIVE_FAIL_RE_ = /^(경로 못 찾음|좌표 없음|이동수단 미지정)/;

// 기준 장소부터 그날 남은 장소의 { 순서: [도착, 출발, 여유] } (분). 시트 함수·경로 계산과 같은 규칙
//  기준 출발 = 종료 시각이 있으면 그대로, 없으면 max(실제 도착, 고정 시각) + 체류 → ROUND_MIN 올림
//  다음 도착 = 앞 출발 + 이동(분)을 수단별 올림 (moveStep_)
//  머물기 시작 = max(도착, 고정 시각): 고정 시각이 있으면 일찍 와도 그때 시작 (어긋남이 거기서 흡수됨)
//  여유 = 고정 시각 - 도착 (고정 시각 없으면 null, 마이너스면 늦음)
//  moveFn(r, next, 출발분) → 이동(분)
function liveTimes_(list, idx, arrive, depart, moveFn) {
  const step = roundStep_();
  const fixedOf = r => (r.fixed == null ? null : nearMin_(r.fixed, hmToMin_(r.arrive)));
  const out = {};
  const put = (r, arr, dep) => {
    const f = fixedOf(r);
    out[r.order] = [arr, dep, f == null ? null : f - arr];
  };
  const a = list[idx];
  const fa = fixedOf(a);
  let dep = depart != null ? depart : ceilTo_(Math.max(arrive, fa == null ? arrive : fa) + (Number(a.stay) || 0), step);
  put(a, arrive, dep);
  for (let i = idx; i < list.length - 1; i++) {
    const r = list[i], next = list[i + 1];
    const move = Math.max(0, Number(moveFn(r, next, dep)) || 0);
    const arr = dep + ceilTo_(move, moveStep_(r.mode));
    const f = fixedOf(next);
    dep = ceilTo_(Math.max(arr, f == null ? arr : f) + (Number(next.stay) || 0), step);
    put(next, arr, dep);
  }
  return out;
}

// 시각(분)을 기준 시각 쪽 하루 안으로 맞춤. 자정 넘긴 일정: 계획 23:50(1430)에 실제 "0:10" → 1450
//  차이를 ±12시간 안으로 접어서 기준에 더함 (웹앱 recordDiff와 같은 방식)
function nearMin_(m, ref) {
  if (m == null) return null;
  if (ref == null) return m;
  let d = m - ref;
  if (d < -720) d += 1440;
  if (d > 720) d -= 1440;
  return Math.max(0, ref + d);
}

// 분 → 시트 도착·출발 칸과 같은 모양 "6:05", 자정 넘으면 "25:10"
function fmtLive_(min) {
  return Math.floor(min / 60) + ':' + pad2_(min % 60);
}

// 하루 일정 서명. 체류·순서·수단·고정 시각·좌표·메모가 바뀌면 달라짐 → 예전 실시간 계산은 버림
function daySig_(list) {
  const s = list.map(r => [
    r.order, r.place, r.stay, r.fixed == null ? '' : r.fixed, r.mode, r.manual,
    r.lat, r.lng, r.endLat, r.endLng, (r.via || []).map(v => v.lat + ',' + v.lng).join(';'), r.memo,
  ].join('~')).join('|');
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8));
}

/* ── 캐시: 출발 시각만 다른 예전 결과 ── */

// 캐시 키 "위도|경도|위도|경도|수단|날짜|출발분|…" 에서 출발분만 뺀 키
function looseKey_(key) {
  const p = String(key).split('|');
  return p.slice(0, 6).concat(p.slice(7)).join('|');
}

// 출발분만 뺀 키 → [{ t: 출발분, hit }]. 모양 전용 키(수동 구간)는 출발 시각이 없어서 뺌
function looseRouteIndex_(cache) {
  const idx = {};
  Object.keys(cache).forEach(k => {
    const p = k.split('|');
    if (p[0] === 'shape' || p.length < 7 || p[6] === '' || isNaN(Number(p[6]))) return;
    const lk = looseKey_(k);
    (idx[lk] = idx[lk] || []).push({ t: Number(p[6]), hit: cache[k] });
  });
  return idx;
}

// 출발 시각이 가장 가까운 예전 결과 (없으면 null)
function nearestLoose_(loose, key, t) {
  const list = loose[looseKey_(key)];
  if (!list || !list.length) return null;
  let best = null;
  list.forEach(x => { if (!best || Math.abs(x.t - t) < Math.abs(best.t - t)) best = x; });
  return best.hit;
}

/* ── 저장 ── */

function liveSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(CONFIG.LIVE_SHEET);
  if (sh) return sh;
  sh = ss.insertSheet(CONFIG.LIVE_SHEET, ss.getNumSheets());
  const n = ROUTE_HEADERS.length;
  ensureColumns_(sh, n);
  sh.getRange(1, 1, 1, n).setValues([ROUTE_HEADERS])
    .setFontWeight('bold').setFontColor('#ffffff').setBackground(CONFIG.COLOR_HEADER_AUTO);
  sh.setFrozenRows(1);
  sh.getRange(2, 1, sh.getMaxRows() - 1, n).setNumberFormat('@');   // 날짜·시각이 날짜 값으로 바뀌지 않게 글자로
  sh.hideColumns(R.POLY);
  sh.hideColumns(R.STEPS);
  sh.setTabColor('#9e9e9e');
  sh.getRange(1, 1).setNote('웹앱 "남은 일정 다시 계산" 결과 (도착 기록 기준)\n' +
    '일정·경로 시트는 그대로 두고 여기만 바뀜. 웹앱에서 "원래 계획으로"를 눌러도 행은 남음 (다음 계산 때 캐시로 씀)\n' +
    '그날 일정 시트를 고치면 여기 결과는 무시됨. 행을 지워도 됨');
  return sh;
}

function writeLive_(date, live, by) {
  replaceLiveRows_(date, live.rows);
  const meta = {
    by: by,
    at: Utilities.formatDate(new Date(), CONFIG.TRIP_TZ, 'yyyy-MM-dd HH:mm'),
    sig: live.sig,
    anchor: live.anchor,
    pts: live.pts,
    errors: (live.errors || []).slice(0, 5),
  };
  PropertiesService.getScriptProperties().setProperty(LIVE_PROP_ + date, JSON.stringify(meta));
}

// 원래 계획으로: 시각(속성)만 지움. 실시간 경로 시트 행은 다시 계산할 때 캐시로 쓰려고 남김 (웹앱은 안 읽음)
function clearLive_(date) {
  PropertiesService.getScriptProperties().deleteProperty(LIVE_PROP_ + date);
}

// 실시간 경로 시트에서 그날 행만 새 행으로 바꿈 (다른 날 행은 그대로)
function replaceLiveRows_(date, rows) {
  const sh = liveSheet_();
  const n = ROUTE_HEADERS.length;
  const last = sh.getLastRow();
  const keep = last >= 2
    ? sh.getRange(2, 1, last - 1, n).getValues().filter(v => v[R.DATE - 1] !== '' && String(v[R.DATE - 1]) !== date)
    : [];
  const all = keep.concat(rows).map(v => v.map(x => (x == null ? '' : String(x))));
  if (last >= 2) sh.getRange(2, 1, last - 1, n).clearContent();
  if (!all.length) return;
  if (sh.getMaxRows() < all.length + 1) sh.insertRowsAfter(sh.getMaxRows(), all.length + 1 - sh.getMaxRows());
  sh.getRange(2, 1, all.length, n).setNumberFormat('@').setValues(all);
}

// 웹앱 데이터용: 날짜별 실시간 계산 { 날짜: { meta, rows: 실시간 경로 시트 행(표시값) } }
//  rows = 일정 시트 행 (readPlanRows_). 그날 일정이 바뀌었으면(서명이 다르면) 뺌
function readLive_(rows) {
  const props = PropertiesService.getScriptProperties().getProperties();
  const out = {};
  Object.keys(props).forEach(k => {
    if (k.indexOf(LIVE_PROP_) !== 0) return;
    const date = k.slice(LIVE_PROP_.length);
    let meta;
    try { meta = JSON.parse(props[k]); } catch (e) { return; }
    if (!meta || !meta.anchor || !meta.pts) return;
    const list = rows.filter(r => r.date === date).sort((a, b) => a.order - b.order);
    if (!list.length || meta.sig !== daySig_(list)) return;
    out[date] = { meta: meta, rows: [] };
  });
  if (!Object.keys(out).length) return out;
  const sh = SpreadsheetApp.getActive().getSheetByName(CONFIG.LIVE_SHEET);
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, ROUTE_HEADERS.length).getDisplayValues().forEach(v => {
      const d = String(v[R.DATE - 1]);
      if (out[d]) out[d].rows.push(v);
    });
  }
  return out;
}
