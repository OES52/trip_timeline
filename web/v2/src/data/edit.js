// 일정 조정: 체류 ±15분, 건너뛰기, 택시로 가기, 장소 추가·옮기기, 남은 일정 다시 계산 (일정 수정 권한이 있는 사용자만)
//  서버(Apps Script)가 시트를 고치거나 다시 계산해서 일정 전체를 돌려줌. 10~30초 걸리고, 연결이 꼭 있어야 해서 대기열에 안 넣음
import { signal } from '@preact/signals';
import { raw, view, user, ops, showToast, openDialog, markWritten } from './store.js';
import { writeCache } from './cache.js';
import { call, ApiError } from './api.js';
import { getPin, previewBlocks, flush } from './records.js';
import { vk, reapplyAnchor } from '../lib/trip.js';
import { pendingBlocks, renumbers } from '../lib/reorder.js';

/** 지금 다시 계산 중인 조정 { key, label } 또는 null. 그동안 다른 조정 버튼은 막음 */
export const editing = signal(null);

export function canEdit() { const u = user.value; return !!(u && u.canEdit); }

/**
 * 서버 함수 하나 부르고 받은 일정으로 바꿈
 * @param fn 서버 함수 이름  @param args 사용자·PIN 앞까지의 인자  @param key 계산 중 표시용 키
 * @param label 끝나고 알림에 띄울 글 (함수면 받은 일정으로 정함)  @param action 알림 버튼 { label, fn } (없으면 버튼 없음, 함수면 받은 일정으로 정함)
 * @param fail 실패 알림 앞말
 */
async function serverEdit(fn, args, key, label, action, fail) {
  if (!canEdit() || editing.value || previewBlocks()) return false;
  const u = user.value;
  if (navigator.onLine === false) { showToast(fail + ': 연결이 있어야 됨. 연결되면 다시 시도'); return false; }
  if (u.hasPin && !getPin(u.id)) { openDialog({ kind: 'pin', id: u.id, error: '' }); return false; }
  editing.value = { key, label };
  const before = view.value;
  try {
    const data = await call(fn, args.concat([u.id, getPin(u.id)]));
    take(data);
    const kept = fn !== 'editPlan' || (await relive(before, u));
    showToast((typeof label === 'function' ? label(data) : label) + (kept ? '' : ' · 남은 일정 다시 계산은 못 함. 위쪽 버튼으로 다시'),
      (typeof action === 'function' ? action(data) : action) || null);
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

function take(data) {
  if (data && data.points) { raw.value = data; markWritten(); writeCache(data); }
}

/**
 * 일정을 고치면 서버가 그날 실시간 계산을 버려서 시각이 원래 계획으로 돌아감 → 마지막 기록 기준으로 바로 다시 계산
 *  @returns 실패하면 false (일정은 이미 고쳐졌으니 고치기 자체는 성공)
 */
async function relive(before, u) {
  for (const date of Object.keys((before && before.live) || {})) {
    const anchor = reapplyAnchor(before, view.value, date);
    if (!anchor) continue;
    editing.value = { key: replanKey(date), label: '' };
    try { take(await call('replanDay', [date, anchor, u.id, getPin(u.id)])); }
    catch (e) { return false; }
  }
  return true;
}

/**
 * @param key 일정 점 키  @param op 'stay' | 'skip' | 'unskip' | 'taxi'
 * @param label 끝나고 알림에 띄울 글  @param undo 되돌리기로 할 조정 { op, value, label } (없으면 버튼 없음)
 */
export async function editPlan(key, op, value, label, undo) {
  if (renumbers(op) && !(await readyToReorder())) return false;   // 건너뛰기·되돌리기도 번호가 바뀜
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

/* ── 장소 추가 · 옮기기 ──
 *  서버가 그날 번호를 1, 2, 3으로 다시 매기고 기록(지출·도장·도착)을 새 번호로 옮김
 *  폰에 안 보낸 기록이 있으면 옛 번호로 나중에 도착해 엉뚱한 장소에 붙으니 먼저 보내고, 남아 있으면 멈춤 */

async function readyToReorder() {
  if (!canEdit() || editing.value || previewBlocks()) return false;
  if (!pendingBlocks(ops.value)) return true;
  await flush(true);
  if (!pendingBlocks(ops.value)) return true;
  showToast('아직 안 보낸 기록이 있어서 일정을 못 바꿈. 연결되면 다시');
  return false;
}

/** 서버가 준 되돌리기(edit.undo)로 알림 버튼 */
const undoButton = doneLabel => data => {
  const u = data && data.edit && data.edit.undo;
  return u ? { label: '되돌리기', fn: () => editPlan(u.key, u.op, u.value, doneLabel) } : null;
};

/**
 * p 뒤에 장소 추가
 * @param spec { place: { key } | { text }, activity, stay, mode, amount }
 */
export async function addStop(p, spec) {
  if (!(await readyToReorder())) return false;
  return serverEdit('editPlan', [vk(p), 'add', spec], vk(p),
    data => {
      const e = data && data.edit;
      const np = e && data.points ? data.points.find(x => vk(x) === e.key) : null;
      return (np ? np.place : '새 장소') + ' 추가' + (e && e.found ? ' · ' + e.found : '');
    },
    undoButton('추가 되돌림'), '장소 추가 못 함');
}

/**
 * p를 target 자리로 옮김
 * @param target { date, after: 그 날 순서 | null(맨 끝) }  @param name 알림에 쓸 이름
 */
export async function moveStop(p, target, name) {
  if (!(await readyToReorder())) return false;
  const label = (name || p.place) + ' 옮김';
  return serverEdit('editPlan', [vk(p), 'move', target], vk(p), label, undoButton((name || p.place) + ' 원래 자리로'), '옮기지 못 함');
}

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
