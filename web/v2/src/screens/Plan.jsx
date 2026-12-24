// 일정: 날짜를 고르고 그날 타임라인과 지도를 봄
//  머리줄 = 날짜 띠(도시색 밑줄, 활성 날짜 중앙 자동 스크롤)
//  본문 = 넓은 화면(좌 타임라인 · 우 지도), 좁은 화면(상단 지도 + 하단 3단 스냅 드로어: 지도/반반/목록 + 좌우 스와이프 날짜 이동)
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { DragGesture } from '@use-gesture/vanilla';
import { view, tn, day, go, pick, planView, setPlanView, openDialog } from '../data/store.js';
import { canEdit } from '../data/edit.js';
import { dayLabel } from '../lib/time.js';
import { dayCity, dayRoute, dayPoints, dayBudget, etcKey, dayFare, dayWalk, isVisited, weatherTips, weatherFx, wxLine, wxTempText, wxWetParts } from '../lib/trip.js';
import { simulateDayDelay } from '../lib/delaySim.js';
import { cityMeta } from '../lib/colors.js';
import { money, YEN, WON } from '../lib/money.js';
import { haptic } from '../lib/fx.js';
import { TopBar, SyncLine } from '../ui/Shell.jsx';
import { DayStrip } from '../ui/DayStrip.jsx';
import { Timeline } from '../ui/Timeline.jsx';
import { ReplanBar } from '../ui/Replan.jsx';
import { MapView } from '../ui/MapView.jsx';
import { Icon } from '../ui/Icon.jsx';
import { TipIcon } from '../ui/TipIcon.jsx';
import { WxText } from '../ui/WxText.jsx';
import { DayPassBar } from '../ui/Extras.jsx';
import { RollingNum } from '../ui/RollingNum.jsx';
import { weatherInfo } from '../ui/icons.js';
import { useWide } from '../ui/hooks.js';

/** 날짜 표지판: 일본 역명판(駅名標)처럼 도시 코드 배지 + 큰 날짜 + 방향 화살표 레일 띠 + 앞뒤 날짜 */
function DaySign({ v, date }) {
  const i = v.dates.indexOf(date);
  const route = dayRoute(v, date);
  const mainCity = dayCity(v, date);
  const meta = cityMeta(mainCity.name);
  const prev = v.dates[i - 1], next = v.dates[i + 1];
  const w = v.weather && v.weather[date];
  const tips = weatherTips(w);
  const fx = weatherFx(w);   // 비·눈 예보면 표지판에 빗줄기·눈송이 (장식, 화면 읽기에는 안 읽힘)
  const wl = wxLine(w);      // 기온은 가장 오래 머무는 도시, 비·눈은 도시마다
  const band = route.length ? route : [{ name: '', color: '' }];
  return (
    <section class={'sign' + (fx ? ' wx wx-' + fx.kind + (fx.heavy ? ' is-heavy' : '') : '')} style={{ '--c': mainCity.color || 'var(--ink)' }} aria-label={dayLabel(date) + ' ' + (i + 1) + '일차'}>
      <div class="sign-top">
        <span class="sign-code mono" aria-hidden="true">
          <i>{meta.code}</i>
          <b>{String(i + 1).padStart(2, '0')}</b>
        </span>
        <div class="sign-titles">
          <p class="sign-n">{i + 1}일차 · <span class="mono">{meta.en}</span></p>
          <h1 class="sign-d">{dayLabel(date)}</h1>
        </div>
      </div>
      <p class="sign-r">
        {route.map((c, k) => <span key={k}>{k > 0 && <i aria-hidden="true">›</i>}{c.name}</span>)}
        {wl && (
          <span class={'sign-w' + (wl.multi ? ' is-multi' : '')}>
            <TipIcon name={weatherInfo(wl.code)[0]} label={(wl.multi && wl.city ? wl.city + ' ' : '') + weatherInfo(wl.code)[1]} />
            <WxText class="num" parts={[wxTempText(wl)].concat(wxWetParts(wl)).filter(Boolean)} />
          </span>
        )}
      </p>
      {tips.length > 0 && (
        <div class="sign-tips">
          {tips.map((t, k) => <span class={'wtip is-' + t.kind} key={k}><Icon name={t.icon} />{t.text}</span>)}
        </div>
      )}
      <div class="sign-band" aria-hidden="true">
        {band.map((c, k) => <i key={k} style={{ background: c.color || 'var(--ink-3)' }} />)}
        <span class="sign-node" />
      </div>
      <div class="sign-nav">
        {prev
          ? <button type="button" onClick={() => go('plan', prev)} aria-label={'앞 날짜 ' + dayLabel(prev)}><Icon name="left" /><span>{dayLabel(prev)} {dayCity(v, prev).name}</span></button>
          : <span />}
        {next
          ? <button type="button" onClick={() => go('plan', next)} aria-label={'다음 날짜 ' + dayLabel(next)}><span>{dayLabel(next)} {dayCity(v, next).name}</span><Icon name="right" /></button>
          : <span />}
      </div>
    </section>
  );
}

/** 승차권 하단 SVG 마이크로 바코드 (날짜 시드로 고정 무늬) */
function TicketBarcode({ seed, code }) {
  let h = 0;
  for (const ch of String(seed || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const bars = [];
  let x = 0;
  while (x < 132) {
    h = (h * 1103515245 + 12345) >>> 0;
    const w = 1 + ((h >>> 28) % 3);
    bars.push({ x, w });
    x += w + 1 + ((h >>> 25) % 2);
  }
  return (
    <div class="ticket-bar" aria-hidden="true">
      <svg viewBox="0 0 132 14" preserveAspectRatio="none">
        {bars.map((b, k) => <rect key={k} x={b.x} y="0" width={b.w} height="14" fill="currentColor" />)}
      </svg>
      <span class="mono">{code}</span>
    </div>
  );
}

/** 하루 승차권: 그날의 돈과 걷기 (종이 = 돈·기록, 개표/완주 도장 + 지문 + 바코드) */
function DayTicket({ v, date }) {
  const i = v.dates.indexOf(date);
  const route = dayRoute(v, date);
  const b = dayBudget(v, date);
  const etc = v.spend[etcKey(date)];
  const fare = dayFare(v, date);
  const walk = dayWalk(v, date);
  const pts = dayPoints(v, date);
  const visited = pts.filter(p => isVisited(v, p)).length;
  const allDone = pts.length > 0 && visited >= pts.length;
  const figs = [];
  if (b.planWon > 0 || b.has) {
    figs.push([b.has ? '1인당 (실제 반영)' : '1인당', money(b.effWon, v.rate)]);
    figs.push(['결제함', money(b.paidWon, v.rate)]);
    figs.push(['남은 결제', money(b.leftWon, v.rate), b.leftWon > 0 ? 'due' : '']);
  }
  if (fare.sum > 0) figs.push(['교통비 1인', YEN(fare.sum)]);
  if (walk) figs.push(['걷기', walk.km.toFixed(1) + 'km', walk.many ? 'due' : '']);
  if (b.has) figs.push(['실제 지출', YEN(b.actualYen), b.deltaYen > 0 ? 'due' : '']);
  const canEtc = canEdit();   // 일정을 고칠 수 있는 사람만 (돈을 적는 사람 하나)
  if (!figs.length && !canEtc) return null;
  const notes = [];
  if (v.rate && b.effWon > 0) notes.push('원화로는 ' + WON(b.effWon) + ' (환율 ' + v.rate + ')');
  if (fare.missing) notes.push('요금 미입력 ' + fare.missing + '구간');
  if (walk && walk.min) notes.push('걷는 시간 ' + walk.min + '분' + (walk.many ? ', 많이 걷는 날' : ''));
  if (b.has) {
    const d = b.effWon - b.planWon;
    notes.push('원래 계획 ' + WON(b.planWon) + ' 대비 ' + (d > 0 ? '+' : d < 0 ? '−' : '±') + WON(Math.abs(d)));
  }
  if (visited) notes.push('방문 ' + visited + ' / ' + pts.length);
  const codes = route.map(c => cityMeta(c.name).code);
  const routeCode = codes.length > 1 ? codes[0] + '▶' + codes[codes.length - 1] : (codes[0] || 'JPN');
  return (
    <section class={'ticket' + (allDone ? ' is-used' : visited > 0 ? ' is-riding' : '')} aria-label="이날 비용과 걷기">
      <p class="ticket-top">
        <span>乗車券 · {i + 1}일차</span>
        <span class="mono">No.{String(i + 1).padStart(4, '0')}</span>
      </p>
      {visited > 0 && (
        <svg class={'ticket-seal' + (allDone ? ' is-used' : '')} viewBox="0 0 88 46" aria-hidden="true">
          <rect x="3" y="3" width="82" height="40" rx="20" fill="none" stroke="currentColor" stroke-width="2.5" />
          <rect x="7" y="7" width="74" height="32" rx="16" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2" />
          <text x="44" y="27" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor" letter-spacing="2">
            {allDone ? '使用済' : '乗車中'}
          </text>
        </svg>
      )}
      {figs.length > 0 && (
        <dl class="ticket-figs">
          {figs.map(([k, val, tone]) => <div key={k}><dt>{k}</dt><dd class={'num' + (tone ? ' is-' + tone : '')}>{val}</dd></div>)}
        </dl>
      )}
      {notes.length > 0 && <ul class="ticket-notes">{notes.map((n, k) => <li key={k}>{n}</li>)}</ul>}
      {canEtc && (
        <p class="ticket-etc">
          <button type="button" class="btn btn-plate btn-sm" onClick={() => openDialog({ kind: 'spend', key: etcKey(date) })}
            aria-label={etc ? '편의점·간식 지출 ' + YEN(etc.amount) + ', 더하거나 고치기' : '편의점·간식 지출 적기'}>
            <Icon name="wallet" />{etc ? <>편의점·간식 <span class="num">{YEN(etc.amount)}</span></> : '편의점·간식'}
          </button>
        </p>
      )}
      <TicketBarcode seed={date + routeCode} code={routeCode + ' · ' + date.replace(/-/g, '')} />
    </section>
  );
}

const SIM_STEPS = [0, 15, 30, 45, 60, 90, 120];

/** "+N분 밀리면?" 지연 시뮬레이터 막대 */
function DelaySimBar({ simMin, setSimMin, open, setOpen, sim, onJump }) {
  if (!open) {
    return (
      <button type="button" class="sim-toggle" onClick={() => { haptic('tap'); setOpen(true); if (simMin === 0) setSimMin(30); }}>
        <Icon name="sliders" />
        <span><b>“+N분 밀리면?”</b> 지연 시뮬레이터</span>
        <Icon name="down" class="sim-caret" />
      </button>
    );
  }
  const hasRisk = sim.risks.length > 0;
  return (
    <section class={'sim' + (simMin > 0 ? (hasRisk ? ' is-risk' : ' is-safe') : '')} aria-label="일정 지연 시뮬레이터">
      <div class="sim-head">
        <span class="sim-title">
          <Icon name="sliders" />
          <b>{simMin > 0 ? <><RollingNum value={simMin} prefix="+" suffix="분" /> 밀리면?</> : '지연 시뮬레이터'}</b>
        </span>
        <div class="sim-acts">
          {simMin > 0 && (
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => { haptic('tap'); setSimMin(0); }}>원래대로</button>
          )}
          <button type="button" class="btn btn-quiet btn-sm" onClick={() => { haptic('tap'); setSimMin(0); setOpen(false); }}>닫기</button>
        </div>
      </div>

      <div class="sim-chips" role="group" aria-label="지연 시간 빠른 선택">
        {SIM_STEPS.map(m => (
          <button type="button" key={m} class="chip" aria-pressed={simMin === m}
            onClick={() => { haptic('tap'); setSimMin(m); }}>
            {m === 0 ? '정시' : '+' + m + '분'}
          </button>
        ))}
      </div>

      <label class="sim-slider">
        <span class="sr">미룰 시간 (0분~120분)</span>
        <input type="range" min="0" max="120" step="5" value={simMin}
          onInput={e => setSimMin(Number(e.currentTarget.value))} />
        <span class="sim-scale num"><span>0분</span><span>+60분</span><span>+120분</span></span>
      </label>

      {simMin > 0 && (
        <div class={'sim-res' + (hasRisk ? ' is-risk' : ' is-safe')} role="status">
          {!hasRisk ? (
            <p class="sim-ok"><Icon name="check" />+{simMin}분 밀려도 영업 마감·예약·막차 충돌 없음</p>
          ) : (
            <>
              <p class="sim-warn-h"><Icon name="warn" />새로 걸리는 충돌 <b>{sim.risks.length}건</b> (누르면 해당 일정으로 이동)</p>
              <ul class="sim-risks">
                {sim.risks.map((r, i) => (
                  <li key={r.key + i}>
                    <button type="button" class={'sim-risk is-' + r.level} onClick={() => onJump(r.stopKey || r.key)}>
                      <b>{r.name}</b>
                      <span>{r.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}

const DOCK_H = 56;
const SNAP_MODES = ['list', 'half', 'map'];
function snapYOf(mode, h) {
  if (mode === 'list') return 0;
  if (mode === 'map') return Math.max(0, h - DOCK_H);
  return Math.round(h * 0.40);
}

export function Plan() {
  const v = view.value;
  const d = day.value;
  const now = tn.value;
  const wide = useWide();
  const mode = planView.value;
  const showMap = wide || mode !== 'list';
  const [mapEver, setMapEver] = useState(showMap);
  useEffect(() => { if (showMap) setMapEver(true); }, [showMap]);

  const splitRef = useRef(null);
  const sheetRef = useRef(null);
  const handleRef = useRef(null);
  const listRef = useRef(null);
  const [splitH, setSplitH] = useState(640);
  const [swipeAnim, setSwipeAnim] = useState('');
  const [simOpen, setSimOpen] = useState(false);
  const [simMin, setSimMin] = useState(0);

  useEffect(() => { setSimMin(0); }, [d]);
  const sim = useMemo(() => simulateDayDelay(v, d, simOpen ? simMin : 0), [v, d, simOpen, simMin]);
  const jumpRisk = key => {
    if (!key) return;
    haptic('tap');
    pick(key, 'board');
  };

  const wideRef = useRef(wide); wideRef.current = wide;
  const modeRef = useRef(mode); modeRef.current = mode;
  const hRef = useRef(splitH); hRef.current = splitH;
  const dayRef = useRef(d); dayRef.current = d;
  const datesRef = useRef(v ? v.dates : []); datesRef.current = v ? v.dates : [];

  const snapY = wide ? 0 : snapYOf(mode, splitH);
  const snapYRef = useRef(snapY); snapYRef.current = snapY;
  const occludedBottom = wide ? 0 : mode === 'half' ? Math.max(0, splitH - snapY) : mode === 'map' ? DOCK_H : 0;

  // .plan-split 높이 변화 추적 (화면 회전·패스 바 유무 대응)
  useEffect(() => {
    const el = splitRef.current;
    if (!el) return undefined;
    const measure = () => { if (el.clientHeight > 0) setSplitH(el.clientHeight); };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [d]);

  // 드래그 핸들 (@use-gesture/vanilla DragGesture)
  useEffect(() => {
    const hEl = handleRef.current;
    const sEl = sheetRef.current;
    if (!hEl || !sEl || wide) return undefined;
    const g = new DragGesture(hEl, ({ first, active, movement: [, my], velocity: [, vy], direction: [, dy], tap, event, memo }) => {
      if (event && event.target && event.target.closest('.plan-modes')) return memo;
      const H = hRef.current;
      const startY = first ? snapYRef.current : (memo != null ? memo : snapYRef.current);
      if (tap) {
        if (modeRef.current === 'map') { haptic('snap'); setPlanView('half'); }
        return startY;
      }
      if (active) {
        const raw = startY + my;
        const y = raw < 0 ? raw * 0.14 : Math.min(H - 44, raw);
        sEl.style.transition = 'none';
        sEl.style.transform = 'translateY(' + Math.max(0, y) + 'px)';
        return startY;
      }
      const projected = startY + my + vy * dy * 140;
      let next = 'half', best = Infinity;
      for (const m of SNAP_MODES) {
        const dist = Math.abs(snapYOf(m, H) - projected);
        if (dist < best) { best = dist; next = m; }
      }
      sEl.style.transition = '';
      sEl.style.transform = 'translateY(' + snapYOf(next, H) + 'px)';
      if (next !== modeRef.current) { haptic('snap'); setPlanView(next); }
      return startY;
    }, { axis: 'y', filterTaps: true, pointer: { touch: true } });
    return () => g.destroy();
  }, [wide, d]);

  // 목록 맨 위 아래로 끌기 -> 시트 접기 / 목록 좌우 스와이프 -> 앞·뒤 날짜 이동
  useEffect(() => {
    const lEl = listRef.current;
    const sEl = sheetRef.current;
    if (!lEl) return undefined;
    let st = null;
    const onStart = e => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      st = {
        x: t.clientX,
        y: t.clientY,
        originY: t.clientY,
        t0: performance.now(),
        startScroll: lEl.scrollTop,
        dir: null,
        pullY: 0,
        noSwipe: !!e.target.closest('.strip, .chips, .daypass, .map, .psheet-ph, .sim, button, a, input'),
        noPull: !!e.target.closest('input, select, textarea'),
      };
    };
    const onMove = e => {
      if (!st || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - st.x;
      const dy = t.clientY - st.y;
      if (!st.dir && Math.hypot(dx, dy) > 10) {
        if (!st.noSwipe && Math.abs(dx) > Math.abs(dy) * 1.6) {
          st.dir = 'h';
        } else if (!st.noPull && !wideRef.current && modeRef.current !== 'map' && dy > 0 && lEl.scrollTop <= 0 && st.startScroll <= 2) {
          st.dir = 'pull';
          st.originY = t.clientY;
          st.t0 = performance.now();
          if (sEl) sEl.style.transition = 'none';
        } else {
          st.dir = 'scroll';
        }
      }
      if (st.dir === 'pull') {
        const pull = Math.max(0, t.clientY - st.originY);
        st.pullY = pull;
        if (e.cancelable) e.preventDefault();
        if (sEl) sEl.style.transform = 'translateY(' + (snapYRef.current + pull) + 'px)';
      }
    };
    const onEnd = e => {
      if (!st) return;
      const cur = st;
      st = null;
      if (cur.dir === 'pull') {
        const H = hRef.current;
        const dt = Math.max(1, performance.now() - cur.t0);
        const vy = cur.pullY / dt;
        const projected = snapYRef.current + cur.pullY + vy * 140;
        const cands = SNAP_MODES.filter(m => snapYOf(m, H) >= snapYRef.current);
        let next = modeRef.current, best = Infinity;
        for (const m of cands) {
          const dist = Math.abs(snapYOf(m, H) - projected);
          if (dist < best) { best = dist; next = m; }
        }
        if (sEl) {
          sEl.style.transition = '';
          sEl.style.transform = 'translateY(' + snapYOf(next, H) + 'px)';
        }
        if (next !== modeRef.current) { haptic('snap'); setPlanView(next); }
        return;
      }
      if (cur.dir === 'h' && e.changedTouches && e.changedTouches[0]) {
        const t = e.changedTouches[0];
        const dx = t.clientX - cur.x;
        const dy = t.clientY - cur.y;
        const dt = Math.max(1, performance.now() - cur.t0);
        const vx = Math.abs(dx) / dt;
        if (Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.8 && vx >= 0.25) {
          const dates = datesRef.current;
          const idx = dates.indexOf(dayRef.current);
          const target = dx < 0 ? dates[idx + 1] : dates[idx - 1];
          if (target) {
            haptic('snap');
            setSwipeAnim(dx < 0 ? 'is-swipe-next' : 'is-swipe-prev');
            go('plan', target);
          }
        }
      }
    };
    lEl.addEventListener('touchstart', onStart, { passive: true });
    lEl.addEventListener('touchmove', onMove, { passive: false });
    lEl.addEventListener('touchend', onEnd, { passive: true });
    lEl.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      lEl.removeEventListener('touchstart', onStart);
      lEl.removeEventListener('touchmove', onMove);
      lEl.removeEventListener('touchend', onEnd);
      lEl.removeEventListener('touchcancel', onEnd);
    };
  }, [d]);

  useEffect(() => {
    if (!swipeAnim) return undefined;
    const t = setTimeout(() => setSwipeAnim(''), 200);
    return () => clearTimeout(t);
  }, [swipeAnim, d]);

  if (!d) return (
    <main class="screen plan">
      <TopBar><div class="ctx"><b>일정</b></div></TopBar>
      <div class="state"><h2>표시할 일정이 없음</h2><p>시트의 "일정"에 장소를 넣고 경로 계산을 실행하면 여기에 나옴</p></div>
    </main>
  );

  const dayNo = v.dates.indexOf(d) + 1;

  return (
    <main class={'screen plan is-' + mode}>
      <TopBar><DayStrip v={v} cur={d} today={now.date} /></TopBar>
      <SyncLine />
      <DayPassBar v={v} date={d} />
      <div class="plan-split" ref={splitRef}>
        <div class="plan-map">
          {(mapEver || showMap) && (
            <MapView date={d} active={showMap} snap={wide ? 'wide' : mode} occludedBottom={occludedBottom} />
          )}
        </div>
        <section class="plan-sheet" ref={sheetRef} aria-label="타임라인"
          style={wide ? undefined : { '--snap-y': snapY + 'px', transform: 'translateY(' + snapY + 'px)' }}>
          <div class="plan-handle" ref={handleRef}>
            <i class="sheet-grab" aria-hidden="true" />
            <span class="plan-handle-t">
              {mode === 'map' ? dayLabel(d) + ' · 끌어 올려 일정 보기' : dayNo + '일차 · ' + dayLabel(d)}
            </span>
            <div class="plan-modes" role="group" aria-label="화면 배치">
              {[['map', '지도'], ['half', '반반'], ['list', '목록']].map(([k, lbl]) => (
                <button type="button" key={k} aria-pressed={mode === k} onClick={() => { haptic('snap'); setPlanView(k); }}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <div class="scroll plan-list" key={d} ref={listRef}>
            <div class={'plan-in ' + swipeAnim}>
              <DaySign v={v} date={d} />
              <DayTicket v={v} date={d} />
              <ReplanBar date={d} />
              <DelaySimBar simMin={simMin} setSimMin={setSimMin} open={simOpen} setOpen={setSimOpen} sim={sim} onJump={jumpRisk} />
              <Timeline date={d} focus={d === now.date} sim={sim} />
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
