/* ───────────────────────── 설정 시트 · 사용자 · 캐시 ───────────────────────── */
/* Settings.gs  */
// 설정 시트에 인원수·사용자 표·주유패스 칸이 없으면 만들어 둠 (있으면 안 건드림)
const SETTINGS_USER_ROW = 6;   // 사용자 표 머리글 행 (새로 만들 때)
function ensureSettingsExtra_(ss) {
  const sh = ss.getSheetByName(CONFIG.SETTINGS_SHEET);
  if (!sh) return;
  const labels = () => sh.getRange(1, 1, Math.max(sh.getLastRow(), SETTINGS_USER_ROW), 1).getDisplayValues().map(r => hn_(r[0]));
  let a = labels();
  if (a.indexOf(hn_('교통비 인원수')) === -1) {
    sh.getRange(3, 1, 2, 2).setValues([['교통비 인원수', CONFIG.TRAVELERS], ['새 예산 기본 인원수', CONFIG.DEFAULT_PEOPLE]]);
    sh.getRange(3, 1, 2, 1).setFontWeight('bold');
    sh.getRange(3, 1).setNote('예산 시트 "교통비 MM/DD" 행을 새로 만들 때 넣는 인원수');
    sh.getRange(4, 1).setNote('일정에서 금액만 입력해 예산 항목이 새로 생길 때 인원수');
  }
  a = labels();
  if (a.indexOf(hn_('사용자')) === -1) {
    const r = SETTINGS_USER_ROW;
    sh.getRange(r, 1, 1, 6).setValues([['사용자', '시작일', '종료일', '도장·기록', '일정 수정', 'PIN']])
      .setFontWeight('bold').setFontColor('#ffffff').setBackground(CONFIG.COLOR_HEADER_INPUT);
    const rows = CONFIG.USERS.map(u => [u.id, u.from, u.to, !!u.canStamp, !!u.canEdit, '']);
    sh.getRange(r + 1, 2, 30, 2).setNumberFormat('@');
    sh.getRange(r + 1, 6, 30, 1).setNumberFormat('@');
    sh.getRange(r + 1, 4, 30, 2).insertCheckboxes();
    sh.getRange(r + 1, 1, rows.length, 6).setValues(rows);
    sh.getRange(r, 1).setNote('웹앱 첫 화면에서 고르는 사람. 줄 추가·삭제 자유\n시작일·종료일: 볼 수 있는 일정 범위 (yyyy-mm-dd)\n도장·기록: 도장·도착·지출 기록 가능\n일정 수정: 웹에서 체류 조정·건너뛰기 가능');
    sh.getRange(r, 6).setNote('비우면 PIN 없음. 넣으면 그 사람으로 기록할 때 PIN 필요 (보는 건 누구나)');
  }
  // 주유패스: 사용자 표 바로 위에 2줄 끼워 넣음 (빈 줄 하나 띄움)
  a = labels();
  if (a.indexOf(hn_('주유패스 날짜')) === -1) {
    const h = a.indexOf(hn_('사용자')) + 1;   // 사용자 표 머리글 행 (1부터)
    sh.insertRowsBefore(h, 3);
    sh.getRange(h, 1, 2, 2).setValues([['주유패스 날짜', ''], ['주유패스 노선', CONFIG.PASS_LINES]]);
    sh.getRange(h, 1, 2, 1).setFontWeight('bold');
    sh.getRange(h, 2, 2, 1).setNumberFormat('@').setBackground('#fff3bf');
    sh.getRange(h, 1).setNote('패스 쓰는 날. 이런 형식 가능 (쉼표로 여러 개):\n2026-12-26 2일 → 2일권 (26, 27일)\n2026-12-26~12-27 → 기간\n2026-12-26, 2026-12-27 → 날짜 나열\n이 날의 대중교통 구간이 전부 패스 노선이면 교통비 0원\n일부만 패스 노선이면 요금 그대로 두고 경로 시트 "패스" 열에 표시\n비우면 패스 적용 안 함\n\n다른 패스도 같은 식으로 두 줄 추가 가능 (사용자 표 위 아무 곳):\n노리오리쿤 날짜 | 2026-12-31\n노리오리쿤 노선 | 江ノ島電鉄|에노시마 덴테쓰');
    sh.getRange(h + 1, 1).setNote('패스로 탈 수 있는 노선·회사 이름 (정규식, | 로 구분)\n구글 경로 결과의 노선 이름·회사 이름과 비교\n비우면 스크립트 기본값');
  }
  // 비상 연락처: 사용자 표 바로 위에 한 줄 끼워 넣음 (웹앱 설정의 비상 연락처에 같이 나옴)
  a = labels();
  if (a.indexOf(hn_('비상 연락처')) === -1) {
    const h = a.indexOf(hn_('사용자')) + 1;
    sh.insertRowsBefore(h, 2);
    sh.getRange(h, 1, 1, 2).setValues([['비상 연락처', '']]);
    sh.getRange(h, 1).setFontWeight('bold').setNote('웹앱 설정 → 비상 연락처에 나옴. 한 줄에 하나 (칸 안 줄바꿈: Ctrl+Enter)\n예: 여행자 보험 OO화재 24시간 +82-2-0000-0000\n전화번호가 있으면 눌러서 바로 걺');
    sh.getRange(h, 2).setNumberFormat('@').setWrap(true).setBackground('#fff3bf');
  }
}

// 날짜·기간 칸 → ['2026-12-26', '2026-12-27'] (주유패스 날짜·예약 시트 공통)
// 쓸 수 있는 형식 (쉼표·줄바꿈으로 여러 개):
//   2026-12-26               하루
//   2026-12-26 2일           시작일부터 연속 2일 (2일권)
//   2026-12-26~12-27         기간 (끝은 월-일 또는 일만 써도 됨: 2026-12-26~27, 해 넘김도 됨)
//   2026-12-26, 12-27        나열 (앞 날짜의 연·월 이어받음: 2026-12-26, 27)
function expandPassDays_(text) {
  const out = [];
  const ymd = s => {
    const m = String(s || '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})(?:\s*일)?/);
    if (!m) return null;
    return { d: new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))), rest: String(s || '').slice(m.index + m[0].length) };
  };
  // 앞 날짜(base)가 있을 때 "12-27", "27", "27일"을 날짜로
  const rel = (s, base) => {
    if (!base) return null;
    const t = String(s || '').trim();
    const md = t.match(/^(\d{1,2})\D+(\d{1,2})(?:\s*일)?/);
    if (md) {
      const d = new Date(Date.UTC(base.getUTCFullYear(), Number(md[1]) - 1, Number(md[2])));
      if (d < base) d.setUTCFullYear(d.getUTCFullYear() + 1);   // 12-31~1-1
      return { d: d, rest: t.slice(md[0].length) };
    }
    const dOnly = t.match(/^(\d{1,2})(?:\s*일)?(?=\s|$)/);
    if (dOnly) {
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), Number(dOnly[1])));
      if (d < base) d.setUTCMonth(d.getUTCMonth() + 1);         // 12-31~1
      return { d: d, rest: t.slice(dOnly[0].length) };
    }
    return null;
  };
  const iso = t => t.getUTCFullYear() + '-' + pad2_(t.getUTCMonth() + 1) + '-' + pad2_(t.getUTCDate());
  let last = null;
  String(text || '').split(/[,，\n]+/).forEach(tok => {
    tok = tok.trim();
    if (!tok) return;
    const parts = tok.split(/\s*[~〜–]\s*/);
    const parsed = ymd(parts[0]) || rel(parts[0], last);
    if (!parsed) return;
    const start = parsed.d;
    let n = 1;
    if (parts.length === 2) {
      const endP = ymd(parts[1]) || rel(parts[1], start);
      if (endP) n = Math.round((endP.d - start) / 86400000) + 1;
    } else {
      const days = parsed.rest.match(/(\d+)\s*일권?\s*$/);
      if (days) n = Number(days[1]);
    }
    n = Math.min(Math.max(n, 1), 31);
    for (let i = 0; i < n; i++) {
      const t = new Date(start.getTime() + i * 86400000);
      last = t;
      const day = iso(t);
      if (out.indexOf(day) === -1) out.push(day);
    }
  });
  return out.sort();
}

// 날짜 → { name, re } (그날 쓰는 패스). 같은 날 패스가 둘이면 설정 시트에서 위에 있는 것
// errors 배열을 주면 정규식이 잘못된 패스를 거기에 적음
function passByDate_(st, errors) {
  const out = {};
  (st.passes || []).forEach(p => {
    let re;
    try { re = new RegExp(p.lines, 'i'); } catch (e) {
      if (errors) errors.push('설정 시트 "' + p.name + ' 노선" 정규식이 잘못됨: ' + e.message);
      return;
    }
    p.days.forEach(d => { if (!out[d]) out[d] = { name: p.name, re: re }; });
  });
  return out;
}

let SETTINGS_MEMO_ = null;
// 설정 시트에서 인원수·사용자·주유패스 읽기. 표가 없으면 CONFIG 값
function readSettings_() {
  if (SETTINGS_MEMO_) return SETTINGS_MEMO_;
  const out = {
    travelers: CONFIG.TRAVELERS,
    defaultPeople: CONFIG.DEFAULT_PEOPLE,
    users: CONFIG.USERS.map(u => Object.assign({ pin: '' }, u)),
    passes: [],   // [{ name, days, lines }] — "주유패스 날짜/노선"처럼 "<패스 이름> 날짜/노선" 두 줄이면 패스 하나
    emergency: [],
  };
  const sh = SpreadsheetApp.getActive().getSheetByName(CONFIG.SETTINGS_SHEET);
  if (sh && sh.getLastRow() >= 3) {
    const vals = sh.getRange(1, 1, sh.getLastRow(), 6).getDisplayValues();
    const raw = sh.getRange(1, 1, sh.getLastRow(), 6).getValues();
    const yes = (i, c) => raw[i][c] === true || String(vals[i][c]).toUpperCase() === 'TRUE';
    const d = v => { const m = String(v || '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/); return m ? m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]) : ''; };
    const h = vals.findIndex(r => hn_(r[0]) === '사용자');
    const pass = {};   // 이름 → { days, lines }
    const passOf = name => (pass[name] = pass[name] || { days: null, lines: '' });
    vals.forEach((r, i) => {
      if (h >= 0 && i >= h) return;   // 사용자 표 안은 설정 칸이 아님
      const k = hn_(r[0]);
      if (k === hn_('교통비 인원수') && Number(r[1]) > 0) out.travelers = Number(r[1]);
      if (k === hn_('새 예산 기본 인원수') && Number(r[1]) > 0) out.defaultPeople = Number(r[1]);
      if (k === hn_('비상 연락처')) out.emergency = String(r[1]).split(/\n+/).map(x => x.trim()).filter(Boolean);
      // 패스: "<이름> 날짜" / "<이름> 노선"
      const m = String(r[0]).trim().match(/^(.+?)\s*(날짜|노선)$/);
      if (m && m[1].trim()) {
        const p = passOf(m[1].trim());
        if (m[2] === '날짜') p.days = expandPassDays_(r[1]);
        else p.lines = String(r[1]).trim();
      }
    });
    Object.keys(pass).forEach(name => {
      const p = pass[name];
      if (!p.days) return;   // 날짜 줄이 없으면 패스 아님
      const lines = p.lines || (name === '주유패스' ? CONFIG.PASS_LINES : '');
      if (!lines) return;
      out.passes.push({ name: name, days: p.days, lines: lines });
    });
    if (h >= 0) {
      const users = [];
      for (let i = h + 1; i < vals.length; i++) {
        const r = vals[i];
        const id = String(r[0]).trim();
        if (!id) continue;
        users.push({
          id: id, from: d(r[1]) || '0000-01-01', to: d(r[2]) || '9999-12-31',
          canStamp: yes(i, 3), canEdit: yes(i, 4),
          pin: String(r[5]).trim(),
        });
      }
      if (users.length) out.users = users;
    }
  }
  SETTINGS_MEMO_ = out;
  return out;
}

// 웹앱 쓰기 요청의 사용자·PIN·권한 확인
function authUser_(user, pin, need) {
  const u = readSettings_().users.find(x => x.id === user);
  if (!u) throw new Error('없는 사용자: ' + user);
  if (u.pin && String(pin || '') !== u.pin) throw new Error('PIN이 틀림');
  if (need === 'stamp' && !u.canStamp) throw new Error(u.id + '는 기록할 수 없음 (보기 전용)');
  if (need === 'edit' && !u.canEdit) throw new Error(u.id + '는 일정을 수정할 수 없음');
  return u;
}

// 웹앱에서 호출: PIN 확인만
function checkPin(user, pin) { authUser_(user, pin, ''); return true; }

/* ── 웹앱 데이터 캐시: 시트 내용은 10분 캐시, 도장·도착·지출은 매번 새로 ── */
// 웹앱 데이터 모양이 바뀌면 버전 올리기 (새 코드 배포 직후 예전 캐시가 보이지 않게)
const MAP_CACHE_ = 'mapbase:v4';   // v4: 실시간 일정(live·plan)·올림 단위(round)
function cacheGet_() {
  try {
    const c = CacheService.getScriptCache();
    const n = Number(c.get(MAP_CACHE_ + ':n') || 0);
    if (!n) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(MAP_CACHE_ + ':' + i);
    const got = c.getAll(keys);
    if (keys.some(k => got[k] == null)) return null;
    return JSON.parse(keys.map(k => got[k]).join(''));
  } catch (e) {
    return null;
  }
}
function cachePut_(obj) {
  try {
    const s = JSON.stringify(obj);
    const size = 30000;   // 캐시 한 칸 100KB 제한 (한글은 3바이트라 넉넉히)
    const parts = {};
    let n = 0;
    for (let i = 0; i < s.length; i += size) parts[MAP_CACHE_ + ':' + (n++)] = s.slice(i, i + size);
    parts[MAP_CACHE_ + ':n'] = String(n);
    CacheService.getScriptCache().putAll(parts, 600);
  } catch (e) {
    // 너무 크면 캐시 없이
  }
}
function invalidateCache_() {
  try { CacheService.getScriptCache().remove(MAP_CACHE_ + ':n'); } catch (e) { /* 무시 */ }
  notifyProxy_();
}

/* ── 홈랩 프록시에 "시트 바뀜" 알림 ── */
//  스크립트 속성 PROXY_HOOK_URL(예: https://japan2026.oesgame.xyz/api/hook/invalidate) + PROXY_KEY 둘 다 있을 때만
//  단순 트리거 onEdit에서는 UrlFetchApp 권한이 없어 조용히 실패 → 설치형 트리거 onEditProxy 가 대신 보냄
//  프록시가 부른 쓰기(doPost)는 프록시가 이미 알고 있어서 안 보냄
let API_CALL_ = false;
function notifyProxy_() {
  if (API_CALL_) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const url = props.getProperty('PROXY_HOOK_URL'), key = props.getProperty('PROXY_KEY');
    if (!url || !key) return;
    UrlFetchApp.fetch(url, { method: 'post', headers: { 'X-Trip-Key': key }, muteHttpExceptions: true, followRedirects: false });
  } catch (e) {
    // 권한 없음(단순 트리거)·프록시 꺼짐 → 무시. 프록시는 몇 분마다 알아서 다시 받음
  }
}

// 설치형 편집 트리거: 시트를 손으로 고치면 프록시 캐시 갱신
function onEditProxy(e) { notifyProxy_(); }

// 메뉴: 설치형 트리거 만들기 (한 번만)
function installProxyTrigger() {
  requireSheetUi_();
  const has = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'onEditProxy');
  if (!has) ScriptApp.newTrigger('onEditProxy').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  API_CALL_ = false;
  notifyProxy_();
  alert_(has ? '이미 설치돼 있음. 프록시에 갱신 알림 한 번 보냄' : '설치 완료. 시트 고치면 홈랩 페이지에 바로 반영됨');
}
// 메뉴: 웹앱이 시트 변경을 못 따라올 때
function clearWebCache() { requireSheetUi_(); invalidateCache_(); alert_('웹앱 캐시 비움. 웹앱 새로고침하면 최신 시트 내용으로 보임'); }