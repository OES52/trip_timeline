import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYenCandidates, normalizeOcrText } from './priceOcr.js';

test('normalizeOcrText: 전각 숫자와 엔화 기호 정규화', () => {
  assert.equal(normalizeOcrText('￥１，９８０'), '¥1,980');
});

test('parseYenCandidates: 일본 가격표·영수증에서 날짜/전화번호를 거르고 실제 금액 우선 추출', () => {
  const sample = [
    'DON QUIJOTE SHINJUKU',
    'TEL 03-5291-9211',
    '2026/12/26 21:45',
    'MATCHA KITKAT   ¥398',
    'RAMEN PACK      ¥1,280',
    'TOTAL           ¥1,678',
  ].join('\n');

  const out = parseYenCandidates(sample);
  assert.ok(out.length >= 3);
  assert.equal(out[0].amount, 1678);
  assert.ok(!out.some(x => x.amount === 2026));
  assert.ok(!out.some(x => x.amount === 9211));
});

test('parseYenCandidates: 세금포함/단독 가격표 인식 (1,980円, 税込 2,178)', () => {
  const out = parseYenCandidates('本体 1,980円\n税込 2,178円');
  assert.equal(out[0].amount, 2178);
  assert.equal(out[1].amount, 1980);
});
