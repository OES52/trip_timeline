import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sunriseMin, sunsetMin } from './sun.js';

test('sunriseMin·sunsetMin: 12월 말 도쿄 일출 6:50 전후, 일몰 16:35 전후 (일본 시간)', () => {
  const rise = sunriseMin('2026-12-28', 35.681, 139.767);
  const set = sunsetMin('2026-12-28', 35.681, 139.767);
  assert.ok(Math.abs(rise - (6 * 60 + 50)) <= 5, 'rise ' + rise);
  assert.ok(Math.abs(set - (16 * 60 + 34)) <= 5, 'set ' + set);
});

test('sunriseMin: 오사카는 도쿄보다 늦게 뜸', () => {
  assert.ok(sunriseMin('2026-12-26', 34.69, 135.5) > sunriseMin('2026-12-26', 35.681, 139.767));
});

test('sunriseMin: 좌표가 없으면 null', () => {
  assert.equal(sunriseMin('2026-12-26', null, null), null);
});
