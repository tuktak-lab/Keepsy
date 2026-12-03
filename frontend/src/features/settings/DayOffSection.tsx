import { useEffect, useState } from 'react';
import { toast } from '@/components/common/Toast';
import { ApiError, api } from '@/lib/api';
import { todayInSeoul, type DayOff } from '@/lib/calendar';
import { useNowMs } from '@/lib/clock';
import {
  REASON_MAX,
  dayOffConflicts,
  formatDayOffDate,
  monthRange,
  sameDays,
  shiftMonth,
  toDayOffRequest,
  toggleDay,
  upcomingMonthRanges,
  validateDayOff,
  type DayOffConflict,
  type DayOffValues,
  type DayReservation,
} from '@/lib/dayOffs';
import { detailsText } from '@/lib/reservationForm';
import { DAY_OF_WEEK, dowLabel } from '@/lib/calendar';
import { PushedReservations, type PushedReservation } from './PushedReservations';
import { t } from '@/lib/i18n';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';

// 휴무일 (FR-SET-07, C7). 매장 · 스탭 임시 휴무일(매장 운영 탭)과 스탭 정기 휴무 요일(스탭 관리 탭, StaffRegularOffSection). 변경은 원장 PIN이 필요하다 (api.ts가 PIN 창을 띄움).
// - 임시 휴무일: GET · POST /api/day-offs, DELETE /api/day-offs/{dayOffId} (docs CONTRACTS 4장). 조회는 최대 31일이라 달 단위로 본다
// - 스탭 정기 휴무 요일: GET /api/staff?includeInactive=true의 regularDaysOff, 바꾸기는 PATCH /api/staff/{staffId}
// 휴무와 겹치는 확정 예약은 자동 취소하지 않고 목록으로 보여 준다 (F12). 매장 정기 휴무(요일)는 영업시간 구역에서 정한다 (FR-SET-01).

type Staff = { id: number; name: string; owner: boolean; regularDaysOff: string[]; status: 'ACTIVE' | 'INACTIVE' };

const errorText = (err: unknown): string =>
  err instanceof ApiError ? (err.code === 'invalid' ? (detailsText(err.details) ?? err.message) : err.message) : t('common.pin.tryLater');

export function DayOffSection() {
  const now = useNowMs();
  const today = now ? todayInSeoul(now) : null;

  const [staff, setStaff] = useState<Staff[] | null>(null);
  // 고른 달. 고르기 전에는 이번 달
  const [picked, setPicked] = useState<{ year: number; month0: number } | null>(null);
  const month = picked ?? (today ? { year: Number(today.slice(0, 4)), month0: Number(today.slice(5, 7)) - 1 } : null);
  const range = month ? monthRange(month.year, month.month0) : null;
  const rangeKey = range ? `${range.from}~${range.to}` : null;
  // 어느 달의 결과인지 키로 들고 있어, 달을 바꾸면 그 달 결과가 올 때까지 「불러오는 중」이 된다
  const [result, setResult] = useState<{ key: string; list: DayOff[] | null } | null>(null);
  const [reload, setReload] = useState(0);
  const [pushed, setPushed] = useState<{ title: string; items: PushedReservation[] }>({ title: '', items: [] });

  useEffect(() => {
    let cancelled = false;
    api<Staff[]>('/api/staff?includeInactive=true', { silent: true })
      .then((list) => !cancelled && setStaff(list))
      .catch(() => !cancelled && setStaff([])); // 스탭을 못 받으면 매장 휴무만 등록할 수 있다
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!rangeKey) return;
    let cancelled = false;
    const [from, to] = rangeKey.split('~');
    api<DayOff[]>(`/api/day-offs?from=${from}&to=${to}`, { silent: true })
      .then((list) => !cancelled && setResult({ key: rangeKey, list }))
      .catch(() => !cancelled && setResult({ key: rangeKey, list: null }));
    return () => {
      cancelled = true;
    };
  }, [rangeKey, reload]);

  // 이번 달부터 12개월 안에 임시 휴무일이 하나라도 있어야 월 이동을 보인다 (#643).
  // GET /api/day-offs는 한 번에 31일까지라 달마다 묻는다. 못 받으면 있다고 보고 월 이동을 그대로 보인다
  const thisMonth = today ? today.slice(0, 7) : null;
  const [hasAny, setHasAny] = useState<boolean | null>(null);
  const [anyReload, setAnyReload] = useState(0);
  useEffect(() => {
    if (!thisMonth) return;
    let cancelled = false;
    const ranges = upcomingMonthRanges(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)) - 1, 12);
    Promise.all(ranges.map((r) => api<DayOff[]>(`/api/day-offs?from=${r.from}&to=${r.to}`, { silent: true })))
      .then((lists) => !cancelled && setHasAny(lists.some((l) => l.length > 0)))
      .catch(() => !cancelled && setHasAny(true));
    return () => {
      cancelled = true;
    };
  }, [thisMonth, anyReload]);

  const current = result && result.key === rangeKey ? result : null;
  const dayOffs = current?.list ?? null;
  const listFailed = current !== null && current.list === null;
  // 휴무일이 하나도 없으면 월 이동 · 그룹 목록 대신 안내 한 줄만 (보고 있는 달에 있으면 늘 보인다)
  const noneAtAll = hasAny === false && (dayOffs?.length ?? 0) === 0 && !listFailed;
  const setDayOffs = (update: (list: DayOff[]) => DayOff[]) => setResult((r) => (r && r.list ? { ...r, list: update(r.list) } : r));
  const setMonth = (m: { year: number; month0: number }) => setPicked(m);
  const retryList = () => {
    setResult(null);
    setReload((n) => n + 1);
  };

  const active = (staff ?? []).filter((s) => s.status === 'ACTIVE');
  const staffName = (id: number | null) => (id === null ? null : ((staff ?? []).find((s) => s.id === id)?.name ?? t('settings.dayoff.staffFallback', { id })));

  return (
    <section id="st-dayoff" className="st-card">
      <h2>{t('settings.dayoff.title')}</h2>
      <p className="st-meta">{t('settings.dayoff.note')}</p>

      {today && staff ? (
        <DayOffForm
          today={today}
          staff={active}
          onAdded={(items, date) => {
            setPushed({ title: t('settings.dayoff.onDay'), items });
            // 등록한 날의 달로 옮겨 바로 보이게 한다
            const y = Number(date.slice(0, 4));
            const m0 = Number(date.slice(5, 7)) - 1;
            if (month && month.year === y && month.month0 === m0) retryList();
            else setMonth({ year: y, month0: m0 });
            setHasAny(true);
          }}
        />
      ) : null}

      <PushedReservations title={pushed.title} items={pushed.items} onDismiss={() => setPushed({ title: '', items: [] })} />

      <div>
        {/* 머리글(매장 임시 휴무 · 월 이동) 아래 얇은 구분선. 제목이 「임시 휴무일」이라 같은 문구는 다시 쓰지 않는다 (#643 · #668) */}
        <div className="st-row" style={{ borderBottom: '1px solid #F1E4E0', marginTop: 14, paddingBottom: 8, alignItems: 'flex-end', justifyContent: 'space-between' }}>
          {noneAtAll ? (
            <p className="st-meta" style={{ margin: 0 }}>{t('settings.dayoff.emptyAll')}</p>
          ) : month ? (
            <>
              {/* 왼쪽: 「매장 임시 휴무 N」 머리글 (이번 달 휴무일이 있을 때), 오른쪽 끝: 월 이동 (#668) */}
              <span className="st-meta" style={{ fontWeight: 600 }}>
                {dayOffs && dayOffs.length > 0 ? (
                  <>
                    {t('settings.dayoff.shopGroup')} <span className="num">{dayOffs.filter((d) => d.staffId === null).length}</span>
                  </>
                ) : null}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
                <button type="button" className="st-mnav" aria-label={t('settings.dayoff.prevMonth')} onClick={() => setMonth(shiftMonth(month.year, month.month0, -1))}>
                  ‹
                </button>
                <span className="num" style={{ minWidth: 92, textAlign: 'center', fontWeight: 600 }}>
                  {t('settings.dayoff.monthLabel', { year: month.year, month: month.month0 + 1 })}
                </span>
                <button type="button" className="st-mnav" aria-label={t('settings.dayoff.nextMonth')} onClick={() => setMonth(shiftMonth(month.year, month.month0, 1))}>
                  ›
                </button>
              </span>
            </>
          ) : null}
        </div>
        {noneAtAll ? null : listFailed ? (
          <p className="st-meta">
            {t('settings.loadFailedDot')}{' '}
            <button type="button" className="st-btn" onClick={retryList}>
              {t('common.retry')}
            </button>
          </p>
        ) : !dayOffs ? (
          <p className="st-meta">{t('common.loading')}</p>
        ) : dayOffs.length === 0 ? (
          <p className="st-meta">{t('settings.dayoff.emptyMonth')}</p>
        ) : (
          // 매장 임시 휴무(사정상 매장 휴무)와 스탭 개인 휴무를 나눠 보인다 (#543)
          ([
            ['settings.dayoff.shopGroup', dayOffs.filter((d) => d.staffId === null)],
            ['settings.dayoff.staffGroup', dayOffs.filter((d) => d.staffId !== null)],
          ] as const).map(([title, list]) => (
            <div key={title} style={{ marginTop: title === 'settings.dayoff.shopGroup' ? 0 : 12 }}>
              {/* 매장 그룹의 머리글은 위 월 이동 줄 왼쪽에 있다 (#668) */}
              {title === 'settings.dayoff.shopGroup' ? null : (
                <div className="st-meta" style={{ fontWeight: 600, paddingBottom: 8, borderBottom: '1px solid #F1E4E0' }}>
                  {t(title)} <span className="num">{list.length}</span>
                </div>
              )}
              {list.length === 0 ? (
                <p className="st-meta">{t('settings.dayoff.noneInGroup')}</p>
              ) : (
                list.map((d) => (
                  <DayOffRow
                    key={d.id}
                    dayOff={d}
                    staffName={staffName(d.staffId)}
                    past={today !== null && d.date < today}
                    onDeleted={() => {
                      setDayOffs((list) => list.filter((x) => x.id !== d.id));
                      setAnyReload((n) => n + 1); // 마지막 휴무일을 지웠으면 월 이동을 숨긴다
                    }}
                  />
                ))
              )}
            </div>
          ))
        )}
      </div>

    </section>
  );
}

/** 스탭 정기 휴무 요일 (FR-SET-07). 매장 설정 「스탭 관리」 탭 (#543) */
export function StaffRegularOffSection() {
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [staffFailed, setStaffFailed] = useState(false);
  const [staffReload, setStaffReload] = useState(0);
  const [pushed, setPushed] = useState<{ title: string; items: PushedReservation[] }>({ title: '', items: [] });

  useEffect(() => {
    let cancelled = false;
    api<Staff[]>('/api/staff?includeInactive=true', { silent: true })
      .then((list) => !cancelled && setStaff(list))
      .catch(() => !cancelled && setStaffFailed(true));
    return () => {
      cancelled = true;
    };
  }, [staffReload]);

  const loadStaff = () => {
    setStaffFailed(false);
    setStaffReload((n) => n + 1);
  };
  const active = (staff ?? []).filter((s) => s.status === 'ACTIVE');

  return (
    <section id="st-regular" className="st-card">
      <h2>{t('settings.dayoff.staffRegular')}</h2>
      <PushedReservations title={pushed.title} items={pushed.items} onDismiss={() => setPushed({ title: '', items: [] })} />
      <div>
        <p className="st-meta">{t('settings.dayoff.staffNote')}</p>
        {staffFailed ? (
          <p className="st-meta">
            {t('settings.dayoff.staffFailed')}{' '}
            <button type="button" className="st-btn" onClick={loadStaff}>
              {t('common.retry')}
            </button>
          </p>
        ) : !staff ? (
          <p className="st-meta">{t('common.loading')}</p>
        ) : active.length === 0 ? (
          <p className="st-meta">{t('settings.dayoff.noActiveStaff')}</p>
        ) : (
          active.map((s) => (
            <RegularDaysRow
              key={s.id}
              staff={s}
              onSaved={(days, items) => {
                setStaff((list) => (list ?? []).map((x) => (x.id === s.id ? { ...x, regularDaysOff: days } : x)));
                setPushed({ title: t('settings.dayoff.staffRegularOn', { name: s.name }), items });
              }}
            />
          ))
        )}
      </div>
    </section>
  );
}

// 입력 중인 임시 휴무일 (#644). 설정 탭을 옮기거나 새로고침해도, 충돌 예약을 열어 옮기고 돌아와도 이어서 쓰게 탭 단위로 둔다
const DRAFT_KEY = 'keepsy.dayOffDraft';
const EMPTY_DRAFT: DayOffValues = { date: '', target: 'SHOP', reason: '' };
function readDraft(): DayOffValues {
  try {
    const v = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as Partial<DayOffValues> | null;
    return v ? { date: String(v.date ?? ''), target: String(v.target ?? 'SHOP'), reason: String(v.reason ?? '') } : EMPTY_DRAFT;
  } catch {
    return EMPTY_DRAFT;
  }
}
function writeDraft(v: DayOffValues) {
  try {
    if (v.date === '' && v.target === 'SHOP' && v.reason === '') sessionStorage.removeItem(DRAFT_KEY);
    else sessionStorage.setItem(DRAFT_KEY, JSON.stringify(v));
  } catch {
    // 저장소를 못 쓰면 복원만 안 된다
  }
}

/** 임시 휴무일 등록 줄 */
function DayOffForm(props: { today: string; staff: Staff[]; onAdded: (pushed: PushedReservation[], date: string) => void }) {
  const [values, setValues] = useState<DayOffValues>(readDraft);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const edit = (patch: Partial<DayOffValues>) => {
    setError('');
    const next = { ...values, ...patch };
    setValues(next);
    writeDraft(next);
  };

  // 고른 날 · 대상에 걸리는 확정 예약 (#644, F92). 날짜 · 대상을 바꾸거나 이 탭으로 돌아올 때마다 최신 예약으로 다시 본다.
  // 취소 · 다른 날이나 스탭으로 옮긴 예약은 빠지고, 남아 있으면 등록을 막는다. 서버도 등록할 때 다시 확인한다
  const checkKey = /^\d{4}-\d{2}-\d{2}$/.test(values.date) && values.date >= props.today ? `${values.date}|${values.target}` : null;
  const [conflict, setConflict] = useState<{ key: string; list: DayOffConflict[] } | null>(null);
  const [recheck, setRecheck] = useState(0);
  useEffect(() => {
    if (!checkKey) return;
    let cancelled = false;
    const [date, target] = checkKey.split('|');
    api<{ reservations: DayReservation[] }>(`/api/reservations?from=${date}&to=${date}`, { silent: true })
      .then((res) => !cancelled && setConflict({ key: checkKey, list: dayOffConflicts(res?.reservations ?? [], target, Date.now()) }))
      .catch(() => {
        // 못 받으면 목록 없이 둔다. 등록할 때 서버가 막으면 그 응답의 목록을 보인다
      });
    return () => {
      cancelled = true;
    };
  }, [checkKey, recheck]);
  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && setRecheck((n) => n + 1);
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, []);
  const conflicts = conflict && conflict.key === checkKey ? conflict.list : [];

  async function add() {
    const problem = validateDayOff(values, props.today);
    if (problem) return setError(problem);
    if (conflicts.length > 0) return; // 남은 예약을 먼저 옮기거나 취소해야 한다
    setBusy(true);
    setError('');
    try {
      const res = await api<{ id: number; pushedReservations?: PushedReservation[] }>('/api/day-offs', { method: 'POST', body: toDayOffRequest(values), silent: true });
      toast(t('settings.dayoff.addedToast'));
      props.onAdded(res?.pushedReservations ?? [], values.date);
      setValues(EMPTY_DRAFT);
      writeDraft(EMPTY_DRAFT);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'conflict' && Array.isArray(err.details) && checkKey) {
        // 목록을 본 뒤에 새로 잡힌 예약까지 서버가 막았다: 그 목록으로 바꿔 보인다
        setConflict({ key: checkKey, list: err.details as DayOffConflict[] });
      } else {
        setError(err instanceof ApiError && err.code === 'duplicate' ? t('settings.dayoff.duplicate') : errorText(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="st-grid">
        <div className="st-field" style={{ flex: '0 1 180px' }}>
          <label className="st-lbl" htmlFor="dayoff-date">
            {t('settings.dayoff.date')}
          </label>
          <input id="dayoff-date" type="date" className="st-fld num" min={props.today} value={values.date} onChange={(e) => edit({ date: e.target.value })} />
        </div>
        <div className="st-field" style={{ flex: '0 1 200px' }}>
          <label className="st-lbl" htmlFor="dayoff-target">
            {t('settings.dayoff.target')}
          </label>
          <select id="dayoff-target" className="st-fld" value={values.target} onChange={(e) => edit({ target: e.target.value })}>
            <option value="SHOP">{t('settings.dayoff.wholeShop')}</option>
            {props.staff.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="st-field">
          <label className="st-lbl" htmlFor="dayoff-reason">
            {t('settings.dayoff.reason')}
          </label>
          <input id="dayoff-reason" className="st-fld" maxLength={REASON_MAX} placeholder={t('settings.dayoff.reasonPlaceholder')} value={values.reason} onChange={(e) => edit({ reason: e.target.value })} />
        </div>
        <div className="st-field" style={{ flex: '0 0 auto', justifyContent: 'flex-end' }}>
          <button type="button" className="st-btn p" style={{ height: 44, minHeight: 44, padding: "0 20px" }} disabled={busy || conflicts.length > 0} onClick={() => void add()}>
            {busy ? t('settings.dayoff.registering') : t('settings.dayoff.registerBtn')}
          </button>
        </div>
      </div>
      {conflicts.length > 0 ? (
        <div role="alert" style={{ marginTop: 10 }}>
          <PushedReservations title={t('settings.dayoff.conflictOn')} items={conflicts} />
          <p className="st-err" style={{ marginTop: 6 }}>
            {t('settings.dayoff.conflictBlock')}
          </p>
        </div>
      ) : null}
      {error ? (
        <p className="st-err" role="alert" style={{ marginTop: 8 }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** 휴무일 줄 안의 삭제 · 확인 버튼은 기본(36px)보다 살짝 작게 (#668) */
const SMALL_BTN = { height: 30, minHeight: 30, padding: '0 12px', fontSize: 12 } as const;
/** 삭제는 휴지통 아이콘 버튼 (글자는 aria-label · title) */
const ICON_BTN = { width: 30, height: 30, minHeight: 30, padding: 0 } as const;

/** 임시 휴무일 한 줄. 삭제는 한 번 더 확인한다 */
function DayOffRow(props: { dayOff: DayOff; staffName: string | null; past: boolean; onDeleted: () => void }) {
  const { dayOff: d } = props;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api<void>(`/api/day-offs/${d.id}`, { method: 'DELETE', silent: true });
      toast(t('settings.dayoff.deletedToast'));
      props.onDeleted();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <div className="st-row">
      <span className="nm num" style={{ width: 120, color: props.past ? '#6B605B' : undefined }}>
        {formatDayOffDate(d.date)}
      </span>
      <span className={props.staffName ? 'st-tag w' : 'st-tag'}>{props.staffName ?? t('settings.dayoff.shopOff')}</span>
      <span className="grow st-meta">{d.reason ?? ''}</span>
      {error ? (
        <span className="st-err" role="alert">
          {error}
        </span>
      ) : null}
      {confirm ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span className="st-meta">{t('settings.dayoff.deleteNote')}</span>
          <button type="button" className="st-btn" style={SMALL_BTN} disabled={busy} onClick={() => setConfirm(false)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="st-btn p" style={SMALL_BTN} disabled={busy} onClick={() => void remove()}>
            {busy ? t('customer.deleting') : t('customer.delete')}
          </button>
        </span>
      ) : (
        <button type="button" className="st-btn" style={ICON_BTN} aria-label={t('customer.delete')} title={t('customer.delete')} onClick={() => setConfirm(true)}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 6h18" />
            <path d="M8 6V4h8v2" />
            <path d="M19 6l-1 14H6L5 6" />
            <path d="M10 11v6M14 11v6" />
          </svg>
        </button>
      )}
    </div>
  );
}

/** 스탭 한 명의 정기 휴무 요일 */
function RegularDaysRow(props: { staff: Staff; onSaved: (days: string[], pushed: PushedReservation[]) => void }) {
  const { staff: s } = props;
  const [days, setDays] = useState<string[]>(s.regularDaysOff);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = !sameDays(days, s.regularDaysOff);

  // 스탭마다 이 줄이 따로 있어, 변경이 있는 줄이 여럿이면 이동 전 확인의 [저장]이 모두 저장한다 (#637)
  useUnsavedChanges(dirty, save);

  async function save(): Promise<boolean> {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ pushedReservations: PushedReservation[] }>(`/api/staff/${s.id}`, { method: 'PATCH', body: { regularDaysOff: days }, silent: true });
      toast(t('settings.dayoff.staffSaved', { name: s.name }));
      props.onSaved(days, res?.pushedReservations ?? []);
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="st-row">
      <span className="nm" style={{ width: 96 }}>
        {s.name}
        {s.owner ? <span className="st-meta">{t('settings.dayoff.owner')}</span> : null}
      </span>
      <span className="st-seg" role="group" aria-label={t('settings.dayoff.staffAria', { name: s.name })}>
        {DAY_OF_WEEK.map((day, i) => (
          <button key={day} type="button" aria-pressed={days.includes(day)} onClick={() => (setError(''), setDays(toggleDay(days, day)))}>
            {dowLabel(i)}
          </button>
        ))}
      </span>
      <span className="grow st-meta">{days.length === 0 ? t('settings.dayoff.none') : t('settings.dayoff.weekly', { days: DAY_OF_WEEK.flatMap((d, i) => (days.includes(d) ? [dowLabel(i)] : [])).join(' · ') })}</span>
      {error ? (
        <span className="st-err" role="alert">
          {error}
        </span>
      ) : null}
      {dirty ? (
        <span style={{ display: 'inline-flex', gap: 8 }}>
          <button type="button" className="st-btn" disabled={busy} onClick={() => (setError(''), setDays(s.regularDaysOff))}>
            {t('settings.revert')}
          </button>
          <button type="button" className="st-btn p" disabled={busy} onClick={() => void save()}>
            {busy ? t('common.saving') : t('customer.save')}
          </button>
        </span>
      ) : null}
    </div>
  );
}
