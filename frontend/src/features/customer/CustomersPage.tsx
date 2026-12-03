import { useEffect, useState } from 'react';
import { AppLink } from '@/components/common/AppLink';
import { Avatar } from '@/components/common/Avatar';
import { Pager } from '@/components/common/Pager';
import { api, type Page } from '@/lib/api';
import type { StaffRef } from '@/lib/session';
import type { Category, CustomerListFilter, CustomerListItem, PredictionStatus } from './types';
import styleText from './CustomersPage.css?inline';
import { useStyleSheet } from '@/hooks/useStyleSheet';
import { useLoad } from '@/hooks/useLoad';
import { PinGate } from '@/components/common/PinGate';
import { t } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages/ko';
import { AreaError, errorText } from './detail/common';
import { CATEGORY_LABEL } from '@/lib/menus';
import { useActiveCategories } from '@/lib/categories';

// 고객 목록 · 검색 · 필터 (FR-CUS-02). GET /api/customers, 7건씩 (F86, #540).
// 데모의 누적 결제액 · 시술 카테고리 · 예측 상태 칸은 목록 API 응답에 없어 뺐다 (필터로는 쓴다).

const PAGE_SIZE = 7;


const STATUSES: [PredictionStatus, MessageKey][] = [
  ['SCHEDULED', 'dashboard.seg.scheduled'],
  ['DUE', 'prediction.status.due'],
  ['CHURN_SIGNAL', 'prediction.status.churn'],
  ['LONG_ABSENT', 'prediction.status.long'],
  ['NO_PREDICTION', 'customer.status.none'],
];

// 방문 횟수 범위 → visitCountMin · visitCountMax
const VISITS: [string, MessageKey, number | undefined, number | undefined][] = [
  ['', 'customer.list.visitsAll', undefined, undefined],
  ['0', 'customer.list.visitsFirst', 0, 0],
  ['1-2', 'customer.list.visits12', 1, 2],
  ['3-5', 'customer.list.visits35', 3, 5],
  ['6+', 'customer.list.visits6', 6, undefined],
];

/** `2026-10-24` → `2026.10.24` (서버 날짜는 이미 Asia/Seoul) */
const dot = (date: string) => date.replaceAll('-', '.');

function toQuery(filter: CustomerListFilter, page: number): string {
  const params = new URLSearchParams({ page: String(page), size: String(PAGE_SIZE) });
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.toString();
}

function CustomersPageBody() {
  useStyleSheet('CustomersPage', styleText);
  // 목록이 한 화면에 다 들어오므로 넓은 화면에서는 페이지 스크롤을 막는다 (CustomersPage.css `html.cl-lock`). 화면을 떠나면 푼다
  useEffect(() => {
    document.documentElement.classList.add('cl-lock');
    return () => document.documentElement.classList.remove('cl-lock');
  }, []);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState(''); // 입력이 멈춘 뒤의 검색어
  const [cat, setCat] = useState<Category | ''>('');
  const categories = useActiveCategories();
  const [status, setStatus] = useState<PredictionStatus | ''>('');
  const [vis, setVis] = useState('');
  const [staffId, setStaffId] = useState('');
  const [consent, setConsent] = useState('');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Page<CustomerListItem> | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  // 어느 조건에서 실패했는지 함께 둔다. 조건을 바꾸면 지난 오류는 보이지 않는다
  const [failed, setFailed] = useState<{ key: string; text: string } | null>(null);
  const [listTry, setListTry] = useState(0);
  const listKey = [query, cat, status, vis, staffId, consent, page].join('|');

  // 담당 스탭 필터 목록. 고객 목록은 열렸는데 이것만 실패해도 다시 받을 수 있다
  const staffList = useLoad('staff', () => api<StaffRef[]>('/api/staff', { silent: true }));
  const staff = staffList.data ?? [];

  // 검색어는 입력이 0.3초 멈추면 반영
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const range = VISITS.find(([key]) => key === vis);
    const filter: CustomerListFilter = {
      q: query || undefined,
      category: cat || undefined,
      predictionStatus: status || undefined,
      visitCountMin: range?.[2],
      visitCountMax: range?.[3],
      staffId: staffId ? Number(staffId) : undefined,
      marketingConsent: consent ? consent === 'true' : undefined,
    };
    let alive = true;
    api<Page<CustomerListItem>>('/api/customers?' + toQuery(filter, page), { silent: true }).then(
      (res) => {
        if (!alive) return;
        setResult(res);
        setFailed(null);
      },
      (err) => {
        if (!alive) return;
        setResult(null); // 이전 조건의 결과를 남기지 않는다 (#487)
        setFailed({ key: listKey, text: errorText(err) });
      },
    );
    return () => {
      alive = false;
    };
  }, [query, cat, status, vis, staffId, consent, page, listKey, listTry]);
  const error = failed?.key === listKey ? failed.text : '';

  // 필터를 바꾸면 첫 페이지부터
  const pick =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
    };

  const rows = result?.items ?? [];
  const total = result?.totalElements ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const cur = rows.find((r) => r.customerId === sel) ?? rows[0];

  // 페이지를 넘기면 목록 맨 위로 (상단바 아래에 표 머리가 보이게). 표 머리가 상단바 아래에 이미 보이면 움직이지 않는다
  // (넓은 화면은 페이지 스크롤을 막아 두어, 여기서 밀면 되돌릴 수 없다)
  function goPage(next: number) {
    setPage(next);
    const section = document.querySelector('.crow.head')?.closest('section');
    if (section && section.getBoundingClientRect().top < 100) section.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  return (
    <>
      <div className="wrap">
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <div className="col">
            <h1 className="h1">{t('customer.list.title')}</h1>
            <p className="sub">{t('customer.list.sub')}</p>
          </div>
          <div className="row" style={{ gap: '8px' }} data-guide="customers-actions">
            <AppLink href="/customers/retention" className="btn">{t('customer.list.retention')}</AppLink>
            <AppLink href="/customers/import" className="btn">{t('customer.list.import')}</AppLink>
            <AppLink href="/customers/new" className="btn btn-p">{t('customer.list.new')}</AppLink>
          </div>
        </div>

        <div className="row cl-search" style={{ gap: '8px' }} data-guide="customers-search">
          <input
            type="search"
            className="fld"
            placeholder={t('customer.list.searchPlaceholder')}
            aria-label={t('customer.list.searchLabel')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="cl-filters">
            <select className="sel" aria-label={t('customer.list.catLabel')} value={cat} onChange={(e) => pick(setCat)(e.target.value as Category | '')}>
              <option value="">{t('customer.list.catAll')}</option>
              {categories.map((value) => (
                <option key={value} value={value}>{CATEGORY_LABEL[value]}</option>
              ))}
            </select>
            <select className="sel" aria-label={t('customer.list.statusLabel')} value={status} onChange={(e) => pick(setStatus)(e.target.value as PredictionStatus | '')}>
              <option value="">{t('customer.list.statusAll')}</option>
              {STATUSES.map(([value, label]) => (
                <option key={value} value={value}>{t(label)}</option>
              ))}
            </select>
            <select className="sel" aria-label={t('customer.list.visitsLabel')} value={vis} onChange={(e) => pick(setVis)(e.target.value)}>
              {VISITS.map(([value, label]) => (
                <option key={value} value={value}>{t(label)}</option>
              ))}
            </select>
            <select className="sel" aria-label={t('common.staff')} value={staffId} onChange={(e) => pick(setStaffId)(e.target.value)}>
              <option value="">{t('customer.list.staffAll')}</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select className="sel" aria-label={t('customer.list.consentLabel')} value={consent} onChange={(e) => pick(setConsent)(e.target.value)}>
              <option value="">{t('customer.list.consentAll')}</option>
              <option value="true">{t('common.consent')}</option>
              <option value="false">{t('common.noConsent')}</option>
            </select>
          </div>
        </div>

        {/* 목록도 실패했으면 목록의 「다시 시도」가 함께 받으므로 하나만 보인다 */}
        {!error && (
          <AreaError text={staffList.error ? `${t('common.staff')}: ${errorText(staffList.error)}` : ''} onRetry={staffList.reload} />
        )}

        {/* 목록 + 오른쪽 미리보기 카드: 행을 누르면 스크롤 없이 바로 옆에 보인다 */}
        <div className="cl-split">
        <section className="card" style={{ padding: '10px 0 6px', overflowX: 'auto' }}>
          <div className="crow head" data-guide="customers-list">
            <span>{t('common.customer')}</span>
            <span>{t('customer.list.colVisits')}</span>
            <span>{t('customer.list.colLast')}</span>
            <span>{t('customer.list.colMarketing')}</span>
          </div>
          <div className="kp-fade" key={listKey}>
          {rows.map((r) => (
            <div className={'crow' + (r.customerId === cur?.customerId ? ' on' : '')} key={r.customerId}>
              <button type="button" className="pick" onClick={() => setSel(r.customerId)} aria-pressed={r.customerId === cur?.customerId}>
                <Avatar who={r.name} size="36" />
                <span className="col">
                  <span style={{ fontWeight: 600, fontSize: '14px' }}>{r.name}</span>
                  <span className="meta num">{r.phone}</span>
                </span>
              </button>
              <span className="num" style={{ fontWeight: 600 }}>{t('customer.visits', { n: r.visitCount })}</span>
              <span className="num">{r.lastVisitDate ? dot(r.lastVisitDate) : <span className="meta">{t('customer.list.beforeVisit')}</span>}</span>
              <span className={r.marketingConsent ? 'cl-consent on' : 'cl-consent'}>{r.marketingConsent ? t('customer.agreed') : t('customer.notAgreed')}</span>
            </div>
          ))}
          {result && rows.length === 0 ? (
            <div className="kp-empty"><b>{t('customer.list.emptyTitle')}</b>{t('customer.list.emptyHint')}</div>
          ) : null}
          </div>
          {error && (
            <div style={{ padding: '4px 18px 10px' }}>
              <AreaError
                text={error}
                onRetry={() => {
                  setFailed(null);
                  setListTry((n) => n + 1);
                  if (staffList.error) void staffList.reload();
                }}
              />
            </div>
          )}
          <div className="row between meta cl-foot" style={{ padding: '10px 18px 8px', borderTop: '1px solid #F1E4E0' }}>
            <span>
              {result
                ? rows.length
                  ? t('customer.list.showing', { total, from: page * PAGE_SIZE + 1, to: page * PAGE_SIZE + rows.length })
                  : ''
                : error
                  ? ''
                  : t('common.loading')}
            </span>
            <Pager page={page} pages={pages} onChange={goPage} />
          </div>
        </section>

        <aside className="card cl-preview" data-guide="customers-detail" aria-live="polite">
          {cur ? (
            <div className="col kp-slide" key={cur.customerId} style={{ gap: '16px' }}>
              <div className="row" style={{ gap: '14px' }}>
                <Avatar who={cur.name} size="48" />
                <div className="col">
                  <strong style={{ fontSize: '17px' }}>{cur.name}</strong>
                  <span className="meta num">{cur.phone}</span>
                </div>
              </div>
              <dl className="cl-facts">
                <dt>{t('customer.list.colVisits')}</dt>
                <dd className="num">{t('customer.visits', { n: cur.visitCount })}</dd>
                <dt>{t('customer.list.colLast')}</dt>
                <dd className="num">{cur.lastVisitDate ? dot(cur.lastVisitDate) : t('customer.none')}</dd>
                <dt>{t('customer.list.colMarketing')}</dt>
                <dd>{cur.marketingConsent ? t('customer.agreed') : t('customer.notAgreed')}</dd>
              </dl>
              <AppLink href={`/customers/detail?id=${cur.customerId}`} className="btn btn-p" style={{ width: '100%' }}>{t('customer.list.detailBtn')}</AppLink>
            </div>
          ) : (
            <div className="kp-empty">{result ? t('customer.list.emptyTitle') : t('common.loading')}</div>
          )}
        </aside>
        </div>
        <p className="meta">
          {t('customer.list.filterNote')}
        </p>
      </div>
    </>
  );
}

// 잠긴 기능이면 캠페인 관리처럼 들어갈 때 PIN 입력 창을 먼저 보여 준다 (FR-ACC-08)
export default function CustomersPage() {
  return (
    <PinGate id="customers" title={t('shell.nav.customers')}>
      <CustomersPageBody />
    </PinGate>
  );
}
