// 절전 모드: 무거운 화면 효과(블러 유리, 회전 광택, 스크롤 연출, 화면 전환, 3D 랜드마크)를 끔
//  'auto' = 배터리 20% 이하이면서 충전 중이 아닐 때, 또는 기기의 데이터 절약이 켜져 있을 때 켬
//  배터리 잔량은 안드로이드 크롬·삼성 인터넷만 알려 줌 (아이폰 사파리는 안 알려 줘서 자동은 데이터 절약만 봄)
import { signal, computed, effect } from '@preact/signals';
import { local } from '../data/cache.js';

const KEY = 'trip2-lite';
export const LITE_LOW = 0.2;

export const LITE_MODES = [
  { id: 'auto', label: '자동' },
  { id: 'on', label: '항상 켜기' },
  { id: 'off', label: '끄기' },
];

const saved = local.get(KEY);
export const liteMode = signal(LITE_MODES.some(m => m.id === saved) ? saved : 'auto');

/** 배터리 { level: 0~1, charging } (모르면 null) */
export const battery = signal(null);
const saveData = signal(
  typeof navigator !== 'undefined' && !!(navigator.connection && navigator.connection.saveData)
);

/** 절전을 켤지. 순수 함수라 테스트 가능 */
export function isLite(mode, bat, dataSaver) {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  if (dataSaver) return true;
  return !!(bat && !bat.charging && typeof bat.level === 'number' && bat.level <= LITE_LOW);
}

/** 설정 화면에 보여 줄 지금 상태 한 줄 */
export function liteReason(mode, bat, dataSaver) {
  if (mode === 'on') return '항상 켜 둠';
  if (mode === 'off') return '꺼 둠';
  if (dataSaver) return '기기의 데이터 절약이 켜져 있어서 켜짐';
  if (!bat) return '이 기기는 배터리 잔량을 안 알려 줌. 자동은 데이터 절약 설정만 봄';
  const pct = Math.round(bat.level * 100) + '%';
  if (bat.charging) return '배터리 ' + pct + ' · 충전 중이라 꺼짐';
  return bat.level <= LITE_LOW ? '배터리 ' + pct + '라 켜짐' : '배터리 ' + pct + ' · 20% 이하가 되면 켜짐';
}

export const liteOn = computed(() => isLite(liteMode.value, battery.value, saveData.value));
export const liteNote = computed(() => liteReason(liteMode.value, battery.value, saveData.value));

export function setLiteMode(id) {
  if (!LITE_MODES.some(m => m.id === id)) return;
  liteMode.value = id;
  local.set(KEY, id === 'auto' ? null : id);
}

/** 지금 절전 중인지 (화면 전환처럼 신호 밖에서 바로 물을 때) */
export function liteNow() {
  return liteOn.peek();
}

if (typeof document !== 'undefined') {
  effect(() => {
    document.documentElement.toggleAttribute('data-lite', liteOn.value);
  });
}

if (typeof navigator !== 'undefined') {
  if (typeof navigator.getBattery === 'function') {
    navigator.getBattery().then(b => {
      const upd = () => { battery.value = { level: b.level, charging: b.charging }; };
      upd();
      b.addEventListener('levelchange', upd);
      b.addEventListener('chargingchange', upd);
    }).catch(() => { /* 못 읽으면 자동은 데이터 절약만 봄 */ });
  }
  const c = navigator.connection;
  if (c && typeof c.addEventListener === 'function') {
    c.addEventListener('change', () => { saveData.value = !!c.saveData; });
  }
}
