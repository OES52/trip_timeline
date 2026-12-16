// 기록: 여권(장소마다 에키 스탬프·PNG 저장)과 돈(여행 전체 지출·카테고리 바·즉석 환율 계산기·하루 영수증)
//  머리줄 = 여권 / 돈 전환. 여권 칸을 누르면 도장 찍기(빈칸) 또는 도장 시트, 돈은 날짜를 누르면 그날 영수증
import { useState, useRef } from 'preact/hooks';
import { view, tn, user, go, placeOpen, openDialog, askConfirm, showToast, lastUndo, runToastAction, nowMs, UNDO_KEEP_MS } from '../data/store.js';
import { local } from '../data/cache.js';
import { toggleVisit, clearStamps, canRecord } from '../data/records.js';
import { passport, receipt, moneySummary, spendByCategory, passportMrz } from '../lib/passport.js';
import { dayLabel, md, fmtHM } from '../lib/time.js';
import { dayCity, vk, arrivedAt, departedAt } from '../lib/trip.js';
import { YEN, WON, convertMoney } from '../lib/money.js';
import { TopBar, SyncLine } from '../ui/Shell.jsx';
import { Sheet } from '../ui/Sheet.jsx';
import { Stamp } from '../ui/Stamp.jsx';
import { Icon } from '../ui/Icon.jsx';
import { saveReceiptImage, SHOP, SHOP_EN } from '../ui/receiptImage.js';
import { savePassportImage } from '../ui/passportImage.js';
import { Hm } from '../ui/Hm.jsx';
import { withViewTransition, haptic } from '../lib/fx.js';

const VIEW_KEY = 'trip2-records-view';
const when = p => p.date.slice(5).replace('-', '.');

function Switch({ cur, set }) {
  return (
    <div class="rtabs" role="group" aria-label="기록 보기">
      {[['pass', '여권'], ['money', '돈']].map(([k, t]) => (
        <button type="button" key={k} aria-pressed={cur === k} onClick={() => { if (cur === k) return; haptic('tap'); withViewTransition(() => set(k)); }}>{t}</button>
      ))}
    </div>
  );
}

/* ── 여권 ── */

/** 여권 표지 배경 기요셰(Guilloché) 로제트 SVG */
function GuillocheArt() {
  const petals = Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return { cx: 110 + Math.cos(a) * 32, cy: 110 + Math.sin(a) * 32 };
  });
  return (
    <svg class="pcover-art" viewBox="0 0 220 220" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1">
        <circle cx="110" cy="110" r="96" stroke-dasharray="3 3" opacity=".55" />
        <circle cx="110" cy="110" r="82" opacity=".45" />
        <circle cx="110" cy="110" r="64" opacity=".6" />
        <circle cx="110" cy="110" r="24" opacity=".65" />
        {petals.map((p, i) => <circle key={i} cx={p.cx} cy={p.cy} r="32" opacity=".32" />)}
        <path d="M110 74 L117 103 L146 110 L117 117 L110 146 L103 117 L74 110 L103 103 Z" opacity=".7" />
      </g>
    </svg>
  );
}

function Cover({ v, ps }) {
  const u = user.value;
  const pct = ps.slots.length ? Math.round((ps.got / ps.slots.length) * 100) : 0;
  const [m1, m2] = passportMrz(u ? u.id : '', v.dates, ps.got, ps.slots.length);
  const [busy, setBusy] = useState(false);
  const saveCard = async () => {
    haptic('tap');
    setBusy(true);
    try { const how = await savePassportImage(v, ps); if (how === 'saved') showToast('여권 카드 그림 저장함'); }
    catch (e) { showToast(e.message); }
    setBusy(false);
  };
  return (
    <section class="pcover" aria-label="여권 표지">
      <GuillocheArt />
      <div class="pcover-top">
        <p class="pcover-t">TRAVEL PASSPORT · 여행 여권</p>
        <button type="button" class="pcover-save" disabled={busy} onClick={saveCard} aria-label="여권 도장판 그림으로 저장">
          <Icon name="down" />{busy ? '저장 중' : '카드 저장'}
        </button>
      </div>
      <p class="pcover-who"><b>{u ? u.id : ''}</b><span class="num">{md(v.dates[0])} – {md(v.dates[v.dates.length - 1])}</span></p>
      <div class="pcover-n">
        <span>도장 <b class="num">{ps.got}</b> / <span class="num">{ps.slots.length}</span></span>
        {ps.gold > 0 && <span class="pcover-gold">★ 금박 <b class="num">{ps.gold}</b></span>}
      </div>
      <div class="pcover-bar" role="progressbar" aria-label="도장 모은 정도" aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct}><i style={{ width: pct + '%' }} /></div>
      <div class="pcover-mrz mono" aria-hidden="true"><span>{m1}</span><span>{m2}</span></div>
    </section>
  );
}

function Slot({ s, city, onOpen }) {
  if (s.visits.length) {
    return (
      <li class={'slot is-on' + (s.rare ? ' is-rare' : '')}>
        <button type="button" onClick={() => onOpen(s.key)} aria-label={s.name + ' 도장' + (s.rare ? ', 금박 ' + s.rare : '') + ', 자세히'}>
          <Stamp name={s.name} type={s.type} sub={when(s.visits[0])} seed={s.key} rare={s.rare} city={s.city || city} />
        </button>
      </li>
    );
  }
  const can = canRecord();
  const isLong = /[A-Za-z]{8,}/.test(s.name) || s.name.length > 12;
  return (
    <li class="slot">
      {can
        ? <button type="button" onClick={() => toggleVisit(s.point)} aria-label={s.name + ', 도장 찍기'}><span class={'slot-n' + (isLong ? ' is-long' : '')}>{s.name}</span></button>
        : <span class="slot-in"><span class={'slot-n' + (isLong ? ' is-long' : '')}>{s.name}</span></span>}
    </li>
  );
}

function StampSheet({ v, s, onClose }) {
  const can = canRecord();
  const cardRef = useRef(null);
  const city = s.city || dayCity(v, s.date).name;
  const onMove = e => {
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    el.style.setProperty('--rx', ((0.5 - py) * 16).toFixed(1) + 'deg');
    el.style.setProperty('--ry', ((px - 0.5) * 16).toFixed(1) + 'deg');
    el.style.setProperty('--sx', Math.round(px * 100) + '%');
    el.style.setProperty('--sy', Math.round(py * 100) + '%');
  };
  const onReset = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--sx', '50%');
    el.style.setProperty('--sy', '50%');
  };
  return (
    <Sheet title={s.name} onClose={onClose}>
      <div class="ssheet">
        <div class={'ssheet-st' + (s.rare ? ' is-foil' : '')} ref={cardRef}
          onPointerMove={onMove} onPointerLeave={onReset} onPointerCancel={onReset}>
          <Stamp name={s.name} type={s.type} sub={when(s.visits[0])} seed={s.key} rare={s.rare} city={city} />
        </div>
        {s.rare && <p class="ssheet-rare">★ 금박 도장 · {s.rare}</p>}
        <ul class="ssheet-v">
          {s.visits.map(p => {
            const a = arrivedAt(v, p), d = departedAt(v, p);
            return <li key={vk(p)}><b>{dayLabel(p.date)}</b> <span class="num">{a ? (d ? a + '~' + d : a) : fmtHM(p.arrive)}</span>{a ? (d ? ' 방문' : ' 도착') : ' (계획)'}</li>;
          })}
        </ul>
        <div class="stop-btns">
          {s.place && <button type="button" class="btn btn-plate btn-sm" onClick={() => { onClose(); placeOpen.value = s.place.key; go('places'); }}><Icon name="pin" />장소 보기</button>}
          <button type="button" class="btn btn-plate btn-sm" onClick={() => { onClose(); go('plan', s.visits[0].date); }}><Icon name="path" />그날 일정</button>
          {can && <button type="button" class="btn btn-quiet btn-sm" onClick={() => { onClose(); askConfirm({ title: '도장 지우기: ' + s.name, body: s.name + '에 찍은 도장을 지움. 방문 시각 기록은 그대로 남음', ok: '도장 지우기', onOk: () => clearStamps(s.points, s.name) }); }}>도장 지우기</button>}
        </div>
      </div>
    </Sheet>
  );
}

function Passport({ v }) {
  const ps = passport(v);
  const [open, setOpen] = useState(null);
  const [savingDay, setSavingDay] = useState('');
  const s = open ? ps.slots.find(x => x.key === open && x.visits.length) : null;
  const saveDay = async date => {
    haptic('tap');
    setSavingDay(date);
    try { const how = await savePassportImage(v, ps, date); if (how === 'saved') showToast(dayLabel(date) + ' 여권 페이지 저장함'); }
    catch (e) { showToast(e.message); }
    setSavingDay('');
  };
  return (
    <div class="rec-in">
      <Cover v={v} ps={ps} />
      {canRecord()
        ? <p class="rec-note">빈칸을 누르면 그 자리에 도장이 찍힘</p>
        : <p class="rec-note">보기 전용 사용자라 도장을 찍을 수 없음. 도장은 사용자를 바꿔서 찍기</p>}
      {ps.days.map((d, idx) => {
        const c = dayCity(v, d.date);
        const got = d.slots.filter(x => x.visits.length).length;
        const doneAll = d.slots.length > 0 && got === d.slots.length;
        return (
          <section key={d.date} class={'ppage' + (doneAll ? ' is-complete' : '')} style={{ '--c': c.color || 'var(--ink-3)' }} aria-label={dayLabel(d.date) + ' 도장 ' + got + '개'}>
            <div class="ppage-h">
              <span class="ppage-pg mono">P.{String(idx + 1).padStart(2, '0')}</span>
              <h2><b>{v.dates.indexOf(d.date) + 1}일차</b><span>{dayLabel(d.date)}{c.name ? ' · ' + c.name : ''}</span></h2>
              {doneAll && <em class="ppage-done mono">COMPLETE</em>}
              <span class="num ppage-n">{got} / {d.slots.length}</span>
              <button type="button" class="ppage-save" disabled={savingDay === d.date} onClick={() => saveDay(d.date)}
                aria-label={dayLabel(d.date) + ' 여권 그림 저장'} title="이 날 여권 그림 저장">
                <Icon name="down" />
              </button>
            </div>
            <ul class="slots">{d.slots.map(x => <Slot key={x.key} s={x} city={c.name} onOpen={setOpen} />)}</ul>
          </section>
        );
      })}
      {s && <StampSheet v={v} s={s} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ── 돈 ── */

/** 현지 쇼핑용 초경량 즉석 엔↔원 계산기 (면세 ÷1.1 + 더치페이) */
function YenCalc({ rate }) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(0);
  const [dir, setDir] = useState('jpy2krw');
  const [taxFree, setTaxFree] = useState(false);
  const [split, setSplit] = useState(1);

  const effRate = Number(rate) > 0 ? Number(rate) : 9;
  const res = convertMoney(val, effRate, { dir, taxFree, split });
  const steps = dir === 'jpy2krw' ? [100, 500, 1000, 5000] : [1000, 5000, 10000, 50000];
  const add = n => { haptic('tap'); setVal(v => v + n); };

  return (
    <section class={'ycalc' + (open ? ' is-open' : '')} aria-label="엔화 원화 즉석 환율 계산기">
      <button type="button" class="ycalc-head" aria-expanded={open} onClick={() => { haptic('tap'); setOpen(o => !o); }}>
        <Icon name="wallet" />
        <span><b>즉석 환율 계산기</b><small class="mono">¥1 = ₩{effRate}</small></span>
        <Icon name="down" class="ycalc-caret" />
      </button>
      {open && (
        <div class="ycalc-body">
          <div class="ycalc-inrow">
            <button type="button" class="ycalc-dir mono" onClick={() => { haptic('tap'); setDir(d => (d === 'jpy2krw' ? 'krw2jpy' : 'jpy2krw')); setVal(0); }}
              aria-label="환산 방향 바꾸기">
              {dir === 'jpy2krw' ? '¥ → ₩' : '₩ → ¥'}
            </button>
            <label class="ycalc-field">
              <span class="sr">금액 입력</span>
              <input type="text" inputmode="numeric" pattern="[0-9]*" placeholder={dir === 'jpy2krw' ? '엔화 입력 (예: 1500)' : '원화 입력 (예: 20000)'}
                value={val ? String(val) : ''}
                onInput={e => { const d = e.currentTarget.value.replace(/[^\d]/g, ''); setVal(d ? Number(d) : 0); }} />
            </label>
            {val > 0 && (
              <button type="button" class="ycalc-clr" onClick={() => { haptic('tap'); setVal(0); }} aria-label="금액 지우기">
                <Icon name="close" />
              </button>
            )}
          </div>

          <div class="ycalc-chips">
            {steps.map(n => (
              <button type="button" key={n} class="chip" onClick={() => add(n)}>
                +{dir === 'jpy2krw' ? n.toLocaleString('en-US') : (n / 1000) + '천'}
              </button>
            ))}
          </div>

          <div class="ycalc-opts">
            <button type="button" class="chip" aria-pressed={taxFree} onClick={() => { haptic('tap'); setTaxFree(x => !x); }}>
              면세 10% (÷1.1)
            </button>
            {[1, 2, 3, 4].map(n => (
              <button type="button" key={n} class="chip" aria-pressed={split === n} onClick={() => { haptic('tap'); setSplit(n); }}>
                {n === 1 ? '1인' : '÷' + n}
              </button>
            ))}
          </div>

          <div class="ycalc-out" role="status">
            <p class="ycalc-res">
              <b class="num">{dir === 'jpy2krw' ? WON(split > 1 ? res.perKrw : res.krw) : YEN(split > 1 ? res.perJpy : res.jpy)}</b>
              <span class="num">
                {split > 1
                  ? '1인당 (' + (dir === 'jpy2krw' ? YEN(res.perJpy) : WON(res.perKrw)) + ')'
                  : (dir === 'jpy2krw' ? YEN(res.jpy) : WON(res.krw))}
              </span>
            </p>
            {taxFree && res.saved > 0 && (
              <p class="ycalc-save">면세 적용 · {dir === 'jpy2krw' ? YEN(res.saved) : WON(res.saved)} 절약</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Receipt({ r }) {
  const can = canRecord();
  return (
    <div class="rc">
      <p class="rc-shop">{SHOP}</p>
      <p class="rc-en mono">{SHOP_EN}{r.planned ? ' (예정)' : ''}</p>
      <hr />
      <p class="rc-row"><span>{dayLabel(r.date)} · {r.no}일차</span><b class="mono">No.{String(r.no).padStart(4, '0')}</b></p>
      <p class="rc-row"><span>여행자</span><b>{r.user}</b></p>
      {r.route && <p class="rc-row"><span>구간</span><b>{r.route}</b></p>}
      <hr />
      <ul class="rc-items">
        {r.items.map(x => (
          <li key={x.key} class={x.done || x.amount != null ? 'is-done' : ''}>
            <button type="button" disabled={!can} onClick={() => openDialog({ kind: 'spend', key: x.key })} aria-label={x.name + (x.amount != null ? ' 지출 ' + YEN(x.amount) + ', 고치기' : ' 지출 적기')}>
              <span class="rc-t num"><Hm s={x.time} /></span>
              <span class="rc-n">{x.name}{x.memo && <i> {x.memo}</i>}</span>
              <b class="num">{x.amount != null ? YEN(x.amount) : x.done ? '✓' : ''}</b>
            </button>
          </li>
        ))}
      </ul>
      <hr />
      <p class="rc-row"><span>방문 도장</span><b class="num">{r.stamps} / {r.total}</b></p>
      {r.walkKm != null && <p class="rc-row"><span>걸은 거리</span><b class="num">{r.walkKm.toFixed(1)} km{r.walkMin ? ' · ' + r.walkMin + '분' : ''}</b></p>}
      <p class="rc-row"><span>교통비 (1인)</span><b class="num">{YEN(r.fare)}</b></p>
      <p class="rc-row"><span>쓴 돈 (기록)</span><b class="num">{YEN(r.spent)}</b></p>
      <hr class="dbl" />
      <p class="rc-row rc-total"><span>합계{!r.planned && <em class="rc-hanko" aria-hidden="true">領収</em>}</span><b class="num">{YEN(r.sum)}</b></p>
      <p class="rc-thanks">またお越しくださいませ · 또 와요</p>
    </div>
  );
}

function ReceiptSheet({ v, date, onClose }) {
  const r = receipt(v, date, tn.value, user.value ? user.value.id : '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const how = await saveReceiptImage(r); if (how === 'saved') showToast('영수증 그림 저장함'); }
    catch (e) { showToast(e.message); }
    setBusy(false);
  };
  return (
    <Sheet title={dayLabel(date) + ' 영수증'} onClose={onClose}>
      {canRecord() && <p class="sheet-lead">줄을 누르면 그 장소 지출을 적거나 고침</p>}
      <Receipt r={r} />
      <div class="rc-foot">
        <button type="button" class="btn btn-exit btn-block" disabled={busy} onClick={save}><Icon name="down" />{busy ? '만드는 중' : '그림으로 저장'}</button>
      </div>
    </Sheet>
  );
}

function Money({ v }) {
  const m = moneySummary(v);
  const cat = spendByCategory(v);
  const [open, setOpen] = useState(null);
  const total = m.spent + m.fare;
  const max = Math.max(1, ...m.days.map(d => Math.max(d.spent + d.fare, d.plan))) * 1.08;
  const today = tn.value.date;
  return (
    <div class="rec-in">
      <section class="msum" aria-label="여행 전체 돈">
        <p class="msum-h">여행 전체 · 1인</p>
        <p class="msum-total"><b class="num">{YEN(total)}</b><span>합계{v.rate && total > 0 ? ' · ' + WON(Math.round(total * v.rate)) : ''}</span></p>
        <dl class="msum-l">
          <div><dt>쓴 돈 (기록 {m.n}건)</dt><dd class="num">{YEN(m.spent)}</dd></div>
          <div><dt>교통비</dt><dd class="num">{YEN(m.fare)}</dd></div>
          {m.plan > 0 && <div><dt>예산 (일정표 금액)</dt><dd class="num">{YEN(m.plan)}</dd></div>}
        </dl>
        {cat.items.length > 0 && (
          <div class="mcat" aria-label="종류별 지출 비율">
            <div class="mcat-bar" aria-hidden="true">
              {cat.items.map(x => <i key={x.key} style={{ width: Math.max(3, (x.amount / cat.total) * 100) + '%', background: x.color }} />)}
            </div>
            <ul class="mcat-leg">
              {cat.items.map(x => (
                <li key={x.key}>
                  <i style={{ background: x.color }} aria-hidden="true" />
                  <span>{x.label}</span>
                  <b class="num">{x.pct}%</b>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <YenCalc rate={v.rate} />
      <section class="block" aria-labelledby="mday-h">
        <h2 class="block-h" id="mday-h">날짜별</h2>
        <p class="rec-note">막대 = 합계, 눈금 = 예산. 누르면 그날 영수증</p>
        <ol class="mdays">
          {m.days.map((d, i) => {
            const c = dayCity(v, d.date);
            const sum = d.spent + d.fare;
            return (
              <li key={d.date}>
                <button type="button" class={'mday' + (d.date === today ? ' is-today' : '')} style={{ '--c': c.color || 'var(--ink-3)' }} onClick={() => setOpen(d.date)}>
                  <span class="mday-d"><b>{i + 1}일차</b><span>{dayLabel(d.date)}</span></span>
                  <span class="mday-bar" aria-hidden="true">
                    <i style={{ width: (sum / max) * 100 + '%' }} />
                    {d.plan > 0 && <u style={{ left: (d.plan / max) * 100 + '%' }} />}
                  </span>
                  <span class="mday-n"><b class="num">{sum ? YEN(sum) : '–'}</b>{d.plan > 0 && <span class="num">예산 {YEN(d.plan)}</span>}</span>
                  <Icon name="right" />
                </button>
              </li>
            );
          })}
        </ol>
      </section>
      {open && <ReceiptSheet v={v} date={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** 최근 기록 되돌리기: 토스트를 놓쳐도 10분 동안은 여기서 되돌릴 수 있음 */
function UndoBar() {
  const u = lastUndo.value;
  if (!u || nowMs.value - u.at > UNDO_KEEP_MS) return null;
  const ago = Math.max(0, Math.round((nowMs.value - u.at) / 60000));
  return (
    <div class="undobar" role="group" aria-label="최근 기록 되돌리기">
      <Icon name="reload" />
      <span class="undobar-t"><b>{u.text}</b><span>{ago < 1 ? '방금' : ago + '분 전'}</span></span>
      <button type="button" class="btn btn-plate btn-sm" onClick={() => { haptic('tap'); runToastAction(u.action); }}>{u.action.label}</button>
    </div>
  );
}

export function Records() {
  const v = view.value;
  const [cur, setCur] = useState(local.get(VIEW_KEY) === 'money' ? 'money' : 'pass');
  const set = k => { setCur(k); local.set(VIEW_KEY, k); };
  return (
    <main class="screen records">
      <TopBar><Switch cur={cur} set={set} /></TopBar>
      <SyncLine />
      <div class="scroll"><UndoBar />{cur === 'money' ? <Money v={v} /> : <Passport v={v} />}</div>
    </main>
  );
}
