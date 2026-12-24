// 편의점·자판기처럼 일정에 없는 지출. 금액만 넣으면 그날 목록에 더해짐
import { useRef, useState } from 'preact/hooks';
import { closeDialog, ocrOpen } from '../data/store.js';
import { saveSpend } from '../data/records.js';
import { etcKey, etcPoint } from '../lib/trip.js';
import { ETC_KINDS, ETC_NOTE_MAX, etcItems, addEtc, removeEtc } from '../lib/etc.js';
import { parseAmount } from '../lib/ops.js';
import { YEN, WON } from '../lib/money.js';
import { dayLabel } from '../lib/time.js';
import { haptic } from '../lib/fx.js';
import { Sheet } from './Sheet.jsx';
import { Icon } from './Icon.jsx';

const DELTAS = [100, 500, 1000];

export function EtcSheet({ v, date }) {
  const rec = v.spend[etcKey(date)] || null;
  const list = etcItems(rec);
  const [amt, setAmt] = useState('');
  const [kind, setKind] = useState(ETC_KINDS[0]);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const input = useRef(null);
  const parsed = parseAmount(amt);
  const yen = parsed.error ? 0 : parsed.amount;

  const save = (next, say) => saveSpend(etcPoint(date), next ? next.amount : null, next ? next.memo : '', say);
  const submit = e => {
    e.preventDefault();
    const bad = parsed.error || (yen > 0 ? '' : '0보다 큰 금액을 적어야 저장됨');
    if (bad) { haptic('error'); setErr(bad); input.current.focus(); return; }
    const next = addEtc(rec, kind, note, yen);
    save(next, kind + ' ' + YEN(yen) + ' 저장. 이날 합계 ' + YEN(next.amount));
    closeDialog();
  };

  return (
    <Sheet title={'편의점·간식 지출 ' + dayLabel(date)} onClose={closeDialog}>
      <form class="form" onSubmit={submit} novalidate>
        <label class="field">
          <span>쓴 돈 (엔)</span>
          <input ref={input} data-autofocus type="text" inputmode="numeric" autocomplete="off" placeholder="예: 650" value={amt}
            aria-invalid={err ? 'true' : undefined} aria-describedby="etc-err"
            onInput={e => { setAmt(e.currentTarget.value); setErr(''); }} />
        </label>
        <div class="spend-quick" role="group" aria-label="금액 빠르게 넣기">
          <button type="button" class="chip is-scan" onClick={() => {
            haptic('tap');
            ocrOpen.value = { onPick: y => { setAmt(String(y)); setErr(''); } };
          }}><Icon name="scan" />영수증 스캔</button>
          {DELTAS.map(d => (
            <button type="button" key={d} class="chip num" onClick={() => { haptic('tap'); setErr(''); setAmt(String(yen + d)); }}>+{d.toLocaleString('en-US')}</button>
          ))}
        </div>
        <div class="spend-quick" role="group" aria-label="어디에 썼는지">
          {ETC_KINDS.map(k => (
            <button type="button" key={k} class="chip" aria-pressed={kind === k} onClick={() => { haptic('tap'); setKind(k); }}>{k}</button>
          ))}
        </div>
        <label class="field">
          <span>메모 (선택)</span>
          <input type="text" maxlength={ETC_NOTE_MAX} autocomplete="off" value={note} onInput={e => setNote(e.currentTarget.value)} />
        </label>
        <p class="field-err" id="etc-err" role="alert">{err}</p>
        <button type="submit" class="btn btn-exit btn-block">
          {yen > 0 ? <><span class="num">{YEN(yen)}</span>{v.rate ? <> (<span class="num">{WON(Math.round(yen * v.rate))}</span>)</> : null} 저장</> : '지출 저장'}
        </button>
      </form>
      {list.length > 0 && (
        <section class="etc" aria-labelledby="etc-h">
          <h3 class="etc-h" id="etc-h">이날 쓴 것 <b class="num">{YEN(rec.amount)}</b></h3>
          <ul>
            {list.map((x, i) => (
              <li key={i + x.label + x.yen}>
                <span class="etc-n">{x.label}</span>
                <b class="num">{YEN(x.yen)}</b>
                <button type="button" class="btn btn-quiet btn-sm" aria-label={x.label + ' ' + YEN(x.yen) + ' 지우기'}
                  onClick={() => { haptic('tap'); save(removeEtc(rec, i), x.label + ' ' + YEN(x.yen) + ' 지움'); }}>지우기</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Sheet>
  );
}
