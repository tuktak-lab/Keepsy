// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TIMEOUT, expiryDelay, formatRemaining, remainingSeconds } from './pinTimer.ts';

const now = Date.parse('2026-12-01T10:00:00+09:00');

test('만료 타이머는 만료 0.5초 뒤, 지난 만료는 바로', () => {
  assert.equal(expiryDelay('2026-12-01T10:10:00+09:00', now), 600_500);
  assert.equal(expiryDelay('2026-12-01T09:59:00+09:00', now), 0);
});

test('만료 타이머는 setTimeout 최대값을 넘지 않는다 (#545)', () => {
  assert.equal(expiryDelay('2027-12-01T10:00:00+09:00', now), MAX_TIMEOUT);
});

test('남은 시간은 올림한 초, 지나면 0', () => {
  assert.equal(remainingSeconds('2026-12-01T10:10:00+09:00', now), 600);
  assert.equal(remainingSeconds('2026-12-01T10:00:00.200+09:00', now), 1);
  assert.equal(remainingSeconds('2026-12-01T09:59:00+09:00', now), 0);
});

test('남은 시간 표시는 분:초', () => {
  assert.equal(formatRemaining(600), '10:00');
  assert.equal(formatRemaining(545), '9:05');
  assert.equal(formatRemaining(0), '0:00');
});
