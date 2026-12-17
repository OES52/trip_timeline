// 손맛·감각 유틸리티: 차등 진동, Web Audio 합성 효과음(0KB), View Transitions, 화면 꺼짐 방지, 일본어 TTS
//  Node 테스트 환경에서도 안전하게 돌도록 모든 브라우저 전역 접근을 가드함
import { signal } from '@preact/signals';
import { local } from '../data/cache.js';

const SOUND_KEY = 'trip2-sound';
const HAPTIC_KEY = 'trip2-haptic';
const CHIME_KEY = 'trip2-chime';
const BOARD_KEY = 'trip2-board-skin';

export const BOARD_SKINS = [
  { id: 'led', label: '현대 JR LED' },
  { id: 'solari', label: '클래식 솔라리 플랩' },
];

export const CHIME_THEMES = [
  { id: 'simple', label: '짧은 기본음' },
  { id: 'jr', label: 'JR 발차 벨' },
  { id: 'express', label: '특급 차내 차임' },
];
// 기본은 짧은 기본음: 전철 안·식당처럼 조용해야 하는 곳에서 긴 벨이 울리지 않게 (긴 벨은 설정에서 고름)
const CHIME_DEFAULT = 'simple';

export const soundOn = signal(local.get(SOUND_KEY) !== '0');
export const hapticOn = signal(local.get(HAPTIC_KEY) !== '0');
const savedChime = local.get(CHIME_KEY);
export const chimeTheme = signal(CHIME_THEMES.some(x => x.id === savedChime) ? savedChime : CHIME_DEFAULT);
const savedBoard = local.get(BOARD_KEY);
export const boardSkin = signal(BOARD_SKINS.some(x => x.id === savedBoard) ? savedBoard : 'led');

export function setSoundOn(on) {
  soundOn.value = !!on;
  local.set(SOUND_KEY, on ? '1' : '0');
}

export function setHapticOn(on) {
  hapticOn.value = !!on;
  local.set(HAPTIC_KEY, on ? '1' : '0');
}

export function setChimeTheme(id) {
  const next = CHIME_THEMES.some(x => x.id === id) ? id : CHIME_DEFAULT;
  chimeTheme.value = next;
  local.set(CHIME_KEY, next);
}

export function setBoardSkin(id) {
  const next = BOARD_SKINS.some(x => x.id === id) ? id : 'led';
  boardSkin.value = next;
  local.set(BOARD_KEY, next);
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

function bellNote(ctx, freq, at, dur, gainLevel) {
  const fund = ctx.createOscillator();
  const g = ctx.createGain();
  fund.type = 'sine';
  fund.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gainLevel, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0006, at + dur);
  fund.connect(g);
  g.connect(ctx.destination);
  fund.start(at);
  fund.stop(at + dur + 0.02);

  const harm = ctx.createOscillator();
  const hg = ctx.createGain();
  harm.type = 'sine';
  harm.frequency.setValueAtTime(freq * 2, at);
  hg.gain.setValueAtTime(0.0001, at);
  hg.gain.linearRampToValueAtTime(gainLevel * 0.2, at + 0.006);
  hg.gain.exponentialRampToValueAtTime(0.0005, at + dur * 0.7);
  harm.connect(hg);
  hg.connect(ctx.destination);
  harm.start(at);
  harm.stop(at + dur * 0.7 + 0.02);
}

/** Web Audio API 마이크로 효과음 ('stamp' | 'gold' | 'arrive' | 'depart' | 'check' | 'flap') */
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
    } else if (kind === 'depart') {
      const theme = chimeTheme.value;
      if (theme === 'jr') {
        bellNote(ctx, 783.99, t, 0.24, 0.055);
        bellNote(ctx, 987.77, t + 0.13, 0.24, 0.055);
        bellNote(ctx, 1174.66, t + 0.26, 0.26, 0.055);
        bellNote(ctx, 1567.98, t + 0.40, 0.52, 0.06);
        bellNote(ctx, 783.99, t + 0.40, 0.62, 0.022);
        bellNote(ctx, 987.77, t + 0.40, 0.62, 0.022);
        bellNote(ctx, 1174.66, t + 0.40, 0.62, 0.022);
      } else if (theme === 'express') {
        bellNote(ctx, 587.33, t, 0.26, 0.055);
        bellNote(ctx, 739.99, t + 0.17, 0.26, 0.055);
        bellNote(ctx, 880.00, t + 0.34, 0.28, 0.055);
        bellNote(ctx, 1174.66, t + 0.52, 0.58, 0.06);
      } else {
        tone(ctx, 'sine', 880, null, t, 0.05, 0.045);
        tone(ctx, 'sine', 1318.5, null, t + 0.045, 0.1, 0.05);
      }
    } else if (kind === 'arrive' || kind === 'check') {
      tone(ctx, 'sine', 880, null, t, 0.05, 0.045);
      tone(ctx, 'sine', 1318.5, null, t + 0.045, 0.1, 0.05);
    } else if (kind === 'flap') {
      if (boardSkin.value === 'solari') {
        for (let i = 0; i < 4; i++) {
          const at = t + i * 0.032;
          noiseBurst(ctx, at, 0.016, 'bandpass', 1800, 0.04);
          tone(ctx, 'triangle', 260, 110, at, 0.026, 0.032);
        }
      } else {
        for (let i = 0; i < 3; i++) noiseBurst(ctx, t + i * 0.022, 0.012, 'highpass', 1400, 0.028);
      }
    }
  } catch (e) { /* 오디오 정책 차단 등은 조용히 무시 */ }
}

/**
 * 브라우저 View Transitions API 래퍼 (지원 안 하거나 모션 줄이기면 즉시 실행)
 * @param fn 상태 변경 콜백
 * @param opts { kind?: 'ripple'|'tab-next'|'tab-prev', event?: Event, x?: number, y?: number }
 */
export function withViewTransition(fn, opts) {
  if (
    typeof document === 'undefined' ||
    typeof document.startViewTransition !== 'function' ||
    document.documentElement.hasAttribute('data-lite') ||
    (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  ) {
    fn();
    return;
  }
  const root = document.documentElement;
  const kind = opts && opts.kind ? String(opts.kind) : '';
  if (kind === 'ripple') {
    let x = typeof opts.x === 'number' ? opts.x : window.innerWidth / 2;
    let y = typeof opts.y === 'number' ? opts.y : window.innerHeight / 2;
    const ev = opts.event;
    if (ev && typeof ev.clientX === 'number' && (ev.clientX || ev.clientY)) {
      x = ev.clientX;
      y = ev.clientY;
    } else if (ev && ev.currentTarget && ev.currentTarget.getBoundingClientRect) {
      const r = ev.currentTarget.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    }
    const maxR = Math.ceil(Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)));
    root.style.setProperty('--vt-x', Math.round(x) + 'px');
    root.style.setProperty('--vt-y', Math.round(y) + 'px');
    root.style.setProperty('--vt-r', maxR + 'px');
  }
  if (kind) root.dataset.vt = kind;
  const clean = () => {
    if (kind && root.dataset.vt === kind) delete root.dataset.vt;
  };
  try {
    const vt = document.startViewTransition(() => { fn(); });
    if (vt && vt.finished) vt.finished.then(clean, clean);
    else clean();
  } catch (e) {
    clean();
    fn();
  }
}

/**
 * 누른 요소가 다음 화면의 같은 대상으로 날아가듯 이어지는 전환 (View Transitions의 이름 붙인 요소)
 *  from: 누른 요소, findTo: 화면이 바뀐 뒤 대상 요소를 찾는 함수, fn: 화면을 바꾸는 일
 *  지원 안 하거나 움직임 줄이기면 그냥 바로 바꿈. 대상이 안 나타나면 화면 전체 교차 페이드로 끝남
 */
export function withMorph(from, findTo, fn) {
  const reduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function' || reduced || !from || document.documentElement.hasAttribute('data-lite')) { fn(); return; }
  const NAME = 'trip-morph';
  let to = null;
  from.style.viewTransitionName = NAME;
  try {
    const vt = document.startViewTransition(async () => {
      from.style.viewTransitionName = '';
      fn();
      // Preact가 새 화면을 그릴 때까지 잠깐씩 기다리며 대상을 찾음 (렌더링이 멈춘 동안이라 rAF 대신 setTimeout)
      for (let i = 0; i < 12 && !to; i++) {
        await new Promise(r => setTimeout(r, i < 4 ? 0 : 16));
        to = findTo();
      }
      if (to) to.style.viewTransitionName = NAME;
    });
    const clean = () => { if (to) to.style.viewTransitionName = ''; from.style.viewTransitionName = ''; };
    if (vt && vt.finished) vt.finished.then(clean, clean);
  } catch (e) {
    from.style.viewTransitionName = '';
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
