# 실제 지출 예산 반영 · 앱에서 장소 추가/순서 변경 구현 계획

> **에이전트 작업자용:** 반드시 superpowers:subagent-driven-development 또는 superpowers:executing-plans로 과제 단위로 구현. 단계는 체크박스(`- [ ]`)로 추적.

**목표:** 장소별 실제 지출을 예산(앱·예산 시트)에 반영하고, 앱에서 장소 추가·위로·아래로·다른 날로를 하면 번호를 다시 매기고 기록(지출·도장·도착)을 새 번호로 옮긴다.

**구조:** 계산 규칙은 순수 함수로 두 군데(앱 `web/v2/src/lib`, Apps Script 새 파일)에 같은 규칙으로 두고, 같은 예시로 두 쪽 결과가 같은지 시험한다. 순서 변경은 지금 있는 `editPlan`에 op `add`·`move`·`remove`를 더하고(프록시 함수 표는 그대로), 서버가 그날 번호를 1..n으로 다시 매기고 "옛 키 → 새 키" 표로 기록을 옮긴 뒤 `runCalc_(false, {quick:true})`로 경로를 다시 계산한다.

**기술:** Apps Script(V8, clasp), Node 22 프록시(`api/`), Preact + Vite(`web/v2`), 시험은 `node --test`.

**설계 문서:** `docs/superpowers/specs/2026-12-21-spend-budget-reorder-design.md` (구현자는 이 계획과 함께 읽을 것)

## 전체 제약

- 화면 글·알림 글은 전부 한국어
- 기록 키 형식은 그대로 `날짜#순서`. 기타 지출 키는 `날짜#기타`. 건너뛴 장소 기록은 `날짜#순서#건너뜀`으로 옮겨 둠
- 반영 금액 = 지출 기록 있으면 실제, 없으면 계획. 계획 없던 지출은 더함. 같은 예산 번호는 계획을 한 번만 셈
- 일정 시트 금액, 예산 항목 줄(A~I), 예산 시트 J1 수식은 건드리지 않음
- 추가·이동 규칙: 그날 첫 장소는 못 옮기고 그 위로 못 넣음. 오늘(일본 시각) 이전 날짜는 추가·이동 안 됨. 수정 권한(`canEdit`) 있는 사람만
- 새 장소 위치 찾기는 `coordFromLink_`, `resolveCoord_`(지오코더)만. 새 유료 API 없음
- 실제 시트에 시험 행·시험 기록을 남기지 않음
- 배포 순서: Apps Script → 프록시 → 웹. Apps Script는 사용자가 `clasp push` 후 새 버전 배포
- 처음 한 번: `cd web/v2 && npm ci`, `cd api && npm ci` (이 컨테이너엔 `node_modules` 없음)
- Apps Script 순수 함수 시험: 저장소 루트에서 `node --test tests/gas/`. `.claspignore`가 `**/*.mjs`를 빼므로 시험 파일은 `.mjs`

## 검토 초점

시험이 직접 안 건드리지만 실제로 사람을 물 가능성이 큰 다섯 가지. 각 줄의 시험은 맡은 과제에 넣었음.

1. 건너뛴 장소 때문에 번호에 빈칸이 있는 날(예: 1, 2, 4)에 끼워 넣기: 건너뛴 장소의 기록이 새 장소로 가면 안 됨 → 과제 5 `layoutInsert_` 빈칸 시험, 과제 6 건너뛰기 때 기록을 `#건너뜀` 키로 옮김
2. 지출이 적힌 장소를 다른 날로 옮김: 지출이 따라가고 앱·시트 모두 새 날짜 합계에 들어가야 함 → 과제 5 날짜 넘는 이동 시험, 과제 3 날짜별 합계 시험
3. 구글 지도 "공유 → 복사" 글의 여러 모양(이름+링크, 링크만, 이름+주소+링크, 한 줄에 이름과 링크, 이름만) → 과제 5 `parsePlaceInput_` 시험
4. 기타 지출 키 `날짜#기타`: 기록 옮기기가 건드리면 안 되고, 하루 합계에는 들어가야 함 → 과제 5 `remapObject_` 시험, 과제 1 `dayBudget` 시험
5. 오프라인으로 안 보낸 기록이 있을 때 순서 변경: 옛 번호로 나중에 도착해서 엉뚱한 장소에 붙음 → 과제 8 `pendingBlocks` 시험, 과제 9에서 먼저 보내고 남으면 멈춤

---

### Task 1: 앱 반영 금액 계산 (`dayBudget`)

**파일:**
- 수정: `web/v2/src/lib/trip.js` (`daySpend` 옆)
- 수정: `web/v2/src/lib/passport.js` (`moneySummary`)
- 시험: `web/v2/src/lib/dayBudget.test.js` (새 파일)

**인터페이스:**
- 만드는 것:
  - `export const ETC = '기타'`
  - `export const etcKey = date => date + '#' + ETC`
  - `export const etcPoint = date => ({ date, order: ETC, place: '기타', placeKey: '' })`
  - `export function dayBudget(v, date)` → `{ planYen, planWon, actualYen, deltaYen, effYen, effWon, paidWon, leftWon, has }`
  - `moneySummary(v)`의 각 날짜에 `eff`(엔, `dayBudget(...).effYen`), 합계에도 `eff`. `spent`·`n`에 기타 지출 포함

규칙 (예산 단위 = 그날 장소를 `p.budgetId || vk(p)`로 묶은 것. 단위의 첫 장소가 계획을 정함):
- 단위 계획(원) = `daySpend`와 같은 식 (`per`, 없으면 `yen × rate`, 없으면 0). 단위 계획(엔) = `planPerYen(첫 장소, v.rate)`, 없으면 0
- 단위 실제 = 단위 안 장소들의 `v.spend[vk(q)].amount` 합. 하나라도 있으면 기록된 단위
- 기타 지출(`v.spend[etcKey(date)]`)은 계획 0인 기록된 단위 하나로 봄
- `deltaYen` = Σ 기록된 단위(실제 − 단위 계획 엔). `effYen = planYen + deltaYen`. `effWon = round(planWon + deltaYen × rate)` (rate 없으면 `planWon`)
- `paidWon` = Σ 기록 안 된 단위 중 `paid`인 단위 계획(원) + Σ 기록된 단위(단위 계획 원 + (실제 − 단위 계획 엔) × rate). 반올림. `leftWon = effWon − paidWon`

- [ ] **1단계: 실패하는 시험 쓰기**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView, dayBudget, etcKey, etcPoint, vk } from './trip.js';
import { moneySummary } from './passport.js';

const D = '2026-12-30';
const raw = spend => ({
  dates: [D], rate: 10, weather: {}, walk: {}, places: [], overnight: [], segments: [],
  users: [], visitedBy: {}, arrivedBy: {},
  points: [
    { date: D, order: 1, place: '숙소', per: null, fare: null },
    { date: D, order: 2, place: '센소지', per: 6000, paid: true, fare: null },
    { date: D, order: 3, place: '점심', per: 10000, paid: false, fare: null },
  ],
  spend,
});

test('dayBudget: 기록 없으면 계획 그대로', () => {
  const b = dayBudget(buildView(raw({}), null), D);
  assert.deepEqual(b, { planYen: 1600, planWon: 16000, actualYen: 0, deltaYen: 0, effYen: 1600, effWon: 16000, paidWon: 6000, leftWon: 10000, has: false });
});

test('dayBudget: 덜 쓴 실제가 계획을 대신하고, 기타 지출은 더하고, 기록한 곳은 결제함', () => {
  const b = dayBudget(buildView(raw({ [D + '#3']: { amount: 300 }, [etcKey(D)]: { amount: 50 } }), null), D);
  assert.deepEqual(b, { planYen: 1600, planWon: 16000, actualYen: 350, deltaYen: -650, effYen: 950, effWon: 9500, paidWon: 9500, leftWon: 0, has: true });
});

test('dayBudget: 계획 없던 장소의 지출은 그대로 더함', () => {
  const b = dayBudget(buildView(raw({ [D + '#1']: { amount: 200 } }), null), D);
  assert.equal(b.deltaYen, 200);
  assert.equal(b.effWon, 18000);
});

test('dayBudget: 같은 예산 번호는 계획 한 번, 기록 하나면 그 계획을 실제 합으로 바꿈', () => {
  const r = raw({ [D + '#2']: { amount: 100 } });
  r.points[1].budgetId = 'B1'; r.points[2].budgetId = 'B1'; r.points[2].per = 6000;
  const b = dayBudget(buildView(r, null), D);
  assert.equal(b.planYen, 600);
  assert.equal(b.deltaYen, -500);
});

test('etcPoint: 키가 etcKey와 같음', () => {
  assert.equal(vk(etcPoint(D)), etcKey(D));
});

test('moneySummary: eff와 기타 지출 포함', () => {
  const m = moneySummary(buildView(raw({ [D + '#3']: { amount: 300 }, [etcKey(D)]: { amount: 50 } }), null));
  assert.equal(m.days[0].eff, 950);
  assert.equal(m.eff, 950);
  assert.equal(m.spent, 350);
  assert.equal(m.n, 2);
});
```

- [ ] **2단계: 실패 확인**

실행: `cd web/v2 && node --test src/lib/dayBudget.test.js`
기대: FAIL (`dayBudget`·`etcKey` 없음)

- [ ] **3단계: `trip.js`에 `ETC`·`etcKey`·`etcPoint`·`dayBudget` 구현, `passport.js` `moneySummary`가 `dayBudget`으로 `spent`·`plan`·`eff`·`n`을 셈** (`fare`는 그대로 `dayFare`)

- [ ] **4단계: 전체 시험 통과 확인**

실행: `cd web/v2 && npm test`
기대: 전부 PASS (기존 `daySpend`·`dayActual`·`moneySummary`·`spendStats` 시험 포함)

- [ ] **5단계: 커밋**

```bash
git add web/v2/src/lib/trip.js web/v2/src/lib/passport.js web/v2/src/lib/dayBudget.test.js
git commit -m "앱: 실제 지출 반영 예산 계산 dayBudget"
```

---

### Task 2: 앱 화면에 반영 금액 보이기 (1번)

**파일:**
- 수정: `web/v2/src/ui/Timeline.jsx` (장소 카드 지출 버튼, 170행대)
- 수정: `web/v2/src/screens/Plan.jsx` (`DayTicket`, 103행)
- 수정: `web/v2/src/ui/Dialogs.jsx` (`Dialogs` 분기, `SpendSheet` 제목)
- 수정: `web/v2/src/screens/Records.jsx` (`Money`, 297행)

**인터페이스:**
- 쓰는 것: 과제 1의 `dayBudget`, `etcKey`, `etcPoint`, `ETC`, `moneySummary().eff`·`days[].eff`

- [ ] **1단계: 장소 카드 지출 버튼** — 기록 있고 `planPerYen(p, v.rate)`가 있으면 글을 `지출 ¥3,000 · 계획 ¥5,000`. 실제가 계획보다 크면 지금 쓰는 주의 색 클래스(`note-late`)를 금액에 붙임. `aria-label`도 같은 내용

- [ ] **2단계: `DayTicket`을 `dayBudget`으로**
  - 숫자: `1인당`(기록 있으면 `1인당 (실제 반영)`) = `money(effWon)`, `결제함` = `paidWon`, `남은 결제` = `leftWon`, `실제 지출` = `YEN(actualYen)` (`deltaYen > 0`이면 `due`)
  - 메모: 기존 `dayActual` 문장("계획 ¥ 대비 … 남음/초과")을 빼고, 기록 있으면 `원래 계획 ₩X 대비 +₩Y` 또는 `−₩Y` (X = `planWon`, Y = |`effWon − planWon`|, `WON` 형식)
  - `canRecord()`면 승차권 안에 버튼 `기타 지출`(기록 있으면 `기타 지출 ¥X`) → `openDialog({ kind: 'spend', key: etcKey(date) })`. 버튼이 있으면 숫자가 없어도 승차권을 그림

- [ ] **3단계: 입력 창이 기타 지출 키를 받음** — `Dialogs`에서 `d.key`가 `'#' + ETC`로 끝나면 `etcPoint(날짜)`를 `p`로 씀. `SpendSheet` 제목은 기타면 `기타 지출 (12/30)` 모양(`MM/DD`에서 앞 0 뺌), 아니면 지금처럼. 계획 줄은 `planPerYen`이 null이라 자연히 안 보임

- [ ] **4단계: 기록 탭 `Money`** — `m.n > 0`이면 요약 목록에 `예상 최종 (실제 반영)` = `YEN(m.eff + m.fare)`. 날짜별 막대의 예산 눈금과 최대값 계산은 `d.plan` 대신 `d.eff`

- [ ] **5단계: 시험·빌드 확인**

실행: `cd web/v2 && npm test && npm run build`
기대: 시험 전부 PASS, 빌드 오류 없음

- [ ] **6단계: 커밋**

```bash
git add web/v2/src/ui/Timeline.jsx web/v2/src/screens/Plan.jsx web/v2/src/ui/Dialogs.jsx web/v2/src/screens/Records.jsx
git commit -m "앱: 장소 카드·승차권·기록 탭에 실제 반영 예산, 기타 지출"
```

---

### Task 3: Apps Script 시험 틀 + 지출 요약 순수 함수

**파일:**
- 만들기: `tests/gas/harness.mjs`
- 만들기: `SpendSummary.js` (루트, Apps Script 파일)
- 시험: `tests/gas/spend-summary.test.mjs`, `tests/gas/parity.test.mjs`

**인터페이스:**
- 만드는 것:
  - `tests/gas/harness.mjs`: `export function loadGas(files)` → vm 컨텍스트. `Maps = { DirectionFinder: { Mode: {} } }` 정도만 넣고 `Config.js`와 주어진 파일을 차례로 실행. 시험은 `ctx.함수이름(...)`으로 부름 (최상위 `function` 선언만 바깥에서 보임)
  - `planYenOf_(row, budget, rate)` → number | null. `budget[row.budgetId]`가 있으면 `cur === CUR_YEN ? per : per / rate`, 없으면 `row.amount` (null이면 null). 앱 `planPerYen`과 같은 규칙
  - `spendBreakdown_(rows, budget, spend, rate)` → `{ planByKey: { [key]: number|null }, byDate: { [date]: { actual, delta } } }`
    - `rows`: `readPlanRows_` 모양 `[{ date, order, budgetId, amount }]`. `budget`: `{ [id]: { per, cur } }`. `spend`: `{ [key]: { amount } }`
    - 단위·델타 규칙은 과제 1과 같음. `날짜#기타`는 계획 0으로 델타에 들어감
    - `planByKey`: 기록된 키마다 그 단위 계획(엔). 같은 단위에 기록이 여럿이면 순서가 가장 앞선 키에만 계획, 나머지는 0. 계획 없으면 null. 기타는 0
  - `summaryLabelDate_(label, dates)` → `'YYYY-MM-DD'` | null. `'12/25 (금)'` → 그 월/일인 날짜. `'여행 전'`·`'합계'`·빈칸 → null
  - `summaryRows_(labels, byDate, dates, rate)` → 2차원 배열 (예산 시트 P1부터 그대로 씀)
    - `labels[0]`은 머리글 자리 → `['실제 지출 (엔)', '실제 반영 합계 (원화 환산)', '계획 대비 (원화 환산)']`
    - 날짜 행(r = 인덱스 + 1): `[실제, '=M{r}+R{r}', round(델타 × rate)]`. `'여행 전'`: `[0, '=M{r}+R{r}', 0]`. `'합계'`: `[Σ모든 날짜 실제, '=M{r}+R{r}', Σ모든 날짜 round(델타 × rate)]`. 빈칸: `['', '', '']`

- [ ] **1단계: 실패하는 시험 쓰기** (`tests/gas/spend-summary.test.mjs`)

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './harness.mjs';

const g = loadGas(['SpendSummary.js']);
const D = '2026-12-30';
const rows = [
  { date: D, order: 1, budgetId: '', amount: null },
  { date: D, order: 2, budgetId: 'B2', amount: 600 },
  { date: D, order: 3, budgetId: 'B3', amount: 1000 },
];
const budget = { B2: { per: 6000, cur: '₩' }, B3: { per: 1000, cur: '¥' } };

test('planYenOf_: 엔 예산, 원 예산, 금액만, 없음', () => {
  assert.equal(g.planYenOf_(rows[2], budget, 10), 1000);
  assert.equal(g.planYenOf_(rows[1], budget, 10), 600);
  assert.equal(g.planYenOf_({ budgetId: '', amount: 700 }, budget, 10), 700);
  assert.equal(g.planYenOf_(rows[0], budget, 10), null);
});

test('spendBreakdown_: 덜 쓴 실제·기타·계획 없던 지출', () => {
  const r = g.spendBreakdown_(rows, budget, { [D + '#3']: { amount: 300 }, [D + '#기타']: { amount: 50 }, [D + '#1']: { amount: 200 } }, 10);
  assert.deepEqual(JSON.parse(JSON.stringify(r.byDate)), { [D]: { actual: 550, delta: -450 } });
  assert.equal(r.planByKey[D + '#3'], 1000);
  assert.equal(r.planByKey[D + '#기타'], 0);
  assert.equal(r.planByKey[D + '#1'], null);
});

test('spendBreakdown_: 같은 예산 번호 기록 둘이면 앞 키에만 계획', () => {
  const rs = [{ date: D, order: 2, budgetId: 'B1', amount: 600 }, { date: D, order: 3, budgetId: 'B1', amount: 600 }];
  const r = g.spendBreakdown_(rs, { B1: { per: 600, cur: '¥' } }, { [D + '#2']: { amount: 100 }, [D + '#3']: { amount: 200 } }, 10);
  assert.equal(r.planByKey[D + '#2'], 600);
  assert.equal(r.planByKey[D + '#3'], 0);
  assert.equal(r.byDate[D].delta, -300);
});

test('summaryLabelDate_', () => {
  const dates = ['2026-12-25', '2026-12-31', '2027-01-01'];
  assert.equal(g.summaryLabelDate_('12/25 (금)', dates), '2026-12-25');
  assert.equal(g.summaryLabelDate_('1/1 (금)', dates), '2027-01-01');
  assert.equal(g.summaryLabelDate_('여행 전', dates), null);
  assert.equal(g.summaryLabelDate_('합계', dates), null);
});

test('summaryRows_: 머리글·날짜·여행 전·합계·빈칸', () => {
  const out = g.summaryRows_(['날짜', '여행 전', '12/30 (수)', '합계', ''], { [D]: { actual: 550, delta: -450 } }, [D], 10);
  assert.deepEqual(JSON.parse(JSON.stringify(out)), [
    ['실제 지출 (엔)', '실제 반영 합계 (원화 환산)', '계획 대비 (원화 환산)'],
    [0, '=M2+R2', 0],
    [550, '=M3+R3', -4500],
    [550, '=M4+R4', -4500],
    ['', '', ''],
  ]);
});
```

- [ ] **2단계: 실패 확인**

실행: `node --test tests/gas/`
기대: FAIL (`SpendSummary.js` 없음)

- [ ] **3단계: `harness.mjs`와 `SpendSummary.js` 순수 함수 구현** (이 과제에선 시트를 읽고 쓰는 함수 없음)

- [ ] **4단계: 앱·시트 규칙이 같은지 시험** (`tests/gas/parity.test.mjs`)

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './harness.mjs';
import { buildView, dayBudget } from '../../web/v2/src/lib/trip.js';

test('같은 예시면 앱 dayBudget과 시트 spendBreakdown_의 실제·델타(엔)가 같음', () => {
  const g = loadGas(['SpendSummary.js']);
  const D = '2026-12-30', rate = 8.51;
  const spend = { [D + '#2']: { amount: 300 }, [D + '#4']: { amount: 900 }, [D + '#기타']: { amount: 120 } };
  // 시트 쪽 행·예산과 앱 쪽 점(per·perCur·perOrig·yen)을 같은 값으로 만듦: 엔 예산, 원 예산, 금액만, 계획 없음
  const sheetRows = [
    { date: D, order: 1, budgetId: '', amount: null },
    { date: D, order: 2, budgetId: 'B1', amount: 500 },
    { date: D, order: 3, budgetId: 'B2', amount: 1000 },
    { date: D, order: 4, budgetId: '', amount: 700 },
  ];
  const budget = { B1: { per: 500, cur: '¥' }, B2: { per: 8510, cur: '₩' } };
  const points = [
    { date: D, order: 1, place: 'a' },
    { date: D, order: 2, place: 'b', budgetId: 'B1', yen: 500, per: 500 * rate, perCur: '¥', perOrig: 500 },
    { date: D, order: 3, place: 'c', budgetId: 'B2', yen: 1000, per: 8510, perCur: '₩', perOrig: 8510 },
    { date: D, order: 4, place: 'd', yen: 700 },
  ];
  const v = buildView({ dates: [D], rate, weather: {}, walk: {}, places: [], overnight: [], segments: [], users: [], visitedBy: {}, arrivedBy: {}, points, spend }, null);
  const app = dayBudget(v, D);
  const sheet = g.spendBreakdown_(sheetRows, budget, spend, rate).byDate[D];
  assert.equal(sheet.actual, app.actualYen);
  assert.equal(sheet.delta, app.deltaYen);
});
```

실행: `node --test tests/gas/` (과제 1이 먼저 끝나 있어야 함. `web/v2`의 `npm ci` 필요할 수 있음)
기대: 전부 PASS

- [ ] **5단계: 커밋**

```bash
git add tests/gas/harness.mjs tests/gas/spend-summary.test.mjs tests/gas/parity.test.mjs SpendSummary.js
git commit -m "Apps Script: 지출 요약 순수 함수와 시험 틀, 앱과 같은 규칙인지 시험"
```

---

### Task 4: 지출 시트 계획 칸 + 예산 시트 P~R 채우기

**파일:**
- 수정: `Config.js` (`X`, `SPEND_HEADERS`)
- 수정: `SpendSummary.js` (시트 읽고 쓰는 함수 추가)
- 수정: `Records.js` (`buildSpendSheet_` 열 너비, `setSpend` 끝)
- 수정: `Routes.js` (`runCalc_` 끝)
- 수정: `Budget.js` (`onEdit`)

**인터페이스:**
- 쓰는 것: 과제 3의 `spendBreakdown_`, `summaryRows_`
- 만드는 것:
  - `X.PLAN = 8`, `SPEND_HEADERS`에 `'계획 1인(¥)'` 추가
  - `const BUDGET_SUMMARY = { LABEL: 10, OUT: 16 }` (`Config.js`, J열 = 요약표 날짜, P열 = 새 칸 시작)
  - `refreshSpendSummary_(ss)` → void

`refreshSpendSummary_(ss)` 순서:
1. 지출 시트 `ensureColumns_(sh, SPEND_HEADERS.length)`, H1 머리글이 없으면 씀
2. `readPlanRows_`(일자 있는 행), `readBudget_` → `{ [id]: { per, cur } }`, `readSpend_()`, `getRate_(ss)`
3. `spendBreakdown_` 결과로 지출 시트 H2:H(마지막) = `planByKey[키]` (null이면 빈칸)
4. 예산 시트 J1:J(마지막 데이터 행) 보이는 값 → `summaryRows_` → P1부터 씀. 예전에 더 길게 써 둔 아래 칸은 지움. 숫자 서식: P 엔(`CONFIG.YEN_FORMAT`), Q·R 원화(예산 시트 원화 서식과 같게)

부르는 곳:
- `setSpend`: 잠금 안에서 쓰기 끝난 뒤
- `runCalc_`: 끝 (교통비 예산 맞춘 뒤). `editPlan`의 모든 op가 여기서 함께 처리됨
- `onEdit`: 시트가 지출·예산이면 항상, 일정이면 금액·예산 번호 열을 고쳤을 때. `try/catch`로 감싸서 실패해도 다른 처리를 막지 않음

- [ ] **1단계: 위 내용 구현**

- [ ] **2단계: 문법·시험 확인**

실행: `node --check Config.js && node --check SpendSummary.js && node --check Records.js && node --check Routes.js && node --check Budget.js && node --test tests/gas/`
기대: 문법 오류 없음, 시험 PASS

- [ ] **3단계: 커밋**

```bash
git add Config.js SpendSummary.js Records.js Routes.js Budget.js
git commit -m "Apps Script: 지출 시트 계획 칸, 예산 시트 요약표 옆 실제 반영 칸"
```

---

### Task 5: 순서 변경 순수 함수 (번호 다시 매기기·키 옮기기·장소 글 풀기)

**파일:**
- 만들기: `Reorder.js` (루트, Apps Script 파일. 이 과제에선 순수 함수만)
- 시험: `tests/gas/reorder.test.mjs`

**인터페이스:**
- 만드는 것 (목록 원소는 `{ id, order }`, `id`는 시트 행 번호나 `'new'` 같은 아무 고유 값):
  - `parseKey_(key)` → `{ date, order }` (`order`는 숫자)
  - `parkKey_(key)` → `key + '#건너뜀'`
  - `layoutInsert_(list, afterOrder, item)` → 1..n으로 다시 매긴 새 목록. `afterOrder`가 목록에 없으면 throw `'끼워 넣을 자리를 못 찾음'`
  - `layoutMove_(fromList, toList, id, afterOrder)` → `{ from, to }` 각각 1..n. 같은 날이면 `toList`에 `fromList`와 같은 배열을 넘기고 `from`과 `to`가 같은 목록. `afterOrder` null = 맨 끝. `id`가 `fromList` 첫 원소면 throw `'그날 첫 장소는 못 옮김'`
  - `layoutRemove_(list, id)` → 그 원소 뺀 1..n
  - `keyRemap_(before, after)` → `{ [옛키]: 새키 | null }`. 원소는 `{ id, date, order }`. 키가 바뀐 것만. `after`에 없는 `id`는 null
  - `remapObject_(obj, remap)` → 새 객체. 옛 키들을 먼저 다 빼고 새 키에 넣어서 서로 덮어쓰지 않음. null은 지움. 표에 없는 키는 그대로
  - `parsePlaceInput_(text)` → `{ url, name }`. `url` = 첫 구글 지도 주소(`maps.app.goo.gl`, `goo.gl`, `g.co`, `google.<도메인>/maps`), 없으면 `''`. `name` = 주소를 뺀 첫 비지 않은 줄(앞뒤 공백·끝의 `·` 정리), 없으면 `''`

- [ ] **1단계: 실패하는 시험 쓰기**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './harness.mjs';

const g = loadGas(['Reorder.js']);
const J = x => JSON.parse(JSON.stringify(x));
const L = (...orders) => orders.map(o => ({ id: 'r' + o, order: o }));

test('layoutInsert_: 뒤 번호만 하나씩 밀림', () => {
  assert.deepEqual(J(g.layoutInsert_(L(1, 2, 3), 1, { id: 'new' })).map(x => x.id + ':' + x.order), ['r1:1', 'new:2', 'r2:3', 'r3:4']);
});

test('layoutInsert_: 건너뛴 빈칸(1,2,4)이 있어도 앞쪽 번호는 그대로', () => {
  assert.deepEqual(J(g.layoutInsert_(L(1, 2, 4), 2, { id: 'new' })).map(x => x.id + ':' + x.order), ['r1:1', 'r2:2', 'new:3', 'r4:4']);
});

test('layoutInsert_: 없는 자리면 오류', () => {
  assert.throws(() => g.layoutInsert_(L(1, 2), 9, { id: 'new' }), /끼워 넣을 자리를 못 찾음/);
});

test('layoutMove_: 같은 날 아래로, 첫 장소는 못 옮김', () => {
  const day = L(1, 2, 3, 4);
  const r = J(g.layoutMove_(day, day, 'r2', 3));
  assert.deepEqual(r.to.map(x => x.id + ':' + x.order), ['r1:1', 'r3:2', 'r2:3', 'r4:4']);
  assert.throws(() => g.layoutMove_(day, day, 'r1', 3), /그날 첫 장소는 못 옮김/);
});

test('layoutMove_ + keyRemap_ + remapObject_: 지출 있는 장소를 다른 날로 옮기면 기록이 따라감', () => {
  const d1 = L(1, 2, 3), d2 = [{ id: 'b1', order: 1 }, { id: 'b2', order: 2 }];
  const r = g.layoutMove_(d1, d2, 'r2', 1);
  const tag = (list, date) => J(list).map(x => ({ ...x, date }));
  const remap = J(g.keyRemap_(tag(d1, 'A').concat(tag(d2, 'B')), tag(r.from, 'A').concat(tag(r.to, 'B'))));
  assert.deepEqual(remap, { 'A#2': 'B#2', 'A#3': 'A#2', 'B#2': 'B#3' });
  assert.deepEqual(J(g.remapObject_({ 'A#2': 'x', 'A#3': 'y', 'B#2': 'z', 'A#기타': 'e', 'B#1': 'k' }, remap)),
    { 'B#2': 'x', 'A#2': 'y', 'B#3': 'z', 'A#기타': 'e', 'B#1': 'k' });
});

test('remapObject_: null이면 지우고, 서로 바꿔도 안 잃음', () => {
  assert.deepEqual(J(g.remapObject_({ 'A#2': 1, 'A#3': 2 }, { 'A#2': 'A#3', 'A#3': 'A#2' })), { 'A#3': 1, 'A#2': 2 });
  assert.deepEqual(J(g.remapObject_({ 'A#2': 1 }, { 'A#2': null })), {});
});

test('layoutRemove_ · parseKey_ · parkKey_', () => {
  assert.deepEqual(J(g.layoutRemove_(L(1, 2, 3), 'r2')).map(x => x.id + ':' + x.order), ['r1:1', 'r3:2']);
  assert.deepEqual(J(g.parseKey_('2026-12-30#3')), { date: '2026-12-30', order: 3 });
  assert.equal(g.parkKey_('2026-12-30#3'), '2026-12-30#3#건너뜀');
});

test('parsePlaceInput_: 구글 지도 공유 글 여러 모양', () => {
  const u = 'https://maps.app.goo.gl/AbC123';
  assert.deepEqual(J(g.parsePlaceInput_('니시키 시장\n' + u)), { url: u, name: '니시키 시장' });
  assert.deepEqual(J(g.parsePlaceInput_(u)), { url: u, name: '' });
  assert.deepEqual(J(g.parsePlaceInput_('Ichiran Shibuya\n〒150-0041 Tokyo, Shibuya City\n' + u)), { url: u, name: 'Ichiran Shibuya' });
  assert.deepEqual(J(g.parsePlaceInput_('Ichiran ' + u)), { url: u, name: 'Ichiran' });
  assert.deepEqual(J(g.parsePlaceInput_('  라멘 쿠루무  ')), { url: '', name: '라멘 쿠루무' });
  assert.deepEqual(J(g.parsePlaceInput_('   ')), { url: '', name: '' });
});
```

- [ ] **2단계: 실패 확인**

실행: `node --test tests/gas/reorder.test.mjs`
기대: FAIL (`Reorder.js` 없음)

- [ ] **3단계: `Reorder.js`에 위 함수 구현**

- [ ] **4단계: 통과 확인**

실행: `node --test tests/gas/`
기대: 전부 PASS

- [ ] **5단계: 커밋**

```bash
git add Reorder.js tests/gas/reorder.test.mjs
git commit -m "Apps Script: 순서 변경 순수 함수 (번호·키 옮기기·장소 글 풀기)"
```

---

### Task 6: 서버 추가·이동·되돌리기·건너뛰기 (시트 쓰기)

**파일:**
- 수정: `Reorder.js` (시트 다루는 함수)
- 수정: `Records.js` (`editPlan` 분기와 반환값, `skip`·`unskip`)

**인터페이스:**
- 쓰는 것: 과제 5 전부. 기존 `readPlanRows_`, `lastDataRow_`, `readPlaces_`, `samePlace_`, `maxPlaceNum_`, `lastPlaceRow_`, `guessPlaceType_`, `cityFor_`, `coordFromLink_`, `resolveCoord_`, `createBudgetRow_`, `budgetFromPlan_`, `readBudget_`, `getRate_`, `clearLive_`, `replaceLiveRows_`, `runCalc_`, `hn_`
- 만드는 것:
  - `editPlan(key, op, value, user, pin)`의 op 추가 (권한은 지금처럼 `'edit'`):
    - `'add'`: `key` = 이 장소 뒤에 넣음. `value = { place: { key: 'P038' } | { text: '...' }, activity: '', stay: 60, mode: '대중교통', amount: null }`
    - `'move'`: `value = { date: 'YYYY-MM-DD', after: 순서 | null }` (null = 그날 맨 끝)
    - `'remove'`: 추가 되돌리기용. 그 행을 지움
  - 반환: 기존처럼 `getMapData()`. `add`·`move`면 `Object.assign({}, getMapData(), { edit })`
    - add: `edit = { key: 새키, found: '지도 링크' | '장소 목록' | 지오코더 주소, undo: { key: 새키, op: 'remove', value: 0 } }`
    - move: `edit = { key: 새키, undo: { key: 새키, op: 'move', value: { date: 원래날짜, after: 원래 바로 앞 장소의 새 순서 } } }`
  - `reorderEdit_(plan, ss, op, key, value)` → `edit` | null (`Records.js` `editPlan`이 잠금 안에서 부름)
  - `migrateRecordKeys_(remap)` → 되돌리기용 스냅샷. 지출 시트 키·일자·순서(새 키 null이면 행 삭제, 아래 행부터), 모든 사용자 `visited:`·`arrived:` 속성을 `remapObject_`로
  - `restoreRecords_(snapshot)` → void
  - `clearLiveDays_(dates)` → 날짜마다 `clearLive_(d)` + `replaceLiveRows_(d, [])`
  - `appendPlace_(sh, place)` → 새 장소 키. 열은 머리글 이름으로 찾음(`readPlaces_`와 같은 방식). 장소 키 = `'P' + 3자리(maxPlaceNum_ + 1)`, 이름, 종류 `guessPlaceType_([이름, 활동])`, 도시 `cityFor_`, 지도 링크, 좌표 `'lat,lng'`(소수 6자리)
  - `resolveNewPlace_(spec, places)` → `{ name, link, lat, lng, key, found }`. 장소 키 → 그 장소. 글 → `parsePlaceInput_`: 주소 있으면 `coordFromLink_`(못 찾으면 throw `'지도 링크에서 위치를 못 찾음'`), 없으면 이름으로 `resolveCoord_`(못 찾으면 throw `'위치를 못 찾음. 지도 링크로 다시'`). 이름이 비면 지오코더 역검색 첫 주소(40자까지), 그것도 없으면 `'새 장소'`. 이미 있는 장소와 `samePlace_`면 그 키를 씀

공통 검사 (시트 쓰기 전에 전부):
- 대상 날짜(`add`·`move`의 원래 날짜와 새 날짜) < 오늘(`Utilities.formatDate(new Date(), CONFIG.TRIP_TZ, 'yyyy-MM-dd')`) → throw `'지난 날짜는 바꿀 수 없음'`. 여행 날짜가 아니면 throw `'여행 날짜가 아님'`
- `stay`: 0~600 정수, 기본 60. `mode`: `대중교통`·`도보`·`차` 중 하나, 기본 `대중교통`. `amount`: null 또는 1~1,000,000 숫자
- 끼울 자리·옮길 자리는 과제 5 `layout*_` 오류를 그대로 사용자에게 보냄

흐름 (모두 `editPlan`의 스크립트 잠금 안):
- add: 장소 풀기 → 그날 목록 `{ id: sheetRow, order }`에 `layoutInsert_(…, key의 순서, { id: 'new' })` → 스냅샷(일정 시트 일자·순서 열, 지출 시트 값, 속성 문자열) → 새 행을 `lastDataRow_(plan) + 1`에 씀(일자 `'YYYY-MM-DD'` 글자, 순서, 활동(비면 장소 이름), 장소, 체류, 다음 이동수단, 금액, 지도 링크, 좌표) → 바뀐 순서 칸 씀 → 새 장소면 `appendPlace_` → 금액 있으면 `createBudgetRow_(budget, budgetFromPlan_(새 행 값, 행 번호, 금액, rate))`로 예산 줄 만들고 예산 번호 칸 채움 → `migrateRecordKeys_(keyRemap_(...))` → 여기까지 오류면 스냅샷으로 되돌리고 새 행 지우고 다시 throw → `clearLiveDays_([날짜])` → `runCalc_(false, { quick: true })`
- move: 원래 날짜·새 날짜 목록 → `layoutMove_` → 스냅샷 → 일자·순서 칸 씀 → 다른 날로 갔고 예산 번호가 있고 그 예산 줄 날짜가 원래 날짜면 예산 줄 날짜를 새 날짜로 → 기록 옮기기 → (오류면 되돌림) → `clearLiveDays_([원래, 새])` → `runCalc_`
- remove: `layoutRemove_` → 그 행 삭제 → 기록 옮기기(그 행 키는 null) → `runCalc_`. 예산 줄·장소 시트 행은 남김
- skip(기존): 일자 비우고 표시 붙인 뒤 `migrateRecordKeys_({ [key]: parkKey_(key) })`
- unskip(교체): 표시된 날짜·순서 o를 읽고, 그날 목록에서 o보다 작은 순서 중 가장 큰 것 뒤에 `layoutInsert_`(없으면 첫 장소 뒤) → 그 행 일자·순서 쓰고 표시 지움 → 기록 옮기기에 `{ [parkKey_(표시키)]: 새키 }` 포함 → `runCalc_`

- [ ] **1단계: 위 내용 구현**

- [ ] **2단계: 문법·시험 확인**

실행: `node --check Reorder.js && node --check Records.js && node --test tests/gas/`
기대: 문법 오류 없음, 시험 PASS

- [ ] **3단계: 흐름 읽기 점검** — `add`·`move`·`remove`·`unskip` 각각, 기록 옮기기 전에 throw가 나면 시트·속성이 원래대로인지, `runCalc_`가 시트 정렬·수식을 다시 쓰는지(`sortPlanRows_`, `writePlanFormulas_`) 코드로 확인하고 결과를 커밋 메시지 본문에 한 줄씩 적음

- [ ] **4단계: 커밋**

```bash
git add Reorder.js Records.js
git commit -m "Apps Script: 앱에서 장소 추가·이동·되돌리기, 번호 다시 매기고 기록 옮김"
```

---

### Task 7: 프록시가 옛 번호 기억을 지움

**파일:**
- 수정: `api/trip.mjs`, `api/arrive.mjs`, `api/server.mjs` (`apiCall`, 240행대)
- 시험: `api/trip.test.mjs`, `api/arrive.test.mjs`

**인터페이스:**
- 만드는 것:
  - `export function editDates(args)` (`api/trip.mjs`) → 날짜 배열. `editPlan` 인자 `[key, op, value, user, pin]`에서 op가 `add`·`move`·`remove`·`skip`·`unskip`이면 `[key의 날짜, value.date]`(빈 것·중복 빼고), 아니면 `[]`
  - `createAutoArrive(...)` 반환값에 `forget(dates)`: 처리 목록 `done`에서 `날짜 + '#'`로 시작하는 키를 지움
  - `server.mjs`: `editPlan` 성공 뒤 `editDates(args)`가 비지 않으면 `auto && auto.forget(ds)`, `push.sent`에서 `'|' + 날짜 + '#'`가 들어간 키를 지우고 `savePush()`

- [ ] **1단계: 실패하는 시험 쓰기**

```js
// api/trip.test.mjs 에 추가
test('editDates: 순서 바꾸는 op만 날짜를 돌려줌', () => {
  assert.deepEqual(editDates(['2026-12-30#3', 'move', { date: '2026-12-31', after: 2 }, 'OES', '']), ['2026-12-30', '2026-12-31']);
  assert.deepEqual(editDates(['2026-12-30#3', 'add', { place: { key: 'P1' } }, 'OES', '']), ['2026-12-30']);
  assert.deepEqual(editDates(['2026-12-30#3', 'stay', 15, 'OES', '']), []);
});
```

```js
// api/arrive.test.mjs 에 추가 (기존 rig() 사용. rig는 2026-12-26#3 도착을 찍는 상황)
test('forget 하면 그날 처리 목록만 지워서 다시 찍을 수 있음', async () => {
  const r = rig();
  await r.a.tick();
  r.a.forget(['2026-12-25']);
  await r.a.tick();
  assert.equal(r.writes.length, 1);
  r.a.forget(['2026-12-26']);
  await r.a.tick();
  assert.equal(r.writes.length, 2);
});
```

- [ ] **2단계: 실패 확인**

실행: `cd api && node --test`
기대: FAIL (`editDates`·`forget` 없음)

- [ ] **3단계: 구현**

- [ ] **4단계: 통과 확인**

실행: `cd api && node --test`
기대: 전부 PASS

- [ ] **5단계: 커밋**

```bash
git add api/trip.mjs api/arrive.mjs api/server.mjs api/trip.test.mjs api/arrive.test.mjs
git commit -m "프록시: 일정 순서 바뀐 날의 자동 도착·출발 알림 기억 지움"
```

---

### Task 8: 앱 순서 변경 규칙 함수

**파일:**
- 만들기: `web/v2/src/lib/reorder.js`
- 시험: `web/v2/src/lib/reorder.test.js`

**인터페이스:**
- 쓰는 것: `dayPoints`, `vk` (`lib/trip.js`), `matchesQuery`, `visitsOf` (`lib/places.js`)
- 만드는 것:
  - `reorderLimits(v, p, today)` → `{ up, down, move, addAfter }`. 지난 날(`p.date < today`)이면 전부 false. `up` = 그날 인덱스 ≥ 2, `down` = 인덱스 ≥ 1이고 마지막 아님, `move` = 인덱스 ≥ 1, `addAfter` = true
  - `upTarget(v, p)` → `{ date: p.date, after: 두 칸 위 장소 순서 }`, `downTarget(v, p)` → `{ date: p.date, after: 바로 아래 장소 순서 }`
  - `moveDays(v, p, today)` → 오늘 이후 여행 날짜 중 `p.date` 뺀 것
  - `hasMapUrl(text)` → boolean (과제 5 `parsePlaceInput_`와 같은 주소 모양)
  - `placeChoices(v, q, limit = 6)` → `v.allPlaces` 중 이름·별칭·일본어 이름이 `matchesQuery`에 맞는 것. 일정에 안 쓴 곳 먼저, 그다음 이름순. 빈 검색어면 `[]`
  - `pendingBlocks(opsList)` → `opsList.length > 0`

- [ ] **1단계: 실패하는 시험 쓰기**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildView } from './trip.js';
import { reorderLimits, upTarget, downTarget, moveDays, hasMapUrl, placeChoices, pendingBlocks } from './reorder.js';

const A = '2026-12-30', B = '2026-12-31';
const v = buildView({
  dates: [A, B], rate: 8.51, weather: {}, walk: {}, overnight: [], segments: [], users: [], visitedBy: {}, arrivedBy: {}, spend: {},
  places: [
    { key: 'P1', name: '숙소', type: '숙소' }, { key: 'P2', name: '센소지', type: '관광지' },
    { key: 'P3', name: '니시키 시장', alias: '', ja: '錦市場', type: '관광지' }, { key: 'P4', name: '니시키 스시', type: '식당' },
  ],
  points: [1, 2, 3, 4].map(o => ({ date: A, order: o, place: 'x' + o, placeKey: o === 1 ? 'P1' : o === 2 ? 'P2' : o === 3 ? 'P4' : '' }))
    .concat([{ date: B, order: 1, place: 'y1' }]),
}, null);
const P = o => v.points.find(p => p.date === A && p.order === o);

test('reorderLimits: 첫 장소는 못 옮김, 두 번째는 위로 못 감, 마지막은 아래로 못 감, 지난 날은 전부 막음', () => {
  assert.deepEqual(reorderLimits(v, P(1), A), { up: false, down: false, move: false, addAfter: true });
  assert.deepEqual(reorderLimits(v, P(2), A), { up: false, down: true, move: true, addAfter: true });
  assert.deepEqual(reorderLimits(v, P(4), A), { up: true, down: false, move: true, addAfter: true });
  assert.deepEqual(reorderLimits(v, P(3), B), { up: false, down: false, move: false, addAfter: false });
});

test('upTarget·downTarget·moveDays', () => {
  assert.deepEqual(upTarget(v, P(3)), { date: A, after: 1 });
  assert.deepEqual(downTarget(v, P(2)), { date: A, after: 3 });
  assert.deepEqual(moveDays(v, P(2), A), [B]);
});

test('hasMapUrl', () => {
  assert.equal(hasMapUrl('니시키 https://maps.app.goo.gl/x'), true);
  assert.equal(hasMapUrl('https://www.google.com/maps/place/x'), true);
  assert.equal(hasMapUrl('https://example.com'), false);
  assert.equal(hasMapUrl('니시키 시장'), false);
});

test('placeChoices: 일본어 이름도 찾고, 일정에 안 쓴 곳 먼저', () => {
  assert.deepEqual(placeChoices(v, '니시키').map(x => x.key), ['P3', 'P4']);
  assert.deepEqual(placeChoices(v, '錦').map(x => x.key), ['P3']);
  assert.deepEqual(placeChoices(v, ''), []);
});

test('pendingBlocks: 안 보낸 기록 있으면 막음', () => {
  assert.equal(pendingBlocks([]), false);
  assert.equal(pendingBlocks([{ kind: 'spend' }]), true);
});
```

- [ ] **2단계: 실패 확인**

실행: `cd web/v2 && node --test src/lib/reorder.test.js`
기대: FAIL (`reorder.js` 없음)

- [ ] **3단계: 구현**

- [ ] **4단계: 통과 확인**

실행: `cd web/v2 && npm test`
기대: 전부 PASS

- [ ] **5단계: 커밋**

```bash
git add web/v2/src/lib/reorder.js web/v2/src/lib/reorder.test.js
git commit -m "앱: 장소 추가·이동 규칙 함수"
```

---

### Task 9: 앱 장소 추가·이동 화면

**파일:**
- 수정: `web/v2/src/data/edit.js`
- 수정: `web/v2/src/ui/Timeline.jsx` (일정 조정 묶음, 219행대)
- 만들기: `web/v2/src/ui/ReorderSheets.jsx`
- 수정: `web/v2/src/ui/Dialogs.jsx` (분기)

**인터페이스:**
- 쓰는 것: 과제 8 전부, 과제 6의 `editPlan` op와 반환 `edit`, 기존 `flush`(`data/records.js`), `ops`(`data/store.js`), `Sheet`(`ui/Sheet.jsx`), `parseAmount`(`lib/ops.js`)
- 만드는 것:
  - `serverEdit`의 `action` 인자가 함수면 `action(data)`로 알림 버튼을 정함
  - `export async function addStop(p, spec)` → boolean. `spec` = 과제 6 add의 `value`. 알림 `장소이름 추가 · 찾은위치` + 되돌리기(`data.edit.undo`)
  - `export async function moveStop(p, target)` → boolean. `target = { date, after }`. 알림 `장소이름 옮김` + 되돌리기(`data.edit.undo`)
  - 두 함수 모두 먼저 `pendingBlocks(ops.value)`면 `await flush(true)`, 그래도 남으면 알림 `아직 안 보낸 기록이 있어서 일정을 못 바꿈. 연결되면 다시` 후 false
  - 입력 창 종류 `{ kind: 'addStop', key }`, `{ kind: 'moveDay', key }`
  - `ReorderSheets.jsx`: `export function AddStopSheet({ v, p })`, `export function MoveDaySheet({ v, p })`

- [ ] **1단계: `edit.js`** — 위 인터페이스대로. 계산 중 표시 문구는 기존 그대로

- [ ] **2단계: 장소 카드 일정 조정 묶음** — `reorderLimits(v, p, tn.value.date)`대로 `위로`(`moveStop(p, upTarget(v, p))`), `아래로`, `다른 날로`(입력 창 moveDay), `뒤에 장소 추가`(입력 창 addStop). 계산 중이면 다른 버튼과 같이 막음

- [ ] **3단계: `AddStopSheet`** (설계 문서 스케치대로)
  - 제목 `날짜 · "장소이름" 뒤에 추가`
  - 장소 칸 하나: `placeChoices` 결과 목록(이름 · 종류 · 도시), 글에 지도 주소가 있으면 `이 링크로 추가`, 없고 글이 있으면 `"글"로 새 장소 찾기`. 고른 것이 `spec.place`(`{ key }` 또는 `{ text }`)
  - 활동(선택), 체류(−/+ 15분, 0 이상, 기본 60), 다음 이동(대중교통·도보·차, 기본 대중교통), 예상 금액(선택, `parseAmount`, 오류면 칸 아래 글)
  - 버튼 `추가하고 다시 계산`: 장소를 안 골랐으면 막음. 누르면 창 닫고 `addStop`

- [ ] **4단계: `MoveDaySheet`** — 날짜 고르기(`moveDays`), 자리 고르기(기본 `맨 끝`, 그 외 `"장소이름" 뒤`. 첫 장소 위는 없음), 버튼 `옮기고 다시 계산`

- [ ] **5단계: `Dialogs` 분기** — `addStop`·`moveDay` 종류를 받아 위 창을 그림 (`p`는 지금처럼 키로 찾음)

- [ ] **6단계: 시험·빌드 확인**

실행: `cd web/v2 && npm test && npm run build`
기대: 시험 전부 PASS, 빌드 오류 없음

- [ ] **7단계: 화면 확인** — `npm run dev`로 띄우고 Playwright로 수정 권한 사용자 화면에서 장소 카드를 열어 버튼 네 개와 두 입력 창이 깨지지 않는지 스크린샷(좁은 화면 375px, 넓은 화면 1280px). 데이터는 저장된 캐시나 `/api/data`. 보기 전용 사용자(Guest)로 바꾸면 버튼이 안 보이는지 확인

- [ ] **8단계: 커밋**

```bash
git add web/v2/src/data/edit.js web/v2/src/ui/Timeline.jsx web/v2/src/ui/ReorderSheets.jsx web/v2/src/ui/Dialogs.jsx
git commit -m "앱: 장소 카드에서 장소 추가·위로·아래로·다른 날로"
```

---

### Task 10: 배포와 실제 확인

**파일:** 없음 (코드 변경 없음)

- [ ] **1단계: 전체 시험** — `node --test tests/gas/`, `cd api && node --test`, `cd web/v2 && npm test && npm run build` 전부 PASS

- [ ] **2단계: 브랜치 올리기** — `git push -u origin claude/lucid-maxwell-z5j4rq`. main에 합치는 PR은 사용자가 요청하면 만듦

- [ ] **3단계: 사용자에게 배포 요청 (순서대로)**
  1. Apps Script: `clasp push` → 편집기 배포 관리 → 기존 배포 연필 → 새 버전
  2. PR 합치기 → 프록시·웹 CI 배포

- [ ] **4단계: 실제 확인 (사용자 폰, OES)** — 끝나면 전부 원래대로
  1. 1/3 아무 장소에 지출 ¥100 기록 → 승차권 `1인당 (실제 반영)`과 `원래 계획 대비`, 예산 시트 P~R 그날 행이 바뀜 (Claude가 관리 API로 지출 시트 H열·예산 시트 P~R 읽어서 확인)
  2. 그 장소 앞에 `뒤에 장소 추가`로 장소 목록의 곳 하나 추가 → 지출 ¥100이 같은 장소에 그대로 붙어 있음 → 알림의 되돌리기
  3. 같은 장소 `아래로` → 되돌리기. `다른 날로` 1/2 → 지출이 1/2 쪽으로 따라감 → 되돌리기
  4. 지출 기록 지우기. 예산 시트 P~R의 그날 계획 대비가 0
  5. Claude가 관리 API로 일정 시트 1/2·1/3 순서, 지출 시트, 장소 시트 끝 행이 시험 전과 같은지 확인. 다르면 원래대로 되돌림
