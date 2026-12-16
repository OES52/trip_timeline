import { useEffect, useRef, useState } from 'preact/hooks';
import { DragGesture } from '@use-gesture/vanilla';
import { toast } from '../data/store.js';
import { haptic } from '../lib/fx.js';

/** 아래쪽에 잠깐 뜨는 알림 한 줄. 옆·아래로 밀어 바로 닫기 가능, 남은 시간 바 표시 */
export function Toast() {
  const t = toast.value;
  const elRef = useRef(null);
  const st = useRef({ timer: 0, hideT: 0, remain: 0, startedAt: 0 }).current;
  const [dragging, setDragging] = useState(false);

  const totalMs = t && t.action ? 6000 : 4000;

  useEffect(() => {
    clearTimeout(st.timer);
    clearTimeout(st.hideT);
    setDragging(false);
    const el = elRef.current;
    if (el) {
      el.style.transition = '';
      el.style.transform = '';
      el.style.opacity = '';
    }
    if (!t) return undefined;

    st.remain = totalMs;
    const startTimer = () => {
      clearTimeout(st.timer);
      st.startedAt = performance.now();
      st.timer = setTimeout(() => {
        if (toast.value === t) toast.value = null;
      }, st.remain);
    };
    const pauseTimer = () => {
      clearTimeout(st.timer);
      st.remain = Math.max(0, st.remain - (performance.now() - st.startedAt));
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
        pauseTimer();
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
        clearTimeout(st.timer);
        el.style.transition = 'transform 150ms var(--ease), opacity 150ms var(--ease)';
        el.style.transform = horizDismiss
          ? `translate3d(${mx >= 0 ? '120%' : '-120%'}, 0, 0)`
          : 'translate3d(0, 120%, 0)';
        el.style.opacity = '0';
        st.hideT = setTimeout(() => { if (toast.value === t) toast.value = null; }, 150);
        return;
      }
      el.style.transition = 'transform 180ms var(--ease), opacity 180ms var(--ease)';
      el.style.transform = '';
      el.style.opacity = '';
      startTimer();
    }, { filterTaps: true, pointer: { touch: true } });

    return () => {
      clearTimeout(st.timer);
      clearTimeout(st.hideT);
      g.destroy();
    };
  }, [t]);

  // 알림 영역은 늘 두고 안의 글만 바꿈 (화면 읽기 프로그램이 새 글을 읽도록)
  return (
    <div class="toast-wrap" role="status" aria-live="polite">
      {t && (
        <div class={'toast' + (dragging ? ' is-dragging' : '')} key={t.id} ref={elRef}>
          <span>{t.text}</span>
          {t.action && <button type="button" onClick={() => { toast.value = null; t.action.fn(); }}>{t.action.label}</button>}
          <i class={'toast-bar' + (t.action ? ' is-act' : '')} style={{ '--toast-ms': totalMs + 'ms' }} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
