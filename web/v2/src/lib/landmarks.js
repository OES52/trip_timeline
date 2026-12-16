// 일본 주요 3D 랜드마크 좌표 카탈로그 & 3D 리플레이 탈것 매핑 (순수 로직)
import { haversine } from './geo.js';

/** MapLibre + Three.js 3D 랜드마크 목록 (정확한 WGS84 좌표 + 실축 스케일 보정) */
export const JAPAN_LANDMARKS = [
  { id: 'tokyo-tower', name: '도쿄타워', ja: '東京タワー', city: '도쿄', lat: 35.65858, lng: 139.74543, kind: 'tower', scale: 1.15 },
  { id: 'skytree', name: '도쿄 스카이트리', ja: '東京スカイツリー', city: '도쿄', lat: 35.71006, lng: 139.81070, kind: 'skytree', scale: 1.0 },
  { id: 'osaka-castle', name: '오사카성 천수각', ja: '大阪城天守閣', city: '오사카', lat: 34.68731, lng: 135.52620, kind: 'castle', scale: 1.45 },
  { id: 'tsutenkaku', name: '통천각', ja: '通天閣', city: '오사카', lat: 34.65250, lng: 135.50631, kind: 'tsutenkaku', scale: 1.3 },
  { id: 'fushimi-inari', name: '후시미 이나리 대도리이', ja: '伏見稲荷大社', city: '교토', lat: 34.96714, lng: 135.77267, kind: 'torii', scale: 1.8 },
  { id: 'yasaka-pagoda', name: '야사카 오층탑', ja: '法観寺 八坂の塔', city: '교토', lat: 34.99858, lng: 135.77927, kind: 'pagoda', scale: 1.6 },
  { id: 'todaiji', name: '도다이지 대불전', ja: '東大寺 大仏殿', city: '나라', lat: 34.68898, lng: 135.83982, kind: 'temple', scale: 1.35 },
  { id: 'cosmo-clock', name: '코스모클락 대관람차', ja: 'コスモクロック21', city: '요코하마', lat: 35.45510, lng: 139.63682, kind: 'ferris', scale: 1.2 },
];

/**
 * 여행 일정 좌표들 반경 radiusKm 안의 3D 랜드마크만 추려냄 (일정에 좌표가 없으면 전체 반환)
 * @param points 좌표 있는 일정 점 배열
 * @param radiusKm 필터 반경 (기본 35km)
 */
export function landmarksForPoints(points, radiusKm = 35) {
  const geo = (points || []).filter(p => p && p.lat != null && p.lng != null);
  if (!geo.length) return JAPAN_LANDMARKS.slice();
  const maxM = radiusKm * 1000;
  return JAPAN_LANDMARKS.filter(lm =>
    geo.some(p => haversine([lm.lat, lm.lng], [p.lat, p.lng]) <= maxM),
  );
}

/** 리플레이 탈것 아이콘 이름 → Three.js 3D 모델 종류 */
export function vehicleKindFor(icon) {
  if (icon === 'shinkansen') return 'shinkansen';
  if (icon === 'train' || icon === 'subway' || icon === 'tram' || icon === 'cable') return 'train';
  if (icon === 'plane') return 'plane';
  if (icon === 'bus' || icon === 'car' || icon === 'taxi' || icon === 'boat') return 'bus';
  return 'walker';
}

/**
 * 지도 줌 레벨에 맞춰 3D 열차·비행기 모델이 너무 작아지거나 커지지 않도록 미터 배율 보정
 *  줌 16 기준 1.0배, 줌 아웃할수록 지수적으로 키워 원거리 주행에서도 선명하게 보임
 */
export function vehicleScaleForZoom(zoom, kind = 'train') {
  const z = Number.isFinite(zoom) ? zoom : 15;
  const base = kind === 'shinkansen' ? 1.15 : kind === 'plane' ? 1.4 : kind === 'walker' ? 0.9 : 1.0;
  const factor = Math.pow(2, Math.max(0, 15.8 - z) * 0.72);
  return Math.max(0.75, Math.min(28, base * factor));
}
