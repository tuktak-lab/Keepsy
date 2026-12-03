// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countBytes, countChars, disallowedVariables, MAX_BODY_CHARS, messageKind, SEND_MAX_BYTES } from './messageTemplate.ts';

test('바이트: ASCII 1, 한글 2, 줄바꿈 1', () => {
  assert.equal(countBytes('abc'), 3);
  assert.equal(countBytes('안녕'), 4);
  assert.equal(countBytes('a\r\nb'), 3);
  assert.equal(countBytes('a\nb'), 3);
});

test('글자 수 (#639): 한글 · 영문 · 이모지 모두 1자, 줄바꿈 \\r\\n도 1자', () => {
  assert.equal(countChars('abc'), 3);
  assert.equal(countChars('안녕'), 2);
  assert.equal(countChars('👍'), 1); // 서로게이트 쌍이어도 한 글자
  assert.equal(countChars('안녕👍a'), 4);
  assert.equal(countChars('a\r\nb'), 3);
  assert.equal(countChars(''), 0);
});

test('글자 수 경계 (#639): 2,000자까지 입력, 한글 1,001자부터는 발송 길이 2,000바이트를 넘는다', () => {
  assert.equal(MAX_BODY_CHARS, 2000);
  assert.ok(countChars('가'.repeat(2000)) <= MAX_BODY_CHARS);
  assert.ok(countChars('가'.repeat(2001)) > MAX_BODY_CHARS);
  assert.ok(countChars('a'.repeat(2000)) <= MAX_BODY_CHARS && countBytes('a'.repeat(2000)) <= SEND_MAX_BYTES);
  assert.equal(countBytes('가'.repeat(1000)), SEND_MAX_BYTES);
  assert.ok(countBytes('가'.repeat(1001)) > SEND_MAX_BYTES);
});

test('메시지 종류: 동의 재확인만 안내', () => {
  assert.equal(messageKind('CONSENT_RECONFIRM'), 'INFO');
  assert.equal(messageKind('ETC'), 'AD');
});

test('용도별 변수', () => {
  assert.deepEqual(disallowedVariables('{고객명}님 {최근시술} {경과일}일', 'REVISIT'), []);
  assert.deepEqual(disallowedVariables('{고객명} {동의일} {동의일}', 'REVISIT'), ['동의일']);
  assert.deepEqual(disallowedVariables('{동의일} {야간광고동의} {경과일}', 'CONSENT_RECONFIRM'), ['경과일']);
  assert.deepEqual(disallowedVariables('{이름}', 'ETC'), ['이름']);
});
