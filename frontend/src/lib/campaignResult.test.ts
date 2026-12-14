// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failureText, rateText, revenuePath } from './campaignResult.ts';
import { loadLocale, setLocale } from './i18n.ts';

await loadLocale('en');

test('revenuePath: 고객 ID가 있으면 쉼표로 이어 붙이고, 없으면 캠페인 합계만', () => {
  assert.equal(revenuePath(7), '/api/campaigns/7/revenue');
  assert.equal(revenuePath(7, []), '/api/campaigns/7/revenue');
  assert.equal(revenuePath(7, [3, 1, 2]), '/api/campaigns/7/revenue?customerIds=3,1,2');
});

test('rateText: 소수 첫째 자리 %, 분모 0이면 null', () => {
  assert.equal(rateText(3, 12), '25%');
  assert.equal(rateText(1, 3), '33.3%');
  assert.equal(rateText(0, 5), '0%');
  assert.equal(rateText(0, 0), null);
});

test('failureText: 가상 발송기 · 발송 시점 제외 실패 사유는 화면 언어로, 모르는 사유는 그대로', () => {
  setLocale('en');
  assert.equal(failureText('번호 형식 오류'), 'Invalid phone number');
  assert.equal(failureText('가상 발송 실패'), 'Virtual send failed');
  assert.equal(failureText('마케팅 동의 철회'), 'Marketing consent withdrawn');
  assert.equal(failureText('삭제된 고객'), 'Deleted customer');
  assert.equal(failureText('발송 불가'), 'Cannot be sent');
  assert.equal(failureText('재발송 제한'), 'Resend limit');
  assert.equal(failureText('야간 광고 동의 없음'), 'No night-time ad consent');
  assert.equal(failureText('새 사유'), '새 사유');
  setLocale('ko');
  assert.equal(failureText('번호 형식 오류'), '번호 형식 오류');
  assert.equal(failureText('마케팅 동의 철회'), '마케팅 동의 철회');
});
