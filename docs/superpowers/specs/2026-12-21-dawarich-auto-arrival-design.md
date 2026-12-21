# Dawarich 연동 자동 도착 기록 설계

## 목적

여행 중 OES가 일정 장소에 도착하면 사이트를 안 열어도 도착 시각과 도장이 자동으로 찍히게 함.
깜빡하고 안 눌러도 기록이 남고, 그날 지연 예측과 출발 알림(`dayDelay`, `pushTick`)이 실제 도착 기준으로 돌아감.
(목적 문장은 Claude가 추정한 것. 사용자가 고칠 수 있음)

## 목표 · 비목표 · 실패 기준

- 목표: OES 한 명. 일정 장소 도착을 몇 분 안에 자동 기록 (도착 시각 + 도장)
- 비목표: 다른 사용자, 일정 종료(출발) 자동 기록, 일정에 없는 장소, Dawarich·OwnTracks 설정 변경
- 실패 기준 (돌아가도 실패로 봄)
  - 지나가기만 한 곳에 찍힘
  - 이미 손으로 찍은 도착 기록을 덮어씀
  - Dawarich 위치 기록을 잃음
  - Dawarich 문제로 trip-api가 죽거나 느려짐

## 현재 상태

- 폰: OwnTracks Move 모드 → Dawarich (사용자 말로는 5~10초 간격)
- Dawarich: 같은 k8s, `dawarich` 네임스페이스, 서비스 `dawarich:3000`
- trip 네임스페이스에서 접속 확인함: 그냥 http면 301(https로 돌려보냄), `X-Forwarded-Proto: https` 헤더 붙이면 200. istio가 막지 않음
- trip 네임스페이스: istio 사이드카 없음 (`k8s/trip-web.yaml`)
- 사이트에 이미 "근처 오면 도착 물어보기"가 있음 (`web/v2/src/lib/geofence.js`, `web/v2/src/data/location.js`). 앱이 열려 있을 때만, 기본 꺼짐
- 도착·도장 쓰기: Apps Script `setArrived(날짜#순서, "HH:MM", 사용자, PIN)`, `setVisited(날짜#순서, 1, 사용자, PIN)`. Apps Script가 PIN을 확인함 (`Settings.js` `authUser_`)

## 방식

| 방식 | 내용 | 장점 | 대가 |
|---|---|---|---|
| **A. trip-api가 Dawarich 조회 (고름)** | 30초마다 trip-api가 Dawarich API로 OES 최근 위치를 받아 판정 | 폰·Dawarich 그대로. trip-api가 죽어도 위치는 Dawarich에 남아서 재시작 뒤 따라잡음 | 최대 30초 늦음 |
| B. OwnTracks 중계 | OwnTracks 보낼 주소를 trip-api로 바꾸고 trip-api가 Dawarich로 넘김 | 즉시 | trip-api 장애·버그 때 Dawarich 기록 손실. 폰 설정 변경 |

뺀 것:
- OwnTracks 지역(region) 기능: 이벤트가 Dawarich로 가므로 결국 중계가 필요하고, 폰에 장소 등록이 번거로움
- Dawarich 방문(visit) 감지: 백그라운드 작업이라 늦음

사용자가 방식 선택을 Claude에게 맡겼고, A로 정함.

## 동작

1. **조회**: 30초마다 `GET {DAWARICH_URL}/api/v1/points?start_at=<15분 전 ISO>&order=asc&per_page=1000`, 헤더 `Authorization: Bearer {DAWARICH_API_KEY}`, `X-Forwarded-Proto: https` (안 붙이면 Dawarich가 https로 301을 돌려줌)
   - 받는 값: `latitude`, `longitude`, `timestamp`(유닉스 초), `accuracy`(m, 없을 수 있음)
   - 15분 되돌아보기: 재시작이나 Dawarich 잠깐 장애 뒤에도 따라잡게
   - 시간 제한 5초. 실패하면 로그만 남기고 다음 차례에 다시. trip-api의 다른 기능에 영향 없게
2. **언제 돌리나**: 지금이 OES 여행 기간(`users`의 `from`~`to`) 안의 여행 날짜일 때만. 그 밖엔 조회도 안 함
3. **판정 규칙**: 도톤보리처럼 장소가 몰린 곳에서 걸어 지나가기만 한 곳이 찍히지 않게, "멈춤"과 "일정 순서"로 판정. 앱의 "근처 오면 도착 물어보기"(80m 안 1분)는 걷는 속도로도 걸려서 그대로 안 씀
   - 정확도 60m 이하인 점만. 정확도 없는 점은 버림
   - **멈춤**: 연속된 점들이 그 점들의 중심에서 50m 안에 모여 있고, 첫 점과 마지막 점 시각 차이가 기준 이상. 점 3개 이상. 걸어가면 3분에 200m 넘게 움직여서 안 걸림. 15분 안의 멈춘 구간을 모두 봄 (재시작으로 놓친 것도 잡게)
   - 멈춘 중심이 그날(여행 시간대 날짜) 일정 장소 80m 안
   - 계획 도착 시각(그날 지연 반영, 서버 `dayDelay`)의 2시간 전 ~ 1시간 반 뒤인 장소만. 계획 시각 없는 장소는 시간 제한 없음
   - **일정 순서**: "다음 차례" = 그날 마지막으로 도착 기록된 장소 다음 순서 중 아직 도착 안 한 첫 장소 (그날 기록이 없으면 그날 첫 장소부터)
     - 다음 차례 장소: **3분** 멈추면 찍음
     - 그 밖의 장소 (차례를 건너뛰었거나 앞 순서에 빠뜨린 곳): **10분** 멈춰야 찍음
   - 이미 도착 기록이 있는 장소는 건너뜀. 손으로 찍은 것을 덮지 않음
   - 한 멈춤에 후보가 여럿이면 다음 차례 장소 우선, 그다음 계획 시각·거리 가까운 순 (앱과 같은 점수)
   - 예 (순서 A → B → C, C가 A·B 사이 길가): A→B 걷다 C 앞 통과 → 안 찍힘. C 앞에서 신호 대기·줄 서기 3분 → C는 차례가 아니라 10분 필요, 안 찍힘. B 도착 3분 → B 찍힘. 나중에 C 3분 → 이제 차례라 찍힘
   - 대가: 3분 안 되게 머문 곳(사진만 찍고 가는 곳)은 자동으로 안 찍힘. 손으로 찍음
4. **기록**
   - 도착 시각 = 멈춘 구간 첫 점의 시각 (여행 시간대 `HH:MM`). 3분·10분 뒤에 판정돼도 시각은 도착한 순간
   - 도장이 없으면 `setVisited` 먼저, 그다음 `setArrived`. 사용자 `AUTO_ARRIVE_USER`, PIN `AUTO_ARRIVE_PIN`으로 Apps Script 호출 (기존 `gas()`)
   - 결과로 캐시 고치고 친구 화면에 바로 알림 (기존 `patchRecords`, `broadcast`)
   - 같은 장소를 두 번 안 찍게 서버 메모리에 처리한 키 기록 (재시작 뒤엔 "이미 도착 기록 있음"으로 걸러짐)
5. **알림**: OES가 푸시 구독 중이면 "○○ 도착 10:32 자동 기록" 보냄. 틀렸으면 앱의 기존 버튼(되돌리기, 시각 고치기)으로 고침
6. **로그**: 자동 기록 한 건마다 한 줄 (장소, 시각, 거리, 정확도). 좌표 자체는 로그에 안 남김

## 켜고 끄기 (사용자 요청으로 추가)

잘못 찍힐 때 바로 끌 수 있게, OES가 앱 설정에서 켜고 끔.

- 앱 설정 화면 "위치" 아래에 "자동 도착 기록" 칸. 서버에 기능이 설정돼 있고 지금 사용자가 `AUTO_ARRIVE_USER`일 때만 보임
- 스위치 "자동으로 도착 찍기" + 설명 + 마지막 자동 기록 한 줄 (예: "마지막 자동 기록: 도톤보리 10:32")
- 상태는 trip-api 디스크(`DATA_DIR/auto-arrive.json`)에 저장. 재시작해도 유지
- 기본값: Secret을 넣으면 켜짐 (Secret 넣는 것 자체가 켜겠다는 뜻이라서). Claude 판단
- 껐다 다시 켜면 켠 시각 이전 위치는 안 봄 (끈 동안의 멈춤을 나중에 찍지 않게). Claude 판단
- 바꾸려면 OES PIN 필요 (기존 PIN 확인·잠금 그대로). 접속 코드 세션도 필요
- 서버: `GET /api/auto-arrive` → `{ ready, user, on, last }`, `POST /api/auto-arrive {user, pin, on}` → 같은 모양

## 설정 (trip-api Secret `trip-api`에 추가)

- `DAWARICH_URL`: 예 `http://dawarich.dawarich.svc:3000`. 비우면 기능 꺼짐
- `DAWARICH_API_KEY`: OES의 Dawarich API 키 (Dawarich 설정 화면에서 발급)
- `AUTO_ARRIVE_USER`: `OES`
- `AUTO_ARRIVE_PIN`: OES의 PIN. 시트에서 PIN을 바꾸면 여기도 바꿔야 함. 틀리면 로그 남기고 기능 멈춤 (PIN 잠금 피하려고 다시 안 보냄)

## 확인한 것

- istio: trip → dawarich 접속 됨 (위 "현재 상태")
- OwnTracks: Move 모드 (사용자 확인). 판정 빠름
- 사용자가 고른 기준: 다음 차례 3분, 그 밖 10분

## 만드는 사람에게 맡긴 것

- 판정 로직은 순수 함수로 떼서 `node:test`로 테스트 (점 목록 + 일정 + 도착 기록 + 지금 → 기록할 장소·시각)
- 멈춤 묶음에서 GPS가 튀는 점 1~2개를 허용할지는 만드는 사람이 정함 (Claude 판단: 허용하되 묶음 중심 계산에서 뺌)
- 같은 장소를 판정한 뒤 사용자가 되돌리면, 서버 메모리의 처리 기록 때문에 그 서버가 살아 있는 동안은 다시 안 찍음. 재시작 직후 15분 안이면 다시 찍힐 수 있음 (드묾, 받아들임)
- 웹 `geofence.js`는 웹 빌드 안에 있어 api가 못 가져옴. api 쪽에 같은 규칙으로 작게 다시 씀
- 자정 넘김 일정 시각(`25:10` 같은 것) 처리는 기존 `toMin`·`dayStart` 규칙을 따름
