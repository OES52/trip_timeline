// 머리줄 날짜 띠: 일정·경로 화면이 함께 씀 (도시색 밑줄, 활성 날짜 중앙 자동 스크롤)
import { useEffect, useRef } from 'preact/hooks';
import { go } from '../data/store.js';
import { WEEK, dow, dayLabel } from '../lib/time.js';
import { dayCity } from '../lib/trip.js';

export function DayStrip({ v, cur, today, tab = 'plan' }) {
  const stripRef = useRef(null);
  useEffect(() => {
    const el = stripRef.current && stripRef.current.querySelector('[aria-pressed="true"]');
    if (el && el.scrollIntoView) el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [cur]);
  return (
    <div class="strip" role="group" aria-label="날짜" ref={stripRef}>
      {v.dates.map(d => {
        const c = dayCity(v, d);
        const w = dow(d);
        return (
          <button type="button" key={d} class={'strip-d' + (d === today ? ' is-today' : '')} aria-pressed={d === cur}
            aria-label={dayLabel(d) + (c.name ? ' ' + c.name : '') + (d === today ? ', 오늘' : '')}
            style={{ '--c': c.color || 'var(--ink-3)' }} onClick={() => go(tab, d)}>
            <span class={'strip-w' + (w === 0 ? ' sun' : w === 6 ? ' sat' : '')}>{WEEK[w]}</span>
            <b class="num">{Number(d.slice(8))}</b>
          </button>
        );
      })}
    </div>
  );
}
