// 지도 공통 재료: 일정 지도(MapView)와 경로 지도(RouteMap)가 같이 씀
//  타일 프록시 주소, 한국어 지명, 오른쪽 위 버튼 묶음, 시설(출구·화장실·편의점) 층, 3D 건물·하늘
import { local } from '../data/cache.js';
import { ICONS } from './icons.js';

// 지도 자료(스타일·타일·글꼴)는 홈랩 프록시를 거침: 캐시돼서 빠르고, 일정 주변 타일은 서버가 미리 받아둠
export const OFM = 'https://tiles.openfreemap.org/';
export const proxied = u => (u.indexOf(OFM) === 0 ? location.origin + '/api/map/ofm/' + u.slice(OFM.length) : u);
// 지명은 한국어 먼저, 없으면 로마자, 그것도 없으면 현지어
export const NAME_KO = ['coalesce', ['get', 'name:ko'], ['get', 'name:latin'], ['get', 'name']];
export const LOCALE = {
  'NavigationControl.ZoomIn': '확대', 'NavigationControl.ZoomOut': '축소', 'NavigationControl.ResetBearing': '북쪽을 위로',
  'GeolocateControl.FindMyLocation': '내 위치 보기', 'GeolocateControl.LocationNotAvailable': '위치를 쓸 수 없음',
  'AttributionControl.ToggleAttribution': '지도 출처', 'Map.Title': '지도',
};

export function hasWebGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}

/** 지도 오른쪽 위 버튼 묶음. btns = [{ id, icon, short, label, fn }] */
export class BtnControl {
  constructor(btns) { this.btns = btns; this.els = {}; }
  onAdd() {
    const box = document.createElement('div');
    box.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.btns.forEach(o => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mapctl';
      b.title = o.label;
      b.setAttribute('aria-label', o.label);
      b.innerHTML = ICONS[o.icon] + (o.short ? '<span class="mapctl-l" aria-hidden="true">' + o.short + '</span>' : '');
      b.addEventListener('click', o.fn);
      box.appendChild(b);
      this.els[o.id] = b;
    });
    this.box = box;
    return box;
  }
  /** 켜짐 표시 (aria-pressed) */
  set(id, on) { const b = this.els[id]; if (b) b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  onRemove() { this.box.remove(); }
}

/* ── 시설 표시: 역 출구·화장실·편의점 (지도 타일 poi 층의 subclass로 고름). 출구는 기본 켬, 나머지는 끔 ── */
const POI_KEY = 'trip2-map-poi';
export const POI = [
  { id: 'exit', label: '역 출구', subs: ['subway_entrance', 'train_station_entrance'], bg: '#13945F', txt: '出', size: 22, minzoom: 15.5, text: true, op: 0.55 },
  { id: 'toilet', label: '화장실', subs: ['toilets'], bg: '#1F5FD1', txt: 'WC', size: 16, minzoom: 16, text: false },
  { id: 'konbini', label: '편의점', subs: ['convenience'], bg: '#E2731B', txt: 'コ', size: 22, minzoom: 16, text: true },
];
export function readPoi() {
  try { const j = JSON.parse(local.get(POI_KEY) || 'null'); if (j) return { exit: j.exit !== false, toilet: !!j.toilet, konbini: !!j.konbini }; } catch (e) { /* 무시 */ }
  return { exit: true, toilet: false, konbini: false };
}
export function savePoi(o) { local.set(POI_KEY, JSON.stringify(o)); }

function poiIcon(map, o) {
  const id = 'trip-poi-' + o.id;
  if (map.hasImage(id)) return id;
  const n = 44, c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d');
  x.fillStyle = o.bg; x.strokeStyle = '#fff'; x.lineWidth = 4;
  x.beginPath();
  if (x.roundRect) x.roundRect(3, 3, n - 6, n - 6, 10); else x.rect(3, 3, n - 6, n - 6);
  x.fill(); x.stroke();
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '700 ' + o.size + 'px "Barlow Semi Condensed", "LINE Seed KR", "Pretendard JP Variable", sans-serif';
  x.fillText(o.txt, n / 2, n / 2 + 1);
  map.addImage(id, x.getImageData(0, 0, n, n), { pixelRatio: 2 });
  return id;
}

/** 지명 한국어·3D 건물·하늘·시설(출구·화장실·편의점) 공통 얹기 */
export function applyMapBase(map, dark) {
  const st = map.getStyle();
  (st.layers || []).forEach(l => {
    if (l.type !== 'symbol' || !l.layout || !l.layout['text-field']) return;
    if (JSON.stringify(l.layout['text-field']).indexOf('name') === -1) return;
    try { map.setLayoutProperty(l.id, 'text-field', NAME_KO); } catch (e) { /* 그 층만 건너뜀 */ }
  });
  const src = Object.keys(st.sources).find(id => st.sources[id].type === 'vector');
  const h = ['coalesce', ['get', 'render_height'], ['get', 'height'], 8];
  const paint = {
    'fill-extrusion-color': ['interpolate', ['linear'], h,
      0, dark ? '#262C36' : '#ECEAE6', 30, dark ? '#2F3A4C' : '#D6DDE6', 80, dark ? '#3B5170' : '#A9BDD6',
      150, dark ? '#4A6A96' : '#7F9CC4', 250, dark ? '#5D84BB' : '#5A7BB0'],
    'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15.5, h],
    'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 14, 0, 15.5, ['coalesce', ['get', 'render_min_height'], 0]],
    'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, 0.85],
    'fill-extrusion-vertical-gradient': true,
  };
  const ext = st.layers.filter(l => l.type === 'fill-extrusion');
  if (ext.length) ext.forEach(l => Object.keys(paint).forEach(k => { try { map.setPaintProperty(l.id, k, paint[k]); } catch (e) { /* 무시 */ } }));
  else if (src) {
    const firstSym = (st.layers.find(l => l.type === 'symbol') || {}).id;
    try { map.addLayer({ id: 'trip-3d', type: 'fill-extrusion', source: src, 'source-layer': 'building', minzoom: 14, paint }, firstSym); } catch (e) { /* 건물 층 없음 */ }
  }
  try {
    map.setSky({ 'sky-color': dark ? '#0B1020' : '#8FB8F0', 'horizon-color': dark ? '#1C2433' : '#E6EEF8', 'fog-color': dark ? '#141A26' : '#EEF2F7',
      'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.35, 'atmosphere-blend': 0 });
  } catch (e) { /* 하늘 미지원 */ }
  try { map.setLight({ anchor: 'map', position: [1.15, 210, 30], color: '#ffffff', intensity: dark ? 0.3 : 0.45 }); } catch (e) { /* 무시 */ }

  if (src) {
    const on = readPoi();
    POI.forEach(o => {
      const layout = { visibility: on[o.id] ? 'visible' : 'none', 'icon-image': poiIcon(map, o), 'icon-allow-overlap': false, 'icon-padding': 2 };
      const ppaint = o.op ? { 'icon-opacity': o.op } : {};
      if (o.text) {
        Object.assign(layout, { 'text-field': NAME_KO, 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 6 });
        Object.assign(ppaint, { 'text-color': dark ? '#B2F2BB' : o.bg, 'text-halo-color': dark ? '#000' : '#fff', 'text-halo-width': 1.4 });
        if (o.op) ppaint['text-opacity'] = o.op;
      }
      try { map.addLayer({ id: 'trip-poi-' + o.id, type: 'symbol', source: src, 'source-layer': 'poi', minzoom: o.minzoom, filter: ['in', ['get', 'subclass'], ['literal', o.subs]], layout, paint: ppaint }); } catch (e) { /* 무시 */ }
    });
  }
}
