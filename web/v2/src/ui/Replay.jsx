// 하루 리플레이: 그날 일정대로 탈것·장소 아이콘이 움직이며 지나온 길을 그림. 도장 찍은 장소를 지나면 도장·사진 팝업이 뜸
//  약 45초에 하루(1배속). 2·4배속, 끌어서 넘기기, 일시정지, 3D 시네마틱 추적 카메라(기울기·방향 회전·명소 선회)
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { buildReplay, frameAt, trailUntil } from '../lib/replay.js';
import { boundsOf } from '../lib/route.js';
import { photoUrl, PHOTO_THUMB } from '../lib/geo.js';
import { hhmm, dayLabel, md } from '../lib/time.js';
import { vk, dayPoints, pname, placeOf, isVisited, arrivedAt, segRides } from '../lib/trip.js';
import { passport, slotKey, stampable } from '../lib/passport.js';
import { haptic } from '../lib/fx.js';
import { Icon } from './Icon.jsx';
import { ICONS } from './icons.js';
import { Stamp } from './Stamp.jsx';
import { SmoothImg } from './SmoothImg.jsx';

const SECS = 45;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// 도장 팝업이 떠 있는 시간: 1배속 1.45초, 빠르게 돌릴수록 짧게 (4배속에서 다음 팝업과 겹치지 않게)
const popHoldMs = speed => Math.max(450, Math.round(1450 / (speed || 1)));

function RpPop({ item, out }) {
  if (!item) return null;
  return (
    <div class={'rp-pop' + (out ? ' is-out' : '') + (item.rare ? ' is-gold' : '')}>
      {item.photo && (
        <SmoothImg class="rp-pop-photo" src={item.photo} loading="eager"
          onError={e => { e.currentTarget.style.display = 'none'; }} />
      )}
      {item.isStamp ? (
        <div class={'rp-pop-stamp' + (item.photo ? ' is-sm' : '')}>
          <Stamp name={item.name} type={item.type} sub={item.sub} seed={item.seed} rare={item.rare} city={item.city} />
        </div>
      ) : (
        <span class="rp-pop-badge" aria-hidden="true"><Icon name="check" /></span>
      )}
      <div class="rp-pop-t">
        <b>{item.name}</b>
        <span>{item.rare ? '★ ' + item.rare : item.time ? item.time + ' 도착' : '다녀옴'}</span>
      </div>
    </div>
  );
}

function buildPopMap(v, date) {
  const pass = passport(v);
  const rareBySlot = new Map(pass.slots.map(s => [s.key, s.rare || '']));
  const map = new Map();
  dayPoints(v, date).forEach(p => {
    if (p.lat == null || p.lng == null || !isVisited(v, p)) return;
    const pl = placeOf(v, p);
    const sk = slotKey(p);
    const rawPhoto = pl && pl.photos && pl.photos[0];
    map.set(p.order, {
      key: vk(p),
      ll: [p.lat, p.lng],
      name: pname(v, p),
      type: (pl && pl.type) || '기타',
      city: (pl && pl.city) || '',
      sub: md(p.date),
      seed: sk,
      rare: rareBySlot.get(sk) || '',
      isStamp: stampable(v, p),
      photo: rawPhoto ? photoUrl(rawPhoto, PHOTO_THUMB) : '',
      time: arrivedAt(v, p) || p.arrive || '',
    });
  });
  return map;
}

export function ReplayPanel({ map, ml, map3d, v, date, onClose }) {
  const R = useRef(null);
  const m3dRef = useRef(map3d);
  m3dRef.current = map3d;
  const st = useRef({
    u: 0, last: null, raf: 0, camZ: null, camP: 0, camB: 0, initCam: false, dt: 0,
    prevIdx: -1, lastIcon: '', lastColor: '',
    shownKey: '', curPop: null, popOutT: 0, popHideT: 0,
  }).current;
  const [playing, setPlaying] = useState(!reduced());
  const [speed, setSpeed] = useState(1);
  const [cinema, setCinema] = useState(!reduced());
  const [ui, setUi] = useState({ clock: '', label: '', sub: '', pct: 0, icon: 'pin', color: '#FF3B30' });
  const panel = useRef(null);
  const ref = useRef({ playing, speed, cinema });
  ref.current = { playing, speed, cinema };

  // 준비: 사건 목록, 지나온 길 층, 탈것 마커, 도장·사진 팝업 마커
  useEffect(() => {
    const r = buildReplay(v, date);
    R.current = r;
    if (!r.ev.length) return undefined;
    r.ev.forEach(e => {
      if (e.type === 'stay') { e.zoom = 16; return; }
      const b = boundsOf(e.coords);
      let z = 14;
      try { const cam = map.cameraForBounds(b, { padding: 80 }); if (cam && cam.zoom != null) z = cam.zoom; } catch (err) { /* 그대로 */ }
      e.zoom = Math.max(10, Math.min(16, z));
    });
    map.addSource('rp', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [] } } });
    map.addLayer({ id: 'rp-trail', type: 'line', source: 'rp', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FF3B30', 'line-width': 5, 'line-opacity': 0.9 } });

    const mover = document.createElement('div');
    mover.className = 'rp-mover';
    mover.setAttribute('aria-hidden', 'true');
    const moverIc = document.createElement('span');
    moverIc.className = 'rp-mover-ic';
    mover.appendChild(moverIc);

    const startLL = r.ev[0].type === 'stay' ? [r.ev[0].p.lng, r.ev[0].p.lat] : [r.ev[0].coords[0][1], r.ev[0].coords[0][0]];
    const marker = new ml.Marker({ element: mover, anchor: 'center' }).setLngLat(startLL).addTo(map);
    const popBox = document.createElement('div');
    popBox.className = 'rp-pop-wrap';
    const popMarker = new ml.Marker({ element: popBox, anchor: 'bottom', offset: [0, -24] }).setLngLat(startLL);

    r.marker = marker;
    r.mover = mover;
    r.moverIc = moverIc;
    r.popBox = popBox;
    r.popMarker = popMarker;
    r.popByOrder = buildPopMap(v, date);
    st.u = 0; st.camZ = null; st.camP = 0; st.camB = 0; st.initCam = false; st.last = null; st.prevIdx = -1; st.lastIcon = ''; st.lastColor = ''; st.shownKey = ''; st.curPop = null;
    draw(true);
    return () => {
      cancelAnimationFrame(st.raf);
      clearTimeout(st.popOutT);
      clearTimeout(st.popHideT);
      render(null, popBox);
      popMarker.remove();
      marker.remove();
      if (m3dRef.current) m3dRef.current.setVehicle(null);
      try { map.removeLayer('rp-trail'); map.removeSource('rp'); } catch (err) { /* 스타일이 바뀌었으면 이미 없음 */ }
      try { map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); } catch (err) { /* 무시 */ }
      try { map.easeTo({ pitch: 0, bearing: 0, duration: reduced() ? 0 : 420 }); } catch (err) { /* 무시 */ }
    };
  }, [date]);

  function clearPopTimers() {
    clearTimeout(st.popOutT); st.popOutT = 0;
    clearTimeout(st.popHideT); st.popHideT = 0;
  }

  function hidePopImmediate(r) {
    clearPopTimers();
    st.curPop = null;
    st.shownKey = '';
    if (r && r.popBox) render(null, r.popBox);
    if (r && r.popMarker) r.popMarker.remove();
  }

  function showPop(r, item) {
    clearPopTimers();
    st.curPop = item;
    st.shownKey = item.key;
    r.popMarker.setLngLat([item.ll[1], item.ll[0]]).addTo(map);
    render(<RpPop key={item.key} item={item} out={false} />, r.popBox);
  }

  function scheduleHidePop(r) {
    if (!st.curPop || st.popOutT) return;
    const target = st.curPop;
    st.popOutT = setTimeout(() => {
      st.popOutT = 0;
      if (st.curPop !== target) return;
      render(<RpPop key={target.key} item={target} out={true} />, r.popBox);
      st.popHideT = setTimeout(() => {
        st.popHideT = 0;
        if (st.curPop !== target) return;
        st.curPop = null;
        render(null, r.popBox);
        r.popMarker.remove();
      }, 200);
    }, popHoldMs(ref.current.speed));
  }

  // 재생 위치(st.u)에 맞춰 탈것·길·카메라·글자·팝업을 그림
  function draw(seek) {
    const r = R.current;
    if (!r || !r.ev.length) return;
    const f = frameAt(v, r, Math.min(st.u, r.total - 1e-6));
    r.marker.setLngLat([f.pos[1], f.pos[0]]);

    if (st.lastIcon !== f.icon || st.lastColor !== f.color) {
      st.lastIcon = f.icon;
      st.lastColor = f.color;
      r.mover.style.setProperty('--rp-c', f.color);
      r.moverIc.innerHTML = ICONS[f.icon] || ICONS.pin;
    }

    if (seek) {
      const hit = f.ev.type === 'stay' ? r.popByOrder.get(f.ev.p.order) : null;
      if (hit) showPop(r, hit);
      else hidePopImmediate(r);
    } else {
      const fromI = st.prevIdx < 0 ? 0 : Math.min(st.prevIdx, f.i);
      let hit = null;
      for (let k = fromI; k <= f.i; k++) {
        const ev = r.ev[k];
        if (ev && ev.type === 'stay' && r.popByOrder.has(ev.p.order)) hit = r.popByOrder.get(ev.p.order);
      }
      if (hit && hit.key !== st.shownKey) showPop(r, hit);
      else if (f.ev.type !== 'stay' && st.curPop) scheduleHidePop(r);
    }
    st.prevIdx = f.i;

    const src = map.getSource('rp');
    if (src) {
      if (seek || !r.trail) r.trail = trailUntil(v, r, st.u);
      else r.trail.push(f.pos);
      src.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r.trail.map(c => [c[1], c[0]]) } });
    }
    // 카메라: 지금 구간과 조금 뒤 구간 중 넓은 쪽 확대 단계를 부드럽게 따라감
    const cin = ref.current.cinema;
    const look = (r.total / SECS) * Math.max(1, ref.current.speed);
    let tz = 99;
    r.ev.forEach(x => { if (x.u0 < st.u + look && x.u0 + x.len > st.u) tz = Math.min(tz, x.zoom); });
    if (tz === 99) tz = map.getZoom();
    if (cin) tz = Math.min(16.6, tz + 0.4);
    if (st.camZ == null || seek) st.camZ = tz;
    else st.camZ += (tz - st.camZ) * (1 - Math.exp(-st.dt / 0.45));

    // 시네마틱 3D 추적: 기울기(54°~60°) + 진행 방향 자동 회전 + 명소 체류 시 천천히 선회
    const tp = cin ? (f.ev.type === 'stay' ? 60 : 54) : 0;
    let tb = null;
    if (!cin) {
      tb = 0;
    } else if (f.bearing != null) {
      tb = f.bearing;
    } else if (f.ev.type === 'stay' && !seek && ref.current.playing) {
      st.camB = (st.camB + st.dt * (f.ev.visited ? 18 : 10)) % 360;
    }
    if (seek || !st.initCam) {
      st.camP = tp;
      if (tb != null) st.camB = tb;
    } else {
      st.camP += (tp - st.camP) * (1 - Math.exp(-st.dt / 0.45));
      if (tb != null) {
        const diff = ((tb - st.camB + 540) % 360) - 180;
        st.camB = (st.camB + diff * (1 - Math.exp(-st.dt / 0.55)) + 360) % 360;
      }
    }
    st.initCam = true;

    const ph = panel.current ? panel.current.offsetHeight + 24 : 0;
    let center = [f.pos[1], f.pos[0]];
    if (!seek) {
      const c = map.getCenter(), k = 1 - Math.exp(-st.dt / 0.3);
      center = [c.lng + (center[0] - c.lng) * k, c.lat + (center[1] - c.lat) * k];
    }
    map.jumpTo({
      center,
      zoom: st.camZ,
      pitch: st.camP,
      bearing: st.camB,
      padding: { top: cin ? 56 : 0, left: 0, right: 0, bottom: ph },
    });
    // Three.js 3D 추적 탈것 동기화 (달리는 N700S 신칸센 · 노선색 전철 · 여객기)
    const m3d = m3dRef.current;
    if (m3d && cin) {
      m3d.setVehicle({
        lng: f.pos[1],
        lat: f.pos[0],
        bearing: f.bearing != null ? f.bearing : st.camB,
        icon: f.icon,
        color: f.color,
      });
      r.mover.style.opacity = '0.28';
    } else {
      if (m3d) m3d.setVehicle(null);
      r.mover.style.opacity = '1';
    }

    let sub = '';
    if (f.ev.type === 'stay') {
      sub = (f.ev.visited ? '★ 도장 명소 · ' : '체류 중 · ') + pname(v, f.ev.p);
    } else {
      const firstLine = f.ev.s ? (segRides(f.ev.s)[0]?.line || '') : '';
      sub = (firstLine ? firstLine + ' · ' : '') + f.label;
    }
    setUi({ clock: hhmm(Math.round(f.clock)), label: f.label, sub, pct: Math.round((st.u / r.total) * 1000), icon: f.icon, color: f.color });
  }

  // 일시정지 상태에서 3D 추적 스위치 전환 또는 Three.js 로드 완료 시 즉시 3D 열차 반영
  useEffect(() => {
    const r = R.current;
    if (!r || !r.ev.length) return;
    if (!ref.current.playing) draw(true);
  }, [cinema, map3d]);

  // 재생 루프
  useEffect(() => {
    const r = R.current;
    if (!playing || !r || !r.ev.length) return undefined;
    st.last = null;
    const frame = ts => {
      st.dt = st.last != null ? Math.min(0.1, (ts - st.last) / 1000) : 0;
      if (st.last != null) st.u += st.dt * (r.total / SECS) * ref.current.speed;
      st.last = ts;
      if (st.u >= r.total) {
        st.u = r.total;
        draw(false);
        setPlaying(false);
        const b = boundsOf(r.trail || []);
        if (b) map.fitBounds(b, { pitch: 0, bearing: 0, padding: { top: 60, left: 40, right: 60, bottom: (panel.current ? panel.current.offsetHeight : 0) + 40 }, duration: 800 });
        return;
      }
      draw(false);
      st.raf = requestAnimationFrame(frame);
    };
    st.raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(st.raf);
  }, [playing]);

  const r = R.current;
  if (r && !r.ev.length) {
    return (
      <section class="mapcard rp" ref={panel} aria-label="리플레이">
        <p>이날은 좌표·시각이 있는 일정이 없어서 리플레이를 못 함</p>
        <button type="button" class="btn btn-plate btn-sm" onClick={onClose}>닫기</button>
      </section>
    );
  }
  return (
    <>
      {cinema && ui.sub && (
        <div class="rp-sub" role="status" aria-live="off">
          <span class="rp-sub-dot" style={{ '--rp-c': ui.color }} aria-hidden="true"><Icon name={ui.icon} /></span>
          <span class="rp-sub-clock num">{ui.clock}</span>
          <span class="rp-sub-t">{ui.sub}</span>
        </div>
      )}
      <section class="mapcard rp" ref={panel} aria-label={dayLabel(date) + ' 리플레이'}>
        <div class="rp-top">
          <span class="rp-mode" style={{ '--rp-c': ui.color }} aria-hidden="true"><Icon name={ui.icon} /></span>
          <span class="rp-clock num" aria-live="off">{ui.clock}</span>
          <span class="rp-label">{ui.label}</span>
        </div>
        <input class="rp-range" type="range" min="0" max="1000" value={ui.pct} aria-label="재생 위치"
          onInput={e => { if (!r) return; st.u = (e.currentTarget.value / 1000) * r.total; st.dt = 0; draw(true); }} />
        <div class="rp-ctrl">
          <button type="button" class="btn btn-exit btn-sm" onClick={() => { haptic('tap'); if (r && st.u >= r.total) { st.u = 0; r.trail = null; st.prevIdx = -1; st.shownKey = ''; } setPlaying(p => !p); }}>
            <Icon name={playing ? 'pause' : 'play'} />{playing ? '멈춤' : '재생'}
          </button>
          <button type="button" class="btn btn-plate btn-sm" onClick={() => { haptic('tap'); setSpeed(s => (s === 1 ? 2 : s === 2 ? 4 : 1)); }} aria-label={'재생 속도 ' + speed + '배, 바꾸기'}>{speed}배속</button>
          <button type="button" class="btn btn-plate btn-sm rp-3d" aria-pressed={cinema} onClick={() => { haptic('tap'); setCinema(c => !c); }} aria-label={'3D 추적 카메라 ' + (cinema ? '끄기' : '켜기')}>
            <Icon name="cinema" />3D 추적
          </button>
          <button type="button" class="btn btn-quiet btn-sm" onClick={onClose}>리플레이 끝내기</button>
        </div>
      </section>
    </>
  );
}
