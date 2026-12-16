import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skyPhaseOf, isNight, THEME_MODES } from './theme.js';

test('THEME_MODES: OLED 순흑 모드 포함', () => {
  assert.ok(THEME_MODES.some(m => m.id === 'oled'));
});

test('skyPhaseOf: 12월 말 도쿄 기준 여명·낮·골든아워·밤 구간 판정', () => {
  // 2026-12-28 도쿄: 일출 ~6:50(410분), 일몰 ~16:35(995분)
  assert.equal(skyPhaseOf({ date: '2026-12-28', min: 6 * 60 + 30 }, 35.681, 139.767), 'dawn');
  assert.equal(skyPhaseOf({ date: '2026-12-28', min: 12 * 60 }, 35.681, 139.767), 'day');
  assert.equal(skyPhaseOf({ date: '2026-12-28', min: 16 * 60 + 10 }, 35.681, 139.767), 'golden');
  assert.equal(skyPhaseOf({ date: '2026-12-28', min: 21 * 60 }, 35.681, 139.767), 'night');
  // 자정 넘긴 일정 시각(25:10 = 1510분)도 01:10 밤으로 정상 판정
  assert.equal(skyPhaseOf({ date: '2026-12-28', min: 25 * 60 + 10 }, 35.681, 139.767), 'night');
});

test('isNight: 일출 전·일몰 뒤 밤 판정', () => {
  assert.equal(isNight({ date: '2026-12-28', min: 5 * 60 }, 35.681, 139.767), true);
  assert.equal(isNight({ date: '2026-12-28', min: 13 * 60 }, 35.681, 139.767), false);
  assert.equal(isNight({ date: '2026-12-28', min: 18 * 60 }, 35.681, 139.767), true);
});
