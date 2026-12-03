import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppLink } from '@/components/common/AppLink';
import { PinGate } from '@/components/common/PinGate';
import { CountUp } from '@/components/common/CountUp';
import { ApiError, api } from '@/lib/api';
import { PERIODS, jointTotal, periodQuery, revenueParts, revisitDelta, revisitRate, shareOf, type Funnel, type JointPayment, type Period, type RevenuePart, type StaffAnalytics, type StaffRow } from '@/lib/analytics';
import { rateText } from '@/lib/campaignResult';
import { formatDateTime } from '@/lib/format';
import { CATEGORY_LABEL, type Category } from '@/lib/menus';
import styleText from './PerformancePage.css?inline';
import { useStyleSheet } from '@/hooks/useStyleSheet';
import { t } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages/ko';
import { formatWon } from '@/lib/format';

// 성과 분석 (FR-ANL-01 · 02 · 05 · 06 · 07 · 09). 화면 전체가 「매출 · 성과 분석」 기능이다 (SALES_ANALYTICS, PinGate).
// API (docs CONTRACTS 4장): 기간별 GET /api/analytics/summary · /prediction-accuracy,
// 캠페인 성과는 GET /api/analytics/campaigns 한 번 (기간 안에 발송한 광고 캠페인별 퍼널 · 연결 매출과 중복 없는 전체 합계, F65), 고른 캠페인의 GET /api/campaigns/{id}/control-comparison
// 결과는 모의 데이터로 만든 값임을 밝힌다 (E9).
// 화면 안에서 「전체 매출」 · 「직원별 성과」 탭을 오간다 (#574). 두 탭은 머리의 기간을 함께 쓰고, 같은 PinGate 안이라 탭을 바꿔도 PIN을 다시 묻지 않는다.
// 고른 탭은 주소 해시(#overall · #staff)로 남겨 새로고침해도 같은 탭이 열린다.

type Summary = {
  from: string;
  to: string;
  revenue: number;
  visitCount: number;
  newCustomerCount: number;
  // shortcut: F58 계약 필드라 백엔드 구현 전에는 오지 않는다. 오면 바로 보이고, 없으면 그 카드만 「준비 중」
  cycleRevisits?: { category: Category; endedCount: number; revisitedCount: number }[];
};
type Accuracy = { evaluatedCount: number; hitCount: number; averageErrorDays: number | null };
type Camp = Funnel & { id: number; name: string; category: Category; sentAt: string; revenue: number };
type CampaignTotal = Funnel & { campaignCount: number; revenue: number };
type Campaigns = { items: Camp[]; totalElements: number; total: CampaignTotal };
const ZERO: Funnel = { sentCount: 0, reachedCount: 0, rebookedCount: 0, revisitedCount: 0 };
const CAMP_SIZE = 100; // API 최대. 기간 안 캠페인이 더 많으면 화면에는 발송이 늦은 순으로 이만큼만 보이고, 합계는 전체 (표 아래에 안내)
type Control = {
  reachedCount: number;
  rebookedCount: number;
  controlCount: number;
  controlRebookedCount: number;
  reachedCycleCount: number;
  reachedCycleRevisitedCount: number;
  controlCycleCount: number;
  controlCycleRevisitedCount: number;
};

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const unit = (u: string) => (n: number) => n + u;
const errorText = (err: unknown) => (err instanceof ApiError ? err.message : t('common.pin.tryLater'));

// 막대: 처음 진입 시 0 → 값으로 한 번 차오르고, 값이 바뀌면 transition 으로 이동. hover 시 정확한 수치 툴팁.
function Bar(props: { w: number; color: string; tip: ReactNode; grown: boolean; show: boolean }) {
  const w = Math.max(0, Math.min(100, props.w));
  return (
    <span className="pf-barwrap">
      <span className="pf-bar"><i style={{ width: props.grown ? `${w}%` : '0%', background: props.color }} /></span>
      {props.show ? <span className="kp-tip" style={{ left: `${Math.max(6, Math.min(94, w))}%`, top: 0 }}>{props.tip}</span> : null}
    </span>
  );
}

type Tab = 'overall' | 'staff';
const TABS: [Tab, MessageKey, string][] = [
  ['overall', 'analytics.tab.overall', 'M5 20v-8 M12 20V5 M19 20v-5'],
  [
    'staff',
    'analytics.tab.staff',
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20c0-3.6 3-6 6.5-6s6.5 2.4 6.5 6 M17 11a2.5 2.5 0 1 0 0-5 M18 14c2.5.3 4 2.2 4 5',
  ],
];
const tabOfHash = (hash: string): Tab => (hash === '#staff' ? 'staff' : 'overall');

function Body() {
  const [period, setPeriod] = useState<Period>('THIS_MONTH');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const query = periodQuery(period, from, to);
  // 같은 기간 버튼을 다시 누르면 늘려 지금 탭의 데이터를 다시 받는다
  const [refresh, setRefresh] = useState(0);
  const [tab, setTab] = useState<Tab>('overall');
  // 직원 고르기: 탭 줄(「직원별 성과」 오른쪽)에 두고, 목록은 직원별 탭이 받은 응답으로 채운다.
  // 「전체 직원」 없이 늘 한 명을 고른다. 처음이나 고른 직원이 이 기간 목록에 없으면 첫 직원(원장이 먼저)
  const [staffPick, setStaffPick] = useState<number | null>(null);
  const [staffList, setStaffList] = useState<StaffRow[]>([]);
  const pickId = staffList.find((s) => s.id === staffPick)?.id ?? staffList[0]?.id ?? null;

  // 주소 해시로 탭을 연다 (처음 들어올 때 · 뒤로 가기 등으로 해시만 바뀔 때)
  useEffect(() => {
    const open = () => setTab(tabOfHash(window.location.hash));
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);

  const pick = (next: Tab) => {
    setTab(next);
    window.history.replaceState(null, '', `#${next}`);
  };

  return (
    <div className="pf-wrap">
      <div className="pf-head">
        <h1 className="pf-h1">{t('shell.nav.performance')}</h1>
        <p className="pf-sub">{t('analytics.sub')}</p>
      </div>

      {/* 탭 줄: 왼쪽 탭(직원별 탭이면 그 오른쪽에 직원 고르기), 오른쪽 기간 버튼(직접 지정이면 그 왼쪽에 날짜). 좁은 폭에서는 기간이 탭 위 줄로 올라간다 */}
      <div className="pf-tabbar">
        <div className="pf-tabbar-left" data-guide="analytics-staff-tabs">
        <div className="pf-tabs" role="tablist" aria-label={t('analytics.tab.label')}>
          {TABS.map(([id, label, icon]) => (
            <button key={id} type="button" role="tab" id={`pf-tab-${id}`} aria-selected={tab === id} aria-controls={`pf-panel-${id}`} onClick={() => pick(id)}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg>
              {t(label)}
            </button>
          ))}
        </div>
        {tab === 'staff' && staffList.length > 0 ? (
          <StaffPicker staff={staffList} value={pickId} onChange={setStaffPick} />
        ) : null}
        </div>
        <div className="pf-period" data-guide="analytics-period">
          {period === 'CUSTOM' ? (
            <div className="pf-range">
              <input type="date" className="inp" aria-label={t('analytics.from')} value={from} onChange={(e) => setFrom(e.target.value)} />~
              <input type="date" className="inp" aria-label={t('analytics.to')} value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          ) : null}
          <div className="pf-seg" role="group" aria-label={t('dashboard.channels.period')}>
            {PERIODS.map(([p, label]) => (
              <button type="button" key={p} aria-pressed={period === p} onClick={() => (p === period ? setRefresh((n) => n + 1) : setPeriod(p))}>{t(label)}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="pf-panel" role="tabpanel" id={`pf-panel-${tab}`} aria-labelledby={`pf-tab-${tab}`}>
        {tab === 'overall' ? <OverallTab query={query} refresh={refresh} /> : <StaffTab query={query} refresh={refresh} pick={pickId} onStaff={setStaffList} />}
      </div>

      <p className="pf-foot">{t('analytics.foot')}</p>
    </div>
  );
}

// 직원 고르기 (#574): 「직원별 성과」 탭 옆에 짧은 선으로 이어 붙인 하위 필터. 탭과 같은 와인색 · 한 단계 작은 글자, 누르면 상단바 근무자 메뉴 같은 흰 메뉴
function StaffPicker(props: { staff: StaffRow[]; value: number | null; onChange: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const current = props.staff.find((s) => s.id === props.value);

  // 메뉴 밖을 누르거나 Esc면 닫는다
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span className="pf-staff-sel" ref={box}>
      <span className="pf-staff-dash" aria-hidden="true" />
      <button type="button" className="pf-staff-btn" aria-haspopup="menu" aria-expanded={open} aria-label={t('analytics.staff.pick')} onClick={() => setOpen((o) => !o)}>
        <span className="pf-staff-cur">{current?.name ?? ''}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open ? (
        <span className="pf-staff-menu" role="menu">
          {props.staff.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitemradio"
              aria-checked={s.id === props.value}
              onClick={() => {
                props.onChange(s.id);
                setOpen(false);
              }}
            >
              {s.name}
            </button>
          ))}
        </span>
      ) : null}
    </span>
  );
}

// 직원별 성과 탭 (#574, API #573): 매출 귀속(혼자 담당 · 공동 시술)과 시술 · 방문 · 고객 실적.
// 매출은 결제일, 실적은 방문일 기준이다. 공동 시술 매출은 나누지 않는다. 비중은 화면에서 계산한다 (매장 전체 매출 대비).
// 직원 고르기(탭 줄, 늘 한 명)는 표를 그 직원으로 좁히고, 요약 · 차트는 매장 전체를 그대로 보이며 고른 직원만 강조한다.
const STAFF_COLOR = '#7A4450';
// 매출 구성: 직원마다 와인 계열 다른 색, 공동 시술은 회색 계열 (직원이 많으면 색을 돌려 쓴다)
const SHARE_COLORS = ['#7A4450', '#C48A93', '#5E3440', '#A9707A', '#E2B9B3', '#93525E', '#D29A8F'];
const JOINT_COLOR = '#A99A95';

function StaffTab(props: { query: string | null; refresh: number; pick: number | null; onStaff: (list: StaffRow[]) => void }) {
  const { query, onStaff } = props;
  // 같은 기간을 다시 눌렀을 때(refresh)도 다른 조회로 보아 「불러오는 중」부터 다시 보인다
  const key = query && `${query}#${props.refresh}`;
  const [res, setRes] = useState<{ q: string; data?: StaffAnalytics; error?: string } | null>(null);
  const [reload, setReload] = useState(0);
  const [grown, setGrown] = useState(false);
  const [hover, setHover] = useState('');
  // 「함께 한 시술」 금액을 누르면 그 직원의 공동 시술 결제 목록 창 (#612)
  const [jointOf, setJointOf] = useState<StaffRow | null>(null);

  useEffect(() => {
    let r2 = 0;
    const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setGrown(true)); });
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
  }, []);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    api<StaffAnalytics>(`/api/analytics/staff?${query}`, { silent: true })
      .then((data) => {
        if (cancelled) return;
        setRes({ q: key, data });
        onStaff(data.staff);
      })
      .catch((err) => !cancelled && setRes({ q: key, error: errorText(err) }));
    return () => { cancelled = true; };
  }, [key, query, reload, onStaff]);

  const cur = res && res.q === key ? res : null;
  const d = cur?.data;
  const retryBtn = <button type="button" className="btn btn-sm" onClick={() => setReload((n) => n + 1)}>{t('common.retry')}</button>;
  const pctText = (n: number | null) => (n === null ? '-' : `${n}%`);
  // 60일 재방문율 칸 (#576): 평가 대상 0명은 0%가 아니라 「집계 전」, 증감은 두 기간 모두 평가 대상이 있을 때만
  const revisitCell = (s: StaffRow, key: 'shopRevisitCount' | 'sameStaffRevisitCount') => {
    const r = s.revisit;
    const p = s.previousRevisit;
    const rate = r ? revisitRate(r[key], r.evaluatedCount) : null;
    if (!r || rate === null) return <span className="pf-note">{t('analytics.staff.revisitPending')}</span>;
    const delta = p ? revisitDelta(r[key], r.evaluatedCount, p[key], p.evaluatedCount) : null;
    return (
      <>
        {rate}%
        {delta !== null ? <span className="num pf-note pf-joint-line">{t('analytics.staff.revisitDelta', { n: delta > 0 ? `+${delta}` : String(delta) })}</span> : null}
      </>
    );
  };

  if (!query) return <section className="pf-card"><p className="pf-note">{t('analytics.pickDates')}</p></section>;
  if (cur?.error) return <section className="pf-card"><p className="pf-note" role="alert">{t('prediction.loadFailed', { reason: cur.error })} {retryBtn}</p></section>;
  if (!d) return <section className="pf-card"><p className="pf-note">{t('common.loading')}</p></section>;

  // 표는 고른 직원 한 명만. 고른 직원이 이 기간 목록에 없으면 첫 직원 (탭 줄의 고르기와 같은 규칙)
  const pickId = d.staff.find((s) => s.id === props.pick)?.id ?? d.staff[0]?.id ?? null;
  const rows = d.staff.filter((s) => s.id === pickId);
  const picked = rows[0];
  const empty = d.revenue === 0 && d.staff.every((s) => s.serviceCount === 0);
  const maxRevenue = Math.max(0, ...d.staff.map((s) => s.revenue));
  const parts = revenueParts(d);
  const partLabel = (p: RevenuePart) => (p.kind === 'staff' ? p.name ?? '' : t('analytics.staff.joint'));
  const staffIndex = new Map(d.staff.map((s, i) => [s.id, i]));
  const partColor = (p: RevenuePart) =>
    p.kind === 'staff' ? SHARE_COLORS[(staffIndex.get(p.id ?? -1) ?? 0) % SHARE_COLORS.length] : JOINT_COLOR;
  const dim = (p: { kind?: string; id?: number }) => pickId !== null && (p.kind ?? 'staff') === 'staff' && p.id !== pickId;
  const nameCell = (s: StaffRow) => (
    <>
      {s.name}
      {s.owner ? <span className="pf-tag">{t('analytics.staff.owner')}</span> : null}
      {s.status !== 'ACTIVE' ? <span className="pf-tag pf-tag-off">{t('analytics.staff.deleted')}</span> : null}
    </>
  );
  // 「함께 한 시술」 금액: 공동 시술이 있으면 눌러서 결제 목록 창을 연다 (#612). 0건이면 누를 수 없는 그냥 글자
  const jointLink = (s: StaffRow | undefined, content: ReactNode, className = '') =>
    s && (s.jointPaymentCount ?? 0) > 0 ? (
      <button type="button" className={`pf-joint-btn ${className}`} aria-haspopup="dialog" title={t('analytics.joint.open')} onClick={() => setJointOf(s)}>
        {content}
      </button>
    ) : className ? (
      <span className={className}>{content}</span>
    ) : (
      // 요약 카드 금액은 감싸지 않는다 (.pf-kpi span 제목 스타일이 걸리지 않게)
      content
    );

  // [이름, 금액, 아래 줄, 누르면 결제 목록을 여는 직원, 사용 가이드 대상]
  const cards: [string, number, string, StaffRow | undefined, string | undefined][] = [
    [t('analytics.staff.total'), d.revenue, `${d.from} ~ ${d.to}`, undefined, undefined],
    // 고른 직원 한 명의 매출: 혼자 담당한 결제의 합, 그리고 다른 직원과 함께 한 시술 결제의 전액 (나누지 않는다, 직원끼리 더하지 않는다)
    [t('analytics.staff.pickedRevenue', { name: picked?.name ?? '' }), picked?.revenue ?? 0, pctText(shareOf(picked?.revenue ?? 0, d.revenue)), undefined, undefined],
    [t('analytics.staff.pickedJoint', { name: picked?.name ?? '' }), picked?.jointRevenue ?? 0, t('analytics.staff.pickedJointSub', { n: picked?.jointPaymentCount ?? 0 }), picked, 'analytics-staff-joint'],
    [t('analytics.staff.joint'), d.jointRevenue, pctText(shareOf(d.jointRevenue, d.revenue)), undefined, 'analytics-staff-shared'],
  ];

  return (
    <div className="pf-tabbody">
      <section className="pf-kpis pf-card" aria-label={t('analytics.staff.summary')} data-guide="analytics-staff-kpis">
        {cards.map(([label, amount, sub, opens, guide]) => (
          <div className="pf-kpi" key={label} data-guide={guide}>
            <span>{label}</span>
            <b className="num">{opens ? jointLink(opens, <CountUp value={amount} format={formatWon} />) : <CountUp value={amount} format={formatWon} />}</b>
            <em className="num">{sub}</em>
          </div>
        ))}
      </section>

      {empty ? (
        <section className="pf-card"><p className="pf-note">{t('analytics.staff.empty')}</p></section>
      ) : (
        <>
          <div className="pf-two">
            <section className="pf-card" aria-label={t('analytics.staff.compare')} data-guide="analytics-staff-compare">
              <div>
                <h2>{t('analytics.staff.compare')}</h2>
                <span className="pf-note">{t('analytics.staff.compareNote')}</span>
              </div>
              <div>
                {d.staff.map((s) => (
                  <div className={`pf-frow pf-cmp-row${dim(s) ? ' pf-dim' : ''}`} key={s.id} onMouseEnter={() => setHover('c' + s.id)} onMouseLeave={() => setHover('')}>
                    <span className="pf-staff-name">{s.name}</span>
                    <Bar w={maxRevenue ? (s.revenue / maxRevenue) * 100 : 0} color={STAFF_COLOR} grown={grown} show={hover === 'c' + s.id} tip={<>{s.name} <b>{formatWon(s.revenue)}</b></>} />
                    <span style={{ textAlign: 'right' }}>
                      <b className="num">{formatWon(s.revenue)}</b>
                      {s.jointRevenue ? jointLink(s, t('analytics.staff.compareJoint', { amount: formatWon(s.jointRevenue) }), 'num pf-note pf-joint-line') : null}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="pf-card" aria-label={t('analytics.staff.share')}>
              <div>
                <h2>{t('analytics.staff.share')}</h2>
                <span className="pf-note">{t('analytics.staff.shareNote')}</span>
              </div>
              <div className="pf-stack" role="img" aria-label={parts.map((p) => `${partLabel(p)} ${pctText(shareOf(p.amount, d.revenue))}`).join(', ')}>
                {parts.filter((p) => p.amount > 0).map((p) => (
                  <i key={p.kind + (p.id ?? '')} className={dim(p) ? 'pf-dim' : undefined} style={{ width: grown ? `${shareOf(p.amount, d.revenue) ?? 0}%` : '0%', background: partColor(p) }} title={`${partLabel(p)} ${pctText(shareOf(p.amount, d.revenue))}`} />
                ))}
              </div>
              <div>
                {parts.map((p) => (
                  <div className={`pf-frow${dim(p) ? ' pf-dim' : ''}`} key={p.kind + (p.id ?? '')} style={{ gridTemplateColumns: '14px 1fr auto 56px' }}>
                    <span className="pf-dot" style={{ background: partColor(p) }} />
                    <span className="pf-staff-name">{partLabel(p)}</span>
                    <span className="num pf-note" style={{ textAlign: 'right' }}>{formatWon(p.amount)}</span>
                    <b className="num" style={{ textAlign: 'right' }}>{pctText(shareOf(p.amount, d.revenue))}</b>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="pf-card" aria-label={t('analytics.staff.detail')} data-guide="analytics-staff-detail">
            <h2>{t('analytics.staff.detail')}</h2>
            <div style={{ overflowX: 'auto' }}>
              <table className="pf-tbl">
                <thead>
                  <tr>
                    <th>{t('analytics.staff.colName')}</th>
                    <th>{t('analytics.staff.colRevenue')}</th>
                    <th>{t('analytics.staff.colShare')}</th>
                    <th>{t('analytics.staff.colJoint')}</th>
                    <th>{t('analytics.staff.colServices')}</th>
                    <th>{t('analytics.staff.colVisits')}</th>
                    <th>{t('analytics.staff.colCustomers')}</th>
                    <th>{t('analytics.staff.colShopRevisit')}</th>
                    <th>{t('analytics.staff.colSameRevisit')}</th>
                    <th>{t('analytics.staff.colEvaluated')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id}>
                      <td>{nameCell(s)}</td>
                      <td className="num">{formatWon(s.revenue)}</td>
                      <td className="num">{pctText(shareOf(s.revenue, d.revenue))}</td>
                      <td className="num">{s.jointRevenue ? jointLink(s, t('analytics.staff.jointCell', { amount: formatWon(s.jointRevenue), n: s.jointPaymentCount ?? 0 })) : '-'}</td>
                      <td className="num">{t('analytics.staff.cases', { n: s.serviceCount })}</td>
                      <td className="num">{t('analytics.staff.cases', { n: s.visitCount })}</td>
                      <td className="num">{t('common.persons', { n: s.customerCount })}</td>
                      <td className="num">{revisitCell(s, 'shopRevisitCount')}</td>
                      <td className="num">{revisitCell(s, 'sameStaffRevisitCount')}</td>
                      <td className="num">{t('common.persons', { n: s.revisit?.evaluatedCount ?? 0 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pf-box">
              <ul style={{ margin: 0 }}>
                <li>{t('analytics.staff.note1')}</li>
                <li>{t('analytics.staff.note2')}</li>
                <li>{t('analytics.staff.note3')}</li>
                <li>{t('analytics.staff.note4')}</li>
                <li>{t('analytics.staff.revisitNote1', { days: d.observationDays ?? 60 })}</li>
                <li>{t('analytics.staff.revisitNote2', { days: d.observationDays ?? 60 })}</li>
                <li>{t('analytics.staff.revisitNote3')}</li>
              </ul>
            </div>
          </section>
        </>
      )}
      {jointOf ? <JointPaymentsDialog key={`${jointOf.id}#${key}`} staff={jointOf} query={query} from={d.from} to={d.to} onClose={() => setJointOf(null)} /> : null}
    </div>
  );
}

// 「함께 한 시술」 결제 목록 창 (#612, API #611). 예약 캘린더의 겹친 예약 「+N건」 창(OverlapDialog)과 같은 모양:
// 바깥을 누르거나 Esc · 닫기로 닫히고, 행을 누르면 예약 상세로. 금액은 나누지 않은 결제 전액이고, 합계는 화면의 「함께 한 시술」과 같다
function JointPaymentsDialog(props: { staff: StaffRow; query: string; from: string; to: string; onClose: () => void }) {
  const { staff, query, onClose } = props;
  const [res, setRes] = useState<{ list?: JointPayment[]; error?: string } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    api<JointPayment[]>(`/api/analytics/staff/${staff.id}/joint-payments?${query}`, { silent: true })
      .then((list) => !cancelled && setRes({ list }))
      .catch((err) => !cancelled && setRes({ error: errorText(err) }));
    return () => { cancelled = true; };
  }, [staff.id, query, reload]);

  const list = res?.list;
  const customerOf = (p: JointPayment) =>
    p.customerDeleted ? t('campaign.list.deletedCustomer') : p.customerId === null ? t('analytics.joint.noCustomer') : p.customerName ?? t('reservation.noName');

  return (
    <div className="pf-jp-bg" onClick={onClose}>
      <div className="pf-jp-modal" role="dialog" aria-modal="true" aria-labelledby="pf-jp-title" onClick={(e) => e.stopPropagation()}>
        <div className="pf-jp-head">
          <div>
            <h2 id="pf-jp-title">{t('analytics.joint.title', { name: staff.name })}</h2>
            <span className="pf-note num">
              {props.from} ~ {props.to}
              {list ? ` · ${t('analytics.joint.summary', { n: list.length, amount: formatWon(jointTotal(list)) })}` : ''}
            </span>
          </div>
          <button type="button" className="btn btn-sm pf-jp-close" onClick={onClose} autoFocus>
            {t('common.close')}
          </button>
        </div>
        <div className="pf-jp-list">
          {res?.error ? (
            <p className="pf-note" role="alert">
              {t('prediction.loadFailed', { reason: res.error })}{' '}
              <button type="button" className="btn btn-sm" onClick={() => (setRes(null), setReload((n) => n + 1))}>{t('common.retry')}</button>
            </p>
          ) : !list ? (
            <p className="pf-note">{t('common.loading')}</p>
          ) : list.length === 0 ? (
            <p className="pf-note">{t('analytics.joint.empty')}</p>
          ) : (
            list.map((p) => (
              <AppLink key={p.id} href={`/reservations/detail?id=${p.reservationId}`} className="pf-jp-row">
                <span className="pf-jp-time num">{formatDateTime(p.paidAt)}</span>
                <span className="pf-jp-main">
                  <b>{customerOf(p)}</b>
                  <span className="pf-note">{p.staff.map((s) => s.name).join(' · ')}</span>
                </span>
                <b className="pf-jp-amount num">{formatWon(p.amount)}</b>
              </AppLink>
            ))
          )}
        </div>
        <p className="pf-jp-foot pf-note">{t('analytics.joint.note')}</p>
      </div>
    </div>
  );
}

// 전체 매출 탭: 원래 성과 분석 화면의 지표를 그대로 둔다
function OverallTab(props: { query: string | null; refresh: number }) {
  const { query } = props;
  // 같은 기간을 다시 눌렀을 때(refresh)도 다른 조회로 보아 「불러오는 중」부터 다시 보인다
  const key = query && `${query}#${props.refresh}`;
  // 요약 · 예측 정확도는 따로 받는다. 정확도만 실패해도 매출 · 방문 · 신규 고객은 보인다 (#487)
  const [summaryRes, setSummaryRes] = useState<{ q: string; value?: Summary; error?: string } | null>(null);
  const [accuracyRes, setAccuracyRes] = useState<{ q: string; value?: Accuracy; error?: string } | null>(null);
  // 「다시 시도」나 같은 기간을 다시 누를 때마다 늘려 기간 지표 · 캠페인을 다시 받는다
  const [reload, setReload] = useState(0);
  const [controlTry, setControlTry] = useState(0);
  const [campRes, setCampRes] = useState<{ q: string; data?: Campaigns; error?: string } | null>(null);
  const [sel, setSel] = useState<number | 'all'>('all');
  const [control, setControl] = useState<{ id: number; value?: Control; error?: string } | null>(null);
  const [grown, setGrown] = useState(false);
  const [hover, setHover] = useState('');

  useEffect(() => {
    let r2 = 0;
    const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setGrown(true)); });
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
  }, []);

  // 기간 지표 (FR-ANL-05 · 06 · 07)
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    api<Summary>(`/api/analytics/summary?${query}`, { silent: true })
      .then((value) => !cancelled && setSummaryRes({ q: key, value }))
      .catch((err) => !cancelled && setSummaryRes({ q: key, error: errorText(err) }));
    api<Accuracy>(`/api/analytics/prediction-accuracy?${query}`, { silent: true })
      .then((value) => !cancelled && setAccuracyRes({ q: key, value }))
      .catch((err) => !cancelled && setAccuracyRes({ q: key, error: errorText(err) }));
    return () => { cancelled = true; };
  }, [key, query, reload]);

  // 기간 안에 발송한 캠페인의 퍼널 · 연결 매출과 전체 합계 (FR-ANL-01 · 02)
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    api<Campaigns>(`/api/analytics/campaigns?${query}&page=0&size=${CAMP_SIZE}`, { silent: true })
      .then((data) => !cancelled && setCampRes({ q: key, data }))
      .catch((err) => !cancelled && setCampRes({ q: key, error: errorText(err) }));
    return () => { cancelled = true; };
  }, [key, query, reload]);

  // 고른 캠페인의 대조군 비교 (FR-ANL-09)
  useEffect(() => {
    if (sel === 'all') return;
    let cancelled = false;
    api<Control>(`/api/campaigns/${sel}/control-comparison`, { silent: true })
      .then((value) => !cancelled && setControl({ id: sel, value }))
      .catch((err) => !cancelled && setControl({ id: sel, error: errorText(err) }));
    return () => { cancelled = true; };
  }, [sel, controlTry]);

  const sum = summaryRes && summaryRes.q === key ? summaryRes : null;
  const acc = accuracyRes && accuracyRes.q === key ? accuracyRes : null;
  function retry() {
    setSummaryRes(null);
    setAccuracyRes(null);
    setCampRes(null);
    setReload((n) => n + 1);
  }
  const retryBtn = (onClick: () => void) => (
    <button type="button" className="btn btn-sm" onClick={onClick}>{t('common.retry')}</button>
  );
  const campCur = campRes && campRes.q === key ? campRes : null;
  const camps = campCur?.data?.items;
  // 기간을 바꿔 고른 캠페인이 목록에서 빠졌으면 「전체」로 본다
  const selId = camps?.some((c) => c.id === sel) ? sel : 'all';
  const f: Funnel = selId === 'all' ? campCur?.data?.total ?? ZERO : camps?.find((c) => c.id === selId) ?? ZERO;
  const ctrl = selId !== 'all' && control?.id === selId ? control : null;
  const funnelRows = [
    { label: t('campaign.detail.funnelSent'), n: f.sentCount, c: '#D9AFA6' },
    { label: t('campaign.detail.funnelReached'), n: f.reachedCount, c: '#CC9A9E' },
    { label: t('campaign.detail.funnelRebooked'), n: f.rebookedCount, c: '#A9707A' },
    { label: t('campaign.detail.funnelRevisited'), n: f.revisitedCount, c: '#7A4450' },
  ];

  return (
    <div className="pf-tabbody">
      <section className="pf-kpis pf-card" aria-label={t('analytics.kpiLabel')} data-guide="analytics-kpis">
        {!query ? (
          <p className="pf-note" style={{ padding: '12px 24px' }}>{t('analytics.pickDates')}</p>
        ) : sum?.error ? (
          <p className="pf-note" role="alert" style={{ padding: '12px 24px' }}>{t('prediction.loadFailed', { reason: sum.error })} {retryBtn(retry)}</p>
        ) : !sum?.value || !acc ? (
          <p className="pf-note" style={{ padding: '12px 24px' }}>{t('common.loading')}</p>
        ) : (
          <>
            <div className="pf-kpi"><span>{t('analytics.revenue')}</span><b className="num"><CountUp value={sum.value.revenue} format={formatWon} /></b><em className="num">{sum.value.from} ~ {sum.value.to}</em></div>
            <div className="pf-kpi"><span>{t('analytics.visits')}</span><b className="num"><CountUp value={sum.value.visitCount} format={unit(t('campaign.unit.cases'))} /></b><em>{t('analytics.excludeImported')}</em></div>
            <div className="pf-kpi"><span>{t('analytics.newCustomers')}</span><b className="num"><CountUp value={sum.value.newCustomerCount} format={unit(t('campaign.unit.persons'))} /></b><em>{t('analytics.byFirstVisit')}</em></div>
            <div className="pf-kpi">
              <span>{t('analytics.hitRate')}</span>
              {acc.value ? (
                <>
                  <b className="num">{rateText(acc.value.hitCount, acc.value.evaluatedCount) ?? '-'}</b>
                  <em className="num">
                    {t('analytics.accuracyLine', { n: acc.value.evaluatedCount, err: acc.value.averageErrorDays === null ? '-' : t('customer.summary.days', { n: acc.value.averageErrorDays }) })}
                  </em>
                </>
              ) : (
                <>
                  <b className="num">-</b>
                  <em role="alert">{t('prediction.loadFailed', { reason: acc.error ?? '' })} {retryBtn(retry)}</em>
                </>
              )}
            </div>
          </>
        )}
      </section>

      <section className="pf-card" aria-label={t('analytics.cycleLabel')} data-guide="analytics-revisit">
        <div>
          <h2>{t('analytics.cycleTitle')}</h2>
          <span className="pf-note">{t('analytics.cycleNote')}</span>
        </div>
        {!query ? (
          // 직접 지정에서 날짜를 아직 고르지 않으면 요청을 보내지 않는다. 「불러오는 중」 대신 날짜 안내 (#542)
          <p className="pf-note">{t('analytics.pickDates')}</p>
        ) : sum?.error ? (
          <p className="pf-note">{t('prediction.loadFailed', { reason: sum.error })} {retryBtn(retry)}</p>
        ) : !sum?.value ? (
          <p className="pf-note">{t('common.loading')}</p>
        ) : !sum.value.cycleRevisits ? (
          <p className="pf-note">{t('analytics.cyclePreparing')}</p>
        ) : (
          <div>
            {sum.value.cycleRevisits.map((r) => {
              const rate = rateText(r.revisitedCount, r.endedCount);
              return (
                <div className="pf-frow" key={r.category} style={{ gridTemplateColumns: '110px 1fr 60px 84px' }} onMouseEnter={() => setHover('r' + r.category)} onMouseLeave={() => setHover('')}>
                  <span style={{ fontSize: 13, color: '#4A3F3B' }}>{CATEGORY_LABEL[r.category] ?? r.category}</span>
                  <Bar w={pct(r.revisitedCount, r.endedCount)} color="#7A4450" grown={grown} show={hover === 'r' + r.category} tip={<>{CATEGORY_LABEL[r.category]} <b>{rate ?? '-'}</b> · {t('analytics.ratioPersons', { a: r.revisitedCount, b: r.endedCount })}</>} />
                  <b className="num" style={{ textAlign: 'right' }}>{rate ?? '-'}</b>
                  <span className="num pf-note" style={{ textAlign: 'right' }}>{t('analytics.ratioPersons', { a: r.revisitedCount, b: r.endedCount })}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, marginTop: 12 }} data-guide="analytics-campaigns">
        <h2 style={{ fontSize: 19, fontWeight: 600 }}>{t('analytics.campaigns')}</h2>
        {camps && camps.length > 0 ? (
          // 캠페인이 많아도 한 줄로: 토글 대신 드롭다운 (#542). 항목 · 동작은 그대로
          <select
            className="sel pf-camp-sel"
            aria-label={t('analytics.pickCampaign')}
            value={selId === 'all' ? 'all' : String(selId)}
            onChange={(e) => setSel(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          >
            <option value="all">{t('reservation.all')}</option>
            {camps.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {!query ? (
        <p className="pf-note">{t('analytics.pickPeriod')}</p>
      ) : campCur?.error ? (
        <p className="pf-note" role="alert">{t('analytics.campFailed', { reason: campCur.error })} {retryBtn(retry)}</p>
      ) : !camps || !campCur?.data ? (
        <p className="pf-note">{t('common.loading')}</p>
      ) : camps.length === 0 ? (
        <p className="pf-note" style={{ marginTop: -10 }}>{t('analytics.noCampaigns')}</p>
      ) : (
        <>
          <div className="pf-two">
            <section className="pf-card" aria-label={t('campaign.detail.funnel')}>
              <div>
                <h2>{t('analytics.funnelTitle')}</h2>
                <span className="pf-note">{t('analytics.funnelFlow')}{selId === 'all' ? t('analytics.funnelAll', { n: campCur.data.total.campaignCount }) : t('analytics.funnelOne')}</span>
              </div>
              <div>
                {funnelRows.map((r) => (
                  <div className="pf-frow" key={r.label} onMouseEnter={() => setHover('f' + r.label)} onMouseLeave={() => setHover('')}>
                    <span style={{ fontSize: 13, color: '#4A3F3B' }}>{r.label}</span>
                    <Bar w={pct(r.n, f.sentCount)} color={r.c} grown={grown} show={hover === 'f' + r.label} tip={<>{r.label} <b>{t('common.persons', { n: r.n })}</b> · {t('analytics.funnelTip', { pct: pct(r.n, f.sentCount) })}</>} />
                    <b className="num" style={{ textAlign: 'right' }}><CountUp value={r.n} format={unit(t('campaign.unit.persons'))} /></b>
                    <span className="num pf-note" style={{ textAlign: 'right' }}>{pct(r.n, f.sentCount)}%</span>
                  </div>
                ))}
              </div>
              <span className="pf-note">{t('analytics.funnelNote')}</span>
            </section>

            <section className="pf-card" aria-label={t('campaign.detail.compare')}>
              <div>
                <h2>{t('campaign.detail.compare')}</h2>
                <span className="pf-note">{t('analytics.controlNote')}</span>
              </div>
              {selId === 'all' ? (
                <p className="pf-note">{t('analytics.pickOneCampaign')}</p>
              ) : !ctrl ? (
                <p className="pf-note">{t('common.loading')}</p>
              ) : ctrl.error || !ctrl.value ? (
                <p className="pf-note">{t('prediction.loadFailed', { reason: ctrl.error ?? '' })} {retryBtn(() => (setControl(null), setControlTry((n) => n + 1)))}</p>
              ) : ctrl.value.controlCount === 0 ? (
                <p className="pf-note">{t('campaign.detail.noControl')}</p>
              ) : (
                <div className="pf-cmp" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
                  <div><span>{t('campaign.detail.rateSent')}</span><b className="num">{rateText(ctrl.value.rebookedCount, ctrl.value.reachedCount) ?? '-'}</b><span className="num">{t('analytics.ratioPersons', { a: ctrl.value.rebookedCount, b: ctrl.value.reachedCount })}</span></div>
                  <div><span>{t('campaign.detail.rateControl')}</span><b className="num">{rateText(ctrl.value.controlRebookedCount, ctrl.value.controlCount) ?? '-'}</b><span className="num">{t('analytics.ratioPersons', { a: ctrl.value.controlRebookedCount, b: ctrl.value.controlCount })}</span></div>
                  <div><span>{t('campaign.detail.cycleSent')}</span><b className="num">{rateText(ctrl.value.reachedCycleRevisitedCount, ctrl.value.reachedCycleCount) ?? '-'}</b><span className="num">{t('analytics.ratioPersons', { a: ctrl.value.reachedCycleRevisitedCount, b: ctrl.value.reachedCycleCount })}</span></div>
                  <div><span>{t('campaign.detail.cycleControl')}</span><b className="num">{rateText(ctrl.value.controlCycleRevisitedCount, ctrl.value.controlCycleCount) ?? '-'}</b><span className="num">{t('analytics.ratioPersons', { a: ctrl.value.controlCycleRevisitedCount, b: ctrl.value.controlCycleCount })}</span></div>
                </div>
              )}
              <span className="pf-note">{t('analytics.controlWhat')}</span>
            </section>
          </div>

          <section className="pf-card" aria-label={t('analytics.perCampaign')}>
            <h2>{t('analytics.perCampaign')}</h2>
            <div style={{ overflowX: 'auto' }}>
              <table className="pf-tbl">
                <thead>
                  <tr><th>{t('analytics.colCampaign')}</th><th>{t('campaign.detail.funnelSent')}</th><th>{t('campaign.detail.funnelReached')}</th><th>{t('campaign.detail.funnelRebooked')}</th><th>{t('campaign.detail.funnelRevisited')}</th><th>{t('campaign.detail.revenue')}</th></tr>
                </thead>
                <tbody>
                  {camps.map((x) => (
                    <tr key={x.id}>
                      <td>
                        <AppLink href={`/campaigns/detail?id=${x.id}`} style={{ color: '#221D1B', fontWeight: 600 }}>{x.name}</AppLink>
                        <div className="pf-note">{t('analytics.sentMeta', { at: x.sentAt ? formatDateTime(x.sentAt) : '', category: x.category ? CATEGORY_LABEL[x.category] : t('customer.msgKind.reconfirm') })}</div>
                      </td>
                      <td className="num">{x.sentCount}</td>
                      <td className="num">{x.reachedCount}</td>
                      <td className="num" style={{ color: '#7A4450', fontWeight: 600 }}>{x.rebookedCount} ({rateText(x.rebookedCount, x.reachedCount) ?? '-'})</td>
                      <td className="num">{x.revisitedCount}</td>
                      <td className="num">{formatWon(x.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr style={{ fontWeight: 600 }}>
                    <td>{t('analytics.totalRow', { n: campCur.data.total.campaignCount })}</td>
                    <td className="num">{campCur.data.total.sentCount}</td>
                    <td className="num">{campCur.data.total.reachedCount}</td>
                    <td className="num" style={{ color: '#7A4450' }}>{campCur.data.total.rebookedCount} ({rateText(campCur.data.total.rebookedCount, campCur.data.total.reachedCount) ?? '-'})</td>
                    <td className="num">{campCur.data.total.revisitedCount}</td>
                    <td className="num">{formatWon(campCur.data.total.revenue)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <span className="pf-note">
              {t('analytics.rateNote')}
              {campCur.data.totalElements > camps.length ? t('analytics.recentOnly', { total: campCur.data.totalElements, shown: camps.length }) : ''}
            </span>
            <AppLink href="/campaigns" className="pf-btn" style={{ color: '#fff' }}>{t('analytics.similar')}</AppLink>
          </section>
        </>
      )}

      <section className="pf-card" aria-label={t('analytics.attrLabel')}>
        <h2>{t('analytics.attrLabel')}</h2>
        <div className="pf-box">
          {t('analytics.attrIntro')}
          <ul>
            <li>{t('analytics.attr1')}</li>
            <li>{t('analytics.attr2')}</li>
            <li>{t('analytics.attr3')}</li>
          </ul>
        </div>
      </section>

    </div>
  );
}

export default function PerformancePage() {
  useStyleSheet('PerformancePage', styleText);
  return (
    <>
      <PinGate id="performance" title={t('shell.nav.performance')}>
        <Body />
      </PinGate>
    </>
  );
}
