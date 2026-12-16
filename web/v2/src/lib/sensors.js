// 기기 방향 센서(자이로스코프 기울기 & 나침반 방위각) 순수 계산 + 브라우저 구독기
//  - 순수 계산 함수(tiltToFoil, extractHeading, smoothAngle, relativeBearing, directionCue)는 Node 테스트 가능
//  - 브라우저는 ref-count 기반으로 필요할 때만 리스너를 붙이고 닫히면 해제해 배터리 절약
import { signal } from '@preact/signals';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const norm360 = deg => ((Number(deg) % 360) + 360) % 360;

/**
 * 기기 기울기(beta 앞뒤, gamma 좌우) → 금박 홀로그램 반사 좌표
 * @param beta 앞뒤 기울기(도). 손에 들고 보는 기본 각도 ~45°
 * @param gamma 좌우 기울기(도). -45° ~ +45°
 * @param baselineBeta 기준 앞뒤 각도 (기본 45°)
 */
export function tiltToFoil(beta, gamma, baselineBeta = 45) {
  const b = Number.isFinite(beta) ? beta : baselineBeta;
  const g = Number.isFinite(gamma) ? gamma : 0;
  const nx = clamp(g / 35, -1, 1);
  const ny = clamp((b - baselineBeta) / 32, -1, 1);
  const rx = Number((-ny * 14).toFixed(1));
  const ry = Number((nx * 14).toFixed(1));
  const sx = Math.round(50 + nx * 42);
  const sy = Math.round(50 + ny * 42);
  const angle = Math.round(norm360(125 + nx * 55 - ny * 35));
  return { nx, ny, rx, ry, sx, sy, angle };
}

/**
 * DeviceOrientationEvent → 진북/자북 기준 나침반 방위각(0=북, 90=동, 180=남, 270=서)
 *  - iOS Safari: webkitCompassHeading (0~360 시계 방향)
 *  - Android/표준: alpha(반시계) → (360 - alpha + screenAngle) % 360
 */
export function extractHeading(ev, screenAngle = 0) {
  if (!ev || typeof ev !== 'object') return null;
  if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading)) {
    return norm360(ev.webkitCompassHeading);
  }
  if (typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
    return norm360(360 - ev.alpha + (Number(screenAngle) || 0));
  }
  return null;
}

/** 최단 호를 따라 방위각 부드럽게 보간 (359° ↔ 0° 경계 튐 방지) */
export function smoothAngle(cur, target, factor = 0.25) {
  if (cur == null || !Number.isFinite(cur)) return norm360(target);
  const diff = ((target - cur + 540) % 360) - 180;
  return norm360(cur + diff * clamp(factor, 0, 1));
}

/** 목적지 방위각 - 내 기기 방위각 → -180°..+180° (0=정면, +90=오른쪽, -90=왼쪽) */
export function relativeBearing(targetDeg, headingDeg) {
  if (!Number.isFinite(targetDeg) || !Number.isFinite(headingDeg)) return 0;
  const d = ((targetDeg - headingDeg + 540) % 360) - 180;
  return d === -180 ? 180 : d;
}

/** 상대 각도 → 보행자용 한글 방향 안내 */
export function directionCue(relDeg) {
  const a = Math.abs(relDeg);
  if (a <= 18) return '정면 직진';
  if (relDeg > 18 && relDeg <= 65) return '오른쪽 앞';
  if (relDeg > 65 && relDeg <= 125) return '오른쪽으로';
  if (relDeg < -18 && relDeg >= -65) return '왼쪽 앞';
  if (relDeg < -65 && relDeg >= -125) return '왼쪽으로';
  return '뒤돌아서';
}

/* ── 브라우저 센서 상태·구독 ── */

const hasWin = typeof window !== 'undefined';
const hasSensor = hasWin && ('DeviceOrientationEvent' in window);
const needsIOSPerm = () => hasSensor && typeof window.DeviceOrientationEvent.requestPermission === 'function';

/** 'none' 미지원 | 'idle' 대기(iOS 권한 필요 등) | 'on' 동작 중 | 'denied' 거부됨 */
export const sensorState = signal(!hasSensor ? 'none' : needsIOSPerm() ? 'idle' : 'idle');
/** 자이로 기울기 홀로그램 상태 */
export const tilt = signal({ rx: 0, ry: 0, sx: 50, sy: 50, angle: 125, active: false });
/** 나침반 방위각(0=북, 90=동) 또는 null */
export const heading = signal(null);

export const sensorNeedsPrompt = () => needsIOSPerm() && sensorState.value !== 'on';

let refs = 0;
let attached = false;
let baseline = null;
let hasAbsolute = false;
let smoothHead = null;

function screenRot() {
  if (!hasWin) return 0;
  if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
    return window.screen.orientation.angle;
  }
  return typeof window.orientation === 'number' ? window.orientation : 0;
}

function onOrientation(ev, isAbs) {
  if (isAbs) hasAbsolute = true;
  if (!isAbs && hasAbsolute && typeof ev.webkitCompassHeading !== 'number') return;

  const h = extractHeading(ev, screenRot());
  if (h != null) {
    smoothHead = smoothAngle(smoothHead, h, 0.24);
    heading.value = smoothHead;
  }

  if (typeof ev.beta === 'number' && typeof ev.gamma === 'number') {
    if (baseline == null) baseline = clamp(ev.beta, 20, 70);
    const f = tiltToFoil(ev.beta, ev.gamma, baseline);
    tilt.value = Object.assign(f, { active: true });
  }
}

const onAbs = e => onOrientation(e, true);
const onRel = e => onOrientation(e, false);

function attach() {
  if (!hasSensor || attached) return;
  attached = true;
  baseline = null;
  hasAbsolute = false;
  window.addEventListener('deviceorientationabsolute', onAbs, true);
  window.addEventListener('deviceorientation', onRel, true);
  sensorState.value = 'on';
}

function detach() {
  if (!hasWin || !attached) return;
  attached = false;
  window.removeEventListener('deviceorientationabsolute', onAbs, true);
  window.removeEventListener('deviceorientation', onRel, true);
  tilt.value = { rx: 0, ry: 0, sx: 50, sy: 50, angle: 125, active: false };
}

/** 사용자 제스처(클릭) 안에서 호출: iOS 13+ 권한 요청 포함 센서 시작 */
export async function enableSensors() {
  if (!hasSensor) { sensorState.value = 'none'; return false; }
  if (needsIOSPerm()) {
    try {
      const res = await window.DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') { sensorState.value = 'denied'; return false; }
    } catch (e) {
      sensorState.value = 'denied';
      return false;
    }
  }
  attach();
  return true;
}

/** 컴포넌트 마운트 시 구독 (권한 프롬프트 불필요 환경이면 즉시 시작) */
export function acquireSensors() {
  refs += 1;
  if (hasSensor && (!needsIOSPerm() || sensorState.value === 'on')) attach();
  return () => {
    refs = Math.max(0, refs - 1);
    if (refs === 0) detach();
  };
}
