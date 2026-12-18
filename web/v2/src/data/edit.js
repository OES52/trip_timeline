// 일정 조정: 체류 ±15분, 건너뛰기, 택시로 가기, 남은 일정 다시 계산 (일정 수정 권한이 있는 사용자만)
//  서버(Apps Script)가 시트를 고치거나 다시 계산해서 일정 전체를 돌려줌. 10~30초 걸리고, 연결이 꼭 있어야 해서 대기열에 안 넣음
import { signal } from '@preact/signals';
import { raw, user, showToast, openDialog } from './store.js';
import { writeCache } from './cache.js';
import { call, ApiError } from './api.js';
import { getPin, previewBlocks } from './records.js';
import { vk } from '../lib/trip.js';

/** 지금 다시 계산 중인 조정 { key, label } 또는 null. 그동안 다른 조정 버튼은 막음 */
export const editing = signal(null);

export function canEdit() { const u = user.value; return !!(u && u.canEdit); }

/**
 * 서버 함수 하나 부르고 받은 일정으로 바꿈
 * @param fn 서버 함수 이름  @param args 사용자·PIN 앞까지의 인자  @param key 계산 중 표시용 키
 * @param label 끝나고 알림에 띄울 글  @param action 알림 버튼 { label, fn } (없으면 버튼 없음)  @param fail 실패 알림 앞말
 */
async function serverEdit(fn, args, key, label, action, fail) {
  if (!canEdit() || editing.value || previewBlocks()) return false;
  const u = user.value;
  if (navigator.onLine === false) { showToast(fail + ': 연결이 있어야 됨. 연결되면 다시 시도'); return false; }
  if (u.hasPin && !getPin(u.id)) { openDialog({ kind: 'pin', id: u.id, error: '' }); return false; }
  editing.value = { key, label };
  try {
    const data = await call(fn, args.concat([u.id, getPin(u.id)]));
    if (data && data.points) { raw.value = data; writeCache(data); }
    showToast(label, action || null);
    return true;
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0;
    if (status === 403 && /PIN/.test(e.message)) openDialog({ kind: 'pin', id: u.id, error: 'PIN이 바뀐 것 같음. 다시 입력한 뒤 다시 시도' });
    else showToast(fail + ': ' + (status === 0 ? '서버에 연결 안 됨' : e.message));
    return false;
  } finally {
    editing.value = null;
  }
}

/**
 * @param key 일정 점 키  @param op 'stay' | 'skip' | 'unskip' | 'taxi'
 * @param label 끝나고 알림에 띄울 글  @param undo 되돌리기로 할 조정 { op, value, label } (없으면 버튼 없음)
 */
export function editPlan(key, op, value, label, undo) {
  return serverEdit('editPlan', [key, op, value], key, label,
    undo ? { label: '되돌리기', fn: () => editPlan(key, undo.op, undo.value, undo.label) } : null, '일정 조정 못 함');
}

/* 화면에서 부르는 것 */
export const changeStay = (p, name, d) =>
  editPlan(vk(p), 'stay', d, name + ' 체류 ' + (d > 0 ? '+' : '−') + Math.abs(d) + '분', { op: 'stay', value: -d, label: name + ' 체류 되돌림' });
export const skipStop = (p, name) =>
  editPlan(vk(p), 'skip', 0, name + ' 건너뜀', { op: 'unskip', value: 0, label: name + ' 되돌림' });
export const setTaxi = (s, on) =>
  editPlan(s.date + '#' + s.fromOrder, 'taxi', on ? 1 : 0, on ? '택시로 바꿈' : '원래 이동수단으로 되돌림', { op: 'taxi', value: on ? 0 : 1, label: '되돌림' });

/* ── 남은 일정 다시 계산 (도착 기록 기준) ──
 *  서버가 기준 장소의 실제 시각부터 그날 남은 장소 시각과 대중교통 경로(그 시각 시간표)를 다시 맞춤
 *  일정 시트는 그대로 두고 따로 저장 → 일행 모두 새 시각으로 보임, "원래 계획으로"로 언제든 되돌림 */

/** 다시 계산 중 표시용 키 */
export const replanKey = date => 'replan:' + date;

const anchorText = a => (a.depart ? '종료 ' + a.depart : '도착 ' + a.arrive);

/**
 * @param date 날짜  @param anchor { order, arrive, depart } 기준 장소와 실제 시각 (replanAnchor)  @param name 기준 장소 이름
 */
export function replanDay(date, anchor, name) {
  return serverEdit('replanDay', [date, anchor], replanKey(date), '남은 일정 다시 계산함 (' + name + ' ' + anchorText(anchor) + ' 기준)',
    { label: '원래 계획으로', fn: () => revertReplan(date) }, '다시 계산 못 함');
}

/** 그날 실시간 계산을 지우고 원래 계획으로. 되돌리기 = 같은 기준으로 다시 적용 */
export function revertReplan(date) {
  const lv = raw.value && raw.value.live ? raw.value.live[date] : null;
  const again = lv ? { order: lv.order, arrive: lv.arrive, depart: lv.depart || '' } : null;
  return serverEdit('replanDay', [date, null], replanKey(date), '원래 계획으로 되돌림',
    again ? { label: '다시 적용', fn: () => serverEdit('replanDay', [date, again], replanKey(date), '실시간 일정 다시 적용함', null, '다시 계산 못 함') } : null,
    '되돌리지 못 함');
}
