// 경로 중심 지도: 선택한 이동 구간 한 건을 크게 띄우고, 승차·환승·하차역 이름표 핀과 도보/노선 단계를 강조
import { useEffect, useRef, useState } from 'preact/hooks';
import { view } from '../data/store.js';
import { local } from '../data/cache.js';
import { darkTheme } from '../lib/theme.js';
import { dayLines, boundsOf } from '../lib/route.js';
import { layoutPinOffsets } from '../lib/routeView.js';
import { onColor } from '../lib/colors.js';
import { OFM, proxied, LOCALE, hasWebGL, BtnControl, applyMapBase, POI, readPoi } from './mapBase.js';
import { Icon } from './Icon.jsx';
import { ICONS } from './icons.js';

const POI_KEY = 'trip2-map-poi';
const EMPTY = { type: 'FeatureCollection', features: [] };

function ensureLegArrow(map) {
  if (map.hasImage('leg-arrow')) return;
  const n = 36, c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d');
  x.beginPath();
  x.moveTo(11, 8);
  x.lineTo(26, 18);
  x.lineTo(11, 28);
  x.lineTo(15, 18);
  x.closePath();
  x.strokeStyle = 'rgba(13, 18, 26, 0.72)';
  x.lineWidth = 5;
  x.lineJoin = 'round';
  x.lineCap = 'round';
  x.stroke();
  x.fillStyle = '#FFFFFF';
  x.fill();
  map.addImage('leg-arrow', x.getImageData(0, 0, n, n), { pixelRatio: 2 });
}

function addRouteLayers(map, dark) {
  map.addSource('bg-day', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'bg-day-line', type: 'line', source: 'bg-day',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-opacity': 0.14 },
  });

  map.addSource('leg', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'leg-casing', type: 'line', source: 'leg',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': dark ? '#0D121A' : '#FFFFFF', 'line-width': 11, 'line-opacity': 0.94 },
  });
  map.addLayer({
    id: 'leg-solid', type: 'line', source: 'leg', filter: ['==', ['get', 'dash'], 0],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 6.5, 'line-opacity': 1 },
  });
  map.addLayer({
    id: 'leg-dash', type: 'line', source: 'leg', filter: ['==', ['get', 'dash'], 1],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 4.5, 'line-dasharray': [1.4, 1.4], 'line-opacity': 1 },
  });
  ensureLegArrow(map);
  map.addLayer({
    id: 'leg-arrow', type: 'symbol', source: 'leg',
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 72,
      'icon-image': 'leg-arrow',
      'icon-size': ['case', ['==', ['get', 'dash'], 1], 0.72, 0.92],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'icon-keep-upright': false,
      'icon-rotation-alignment': 'map',
    },
    paint: { 'icon-opacity': 0.94 },
  });
  applyMapBase(map, dark);
}

function paintFocus(map, stepId) {
  const by = (on, off, base) => (!stepId ? base : ['case', ['==', ['get', 'stepId'], stepId], on, off]);
  const set = (id, k, v) => { try { map.setPaintProperty(id, k, v); } catch (e) { /* 층 없음 */ } };
  set('leg-casing', 'line-opacity', by(0.96, 0.35, 0.94));
  set('leg-casing', 'line-width', by(13, 9, 11));
  set('leg-solid', 'line-opacity', by(1, 0.28, 1));
  set('leg-solid', 'line-width', by(8, 5, 6.5));
  set('leg-dash', 'line-opacity', by(1, 0.28, 1));
  set('leg-dash', 'line-width', by(6, 3.5, 4.5));
  set('leg-arrow', 'icon-opacity', by(1, 0.22, 0.94));
}

export function RouteMap({ date, leg, detail, focusRow, onSelectFocus, active, snap = 'wide', occludedBottom = 0 }) {
  const v = view.value;
  const isDark = darkTheme.value;
  const box = useRef(null);
  const S = useRef({
    map: null, ml: null, ctl: null, markers: [], plane: null,
    coords: [], occ: 0, snap: 'wide', needFit: false, fitId: '', focusKey: '', relayoutRaf: 0,
  }).current;
  S.occ = occludedBottom || 0;
  S.snap = snap;

  const [phase, setPhase] = useState('loading');
  const [gen, setGen] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [is3d, set3d] = useState(false);
  const [menu, setMenu] = useState(false);
  const [poi, setPoi] = useState(readPoi);

  const ctlW = () => {
    const el = S.map && S.map.getContainer().querySelector('.maplibregl-ctrl-top-right');
    return el ? el.offsetWidth : 0;
  };

  const relayoutPins = () => {
    if (!S.map || !S.markers.length || !box.current) return;
    const width = box.current.clientWidth, height = box.current.clientHeight;
    if (!width || !height) return;
    const fk = S.focusKey;
    const items = S.markers.map(x => {
      if (!x.w) { x.w = x.btn.offsetWidth || 130; x.h = x.btn.offsetHeight || 26; }
      const p = S.map.project([x.ll[1], x.ll[0]]);
      const isFoc = !!fk && x.focusIds.includes(fk);
      const pri = isFoc ? 0 : x.kind === 'transfer' ? 1 : x.kind === 'board' ? 2 : x.kind === 'alight' ? 3 : 4;
      return { id: x.id, x: p.x, y: p.y, w: x.w, h: x.h, priority: pri };
    });
    const off = layoutPinOffsets(items, {
      width,
      height,
      padTop: 12,
      padRight: Math.max(56, ctlW() + 12),
      padBottom: S.occ + 12,
      padLeft: 12,
    });
    S.markers.forEach(x => {
      const o = off[x.id];
      if (!o) return;
      x.btn.style.setProperty('--ox', o.dx + 'px');
      x.btn.style.setProperty('--oy', o.dy + 'px');
      x.lineEl.setAttribute('x2', String(o.dx));
      x.lineEl.setAttribute('y2', String(o.dy));
    });
  };

  const scheduleRelayout = () => {
    cancelAnimationFrame(S.relayoutRaf);
    S.relayoutRaf = requestAnimationFrame(relayoutPins);
  };

  const fitCoordsNow = (coords, animate, maxZoom = 15.8) => {
    const b = boundsOf(coords);
    if (!b || !S.map) return;
    const padTop = S.snap === 'half' ? 44 : 56;
    S.map.fitBounds(b, {
      padding: { top: padTop, right: Math.max(68, ctlW() + 24), bottom: S.occ + 36, left: 44 },
      maxZoom,
      duration: animate ? 450 : 0,
    });
  };

  const focusOn = (row, animate) => {
    if (!S.map) return;
    if (row && row.focusLL) {
      S.map.easeTo({
        center: [row.focusLL[1], row.focusLL[0]],
        zoom: 16.2,
        offset: [0, -Math.round(S.occ / 2)],
        duration: animate ? 450 : 0,
      });
      return;
    }
    if (row && row.focusCoords && row.focusCoords.length >= 2) {
      fitCoordsNow(row.focusCoords, animate, 16.2);
      return;
    }
    fitCoordsNow(S.coords, animate, 15.8);
  };

  useEffect(() => {
    let dead = false, map = null, timer = 0;
    setPhase('loading');
    if (!hasWebGL()) { setPhase('nogl'); return undefined; }
    import('./maplibre.js').then(m => {
      if (dead) return;
      const ml = m.default;
      S.dark = darkTheme.peek();
      let ready = false, swapped = false;
      map = new ml.Map({
        container: box.current,
        style: proxied(OFM + 'styles/' + (S.dark ? 'dark' : 'liberty')),
        center: [135.5, 34.69], zoom: 11, maxPitch: 60,
        attributionControl: false,
        locale: LOCALE,
        transformRequest: url => (url.indexOf(OFM) === 0 ? { url: proxied(url) } : undefined),
      });
      map.addControl(new ml.AttributionControl({ compact: true }), 'top-left');
      const giveUp = () => { if (!ready && !dead) setPhase('error'); };
      map.on('error', () => {
        if (ready) return;
        if (S.dark && !swapped) { swapped = true; S.dark = false; map.setStyle(proxied(OFM + 'styles/liberty')); return; }
        clearTimeout(timer);
        timer = setTimeout(giveUp, 4000);
      });
      timer = setTimeout(giveUp, 15000);
      map.on('style.load', () => {
        if (dead) return;
        ready = true;
        clearTimeout(timer);
        addRouteLayers(map, S.dark);
        setPhase('ready');
        setGen(g => g + 1);
      });
      map.addControl(new ml.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
      map.addControl(new ml.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), 'top-right');
      const ctl = new BtnControl([
        { id: 'fit', icon: 'fit', short: '구간', label: '선택한 경로 구간 전체 보기', fn: () => { if (onSelectFocus) onSelectFocus(null); fitCoordsNow(S.coords, true, 15.8); } },
        { id: '3d', icon: 'cube', short: '3D', label: '기울여서 3D 건물 보기', fn: () => set3d(x => !x) },
        { id: 'poi', icon: 'layers', short: '출구', label: '역 출구·화장실·편의점 표시', fn: () => setMenu(x => !x) },
      ]);
      map.addControl(ctl, 'top-right');
      map.on('pitchend', () => { if (S.map) set3d(S.map.getPitch() > 5); });
      map.on('click', () => { if (onSelectFocus) onSelectFocus(null); });
      map.on('zoom', scheduleRelayout);
      map.on('moveend', scheduleRelayout);
      map.on('resize', scheduleRelayout);
      S.ctl = ctl;
      S.map = map;
      S.ml = ml;
    }).catch(() => { if (!dead) setPhase('error'); });
    return () => {
      dead = true;
      clearTimeout(timer);
      cancelAnimationFrame(S.relayoutRaf);
      S.markers.forEach(x => x.marker.remove());
      S.markers = [];
      if (S.plane) { S.plane.remove(); S.plane = null; }
      S.map = null;
      S.fitId = '';
      if (map) map.remove();
    };
  }, [attempt]);

  // 밝게·어둡게가 바뀌면 스타일만 바꿈. style.load 때 선 층을 다시 붙이고 gen이 올라 선·핀을 다시 그림
  useEffect(() => {
    if (!S.map || S.dark === isDark) return;
    S.dark = isDark;
    S.map.setStyle(proxied(OFM + 'styles/' + (isDark ? 'dark' : 'liberty')));
  }, [isDark]);

  // 배경 하루 선 + 선택한 구간 선·역 핀 갱신
  const legKey = date + '|' + (leg ? leg.id : '') + '|' + (v && v._v ? v._v : '');
  useEffect(() => {
    const map = S.map;
    if (phase !== 'ready' || !map || !map.getSource('leg')) return;
    if (v && date && map.getSource('bg-day')) {
      const bg = dayLines(v, date, null, { incoming: false });
      map.getSource('bg-day').setData({ type: 'FeatureCollection', features: bg.features });
    }
    const feats = detail ? detail.features : [];
    map.getSource('leg').setData({ type: 'FeatureCollection', features: feats });

    S.markers.forEach(x => x.marker.remove());
    S.markers = [];
    if (S.plane) { S.plane.remove(); S.plane = null; }

    if (detail && detail.planeLL) {
      const pe = document.createElement('span');
      pe.className = 'pin-plane';
      pe.setAttribute('aria-hidden', 'true');
      pe.innerHTML = ICONS.plane;
      S.plane = new S.ml.Marker({ element: pe }).setLngLat([detail.planeLL[1], detail.planeLL[0]]).addTo(map);
    }

    if (detail && detail.markers) {
      S.markers = detail.markers.map(m => {
        const wrap = document.createElement('div');
        wrap.className = 'stpin-wrap is-' + m.kind;

        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'stpin-stem');
        svg.setAttribute('viewBox', '-220 -160 440 320');
        svg.setAttribute('aria-hidden', 'true');
        const lineEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        lineEl.setAttribute('x1', '0');
        lineEl.setAttribute('y1', '0');
        lineEl.setAttribute('x2', '0');
        lineEl.setAttribute('y2', '-24');
        svg.appendChild(lineEl);
        wrap.appendChild(svg);

        const dot = document.createElement('span');
        dot.className = 'stpin-dot';
        dot.style.setProperty('--mc', m.color);
        dot.setAttribute('aria-hidden', 'true');
        wrap.appendChild(dot);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'stpin is-' + m.kind;
        btn.setAttribute('aria-label', m.badge + ' ' + m.name + (m.line ? ' · ' + m.line : ''));

        const b = document.createElement('span');
        b.className = 'stpin-b';
        b.style.setProperty('--mc', m.color);
        b.style.setProperty('--mt', onColor(m.color));
        b.textContent = m.badge;
        btn.appendChild(b);

        const n = document.createElement('span');
        n.className = 'stpin-n';
        n.textContent = m.name;
        btn.appendChild(n);

        if (m.line && m.kind !== 'alight') {
          const l = document.createElement('span');
          l.className = 'stpin-l';
          l.style.setProperty('--mc', m.color);
          l.style.setProperty('--mt', onColor(m.color));
          l.textContent = m.line;
          btn.appendChild(l);
        }

        btn.addEventListener('click', e => {
          e.stopPropagation();
          if (m.focusId && onSelectFocus) onSelectFocus(m.focusId);
          else if (S.map) S.map.easeTo({ center: [m.ll[1], m.ll[0]], zoom: 16.2, offset: [0, -Math.round(S.occ / 2)], duration: 400 });
        });
        wrap.appendChild(btn);

        const marker = new S.ml.Marker({ element: wrap, anchor: 'center' }).setLngLat([m.ll[1], m.ll[0]]).addTo(map);
        return {
          id: m.id,
          ll: m.ll,
          kind: m.kind,
          focusId: m.focusId,
          focusIds: m.focusIds && m.focusIds.length ? m.focusIds : (m.focusId ? [m.focusId] : []),
          wrap,
          btn,
          lineEl,
          marker,
          w: 0,
          h: 0,
        };
      });
    }

    S.coords = detail ? detail.allCoords : [];
    if (S.fitId !== legKey) {
      S.needFit = true;
      S.fitId = legKey;
    }
    scheduleRelayout();
  }, [phase, gen, legKey]);

  // 활성화되거나 구간이 바뀔 때 카메라 맞춤
  useEffect(() => {
    if (phase !== 'ready' || !active || !S.map) return undefined;
    const id = requestAnimationFrame(() => {
      if (!S.map) return;
      S.map.resize();
      if (S.needFit) {
        S.needFit = false;
        focusOn(focusRow, false);
      }
      scheduleRelayout();
    });
    return () => cancelAnimationFrame(id);
  }, [phase, active, legKey]);

  // 단계·역 포커스 변경 시 선 강조 + 해당 역/단계로 줌
  const focusKey = focusRow ? focusRow.focusId : '';
  S.focusKey = focusKey;
  useEffect(() => {
    if (phase !== 'ready' || !S.map) return;
    paintFocus(S.map, focusRow && focusRow.stepId ? focusRow.stepId : null);
    S.markers.forEach(m => {
      const on = !!focusKey && m.focusIds.includes(focusKey);
      m.wrap.classList.toggle('is-focused', on);
      m.btn.classList.toggle('is-focused', on);
    });
    if (active && !S.needFit) focusOn(focusRow, true);
    scheduleRelayout();
  }, [phase, gen, focusKey]);

  // 반반 <-> 지도 크게 전환 시 보이는 영역 재조정
  useEffect(() => {
    if (phase !== 'ready' || !active || !S.map || S.needFit) return undefined;
    const t = setTimeout(() => {
      if (!S.map) return;
      S.map.resize();
      focusOn(focusRow, true);
      scheduleRelayout();
    }, 200);
    return () => clearTimeout(t);
  }, [snap]);

  useEffect(() => {
    if (phase !== 'ready' || !S.map) return;
    const on = S.map.getPitch() > 5;
    if (on !== is3d) S.map.easeTo({ pitch: is3d ? 58 : 0, bearing: is3d ? -18 : 0, duration: 900 });
  }, [is3d, phase, gen]);

  useEffect(() => {
    local.set(POI_KEY, JSON.stringify(poi));
    if (phase !== 'ready' || !S.map) return;
    POI.forEach(o => { try { S.map.setLayoutProperty('trip-poi-' + o.id, 'visibility', poi[o.id] ? 'visible' : 'none'); } catch (e) { /* 층 없음 */ } });
  }, [poi, phase, gen]);

  useEffect(() => {
    if (!S.ctl) return;
    S.ctl.set('3d', is3d);
    S.ctl.set('poi', menu || POI.some(o => poi[o.id] && o.id !== 'exit'));
  }, [is3d, menu, poi, phase]);

  return (
    <div class="map">
      <div class="mapbox" ref={box} />
      {phase !== 'ready' && (
        <div class="map-state" role={phase === 'loading' ? 'status' : 'alert'}>
          {phase === 'loading' && <p>지도 받는 중</p>}
          {phase === 'error' && (
            <>
              <h2>지도를 못 불러옴</h2>
              <p>지도 서버에 연결이 안 됨. 아래 안내에서 역·노선 순서를 그대로 볼 수 있음</p>
              <button type="button" class="btn btn-exit" onClick={() => setAttempt(a => a + 1)}><Icon name="reload" />지도 다시 불러오기</button>
            </>
          )}
          {phase === 'nogl' && (
            <>
              <h2>이 브라우저에서는 지도를 못 그림</h2>
              <p>그래픽 가속(WebGL)이 꺼져 있음. 아래 안내에서 역·노선 순서를 그대로 볼 수 있음</p>
            </>
          )}
        </div>
      )}
      {phase === 'ready' && focusRow && (
        <button type="button" class="rmap-reset" onClick={() => { if (onSelectFocus) onSelectFocus(null); fitCoordsNow(S.coords, true, 15.8); }}>
          <Icon name="fit" />구간 전체 보기
        </button>
      )}
      {phase === 'ready' && menu && (
        <div class="mapmenu" role="group" aria-label="시설 표시">
          <p class="mapmenu-h">시설 표시 <span>(크게 확대하면 보임)</span></p>
          {POI.map(o => (
            <label key={o.id} class="switch">
              <input type="checkbox" role="switch" checked={poi[o.id]} onChange={e => setPoi(Object.assign({}, poi, { [o.id]: e.currentTarget.checked }))} />
              <span><i class="mapmenu-ic" style={{ background: o.bg }} aria-hidden="true">{o.txt}</i>{o.label}</span>
            </label>
          ))}
          <button type="button" class="btn btn-plate btn-sm" onClick={() => setMenu(false)}>닫기</button>
        </div>
      )}
    </div>
  );
}
