// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPhone } from './phone.ts';

test('휴대폰: 입력하는 동안에도 010-0000-0000 모양으로 하이픈이 붙는다', () => {
  assert.equal(formatPhone('010'), '010');
  assert.equal(formatPhone('0105'), '010-5');
  assert.equal(formatPhone('0105555'), '010-5555');
  assert.equal(formatPhone('01055555'), '010-5555-5');
  assert.equal(formatPhone('01055555555'), '010-5555-5555');
});

test('하이픈 · 공백을 섞어 넣거나 붙여 넣어도 숫자만 보고 다시 맞춘다', () => {
  assert.equal(formatPhone('010-5555-5555'), '010-5555-5555');
  assert.equal(formatPhone('010 5555 5555'), '010-5555-5555');
  assert.equal(formatPhone('010-55555555'), '010-5555-5555');
  assert.equal(formatPhone('010-5555-'), '010-5555');
});

test('자리 수를 넘는 숫자 · 숫자가 아닌 글자는 버린다', () => {
  assert.equal(formatPhone('010555555559'), '010-5555-5555');
  assert.equal(formatPhone('abc'), '');
  assert.equal(formatPhone(''), '');
});

test('서울 02: 02-000-0000 · 02-0000-0000', () => {
  assert.equal(formatPhone('02'), '02');
  assert.equal(formatPhone('02123'), '02-123');
  assert.equal(formatPhone('0212345'), '02-123-45');
  assert.equal(formatPhone('021234567'), '02-123-4567');
  assert.equal(formatPhone('0212345678'), '02-1234-5678');
});

test('지역 · 080: 031-000-0000 · 031-0000-0000 · 080-000-0000', () => {
  assert.equal(formatPhone('0311234567'), '031-123-4567');
  assert.equal(formatPhone('03112345678'), '031-1234-5678');
  assert.equal(formatPhone('0801234567'), '080-123-4567');
});

test('대표번호: 1588-0000', () => {
  assert.equal(formatPhone('1588'), '1588');
  assert.equal(formatPhone('15881234'), '1588-1234');
  assert.equal(formatPhone('158812345'), '1588-1234');
});
