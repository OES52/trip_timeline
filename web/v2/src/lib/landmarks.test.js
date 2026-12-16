import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JAPAN_LANDMARKS, landmarksForPoints, vehicleKindFor, vehicleScaleForZoom } from './landmarks.js';

test('landmarksForPoints: 일정 주변 35km 이내 일본 랜드마크만 필터링', () => {
  const osakaKyoto = [
    { lat: 34.668, lng: 135.501 }, // 난바
    { lat: 34.985, lng: 135.758 }, // 교토역
  ];
  const near = landmarksForPoints(osakaKyoto, 35);
  assert.ok(near.some(x => x.id === 'osaka-castle'));
  assert.ok(near.some(x => x.id === 'fushimi-inari'));
  assert.ok(near.some(x => x.id === 'yasaka-pagoda'));
  assert.ok(!near.some(x => x.id === 'tokyo-tower'));
  assert.equal(landmarksForPoints([]).length, JAPAN_LANDMARKS.length);
});

test('vehicleKindFor & vehicleScaleForZoom: 신칸센·전철·비행기 매핑 및 줌 스케일링', () => {
  assert.equal(vehicleKindFor('shinkansen'), 'shinkansen');
  assert.equal(vehicleKindFor('subway'), 'train');
  assert.equal(vehicleKindFor('plane'), 'plane');
  assert.equal(vehicleKindFor('walk'), 'walker');

  const z16 = vehicleScaleForZoom(16, 'shinkansen');
  const z12 = vehicleScaleForZoom(12, 'shinkansen');
  assert.ok(z12 > z16 * 3);
  assert.ok(vehicleScaleForZoom(6, 'plane') <= 28);
});
