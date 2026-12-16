// 화면 테마('system'|'sun'|'light'|'dark') + T1 도시 자동 싱크 + C5 시간대 하늘 광원 + C8 글자 크기 3단
import { signal, computed } from '@preact/signals';
import { local } from '../data/cache.js';
import { tokyoNow } from './time.js';
import { sunriseMin, sunsetMin } from './sun.js';

const THEME_KEY = 'trip2-theme';
const CITY_SYNC_KEY = 'trip2-city-sync';
const SCALE_KEY = 'trip2-font-scale';

export const THEME_MODES = [
  { id: 'system', label: '기기 설정' },
  { id: 'sun', label: '해 지면 어둡게' },
  { id: 'light', label: '밝게 (야외)' },
  { id: 'dark', label: '어둡게 (야간)' },
  { id: 'oled', label: 'OLED 순흑' },
];

export const FONT_SCALES = [
  { id: 'md', label: '기본' },
  { id: 'lg', label: '크게' },
  { id: 'xl', label: '왕크게' },
];

const saved = local.get(THEME_KEY);
export const theme = signal(THEME_MODES.some(m => m.id === saved) ? saved : 'system');

/** T1: 오늘/선택 날짜의 도시색을 앱 전체에 은은하게 물들이는 자동 싱크 (기본 켜짐) */
export const citySync = signal(local.get(CITY_SYNC_KEY) !== '0');
export const cityAccent = signal('');

/** C8: 글자 크기 3단 ('md' 기본 | 'lg' 크게 | 'xl' 왕크게) */
const savedScale = local.get(SCALE_KEY);
export const fontScale = signal(FONT_SCALES.some(s => s.id === savedScale) ? savedScale : 'md');

const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;
const sysDark = signal(mq ? mq.matches : false);

/* ── 일출·일몰 기반 밤 판정 & 시간대 하늘 광원 (C5) ── */
const place = signal({ lat: 35.681, lng: 139.767 });
const clock = signal(tokyoNow());

/** 일출 전·일몰 뒤면 true (일본 시간 기준). 순수 함수라 테스트 가능 */
export function isNight(now, lat, lng, tz = 540) {
  const rise = sunriseMin(now.date, lat, lng, tz);
  const set = sunsetMin(now.date, lat, lng, tz);
  if (rise == null || set == null) return false;
  return now.min < rise || now.min >= set;
}

/**
 * 시간대별 하늘 단계 ('dawn' 여명 | 'day' 낮 | 'golden' 노을 | 'night' 밤)
 * @param now { date, min } (tokyoNow)
 */
export function skyPhaseOf(now, lat, lng, tz = 540) {
  if (!now || now.min == null) return 'day';
  const m = ((now.min % 1440) + 1440) % 1440;
  const rise = sunriseMin(now.date, lat, lng, tz) ?? 390;
  const set = sunsetMin(now.date, lat, lng, tz) ?? 1050;
  if (m >= rise - 40 && m <= rise + 45) return 'dawn';
  if (m > rise + 45 && m < set - 55) return 'day';
  if (m >= set - 55 && m <= set + 25) return 'golden';
  return 'night';
}

const sunDark = computed(() => isNight(clock.value, place.value.lat, place.value.lng));
export const skyPhase = computed(() => skyPhaseOf(clock.value, place.value.lat, place.value.lng));

/** 오늘 있는 곳 알려 주기 (app.jsx가 일정이 바뀔 때 부름) */
export function setSunPlace(lat, lng) {
  if (lat == null || lng == null || isNaN(lat) || isNaN(lng)) return;
  const p = place.peek();
  if (Math.abs(p.lat - lat) < 0.05 && Math.abs(p.lng - lng) < 0.05) return;
  place.value = { lat: Number(lat), lng: Number(lng) };
  syncDomTheme();
}

export function setCitySync(on) {
  citySync.value = !!on;
  local.set(CITY_SYNC_KEY, on ? '1' : '0');
  syncDomTheme();
}

export function setCityAccent(color) {
  const c = String(color || '').trim();
  if (cityAccent.peek() === c) return;
  cityAccent.value = c;
  syncDomTheme();
}

export function setFontScale(id) {
  if (!FONT_SCALES.some(s => s.id === id)) return;
  fontScale.value = id;
  local.set(SCALE_KEY, id === 'md' ? null : id);
  syncDomTheme();
}

export const darkTheme = computed(() => {
  const m = theme.value;
  if (m === 'dark' || m === 'oled') return true;
  if (m === 'light') return false;
  if (m === 'sun') return sunDark.value;
  return sysDark.value;
});

export function syncDomTheme() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const mode = theme.value;
  if (mode === 'system') root.removeAttribute('data-theme');
  else if (mode === 'oled') root.setAttribute('data-theme', 'oled');
  else root.setAttribute('data-theme', darkTheme.value ? 'dark' : 'light');

  // C5: 시간대 하늘 광원
  root.setAttribute('data-sky', skyPhase.value);

  // T1: 도시 자동 싱크
  if (citySync.value && cityAccent.value) {
    root.setAttribute('data-city-sync', 'on');
    root.style.setProperty('--city-accent', cityAccent.value);
  } else {
    root.removeAttribute('data-city-sync');
    root.style.removeProperty('--city-accent');
  }

  // C8: 글자 크기 3단 프리셋
  if (fontScale.value === 'md') root.removeAttribute('data-scale');
  else root.setAttribute('data-scale', fontScale.value);

  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach(m => {
    if (mode === 'system') {
      const med = m.getAttribute('media') || '';
      m.setAttribute('content', med.indexOf('dark') >= 0 ? '#18202C' : '#FFFFFF');
    } else if (mode === 'oled') {
      m.setAttribute('content', '#000000');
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
  setInterval(() => {
    clock.value = tokyoNow();
    syncDomTheme();
  }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    clock.value = tokyoNow();
    syncDomTheme();
  });
}
syncDomTheme();

export function setTheme(mode) {
  const next = THEME_MODES.some(m => m.id === mode) ? mode : 'system';
  theme.value = next;
  local.set(THEME_KEY, next === 'system' ? null : next);
  syncDomTheme();
}
