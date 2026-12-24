import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { viewFor, withoutBookings } from './view.mjs';

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const auth = [{ id: 'A', pin: sha('1234') }, { id: 'Guest', pin: '' }];

test('viewFor: PIN이 맞는 사람만 예약까지', () => {
  assert.equal(viewFor(auth, 'A', '1234'), 'full');
  assert.equal(viewFor(auth, 'A', '9999'), 'bad');
});

test('viewFor: 이름만 대거나, PIN이 없는 사용자이거나, 없는 사용자면 예약 없이', () => {
  assert.equal(viewFor(auth, '', ''), 'guest');
  assert.equal(viewFor(auth, 'A', ''), 'guest');
  assert.equal(viewFor(auth, 'Guest', ''), 'guest');
  assert.equal(viewFor(auth, 'Guest', '1234'), 'guest');   // 시트에 PIN이 비어 있으면 무엇을 넣어도
  assert.equal(viewFor(auth, 'X', '1234'), 'guest');
});

test('viewFor: PIN 목록을 아직 못 받았으면 모름 (예약이 없는 것처럼 보내지 않게)', () => {
  assert.equal(viewFor(null, 'A', '1234'), 'wait');
  assert.equal(viewFor(null, '', ''), 'guest');
});

test('withoutBookings: 예약만 빼고 원본은 그대로', () => {
  const d = { points: [1], bookings: [{ no: 'X1' }], _v: 'v' };
  assert.deepEqual(withoutBookings(d), { points: [1], bookings: [], bookingsLocked: true, _v: 'v' });
  assert.equal(d.bookings.length, 1);
});
