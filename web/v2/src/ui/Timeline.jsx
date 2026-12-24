// 하루 타임라인. 오늘 화면(남은 일정)과 일정 화면이 같은 부품을 씀
//  장소 줄 하나 = 시각 | 선 위의 점 | 이름·한 줄 설명 | 행동 하나. 누르면 펼쳐서 사진·영업시간·메모
import { useEffect, useRef, useState } from 'preact/hooks';
import { view, tn, picked, pick, user, openDialog, askConfirm, go } from '../data/store.js';
import { recordArrivalNow, recordDepartNow, undoArrival, toggleVisit } from '../data/records.js';
import { editing, canEdit, changeStay, skipStop, setTaxi, replanDay, replanKey, moveStop } from '../data/edit.js';
import { reorderLimits, upTarget, downTarget } from '../lib/reorder.js';
import { toMin, hhmm, fmtDur, hmParts, fmtHM, fmtMin } from '../lib/time.js';
import {
  vk, placeOf, pname, dayPoints, stopStates, isVisited, arrivedAt, departedAt, arrivalDiff, recordDiff, predictedMin, replanCue, replanAnchor,
  MODE_KEY, segModeName, segRides, lastTrain, nightRide, passText, planPerYen,
} from '../lib/trip.js';
import { Hm } from './Hm.jsx';
import { BookingButtons, ShowButton } from './Extras.jsx';
import { bookingsFor, canShow } from '../lib/extras.js';
import { hoursFor, warnings } from '../lib/hours.js';
import { sunsetMin, sunriseMin } from '../lib/sun.js';
import { rainEvents, tempAt, tempShown } from '../lib/rain.js';
import { deadlineLines, isUrgent } from '../lib/deadline.js';
import { canSplit, stepRows, passFull, passLabel } from '../lib/steps.js';
import { YEN, costText, perText } from '../lib/money.js';
import { navUrl, fmtDist, photoUrl, PHOTO_FULL, PHOTO_SLOW } from '../lib/geo.js';
import { slowNet } from '../lib/power.js';
import { onColor } from '../lib/colors.js';
import { Icon } from './Icon.jsx';
import { Temp } from './Temp.jsx';
import { TipIcon } from './TipIcon.jsx';
import { MODE_ICON, vehicleIcon, placeIcon, manualIcon } from './icons.js';
import { NextTrains } from './NextTrains.jsx';
import { useAutoAnimate } from './hooks.js';
import { openLightbox } from './lightbox.js';
import { SmoothImg } from './SmoothImg.jsx';

const sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n);

/** 구간의 선 색과 모양 */
function segLine(s) {
  if (!s) return { c: 'var(--hair-2)', dash: false };
  if (s.taxi && s.taxi.on) return { c: 'var(--mode-car)', dash: false };
  const k = MODE_KEY[s.mode] || 'manual';
  if (k === 'transit') { const r = segRides(s)[0]; return { c: (r && r.color) || 'var(--mode-transit)', dash: false }; }
  if (k === 'walk') return { c: 'var(--mode-walk)', dash: true };
  if (k === 'car') return { c: 'var(--mode-car)', dash: false };
  return { c: 'var(--ink-3)', dash: true };
}

function LineBadge({ line, color }) {
  return <span class="line" style={color ? { '--lc': color, '--lt': onColor(color) } : undefined}>{line}</span>;
}

/* ── 장소 줄 ── */
function Stop({ v, p, state, first, last, cIn, cOut, open, onToggle, compact, on, simStop, cue, wet, temp, showTemp }) {
  const pl = placeOf(v, p);
  const key = vk(p);
  const name = pname(v, p);
  const visited = isVisited(v, p);
  const arr = arrivedAt(v, p);
  const dep = departedAt(v, p);
  const diff = arrivalDiff(v, p);
  const pred = predictedMin(v, p);
  const predDiff = pred != null && toMin(p.arrive) != null ? pred - toMin(p.arrive) : 0;   // 고정 시각에서 흡수되면 0 → 안 보임
  const was = p.plan && p.plan.arrive && p.plan.arrive !== p.arrive ? hmParts(p.plan.arrive) : null;   // 실시간 계산 전 원래 시각
  const warns = warnings(p, pl, v.closeSoonMin);
  const type = pl && pl.type ? pl.type : '';
  const sub = p.activity || (pl && pl.area) || type;
  const hf = pl ? hoursFor(pl.hours, p.date) : null;
  const sp = v.spend[key];
  const spPlanRaw = sp ? planPerYen(p, v.rate) : null;
  const spPlan = spPlanRaw != null ? Math.round(spPlanRaw) : null;   // 지출 기록 옆에 보여줄 계획(엔)
  const canNav = p.lat != null && p.lng != null;
  const canRec = !!(user.value && user.value.canStamp);
  const busy = editing.value;   // 보기 전용 사용자는 기록 버튼이 없음
  const ap = hmParts(p.arrive), dp = hmParts(p.depart);   // 24시 넘긴 시각은 "익일"
  const ride = nightRide(v, p);   // 야간버스처럼 밤새 타고 가는 곳
  const pass = passText(p);       // 시장·상점가처럼 들어간 곳과 나오는 곳이 다른 곳

  const facts = [];
  if (p.stay) facts.push(['체류', fmtDur(p.stay)]);
  if (p.fixed) facts.push(['고정', p.fixed]);
  if (p.yen != null && !isNaN(p.yen)) facts.push(['예산', YEN(p.yen) + (p.per ? ' (1인 ' + perText(p, v.rate) + ')' : '')]);
  else if (pl && costText(pl)) facts.push(['예상', costText(pl)]);
  if (hf) facts.push(['영업', (hf.closed ? '휴무' : hf.text) + (hf.label ? ' (' + hf.label + ')' : '')]);
  if (pl && pl.closed) facts.push(['휴무', pl.closed]);
  if (sp) facts.push(['실제', YEN(sp.amount) + (sp.memo ? ' (' + sp.memo + ')' : '')]);
  if (p.slack != null && !isNaN(p.slack)) facts.push(p.slack < 0 ? ['시간', Math.abs(p.slack) + '분 늦음', 'late'] : ['여유', p.slack + '분', 'ok']);

  const infoExists = !!(
    (pl && pl.photos && pl.photos[0]) ||
    name !== p.place ||
    facts.length > 0 ||
    (pl && pl.menu && pl.menu.length > 0) ||
    (pl && pl.intro) ||
    p.memo
  );
  const fullPhotos = pl && pl.photos ? pl.photos.map(u => photoUrl(u, slowNet.value ? PHOTO_SLOW : PHOTO_FULL)) : [];

  const simRisk = !!(simStop && simStop.newWarns.length > 0);
  const simAp = simStop && simStop.arrive ? hmParts(simStop.arrive) : null;

  return (
    <li class={'stop is-' + state + (visited ? ' is-done' : '') + (first ? ' is-first' : '') + (last ? ' is-last' : '') + (open ? ' is-open' : '') + (on ? ' is-picked' : '') + (simRisk ? ' is-sim-risk' : '')} data-wet={wet || undefined}
      style={{ '--c-in': cIn, '--c-out': cOut }} data-key={key}>
      <div class="stop-rail" aria-hidden="true"><i class="dot">{visited && <Icon name="check" />}</i></div>
      <button type="button" class="stop-head" aria-expanded={open} aria-controls={'more-' + key} onClick={onToggle}>
        <span class="stop-time">
          {ap.nd && <span class="nd">익일</span>}
          <b class="num">{ap.t}</b>
          {p.depart && p.depart !== p.arrive && dp.nd && !ap.nd && <span class="nd">익일</span>}
          {p.depart && p.depart !== p.arrive && <span class="num">~{dp.t}</span>}
          {was && <span class="stop-was"><span class="sr">원래 계획 </span><s class="num">{was.nd ? '익일 ' : ''}{was.t}</s></span>}
          {simAp && (
            <span class={'stop-sim-t num ' + (simRisk ? 'is-risk' : '')}>
              →{simAp.nd ? '익일 ' : ''}{simAp.t}
            </span>
          )}
          {!simAp && (arr
            ? <span class={'stop-real ' + (diff > 0 ? 'note-late' : 'note-ok')}>{dep ? <>종료 <span class="num">{dep}</span></> : <>실제 <span class="num">{arr}</span></>}{diff ? ' (' + sgn(diff) + ')' : ''}</span>
            : predDiff
              ? <span class={'stop-real ' + (predDiff > 0 ? 'note-late' : 'note-ok')}>예상 <span class="num"><Hm min={pred} /></span></span>
              : null)}
          {(showTemp || open) && <Temp x={temp} />}
        </span>
        <span class="stop-body">
          <span class="stop-n">
            {name}
            {state === 'now' && <em class="tag tag-now">{ride ? '타는 중' : '지금'}</em>}
            {state === 'next' && <em class="tag tag-next">다음</em>}
          </span>
          {sub && <span class="stop-m">{type && <Icon name={placeIcon(type, name)} label={type} />}<span>{sub}</span></span>}
          {pass && <span class="stop-m"><Icon name="walk" /><span>{pass}</span></span>}
          {warns.map((w, i) => <span class="stop-w" key={i}><Icon name="warn" label="주의" /><span>{w}</span></span>)}
          {simStop && simStop.newWarns.map((w, i) => <span class="stop-sim-w" key={'sw' + i}><Icon name="warn" label="지연 충돌" /><span>지연 시: {w}</span></span>)}
          {p.slack != null && p.slack < 0 && <span class="stop-w"><Icon name="clock" /><span>{Math.abs(p.slack)}분 늦음</span></span>}
        </span>
        <Icon name="down" class="stop-caret" />
      </button>
      {!open && state === 'next' && canNav && !compact && (
        <div class="stop-act">
          <a class="btn btn-exit btn-sm" href={navUrl(p.lat, p.lng)} target="_blank" rel="noopener"><Icon name="nav" />길찾기</a>
        </div>
      )}
      {!open && state === 'now' && canRec && !dep && (
        <div class="stop-act">
          {arr
            ? <button type="button" class="btn btn-ok btn-sm" onClick={() => recordDepartNow(p)}><Icon name="check" />일정 종료</button>
            : <button type="button" class="btn btn-plate btn-sm" onClick={() => recordArrivalNow(p)}>도착 기록</button>}
        </div>
      )}
      {cue && (
        <div class={'stop-cue' + (open ? ' is-open' : '')}>
          <button type="button" class="btn btn-plate btn-sm" disabled={!!busy} onClick={() => replanDay(p.date, replanAnchor(v, p), name)}
            aria-label={'계획보다 ' + Math.abs(cue.delay) + '분 ' + (cue.delay > 0 ? '늦음' : '빠름') + ', 이 시각 기준으로 남은 일정 다시 계산'}>
            <Icon name="reload" />남은 일정 다시 계산
          </button>
          {busy && busy.key === replanKey(p.date) && <span class="adj-busy" role="status"><Icon name="hourglass" />계산 중</span>}
        </div>
      )}
      {open && (
        <div class="stop-more" id={'more-' + key}>
          {/* 자주 누르는 것부터: 기록(도착·일정 종료·되돌리기·도장·지출), 길찾기 → 정보(사진·영업·메모) → 일정 조정 */}
          {canRec && (
            <div class="rec" role="group" aria-label="기록">
              {!arr ? (
                <button type="button" class="btn btn-plate btn-sm" onClick={() => recordArrivalNow(p)}><Icon name="clock" />도착 기록</button>
              ) : !dep ? (
                <>
                  <button type="button" class="btn btn-ok btn-sm" onClick={() => recordDepartNow(p)}><Icon name="check" />일정 종료</button>
                  <button type="button" class="btn btn-plate btn-sm" onClick={() => openDialog({ kind: 'arrive', key })} aria-label={'도착 ' + arr + ', 시각 고치기'}><Icon name="clock" />도착 <span class="num">{arr}</span></button>
                  <button type="button" class="btn btn-quiet btn-sm" onClick={() => undoArrival(p)}><Icon name="reload" />되돌리기</button>
                </>
              ) : (
                <>
                  <button type="button" class="btn btn-plate btn-sm" onClick={() => openDialog({ kind: 'arrive', key })} aria-label={'도착 ' + arr + ', 종료 ' + dep + ', 시각 고치기'}><Icon name="clock" /><span class="num">{arr}~{dep}</span></button>
                  <button type="button" class="btn btn-quiet btn-sm" onClick={() => undoArrival(p)}><Icon name="reload" />종료 되돌리기</button>
                </>
              )}
              <button type="button" class={'btn btn-sm ' + (visited ? 'btn-seal' : 'btn-plate')} aria-pressed={visited} onClick={() => toggleVisit(p)}>
                <Icon name="stamp" />{visited ? '도장 찍음' : '도장 찍기'}
              </button>
              <button type="button" class="btn btn-plate btn-sm" onClick={() => openDialog({ kind: 'spend', key })}
                aria-label={sp ? '지출 ' + YEN(sp.amount) + (spPlan != null ? ', 계획 ' + YEN(spPlan) : '') + ', 고치기' : undefined}>
                <Icon name="wallet" />{sp
                  ? <>지출 <span class={'num' + (spPlan != null && sp.amount > spPlan ? ' note-late' : '')}>{YEN(sp.amount)}</span>{spPlan != null && <> · 계획 <span class="num">{YEN(spPlan)}</span></>}</>
                  : '지출 기록'}
              </button>
            </div>
          )}
          {(() => {
            const books = bookingsFor(v, p, user.value ? user.value.id : '');
            const hasBtns = canNav || !!(pl && pl.link) || canShow(pl);
            if (!hasBtns && !books.length) return null;
            return (
              <div class="stop-actions">
                {hasBtns && (
                  <div class="stop-btns">
                    {canNav && <a class="btn btn-sm btn-exit" href={navUrl(p.lat, p.lng)} target="_blank" rel="noopener"><Icon name="nav" />길찾기</a>}
                    {pl && pl.link && <a class="btn btn-plate btn-sm" href={pl.link} target="_blank" rel="noopener"><Icon name="map" />지도에서 보기</a>}
                    <ShowButton pl={pl} />
                  </div>
                )}
                {books.length > 0 && (
                  <div class="stop-books">
                    <BookingButtons list={books} />
                  </div>
                )}
              </div>
            );
          })()}
          {infoExists && (
            <div class="stop-card">
              {fullPhotos.length > 0 && (
                <button type="button" class="stop-photo-btn img-skel" aria-label={name + ' 사진 크게 보기'}
                  onClick={e => { const img = e.currentTarget.querySelector('img'); openLightbox(fullPhotos, 0, [img]); }}>
                  <SmoothImg class="stop-photo" src={fullPhotos[0]}
                    onError={e => { const btn = e.currentTarget.closest('.stop-photo-btn'); if (btn) btn.hidden = true; }} />
                </button>
              )}
              {name !== p.place && <p class="stop-alt">{p.place}</p>}
              {facts.length > 0 && (
                <dl class="facts">
                  {facts.map(([k, val, tone]) => <div key={k}><dt>{k}</dt><dd class={tone ? 'note-' + tone : undefined}>{val}</dd></div>)}
                </dl>
              )}
              {pl && pl.menu && pl.menu.length > 0 && <ul class="menu">{pl.menu.slice(0, 5).map((m, i) => <li key={i}>{m}</li>)}</ul>}
              {pl && pl.intro && <p class="stop-intro">{pl.intro}</p>}
              {p.memo && <p class="stop-memo">{p.memo}</p>}
            </div>
          )}
          {canEdit() && state !== 'past' && (
            <div class="adj" role="group" aria-label="일정 조정">
              <span class="adj-h">일정 조정</span>
              <button type="button" class="btn btn-plate btn-sm" disabled={!!busy || !p.stay} onClick={() => changeStay(p, name, -15)} aria-label="체류 15분 줄이기">체류 −15분</button>
              <button type="button" class="btn btn-plate btn-sm" disabled={!!busy} onClick={() => changeStay(p, name, 15)} aria-label="체류 15분 늘리기">체류 +15분</button>
              <button type="button" class="btn btn-quiet btn-sm btn-danger" disabled={!!busy} onClick={() => askConfirm({ title: '일정 건너뛰기: ' + name, body: '모두의 일정에서 ' + name + '을(를) 빼고 뒤 일정을 당김. 바로 되돌리기 가능', ok: '건너뛰기', onOk: () => skipStop(p, name) })}>건너뛰기</button>
              {(() => {
                const lim = reorderLimits(v, p, tn.value.date);
                if (!lim.addAfter) return null;
                return (
                  <>
                    {lim.up && <button type="button" class="btn btn-plate btn-sm" disabled={!!busy} onClick={() => moveStop(p, upTarget(v, p), name)} aria-label={name + ' 한 칸 위로'}>위로</button>}
                    {lim.down && <button type="button" class="btn btn-plate btn-sm" disabled={!!busy} onClick={() => moveStop(p, downTarget(v, p), name)} aria-label={name + ' 한 칸 아래로'}>아래로</button>}
                    {lim.move && <button type="button" class="btn btn-plate btn-sm" disabled={!!busy} onClick={() => openDialog({ kind: 'moveDay', key })}>다른 날로</button>}
                    <button type="button" class="btn btn-plate btn-sm adj-wide" disabled={!!busy} onClick={() => openDialog({ kind: 'addStop', key })}>뒤에 장소 추가</button>
                  </>
                );
              })()}
              {busy && busy.key === key && <p class="adj-busy" role="status"><Icon name="hourglass" />경로 다시 계산 중. 10~30초 걸림</p>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/* ── 이동 줄 ── */
function Move({ v, s, past, open, onToggle, fromName, toName, now, tail, simSeg, wet }) {
  const taxiOn = s.taxi && s.taxi.on;
  const k = taxiOn ? 'taxi' : MODE_KEY[s.mode] || 'manual';
  const rides = segRides(s);
  const ln = segLine(s);
  const lt = lastTrain(s, now);
  const split = canSplit(s);
  const approx = String(s.summary || '').indexOf('[같은 요일 시간표 기준]') === 0;
  const fare = s.fare != null && !isNaN(s.fare) && s.fare > 0 ? YEN(s.fare) : '';
  const transfers = s.transfers !== '' && Number(s.transfers) > 0 ? '환승 ' + s.transfers + '회' : '';
  const key = s.date + '>' + s.fromOrder;
  const summary = String(s.summary || '').replace('[같은 요일 시간표 기준]', '').trim();
  return (
    <>
      <li class={'move k-' + k + (ln.dash ? ' is-dash' : '') + (past ? ' is-past' : '') + (open ? ' is-open' : '')} style={{ '--c': ln.c }} data-wet={wet || undefined}>
        <div class="move-rail" aria-hidden="true" />
        <button type="button" class="move-head" aria-expanded={open} aria-controls={'mv-' + key} onClick={onToggle}>
          <Icon name={k === 'manual' ? manualIcon(fromName, toName, summary) : MODE_ICON[k]} label={rides.length ? segModeName(s) : undefined} />
          <b>{tail ? '다음 날로 ' : ''}{rides.length ? '' : segModeName(s) + ' '}{fmtDur(s.minutes)}</b>
          {rides.slice(0, 3).map((r, i) => <LineBadge key={i} line={r.line} color={r.color} />)}
          {rides.length > 3 && <span class="move-x">외 {rides.length - 3}</span>}
          {fare && <span class="move-x num">{fare}</span>}
          {transfers && <span class="move-x">{transfers}</span>}
          <Icon name="down" class="move-caret" />
        </button>
        {(s.warn || (lt && lt.level !== 'info') || simSeg) && (
          <div class="move-alert">
            {s.warn && <p><Icon name="warn" label="주의" /><span>{s.warn}</span></p>}
            {lt && lt.level !== 'info' && <p><Icon name="moon" label="막차" /><span>{lt.text}</span></p>}
            {simSeg && <p class={'move-sim-a is-' + simSeg.level}><Icon name="moon" label="지연 막차 경고" /><span>지연 시: {simSeg.text}</span></p>}
          </div>
        )}
        {open && (
          <div class="move-more" id={'mv-' + key}>
            <p class="num move-t">{fmtHM(s.dep)} 출발, {fmtHM(s.arr)} 도착</p>
            {lt && lt.level === 'info' && <p class="move-i"><Icon name="moon" /><span>{lt.text}</span></p>}
            {s.walkHint && <p class="move-i note-ok"><Icon name="walk" /><span>걸어도 됨: {s.walkHint}</span></p>}
            {s.pass && passFull(s) && <p class="move-i"><Icon name="ticket" /><span>{passLabel(s)} 사용{s.passFare > 0 ? ' (원래 ' + YEN(s.passFare) + ')' : ''}</span></p>}
            {s.pass && !passFull(s) && <p class="move-i"><Icon name="ticket" /><span>일부만 {passLabel(s)}, 요금 확인</span></p>}
            {s.taxi && (
              <p class="move-i"><Icon name="taxi" /><span>
                택시 약 {s.taxi.min}분, 1인 {YEN(s.taxi.perLow)}~{YEN(s.taxi.perHigh)}
                {s.taxi.saved > 0 ? ' (대중교통보다 ' + s.taxi.saved + '분 빠름)' : ''}{s.taxi.night ? ', 심야 할증' : ''}
              </span></p>
            )}
            {s.taxi && canEdit() && !past && !tail && (
              <button type="button" class="btn btn-plate btn-sm" disabled={!!editing.value} onClick={() => setTaxi(s, !taxiOn)}>
                <Icon name={taxiOn ? 'train' : 'taxi'} />{taxiOn ? '원래 이동수단으로' : '택시로 가기'}
              </button>
            )}
            {editing.value && editing.value.key === s.date + '#' + s.fromOrder && <p class="adj-busy" role="status"><Icon name="hourglass" />경로 다시 계산 중. 10~30초 걸림</p>}
            {!split && k !== 'walk' && summary && <p class="move-s">{summary}</p>}
            {approx && <p class="move-s">시간표는 같은 요일 기준 근사값</p>}
            <button type="button" class="btn btn-plate btn-sm" onClick={() => go('routes', s.date, tail ? 'over' : String(s.fromOrder))}>
              <Icon name="train" />경로·환승 지도로 보기
            </button>
            {s.mode === '대중교통' && !taxiOn && !tail && (
              <NextTrains date={s.date} order={s.toOrder} useGps={s.date === now.date && !past} />
            )}
            {s.link && <a class="btn btn-plate btn-sm" href={s.link} target="_blank" rel="noopener"><Icon name="map" />구글 지도에서 경로 보기</a>}
          </div>
        )}
      </li>
      {open && split && stepRows(s, fromName, toName).map((r, i) => <Step key={key + i} r={r} wet={wet} />)}
    </>
  );
}

/* ── 환승 단계 줄 ── */
function Step({ r, wet: w }) {
  const wet = w || undefined;
  if (r.type === 'station') {
    return (
      <li class="step step-st" style={{ '--c1': r.c1, '--c2': r.c2 }} data-wet={wet}>
        <span class="step-time num">{r.nd && <span class="nd">익일</span>}{r.time}{r.time2 && <small>{r.nd2 && !r.nd ? '익일 ' : ''}{r.time2} 출발</small>}</span>
        <div class="step-rail" aria-hidden="true"><i /></div>
        <p class="step-b"><b>{r.name}</b>{r.ja && <span class="ja">{r.ja}</span>}<span class="step-k">{r.kind}</span></p>
      </li>
    );
  }
  if (r.type === 'walk') {
    return (
      <li class="step step-walk" style={{ '--c': r.c }} data-wet={wet}>
        <span class="step-time" />
        <div class="step-rail" aria-hidden="true" />
        <div class="step-b">
          <p class="step-h"><Icon name="walk" /><b>{r.label} {r.min}분</b>{r.m > 0 && <span class="num">{fmtDist(r.m)}</span>}</p>
          <p class="step-s">{r.from}에서 {r.to}{r.note ? ' (' + r.note + ')' : ''}{r.wait ? ', 대기 약 ' + r.wait + '분' : ''}</p>
        </div>
      </li>
    );
  }
  return (
    <li class="step step-ride" style={{ '--c': r.c }} data-wet={wet}>
      <span class="step-time" />
      <div class="step-rail" aria-hidden="true" />
      <div class="step-b">
        <p class="step-h">
          <TipIcon name={vehicleIcon(r.vehicle, r.line)} label={r.vehicle} />
          <LineBadge line={r.line} color={r.color} />
          <b>{r.min}분</b>{r.stops > 0 && <span>{r.stops}정거장</span>}
        </p>
        <p class="step-s">
          {r.head && <span>{r.head}{r.jhead && <span class="ja">{r.jhead}</span>} 방면</span>}
          {r.jline && <span class="ja">{r.jline}</span>}
          {r.pass === 'pass' && <span class="step-pay">{r.passName || '패스'}</span>}
          {r.pass === 'card' && <span class="step-pay">IC카드·현금</span>}
        </p>
      </div>
    </li>
  );
}

function NowLine({ min, wet }) {
  return (
    <li class="nowline" data-wet={wet || undefined} role="separator" aria-label={'지금 ' + hhmm(min)}>
      <span class="now-chip">今 {hhmm(min)}</span><i />
    </li>
  );
}

/** 일몰·일출 선. rise면 일출, first면 1월 1일 첫 일출(初日の出) */
function SunLine({ min, where, rise, first, wet }) {
  const name = rise ? (first ? '첫 일출' : '일출') : '일몰';
  return (
    <li class={'sunline' + (rise ? ' is-rise' : '') + (first ? ' is-first' : '')} data-wet={wet || undefined} role="separator" aria-label={name + ' ' + hhmm(min) + (where ? ', ' + where : '')}>
      <span class="num">{hhmm(min)}</span>
      <span class="sun-l"><Icon name={rise ? 'sun' : 'sunset'} /><span>{name}{first && <span class="ja">初日の出</span>}{where ? ', ' + where : ''}</span></span>
    </li>
  );
}

/** 비·눈 선: 시작·세기 바뀜·그침. 아래 줄들의 왼쪽 띠(data-wet)가 다음 비 선까지 이어짐 */
function RainLine({ e, where }) {
  const text = e.title + (where ? ', ' + where : '');
  return (
    <li class="sunline rainline" data-wet={e.strip || undefined} role="separator" aria-label={text + ' ' + fmtMin(e.m) + (e.detail ? ', ' + e.detail : '')}>
      <span class="num">{e.m >= 1440 && <span class="nd">익일</span>}{hhmm(e.m)}</span>
      <span class="sun-l"><Icon name={e.icon} /><span><b>{e.title}</b>{where ? ', ' + where : ''}</span></span>
      {e.detail && <span class="mark-d">{e.detail}</span>}
    </li>
  );
}

/** 마감 선: 메모에 적은 마감 시각과 여유. 못 맞추면 빨강 (글에도 "늦음"). 메모 글은 무슨 마감인지 모를 때와 장소를 펼쳤을 때(full)만 */
function DueLine({ d, wet, full }) {
  const text = d.word + (d.text ? ', ' + d.text : '');
  return (
    <li class={'sunline dueline' + (d.late ? ' is-late' : '')} data-wet={wet || undefined} role="separator" aria-label={text + ' ' + fmtMin(d.m) + ', ' + d.note}>
      <span class="num">{d.m >= 1440 && <span class="nd">익일</span>}{hhmm(d.m)}</span>
      <span class="sun-l"><Icon name="clock" /><span><b>{d.word}</b>{d.text ? <>, <em>{d.text}</em></> : ''}</span></span>
      {(full || d.word === '마감') && <span class="mark-d">{d.note}</span>}
    </li>
  );
}

/** 이 장소에 닿는 시각(분): 지연 시뮬레이터 > 실제 기록 > 예상 > 계획 */
function arriveMin(v, p, simStop) {
  const plan = toMin(p.arrive);
  if (simStop) return { arr: toMin(simStop.arrive), done: false };
  const diff = arrivedAt(v, p) ? recordDiff(p, arrivedAt(v, p)) : null;
  return diff != null ? { arr: plan + diff, done: true } : { arr: predictedMin(v, p) ?? plan, done: false };
}

let handledPick = null;

/**
 * @param date 날짜  @param fromOrder 이 순서 뒤부터만 (오늘 화면: 남은 일정)
 * @param focus 열릴 때 지금·다음 줄이 보이게 스크롤  @param compact 줄 안 행동 버튼 숨김
 */
export function Timeline({ date, fromOrder, focus, compact, sim }) {
  const v = view.value;
  const now = tn.value;   // 자정 넘어 전날 일정이 이어지는 중이면 전날 기준 (그날 줄이 '지남'으로 안 바뀜)
  const [open, setOpen] = useState(() => new Set());
  const list = useRef(null);
  const animRef = useAutoAnimate({ duration: 160 });
  const toggle = k => setOpen(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const pk = picked.value;

  // 날짜가 바뀌면 펼친 것 접고, 오늘이면 지금·다음 줄로 (전광판·지도에서 점프해 온 경우 제외)
  useEffect(() => {
    const curPk = picked.value;
    const incoming = !compact && curPk && (curPk.from === 'map' || curPk.from === 'board') && curPk !== handledPick && curPk.key.indexOf(date + '#') === 0;
    if (incoming) return;
    setOpen(new Set());
    if (!focus || !list.current) return;
    const el = list.current.querySelector('.stop.is-now, .stop.is-next');
    if (el) el.scrollIntoView({ block: 'center' });
  }, [date]);

  // 날짜를 열면 노선 선이 펜으로 긋듯 위에서 아래로 한 줄기로 그려짐 (CSS .tl[data-draw]).
  // 줄 높이를 재서 같은 속도로 이어 그림: 줄마다 시작 --d, 길이 --dur. 1.8초가 넘는 아래쪽 줄은 바로 보임.
  // 절전·움직임 줄이기면 CSS가 안 움직임. class는 Preact가 다시 쓰므로 data 속성을 씀
  useEffect(() => {
    const el = list.current;
    if (!el || compact) return;
    const SPEED = 0.5;     // 1ms에 그리는 픽셀 (폰 한 화면 약 1.5초)
    const MAX = 1800;      // 이 시각 뒤에 시작할 줄은 기다리지 않고 바로
    let t = 0;
    for (const li of el.children) {
      const go = t < MAX;
      const dur = go ? Math.max(80, Math.round(li.offsetHeight / SPEED)) : 0;
      li.style.setProperty('--d', (go ? Math.round(t) : 0) + 'ms');
      li.style.setProperty('--dur', dur + 'ms');
      t += dur;
    }
    delete el.dataset.draw;
    void el.offsetWidth;   // 같은 날짜를 다시 열어도 처음부터 그리게
    el.dataset.draw = '';
    const end = setTimeout(() => { delete el.dataset.draw; }, Math.min(t, MAX) + 1200);
    return () => clearTimeout(end);
  }, [date]);

  // 지도·전광판에서 장소를 고르면 그 줄만 펼치고 그 줄로 감 (같은 선택에 두 번 반응하지 않게 기억)
  useEffect(() => {
    if (compact || !pk || (pk.from !== 'map' && pk.from !== 'board') || pk === handledPick || !list.current) return;
    const el = list.current.querySelector('.stop[data-key="' + pk.key + '"]');
    if (!el) return;
    handledPick = pk;
    setOpen(new Set([pk.key]));
    const id = requestAnimationFrame(() => {
      const scroller = list.current && list.current.closest('.plan-list');
      if (scroller) {
        const sheet = scroller.closest('.plan-sheet');
        const snapY = sheet ? parseFloat(getComputedStyle(sheet).getPropertyValue('--snap-y')) || 0 : 0;
        const visH = Math.max(180, scroller.clientHeight - snapY);
        const listRect = scroller.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const targetTop = scroller.scrollTop + (elRect.top - listRect.top) - Math.max(40, visH * 0.18);
        scroller.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
      } else {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [pk, date]);

  if (!v) return null;
  const all = dayPoints(v, date);
  const pts = fromOrder == null ? all : all.filter(p => p.order > fromOrder);
  if (!pts.length) return null;
  const states = stopStates(v, date, now);
  const isToday = date === now.date;
  const cue = isToday && canEdit() ? replanCue(v, date) : null;   // 마지막 기록이 계획과 10분 넘게 어긋남 → 그 줄에 다시 계산 버튼
  const items = [];
  const over = v.overnight.find(o => o.date === date);   // 날짜 넘는 이동 (밤버스 등)
  let nowDone = !isToday, sunDone = false, prevDep = null, lastLL = null;
  // 일출 선: 해 뜨기 전에 시작하는 날만 (1/1 새벽 아사쿠사, 밤버스 아침 도착 등). 오늘 남은 일정에서는 이미 뜬 해는 숨김
  const ll0 = all.find(p => p.lat != null);
  const rise = ll0 ? sunriseMin(date, ll0.lat, ll0.lng, v.tzOffsetMin) : null;
  const t0 = all.map(p => toMin(p.arrive) ?? toMin(p.depart)).find(m => m != null);
  const first = date.slice(5) === '01-01';
  let riseDone = rise == null || t0 == null || t0 >= rise || (fromOrder != null && isToday && rise <= now.min);
  // 비 선: 오늘 남은 일정에서는 지금부터, 그 밖에는 그날 첫 일정부터
  const rains = rainEvents(v.rain && v.rain[date], fromOrder != null && isToday ? now.min : t0 ?? 0);
  // 장소 줄 사이에 넣는 선(일출·일몰·지금·비)은 시각 순. 비 선을 지날 때마다 아래 줄들의 왼쪽 띠(wet)가 바뀜
  let wet = 0, marks = [];
  // 기온: 하루 첫 장소와 체감이 많이 바뀌는 곳만 (나머지는 장소를 펼치면). 도착하는 시각 기준
  const stopOf = p => (sim && sim.shift > 0 ? sim.stopMap.get(vk(p)) : null);
  const temps = new Map(all.map(p => [vk(p), tempAt(v.rain && v.rain[date], arriveMin(v, p, stopOf(p)).arr)]));
  const shown = tempShown([...temps.values()]);
  const tempOn = new Set([...temps.keys()].filter((k, i) => shown[i]));
  const flush = () => {
    marks.sort((a, b) => a.m - b.m).forEach(x => { if (x.strip != null) wet = x.strip; items.push(x.draw()); });
    marks = [];
  };
  const markRain = (until, where) => {
    while (rains.length && until(rains[0].m)) {
      const e = rains.shift();
      marks.push({ m: e.m, strip: e.strip, draw: () => <RainLine key={'rain' + e.m} e={e} where={where(e.m)} /> });
    }
  };

  pts.forEach((p, i) => {
    const key = vk(p);
    if (p.lat != null) lastLL = [p.lat, p.lng];
    const sunRaw = !sunDone && lastLL ? sunsetMin(date, lastLL[0], lastLL[1], v.tzOffsetMin) : null;
    // 오늘 남은 일정(fromOrder 있음)에서는 이미 지난 일몰선은 숨김 (야간버스 등 자정 넘긴 시각 포함)
    if (sunRaw != null && fromOrder != null && isToday && sunRaw <= now.min) sunDone = true;
    const sun = !sunDone ? sunRaw : null;
    const pa = toMin(p.arrive), pd = toMin(p.depart);
    // 일출 선: 해가 뜨는 구간 한 곳에만 (이동 중이거나, 장소에 도착하기 전)
    if (!riseDone && pa != null && pa >= rise) {
      const where = prevDep != null && prevDep < rise ? '이동 중' : '';
      marks.push({ m: rise, draw: () => <SunLine key={'rise' + key} min={rise} rise first={first} wet={wet} where={where} /> });
      riseDone = true;
    }
    // 일몰 선: 처음으로 해가 지는 구간 한 곳에만
    if (sun != null && pa != null && pa >= sun) {
      const where = prevDep != null && prevDep < sun ? '이동 중' : '';
      marks.push({ m: sun, draw: () => <SunLine key={'sun' + key} min={sun} wet={wet} where={where} /> });
      sunDone = true;
    }
    if (!nowDone && pa != null && pa > now.min) { marks.push({ m: now.min, draw: () => <NowLine key="now" min={now.min} wet={wet} /> }); nowDone = true; }
    // 비 선: 이 장소에 도착하기 전 (그날 첫 장소면 위에 둘 줄이 없어서 장소 줄 아래로)
    if (pa != null && (i > 0 || fromOrder != null)) markRain(m => m <= pa, m => (prevDep != null && prevDep <= m ? '이동 중' : ''));
    flush();

    const sIn = v.segTo.get(key), sOut = v.segFrom.get(key);
    const state = states.get(p.order) || 'future';
    const simStop = stopOf(p);
    items.push(
      <Stop key={key} v={v} p={p} state={state} first={i === 0} last={i === pts.length - 1 && !(over && fromOrder == null)}
        cIn={segLine(i === 0 ? null : sIn).c} cOut={segLine(sOut).c}
        open={open.has(key)} onToggle={() => { toggle(key); pick(key, 'list'); }} compact={compact} on={!compact && !!pk && pk.key === key}
        simStop={simStop} cue={cue && cue.order === p.order && !compact ? cue : null} wet={wet}
        temp={temps.get(key)} showTemp={tempOn.has(key)} />,
    );

    // 머무는 동안 해 뜸: 장소 줄 바로 아래 (마지막 장소면 떠나는 시각이 없어도)
    if (!riseDone && pa != null && pa < rise && (pd != null ? pd > rise : i === pts.length - 1)) {
      marks.push({ m: rise, draw: () => <SunLine key={'rise' + key} min={rise} rise first={first} wet={wet} where={pname(v, p) + '에 있을 때'} /> });
      riseDone = true;
    }
    // 머무는 동안 해 짐: 장소 줄 바로 아래
    if (sun != null && !sunDone && pa != null && pd != null && pd > sun) {
      marks.push({ m: sun, draw: () => <SunLine key={'sun' + key} min={sun} wet={wet} where={pname(v, p) + '에 있을 때'} /> });
      sunDone = true;
    }
    if (pd != null) prevDep = pd;
    // 머무는 중이면 장소 줄과 이동 줄 사이에 지금 선
    if (!nowDone && sOut && pd != null && pd > now.min) { marks.push({ m: now.min, draw: () => <NowLine key="now" min={now.min} wet={wet} /> }); nowDone = true; }
    // 메모에 적은 마감: 그 장소 줄 바로 아래. 여유가 많으면 장소를 펼쳤을 때만
    const past = state === 'past';
    deadlineLines(p, Object.assign({ past, now: isToday && !simStop ? now.min : null }, arriveMin(v, p, simStop))).forEach(d => {
      if (open.has(key) || isUrgent(d, past)) marks.push({ m: d.m, draw: () => <DueLine key={'due' + key + d.m} d={d} wet={wet} full={open.has(key)} /> });
    });
    // 머무는 동안 비가 시작·바뀜·그침
    if (pa != null) markRain(m => (pd != null && m < pd) || (i === 0 && m <= pa), () => pname(v, p) + '에 있을 때');
    flush();
    if (sOut && i < pts.length - 1) {
      const toPt = pts.find(x => x.order === sOut.toOrder);
      const mk = 'm' + key;
      const simSeg = sim && sim.shift > 0 ? sim.segMap.get(sOut.date + '#' + sOut.fromOrder) : null;
      items.push(
        <Move key={mk} v={v} s={sOut} past={state === 'past'} now={now} simSeg={simSeg} wet={wet}
          open={open.has(mk)} onToggle={() => toggle(mk)} fromName={pname(v, p)} toName={toPt ? pname(v, toPt) : ''} />,
      );
    }
  });
  if (!nowDone) items.push(<NowLine key="now" min={now.min} wet={wet} />);   // 오늘 일정이 다 끝났으면 맨 아래

  if (over && fromOrder == null) {
    const mk = 'over' + date;
    const simOver = sim && sim.shift > 0 ? sim.segMap.get(over.date + '#' + over.fromOrder) : null;
    items.push(<Move key={mk} v={v} s={over} tail now={now} simSeg={simOver} wet={wet} open={open.has(mk)} onToggle={() => toggle(mk)} fromName="" toName="" />);
  }

  return <ol class={'tl' + (isToday ? ' is-today' : '')} ref={el => { list.current = el; animRef(el); }}>{items}</ol>;
}
