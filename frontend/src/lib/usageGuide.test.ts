import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE_STEPS, availableSteps, currentTab, guideSelector } from './usageGuide.ts';
import { ko } from './messages/ko.ts';
import { en } from './messages/en.ts';

test('7개 탭(사이드바 메뉴 id)마다 단계가 있다', () => {
  assert.deepEqual(Object.keys(GUIDE_STEPS).sort(), ['customers', 'dashboard', 'insights', 'performance', 'schedule', 'settings', 'campaigns'].sort());
  // 성과 분석은 「전체 매출」 4단계 + 「직원별 성과」 6단계라 10단계까지 (#612 후속), 나머지는 3~5단계
  for (const [menu, steps] of Object.entries(GUIDE_STEPS)) assert.ok(steps.length >= 3 && steps.length <= (menu === 'performance' ? 10 : 5), menu);
});

test('성과 분석: 지금 탭이 아닌 단계는 확인하지 않고 남겨 둔다 (가이드가 탭을 바꿔 보여 줌)', () => {
  const overallOnly = new Set(['analytics-period', 'analytics-kpis', 'analytics-revisit', 'analytics-campaigns']);
  const steps = availableSteps('performance', (t) => overallOnly.has(t), '#overall');
  assert.equal(steps.length, 10);
  assert.ok(steps.slice(4).every((s) => s.tab === '#staff'));
  // 직원별 성과 탭에서 시작해도 전체 매출 단계는 남고, 지금 탭에 없는 직원별 대상은 빠진다
  const fromStaff = availableSteps('performance', (t) => t === 'analytics-period' || t === 'analytics-staff-kpis', '#staff');
  assert.deepEqual(fromStaff.map((s) => s.target), ['analytics-period', 'analytics-kpis', 'analytics-revisit', 'analytics-campaigns', 'analytics-staff-kpis']);
});

test('성과 분석: 지금 화면에 보이는 단계가 없으면(잠긴 화면) 다른 탭 단계도 내지 않는다', () => {
  assert.deepEqual(availableSteps('performance', () => false, '#overall'), []);
});

test('currentTab: #staff만 직원별 성과, 나머지는 전체 매출', () => {
  assert.equal(currentTab('#staff'), '#staff');
  assert.equal(currentTab(''), '#overall');
  assert.equal(currentTab('#overall'), '#overall');
});

test('강조 대상 이름은 겹치지 않고, 문구는 한국어 · 영어 모두 있다', () => {
  const targets = Object.values(GUIDE_STEPS).flat().map((s) => s.target);
  assert.equal(new Set(targets).size, targets.length);
  for (const s of Object.values(GUIDE_STEPS).flat()) {
    assert.ok(ko[s.title] && ko[s.body] && en[s.title] && en[s.body], s.target);
  }
});

test('화면에 없는 대상은 건너뛰고 순서는 그대로', () => {
  const steps = availableSteps('customers', (t) => t !== 'customers-detail' && t !== 'customers-search');
  assert.deepEqual(steps.map((s) => s.target), ['customers-actions', 'customers-list']);
});

test('대상이 하나도 없거나 모르는 탭이면 빈 목록 (오류 없음)', () => {
  assert.deepEqual(availableSteps('settings', () => false), []);
  assert.deepEqual(availableSteps('unknown', () => true), []);
});

test('선택자는 data-guide 속성', () => {
  assert.equal(guideSelector('dashboard-kpis'), '[data-guide="dashboard-kpis"]');
});
