import { useEffect, useRef, useState } from 'preact/hooks';
import { DragGesture } from '@use-gesture/vanilla';
import { toast, runToastAction } from '../data/store.js';
import { haptic } from '../lib/fx.js';

/**
 * 아래쪽에 잠깐 뜨는 알림 한 줄. 옆·아래로 밀어 바로 닫기 가능, 남은 시간 바 표시
 *  손가락·마우스가 올라가 있거나 버튼에 초점이 있는 동안은 시간이 멈춤 (바와 실제 타이머가 같이 멈춤)
 */
export function Toast() {
  const t = toast.value;
  const elRef = useRef(null);
  const st = useRef({ timer: 0, hideT: 0, remain: 0, startedAt: 0, running: false, holds: new Set() }).current;
  const [dragging, setDragging] = useState(false);
  const [paused, setPaused] = useState(false);

  const totalMs = t && t.action ? 6000 : 4000;

  useEffect(() => {
    clearTimeout(st.timer);
    clearTimeout(st.hideT);
    setDragging(false);
    setPaused(false);
    st.holds = new Set();
    st.running = false;
    const el = elRef.current;
    if (el) {
      el.style.transition = '';
      el.style.transform = '';
      el.style.opacity = '';
    }
    if (!t) return undefined;

    st.remain = totalMs;
    const startTimer = () => {
      if (st.running) return;
      st.running = true;
      st.startedAt = performance.now();
      st.timer = setTimeout(() => {
        if (toast.value === t) toast.value = null;
      }, st.remain);
    };
    const pauseTimer = () => {
      if (!st.running) return;
      st.running = false;
      clearTimeout(st.timer);
      st.remain = Math.max(0, st.remain - (performance.now() - st.startedAt));
    };
    // 멈출 이유(hover·focus·touch·drag)가 하나라도 있으면 멈춤, 다 없어지면 남은 시간부터 다시
    const hold = (why, on) => {
      if (on) st.holds.add(why); else st.holds.delete(why);
      if (st.holds.size) pauseTimer(); else startTimer();
      setPaused(st.holds.size > 0);
    };
    startTimer();

    if (!el) {
      return () => {
        clearTimeout(st.timer);
        clearTimeout(st.hideT);
      };
    }

    const g = new DragGesture(el, ({ first, active, movement: [mx, my], velocity: [vx, vy], tap, event, cancel }) => {
      if (first && event && event.target && event.target.closest('button')) {
        cancel();
        return;
      }
      if (tap) return;
      if (first) {
        hold('drag', true);
        setDragging(true);
        el.style.transition = 'none';
      }
      if (active) {
        const y = Math.max(-10, my);
        const op = Math.max(0.25, 1 - Math.hypot(mx, Math.max(0, y)) / 180);
        el.style.transform = `translate3d(${mx}px, ${y}px, 0)`;
        el.style.opacity = String(op);
        return;
      }
      setDragging(false);
      const horizDismiss = Math.abs(mx) >= 60 || (Math.abs(mx) >= 24 && Math.abs(vx) >= 0.35);
      const downDismiss = my >= 36 && my > Math.abs(mx);
      if (horizDismiss || (my > 20 && vy > 0.45 && downDismiss)) {
        haptic('tap');
        pauseTimer();
        el.style.transition = 'transform 150ms var(--ease-in), opacity 150ms var(--ease-in)';
        el.style.transform = horizDismiss
          ? `translate3d(${mx >= 0 ? '120%' : '-120%'}, 0, 0)`
          : 'translate3d(0, 120%, 0)';
        el.style.opacity = '0';
        st.hideT = setTimeout(() => { if (toast.value === t) toast.value = null; }, 150);
        return;
      }
      el.style.transition = 'transform 200ms var(--ease), opacity 200ms var(--ease)';
      el.style.transform = '';
      el.style.opacity = '';
      hold('drag', false);
    }, { filterTaps: true, pointer: { touch: true } });

    const onEnter = e => { if (e.pointerType === 'mouse') hold('hover', true); };
    const onLeave = e => { if (e.pointerType === 'mouse') hold('hover', false); };
    const onDown = e => { if (e.pointerType !== 'mouse') hold('touch', true); };
    const onUp = e => { if (e.pointerType !== 'mouse') hold('touch', false); };
    const onFocusIn = () => hold('focus', true);
    const onFocusOut = e => { if (!el.contains(e.relatedTarget)) hold('focus', false); };
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    el.addEventListener('focusin', onFocusIn);
    el.addEventListener('focusout', onFocusOut);

    return () => {
      clearTimeout(st.timer);
      clearTimeout(st.hideT);
      g.destroy();
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      el.removeEventListener('focusin', onFocusIn);
      el.removeEventListener('focusout', onFocusOut);
    };
  }, [t]);

  // 알림 영역은 늘 두고 안의 글만 바꿈 (화면 읽기 프로그램이 새 글을 읽도록)
  return (
    <div class="toast-wrap" role="status" aria-live="polite">
      {t && (
        <div class={'toast' + (dragging ? ' is-dragging' : '') + (paused ? ' is-paused' : '')} key={t.id} ref={elRef}>
          <span>{t.text}</span>
          {t.action && <button type="button" onClick={() => { toast.value = null; runToastAction(t.action); }}>{t.action.label}</button>}
          <i class={'toast-bar' + (t.action ? ' is-act' : '')} style={{ '--toast-ms': totalMs + 'ms' }} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
