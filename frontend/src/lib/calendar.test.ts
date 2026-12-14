// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  axisRange,
  closedRanges,
  dayIndex,
  dayOffOn,
  hoursOfDay,
  isDateStr,
  layout,
  monthCells,
  seoulParts,
  staffColumns,
  defaultStaffFilter,
  dowLabel,
  dowLabels,
  toneOf,
  weekDates,
  weekStart,
  type OpeningHour,
} from './calendar.ts';
import { loadLocale, setLocale } from './i18n.ts';

await loadLocale('en');

test('요일 이름은 일요일부터, 한국어 · 영어', () => {
  assert.deepEqual(dowLabels(), ['일', '월', '화', '수', '목', '금', '토']);
  assert.equal(dowLabel(dayIndex('2027-01-01')), '금');
  setLocale('en');
  assert.deepEqual(dowLabels(), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  setLocale('ko');
});

test('날짜 계산: 달 · 해를 넘겨도 맞다', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(addDays('2026-02-27', 2), '2026-03-01');
});

test('날짜 문자열 검사: 형식과 실제 있는 날짜만', () => {
  assert.equal(isDateStr('2026-11-24'), true);
  assert.equal(isDateStr('2028-02-29'), true); // 윤년
  assert.equal(isDateStr('2026-02-29'), false);
  assert.equal(isDateStr('2026-13-01'), false);
  assert.equal(isDateStr('2026-11-31'), false);
  assert.equal(isDateStr('26-11-24'), false);
  assert.equal(isDateStr('2026-11-24T10:00'), false);
  assert.equal(isDateStr(''), false);
  assert.equal(isDateStr(null), false);
});

test('주간은 일요일부터 7일 (F10 변경 #575)', () => {
  assert.equal(dayIndex('2026-11-29'), 0); // 일요일
  assert.equal(dayIndex('2026-11-30'), 1); // 월요일
  assert.equal(dayIndex('2026-12-05'), 6); // 토요일
  assert.equal(weekStart('2026-11-29'), '2026-11-29');
  assert.equal(weekStart('2026-11-30'), '2026-11-29');
  assert.equal(weekStart('2026-12-05'), '2026-11-29');
  assert.deepEqual(weekDates('2026-11-29'), [
    '2026-11-29',
    '2026-11-30',
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
    '2026-12-05',
  ]);
});

test('주간은 해를 넘기고, 앞뒤 주 이동도 일요일에 닿는다', () => {
  assert.equal(weekStart('2026-12-31'), '2026-12-27');
  assert.equal(weekStart('2027-01-02'), '2026-12-27');
  assert.deepEqual(weekDates('2026-12-27'), [
    '2026-12-27',
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
  ]);
  assert.equal(addDays('2026-12-27', 7), '2027-01-03');
  assert.equal(dayIndex('2027-01-03'), 0);
  assert.equal(addDays('2026-12-27', -7), '2026-12-20');
  assert.equal(dayIndex('2026-12-20'), 0);
});

test('미니 달력 칸은 일요일 시작이고 줄 수만큼 채운다', () => {
  const nov = monthCells(2026, 10); // 2026년 11월 (1일 = 일요일)
  assert.equal(nov.length, 35);
  assert.deepEqual(nov[0], { date: '2026-11-01', day: 1, inMonth: true });
  assert.equal(nov.at(-1)!.date, '2026-12-05');

  const aug = monthCells(2026, 7); // 2026년 8월 (1일 = 토요일): 앞에 7월 6칸
  assert.equal(aug.length, 42);
  assert.deepEqual(aug[0], { date: '2026-07-26', day: 26, inMonth: false });
  assert.deepEqual(aug[6], { date: '2026-08-01', day: 1, inMonth: true });
  assert.equal(aug.at(-1)!.date, '2026-09-05');
});

test('시각은 서울 기준 날짜 · 분으로 읽는다', () => {
  assert.deepEqual(seoulParts('2026-11-24T14:30:00+09:00'), { date: '2026-11-24', minutes: 870 });
  assert.deepEqual(seoulParts('2026-11-23T15:10:00Z'), { date: '2026-11-24', minutes: 10 });
  assert.deepEqual(seoulParts('2026-11-23T23:59:00+09:00'), { date: '2026-11-23', minutes: 1439 });
});

test('캘린더 상태: 취소 · 노쇼는 그리지 않고, 끝난 확정 예약은 마감 미완료', () => {
  const now = Date.parse('2026-11-24T12:00:00+09:00');
  const before = Date.parse('2026-11-24T13:00:00+09:00');
  const after = Date.parse('2026-11-24T11:00:00+09:00');
  assert.equal(toneOf('CONFIRMED', before, now), 'booked');
  assert.equal(toneOf('CONFIRMED', after, now), 'unclosed');
  assert.equal(toneOf('CONFIRMED', now, now), 'unclosed'); // 끝나는 순간부터
  assert.equal(toneOf('COMPLETED', after, now), 'done');
  assert.equal(toneOf('CANCELED', before, now), null);
  assert.equal(toneOf('NO_SHOW', after, now), null);
});

test('겹침 배치: 겹치는 예약만 가로로 나누고, 끝나는 시각에 시작하는 예약은 겹치지 않는다', () => {
  const list = [
    { id: 1, start: 600, end: 690, day: 0 },
    { id: 2, start: 630, end: 720, day: 0 },
    { id: 3, start: 690, end: 750, day: 0 }, // 1이 끝나는 시각에 시작
    { id: 4, start: 600, end: 660, day: 1 }, // 다른 날은 따로
  ];
  const { pos, more } = layout(list, (a) => a.day, 7, 2);
  assert.deepEqual(pos.get(1), { lane: 0, n: 2, hidden: false });
  assert.deepEqual(pos.get(2), { lane: 1, n: 2, hidden: false });
  assert.deepEqual(pos.get(3), { lane: 0, n: 2, hidden: false });
  assert.deepEqual(pos.get(4), { lane: 0, n: 1, hidden: false });
  assert.deepEqual(more, []);
});

test('겹침 배치: 칸 하나(주간 보기)면 2건부터 첫 카드만 그리고 나머지는 접는다 (#609)', () => {
  const list = [
    { id: 1, start: 600, end: 720 },
    { id: 2, start: 660, end: 780 }, // 1과 겹침
    { id: 3, start: 800, end: 860 }, // 따로
  ];
  const { pos, more } = layout(list, () => 0, 1, 1);
  assert.deepEqual(pos.get(1), { lane: 0, n: 1, hidden: false });
  assert.deepEqual(pos.get(2), { lane: 1, n: 1, hidden: true });
  assert.deepEqual(pos.get(3), { lane: 0, n: 1, hidden: false }); // 혼자인 예약은 그대로
  assert.deepEqual(more, [{ group: 0, start: 600, end: 780, lane: 1, n: 1, count: 1 }]);
});

test('겹침 배치: 칸 수를 넘으면 앞 칸만 그리고 나머지는 +N건으로 접는다', () => {
  const list = [
    { id: 1, start: 600, end: 720 },
    { id: 2, start: 600, end: 720 },
    { id: 3, start: 600, end: 720 },
  ];
  const { pos, more } = layout(list, () => 0, 1, 2);
  assert.equal(pos.get(1)!.hidden, false);
  assert.equal(pos.get(2)!.hidden, true);
  assert.equal(pos.get(3)!.hidden, true);
  assert.deepEqual(more, [{ group: 0, start: 600, end: 720, lane: 1, n: 2, count: 2 }]);
});

// API 배열 순서 그대로(MONDAY부터, F20). 화면 인덱스(0 = 일)와 달라도 요일 이름으로 찾는다
const hours = (open: string | null, close: string | null): OpeningHour[] =>
  ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'].map((dayOfWeek, i) => ({
    dayOfWeek,
    open: i === 6 ? null : open,
    close: i === 6 ? null : close,
  }));

test('시간축: 영업시간과 예약을 모두 담고, 아무것도 없으면 9~20시', () => {
  assert.deepEqual(axisRange(hours('10:00', '19:30'), []), { start: 10, end: 20 });
  assert.deepEqual(axisRange(hours('10:00', '19:30'), [{ start: 9 * 60 + 30, end: 21 * 60 }]), { start: 9, end: 21 });
  assert.deepEqual(axisRange(hours(null, null), []), { start: 9, end: 20 });
  assert.deepEqual(axisRange([], []), { start: 9, end: 20 });
});

test('영업시간 밖 구간: 앞뒤를 막고, 정기 휴무 요일은 하루 전체', () => {
  const axis = { start: 9, end: 21 };
  assert.deepEqual(closedRanges(hours('10:00', '19:00'), 1, axis), [
    [540, 600],
    [1140, 1260],
  ]);
  assert.deepEqual(closedRanges(hours('09:00', '21:00'), 1, axis), []);
  assert.deepEqual(closedRanges(hours('10:00', '19:00'), 0, axis), [[540, 1260]]); // 일요일은 정기 휴무
  assert.deepEqual(closedRanges(hours('09:00', '21:00'), 6, axis), []); // 토요일
});

test('자정 마감 (#633): 서버의 close "24:00"을 그대로 하루 끝으로 읽는다', () => {
  const allDay: OpeningHour[] = [{ dayOfWeek: 'MONDAY', open: '00:00', close: '24:00' }];
  assert.deepEqual(closedRanges(allDay, 1, { start: 9, end: 21 }), []);
  assert.deepEqual(axisRange(allDay, []), { start: 0, end: 24 });
  // 10:00~24:00: 10시 전만 막히고, 시간축은 자정까지
  const late: OpeningHour[] = [{ dayOfWeek: 'MONDAY', open: '10:00', close: '24:00' }];
  assert.deepEqual(closedRanges(late, 1, { start: 9, end: 24 }), [[540, 600]]);
  assert.deepEqual(axisRange(late, []), { start: 10, end: 24 });
});

test('그 요일의 영업시간만 고른다 (일간 보기 시간축)', () => {
  const week = hours('10:00', '19:00');
  assert.deepEqual(hoursOfDay(week, 1).map((h) => h.dayOfWeek), ['MONDAY']);
  assert.deepEqual(hoursOfDay(week, 0).map((h) => h.open), [null]); // 일요일은 정기 휴무
  assert.deepEqual(hoursOfDay(week, 6).map((h) => h.dayOfWeek), ['SATURDAY']);
  assert.deepEqual(axisRange(hoursOfDay(hours('11:00', '18:00'), 2), []), { start: 11, end: 18 });
});

test('일간 보기 스탭 열: 필터가 없으면 전체, 있으면 그 스탭만, 목록에 없는 스탭의 예약도 열로 남긴다', () => {
  const staff = [
    { id: 1, name: '원장' },
    { id: 2, name: '하나' },
  ];
  const onlyActive = [
    { staff: staff[0], status: 'CONFIRMED' as const },
    { staff: staff[1], status: 'COMPLETED' as const },
  ];
  assert.deepEqual(staffColumns(staff, onlyActive, null).map((s) => s.id), [1, 2]);
  assert.deepEqual(staffColumns(staff, onlyActive, 2).map((s) => s.id), [2]);
  // 삭제한 스탭(3)에게 남은 예약
  const withInactive = [...onlyActive, { staff: { id: 3, name: '퇴사' }, status: 'COMPLETED' as const }, { staff: { id: 3, name: '퇴사' }, status: 'CONFIRMED' as const }];
  assert.deepEqual(staffColumns(staff, withInactive, null).map((s) => s.id), [1, 2, 3]);
  assert.deepEqual(staffColumns(staff, withInactive, 3).map((s) => s.id), [3]);
  assert.deepEqual(staffColumns([], [], null), []);
});

test('일간 보기 스탭 열: 삭제한 스탭에게 취소 · 노쇼 예약만 남았으면 빈 열을 만들지 않는다', () => {
  const staff = [{ id: 1, name: '원장' }];
  const gone = { id: 3, name: '퇴사' };
  const onlyHidden = [
    { staff: gone, status: 'NO_SHOW' as const },
    { staff: gone, status: 'CANCELED' as const },
  ];
  assert.deepEqual(staffColumns(staff, onlyHidden, null).map((s) => s.id), [1]);
  // 활성 스탭은 예약이 취소 · 노쇼뿐이어도 그대로 열이 있다
  assert.deepEqual(staffColumns(staff, [{ staff: staff[0], status: 'NO_SHOW' as const }], null).map((s) => s.id), [1]);
});

test('예약 관리 기본 스탭 필터: 근무자 본인, 원장이면 전체, 모르면 전체', () => {
  const staff = [
    { id: 1, owner: true },
    { id: 2, owner: false },
  ];
  assert.equal(defaultStaffFilter(staff, 2), 2);
  assert.equal(defaultStaffFilter(staff, 1), null);
  assert.equal(defaultStaffFilter(staff, 9), null); // 목록에 없는 근무자
  assert.equal(defaultStaffFilter(staff, undefined), null); // 세션을 아직 못 읽음
  assert.equal(defaultStaffFilter([], 2), null); // 스탭 목록을 아직 못 받음
});

test('휴무일: 매장 휴무는 항상, 스탭 휴무는 그 스탭을 볼 때만', () => {
  const offs = [
    { id: 1, date: '2026-11-25', staffId: null, reason: '매장 휴무' },
    { id: 2, date: '2026-11-26', staffId: 7, reason: null },
  ];
  assert.equal(dayOffOn(offs, '2026-11-25', null), '매장 휴무');
  assert.equal(dayOffOn(offs, '2026-11-26', null), null);
  assert.equal(dayOffOn(offs, '2026-11-26', 7), '');
  assert.equal(dayOffOn(offs, '2026-11-26', 8), null);
  assert.equal(dayOffOn(offs, '2026-11-27', 7), null);
});
