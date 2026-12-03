// 목록 아래 페이지 이동 계산 (순수 함수, 0부터 센 페이지). 화면은 components/common/Pager.tsx

/** 번호는 5개씩 묶어 보여 준다 (1~5, 6~10, …) */
export const PAGE_BLOCK = 5;

/** 지금 페이지가 든 묶음의 번호들, [이전] · [다음]이 갈 페이지(이전 · 다음 묶음의 첫 페이지, 없으면 null) */
export function pageBlock(page: number, pages: number): { numbers: number[]; prev: number | null; next: number | null } {
  const start = Math.floor(page / PAGE_BLOCK) * PAGE_BLOCK;
  const end = Math.min(start + PAGE_BLOCK, pages);
  return {
    numbers: Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i),
    prev: start > 0 ? start - PAGE_BLOCK : null,
    next: end < pages ? end : null,
  };
}
