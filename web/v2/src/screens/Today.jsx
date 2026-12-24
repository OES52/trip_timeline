// 오늘: 여행 단계에 따라 바뀌는 첫 화면
//  전: 전광판 카운트다운 + 날짜별 여정 / 중: 지금·다음 + 길찾기 + 오늘 남은 일정 / 후: 여정 돌아보기
import { view, tn, nowMs, go, user, compassOpen } from '../data/store.js';
import { recordArrivalNow, recordDepartNow } from '../data/records.js';
import { dayLabel, md, fmtDur, fmtMin, toMin } from '../lib/time.js';
import { deadlineCue } from '../lib/deadline.js';
import { tempAt } from '../lib/rain.js';
import { phase, tripRange, nowNext, remainMin, predictedMin, pname, placeOf, vk, arrivedAt, departedAt, dayCity, dayRouteMain, dayPoints, daySpend, segModeName, segRides, weatherTips, wxLine, wxTempText, wxWetParts, MODE_KEY } from '../lib/trip.js';
import { money } from '../lib/money.js';
import { stepNow } from '../lib/steps.js';
import { navUrl, fmtDist } from '../lib/geo.js';
import { liveEta } from '../lib/liveEta.js';
import { pos, geoState, startGeo } from '../data/location.js';
import { onColor } from '../lib/colors.js';
import { TopBar, SyncLine } from '../ui/Shell.jsx';
import { Board } from '../ui/Board.jsx';
import { Timeline } from '../ui/Timeline.jsx';
import { ReplanBar } from '../ui/Replan.jsx';
import { NextTrains } from '../ui/NextTrains.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Temp } from '../ui/Temp.jsx';
import { WxText } from '../ui/WxText.jsx';
import { MODE_ICON, weatherInfo } from '../ui/icons.js';
import { Hm } from '../ui/Hm.jsx';
import { TodoBlock, BookingBlock, BookingButtons, ShowButton, DayPassBar } from '../ui/Extras.jsx';
import { bookingsFor, canShow } from '../lib/extras.js';

const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

/** 머리줄 왼쪽: 지금 여행의 어디쯤인지 */
function Title({ v, ph, now }) {
  const r = tripRange(v);
  if (ph === 'before') {
    const c = dayCity(v, v.dates[0]);
    return (
      <div class="ctx" style={{ '--c': c.color || 'var(--ink)' }}>
        <b class="num">D-{Math.max(0, dayDiff(now.date, r.first.date))}</b>
        <span>{dayLabel(r.first.date)} 출발</span>
      </div>
    );
  }
  if (ph === 'during') {
    const i = v.dates.indexOf(now.date);
    const c = dayCity(v, now.date);
    return (
      <div class="ctx" style={{ '--c': c.color || 'var(--ink)' }}>
        <b>{i >= 0 ? (i + 1) + '일차' : '여행 중'}</b>
        <span>{dayLabel(now.date)}{c.name ? ' ' + c.name : ''}</span>
      </div>
    );
  }
  return (
    <div class="ctx">
      <b>{ph === 'after' ? '여행 끝' : '여행'}</b>
      {r && <span class="num">{md(r.first.date)} – {md(r.last.date)}</span>}
    </div>
  );
}

/**
 * 오늘의 행동 카드 (전광판 바로 아래). 전광판은 "보는 곳", 여기는 "누르는 곳"
 *  큰 버튼은 상황마다 하나만: 머무는 중(도착 기록 있음) → 일정 종료 / 그 밖 → 다음 장소 길찾기
 *  나머지(도착 기록·경로·예약·보여주기)는 아래 작은 버튼 줄
 */
function NextUp({ v, now, weather }) {
  const { cur, next } = nowNext(v, now);
  const canRec = !!(user.value && user.value.canStamp);
  const curToday = !!cur && cur.date === now.date;
  const curArr = curToday ? arrivedAt(v, cur) : '';
  const curDep = curToday ? departedAt(v, cur) : '';
  // 일정 종료는 실제로 도착을 적은 곳에서만 (시간표상 "지금"이라고 안 간 곳에 도장이 찍히지 않게)
  const staying = canRec && curToday && !!curArr && !curDep;
  const curNeedsArrive = canRec && curToday && !curArr && !curDep;
  const hasNext = !!next && next.lat != null;
  if (!hasNext && !curToday) return <TodayWeather v={v} date={now.date} alone />;

  const seg = hasNext ? v.segTo.get(vk(next)) : null;
  const k = seg ? (seg.taxi && seg.taxi.on ? 'taxi' : MODE_KEY[seg.mode] || 'manual') : null;
  const isToday = hasNext && next.date === now.date;
  const rm = hasNext ? remainMin(v, next, now) : null;
  const pr = isToday ? predictedMin(v, next) : null;
  const arr = hasNext ? arrivedAt(v, next) : '';
  const pl = hasNext ? placeOf(v, next) : null;
  const books = hasNext ? bookingsFor(v, next, user.value ? user.value.id : '') : [];
  const showable = canShow(pl);
  const live = isToday && !arr && pos.value ? liveEta(v, next, pos.value, now.min) : null;
  const isTransit = !!(seg && seg.mode === '대중교통' && !(seg.taxi && seg.taxi.on));
  // 계획보다 일찍 닿았을 때도 여기서 바로 도착을 적을 수 있게 (보기 전용 사용자는 버튼 없음)
  const showRec = canRec && isToday && !arr;
  const navPrimary = hasNext && !staying;
  const nav = sm => (
    <a class={'btn btn-exit' + (sm ? ' btn-sm' : '')} href={navUrl(next.lat, next.lng)} target="_blank" rel="noopener"
      aria-label={pname(v, next) + ' 길찾기'}><Icon name="nav" />길찾기</a>
  );
  const more = (showRec || hasNext || seg || books.length > 0 || showable);
  return (
    <section class="nextup" aria-label="지금 할 일">
      {weather}
      {curToday && !curDep && (
        <div class="nextup-cur">
          <span class="tag tag-now">지금</span>
          <b class="nextup-cur-n">{pname(v, cur)}</b>
          <span class="nextup-cur-s">{curArr ? <><span class="num">{curArr}</span> 도착</> : cur.depart ? <><span class="num">~<Hm s={cur.depart} /></span> · 도착 기록 전</> : '도착 기록 전'}</span>
          {curNeedsArrive && (
            <button type="button" class="btn btn-plate btn-sm" onClick={() => recordArrivalNow(cur)} aria-label={pname(v, cur) + ' 도착 기록'}>
              <Icon name="clock" />도착 기록
            </button>
          )}
          <DueNote d={deadlineCue(cur, { here: true, now: now.min, arrived: !!curArr })} />
        </div>
      )}
      {hasNext && (
        <div class="nextup-t">
          <p class="nextup-k">다음</p>
          <p class="nextup-n">{pname(v, next)}</p>
          <p class="nextup-s">
            {isToday
              ? <><span class="num">{pr != null ? <Hm min={pr} /> : <Hm s={next.arrive} />}</span> 도착{rm != null && rm > 0 ? ', ' + fmtDur(rm) + ' 남음' : ''}</>
              : <>{dayLabel(next.date)} <span class="num"><Hm s={next.arrive} /></span></>}
            <Temp x={tempAt(v.rain && v.rain[next.date], pr != null ? pr : toMin(next.arrive))} />
          </p>
          {isToday && !arr && <DueNote d={deadlineCue(next, { now: now.min, eta: live && live.eta != null ? live.eta : pr != null ? pr : toMin(next.arrive) })} />}
          {seg && (
            <p class="nextup-s">
              <Icon name={MODE_ICON[k]} />{segModeName(seg)} {fmtDur(seg.minutes)}
              {segRides(seg).slice(0, 2).map((r, i) => <span class="line" key={i} style={r.color ? { '--lc': r.color, '--lt': onColor(r.color) } : undefined}>{r.line}</span>)}
            </p>
          )}
          {seg && isToday && <StepNow seg={seg} now={now} step={live && live.gpsStep} />}
          {isToday && !arr && <LiveEta live={live} />}
          {arr && <p class="nextup-s note-ok">실제 <span class="num">{arr}</span> 도착 기록함</p>}
        </div>
      )}
      <div class="nextup-act">
        {staying
          ? (
            <button type="button" class="btn btn-ok" onClick={() => recordDepartNow(cur)} aria-label={pname(v, cur) + ' 일정 종료'}>
              <Icon name="check" />일정 종료
            </button>
          )
          : navPrimary && nav(false)}
      </div>
      {isTransit && !arr && (
        <div class="nextup-trains">
          <NextTrains date={next.date} order={next.order} useGps={isToday} />
        </div>
      )}
      {more && (
        <div class="nextup-more">
          {showRec && (
            <button type="button" class="btn btn-plate btn-sm" onClick={() => recordArrivalNow(next)} aria-label={pname(v, next) + ' 도착 기록'}>
              <Icon name="clock" />도착 기록
            </button>
          )}
          {hasNext && !navPrimary && nav(true)}
          {hasNext && (
            <button type="button" class="btn btn-plate btn-sm" onClick={() => { compassOpen.value = vk(next); }}>
              <Icon name="compass" />나침반
            </button>
          )}
          {seg && (
            <button type="button" class="btn btn-plate btn-sm" onClick={() => go('routes', seg.date, String(seg.fromOrder))}>
              <Icon name="train" />경로·환승 지도
            </button>
          )}
          <BookingButtons list={books} />
          <ShowButton pl={pl} />
        </div>
      )}
    </section>
  );
}

/** 메모에 적은 마감: 가는 곳은 도착 예상 기준 여유, 지금 있는 곳은 남은 시간 */
function DueNote({ d }) {
  if (!d) return null;
  return (
    <p class={'nextup-due' + (d.late ? ' is-late' : '')}>
      <Icon name="clock" /><b>{d.word} <span class="num">{fmtMin(d.m)}</span></b><em>{d.text}</em>
      <span class="nextup-due-n">{d.note}</span>
    </p>
  );
}

/** 노선 배지 (노선 색) */
const Line = ({ r }) => (
  <span class="line" style={r.color ? { '--lc': r.color, '--lt': onColor(r.color) } : undefined}>{r.line}</span>
);
const toward = r => (r.head ? <span class="nextup-head"> · {r.head} 방면</span> : null);

/** 대중교통 구간: 지금 할 일 한 줄 (탈 역·시각 / 내릴 역·시각 / 갈아탈 곳). GPS 위치가 잡히면 실제 단계 기준 */
function StepNow({ seg, now, step }) {
  const st = step || stepNow(seg, now.min);
  if (!st) return null;
  const r = st.ride;
  if (st.kind === 'walk') {
    return st.min > 0 ? <p class="nextup-step"><Icon name="walk" />{r.to}에서 걸어서 <span class="num">{st.min}</span>분</p> : null;
  }
  if (st.kind === 'ride') {
    return (
      <>
        <p class="nextup-step">
          <Line r={r} />타는 중 · <span class="num">{r.arr}</span> {r.to}에서 내림
          {st.remRide != null && <span class="nextup-head"> (약 {st.remRide}분 남음)</span>}
        </p>
        {st.next && <p class="nextup-s">다음: <span class="num">{st.next.dep}</span> {st.next.from}에서 <Line r={st.next} /> 갈아타기</p>}
      </>
    );
  }
  return (
    <p class="nextup-step">
      <span class="num">{r.dep}</span> {r.from}에서 <Line r={r} />{st.kind === 'transfer' ? '갈아타기' : '타기'}{toward(r)}
      {st.missed && <em class="note-late"> · 계획 시각 지남</em>}
    </p>
  );
}

/** 실시간 GPS 기준 예상 도착·남은 시간·지연·진행률 (꺼져 있으면 바로 켤 수 있는 단추) */
function LiveEta({ live }) {
  const gs = geoState.value;
  if (!pos.value) {
    if (gs === 'off') {
      return (
        <button type="button" class="live-on" onClick={startGeo}>
          <Icon name="nav" />실시간 위치 켜서 남은 시간·지연 보기
        </button>
      );
    }
    if (gs === 'on') return <p class="nextup-s"><Icon name="nav" />GPS 위치 잡는 중…</p>;
    return null;
  }
  if (!live) return null;

  if (live.phase === 'far') {
    return <p class="nextup-s"><Icon name="nav" />여기서 직선 <span class="num">{fmtDist(live.dist)}</span></p>;
  }
  if (live.phase === 'before_depart') {
    return (
      <p class="nextup-s">
        <Icon name="clock" />출발 전 · <span class="num">{fmtMin(live.schedDep)}</span> 출발까지{' '}
        <span class="num">{live.waitDep > 0 ? fmtDur(live.waitDep) : '지금 출발'}</span>
      </p>
    );
  }
  if (live.phase === 'arriving') {
    return (
      <div class="live">
        <p class="live-main">
          <Icon name="pin" /><b>거의 도착</b> · <span class="num">{fmtDist(live.dist)}</span>
          {live.diff != null && (
            live.diff >= 0
              ? <em class="note-ok"> · {live.diff === 0 ? '정시' : live.diff + '분 여유'}</em>
              : <em class="note-late"> · {-live.diff}분 늦음</em>
          )}
        </p>
      </div>
    );
  }

  const diffNode = live.diff == null ? null
    : live.diff > 0 ? <em class="note-ok"> · {live.diff}분 여유</em>
    : live.diff === 0 ? <em class="note-ok"> · 정시 예상</em>
    : <em class="note-late"> · {-live.diff}분 늦음</em>;

  let sub = null;
  if (live.phase === 'not_departed') {
    sub = <p class="live-sub note-late">아직 출발 전 (계획 출발 {fmtMin(live.schedDep)} +{live.lateDep}분) · 지금 출발 시</p>;
  } else if (live.phase === 'board_walk') {
    const stn = live.walkToStn === 0
      ? '승차역 대기 중'
      : '승차역까지 도보 약 ' + live.walkToStn + '분' + (live.stnDist != null ? ' (' + fmtDist(live.stnDist) + ')' : '');
    const margin = live.trainMargin == null ? null
      : live.trainMargin >= 0 ? <em class="note-ok"> · {live.ride.dep} 열차 {live.trainMargin}분 여유</em>
      : <em class="note-late"> · {live.ride.dep} 열차 {-live.trainMargin}분 부족</em>;
    sub = <p class="live-sub">{stn}{margin}</p>;
  } else if (live.phase === 'transfer') {
    sub = live.missed
      ? <p class="live-sub note-late">계획 환승({live.ride.dep}) 지남 · 아래 다음 차량 확인</p>
      : live.trainMargin != null
        ? <p class="live-sub">환승 대기 · {live.ride.dep} 출발까지 {live.trainMargin}분 여유</p>
        : null;
  } else if (live.phase === 'final_walk' || live.phase === 'walk') {
    sub = <p class="live-sub">남은 도보 거리 약 <span class="num">{fmtDist(live.dist)}</span></p>;
  } else if (live.approx) {
    sub = <p class="live-sub">경로 밖 이동 · 직선 <span class="num">{fmtDist(live.dist)}</span> 기준 어림</p>;
  }

  return (
    <div class={'live' + (live.diff != null && live.diff < -3 ? ' is-late' : '')}>
      <p class="live-main">
        <Icon name={live.phase === 'walk' || live.phase === 'final_walk' ? 'walk' : 'nav'} />
        <span>GPS 예상 <b class="num">{fmtMin(live.eta)}</b> 도착</span>
        {live.remMin > 0 && <span>· <b class="num">{fmtDur(live.remMin)}</b> 남음</span>}
        {diffNode}
      </p>
      {sub}
      {live.progress != null && live.progress > 0 && (
        <div class="live-prog" aria-label={'이동 진행률 ' + live.progress + '%'}>
          <i class="live-bar"><b style={{ transform: 'scaleX(' + Math.min(1, Math.max(0, live.progress / 100)) + ')' }} /></i>
          <span class="num">{live.progress}%</span>
        </div>
      )}
    </div>
  );
}

/**
 * 날짜별 여정: 도시색 띠 + 날짜 + 지나는 도시 + 장소 수·1인당 금액. 누르면 그날 일정
 *  도시는 그날 주로 다니는 곳만 (비행기·밤버스로 오가는 인천·반대편 도시는 일정 화면 표지판에만)
 */
function TripDays({ v, now }) {
  return (
    <section class="block" aria-labelledby="days-h">
      <h2 class="block-h" id="days-h">여정</h2>
      <ol class="days">
        {v.dates.map((d, i) => {
          const c = dayCity(v, d);
          const route = dayRouteMain(v, d);
          const sp = daySpend(v, d);
          const past = d < now.date, today = d === now.date;
          return (
            <li key={d}>
              <button type="button" class={'dayrow' + (past ? ' is-past' : '') + (today ? ' is-today' : '')} style={{ '--c': c.color || 'var(--ink-3)' }} onClick={() => go('plan', d)}>
                <span class="dayrow-n">{i + 1}일차</span>
                <span class="dayrow-d">
                  <b>{dayLabel(d)}{today && <em class="tag tag-now">오늘</em>}</b>
                  <span class="dayrow-r">{route.map(x => x.name).join(' › ')}</span>
                </span>
                <span class="dayrow-x">
                  <span><b class="num">{dayPoints(v, d).length}</b>곳</span>
                  {sp.total > 0 && <span class="num">{money(sp.total, v.rate)}</span>}
                </span>
                <Icon name="right" />
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** 오늘 날씨 한 줄 + 준비물 (행동 카드 맨 위). 비 확률은 여기 한 번만 */
function TodayWeather({ v, date, alone }) {
  const w = v.weather && v.weather[date];
  const wl = wxLine(w);   // 기온은 가장 오래 머무는 도시, 비·눈은 도시마다
  if (!wl) return null;
  const [ic, label] = weatherInfo(wl.code);
  const tips = weatherTips(w);
  return (
    <div class={'today-w' + (alone ? ' is-alone' : '')} role="group" aria-label="오늘 날씨와 준비물">
      <span class="today-w-main">
        <Icon name={ic} label={label} />
        <b>{(wl.multi && wl.city ? wl.city + ' ' : '') + (label || '날씨')}</b>
        <span class="num">{wxTempText(wl, true)}</span>
        <WxText class="today-w-pop" parts={wxWetParts(wl)} />
      </span>
      {tips.map((t, i) => <span class={'wtip is-' + t.kind} key={i}><Icon name={t.icon} />{t.text}</span>)}
    </div>
  );
}

export function Today() {
  const v = view.value;
  const now = tn.value;   // 자정 넘어 전날 일정이 이어지는 중이면 전날 기준
  const ph = phase(v, new Date(nowMs.value));
  const nn = ph === 'during' ? nowNext(v, now) : null;
  // 카드가 지금·다음을 맡으니, 아래 목록은 그다음부터 (같은 장소가 세 번 나오지 않게)
  const shownUpTo = !nn ? null
    : nn.next && nn.next.date === now.date ? nn.next.order
      : nn.cur && nn.cur.date === now.date ? nn.cur.order : null;
  const restCount = shownUpTo == null ? 0 : dayPoints(v, now.date).filter(p => p.order > shownUpTo).length;
  return (
    <main class="screen today">
      <TopBar><Title v={v} ph={ph} now={now} /></TopBar>
      <SyncLine />
      <DayPassBar v={v} date={now.date} />
      <div class="scroll">
        <Board />
        <div class="today-in">
          {ph === 'during' && <NextUp v={v} now={now} weather={<TodayWeather v={v} date={now.date} />} />}
          {ph === 'during' && <ReplanBar date={now.date} />}
          {ph === 'during' && restCount > 0 && (
            <section class="block" aria-labelledby="left-h">
              <div class="block-row">
                <h2 class="block-h" id="left-h">그다음 일정 <span class="num">{restCount}</span>곳</h2>
                <button type="button" class="btn btn-quiet btn-sm" onClick={() => go('plan', now.date)}>하루 전체 보기</button>
              </div>
              <Timeline date={now.date} fromOrder={shownUpTo} compact />
            </section>
          )}
          {(ph === 'before' || ph === 'during') && <TodoBlock v={v} today={now.date} />}
          {(ph === 'before' || ph === 'during') && <BookingBlock v={v} today={now.date} />}
          <TripDays v={v} now={now} />
        </div>
      </div>
    </main>
  );
}
