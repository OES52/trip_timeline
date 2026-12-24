// 앱 상태. 화면은 여기 신호(signal)를 읽기만 하고, 바꾸는 건 여기 함수로만
import { signal, computed, effect } from '@preact/signals';
import { fetchData, subscribe, login, ApiError } from './api.js';
import { readCache, writeCache, local, getPin, setPin } from './cache.js';
import { buildView, tripClock } from '../lib/trip.js';
import { overlayOf } from '../lib/ops.js';
import { tokyoNow } from '../lib/time.js';

const USER_KEY = 'trip-user-v1';   // v1과 같은 키 → 고른 사용자가 두 버전에서 이어짐

/** 서버 원본 */
export const raw = signal(null);
/** 고른 사용자 id (없으면 고르기 전) */
export const userId = signal(local.get(USER_KEY));
/**
 * 불러오기 상태
 *  kind: 'loading' 처음 받는 중 / 'fresh' 최신 / 'refreshing' 저장본 보여주며 받는 중
 *        'stale' 연결 안 돼 저장본 / 'locked' 접속 코드 필요 / 'error' 못 불러옴(저장본도 없음)
 */
export const sync = signal({ kind: 'loading', savedAt: '', message: '' });

export const users = computed(() => (raw.value && raw.value.users) || []);
export const user = computed(() => users.value.find(u => u.id === userId.value) || null);
/**
 * 아직 서버에 안 간 기록(도장·도착·지출). 보내는 중인 것도 여기 있다가 성공하면 빠짐
 *  화면은 서버 데이터에 이걸 겹쳐 보여줘서, 누르는 즉시 바뀌고 연결이 없어도 그대로 보임. 보내는 일은 records.js
 */
export const ops = signal([]);
/** 보내기 상태: 'idle' / 'sending' / 'waiting'(연결 안 돼 대기) / 'pin'(PIN을 넣어야 보냄) */
export const sendState = signal('idle');
/** 화면용 보기 (사용자 범위 날짜만 + 색인 + 안 보낸 기록). 데이터 없으면 null */
export const view = computed(() => (raw.value ? buildView(raw.value, user.value, overlayOf(ops.value, userId.value)) : null));

/** 알림 한 줄 (아래쪽에 잠깐). action = { label, fn } 이면 버튼 하나 (되돌리기 등) */
export const toast = signal(null);
let toastSeq = 0;
export function showToast(text, action) {
  toast.value = { id: ++toastSeq, text, action: action || null };
  if (action) lastUndo.value = { id: toastSeq, text, action, at: Date.now() };
}
/**
 * 마지막으로 되돌릴 수 있는 기록 { id, text, action, at }. 토스트가 사라져도 기록 탭에서 10분 동안 되돌릴 수 있게
 *  되돌리면(토스트·기록 탭 어디서든) 비움
 */
export const lastUndo = signal(null);
export const UNDO_KEEP_MS = 10 * 60 * 1000;
export function runToastAction(action) {
  if (lastUndo.value && lastUndo.value.action === action) lastUndo.value = null;
  action.fn();
}

/** 설정 시트가 열려 있는지 (머리줄 내 동그라미, 연결 줄의 "보기"가 엶) */
export const settingsOpen = signal(false);
/** 포켓 역무원 퀵 독 시트 열림 여부 */
export const dockOpen = signal(false);
/** JAPAN 2026 Wrapped 여행 결산 스토리 열림 여부 */
export const wrappedOpen = signal(false);
/** 포켓 나침반 HUD 타겟: null(닫힘) | 'auto'(다음 장소) | "날짜#순서" */
export const compassOpen = signal(null);
/** 가격표 OCR 스캐너 시트: null(닫힘) | { onPick?: fn, targetKey?: string } */
export const ocrOpen = signal(null);

const MINI_BOARD_KEY = 'trip2-mini-board';
/** 여행 중 다른 탭 하단 미니 전광판을 숨길지 ('0' = 숨김, 기본 표시) */
export const miniBoardHidden = signal(local.get(MINI_BOARD_KEY) === '0');
export function setMiniBoardHidden(hide) {
  miniBoardHidden.value = !!hide;
  local.set(MINI_BOARD_KEY, hide ? '0' : '1');
}

/** 떠 있는 입력 창: { kind:'spend'|'arrive', key } / { kind:'pin', id, error } / null */
export const dialog = signal(null);
/** 예약 때문에 PIN을 물을 때 창 첫 줄 */
export const BOOK_PIN_LEAD = '예약번호와 티켓을 보려면 PIN이 필요함';
export function openDialog(d) { dialog.value = d; }
export function closeDialog() { dialog.value = null; }
/**
 * 지우기·건너뛰기 같은 되돌리기 어려운 동작 전 확인 창. 무엇을 하는지 이름을 넣어 묻고, 기본 초점은 취소
 *  { title: '도장 지우기: 오사카 성', body, ok: '도장 지우기', onOk }
 */
export function askConfirm(o) { dialog.value = Object.assign({ kind: 'confirm' }, o); }

/** 도장 찍히는 장면: 방금 도장 찍은 일정 점 키 ("날짜#순서") 또는 null */
export const stampFx = signal(null);
/** 장소 탭에서 열어 둘 장소 시트 (장소 키) */
export const placeOpen = signal(null);
/** 열어 둔 예약 시트 (예약 키) */
export const bookingOpen = signal(null);
/** 보여주기 카드 (장소 키): 일본어 이름·주소를 크게 */
export const showPlace = signal(null);

/** 일본 시각. 20초마다 갱신 (초 단위가 필요한 전광판은 따로 돎) */
export const nt = signal(tokyoNow());
export const nowMs = signal(Date.now());
/** 일정 기준 지금: 전날 일정이 자정을 넘겨 이어지는 동안은 전날 + 24시 넘긴 분 (lib/trip.js tripClock). 지금·다음 계산은 이걸 씀 */
export const tn = computed(() => (view.value ? tripClock(view.value, nt.value) : nt.value));
function tick() { nt.value = tokyoNow(); nowMs.value = Date.now(); }
setInterval(tick, 20000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { tick(); refresh(); } });

let loading = null;
/** 저장본부터 바로 보여주고, 서버에서 최신을 받아 바꿈 */
export function load() {
  if (loading) return loading;
  loading = (async () => {
    if (!raw.value) {
      const c = await readCache();
      if (c && !raw.value) { raw.value = c.data; sync.value = { kind: 'refreshing', savedAt: c.savedAt, message: '' }; }
    }
    await refresh();
  })().finally(() => { loading = null; });
  return loading;
}

let pulling = false, again = false, writes = 0;
/** 기록이나 일정 조정이 서버에 들어간 뒤 부름. 그 전에 받기 시작한 내용은 옛것이라 버리고 다시 받음 */
export function markWritten() { writes += 1; }
/** 서버에서 최신 데이터 받기 */
export async function refresh() {
  if (pulling) { again = true; return; }
  pulling = true;
  const id = userId.value, pin = id ? getPin(id) : '', at = writes;
  try {
    const data = await fetchData(id, pin);
    if (at !== writes) { again = true; return; }
    raw.value = data;
    const savedAt = await writeCache(data);
    sync.value = { kind: 'fresh', savedAt, message: '' };
    startEvents();
  } catch (e) {
    const status = e instanceof ApiError ? e.status : -1;
    if (status === 401) sync.value = { kind: 'locked', savedAt: sync.value.savedAt, message: '' };
    else if (status === 403 && pin) {
      // 시트에서 PIN이 바뀜: 예약 없이라도 최신 일정을 받고, PIN을 다시 물어봄
      setPin(id, '');
      again = true;
      if (!dialog.value) dialog.value = { kind: 'pin', id, error: 'PIN이 바뀐 것 같음. 다시 입력', lead: BOOK_PIN_LEAD };
    }
    else if (raw.value) sync.value = { kind: 'stale', savedAt: sync.value.savedAt, message: e.message };
    else sync.value = {
      kind: 'error', savedAt: '',
      message: navigator.onLine === false || status === 0 ? '서버에 연결이 안 됨. 인터넷을 확인한 뒤 다시 불러오기' : e.message,
    };
  } finally {
    pulling = false;
    if (again) { again = false; refresh(); }
  }
}

let stop = null;
function startEvents() {
  if (stop) return;
  stop = subscribe(v => { if (raw.value && raw.value._v !== v) refresh(); });
}

/** 접속 코드 넣기. 맞으면 다시 불러옴 */
export async function unlock(code) {
  const ok = await login(code);
  if (ok) await refresh();
  return ok;
}

export function chooseUser(id) {
  const changed = id !== userId.value;
  userId.value = id;
  local.set(USER_KEY, id);
  if (changed) refresh();   // 예약은 사람마다 다르게 받음
}

/* ── 지금 보는 곳 (탭·날짜·경로 구간). 주소 #탭/날짜[/구간] 와 맞춤 → 새로고침·뒤로 가기에 그대로
 *  주소에 없으면(홈 화면 아이콘으로 열 때 등) 마지막에 보던 탭·날짜로 ── */
const TABS = ['today', 'plan', 'routes', 'places', 'records'];
const ROUTE_KEY = 'trip2-route';
function parse(text) {
  const [t, d, s] = String(text || '').replace(/^#\/?/, '').split('/');
  if (!TABS.includes(t)) return null;
  return {
    tab: t,
    day: /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : null,
    seg: t === 'routes' && /^(\d+|over)$/.test(s || '') ? s : null,
  };
}
const hashOf = r => '#' + r.tab + (r.day ? '/' + r.day + (r.tab === 'routes' && r.seg ? '/' + r.seg : '') : '');
function parseHash() { return parse(location.hash) || { tab: 'today', day: null, seg: null }; }
const first = parse(location.hash) || parse(local.get(ROUTE_KEY)) || { tab: 'today', day: null, seg: null };
if (!parse(location.hash) && first.tab !== 'today') history.replaceState(null, '', hashOf(first));
export const route = signal(first);
addEventListener('hashchange', () => { route.value = parseHash(); });
effect(() => { local.set(ROUTE_KEY, hashOf(route.value)); });
export function go(tab, day, seg) {
  const nextDay = day === undefined ? route.value.day : day;
  const keepSeg = tab === 'routes' && seg === undefined && route.value.tab === 'routes' && nextDay === route.value.day;
  const next = { tab, day: nextDay, seg: tab === 'routes' ? (keepSeg ? route.value.seg : (seg || null)) : null };
  const hash = hashOf(next);
  // 같은 탭 안에서 날짜·구간만 바꾸는 건 기록에 안 쌓음 (뒤로 가기가 하나씩 되짚지 않게)
  if (next.tab === route.value.tab) { history.replaceState(null, '', hash); route.value = next; }
  else location.hash = hash;
}

/* ── 일정·경로 탭: 타임라인/지도 3단 배치('map'|'half'|'list'), 고른 장소 ── */
const PLAN_VIEW_KEY = 'trip2-plan-view';
const ROUTES_VIEW_KEY = 'trip2-routes-view';
const PLAN_MODES = ['map', 'half', 'list'];
const savedPlanView = local.get(PLAN_VIEW_KEY);
const savedRoutesView = local.get(ROUTES_VIEW_KEY);
/** 좁은 화면에서 일정을 어떻게 볼지: 'map'(지도 크게) | 'half'(반반 40/60) | 'list'(목록 전체). 넓은 화면은 둘을 나란히 보여줘서 안 씀 */
export const planView = signal(PLAN_MODES.includes(savedPlanView) ? savedPlanView : 'half');
export function setPlanView(v) {
  if (!PLAN_MODES.includes(v)) return;
  planView.value = v;
  local.set(PLAN_VIEW_KEY, v);
}
export const routesView = signal(PLAN_MODES.includes(savedRoutesView) ? savedRoutesView : 'half');
export function setRoutesView(v) {
  if (!PLAN_MODES.includes(v)) return;
  routesView.value = v;
  local.set(ROUTES_VIEW_KEY, v);
}
/**
 * 고른 장소 { key: "날짜#순서", from }. from = 어디서 골랐는지
 *  'map' 지도 핀·카드 → 타임라인이 그 줄로 감 / 'list' 타임라인 → 지도가 그 핀으로 감 / 'card' 지도 카드의 앞·다음 → 지도만 움직임
 */
export const picked = signal(null);
export function pick(key, from) { picked.value = key ? { key, from } : null; }

/* ── 장소 탭: 거르기 (마지막 선택 기억) ── */
const PLACES_KEY = 'trip2-places';
function readPlaces() {
  try { const j = JSON.parse(local.get(PLACES_KEY) || 'null'); if (j) return { city: j.city || '', type: j.type || '', scope: j.scope || 'all', q: '' }; } catch (e) { /* 무시 */ }
  return { city: '', type: '', scope: 'all', q: '' };
}
/** { city, type, scope:'all'|'plan'|'extra', q } (검색어는 기억 안 함) */
export const placeFilter = signal(readPlaces());
export function setPlaceFilter(patch) {
  placeFilter.value = Object.assign({}, placeFilter.value, patch);
  const f = placeFilter.value;
  local.set(PLACES_KEY, JSON.stringify({ city: f.city, type: f.type, scope: f.scope }));
}

/** 일정 탭에서 보는 날짜: 주소에 있으면 그날, 없으면 오늘(여행 중) 또는 첫날 */
export const day = computed(() => {
  const v = view.value;
  if (!v || !v.dates.length) return null;
  const d = route.value.day;
  if (d && v.dates.includes(d)) return d;
  return v.dates.includes(tn.value.date) ? tn.value.date : v.dates[0];
});

export { effect };
