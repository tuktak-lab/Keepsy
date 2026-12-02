// 성과 분석 화면 계산 (순수 함수). 쿼리 규칙은 docs CONTRACTS 4장 「GET /api/analytics/summary」 (FR-ANL-06)

import type { MessageKey } from './messages/ko.ts';

export type Period = 'TODAY' | 'THIS_WEEK' | 'THIS_MONTH' | 'LAST_MONTH' | 'CUSTOM';

export const PERIODS: [Period, MessageKey][] = [
  ['TODAY', 'analytics.period.today'],
  ['THIS_WEEK', 'analytics.period.week'],
  ['THIS_MONTH', 'analytics.period.month'],
  ['LAST_MONTH', 'analytics.period.lastMonth'],
  ['CUSTOM', 'analytics.period.custom'],
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 조회 쿼리. 직접 지정인데 날짜가 비었거나 시작이 끝보다 늦으면 null (서버도 invalid로 거절한다) */
export function periodQuery(period: Period, from: string, to: string): string | null {
  if (period !== 'CUSTOM') return `period=${period}`;
  if (!DATE.test(from) || !DATE.test(to) || from > to) return null;
  return `period=CUSTOM&from=${from}&to=${to}`;
}

export type Funnel = { sentCount: number; reachedCount: number; rebookedCount: number; revisitedCount: number };

/** GET /api/analytics/staff 응답 (Keepsy #573). 매출은 결제일, 시술 · 방문 · 고객은 방문일 기준 */
export type StaffRow = {
  id: number;
  name: string;
  owner: boolean;
  status: string;
  /** 혼자 담당한 결제의 합 (공동 시술 매출은 나누지 않는다) */
  revenue: number;
  /** 다른 직원과 함께 한 시술(공동 시술) 결제의 나누지 않은 전액 · 건수. 참여 직원마다 같은 결제가 들어가므로 직원끼리 더하지 않는다 (Keepsy #592) */
  jointRevenue?: number;
  jointPaymentCount?: number;
  serviceCount: number;
  visitCount: number;
  customerCount: number;
};
export type StaffAnalytics = {
  from: string;
  to: string;
  revenue: number;
  attributedRevenue: number;
  jointRevenue: number;
  unattributedRevenue: number;
  staff: StaffRow[];
};

/** 매출 구성 한 줄: 직원별 귀속 매출 다음에 공동 시술 · 미귀속. 금액이 0인 공동 · 미귀속 줄은 뺀다 */
export type RevenuePart = { kind: 'staff' | 'joint' | 'unattributed'; id?: number; name?: string; amount: number };

export function revenueParts(d: StaffAnalytics): RevenuePart[] {
  const parts: RevenuePart[] = d.staff.map((s) => ({ kind: 'staff', id: s.id, name: s.name, amount: s.revenue }));
  if (d.jointRevenue > 0) parts.push({ kind: 'joint', amount: d.jointRevenue });
  if (d.unattributedRevenue > 0) parts.push({ kind: 'unattributed', amount: d.unattributedRevenue });
  return parts;
}

/** 전체 매출 대비 비중(%, 소수 첫째 자리). 전체가 0원이면 null (화면은 「-」) */
export function shareOf(amount: number, total: number): number | null {
  return total > 0 ? Math.round((amount / total) * 1000) / 10 : null;
}
