import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRefresher } from './refresh.mjs';

const tick = ms => new Promise(r => setTimeout(r, ms));
/** 시트 흉내: 읽기는 시작할 때 값을 뜨고 ms 뒤에 돌려줌 */
function setup(ms) {
  const s = { sheet: 'old', cache: null, reads: 0 };
  s.r = createRefresher({
    read: async () => { s.reads++; const got = s.sheet; await tick(ms); return got; },
    has: () => s.cache !== null,
    take: got => { s.cache = got; },
    wait: 5,
  });
  s.write = v => { s.sheet = v; s.cache = v; s.r.wrote('기록'); };
  return s;
}

test('받는 동안 기록이 들어가면 늦게 온 옛 내용으로 안 덮고, 다시 받음', async () => {
  const s = setup(30);
  await s.r.refresh();
  const slow = s.r.refresh();
  await tick(10);
  s.write('new');
  await slow;
  assert.equal(s.cache, 'new');
  await tick(60);
  assert.equal(s.cache, 'new');
  assert.equal(s.reads, 3);   // 처음, 버린 것, 다시 받은 것
});

test('받는 중에 시트가 바뀌었다는 알림이 오면, 끝난 뒤 한 번 더 받음', async () => {
  const s = setup(30);
  const slow = s.r.refresh();
  await tick(5);
  s.sheet = 'edited';
  s.r.soon('시트 수정');
  await slow;
  assert.equal(s.cache, 'old');
  await tick(50);
  assert.equal(s.cache, 'edited');
});

test('아직 아무것도 없으면 늦은 내용이라도 씀 (빈 화면보다 나음)', async () => {
  const s = setup(20);
  const first = s.r.refresh();
  await tick(5);
  s.sheet = 'new';
  s.r.wrote('기록');
  await first;
  assert.equal(s.cache, 'old');
  await tick(50);
  assert.equal(s.cache, 'new');
});

test('한꺼번에 여러 번 불러도 한 번만 받고, 실패하면 다음에 다시 됨', async () => {
  let n = 0, bad = true;
  const r = createRefresher({ read: async () => { n++; await tick(5); if (bad) throw new Error('x'); return 1; }, has: () => false, take: () => {}, wait: 1 });
  await Promise.all([assert.rejects(r.refresh()), assert.rejects(r.refresh())]);
  assert.equal(n, 1);
  bad = false;
  await r.refresh();
  assert.equal(n, 2);
});
