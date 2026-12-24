// 누구에게 예약(예약번호·티켓 링크)까지 보낼지. 화면에서만 가리면 데이터는 그 폰에 그대로 가므로 여기서 뺌
import crypto from 'node:crypto';

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

/**
 * @param auth 사용자별 PIN 해시 [{ id, pin }] (PIN이 없는 사용자는 ''). 아직 못 받았으면 null
 * @returns 'full' 예약까지 / 'guest' 예약 빼고 / 'bad' PIN이 틀림 / 'wait' PIN이 맞는지 아직 모름
 */
export function viewFor(auth, user, pin) {
  if (!user || !pin) return 'guest';
  if (!auth) return 'wait';
  const u = auth.find(x => x.id === user);
  if (!u || !u.pin) return 'guest';
  return sha256(pin) === u.pin ? 'full' : 'bad';
}

/** 예약을 뺀 데이터. bookingsLocked: 화면이 "예약이 없음"과 "PIN이 없어서 못 받음"을 가리게 */
export function withoutBookings(data) {
  return Object.assign({}, data, { bookings: [], bookingsLocked: true });
}
