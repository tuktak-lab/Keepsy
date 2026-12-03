// 예약 캘린더 계산 (순수 함수, 화면과 분리해 테스트한다).
// 날짜는 `YYYY-MM-DD`(Asia/Seoul) 문자열로만 다루고, 시각은 `startAt`(ISO 8601, 오프셋 포함)에서 서울 기준으로 읽는다 (CONTRACTS 3장, NFR-12).

export type DateStr = string;
import { t } from './i18n.ts';
import type { MessageKey } from './messages/ko.ts';

/** CONTRACTS 3장 「예약 상태」 · 「예약 경로」 */
export type ReservationStatus = 'CONFIRMED' | 'COMPLETED' | 'CANCELED' | 'NO_SHOW';
export type Channel = 'NAVER' | 'KAKAO' | 'PHONE' | 'STORE' | 'ETC';

// 문구는 읽을 때 정한다 (언어가 모듈을 불러온 뒤에 정해지므로 값 대신 getter를 둔다)
export const CHANNEL_LABEL: Record<Channel, string> = {
  get NAVER() {
    return t('reservation.channel.naver');
  },
  get KAKAO() {
    return t('reservation.channel.kakao');
  },
  get PHONE() {
    return t('reservation.channel.phone');
  },
  get STORE() {
    return t('reservation.channel.store');
  },
  get ETC() {
    return t('reservation.channel.etc');
  },
};

const DOW_KEYS: MessageKey[] = ['reservation.dow.sun', 'reservation.dow.mon', 'reservation.dow.tue', 'reservation.dow.wed', 'reservation.dow.thu', 'reservation.dow.fri', 'reservation.dow.sat'];
/** 일~토 요일 이름 (0 = 일, 한 주는 일요일 시작 F10 변경 #575) */
export const dowLabel = (i: number): string => t(DOW_KEYS[i]);
export const dowLabels = (): string[] => DOW_KEYS.map((k) => t(k));

/** '11월 27일' */
export const monthDayText = (d: DateStr): string => t('reservation.date.monthDay', { month: Number(d.slice(5, 7)), day: Number(d.slice(8, 10)) });
/** '2026년 11월 27일' */
export const fullDateText = (d: DateStr): string => t('reservation.date.full', { year: d.slice(0, 4), month: Number(d.slice(5, 7)), day: Number(d.slice(8, 10)) });
/** 화면 요일 순서(`dayIndex`, 0 = 일). API 배열은 MONDAY부터라(F20) 요일 이름으로 찾고, 이 순서로 보내지 않는다 */
export const DAY_OF_WEEK = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const seoul = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** 서울 기준 날짜와, 그날 0시부터 지난 분 */
export function seoulParts(at: string | number | Date): { date: DateStr; minutes: number } {
  const p = Object.fromEntries(seoul.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const todayInSeoul = (now: number): DateStr => seoulParts(now).date;

/** `YYYY-MM-DD` 형식이면서 실제 있는 날짜인가 (주소의 `?date=` 같은 바깥 입력 검사) */
export function isDateStr(value: string | null | undefined): value is DateStr {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function utc(date: DateStr): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(date: DateStr, days: number): DateStr {
  const t = utc(date);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/** 0 = 일요일 … 6 = 토요일 */
export const dayIndex = (date: DateStr): number => utc(date).getUTCDay();

/** 그 날짜가 속한 주의 일요일 (주간은 일요일부터 7일, F10 변경 #575) */
export const weekStart = (date: DateStr): DateStr => addDays(date, -dayIndex(date));

export const weekDates = (start: DateStr): DateStr[] => Array.from({ length: 7 }, (_, i) => addDays(start, i));

export const dayOfMonth = (date: DateStr): number => Number(date.slice(8, 10));

/** 미니 달력 칸 (일요일 시작) */
export function monthCells(year: number, month0: number): { date: DateStr; day: number; inMonth: boolean }[] {
  const first: DateStr = `${year}-${String(month0 + 1).padStart(2, '0')}-01`;
  const start = weekStart(first);
  const days = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const rows = Math.ceil((dayIndex(first) + days) / 7);
  return Array.from({ length: rows * 7 }, (_, i) => {
    const date = addDays(start, i);
    return { date, day: dayOfMonth(date), inMonth: Number(date.slice(5, 7)) === month0 + 1 };
  });
}

/** `1,260 → "21:00"` */
export const formatMinutes = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** 응답의 시각(오프셋 포함) → 서울 기준 `HH:mm` */
export const hmOf = (iso: string): string => formatMinutes(seoulParts(iso).minutes);

/** `"09:30" → 570` */
export const parseHm = (hm: string): number => {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
};

export const endMs = (startAt: string, minutes: number): number => Date.parse(startAt) + minutes * 60_000;

export type Tone = 'booked' | 'done' | 'unclosed';

/** 캘린더에 그리는 상태. 취소 · 노쇼는 시간을 차지하지 않아 그리지 않는다 (FR-RSV-04) → null */
export function toneOf(status: ReservationStatus, end: number, now: number): Tone | null {
  if (status === 'COMPLETED') return 'done';
  if (status === 'CONFIRMED') return end <= now ? 'unclosed' : 'booked';
  return null;
}

// ── 겹친 예약 배치 ──
// 같은 칸(요일)에서 시간이 겹치는 예약끼리만 가로로 나눈다. 한 묶음이 maxLanes칸을 넘으면 앞 칸만 그리고 나머지는 "+N건"으로 접는다.
// maxLanes가 1이면(주간 보기, #609) 겹친 예약이 2건부터 첫 칸 하나만 그리고 나머지를 접는다.
export type Placement = { lane: number; n: number; hidden: boolean };
export type Overflow = { group: number; start: number; end: number; lane: number; n: number; count: number };
type Span = { id: number; start: number; end: number };

export function layout<T extends Span>(list: T[], groupOf: (t: T) => number, groups: number, maxLanes: number) {
  const pos = new Map<number, Placement>();
  const more: Overflow[] = [];
  for (let g = 0; g < groups; g++) {
    const arr = list.filter((a) => groupOf(a) === g).sort((a, b) => a.start - b.start || a.id - b.id);
    let cluster: T[] = [];
    let laneEnds: number[] = [];
    let clusterStart = 0;
    let clusterEnd = -1;
    const flush = () => {
      if (!cluster.length) return;
      const lanes = laneEnds.length;
      if (lanes > maxLanes) {
        const keep = Math.max(1, maxLanes - 1); // 보이는 칸 수. 한 칸은 「+N건」 자리지만, 최소 한 장은 그린다
        let hidden = 0;
        for (const a of cluster) {
          const p = pos.get(a.id)!;
          const h = p.lane >= keep;
          pos.set(a.id, { lane: p.lane, n: maxLanes, hidden: h });
          if (h) hidden++;
        }
        more.push({ group: g, start: clusterStart, end: clusterEnd, lane: keep, n: maxLanes, count: hidden });
      } else {
        for (const a of cluster) pos.get(a.id)!.n = Math.max(lanes, 1);
      }
      cluster = [];
      laneEnds = [];
    };
    for (const a of arr) {
      if (a.start >= clusterEnd) {
        flush();
        clusterStart = a.start;
      }
      let lane = laneEnds.findIndex((e) => e <= a.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = a.end;
      clusterEnd = Math.max(clusterEnd, a.end);
      pos.set(a.id, { lane, n: 1, hidden: false });
      cluster.push(a);
    }
    flush();
  }
  return { pos, more };
}

// ── 시간축 · 선택할 수 없는 시간 (FR-RSV-02) ──
export type OpeningHour = { dayOfWeek: string; open: string | null; close: string | null; allDay?: boolean };

/**
 * 24시간 영업(`allDay`, F85) 요일을 00:00~24:00으로 바꾼다. 서버는 이때 `open` · `close`를 null로 주는데,
 * 그대로 두면 정기 휴무(null)로 읽히므로 영업시간을 받은 곳에서 먼저 거친다.
 */
export const withAllDay = <T extends OpeningHour>(hours: T[]): T[] =>
  hours.map((h) => (h.allDay ? { ...h, open: '00:00', close: '24:00' } : h));

const DEFAULT_AXIS = { start: 9, end: 20 };

/** 보이는 주의 영업시간과 예약을 모두 담는 시간축 (시 단위, 정시로 맞춤). 영업시간이 하나도 없으면 9~20시 */
export function axisRange(hours: OpeningHour[], spans: { start: number; end: number }[]): { start: number; end: number } {
  const starts: number[] = [];
  const ends: number[] = [];
  for (const h of hours) {
    if (h.open && h.close) {
      starts.push(parseHm(h.open));
      ends.push(parseHm(h.close));
    }
  }
  for (const s of spans) {
    starts.push(s.start);
    ends.push(s.end);
  }
  if (!starts.length) return DEFAULT_AXIS;
  const start = Math.max(0, Math.floor(Math.min(...starts) / 60));
  const end = Math.min(24, Math.ceil(Math.max(...ends) / 60));
  return end > start ? { start, end } : DEFAULT_AXIS;
}

/** 요일별 영업시간 밖 구간(분). 정기 휴무인 요일(`open`이 null)은 하루 전체 */
export function closedRanges(
  hours: OpeningHour[],
  index: number,
  axis: { start: number; end: number },
): [number, number][] {
  const from = axis.start * 60;
  const to = axis.end * 60;
  const h = hours.find((x) => x.dayOfWeek === DAY_OF_WEEK[index]);
  if (!h) return [];
  if (!h.open || !h.close) return [[from, to]];
  const ranges: [number, number][] = [];
  if (parseHm(h.open) > from) ranges.push([from, Math.min(parseHm(h.open), to)]);
  if (parseHm(h.close) < to) ranges.push([Math.max(parseHm(h.close), from), to]);
  return ranges;
}

/** 그 요일(0 = 일요일)의 영업시간만 */
export const hoursOfDay = (hours: OpeningHour[], index: number): OpeningHour[] => hours.filter((h) => h.dayOfWeek === DAY_OF_WEEK[index]);

export type StaffCol = { id: number; name: string };

/**
 * 예약 관리에 처음 들어왔을 때의 스탭 필터 (#539). 현재 근무자의 예약만, 원장이면 전체(null).
 * 근무자가 활성 목록에 없거나 아직 모르면 전체. 조회 권한이 아니라 화면 기본값이다.
 */
export function defaultStaffFilter(staff: { id: number; owner: boolean }[], currentStaffId: number | undefined): number | null {
  const me = staff.find((s) => s.id === currentStaffId);
  return me && !me.owner ? me.id : null;
}

/**
 * 일간 보기의 스탭 열. 스탭 필터가 없으면 활성 스탭 전체, 있으면 그 스탭만.
 * 삭제한 스탭이라도 그 날 캘린더에 그려지는 예약(확정 · 완료)이 남아 있으면 열로 만들어, 예약이 화면에서 사라지지 않게 한다 (목록 뒤에 붙임).
 * 취소 · 노쇼 예약은 캘린더에 그리지 않으므로 그것만 남은 삭제 스탭은 열을 만들지 않는다 (빈 열이 생기지 않게)
 */
export function staffColumns(staff: StaffCol[], reservations: { staff: StaffCol; status: ReservationStatus }[], staffId: number | null): StaffCol[] {
  const all = [...staff];
  for (const r of reservations) {
    if (r.status === 'CANCELED' || r.status === 'NO_SHOW') continue;
    if (!all.some((s) => s.id === r.staff.id)) all.push({ id: r.staff.id, name: r.staff.name });
  }
  return staffId === null ? all : all.filter((s) => s.id === staffId);
}

export type DayOff = { id: number; date: DateStr; staffId: number | null; reason: string | null };

/** 그날의 휴무 사유. 매장 휴무는 항상, 스탭 휴무는 그 스탭만 보고 있을 때. 없으면 null (사유가 비어 있으면 빈 문자열) */
export function dayOffOn(dayOffs: DayOff[], date: DateStr, staffId: number | null): string | null {
  const hit = dayOffs.find((d) => d.date === date && (d.staffId === null || d.staffId === staffId));
  return hit ? (hit.reason ?? '') : null;
}
