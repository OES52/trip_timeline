import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePrep, emptyBox } from './prep.js';

const tick = () => new Promise(r => setTimeout(r, 1));
const jobs = n => async () => Array.from({ length: n }, (_, i) => i);
/** 화면에 알린 진행 상황을 모아 둠 */
function setup() {
  const shown = [];
  return { shown, prep: makePrep(x => shown.push(x)) };
}

test('미리 받기: 전부 받고, 못 받은 것은 세고, 끝나면 진행 표시를 치움', async () => {
  const { shown, prep } = setup(), got = [];
  const r = await prep.run(jobs(12), async j => { await tick(); if (j === 3) throw new Error('끊김'); got.push(j); return j !== 5; });
  assert.deepEqual(r, { stopped: false, fail: 2 });
  assert.equal(got.length, 11);
  assert.deepEqual(shown[0], { done: 0, total: 12, fail: 0, stop: false });
  assert.deepEqual(shown[shown.length - 2], { done: 12, total: 12, fail: 2, stop: false });
  assert.equal(shown[shown.length - 1], null);
});

test('멈추기: 받던 것까지만 받고 끝남. 화면에는 바로 멈추는 중으로', async () => {
  const { shown, prep } = setup();
  let n = 0;
  const r = await prep.run(jobs(200), async () => {
    if (++n === 10) { prep.stop(); assert.equal(shown[shown.length - 1].stop, true); }
    await tick();
    return true;
  });
  assert.equal(r.stopped, true);
  assert.ok(n < 15, '멈춘 뒤에도 받음: ' + n);
  assert.equal(shown[shown.length - 1], null);
});

test('멈춘 뒤 다시 누르면 다시 받고, 안 받을 때 멈추기는 아무 일도 안 함', async () => {
  const { shown, prep } = setup();
  prep.stop();
  assert.deepEqual(shown, []);
  await prep.run(jobs(50), async () => { prep.stop(); return true; });
  assert.deepEqual(await prep.run(jobs(5), async () => true), { stopped: false, fail: 0 });
});

test('다 받은 순간에 멈추기를 누르면 멈춘 게 아니라 끝난 것', async () => {
  const { prep } = setup();
  assert.equal((await prep.run(jobs(1), async () => { prep.stop(); return true; })).stopped, false);
});

test('두 번 눌러도 한 번만 돎. 목록을 못 만들면 다음에 다시 할 수 있음', async () => {
  const { prep } = setup();
  assert.equal(prep.busy(), false);
  const a = prep.run(jobs(5), async () => { await tick(); return true; });
  assert.equal(prep.busy(), true);
  assert.equal(await prep.run(jobs(5), async () => true), null);
  assert.deepEqual(await a, { stopped: false, fail: 0 });
  await assert.rejects(prep.run(async () => { throw new Error('목록 실패'); }, async () => true));
  assert.equal(prep.busy(), false);
});

test('emptyBox: 저장된 것을 하나씩 다 지움', async () => {
  const left = new Set(['/a', '/b', '/c']);
  await emptyBox({ keys: async () => [...left], delete: async k => { await tick(); return left.delete(k); } });
  assert.equal(left.size, 0);
});
