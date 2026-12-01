import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueText, matchRow } from './consentReconfirm.ts';

test('기한 전이면 남은 날을 D-N으로', () => {
  assert.deepEqual(dueText('2026-12-25', '2026-11-25'), { text: 'D-30', overdue: false });
  assert.deepEqual(dueText('2026-11-26', '2026-11-25'), { text: 'D-1', overdue: false });
});

test('기한 당일과 지난 뒤는 overdue', () => {
  assert.deepEqual(dueText('2026-11-25', '2026-11-25'), { text: '오늘 기한', overdue: true });
  assert.deepEqual(dueText('2026-11-20', '2026-11-25'), { text: '5일 지남', overdue: true });
});

test('해가 바뀌어도 일수로 센다', () => {
  assert.deepEqual(dueText('2027-01-01', '2026-12-31'), { text: 'D-1', overdue: false });
});

test('동의 재확인 검색 (#541): 숫자면 번호, 아니면 이름, 빈칸이면 모두', () => {
  const r = { name: '김모의', phone: '010-****-1234' };
  assert.equal(matchRow(r, ''), true);
  assert.equal(matchRow(r, '  '), true);
  assert.equal(matchRow(r, '모의'), true);
  assert.equal(matchRow(r, '이예시'), false);
  assert.equal(matchRow(r, '1234'), true);
  assert.equal(matchRow(r, '5678'), false);
});
