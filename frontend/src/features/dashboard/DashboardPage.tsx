import { useEffect, useState, type ReactNode } from 'react';
import { AppLink } from '@/components/common/AppLink';
import { openPinDialog } from '@/components/common/PinDialog';
import styleText from './DashboardPage.css?inline';
import { useStyleSheet } from '@/hooks/useStyleSheet';
import { CountUp } from '@/components/common/CountUp';
import { api, type Page } from '@/lib/api';
import { PERIODS, type Period } from '@/lib/analytics';
import { CHANNEL_LABEL, dayIndex, dowLabel, hmOf, withAllDay, type Channel, type OpeningHour } from '@/lib/calendar';
import { rateText } from '@/lib/campaignResult';
import { bookedCount, closedDays, isActive, ratioText } from '@/lib/dashboard';
import { nextActionLabel, STATUS_TABS } from '@/lib/insights';
import { seoulToday } from '@/lib/customerDetail';
import { CATEGORY_LABEL, type Category } from '@/lib/menus';
import { canOpen, useSession } from '@/lib/session';
import { t } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages/ko';

// CRM 대시보드 (FR-DSH-01~06). 대시보드 자체는 DASHBOARD_SEARCH(공용 고정)이고, 아래 두 영역만 기능 키가 다르다 (명세서 2장):
// - 오늘 관리할 고객 · 재방문 상태 · 주기 도래 숫자: INSIGHT / 최근 캠페인 성과 · 재예약 전환율: CAMPAIGN_VIEW
//   PIN으로 잠겨 있으면 화면을 열자마자 PIN 창을 띄우지 않고 영역을 가려 두었다가, [PIN 입력] 뒤에 불러온다 (FR-DSH-02 · 04)
// API (docs CONTRACTS 4장): GET /api/dashboard/today · care-targets · recent-campaigns · booking-channels, GET /api/insights(상태별 인원), GET /api/customers(전체 인원)

type Resv = {
  id: number;
  status: string;
  startAt: string;
  staff: { id: number; name: string };
  consultFirst: boolean;
  channel: Channel;
  customer: { id: number; name: string | null; hasCaution: boolean } | null;
  services: { serviceMenuId: number; name: string }[];
};
type Today = { today: Resv[]; unclosed: Resv[]; week: { date: string; counts: { CONFIRMED: number; COMPLETED: number; CANCELED: number; NO_SHOW: number } }[] };
type Care = { customerId: number; name: string; category: Category; status: string; elapsedDays: number; marketingConsent: boolean; nextAction: string | null };
type Recent = { id: number; name: string; category: Category; sentAt: string; reachedCount: number; rebookedCount: number };
type Channels = { from: string; to: string; total: number; channels: { channel: Channel; count: number; ratio: number }[] };

const SEG_COLOR: Record<string, string> = { SCHEDULED: '#F0DAD6', DUE: '#7A4450', CHURN_SIGNAL: '#CC9A9E', LONG_ABSENT: '#C9BDB9' };
/** 마감 안 된 예약 카드에는 이만큼만 보이고, 나머지는 [전체 n건 보기] 팝업에서 본다 (#538) */
const UNCLOSED_PREVIEW = 3;
/** 이번 주 예약 그래프 세로 눈금의 기본 최대 건수 */
const WEEK_SCALE = 40;

const SEGS: { status: string; label: MessageKey; rule: MessageKey }[] = [
  { status: 'SCHEDULED', label: 'dashboard.seg.scheduled', rule: 'dashboard.seg.ruleScheduled' },
  { status: 'DUE', label: 'prediction.status.due', rule: 'dashboard.seg.ruleDue' },
  { status: 'CHURN_SIGNAL', label: 'prediction.status.churn', rule: 'dashboard.seg.ruleChurn' },
  { status: 'LONG_ABSENT', label: 'prediction.status.long', rule: 'dashboard.seg.ruleLong' },
];
const md = (iso: string) => `${Number(iso.slice(5, 7))}.${iso.slice(8, 10)}`;
const resvName = (r: Resv) => r.customer?.name ?? t('dashboard.noCustomerResv', { channel: CHANNEL_LABEL[r.channel] ?? r.channel });

/** PIN으로 잠긴 영역: 가려 두고 버튼으로 PIN을 받는다 (인증되면 세션이 바뀌어 다시 불러온다) */
function Locked(props: { what: string }) {
  return (
    <div style={{ padding: '12px 0 18px', display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'flex-start' }}>
      <p className="kp-card-sub" style={{ margin: 0, whiteSpace: 'pre-line' }}>{t('dashboard.locked.body', { what: props.what })}</p>
      <button type="button" className="kp-btn p" onClick={() => void openPinDialog({ owner: false, message: '' })}>
        {t('dashboard.locked.button')}
      </button>
    </div>
  );
}

/** 마감 안 된 예약 전체 목록 팝업 (#538). Esc · 바깥 클릭 · [닫기]로 닫는다 */
function UnclosedDialog(props: { count: number; onClose: () => void; children: ReactNode }) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="kp-modal-bg" onClick={onClose}>
      <div className="kp-modal" role="dialog" aria-modal="true" aria-labelledby="unclosed-title" onClick={(e) => e.stopPropagation()}>
        <div className="kp-card-head">
          <div>
            <h2 id="unclosed-title" className="kp-card-title">{t('dashboard.unclosed.dialog', { n: props.count })}</h2>
            <p className="kp-card-sub">{t('dashboard.unclosed.dialogSub')}</p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} autoFocus>
            {t('common.close')}
          </button>
        </div>
        <div className="kp-modal-list">{props.count === 0 ? <p className="kp-card-sub">{t('dashboard.unclosed.empty')}</p> : props.children}</div>
      </div>
    </div>
  );
}

function Card(props: { title: string; sub?: string; head?: ReactNode; className?: string; guide?: string; children: ReactNode }) {
  return (
    <section className={'kp-card ' + (props.className ?? 'kp-care')} aria-label={props.title}>
      <div className="kp-card-head" data-guide={props.guide}>
        <div>
          <h2 className="kp-card-title">{props.title}</h2>
          {props.sub ? <p className="kp-card-sub" style={{ marginLeft: 0 }}>{props.sub}</p> : null}
        </div>
        {props.head}
      </div>
      {props.children}
    </section>
  );
}

export default function DashboardPage() {
  useStyleSheet('DashboardPage', styleText);
  const session = useSession();
  const open = (key: string) => canOpen(session, key);
  const insightOpen = open('INSIGHT');
  const campaignOpen = open('CAMPAIGN_VIEW');
  const customerOpen = open('CUSTOMER_VIEW');

  const [today, setToday] = useState<Today | null>(null);
  const [customers, setCustomers] = useState<number | null>(null);
  const [care, setCare] = useState<Care[] | null>(null);
  const [segCounts, setSegCounts] = useState<Record<string, number> | null>(null);
  const [recent, setRecent] = useState<Recent[] | null>(null);
  const [period, setPeriod] = useState<Period>('THIS_MONTH');
  // 마감 안 된 예약 전체 목록 팝업 (#538)
  const [unclosedOpen, setUnclosedOpen] = useState(false);
  // 이번 주 휴무일 (정기 휴무 · 매장 임시 휴무). 못 읽으면 null로 두고 모든 날을 보여 준다
  const [weekClosed, setWeekClosed] = useState<boolean[] | null>(null);
  const [channels, setChannels] = useState<{ period: Period; value: Channels } | null>(null);
  const [drawn, setDrawn] = useState(false);
  // 카드별 불러오기 실패 (#346). 실패를 삼키지 않고 그 카드에 「불러오지 못함」을 보인다
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const markFailed = (key: string) => setFailed((f) => ({ ...f, [key]: true }));
  // 「다시 시도」를 누르면 실패 표시를 지우고 카드를 모두 다시 받는다 (#487)
  const [reload, setReload] = useState(0);
  const retry = () => {
    setFailed({});
    setReload((n) => n + 1);
  };
  const loadingText = (key: string) =>
    failed[key] ? (
      <>
        {t('dashboard.failed')}{' '}
        <button type="button" className="btn btn-sm" onClick={retry}>
          {t('common.retry')}
        </button>
      </>
    ) : (
      t('common.loading')
    );

  // 첫 진입 시 도넛이 0에서 채워지도록 다음 프레임에 켭니다
  useEffect(() => {
    const r = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(r);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api<Today>('/api/dashboard/today', { silent: true }).then((t) => !cancelled && setToday(t), () => !cancelled && markFailed('today'));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  // 이번 주 그래프에서 휴무일은 건수를 빼고 「휴무」로 보인다 (0건과 헷갈리지 않게)
  const weekDates = today?.week.map((d) => d.date).join(',') ?? '';
  useEffect(() => {
    if (!weekDates) return;
    const dates = weekDates.split(',');
    let cancelled = false;
    Promise.all([
      api<{ openingHours: OpeningHour[] }>('/api/shop', { silent: true }),
      api<{ date: string; staffId: number | null }[]>(`/api/day-offs?from=${dates[0]}&to=${dates[dates.length - 1]}`, { silent: true }),
    ])
      .then(([shop, offs]) => !cancelled && setWeekClosed(closedDays(dates, withAllDay(shop.openingHours), offs)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [weekDates]);

  useEffect(() => {
    if (!customerOpen) return;
    let cancelled = false;
    api<Page<unknown>>('/api/customers?page=0&size=1', { silent: true }).then((p) => !cancelled && setCustomers(p.totalElements), () => !cancelled && markFailed('customers'));
    return () => {
      cancelled = true;
    };
  }, [customerOpen, reload]);

  useEffect(() => {
    if (!insightOpen) return;
    let cancelled = false;
    api<Care[]>('/api/dashboard/care-targets', { silent: true }).then((c) => !cancelled && setCare(c), () => !cancelled && markFailed('care'));
    Promise.all(SEGS.map((s) => api<Page<unknown>>(`/api/insights?status=${s.status}&page=0&size=1`, { silent: true }).then((p) => [s.status, p.totalElements] as const)))
      .then((pairs) => !cancelled && setSegCounts(Object.fromEntries(pairs)))
      .catch(() => !cancelled && markFailed('segments'));
    return () => {
      cancelled = true;
    };
  }, [insightOpen, reload]);

  useEffect(() => {
    if (!campaignOpen) return;
    let cancelled = false;
    api<Recent[]>('/api/dashboard/recent-campaigns', { silent: true }).then((r) => !cancelled && setRecent(r), () => !cancelled && markFailed('recent'));
    return () => {
      cancelled = true;
    };
  }, [campaignOpen, reload]);

  useEffect(() => {
    let cancelled = false;
    api<Channels>(`/api/dashboard/booking-channels?period=${period}`, { silent: true }).then((value) => !cancelled && setChannels({ period, value }), () => !cancelled && markFailed(`channels-${period}`));
    return () => {
      cancelled = true;
    };
  }, [period, reload]);

  const todayList = today?.today.filter((r) => isActive(r.status)) ?? null;
  // 기간을 바꾸는 동안에도 앞 기간 값을 흐리게 남겨 카드가 깜빡이지 않게 (#538). 처음 한 번만 「불러오는 중」
  const ch = channels?.value ?? null;
  const chStale = channels !== null && channels.period !== period;
  const weekOpen = (today?.week ?? []).filter((_, i) => !weekClosed?.[i]);
  // 세로 눈금은 0~40건 고정 (10건 간격). 40건을 넘는 날이 있으면 그 위 10단위까지 늘린다
  const weekScale = Math.max(WEEK_SCALE, Math.ceil(Math.max(0, ...weekOpen.map((d) => bookedCount(d.counts))) / 10) * 10);
  const weekTicks = Array.from({ length: weekScale / 10 + 1 }, (_, k) => k * 10);
  const weekY = (n: number) => 100 - (n / weekScale) * 90;
  // 이번 주 예약 꺾은선: 날짜 칸 가운데(x)와 높이(y)를 0~100 비율로. 위쪽 18%는 값 글자 자리
  const weekPts = (today?.week ?? []).map((d, i) => {
    const n = bookedCount(d.counts);
    return { date: d.date, n, x: ((i + 0.5) / 7) * 100, y: weekY(n), today: d.date === seoulToday(), closed: !!weekClosed?.[i] };
  });
  // 휴무일은 점을 찍지 않고, 선은 문 연 날끼리만 잇는다
  const weekLine = weekPts.filter((p) => !p.closed).map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
  const latest = recent?.[0];

  // 도넛 (관리 상태별 고객 × 시술 행)
  const segTotal = segCounts ? SEGS.reduce((a, s) => a + segCounts[s.status], 0) : 0;
  const R = 98;
  const C = 2 * Math.PI * R;
  const lens = SEGS.map((s) => (segTotal ? ((segCounts?.[s.status] ?? 0) / segTotal) * C : 0));
  const arcs = SEGS.map((s, i) => {
    const before = lens.slice(0, i).reduce((a, b) => a + b, 0);
    return { color: SEG_COLOR[s.status], dash: `${Math.max(lens[i] - 3, 0)} ${C - lens[i] + 3}`, off: -before };
  });

  const kpi = (href: string, head: string, value: ReactNode, note: ReactNode) => (
    <AppLink href={href} className="kp-kpi" key={head}>
      <div className="kp-kpi-head">{head}</div>
      <div className="kp-kpi-val num">{value}</div>
      <div className="kp-kpi-note">{note}</div>
    </AppLink>
  );
  const num = (n: number | null | undefined) => (n === null || n === undefined ? '-' : <CountUp value={n} />);
  // 마감 안 된 예약 한 줄: 누르면 그 예약의 시술 마감 카드 (FR-DSH-05). 카드와 팝업이 같이 쓴다
  const unclosedRow = (r: Resv) => (
    <AppLink href={`/reservations/closing?id=${r.id}`} className="kp-act-row" key={r.id} style={{ color: 'inherit' }}>
      <span className="num" style={{ fontWeight: 600, color: '#8A6F66', fontSize: '13px' }}>{md(r.startAt)}</span>
      <span style={{ display: 'flex', flexDirection: 'column' }}>
        <strong style={{ fontSize: '14px' }}>{resvName(r)}</strong>
        <span style={{ fontSize: '13px', color: '#4A3F3B' }}>
          {r.services.map((x) => x.name).join(' · ')} · {hmOf(r.startAt)} · {t('dashboard.kpi.unclosedNote')}
        </span>
      </span>
    </AppLink>
  );

  return (
    <>
      <div className="kp-wrap">
        <div className="kp-hero">
          <div>
            <p className="kp-eyebrow">KEEPSY · SMART BEAUTY CRM</p>
            <h1 className="kp-hello">
              {t('dashboard.hero.line1')}
              <br />
              <em>{t('dashboard.hero.line2')}</em>
            </h1>
            {/* 슬로건 아래 한 줄에 지금 근무자 이름을 넣어 인사한다. 근무자를 아직 못 읽었으면 이름 없이 */}
            <p className="kp-lead">
              {session?.currentStaff ? (
                <>
                  <b className="kp-greet-name">{t('dashboard.hero.greetName', { name: session.currentStaff.name })}</b>{' '}
                </>
              ) : null}
              {t('dashboard.hero.lead')}
            </p>
          </div>
        </div>

        <section className="kp-kpis kp-card" aria-label={t('dashboard.kpi.label')} data-guide="dashboard-kpis">
          {kpi('/customers', t('dashboard.kpi.customers'), num(customers), !customerOpen ? t('dashboard.kpi.pinNote') : failed.customers ? t('dashboard.kpi.failedNote') : t('dashboard.kpi.customersNote'))}
          {kpi('/reservations', t('dashboard.kpi.today'), num(todayList?.length), todayList ? t('dashboard.kpi.todayNote', { confirmed: todayList.filter((r) => r.status === 'CONFIRMED').length, consult: todayList.filter((r) => r.consultFirst).length }) : failed.today ? t('dashboard.kpi.failedNote') : '')}
          <button type="button" className="kp-kpi kp-kpi-btn" onClick={() => setUnclosedOpen(true)} disabled={!today}>
            <div className="kp-kpi-head">{t('dashboard.kpi.unclosed')}</div>
            <div className="kp-kpi-val num">{num(today?.unclosed.length)}</div>
            <div className="kp-kpi-note">{failed.today ? t('dashboard.kpi.failedNote') : t('dashboard.kpi.unclosedNote')}</div>
          </button>
          {kpi('/insights', t('dashboard.kpi.due'), num(insightOpen ? segCounts?.DUE : null), !insightOpen ? t('dashboard.kpi.pinNote') : failed.segments ? t('dashboard.kpi.failedNote') : t('dashboard.kpi.dueNote'))}
          {kpi(
            latest ? `/campaigns/detail?id=${latest.id}` : '/analytics',
            t('dashboard.kpi.rebook'),
            latest ? (rateText(latest.rebookedCount, latest.reachedCount) ?? '-') : '-',
            !campaignOpen ? t('dashboard.kpi.pinNote') : failed.recent ? t('dashboard.kpi.failedNote') : latest ? t('dashboard.kpi.rebookNote', { name: latest.name }) : t('dashboard.kpi.noCampaign'),
          )}
        </section>

        {/* 줄마다 두 카드의 위아래 끝을 맞춘다 (벤토 그리드). 1줄 그래프, 2줄 오늘 할 일, 3줄 관리할 고객(가로 전체) */}
        <div className="kp-grid">
          <Card title={t('dashboard.week.title')} sub={t('dashboard.week.sub')} className="kp-care kp-week">
            {!today ? (
              <p className="kp-card-sub">{loadingText('today')}</p>
            ) : (
              <div className="kp-line" role="img" aria-label={weekPts.map((p) => `${dowLabel(dayIndex(p.date))} ${md(p.date)} ${p.closed ? t('reservation.dayOff') : p.n}`).join(', ')}>
                <div className="kp-line-plot" aria-hidden="true">
                  {weekTicks.map((v) => (
                    <span key={v} className="kp-line-tick" style={{ top: `${weekY(v)}%` }}>
                      <em className="num">{v}</em>
                    </span>
                  ))}
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                    <path className="kp-line-path" d={weekLine} />
                  </svg>
                  {weekPts.filter((p) => !p.closed).map((p) => (
                    <span key={p.date} className={'kp-line-pt' + (p.today ? ' today' : '')} style={{ left: `${p.x}%`, top: `${p.y}%` }}>
                      <b className="num">{p.n}</b>
                    </span>
                  ))}
                </div>
                <div className="kp-line-x" aria-hidden="true">
                  {weekPts.map((p) => (
                    <span key={p.date} className={p.today ? 'today' : p.closed ? 'closed' : undefined}>
                      {dowLabel(dayIndex(p.date))} <span className="num">{md(p.date)}</span>
                      {p.closed ? <em>{t('reservation.dayOff')}</em> : null}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <section className="kp-card kp-rel" aria-label={t('dashboard.rel.label')}>
            <div className="kp-card-head">
              <div>
                <h2 className="kp-card-title">{t('dashboard.rel.label')}</h2>
                {insightOpen ? <p className="kp-card-sub">{t('dashboard.rel.sub')}</p> : null}
              </div>
            </div>
            {!insightOpen ? (
              <Locked what={t('dashboard.locked.insights')} />
            ) : !segCounts ? (
              <p className="kp-card-sub">{loadingText('segments')}</p>
            ) : (
              <div className="kp-rel-body">
                <div className="kp-donut">
                  <svg width="224" height="224" viewBox="0 0 224 224" role="img" aria-label={t('dashboard.rel.donut', { list: SEGS.map((s) => `${t(s.label)} ${segCounts[s.status]}`).join(', ') })}>
                    <g transform="rotate(-90 112 112)" fill="none" strokeWidth="30">
                      {arcs.map((a, i) => (
                        <circle cx="112" cy="112" r={R} stroke={a.color} strokeDasharray={drawn ? a.dash : `0 ${C}`} strokeDashoffset={a.off} className="kp-arc" style={{ transitionDelay: `${i * 90}ms` }} key={i}></circle>
                      ))}
                    </g>
                  </svg>
                  <div className="kp-donut-center">
                    <b className="num">
                      <CountUp value={segTotal} />
                    </b>
                    <span>{t('dashboard.rel.center')}</span>
                  </div>
                </div>
                <div className="kp-seglist">
                  {SEGS.map((s) => (
                    <AppLink href="/insights" className="kp-segrow" key={s.status}>
                      <span className="kp-dot" style={{ background: SEG_COLOR[s.status] }}></span>
                      <span className="name">{t(s.label)}</span>
                      <span className="rule">{t(s.rule)}</span>
                      <span className="n num">{t('common.persons', { n: segCounts[s.status] })}</span>
                    </AppLink>
                  ))}
                </div>
              </div>
            )}
          </section>

          <Card title={t('dashboard.kpi.today')} sub={t('dashboard.today.sub')} className="kp-care kp-today" guide="dashboard-today">
            {!todayList ? (
              <p className="kp-card-sub">{loadingText('today')}</p>
            ) : todayList.length === 0 ? (
              <p className="kp-card-sub kp-today-empty">{t('dashboard.today.empty')}</p>
            ) : (
              // 카드 바깥 크기는 줄 높이에 맞춰 고정하고, 예약 목록만 안에서 스크롤 (#538)
              <div className="kp-today-list">
                {todayList.map((r) => (
                  <div className="kp-care-row" key={r.id}>
                    <span className="num" style={{ fontWeight: 600, color: '#8A6F66', fontSize: '13px', width: 44 }}>{hmOf(r.startAt)}</span>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                      <AppLink href={r.customer ? `/customers/detail?id=${r.customer.id}` : `/reservations/detail?id=${r.id}`} style={{ fontWeight: 600, fontSize: '15px' }}>
                        {r.customer?.hasCaution ? (
                          <span title={t('dashboard.today.cautionTitle')} aria-label={t('dashboard.today.cautionLabel')} role="img" style={{ display: 'inline-flex', verticalAlign: '-2px', marginRight: 4, color: '#8F2F2F' }}>
                            {/* 경고 삼각형 (Lucide triangle-alert, ISC) */}
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
                              <path d="M12 9v4" />
                              <path d="M12 17h.01" />
                            </svg>
                          </span>
                        ) : null}
                        {resvName(r)}
                      </AppLink>
                      <span style={{ fontSize: '12.5px', color: '#6B605B' }}>
                        {r.services.map((s) => s.name).join(' · ')} · {r.staff.name}
                        {r.consultFirst ? ` · ${t('dashboard.today.consult')}` : ''}
                      </span>
                    </div>
                    {r.status === 'COMPLETED' ? <span className="kp-tag" style={{ background: '#ECE6E1', color: '#4A3F3B' }}>{t('dashboard.today.done')}</span> : null}
                    {!r.customer ? (
                      <AppLink href={`/reservations/detail?id=${r.id}`} className="kp-btn">
                        {t('dashboard.today.link')}
                      </AppLink>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="kp-stack">
            <Card title={t('dashboard.kpi.unclosed')} sub={t('dashboard.unclosed.sub')} className="kp-act" guide="dashboard-unclosed">
              {!today ? (
                <p className="kp-card-sub">{loadingText('today')}</p>
              ) : today.unclosed.length === 0 ? (
                <p className="kp-card-sub">{t('dashboard.unclosed.empty')}</p>
              ) : (
                <>
                  {today.unclosed.slice(0, UNCLOSED_PREVIEW).map((r) => unclosedRow(r))}
                  {today.unclosed.length > UNCLOSED_PREVIEW ? (
                    <button type="button" className="kp-fold" onClick={() => setUnclosedOpen(true)}>
                      {t('dashboard.unclosed.all', { n: today.unclosed.length })}
                    </button>
                  ) : null}
                </>
              )}
            </Card>

            {/* PIN 입력 전후 · 불러오는 중에도 카드 크기가 바뀌지 않게 3건 자리를 잡아 둔다 (#538) */}
            <Card title={t('dashboard.recent.title')} sub={campaignOpen ? t('dashboard.recent.sub') : undefined} className="kp-act kp-recent">
              {!campaignOpen ? (
                <Locked what={t('dashboard.locked.campaigns')} />
              ) : !recent ? (
                <p className="kp-card-sub">{loadingText('recent')}</p>
              ) : recent.length === 0 ? (
                <p className="kp-card-sub">{t('dashboard.recent.empty')}</p>
              ) : (
                recent.map((c) => (
                  <AppLink href={`/campaigns/detail?id=${c.id}`} className="kp-act-row" key={c.id} style={{ color: 'inherit', gridTemplateColumns: '1fr auto' }}>
                    <span style={{ display: 'flex', flexDirection: 'column' }}>
                      <strong style={{ fontSize: '14px' }}>{c.name}</strong>
                      <span style={{ fontSize: '13px', color: '#4A3F3B' }}>
                        {t('dashboard.recent.row', { date: md(c.sentAt), category: CATEGORY_LABEL[c.category] ?? c.category, rebooked: c.rebookedCount, reached: c.reachedCount })}
                      </span>
                    </span>
                    <b className="num" style={{ fontSize: '20px', color: '#7A4450' }}>{rateText(c.rebookedCount, c.reachedCount) ?? '-'}</b>
                  </AppLink>
                ))
              )}
            </Card>

            <Card
              title={t('dashboard.channels.title')}
              sub={ch ? t('dashboard.channels.sub', { from: ch.from, to: ch.to, total: ch.total }) : t('dashboard.channels.subEmpty')}
              className="kp-act"
              head={
                <div className="kp-seg kp-seg-sm" role="group" aria-label={t('dashboard.channels.period')}>
                  {PERIODS.filter(([p]) => p !== 'CUSTOM').map(([p, label]) => (
                    <button type="button" key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>
                      {t(label)}
                    </button>
                  ))}
                </div>
              }
            >
              {!ch ? (
                <p className="kp-card-sub">{loadingText(`channels-${period}`)}</p>
              ) : (
                <div className={'kp-chan' + (chStale ? ' stale' : '')} aria-busy={chStale} style={{ marginTop: 14 }}>
                  {ch.channels.map((c) => (
                  <div key={c.channel} style={{ display: 'grid', gridTemplateColumns: '84px 1fr 56px', gap: 10, alignItems: 'center', padding: '11px 0' }}>
                    <span style={{ fontSize: 13 }}>{CHANNEL_LABEL[c.channel] ?? c.channel}</span>
                    <span style={{ height: 8, borderRadius: 99, background: '#EFE8E2', overflow: 'hidden' }}>
                      <span style={{ display: 'block', height: '100%', width: `${c.ratio * 100}%`, background: '#7A4450' }} />
                    </span>
                    <span className="num" style={{ fontSize: 13, textAlign: 'right' }}>{ratioText(c.ratio)}</span>
                  </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card
            className="kp-care kp-span"
            title={t('dashboard.care.title')}
            sub={insightOpen ? t('dashboard.care.sub') : undefined} // 잠겨 있으면 잠금 안내만
            guide="dashboard-care"
            head={insightOpen ? <AppLink href="/insights" className="kp-btn">{t('dashboard.care.all')}</AppLink> : null}
          >
            {!insightOpen ? (
              <Locked what={t('dashboard.locked.insights')} />
            ) : !care ? (
              <p className="kp-card-sub">{loadingText('care')}</p>
            ) : care.length === 0 ? (
              <p className="kp-card-sub">{t('dashboard.care.empty')}</p>
            ) : (
              <div className="kp-care-grid">
                {care.map((c) => {
                  const tab = STATUS_TABS.find((x) => x.status === c.status);
                  return (
                    <div className="kp-care-row" key={`${c.customerId}-${c.category}`}>
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                        <AppLink href={`/customers/detail?id=${c.customerId}`} style={{ fontWeight: 600, fontSize: '15px' }}>
                          {c.name}
                        </AppLink>
                        <span style={{ fontSize: '12.5px', color: '#6B605B' }}>
                          {CATEGORY_LABEL[c.category]} · {t('common.elapsedDays', { days: c.elapsedDays })} · {c.marketingConsent ? t('common.consent') : t('common.noConsent')}
                        </span>
                      </div>
                      {tab ? <span className="kp-tag" style={{ background: c.status === 'DUE' ? '#F5EBD3' : '#F4E0DC', color: c.status === 'DUE' ? '#6B4509' : '#8F2F2F' }}>{t(tab.labelKey)}</span> : null}
                      <div className="kp-care-act">
                        {c.nextAction && c.nextAction !== 'REQUEST_CONSENT' ? (
                          <AppLink href="/campaigns" className="kp-btn p">{nextActionLabel(c.nextAction)}</AppLink>
                        ) : (
                          <span style={{ fontSize: '12.5px', color: '#6B605B' }}>{c.nextAction ? nextActionLabel('REQUEST_CONSENT') : t('dashboard.care.noAction')}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        <p className="kp-foot">{t('dashboard.foot')}</p>
      </div>

      {unclosedOpen && today ? <UnclosedDialog count={today.unclosed.length} onClose={() => setUnclosedOpen(false)}>{today.unclosed.map((r) => unclosedRow(r))}</UnclosedDialog> : null}
    </>
  );
}
