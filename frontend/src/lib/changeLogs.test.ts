// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHANGED, EMPTY_FILTER, actionLabel, changeLogPath, diffRows, formatValue, pageCount, targetLabel, validateFilter } from './changeLogs.ts';

test('조회 주소: 빈 조건은 빼고 페이지 · 크기는 늘 붙인다', () => {
  assert.equal(changeLogPath(EMPTY_FILTER, 0), '/api/change-logs?page=0&size=20');
  assert.equal(
    changeLogPath({ from: '2026-11-01', to: '2026-11-30', staffId: '3', targetType: 'PAYMENT', action: 'CANCEL' }, 2, 10),
    '/api/change-logs?from=2026-11-01&to=2026-11-30&staffId=3&targetType=PAYMENT&action=CANCEL&page=2&size=10',
  );
});

test('기간이 거꾸로면 막는다', () => {
  assert.ok(validateFilter({ ...EMPTY_FILTER, from: '2026-11-02', to: '2026-11-01' }));
  assert.equal(validateFilter({ ...EMPTY_FILTER, from: '2026-11-01', to: '2026-11-01' }), null);
  assert.equal(validateFilter({ ...EMPTY_FILTER, from: '2026-11-01' }), null);
});

test('값 표시: 없음은 -, 숨긴 값은 변경됨, 목록은 쉼표', () => {
  assert.equal(formatValue(null), '-');
  assert.equal(formatValue(undefined), '-');
  assert.equal(formatValue(CHANGED), '변경됨');
  assert.equal(formatValue(true), '예');
  assert.equal(formatValue(['NAIL', 'LASH']), 'NAIL, LASH');
  assert.equal(formatValue([]), '-');
  assert.equal(formatValue(12000), '12000');
  assert.equal(formatValue('010-****-0001'), '010-****-0001');
});

test('변경 전후 줄: 두 쪽 필드를 합치고, 없는 쪽은 -', () => {
  assert.deepEqual(diffRows({ before: { amount: 10000 }, after: { amount: 12000, method: 'CARD' } }), [
    { field: 'amount', before: '10000', after: '12000' },
    { field: 'method', before: '-', after: 'CARD' },
  ]);
  assert.deepEqual(diffRows({ before: null, after: { name: CHANGED } }), [{ field: 'name', before: '-', after: '변경됨' }]);
  assert.deepEqual(diffRows({ before: { date: '2026-12-01' }, after: null }), [{ field: 'date', before: '2026-12-01', after: '-' }]);
});

test('라벨: 아는 값은 번역, 모르는 값은 그대로', () => {
  assert.equal(targetLabel('PAYMENT'), '결제');
  assert.equal(targetLabel('NEW_TYPE'), 'NEW_TYPE');
  assert.equal(actionLabel('NO_SHOW'), '노쇼');
  assert.equal(actionLabel('OTHER'), 'OTHER');
});

test('페이지 수: 0건이어도 1쪽', () => {
  assert.equal(pageCount(0), 1);
  assert.equal(pageCount(20), 1);
  assert.equal(pageCount(21), 2);
});
