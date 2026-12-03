// 탭별 사용 가이드 (#468). 상단바 [사용 가이드]가 지금 탭(activeMenu)의 단계를 Driver.js로 차례로 강조한다.
// 강조 대상은 화면의 `data-guide` 속성으로 찾는다 (CSS 클래스 · 문구가 바뀌어도 가이드가 깨지지 않게).
import type { MessageKey } from './messages/ko.ts';

/** tab: 한 화면 안에서 주소 해시로 나뉜 탭(성과 분석 #overall · #staff)의 대상이면 그 해시. 가이드가 그 단계로 갈 때 탭을 바꾼다 */
export type GuideStep = { target: string; title: MessageKey; body: MessageKey; tab?: string };

/** 사이드바 메뉴 id(shellNav.activeMenu) → 그 탭의 안내 단계. 화면에 없는 대상은 실행할 때 건너뛴다 */
export const GUIDE_STEPS: Record<string, GuideStep[]> = {
  dashboard: [
    { target: 'dashboard-kpis', title: 'guide.dashboard.kpis.title', body: 'guide.dashboard.kpis.body' },
    { target: 'dashboard-today', title: 'guide.dashboard.today.title', body: 'guide.dashboard.today.body' },
    { target: 'dashboard-unclosed', title: 'guide.dashboard.unclosed.title', body: 'guide.dashboard.unclosed.body' },
    { target: 'dashboard-care', title: 'guide.dashboard.care.title', body: 'guide.dashboard.care.body' },
  ],
  schedule: [
    { target: 'schedule-new', title: 'guide.schedule.new.title', body: 'guide.schedule.new.body' },
    { target: 'schedule-calendar', title: 'guide.schedule.calendar.title', body: 'guide.schedule.calendar.body' },
    { target: 'schedule-view', title: 'guide.schedule.view.title', body: 'guide.schedule.view.body' },
    { target: 'schedule-grid', title: 'guide.schedule.grid.title', body: 'guide.schedule.grid.body' },
  ],
  customers: [
    { target: 'customers-actions', title: 'guide.customers.actions.title', body: 'guide.customers.actions.body' },
    { target: 'customers-search', title: 'guide.customers.search.title', body: 'guide.customers.search.body' },
    { target: 'customers-list', title: 'guide.customers.list.title', body: 'guide.customers.list.body' },
    { target: 'customers-detail', title: 'guide.customers.detail.title', body: 'guide.customers.detail.body' },
  ],
  insights: [
    { target: 'insights-summary', title: 'guide.insights.summary.title', body: 'guide.insights.summary.body' },
    { target: 'insights-tabs', title: 'guide.insights.tabs.title', body: 'guide.insights.tabs.body' },
    { target: 'insights-action', title: 'guide.insights.action.title', body: 'guide.insights.action.body' },
    { target: 'insights-handling', title: 'guide.insights.handling.title', body: 'guide.insights.handling.body' },
  ],
  campaigns: [
    { target: 'campaigns-actions', title: 'guide.campaigns.actions.title', body: 'guide.campaigns.actions.body' },
    { target: 'campaigns-kpis', title: 'guide.campaigns.kpis.title', body: 'guide.campaigns.kpis.body' },
    { target: 'campaigns-list', title: 'guide.campaigns.list.title', body: 'guide.campaigns.list.body' },
    { target: 'campaigns-detail', title: 'guide.campaigns.detail.title', body: 'guide.campaigns.detail.body' },
  ],
  // 성과 분석: 「전체 매출」 탭 4단계 뒤에 「직원별 성과」 탭 6단계 (#612 후속). 기간은 두 탭 공통
  performance: [
    { target: 'analytics-period', title: 'guide.analytics.period.title', body: 'guide.analytics.period.body' },
    { target: 'analytics-kpis', title: 'guide.analytics.kpis.title', body: 'guide.analytics.kpis.body', tab: '#overall' },
    { target: 'analytics-revisit', title: 'guide.analytics.revisit.title', body: 'guide.analytics.revisit.body', tab: '#overall' },
    { target: 'analytics-campaigns', title: 'guide.analytics.campaigns.title', body: 'guide.analytics.campaigns.body', tab: '#overall' },
    { target: 'analytics-staff-tabs', title: 'guide.analytics.staffTabs.title', body: 'guide.analytics.staffTabs.body', tab: '#staff' },
    { target: 'analytics-staff-kpis', title: 'guide.analytics.staffKpis.title', body: 'guide.analytics.staffKpis.body', tab: '#staff' },
    // 「함께 한 시술」과 「공동 시술 매출」은 헷갈리기 쉬워 카드마다 한 단계씩 따로 짧게 안내한다
    { target: 'analytics-staff-joint', title: 'guide.analytics.staffJoint.title', body: 'guide.analytics.staffJoint.body', tab: '#staff' },
    { target: 'analytics-staff-shared', title: 'guide.analytics.staffShared.title', body: 'guide.analytics.staffShared.body', tab: '#staff' },
    { target: 'analytics-staff-compare', title: 'guide.analytics.staffCompare.title', body: 'guide.analytics.staffCompare.body', tab: '#staff' },
    { target: 'analytics-staff-detail', title: 'guide.analytics.staffDetail.title', body: 'guide.analytics.staffDetail.body', tab: '#staff' },
  ],
  settings: [
    { target: 'settings-nav', title: 'guide.settings.nav.title', body: 'guide.settings.nav.body' },
    { target: 'settings-shop', title: 'guide.settings.shop.title', body: 'guide.settings.shop.body' },
    { target: 'settings-menu', title: 'guide.settings.menu.title', body: 'guide.settings.menu.body' },
    { target: 'settings-staff', title: 'guide.settings.staff.title', body: 'guide.settings.staff.body' },
    { target: 'settings-lock', title: 'guide.settings.lock.title', body: 'guide.settings.lock.body' },
  ],
};

/** 그 탭의 단계 중 화면에 대상이 있는 것만, 정한 순서대로 (권한 · 빈 데이터로 없는 대상은 건너뜀).
 *  tab(지금 주소 해시 탭)을 주면 다른 탭 단계는 지금 확인할 수 없으므로 남겨 두고(가이드가 탭을 바꿔 보여 줌),
 *  지금 화면에서 보이는 단계가 하나도 없으면(잠긴 화면) 빈 목록 */
export function availableSteps(menu: string, exists: (target: string) => boolean, tab?: string): GuideStep[] {
  const here = (s: GuideStep) => tab === undefined || !s.tab || s.tab === tab;
  const steps = (GUIDE_STEPS[menu] ?? []).filter((s) => !here(s) || exists(s.target));
  return steps.some(here) ? steps : [];
}

/** 지금 주소 해시가 가리키는 탭. 해시가 없거나 모르는 값이면 첫 탭(#overall)으로 본다 (성과 분석 tabOfHash와 같은 규칙) */
export const currentTab = (hash: string) => (hash === '#staff' ? '#staff' : '#overall');

/** `[data-guide="…"]` 선택자 */
export const guideSelector = (target: string) => `[data-guide="${target}"]`;
