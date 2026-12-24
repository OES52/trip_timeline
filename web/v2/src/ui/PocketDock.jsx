// 포켓 역무원(전 화면 퀵 독) & 여행 중 상시 미니 전광판
//  - TopBar의 포켓 버튼을 누르면 어느 탭에서든 즉석 환율·3초 지출·숙소 택시 카드·역무원 승차 카드·결산 스토리를 1탭에 실행
//  - 여행 중에는 '오늘' 외 탭 하단에 접이식 미니 전광판이 떠서 다음 열차·목적지까지 남은 시간을 바로 확인
import { useState } from 'preact/hooks';
import { view, tn, nowMs, route, go, dockOpen, wrappedOpen, compassOpen, ocrOpen, openDialog, showPlace, miniBoardHidden, setMiniBoardHidden } from '../data/store.js';
import { canRecord } from '../data/records.js';
import { canEdit } from '../data/edit.js';
import { phase, nowNext, remainMin, nightRide, pname, vk, dayPoints, segRides, tripRange, etcKey } from '../lib/trip.js';
import { dayRouteLegs, buildLegDetail } from '../lib/routeView.js';
import { lodgings, canShow } from '../lib/extras.js';
import { passport } from '../lib/passport.js';
import { YEN } from '../lib/money.js';
import { navUrl } from '../lib/geo.js';
import { toMin, fmtDur, hmParts, splitSec, dayLabel } from '../lib/time.js';
import { haptic, playSound, BOARD_SKINS, boardSkin, setBoardSkin } from '../lib/fx.js';
import { citySync, setCitySync, fontScale, setFontScale, FONT_SCALES } from '../lib/theme.js';
import { Sheet } from './Sheet.jsx';
import { Icon } from './Icon.jsx';
import { YenCalc } from './YenCalc.jsx';
import { AskStationSheet } from './RouteGuide.jsx';

/** 지금·다가오는 대중교통 구간에서 첫 승차 카드용 ride 객체 찾기 */
function findUpcomingRide(v, now) {
  if (!v || !v.dates.length) return null;
  const activeDate = v.dates.includes(now.date) ? now.date : v.dates[0];
  const tryDates = [activeDate].concat(v.dates.filter(d => d !== activeDate));
  for (const d of tryDates) {
    const legs = dayRouteLegs(v, d, now);
    const leg =
      legs.find(l => l.status === 'now' && l.isTransit) ||
      legs.find(l => l.status === 'next' && l.isTransit) ||
      legs.find(l => l.isTransit);
    if (!leg) continue;
    const detail = buildLegDetail(v, leg);
    const ride = detail.rows.find(r => r.type === 'ride');
    if (ride) return { ride, leg };
  }
  return null;
}

/** 여행 중 '오늘' 외 탭 하단에 띄우는 접이식 미니 전광판 */
export function MiniBoard() {
  const v = view.value;
  if (!v || route.value.tab === 'today' || miniBoardHidden.value) return null;
  const nowDate = new Date(nowMs.value);
  if (phase(v, nowDate) !== 'during') return null;

  const now = tn.value;
  const { cur, next } = nowNext(v, now);
  if (!cur && !next) return null;

  const solari = boardSkin.value === 'solari';
  const seg = next ? v.segTo.get(vk(next)) : null;
  const firstLine = seg ? (segRides(seg)[0] || null) : null;

  let badge = '今';
  let badgeCls = 'is-now';
  let title = '';
  let sub = '';
  let onJump = () => { haptic('tap'); go('today'); };

  if (cur) {
    const left = toMin(cur.depart) != null ? toMin(cur.depart) - now.min : null;
    const ride = nightRide(v, cur);
    title = pname(v, cur);
    sub = left != null && left > 0
      ? (ride ? '도착 ' : '출발 ') + fmtDur(left)
      : (next ? '다음 ' + pname(v, next) : '체류 중');
  } else if (next) {
    badge = '次';
    badgeCls = 'is-next';
    title = pname(v, next);
    const rm = remainMin(v, next, now);
    const np = hmParts(next.arrive);
    sub = rm != null && rm >= 0 ? fmtDur(rm) + ' 후' : (np.t || dayLabel(next.date));
    if (seg) {
      onJump = () => { haptic('tap'); go('routes', seg.date, String(seg.fromOrder)); };
    }
  }

  return (
    <div class={'minib' + (solari ? ' is-solari' : '')} role="region" aria-label="실시간 미니 전광판">
      <button type="button" class="minib-main" onClick={onJump} aria-label={(badge === '今' ? '지금 ' : '다음 ') + title + ', ' + sub + ', 자세히 보기'}>
        <i class="minib-dot" aria-hidden="true" />
        <span class={'minib-k ' + badgeCls}>{badge}</span>
        <b class="minib-n">{title}</b>
        {!cur && firstLine && <span class="minib-ln">{firstLine.line}</span>}
        <span class="minib-t num">{sub}</span>
      </button>
      <button type="button" class="minib-btn" onClick={() => { haptic('tap'); dockOpen.value = true; }} aria-label="포켓 역무원 열기" data-tip="포켓 역무원" data-tip-end>
        <Icon name="dock" />
      </button>
      <button type="button" class="minib-btn" onClick={() => { haptic('tap'); setMiniBoardHidden(true); }} aria-label="미니 전광판 숨기기" data-tip="미니 전광판 숨기기" data-tip-end>
        <Icon name="close" />
      </button>
    </div>
  );
}

/** 전 화면 퀵 독 시트: 포켓 역무원 */
export function PocketHub() {
  const v = view.value;
  const [askRide, setAskRide] = useState(null);
  const open = dockOpen.value;

  if (!v) return null;

  const nowDate = new Date(nowMs.value);
  const st = phase(v, nowDate);
  const now = tn.value;
  const { cur, next } = nowNext(v, now);
  const activeDate = v.dates.includes(now.date) ? now.date : v.dates[0];
  const spendTarget = cur || next || dayPoints(v, activeDate)[0] || v.points[0] || null;
  const navTarget = (next && next.lat != null && next.lng != null) ? next
    : (cur && cur.lat != null && cur.lng != null) ? cur
      : (dayPoints(v, activeDate).find(p => p.lat != null && p.lng != null) || null);
  const upcoming = open ? findUpcomingRide(v, now) : null;
  const hotels = open ? lodgings(v).filter(canShow) : [];
  const ps = open ? passport(v) : null;
  const range = open ? tripRange(v) : null;
  const can = canRecord();
  const etc = v.spend[etcKey(activeDate)];
  const skin = boardSkin.value;
  const miniOn = !miniBoardHidden.value;

  const close = () => { dockOpen.value = false; };

  let ctxText = '';
  if (open) {
    if (st === 'before' && range) {
      const c = splitSec((range.start - nowDate) / 1000);
      ctxText = '출발까지 D-' + c.d + ' · 첫 장소 ' + pname(v, range.first);
    } else if (st === 'after') {
      ctxText = '여행 완료 · 도장 ' + (ps ? ps.got + '/' + ps.slots.length : '') + ' 수집';
    } else if (cur) {
      ctxText = '지금 머무는 곳 · ' + pname(v, cur);
    } else if (next) {
      ctxText = '다음 이동 · ' + pname(v, next);
    }
  }

  return (
    <>
      {open && (
        <Sheet title="포켓 역무원" onClose={close}>
          {ctxText && <p class="dock-ctx">{ctxText}</p>}

          <div class="dock-grid" role="group" aria-label="빠른 도구">
            {canEdit() && (
              <button type="button" class="dock-tile is-spend is-wide" onClick={() => { haptic('tap'); close(); openDialog({ kind: 'spend', key: etcKey(activeDate) }); }}>
                <span class="dock-ic"><Icon name="bag" /></span>
                <b>편의점·간식 지출</b>
                <span>{dayLabel(activeDate)}{etc ? ' · 지금까지 ' + YEN(etc.amount) : ' · 금액만 넣으면 됨'}</span>
              </button>
            )}
            <button type="button" class="dock-tile is-spend" disabled={!can || !spendTarget}
              onClick={() => { haptic('tap'); close(); openDialog({ kind: 'spend', key: vk(spendTarget) }); }}>
              <span class="dock-ic"><Icon name="wallet" /></span>
              <b>장소 지출 입력</b>
              <span>{spendTarget ? pname(v, spendTarget) : '일정 없음'}</span>
            </button>

            <button type="button" class="dock-tile is-scan"
              onClick={() => { haptic('tap'); close(); ocrOpen.value = { mode: 'menu-v', targetKey: spendTarget ? vk(spendTarget) : null }; }}>
              <span class="dock-ic"><Icon name="scan" /></span>
              <b>메뉴판·가격 스캔</b>
              <span>일본어 세로 메뉴 해설·환산</span>
            </button>

            <button type="button" class="dock-tile is-compass"
              onClick={() => { haptic('tap'); close(); compassOpen.value = navTarget ? vk(navTarget) : 'auto'; }}>
              <span class="dock-ic"><Icon name="compass" /></span>
              <b>포켓 나침반 HUD</b>
              <span>{navTarget ? pname(v, navTarget) + ' 방향' : '실시간 화살표 안내'}</span>
            </button>

            <button type="button" class="dock-tile is-ask"
              onClick={() => {
                haptic('tap');
                close();
                if (upcoming) setAskRide(upcoming.ride);
                else go('routes');
              }}>
              <span class="dock-ic"><Icon name="taxi" /></span>
              <b>역무원 승차 카드</b>
              <span>{upcoming ? upcoming.ride.line : '경로 탭에서 보기'}</span>
            </button>

            {navTarget ? (
              <a class="dock-tile is-nav" href={navUrl(navTarget.lat, navTarget.lng, 'transit')} target="_blank" rel="noopener"
                onClick={() => { haptic('tap'); close(); }}>
                <span class="dock-ic"><Icon name="nav" /></span>
                <b>길찾기 바로가기</b>
                <span>{pname(v, navTarget)}</span>
              </a>
            ) : (
              <button type="button" class="dock-tile is-nav" onClick={() => { haptic('tap'); close(); go('routes'); }}>
                <span class="dock-ic"><Icon name="train" /></span>
                <b>경로·환승 지도</b>
                <span>노선·역 안내</span>
              </button>
            )}

            <button type="button" class="dock-tile is-wrap"
              onClick={() => { haptic('tap'); close(); wrappedOpen.value = true; }}>
              <span class="dock-ic"><Icon name="sparkle" /></span>
              <b>여행 결산 스토리</b>
              <span>{ps ? '도장 ' + ps.got + '/' + ps.slots.length + ' · 9:16 카드' : 'JAPAN 2026 Wrapped'}</span>
            </button>
          </div>

          {hotels.length > 0 && (
            <section class="dock-sec" aria-label="숙소 택시·역무원 보여주기">
              <h3 class="dock-h">숙소 택시·역무원 보여주기</h3>
              <div class="dock-hotels">
                {hotels.map(pl => (
                  <button type="button" key={pl.key} class="dock-hotel"
                    onClick={() => { haptic('tap'); close(); showPlace.value = pl.key; }}>
                    <Icon name="bed" />
                    <span class="dock-hotel-t">
                      <b>{pl.alias || pl.name}</b>
                      {pl.ja && <span lang="ja">{pl.ja}</span>}
                    </span>
                    <Icon name="right" />
                  </button>
                ))}
              </div>
            </section>
          )}

          <div class="dock-calc">
            <YenCalc rate={v.rate} defaultOpen />
          </div>

          <section class="dock-sec" aria-label="전광판·글자 크기·미니바 빠른 설정">
            <h3 class="dock-h">전광판 스타일</h3>
            <div class="chips" role="group" aria-label="전광판 스타일">
              {BOARD_SKINS.map(s => (
                <button type="button" key={s.id} class="chip" aria-pressed={skin === s.id}
                  onClick={() => { haptic('tap'); setBoardSkin(s.id); playSound('flap'); }}>
                  {s.label}
                </button>
              ))}
            </div>
            <h3 class="dock-h">글자 크기</h3>
            <div class="chips" role="group" aria-label="글자 크기">
              {FONT_SCALES.map(f => (
                <button type="button" key={f.id} class="chip" aria-pressed={fontScale.value === f.id}
                  onClick={() => { haptic('tap'); setFontScale(f.id); }}>
                  {f.label}
                </button>
              ))}
            </div>
            <label class="switch">
              <input type="checkbox" checked={citySync.value}
                onChange={e => { haptic('tap'); setCitySync(e.currentTarget.checked); }} />
              <span>도시 컬러 자동 싱크 (오늘·선택 날짜 도시 반영)</span>
            </label>
            <label class="switch">
              <input type="checkbox" checked={miniOn}
                onChange={e => { haptic('tap'); setMiniBoardHidden(!e.currentTarget.checked); }} />
              <span>여행 중 다른 탭 하단에 미니 전광판 띄우기</span>
            </label>
          </section>
        </Sheet>
      )}
      {askRide && <AskStationSheet ride={askRide} onClose={() => setAskRide(null)} />}
    </>
  );
}
