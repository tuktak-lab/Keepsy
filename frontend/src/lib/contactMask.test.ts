// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactKey, keepArrivedPhone } from './contactMask.ts';

const staff = (id: number, owner = false) => ({ id, name: '모의', owner });

test('contactKey: 공용이면 public, PIN이면 인증 스탭, 잠기면 null', () => {
  assert.equal(contactKey(null), null);
  assert.equal(contactKey({ features: { CONTACT_FULL: 'PUBLIC' }, pinStaff: null }), 'public');
  assert.equal(contactKey({ features: { CONTACT_FULL: 'PIN' }, pinStaff: staff(3) }), 'pin:3');
  assert.equal(contactKey({ features: { CONTACT_FULL: 'PIN' }, pinStaff: null }), null); // 잠금 · 만료
  assert.equal(contactKey({ features: { CONTACT_FULL: 'OWNER_PIN' }, pinStaff: staff(3, false) }), null);
  assert.equal(contactKey({ features: { CONTACT_FULL: 'OWNER_PIN' }, pinStaff: staff(1, true) }), 'pin:1');
});

test('늦게 도착한 번호: 잠긴 뒤에는 버리고, 같은 인증이면 받는다', () => {
  assert.equal(keepArrivedPhone('pin:3', null), false); // 잠금 뒤 도착
  assert.equal(keepArrivedPhone('pin:3', 'pin:3'), true);
  assert.equal(keepArrivedPhone('pin:3', 'pin:4'), false); // 다른 스탭으로 바뀜
  assert.equal(keepArrivedPhone(null, 'pin:3'), true); // PIN 창에서 인증한 뒤 도착
  assert.equal(keepArrivedPhone(null, null), false);
  assert.equal(keepArrivedPhone('public', 'public'), true);
});
