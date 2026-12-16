// 화면 테마 ('system' | 'light' | 'dark'): 기기 설정 따르기 / 야외용 밝게 / 야간용 어둡게 고정
import { signal, computed } from '@preact/signals';
import { local } from '../data/cache.js';

const THEME_KEY = 'trip2-theme';
export const THEME_MODES = [
  { id: 'system', label: '기기 설정' },
  { id: 'light', label: '밝게 (야외)' },
  { id: 'dark', label: '어둡게 (야간)' },
];

const saved = local.get(THEME_KEY);
export const theme = signal(THEME_MODES.some(m => m.id === saved) ? saved : 'system');

const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;
const sysDark = signal(mq ? mq.matches : false);

export const darkTheme = computed(() => theme.value === 'dark' || (theme.value === 'system' && sysDark.value));

export function syncDomTheme() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const mode = theme.value;
  if (mode === 'light' || mode === 'dark') root.setAttribute('data-theme', mode);
  else root.removeAttribute('data-theme');

  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach(m => {
    if (mode === 'system') {
      const med = m.getAttribute('media') || '';
      m.setAttribute('content', med.indexOf('dark') >= 0 ? '#18202C' : '#FFFFFF');
    } else {
      m.setAttribute('content', mode === 'dark' ? '#18202C' : '#FFFFFF');
    }
  });
}

if (mq) {
  const onChange = e => { sysDark.value = e.matches; syncDomTheme(); };
  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
  else if (typeof mq.addListener === 'function') mq.addListener(onChange);
}
syncDomTheme();

export function setTheme(mode) {
  const next = THEME_MODES.some(m => m.id === mode) ? mode : 'system';
  theme.value = next;
  local.set(THEME_KEY, next === 'system' ? null : next);
  syncDomTheme();
}
