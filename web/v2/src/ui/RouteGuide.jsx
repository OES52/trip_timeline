// 경로 탭 조각: 구간 고르는 띠, 단계별 안내 줄, 역무원에게 보여주는 일본어 승차 카드
import { useEffect, useRef, useState } from 'preact/hooks';
import { showToast } from '../data/store.js';
import { fmtDur } from '../lib/time.js';
import { fmtDist } from '../lib/geo.js';
import { onColor } from '../lib/colors.js';
import { haptic, speakJa } from '../lib/fx.js';
import { useWakeLock } from './hooks.js';
import { Sheet } from './Sheet.jsx';
import { Icon } from './Icon.jsx';
import { MODE_ICON, vehicleIcon } from './icons.js';

function LineBadge({ line, color }) {
  return <span class="line" style={color ? { '--lc': color, '--lt': onColor(color) } : undefined}>{line}</span>;
}

const normName = s => String(s || '').replace(/\s+/g, '').replace(/역$/, '').toLowerCase();

/** 일본 전철 문 위 LCD 안내판(トレインビジョン) 스타일 가로 미니 노선도: 탭하면 해당 역·구간 확대 */
export function RouteDiagram({ rows, focusId, onTap }) {
  if (!rows || rows.length < 3 || !rows.some(r => r.type === 'ride')) return null;
  const items = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.type === 'station') {
      const next = rows[i + 1];
      if (r.kind === '하차 후 환승' && next && next.type === 'station' && next.kind === '환승' && normName(r.name) === normName(next.name)) {
        items.push({
          type: 'st',
          focusId: next.focusId,
          focusIds: [r.focusId, next.focusId],
          name: next.name,
          xfer: true,
          color: next.c2 || r.c1,
        });
        i++;
        continue;
      }
      items.push({
        type: 'st',
        focusId: r.focusId,
        focusIds: [r.focusId],
        name: r.name,
        xfer: r.kind === '환승' || r.kind === '하차 후 환승',
        end: r.kind === '출발' || r.kind === '도착',
        color: r.c2 || r.c1,
      });
    } else if (r.type === 'ride') {
      items.push({
        type: 'seg',
        focusId: r.focusId,
        walk: false,
        label: r.line,
        min: r.min,
        color: r.color || r.c,
      });
    } else if (r.type === 'walk') {
      items.push({
        type: 'seg',
        focusId: r.focusId,
        walk: true,
        label: '도보',
        min: r.min,
        color: r.c,
      });
    }
  }
  return (
    <div class="rdiag" role="group" aria-label="한눈에 보는 환승 노선도">
      <div class="rdiag-track">
        {items.map((it, idx) => {
          if (it.type === 'st') {
            const on = !!focusId && it.focusIds.includes(focusId);
            return (
              <button type="button" key={it.focusId + idx}
                class={'rd-st' + (it.xfer ? ' is-xfer' : '') + (it.end ? ' is-end' : '')}
                style={{ '--sc': it.color || 'var(--ink)' }}
                aria-pressed={on}
                onClick={() => onTap(it.focusId)}
                title={it.name}>
                <i class="rd-dot" aria-hidden="true" />
                <span class="rd-name">{it.name}</span>
              </button>
            );
          }
          const on = focusId === it.focusId;
          return (
            <button type="button" key={it.focusId + idx}
              class={'rd-seg' + (it.walk ? ' is-walk' : '')}
              style={{ '--sc': it.color || 'var(--mode-transit)', '--st': onColor(it.color || '') }}
              aria-pressed={on}
              onClick={() => onTap(it.focusId)}>
              <span class="rd-pill">
                <b class="rd-line">{it.label}</b>
                {it.min > 0 && <span class="num">{it.min}분</span>}
              </span>
              <span class="rd-rail" aria-hidden="true">
                {!it.walk && (
                  <svg viewBox="0 0 12 12"><path d="M3 2 L9 6 L3 10 Z" fill="currentColor" /></svg>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 역무원·안내소에게 그대로 보여주는 일본어 승차 카드 */
export function AskStationSheet({ ride, onClose }) {
  const [speaking, setSpeaking] = useState(false);
  useWakeLock(true);
  useEffect(() => () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);
  if (!ride) return null;
  const lineJa = ride.jline || ride.line;
  const fromJa = ride.jfrom || ride.from;
  const toJa = ride.jto || ride.to;
  const headJa = ride.jhead || ride.head;
  const copyTxt = [
    fromJa ? fromJa + '駅' : '',
    lineJa,
    headJa ? headJa + '方面' : '',
    toJa ? '→ ' + toJa : '',
  ].filter(Boolean).join(' ');

  const speak = () => {
    haptic('tap');
    const txt = 'すみません、' + (fromJa ? fromJa + 'から' : '') + lineJa + (headJa ? '、' + headJa + '方面' : '') + 'の乗り場を教えてください。';
    const started = speakJa(txt, () => setSpeaking(false));
    setSpeaking(started);
    if (!started && typeof window !== 'undefined' && !('speechSynthesis' in window)) showToast('이 브라우저는 음성 읽기를 지원하지 않음');
  };

  const copy = async () => {
    haptic('tap');
    try { await navigator.clipboard.writeText(copyTxt); showToast('일본어 노선 안내 복사함'); }
    catch (e) { showToast('복사 못 함'); }
  };

  return (
    <Sheet title={(ride.from || '승차') + ' 안내 보여주기'} onClose={onClose} full>
      <div class="show rshow">
        <p class="show-lead" lang="ja">すみません、乗り場を教えてください</p>
        <p class="rshow-line">
          <span class="line rshow-badge" style={ride.color ? { '--lc': ride.color, '--lt': onColor(ride.color) } : undefined}>{lineJa}</span>
        </p>
        {headJa && <p class="rshow-head" lang="ja">{headJa} 方面</p>}
        <p class="show-addr" lang="ja">{fromJa} → {toJa}</p>
        <p class="show-ko">
          {ride.dep && <><span class="num">{ride.dep}</span> 출발 · </>}
          {ride.line}{ride.head ? ' · ' + ride.head + ' 방면' : ''}
        </p>
        <div class="stop-btns">
          <button type="button" class="btn btn-exit btn-sm" aria-pressed={speaking} onClick={speak}>
            <Icon name="speaker" />{speaking ? '읽기 멈춤' : '일본어 읽기'}
          </button>
          <button type="button" class="btn btn-plate btn-sm" onClick={copy}>
            <Icon name="copy" />안내 복사
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/** 구간 목록 캐러셀 */
export function LegStrip({ legs, curId, onPick }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current && ref.current.querySelector('[aria-pressed="true"]');
    if (el && el.scrollIntoView) el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [curId, legs.length]);
  return (
    <div class="rlegs" role="group" aria-label="이날 이동 구간" ref={ref}>
      {legs.map(l => {
        const on = l.id === curId;
        return (
          <button type="button" key={l.id} class={'rleg is-' + l.status} aria-pressed={on} onClick={() => onPick(l.id)}>
            <span class="rleg-top">
              <span class="rleg-ord num">{l.fromOrder}→{l.tail ? '익일' : l.toOrder}</span>
              {l.status === 'now' && <em class="tag tag-now">이동 중</em>}
              {l.status === 'next' && <em class="tag tag-next">다음</em>}
              <span class="rleg-dur num">{fmtDur(l.seg.minutes)}</span>
            </span>
            <span class="rleg-name">{l.fromName} → {l.toName}</span>
            <span class="rleg-sub">
              {l.rides.length > 0
                ? l.rides.slice(0, 2).map((r, i) => <LineBadge key={i} line={r.line} color={r.color} />)
                : <span class="rleg-mode"><Icon name={MODE_ICON[l.modeKey]} />{l.modeLabel}</span>}
              {l.rides.length > 2 && <span class="rleg-more">+{l.rides.length - 2}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** 역·노선·도보 안내 한 줄 */
export function GuideRow({ r, focused, onTap, onAsk }) {
  if (r.type === 'station') {
    const kindCls = r.kind === '승차' || r.kind === '출발' ? 'is-board'
      : r.kind === '하차' || r.kind === '도착' ? 'is-alight' : 'is-xfer';
    return (
      <li class="rstep rstep-st" data-focus-id={r.focusId} style={{ '--c1': r.c1, '--c2': r.c2 }}>
        <button type="button" class={'rstep-btn' + (focused ? ' is-focused' : '')} aria-pressed={focused} onClick={() => onTap(r.focusId)}>
          <span class="rstep-time num">
            {r.nd && <span class="nd">익일</span>}
            {r.time}
            {r.time2 && <small>{r.nd2 && !r.nd ? '익일 ' : ''}{r.time2} 출발</small>}
          </span>
          <span class="rstep-rail" aria-hidden="true"><i /></span>
          <span class="rstep-b">
            <span class="rstep-st-h">
              <em class={'rbadge ' + kindCls}>{r.kind === '하차 후 환승' ? '환승하차' : r.kind}</em>
              <b>{r.name}</b>
              {r.ja && <span class="ja">{r.ja}</span>}
            </span>
            {r.focusLL && <span class="rstep-zoom">지도 확대</span>}
          </span>
        </button>
      </li>
    );
  }
  if (r.type === 'walk' || r.type === 'move') {
    const isMove = r.type === 'move';
    return (
      <li class="rstep rstep-walk" data-focus-id={r.focusId} style={{ '--c': r.c }}>
        <button type="button" class={'rstep-btn' + (focused ? ' is-focused' : '')} aria-pressed={focused} onClick={() => onTap(r.focusId)}>
          <span class="rstep-time" />
          <span class="rstep-rail" aria-hidden="true" />
          <span class="rstep-b">
            <span class="rstep-h">
              <Icon name={isMove ? MODE_ICON[r.modeKey] : 'walk'} />
              <b>{r.label} {fmtDur(r.min)}</b>
              {!isMove && r.m > 0 && <span class="num rstep-m">{fmtDist(r.m)}</span>}
            </span>
            {!isMove && (
              <span class="rstep-s">
                {r.from} → {r.to}{r.note ? ' (' + r.note + ')' : ''}{r.wait ? ' · 대기 약 ' + r.wait + '분' : ''}
              </span>
            )}
            {isMove && r.summary && <span class="rstep-s">{r.summary}</span>}
          </span>
        </button>
      </li>
    );
  }
  return (
    <li class="rstep rstep-ride" data-focus-id={r.focusId} style={{ '--c': r.c }}>
      <div class={'rstep-card' + (focused ? ' is-focused' : '')}>
        <button type="button" class="rstep-btn" aria-pressed={focused} onClick={() => onTap(r.focusId)}>
          <span class="rstep-time" />
          <span class="rstep-rail" aria-hidden="true" />
          <span class="rstep-b">
            <span class="rstep-h">
              <Icon name={vehicleIcon(r.vehicle, r.line)} label={r.vehicle} />
              <LineBadge line={r.line} color={r.color} />
              <b>{r.min}분</b>
              {r.stops > 0 && <span class="rstep-m">{r.stops}정거장</span>}
            </span>
            <span class="rstep-s">
              {r.head && <span class="rstep-head">{r.head}{r.jhead && <span class="ja">{r.jhead}</span>} 방면</span>}
              {r.jline && <span class="ja">{r.jline}</span>}
              {r.pass === 'pass' && <span class="step-pay">{r.passName || '패스'}</span>}
              {r.pass === 'card' && <span class="step-pay">IC카드·현금</span>}
            </span>
          </span>
        </button>
        <button type="button" class="btn btn-plate btn-sm rstep-ask" onClick={() => onAsk(r)}>
          <Icon name="taxi" />역무원 카드
        </button>
      </div>
    </li>
  );
}
