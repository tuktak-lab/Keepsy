import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppLink } from '@/components/common/AppLink';
import styleText from './SchedulePage.css?inline';
import { ReservationForm } from './ReservationForm';
import { useStyleSheet } from '@/hooks/useStyleSheet';
import { PinGate } from '@/components/common/PinGate';
import { t } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages/ko';
import { api } from '@/lib/api';
import { useNowMs } from '@/lib/clock';
import { useSession } from '@/lib/session';
import {
  addDays,
  axisRange,
  CHANNEL_LABEL,
  closedRanges,
  dayIndex,
  dayOfMonth,
  defaultStaffFilter,
  dayOffOn,
  dowLabel,
  dowLabels,
  endMs,
  formatMinutes,
  hoursOfDay,
  isDateStr,
  layout,
  monthCells,
  monthDayText,
  seoulParts,
  staffColumns,
  toneOf,
  todayInSeoul,
  weekDates,
  weekStart,
  withAllDay,
  type Channel,
  type DateStr,
  type DayOff,
  type OpeningHour,
  type ReservationStatus,
  type Tone,
} from '@/lib/calendar';

// 예약 캘린더 (FR-RSV-02 주간 · FR-RSV-05 일간 · FR-RSV-03 상태 표시 · FR-RSV-01 등록 · 수정).
// 주간은 요일이 열, 일간(`?view=day`)은 스탭이 열이다. 예약 상세는 #128, 시술 마감은 #129.
// API: GET /api/reservations · /api/staff · /api/shop · /api/day-offs (docs CONTRACTS 4장 · 6장). 등록 · 수정 · 취소 · 노쇼는 ReservationForm

type StaffRef = { id: number; name: string; owner: boolean };
type Reservation = {
  id: number;
  status: ReservationStatus;
  startAt: string;
  minutes: number;
  staff: StaffRef;
  consultFirst: boolean;
  channel: Channel;
  customer: { id: number; name: string | null } | null; // null = 고객 없는 예약 (E3)
  services: { serviceMenuId: number; name: string }[];
};
type WeekData = { from: DateStr; reservations: Reservation[]; dayOffs: DayOff[] };
type View = 'week' | 'day';
// col: 주간은 요일 열(0~6), 일간은 스탭 열
type Block = { id: number; r: Reservation; tone: Tone; col: number; date: DateStr; start: number; end: number };
// 주간 보기에서 「+N」을 누른 카드의 열 · 시작 · 끝(분). 이 시간과 겹치는 예약 목록을 띄운다
type OverlapGroup = { col: number; start: number; end: number };

const HH = 56; // 1시간 높이(px)
const STATES: [Tone, MessageKey][] = [
  ['booked', 'reservation.state.booked'],
  ['done', 'reservation.state.done'],
  ['unclosed', 'reservation.state.unclosed'], // 캘린더 · 예약 상세는 시술 종료 시각 기준 (calendar.ts toneOf)
];
const toneLabel = (tone: Tone): string => t(STATES.find(([x]) => x === tone)![1]);

// 주소의 `?date=YYYY-MM-DD`: 예약 상세의 「예약 캘린더로」가 그 예약의 날짜로 돌아오게 한다.
// 서버 렌더(정적 빌드)에는 주소가 없어 null이고, 하이드레이션이 끝난 뒤 브라우저 값으로 바뀐다 (첫 렌더가 서버 HTML과 어긋나지 않게)
const noSubscribe = () => () => {};
const readDateParam = (): DateStr | null => {
  const value = new URLSearchParams(window.location.search).get('date');
  return isDateStr(value) ? value : null;
};

const monthDay = (d: DateStr) => monthDayText(d);

function SchedulePageBody() {
  useStyleSheet('SchedulePage', styleText);

  const nowMs = useNowMs();
  const today = nowMs ? todayInSeoul(nowMs) : '';
  const urlDate = useSyncExternalStore(noSubscribe, readDateParam, () => null);
  const [picked, setPicked] = useState<DateStr | null>(null); // 사용자가 고른 기준 날짜. 없으면 주소의 date, 그것도 없으면 오늘
  const anchor = picked ?? urlDate ?? today;
  const [miniPick, setMiniPick] = useState<{ y: number; m: number } | null>(null); // 미니 달력에서 넘겨 본 달. 없으면 기준 날짜의 달
  const [staff, setStaff] = useState<StaffRef[]>([]);
  // 스탭 필터 (null = 전체). 사용자가 고르기 전에는 defaultStaffFilter (#539)
  const currentStaffId = useSession()?.currentStaff?.id;
  const [pickedStaff, setStaffId] = useState<number | null | undefined>(undefined);
  const staffId = pickedStaff !== undefined ? pickedStaff : defaultStaffFilter(staff, currentStaffId);
  const [hours, setHours] = useState<OpeningHour[]>([]);
  // 받은 주를 `${reload}:${주 시작일}`로 기억해 앞뒤 주로 넘길 때 바로 그린다 (번쩍임 방지, #618).
  // 저장 · 다시 시도로 reload가 바뀌면 예전 키는 쓰이지 않는다
  // shortcut: 본 주만큼 메모리에 쌓인다(주당 예약 수십 건), 오래 켜 두는 화면이 되면 최근 몇 주만 남기기
  const [weeks, setWeeks] = useState<Record<string, WeekData>>({});
  const weeksRef = useRef(weeks); // 앞뒤 주를 이미 받았는지 effect 안에서 보려고 (의존성에 넣으면 받을 때마다 다시 돈다)
  useEffect(() => {
    weeksRef.current = weeks;
  }, [weeks]);
  const [failed, setFailed] = useState<DateStr | null>(null);
  const [reload, setReload] = useState(0);
  const [creating, setCreating] = useState(false); // 예약 등록 창 (일정 변경은 예약 상세에서)
  const [overlap, setOverlap] = useState<OverlapGroup | null>(null); // 「+N」로 연 겹친 예약 목록
  // 보기 단위: `?view=day`면 일간. 서버 렌더(정적 빌드)는 달력 본문을 그리지 않아 첫 값이 달라도 하이드레이션이 어긋나지 않는다
  const [view, setView] = useState<View>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'day' ? 'day' : 'week',
  );

  // 스탭 · 영업시간. 실패하면 기본값(스탭 필터 없음, 9~20시)으로 그리고 「다시 시도」를 보인다
  const [choicesFailed, setChoicesFailed] = useState(false);
  const [choicesTry, setChoicesTry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      api<StaffRef[]>('/api/staff', { silent: true }),
      api<{ openingHours: OpeningHour[] }>('/api/shop', { silent: true }),
    ]).then(([list, shop]) => {
      if (cancelled) return;
      if (list.status === 'fulfilled') setStaff(list.value);
      if (shop.status === 'fulfilled') setHours(withAllDay(shop.value.openingHours));
      setChoicesFailed(list.status === 'rejected' || shop.status === 'rejected');
    });
    return () => {
      cancelled = true;
    };
  }, [choicesTry]);

  // 보이는 주의 예약과 휴무일 (주간은 일요일부터 7일, 기간은 최대 7일)
  const from = anchor ? weekStart(anchor) : '';
  useEffect(() => {
    if (!from) return;
    let cancelled = false;
    const load = (start: DateStr, silent: boolean) => {
      const to = addDays(start, 6);
      return Promise.all([
        api<{ reservations: Reservation[] }>(`/api/reservations?from=${start}&to=${to}`, { silent }),
        api<DayOff[]>(`/api/day-offs?from=${start}&to=${to}`, { silent }),
      ]).then(([r, dayOffs]) => {
        if (!cancelled) setWeeks((w) => ({ ...w, [`${reload}:${start}`]: { from: start, reservations: r.reservations, dayOffs } }));
      });
    };
    // 지금 주는 늘 새로 받고(기억한 것이 있으면 그동안 그대로 보인다), 앞뒤 주는 아직 없을 때만 미리 받는다
    load(from, false)
      .then(() => {
        for (const start of [addDays(from, -7), addDays(from, 7)]) {
          if (!weeksRef.current[`${reload}:${start}`]) load(start, true).catch(() => {}); // 미리 받기 실패는 넘기는 순간 다시 받는다
        }
      })
      .catch(() => !cancelled && setFailed(from));
    return () => {
      cancelled = true;
    };
  }, [from, reload]);

  const goTo = (date: DateStr) => {
    setPicked(date);
    setMiniPick(null);
  };
  const retry = () => {
    setFailed(null);
    setReload((n) => n + 1);
    if (choicesFailed) setChoicesTry((n) => n + 1); // 한 번 눌러 전부 다시 받는다
  };
  // 보기 단위를 바꾼다. 새로고침 · 링크 공유에도 유지되도록 주소의 `view`를 맞춘다 (페이지 이동은 하지 않음)
  const changeView = (next: View, date?: DateStr) => {
    setView(next);
    if (date) goTo(date);
    const url = new URL(window.location.href);
    if (next === 'day') url.searchParams.set('view', 'day');
    else url.searchParams.delete('view');
    window.history.replaceState(window.history.state, '', url);
  };
  const closeForm = useCallback(() => setCreating(false), []);
  // 저장하면 그 예약이 있는 주로 옮겨 다시 읽는다
  const saved = useCallback((date: DateStr) => {
    setCreating(false);
    setPicked(date);
    setMiniPick(null);
    setReload((n) => n + 1);
  }, []);
  const stale = useCallback(() => setReload((n) => n + 1), []); // 창은 그대로 두고 뒤의 캘린더만 다시 읽는다

  const dates = from ? weekDates(from) : [];
  const data = weeks[`${reload}:${from}`] ?? null;
  const loadFailed = failed === from && !data;

  // 열: 주간은 요일 7개, 일간은 스탭 (비활성이 된 스탭의 예약이 남아 있으면 그 열도 둔다)
  const isDay = view === 'day';
  const staffCols = isDay ? staffColumns(staff, data?.reservations ?? [], staffId) : [];
  const groups = isDay ? Math.max(staffCols.length, 1) : 7;

  const blocks: Block[] = [];
  for (const r of data?.reservations ?? []) {
    if (staffId !== null && r.staff.id !== staffId) continue;
    const tone = toneOf(r.status, endMs(r.startAt, r.minutes), nowMs); // 취소 · 노쇼는 시간을 차지하지 않아 그리지 않는다
    if (!tone) continue;
    const at = seoulParts(r.startAt);
    const col = isDay ? (at.date === anchor ? staffCols.findIndex((s) => s.id === r.staff.id) : -1) : dates.indexOf(at.date);
    if (col < 0) continue;
    blocks.push({ id: r.id, r, tone, col, date: at.date, start: at.minutes, end: at.minutes + r.minutes });
  }

  const axis = axisRange(isDay ? hoursOfDay(hours, dayIndex(anchor || today || '2026-01-05')) : hours, blocks);
  const axisHours = Array.from({ length: axis.end - axis.start }, (_, i) => axis.start + i);
  const gridHeight = (axis.end - axis.start) * HH;
  const gW = 100 / groups;
  // 주간 보기는 같은 시간대 2건부터 첫 카드만 그리고 나머지는 「+N건」으로 접는다 (#609)
  const { pos } = layout(blocks, (b) => b.col, groups, isDay ? 99 : 1);
  // 주간 보기에서 보이는 카드마다, 그 카드 시간과 겹치는데 접혀 안 보이는 예약 수. 0보다 크면 카드 오른쪽에 「+N」
  // (접힌 예약은 늘 보이는 첫 칸 카드 중 하나와 겹친다: 첫 칸이 비어 있었다면 그 칸에 들어갔을 것이므로)
  const overlaps = (a: Block, b: Block) => a.col === b.col && a.start < b.end && a.end > b.start;
  const hiddenBlocks = isDay ? [] : blocks.filter((b) => pos.get(b.id)?.hidden);
  const hiddenNear = (b: Block) => hiddenBlocks.filter((h) => overlaps(h, b)).length;
  // 그 시간과 겹치는 모든 예약 (누른 카드 포함), 시작 시각 · 스탭 순
  const overlapRows = overlap
    ? blocks
        .filter((b) => b.col === overlap.col && b.start < overlap.end && b.end > overlap.start)
        .sort((a, b) => a.start - b.start || a.r.staff.name.localeCompare(b.r.staff.name))
    : [];
  const topOf = (minutes: number) => ((minutes - axis.start * 60) / 60) * HH;
  // 열마다의 날짜 · 요일 · (일간이면) 스탭. 음영과 열 배경이 같이 쓴다
  const colDefs = isDay
    ? staffCols.map((s) => ({ key: String(s.id), date: anchor, dow: dayIndex(anchor), staffId: s.id as number | null }))
    : dates.map((d, i) => ({ key: d, date: d, dow: i, staffId }));

  const dayBlocks = blocks.filter((b) => b.date === anchor);
  const countOf = (tone: Tone) => dayBlocks.filter((b) => b.tone === tone).length;

  const miniMonth = miniPick ?? (anchor ? { y: Number(anchor.slice(0, 4)), m: Number(anchor.slice(5, 7)) - 1 } : { y: 2026, m: 0 });
  const shiftMini = (delta: number) => {
    const t = new Date(Date.UTC(miniMonth.y, miniMonth.m + delta, 1));
    setMiniPick({ y: t.getUTCFullYear(), m: t.getUTCMonth() });
  };

  const title = (() => {
    if (!from) return '';
    if (isDay) return t('reservation.date.dayTitle', { year: anchor.slice(0, 4), date: monthDay(anchor), dow: dowLabel(dayIndex(anchor)) });
    const end = addDays(from, 6);
    const sameMonth = from.slice(5, 7) === end.slice(5, 7);
    return t('reservation.date.weekTitle', { year: from.slice(0, 4), from: monthDay(from), to: sameMonth ? t('reservation.date.day', { day: dayOfMonth(end) }) : monthDay(end) });
  })();

  // 줄 우선순위: 고객명(없으면 예약 경로) → 시간 → 시술명 → 상태. 카드 높이(=예약 시간)가 모자라면 아래 줄부터 잘린다.
  const cardHeight = (b: Block) => Math.max(((b.end - b.start) / 60) * HH - 4, 24);
  const block = (b: Block, left: number, width: number, over = false, stacked = false) => {
    const { r, tone } = b;
    const h = cardHeight(b);
    const lines = Math.min(3, Math.max(0, Math.floor((h - 12 - 17.5) / 16.2))); // 12 = 카드 위아래 안쪽 여백 (6px × 2, #617)
    const route = CHANNEL_LABEL[r.channel] ?? r.channel;
    const treat = r.services.map((s) => s.name).join(' + ');
    const label = r.consultFirst ? `${toneLabel(tone)} · ${t('reservation.consultFirst')}` : toneLabel(tone);
    // 카드 안은 폭이 좁아 보이는 글자는 짧게 (범례 · 요약 · 접근성 이름은 전체 문구)
    const shortTone = tone === 'unclosed' ? t('reservation.state.unclosedShort') : toneLabel(tone);
    const cardLabel = r.consultFirst ? `${shortTone} · ${t('reservation.consultFirst')}` : shortTone;
    const who = r.customer ? (r.customer.name ?? t('reservation.noName')) : route; // 고객 없는 예약은 이름 대신 예약 경로 (E3)
    const range = `${formatMinutes(b.start)}–${formatMinutes(b.end)}`;
    // 모든 예약 카드는 예약 상세로 간다. 일정 변경 · 취소 · 노쇼 · 고객 연결은 거기서 한다 (#128)
    const props = {
      className: `blk s-${tone} l${lines}${r.customer ? '' : ' nocust'}${h < 44 ? ' short' : ''}${over ? ' over' : ''}${stacked ? ' stacked' : ''}`,
      'aria-label': t('reservation.block.aria', { who: r.customer ? who : t('reservation.block.noCustomer', { route }), treat, range, label, staff: r.staff.name }),
      title: `${r.staff.name} · ${range}`,
      style: {
        top: topOf(b.start) + 2,
        height: h,
        left: `calc(${left}% + 3px)`,
        width: `calc(${width}% - 6px)`,
      },
    };
    const inner = (
      <>
        <span className="b1">
          <b>{who}</b>
          <span className="num">{formatMinutes(b.start)}</span>
        </span>
        <span className="bt num">{range}</span>
        <span className="b2">{treat}</span>
        <span className="b3">{cardLabel}</span>
      </>
    );
    return (
      <AppLink key={b.id} href={`/reservations/detail?id=${r.id}`} {...props}>
        {inner}
      </AppLink>
    );
  };

  return (
    <>
      <div className="wrap">
        <header className="head">
          <div>
            <h1 className="h1">{t('reservation.schedule.title')}</h1>
            <p className="sub">{t('reservation.schedule.sub')}</p>
          </div>
          <button type="button" className="btn btn-p" onClick={() => setCreating(true)} disabled={staff.length === 0} data-guide="schedule-new">
            {t('reservation.schedule.new')}
          </button>
        </header>

        {/* 예약도 실패했으면 달력의 「다시 시도」가 함께 받으므로 하나만 보인다 */}
        {choicesFailed && !loadFailed ? (
          <div className="box warn" role="alert">
            <p>
              {t('common.partialLoadFailed')}{' '}
              <button type="button" className="btn btn-sm" onClick={() => setChoicesTry((n) => n + 1)}>
                {t('common.retry')}
              </button>
            </p>
          </div>
        ) : null}

        {anchor ? (
          <div className="layout">
            {/* ── 좌측: 미니 달력 · 날짜 요약 · 스탭 ── */}
            <aside className="left card" data-guide="schedule-calendar">
              <section className="mini">
                <div className="mini-h">
                  <b className="serif">
                    {t('reservation.date.yearMonth', { year: miniMonth.y, month: miniMonth.m + 1 })}
                  </b>
                  <div>
                    <button type="button" className="ib" aria-label={t('reservation.schedule.prevMonth')} onClick={() => shiftMini(-1)}>
                      ‹
                    </button>
                    <button type="button" className="ib" aria-label={t('reservation.schedule.nextMonth')} onClick={() => shiftMini(1)}>
                      ›
                    </button>
                  </div>
                </div>
                <div className="mini-g">
                  {dowLabels().map((d) => (
                    <span key={d} className="mini-w">
                      {d}
                    </span>
                  ))}
                  {monthCells(miniMonth.y, miniMonth.m).map((c) => (
                    <button
                      key={c.date}
                      type="button"
                      className={'mini-d num' + (c.inMonth ? '' : ' out') + (c.date === today ? ' today' : '') + (c.date === anchor ? ' on' : '')}
                      aria-label={monthDay(c.date)}
                      aria-pressed={c.date === anchor}
                      onClick={() => goTo(c.date)}
                    >
                      {c.day}
                    </button>
                  ))}
                </div>
              </section>

              <section className="daysum">
                <span className="meta">{t('reservation.schedule.selected')}</span>
                <b className="ds-date">
                  {monthDay(anchor)} ({dowLabel(dates.indexOf(anchor))}){anchor === today ? <em>{t('reservation.today')}</em> : null}
                </b>
                {data ? (
                  dayBlocks.length ? (
                    <>
                      <p className="ds-n">
                        {t('reservation.schedule.booking')} <b className="num">{dayBlocks.length}</b>{t('reservation.schedule.countUnit')}
                      </p>
                      <ul className="ds-list">
                        {STATES.map(([tone, text]) => (
                          <li key={tone}>
                            <span className={'sw s-' + tone}></span>
                            {t(text)}
                            <b className="num">{countOf(tone)}</b>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="meta">{t('reservation.schedule.emptyDay')}</p>
                  )
                ) : (
                  <p className="meta">{loadFailed ? t('common.loadFailed') : t('common.loading')}</p>
                )}
              </section>

              <section className="staffbox">
                <span className="lbl">{t('common.staff')}</span>
                <div className="staff" role="group" aria-label={t('common.staff')}>
                  <button type="button" aria-pressed={staffId === null} onClick={() => setStaffId(null)}>
                    {t('reservation.all')}
                  </button>
                  {staff.map((s) => (
                    <button key={s.id} type="button" aria-pressed={staffId === s.id} onClick={() => setStaffId(s.id)}>
                      {s.name}
                    </button>
                  ))}
                </div>
              </section>
            </aside>

            {/* ── 중앙: 주간 · 일간 캘린더 ── */}
            <section className="card center">
              <div className="c-head">
                <div className="c-nav">
                  <button type="button" className="btn btn-sm" onClick={() => goTo(today)}>
                    {t('reservation.today')}
                  </button>
                  <button type="button" className="ib" aria-label={isDay ? t('reservation.schedule.prevDay') : t('reservation.schedule.prevWeek')} onClick={() => goTo(addDays(anchor, isDay ? -1 : -7))}>
                    ‹
                  </button>
                  <button type="button" className="ib" aria-label={isDay ? t('reservation.schedule.nextDay') : t('reservation.schedule.nextWeek')} onClick={() => goTo(addDays(anchor, isDay ? 1 : 7))}>
                    ›
                  </button>
                  <b className="c-title serif num">{title}</b>
                </div>
                <div className="seg" role="group" aria-label={t('reservation.schedule.viewUnit')} data-guide="schedule-view">
                  <span className="seg-ind" style={{ transform: `translateX(${isDay ? 0 : 100}%)` }} aria-hidden="true"></span>
                  <button type="button" aria-pressed={isDay} onClick={() => changeView('day')}>
                    {t('reservation.view.day')}
                  </button>
                  <button type="button" aria-pressed={!isDay} onClick={() => changeView('week')}>
                    {t('reservation.view.week')}
                  </button>
                </div>
              </div>
              <div className="legend" data-guide="schedule-grid">
                {STATES.map(([tone, text]) => (
                  <span key={tone}>
                    <i className={'sw s-' + tone}></i>
                    {t(text)}
                  </span>
                ))}
                <span>
                  <i className="sw nocust"></i>{t('reservation.legend.noCustomer')}
                </span>
                <span>
                  <i className="sw off out"></i>{t('reservation.outOfHours')}
                </span>
                <span>
                  <i className="sw off regular"></i>{t('reservation.regularOff')}
                </span>
                <span>
                  <i className="sw off dayoff"></i>{t('reservation.legend.dayOff')}
                </span>
              </div>

              <div className="grid-scroll">
                <div className="grid" style={{ minWidth: isDay ? 0 : 640 }}>
                  <div className="g-head">
                    <div className="axis-sp"></div>
                    {isDay
                      ? staffCols.map((s, i) => (
                          <div key={s.id} className="col-h static">
                            <b>{s.name}</b>
                            <span className="num">{t('reservation.count', { n: blocks.filter((b) => b.col === i).length })}</span>
                          </div>
                        ))
                      : dates.map((d, i) => (
                          <button
                            key={d}
                            type="button"
                            className={'col-h' + (d === today ? ' today' : '') + (d === anchor ? ' on' : '')}
                            onClick={() => goTo(d)}
                            onDoubleClick={() => changeView('day', d)}
                            title={t('reservation.schedule.dblClick')}
                            aria-label={`${monthDay(d)} (${dowLabel(i)})`}
                          >
                            <span className="ch-w">{dowLabel(i)}</span>
                            <span className="ch-d num">{`${Number(d.slice(5, 7))}.${d.slice(8, 10)}`}</span>
                          </button>
                        ))}
                  </div>
                  <div className="g-body">
                    <div className="axis" style={{ height: gridHeight }}>
                      {axisHours.map((h) => (
                        <span key={h} className="num" style={{ top: (h - axis.start) * HH }}>
                          {(h < 10 ? '0' : '') + h}:00
                        </span>
                      ))}
                    </div>
                    <div className="lanes" style={{ height: gridHeight }}>
                      {axisHours.map((h) => (
                        <div key={h} className="hl" style={{ top: (h - axis.start) * HH }}></div>
                      ))}
                      {colDefs.map((c, i) => (
                        <div key={c.key} className={'col' + (c.date === today ? ' today' : '')} style={{ left: `${i * gW}%`, width: `${gW}%` }}></div>
                      ))}
                      {/* 선택할 수 없는 시간: 영업시간 밖, 정기 휴무 요일, 매장 · 스탭 휴무일 (FR-RSV-02). 일간은 스탭 열마다 그 스탭의 휴무일도 반영 */}
                      {colDefs.flatMap((c, i) => {
                        const off = data ? dayOffOn(data.dayOffs, c.date, c.staffId) : null;
                        const ranges: [number, number][] = off !== null ? [[axis.start * 60, axis.end * 60]] : closedRanges(hours, c.dow, axis);
                        // 칸 모양은 막힌 이유대로: 임시 휴무(휴무일 등록) · 정기 휴무(영업시간이 빈 요일) · 영업시간 밖 (#593)
                        const regular = off === null && hoursOfDay(hours, c.dow).some((h) => !h.open);
                        const kind = off !== null ? 'dayoff' : regular ? 'regular' : 'out';
                        const label = off !== null ? `${t('reservation.dayOff')}${off ? ' · ' + off : ''}` : regular ? t('reservation.regularOff') : t('reservation.outOfHours');
                        return ranges.map(([a, b], k) => (
                          <div
                            key={`${c.key}-${k}`}
                            className={`off ${kind}`}
                            title={label}
                            style={{ top: topOf(a), height: topOf(b) - topOf(a), left: `${i * gW}%`, width: `${gW}%` }}
                          >
                            {kind !== 'out' && k === 0 ? <span>{label}</span> : null}
                          </div>
                        ));
                      })}
                      {blocks.map((b) => {
                        const p = pos.get(b.id);
                        if (!p || p.hidden) return null;
                        // 주간 보기에서 겹친 예약이 접혀 있으면: 첫 카드만 칸 전체로, 오른쪽에 「+N건」 자리를 비운다 (#609)
                        if (!isDay && hiddenNear(b) > 0) return block(b, b.col * gW, gW, false, true);
                        const w = gW / p.n;
                        return block(b, b.col * gW + p.lane * w, w);
                      })}
                      {/* 3건 이상 겹치면 보이는 카드의 이름 줄 맨 오른쪽에 「+N」(그 카드 시간에 접힌 예약 수). 누르면 그 시간과 겹치는 예약 목록 */}
                      {blocks.map((b) => {
                        const p = pos.get(b.id);
                        if (isDay || !p || p.hidden || p.lane !== 0) return null;
                        const n = hiddenNear(b);
                        if (!n) return null;
                        return (
                          <button
                            key={`ov-${b.id}`}
                            type="button"
                            className="ov-tag num"
                            title={t('reservation.overlap.badgeTitle', { n })}
                            aria-label={t('reservation.overlap.badgeTitle', { n })}
                            onClick={() => setOverlap({ col: b.col, start: b.start, end: b.end })}
                            // 카드 첫 줄(이름 줄) 높이에 맞춰 카드 오른쪽 안쪽. 카드는 그만큼 오른쪽 여백을 둔다 (.blk.stacked)
                            style={{ top: topOf(b.start) + 2 + (cardHeight(b) < 44 ? (cardHeight(b) - 20) / 2 : 6), left: `calc(${(b.col + 1) * gW}% - 3px - 8px)` }}
                          >
                            {t('reservation.overlap.tag', { n })}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {!data && !loadFailed ? <p className="empty-note">{t('common.loading')}</p> : null}
                  {loadFailed ? (
                    <p className="empty-note">
                      {t('reservation.loadFailed')}{' '}
                      <button type="button" className="btn btn-sm" onClick={retry}>
                        {t('common.retry')}
                      </button>
                    </p>
                  ) : null}
                  {data && isDay && staffCols.length === 0 ? <p className="empty-note">{t('reservation.schedule.noStaff')}</p> : null}
                  {data && (!isDay || staffCols.length > 0) && blocks.length === 0 ? (
                    <p className="empty-note">{isDay ? t('reservation.schedule.emptyOnDay') : t('reservation.schedule.emptyInPeriod')}</p>
                  ) : null}
                </div>
              </div>
              <p className="meta foot">{t('reservation.schedule.foot')}</p>
            </section>
          </div>
        ) : null}
      </div>
      {creating ? <ReservationForm editId={null} initialDate={anchor} staff={staff} onClose={closeForm} onSaved={saved} onStale={stale} /> : null}
      {overlap && overlapRows.length ? (
        <OverlapDialog
          title={t('reservation.overlap.title', {
            date: monthDay(dates[overlap.col]),
            dow: dowLabel(overlap.col),
            range: `${formatMinutes(overlap.start)}–${formatMinutes(overlap.end)}`,
            n: overlapRows.length,
          })}
          onClose={() => setOverlap(null)}
          onDayView={() => {
            changeView('day', dates[overlap.col]);
            setOverlap(null);
          }}
        >
          {overlapRows.map((b) => {
            const who = b.r.customer ? (b.r.customer.name ?? t('reservation.noName')) : (CHANNEL_LABEL[b.r.channel] ?? b.r.channel);
            return (
              <AppLink key={b.id} href={`/reservations/detail?id=${b.id}`} className="ov-row">
                <span className={`ov-dot t-${b.tone}`} aria-hidden="true"></span>
                <span className="ov-time num">
                  {formatMinutes(b.start)}–{formatMinutes(b.end)}
                </span>
                <span className="ov-staff">{b.r.staff.name}</span>
                <span className="ov-main">
                  <b>{who}</b>
                  <span className="meta">{b.r.services.map((x) => x.name).join(' + ')}</span>
                </span>
                <span className="ov-state meta">{toneLabel(b.tone)}</span>
              </AppLink>
            );
          })}
        </OverlapDialog>
      ) : null}
    </>
  );
}

/** 겹친 예약 목록 팝업. 바깥을 누르거나 Esc로 닫힌다. 행을 누르면 예약 상세로 */
function OverlapDialog(props: { title: string; onClose: () => void; onDayView: () => void; children: React.ReactNode }) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="ov-bg" onClick={onClose}>
      <div className="ov-modal" role="dialog" aria-modal="true" aria-labelledby="ov-title" onClick={(e) => e.stopPropagation()}>
        <div className="ov-head">
          <h2 id="ov-title" className="h2">{props.title}</h2>
          <button type="button" className="btn btn-sm" onClick={onClose} autoFocus>
            {t('common.close')}
          </button>
        </div>
        <div className="ov-list">{props.children}</div>
        <div className="ov-foot">
          <button type="button" className="lk" onClick={props.onDayView}>
            {t('reservation.overlap.dayView')}
          </button>
        </div>
      </div>
    </div>
  );
}

// 잠긴 기능이면 캠페인 관리처럼 들어갈 때 PIN 입력 창을 먼저 보여 준다 (FR-ACC-08)
export default function SchedulePage() {
  return (
    <PinGate id="reservations" title={t('shell.nav.schedule')}>
      <SchedulePageBody />
    </PinGate>
  );
}
