// 경로 중심 화면: "어디역에서 어떤 노선을 타고 어디서 내리는지" 이동 구간·환승 중심으로 보는 전용 탭
import { useEffect, useRef, useState } from 'preact/hooks';
import { DragGesture } from '@use-gesture/vanilla';
import { view, tn, day, route, go, routesView, setRoutesView } from '../data/store.js';
import { dayLabel, fmtDur, fmtHM } from '../lib/time.js';
import { lastTrain } from '../lib/trip.js';
import { dayRouteLegs, defaultLegId, buildLegDetail } from '../lib/routeView.js';
import { passFull, passLabel } from '../lib/steps.js';
import { YEN } from '../lib/money.js';
import { haptic } from '../lib/fx.js';
import { TopBar, SyncLine } from '../ui/Shell.jsx';
import { DayStrip } from '../ui/DayStrip.jsx';
import { DayPassBar } from '../ui/Extras.jsx';
import { RouteMap } from '../ui/RouteMap.jsx';
import { NextTrains } from '../ui/NextTrains.jsx';
import { Icon } from '../ui/Icon.jsx';
import { useWide } from '../ui/hooks.js';
import { AskStationSheet, LegStrip, GuideRow, RouteDiagram } from '../ui/RouteGuide.jsx';

const DOCK_H = 56;
const SNAP_MODES = ['list', 'half', 'map'];
function snapYOf(mode, h) {
  if (mode === 'list') return 0;
  if (mode === 'map') return Math.max(0, h - DOCK_H);
  return Math.round(h * 0.42);
}


export function Routes() {
  const v = view.value;
  const d = day.value;
  const now = tn.value;
  const reqSeg = route.value.seg;
  const wide = useWide();
  const mode = routesView.value;

  const [onlyTransit, setOnlyTransit] = useState(false);
  const [focus, setFocus] = useState({ id: null, from: '' });
  const [askRide, setAskRide] = useState(null);

  const allLegs = d ? dayRouteLegs(v, d, now) : [];
  const transitLegs = allLegs.filter(l => l.isTransit);
  const hasMix = transitLegs.length > 0 && transitLegs.length < allLegs.length;
  const legs = onlyTransit && transitLegs.length ? transitLegs : allLegs;
  const legId = defaultLegId(legs, reqSeg);
  const legIdx = legs.findIndex(l => l.id === legId);
  const leg = legIdx >= 0 ? legs[legIdx] : null;
  const detail = leg ? buildLegDetail(v, leg) : null;
  const focusRow = detail && focus.id ? detail.rows.find(r => r.focusId === focus.id) || null : null;

  // 딥링크로 비대중교통 구간을 열었을 때 필터 자동 해제
  useEffect(() => {
    if (!reqSeg || !onlyTransit) return;
    if (!transitLegs.some(l => l.id === reqSeg) && allLegs.some(l => l.id === reqSeg)) {
      setOnlyTransit(false);
    }
  }, [reqSeg, d]);

  // 날짜나 구간이 바뀌면 단계 포커스 초기화
  useEffect(() => {
    setFocus({ id: null, from: '' });
  }, [d, legId]);

  const selectLeg = id => {
    if (!id || id === legId) return;
    haptic('tap');
    setFocus({ id: null, from: '' });
    go('routes', d, id);
  };

  const toggleFocus = (id, from = 'list') => {
    haptic('tap');
    if (!id) { setFocus({ id: null, from: '' }); return; }
    setFocus(prev => (prev.id === id && from === 'list' ? { id: null, from: '' } : { id, from }));
  };

  const showMap = wide || mode !== 'list';
  const [mapEver, setMapEver] = useState(showMap);
  useEffect(() => { if (showMap) setMapEver(true); }, [showMap]);

  const splitRef = useRef(null);
  const sheetRef = useRef(null);
  const handleRef = useRef(null);
  const listRef = useRef(null);
  const headRef = useRef(null);
  const [splitH, setSplitH] = useState(640);

  const wideRef = useRef(wide); wideRef.current = wide;
  const modeRef = useRef(mode); modeRef.current = mode;
  const hRef = useRef(splitH); hRef.current = splitH;
  const legsRef = useRef(legs); legsRef.current = legs;
  const legIdxRef = useRef(legIdx); legIdxRef.current = legIdx;
  const dayRef = useRef(d); dayRef.current = d;

  const snapY = wide ? 0 : snapYOf(mode, splitH);
  const snapYRef = useRef(snapY); snapYRef.current = snapY;
  const occludedBottom = wide ? 0 : mode === 'half' ? Math.max(0, splitH - snapY) : mode === 'map' ? DOCK_H : 0;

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

  // 지도에서 역 핀을 누르면 안내 목록에서도 해당 역 줄이 보이게 스크롤
  useEffect(() => {
    if (!focus.id || focus.from !== 'map' || !listRef.current) return;
    const el = listRef.current.querySelector('[data-focus-id="' + focus.id + '"]');
    if (!el) return;
    const scroller = listRef.current;
    const visH = Math.max(160, scroller.clientHeight - snapYRef.current);
    const sRect = scroller.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const top = scroller.scrollTop + (eRect.top - sRect.top) - Math.max(40, visH * 0.25);
    scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, [focus]);

  // 3단 스냅 드로어 핸들 드래그
  useEffect(() => {
    const hEl = handleRef.current;
    const sEl = sheetRef.current;
    if (!hEl || !sEl || wide) return undefined;
    const g = new DragGesture(hEl, ({ first, active, movement: [, my], velocity: [, vy], direction: [, dy], tap, event, memo }) => {
      if (event && event.target && event.target.closest('.plan-modes')) return memo;
      const H = hRef.current;
      const startY = first ? snapYRef.current : (memo != null ? memo : snapYRef.current);
      if (tap) {
        if (modeRef.current === 'map') { haptic('snap'); setRoutesView('half'); }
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
      if (next !== modeRef.current) { haptic('snap'); setRoutesView(next); }
      return startY;
    }, { axis: 'y', filterTaps: true, pointer: { touch: true } });
    return () => g.destroy();
  }, [wide, d]);

  // 목록 맨 위 아래로 끌기 -> 시트 접기
  useEffect(() => {
    const lEl = listRef.current;
    const sEl = sheetRef.current;
    if (!lEl) return undefined;
    let st = null;
    const onStart = e => {
      if (e.touches.length !== 1 || wideRef.current || modeRef.current === 'map') return;
      if (e.target.closest('.rlegs, .rdiag, input, select, textarea')) return;
      const t = e.touches[0];
      st = { x: t.clientX, y: t.clientY, originY: t.clientY, t0: performance.now(), startScroll: lEl.scrollTop, dir: null, pullY: 0 };
    };
    const onMove = e => {
      if (!st || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - st.x, dy = t.clientY - st.y;
      if (!st.dir && Math.hypot(dx, dy) > 10) {
        if (Math.abs(dy) > Math.abs(dx) * 1.2 && dy > 0 && lEl.scrollTop <= 0 && st.startScroll <= 2) {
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
    const onEnd = () => {
      if (!st || st.dir !== 'pull') { st = null; return; }
      const pull = st.pullY;
      const dt = Math.max(1, performance.now() - st.t0);
      const vy = pull / dt;
      st = null;
      const H = hRef.current;
      const projected = snapYRef.current + pull + vy * 140;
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
      if (next !== modeRef.current) { haptic('snap'); setRoutesView(next); }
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

  // 구간 요약 카드(.rhead) 좌우 스와이프 -> 이전/다음 구간
  useEffect(() => {
    const el = headRef.current;
    if (!el) return undefined;
    const g = new DragGesture(el, ({ active, movement: [mx, my], velocity: [vx], tap, event }) => {
      if (tap || active || (event && event.target && event.target.closest('.rdiag'))) return;
      if (Math.abs(mx) >= 56 && Math.abs(mx) > Math.abs(my) * 1.6 && vx >= 0.2) {
        const list = legsRef.current;
        const idx = legIdxRef.current;
        const target = mx < 0 ? list[idx + 1] : list[idx - 1];
        if (target) {
          haptic('snap');
          setFocus({ id: null, from: '' });
          go('routes', dayRef.current, target.id);
        }
      }
    }, { filterTaps: true, pointer: { touch: true } });
    return () => g.destroy();
  }, [d, legId]);

  if (!d) {
    return (
      <main class="screen routes">
        <TopBar><div class="ctx"><b>경로</b></div></TopBar>
        <div class="state"><h2>표시할 경로가 없음</h2><p>시트의 "일정"에 장소를 넣고 경로 계산을 실행하면 여기에 나옴</p></div>
      </main>
    );
  }

  const prevLeg = legIdx > 0 ? legs[legIdx - 1] : null;
  const nextLeg = legIdx >= 0 && legIdx < legs.length - 1 ? legs[legIdx + 1] : null;
  const seg = leg ? leg.seg : null;
  const lt = seg ? lastTrain(seg, now) : null;
  const fare = seg && seg.fare != null && !isNaN(seg.fare) && seg.fare > 0 ? YEN(seg.fare) : '';
  const transfers = seg && seg.transfers !== '' && Number(seg.transfers) > 0 ? '환승 ' + seg.transfers + '회' : '';

  return (
    <main class={'screen routes is-' + mode}>
      <TopBar><DayStrip v={v} cur={d} today={now.date} tab="routes" /></TopBar>
      <SyncLine />
      <DayPassBar v={v} date={d} />
      <div class="plan-split" ref={splitRef}>
        <div class="plan-map">
          {(mapEver || showMap) && (
            <RouteMap
              date={d}
              leg={leg}
              detail={detail}
              focusRow={focusRow}
              onSelectFocus={id => toggleFocus(id, 'map')}
              active={showMap}
              snap={wide ? 'wide' : mode}
              occludedBottom={occludedBottom}
            />
          )}
        </div>
        <section class="plan-sheet" ref={sheetRef} aria-label="경로 안내"
          style={wide ? undefined : { '--snap-y': snapY + 'px', transform: 'translateY(' + snapY + 'px)' }}>
          <div class="plan-handle" ref={handleRef}>
            <i class="sheet-grab" aria-hidden="true" />
            <span class="plan-handle-t">
              {leg ? leg.fromName + ' → ' + leg.toName : dayLabel(d) + ' 경로'}
            </span>
            <div class="plan-modes" role="group" aria-label="화면 배치">
              {[['map', '지도'], ['half', '반반'], ['list', '목록']].map(([k, lbl]) => (
                <button type="button" key={k} aria-pressed={mode === k} onClick={() => { haptic('snap'); setRoutesView(k); }}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div class="scroll plan-list" ref={listRef}>
            <div class="routes-in">
              {!allLegs.length ? (
                <div class="state">
                  <h2>이 날 이동 구간이 없음</h2>
                  <p>다른 날짜를 고르면 역·노선별 이동 경로를 볼 수 있음</p>
                </div>
              ) : (
                <>
                  <div class="rbar">
                    {hasMix && (
                      <div class="rbar-filter" role="group" aria-label="구간 종류">
                        <button type="button" class="chip" aria-pressed={!onlyTransit} onClick={() => setOnlyTransit(false)}>
                          전체 <span class="num">{allLegs.length}</span>
                        </button>
                        <button type="button" class="chip" aria-pressed={onlyTransit} onClick={() => setOnlyTransit(true)}>
                          대중교통 <span class="num">{transitLegs.length}</span>
                        </button>
                      </div>
                    )}
                    <LegStrip legs={legs} curId={leg ? leg.id : ''} onPick={selectLeg} />
                  </div>

                  {leg && detail && (
                    <>
                      <section class="rhead" ref={headRef} aria-label="선택한 이동 구간">
                        <div class="rhead-nav">
                          <button type="button" class="btn btn-plate btn-sm" disabled={!prevLeg} onClick={() => prevLeg && selectLeg(prevLeg.id)}>
                            <Icon name="left" />이전
                          </button>
                          <span class="rhead-pos num">구간 {legIdx + 1} / {legs.length}</span>
                          <button type="button" class="btn btn-plate btn-sm" disabled={!nextLeg} onClick={() => nextLeg && selectLeg(nextLeg.id)}>
                            다음<Icon name="right" />
                          </button>
                        </div>
                        <h1 class="rhead-title">{leg.fromName} <i aria-hidden="true">→</i> {leg.toName}</h1>
                        <p class="rhead-meta">
                          <span class="num">{fmtHM(seg.dep)} 출발 → {fmtHM(seg.arr)} 도착</span>
                          <b>{fmtDur(seg.minutes)}</b>
                          {fare && <span class="num">{fare}</span>}
                          {transfers && <span>{transfers}</span>}
                          {seg.pass && (
                            <span class="rhead-pass">
                              <Icon name="ticket" />
                              {passFull(seg) ? passLabel(seg) : passLabel(seg) + ' 일부'}
                            </span>
                          )}
                        </p>
                        {(seg.warn || lt) && (
                          <div class="rhead-warn">
                            {seg.warn && <p class="note-late"><Icon name="warn" /><span>{seg.warn}</span></p>}
                            {lt && <p class={lt.level !== 'info' ? 'note-late' : ''}><Icon name="moon" /><span>{lt.text}</span></p>}
                          </div>
                        )}
                        <RouteDiagram rows={detail.rows} focusId={focus.id} onTap={id => toggleFocus(id, 'list')} />
                      </section>

                      <p class="rhint">역이나 노선을 누르면 지도가 그 역·구간으로 확대됨</p>

                      <ol class="rsteps">
                        {detail.rows.map(r => (
                          <GuideRow
                            key={r.focusId}
                            r={r}
                            focused={focus.id === r.focusId}
                            onTap={id => toggleFocus(id, 'list')}
                            onAsk={setAskRide}
                          />
                        ))}
                      </ol>

                      <div class="racts">
                        {leg.isTransit && !leg.tail && (
                          <NextTrains date={leg.date} order={leg.toOrder} useGps={d === now.date && leg.status !== 'past'} />
                        )}
                        <div class="racts-row">
                          {seg.link && (
                            <a class="btn btn-plate btn-sm" href={seg.link} target="_blank" rel="noopener">
                              <Icon name="map" />구글 지도에서 경로 열기
                            </a>
                          )}
                          <button type="button" class="btn btn-plate btn-sm" onClick={() => go('plan', d)}>
                            <Icon name="path" />일정에서 보기
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </section>
      </div>
      {askRide && <AskStationSheet ride={askRide} onClose={() => setAskRide(null)} />}
    </main>
  );
}
