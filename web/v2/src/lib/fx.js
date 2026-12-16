// 손맛·감각 유틸리티: 차등 진동, Web Audio 합성 효과음(0KB), View Transitions, 화면 꺼짐 방지, 일본어 TTS
//  Node 테스트 환경에서도 안전하게 돌도록 모든 브라우저 전역 접근을 가드함
import { signal } from '@preact/signals';
import { local } from '../data/cache.js';

const SOUND_KEY = 'trip2-sound';
const HAPTIC_KEY = 'trip2-haptic';

export const soundOn = signal(local.get(SOUND_KEY) !== '0');
export const hapticOn = signal(local.get(HAPTIC_KEY) !== '0');

export function setSoundOn(on) {
  soundOn.value = !!on;
  local.set(SOUND_KEY, on ? '1' : '0');
}

export function setHapticOn(on) {
  hapticOn.value = !!on;
  local.set(HAPTIC_KEY, on ? '1' : '0');
}

const HAPTIC_PATTERNS = {
  tap: 10,
  snap: 10,
  todo: 14,
  arrive: [15, 35, 22],
  stamp: [24, 30, 36],
  gold: [28, 45, 28, 45, 55],
  error: [35, 50, 35],
};

/** 기기 진동 피드백 (지원하지 않거나 꺼져 있으면 조용히 건너뜀) */
export function haptic(kind = 'tap') {
  if (!hapticOn.value || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try { navigator.vibrate(HAPTIC_PATTERNS[kind] || 10); } catch (e) { /* 무시 */ }
}

let audioCtx = null;
function getAudioCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function noiseBurst(ctx, at, dur, filterType, freq, gainLevel) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const flt = ctx.createBiquadFilter();
  flt.type = filterType;
  flt.frequency.setValueAtTime(freq, at);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gainLevel, at);
  g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
  src.connect(flt);
  flt.connect(g);
  g.connect(ctx.destination);
  src.start(at);
  src.stop(at + dur);
}

function tone(ctx, type, f0, f1, at, dur, gainLevel) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, at);
  if (f1 != null && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(gainLevel, at);
  g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
  osc.connect(g);
  g.connect(ctx.destination);
  osc.start(at);
  osc.stop(at + dur + 0.01);
}

/** Web Audio API 마이크로 효과음 ('stamp' | 'gold' | 'arrive' | 'check' | 'flap') */
export function playSound(kind) {
  if (!soundOn.value || typeof window === 'undefined') return;
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    if (kind === 'stamp' || kind === 'gold') {
      tone(ctx, 'triangle', 145, 46, t, 0.09, 0.09);
      noiseBurst(ctx, t, 0.04, 'bandpass', 900, 0.04);
      if (kind === 'gold') {
        tone(ctx, 'sine', 1318.5, null, t + 0.06, 0.32, 0.055);
        tone(ctx, 'sine', 1975.5, null, t + 0.06, 0.32, 0.04);
      }
    } else if (kind === 'arrive' || kind === 'check') {
      tone(ctx, 'sine', 880, null, t, 0.05, 0.045);
      tone(ctx, 'sine', 1318.5, null, t + 0.045, 0.1, 0.05);
    } else if (kind === 'flap') {
      for (let i = 0; i < 3; i++) noiseBurst(ctx, t + i * 0.022, 0.012, 'highpass', 1400, 0.028);
    }
  } catch (e) { /* 오디오 정책 차단 등은 조용히 무시 */ }
}

/** 브라우저 View Transitions API 래퍼 (지원 안 하거나 모션 줄이기면 즉시 실행) */
export function withViewTransition(fn) {
  if (
    typeof document === 'undefined' ||
    typeof document.startViewTransition !== 'function' ||
    (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  ) {
    fn();
    return;
  }
  try {
    const vt = document.startViewTransition(() => { fn(); });
    if (vt && vt.finished) vt.finished.catch(() => {});
  } catch (e) {
    fn();
  }
}

/** 화면 꺼짐 방지(Screen Wake Lock). 해제 함수 반환 */
export function requestWakeLock() {
  if (typeof navigator === 'undefined' || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
    return () => {};
  }
  let dead = false;
  let sentinel = null;
  const acquire = async () => {
    if (dead || document.visibilityState !== 'visible') return;
    try { sentinel = await navigator.wakeLock.request('screen'); } catch (e) { /* 무시 */ }
  };
  const onVis = () => { if (document.visibilityState === 'visible' && !sentinel) acquire(); };
  acquire();
  document.addEventListener('visibilitychange', onVis);
  return () => {
    dead = true;
    document.removeEventListener('visibilitychange', onVis);
    if (sentinel) { sentinel.release().catch(() => {}); sentinel = null; }
  };
}

/** 일본어 음성 읽기 (이미 읽는 중이면 멈춤). 읽기 시작했으면 true */
export function speakJa(text, onEnd) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return false;
  const synth = window.speechSynthesis;
  if (synth.speaking) {
    synth.cancel();
    if (onEnd) onEnd();
    return false;
  }
  try {
    synth.cancel();
    const u = new SpeechSynthesisUtterance(String(text));
    u.lang = 'ja-JP';
    u.rate = 0.92;
    u.onend = () => { if (onEnd) onEnd(); };
    u.onerror = () => { if (onEnd) onEnd(); };
    synth.speak(u);
    return true;
  } catch (e) {
    if (onEnd) onEnd();
    return false;
  }
}
