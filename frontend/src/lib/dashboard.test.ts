// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookedCount, closedDays, isActive, ratioText } from './dashboard.ts';

test('bookedCount: 확정 + 완료만 센다', () => {
  assert.equal(bookedCount({ CONFIRMED: 3, COMPLETED: 2, CANCELED: 4, NO_SHOW: 1 }), 5);
});

test('isActive: 취소 · 노쇼는 오늘 예약 목록에서 뺀다', () => {
  assert.deepEqual(['CONFIRMED', 'COMPLETED', 'CANCELED', 'NO_SHOW'].map(isActive), [true, true, false, false]);
});

test('ratioText: 소수 첫째 자리 %', () => {
  assert.equal(ratioText(0.42857), '42.9%');
  assert.equal(ratioText(0), '0%');
  assert.equal(ratioText(1), '100%');
});

// 이번 주는 일요일부터 (F10 변경 #575)
const WEEK = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];

test('closedDays: 정기 휴무 요일(open null)은 휴무, 요일은 날짜로 찾는다', () => {
  const hours = [
    { dayOfWeek: 'MONDAY', open: null },
    { dayOfWeek: 'TUESDAY', open: '10:00' },
    { dayOfWeek: 'SUNDAY', open: null },
  ];
  assert.deepEqual(closedDays(WEEK, hours, []), [true, true, false, false, false, false, false]);
});

test('closedDays: 매장 임시 휴무일은 휴무, 스탭 한 명의 휴무는 아니다', () => {
  const dayOffs = [
    { date: '2026-12-01', staffId: null },
    { date: '2026-12-02', staffId: 3 },
  ];
  assert.deepEqual(closedDays(WEEK, [], dayOffs), [false, false, true, false, false, false, false]);
});
