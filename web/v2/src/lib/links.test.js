import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitLinks } from './links.js';

const links = t => splitLinks(t).filter(p => p.url);

test('splitLinks: 글과 주소를 나누고, 끝 문장부호는 주소에서 뺌', () => {
  assert.deepEqual(splitLinks('예약 https://www.example.com/a. 확인'), [
    { text: '예약 ' },
    { url: 'https://www.example.com/a', label: 'example.com', tail: '.' },
    { text: ' 확인' },
  ]);
  assert.deepEqual(splitLinks('주소 없음'), [{ text: '주소 없음' }]);
  assert.deepEqual(splitLinks(''), []);
});

test('splitLinks: 닫는 괄호는 주소 안 여는 괄호보다 많을 때만 뺌', () => {
  assert.equal(links('https://ja.wikipedia.org/wiki/伏見稲荷大社_(京都)')[0].url, 'https://ja.wikipedia.org/wiki/伏見稲荷大社_(京都)');
  assert.deepEqual(links('(참고 https://example.com/x)'), [{ url: 'https://example.com/x', label: 'example.com', tail: ')' }]);
  assert.deepEqual(links('https://example.com/y).'), [{ url: 'https://example.com/y', label: 'example.com', tail: ').' }]);
  assert.equal(links('[https://example.com/a[1]]')[0].url, 'https://example.com/a[1]');
});

test('splitLinks: 같은 사이트 주소가 여럿이면 주소 끝 조각으로 구분', () => {
  const r = links('라멘 https://tabelog.com/kyoto/A2601/26002083/ 카페 https://tabelog.com/kyoto/A2601/26001234/ 지도 https://maps.app.goo.gl/AbCd');
  assert.deepEqual(r.map(x => x.label), ['tabelog.com · 26002083', 'tabelog.com · 26001234', 'maps.app.goo.gl']);
});

test('splitLinks: 끝 조각도 같거나 없으면 번호로 구분, 긴 조각은 줄임', () => {
  assert.deepEqual(links('https://a.jp/ https://a.jp/?q=1').map(x => x.label), ['a.jp · 1', 'a.jp · 2']);
  assert.deepEqual(links('https://a.jp/x/p https://a.jp/y/p').map(x => x.label), ['a.jp · p 1', 'a.jp · p 2']);
  assert.equal(links('https://b.jp/1 https://b.jp/abcdefghijklmnopqrstuvwxyz')[1].label, 'b.jp · abcdefghijklmno…');
  assert.equal(links('https://c.jp/1 https://c.jp/%E4%BA%AC%E9%83%BD')[1].label, 'c.jp · 京都');
});

test('splitLinks: 사이트 이름은 적힌 그대로 (일본어 도메인이 xn--로 안 바뀜), 포트·계정·대문자 정리', () => {
  assert.equal(links('https://京都観光.jp/spot')[0].label, '京都観光.jp');
  assert.equal(links('https://User@WWW.Example.COM:8443/a')[0].label, 'example.com');
});
