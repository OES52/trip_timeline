// JAPAN 2026 Wrapped: 5장 인터랙티브 여행 결산 스토리 뷰어 + 9:16 PNG 카드 공유
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { DragGesture } from '@use-gesture/vanilla';
import confetti from 'canvas-confetti';
import { view, wrappedOpen, showToast } from '../data/store.js';
import { buildWrapped } from '../lib/wrapped.js';
import { YEN, WON } from '../lib/money.js';
import { fmtDur } from '../lib/time.js';
import { onColor } from '../lib/colors.js';
import { passportMrz } from '../lib/passport.js';
import { haptic } from '../lib/fx.js';
import { Icon } from './Icon.jsx';
import { Stamp } from './Stamp.jsx';
import { saveWrappedCard } from './wrappedImage.js';

const TOTAL = 5;
const SLIDE_MS = 6500;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function SlideCover({ w }) {
  const [m1, m2] = passportMrz(w.userId, w.dates, w.stampsGot, w.stampsTotal);
  return (
    <div class="wr-slide wr-s0">
      <svg class="wr-rosette" viewBox="0 0 240 240" aria-hidden="true">
        <g fill="none" stroke="currentColor" stroke-width="1">
          <circle cx="120" cy="120" r="108" stroke-dasharray="3 4" opacity=".55" />
          <circle cx="120" cy="120" r="88" opacity=".45" />
          <circle cx="120" cy="120" r="64" opacity=".6" />
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i * Math.PI) / 6;
            return <circle key={i} cx={120 + Math.cos(a) * 34} cy={120 + Math.sin(a) * 34} r="34" opacity=".28" />;
          })}
        </g>
      </svg>
      <span class="wr-pill mono">{w.preview ? 'PREVIEW · 여행 예고편' : 'TRAVEL RECAP · 旅の記録'}</span>
      <h2 class="wr-hero num">JAPAN<br /><b>2026</b></h2>
      <p class="wr-who"><b>{w.userId}</b>의 여행 결산<span>{w.dateRange} · {w.nights}박 {w.days}일</span></p>
      {w.cities.length > 0 && (
        <ul class="wr-cities" aria-label="다녀온 도시">
          {w.cities.slice(0, 6).map(c => (
            <li key={c.name} style={{ '--cc': c.color }}>
              <i aria-hidden="true" />
              <span class="mono">{c.code}</span>
              <b>{c.name}</b>
            </li>
          ))}
        </ul>
      )}
      <div class="wr-kpis">
        <div><span>일정 장소</span><b class="num">{w.totalStops}곳</b></div>
        <div><span>걸은 거리</span><b class="num">{w.walkKm > 0 ? w.walkKm.toFixed(1) + 'km' : '–'}</b></div>
        <div><span>여권 도장</span><b class="num">{w.stampsGot}/{w.stampsTotal}</b></div>
      </div>
      <div class="wr-mrz mono" aria-hidden="true"><span>{m1}</span><span>{m2}</span></div>
    </div>
  );
}

function SlideFootsteps({ w }) {
  return (
    <div class="wr-slide wr-s1">
      <p class="wr-eyebrow mono">FOOTSTEPS & DISTANCE · 발자국 기록</p>
      <h2 class="wr-title">{w.preview ? '예정된 도보 여정' : '두 발로 누빈 일본'}</h2>
      <p class="wr-giant num">
        <b>{w.walkKm > 0 ? w.walkKm.toFixed(1) : '0.0'}</b>
        <span>km</span>
      </p>
      <p class="wr-comp">≈ {w.walkCompare}</p>
      <div class="wr-cards">
        <div class="wr-card">
          <span>가장 많이 걸은 날</span>
          <b class="num">{w.maxWalkDay ? w.maxWalkDay.km.toFixed(1) + ' km' : '–'}</b>
          <small>{w.maxWalkDay ? w.maxWalkDay.label + (w.maxWalkDay.city ? ' · ' + w.maxWalkDay.city : '') : '도보 데이터 없음'}</small>
        </div>
        <div class="wr-card">
          <span>총 이동 시간 · 최장 구간</span>
          <b class="num">{w.transitMin > 0 ? fmtDur(w.transitMin) : '–'}</b>
          <small>{w.longestLeg ? w.longestLeg.from + ' → ' + w.longestLeg.to + ' (' + fmtDur(w.longestLeg.min) + ')' : '이동 구간 없음'}</small>
        </div>
      </div>
    </div>
  );
}

function SlideLines({ w }) {
  return (
    <div class="wr-slide wr-s2">
      <p class="wr-eyebrow mono">TOP RAILWAY LINES · 최애 노선</p>
      <h2 class="wr-title">가장 많이 탄 노선 TOP 3</h2>
      {w.topLines.length > 0 ? (
        <ol class="wr-lines">
          {w.topLines.map((ln, i) => (
            <li key={ln.line} style={{ '--lc': ln.color, '--lt': onColor(ln.color) }}>
              <span class="wr-rank mono">#{i + 1}</span>
              <div class="wr-line-b">
                <b>{ln.line}</b>
                <span>
                  <em class="num">{ln.count}회 탑승</em>
                  {ln.min > 0 && <> · {fmtDur(ln.min)}</>}
                  {ln.stops > 0 && <> · {ln.stops}정거장</>}
                </span>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div class="wr-card">
          <span>노선 데이터 없음</span>
          <small>대중교통 일정이 추가되면 자동으로 집계됨</small>
        </div>
      )}
      <div class="wr-led-row">
        <div class="wr-led">
          <span>총 승차</span>
          <b class="num">{w.totalRides}회</b>
        </div>
        <div class="wr-led">
          <span>총 환승</span>
          <b class="num">{w.totalTransfers}회</b>
        </div>
      </div>
    </div>
  );
}

function SlideMoney({ w }) {
  const cats = w.categories.items.slice(0, 5);
  return (
    <div class="wr-slide wr-s3">
      <p class="wr-eyebrow mono">{w.isPlanAmount ? 'ESTIMATED BUDGET · 예상 경비 DNA' : 'SPENDING DNA · 소비 영수증'}</p>
      <h2 class="wr-title">{w.dna.title}</h2>
      <p class="wr-sub">{w.dna.sub}</p>

      <div class="wr-rcbox">
        <span class="wr-rcbox-k">{w.isPlanAmount ? '예상 합계 (1인 · 교통비 포함)' : '총 지출 합계 (1인 · 교통비 포함)'}</span>
        <b class="wr-rcbox-v num">{YEN(w.totalYen)}</b>
        {w.totalWon > 0 && <span class="wr-rcbox-w num">≈ {WON(w.totalWon)} · ¥1 = ₩{w.rate}</span>}
        <em class="wr-hanko" aria-hidden="true">{w.isPlanAmount ? '予定' : '領収'}</em>
      </div>

      {cats.length > 0 && w.categories.total > 0 && (
        <div class="wr-cat">
          <div class="wr-cat-bar" aria-hidden="true">
            {cats.map(c => <i key={c.key} style={{ width: Math.max(4, (c.amount / w.categories.total) * 100) + '%', background: c.color }} />)}
          </div>
          <ul class="wr-cat-list">
            {cats.map(c => (
              <li key={c.key}>
                <i style={{ background: c.color }} aria-hidden="true" />
                <span>{c.label}</span>
                <b class="num">{YEN(c.amount)} ({c.pct}%)</b>
              </li>
            ))}
          </ul>
        </div>
      )}

      {w.topSpendDay && (
        <div class="wr-peak">
          <span>{w.isPlanAmount ? '최대 예산일' : '최고 지출일'} · {w.topSpendDay.label}{w.topSpendDay.city ? ' ' + w.topSpendDay.city : ''}</span>
          <b class="num">{YEN(w.topSpendDay.sum)}</b>
        </div>
      )}
    </div>
  );
}

function SlideStamps({ w }) {
  return (
    <div class="wr-slide wr-s4">
      <div class="wr-s4-head">
        <p class="wr-eyebrow mono">PASSPORT FINALE · 여권 도장 결산</p>
        <div class="wr-s4-top">
          <div>
            <h2 class="wr-title">{w.rank}</h2>
            <p class="wr-s4-n">도장 <b class="num">{w.stampsGot}</b> / <span class="num">{w.stampsTotal}</span>{w.goldCount > 0 ? ' · ★ 금박 ' + w.goldCount : ''}</p>
          </div>
          <span class="wr-s4-pct num">{w.stampPct}%</span>
        </div>
        <div class="wr-s4-bar" aria-hidden="true"><i style={{ width: w.stampPct + '%' }} /></div>
      </div>

      <div class="wr-s4-sheet">
        <p class="wr-s4-cap">{w.stampsGot > 0 ? '대표 수집 도장' : '모을 예정인 대표 도장'}</p>
        <ul class="wr-stamps">
          {w.showcase.map(s => (
            <li key={s.key} class={'wr-st' + (s.visits.length ? ' is-on' : '') + (s.rare ? ' is-rare' : '')}>
              {s.visits.length ? (
                <Stamp name={s.name} type={s.type} sub={s.visits[0].date.slice(5).replace('-', '.')} seed={s.key} rare={s.rare} city={s.city} />
              ) : (
                <span class="wr-st-empty">{s.name}</span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function WrappedModal() {
  const open = wrappedOpen.value;
  const v = view.value;
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const stageRef = useRef(null);
  const celebratedRef = useRef(false);

  const w = useMemo(() => (open && v ? buildWrapped(v) : null), [open, v]);

  const close = () => {
    haptic('tap');
    wrappedOpen.value = false;
  };

  // 열릴 때마다 첫 장으로 초기화
  useEffect(() => {
    if (!open) return;
    setIdx(0);
    setPaused(reduced());
    celebratedRef.current = false;
  }, [open]);

  // 마지막 도장 피날레 슬라이드 도착 시 1회 축하 폭죽
  useEffect(() => {
    if (!open || idx !== TOTAL - 1 || celebratedRef.current || reduced()) return;
    celebratedRef.current = true;
    try {
      confetti({
        particleCount: 44,
        spread: 68,
        origin: { y: 0.65 },
        colors: ['#E3B54A', '#F6E299', '#C8372D', '#2B62D9', '#5DFF9A'],
        disableForReducedMotion: true,
      });
    } catch (e) { /* 무시 */ }
  }, [open, idx]);

  // 자동 진행 타이머
  useEffect(() => {
    if (!open || paused || busy || reduced()) return undefined;
    const t = setTimeout(() => {
      setIdx(cur => (cur < TOTAL - 1 ? cur + 1 : cur));
    }, SLIDE_MS);
    return () => clearTimeout(t);
  }, [open, idx, paused, busy]);

  // 키보드 조작 (좌/우/ESC)
  useEffect(() => {
    if (!open) return undefined;
    const onKey = e => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setIdx(cur => Math.min(TOTAL - 1, cur + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIdx(cur => Math.max(0, cur - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // 좌우 스와이프 제스처
  useEffect(() => {
    const el = stageRef.current;
    if (!open || !el) return undefined;
    const g = new DragGesture(el, ({ last, movement: [mx], swipe: [sx], event }) => {
      if (event && event.target && event.target.closest('button')) return;
      if (!last) return;
      if (sx < 0 || mx < -48) {
        haptic('tap');
        setIdx(cur => Math.min(TOTAL - 1, cur + 1));
      } else if (sx > 0 || mx > 48) {
        haptic('tap');
        setIdx(cur => Math.max(0, cur - 1));
      }
    }, { axis: 'x', filterTaps: true, pointer: { touch: true } });
    return () => g.destroy();
  }, [open]);

  if (!open || !w) return null;

  const isLight = idx === 3;

  const onStageClick = e => {
    if (e.target && e.target.closest('button, a')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    haptic('tap');
    if (x < 0.32) setIdx(cur => Math.max(0, cur - 1));
    else if (idx < TOTAL - 1) setIdx(cur => cur + 1);
    else close();
  };

  const saveCard = async () => {
    haptic('tap');
    setBusy(true);
    try {
      const how = await saveWrappedCard(w, idx);
      if (how === 'saved') showToast('9:16 결산 카드 그림 저장함');
    } catch (e) {
      showToast(e.message || '카드 저장 못 함');
    }
    setBusy(false);
  };

  return (
    <div class="wr-wrap" role="dialog" aria-modal="true" aria-label="JAPAN 2026 여행 결산 스토리">
      <div class={'wr-frame' + (isLight ? ' is-light' : '')} data-slide={idx} ref={stageRef} onClick={onStageClick}>
        {/* 상단 5칸 스토리 진행 바 */}
        <div class="wr-bars" aria-hidden="true">
          {Array.from({ length: TOTAL }, (_, i) => (
            <span key={i} class={'wr-bar' + (i < idx ? ' is-done' : i === idx ? ' is-cur' : '') + (paused || busy ? ' is-paused' : '')}>
              <i key={i === idx ? 'cur-' + idx : 'st-' + i} style={i === idx ? { '--wr-ms': SLIDE_MS + 'ms' } : undefined} />
            </span>
          ))}
        </div>

        {/* 상단 컨트롤 */}
        <div class="wr-head">
          <span class="wr-brand mono">{w.preview ? 'JAPAN 2026 · PREVIEW' : 'JAPAN 2026 WRAPPED'} · 0{idx + 1}/0{TOTAL}</span>
          <div class="wr-head-r">
            <button type="button" class="wr-icbtn" onClick={() => { haptic('tap'); setPaused(p => !p); }}
              aria-label={paused ? '자동 넘김 재생' : '자동 넘김 일시정지'} data-tip={paused ? '재생' : '일시정지'} data-tip-below data-tip-end>
              <Icon name={paused ? 'play' : 'pause'} />
            </button>
            <button type="button" class="wr-icbtn" onClick={close} aria-label="결산 스토리 닫기" data-tip="닫기" data-tip-below data-tip-end>
              <Icon name="close" />
            </button>
          </div>
        </div>

        {/* 슬라이드 본문 */}
        <div class="wr-body" key={idx}>
          {idx === 0 && <SlideCover w={w} />}
          {idx === 1 && <SlideFootsteps w={w} />}
          {idx === 2 && <SlideLines w={w} />}
          {idx === 3 && <SlideMoney w={w} />}
          {idx === 4 && <SlideStamps w={w} />}
        </div>

        {/* 하단 조작 및 9:16 PNG 저장 */}
        <div class="wr-foot">
          <button type="button" class="wr-nav" disabled={idx === 0}
            onClick={() => { haptic('tap'); setIdx(cur => Math.max(0, cur - 1)); }} aria-label="이전 카드" data-tip="이전 카드" data-tip-start>
            <Icon name="left" />
          </button>
          <button type="button" class="wr-save" disabled={busy} onClick={saveCard}>
            <Icon name="down" />{busy ? '만드는 중' : '이 카드 저장 (9:16)'}
          </button>
          <button type="button" class="wr-nav"
            onClick={() => { haptic('tap'); if (idx < TOTAL - 1) setIdx(cur => cur + 1); else close(); }}
            aria-label={idx < TOTAL - 1 ? '다음 카드' : '닫기'} data-tip={idx < TOTAL - 1 ? '다음 카드' : '닫기'} data-tip-end>
            <Icon name={idx < TOTAL - 1 ? 'right' : 'check'} />
          </button>
        </div>
      </div>
    </div>
  );
}
