import { t } from '@/lib/i18n';
import { pageBlock } from '@/lib/pager';
import styles from './Pager.module.css';

const Chevron = ({ d }: { d: string }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

/** 목록 아래 페이지 이동: [이전] 번호(5개씩 묶음) … 마지막 [다음]. 한 페이지씩은 번호로, [이전] · [다음]은 묶음 단위로 넘긴다 (1 → 6). 한 페이지뿐이면 그리지 않는다 */
export function Pager(props: { page: number; pages: number; onChange: (page: number) => void }) {
  const { page, pages, onChange } = props;
  if (pages <= 1) return null;
  const block = pageBlock(page, pages);
  return (
    <nav className={styles.pager} aria-label={t('common.pager.label')}>
      <button type="button" className={`${styles.step} ${styles.prev}`} disabled={block.prev === null} onClick={() => block.prev !== null && onChange(block.prev)}>
        <Chevron d="M15 18l-6-6 6-6" />
        {t('common.pager.prev')}
      </button>
      {block.numbers.map((n) => (
        <button type="button" key={n} className={`${styles.num} num`} aria-current={n === page ? 'page' : undefined} onClick={() => onChange(n)}>
          {n + 1}
        </button>
      ))}
      {block.next !== null ? <span className={`${styles.last} num`}>… {pages}</span> : null}
      <button type="button" className={`${styles.step} ${styles.next}`} disabled={block.next === null} onClick={() => block.next !== null && onChange(block.next)}>
        {t('common.pager.next')}
        <Chevron d="M9 18l6-6-6-6" />
      </button>
    </nav>
  );
}
