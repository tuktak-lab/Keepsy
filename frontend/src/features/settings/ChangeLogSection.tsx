import { Fragment, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import {
  ACTIONS,
  EMPTY_FILTER,
  TARGET_TYPES,
  actionLabel,
  changeLogPath,
  diffRows,
  pageCount,
  targetLabel,
  validateFilter,
  type ChangeLogFilter,
  type ChangeLogPage,
} from '@/lib/changeLogs';
import { formatDateTime } from '@/lib/format';
import { t } from '@/lib/i18n';

// 변경 이력 (Keepsy #577). 누가 어떤 데이터를 바꿨는지 변경 전후로 본다. 매장 설정 화면 안이라 이미 원장 PIN(PinGate) 뒤에 있고,
// API도 원장 PIN 전용이다 (GET /api/change-logs). 읽기만 하고 고치거나 지우는 버튼은 없다.
// 작업자는 서버가 정한다: 잠긴 기능은 PIN 인증 스탭, 공용 기능은 그때의 현재 근무자. 이름은 기록 당시 이름이다.

type Staff = { id: number; name: string };

const errorText = (err: unknown): string => (err instanceof ApiError ? err.message : t('common.pin.tryLater'));

export function ChangeLogSection() {
  const [staff, setStaff] = useState<Staff[]>([]);
  // 입력 중인 조건과 실제 조회한 조건을 나눠, [조회]를 눌렀을 때만 다시 읽는다
  const [draft, setDraft] = useState<ChangeLogFilter>(EMPTY_FILTER);
  const [filter, setFilter] = useState<ChangeLogFilter>(EMPTY_FILTER);
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<{ key: string; data: ChangeLogPage | null; error: string } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api<Staff[]>('/api/staff?includeInactive=true', { silent: true })
      .then((list) => !cancelled && setStaff(list))
      .catch(() => !cancelled && setStaff([])); // 스탭을 못 받아도 직원 필터만 빠진다
    return () => {
      cancelled = true;
    };
  }, []);

  const path = changeLogPath(filter, page);
  useEffect(() => {
    let cancelled = false;
    api<ChangeLogPage>(path, { silent: true })
      .then((data) => !cancelled && setResult({ key: path, data, error: '' }))
      .catch((err: unknown) => !cancelled && setResult({ key: path, data: null, error: errorText(err) }));
    return () => {
      cancelled = true;
    };
  }, [path]);

  const current = result && result.key === path ? result : null;
  const data = current?.data ?? null;
  const pages = data ? pageCount(data.totalElements, data.size) : 1;

  const search = () => {
    const err = validateFilter(draft);
    setFormError(err ?? '');
    if (err) return;
    setFilter(draft);
    setPage(0);
    setOpen(null);
  };
  const reset = () => {
    setDraft(EMPTY_FILTER);
    setFilter(EMPTY_FILTER);
    setPage(0);
    setOpen(null);
    setFormError('');
  };
  const set = (key: keyof ChangeLogFilter) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const go = (next: number) => {
    setPage(next);
    setOpen(null);
  };

  return (
    <section id="st-change-log" className="st-card">
      <h2>{t('changeLog.title')}</h2>
      <p className="st-meta">{t('changeLog.note')}</p>

      <div className="st-grid" role="search">
        <label className="st-field">
          <span className="st-lbl">{t('changeLog.filter.from')}</span>
          <input className="st-fld" type="date" value={draft.from} onChange={set('from')} />
        </label>
        <label className="st-field">
          <span className="st-lbl">{t('changeLog.filter.to')}</span>
          <input className="st-fld" type="date" value={draft.to} onChange={set('to')} />
        </label>
        <label className="st-field">
          <span className="st-lbl">{t('changeLog.filter.staff')}</span>
          <select className="st-fld" value={draft.staffId} onChange={set('staffId')}>
            <option value="">{t('changeLog.filter.all')}</option>
            {staff.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="st-field">
          <span className="st-lbl">{t('changeLog.filter.target')}</span>
          <select className="st-fld" value={draft.targetType} onChange={set('targetType')}>
            <option value="">{t('changeLog.filter.all')}</option>
            {TARGET_TYPES.map((type) => (
              <option key={type} value={type}>
                {targetLabel(type)}
              </option>
            ))}
          </select>
        </label>
        <label className="st-field">
          <span className="st-lbl">{t('changeLog.filter.action')}</span>
          <select className="st-fld" value={draft.action} onChange={set('action')}>
            <option value="">{t('changeLog.filter.all')}</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {actionLabel(a)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="st-savebar">
        {formError ? (
          <span className="st-err" role="alert">
            {formError}
          </span>
        ) : null}
        <button type="button" className="st-btn" onClick={reset}>
          {t('changeLog.filter.reset')}
        </button>
        <button type="button" className="st-btn p" onClick={search}>
          {t('changeLog.filter.search')}
        </button>
      </div>

      {!current ? (
        <p className="st-meta">{t('common.loading')}</p>
      ) : !data ? (
        <p className="st-err" role="alert">
          {current.error}
        </p>
      ) : data.items.length === 0 ? (
        <p className="st-meta">{t('changeLog.empty')}</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="st-log">
            <thead>
              <tr>
                <th scope="col">{t('changeLog.col.at')}</th>
                <th scope="col">{t('changeLog.col.staff')}</th>
                <th scope="col">{t('changeLog.col.target')}</th>
                <th scope="col">{t('changeLog.col.action')}</th>
                <th scope="col" aria-label={t('changeLog.col.detail')} />
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const expanded = open === item.id;
                return (
                  <Fragment key={item.id}>
                    <tr>
                      <td>{formatDateTime(item.changedAt)}</td>
                      <td>{item.actorType === 'SYSTEM' ? t('changeLog.system') : (item.staffName ?? '-')}</td>
                      <td>
                        {targetLabel(item.targetType)}
                        {item.targetId !== null ? ` #${item.targetId}` : ''}
                      </td>
                      <td>{actionLabel(item.action)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="st-btn" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : item.id)}>
                          {expanded ? t('changeLog.hide') : t('changeLog.show')}
                        </button>
                      </td>
                    </tr>
                    {expanded ? (
                      <tr>
                        <td colSpan={5}>
                          <table className="st-log-diff">
                            <thead>
                              <tr>
                                <th scope="col">{t('changeLog.col.field')}</th>
                                <th scope="col">{t('changeLog.col.before')}</th>
                                <th scope="col">{t('changeLog.col.after')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {diffRows(item).map((row) => (
                                <tr key={row.field}>
                                  <td>{row.field}</td>
                                  <td>{row.before}</td>
                                  <td>{row.after}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data && data.totalElements > 0 ? (
        <div className="st-savebar">
          <span className="st-meta">{t('changeLog.page', { page: page + 1, pages, total: data.totalElements })}</span>
          <button type="button" className="st-btn" disabled={page === 0} onClick={() => go(page - 1)}>
            {t('changeLog.prev')}
          </button>
          <button type="button" className="st-btn" disabled={page + 1 >= pages} onClick={() => go(page + 1)}>
            {t('changeLog.next')}
          </button>
        </div>
      ) : null}
    </section>
  );
}
