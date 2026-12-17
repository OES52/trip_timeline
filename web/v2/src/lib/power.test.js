import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLite, liteReason, LITE_MODES } from './power.js';

test('LITE_MODES: 자동·항상·끄기 세 가지', () => {
  assert.deepEqual(LITE_MODES.map(m => m.id), ['auto', 'on', 'off']);
});

test('isLite: 항상 켜기·끄기는 배터리와 상관없음', () => {
  assert.equal(isLite('on', { level: 1, charging: true }, false), true);
  assert.equal(isLite('off', { level: 0.05, charging: false }, true), false);
});

test('isLite 자동: 20% 이하이면서 충전 중이 아닐 때만 켬', () => {
  assert.equal(isLite('auto', { level: 0.2, charging: false }, false), true);
  assert.equal(isLite('auto', { level: 0.19, charging: false }, false), true);
  assert.equal(isLite('auto', { level: 0.21, charging: false }, false), false);
  assert.equal(isLite('auto', { level: 0.1, charging: true }, false), false);
});

test('isLite 자동: 배터리를 모르면 데이터 절약만 봄', () => {
  assert.equal(isLite('auto', null, false), false);
  assert.equal(isLite('auto', null, true), true);
});

test('liteReason: 상태 한 줄', () => {
  assert.equal(liteReason('auto', { level: 0.15, charging: false }, false), '배터리 15%라 켜짐');
  assert.equal(liteReason('auto', { level: 0.5, charging: true }, false), '배터리 50% · 충전 중이라 꺼짐');
  assert.equal(liteReason('auto', { level: 0.64, charging: false }, false), '배터리 64% · 20% 이하가 되면 켜짐');
  assert.match(liteReason('auto', null, false), /배터리 잔량을 안 알려 줌/);
});
