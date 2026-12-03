// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageBlock } from './pager.ts';

test('pageBlock: 5개씩 묶고 [다음]은 다음 묶음 첫 페이지, [이전]은 이전 묶음 첫 페이지', () => {
  assert.deepEqual(pageBlock(0, 15), { numbers: [0, 1, 2, 3, 4], prev: null, next: 5 });
  assert.deepEqual(pageBlock(3, 15), { numbers: [0, 1, 2, 3, 4], prev: null, next: 5 });
  assert.deepEqual(pageBlock(5, 15), { numbers: [5, 6, 7, 8, 9], prev: 0, next: 10 });
  assert.deepEqual(pageBlock(14, 15), { numbers: [10, 11, 12, 13, 14], prev: 5, next: null });
});

test('pageBlock: 마지막 묶음이 덜 차면 있는 페이지까지만, 한 묶음뿐이면 이전 · 다음 없음', () => {
  assert.deepEqual(pageBlock(6, 7), { numbers: [5, 6], prev: 0, next: null });
  assert.deepEqual(pageBlock(1, 3), { numbers: [0, 1, 2], prev: null, next: null });
});
