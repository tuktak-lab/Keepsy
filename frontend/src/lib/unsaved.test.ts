// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideLeave, hasUnsaved, registerUnsaved, type UnsavedEntry } from './unsaved.ts';

const entry = (ok: boolean, calls: string[]): UnsavedEntry => ({
  save: async () => {
    calls.push('save');
    return ok;
  },
});

test('변경이 없으면 묻지 않고 이동한다', async () => {
  let asked = false;
  assert.equal(await decideLeave([], async () => ((asked = true), 'keep')), true);
  assert.equal(asked, false);
});

test('계속 편집이면 머물고, 저장하지 않고 이동이면 저장 없이 이동한다', async () => {
  const calls: string[] = [];
  assert.equal(await decideLeave([entry(true, calls)], async () => 'keep'), false);
  assert.equal(await decideLeave([entry(true, calls)], async () => 'discard'), true);
  assert.deepEqual(calls, []);
});

test('저장이면 저장에 성공해야 이동하고, 실패하면 머문다', async () => {
  const calls: string[] = [];
  assert.equal(await decideLeave([entry(true, calls)], async () => 'save'), true);
  assert.equal(await decideLeave([entry(true, calls), entry(false, calls)], async () => 'save'), false);
  assert.deepEqual(calls, ['save', 'save', 'save']);
});

test('등록 · 해제', () => {
  assert.equal(hasUnsaved(), false);
  const off = registerUnsaved({ save: async () => true });
  assert.equal(hasUnsaved(), true);
  off();
  assert.equal(hasUnsaved(), false);
});
