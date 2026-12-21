// 지도: 하루치 경로와 번호 핀. 지도 라이브러리(MapLibre)는 지도를 처음 열 때만 받음
//  선 색 = 노선 색(타임라인 선과 같음), 핀 번호 = 그날 순서. 핀을 누르면 아래 카드(좁은 화면)나 타임라인(넓은 화면)에 그 장소
import { useEffect, useRef, useState } from 'preact/hooks';
import { view, tn, picked, pick, setPlanView, go } from '../data/store.js';
import { darkTheme } from '../lib/theme.js';
import { dayLines, pinGroups, pinState, boundsOf, fitCoords, assignLanes, innerLines, MODE_HEX } from '../lib/route.js';
import { stopStates, dayPoints, pname, placeOf, vk, dayCity, exitsElsewhere, exitPoint, passText } from '../lib/trip.js';
import { navUrl } from '../lib/geo.js';
import { fmtHM } from '../lib/time.js';
import { Icon } from './Icon.jsx';
import { ICONS } from './icons.js';
import { OFM, proxied, LOCALE, hasWebGL, BtnControl, POI, readPoi, savePoi, applyMapBase } from './mapBase.js';
import { landmarksForPoints } from '../lib/landmarks.js';
import { liteOn, slowNet } from '../lib/power.js';
import { ReplayPanel } from './Replay.jsx';

// 경로 선 모양 (GL 식)
const FADE = ['case', ['==', ['get', 'past'], 1], 0.4, 0.95];               // 지난 구간은 흐리게
const INNER_FADE = ['case', ['==', ['get', 'past'], 1], 0.15, 0.32];        // 관통 띠
// 모든 선을 진행 방향 왼쪽으로 비킴: 왕복은 저절로 두 줄, 같은 방향 겹침은 차선(lane)마다 한 칸 더
const OFFSET = ['*', -1, ['+', 4, ['*', 6, ['coalesce', ['get', 'lane'], 0]]]];
const EMPTY = { type: 'FeatureCollection', features: [] };

/**
 * 고른 장소(순서 o)로 들어오고 나가는 구간만 진하게·위로, 나머지는 흐리게. o가 null이면 원래대로
 *  관통하는 장소면 그 안의 띠도 진하게
 */
function legPaint(map, o) {
  const hit = ['any', ['==', ['get', 'a'], o == null ? -9 : o], ['==', ['get', 'b'], o == null ? -9 : o]];
  const by = (on, off, base) => (o == null ? base : ['case', hit, on, off]);
  const paint = (id, k, val) => { try { map.setPaintProperty(id, k, val); } catch (e) { /* 층 없음 */ } };
  paint('trip-casing', 'line-opacity', by(0.95, 0.3, 0.9));
  paint('trip-casing', 'line-width', by(11, 8, 9));
  paint('trip-line', 'line-opacity', by(1, 0.22, FADE));
  paint('trip-line', 'line-width', by(7, 4, 5));
  paint('trip-dash', 'line-opacity', by(1, 0.22, FADE));
  paint('trip-dash', 'line-width', by(5, 3, 4));
  paint('trip-inner-band', 'line-opacity', by(0.5, 0.12, INNER_FADE));
  ['trip-casing', 'trip-line', 'trip-dash'].forEach(id => {
    try { map.setLayoutProperty(id, 'line-sort-key', o == null ? 0 : ['case', hit, 1, 0]); } catch (e) { /* 층 없음 */ }
  });
}

/** 스타일이 실릴 때마다: 지명 언어를 맞추고 경로 층을 얹음 */
function decorate(map, dark) {
  // 관통하는 장소 안 길: 도시색 반투명 띠 + 도보 점선. 이동 선보다 아래
  map.addSource('trip-inner', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'trip-inner-band', type: 'line', source: 'trip-inner', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 8, 15, 18], 'line-opacity': INNER_FADE } });
  map.addLayer({ id: 'trip-inner-walk', type: 'line', source: 'trip-inner', layout: { 'line-join': 'round' },
    paint: { 'line-color': MODE_HEX.walk, 'line-width': 3, 'line-dasharray': [1.4, 1.4], 'line-opacity': FADE } });
  map.addSource('trip', { type: 'geojson', data: EMPTY });
  // 테두리를 먼저 깔아서 지도 위에서 선이 묻히지 않게
  map.addLayer({ id: 'trip-casing', type: 'line', source: 'trip', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': dark ? '#0D121A' : '#FFFFFF', 'line-width': 9, 'line-opacity': 0.9, 'line-offset': OFFSET } });
  map.addLayer({ id: 'trip-line', type: 'line', source: 'trip', filter: ['==', ['get', 'dash'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-opacity': FADE, 'line-offset': OFFSET } });
  map.addLayer({ id: 'trip-dash', type: 'line', source: 'trip', filter: ['==', ['get', 'dash'], 1], layout: { 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-dasharray': [1.4, 1.4], 'line-opacity': FADE, 'line-offset': OFFSET } });
  applyMapBase(map, dark);
}

/**
 * @param date 날짜
 * @param active 지금 화면에 보이는지 (좁은 화면에서 목록 전체 보기일 땐 false)
 * @param snap 'wide' | 'map' | 'half' | 'list'
 * @param occludedBottom 하단 시트·도킹 바가 지도를 가리는 높이(px)
 */
export function MapView({ date, active, snap = 'wide', occludedBottom = 0 }) {
  const v = view.value;
  const now = tn.value;
  const pk = picked.value;
  const isDark = darkTheme.value;
  const box = useRef(null);
  const card = useRef(null);
  const S = useRef({ map: null, ml: null, three: null, threeLoading: false, markers: new Map(), planes: [], ends: [], coords: [], sig: '', fitFor: null, needFit: false, eased: null, occ: 0, snap: 'wide' }).current;
  S.occ = occludedBottom || 0;
  S.snap = snap;
  const [phase, setPhase] = useState('loading');   // loading | ready | error | nogl
  const [gen, setGen] = useState(0);               // 스타일이 (다시) 실릴 때마다 +1 → 선·핀을 다시 그림
  const [attempt, setAttempt] = useState(0);       // "다시 불러오기"
  const [all, setAll] = useState(false);           // 여행 전체 날짜 한꺼번에
  const [is3d, set3d] = useState(false);           // 기울여서 3D 건물·랜드마크 보기
  const [menu, setMenu] = useState(false);         // 시설 표시 고르기
  const [poi, setPoi] = useState(readPoi);
  const [rp, setRp] = useState(false);             // 하루 리플레이
  const [threeCtrl, setThreeCtrl] = useState(null);

  const pts = dayPoints(v, date).filter(p => p.lat != null && p.lng != null);
  const fitKey = all ? '*' : date;
  const states = stopStates(v, date, now);
  const groups = pinGroups(v, date);
  const pkKey = pk && pk.key.indexOf(date + '#') === 0 && pts.some(p => vk(p) === pk.key) ? pk.key : null;
  // 고른 곳이 없으면 지금 있는 곳 → 다음 갈 곳 → 첫 장소를 카드에 보여줌
  const def = pts.find(p => states.get(p.order) === 'now') || pts.find(p => states.get(p.order) === 'next') || pts[0] || null;
  const curKey = pkKey || (def ? vk(def) : null);
  const curIdx = pts.findIndex(p => vk(p) === curKey);
  const cur = curIdx >= 0 ? pts[curIdx] : null;

  // 하단 시트(반반 60%) 또는 지도 카드가 지도를 가리는 높이를 비워서 맞춤
  const bottomOcc = () => {
    const ch = card.current && card.current.offsetParent ? card.current.offsetHeight + 12 : 0;
    const dock = S.snap === 'map' ? 56 : 0;
    return Math.max(S.occ, ch ? dock + ch : 0);
  };
  // 오른쪽 버튼 줄(확대·내 위치·맞춤 …)에 핀이 가리지 않게 그 폭만큼 비움
  const ctlW = () => {
    const el = S.map && S.map.getContainer().querySelector('.maplibregl-ctrl-top-right');
    return el ? el.offsetWidth : 0;
  };
  const fit = animate => {
    const b = boundsOf(S.coords);
    if (!b || !S.map) return;
    const bot = bottomOcc();
    const padTop = S.snap === 'half' ? 40 : 64;
    S.map.fitBounds(b, { padding: { top: padTop, right: Math.max(68, ctlW() + 32), bottom: bot + 32, left: 40 }, maxZoom: 15.5, duration: animate ? 500 : 0 });
  };

  // 지도 만들기 (한 번, 또는 "다시 불러오기"를 누를 때)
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
        center: [135.5, 34.69], zoom: 10, maxPitch: 60,
        attributionControl: false,
        locale: LOCALE,
        transformRequest: url => (url.indexOf(OFM) === 0 ? { url: proxied(url) } : undefined),
      });
      map.addControl(new ml.AttributionControl({ compact: true }), 'top-left');
      // 어두운 스타일을 못 받으면 밝은 것으로 한 번 바꿔 보고, 그래도 안 되면 못 불러옴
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
        decorate(map, S.dark);
        S.sig = '';
        setPhase('ready');
        setGen(g => g + 1);
      });
      map.addControl(new ml.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
      map.addControl(new ml.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), 'top-right');
      const ctl = new BtnControl([
        { id: 'fit', icon: 'fit', short: '맞춤', label: '하루(또는 전체) 다 보이게 (비행기·밤버스 같은 먼 이동은 빼고)', fn: () => fit(true) },
        { id: '3d', icon: 'cube', short: '3D', label: '기울여서 3D 건물 보기', fn: () => set3d(x => !x) },
        { id: 'poi', icon: 'layers', short: '시설', label: '역 출구·화장실·편의점 표시', fn: () => setMenu(x => !x) },
        { id: 'all', icon: 'globe', short: '전체', label: '여행 전체 날짜 한꺼번에 보기', fn: () => { setRp(false); setAll(x => { const n = !x; if (n && S.snap === 'half') setPlanView('map'); return n; }); } },
        { id: 'rp', icon: 'play', short: '재생', label: '이날 일정 리플레이', fn: () => { setAll(false); setMenu(false); setRp(x => { const n = !x; if (n && S.snap === 'half') setPlanView('map'); return n; }); } },
      ]);
      map.addControl(ctl, 'top-right');
      map.on('pitchend', () => { if (S.map) set3d(S.map.getPitch() > 5); });
      S.ctl = ctl;
      map.on('click', () => pick(null));   // 빈 곳을 누르면 고른 것 풀기
      S.map = map;
      S.ml = ml;
    }).catch(() => { if (!dead) setPhase('error'); });
    return () => {
      dead = true;
      clearTimeout(timer);
      S.markers.clear();
      S.planes = [];
      S.ends = [];
      if (S.three) { S.three.dispose(); S.three = null; setThreeCtrl(null); }
      S.threeLoading = false;
      S.map = null;
      S.sig = '';
      S.fitFor = null;
      if (map) map.remove();
    };
  }, [attempt]);

  // 밝게·어둡게가 바뀌면 지도를 새로 만들지 않고 스타일만 바꿈 (핀·카메라는 그대로, 선은 style.load 뒤 다시 그림)
  useEffect(() => {
    if (!S.map || S.dark === isDark) return;
    S.dark = isDark;
    setRp(false);
    S.map.setStyle(proxied(OFM + 'styles/' + (isDark ? 'dark' : 'liberty')));
  }, [isDark]);

  // 선과 핀 그리기: 날짜·데이터·핀 상태가 바뀔 때만
  const sig = [gen, fitKey, v._v || '', all ? '' : groups.map(g => g.label + pinState(v, g, states)).join(',')].join('|');
  useEffect(() => {
    const map = S.map;
    if (phase !== 'ready' || !map || !map.getSource('trip') || S.sig === sig) return;
    S.sig = sig;
    const lines = all ? v.dates.map(d => dayLines(v, d, null, { incoming: false })) : [dayLines(v, date, states)];
    const features = assignLanes(lines.flatMap(x => x.features)), planes = lines.flatMap(x => x.planes);
    const inner = all ? [] : innerLines(v, date, states);
    map.getSource('trip').setData({ type: 'FeatureCollection', features });
    if (map.getSource('trip-inner')) map.getSource('trip-inner').setData({ type: 'FeatureCollection', features: inner });
    // 관통하는 장소의 나오는 곳: 같은 번호의 작은 네모 (여기서 다음 장소로 떠남). 누르면 그 장소를 고름
    S.ends.forEach(x => x.marker.remove());
    S.ends = all ? [] : dayPoints(v, date).filter(exitsElsewhere).map(p => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pinbox is-end' + (states.get(p.order) === 'past' ? ' is-past' : '');
      el.setAttribute('aria-label', p.order + '번 ' + pname(v, p) + ' 나오는 곳');
      const dot = document.createElement('span');
      dot.className = 'pin';
      dot.textContent = String(p.order);
      el.appendChild(dot);
      el.addEventListener('click', e => { e.stopPropagation(); pick(vk(p), 'map'); });
      return { key: vk(p), el, marker: new S.ml.Marker({ element: el }).setLngLat([exitPoint(p)[1], exitPoint(p)[0]]).addTo(map) };
    });
    new Set(Array.from(S.markers.values()).map(x => x.marker)).forEach(m => m.remove());
    S.markers.clear();
    S.planes.forEach(m => m.remove());
    S.planes = planes.map(ll => {
      const el = document.createElement('span');
      el.className = 'pin-plane';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = ICONS.plane;
      return new S.ml.Marker({ element: el }).setLngLat([ll[1], ll[0]]).addTo(map);
    });
    // 여행 전체: 날짜마다 장소를 일차 번호 + 도시색 점으로. 누르면 그날로
    if (all) {
      v.dates.forEach((d, di) => {
        const c = dayCity(v, d).color || '#56627A';
        pinGroups(v, d).forEach(g => {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'pinbox is-day';
          el.style.setProperty('--c', c);
          el.setAttribute('aria-label', (di + 1) + '일차 ' + g.points.map(p => pname(v, p)).join(', ') + ', 그날 지도로');
          const dot = document.createElement('span');
          dot.className = 'pin';
          dot.textContent = String(di + 1);
          el.appendChild(dot);
          el.addEventListener('click', e => { e.stopPropagation(); setAll(false); pick(g.keys[0], 'map'); go('plan', d); });
          const marker = new S.ml.Marker({ element: el }).setLngLat([g.lng, g.lat]).addTo(map);
          S.markers.set('all|' + d + '|' + g.label, { marker, el, g });
        });
      });
    }
    if (!all) groups.forEach(g => {
      // 지도 라이브러리가 바깥 요소의 위치(transform)를 직접 다루므로, 모양은 안쪽 요소에
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pinbox is-' + pinState(v, g, states);
      el.setAttribute('aria-label', g.points.map(p => p.order + '번 ' + pname(v, p) + (p.arrive ? ' ' + fmtHM(p.arrive) : '')).join(', '));
      const dot = document.createElement('span');
      dot.className = 'pin';
      dot.textContent = g.label;
      el.appendChild(dot);
      el.addEventListener('click', e => {
        e.stopPropagation();
        // 여러 번 들르는 곳은 누를 때마다 다음 방문으로
        const at = g.keys.indexOf(picked.value ? picked.value.key : '');
        pick(g.keys[(at + 1) % g.keys.length], 'map');
      });
      const marker = new S.ml.Marker({ element: el }).setLngLat([g.lng, g.lat]).addTo(map);
      g.keys.forEach(k => S.markers.set(k, { marker, el, g }));
    });
    if (all) {   // 여행 전체는 일본 쪽만 맞춤 (출발지 한국까지 넣으면 너무 작아짐)
      const cs = features.flatMap(f => f.geometry.coordinates.map(c => [c[1], c[0]]));
      const jp = cs.filter(c => c[1] > 128.5);
      S.coords = jp.length ? jp : cs;
    } else {     // 하루는 그날 주로 다니는 곳만 맞춤: 비행기·밤버스 선은 그리되 화면 밖으로 이어지게
      S.coords = fitCoords(v, date, groups, features.concat(inner));
    }
    if (S.fitFor !== fitKey) S.needFit = true;
  }, [sig, phase]);

  // 날짜가 바뀌었거나 처음 보일 때: 하루 전체가 보이게. 숨겨져 있을 땐 크기가 0이라 보일 때까지 미룸
  useEffect(() => {
    if (phase !== 'ready' || !active || !S.map) return undefined;
    const id = requestAnimationFrame(() => {
      if (!S.map) return;
      S.map.resize();
      if (S.needFit) {
        fit(false);
        S.needFit = false;
        S.fitFor = fitKey;
        if (pkKey && pk && pk.from === 'board') {
          const m = S.markers.get(pkKey);
          if (m) {
            S.eased = pk;
            S.map.easeTo({ center: [m.g.lng, m.g.lat], zoom: Math.max(S.map.getZoom(), 14.5), offset: [0, -Math.round(bottomOcc() / 2)], duration: 0 });
          }
        }
      }
    });
    return () => cancelAnimationFrame(id);
  }, [sig, phase, active]);

  // 장소를 직접 고르면 그곳으로 들어오고 나가는 구간만 진하게 (겹치는 길에서 어느 선인지 보이게)
  useEffect(() => {
    if (phase !== 'ready' || !S.map) return;
    legPaint(S.map, !all && pkKey ? Number(pkKey.slice(pkKey.indexOf('#') + 1)) : null);
  }, [pkKey, all, phase, gen]);

  // 고른 핀 강조. 타임라인이나 카드에서 골랐으면 그 핀이 보이게 지도를 옮김 (핀을 직접 눌렀으면 이미 보이니 그대로)
  useEffect(() => {
    if (phase !== 'ready' || !S.map) return;
    new Set(Array.from(S.markers.values())).forEach(x => x.el.classList.remove('is-picked'));
    S.ends.forEach(x => x.el.classList.toggle('is-picked', x.key === curKey));
    const m = curKey && S.markers.get(curKey);
    if (m) m.el.classList.add('is-picked');
    if (!m || !pkKey || pk.from === 'map' || S.eased === pk || !active || S.needFit) return;
    S.eased = pk;
    S.map.easeTo({ center: [m.g.lng, m.g.lat], zoom: Math.max(S.map.getZoom(), 14), offset: [0, -Math.round(bottomOcc() / 2)], duration: 500 });
  }, [curKey, pk, phase, sig, active]);

  // 반반 ↔ 지도 크게 전환 시 보이는 영역(상단 40% / 전체)에 맞춰 다시 프레이밍
  useEffect(() => {
    if (phase !== 'ready' || !active || !S.map || S.needFit) return undefined;
    const t = setTimeout(() => {
      if (!S.map) return;
      const m = pkKey && S.markers.get(pkKey);
      if (m) {
        S.map.easeTo({ center: [m.g.lng, m.g.lat], zoom: Math.max(S.map.getZoom(), 14), offset: [0, -Math.round(bottomOcc() / 2)], duration: 350 });
      } else {
        fit(true);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [snap]);

  // 3D: 기울이고 살짝 돌림 / 평면으로
  useEffect(() => {
    if (phase !== 'ready' || !S.map) return;
    const on = S.map.getPitch() > 5;
    if (on !== is3d) S.map.easeTo({ pitch: is3d ? 58 : 0, bearing: is3d ? -18 : 0, duration: 900 });
  }, [is3d, phase]);
  // 시설 표시 켜고 끄기 (저장해서 다음에도)
  useEffect(() => {
    savePoi(poi);
    if (phase !== 'ready' || !S.map) return;
    POI.forEach(o => { try { S.map.setLayoutProperty('trip-poi-' + o.id, 'visibility', poi[o.id] ? 'visible' : 'none'); } catch (e) { /* 층 없음 */ } });
  }, [poi, phase, gen]);
  useEffect(() => {
    if (!S.ctl) return;
    S.ctl.set('3d', is3d); S.ctl.set('poi', menu || POI.some(o => poi[o.id] && o.id !== 'exit')); S.ctl.set('all', all); S.ctl.set('rp', rp);
  }, [is3d, menu, poi, all, rp, phase]);
  // Three.js 3D 일본 랜드마크 & 달리는 N700S 신칸센 레이어 (3D 모드 또는 리플레이 진입 시 지연 로드)
  useEffect(() => {
    const map = S.map;
    if (phase !== 'ready' || !map || !S.ml) return;
    const want3d = (is3d || rp) && !liteOn.value && !slowNet.value;   // 3D 랜드마크 모델은 절전·느린 인터넷이면 안 받음
    if (S.three) {
      S.three.setDark(isDark);
      S.three.setLandmarksVisible(want3d);
      if (want3d && !map.getLayer('trip-3d-models')) {
        try { map.addLayer(S.three.layer); } catch (e) { /* 무시 */ }
      }
      return;
    }
    if (!want3d || S.threeLoading) return;
    S.threeLoading = true;
    import('./map3d.js')
      .then(({ createMap3DController }) => createMap3DController(S.ml, {
        landmarks: landmarksForPoints(v.points),
        dark: isDark,
      }))
      .then(ctrl => {
        if (!S.map || S.map !== map) { ctrl.dispose(); return; }
        S.three = ctrl;
        S.threeLoading = false;
        ctrl.setLandmarksVisible(true);
        if (!map.getLayer('trip-3d-models')) {
          try { map.addLayer(ctrl.layer); } catch (e) { /* 무시 */ }
        }
        setThreeCtrl(ctrl);
      })
      .catch(() => { S.threeLoading = false; });
  }, [phase, gen, is3d, rp, isDark, liteOn.value, slowNet.value]);

  // 날짜를 바꾸면 리플레이는 끝냄
  useEffect(() => { setRp(false); }, [date]);

  const pl = cur ? placeOf(v, cur) : null;
  const sub = cur ? (cur.activity || (pl && (pl.area || pl.type)) || '') : '';
  const pass = passText(cur);
  const prev = curIdx > 0 ? pts[curIdx - 1] : null;
  const next = curIdx >= 0 && curIdx < pts.length - 1 ? pts[curIdx + 1] : null;

  return (
    <div class="map">
      <div class="mapbox" ref={box} />
      {phase !== 'ready' && (
        <div class="map-state" role={phase === 'loading' ? 'status' : 'alert'}>
          {phase === 'loading' && <p>지도 받는 중</p>}
          {phase === 'error' && (
            <>
              <h2>지도를 못 불러옴</h2>
              <p>지도 서버에 연결이 안 됨. 일정은 타임라인에서 그대로 볼 수 있음</p>
              <button type="button" class="btn btn-exit" onClick={() => setAttempt(a => a + 1)}><Icon name="reload" />지도 다시 불러오기</button>
            </>
          )}
          {phase === 'nogl' && (
            <>
              <h2>이 브라우저에서는 지도를 못 그림</h2>
              <p>그래픽 가속(WebGL)이 꺼져 있음. 일정은 타임라인에서 그대로 볼 수 있음</p>
            </>
          )}
        </div>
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
      {phase === 'ready' && all && (
        <section class="mapcard mapall" aria-label="여행 전체">
          <p><b>여행 전체</b> · 핀 숫자 = 일차. 핀을 누르면 그날 지도로</p>
          <ol class="mapall-l">
            {v.dates.map((d, i) => <li key={d} style={{ '--c': dayCity(v, d).color || 'var(--ink-3)' }}><button type="button" onClick={() => { setAll(false); go('plan', d); }}><b class="num">{i + 1}</b>{dayCity(v, d).name || d.slice(5)}</button></li>)}
          </ol>
        </section>
      )}
      {phase === 'ready' && rp && S.map && <ReplayPanel map={S.map} ml={S.ml} map3d={liteOn.value || slowNet.value ? null : threeCtrl} v={v} date={date} onClose={() => setRp(false)} />}
      {phase === 'ready' && cur && !all && !rp && snap !== 'half' && (
        <section class="mapcard" ref={card} aria-label="고른 장소">
          <button type="button" class="mapcard-main" onClick={() => { pick(vk(cur), 'map'); setPlanView('half'); }}
            aria-label={pname(v, cur) + ', 타임라인에서 보기'}>
            <span class="mapcard-n num" aria-hidden="true">{cur.order}</span>
            <span class="mapcard-t">
              <b>{pname(v, cur)}</b>
              <span><span class="num">{fmtHM(cur.arrive)}{cur.depart && cur.depart !== cur.arrive ? '~' + fmtHM(cur.depart) : ''}</span>{sub ? ' · ' + sub : ''}</span>
              {pass && <span>{pass}</span>}
            </span>
            <Icon name="right" />
          </button>
          <div class="mapcard-act">
            <button type="button" class="btn btn-plate btn-icon" disabled={!prev} onClick={() => prev && pick(vk(prev), 'card')} aria-label="앞 장소" data-tip="앞 장소"><Icon name="left" /></button>
            <button type="button" class="btn btn-plate btn-icon" disabled={!next} onClick={() => next && pick(vk(next), 'card')} aria-label="다음 장소" data-tip="다음 장소"><Icon name="right" /></button>
            <a class="btn btn-exit" href={navUrl(cur.lat, cur.lng)} target="_blank" rel="noopener"><Icon name="nav" />길찾기</a>
          </div>
        </section>
      )}
    </div>
  );
}
