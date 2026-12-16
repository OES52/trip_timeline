// 전광판. "지금 이 순간"만 맡는 재료라 오늘 화면의 주인공으로만 씀
//  여행 전: 출발 카운트다운 + 첫날 행선지 / 여행 중: 今·次·その次 (남은 일정은 바로 아래 타임라인이 보여줌) / 여행 뒤: 인사
import { useEffect, useRef, useState } from 'preact/hooks';
import { view, go, pick, planView, setPlanView } from '../data/store.js';
import { tokyoNow, tokyoClock, toMin, hhmm, dayLabel, splitSec, hmParts, fmtHM, fmtDur, addDays } from '../lib/time.js';
import { tripRange, tripClock, nightRide, nowNext, remainMin, predictedMin, pname, placeOf, vk, dayPoints, isVisited, segModeName, segRides, weatherTips } from '../lib/trip.js';
import { weatherInfo } from './icons.js';
import { Icon } from './Icon.jsx';
import { playSound, haptic, withMorph } from '../lib/fx.js';

/** 전광판 줄을 누르면 일정 탭의 그 장소 줄로: 누른 줄이 그 줄로 날아가듯 이어짐 */
function jumpToStop(p, e) {
  if (!p) return;
  haptic('tap');
  const key = vk(p);
  withMorph(e && e.currentTarget, () => document.querySelector('.stop[data-key="' + key + '"]'), () => {
    if (planView.value === 'map') setPlanView('half');
    pick(key, 'board');
    go('plan', p.date);
  });
}

const WIDE = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

/** 글자가 바뀐 칸만 넘어가는 표시 (칸마다 key가 글자라서, 바뀌면 새로 생기며 넘김 애니메이션이 돎) */
export function Flap({ text, stagger }) {
  const chars = Array.from(String(text));
  return (
    <span class="flap">
      <span class="sr">{text}</span>
      {chars.map((ch, i) => (
        <span key={i + ch} aria-hidden="true" class={'fc' + (ch === ' ' ? ' sp' : WIDE.test(ch) ? ' w' : '')}
          style={stagger ? { animationDelay: (stagger + i * 26) + 'ms' } : undefined}>{ch === ' ' ? '\u00a0' : ch}</span>
      ))}
    </span>
  );
}

/** 칸보다 긴 이름은 전광판처럼 흘러감 (창 크기·웹폰트 로드 뒤에도 다시 잼) */
function Dest({ text, stagger }) {
  const box = useRef(null);
  const [mq, setMq] = useState(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const inner = el.firstElementChild;
      const flap = inner && inner.firstElementChild;
      if (!flap) return;
      const diff = Math.ceil(flap.scrollWidth - el.clientWidth);
      if (diff > 2) setMq({ over: diff, dur: Math.max(5, (diff + 60) / 36) });
      else setMq(null);
    };
    measure();
    let ro = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    let alive = true;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => { if (alive) measure(); });
    }
    return () => { alive = false; if (ro) ro.disconnect(); };
  }, [text]);
  return (
    <span class="dest" ref={box}>
      <span class={'mq' + (mq ? ' scroll' : '')} style={mq ? { '--dur': mq.dur + 's', '--over': mq.over + 'px' } : undefined}><Flap text={text} stagger={stagger} /></span>
    </span>
  );
}

// 행선지 줄이 위에서부터 차례로 뜨는 건 앱을 켜고 처음 한 번만 (탭 오갈 때마다 반복하면 거슬림)
let arrived = false;

// 종류별 LED 색
const LED_TYPE = { '교통': 'var(--led-b)', '숙소': '#C8A8FF', '식당': '#FF9D6B', '카페': '#FFD98A', '관광지': '#5DFF9A', '쇼핑': '#FF8AD1', '기타': '#C9C9C9' };

/** 전광판 아래칸: 그날 행선지 줄. fromOrder가 있으면 그 뒤 일정만 */
function BoardDay({ v, date, title, fromOrder, max }) {
  const all = dayPoints(v, date);
  const pts = fromOrder == null ? all : all.filter(p => p.order > fromOrder);
  if (!pts.length) return null;
  const show = pts.slice(0, max);
  const rest = pts.length - show.length;
  const visited = all.filter(p => isVisited(v, p)).length;
  const w = v.weather && v.weather[date];
  const tips = weatherTips(w);
  const [first] = useState(() => !arrived);
  useEffect(() => {
    if (!arrived) playSound('flap');
    arrived = true;
  }, []);
  return (
    <div class="b-day">
      <div class="dhead">
        <span>{title}</span>
        <span class="ds">
          {visited > 0 && <span>방문 {visited} / {all.length}</span>}
          {w && <span class="dx"><Icon name={weatherInfo(w.code)[0]} label={weatherInfo(w.code)[1]} /> {Math.round(w.min)}° / {Math.round(w.max)}°{w.pop != null ? ' · 비 ' + Math.round(w.pop) + '%' : ''}</span>}
        </span>
      </div>
      {tips.length > 0 && (
        <div class="dtips">
          {tips.map((t, i) => <span class={'dtip is-' + t.kind} key={i}><Icon name={t.icon} />{t.text}</span>)}
        </div>
      )}
      {show.map((p, i) => {
        const pl = placeOf(v, p);
        const done = isVisited(v, p);
        const ty = pl && pl.type ? pl.type : '';
        const tp = hmParts(p.arrive || p.depart || '');
        const name = pname(v, p);
        return (
          <button type="button" class={'drow' + (done ? ' done' : '')} key={p.order}
            onClick={e => jumpToStop(p, e)} aria-label={(tp.t ? tp.t + ' ' : '') + name + ', 일정 탭에서 보기'}>
            <span class="t">{tp.t}{tp.nd && <i class="nd">익일</i>}</span>
            <Dest text={name} stagger={first ? 160 + i * 80 : 0} />
            <span class="ty" style={{ color: done ? 'var(--led-dim)' : LED_TYPE[ty] || '#C9C9C9' }}>{done ? '済' : ty}</span>
            <i class="go" aria-hidden="true">›</i>
          </button>
        );
      })}
      <button type="button" class="dmore" onClick={() => go('plan', date)}>
        하루 일정 보기{rest > 0 ? ' (외 ' + rest + '곳)' : ''}
      </button>
    </div>
  );
}

/** あと1時間25分 */
function ato(min) {
  if (min == null) return '';
  return min >= 60 ? 'あと' + Math.floor(min / 60) + '時間' + (min % 60) + '分' : 'あと' + Math.max(0, min) + '分';
}

export function Board() {
  const v = view.value;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const range = v && tripRange(v);
  if (!range) return <section class="board"><div class="b-main"><p class="count-sub">일정이 없음</p></div></section>;

  const head = (
    <div class="bhead">
      <span class="bhead-l"><i class="led-live" aria-hidden="true" />旅程案内 · 여행 안내</span>
      <span class="clock">{tokyoClock(now)}</span>
    </div>
  );

  // 여행 전: 카운트다운
  if (now < range.start) {
    const c = splitSec((range.start - now) / 1000);
    const first = range.first;
    return (
      <section class="board" aria-label="출발까지 남은 시간과 첫날 일정">
        <div class="b-main">
          {head}
          <p class="count-sub">出発まで · 출발까지</p>
          <p class="count-big glow" role="timer" aria-label={'출발까지 ' + c.d + '일 ' + c.h + '시간 ' + c.m + '분'}>
            <Flap text={String(c.d)} /><span class="count-unit">일</span>
            <Flap text={String(c.h).padStart(2, '0')} /><span class="count-unit">시간</span>
            <Flap text={String(c.m).padStart(2, '0')} /><span class="count-unit">분</span>
            <Flap text={String(c.s).padStart(2, '0')} /><span class="count-unit">초</span>
          </p>
          <p class="count-sub">{dayLabel(first.date)} {fmtHM(first.arrive)} {pname(v, first)}에서 출발</p>
        </div>
        <BoardDay v={v} date={v.dates[0]} title={'初日 · 첫날 ' + dayLabel(v.dates[0])} max={6} />
      </section>
    );
  }

  // 여행 끝
  if (now > range.end) {
    return (
      <section class="board" aria-label="여행 끝">
        <div class="b-main">
          {head}
          <p class="count-big count-end glow"><Flap text="おつかれさまでした" /></p>
          <p class="count-sub">여행 끝. 모은 도장은 기록에서 보기</p>
        </div>
      </section>
    );
  }

  // 여행 중: 지금 / 다음 / 그다음. 자정 넘어 전날 일정이 이어지는 중이면 전날 기준 (tripClock)
  const nt = tripClock(v, tokyoNow(now));
  const { cur, next, after } = nowNext(v, nt);
  const seg = next ? v.segTo.get(vk(next)) : null;
  const npr = next && next.date === nt.date ? predictedMin(v, next) : null;
  const left = cur ? toMin(cur.depart) - nt.min : null;
  const ride = !!cur && nightRide(v, cur);   // 야간버스처럼 밤새 타고 가는 중: 끝나는 시각 = 도착
  const cp = cur ? hmParts(cur.depart) : null;
  const np = next ? (npr != null ? { t: hhmm(npr), nd: npr >= 1440 } : hmParts(next.arrive)) : null;
  const ap = after ? hmParts(after.arrive) : null;
  // 다음 장소까지: 같은 날이면 남은 시간, 다음 날 아침이 12시간 안이면(밤 사이) 남은 시간, 아니면 날짜
  let nrem = '';
  if (next) {
    const rm = remainMin(v, next, nt);
    const tm = toMin(next.arrive);
    const over = next.date === addDays(nt.date, 1) && tm != null ? tm + 1440 - nt.min : null;
    nrem = rm != null ? ato(rm) : over != null && over <= 720 ? ato(over) : dayLabel(next.date);
  }
  return (
    <section class="board" aria-label="지금과 다음 일정">
      <div class="b-main">
        {head}
        {cur && (
          <button type="button" class="brow glow" onClick={e => jumpToStop(cur, e)} aria-label={'지금 ' + pname(v, cur) + ', ' + (left > 0 ? (ride ? '도착까지 ' : '출발까지 ') + fmtDur(left) : ride ? '도착' : '출발') + ', 일정 탭에서 보기'}>
            <span class="kind now">今</span>
            <span class="t"><Flap text={'~' + cp.t} />{cp.nd && <i class="nd">익일</i>}</span>
            <Dest text={pname(v, cur)} />
            <span class="rem"><Flap text={left > 0 ? (ride ? '도착까지 ' : '출발까지 ') + fmtDur(left) : ride ? '도착' : '출발'} /></span>
            <i class="go" aria-hidden="true">›</i>
          </button>
        )}
        {next && (
          <button type="button" class="brow glow" onClick={e => jumpToStop(next, e)} aria-label={'다음 ' + (np.t ? np.t + ' ' : '') + pname(v, next) + (nrem ? ', ' + nrem : '') + ', 일정 탭에서 보기'}>
            <span class="kind next">次</span>
            <span class="t"><Flap text={np.t} />{np.nd && <i class="nd">익일</i>}</span>
            <Dest text={pname(v, next)} />
            <span class="rem"><Flap text={nrem} /></span>
            <i class="go" aria-hidden="true">›</i>
          </button>
        )}
        {seg && (
          <p class="bsub">
            {segModeName(seg)} {seg.minutes}분
            {segRides(seg).slice(0, 3).map((r, i) => <span class="ln" key={i}>{r.line}</span>)}
          </p>
        )}
        {after && (
          <button type="button" class="brow glow" onClick={e => jumpToStop(after, e)} aria-label={'그다음 ' + (ap.t ? ap.t + ' ' : '') + pname(v, after) + ', 일정 탭에서 보기'}>
            <span class="kind after">その次</span>
            <span class="t"><Flap text={ap.t} />{ap.nd && <i class="nd">익일</i>}</span>
            <Dest text={pname(v, after)} />
            <span class="rem" />
            <i class="go" aria-hidden="true">›</i>
          </button>
        )}
        {!cur && !next && <p class="count-sub">오늘 일정 끝. 푹 쉬기</p>}
        {(() => {
          const all = dayPoints(v, nt.date);
          if (!all.length) return <p class="bfoot">일본 시간 기준</p>;
          const doneN = all.filter(p => isVisited(v, p)).length;
          const lit = Math.round((doneN / all.length) * 10);
          return (
            <div class="bmeter" aria-label={'오늘 방문 ' + doneN + ' / ' + all.length}>
              <span class="bmeter-cells" aria-hidden="true">
                {Array.from({ length: 10 }, (_, k) => <i key={k} class={k < lit ? 'is-on' : ''} />)}
              </span>
              <span>오늘 {doneN}/{all.length} · 일본 시간 기준</span>
            </div>
          );
        })()}
      </div>
    </section>
  );
}
