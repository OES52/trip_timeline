// 화면 테마 ('system' | 'sun' | 'light' | 'dark')
//  기기 설정 따르기 / 해 지면 어둡게(그날 일정 위치의 일출·일몰 기준) / 야외용 밝게 / 야간용 어둡게 고정
import { signal, computed } from '@preact/signals';
import { local } from '../data/cache.js';
import { tokyoNow } from './time.js';
import { sunriseMin, sunsetMin } from './sun.js';

const THEME_KEY = 'trip2-theme';
export const THEME_MODES = [
  { id: 'system', label: '기기 설정' },
  { id: 'sun', label: '해 지면 어둡게' },
  { id: 'light', label: '밝게 (야외)' },
  { id: 'dark', label: '어둡게 (야간)' },
];

const saved = local.get(THEME_KEY);
export const theme = signal(THEME_MODES.some(m => m.id === saved) ? saved : 'system');

const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;
const sysDark = signal(mq ? mq.matches : false);

/* ── 해 지면 어둡게: 위치는 그날 일정의 첫 장소 (setSunPlace), 없으면 도쿄 ── */
const place = signal({ lat: 35.681, lng: 139.767 });
const clock = signal(tokyoNow());

/** 일출 전·일몰 뒤면 true (일본 시간 기준). 순수 함수라 테스트 가능 */
export function isNight(now, lat, lng, tz = 540) {
  const rise = sunriseMin(now.date, lat, lng, tz);
  const set = sunsetMin(now.date, lat, lng, tz);
  if (rise == null || set == null) return false;
  return now.min < rise || now.min >= set;
}
const sunDark = computed(() => isNight(clock.value, place.value.lat, place.value.lng));

/** 오늘 있는 곳 알려 주기 (app.jsx가 일정이 바뀔 때 부름) */
export function setSunPlace(lat, lng) {
  if (lat == null || lng == null || isNaN(lat) || isNaN(lng)) return;
  const p = place.peek();
  if (Math.abs(p.lat - lat) < 0.05 && Math.abs(p.lng - lng) < 0.05) return;
  place.value = { lat: Number(lat), lng: Number(lng) };
  syncDomTheme();
}

export const darkTheme = computed(() => {
  const m = theme.value;
  if (m === 'dark') return true;
  if (m === 'light') return false;
  if (m === 'sun') return sunDark.value;
  return sysDark.value;
});

export function syncDomTheme() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const mode = theme.value;
  // 기기 설정이면 CSS 미디어 쿼리에 맡기고, 나머지는 밝게/어둡게를 직접 박음
  if (mode === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', darkTheme.value ? 'dark' : 'light');

  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach(m => {
    if (mode === 'system') {
      const med = m.getAttribute('media') || '';
      m.setAttribute('content', med.indexOf('dark') >= 0 ? '#18202C' : '#FFFFFF');
    } else {
      m.setAttribute('content', darkTheme.value ? '#18202C' : '#FFFFFF');
    }
  });
}

if (mq) {
  const onChange = e => { sysDark.value = e.matches; syncDomTheme(); };
  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
  else if (typeof mq.addListener === 'function') mq.addListener(onChange);
}
if (typeof window !== 'undefined') {
  // 1분마다 시각을 갱신해 일출·일몰을 넘으면 바꿈 (해 지면 어둡게 모드일 때만 실제로 달라짐)
  setInterval(() => {
    clock.value = tokyoNow();
    if (theme.peek() === 'sun') syncDomTheme();
  }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    clock.value = tokyoNow();
    if (theme.peek() === 'sun') syncDomTheme();
  });
}
syncDomTheme();

export function setTheme(mode) {
  const next = THEME_MODES.some(m => m.id === mode) ? mode : 'system';
  theme.value = next;
  local.set(THEME_KEY, next === 'system' ? null : next);
  syncDomTheme();
}
