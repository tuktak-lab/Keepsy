// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jointTotal, periodQuery, revenueParts, revisitDelta, revisitRate, shareOf, type JointPayment, type StaffAnalytics } from './analytics.ts';

test('jointTotal: 공동 시술 결제 목록 합계 (나누지 않은 전액), 빈 목록은 0', () => {
  const p = (id: number, amount: number): JointPayment => ({
    id, paidAt: '2026-12-01T14:00:00', amount, reservationId: id, customerId: null, customerName: null, customerDeleted: false,
    staff: [{ id: 1, name: '원장' }, { id: 2, name: '스탭' }],
  });
  assert.equal(jointTotal([p(1, 100000), p(2, 50000)]), 150000);
  assert.equal(jointTotal([]), 0);
});

test('periodQuery: 고정 기간은 period만, 직접 지정은 날짜 검사', () => {
  assert.equal(periodQuery('THIS_MONTH', '', ''), 'period=THIS_MONTH');
  assert.equal(periodQuery('CUSTOM', '2026-11-01', '2026-11-30'), 'period=CUSTOM&from=2026-11-01&to=2026-11-30');
  assert.equal(periodQuery('CUSTOM', '2026-11-01', '2026-11-01'), 'period=CUSTOM&from=2026-11-01&to=2026-11-01');
  assert.equal(periodQuery('CUSTOM', '', '2026-11-30'), null);
  assert.equal(periodQuery('CUSTOM', '2026-12-01', '2026-11-30'), null);
});

const staffData = (over: Partial<StaffAnalytics> = {}): StaffAnalytics => ({
  from: '2026-12-01',
  to: '2026-12-31',
  revenue: 90000,
  attributedRevenue: 70000,
  jointRevenue: 20000,
  staff: [
    { id: 1, name: '원장', owner: true, status: 'ACTIVE', revenue: 50000, serviceCount: 3, visitCount: 2, customerCount: 2 },
    { id: 2, name: '스탭', owner: false, status: 'INACTIVE', revenue: 20000, serviceCount: 1, visitCount: 1, customerCount: 0 },
  ],
  ...over,
});

test('revenueParts: 직원별 귀속 다음에 공동 시술, 합계가 매장 매출과 같다', () => {
  const parts = revenueParts(staffData());
  assert.deepEqual(parts.map((p) => p.kind), ['staff', 'staff', 'joint']);
  assert.equal(parts.reduce((a, p) => a + p.amount, 0), 90000);
});

test('revenueParts: 0원인 공동 시술 줄은 뺀다 (직원 줄은 0원이어도 남긴다)', () => {
  const d = staffData({ revenue: 0, attributedRevenue: 0, jointRevenue: 0 });
  d.staff = d.staff.map((s) => ({ ...s, revenue: 0 }));
  assert.deepEqual(revenueParts(d).map((p) => p.kind), ['staff', 'staff']);
});

test('shareOf: 전체 매출 0원이면 null, 아니면 소수 첫째 자리 %', () => {
  assert.equal(shareOf(0, 0), null);
  assert.equal(shareOf(50000, 0), null);
  assert.equal(shareOf(1, 3), 33.3);
  assert.equal(shareOf(20000, 100000), 20);
});

test('revisitRate: 평가 대상 0이면 null(집계 전), 0건은 0%', () => {
  assert.equal(revisitRate(0, 0), null);
  assert.equal(revisitRate(0, 4), 0);
  assert.equal(revisitRate(2, 3), 66.7);
});

test('revisitDelta: 한쪽이라도 평가 대상 0이면 null, 직전 0%는 정상 증감', () => {
  assert.equal(revisitDelta(1, 2, 0, 0), null);
  assert.equal(revisitDelta(0, 0, 1, 2), null);
  assert.equal(revisitDelta(1, 2, 0, 3), 50);
  assert.equal(revisitDelta(1, 4, 1, 2), -25);
  assert.equal(revisitDelta(2, 3, 1, 3), 33.3);
});
