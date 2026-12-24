// 할 일 · 예약·티켓 · 보여주기 카드 · 비상 연락처
//  할 일·예약은 시트("할 일", "예약")에서 오고, 보여주기는 장소 시트의 일본어 이름·주소를 씀
import { useEffect, useRef, useState } from 'preact/hooks';
import { renderSVG } from 'uqr';
import { view, user, go, pick, showToast, bookingOpen, showPlace, settingsOpen, openDialog, BOOK_PIN_LEAD } from '../data/store.js';
import { toggleTodo, canRecord } from '../data/records.js';
import { myTodos, ddayText, myBookings, bookingPoint, bookingDateText, dayBookings, phoneOf, lodgings, canShow } from '../lib/extras.js';
import { pname, vk } from '../lib/trip.js';
import { dayLabel, fmtHM } from '../lib/time.js';
import { navUrl, photoUrl } from '../lib/geo.js';
import { placeName } from '../lib/places.js';
import { splitLinks } from '../lib/links.js';
import { haptic, speakJa } from '../lib/fx.js';
import { useAutoAnimate, useWakeLock } from './hooks.js';
import { openLightbox } from './lightbox.js';
import { Sheet } from './Sheet.jsx';
import { Icon } from './Icon.jsx';

/** 글 속 주소(https://…)는 날 주소 대신 "사이트 이름 열기" 버튼으로 (나누는 규칙은 lib/links.js) */
function Linkify({ text }) {
  return <>{splitLinks(text).map((p, i) => (p.url
    ? [<a key={i} class="memo-link" href={p.url} target="_blank" rel="noopener" aria-label={p.label + ' 열기 (새 창)'}><Icon name="out" />{p.label} 열기</a>, p.tail]
    : p.text))}</>;
}

/* ── 할 일 ── */

function TodoRow({ t, today, can }) {
  const late = !t.done && t.date && t.date < today;
  const dd = ddayText(t.date, today);
  return (
    <li class={'todo' + (t.done ? ' is-done' : '') + (late ? ' is-late' : '')}>
      <button type="button" class="todo-ck" role="checkbox" aria-checked={t.done ? 'true' : 'false'} disabled={!can}
        aria-label={t.text + (t.done ? ', 끝냄' : '')} onClick={() => toggleTodo(t)}>
        <Icon name="check" />
      </button>
      <div class="todo-t">
        <p class="todo-n">{t.text}</p>
        <p class="todo-m">
          {dd && <b class={'todo-d' + (dd === '오늘' ? ' is-today' : '')}>{dd}</b>}
          {t.date && <span class="num">{dayLabel(t.date)}{t.time ? ' ' + t.time : ''}</span>}
          {t.who.length > 0 && <span>{t.who.join(', ')}</span>}
          {t.done && t.doneBy && <span>{t.doneBy} 끝냄</span>}
        </p>
        {t.memo && <p class="todo-memo"><Linkify text={t.memo} /></p>}
      </div>
    </li>
  );
}

/** 오늘 화면: 할 일 (안 끝낸 것 먼저, 끝낸 건 접어 둠) */
export function TodoBlock({ v, today }) {
  const u = user.value;
  const [showDone, setShowDone] = useState(false);
  const listRef = useAutoAnimate();
  const list = myTodos(v, u ? u.id : '');
  if (!list.length) return null;
  const open = list.filter(t => !t.done), done = list.filter(t => t.done);
  const can = canRecord();
  return (
    <section class="block" aria-labelledby="todo-h">
      <h2 class="block-h" id="todo-h">할 일 {open.length > 0 && <span class="num">{open.length}</span>}</h2>
      {open.length === 0 && <p class="todo-none">다 끝냄</p>}
      <ul class="todos" ref={listRef}>
        {open.map(t => <TodoRow key={t.key} t={t} today={today} can={can} />)}
        {showDone && done.map(t => <TodoRow key={t.key} t={t} today={today} can={can} />)}
      </ul>
      {done.length > 0 && (
        <button type="button" class="btn btn-quiet btn-sm todo-more" aria-expanded={showDone} onClick={() => setShowDone(x => !x)}>
          {showDone ? '끝낸 일 접기' : '끝낸 일 ' + done.length + '개 보기'}
        </button>
      )}
      {!can && <p class="todo-none">보기 전용 사용자라 체크는 못 함</p>}
    </section>
  );
}

/* ── 예약·티켓 ── */

/** 그날 내내 위에 고정되는 패스·종일 티켓 줄 (오늘·일정 화면 머리줄 바로 아래) */
export function DayPassBar({ v, date }) {
  const u = user.value;
  const list = dayBookings(v, date, u ? u.id : '');
  if (!list.length) return null;
  const open = b => { bookingOpen.value = b.key; };
  const label = b => b.title || b.no || '티켓·패스';
  const hasMore = b => !!(b.no || (b.images && b.images.length) || b.memo);
  if (list.length === 1) {
    const b = list[0];
    const linkOnly = !!(b.link && !hasMore(b));
    return (
      <div class="daypass" role="region" aria-label="오늘 쓰는 패스·티켓">
        {linkOnly ? (
          <a class="daypass-main" href={b.link} target="_blank" rel="noopener">
            <Icon name="ticket" />
            <span class="daypass-t"><b>{label(b)}</b></span>
            <span class="daypass-go">열기<Icon name="out" /></span>
          </a>
        ) : (
          <>
            <button type="button" class="daypass-main" onClick={() => open(b)}>
              <Icon name="ticket" />
              <span class="daypass-t">
                <b>{label(b)}</b>
                {b.no && <span class="num">{b.no}</span>}
              </span>
              {!b.link && <Icon name="right" class="daypass-end" />}
            </button>
            {b.link && (
              <a class="daypass-btn" href={b.link} target="_blank" rel="noopener" aria-label={label(b) + ' 링크 열기'}>
                <Icon name="out" />열기
              </a>
            )}
          </>
        )}
      </div>
    );
  }
  return (
    <div class="daypass is-many" role="region" aria-label="오늘 쓰는 패스·티켓">
      {list.map(b => {
        const linkOnly = !!(b.link && !hasMore(b));
        return linkOnly ? (
          <a key={b.key} class="daypass-chip" href={b.link} target="_blank" rel="noopener">
            <Icon name="ticket" /><span>{label(b)}</span><Icon name="out" class="daypass-out" />
          </a>
        ) : (
          <button key={b.key} type="button" class="daypass-chip" onClick={() => open(b)}>
            <Icon name="ticket" /><span>{label(b)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** 오늘 화면: 앞으로 쓸 예약·티켓 목록 */
export function BookingBlock({ v, today }) {
  const u = user.value;
  const list = myBookings(v, u ? u.id : '', today);
  if (v.bookingsLocked) {
    return (
      <section class="block" aria-labelledby="book-h">
        <h2 class="block-h" id="book-h">예약·티켓</h2>
        <div class="books-pin">
          <p class="set-note">이 폰에 {u.id} PIN이 없어서 안 보임</p>
          <button type="button" class="btn btn-plate btn-sm" onClick={() => openDialog({ kind: 'pin', id: u.id, error: '', lead: BOOK_PIN_LEAD })}>
            <Icon name="lock" />PIN 입력
          </button>
        </div>
      </section>
    );
  }
  if (!list.length) return null;
  return (
    <section class="block" aria-labelledby="book-h">
      <h2 class="block-h" id="book-h">예약·티켓</h2>
      <ul class="books">
        {list.map(({ b, p }) => (
          <li key={b.key}>
            <button type="button" class="book-row" onClick={() => { bookingOpen.value = b.key; }}>
              <Icon name="ticket" />
              <span class="book-t">
                <b>{b.title || b.no || '예약'}</b>
                <span>{bookingDateText(b) || '날짜 없음'}{p ? ' · ' + pname(v, p) : b.place ? ' · ' + b.place : ''}</span>
              </span>
              <Icon name="right" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 일정 줄·다음 장소 카드에 붙는 예약 버튼들 */
export function BookingButtons({ list }) {
  if (!list || !list.length) return null;
  return list.map(b => (
    <button type="button" key={b.key} class="btn btn-plate btn-sm btn-book" onClick={() => { bookingOpen.value = b.key; }}>
      <Icon name="ticket" /><span>{b.title || '예약'}</span>
    </button>
  ));
}

/** 즉석 벡터 QR 카드 */
function QrBox({ value, caption }) {
  if (!value) return null;
  const svg = renderSVG(String(value), { pixelSize: 8, border: 2, whiteColor: '#FFFFFF', blackColor: '#1B2536', ecc: 'M' });
  return (
    <div class="qrbox">
      <div class="qrbox-svg" role="img" aria-label={caption || 'QR 코드'} dangerouslySetInnerHTML={{ __html: svg }} />
      {caption && <p class="qrbox-cap">{caption}</p>}
    </div>
  );
}

/** 예약 시트 (앱 맨 바깥에 하나): 예약번호 크게 + 복사, 티켓 그림(확대), QR, 링크 */
export function BookingSheet() {
  const key = bookingOpen.value, v = view.value;
  const b = key && v ? v.bookings.find(x => x.key === key) : null;
  const [showQr, setShowQr] = useState(false);
  const imgRefs = useRef([]);
  useWakeLock(!!b);
  useEffect(() => { setShowQr(false); imgRefs.current = []; }, [key]);
  if (!b) return null;
  const p = bookingPoint(v, b);
  const dt = bookingDateText(b);
  const imgs = (b.images || []).map(u => photoUrl(u));
  const qrVal = b.link || b.no;
  const close = () => { bookingOpen.value = null; };
  const copy = async () => {
    haptic('tap');
    try { await navigator.clipboard.writeText(b.no); showToast('예약번호 복사함'); }
    catch (e) { showToast('복사 못 함. 번호를 길게 눌러서 복사'); }
  };
  return (
    <Sheet title={b.title || '예약'} onClose={close}>
      <div class="bsheet">
        {(dt || p || b.place) && (
          <p class="bsheet-m">
            {dt}
            {p ? (dt ? ' · ' : '') + (p.arrive ? fmtHM(p.arrive) + ' ' : '') + pname(v, p) : b.place ? (dt ? ' · ' : '') + b.place : ''}
          </p>
        )}
        {b.no && (
          <div class="bsheet-no">
            <span>예약번호</span>
            <b class="num">{b.no}</b>
            <button type="button" class="btn btn-plate btn-sm" onClick={copy}><Icon name="copy" />복사</button>
          </div>
        )}
        {/* 티켓 그림은 줄이지 않은 원본으로 (QR이 뭉개지지 않게). 누르면 PhotoSwipe 핀치 줌 */}
        {imgs.map((src, i) => (
          <button type="button" key={i} class="bsheet-zoom" aria-label={'티켓 그림 ' + (i + 1) + ' 크게 보기'}
            onClick={() => openLightbox(imgs, i, imgRefs.current)}>
            <img ref={el => { imgRefs.current[i] = el; }} class="bsheet-img" src={src} alt={'티켓 그림 ' + (i + 1)}
              onError={e => { const wrap = e.currentTarget.closest('.bsheet-zoom'); if (wrap) wrap.hidden = true; }} />
            <span class="bsheet-hint">눌러서 확대</span>
          </button>
        ))}
        {showQr && qrVal && <QrBox value={qrVal} caption={b.link ? '예약 링크 QR' : '예약번호 QR'} />}
        {b.memo && <p class="stop-memo"><Linkify text={b.memo} /></p>}
        <div class="stop-btns">
          {qrVal && (
            <button type="button" class="btn btn-plate btn-sm" aria-pressed={showQr} onClick={() => { haptic('tap'); setShowQr(x => !x); }}>
              <Icon name="qr" />{showQr ? 'QR 닫기' : 'QR 보기'}
            </button>
          )}
          {b.link && <a class="btn btn-plate btn-sm" href={b.link} target="_blank" rel="noopener"><Icon name="out" />예약 열기</a>}
          {p && <button type="button" class="btn btn-plate btn-sm" onClick={() => { close(); pick(vk(p), 'map'); go('plan', p.date); }}><Icon name="path" />일정에서 보기</button>}
        </div>
      </div>
    </Sheet>
  );
}

/* ── 보여주기 카드 ── */

/** "보여주기" 버튼 (일본어 이름이나 주소가 있는 장소만) */
export function ShowButton({ pl, label, onPick }) {
  if (!canShow(pl)) return null;
  return (
    <button type="button" class="btn btn-plate btn-sm" onClick={() => { if (onPick) onPick(); showPlace.value = pl.key; }}>
      <Icon name="taxi" /><span>{label || '보여주기'}</span>
    </button>
  );
}

/** 택시 기사·역무원에게 그대로 보여주는 카드 (앱 맨 바깥에 하나) */
export function ShowCard() {
  const key = showPlace.value, v = view.value;
  const pl = key && v ? v.placeByKey.get(key) : null;
  const [speaking, setSpeaking] = useState(false);
  const [showQr, setShowQr] = useState(false);
  useWakeLock(!!pl);
  useEffect(() => {
    setSpeaking(false);
    setShowQr(false);
    return () => { if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel(); };
  }, [key]);
  if (!pl) return null;
  const qrVal = pl.link || (pl.lat != null ? navUrl(pl.lat, pl.lng) : [pl.ja, pl.addr].filter(Boolean).join(' '));
  const copyAddr = async () => {
    haptic('tap');
    const txt = [pl.ja || pl.name, pl.addr].filter(Boolean).join(' ');
    try { await navigator.clipboard.writeText(txt); showToast('일본어 주소 복사함'); }
    catch (e) { showToast('복사 못 함. 주소를 길게 눌러서 복사'); }
  };
  const speak = () => {
    haptic('tap');
    const txt = 'ここへ行ってください。' + (pl.ja || pl.name) + (pl.addr ? '。' + pl.addr : '');
    const started = speakJa(txt, () => setSpeaking(false));
    setSpeaking(started);
    if (!started && typeof window !== 'undefined' && !('speechSynthesis' in window)) showToast('이 브라우저는 음성 읽기를 지원하지 않음');
  };
  return (
    <Sheet title={placeName(pl) + ' 보여주기'} onClose={() => { showPlace.value = null; }} full>
      <div class="show">
        <p class="show-lead" lang="ja">ここへ行ってください</p>
        <p class="show-ja" lang="ja">{pl.ja || pl.name}</p>
        {pl.addr && <p class="show-addr" lang="ja">{pl.addr}</p>}
        <p class="show-ko">{placeName(pl)}{pl.area ? ' · ' + pl.area : ''}. 화면을 그대로 보여주기</p>
        {showQr && qrVal && <QrBox value={qrVal} caption="지도 위치 QR" />}
        <div class="stop-btns">
          <button type="button" class="btn btn-plate btn-sm" aria-pressed={speaking} onClick={speak}>
            <Icon name="speaker" />{speaking ? '읽기 멈춤' : '일본어 읽기'}
          </button>
          <button type="button" class="btn btn-plate btn-sm" onClick={copyAddr}>
            <Icon name="copy" />주소 복사
          </button>
          {qrVal && (
            <button type="button" class="btn btn-plate btn-sm" aria-pressed={showQr} onClick={() => { haptic('tap'); setShowQr(x => !x); }}>
              <Icon name="qr" />{showQr ? 'QR 닫기' : '위치 QR'}
            </button>
          )}
          {pl.lat != null && <a class="btn btn-exit btn-sm" href={navUrl(pl.lat, pl.lng)} target="_blank" rel="noopener"><Icon name="nav" />길찾기</a>}
          {pl.link && <a class="btn btn-plate btn-sm" href={pl.link} target="_blank" rel="noopener"><Icon name="map" />지도에서 보기</a>}
        </div>
      </div>
    </Sheet>
  );
}

/* ── 비상 연락처 (설정 시트) ── */

// 확인: 외교부 영사안전콜센터, JNTO Japan Visitor Hotline 공식 안내 (2026-11)
const BUILTIN = [
  { text: '경찰 110', tel: '110' },
  { text: '구급차·소방 119', tel: '119' },
  { text: '영사안전콜센터 (외교부, 24시간 한국어) +82-2-3210-0404', tel: '+82232100404' },
  { text: 'Japan Visitor Hotline (24시간, 한국어 가능) 050-3816-2787', tel: '05038162787' },
];

export function EmergencySet() {
  const v = view.value;
  if (!v) return null;
  const extra = (v.emergency || []).map(phoneOf);
  const homes = lodgings(v).filter(canShow);
  return (
    <section class="set" aria-labelledby="set-sos">
      <h3 id="set-sos" class="set-h">비상 연락처</h3>
      <ul class="sos">
        {BUILTIN.concat(extra).map((x, i) => (
          <li key={i}>{x.tel ? <a href={'tel:' + x.tel}><Icon name="phone" />{x.text}</a> : <span>{x.text}</span>}</li>
        ))}
      </ul>
      {extra.length === 0 && <p class="set-note">여행자 보험 번호 등은 구글 시트의 비상 연락처 칸에 넣으면 여기 나옴</p>}
      {homes.length > 0 && (
        <div class="set-btns">
          {homes.map(pl => <ShowButton key={pl.key} pl={pl} label={placeName(pl) + ' 주소 보여주기'} onPick={() => { settingsOpen.value = false; }} />)}
        </div>
      )}
    </section>
  );
}
