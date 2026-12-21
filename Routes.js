/* ───────────────────────── 경로 계산 ───────────────────────── */
/* Routes.gs  */
function calculateRoutes() { requireSheetUi_(); runCalcSafe_(false); }
function calculateRoutesForce() { requireSheetUi_(); runCalcSafe_(true); }

/* ── 구글 지도 하루 호출 한도 ──
 *  한도에 걸리면 지도 호출이 전부 예외("Service invoked too many times …")로 실패함
 *  예전엔 이걸 "경로를 못 찾음"으로 삼켜서 경로 시트·이동(분)을 빈 값으로 덮어썼음
 *  → 한도 예외는 그대로 던져서 계산을 통째로 중단 (시트에 아무것도 안 씀, 기존 경로 유지) */
const QUOTA_RE_ = /too many times|invoked too many|quota|rate limit|할당량|한도/i;
function rethrowQuota_(e) {
  const m = String((e && e.message) || e || '');
  if (e && e.quota) throw e;
  if (QUOTA_RE_.test(m)) {
    const err = new Error('구글 지도 하루 호출 한도 초과 (' + m + ')');
    err.quota = true;
    throw err;
  }
}
function runCalcSafe_(force) {
  try { runCalc_(force); }
  catch (e) {
    if (!e.quota) throw e;
    alert_('구글 지도 하루 호출 한도에 걸려서 경로 계산을 멈춤.\n시트는 그대로 둠 (기존 경로·시각 유지).\n한도는 보통 하루 지나면 풀림 → 그때 다시 실행.\n\n' + e.message);
  }
}

// opts.quick = true: 웹앱 조정(체류·건너뛰기)에서 부를 때. 배차 점검 호출을 생략해서 빠르게
// (점검 안 한 구간은 경고 칸이 빈 채로 남고, 다음에 시트에서 경로 계산하면 그때 점검)
function runCalc_(force, opts) {
  opts = opts || {};
  const quick = !!opts.quick;
  const ss = SpreadsheetApp.getActive();
  const plan = ss.getSheetByName(CONFIG.PLAN_SHEET);
  const routeSh = ss.getSheetByName(CONFIG.ROUTE_SHEET);
  if (!plan || !routeSh) { alert_('먼저 "시트 생성" 실행'); return; }
  if (!planHeaderIsCurrent_(plan)) {
    alert_('일정 시트가 예전 구성임. 여행 도구 → "시트 구조 업데이트" 먼저 실행');
    return;
  }
  ensureRouteHeader_(routeSh);

  const lastRow = lastDataRow_(plan);
  if (lastRow < 2) { alert_('일정 시트에 데이터가 없음'); return; }

  // 함수가 윗행을 참조하므로 값 열만 일자·순서대로 정렬 (함수 열은 건드리지 않음)
  const ssTz = ss.getSpreadsheetTimeZone();
  sortPlanRows_(plan, lastRow, ssTz);
  // 중간에 행을 끼워 넣으면 아래 행 함수가 새 행을 건너뛰고 참조하므로 매번 함수 다시 씀
  writePlanFormulas_(plan);
  SpreadsheetApp.flush();

  const errors = [];
  const rows = readPlanRows_(plan, ssTz);

  // 패스(주유패스·노리오리쿤 등): 설정 시트의 "<이름> 날짜/노선"
  const st = readSettings_();
  const passOn = passByDate_(st, errors);
  let passAll = 0, passSome = 0, passPicked = 0;
  const walkHints = [], taxiHints = [];
  // 패스 날 대중교통 경로는 후보 중 패스 전철 우선 (passPref가 있으면)
  const passPref = date => passOn[date] ? { re: passOn[date].re } : null;

  // 1. 시작점 좌표 채우기
  rows.forEach(r => {
    if (r.lat != null) return;
    const found = resolveCoord_(r);
    const cell = plan.getRange(r.sheetRow, P.COORD);
    if (found) {
      r.lat = found.lat;
      r.lng = found.lng;
      cell.setValue(found.lat.toFixed(6) + ',' + found.lng.toFixed(6))
        .setBackground(CONFIG.COLOR_AUTO_COORD)
        .setNote('자동 (' + found.source + ')\n위치 확인 후 맞으면 배경색 지워도 됨');
    } else {
      errors.push(r.sheetRow + '행 "' + r.place + '": 위치를 못 찾음. 지도 링크나 좌표 직접 입력 필요');
    }
  });

  // 1-2. 종착점 좌표 채우기 (종착 지도 링크가 있을 때만. 장소명 검색은 안 함)
  rows.forEach(r => {
    if (r.endLat != null || !r.endLink) return;
    const found = coordFromLink_(r.endLink);
    const cell = plan.getRange(r.sheetRow, P.END_COORD);
    if (found) {
      r.endLat = found.lat;
      r.endLng = found.lng;
      cell.setValue(found.lat.toFixed(6) + ',' + found.lng.toFixed(6))
        .setBackground(CONFIG.COLOR_AUTO_COORD)
        .setNote('자동 (종착 지도 링크)\n위치 확인 후 맞으면 배경색 지워도 됨');
    } else {
      errors.push(r.sheetRow + '행 "' + r.place + '": 종착 지도 링크에서 좌표를 못 뽑음. 종착 좌표 직접 입력 필요 (지금은 시작점에서 출발로 계산)');
    }
  });

  // 1-2b. 경유1·경유2 좌표 채우기 (종착점과 같음: 경유 지도 링크가 있을 때만, 장소명 검색은 안 함)
  rows.forEach(r => {
    let changed = false;
    (r.viaSlots || []).forEach(s => {
      if (s.coord || !s.link) return;
      const found = coordFromLink_(s.link);
      if (found) {
        s.coord = found;
        changed = true;
        plan.getRange(r.sheetRow, s.col).setValue(found.lat.toFixed(6) + ',' + found.lng.toFixed(6))
          .setBackground(CONFIG.COLOR_AUTO_COORD)
          .setNote('자동 (경유' + s.n + ' 지도 링크)\n위치 확인 후 맞으면 배경색 지워도 됨');
      } else {
        errors.push(r.sheetRow + '행 "' + r.place + '": 경유' + s.n + ' 지도 링크에서 좌표를 못 뽑음. 경유' + s.n + ' 좌표 직접 입력 필요 (지금은 이 경유점 빼고 계산)');
      }
    });
    if (changed) r.via = r.viaSlots.filter(s => s.coord).map(s => s.coord);
  });

  // 1-3. 종착점·경유점이 있는 장소: 시작점→(경유)→종착점 도보 경로 조회해서 저장 (한 번 받으면 재사용, 웹앱 조정 중엔 생략)
  if (!quick) rows.forEach(r => innerWalk_(r, true));

  // 2. 일자별로 구간 계산 (대중교통은 출발 시각에 따라 결과가 달라서 시각도 내부에서 같이 계산)
  //    다음 장소로는 종착점이 있으면 종착점에서, 없으면 시작점에서 출발
  const cache = force ? {} : loadRouteCache_(routeSh);
  const now = Utilities.formatDate(new Date(), CONFIG.TRIP_TZ, 'yyyy-MM-dd HH:mm');
  const moveOut = {};
  const routeRows = [];

  const dayGroups = groupByDate_(rows);
  const dayEnds = {};   // 날짜별 마지막 행과 출발 시각 (날짜 넘는 구간용)
  dayGroups.forEach(group => {
    const date = group.date;
    const list = group.rows;
    let arrive = null;
    const step = roundStep_();   // 시트 함수와 같은 방식으로 출발 시각 올림 (이동은 수단별 moveStep_)

    list.forEach((r, idx) => {
      if (idx === 0) {
        if (r.fixed != null) {
          arrive = r.fixed;
        } else {
          arrive = parseHHmm_(CONFIG.DEFAULT_START);
          errors.push(date + ' 첫 행에 고정 시각이 없어서 ' + CONFIG.DEFAULT_START + ' 시작으로 계산');
        }
      }

      let start = arrive;
      if (r.fixed != null) start = Math.max(arrive, r.fixed);
      const depart = ceilTo_(start + r.stay, step);

      const next = list[idx + 1];
      if (!next) { dayEnds[date] = { r: r, depart: depart }; return; }

      const seg = computeSegment_(date, depart, departFrom_(r), next, cache, errors, quick, passPref(date));
      if (seg.passExtra != null) passPicked++;
      // 패스 날의 대중교통: 탑승 단계가 전부 패스 노선이면 0원, 일부면 요금 그대로 두고 표시만
      // 경로 시트 "패스" 칸: 패스 이름 (전부) / "<이름> 일부 (요금 직접 확인)"
      let pass = '';
      const po = passOn[date];
      if (r.mode === '대중교통' && po && seg.steps) {
        const cov = passCoverage_(seg.steps, po.re);
        if (cov === 'all') { pass = po.name; passAll++; }
        else if (cov === 'some') { pass = po.name + ' 일부 (요금 직접 확인)'; passSome++; }
      }
      // 수동 구간은 시트 함수가 수동 소요(분)·수동 교통비를 직접 쓰므로 비워둠
      // 택시로 가기 구간(차 + [택시] 메모): 교통비 = 택시 요금 범위 위쪽 ÷ 인원수 (교통비 예산에 그대로 들어감)
      const fromPt = departFrom_(r);
      let fareOut = po && pass === po.name ? 0 : seg.fare;
      if (r.mode === '차' && TAXI_TAG_RE.test(r.memo)) {
        const ti = taxiInfo_(seg.taxi, st.travelers, depart, fromPt.lat, fromPt.lng);
        if (ti) fareOut = ti.perHigh;
      }
      moveOut[r.sheetRow] = r.mode === '수동' ? ['', ''] : [seg.minutes, fareOut];
      routeRows.push([
        date, r.order + '→' + next.order, r.place + (r.endLat != null ? ' (종착점)' : ''), next.place, r.mode || '(미지정)',
        fmtMin_(depart), fmtMin_(depart + seg.minutes), seg.minutes,
        seg.summary, seg.transfers, seg.polyline,
        '=HYPERLINK("' + seg.link + '","경로")',
        seg.cached ? seg.calcAt : now, seg.key, seg.fare, seg.warn || '', seg.steps || '', pass,
        seg.walk == null ? '' : seg.walk, seg.taxi == null ? '' : seg.taxi, seg.last == null ? '' : seg.last,
      ]);
      const wh = walkHint_(r.mode, seg.minutes, seg.walk, seg.summary);
      if (wh) walkHints.push(date.slice(5).replace('-', '/') + ' ' + r.place + ' → ' + next.place + ': ' + wh);
      const th = taxiHint_(r.mode, seg.minutes, seg.taxi, st.travelers, depart, fromPt.lat, fromPt.lng);
      if (th) taxiHints.push(date.slice(5).replace('-', '/') + ' ' + r.place + ' → ' + next.place + ': ' + th);
      arrive = depart + ceilTo_(seg.minutes, moveStep_(r.mode));
    });
  });

  // 2-2. 날짜를 넘는 구간 (밤버스·야간 이동 등)
  //  그날 마지막 행의 다음 이동수단이 "수동"이면 다음 날 첫 행까지 이어서 경로 시트에 기록 (구간 칸: "8→+1")
  //  시간·요금은 수동 값 그대로, 지도 선 모양만 받음. 메모에 [도로] 적으면 도로 경로 모양 (거리 제한 없음)
  //  다음 날 도착·출발 시각은 지금처럼 그날 첫 행 고정 시각 기준 (시트 함수는 날짜가 바뀌면 새로 시작)
  dayGroups.forEach((g, i) => {
    const nextG = dayGroups[i + 1];
    const end = dayEnds[g.date];
    if (!nextG || !end || end.r.mode !== '수동') return;
    const r = end.r;
    const next = nextG.rows[0];
    const seg = computeSegment_(g.date, end.depart, departFrom_(r), next, cache, errors, quick, null);
    routeRows.push([
      g.date, r.order + '→+' + next.order, r.place + (r.endLat != null ? ' (종착점)' : ''),
      next.place + ' (' + nextG.date.slice(5).replace('-', '/') + ')', r.mode,
      fmtMin_(end.depart), fmtMin_(end.depart + seg.minutes), seg.minutes,
      seg.summary, seg.transfers, seg.polyline,
      '=HYPERLINK("' + seg.link + '","경로")',
      seg.cached ? seg.calcAt : now, seg.key, seg.fare, '', '', '', '', '', '',
    ]);
  });

  // 3. 일정 시트에 이동(분)·API 요금 기록 (도착·출발·여유·교통비는 함수가 알아서 갱신)
  const out = [];
  for (let row = 2; row <= lastRow; row++) out.push(moveOut[row] || ['', '']);
  plan.getRange(2, P.MOVE, out.length, 1).setValues(out.map(o => [o[0]]));
  plan.getRange(2, P.FARE_API, out.length, 1).setValues(out.map(o => [o[1]]));

  // 4. 경로 시트 덮어쓰기
  const oldLast = routeSh.getLastRow();
  if (oldLast >= 2) routeSh.getRange(2, 1, oldLast - 1, ROUTE_HEADERS.length).clearContent();
  if (routeRows.length) routeSh.getRange(2, 1, routeRows.length, ROUTE_HEADERS.length).setValues(routeRows);

  // 5. 교통비 예산 행 맞추기 + 실제 지출 반영 칸 (지출 시트 계획 칸, 예산 시트 요약표 옆)
  const tr = syncTransportBudget_(ss);
  try { refreshSpendSummary_(ss); } catch (e) { errors.push('실제 지출 반영 칸을 못 채움: ' + (e.message || e)); }

  // 6. 일정 점검 (시트 함수가 새 이동 시간으로 도착·출발을 다시 계산한 뒤)
  SpreadsheetApp.flush();
  const placeSh = ss.getSheetByName(CONFIG.PLACE_SHEET);
  const checks = runChecks_(readPlanRows_(plan, ssTz), routeRows, placeSh ? readPlaces_(placeSh) : []);
  const walkDays = walkByDate_(routeRows, rows);

  let msg = routeRows.length + '개 구간 계산 완료';
  const noFare = routeRows.filter(row => row[R.MODE - 1] === '대중교통' && row[R.FARE - 1] === '').length;
  if (noFare) msg += '\n대중교통 ' + noFare + '구간은 요금 정보가 없음. 수동 교통비(¥)에 직접 입력';
  if (tr.created.length) msg += '\n예산에 교통비 행 추가: ' + tr.created.join(', ');
  if (passPicked) msg += '\n패스 전철 우선: ' + passPicked + '구간에서 가장 빠른 경로 대신 패스 전철 경로를 고름 (최대 +' + CONFIG.PASS_PREFER_MAX_EXTRA + '분까지 허용)';
  if (passAll || passSome) msg += '\n패스: ' + passAll + '구간 0원 처리' + (passSome ? ', ' + passSome + '구간은 일부만 패스 노선이라 요금 그대로 (경로 시트 "패스" 열 확인, 필요하면 수동 교통비 입력)' : '');
  const warns = routeRows
    .filter(row => row[R.WARN - 1] && row[R.WARN - 1] !== 'OK')
    .map(row => String(row[R.DATE - 1]).slice(5).replace('-', '/') + ' ' + row[R.FROM - 1] + ' → ' + row[R.TO - 1] + ': ' + row[R.WARN - 1]);
  if (warns.length) msg += '\n\n⚠ 이동 점검:\n- ' + warns.slice(0, 10).join('\n- ') + (warns.length > 10 ? '\n(외 ' + (warns.length - 10) + '건)' : '');
  if (checks.length) msg += '\n\n⚠ 일정 점검:\n- ' + checks.slice(0, 20).join('\n- ') + (checks.length > 20 ? '\n(외 ' + (checks.length - 20) + '건)' : '');
  const wd = Object.keys(walkDays).sort();
  if (wd.length) msg += '\n\n🚶 하루 도보: ' + wd.map(d => d.slice(5).replace('-', '/') + ' ' + (walkDays[d].m / 1000).toFixed(1) + 'km' + (walkDays[d].m / 1000 >= CONFIG.WALK_DAY_KM ? ' ⚠많음' : '')).join(' · ');
  if (taxiHints.length) msg += '\n\n🚕 택시가 빠른 구간 (요금은 대략):\n- ' + taxiHints.slice(0, 10).join('\n- ') + (taxiHints.length > 10 ? '\n(외 ' + (taxiHints.length - 10) + '건)' : '');
  if (walkHints.length) msg += '\n\n🚶 도보 추천 (다음 이동수단을 도보로 바꿔도 됨):\n- ' + walkHints.slice(0, 15).join('\n- ') + (walkHints.length > 15 ? '\n(외 ' + (walkHints.length - 15) + '건)' : '');
  const hints = orderHints_(rows);
  if (hints.length) msg += '\n\n순서 제안 (직선거리 기준, 적용은 순서 칸 직접 수정):\n- ' + hints.join('\n- ');
  if (errors.length) msg += '\n\n확인 필요:\n- ' + errors.slice(0, 15).join('\n- ') + (errors.length > 15 ? '\n(외 ' + (errors.length - 15) + '건)' : '');
  invalidateCache_();
  alert_(msg);
}

// 일자·순서대로 값 열만 다시 씀. 좌표 칸(시작·종착)의 자동 표시(배경색·노트)도 같이 옮김
function sortPlanRows_(plan, lastRow, ssTz) {
  requirePlanLayout_(plan);
  const n = lastRow - 1;
  if (n < 2) return;
  const range = plan.getRange(2, 1, n, PLAN_HEADERS.length);
  const vals = range.getValues();
  const disp = range.getDisplayValues();
  const keyed = vals.map((v, i) => ({
    i: i,
    date: parseDateStr_(v[P.DATE - 1], disp[i][P.DATE - 1], ssTz) || '9999-99-99',
    order: Number(v[P.ORDER - 1]) || 0,
  }));
  const sorted = keyed.slice().sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : (a.order - b.order) || (a.i - b.i));
  if (sorted.every((x, k) => x.i === k)) return;

  PLAN_VALUE_KEYS.forEach(k => {
    const c = P[k];
    plan.getRange(2, c, n, 1).setValues(sorted.map(x => [vals[x.i][c - 1]]));
  });
  [P.COORD, P.END_COORD, P.VIA1_COORD, P.VIA2_COORD].forEach(c => {
    const cell = plan.getRange(2, c, n, 1);
    const bgs = cell.getBackgrounds();
    const notes = cell.getNotes();
    cell.setBackgrounds(sorted.map(x => bgs[x.i]));
    cell.setNotes(sorted.map(x => notes[x.i]));
  });
}

// pref: 주유패스 날이면 { re } — 대중교통 후보 중 패스 전철 경로 우선
// 대중교통 메모에도 [노선:린카이|유리카모메], [노선:!버스], [경유역:우에노역] 지정 가능
function computeSegment_(date, departMin, from, to, cache, errors, quick, pref) {
  const mode = from.mode;
  const base = { minutes: 0, summary: '', transfers: '', polyline: '', fare: '', link: mapsLink_(from, to, mode), key: '', cached: false, calcAt: '' };

  if (!mode) {
    errors.push(date + ' ' + from.place + ' → ' + to.place + ': 다음 이동수단이 비어 있음');
    return Object.assign(base, { summary: '이동수단 미지정' });
  }
  if (mode === '수동') {
    // 시간·요금은 수동 값 그대로. 지도에 그릴 선 모양만 구글 경로에서 빌려옴 (300km 넘는 비행 구간 등은 웹앱에서 곡선으로)
    // 메모에 [노선:난카이] 처럼 적으면 그 노선을 지나는 경로 모양을 우선 고름
    const res = Object.assign(base, { minutes: from.manual, summary: '수동 입력 ' + from.manual + '분' });
    // 메모에 [도로]: 밤버스처럼 먼 구간도 도로 경로 모양으로 (300km 넘어도)
    // 메모에 [노선:…]: 신칸센처럼 먼 구간도 그 노선 경로 모양으로 (300km 넘어도)
    const road = /\[도로\]/.test(String(from.memo || ''));
    const pm = String(from.memo || '').match(/\[노선\s*:\s*([^\]]+)\]/);
    if (from.lat != null && to.lat != null && (road || pm || distanceM_(from.lat, from.lng, to.lat, to.lng) < 300000)) {
      const prefer = road ? '' : (pm ? pm[1].trim() : '');
      const key = ['shape', from.lat, from.lng, to.lat, to.lng, prefer].join('|') + (road ? '|road' : '');
      const hit = cache[key];
      let shape;
      if (hit && hit.polyline) {
        shape = { poly: hit.polyline, line: String(hit.summary || '').split(' · 모양: ')[1] || '' };
      } else {
        shape = fetchShape_(date, departMin, from, to, prefer, road);   // 전에 못 받았으면(빈 값) 다시 시도
        Utilities.sleep(CONFIG.SLEEP_MS);
        if (prefer && shape.poly && !shape.matched) errors.push(date + ' ' + from.place + ' → ' + to.place + ': [노선:' + prefer + ']을 지나는 경로를 못 찾아서 다른 경로 모양을 씀');
      }
      res.polyline = shape.poly || '';
      if (shape.line) res.summary += ' · 모양: ' + shape.line;
      res.key = key;
    }
    return res;
  }

  if (from.lat == null || to.lat == null) {
    return Object.assign(base, { summary: '좌표 없음, 계산 불가' });
  }

  const lineM = mode === '대중교통' ? String(from.memo || '').match(/\[노선\s*:\s*([^\]]+)\]/) : null;
  const viaM = mode === '대중교통' ? String(from.memo || '').match(/\[경유역\s*:\s*([^\]]+)\]/) : null;
  const lineRule = lineM ? lineM[1].trim() : '';
  const viaRule = viaM ? viaM[1].trim() : '';
  const effPref = mode === '대중교통' && (pref || lineRule)
    ? { re: pref ? pref.re : null, rule: lineRule }
    : null;

  // 패스 우선·노선 고정·경유역 지정 결과는 캐시 키를 따로 (메모만 고쳐도 바로 다시 계산되게)
  const key = [from.lat, from.lng, to.lat, to.lng, mode, date, departMin].join('|') +
    (pref && mode === '대중교통' ? '|pass' : '') +
    (lineRule ? '|line:' + lineRule : '') +
    (viaRule ? '|via:' + viaRule : '');
  let res;
  const hit = cache[key];
  // 대중교통인데 단계 정보가 없거나, 탑승 단계에 회사 이름(ag)이 없는 예전 캐시는 다시 조회 (점검 결과는 그대로 씀)
  const stale = mode === '대중교통' && hit &&
    (!hit.steps || (hit.steps.indexOf('"t":"transit"') !== -1 && hit.steps.indexOf('"ag"') === -1));
  if (hit && !stale) {
    res = Object.assign(base, hit, { key: key, cached: true });
  } else {
    let got = viaRule ? fetchViaTransit_(date, departMin, from, to, effPref, viaRule, quick, errors) : null;
    if (!got) {
      got = fetchDirections_(date, departMin, from, to, mode, effPref);
      Utilities.sleep(CONFIG.SLEEP_MS);
    }
    if (!got) {
      errors.push(date + ' ' + from.place + ' → ' + to.place + ': 경로를 못 찾음 (' + mode + ')');
      return Object.assign(base, { summary: '경로 못 찾음' });
    }
    if (got.ruleMissed && lineRule) {
      errors.push(date + ' ' + from.place + ' → ' + to.place + ': [노선:' + lineRule + '] 조건에 맞는 후보가 없어 기본 경로로 계산함 (환승역 강제는 [경유역:역이름])');
    }
    res = Object.assign(base, got, { key: key });
    if (hit && hit.warn) res.warn = hit.warn;
  }
  // 대중교통은 늦게 출발해도 버티는지 점검 (예전 캐시처럼 점검 결과가 비어 있을 때만 조회, 웹앱 조정 중엔 생략)
  if (mode === '대중교통' && !res.warn && !quick) res.warn = lateCheck_(date, departMin, from, to, res, effPref, viaRule);
  // 가까운 대중교통 구간은 걸어가면 몇 분인지도 확인 (한 번 확인하면 캐시)
  if (mode === '대중교통' && (res.walk === '' || res.walk == null) && hit && hit.walk !== '' && hit.walk != null) res.walk = hit.walk;
  if (mode === '대중교통' && (res.walk === '' || res.walk == null) && !quick) res.walk = walkCheck_(date, departMin, from, to, res);
  // 오래 걸리는 가까운 대중교통 구간은 차로 가면 몇 분인지도 확인 (택시 비교, 한 번 확인하면 캐시)
  if (mode === '대중교통' && (res.taxi === '' || res.taxi == null) && hit && hit.taxi) res.taxi = hit.taxi;
  if (mode === '대중교통' && (res.taxi === '' || res.taxi == null) && !quick) res.taxi = taxiCheck_(date, departMin, from, to, res);
  // 탑승 단계에 일본어 이름(노선·역·방면) 붙이기. 한 번 붙이면 캐시 (웹앱 조정 중엔 생략)
  if (mode === '대중교통' && !quick && res.steps && res.steps.indexOf('"t":"transit"') !== -1 && res.steps.indexOf('"jfrom"') === -1) {
    res.steps = enrichJa_(res.steps, date, departMin, from, to);
  }
  // 저녁 대중교통 구간: 막차(마지막으로 출발할 수 있는 시각). 한 번 확인하면 캐시 (웹앱 조정 중엔 생략)
  if (mode === '대중교통' && (res.last === '' || res.last == null) && !quick) {
    const rides = String(res.steps || '').indexOf('"t":"transit"') !== -1;
    res.last = departMin >= CONFIG.LAST_CHECK_FROM && rides ? lastTrain_(date, departMin, from, to, effPref) : '-';
  }
  // 차 구간은 자기 결과가 곧 택시 정보 (택시로 가기 구간 요금 계산용)
  if (mode === '차' && !res.taxi && res.meters) res.taxi = res.minutes + '|' + res.meters + (res.traffic ? '|' + res.traffic : '');
  return res;
}

// 차로 가면 "분|미터|정체 반영 분" (대상 아니면 '-')
function taxiCheck_(date, departMin, from, to, res) {
  if (res.minutes < CONFIG.TAXI_CHECK_MIN_TRANSIT) return '-';
  if (distanceM_(from.lat, from.lng, to.lat, to.lng) > CONFIG.TAXI_CHECK_M) return '-';
  const c = fetchDirections_(date, departMin, from, to, '차');
  Utilities.sleep(CONFIG.SLEEP_MS);
  return c && c.meters ? c.minutes + '|' + c.meters + (c.traffic ? '|' + c.traffic : '') : '-';
}

// 걸어가면 몇 분 (직선 WALK_CHECK_M 넘으면 '-')
function walkCheck_(date, departMin, from, to, res) {
  if (String(res.summary || '').indexOf('도보만') !== -1) return '-';
  if (distanceM_(from.lat, from.lng, to.lat, to.lng) > CONFIG.WALK_CHECK_M) return '-';
  const w = fetchDirections_(date, departMin, from, to, '도보');
  Utilities.sleep(CONFIG.SLEEP_MS);
  return w ? w.minutes : '-';
}

// 도보 추천 문구. 대중교통 구간인데 걸어서 WALK_HINT_MIN분 이하이거나 대중교통보다 빠르면
function walkHint_(mode, transitMin, walk, summary) {
  if (mode !== '대중교통') return '';
  const w = Number(walk);
  if (walk === '' || walk == null || walk === '-' || isNaN(w)) return '';
  if (String(summary || '').indexOf('도보만') !== -1) return '';
  if (w <= CONFIG.WALK_HINT_MIN || w <= transitMin) return '걸어서 ' + w + '분 (대중교통 ' + transitMin + '분)';
  return '';
}

// 몇 분 늦게 출발했을 때 소요가 크게 늘면 배차가 드문 노선(하루 몇 번 버스 등)에 기댄 경로
function lateCheck_(date, departMin, from, to, res, pref, viaRule) {
  if (String(res.summary || '').indexOf('도보만') !== -1) return 'OK';
  let late = viaRule ? fetchViaTransit_(date, departMin + CONFIG.LATE_CHECK_MIN, from, to, pref, viaRule, true, null) : null;
  if (!late) {
    late = fetchDirections_(date, departMin + CONFIG.LATE_CHECK_MIN, from, to, '대중교통', pref);
    Utilities.sleep(CONFIG.SLEEP_MS);
  }
  if (!late) return departMin + CONFIG.LATE_CHECK_MIN >= CONFIG.LAST_TRAIN_FROM - 60
    ? '막차 가능성: ' + CONFIG.LATE_CHECK_MIN + '분 늦게 출발하면 경로 없음' : 'OK';
  const more = late.minutes - res.minutes;
  if (more < CONFIG.LATE_WARN_MIN) return 'OK';
  return '배차 드묾: ' + CONFIG.LATE_CHECK_MIN + '분 늦게 출발하면 도착 +' + (more + CONFIG.LATE_CHECK_MIN) + '분 (소요 ' + late.minutes + '분)';
}

// 막차: 출발 시각을 늦춰가며 조회해서, 첫 탑승이 다음 날 첫차로 넘어가기 직전의 가장 늦은 출발 시각
//  반환: "23:42" / "00:15 (+1)" / "지남"(계획 출발 때 이미 경로 없음) / ""(조회 실패, 다음에 다시)
//  이분 탐색: 계획 출발 ~ 02:00 사이 6번 (약 5분 단위), 호출 8번 안팎
function lastTrain_(date, departMin, from, to, pref) {
  const HI = 26 * 60;
  const clauses = pref && pref.rule ? parseRouteRule_(pref.rule) : [];
  const probe = t => {
    const target = toDate_(date, t);
    const whens = [target, proxyDate_(target)];   // 먼 날짜라 시간표가 없으면 같은 요일로
    for (let i = 0; i < whens.length; i++) {
      const w = whens[i];
      try {
        const finder = Maps.newDirectionFinder().setOrigin(from.lat, from.lng).setDestination(to.lat, to.lng)
          .setMode(Maps.DirectionFinder.Mode.TRANSIT).setDepart(w).setLanguage('ko');
        if (clauses.length) finder.setAlternatives(true);
        const out = finder.getDirections();
        Utilities.sleep(CONFIG.SLEEP_MS);
        if (!out || out.status !== 'OK' || !out.routes || !out.routes.length) continue;
        let pickRoute = out.routes[0];
        if (clauses.length) {
          const hit = out.routes.find(r => rawRouteMatchesRule_(r, clauses));
          if (hit) pickRoute = hit;
        }
        const leg = pickRoute.legs[0];
        const ride = (leg.steps || []).find(s => s.travel_mode === 'TRANSIT' && s.transit_details && s.transit_details.departure_time);
        if (!ride) return { none: true };   // 도보만 나옴
        const toMinAt = sec => t + (Number(sec) * 1000 - w.getTime()) / 60000;
        const rideAt = toMinAt(ride.transit_details.departure_time.value);
        const leave = leg.departure_time ? toMinAt(leg.departure_time.value) : rideAt;
        return { ride: rideAt, leave: Math.max(t, Math.floor(leave)) };
      } catch (e) { rethrowQuota_(e); /* 다음 후보 */ }
    }
    return null;
  };
  // 요청 시각 뒤 2시간 안에 첫 탑승이 있어야 "그날 밤에 갈 수 있음" (아니면 다음 날 첫차)
  const ok = (r, t) => r && !r.none && r.ride - t < 120;
  const first = probe(departMin);
  if (!first) return '';
  if (first.none) return '-';
  if (!ok(first, departMin)) return '지남';
  const end = probe(HI);
  if (ok(end, HI)) return '-';   // 새벽 2시에도 다님 (심야 노선 등)
  let lo = departMin, hi = HI, best = first.leave;
  for (let i = 0; i < 6 && hi - lo > 3; i++) {
    const mid = Math.round((lo + hi) / 2);
    const r = probe(mid);
    if (ok(r, mid)) { lo = mid; best = Math.max(best, r.leave); } else hi = mid;
  }
  return fmtMin_(best);
}

/* ── 주유패스: 구간의 탑승 단계가 패스 노선인지 ── */

// 'all' = 탑승 단계 전부 패스 노선 / 'some' = 일부만 / '' = 해당 없음(탑승 없음 포함)
function passCoverage_(stepsJson, re) {
  let list;
  try { list = JSON.parse(stepsJson); } catch (e) { return ''; }
  const rides = (list || []).filter(s => s.t === 'transit');
  if (!rides.length) return '';
  const ok = rides.filter(s => re.test([s.line, s.full, s.ag].filter(Boolean).join(' ')));
  if (ok.length === rides.length) return 'all';
  return ok.length ? 'some' : '';
}

/* ── 이동 시간 올림 단위 (수단별) ── */

// 수단별 이동 올림 단위 (분). CONFIG.ROUND_MOVE에 없으면 ROUND_MIN
function moveStep_(mode) {
  const t = CONFIG.ROUND_MOVE || {};
  const v = Object.prototype.hasOwnProperty.call(t, mode) ? t[mode] : CONFIG.ROUND_MIN;
  return Math.max(1, Math.round(Number(v) || 1));
}

// 시트 함수용: 윗행 이동수단 칸(modeRef)에 따라 올림 단위를 고르는 식
//  예) SWITCH($G5,"대중교통",10,"차",10,"도보",5,"수동",5,5)
function moveStepFormula_(modeRef) {
  const t = CONFIG.ROUND_MOVE || {};
  const parts = Object.keys(t).map(k => '"' + k + '",' + moveStep_(k));
  if (!parts.length) return String(roundStep_());
  return 'SWITCH(' + modeRef + ',' + parts.join(',') + ',' + roundStep_() + ')';
}

/* ── 장소 안 시작점→종착점 도보 (시장·상점가 관통 등) ── */

// 저장 위치: 스크립트 속성 "iw|시작lat,lng|종착lat,lng" = "분|미터|도보 선 모양(구글 polyline)"
//  예전 값 "분|미터"(모양 없음)는 다음 경로 계산 때 한 번 다시 받아 모양까지 채움
let INNER_WALK_MEMO_ = null;
function innerWalkStore_() {
  if (!INNER_WALK_MEMO_) {
    try { INNER_WALK_MEMO_ = PropertiesService.getScriptProperties().getProperties(); } catch (e) { INNER_WALK_MEMO_ = {}; }
  }
  return INNER_WALK_MEMO_;
}

// 장소 안에서 걷는 지점들: 시작 → 경유1 → 경유2 → 종착 (빈 곳은 건너뜀). 마지막 지점에서 다음 장소로 출발
//  종착점도 경유도 없거나, 경유 없이 종착점이 시작점과 같으면 null (장소 안 걷기 없음)
//  찍고 돌아오기는 종착점을 시작점과 같게 넣으면 됨 (시작 → 경유 → 시작)
function innerPath_(r) {
  if (!r || r.lat == null || r.lng == null) return null;
  const via = (r.via || []).filter(p => p && p.lat != null && p.lng != null);
  const hasEnd = r.endLat != null && r.endLng != null;
  if (!via.length && (!hasEnd || (r.lat === r.endLat && r.lng === r.endLng))) return null;
  return [{ lat: r.lat, lng: r.lng }].concat(via, hasEnd ? [{ lat: r.endLat, lng: r.endLng }] : []);
}

// 시작점→(경유)→종착점 걷는 시간·거리·모양 { min, m, est, poly } (장소 안 걷기 없으면 null)
//  저장된 도보 경로가 있으면 그 값 (est: false). poly = 구글 도보 경로 선 (웹앱 지도가 관통 길로 그림, 없으면 '')
//  fetch = true면 없을 때(모양 없는 예전 값일 때도) 구글 도보 경로를 받아 저장 (경로 계산 때만)
//  그래도 없으면 지점 사이 직선거리 합 × INNER_WALK_DETOUR, INNER_WALK_M_PER_MIN 속도로 어림 (est: true)
function innerWalk_(r, fetch) {
  const path = innerPath_(r);
  if (!path) return null;
  const via = path.slice(1, -1);
  const end = path[path.length - 1];
  const f = v => Number(v).toFixed(5);
  // 경유 없는 줄은 예전 키 그대로 (저장해 둔 도보 경로 재사용)
  const key = 'iw|' + f(r.lat) + ',' + f(r.lng) + '|' + f(end.lat) + ',' + f(end.lng) +
    (via.length ? '|v' + via.map(p => f(p.lat) + ',' + f(p.lng)).join(';') : '');
  const store = innerWalkStore_();
  // polyline 글자에도 '|'가 나올 수 있어서 세 번째 칸은 끝까지 통째로
  const parse = s => {
    const mm = String(s || '').match(/^(\d+)\|(\d+)(\|([\s\S]*))?$/);
    return mm ? { min: Number(mm[1]), m: Number(mm[2]), est: false, poly: mm[4] || '', shaped: mm[3] != null } : null;
  };
  const pub = x => ({ min: x.min, m: x.m, est: x.est, poly: x.poly });
  const hit = parse(store[key]);
  if (hit && (hit.shaped || !fetch)) return pub(hit);
  if (fetch) {
    try {
      const finder = Maps.newDirectionFinder()
        .setOrigin(r.lat, r.lng).setDestination(end.lat, end.lng)
        .setMode(Maps.DirectionFinder.Mode.WALKING).setLanguage('ko');
      via.forEach(p => finder.addWaypoint(p.lat, p.lng));   // 경유점마다 구간(leg)이 하나씩 생김
      const out = finder.getDirections();
      Utilities.sleep(CONFIG.SLEEP_MS);
      const route = out && out.status === 'OK' && out.routes && out.routes[0] ? out.routes[0] : null;
      const legs = route && route.legs ? route.legs : [];
      if (legs.length && legs.every(l => l.duration && l.distance)) {
        const sec = legs.reduce((s, l) => s + l.duration.value, 0);
        const dist = legs.reduce((s, l) => s + l.distance.value, 0);
        const poly = route.overview_polyline && route.overview_polyline.points ? route.overview_polyline.points : '';
        const val = Math.ceil(sec / 60) + '|' + Math.round(dist) + '|' + poly;
        PropertiesService.getScriptProperties().setProperty(key, val);
        store[key] = val;
        return pub(parse(val));
      }
    } catch (e) {
      rethrowQuota_(e);
      // 조회 실패하면 예전 값, 그것도 없으면 어림값
    }
  }
  if (hit) return pub(hit);
  let straight = 0;
  for (let i = 1; i < path.length; i++) straight += distanceM_(path[i - 1].lat, path[i - 1].lng, path[i].lat, path[i].lng);
  const m = straight * CONFIG.INNER_WALK_DETOUR;
  return { min: Math.max(1, Math.ceil(m / CONFIG.INNER_WALK_M_PER_MIN)), m: Math.round(m), est: true, poly: '' };
}

// 메뉴 "관통 도보 길만 받기": 종착점·경유점 있는 줄의 시작점→(경유)→종착점 도보 길(모양)만 받아 둠
//  경로·시각·시트는 안 건드림. 이미 모양이 있는 곳은 다시 안 받음 (구글 호출은 모양 없는 곳만, 보통 몇 번)
//  끝나면 웹앱 캐시를 비워서 지도 관통 띠가 바로 실제 길로 보이게
function fetchInnerWalks() {
  requireSheetUi_();
  const ss = SpreadsheetApp.getActive();
  const plan = ss.getSheetByName(CONFIG.PLAN_SHEET);
  if (!plan) { alert_('"일정" 시트가 없음'); return; }
  const rows = readPlanRows_(plan, ss.getSpreadsheetTimeZone());
  let all = 0, shaped = 0, stopped = '';
  for (let i = 0; i < rows.length; i++) {
    let iw = null;
    try { iw = innerWalk_(rows[i], true); } catch (e) {
      if (!e.quota) throw e;
      stopped = '\n구글 지도 하루 호출 한도에 걸려서 멈춤 (받은 곳까지는 저장됨). 내일 다시 실행';
      break;
    }
    if (!iw) continue;
    all++;
    if (iw.poly) shaped++;
  }
  invalidateCache_();
  alert_('장소 안 걷기(관통·경유) ' + all + '곳 중 ' + shaped + '곳 도보 길 모양 있음.\n웹앱을 새로고침하면 지도 띠가 실제 길로 보임' +
    (shaped < all && !stopped ? '\n(모양을 못 받은 곳은 직선 띠)' : '') + stopped);
}

/* ── 순서 제안: 고정점 사이 장소들 순서를 직선거리로 비교 (API 호출 없음) ── */

// 고정점: 그날 첫·마지막 행, 고정 시각 있는 행, 메모·활동에 [고정]
function orderHints_(rows) {
  const out = [];
  groupByDate_(rows).forEach(g => {
    const list = g.rows;
    const anchor = (r, i) => i === 0 || i === list.length - 1 || r.fixed != null || /\[고정\]/.test(r.memo + ' ' + r.activity);
    let i = 0;
    while (i < list.length - 1) {
      let j = i + 1;
      while (!anchor(list[j], j)) j++;
      const free = list.slice(i + 1, j);
      const hint = bestOrder_(list[i], free, list[j]);
      if (hint) {
        out.push(g.date.slice(5).replace('-', '/') + ' ' + free[0].order + '~' + free[free.length - 1].order + '번: ' +
          hint.order.map(r => r.order).join('→') + ' 순서로 바꾸면 약 ' + fmtKm_(hint.saved) + ' 줄어듦 (' +
          fmtKm_(hint.cur) + ' → ' + fmtKm_(hint.cur - hint.saved) + ')');
      }
      i = j;
    }
  });
  return out;
}

// left → free(순서 바꿈) → right 직선거리 합이 가장 짧은 순서. 기준 못 넘으면 null
// 각 장소에서 다음으로 떠나는 건 종착점(있으면), 도착은 시작점
function bestOrder_(left, free, right) {
  if (free.length < 2 || free.length > CONFIG.ORDER_HINT_MAX) return null;
  if ([left, right].concat(free).some(r => r.lat == null)) return null;
  if ([left].concat(free).some(r => r.mode === '수동')) return null;   // 비행기 등 수동 구간 낀 곳은 제외
  const d = (a, b) => { const o = departFrom_(a); return distanceM_(o.lat, o.lng, b.lat, b.lng); };
  const total = seq => {
    let s = d(left, seq[0]);
    for (let k = 1; k < seq.length; k++) s += d(seq[k - 1], seq[k]);
    return s + d(seq[seq.length - 1], right);
  };
  const cur = total(free);
  let best = null, bestT = cur;
  permute_(free, p => {
    const t = total(p);
    if (t < bestT - 1) { bestT = t; best = p.slice(); }
  });
  if (!best) return null;
  const saved = cur - bestT;
  if (saved < CONFIG.ORDER_HINT_MIN_M || saved / cur < CONFIG.ORDER_HINT_MIN_RATIO) return null;
  return { order: best, saved: saved, cur: cur };
}

// 모든 순열을 fn에 넘김 (Heap 알고리즘)
function permute_(arr, fn) {
  const a = arr.slice();
  const n = a.length;
  const c = new Array(n).fill(0);
  fn(a);
  let i = 1;
  while (i < n) {
    if (c[i] < i) {
      const k = i % 2 ? c[i] : 0;
      const t = a[k]; a[k] = a[i]; a[i] = t;
      fn(a);
      c[i]++;
      i = 1;
    } else {
      c[i] = 0;
      i++;
    }
  }
}

function fmtKm_(m) { return m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(m) + 'm'; }

/* ── 노선·경유역 지정 규칙 ([노선:린카이|유리카모메], [노선:!버스], [경유역:우에노역]) ── */

// 쉼표(,)는 AND, 파이프(|)는 OR, 앞의 ! 또는 - 는 제외
//  예) "!버스, 오다큐|에노시마" → 버스 탑승 없고 오다큐 또는 에노시마 노선·역이 포함된 후보
function parseRouteRule_(text) {
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokRe = t => {
    if (t === '버스') return '(?:버스|bus|バス)';
    if (t === '전철' || t === '철도') return '(?:지하철|기차|전철|철도|모노레일|트램|rail|train|subway|metro|monorail|tram)';
    return esc(t);
  };
  const out = [];
  String(text || '').split(/[,，]+/).forEach(raw => {
    const c = raw.trim();
    if (!c) return;
    const neg = /^[!-]/.test(c);
    const toks = c.replace(/^[!-]\s*/, '').split('|').map(x => x.replace(/^[!-]\s*/, '').trim()).filter(Boolean);
    if (!toks.length) return;
    out.push({ neg: neg, raw: c, re: new RegExp(toks.map(tokRe).join('|'), 'i') });
  });
  return out;
}

function rideHaystack_(st) {
  return [st.line, st.full, st.ag, st.vehicle, st.from, st.to, st.head, st.jline, st.jfrom, st.jto, st.jhead]
    .filter(Boolean).join(' ');
}

function ridesMatchRule_(rides, clauses) {
  if (!clauses || !clauses.length) return true;
  if (!rides.length) return false;
  return clauses.every(cl => {
    const hit = rides.some(st => cl.re.test(rideHaystack_(st)));
    return cl.neg ? !hit : hit;
  });
}

function rawRouteMatchesRule_(route, clauses) {
  if (!clauses || !clauses.length) return true;
  const rides = [];
  ((route.legs && route.legs[0] && route.legs[0].steps) || []).forEach(s => {
    if (s.travel_mode !== 'TRANSIT' || !s.transit_details) return;
    const t = s.transit_details;
    const l = t.line || {};
    rides.push({
      line: l.short_name || l.name || '',
      full: l.name || '',
      ag: (l.agencies && l.agencies[0] && l.agencies[0].name) || '',
      vehicle: (l.vehicle && l.vehicle.name) || '',
      from: t.departure_stop ? t.departure_stop.name : '',
      to: t.arrival_stop ? t.arrival_stop.name : '',
      head: t.headsign || '',
    });
  });
  return ridesMatchRule_(rides, clauses);
}

// 선 모양만 필요할 때: 그 시각(먼 미래면 같은 요일 근사) 대중교통 경로 여러 개 중 고름 → 없으면 자동차
// prefer: 노선 규칙 (예: 난카이, 신칸센, !버스). 해당 규칙에 맞는 경로를 우선
// roadOnly: 대중교통 경로는 건너뛰고 바로 도로 경로 모양 (메모 [도로])
function fetchShape_(date, departMin, from, to, prefer, roadOnly) {
  const clauses = prefer ? parseRouteRule_(prefer) : [];
  const lineNames = route => {
    const names = [];
    route.legs[0].steps.forEach(st => {
      if (st.travel_mode === 'TRANSIT' && st.transit_details) {
        const l = st.transit_details.line || {};
        names.push([l.short_name, l.name, l.agencies && l.agencies[0] && l.agencies[0].name].filter(Boolean).join(' '));
      }
    });
    return names;
  };
  const when = roadOnly ? [] : [proxyDate_(toDate_(date, departMin)), toDate_(date, departMin)];
  for (let i = 0; i < when.length; i++) {
    try {
      const out = Maps.newDirectionFinder().setOrigin(from.lat, from.lng).setDestination(to.lat, to.lng)
        .setMode(Maps.DirectionFinder.Mode.TRANSIT).setDepart(when[i]).setAlternatives(true).setLanguage('ko').getDirections();
      if (!out || out.status !== 'OK' || !out.routes || !out.routes.length) continue;
      let pick = out.routes[0], matched = false;
      if (clauses.length) {
        const m = out.routes.find(r => rawRouteMatchesRule_(r, clauses));
        if (m) { pick = m; matched = true; }
      }
      if (pick.overview_polyline) return { poly: pick.overview_polyline.points, line: lineNames(pick).join(' → '), matched: matched || !clauses.length };
    } catch (e) {
      rethrowQuota_(e);
      // 다음 시각으로
    }
  }
  try {
    const out = Maps.newDirectionFinder().setOrigin(from.lat, from.lng).setDestination(to.lat, to.lng)
      .setMode(Maps.DirectionFinder.Mode.DRIVING).getDirections();
    if (out && out.status === 'OK' && out.routes && out.routes.length && out.routes[0].overview_polyline) {
      return { poly: out.routes[0].overview_polyline.points, line: '도로', matched: !clauses.length };
    }
  } catch (e) { rethrowQuota_(e); /* 모양 없음 */ }
  return { poly: '', line: '', matched: false };
}

function fetchDirections_(date, departMin, from, to, mode, pref) {
  const target = toDate_(date, departMin);
  const candidates = [{ when: target, approx: false }];
  // 먼 미래 날짜는 시간표가 없어서 실패할 수 있음 → 같은 요일·같은 시각으로 재시도
  if (mode === '대중교통') candidates.push({ when: proxyDate_(target), approx: true });

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    try {
      const finder = Maps.newDirectionFinder()
        .setOrigin(from.lat, from.lng)
        .setDestination(to.lat, to.lng)
        .setMode(MODE_MAP[mode])
        .setLanguage('ko');
      if (mode !== '도보') finder.setDepart(c.when);
      const usePref = !!pref && mode === '대중교통';
      if (usePref) finder.setAlternatives(true);   // 후보 여러 개 받아서 노선 고정·패스 전철 경로 고름
      const out = finder.getDirections();
      if (out && out.status === 'OK' && out.routes && out.routes.length) {
        return usePref ? pickPassRoute_(out.routes, c.when, mode, c.approx, pref)
                       : parseRoute_(out.routes[0], c.when, mode, c.approx);
      }
    } catch (e) {
      rethrowQuota_(e);
      // 다음 후보로
    }
  }
  return null;
}

// 대중교통 후보 고르기 ([노선:…] 조건 우선 → 패스 날이면 패스 등급 우선 → 빠른 순)
//  패스 등급: 0 = 탑승이 전부 패스 노선 + 버스 없음 / 1 = 전부 패스 노선(버스 포함) / 2 = 일부 패스 / 3 = 해당 없음
//  가장 빠른 후보 + PASS_PREFER_MAX_EXTRA분 안에서 등급 낮은 것 → 같은 등급이면 빠른 것
function pickPassRoute_(routes, when, mode, approx, pref) {
  const isBus = st => /버스|bus|バス/i.test(String(st.vehicle || ''));
  const clauses = pref && pref.rule ? parseRouteRule_(pref.rule) : [];
  const all = routes.map(r => {
    const p = parseRoute_(r, when, mode, approx);
    let list = [];
    try { list = JSON.parse(p.steps || '[]'); } catch (e) { list = []; }
    const rides = list.filter(st => st.t === 'transit');
    if (pref && pref.re) {
      const cov = passCoverage_(p.steps || '', pref.re);
      p.tier = cov === 'all' ? (rides.some(isBus) ? 1 : 0) : cov === 'some' ? 2 : (rides.length ? 3 : 0);   // 도보만이면 0원이라 0등급
    } else {
      p.tier = 0;
    }
    p.matched = ridesMatchRule_(rides, clauses);
    return p;
  });
  const matched = all.filter(c => c.matched);
  const missed = clauses.length > 0 && !matched.length;
  const pool = matched.length ? matched : all;
  const fastest = pool.reduce((a, b) => b.minutes < a.minutes ? b : a);
  let pick;
  if (pref && pref.re) {
    const ok = pool.filter(c => c.minutes <= fastest.minutes + CONFIG.PASS_PREFER_MAX_EXTRA);
    ok.sort((a, b) => (a.tier - b.tier) || (a.minutes - b.minutes));
    pick = ok[0];
    if (pick !== fastest) pick.passExtra = pick.minutes - fastest.minutes;
  } else {
    pick = missed ? pool[0] : fastest;
  }
  if (missed) pick.ruleMissed = true;
  all.forEach(c => { delete c.tier; delete c.matched; });
  return pick;
}

/* ── [경유역:우에노역] 분할 조회: 구글 대안 후보에 아예 안 나오는 환승 경로 강제 ── */

let VIA_STATION_MEMO_ = null;
function resolveViaStation_(name) {
  const direct = parseCoord_(name);
  if (direct) return direct;
  if (!VIA_STATION_MEMO_) VIA_STATION_MEMO_ = innerWalkStore_();
  const key = 'via|' + name;
  const hit = parseCoord_(VIA_STATION_MEMO_[key]);
  if (hit) return hit;
  try {
    const geocoder = Maps.newGeocoder().setLanguage(CONFIG.GEOCODE_LANG);
    if (CONFIG.GEOCODE_REGION) geocoder.setRegion(CONFIG.GEOCODE_REGION);
    const res = geocoder.geocode(name);
    Utilities.sleep(CONFIG.SLEEP_MS);
    if (res && res.status === 'OK' && res.results && res.results.length) {
      const loc = res.results[0].geometry.location;
      const val = loc.lat.toFixed(6) + ',' + loc.lng.toFixed(6);
      PropertiesService.getScriptProperties().setProperty(key, val);
      VIA_STATION_MEMO_[key] = val;
      return { lat: Number(loc.lat.toFixed(6)), lng: Number(loc.lng.toFixed(6)) };
    }
  } catch (e) {
    rethrowQuota_(e);
  }
  return null;
}

function fetchViaTransit_(date, departMin, from, to, pref, viaRule, quick, errors) {
  const names = String(viaRule || '').split(/\s*(?:→|->|,|，)\s*/).map(s => s.trim()).filter(Boolean);
  if (!names.length) return null;
  const viaPts = [];
  for (let i = 0; i < names.length; i++) {
    const pt = resolveViaStation_(names[i]);
    if (!pt) {
      if (errors) errors.push(date + ' ' + from.place + ' → ' + to.place + ': [경유역:' + names[i] + '] 위치를 못 찾아 기본 경로로 계산함');
      return null;
    }
    viaPts.push(pt);
  }
  const clauses = pref && pref.rule ? parseRouteRule_(pref.rule) : [];
  const negRule = clauses.filter(c => c.neg).map(c => c.raw).join(', ');
  const posClauses = clauses.filter(c => !c.neg);
  const subPref = (pref && pref.re) || negRule ? { re: pref ? pref.re : null, rule: negRule } : null;

  const pts = [from].concat(viaPts, [to]);
  const subs = [];
  let curMin = departMin;
  let negMissed = false;
  for (let i = 0; i < pts.length - 1; i++) {
    const sub = fetchDirections_(date, curMin, pts[i], pts[i + 1], '대중교통', subPref);
    Utilities.sleep(CONFIG.SLEEP_MS);
    if (!sub) {
      if (errors) errors.push(date + ' ' + from.place + ' → ' + to.place + ': [경유역:' + viaRule + '] 구간 경로를 못 찾아 기본 경로로 계산함');
      return null;
    }
    if (sub.ruleMissed) negMissed = true;
    if (!quick && sub.steps && sub.steps.indexOf('"t":"transit"') !== -1 && sub.steps.indexOf('"jfrom"') === -1) {
      sub.steps = enrichJa_(sub.steps, date, curMin, pts[i], pts[i + 1]);
    }
    subs.push(sub);
    curMin += sub.minutes;
  }
  return mergeTransitSubs_(subs, posClauses, negMissed);
}

function mergeTransitSubs_(subs, posClauses, negMissed) {
  const mergedSteps = [];
  subs.forEach(sub => {
    let list = [];
    try { list = JSON.parse(sub.steps || '[]'); } catch (e) { list = []; }
    list.forEach(st => {
      const prev = mergedSteps[mergedSteps.length - 1];
      if (prev && prev.t === 'walk' && st.t === 'walk') {
        prev.min = (prev.min || 0) + (st.min || 0);
        prev.m = (prev.m || 0) + (st.m || 0);
        prev.poly = concatPolylines_(prev.poly, st.poly);
      } else {
        mergedSteps.push(Object.assign({}, st));
      }
    });
  });
  const rides = mergedSteps.filter(s => s.t === 'transit');
  const parts = [];
  mergedSteps.forEach(s => {
    if (s.t === 'transit') parts.push(s.line + ' ' + s.from + '→' + s.to + ' (' + s.stops + '정거장)');
    else if (s.min > 0) parts.push((s.t === 'walk' ? '도보 ' : '') + s.min + '분');
  });
  const approx = subs.some(x => String(x.summary || '').indexOf('[같은 요일 시간표 기준] ') === 0);
  const summary = (approx ? '[같은 요일 시간표 기준] ' : '') + (rides.length ? parts.join(' → ') : '도보만');
  let stepsJson = JSON.stringify(mergedSteps);
  if (stepsJson.length > 45000) stepsJson = JSON.stringify(mergedSteps.map(x => Object.assign({}, x, { poly: '' })));
  const posMissed = posClauses && posClauses.length ? !ridesMatchRule_(rides, posClauses) : false;
  const out = {
    minutes: subs.reduce((s, x) => s + x.minutes, 0),
    summary: summary,
    transfers: Math.max(rides.length - 1, 0),
    polyline: subs.reduce((acc, x) => concatPolylines_(acc, x.polyline), ''),
    fare: subs.every(x => x.fare !== '' && x.fare != null) ? subs.reduce((s, x) => s + Number(x.fare), 0) : '',
    meters: subs.every(x => x.meters !== '' && x.meters != null) ? subs.reduce((s, x) => s + Number(x.meters), 0) : '',
    traffic: '',
    steps: stepsJson,
  };
  if (negMissed || posMissed) out.ruleMissed = true;
  if (subs.some(x => x.passExtra != null)) out.passExtra = subs.reduce((s, x) => s + (x.passExtra || 0), 0);
  return out;
}

function decodePolyE5_(str) {
  const s = String(str || '');
  const out = [];
  let i = 0, lat = 0, lng = 0;
  while (i < s.length) {
    let b, shift = 0, r = 0;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < s.length);
    lat += (r & 1) ? ~(r >> 1) : (r >> 1);
    shift = 0; r = 0;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < s.length);
    lng += (r & 1) ? ~(r >> 1) : (r >> 1);
    out.push([lat, lng]);
  }
  return out;
}

function encodePolyE5_(pts) {
  const enc = v => {
    let n = v < 0 ? ~(v << 1) : (v << 1);
    let s = '';
    while (n >= 0x20) { s += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>>= 5; }
    return s + String.fromCharCode(n + 63);
  };
  let out = '', pLat = 0, pLng = 0;
  pts.forEach(p => {
    out += enc(p[0] - pLat) + enc(p[1] - pLng);
    pLat = p[0]; pLng = p[1];
  });
  return out;
}

function concatPolylines_(a, b) {
  if (!a) return b || '';
  if (!b) return a || '';
  const pa = decodePolyE5_(a), pb = decodePolyE5_(b);
  if (!pa.length) return b;
  if (!pb.length) return a;
  const last = pa[pa.length - 1];
  const rest = (last[0] === pb[0][0] && last[1] === pb[0][1]) ? pb.slice(1) : pb;
  return encodePolyE5_(pa.concat(rest));
}

function parseRoute_(route, when, mode, approx) {
  const leg = route.legs[0];
  let seconds = leg.duration.value;
  // 차는 출발 시각 기준 정체 반영 시간이 있으면 그걸로 (택시로 가기 구간 도착 시각이 현실적이게)
  if (mode === '차' && leg.duration_in_traffic && leg.duration_in_traffic.value) seconds = leg.duration_in_traffic.value;

  // 대중교통은 요청 시각부터 실제 도착까지 (첫 차 기다리는 시간 포함)
  if (leg.arrival_time && leg.arrival_time.value) {
    const arrMs = Number(leg.arrival_time.value) * 1000;
    const diff = Math.round((arrMs - when.getTime()) / 1000);
    if (diff > 0 && diff < 24 * 3600) seconds = diff;
  }
  const minutes = Math.ceil(seconds / 60);

  let summary;
  let transfers = '';
  if (mode === '대중교통') {
    const parts = [];
    let transitCount = 0;
    leg.steps.forEach(s => {
      if (s.travel_mode === 'TRANSIT' && s.transit_details) {
        transitCount++;
        const t = s.transit_details;
        const line = t.line || {};
        const name = line.short_name || line.name || '대중교통';
        parts.push(name + ' ' + t.departure_stop.name + '→' + t.arrival_stop.name + ' (' + t.num_stops + '정거장)');
      } else {
        const m = Math.round(s.duration.value / 60);
        if (m > 0) parts.push((s.travel_mode === 'WALKING' ? '도보 ' : '') + m + '분');
      }
    });
    summary = parts.join(' → ');
    transfers = Math.max(transitCount - 1, 0);
    if (transitCount === 0) summary = '도보만 (' + leg.distance.text + ')';
  } else {
    summary = mode + ' ' + leg.distance.text;
  }
  if (approx) summary = '[같은 요일 시간표 기준] ' + summary;

  // 요금: 구글이 알려주는 경우만 (1인, 엔화). 도보는 0
  let fare = '';
  if (route.fare && route.fare.value != null && (!route.fare.currency || route.fare.currency === 'JPY')) {
    fare = Math.round(Number(route.fare.value));
  } else if (mode === '도보' || (mode === '대중교통' && summary.indexOf('도보만') === 0)) {
    fare = 0;
  }

  return {
    minutes: minutes,
    summary: summary,
    transfers: transfers,
    polyline: route.overview_polyline ? route.overview_polyline.points : '',
    fare: fare,
    meters: leg.distance ? leg.distance.value : '',   // 택시 요금 어림용
    traffic: leg.duration_in_traffic ? Math.ceil(leg.duration_in_traffic.value / 60) : '',   // 차: 정체 반영 소요(분)
    steps: mode === '대중교통' ? stepsJson_(leg) : '',
  };
}

// 대중교통 단계: 도보 / 승차역·시각·노선·방면·정거장 수·하차역·시각 + 단계별 선 모양
// 셀 한 칸 5만 자 제한이라 너무 길면 선 모양은 빼고 저장 (웹앱은 전체 선으로 대신 그림)
// 같은 경로를 일본어로 한 번 더 받아서 탑승 단계마다 jline(노선)·jfrom(승차역)·jto(하차역)·jhead(방면)
//  한국어 결과와 탑승 시각 순서가 같은 후보를 고름 (없으면 탑승 수·정거장 수가 같은 후보)
//  못 찾으면 빈 값으로 채워서 다시 조회하지 않게 함
function enrichJa_(stepsJson, date, departMin, from, to) {
  let list;
  try { list = JSON.parse(stepsJson || '[]'); } catch (e) { return stepsJson; }
  const rides = list.filter(s => s.t === 'transit');
  if (!rides.length) return stepsJson;
  const hm = v => v ? Utilities.formatDate(new Date(Number(v) * 1000), CONFIG.TRIP_TZ, 'HH:mm') : '';
  const deps = rides.map(s => s.dep || '').join(',');
  const target = toDate_(date, departMin);
  let match = null;
  [target, proxyDate_(target)].some(when => {
    try {
      const out = Maps.newDirectionFinder().setOrigin(from.lat, from.lng).setDestination(to.lat, to.lng)
        .setMode(Maps.DirectionFinder.Mode.TRANSIT).setDepart(when).setAlternatives(true).setLanguage('ja').getDirections();
      Utilities.sleep(CONFIG.SLEEP_MS);
      if (!out || out.status !== 'OK' || !out.routes) return false;
      const cands = out.routes.map(r => r.legs[0].steps.filter(st => st.travel_mode === 'TRANSIT' && st.transit_details));
      match = cands.find(ts => ts.length === rides.length &&
          ts.map(st => hm(st.transit_details.departure_time && st.transit_details.departure_time.value)).join(',') === deps) ||
        cands.find(ts => ts.length === rides.length &&
          ts.every((st, i) => (st.transit_details.num_stops || 0) === (rides[i].stops || 0))) || null;
      return !!match;
    } catch (e) {
      rethrowQuota_(e);
      return false;
    }
  });
  rides.forEach((s, i) => {
    const t = match ? match[i].transit_details : null;
    const line = (t && t.line) || {};
    s.jline = t ? (line.short_name || line.name || '') : '';
    s.jfrom = t && t.departure_stop ? t.departure_stop.name : '';
    s.jto = t && t.arrival_stop ? t.arrival_stop.name : '';
    s.jhead = t ? (t.headsign || '') : '';
  });
  let json = JSON.stringify(list);
  if (json.length > 45000) json = JSON.stringify(list.map(x => Object.assign({}, x, { poly: '' })));
  return json;
}

function stepsJson_(leg) {
  const hm = v => v ? Utilities.formatDate(new Date(Number(v) * 1000), CONFIG.TRIP_TZ, 'HH:mm') : '';
  const ll = loc => loc && loc.lat != null ? [Math.round(loc.lat * 1e6) / 1e6, Math.round(loc.lng * 1e6) / 1e6] : null;
  const list = (leg.steps || []).map(s => {
    const min = Math.round(((s.duration && s.duration.value) || 0) / 60);
    const poly = s.polyline ? s.polyline.points : '';
    if (s.travel_mode === 'TRANSIT' && s.transit_details) {
      const t = s.transit_details;
      const line = t.line || {};
      return {
        t: 'transit',
        line: line.short_name || line.name || '대중교통',
        full: line.name || '',
        ag: (line.agencies && line.agencies[0] && line.agencies[0].name) || '',   // 운영 회사 (패스 판단용)
        color: line.color || '',
        vehicle: (line.vehicle && line.vehicle.name) || '',
        head: t.headsign || '',
        from: t.departure_stop ? t.departure_stop.name : '',
        fromLL: t.departure_stop ? ll(t.departure_stop.location) : null,
        dep: hm(t.departure_time && t.departure_time.value),
        to: t.arrival_stop ? t.arrival_stop.name : '',
        toLL: t.arrival_stop ? ll(t.arrival_stop.location) : null,
        arr: hm(t.arrival_time && t.arrival_time.value),
        stops: t.num_stops || 0,
        min: min,
        poly: poly,
      };
    }
    return { t: s.travel_mode === 'WALKING' ? 'walk' : 'other', min: min, m: (s.distance && s.distance.value) || 0, poly: poly };
  });
  let json = JSON.stringify(list);
  if (json.length > 45000) json = JSON.stringify(list.map(x => Object.assign({}, x, { poly: '' })));
  return json;
}

function loadRouteCache_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return {};
  const vals = sh.getRange(2, 1, last - 1, ROUTE_HEADERS.length).getValues();
  const disp = sh.getRange(2, 1, last - 1, ROUTE_HEADERS.length).getDisplayValues();
  const cache = {};
  vals.forEach((v, i) => {
    const key = v[R.KEY - 1];
    if (!key) return;
    cache[key] = {
      minutes: Number(v[R.MIN - 1]) || 0,
      summary: v[R.SUMMARY - 1],
      transfers: v[R.TRANSFER - 1],
      polyline: v[R.POLY - 1],
      fare: v[R.FARE - 1],
      calcAt: disp[i][R.CALC - 1],
      warn: String(v[R.WARN - 1] || ''),
      steps: String(v[R.STEPS - 1] || ''),
      walk: v[R.WALK - 1] === '' || v[R.WALK - 1] == null ? '' : v[R.WALK - 1],
      taxi: String(v[R.TAXI - 1] || ''),
      last: String(v[R.LAST - 1] || ''),
    };
  });
  return cache;
}

/* ── 실시간 다음 차량 조회 (웹앱 "다음 차량 보기": N분 뒤, N+M분 뒤 …) ── */

function pointExit_(p) {
  const via = Array.isArray(p.via) && p.via.length ? p.via[p.via.length - 1] : null;
  const vLat = via ? (Array.isArray(via) ? via[0] : via.lat) : null;
  const vLng = via ? (Array.isArray(via) ? via[1] : via.lng) : null;
  if (p.endLat != null && p.endLng != null) return { lat: p.endLat, lng: p.endLng };
  if (vLat != null && vLng != null) return { lat: vLat, lng: vLng };
  return { lat: p.lat, lng: p.lng };
}

// req: { date: 'YYYY-MM-DD', order: 도착 장소 순서, lat?: 내 위치, lng?: 내 위치 }
//  내 위치가 구간 주변(출발·도착 중 한 곳에서 구간 길이×1.35 또는 5km 안)이면 내 위치에서, 멀면(한국에서 미리 확인 등) 출발 장소에서 조회
function nextDepartures_(req) {
  const date = String((req && req.date) || '').trim();
  const order = Number(req && req.order);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !order) throw new Error('날짜·순서가 없음');

  let base = cacheGet_();
  if (!base) {
    base = buildMapBase_();
    cachePut_(base);
  }
  const dayPts = (base.points || []).filter(p => p.date === date);
  const idx = dayPts.findIndex(p => Number(p.order) === order);
  if (idx <= 0) throw new Error('구간을 못 찾음');
  const prev = dayPts[idx - 1];
  const dest = dayPts[idx];
  if (prev.lat == null || dest.lat == null) throw new Error('좌표가 없음');

  const defOrig = pointExit_(prev);
  const legDist = distanceM_(defOrig.lat, defOrig.lng, dest.lat, dest.lng);
  const gLat = req && req.lat != null && req.lat !== '' ? Number(req.lat) : NaN;
  const gLng = req && req.lng != null && req.lng !== '' ? Number(req.lng) : NaN;
  let useGps = false;
  if (isFinite(gLat) && isFinite(gLng)) {
    const dFrom = distanceM_(gLat, gLng, defOrig.lat, defOrig.lng);
    const dTo = distanceM_(gLat, gLng, dest.lat, dest.lng);
    if (Math.min(dFrom, dTo) <= Math.max(5000, legDist * 1.35) && dTo > 120) useGps = true;
  }
  const orig = useGps ? { lat: gLat, lng: gLng } : defOrig;

  const memo = String(prev.memo || '');
  const lineM = memo.match(/\[노선\s*:\s*([^\]]+)\]/);
  const viaM = memo.match(/\[경유역\s*:\s*([^\]]+)\]/);
  let clauses = lineM ? parseRouteRule_(lineM[1].trim()) : [];
  let targetPt = { lat: dest.lat, lng: dest.lng };
  let toVia = '';
  if (viaM) {
    const firstViaName = viaM[1].split(/\s*(?:→|->|,|，)\s*/).map(s => s.trim()).filter(Boolean)[0] || '';
    const vPt = firstViaName ? resolveViaStation_(firstViaName) : null;
    if (vPt && distanceM_(orig.lat, orig.lng, vPt.lat, vPt.lng) > 400) {
      targetPt = vPt;
      toVia = firstViaName;
      clauses = clauses.filter(c => c.neg);
    }
  }

  const nowMs = Date.now();
  let cursorMs = nowMs;
  const items = [];
  const seen = {};
  const hm = ms => Utilities.formatDate(new Date(ms), CONFIG.TRIP_TZ, 'HH:mm');

  for (let iter = 0; iter < 3 && items.length < 3; iter++) {
    if (iter > 0) Utilities.sleep(CONFIG.SLEEP_MS);
    let out;
    try {
      out = Maps.newDirectionFinder()
        .setOrigin(orig.lat, orig.lng)
        .setDestination(targetPt.lat, targetPt.lng)
        .setMode(Maps.DirectionFinder.Mode.TRANSIT)
        .setDepart(new Date(cursorMs))
        .setAlternatives(true)
        .setLanguage('ko')
        .getDirections();
    } catch (e) {
      rethrowQuota_(e);
      break;
    }
    if (!out || out.status !== 'OK' || !out.routes || !out.routes.length) break;
    const transitRoutes = out.routes.filter(r =>
      ((r.legs && r.legs[0] && r.legs[0].steps) || []).some(s => s.travel_mode === 'TRANSIT' && s.transit_details));
    if (!transitRoutes.length) break;

    const matched = clauses.length ? transitRoutes.filter(r => rawRouteMatchesRule_(r, clauses)) : transitRoutes;
    const pool = matched.length ? matched : transitRoutes;
    const batchLeaves = [];

    pool.forEach(r => {
      const leg = r.legs[0];
      const steps = leg.steps || [];
      const ri = steps.findIndex(s => s.travel_mode === 'TRANSIT' && s.transit_details && s.transit_details.departure_time);
      if (ri < 0) return;
      const td = steps[ri].transit_details;
      const depMs = Number(td.departure_time.value) * 1000;
      if (!isFinite(depMs) || depMs < nowMs - 60000) return;
      const walkSec = steps.slice(0, ri).reduce((s, st) => s + ((st.duration && st.duration.value) || 0), 0);
      const leaveMs = depMs - walkSec * 1000;
      batchLeaves.push(leaveMs);

      const rides = steps.filter(s => s.travel_mode === 'TRANSIT' && s.transit_details);
      const lastTd = rides[rides.length - 1].transit_details;
      const arrSec = (leg.arrival_time && leg.arrival_time.value) || (lastTd.arrival_time && lastTd.arrival_time.value) || 0;
      const arrMs = arrSec ? Number(arrSec) * 1000 : 0;
      const lineObj = td.line || {};
      const line = lineObj.short_name || lineObj.name || '대중교통';
      const station = td.departure_stop ? td.departure_stop.name : '';
      const dep = hm(depMs);
      const dedupeKey = [line, station, dep].join('|');
      if (seen[dedupeKey]) return;
      seen[dedupeKey] = true;
      items.push({
        depMs: depMs,
        arrMs: arrMs,
        dep: dep,
        arr: arrMs ? hm(arrMs) : '',
        walkMin: Math.round(walkSec / 60),
        line: line,
        full: lineObj.name || '',
        color: lineObj.color || '',
        vehicle: (lineObj.vehicle && lineObj.vehicle.name) || '',
        head: td.headsign || '',
        station: station,
        toStation: td.arrival_stop ? td.arrival_stop.name : '',
        transfers: Math.max(rides.length - 1, 0),
      });
    });

    if (!batchLeaves.length) break;
    const earliestLeave = Math.min.apply(null, batchLeaves);
    cursorMs = Math.max(cursorMs + 60000, earliestLeave + 60000);
  }

  items.sort((a, b) => a.depMs - b.depMs);
  return {
    at: nowMs,
    origin: useGps ? 'gps' : 'plan',
    fromName: useGps ? '내 위치' : prev.place,
    toVia: toVia,
    items: items.slice(0, 4),
  };
}