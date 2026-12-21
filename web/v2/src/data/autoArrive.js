// 자동 도착 기록 켜고 끄기. 서버(trip-api)가 Dawarich 위치로 일정 장소에 멈추면 도착·도장을 찍음
//  AUTO_ARRIVE_USER 한 사람만. 바꿀 때 그 사람 PIN 필요
import { signal } from '@preact/signals';
import { user, dialog, showToast } from './store.js';
import { getPin } from './records.js';
import { fetchAutoArrive, postAutoArrive } from './api.js';

/** 서버 상태 { ready, user, on, last } 또는 null (아직 모름·못 받음) */
export const autoArrive = signal(null);
/** 켜고 끄기 보내는 중 */
export const autoBusy = signal(false);

export async function readAutoArrive() {
  try { autoArrive.value = await fetchAutoArrive(); } catch (e) { /* 못 받으면 칸을 안 보임 */ }
}

export async function setAutoArriveOn(on) {
  const u = user.value;
  if (!u || autoBusy.value) return;
  autoBusy.value = true;
  try {
    autoArrive.value = await postAutoArrive(u.id, getPin(u.id), on);
    showToast(on ? '자동 도착 기록 켬' : '자동 도착 기록 끔');
  } catch (e) {
    if (e.status === 403 && /PIN/.test(e.message)) {
      dialog.value = { kind: 'pin', id: u.id, error: getPin(u.id) ? 'PIN이 바뀐 것 같음. 다시 입력' : '' };
      showToast('PIN을 넣은 뒤 다시 바꾸기');
    } else {
      showToast('자동 도착 설정을 못 바꿈: ' + e.message);
    }
  } finally {
    autoBusy.value = false;
  }
}
