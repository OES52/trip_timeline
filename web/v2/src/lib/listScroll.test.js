import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { listTopFor } from './listScroll.js';

// 목록 상자: 높이 531, 화면 위에서 185에 있음. 줄: 높이 100
const base = { scrollTop: 0, listTop: 185, listH: 531, elTop: 1185, elH: 100, snapY: 0 };

test('목록 전체 보기: 고른 줄이 보이는 칸 한가운데로 옴', () => {
  assert.equal(listTopFor({ ...base, align: 'center' }), 1000 - (531 - 100) / 2);
});

test('반반 보기: 아래로 밀려 안 보이는 만큼 빼고 한가운데를 잡음', () => {
  assert.equal(listTopFor({ ...base, snapY: 235, align: 'center' }), 1000 - (296 - 100) / 2);
});

test('이미 내려가 있던 만큼을 더해서 셈', () => {
  assert.equal(listTopFor({ ...base, scrollTop: 300, align: 'center' }), 1300 - (531 - 100) / 2);
});

test('위쪽 맞춤은 보이는 칸의 18% 아래, 적어도 40px 아래', () => {
  assert.equal(listTopFor({ ...base, align: 'top' }), 1000 - 531 * 0.18);
  assert.equal(listTopFor({ ...base, snapY: 531, align: 'top' }), 1000 - 40);
});

test('보이는 칸보다 큰 줄은 줄 머리부터, 맨 위 줄은 0 아래로 안 내려감', () => {
  assert.equal(listTopFor({ ...base, elH: 900, align: 'center' }), 1000);
  assert.equal(listTopFor({ ...base, elTop: 190, align: 'center' }), 0);
});

test('지도와 목록을 담은 칸은 코드로도 스크롤되지 않음 (overflow: clip)', () => {
  const css = readFileSync(new URL('../styles/map.css', import.meta.url), 'utf8');
  const rule = /\.plan-split\s*\{([^}]*)\}/.exec(css)[1];
  assert.match(rule, /overflow:\s*clip/);
});
