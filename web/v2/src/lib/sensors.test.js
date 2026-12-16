import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tiltToFoil, extractHeading, smoothAngle, relativeBearing, directionCue } from './sensors.js';

test('tiltToFoil: 정면 기준(beta=45, gamma=0)이면 중앙, 좌우·앞뒤 기울기 클램프', () => {
  const c = tiltToFoil(45, 0);
  assert.equal(c.rx, 0);
  assert.equal(c.ry, 0);
  assert.equal(c.sx, 50);
  assert.equal(c.sy, 50);

  const right = tiltToFoil(45, 70);
  assert.equal(right.ry, 14);
  assert.equal(right.sx, 92);

  const up = tiltToFoil(0, -35);
  assert.equal(up.rx, 14);
  assert.equal(up.ry, -14);
  assert.equal(up.sx, 8);
  assert.equal(up.sy, 8);
});

test('extractHeading: iOS webkitCompassHeading 우선, 표준 alpha 변환', () => {
  assert.equal(extractHeading({ webkitCompassHeading: 127.5, alpha: 10 }), 127.5);
  assert.equal(extractHeading({ alpha: 90 }), 270);
  assert.equal(extractHeading({ alpha: 0 }, 90), 90);
  assert.equal(extractHeading({}), null);
});

test('smoothAngle: 355° → 5° 경계를 최단 호로 보간', () => {
  const next = smoothAngle(355, 5, 0.5);
  assert.equal(next, 0);
  const back = smoothAngle(5, 355, 0.5);
  assert.equal(back, 0);
});

test('relativeBearing & directionCue: 정면·좌·우·뒤 한글 안내', () => {
  assert.equal(relativeBearing(10, 355), 15);
  assert.equal(directionCue(15), '정면 직진');
  assert.equal(relativeBearing(100, 10), 90);
  assert.equal(directionCue(90), '오른쪽으로');
  assert.equal(relativeBearing(300, 10), -70);
  assert.equal(directionCue(-70), '왼쪽으로');
  assert.equal(directionCue(175), '뒤돌아서');
});
