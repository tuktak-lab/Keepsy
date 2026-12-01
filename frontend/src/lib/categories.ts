// 매장 시술 카테고리 (F84, Keepsy #536). GET /api/service-categories (근무자). 지운 카테고리도 deleted로 온다.
// 화면 곳곳의 `CATEGORY_LABEL[code]`가 매장이 더한 카테고리 이름을 읽을 수 있게, 매장 셸이 처음 열릴 때 한 번 받아 두고
// 매장 설정에서 카테고리를 바꾸면 다시 받는다.
import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api.ts';
import { CATEGORIES, setCategoryNames } from './menus.ts';

export type CategoryItem = { code: string; name: string | null; cycleMinDays: number; cycleMaxDays: number; menuCount: number; deleted: boolean };

let items: CategoryItem[] | null = null;
let settled = false; // 한 번이라도 받기를 끝냈는지 (실패 포함)
let loading: Promise<CategoryItem[] | null> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** 다시 받는다. 실패하면 null이고 이름표는 기본 5개 문구로 남는다 */
export function reloadCategories(): Promise<CategoryItem[] | null> {
  loading ??= api<CategoryItem[]>('/api/service-categories', { silent: true })
    .then((list) => {
      items = list;
      setCategoryNames(list);
      return list;
    })
    .catch(() => null)
    .finally(() => {
      settled = true;
      loading = null;
      notify();
    });
  return loading;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** 셸이 화면을 그려도 되는지: 카테고리 받기를 한 번 끝냈으면 true (처음 화면의 카테고리 이름이 코드로 보이지 않게) */
export function useCategoriesReady(): boolean {
  const ready = useSyncExternalStore(subscribe, () => settled, () => false);
  useEffect(() => {
    if (!settled) void reloadCategories();
  }, []);
  return ready;
}

/** 고를 수 있는 카테고리 코드 (사용 중, 서버 순서). 아직 모르거나 받지 못했으면 기본 5개 */
export function useActiveCategories(): string[] {
  const list = useCategories();
  return list ? list.filter((c) => !c.deleted).map((c) => c.code) : [...CATEGORIES];
}

/** 받아 둔 카테고리 (아직이면 null) */
export function useCategories(): CategoryItem[] | null {
  return useSyncExternalStore(subscribe, () => items, () => null);
}

/** 매장이 더한 카테고리 중 사용 중인 코드. 업종(기본 5개)만 바꿔 보낼 때 함께 보내 지워지지 않게 한다 */
export const enabledCustomCodes = (list: readonly CategoryItem[] | null = items): string[] =>
  (list ?? []).filter((c) => !c.deleted && !(CATEGORIES as readonly string[]).includes(c.code)).map((c) => c.code);
