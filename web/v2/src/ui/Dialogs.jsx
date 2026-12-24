// 입력 창: PIN(4칸 숫자), 실제 지출(3초 입력 + 원화 환산 + 더치페이), 도착 시각
import { useEffect, useRef, useState } from 'preact/hooks';
import { view, dialog, closeDialog, ocrOpen, tn } from '../data/store.js';
import { verifyPin, flush, saveSpend, saveArrival } from '../data/records.js';
import { vk, pname, arrivedAt, departedAt, planPerYen, dayPoints, recordDiff, REPLAN_MIN, ETC } from '../lib/trip.js';
import { canEdit, editing, replanDay } from '../data/edit.js';
import { parseAmount } from '../lib/ops.js';
import { YEN, WON } from '../lib/money.js';
import { fmtHM } from '../lib/time.js';
import { haptic } from '../lib/fx.js';
import { Sheet } from './Sheet.jsx';
import { Icon } from './Icon.jsx';
import { RollingNum } from './RollingNum.jsx';
import { AddStopSheet, MoveDaySheet } from './ReorderSheets.jsx';
import { EtcSheet } from './EtcSheet.jsx';

/** 4칸 숫자 입력 (PIN · 접속 코드 공용). 4자리 채우면 즉시 onComplete, 일반 코드 전환 가능 */
export function PinSlots({ label, value, onChange, onComplete, disabled, invalid, errId, inputRef }) {
  const localRef = useRef(null);
  const ref = inputRef || localRef;
  const [freeMode, setFreeMode] = useState(false);
  const [focused, setFocused] = useState(false);
  const [peek, setPeek] = useState(-1);
  const peekTimer = useRef(0);

  useEffect(() => () => clearTimeout(peekTimer.current), []);

  const focusInput = () => { if (ref.current && !disabled) ref.current.focus(); };

  const handleDigitInput = e => {
    const prev = value || '';
    const next = String(e.currentTarget.value || '').replace(/\D/g, '').slice(0, 4);
    clearTimeout(peekTimer.current);
    if (next.length > prev.length) {
      setPeek(next.length - 1);
      peekTimer.current = setTimeout(() => setPeek(-1), 350);
    } else {
      setPeek(-1);
    }
    onChange(next);
    if (next.length === 4 && prev.length < 4 && onComplete) {
      haptic('tap');
      onComplete(next);
    }
  };

  if (freeMode) {
    return (
      <div class="pinslots-wrap">
        <label class="field">
          <span>{label}</span>
          <input ref={ref} data-autofocus type="password" autocomplete="off" value={value} disabled={disabled}
            aria-invalid={invalid ? 'true' : undefined} aria-describedby={errId}
            onInput={e => onChange(e.currentTarget.value)} />
        </label>
        <button type="button" class="btn btn-quiet btn-sm pinslots-alt" onClick={() => { setFreeMode(false); onChange(''); setTimeout(focusInput, 0); }}>
          4자리 숫자 칸으로 입력
        </button>
      </div>
    );
  }

  const val = String(value || '');
  const activeIdx = Math.min(3, val.length);

  return (
    <div class="pinslots-wrap">
      <div class="field">
        <span>{label}</span>
        <div class={'pinslots' + (focused ? ' is-focus' : '') + (invalid ? ' is-err' : '')} onClick={focusInput}>
          {[0, 1, 2, 3].map(i => {
            const ch = val[i];
            const isCur = focused && i === activeIdx;
            return (
              <span key={i} class={'pinslot' + (ch ? ' is-filled' : '') + (isCur ? ' is-cur' : '')} aria-hidden="true">
                {ch ? (peek === i ? ch : '●') : ''}
              </span>
            );
          })}
          <input ref={ref} data-autofocus class="pinslots-in" type="tel" inputmode="numeric" pattern="[0-9]*"
            autocomplete="one-time-code" maxlength="4" value={val} disabled={disabled}
            aria-label={label + ' (숫자 4자리)'} aria-invalid={invalid ? 'true' : undefined} aria-describedby={errId}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onInput={handleDigitInput} />
        </div>
      </div>
      <button type="button" class="btn btn-quiet btn-sm pinslots-alt" onClick={() => { setFreeMode(true); onChange(''); setTimeout(focusInput, 0); }}>
        4자리 숫자가 아닌 코드 입력
      </button>
    </div>
  );
}

/** PIN 입력. 맞으면 폰에 저장하고 onDone */
export function PinForm({ id, error, okLabel, onDone, onCancel, cancelLabel }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState(error || '');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const input = useRef(null);
  useEffect(() => { if (input.current) input.current.focus(); }, []);

  const check = async raw => {
    if (busyRef.current) return;
    const val = String(raw != null ? raw : pin).trim();
    if (!val) { setErr('PIN을 입력해야 넘어감'); if (input.current) input.current.focus(); return; }
    busyRef.current = true;
    setBusy(true);
    try {
      await verifyPin(id, val);
      onDone();
    } catch (ex) {
      haptic('error');
      setErr(ex.status === 403 ? 'PIN이 맞지 않음. 다시 입력'
        : ex.status === 429 ? ex.message
        : ex.status === 0 ? '서버에 연결 안 됨. 인터넷을 확인한 뒤 다시 시도'
        : '확인 못 함 (' + ex.message + '). 다시 시도');
      setPin('');
      busyRef.current = false;
      setBusy(false);
      if (input.current) input.current.focus();
    }
  };

  return (
    <form class="form" onSubmit={e => { e.preventDefault(); check(); }} novalidate>
      <PinSlots label="PIN" value={pin} onChange={v => { setPin(v); setErr(''); }} onComplete={check}
        disabled={busy} invalid={!!err} errId="pin-err" inputRef={input} />
      <p class="field-err" id="pin-err" role="alert">{err}</p>
      <button type="submit" class="btn btn-exit btn-block" disabled={busy}>{busy ? '확인 중' : okLabel || 'PIN 확인'}</button>
      {onCancel && <button type="button" class="btn btn-quiet btn-block" onClick={onCancel}>{cancelLabel || '취소'}</button>}
    </form>
  );
}

const QUICK_DELTAS = [100, 500, 1000, 5000];
const SPLITS = [1, 2, 3, 4, 5];

function SpendSheet({ v, p, prefillYen }) {
  const cur = v.spend[vk(p)] || null;
  const [amt, setAmt] = useState(prefillYen > 0 ? String(prefillYen) : cur ? String(cur.amount) : '');
  const [memo, setMemo] = useState(cur ? cur.memo || '' : '');
  const [split, setSplit] = useState(1);
  const [err, setErr] = useState('');
  const input = useRef(null);

  const parsed = amt.trim() ? parseAmount(amt) : null;
  const rawYen = parsed && !parsed.error ? parsed.amount : 0;
  const finalYen = split > 1 ? Math.round(rawYen / split) : rawYen;
  const py = planPerYen(p, v.rate);
  const planYen = py != null ? Math.round(py) : null;
  const wonNum = v.rate && finalYen > 0 ? Math.round(finalYen * v.rate) : 0;

  const addDelta = d => {
    haptic('tap');
    setErr('');
    setAmt(String(rawYen + d));
  };

  const applyPlan = () => {
    if (!planYen) return;
    haptic('tap');
    setErr('');
    setSplit(1);
    setAmt(String(planYen));
  };

  const submit = e => {
    e.preventDefault();
    const r = parseAmount(amt);
    if (r.error) { haptic('error'); setErr(r.error); input.current.focus(); return; }
    const saveAmt = split > 1 ? Math.round(r.amount / split) : r.amount;
    let finalMemo = memo.trim();
    if (split > 1 && !/÷/.test(finalMemo)) {
      const note = '총 ' + YEN(r.amount) + ' ÷ ' + split + '명';
      finalMemo = finalMemo ? (finalMemo + ' (' + note + ')').slice(0, 60) : note;
    }
    saveSpend(p, saveAmt, finalMemo);
    closeDialog();
  };

  const diffPlan = planYen != null && finalYen > 0 ? finalYen - planYen : null;

  return (
    <Sheet title={pname(v, p) + ' 지출'} onClose={closeDialog}>
      <form class="form" onSubmit={submit} novalidate>
        <label class="field">
          <span>쓴 돈 (엔)</span>
          <input ref={input} data-autofocus type="text" inputmode="numeric" autocomplete="off" placeholder="예: 1200" value={amt}
            aria-invalid={err ? 'true' : undefined} aria-describedby="amt-err"
            onInput={e => { setAmt(e.currentTarget.value); setErr(''); }}
            onBlur={() => { if (amt.trim()) setErr(parseAmount(amt).error || ''); }} />
        </label>
        <div class="spend-quick" role="group" aria-label="금액 빠르게 넣기">
          <button type="button" class="chip is-scan" onClick={() => {
            haptic('tap');
            ocrOpen.value = { onPick: yen => { setAmt(String(yen)); setErr(''); } };
          }}><Icon name="scan" />영수증 스캔</button>
          {planYen > 0 && (
            <button type="button" class="chip" onClick={applyPlan}>계획 <span class="num">{YEN(planYen)}</span></button>
          )}
          {QUICK_DELTAS.map(d => (
            <button type="button" key={d} class="chip num" onClick={() => addDelta(d)}>+{d.toLocaleString('en-US')}</button>
          ))}
          {rawYen > 0 && (
            <button type="button" class="chip" onClick={() => { haptic('tap'); setAmt(''); setSplit(1); setErr(''); }}>지우기</button>
          )}
        </div>
        <div class="spend-split" role="group" aria-label="더치페이 나누기">
          <span class="spend-split-l">인원</span>
          {SPLITS.map(n => (
            <button type="button" key={n} class="chip" aria-pressed={split === n} onClick={() => { haptic('tap'); setSplit(n); }}>
              {n === 1 ? '그대로' : '÷' + n}
            </button>
          ))}
        </div>
        {rawYen > 0 && (
          <div class="spend-live" role="status">
            <p class="spend-live-main">
              <b><RollingNum value={finalYen} prefix="¥" /></b>
              {wonNum > 0 && <span class="num">≈ <RollingNum value={wonNum} prefix="₩" /></span>}
              {split > 1 && <em class="spend-tag">총 {YEN(rawYen)} ÷ {split}명</em>}
            </p>
            {diffPlan != null && (
              <p class={'spend-live-sub ' + (diffPlan > 0 ? 'note-late' : 'note-ok')}>
                계획 {YEN(planYen)} 대비 {diffPlan === 0 ? '딱 맞음' : diffPlan > 0 ? YEN(diffPlan) + ' 초과' : YEN(-diffPlan) + ' 여유'}
              </p>
            )}
          </div>
        )}
        <p class="field-err" id="amt-err" role="alert">{err}</p>
        {!rawYen && planYen != null && (
          <p class="field-hint">계획한 금액 <span class="num">{YEN(planYen)}</span>{v.rate ? <> (≈ <span class="num">{WON(Math.round(planYen * v.rate))}</span>)</> : null}</p>
        )}
        <label class="field">
          <span>메모 (선택)</span>
          <input type="text" maxlength="60" autocomplete="off" value={memo} onInput={e => setMemo(e.currentTarget.value)} />
        </label>
        <button type="submit" class="btn btn-exit btn-block">
          {rawYen > 0 ? <><span class="num">{YEN(finalYen)}</span> 저장</> : '지출 저장'}
        </button>
        {cur && <button type="button" class="btn btn-quiet btn-block btn-danger" onClick={() => { saveSpend(p, null); closeDialog(); }}>지출 기록 지우기</button>}
      </form>
    </Sheet>
  );
}

function ArriveSheet({ v, p }) {
  const cur = arrivedAt(v, p) || '';
  const curDep = departedAt(v, p) || '';
  const [t, setT] = useState(cur ? cur.padStart(5, '0') : '');
  const [d, setD] = useState(curDep ? curDep.padStart(5, '0') : '');
  const [err, setErr] = useState('');
  const input = useRef(null);
  const valid = () => {
    if (!/^\d{2}:\d{2}$/.test(t)) { setErr('도착 시각을 넣어야 저장됨'); input.current.focus(); return false; }
    if (d && !/^\d{2}:\d{2}$/.test(d)) { setErr('종료 시각 형식이 맞지 않음'); return false; }
    return true;
  };
  const submit = e => {
    e.preventDefault();
    if (!valid()) return;
    saveArrival(p, t, d || '');
    closeDialog();
  };
  // 일정 수정 권한 + 오늘 + 뒤에 장소가 남음 + 계획과 REPLAN_MIN분 넘게 어긋남 → 저장하면서 남은 일정 다시 계산
  const diff = /^\d{2}:\d{2}$/.test(t) ? recordDiff(p, t, /^\d{2}:\d{2}$/.test(d) ? d : null) : null;
  const canReplan = canEdit() && p.date === tn.value.date && dayPoints(v, p.date).some(x => x.order > p.order) &&
    diff != null && Math.abs(diff) >= REPLAN_MIN;
  const saveReplan = () => {
    if (!valid()) return;
    const name = pname(v, p);
    saveArrival(p, t, d || '');
    closeDialog();
    replanDay(p.date, { order: p.order, arrive: t, depart: d || '' }, name);
  };
  return (
    <Sheet title={pname(v, p) + ' 도착·종료 시각'} onClose={closeDialog}>
      <form class="form" onSubmit={submit} novalidate>
        <label class="field">
          <span>실제 도착 시각 (일본 시간)</span>
          <input ref={input} data-autofocus type="time" value={t} aria-invalid={err ? 'true' : undefined} aria-describedby="arr-err"
            onInput={e => { setT(e.currentTarget.value); setErr(''); }} />
        </label>
        {p.arrive && <p class="field-hint">계획한 도착 <span class="num">{fmtHM(p.arrive)}</span>{p.plan && p.plan.arrive && p.plan.arrive !== p.arrive ? <> (원래 <span class="num">{fmtHM(p.plan.arrive)}</span>)</> : ''}</p>}
        <label class="field">
          <span>일정 종료 시각 (선택 · 비우면 머무는 중)</span>
          <input type="time" value={d} onInput={e => { setD(e.currentTarget.value); setErr(''); }} />
        </label>
        {p.depart && p.depart !== p.arrive && <p class="field-hint">계획한 출발 <span class="num">{fmtHM(p.depart)}</span>{p.plan && p.plan.depart && p.plan.depart !== p.depart ? <> (원래 <span class="num">{fmtHM(p.plan.depart)}</span>)</> : ''}</p>}
        <p class="field-err" id="arr-err" role="alert">{err}</p>
        <button type="submit" class="btn btn-exit btn-block">시각 저장</button>
        {canReplan && (
          <>
            <button type="button" class="btn btn-plate btn-block" disabled={!!editing.value} onClick={saveReplan}>
              <Icon name="reload" />저장하고 남은 일정 다시 계산
            </button>
            <p class="field-hint">
              {d ? '종료' : '도착'}이 계획보다 <span class="num">{Math.abs(diff)}</span>분 {diff > 0 ? '늦음' : '빠름'}. 이 시각 기준으로 뒤 일정 시각·대중교통을 다시 맞춤 (일정 시트는 그대로, 원래 계획으로 되돌리기 가능)
            </p>
          </>
        )}
        {curDep && <button type="button" class="btn btn-plate btn-block" onClick={() => { saveArrival(p, cur, ''); closeDialog(); }}>종료 시각만 지우기</button>}
        {cur && <button type="button" class="btn btn-quiet btn-block btn-danger" onClick={() => { saveArrival(p, ''); closeDialog(); }}>도착 기록 지우기</button>}
      </form>
    </Sheet>
  );
}

/** 지금 열려 있는 입력 창 (앱 맨 바깥에 하나) */
/** 되돌리기 어려운 동작 확인. 기본 초점은 취소, Esc·바깥 누르면 아무 일 없이 닫힘 */
function ConfirmSheet({ d }) {
  return (
    <Sheet title={d.title} onClose={closeDialog}>
      {d.body && <p class="sheet-lead">{d.body}</p>}
      <div class="confirm-btns">
        <button type="button" class="btn btn-plate" data-autofocus onClick={closeDialog}>취소</button>
        <button type="button" class="btn btn-destroy" onClick={() => { closeDialog(); haptic('tap'); d.onOk(); }}>{d.ok}</button>
      </div>
    </Sheet>
  );
}

export function Dialogs() {
  const d = dialog.value, v = view.value;
  if (!d || !v) return null;
  if (d.kind === 'confirm') return <ConfirmSheet d={d} />;
  if (d.kind === 'pin') {
    return (
      <Sheet title={d.id + ' PIN 입력'} onClose={closeDialog}>
        <p class="sheet-lead">{d.lead || '기록을 저장하려면 PIN이 필요함. 닫아도 기록은 폰에 남아 있다가 PIN을 넣으면 저장됨'}</p>
        <PinForm key={d.id} id={d.id} error={d.error} onDone={() => { closeDialog(); flush(true); }} onCancel={closeDialog} cancelLabel="나중에 입력" />
      </Sheet>
    );
  }
  const etcSuffix = '#' + ETC;
  if (d.kind === 'spend' && d.key && d.key.endsWith(etcSuffix)) {
    return canEdit() ? <EtcSheet key={d.key} v={v} date={d.key.slice(0, -etcSuffix.length)} /> : null;
  }
  const p = v.points.find(x => vk(x) === d.key);
  if (!p) return null;
  if (d.kind === 'addStop' || d.kind === 'moveDay') {
    if (!canEdit()) return null;
    return d.kind === 'addStop' ? <AddStopSheet key={d.key} v={v} p={p} /> : <MoveDaySheet key={d.key} v={v} p={p} />;
  }
  return d.kind === 'spend' ? <SpendSheet key={d.key + ':' + (d.prefillYen || '')} v={v} p={p} prefillYen={d.prefillYen} /> : <ArriveSheet key={d.key} v={v} p={p} />;
}
