// 저장하지 않은 변경사항이 있을 때 이동 확인 (#637). 화면과 떼어 둔 판단 로직 (테스트: unsaved.test.ts)
// 편집 화면은 hooks/useUnsavedChanges로 「변경이 있는 동안」만 등록하고, 이동하는 곳(AppLink · 메뉴 · 탭 · 창 닫기)은 confirmLeave를 거친다.

export type UnsavedEntry = { save: () => Promise<boolean> };
export type Ask = () => Promise<'save' | 'discard' | 'keep'>;

const entries = new Set<UnsavedEntry>();

const onBeforeUnload = (e: BeforeUnloadEvent) => {
  // 새로고침 · 탭 닫기는 브라우저 기본 이탈 경고
  e.preventDefault();
  e.returnValue = '';
};

/** 변경이 생기면 등록하고, 돌려준 함수로 해제한다 */
export function registerUnsaved(entry: UnsavedEntry): () => void {
  entries.add(entry);
  if (entries.size === 1 && typeof window !== 'undefined') window.addEventListener('beforeunload', onBeforeUnload);
  return () => {
    entries.delete(entry);
    if (entries.size === 0 && typeof window !== 'undefined') window.removeEventListener('beforeunload', onBeforeUnload);
  };
}

export const hasUnsaved = (): boolean => entries.size > 0;

/**
 * 이동해도 되는지. 변경이 없으면 묻지 않고 true.
 * [저장]: 모두 저장에 성공해야 true (하나라도 실패하면 그 화면에 남는다) · [저장하지 않고 이동]: true · [계속 편집]: false
 */
export async function decideLeave(list: UnsavedEntry[], ask: Ask): Promise<boolean> {
  if (list.length === 0) return true;
  const choice = await ask();
  if (choice === 'keep') return false;
  if (choice === 'discard') return true;
  for (const e of list) {
    if (!(await e.save())) return false;
  }
  return true;
}

export const currentUnsaved = (): UnsavedEntry[] => [...entries];
