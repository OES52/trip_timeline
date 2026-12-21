import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNight, THEME_MODES } from './theme.js';

test('THEME_MODES: OLED 순흑 모드 포함', () => {
  assert.ok(THEME_MODES.some(m => m.id === 'oled'));
});

test('isNight: 일출 전·일몰 뒤 밤 판정', () => {
  assert.equal(isNight({ date: '2026-12-28', min: 5 * 60 }, 35.681, 139.767), true);
  assert.equal(isNight({ date: '2026-12-28', min: 13 * 60 }, 35.681, 139.767), false);
  assert.equal(isNight({ date: '2026-12-28', min: 18 * 60 }, 35.681, 139.767), true);
});
