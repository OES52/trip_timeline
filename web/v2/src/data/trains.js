// 철도 운행정보 받기: 오늘(일정 기준) 탈 대중교통이 있을 때만, 화면이 보이는 동안 3분마다
//  못 받으면 마지막 값을 두고, 오래되면(lib/trains.js TRAIN_STALE_MS) 화면에서 안 보임. 알림은 안 보냄 (화면만)
import { signal, effect } from '@preact/signals';
import { fetchTrains } from './api.js';
import { view, tn, sync } from './store.js';
import { wantsTrains, freshAt } from '../lib/trains.js';

const EVERY = 3 * 60000;

/** 서버 결과 { at, age, lines, seg, err } + got(받은 기기 시각) 또는 null */
export const trainInfo = signal(null);

let timer = null, busy = false, lastTry = 0;
export async function loadTrains(force) {
  if (busy || (!force && Date.now() - lastTry < 60000)) return;
  busy = true;
  lastTry = Date.now();
  try { trainInfo.value = Object.assign(await fetchTrains(), { got: Date.now() }); }
  catch (e) { /* 마지막 값 그대로 */ }
  finally { busy = false; }
}

const visible = () => document.visibilityState === 'visible';
effect(() => {
  const on = wantsTrains(view.value, tn.value.date) && sync.value.kind !== 'locked';
  if (on && !timer) {
    loadTrains(true);
    timer = setInterval(() => { if (visible()) loadTrains(); }, EVERY);
  } else if (!on && timer) {
    clearInterval(timer);
    timer = null;
  }
});
document.addEventListener('visibilitychange', () => {
  const info = trainInfo.value;
  if (visible() && timer && (!info || Date.now() - freshAt(info) > EVERY)) loadTrains();
});
