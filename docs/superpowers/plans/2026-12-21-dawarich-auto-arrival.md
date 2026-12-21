# Dawarich 자동 도착 기록 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** trip-api가 30초마다 Dawarich에서 OES 위치를 받아, 일정 장소에 멈추면 도착 시각과 도장을 자동으로 기록함.

**Architecture:** 판정은 `api/arrive.mjs`의 순수 함수(멈춤 찾기 → 장소 고르기)로, Dawarich 조회와 반복 작업은 의존성을 주입받는 `createAutoArrive`로 만듦. `server.mjs`는 환경변수·`gas()`·`patchRecords`·`sendPush`를 넘겨 연결만 함. 공용 시각 함수(`toMin`, `dayStart`, `dayDelay`)는 `api/trip.mjs`로 옮겨 둘이 같이 씀.

**Tech Stack:** Node 22 (전역 `fetch`, `node:test`), 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-21-dawarich-auto-arrival-design.md`

## Global Constraints

- 새 npm 의존성 없음. Node ≥ 22
- 수치: 정확도 60m 이하 점만 / 멈춤 반경 50m / 장소 80m / 다음 차례 3분 / 그 밖 10분 / 점 3개 이상 / 계획 도착 2시간 전 ~ 1시간 반 뒤 / 15분 되돌아봄 / 30초마다 / 조회 시간 제한 5초
- Dawarich 요청 헤더: `Authorization: Bearer {DAWARICH_API_KEY}`, `X-Forwarded-Proto: https`
- 환경변수 이름: `DAWARICH_URL`, `DAWARICH_API_KEY`, `AUTO_ARRIVE_USER`, `AUTO_ARRIVE_PIN`. 넷 중 하나라도 비면 기능 꺼짐
- 이미 도착 기록이 있는 장소는 절대 안 씀
- 좌표는 로그에 안 남김
- 주석·로그·알림 문구는 한국어, 기존 코드 말투

## Review Focus

1. 장소가 몰린 곳을 걸어서 지나감 → 안 찍혀야 함 (Task 2 걷기 테스트, Task 3 순서 테스트)
2. 실내에서 GPS가 1~2번 튐 → 멈춤이 끊기지 않아야 함 (Task 2 튀는 점 테스트)
3. 손으로 이미 찍었거나 자동 기록을 되돌림 → 덮어쓰거나 같은 서버에서 다시 찍지 않아야 함 (Task 3 기록 있음 테스트, Task 4 한 번만 테스트)
4. Dawarich가 죽거나 401 → trip-api는 그대로, 다음 차례에 다시 (Task 4 실패 테스트)
5. 시트에서 PIN을 바꿈 → 첫 실패에서 멈추고 다시 안 보냄, PIN 잠금 안 걸림 (Task 4 PIN 테스트)

---

### Task 1: 테스트 실행 기반과 공용 시각 함수 분리

**Files:**
- Create: `api/trip.mjs`, `api/trip.test.mjs`
- Modify: `api/server.mjs` (`toMin`, `dayStart`, `dayDelay` 정의를 지우고 import), `api/package.json` (`"test": "node --test"`), `api/Dockerfile` (`COPY server.mjs trip.mjs arrive.mjs ./`), `.github/workflows/api.yml` (`actions/checkout` 뒤에 `setup-node@v4` node 22 + "테스트" 단계: working-directory `api`, `npm ci --ignore-scripts --no-audit --no-fund && npm test`. 커밋 37924f9에 있던 것과 같음)

**Interfaces:**
- Produces: `export const toMin = (s: string) => number | null`, `export const dayStart = (date: string, tzMin: number) => number`, `export function dayDelay(points, arrived, date) => { order, delay } | null` (`server.mjs`의 본문 그대로 옮김)

- [ ] **Step 1: 실패하는 테스트 작성** (`api/trip.test.mjs`)

```js
test('toMin: 자정 넘김 포함', () => { assert.equal(toMin('25:10'), 1510); assert.equal(toMin(''), null); });
test('dayStart: 여행 시간대 0시', () => assert.equal(dayStart('2026-12-25', 540), Date.parse('2026-12-24T15:00:00Z')));
test('dayDelay: 마지막 기록 기준', () => {
  const pts = [{ date: 'd', order: 1, arrive: '10:00', depart: '10:30' }, { date: 'd', order: 2, arrive: '11:00' }];
  assert.deepEqual(dayDelay(pts, { 'd#1': '10:00~10:45' }, 'd'), { order: 1, delay: 15 });
  assert.deepEqual(dayDelay(pts, { 'd#1': '10:05' }, 'd'), { order: 1, delay: 5 });
  assert.equal(dayDelay(pts, {}, 'd'), null);
});
```

- [ ] **Step 2: 실패 확인** — `cd api && npm test` → `trip.mjs` 없음으로 실패
- [ ] **Step 3: `api/trip.mjs`로 세 함수 옮기고 `server.mjs`에서 import**
- [ ] **Step 4: 통과 확인** — `cd api && npm test` 통과, `node --check server.mjs` 통과
- [ ] **Step 5: 커밋** — `api/trip.mjs api/trip.test.mjs api/server.mjs api/package.json api/Dockerfile .github/workflows/api.yml`

(Dockerfile이 아직 없는 `arrive.mjs`를 복사하지만 이미지는 main 푸시 때만 만들어지고, 머지 전에 Task 2에서 생김)

---

### Task 2: 멈춤 찾기

**Files:**
- Create: `api/arrive.mjs`, `api/arrive.test.mjs`

**Interfaces:**
- Produces:
  - `export const RULE = { ACC_M: 60, STAY_R_M: 50, NEAR_M: 80, NEXT_MS: 180000, SKIP_MS: 600000, MIN_POINTS: 3, BEFORE_MIN: 120, AFTER_MIN: 90, LOOKBACK_MS: 900000 }`
  - `export function haversine(lat1, lng1, lat2, lng2) => number` (m)
  - `export function findStays(pts: {lat,lng,t,acc}[]) => {lat,lng,start,end,n}[]` — `pts`는 시각 오름차순, `t`는 ms. `lat/lng`는 묶음 중심, `start/end`는 묶음 첫·마지막 점 시각

- [ ] **Step 1: 실패하는 테스트 작성** — 테스트 안 도우미: 기준점 `(34.6687, 135.5013)`에서 동쪽 `x`m·북쪽 `y`m 좌표를 만드는 `at(x, y)`, 5초 간격 점 목록 생성기

```js
test('걸어서 지나가면 3분 멈춤 없음', () => {   // 1.3m/s로 5분, 5초마다
  assert.ok(findStays(walkPts).every(s => s.end - s.start < RULE.NEXT_MS));
});
test('4분 서 있으면 멈춤 하나, 시작은 서기 시작한 점', () => {   // 2분 걷고 4분 ±10m 안에서 떨림
  const st = findStays(pts).filter(s => s.end - s.start >= RULE.NEXT_MS);
  assert.equal(st.length, 1);
  assert.equal(st[0].start, firstStandT);
  assert.ok(haversine(st[0].lat, st[0].lng, standLat, standLng) < 15);
});
test('튀는 점 연달아 2개까지는 멈춤이 안 끊김', () => {   // 서 있는 4분 중간에 120m 밖 점 2개
  assert.equal(findStays(pts).filter(s => s.end - s.start >= RULE.NEXT_MS).length, 1);
});
test('정확도 60m 넘거나 없는 점은 버림', () => {   // 서 있는 점이 전부 acc 100 또는 null
  assert.deepEqual(findStays(pts), []);
});
test('점 2개뿐이면 멈춤 아님', () => {   // 같은 자리 4분 간격 2개
  assert.deepEqual(findStays(pts), []);
});
```

- [ ] **Step 2: 실패 확인** — `cd api && npm test` → `arrive.mjs` 없음
- [ ] **Step 3: `findStays` 구현** — 알고리즘:

```
정확도 ACC_M 이하만 남김
run = [], miss = []
각 점 p:
  run 비었으면 run=[p]
  아니면 c = run의 중심(평균 lat·lng)
    거리(p, c) ≤ STAY_R_M 이면 run에 p 추가, miss 비움 (miss 점은 튄 점으로 버림)
    아니면 miss에 p 추가. miss가 3개가 되면 run을 닫고, miss 첫 점부터 다시 처리
끝나면 run 닫음
닫기: run이 MIN_POINTS 이상이면 { 중심, start: 첫 점 t, end: 마지막 점 t, n } 추가
```

- [ ] **Step 4: 통과 확인** — `cd api && npm test`
- [ ] **Step 5: 커밋** — `api/arrive.mjs api/arrive.test.mjs`

---

### Task 3: 도착 장소 고르기

**Files:**
- Modify: `api/arrive.mjs`, `api/arrive.test.mjs`

**Interfaces:**
- Consumes: Task 1 `toMin`, `dayStart`, `dayDelay`; Task 2 `RULE`, `haversine`, `findStays` 결과 모양
- Produces: `export function pickArrivals(data, user: string, stays) => Arrival[]`
  - `Arrival = { key: '날짜#순서', date, order, hhmm: 'HH:MM', point, dist, stayMs }`
  - `data`는 `/api/data` 결과 모양 (`users`, `dates`, `points`, `arrivedBy`, `tzOffsetMin`)

- [ ] **Step 1: 실패하는 테스트 작성** — 고정 데이터: `tzOffsetMin 540`, 사용자 `OES` 기간 `2026-12-26`~`2026-12-31`, `2026-12-26` 일정 A(순서 1, `at(0,0)`, 도착 10:00) → B(순서 2, `at(300,0)`, 10:20) → C(순서 3, `at(150,0)`, 11:00). C가 A·B 사이 길가. `jst(date, 'HH:MM')`로 시각 만듦. 멈춤은 `{lat,lng,start,end,n}`를 직접 만듦

```js
test('다음 차례에 3분 멈추면 찍음, 시각은 멈춘 시작', () => {   // arrivedBy A '10:00', B에서 10:18부터 3분
  assert.deepEqual(pickArrivals(d, 'OES', [stay(B, '10:18', 3)]).map(a => [a.key, a.hhmm]), [['2026-12-26#2', '10:18']]);
});
test('차례 아닌 곳은 3분이면 안 찍고 10분이면 찍음', () => {   // arrivedBy A만, C에서 10:15부터
  assert.deepEqual(pickArrivals(d, 'OES', [stay(C, '10:15', 3)]), []);
  assert.equal(pickArrivals(d, 'OES', [stay(C, '10:15', 10)])[0].key, '2026-12-26#3');
});
test('이미 도착 기록 있으면 안 찍음', () => { /* arrivedBy에 #2 있음 → B 멈춤 → [] */ });
test('계획 시각 창 밖이면 안 찍음', () => { /* B 계획 10:20, 12:30에 멈춤 → [] */ });
test('80m 밖이면 안 찍음', () => { /* B에서 100m 떨어진 멈춤 → [] */ });
test('그날 기록 없으면 첫 장소가 다음 차례', () => { /* arrivedBy {} , A 09:58부터 3분 → #1 */ });
test('멈춤 여럿이면 시간순으로 차례가 넘어감', () => {   // arrivedBy {}, A 09:58 4분, B 10:18 4분
  assert.deepEqual(pickArrivals(d, 'OES', [sA, sB]).map(a => a.key), ['2026-12-26#1', '2026-12-26#2']);
});
test('여행 기간 밖 날짜는 없음', () => { /* 2026-12-25 멈춤 → [] */ });
```

- [ ] **Step 2: 실패 확인** — `pickArrivals` 없음
- [ ] **Step 3: `pickArrivals` 구현** — 규칙:
  - 사용자 없으면 `[]`. `arrived`는 `data.arrivedBy[user]`를 복사해서 씀 (앞 멈춤으로 찍은 것을 뒤 멈춤 판정에 반영)
  - 멈춤을 `start` 순으로. 멈춤 날짜 `d` = `start`의 여행 시간대 날짜와 그 전날 (전날은 계획 시각 있는 장소만, 분은 `+1440`으로 비교). `d`는 `data.dates`에 있고 사용자 `from`~`to` 안이어야 함
  - 그날 장소 = 좌표 있는 일정, 순서 오름차순. 다음 차례 = 그날 도착 기록 중 가장 큰 순서 뒤의 첫 미도착 장소 (기록 없으면 첫 미도착 장소)
  - 후보 = 미도착 + 멈춤 중심에서 `NEAR_M` 안 + 계획 창 안 (`plan = toMin(arrive) + (ref && order > ref.order ? ref.delay : 0)`, `ref = dayDelay(...)`) + 머문 시간 ≥ (다음 차례면 `NEXT_MS`, 아니면 `SKIP_MS`)
  - 한 멈춤에 후보 여럿: 다음 차례 우선, 그다음 `|plan - 멈춤 분| + 거리/10` 작은 것
  - `hhmm` = `start`의 여행 시간대 실제 시계 시각 (`00:30`처럼, 앱의 "도착 기록" 버튼과 같음)
- [ ] **Step 4: 통과 확인** — `cd api && npm test`
- [ ] **Step 5: 커밋**

---

### Task 4: Dawarich 조회와 반복 작업

**Files:**
- Modify: `api/arrive.mjs`, `api/arrive.test.mjs`

**Interfaces:**
- Consumes: Task 2 `findStays`, `RULE`; Task 3 `pickArrivals`
- Produces:
  - `export async function fetchPoints({ url, key, since, fetchImpl = fetch, timeoutMs = 5000 }) => {lat,lng,t,acc}[]`
  - `export function createAutoArrive({ user, getData, onSince: () => number | null, fetchPoints: (since) => Promise<pts>, write: (Arrival) => Promise, notify: (Arrival) => void, log, now = Date.now }) => { tick: () => Promise<void>, stopped: () => boolean }` — `onSince()`가 `null`이면 꺼짐, 숫자면 켠 시각(ms, 기본 켜짐은 0)

- [ ] **Step 1: 실패하는 테스트 작성**

```js
test('fetchPoints: 주소·헤더·변환', async () => {
  // fetchImpl이 받은 url·opts를 기록하고 [{latitude:'34.6',longitude:135.5,timestamp:1798000000,accuracy:12},{latitude:null,longitude:1,timestamp:1}] 반환
  assert.equal(seenUrl, 'http://d:3000/api/v1/points?start_at=2026-12-26T01%3A00%3A00.000Z&order=asc&per_page=1000');
  assert.equal(seenOpts.headers.Authorization, 'Bearer k');
  assert.equal(seenOpts.headers['X-Forwarded-Proto'], 'https');
  assert.deepEqual(out, [{ lat: 34.6, lng: 135.5, t: 1798000000000, acc: 12 }]);
});
test('fetchPoints: 200 아니면 에러', async () => { await assert.rejects(() => fetchPoints({ /* 401 */ }), /401/); });
test('여행 날짜가 아니면 Dawarich 안 부름', async () => { /* now 2026-12-20 → fetchPoints 호출 0번 */ });
test('찍은 장소는 같은 서버에서 다시 안 찍음', async () => {   // B에 4분 서 있는 점, tick 두 번
  assert.equal(writes.length, 1); assert.equal(writes[0].key, '2026-12-26#2'); assert.equal(notes.length, 1);
});
test('Dawarich 실패해도 다음에 다시', async () => { /* 첫 tick fetch 실패 → 쓰기 0, log 1 / 둘째 tick 성공 → 쓰기 1 */ });
test('꺼져 있으면 Dawarich 안 부름', async () => { /* onSince() null → fetchPoints 호출 0번 */ });
test('켠 시각 이전 위치는 안 봄', async () => {   // onSince = B 멈춤 시작 뒤 → fetchPoints가 받은 since가 onSince
  assert.equal(seenSince, onAt);
});
test('PIN 틀리면 멈추고 다시 안 부름', async () => {   // write가 Error('PIN이 틀림')
  assert.equal(a.stopped(), true); /* 다음 tick에서 fetchPoints 호출 안 늘어남 */
});
test('다른 이유로 쓰기 실패하면 다음에 다시 찍음', async () => { /* 첫 write Error('Apps Script 오류') → 둘째 tick에서 같은 key로 다시 write */ });
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현**
  - `fetchPoints`: `GET {url}/api/v1/points?start_at={since ISO}&order=asc&per_page=1000` (`URLSearchParams`), 위 두 헤더, `AbortSignal.timeout(timeoutMs)`. `!res.ok`면 `Error('Dawarich ' + status)`. 위도·경도·시각이 숫자가 아닌 점은 버림. `timestamp`는 초 → ms
  - `tick`: 멈췄거나, `onSince()`가 `null`이거나, 이전 tick이 도는 중이면 바로 끝. 조회 시작은 `max(now - LOOKBACK_MS, onSince())`. 오늘(여행 시간대)이 `data.dates`에 있고 사용자 기간 안일 때만 `fetchPoints(now - LOOKBACK_MS)`. 결과 → `findStays` → `pickArrivals` → 처리한 key(메모리 `Set`) 뺌 → 하나씩: key를 먼저 `Set`에 넣고 `await write(a)` 뒤 `notify(a)`. 실패: 메시지에 `PIN` 있으면 멈춤 + 로그, 아니면 key를 `Set`에서 빼고 로그. 조회 실패는 로그만
- [ ] **Step 4: 통과 확인** — `cd api && npm test`
- [ ] **Step 5: 커밋**

---

### Task 5: 서버에 연결

**Files:**
- Modify: `api/server.mjs`, `k8s/trip-api.yaml` (Secret 키 목록 주석에 `DAWARICH_URL, DAWARICH_API_KEY, AUTO_ARRIVE_USER, AUTO_ARRIVE_PIN(선택: 자동 도착)` 추가)

**Interfaces:**
- Consumes: Task 4 `fetchPoints`, `createAutoArrive`; 기존 `gas`, `patchRecords`, `refreshSoon`, `sendPush`, `push.subs`, `placeName`, `cache.data`, `log`

- [ ] **Step 1: 연결 구현**
  - 맨 위 주석 환경변수 줄에 네 변수와 "넷 다 있으면 30초마다 Dawarich 위치로 도착 자동 기록" 추가
  - 넷 다 있으면 `createAutoArrive`를 만들고 `setInterval(() => auto.tick().catch(e => log('자동 도착 오류', e.message)), 30000).unref()`, 시작 로그 `'자동 도착 켜짐', AUTO_ARRIVE_USER`
  - `write(a)`: 그 사용자 도장이 없으면 `gas('POST', null, { fn: 'setVisited', args: [a.key, 1, user, pin], key: PROXY_KEY })` → `patchRecords('setVisited', user, 결과)`. 그다음 `setArrived` `[a.key, a.hhmm, user, pin]` → `patchRecords('setArrived', ...)` → `refreshSoon('자동 도착')`. 로그 `'자동 도착', user, a.key, placeName(cache.data, a.point), a.hhmm, Math.round(a.dist) + 'm', Math.round(a.stayMs / 60000) + '분'`
  - `notify(a)`: `PUSH_ON`이고 `push.subs` 중 `s.user === user`인 구독마다 `sendPush(id, { title: placeName(...) + ' 도착 ' + a.hhmm + ' 자동 기록', body: '틀렸으면 앱에서 되돌리기', tag: 'arr-' + a.key, url: '/v2/#today' })`, 실패는 로그만
- [ ] **Step 2: 확인**
  - `cd api && npm test` 전부 통과, `node --check server.mjs`
  - 연기 시험: `DATA_DIR`을 임시 폴더로, `APPS_SCRIPT_URL=http://127.0.0.1:9 PROXY_KEY=x PORT=18080`으로 띄움 → 네 변수 없으면 로그에 `자동 도착 켜짐` 없음, 넷 다 주면 있음. 둘 다 `/healthz` 200
- [ ] **Step 3: 커밋** — `api/server.mjs k8s/trip-api.yaml`

---

### Task 6: 켜고 끄기 (서버 상태 + 앱 설정)

**Files:**
- Modify: `api/server.mjs` (상태 파일·두 주소), `api/arrive.mjs`·`api/arrive.test.mjs` (상태 함수), `web/v2/src/data/api.js`, `web/v2/src/ui/Settings.jsx`
- Create: `web/v2/src/data/autoArrive.js`

**Interfaces:**
- Consumes: Task 4 `createAutoArrive`의 `onSince`; Task 5 `write`·`notify`; 기존 `checkUserPin`, `pinLocked`, `pinFailed`, `getPin`, `user`, `showToast`, `dialog`
- Produces:
  - `api/arrive.mjs`: `export function toggleState(state, on: boolean, now: number) => state` (`state = { on, since, last }`; 켜면 `since = now`, 끄면 `on = false`, 같은 값이면 그대로), `export const DEFAULT_STATE = { on: true, since: 0, last: null }`
  - `GET /api/auto-arrive` → `{ ready, user, on, last }` (`ready` = 네 환경변수 다 있음, `last = { key, name, hhmm, at } | null`)
  - `POST /api/auto-arrive {user, pin, on}` → 같은 모양. `user !== AUTO_ARRIVE_USER`면 403, PIN은 `/api/call`과 같은 확인·잠금
  - 웹 `api.js`: `fetchAutoArrive()`, `postAutoArrive(user, pin, on)`. `autoArrive.js`: `autoArrive` 신호, `readAutoArrive()`, `setAutoArriveOn(on)`

- [ ] **Step 1: 실패하는 테스트 작성** (`api/arrive.test.mjs`)

```js
test('toggleState: 켜면 켠 시각 기록, 끄면 꺼짐, 같은 값이면 그대로', () => {
  const off = toggleState(DEFAULT_STATE, false, 5);
  assert.deepEqual(off, { on: false, since: 0, last: null });
  assert.deepEqual(toggleState(off, true, 9), { on: true, since: 9, last: null });
  assert.equal(toggleState(DEFAULT_STATE, true, 9), DEFAULT_STATE);
});
```

- [ ] **Step 2: 실패 확인** — `toggleState` 없음
- [ ] **Step 3: 구현**
  - 서버: 시작 때 `auto-arrive.json` 읽음 (없거나 깨지면 `DEFAULT_STATE`). 바뀌면 `push.json`처럼 임시 파일 → 이름 바꾸기로 저장. `onSince = () => state.on ? state.since : null`. 자동 기록 성공 때 `state.last` 갱신·저장. `NEED_SESSION`에 `auto-arrive` 추가. 맨 위 주석에 두 주소 추가
  - 웹 설정 "위치" 칸 아래 `AutoArriveSet`: 열 때 `readAutoArrive()`. `ready`이고 지금 사용자 id가 `user`와 같을 때만 보임. 제목 "자동 도착 기록" (켜져 있으면 `tag-ok` "켜짐"), 설명 "폰 위치 기록(Dawarich)으로 일정 장소에 3분 넘게 머물면 도착과 도장을 자동으로 찍음. 차례를 건너뛴 곳은 10분. 앱을 안 열어도 됨. 틀리게 찍히면 끄고 그 기록은 되돌리기", 스위치 "자동으로 도착 찍기", `last`가 있으면 "마지막 자동 기록: {name} {hhmm}". PIN 틀림(403)이면 PIN 창(`dialog.value = { kind: 'pin', id, error }`) 띄우고 토스트, 그 밖 실패는 토스트
- [ ] **Step 4: 확인** — `cd api && npm test`, `cd web/v2 && npm test && npm run build`, 서버 연기 시험에서 `GET /api/auto-arrive`가 `{ ready: false, ... }`(변수 없음)·`{ ready: true, on: true }`(변수 있음), 잘못된 사용자 `POST` 403. 설정 화면은 Playwright로 가짜 응답 주고 OES일 때만 칸이 보이는지 스크린샷
- [ ] **Step 5: 커밋**

---

## 배포 뒤 사용자가 할 일 (코드 아님)

1. Dawarich 설정에서 OES API 키 확인
2. trip-api Secret에 네 값 추가 후 파드 재시작:

```bash
kubectl -n trip patch secret trip-api --type merge -p '{"stringData":{"DAWARICH_URL":"http://dawarich.dawarich.svc:3000","DAWARICH_API_KEY":"<키>","AUTO_ARRIVE_USER":"OES","AUTO_ARRIVE_PIN":"<PIN>"}}'
```

```bash
kubectl -n trip rollout restart deploy/trip-api
```

3. 로그에 `자동 도착 켜짐 OES` 확인 (`kubectl -n trip logs deploy/trip-api | grep 자동`)
