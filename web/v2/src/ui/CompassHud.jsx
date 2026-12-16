// 포켓 나침반 HUD: 현재 GPS 위치 + 자이로 나침반으로 다음 목적지 방향·거리를 실시간 화살표로 안내
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { view, tn, compassOpen, showPlace } from '../data/store.js';
import { pos, geoState, startGeo } from '../data/location.js';
import { dayPoints, nowNext, pname, placeOf, vk } from '../lib/trip.js';
import { canShow } from '../lib/extras.js';
import { haversine, bearing, compass, fmtDist, walkMin, navUrl } from '../lib/geo.js';
import { heading, sensorState, sensorNeedsPrompt, enableSensors, acquireSensors, relativeBearing, directionCue } from '../lib/sensors.js';
import { haptic } from '../lib/fx.js';
import { Sheet } from './Sheet.jsx';
import { Icon } from './Icon.jsx';

export function CompassHud() {
  const req = compassOpen.value;
  const v = view.value;
  const now = tn.value;
  const myPos = pos.value;
  const gState = geoState.value;
  const devHead = heading.value;
  const sState = sensorState.value;
  const [pickedKey, setPickedKey] = useState(null);
  const alignedRef = useRef(false);

  // 시트가 열릴 때만 GPS + 방향 센서 구독
  useEffect(() => {
    if (!req) return undefined;
    setPickedKey(req === 'auto' ? null : req);
    if (geoState.value === 'off') startGeo();
    return acquireSensors();
  }, [req]);

  const candidates = useMemo(() => {
    if (!v || !req) return [];
    const activeDate = v.dates.includes(now.date) ? now.date : v.dates[0];
    const todayGeo = dayPoints(v, activeDate).filter(p => p.lat != null && p.lng != null);
    if (todayGeo.length) return todayGeo;
    return v.points.filter(p => p.lat != null && p.lng != null).slice(0, 12);
  }, [v, req, now.date]);

  const defaultTarget = useMemo(() => {
    if (!v || !req) return null;
    const { cur, next } = nowNext(v, now);
    if (next && next.lat != null && next.lng != null) return next;
    if (cur && cur.lat != null && cur.lng != null) return cur;
    return candidates[0] || null;
  }, [v, req, now.date, now.min, candidates]);

  const target = useMemo(() => {
    if (!v || !req) return null;
    if (pickedKey) {
      const hit = v.points.find(p => vk(p) === pickedKey && p.lat != null && p.lng != null);
      if (hit) return hit;
    }
    return defaultTarget;
  }, [v, req, pickedKey, defaultTarget]);

  const metrics = useMemo(() => {
    if (!myPos || !target) return null;
    const from = [myPos.lat, myPos.lng];
    const to = [target.lat, target.lng];
    const dist = haversine(from, to);
    const brg = bearing(from, to);
    const rel = devHead != null ? relativeBearing(brg, devHead) : null;
    return {
      dist,
      walk: walkMin(dist),
      brg,
      comp: compass(brg),
      rel,
      cue: rel != null ? directionCue(rel) : compass(brg) + '쪽 방향',
      aligned: rel != null && Math.abs(rel) <= 18,
    };
  }, [myPos, target, devHead]);

  // 정면 방향(±18°)에 딱 맞출 때 1회 햅틱 락온
  useEffect(() => {
    const ok = !!(metrics && metrics.aligned);
    if (ok && !alignedRef.current) haptic('tap');
    alignedRef.current = ok;
  }, [metrics && metrics.aligned]);

  if (!req || !v) return null;

  const close = () => { compassOpen.value = null; };
  const pl = target ? placeOf(v, target) : null;
  const needSensorPerm = sensorNeedsPrompt();
  const liveCompass = devHead != null;
  const arrowDeg = metrics ? (metrics.rel != null ? metrics.rel : metrics.brg) : 0;
  const dialDeg = liveCompass ? -devHead : 0;
  const ticks = Array.from({ length: 24 }, (_, i) => i * 15);

  return (
    <Sheet title="포켓 나침반 HUD" onClose={close}>
      <div class="cmphud">
        {/* 목적지 선택 칩 */}
        {candidates.length > 1 && (
          <div class="chips cmphud-chips" role="group" aria-label="안내할 목적지 선택">
            {candidates.map(p => {
              const k = vk(p);
              const on = target && vk(target) === k;
              return (
                <button type="button" key={k} class="chip" aria-pressed={on}
                  onClick={() => { haptic('tap'); setPickedKey(k); }}>
                  {pname(v, p)}
                </button>
              );
            })}
          </div>
        )}

        {/* 센서/GPS 권한 요청 배너 */}
        {(needSensorPerm || gState === 'off' || gState === 'denied') && (
          <div class="cmphud-perm">
            {needSensorPerm && (
              <button type="button" class="btn btn-exit btn-sm" onClick={async () => { haptic('tap'); await enableSensors(); }}>
                <Icon name="compass" />실시간 나침반 켜기
              </button>
            )}
            {gState === 'off' && (
              <button type="button" class="btn btn-plate btn-sm" onClick={() => { haptic('tap'); startGeo(); }}>
                <Icon name="nav" />GPS 위치 켜기
              </button>
            )}
            {gState === 'denied' && <span class="cmphud-warn">브라우저 위치 권한이 꺼져 있어 거리를 계산할 수 없음</span>}
          </div>
        )}

        {/* 메인 나침반 계기판 */}
        <div class={'cmphud-dial' + (metrics && metrics.aligned ? ' is-aligned' : '')} aria-label="방향 나침반">
          <svg class="cmphud-svg" viewBox="0 0 240 240" aria-hidden="true">
            {/* 회전하는 방위 눈금 링 */}
            <g transform={'rotate(' + dialDeg.toFixed(1) + ' 120 120)'} class="cmphud-ring">
              <circle cx="120" cy="120" r="106" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".24" />
              <circle cx="120" cy="120" r="78" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="3 5" opacity=".2" />
              {ticks.map(deg => {
                const major = deg % 90 === 0;
                const r1 = major ? 93 : 99;
                const rad = (deg - 90) * Math.PI / 180;
                return (
                  <line key={deg}
                    x1={120 + Math.cos(rad) * r1} y1={120 + Math.sin(rad) * r1}
                    x2={120 + Math.cos(rad) * 106} y2={120 + Math.sin(rad) * 106}
                    stroke={deg === 0 ? '#FF5A4E' : 'currentColor'}
                    stroke-width={major ? 2.5 : 1.2}
                    opacity={deg === 0 ? 1 : major ? 0.8 : 0.35} />
                );
              })}
              <text x="120" y="34" text-anchor="middle" class="cmphud-card is-n">N</text>
              <text x="208" y="125" text-anchor="middle" class="cmphud-card">E</text>
              <text x="120" y="214" text-anchor="middle" class="cmphud-card">S</text>
              <text x="32" y="125" text-anchor="middle" class="cmphud-card">W</text>
            </g>

            {/* 정면 조준선 */}
            <path d="M115 4 L125 4 L120 14 Z" fill="var(--exit)" opacity={liveCompass ? 0.95 : 0.3} />

            {/* 목적지 방향 화살표 */}
            <g transform={'rotate(' + arrowDeg.toFixed(1) + ' 120 120)'} class="cmphud-arrow">
              <path d="M120 42 L144 126 L120 110 L96 126 Z" fill="var(--cmp-accent)" />
              <circle cx="120" cy="120" r="8" fill="#111620" stroke="var(--cmp-accent)" stroke-width="3" />
            </g>
          </svg>
          <span class="cmphud-cue">{metrics ? metrics.cue : 'GPS 수신 대기 중'}</span>
        </div>

        {/* 거리 · 도보 시간 · 목적지 */}
        {target ? (
          <div class="cmphud-info">
            <p class="cmphud-dest">
              <b>{pname(v, target)}</b>
              {pl && pl.ja && <span lang="ja">{pl.ja}</span>}
            </p>
            <div class="cmphud-stats">
              <div>
                <span>직선 거리</span>
                <b class="num">{metrics ? fmtDist(metrics.dist) : '–'}</b>
              </div>
              <div>
                <span>도보 예상</span>
                <b class="num">{metrics ? (metrics.dist > 50000 ? '원거리' : '약 ' + metrics.walk + '분') : '–'}</b>
              </div>
              <div>
                <span>방위</span>
                <b class="num">{metrics ? Math.round(metrics.brg) + '° ' + metrics.comp : '–'}</b>
              </div>
            </div>
            <p class="cmphud-meta">
              {liveCompass ? '실시간 나침반 연동 중' : sState === 'none' ? '나침반 센서 없음 · 위쪽이 북쪽 기준' : '나침반 대기 · 위쪽이 북쪽 기준'}
              {myPos && myPos.acc ? ' · GPS 오차 ±' + Math.round(myPos.acc) + 'm' : ''}
            </p>
            <div class="stop-btns">
              <a class="btn btn-exit btn-sm" href={navUrl(target.lat, target.lng, 'walking')} target="_blank" rel="noopener">
                <Icon name="nav" />도보 길찾기
              </a>
              {canShow(pl) && (
                <button type="button" class="btn btn-plate btn-sm" onClick={() => { haptic('tap'); close(); showPlace.value = pl.key; }}>
                  <Icon name="taxi" />일본어 카드
                </button>
              )}
            </div>
          </div>
        ) : (
          <p class="sheet-lead">좌표가 등록된 일정 장소가 없음</p>
        )}
      </div>
    </Sheet>
  );
}
