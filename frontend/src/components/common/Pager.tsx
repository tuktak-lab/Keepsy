import { t } from '@/lib/i18n';
import styles from './Pager.module.css';

/** 페이지 번호 버튼: 지금 페이지 앞뒤 2개씩, 최대 5개 (0부터 센 페이지) */
export function pageWindow(page: number, pages: number): number[] {
  const start = Math.max(0, Math.min(page - 2, pages - 5));
  return Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
}

/** 목록 아래 페이지 이동: [이전] 번호(최대 5개) … 마지막 [다음]. 고객 목록 · 인사이트가 같이 쓴다. 한 페이지뿐이면 그리지 않는다 */
export function Pager(props: { page: number; pages: number; onChange: (page: number) => void }) {
  const { page, pages, onChange } = props;
  if (pages <= 1) return null;
  return (
    <nav className={styles.pager} aria-label={t('common.pager.label')}>
      <button type="button" className={`btn btn-sm ${styles.prev}`} disabled={page === 0} onClick={() => onChange(page - 1)}>
        {t('common.pager.prev')}
      </button>
      {pageWindow(page, pages).map((n) => (
        <button type="button" key={n} className={`${styles.num} num`} aria-current={n === page ? 'page' : undefined} onClick={() => onChange(n)}>
          {n + 1}
        </button>
      ))}
      {pages > 5 && page + 3 < pages ? <span className={`${styles.last} num`}>… {pages}</span> : null}
      <button type="button" className={`btn btn-sm ${styles.next}`} disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}>
        {t('common.pager.next')}
      </button>
    </nav>
  );
}
