// 장소 추가 · 다른 날로 옮기기 입력 창 (일정 수정 권한 있는 사용자만, 장소 카드 "일정 조정"에서 엶)
import { useState } from 'preact/hooks';
import { closeDialog, tn } from '../data/store.js';
import { addStop, moveStop } from '../data/edit.js';
import { pname, dayPoints } from '../lib/trip.js';
import { placeChoices, hasMapUrl, moveDays } from '../lib/reorder.js';
import { parseAmount } from '../lib/ops.js';
import { md, dayLabel } from '../lib/time.js';
import { haptic } from '../lib/fx.js';
import { Sheet } from './Sheet.jsx';

const MODES = ['대중교통', '도보', '차'];
const STAY_STEP = 15, STAY_MAX = 600;

function amountError(text) {
  if (!text.trim()) return '';
  const r = parseAmount(text);
  if (r.error) return r.error;
  if (r.amount < 1) return '금액은 1엔 이상. 없으면 비워 둠';
  if (r.amount > 1000000) return '금액이 너무 큼. 엔 단위인지 확인';
  return '';
}

/** p 뒤에 장소 추가: 장소 목록에서 고르거나, 구글 지도 링크·이름으로 새 장소 */
export function AddStopSheet({ v, p }) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(null);   // 장소 목록에서 고른 곳 또는 { text }
  const [activity, setActivity] = useState('');
  const [stay, setStay] = useState(60);
  const [mode, setMode] = useState('대중교통');
  const [amt, setAmt] = useState('');
  const [amtErr, setAmtErr] = useState('');
  const [placeErr, setPlaceErr] = useState('');

  const text = q.trim();
  const link = hasMapUrl(text);
  const choices = link ? [] : placeChoices(v, text);
  // 링크를 붙여넣었으면 그 링크가 곧 고른 것 (헷갈릴 게 없음)
  const chosen = picked || (link ? { text } : null);
  const isPicked = c => !!chosen && (c.key ? chosen.key === c.key : !chosen.key && chosen.text === c.text);

  const choose = c => { haptic('tap'); setPicked(c); setPlaceErr(''); };

  const submit = e => {
    e.preventDefault();
    const aErr = amountError(amt);
    if (!chosen) { haptic('error'); setPlaceErr(text ? '위 목록에서 하나 골라야 추가됨' : '장소 이름이나 구글 지도 링크를 넣어야 추가됨'); return; }
    if (aErr) { haptic('error'); setAmtErr(aErr); return; }
    const spec = {
      place: chosen.key ? { key: chosen.key } : { text: chosen.text },
      activity: activity.trim(),
      stay,
      mode,
      amount: amt.trim() ? parseAmount(amt).amount : null,
    };
    closeDialog();
    addStop(p, spec);
  };

  return (
    <Sheet title={md(p.date) + ' · "' + pname(v, p) + '" 뒤에 추가'} onClose={closeDialog}>
      <form class="form" onSubmit={submit} novalidate>
        <label class="field">
          <span>장소</span>
          <input type="text" data-autofocus autocomplete="off" placeholder="이름 또는 구글 지도 링크" value={q} maxlength="1000"
            aria-invalid={placeErr ? 'true' : undefined} aria-describedby="add-place-err"
            onInput={e => { setQ(e.currentTarget.value); setPicked(null); setPlaceErr(''); }} />
        </label>
        {(choices.length > 0 || text) && (
          <div class="pick-list" role="group" aria-label="추가할 장소 고르기">
            {choices.map(pl => (
              <button type="button" key={pl.key} class="pick-row" aria-pressed={isPicked(pl)} onClick={() => choose(pl)}>
                <b>{pl.alias || pl.name}</b>
                <span>{[pl.type, pl.city].filter(Boolean).join(' · ')}</span>
              </button>
            ))}
            {text && (
              <button type="button" class="pick-row is-new" aria-pressed={isPicked({ text })} onClick={() => choose({ text })}>
                <b>{link ? '이 링크로 추가' : '"' + text.slice(0, 30) + '"로 새 장소 찾기'}</b>
                <span>{link ? '링크 위치로 새 장소를 만듦' : '이름으로 위치를 찾음. 엉뚱하면 바로 되돌리기'}</span>
              </button>
            )}
          </div>
        )}
        <p class="field-err" id="add-place-err" role="alert">{placeErr}</p>

        <label class="field">
          <span>활동 (선택)</span>
          <input type="text" maxlength="100" autocomplete="off" placeholder="비우면 장소 이름" value={activity} onInput={e => setActivity(e.currentTarget.value)} />
        </label>

        <div class="add-row" role="group" aria-label="체류 시간">
          <span class="add-row-l">체류</span>
          <button type="button" class="btn btn-plate btn-sm" disabled={stay <= 0} aria-label="체류 15분 줄이기"
            onClick={() => { haptic('tap'); setStay(Math.max(0, stay - STAY_STEP)); }}>−</button>
          <b class="num add-stay" aria-live="polite">{stay}분</b>
          <button type="button" class="btn btn-plate btn-sm" disabled={stay >= STAY_MAX} aria-label="체류 15분 늘리기"
            onClick={() => { haptic('tap'); setStay(Math.min(STAY_MAX, stay + STAY_STEP)); }}>+</button>
        </div>

        <div class="add-row" role="group" aria-label="다음 장소로 가는 이동수단">
          <span class="add-row-l">다음 이동</span>
          {MODES.map(m => (
            <button type="button" key={m} class="chip" aria-pressed={mode === m} onClick={() => { haptic('tap'); setMode(m); }}>{m}</button>
          ))}
        </div>

        <label class="field">
          <span>예상 금액 1인 (엔, 선택)</span>
          <input type="text" inputmode="numeric" autocomplete="off" placeholder="예: 1500" value={amt}
            aria-invalid={amtErr ? 'true' : undefined} aria-describedby="add-amt-err"
            onInput={e => { setAmt(e.currentTarget.value); setAmtErr(''); }}
            onBlur={() => setAmtErr(amountError(amt))} />
        </label>
        <p class="field-err" id="add-amt-err" role="alert">{amtErr}</p>

        <button type="submit" class="btn btn-exit btn-block">추가하고 다시 계산</button>
      </form>
    </Sheet>
  );
}

/** p를 다른 날로: 날짜 고르고, 그날 어느 장소 뒤에 넣을지 (기본 맨 끝, 첫 장소 위는 없음) */
export function MoveDaySheet({ v, p }) {
  const days = moveDays(v, p, tn.value.date);
  const [date, setDate] = useState(days[0] || '');
  const [after, setAfter] = useState(null);   // null = 맨 끝
  const name = pname(v, p);
  const spots = date ? dayPoints(v, date) : [];

  const submit = e => {
    e.preventDefault();
    if (!date) return;
    closeDialog();
    moveStop(p, { date, after }, name);
  };

  return (
    <Sheet title={'"' + name + '" 다른 날로'} onClose={closeDialog}>
      {!days.length ? (
        <>
          <p class="sheet-lead">오늘부터 남은 다른 여행 날짜가 없어서 옮길 곳이 없음</p>
          <button type="button" class="btn btn-plate btn-block" data-autofocus onClick={closeDialog}>닫기</button>
        </>
      ) : (
        <form class="form" onSubmit={submit} novalidate>
          <div class="add-row is-wrap" role="group" aria-label="옮길 날짜">
            {days.map(d => (
              <button type="button" key={d} class="chip num" aria-pressed={date === d}
                onClick={() => { haptic('tap'); setDate(d); setAfter(null); }}>{dayLabel(d)}</button>
            ))}
          </div>
          <div class="pick-list" role="group" aria-label={dayLabel(date) + ' 어디에 넣을지'}>
            <button type="button" class="pick-row" aria-pressed={after === null} onClick={() => { haptic('tap'); setAfter(null); }}>
              <b>맨 끝</b>
              <span>그날 마지막 장소 뒤 (기본)</span>
            </button>
            {spots.map(x => (
              <button type="button" key={x.order} class="pick-row" aria-pressed={after === x.order} onClick={() => { haptic('tap'); setAfter(x.order); }}>
                <b>"{pname(v, x)}" 뒤</b>
                {x.arrive && <span class="num">{x.arrive} 도착</span>}
              </button>
            ))}
          </div>
          <button type="submit" class="btn btn-exit btn-block">옮기고 다시 계산</button>
        </form>
      )}
    </Sheet>
  );
}
