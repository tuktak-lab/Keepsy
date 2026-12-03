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
  /** 60일 재방문 (Keepsy #576). 이번 기간 · 직전 기간 */
  revisit?: Revisit;
  previousRevisit?: Revisit;
};
/** 평가 대상(스탭 · 고객 조합) 수와 그중 관찰 기간에 매장 · 같은 스탭으로 다시 온 수 */
export type Revisit = { evaluatedCount: number; shopRevisitCount: number; sameStaffRevisitCount: number };
export type StaffAnalytics = {
  from: string;
  to: string;
  revenue: number;
  attributedRevenue: number;
  jointRevenue: number;
  /** 60일 재방문 관찰 일수와 비교할 직전 기간 (Keepsy #576) */
  observationDays?: number;
  previousFrom?: string;
  previousTo?: string;
  staff: StaffRow[];
};

/** GET /api/analytics/staff/{staffId}/joint-payments 한 줄 (Keepsy #611): 그 직원이 참여한 공동 시술 결제, 결제일시 최신순.
 *  고객 없이 마감(E3)이면 customerId · customerName이 null, 삭제된 고객(C12)이면 customerDeleted. staff는 조회한 직원 포함 전원, 원장 먼저 */
export type JointPayment = {
  id: number;
  paidAt: string;
  amount: number;
  reservationId: number;
  customerId: number | null;
  customerName: string | null;
  customerDeleted: boolean;
  staff: { id: number; name: string }[];
};

/** 결제 목록 합계. 직원별 성과의 그 직원 jointRevenue와 같아야 한다 */
export function jointTotal(list: JointPayment[]): number {
  return list.reduce((sum, p) => sum + p.amount, 0);
}

/** 매출 구성 한 줄: 직원별 귀속 매출 다음에 공동 시술. 금액이 0인 공동 시술 줄은 뺀다.
 *  담당 직원을 못 찾은 결제(데이터 오류)는 서버가 내부에서만 다루고 화면에 내보내지 않는다 */
export type RevenuePart = { kind: 'staff' | 'joint'; id?: number; name?: string; amount: number };

export function revenueParts(d: StaffAnalytics): RevenuePart[] {
  const parts: RevenuePart[] = d.staff.map((s) => ({ kind: 'staff', id: s.id, name: s.name, amount: s.revenue }));
  if (d.jointRevenue > 0) parts.push({ kind: 'joint', amount: d.jointRevenue });
  return parts;
}

/** 전체 매출 대비 비중(%, 소수 첫째 자리). 전체가 0원이면 null (화면은 「-」) */
export function shareOf(amount: number, total: number): number | null {
  return total > 0 ? Math.round((amount / total) * 1000) / 10 : null;
}

/** 재방문율(%, 소수 첫째 자리). 평가 대상이 없으면 null (화면은 「집계 전」) */
export function revisitRate(count: number, evaluated: number): number | null {
  return evaluated > 0 ? Math.round((count / evaluated) * 1000) / 10 : null;
}

/** 직전 기간 대비 증감(%p). 어느 한쪽이라도 평가 대상이 없으면 null (증감 미표시), 직전 0%는 정상 비교 */
export function revisitDelta(count: number, evaluated: number, prevCount: number, prevEvaluated: number): number | null {
  if (evaluated <= 0 || prevEvaluated <= 0) return null;
  return Math.round((count / evaluated - prevCount / prevEvaluated) * 1000) / 10;
}
