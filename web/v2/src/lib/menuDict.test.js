import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanJpnLine, parseMenuText } from './menuDict.js';

test('cleanJpnLine: 한자·가나 사이 공백 제거 및 세로쓰기 장음(|) 복원', () => {
  assert.equal(cleanJpnLine('豚 骨 ラ | メ ン  ¥ 9 8 0'), '豚骨ラーメン ¥ 9 8 0');
  assert.equal(cleanJpnLine('焼 き 鳥  ね ぎ ま  ￥１８０'), '焼き鳥ねぎま ¥180');
});

test('parseMenuText: 이자카야 세로쓰기 메뉴판 해설·알레르기·가격 추출', () => {
  const sample = [
    '豚 骨 ラ ー メ ン  大盛  980円',
    'ね ぎ ま  塩  220円',
    '生 ビ ー ル  550円',
    '抹 茶 わ ら び 餅  680円',
    '秘伝の特製なんとか鍋  1,480円',
  ].join('\n');

  const res = parseMenuText(sample);
  assert.equal(res.matchedCount, 4);

  const ramen = res.items.find(x => x.ko.includes('돈코츠 라멘'));
  assert.ok(ramen);
  assert.match(ramen.ko, /곱빼기/);
  assert.equal(ramen.price, 980);
  assert.ok(ramen.allergens.includes('돼지고기'));

  const beer = res.items.find(x => x.ko.includes('나마비루'));
  assert.ok(beer);
  assert.ok(beer.allergens.includes('주류'));
  assert.equal(beer.price, 550);

  const unknown = res.items.find(x => !x.matched);
  assert.ok(unknown);
  assert.equal(unknown.price, 1480);
});
