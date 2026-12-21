/* ───────────────────────── 실제 지출 예산 반영 (예산 시트 요약표 옆 칸) ───────────────────────── */
/* SpendSummary.gs  */
// 규칙은 웹앱 lib/trip.js dayBudget과 같음 (tests/gas/parity.test.mjs가 확인)
//  - 그날 장소를 예산 번호(없으면 "날짜#순서")로 묶은 단위마다, 기록이 있으면 실제가 계획을 대신함
//  - 계획 없던 장소의 지출과 기타 지출("날짜#기타")은 그대로 더함

const SPEND_ETC_ = '기타';

// 일정 행 하나의 1인당 계획(엔). 예산 연결이 있으면 예산 1인당(엔 예산 그대로, 원 예산은 환율로), 없으면 일정 금액
function planYenOf_(row, budget, rate) {
  const b = row.budgetId ? budget[row.budgetId] : null;
  if (b) return b.cur === CUR_YEN ? Number(b.per) : Number(b.per) / rate;
  return row.amount == null || row.amount === '' || isNaN(Number(row.amount)) ? null : Number(row.amount);
}

// rows: [{ date, order, budgetId, amount }] / budget: { id: { per, cur } } / spend: { 키: { amount } }
// → { planByKey: { 키: 계획 엔 | 0 | null }, byDate: { 날짜: { actual, delta } } }
function spendBreakdown_(rows, budget, spend, rate) {
  const units = {};   // 날짜|단위 → { yen, keys: [기록 키], actual }
  const sorted = rows.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
  sorted.forEach(r => {
    const key = r.date + '#' + r.order;
    const id = r.date + '|' + (r.budgetId || key);
    if (!units[id]) {
      const y = planYenOf_(r, budget, rate);
      units[id] = { date: r.date, yen: y, keys: [], actual: 0 };
    }
    const sp = spend[key];
    if (sp) { units[id].keys.push(key); units[id].actual += Number(sp.amount) || 0; }
  });
  const planByKey = {};
  const byDate = {};
  const add = (date, actual, delta) => {
    if (!byDate[date]) byDate[date] = { actual: 0, delta: 0 };
    byDate[date].actual += actual;
    byDate[date].delta += delta;
  };
  Object.keys(units).forEach(id => {
    const u = units[id];
    if (!u.keys.length) return;
    u.keys.forEach((k, i) => { planByKey[k] = u.yen == null ? null : i === 0 ? u.yen : 0; });
    add(u.date, u.actual, u.actual - (u.yen || 0));
  });
  Object.keys(spend).forEach(k => {
    const parts = String(k).split('#');
    if (parts.length !== 2 || parts[1] !== SPEND_ETC_) return;
    const amt = Number(spend[k].amount) || 0;
    planByKey[k] = 0;
    add(parts[0], amt, amt);
  });
  return { planByKey: planByKey, byDate: byDate };
}

// 요약표 날짜 칸 글("12/25 (금)") → 여행 날짜. 여행 전·합계·빈칸은 null
function summaryLabelDate_(label, dates) {
  const m = String(label || '').trim().match(/^(\d{1,2})\/(\d{1,2})/);
  if (!m) return null;
  const mm = Number(m[1]), dd = Number(m[2]);
  return dates.find(d => Number(d.slice(5, 7)) === mm && Number(d.slice(8, 10)) === dd) || null;
}

// 예산 시트 P1부터 쓸 값. labels = J1부터 요약표 날짜 칸 보이는 값 (labels[0]은 머리글 자리)
//  실제 반영 합계는 요약표 합계(M열) + 계획 대비 수식이라, 예산 시트를 고쳐도 바로 맞음
function summaryRows_(labels, byDate, dates, rate) {
  const won = yen => Math.round(yen * rate);
  let allActual = 0, allDelta = 0;
  Object.keys(byDate).forEach(d => { allActual += byDate[d].actual; allDelta += won(byDate[d].delta); });
  return labels.map((label, i) => {
    if (i === 0) return ['실제 지출 (엔)', '실제 반영 합계 (원화 환산)', '계획 대비 (원화 환산)'];
    const r = i + 1;
    const f = '=M' + r + '+R' + r;
    const text = String(label || '').trim();
    if (!text) return ['', '', ''];
    if (text === '합계') return [allActual, f, allDelta];
    const d = summaryLabelDate_(text, dates);
    const x = d && byDate[d];
    return x ? [x.actual, f, won(x.delta)] : [0, f, 0];
  });
}

/* ── 시트 읽고 쓰기 ── */

// 지출 시트 "계획 1인(¥)" 칸과 예산 시트 요약표 옆(P~R) 칸을 지금 일정·예산·지출로 다시 채움
//  부르는 곳: setSpend, runCalc_ (웹앱 일정 조정 포함), onEdit (지출·예산 시트, 일정 금액·예산 번호·일자·순서)
function refreshSpendSummary_(ss) {
  const plan = ss.getSheetByName(CONFIG.PLAN_SHEET);
  const budgetSh = ss.getSheetByName(CONFIG.BUDGET_SHEET);
  if (!plan) return;
  const sh = spendSheet_();
  ensureColumns_(sh, SPEND_HEADERS.length);
  const head = sh.getRange(1, X.PLAN);
  if (String(head.getValue()) !== SPEND_HEADERS[X.PLAN - 1]) {
    head.setValue(SPEND_HEADERS[X.PLAN - 1]).setFontWeight('bold').setFontColor('#ffffff').setBackground(CONFIG.COLOR_HEADER_AUTO);
  }

  const rate = getRate_(ss);
  const rows = readPlanRows_(plan, ss.getSpreadsheetTimeZone());
  const budget = {};
  if (budgetSh) readBudget_(budgetSh).forEach(b => { if (b.id) budget[b.id] = { per: Number(b.per) || 0, cur: b.cur }; });
  const spend = readSpend_();
  const br = spendBreakdown_(rows, budget, spend, rate);

  const last = sh.getLastRow();
  if (last >= 2) {
    const keys = sh.getRange(2, X.KEY, last - 1, 1).getValues();
    sh.getRange(2, X.PLAN, last - 1, 1).setNumberFormat(CONFIG.YEN_FORMAT)
      .setValues(keys.map(k => { const v = br.planByKey[String(k[0]).trim()]; return [v == null ? '' : Math.round(v)]; }));
  }

  if (!budgetSh) return;
  const bLast = budgetSh.getLastRow();
  if (bLast < 1) return;
  ensureColumns_(budgetSh, BUDGET_SUMMARY.OUT + 2);
  const labels = budgetSh.getRange(1, BUDGET_SUMMARY.LABEL, bLast, 1).getDisplayValues().map(r => r[0]);
  const dates = rows.map(r => r.date).filter((d, i, a) => a.indexOf(d) === i);
  const out = summaryRows_(labels, br.byDate, dates, rate);
  const rg = budgetSh.getRange(1, BUDGET_SUMMARY.OUT, out.length, 3);
  rg.setValues(out);
  budgetSh.getRange(1, BUDGET_SUMMARY.OUT, 1, 3).setFontWeight('bold');
  if (out.length > 1) {
    budgetSh.getRange(2, BUDGET_SUMMARY.OUT, out.length - 1, 1).setNumberFormat(CONFIG.YEN_FORMAT);
    budgetSh.getRange(2, BUDGET_SUMMARY.OUT + 1, out.length - 1, 2).setNumberFormat(CONFIG.CURRENCY_FORMAT);
  }
}

// 실패해도 부른 쪽(지출 저장·시트 편집)은 계속되게
function refreshSpendSummarySafe_(ss) {
  try { refreshSpendSummary_(ss); } catch (e) { Logger.log('실제 지출 반영 칸 실패: ' + (e.message || e)); }
}
