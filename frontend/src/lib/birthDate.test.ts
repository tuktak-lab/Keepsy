// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { birthInputText, birthText, digits8, isValidBirthDate } from './birthDate.ts';

test('입력칸 표시: 숫자를 칠수록 하이픈이 붙고, 저장 값은 숫자 8자리 그대로', () => {
  assert.equal(birthInputText(''), '');
  assert.equal(birthInputText('1995'), '1995'); // 4자리까지는 하이픈 없음 (지울 때 하이픈에서 멈추지 않게)
  assert.equal(birthInputText('19951'), '1995-1');
  assert.equal(birthInputText('199511'), '1995-11');
  assert.equal(birthInputText('1995111'), '1995-11-1');
  assert.equal(birthInputText('19951111'), '1995-11-11');
  assert.equal(birthInputText('1995-11-11'), '1995-11-11'); // 하이픈 붙은 값을 붙여 넣어도 그대로
  assert.equal(digits8('1995-11-11'), '19951111'); // 보내는 값은 숫자만
  assert.equal(digits8('1995-11-112'), '19951111'); // 8자리 넘게는 받지 않음
});

const today = { year: 2026, month: 12, day: 3 };

test('입력은 숫자만 8자리까지', () => {
  assert.equal(digits8('2005-11-11'), '20051111');
  assert.equal(digits8('200511111'), '20051111');
  assert.equal(digits8('가나다'), '');
});

test('실제 있는 날짜만: 8자리 · 없는 날짜 · 윤년', () => {
  assert.equal(isValidBirthDate('20051111', today), true);
  assert.equal(isValidBirthDate('2005111', today), false); // 7자리
  assert.equal(isValidBirthDate('20050230', today), false); // 없는 날짜
  assert.equal(isValidBirthDate('20051301', today), false); // 13월
  assert.equal(isValidBirthDate('20000229', today), true); // 윤년
  assert.equal(isValidBirthDate('19000229', today), false); // 1900은 윤년이 아님
});

test('범위: 1900-01-01 ~ 오늘', () => {
  assert.equal(isValidBirthDate('19000101', today), true);
  assert.equal(isValidBirthDate('18991231', today), false);
  assert.equal(isValidBirthDate('20261203', today), true); // 오늘
  assert.equal(isValidBirthDate('20261204', today), false); // 내일
  assert.equal(isValidBirthDate('20270101', today), false);
});

test('상세 표시: 생년월일 > 연도만 > 없음', () => {
  assert.equal(birthText('19951111', 1995), '1995.11.11');
  assert.equal(birthText(null, 1995), '1995'); // 연도만 있는 기존 고객
  assert.equal(birthText(null, null), null);
  assert.equal(birthText(undefined, undefined), null);
});
