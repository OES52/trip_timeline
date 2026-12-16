// 도장 찍는 장면: 방금 도장 찍은 곳의 도장이 화면 가운데 쾅 찍혔다가 사라짐 (금박·완주 땐 폭죽 + 효과음 + 진동)
import { useEffect } from 'preact/hooks';
import confetti from 'canvas-confetti';
import { view, stampFx } from '../data/store.js';
import { passport, slotKey } from '../lib/passport.js';
import { haptic, playSound } from '../lib/fx.js';
import { Stamp } from './Stamp.jsx';

export function StampFx() {
  const k = stampFx.value, v = view.value;
  const p = k && v ? v.points.find(x => x.date + '#' + x.order === k) : null;
  const ps = p ? passport(v) : null;
  const s = ps ? ps.slots.find(x => x.key === slotKey(p)) : null;
  const dayObj = p && ps ? ps.days.find(d => d.date === p.date) : null;
  const dayDone = !!(dayObj && dayObj.slots.length > 0 && dayObj.slots.every(x => x.visits.length > 0));
  const dayNo = p && v ? v.dates.indexOf(p.date) + 1 : 0;

  useEffect(() => {
    if (!k || !s) return undefined;
    if (s.rare || dayDone) {
      haptic('gold');
      playSound('gold');
      try {
        confetti({
          particleCount: dayDone ? 72 : 44,
          spread: 70,
          origin: { y: 0.52 },
          colors: ['#E3B54A', '#FFD400', '#F3DC8C', '#C8372D'],
          disableForReducedMotion: true,
          zIndex: 120,
        });
      } catch (e) { /* 무시 */ }
    } else {
      haptic('stamp');
      playSound('stamp');
      try {
        confetti({
          particleCount: 14,
          spread: 42,
          startVelocity: 18,
          scalar: 0.72,
          ticks: 80,
          origin: { y: 0.52 },
          colors: ['#C8372D', '#F5EFDF'],
          disableForReducedMotion: true,
          zIndex: 120,
        });
      } catch (e) { /* 무시 */ }
    }
    const ms = dayDone ? 1900 : s.rare ? 1700 : 1300;
    const t = setTimeout(() => { if (stampFx.value === k) stampFx.value = null; }, ms);
    return () => clearTimeout(t);
  }, [k]);
  if (!s) return null;
  return (
    <div class="stampfx" key={k} aria-hidden="true" onClick={() => { stampFx.value = null; }}>
      <div class="stampfx-in"><Stamp name={s.name} type={s.type} sub={p.date.slice(5).replace('-', '.')} seed={s.key} rare={s.rare} city={s.city} /></div>
      {dayDone && <p class="stampfx-ban">★ {dayNo}일차 도장 완주!</p>}
    </div>
  );
}
