import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoVisible, lastText } from './autoArrive.js';

const ready = { ready: true, user: 'OES', on: true, last: null };

test('설정된 사용자일 때만 칸이 보임', () => {
  assert.equal(autoVisible(ready, { id: 'OES' }), true);
  assert.equal(autoVisible(ready, { id: 'KanoC' }), false);
  assert.equal(autoVisible(ready, null), false);
  assert.equal(autoVisible(Object.assign({}, ready, { ready: false }), { id: 'OES' }), false);
  assert.equal(autoVisible(null, { id: 'OES' }), false);
});

test('마지막 자동 기록 한 줄', () => {
  assert.equal(lastText({ key: '2026-12-26#2', name: '도톤보리', hhmm: '10:32', at: 1 }), '마지막 자동 기록: 12/26 도톤보리 10:32');
  assert.equal(lastText(null), '');
});
