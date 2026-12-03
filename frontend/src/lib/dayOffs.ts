// 휴무일 화면 계산 (순수 함수). 규칙은 docs CONTRACTS 4장 「GET · POST /api/day-offs」 · 「PATCH /api/staff/{staffId}」 (FR-SET-07, F32)
// 서버가 다시 검사한다 (NFR-08).
import { dayIndex, dowLabel, monthDayText, type DateStr } from './calendar.ts';
import { t } from './i18n.ts';

// 요일 순서는 서버와 같다: MONDAY부터 SUNDAY (lib/settings.ts DAYS와 같은 값)
const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

const pad = (n: number) => String(n).padStart(2, '0');

/** 달 하나의 조회 기간. GET /api/day-offs는 최대 31일이라 달 단위로 끊는다 */
export function monthRange(year: number, month0: number): { from: DateStr; to: DateStr } {
  const last = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  return { from: `${year}-${pad(month0 + 1)}-01`, to: `${year}-${pad(month0 + 1)}-${pad(last)}` };
}

/** 달을 앞뒤로 옮긴다 */
export function shiftMonth(year: number, month0: number, delta: number): { year: number; month0: number } {
  const total = year * 12 + month0 + delta;
  return { year: Math.floor(total / 12), month0: ((total % 12) + 12) % 12 };
}

/** 이번 달부터 `count`개 달의 조회 기간. 앞으로 임시 휴무일이 하나라도 있는지 볼 때 쓴다 (#643) */
export function upcomingMonthRanges(year: number, month0: number, count: number): { from: DateStr; to: DateStr }[] {
  return Array.from({ length: count }, (_, i) => {
    const m = shiftMonth(year, month0, i);
    return monthRange(m.year, m.month0);
  });
}

/** GET /api/reservations 응답 중 충돌 판단에 쓰는 칸 */
export type DayReservation = { id: number; status: string; startAt: string; staff: { id: number }; customer: { name: string | null } | null };
/** 휴무 등록을 막는 예약. POST /api/day-offs 409 `details`와 같은 모양 (F92) */
export type DayOffConflict = { id: number; startAt: string; customerName: string | null };

/**
 * 휴무로 정할 날의 예약 중 등록을 막는 것 (#644, F92 서버 규칙과 같음): 확정 예약만, 매장 휴무(`SHOP`)면 모든 스탭의,
 * 스탭 휴무면 그 스탭의. 지금 이후에 시작하는 예약만 (오늘이면 이미 지난 예약은 빼고). 시작 시각순.
 * `list`는 그날 하루치 예약이다. 서버가 등록할 때 다시 확인하므로 화면은 미리 보여 주는 용도다
 */
export function dayOffConflicts(list: DayReservation[], target: string, nowMs: number): DayOffConflict[] {
  return list
    .filter((r) => r.status === 'CONFIRMED' && (target === 'SHOP' || String(r.staff.id) === target) && Date.parse(r.startAt) > nowMs)
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
    .map((r) => ({ id: r.id, startAt: r.startAt, customerName: r.customer?.name ?? null }));
}

/** 'YYYY-MM-DD' → '11월 28일 (금)' */
export function formatDayOffDate(date: DateStr): string {
  return t('settings.dayoff.dateFormat', { date: monthDayText(date), dow: dowLabel(dayIndex(date)) });
}

/** 등록 칸. `target`은 'SHOP'(매장 휴무) 또는 스탭 ID 문자열 */
export type DayOffValues = { date: string; target: string; reason: string };

export const REASON_MAX = 100;

/** 첫 번째 입력 오류 사유. 없으면 null. 지난 날짜는 서버도 거부한다 (F32) */
export function validateDayOff(v: DayOffValues, today: DateStr): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return t('settings.dayoff.vDate');
  if (v.date < today) return t('settings.dayoff.vPast');
  if (v.target !== 'SHOP' && !/^\d+$/.test(v.target)) return t('settings.dayoff.vTarget');
  if (v.reason.trim().length > REASON_MAX) return t('settings.dayoff.vReason', { max: REASON_MAX });
  return null;
}

/** 등록 본문: 매장 휴무면 staffId null, 빈 사유는 null */
export const toDayOffRequest = (v: DayOffValues) => ({
  date: v.date,
  staffId: v.target === 'SHOP' ? null : Number(v.target),
  reason: v.reason.trim() || null,
});

/** 정기 휴무 요일 하나를 켜고 끈다. 결과는 MONDAY부터 순서, 중복 없음 */
export function toggleDay(days: string[], day: string): string[] {
  const next = days.includes(day) ? days.filter((d) => d !== day) : [...days, day];
  return DAYS.filter((d) => next.includes(d));
}

/** 두 요일 목록이 같은지 (순서 무시) */
export const sameDays = (a: string[], b: string[]): boolean => a.length === b.length && a.every((d) => b.includes(d));
