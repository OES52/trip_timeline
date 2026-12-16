// Preact UI 훅: AutoAnimate 리스트 모션, 화면 꺼짐 방지(Wake Lock)
import { useCallback, useEffect, useRef } from 'preact/hooks';
import autoAnimate from '@formkit/auto-animate';
import { requestWakeLock } from '../lib/fx.js';

/** 부모 DOM ref에 연결하면 자식 추가·제거·재배치가 FLIP 애니메이션으로 부드럽게 움직임 */
export function useAutoAnimate(options) {
  const ctl = useRef(null);
  const optsRef = useRef(options);
  optsRef.current = options;
  return useCallback(el => {
    if (ctl.current && typeof ctl.current.destroy === 'function') {
      try { ctl.current.destroy(); } catch (e) { /* 무시 */ }
      ctl.current = null;
    }
    if (!el) return;
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    ctl.current = autoAnimate(el, Object.assign({ duration: 180, easing: 'cubic-bezier(.2, .7, .2, 1)' }, optsRef.current));
  }, []);
}

/** 시트가 열려 있는 동안 화면이 꺼지지 않도록 유지 */
export function useWakeLock(active = true) {
  useEffect(() => {
    if (!active) return undefined;
    return requestWakeLock();
  }, [active]);
}
